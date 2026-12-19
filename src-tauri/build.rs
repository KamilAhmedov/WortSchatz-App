fn main() {
    // the exe's own icon is compiled in from here: rebuild it when the picture changes
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/128x128.png");
    tauri_build::build()
}
