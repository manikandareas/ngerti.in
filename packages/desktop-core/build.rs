fn main() {
    #[cfg(feature = "host")]
    build_host();
}

#[cfg(feature = "host")]
fn build_host() {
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
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        println!("cargo:rerun-if-changed=src/native_control/atspi.c");
        let atspi = pkg_config::Config::new()
            .probe("atspi-2")
            .expect("libatspi2.0-dev");
        cc::Build::new()
            .includes(atspi.include_paths)
            .file("src/native_control/atspi.c")
            .compile("desktop_accessibility");
        println!("cargo:rerun-if-changed=src/native_control/screen/pipewire.c");
        let mut capture = cc::Build::new();
        for package in ["gstreamer-app-1.0", "gstreamer-video-1.0"] {
            let library = pkg_config::Config::new()
                .probe(package)
                .expect("libgstreamer-plugins-base1.0-dev");
            capture.includes(library.include_paths);
        }
        capture
            .file("src/native_control/screen/pipewire.c")
            .compile("desktop_pipewire");
    }
}
