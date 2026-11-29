fn main() {
    // The context macro embeds decoded icon bytes; track the source assets too.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
