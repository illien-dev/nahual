fn main() {
  #[cfg(windows)]
  {
    println!("cargo:rerun-if-changed=app.ico");
    println!("cargo:rerun-if-changed=app.manifest");
    let part = |name| std::env::var(format!("CARGO_PKG_VERSION_{name}")).unwrap();
    let numbers = format!("NUMBERS={},{},{},0", part("MAJOR"), part("MINOR"), part("PATCH"));
    let text = format!("TEXT=\"{}\"", std::env::var("CARGO_PKG_VERSION").unwrap());
    embed_resource::compile("app.rc", [numbers, text]).manifest_required().unwrap();
  }
}
