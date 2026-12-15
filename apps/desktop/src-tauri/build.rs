fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/process_table.c");
        cc::Build::new()
            .file("src/process_table.c")
            .compile("process_table");
    }
    tauri_build::build();
}
