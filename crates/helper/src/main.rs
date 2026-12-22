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
mod host;

#[cfg(windows)]
fn main() {
  let first = std::env::args().nth(1).unwrap_or_default();
  if first.starts_with("chrome-extension://") {
    host::run(&first);
  }
}

#[cfg(not(windows))]
fn main() {
  eprintln!("The helper only exists for Windows.");
}
