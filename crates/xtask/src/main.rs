//! Tasks of the repository. `cargo xtask` lists them.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, exit};
use std::thread;
use std::time::Instant;

#[cfg(windows)]
mod isolated;
#[allow(dead_code, reason = "only numbers are read here")]
#[path = "../../helper/src/json.rs"]
mod json;

const DIST: &str = "dist/extension";
const SETUP: &str = "dist/nahual-setup.exe";
const HELP: &str = "cargo xtask build       Builds the extension into dist/extension and its installer into dist/
cargo xtask check       Everything that has to pass before a commit
cargo xtask measure     Measures speed and memory, and writes docs/performance.md
cargo xtask package     Builds what is published, into dist/: the zip for the store and the installer for the release
cargo xtask isolated    Runs a command that cannot touch the clipboard of this computer";

fn main() {
  let args: Vec<String> = std::env::args().skip(1).collect();
  let passed = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
    ["build"] => build(),
    ["check"] => check(),
    ["measure"] => build() && isolated("node tests/perf/measure.mjs") == 0,
    ["package"] => build() && package(),
    ["isolated", ref command @ ..] if !command.is_empty() => exit(isolated(&quoted(command))),
    _ => {
      eprintln!("{HELP}");
      exit(2);
    }
  };
  exit(i32::from(!passed));
}

fn build() -> bool {
  together(&["node extension/build.mjs"])
}

fn check() -> bool {
  let start = Instant::now();
  let passed =
    together(&["cargo fmt --check", "npx tsc", "npx tsc -p tests", "npm test", "cargo clippy --all-targets -- -D warnings"])
      && build()
      && sizes()
      && together(&["cargo test"])
      && together(&["npm run e2e"]);
  println!("{} in {:.0?}", if passed { "Everything passes" } else { "Not ready" }, start.elapsed());
  passed
}

/// Runs commands at the same time and shows the output of the ones that fail.
fn together(commands: &[&str]) -> bool {
  thread::scope(|scope| {
    let running: Vec<_> = commands.iter().map(|command| scope.spawn(|| run(command))).collect();
    running.into_iter().map(|one| one.join().unwrap()).filter(|passed| !passed).count() == 0
  })
}

fn run(command: &str) -> bool {
  let start = Instant::now();
  let output = shell(command).output().expect("the shell starts");
  let passed = output.status.success();
  println!("{} {command} ({:.1?})", if passed { "ok  " } else { "FAIL" }, start.elapsed());
  if !passed {
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(&output.stdout).and_then(|()| out.write_all(&output.stderr));
  }
  passed
}

/// One line for the shell, where `|` and spaces inside an argument mean nothing.
fn quoted(args: &[&str]) -> String {
  let plain = |arg: &str| arg.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_./\\:=@,".contains(&c));
  let quote = |arg: &&str| if plain(arg) { arg.to_string() } else { format!("\"{arg}\"") };
  args.iter().map(quote).collect::<Vec<_>>().join(" ")
}

fn shell(command: &str) -> Command {
  let (program, flags): (_, &[&str]) = if cfg!(windows) { ("cmd", &["/d", "/c"]) } else { ("sh", &["-c"]) };
  let mut shell = Command::new(program);
  shell.args(flags).arg(command);
  shell
}

/// Every script and binary of the extension has a limit in `budgets.json`, in bytes.
fn sizes() -> bool {
  let text = fs::read_to_string("budgets.json").expect("budgets.json");
  let budgets = json::parse(&text).expect("budgets.json has names and numbers");
  let mut files: Vec<_> = fs::read_dir(DIST).expect(DIST).flatten().map(|file| file.path()).collect();
  files.sort();
  files.extend(Some(PathBuf::from(SETUP)).filter(|setup| setup.exists()));
  let mut passed = true;
  for file in files {
    let name = file.file_name().unwrap().to_str().unwrap();
    if !name.ends_with(".js") && !name.ends_with(".wasm") && !name.ends_with(".exe") {
      continue;
    }
    let size = file.metadata().unwrap().len();
    let budget = budgets.number(name).unwrap_or(0);
    passed &= size <= budget;
    println!("{} {name} {size} of {budget} bytes", if size <= budget { "ok  " } else { "FAIL" });
  }
  passed
}

fn package() -> bool {
  let zip = concat!("dist/nahual-", env!("CARGO_PKG_VERSION"), ".zip");
  let _ = fs::remove_file(zip);
  // The one of Windows writes zip files; the one of Git, which may come first, does not.
  let program = if cfg!(windows) { r"C:\Windows\System32\tar.exe" } else { "bsdtar" };
  // By name: with `.` the manifest would be `./manifest.json`, and the store looks for it at the root.
  let names = fs::read_dir(DIST).expect(DIST).flatten().map(|file| file.file_name()).filter(|name| name != "manifest.json");
  let passed = Command::new(program)
    .args(["-a", "-c", "-f", zip, "-C", "dist/store", "manifest.json", "-C", "../extension"])
    .args(names)
    .status()
    .is_ok_and(|s| s.success());
  println!("{} {zip}", if passed { "ok  " } else { "FAIL" });
  if passed && fs::exists(SETUP).unwrap_or(false) {
    println!("     The release needs this same {SETUP}: the extension refuses any other. See docs/chrome-web-store.md");
  }
  passed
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
  shell(command).status().ok().and_then(|status| status.code()).unwrap_or(1)
}
