use desktop_core::linux_portal::ID;

#[test]
fn portal_id_describes_the_installed_app() {
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    assert_eq!(config["identifier"], ID);
    assert!(ashpd::AppID::try_from(ID).is_ok());
    let entry = format!("{ID}.desktop");
    let path = format!("/usr/share/applications/{entry}");
    assert_eq!(
        config["bundle"]["linux"]["deb"]["files"][path],
        format!("assets/{entry}")
    );
    let metadata = include_str!("../assets/in.ngertiin.desktop.tauri.desktop");
    assert!(metadata.lines().any(|s| s == "Exec=ngertiin-desktop"));
    assert!(metadata.lines().any(|s| s == "NoDisplay=true"));
}
