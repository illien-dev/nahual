//! Installs for real, in a temporary folder but with the real registry keys, and leaves nothing behind.
#![cfg(windows)]
mod common;

use std::path::PathBuf;
use std::process::{Command, Stdio};

use common::*;

const EDGE: &str = r"HKCU\Software\Microsoft\Edge\NativeMessagingHosts\nahual.helper";

#[test]
fn installs_updates_and_leaves_nothing_behind() {
  let Some(app) = Installed::new() else { return };
  let folder = app.folder();
  let exe = folder.join("nahual-helper.exe");

  app.silent(&["--silent"]);
  let manifest = PathBuf::from(registry(CHROME, None).expect("registered for Chrome and Brave"));
  assert_eq!(registry(EDGE, None).as_deref(), manifest.to_str());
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
  assert_eq!(registry(UNINSTALL, Some("UninstallString")).unwrap(), format!("{quoted} --uninstall"));
  assert_eq!(registry(UNINSTALL, Some("QuietUninstallString")).unwrap(), format!("{quoted} --uninstall --silent"));
  assert_eq!(registry(UNINSTALL, Some("DisplayVersion")).unwrap(), env!("CARGO_PKG_VERSION"));

  // The browser starts the installed copy, which stays open while it is replaced.
  let mut host = Command::new(&exe).arg(ORIGIN).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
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
  let status =
    Command::new(&exe).args(["--uninstall", "--silent"]).env("LOCALAPPDATA", &app.0.0).env("TMP", &app.0.0).status().unwrap();
  assert!(status.success());
  for key in [CHROME, EDGE, UNINSTALL] {
    assert_eq!(registry(key, None), None, "{key}");
  }
  assert!(!folder.exists());
  assert!(!app.0.0.join("Nahual").exists());

  app.silent(&["--uninstall", "--silent"]);
}

#[test]
fn removes_itself_when_the_temporary_folder_cannot_be_used() {
  let Some(app) = Installed::new() else { return };
  app.silent(&["--silent"]);
  let nowhere = app.0.0.join("missing");
  let status = Command::new(app.folder().join("nahual-helper.exe"))
    .args(["--uninstall", "--silent"])
    .env("LOCALAPPDATA", &app.0.0)
    .env("TMP", &nowhere)
    .env("TEMP", &nowhere)
    .status()
    .unwrap();
  assert!(status.success());
  assert!(!app.folder().exists());
  assert_eq!(registry(UNINSTALL, None), None);
}
