//! Copies the program, tells the browsers where it is and adds it to the installed apps. Only for the current user.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::host;
use crate::name::{HOST, NAME, ORIGIN, VERSION};
use crate::registry::Key;
use crate::strings::strings;

const EXE: &str = "nahual-helper.exe";
/// Chrome's key is also the one of Brave and other browsers based on Chromium. Edge has its own.
const BROWSERS: [&str; 2] = [r"Software\Google\Chrome\NativeMessagingHosts", r"Software\Microsoft\Edge\NativeMessagingHosts"];
const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";

fn folder() -> io::Result<PathBuf> {
  let local = std::env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?;
  Ok(Path::new(&local).join("Programs").join(NAME))
}

/// The version that is installed, if any.
pub fn installed_version() -> Option<String> {
  let version = Key::open(&format!(r"{UNINSTALL}\{NAME}"))?.text("DisplayVersion")?;
  folder().ok()?.join(EXE).exists().then_some(version)
}

/// Whether this program would replace what is installed with something newer.
pub fn is_newer_than(installed: &str) -> bool {
  let parts = |version: &str| version.split('.').map(|n| n.parse().unwrap_or(0)).collect::<Vec<u32>>();
  parts(VERSION) > parts(installed)
}

pub fn install() -> io::Result<()> {
  let folder = folder()?;
  fs::create_dir_all(&folder)?;
  let exe = folder.join(EXE);
  let this = std::env::current_exe()?;
  if this != exe {
    set_aside(&exe)?;
    // Only the content: a copy would keep the mark of a downloaded file, and Windows would ask again before removing it.
    fs::write(&exe, fs::read(&this)?)?;
  }

  let manifest = folder.join(format!("{HOST}.json"));
  let description = "Copies images as files";
  fs::write(
    &manifest,
    format!(r#"{{"name":"{HOST}","description":"{description}","path":"{EXE}","type":"stdio","allowed_origins":["{ORIGIN}"]}}"#),
  )?;
  for browser in BROWSERS {
    Key::create(&format!(r"{browser}\{HOST}"))?.set_text("", &manifest.to_string_lossy())?;
  }

  let entry = Key::create(&format!(r"{UNINSTALL}\{NAME}"))?;
  let command = format!("\"{}\" --uninstall", exe.display());
  for (value, text) in [
    ("DisplayName", strings().product),
    ("DisplayVersion", VERSION),
    ("Publisher", NAME),
    ("DisplayIcon", &exe.to_string_lossy()),
    ("InstallLocation", &folder.to_string_lossy()),
    ("UninstallString", &command),
    ("QuietUninstallString", &format!("{command} --silent")),
  ] {
    entry.set_text(value, text)?;
  }
  entry.set_number("EstimatedSize", (fs::metadata(&exe)?.len() / 1024) as u32)?;
  entry.set_number("NoModify", 1)?;
  entry.set_number("NoRepair", 1)
}

/// Removes everything that was installed or copied. What is already gone is not an error. Windows keeps it in its list
/// until the end, so a removal that fails can be tried again.
pub fn uninstall() -> io::Result<()> {
  for browser in BROWSERS {
    Key::delete(&format!(r"{browser}\{HOST}"));
  }
  let folder = folder()?;
  if folder.exists() {
    set_aside(&folder.join(EXE))?;
    fs::remove_dir_all(folder)?;
  }
  if let Some(clip) = host::clip_dir() {
    let _ = fs::remove_dir_all(&clip);
    let _ = clip.parent().map(fs::remove_dir);
  }
  Key::delete(&format!(r"{UNINSTALL}\{NAME}"));
  Ok(())
}

/// Frees the place of the program. Windows does not delete a program that is running, not even itself, but it can be
/// moved inside the same disk: to the temporary folder or, when that one is somewhere else, to the one of the programs
/// of the person. It never leaves more than one there.
fn set_aside(exe: &Path) -> io::Result<()> {
  if !exe.exists() || fs::remove_file(exe).is_ok() {
    return Ok(());
  }
  let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
  let mut result = Err(io::ErrorKind::ResourceBusy.into());
  for folder in [Some(std::env::temp_dir()), local].into_iter().flatten() {
    let aside = (0..100).map(|n| folder.join(format!("nahual-helper-{n}.old")));
    let Some(free) = aside.into_iter().find(|path| !path.exists() || fs::remove_file(path).is_ok()) else { continue };
    result = fs::rename(exe, free);
    if result.is_ok() {
      break;
    }
  }
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn versions_are_compared_by_number() {
    assert!(!is_newer_than(VERSION));
    assert!(is_newer_than("0.0.99"));
    assert!(!is_newer_than("10.0.0"));
  }
}
