#[cfg(windows)]
mod isolated;

fn main() {
  let mut args = std::env::args().skip(1);
  match args.next().as_deref() {
    #[cfg(windows)]
    Some("isolated") => {
      assert!(!isolated::has_own_clipboard(), "already isolated");
      let command: Vec<_> = args.collect();
      std::process::exit(isolated::run(&format!("cmd /d /c {}", command.join(" "))) as i32);
    }
    _ => {
      eprintln!("cargo xtask isolated <command>");
      std::process::exit(2);
    }
  }
}
