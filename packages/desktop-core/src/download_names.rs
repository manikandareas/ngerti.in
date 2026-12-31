//! Some WebKitGTK versions replace spaces with underscores even when the
//! workspace supplied an RFC 5987 name. Restore just those spaces for the
//! matching response. Unrelated downloads retain the webview's suggestion.
use axum::http::{HeaderMap, Uri, header};
use percent_encoding::percent_decode_str;
use sha2::{Digest, Sha256};
use std::{collections::VecDeque, sync::Mutex, time::Instant};
use tokio_util::sync::CancellationToken;

struct Entry {
    key: [u8; 32],
    name: String,
    created: Instant,
}

#[derive(Default)]
pub struct DownloadNames(Mutex<VecDeque<Entry>>);

impl DownloadNames {
    pub fn clear(&self) {
        if let Ok(mut entries) = self.0.lock() {
            entries.clear();
        }
    }

    pub(crate) fn remember(&self, uri: &Uri, headers: &HeaderMap, scope: &CancellationToken) {
        let Some(key) = uri.path_and_query() else {
            return;
        };
        let Some(name) = headers
            .get(header::CONTENT_DISPOSITION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.rsplit_once("; filename*=UTF-8''"))
            .and_then(|(_, encoded)| percent_decode_str(encoded).decode_utf8().ok())
            .filter(|name| name.contains(' ') && name.len() <= 1024)
        else {
            return;
        };
        if name.contains(['/', '\\', ':']) || name.chars().any(char::is_control) {
            return;
        }
        if let Ok(mut entries) = self.0.lock() {
            // Serialize with clear() so a response finishing after a scope
            // change cannot restore metadata from the previous workspace.
            if scope.is_cancelled() {
                return;
            }
            if entries.len() >= 32 {
                entries.pop_front();
            }
            entries.push_back(Entry {
                key: Sha256::digest(key.as_str()).into(),
                name: name.into_owned(),
                created: Instant::now(),
            });
        }
    }

    pub fn take(&self, url: &url::Url, suggested: &str) -> Option<String> {
        use url::Position::{AfterQuery, BeforePath};
        let key: [u8; 32] = Sha256::digest(&url[BeforePath..AfterQuery]).into();
        let mut entries = self.0.lock().ok()?;
        entries.retain(|entry| entry.created.elapsed().as_secs() < 30);
        let index = entries.iter().rposition(|entry| entry.key == key)?;
        let name = entries.remove(index)?.name;
        (name.replace(' ', "_") == suggested).then_some(name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_restore_spaces_from_the_same_download() {
        let registry = DownloadNames::default();
        let scope = CancellationToken::new();
        let uri = Uri::from_static("/_workspace/file-bytes/a?fileId=3");
        let url = url::Url::parse("http://localhost/_workspace/file-bytes/a?fileId=3").unwrap();
        let mut other = url.clone();
        other.set_query(Some("fileId=4"));
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONTENT_DISPOSITION,
            "attachment; filename=\"File _\"; filename*=UTF-8''File%20%E9%9B%AA.txt"
                .parse()
                .unwrap(),
        );
        registry.remember(&uri, &headers, &scope);
        assert_eq!(registry.take(&other, "File_雪.txt"), None);
        assert_eq!(
            registry.take(&url, "File_雪.txt").as_deref(),
            Some("File 雪.txt")
        );
        assert_eq!(registry.take(&url, "File_雪.txt"), None);
        registry.remember(&uri, &headers, &scope);
        assert_eq!(registry.take(&url, "Another.txt"), None);
        registry.remember(&uri, &headers, &scope);
        scope.cancel();
        registry.clear();
        registry.remember(&uri, &headers, &scope);
        assert_eq!(registry.take(&url, "File_雪.txt"), None);

        let scope = CancellationToken::new();
        headers.insert(
            header::CONTENT_DISPOSITION,
            "attachment; filename*=UTF-8''bad%20%2Ffile"
                .parse()
                .unwrap(),
        );
        registry.remember(&uri, &headers, &scope);
        assert_eq!(registry.take(&url, "bad_/file"), None);
    }
}
