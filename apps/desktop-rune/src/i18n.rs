//! Only UI copy is translated. User content always passes through unchanged.
use std::{
    collections::HashMap,
    sync::{
        OnceLock,
        atomic::{AtomicUsize, Ordering},
    },
};
pub const LANGUAGES: [(&str, &str); 8] = [
    ("en", "English"),
    ("zh-TW", "繁體中文"),
    ("zh-CN", "简体中文"),
    ("ja", "日本語"),
    ("ko", "한국어"),
    ("th", "ไทย"),
    ("id", "Bahasa Indonesia"),
    ("es", "Español"),
];
static LANGUAGE: AtomicUsize = AtomicUsize::new(0);
static MESSAGES: [OnceLock<HashMap<String, String>>; LANGUAGES.len()] =
    [const { OnceLock::new() }; LANGUAGES.len()];
pub fn current() -> usize {
    LANGUAGE.load(Ordering::Relaxed)
}
fn locale(tag: &str) -> usize {
    let lower = tag.to_ascii_lowercase().replace('_', "-");
    let mut parts = lower.split(['-', '.']);
    let lang = parts.next().unwrap_or_default();
    if lang == "zh" {
        return if parts.any(|part| matches!(part, "tw" | "hk" | "mo" | "hant")) {
            1
        } else {
            2
        };
    }
    LANGUAGES
        .iter()
        .position(|(code, _)| *code == lang)
        .unwrap_or_default()
}
pub fn load(tag: &str) -> usize {
    let index = locale(tag);
    if index > 0 {
        MESSAGES[index].get_or_init(|| {
            macro_rules! dictionary {
                ($lang:literal) => {
                    include_str!(concat!("../../web/src/i18n/locales/", $lang, ".json"))
                };
            }
            let json = match index {
                1 => dictionary!("zh-TW"),
                2 => dictionary!("zh-CN"),
                3 => dictionary!("ja"),
                4 => dictionary!("ko"),
                5 => dictionary!("th"),
                6 => dictionary!("id"),
                7 => dictionary!("es"),
                _ => unreachable!(),
            };
            serde_json::from_str(json).expect("Invalid workspace locale dictionary")
        });
    }
    index
}
pub fn select(index: usize) {
    LANGUAGE.store(index, Ordering::Relaxed);
}
pub fn tr(key: &'static str) -> &'static str {
    MESSAGES[current()]
        .get()
        .and_then(|dict| dict.get(key))
        .map(String::as_str)
        .unwrap_or_else(|| key.split_once('|').map_or(key, |pair| pair.0))
}
#[test]
fn all_workspace_locales_resolve_and_keep_placeholders() {
    assert_eq!(locale("zh-Hant-HK"), 1);
    assert_eq!(locale("zh-Hans"), 2);
    assert_eq!(locale("id_ID.UTF-8"), 6);
    assert_eq!(locale("unknown"), 0);
    for (i, (code, _)) in LANGUAGES.iter().enumerate().skip(1) {
        assert_eq!(load(code), i);
        let dict = MESSAGES[i].get().unwrap();
        assert!(!dict["Settings"].is_empty());
        assert!(dict["Close {name}"].contains("{name}"));
    }
    assert_eq!(tr("Open|state"), "Open");
}
