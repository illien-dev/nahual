//! One program with two jobs. The browser starts it to put an image on the clipboard as a real file; a person starts it
//! to install it. Nothing stays running in between.
#![cfg_attr(windows, windows_subsystem = "windows")]

mod base64;
mod file;
mod json;
mod name;

#[cfg(windows)]
mod clipboard;
#[cfg(windows)]
mod draw;
#[cfg(windows)]
mod host;
#[cfg(windows)]
mod install;
#[cfg(windows)]
mod registry;
#[cfg(windows)]
mod strings;
#[cfg(windows)]
mod window;

#[cfg(windows)]
fn main() {
  use window::State;

  let args: Vec<String> = std::env::args().skip(1).collect();
  let has = |flag: &str| args.iter().any(|arg| arg == flag);
  if let Some(origin) = args.first().filter(|arg| arg.starts_with("chrome-extension://")) {
    return host::run(origin);
  }
  if has("--silent") {
    let result = if has("--uninstall") { install::uninstall() } else { install::install() };
    std::process::exit(i32::from(result.is_err()));
  }
  // An older version is replaced as if there were none.
  let installed = install::installed_version().is_some_and(|version| !install::is_newer_than(&version));
  window::run(if installed || has("--uninstall") { State::Installed } else { State::Ready });
}

#[cfg(not(windows))]
fn main() {
  eprintln!("The helper only exists for Windows.");
}
