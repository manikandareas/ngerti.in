#[cfg(windows)]
pub(crate) use crate::windows_files::{identity, open_beneath};
use axum::{
    Json,
    body::Body,
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::VecDeque,
    fs::File,
    io,
    path::{Path, PathBuf},
    time::Duration,
};
#[cfg(unix)]
use std::{
    ffi::CString,
    fs::OpenOptions,
    os::unix::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::{AsRawFd, FromRawFd},
    },
    path::Component,
};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt},
    sync::Mutex,
    time::Instant,
};
use tokio_util::{io::ReaderStream, sync::CancellationToken};
use uuid::Uuid;

pub(crate) const FILES_PATH: &str = "/_workspace/desktop-file-bytes/";
const INLINE_LIMIT: u64 = 512 * 1024;
const GRANT_TTL: Duration = Duration::from_secs(15 * 60);
const MAX_GRANTS: usize = 48;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct FileRequest {
    path: String,
    action: Action,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Read,
    Prepare,
    OpenHtml,
}

#[derive(Clone)]
struct LocalFile {
    base: PathBuf,
    relative: PathBuf,
    name: String,
    identity: (u64, u64),
}

struct Grant {
    id: Uuid,
    file: LocalFile,
    cookie: HeaderValue,
    session: CancellationToken,
    expires: Instant,
}

#[derive(Default)]
pub(crate) struct LocalFiles(Mutex<VecDeque<Grant>>);

// The actual open walks from the trusted profile directory by descriptor, so a
// symlink introduced after canonicalization can never redirect the read.
#[cfg(unix)]
pub(crate) fn open_beneath(base: &Path, relative: &Path) -> io::Result<File> {
    let mut fd = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
        .open(base)?;
    let mut components = relative.components().peekable();
    while let Some(component) = components.next() {
        let Component::Normal(name) = component else {
            return Err(io::Error::from(io::ErrorKind::InvalidInput));
        };
        let name = CString::new(name.as_bytes())?;
        let mut flags =
            libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC;
        if components.peek().is_some() {
            flags |= libc::O_DIRECTORY;
        }
        // The path is a single component and `fd` stays open through openat.
        let next = unsafe { libc::openat(fd.as_raw_fd(), name.as_ptr(), flags) };
        if next < 0 {
            return Err(io::Error::last_os_error());
        }
        // openat returned a fresh owned descriptor.
        fd = unsafe { File::from_raw_fd(next) };
    }
    Ok(fd)
}

#[cfg(unix)]
pub(crate) fn identity(file: &File) -> io::Result<(u64, u64)> {
    let info = file.metadata()?;
    if !info.is_file() || info.nlink() != 1 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok((info.dev(), info.ino()))
}

fn locate(profile: &Path, workspace: &Path, input: &str) -> Option<(LocalFile, File, u64)> {
    if input.is_empty() || input.len() > 4096 || input.contains('\0') {
        return None;
    }
    let base = profile.canonicalize().ok()?;
    let root = base.join(workspace);
    // Desktop and project links can carry drive paths with forward slashes.
    // Normalize before comparing the requested spelling with the handle path.
    #[cfg(windows)]
    let native = input.replace('/', "\\");
    #[cfg(windows)]
    let input = native.as_str();
    let input = Path::new(input);
    let requested = match input.strip_prefix("/workspace") {
        Ok(relative) => root.join(relative),
        Err(_) if input.is_absolute() => input.to_path_buf(),
        Err(_) => return None,
    };
    if root.canonicalize().ok()? != root {
        return None;
    }
    #[cfg(windows)]
    if !crate::windows_files::local_path(&requested) {
        return None;
    }
    let canonical = requested.canonicalize().ok()?;
    #[cfg(windows)]
    if !canonical
        .as_os_str()
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .eq_ignore_ascii_case(
            requested
                .as_os_str()
                .to_string_lossy()
                .trim_start_matches(r"\\?\"),
        )
    {
        return None;
    }
    if !canonical.starts_with(root) {
        return None;
    }
    let relative = canonical.strip_prefix(&base).ok()?.to_path_buf();
    let name = canonical.file_name()?.to_str()?.to_owned();
    let file = open_beneath(&base, &relative).ok()?;
    let info = file.metadata().ok()?;
    if !info.is_file() {
        return None;
    }
    Some((
        LocalFile {
            base,
            relative,
            name,
            identity: identity(&file).ok()?,
        },
        file,
        info.len(),
    ))
}

impl LocalFiles {
    pub(crate) async fn prepare(
        &self,
        profile: PathBuf,
        workspace: PathBuf,
        request: FileRequest,
        cookie: HeaderValue,
        session: CancellationToken,
    ) -> Result<Response, StatusCode> {
        let (selection, file, size) =
            tokio::task::spawn_blocking(move || locate(&profile, &workspace, &request.path))
                .await
                .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
                .ok_or(StatusCode::NOT_FOUND)?;
        if session.is_cancelled() {
            return Err(StatusCode::UNAUTHORIZED);
        }
        match request.action {
            Action::Read => {
                let oversized = || {
                    (StatusCode::PAYLOAD_TOO_LARGE, Json(json!({"error": {
                    "code": "file_too_large", "message": "File preview is limited to 512 KiB.",
                    "details": {"origin": "this-computer"},
                }}))).into_response()
                };
                if size > INLINE_LIMIT {
                    return Ok(oversized());
                }
                let mut bytes = Vec::with_capacity(size as usize);
                tokio::fs::File::from_std(file)
                    .take(INLINE_LIMIT + 1)
                    .read_to_end(&mut bytes)
                    .await
                    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
                if session.is_cancelled() {
                    return Err(StatusCode::UNAUTHORIZED);
                }
                if bytes.len() as u64 > INLINE_LIMIT {
                    return Ok(oversized());
                }
                Ok(Json(json!({"name": selection.name, "size": bytes.len(), "data": STANDARD.encode(bytes)})).into_response())
            }
            Action::Prepare => {
                let id = Uuid::new_v4();
                let now = Instant::now();
                let file_name = selection.name.clone();
                let mut grants = self.0.lock().await;
                grants.retain(|grant| grant.expires > now && !grant.session.is_cancelled());
                if grants.len() >= MAX_GRANTS {
                    grants.pop_front();
                }
                grants.push_back(Grant {
                    id,
                    file: selection,
                    cookie,
                    session,
                    expires: now + GRANT_TTL,
                });
                Ok(
                    Json(json!({"fileId": id, "fileName": file_name, "size": size}))
                        .into_response(),
                )
            }
            Action::OpenHtml => {
                if !Path::new(&selection.name)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| {
                        ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm")
                    })
                {
                    return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
                }
                let path = selection.base.join(selection.relative);
                let url = url::Url::from_file_path(path).map_err(|_| StatusCode::NOT_FOUND)?;
                match tokio::task::spawn_blocking(move || open::that(url.as_str())).await {
                    Ok(Ok(())) => Ok(Json(json!({"opened": true})).into_response()),
                    _ => Err(StatusCode::BAD_GATEWAY),
                }
            }
        }
    }

    pub(crate) async fn serve(
        &self,
        id: Uuid,
        cookie: &HeaderValue,
        method: &Method,
        headers: &HeaderMap,
        download: bool,
        shutdown: CancellationToken,
    ) -> Result<Response, StatusCode> {
        let (selection, session) = self
            .0
            .lock()
            .await
            .iter()
            .find(|grant| {
                grant.id == id
                    && grant.cookie == cookie
                    && grant.expires > Instant::now()
                    && !grant.session.is_cancelled()
            })
            .map(|grant| (grant.file.clone(), grant.session.clone()))
            .ok_or(StatusCode::NOT_FOUND)?;
        let name = selection.name;
        let (file, size) = tokio::task::spawn_blocking(move || {
            let file = open_beneath(&selection.base, &selection.relative).ok()?;
            let stat = file.metadata().ok()?;
            (stat.is_file() && identity(&file).ok()? == selection.identity)
                .then_some((file, stat.len()))
        })
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .ok_or(StatusCode::NOT_FOUND)?;
        if session.is_cancelled() || shutdown.is_cancelled() {
            return Err(StatusCode::NOT_FOUND);
        }
        let range = headers
            .get(header::RANGE)
            .map(|value| byte_range(value, size));
        let Ok(range) = range.transpose() else {
            return Ok((
                StatusCode::RANGE_NOT_SATISFIABLE,
                [(header::CONTENT_RANGE, format!("bytes */{size}"))],
            )
                .into_response());
        };
        let (start, length) = range.map_or((0, size), |(start, end)| (start, end - start + 1));
        let body = if method == Method::HEAD {
            Body::empty()
        } else {
            let mut file = tokio::fs::File::from_std(file);
            if start > 0 {
                file.seek(io::SeekFrom::Start(start))
                    .await
                    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
            }
            Body::from_stream(
                ReaderStream::with_capacity(file.take(length), 64 * 1024).take_until(async move {
                    tokio::select! {
                        _ = session.cancelled() => {},
                        _ = shutdown.cancelled() => {},
                    }
                }),
            )
        };
        let mut response = Response::new(body);
        if range.is_some() {
            *response.status_mut() = StatusCode::PARTIAL_CONTENT;
        }
        let headers = response.headers_mut();
        for (key, value) in [
            (header::ACCEPT_RANGES, "bytes"),
            (header::CACHE_CONTROL, "no-store, no-transform"),
            (
                header::CONTENT_SECURITY_POLICY,
                "sandbox; default-src 'none'",
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
        ] {
            headers.insert(key, HeaderValue::from_static(value));
        }
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
        if let Some((start, end)) = range {
            headers.insert(
                header::CONTENT_RANGE,
                HeaderValue::from_str(&format!("bytes {start}-{end}/{size}")).unwrap(),
            );
        }
        let mime = mime_guess::from_path(&name).first_raw().filter(|mime| {
            mime.starts_with("audio/") || mime.starts_with("video/") || mime.starts_with("image/")
        });
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static(if download {
                "application/octet-stream"
            } else {
                mime.unwrap_or("application/octet-stream")
            }),
        );
        if download || mime.is_none() {
            let fallback: String = name
                .chars()
                .map(|c| {
                    if (c.is_ascii_graphic() || c == ' ') && !matches!(c, '"' | '\\' | '/') {
                        c
                    } else {
                        '_'
                    }
                })
                .collect();
            let name =
                percent_encoding::utf8_percent_encode(&name, percent_encoding::NON_ALPHANUMERIC);
            headers.insert(
                header::CONTENT_DISPOSITION,
                HeaderValue::from_str(&format!(
                    "attachment; filename=\"{fallback}\"; filename*=UTF-8''{name}"
                ))
                .unwrap(),
            );
        }
        Ok(response)
    }
}

fn byte_range(value: &HeaderValue, size: u64) -> Result<(u64, u64), ()> {
    let (first, last) = value
        .to_str()
        .map_err(|_| ())?
        .strip_prefix("bytes=")
        .ok_or(())?
        .split_once('-')
        .ok_or(())?;
    let final_byte = size.checked_sub(1).ok_or(())?;
    if first.is_empty() {
        let length: u64 = last.parse().map_err(|_| ())?;
        return (length > 0)
            .then_some((size.saturating_sub(length), final_byte))
            .ok_or(());
    }
    let start: u64 = first.parse().map_err(|_| ())?;
    let end: u64 = if last.is_empty() {
        final_byte
    } else {
        last.parse::<u64>().map_err(|_| ())?.min(final_byte)
    };
    (start <= end).then_some((start, end)).ok_or(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use std::fs;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let base =
                std::env::temp_dir().join(format!("ngertiin-linked-file-{}", Uuid::new_v4()));
            fs::create_dir_all(base.join("account/workspace")).unwrap();
            Self(base)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[cfg(unix)]
    #[test]
    fn resolves_only_pinned_workspace_files() {
        let fixture = Fixture::new();
        let root = Path::new("account/workspace");
        let inside = fixture.0.join(root).join("résumé.txt");
        fs::write(&inside, "hello").unwrap();
        let outside = fixture.0.join("elsewhere.txt");
        fs::write(&outside, "outside").unwrap();
        std::os::unix::fs::symlink(&outside, fixture.0.join(root).join("escape.txt")).unwrap();
        std::os::unix::fs::symlink(&inside, fixture.0.join(root).join("inside.txt")).unwrap();
        for input in [
            "/workspace/résumé.txt",
            "/workspace/inside.txt",
            inside.to_str().unwrap(),
        ] {
            let (file, _, size) = locate(&fixture.0, root, input).unwrap();
            assert_eq!((file.name.as_str(), size), ("résumé.txt", 5));
        }
        for input in [
            "/workspace/",
            "/workspace/escape.txt",
            "/workspace/../../elsewhere.txt",
            outside.to_str().unwrap(),
        ] {
            assert!(locate(&fixture.0, root, input).is_none());
        }
        let base = fixture.0.canonicalize().unwrap();
        assert!(open_beneath(&base, &root.join("escape.txt")).is_err());
    }

    #[test]
    fn resolves_nested_unicode_links_with_portable_separators() {
        let fixture = Fixture::new();
        let root = Path::new("account/workspace");
        let file = fixture.0.join(root).join("Check 日本").join("file 雪.txt");
        fs::create_dir(file.parent().unwrap()).unwrap();
        fs::write(&file, "sample").unwrap();
        #[cfg(windows)]
        let path = dunce::canonicalize(&file).unwrap();
        #[cfg(unix)]
        let path = file.canonicalize().unwrap();
        let absolute = path.to_string_lossy().replace('\\', "/");
        for link in [absolute.as_str(), "/workspace/Check 日本/file 雪.txt"] {
            let (chosen, _, size) = locate(&fixture.0, root, link).unwrap();
            assert_eq!(chosen.name, "file 雪.txt");
            assert_eq!(size, 6);
        }
    }

    #[test]
    fn rejects_hard_linked_files() {
        let fixture = Fixture::new();
        let root = Path::new("account/workspace");
        let target = fixture.0.join("outside.txt");
        fs::write(&target, "private").unwrap();
        fs::hard_link(target, fixture.0.join(root).join("linked.txt")).unwrap();
        assert!(locate(&fixture.0, root, "/workspace/linked.txt").is_none());
    }

    #[tokio::test]
    async fn local_previews_and_downloads_are_bounded_and_session_scoped() {
        let fixture = Fixture::new();
        let root = PathBuf::from("account/workspace");
        let source = fixture.0.join(&root).join("sample.mp4");
        fs::write(&source, b"0123456789").unwrap();
        File::create(fixture.0.join(&root).join("large.pdf"))
            .unwrap()
            .set_len(INLINE_LIMIT + 1)
            .unwrap();
        let files = LocalFiles::default();
        let owner = HeaderValue::from_static("ngertiin_session=owner");
        let other = HeaderValue::from_static("ngertiin_session=other");
        let session = CancellationToken::new();
        let prepare = |path: &str, action| {
            files.prepare(
                fixture.0.clone(),
                root.clone(),
                FileRequest {
                    path: path.to_owned(),
                    action,
                },
                owner.clone(),
                session.clone(),
            )
        };
        let preview = prepare("/workspace/sample.mp4", Action::Read)
            .await
            .unwrap();
        let payload: serde_json::Value =
            serde_json::from_slice(&to_bytes(preview.into_body(), 1024).await.unwrap()).unwrap();
        assert_eq!(
            payload,
            json!({"name": "sample.mp4", "size": 10, "data": STANDARD.encode("0123456789")})
        );
        let oversized = prepare("/workspace/large.pdf", Action::Read).await.unwrap();
        assert_eq!(oversized.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(
            prepare("/workspace/sample.mp4", Action::OpenHtml)
                .await
                .unwrap_err(),
            StatusCode::UNSUPPORTED_MEDIA_TYPE
        );

        let handle = prepare("/workspace/sample.mp4", Action::Prepare)
            .await
            .unwrap();
        let payload: serde_json::Value =
            serde_json::from_slice(&to_bytes(handle.into_body(), 1024).await.unwrap()).unwrap();
        let id: Uuid = serde_json::from_value(payload["fileId"].clone()).unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(header::RANGE, HeaderValue::from_static("bytes=3-5"));
        let stream = files
            .serve(
                id,
                &owner,
                &Method::GET,
                &headers,
                false,
                CancellationToken::new(),
            )
            .await
            .unwrap();
        assert_eq!(stream.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(stream.headers()[header::CONTENT_RANGE], "bytes 3-5/10");
        assert_eq!(stream.headers()[header::CONTENT_TYPE], "video/mp4");
        assert_eq!(to_bytes(stream.into_body(), 10).await.unwrap(), "345");
        assert_eq!(
            files
                .serve(
                    id,
                    &other,
                    &Method::GET,
                    &headers,
                    false,
                    CancellationToken::new()
                )
                .await
                .unwrap_err(),
            StatusCode::NOT_FOUND
        );
        headers.insert(header::RANGE, HeaderValue::from_static("bytes=0-1,3-4"));
        let invalid = files
            .serve(
                id,
                &owner,
                &Method::GET,
                &headers,
                false,
                CancellationToken::new(),
            )
            .await
            .unwrap();
        assert_eq!(invalid.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        headers.clear();
        let download = files
            .serve(
                id,
                &owner,
                &Method::GET,
                &headers,
                true,
                CancellationToken::new(),
            )
            .await
            .unwrap();
        assert_eq!(
            download.headers()[header::CONTENT_DISPOSITION],
            "attachment; filename=\"sample.mp4\"; filename*=UTF-8''sample%2Emp4"
        );
        assert_eq!(
            to_bytes(download.into_body(), 10).await.unwrap(),
            "0123456789"
        );
        fs::rename(&source, source.with_extension("old")).unwrap();
        fs::write(&source, b"different file").unwrap();
        assert_eq!(
            files
                .serve(
                    id,
                    &owner,
                    &Method::GET,
                    &headers,
                    false,
                    CancellationToken::new()
                )
                .await
                .unwrap_err(),
            StatusCode::NOT_FOUND
        );
        fs::rename(source.with_extension("old"), source).unwrap();
        session.cancel();
        assert_eq!(
            files
                .serve(
                    id,
                    &owner,
                    &Method::GET,
                    &headers,
                    false,
                    CancellationToken::new()
                )
                .await
                .unwrap_err(),
            StatusCode::NOT_FOUND
        );
    }
}
