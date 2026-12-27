fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/website/prompt.m");
        println!("cargo:rustc-link-lib=framework=Carbon");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=Security");
        println!("cargo:rustc-link-lib=framework=LocalAuthentication");
        cc::Build::new()
            .file("src/website/prompt.m")
            .flag("-fobjc-arc")
            .compile("website_prompt");
        println!("cargo:rerun-if-changed=src/process_table.c");
        cc::Build::new()
            .file("src/process_table.c")
            .compile("process_table");
    }
    tauri_build::build();
    // tauri-winres attaches the Common Controls v6 manifest only to binaries.
    // The library test harness also links TaskDialogIndirect and needs it.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        let dir = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        std::fs::copy(
            dir.join("resource.lib"),
            dir.join("ngertiin_test_manifest.lib"),
        )
        .expect("The Tauri Windows manifest must be available to library tests");
        println!("cargo:rustc-link-search=native={}", dir.display());
    }
}
