//! Workspace-hosted, content-addressed WebP portraits only. The public route is
//! outside /_workspace. Keep the workspace client's TLS pinning and redirect policy.
use super::Workspace;
use ring::digest::{SHA256, digest};
use std::{io::Read, sync::Arc, time::Duration};

fn uploaded_hash<'a>(base: &str, url: &'a str) -> Option<&'a str> {
    let origin = base.strip_suffix("/_workspace")?;
    let (owner, file) = url
        .strip_prefix(origin)?
        .strip_prefix("/avatars/")?
        .split_once('/')?;
    let hash = file.strip_suffix(".webp")?;
    let hex = |value: &str| {
        value
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    };
    (owner.len() == 24 && hash.len() == 64 && hex(owner) && hex(hash)).then_some(hash)
}

fn verified(bytes: &[u8], expected: &str) -> bool {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    bytes.starts_with(b"RIFF")
        && bytes.get(8..12) == Some(b"WEBP")
        && expected.len() == 64
        && digest(&SHA256, bytes)
            .as_ref()
            .iter()
            .flat_map(|b| [HEX[(b >> 4) as usize], HEX[(b & 15) as usize]])
            .eq(expected.bytes())
}

impl Workspace {
    pub(crate) fn hosted_portrait(&self, url: &str) -> bool {
        url.len() <= 2048 && uploaded_hash(&self.base, url).is_some()
    }

    pub(crate) fn portrait_bytes(&self, url: &str, limit: usize) -> Option<Arc<[u8]>> {
        let expected = uploaded_hash(&self.base, url)?;
        let response = self
            .execute(
                self.client
                    .get(url)
                    .timeout(Duration::from_secs(6))
                    .header("Accept", "image/webp"),
            )
            .ok()?;
        if response.status() != 200
            || response.content_length().is_some_and(|n| n > limit as u64)
            || response
                .headers()
                .get("content-type")?
                .to_str()
                .ok()?
                .split(';')
                .next()?
                .trim()
                != "image/webp"
        {
            return None;
        }
        let mut bytes = Vec::new();
        self.read_body(response)
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        (bytes.len() <= limit && verified(&bytes, expected)).then(|| Arc::from(bytes))
    }
}

pub(crate) const PHOTO_LIMITS: rune::ImageLimits = rune::ImageLimits::new()
    .with_max_encoded_bytes(25 * 1024 * 1024)
    .with_first_frame_only(true)
    .with_max_pixels(8192 * 8192)
    .with_max_alloc(256 * 1024 * 1024)
    .with_max_source_side(8192);

impl Workspace {
    // Use the very same bytes the user reviewed. No filename, EXIF metadata
    // or pixels outside the crop are part of the upload.
    pub(crate) fn upload_picture(
        &self,
        team: Option<&str>,
        bytes: Arc<[u8]>,
        crop: rune::CropRect,
    ) -> anyhow::Result<serde_json::Value> {
        let route = match team {
            Some(id) => {
                self.check_team(id)?;
                format!("/teams/{id}/avatar")
            }
            None => "/auth/me/avatar".to_owned(),
        };
        let data = self.wait(async {
            rune::crop_and_encode(
                bytes,
                Some(crop),
                512,
                rune::EncodeFormat::Webp,
                PHOTO_LIMITS,
            )
            .await
            .map_err(|_| anyhow::anyhow!("Could not prepare the photo"))
        })?;
        anyhow::ensure!(data.len() <= 2 * 1024 * 1024, "Photo is too large");
        let url = desktop_core::transport::workspace_url(self.conversation_origin(), &route)?;
        let request = self
            .client
            .put(url)
            .header("x-ngertiin-client", "workspace")
            .header("Content-Type", "application/octet-stream")
            .body(data);
        self.invalidate_reads();
        let response = self.execute(request);
        self.invalidate_reads();
        self.json(self.checked(response?)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_exact_hosted_avatar_paths_and_content_are_accepted() {
        let base = "https://127.0.0.1:2333/_workspace";
        let bytes = b"RIFFxxxxWEBP";
        let hash = digest(&SHA256, bytes)
            .as_ref()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        let url = format!(
            "https://127.0.0.1:2333/avatars/{}/{hash}.webp",
            "a".repeat(24)
        );
        assert_eq!(uploaded_hash(base, &url), Some(hash.as_str()));
        assert!(verified(bytes, &hash));
        assert!(!verified(bytes, ""));
        assert!(!verified(b"RIFFyyyyWEBP", &hash));
        for bad in [
            url.replace("2333", "2333.evil.test"),
            url.replace("127.0.0.1", "localhost"),
            url.replace("https:", "http:"),
            url.replace("https://", "https://user@"),
            url.replace("/avatars/", "/avatars/../"),
            url.replace("/avatars/", "/avatars/%2f"),
            url.replace(&"a".repeat(24), &"A".repeat(24)),
            url.replace(".webp", ".png"),
            format!("{url}?query"),
            format!("{url}#fragment"),
        ] {
            assert!(uploaded_hash(base, &bad).is_none());
        }
    }
}
