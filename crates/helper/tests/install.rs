//! Installs for real, in a folder and registry keys of its own, and leaves nothing behind.
#![cfg(windows)]
mod common;

use std::path::PathBuf;
use std::process::{Command, Stdio};

use common::*;

const EDGE: &str = r"Software\Microsoft\Edge\NativeMessagingHosts\nahual.helper";

#[test]
fn installs_updates_and_leaves_nothing_behind() {
  let app = Installed::new();
  let folder = app.folder();
  let exe = folder.join("nahual-helper.exe");

  app.silent(&["--silent"]);
  let manifest = PathBuf::from(app.registry(CHROME, None).expect("registered for Chrome and Brave"));
  assert_eq!(app.registry(EDGE, None).as_deref(), manifest.to_str());
  assert_eq!(manifest.parent().unwrap(), folder);
  let text = std::fs::read_to_string(&manifest).unwrap();
  for part in [
    r#""name":"nahual.helper""#,
    r#""type":"stdio""#,
    r#""path":"nahual-helper.exe""#,
    &format!(r#""allowed_origins":["{ORIGIN}"]"#),
  ] {
    assert!(text.contains(part), "{part} in {text}");
  }
  let quoted = format!("\"{}\"", exe.display());
  assert_eq!(app.registry(UNINSTALL, Some("UninstallString")).unwrap(), format!("{quoted} --uninstall"));
  assert_eq!(app.registry(UNINSTALL, Some("QuietUninstallString")).unwrap(), format!("{quoted} --uninstall --silent"));
  assert_eq!(app.registry(UNINSTALL, Some("DisplayVersion")).unwrap(), env!("CARGO_PKG_VERSION"));

  // The browser starts the installed copy, which stays open while it is replaced.
  let mut host = app.0.isolate(&mut Command::new(&exe)).arg(ORIGIN).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
  app.silent(&["--silent"]);
  use std::io::Write;
  host.stdin.take().unwrap().write_all(&frames(&[r#"{"op":"hello"}"#.into()])).unwrap();
  let answer = host.wait_with_output().unwrap().stdout;
  assert!(String::from_utf8_lossy(&answer).contains(r#""ok":true"#));
  app.silent(&["--silent"]);
  let mut names: Vec<_> = std::fs::read_dir(&folder).unwrap().map(|f| f.unwrap().file_name()).collect();
  names.sort();
  assert_eq!(names, ["nahual-helper.exe", "nahual.helper.json"], "no leftovers of the previous one");

  // Windows runs the installed program to remove it.
  std::fs::create_dir_all(app.0.clip().join("1")).unwrap();
  std::fs::write(app.0.clip().join("1").join("a.png"), "a").unwrap();
  let status = app.0.isolate(&mut Command::new(&exe)).args(["--uninstall", "--silent"]).env("TMP", &app.0.0).status().unwrap();
  assert!(status.success());
  for key in [CHROME, EDGE, UNINSTALL] {
    assert_eq!(app.registry(key, None), None, "{key}");
  }
  assert!(!folder.exists());
  assert!(!app.0.0.join("Nahual").exists());

  app.silent(&["--uninstall", "--silent"]);
}

#[test]
fn removes_itself_when_the_temporary_folder_cannot_be_used() {
  let app = Installed::new();
  app.silent(&["--silent"]);
  let nowhere = app.0.0.join("missing");
  let status = app
    .0
    .isolate(&mut Command::new(app.folder().join("nahual-helper.exe")))
    .args(["--uninstall", "--silent"])
    .env("TMP", &nowhere)
    .env("TEMP", &nowhere)
    .status()
    .unwrap();
  assert!(status.success());
  assert!(!app.folder().exists());
  assert_eq!(app.registry(UNINSTALL, None), None);
}

/// The program as the browser leaves it in the folder of downloads.
fn downloaded(app: &Installed) -> PathBuf {
  let setup = app.0.0.join("nahual-setup.exe");
  std::fs::copy(env!("CARGO_BIN_EXE_nahual-helper"), &setup).unwrap();
  std::fs::write(format!("{}:Zone.Identifier", setup.display()), "[ZoneTransfer]\r\nZoneId=3\r\n").unwrap();
  setup
}

#[test]
fn what_is_installed_is_no_longer_a_download() {
  let app = Installed::new();
  let setup = downloaded(&app);
  assert!(app.0.isolate(&mut Command::new(&setup)).arg("--silent").status().unwrap().success());
  let installed = app.folder().join("nahual-helper.exe");
  assert_eq!(std::fs::read(&installed).unwrap(), std::fs::read(&setup).unwrap());
  let mark = std::fs::read(format!("{}:Zone.Identifier", installed.display()));
  assert!(mark.is_err(), "Windows would ask again before removing it");
}

#[test]
fn never_loads_libraries_from_the_folder_of_downloads() {
  let app = Installed::new();
  let setup = downloaded(&app);
  for name in ["dwmapi", "gdiplus", "comctl32", "uxtheme", "version", "shell32", "ole32"] {
    std::fs::write(app.0.0.join(format!("{name}.dll")), "not a library").unwrap();
  }
  let mut child = app.0.isolate(&mut Command::new(&setup)).arg("--silent").spawn().unwrap();
  // A library that is not valid opens a message that waits for the person.
  let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
  while child.try_wait().unwrap().is_none() && std::time::Instant::now() < end {
    std::thread::sleep(std::time::Duration::from_millis(20));
  }
  let _ = child.kill();
  assert!(child.wait().unwrap().success());
}
