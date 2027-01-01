use super::{Export, LIMIT, stage};
use axum::{
    body::Body,
    http::{StatusCode, header},
    response::Response,
};
use futures_util::stream;
use serde_json::json;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::{fs, io};

#[test]
fn only_the_two_resource_ids_are_accepted() {
    let mut request = json!({"teamId": "a".repeat(24), "exportId": uuid::Uuid::new_v4()});
    assert!(Export::parse(request.to_string().as_bytes()).is_ok());
    for (key, value) in [
        ("url", "https://other.invalid/file"),
        ("path", "/tmp/unselected.zip"),
        ("teamId", "other"),
        ("exportId", "invalid"),
    ] {
        let mut changed = request.clone();
        changed[key] = value.into();
        assert!(Export::parse(changed.to_string().as_bytes()).is_err());
    }
    request["teamId"] = "/".repeat(24).into();
    assert!(Export::parse(request.to_string().as_bytes()).is_err());
}

fn zip(body: Body) -> Response {
    Response::builder()
        .header(header::CONTENT_TYPE, "application/zip")
        .body(body)
        .unwrap()
}

// A minimal empty ZIP with an end record split across response frames.
const END: &[u8] = b"PK\x05\x06\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0";

#[tokio::test]
async fn saving_replaces_the_selected_file_only_after_flush() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("export.zip");
    fs::write(&file, "previous").unwrap();
    let stream = stream::iter([Ok::<_, io::Error>(&END[..2]), Ok(&END[2..])]);
    let pending = stage(zip(Body::from_stream(stream)), &file, LIMIT)
        .await
        .unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"previous");
    pending.persist(&file).unwrap();
    assert_eq!(fs::read(&file).unwrap(), END);
    #[cfg(unix)]
    assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o077, 0);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[tokio::test]
async fn invalid_or_interrupted_downloads_leave_no_partial_or_changed_file() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("export.zip");
    fs::write(&file, "previous").unwrap();
    let broken = stream::iter([Ok(&END[..5]), Err(io::Error::other("interrupted"))]);
    let mut oversize = zip(Body::from(END));
    oversize
        .headers_mut()
        .insert(header::CONTENT_LENGTH, "500".parse().unwrap());
    let mut short = zip(Body::from(END));
    short
        .headers_mut()
        .insert(header::CONTENT_LENGTH, "23".parse().unwrap());
    let mut partial = zip(Body::from(END));
    *partial.status_mut() = StatusCode::PARTIAL_CONTENT;
    for (reply, expected) in [
        (Response::new(Body::from(END)), StatusCode::BAD_GATEWAY),
        (zip(Body::from_stream(broken)), StatusCode::BAD_GATEWAY),
        (zip(Body::from(&END[..21])), StatusCode::BAD_GATEWAY),
        (
            zip(Body::from([b"incomplete".as_slice(), END].concat())),
            StatusCode::BAD_GATEWAY,
        ),
        (zip(Body::from(vec![0; 25])), StatusCode::BAD_GATEWAY),
        (zip(Body::from(vec![0; 51])), StatusCode::PAYLOAD_TOO_LARGE),
        (oversize, StatusCode::PAYLOAD_TOO_LARGE),
        (short, StatusCode::BAD_GATEWAY),
        (partial, StatusCode::BAD_GATEWAY),
    ] {
        assert_eq!(stage(reply, &file, 50).await.unwrap_err(), expected);
    }
    drop(stage(zip(Body::from(END)), &file, LIMIT).await.unwrap());
    assert_eq!(fs::read(&file).unwrap(), b"previous");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}
