//! Tasks of the repository: `cargo xtask <task>`.

use std::process::exit;

#[cfg(windows)]
mod isolated;

fn main() {
  let args: Vec<String> = std::env::args().skip(1).collect();
  match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
    ["isolated", ref command @ ..] if !command.is_empty() => exit(isolated(&command.join(" "))),
    _ => {
      eprintln!("cargo xtask isolated <command>    Runs it without touching the clipboard of this computer");
      exit(2);
    }
  }
}

/// Tests look for `NAHUAL_ISOLATED` before copying anything.
#[cfg(windows)]
fn isolated(command: &str) -> i32 {
  if isolated::has_own_clipboard() {
    return isolated::run_unseen(&format!("cmd /d /c {command}")) as i32;
  }
  isolated::run(&format!("cmd /d /c set NAHUAL_ISOLATED=1&& {command}")) as i32
}

/// Only the helper for Windows writes on the clipboard of the system.
#[cfg(not(windows))]
fn isolated(command: &str) -> i32 {
  let status = std::process::Command::new("sh").args(["-c", command]).status();
  status.ok().and_then(|status| status.code()).unwrap_or(1)
}
