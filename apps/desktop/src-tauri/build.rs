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
}
