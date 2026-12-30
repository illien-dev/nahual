//! Runs the real program away from the person using this computer: its own folders, clipboard and registry keys.
#![allow(dead_code)]

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard};

use windows_sys::Win32::System::DataExchange::*;
use windows_sys::Win32::System::Memory::*;
use windows_sys::Win32::UI::Shell::DragQueryFileW;

pub const ORIGIN: &str = "chrome-extension://bkcmjjhlipfhbcfelcbkcnbeeiniebcl/";
const CF_HDROP: u32 = 15;

#[path = "../../../xtask/src/isolated.rs"]
mod isolated;

/// Holds the private clipboard. Gives nothing in the test the person started, which runs again in private instead.
pub fn private_clipboard() -> Option<MutexGuard<'static, ()>> {
  again(isolated::has_own_clipboard, isolated::run)
}

/// The same for tests that open windows, which are drawn where nobody sees them.
pub fn unseen_desktop() -> Option<MutexGuard<'static, ()>> {
  again(isolated::is_unseen, isolated::run_unseen)
}

fn again(ready: fn() -> bool, run: fn(&str) -> u32) -> Option<MutexGuard<'static, ()>> {
  static ONE_BY_ONE: Mutex<()> = Mutex::new(());
  let guard = ONE_BY_ONE.lock().unwrap_or_else(|e| e.into_inner());
  // Asked in turn: while another test starts its private copy, this whole process seems to be private too.
  if ready() {
    return Some(guard);
  }
  let thread = std::thread::current();
  let test = thread.name().filter(|name| *name != "main").expect("the name of the test");
  let program = std::env::current_exe().unwrap();
  let code = run(&format!("\"{}\" {test} --exact --nocapture --quiet", program.display()));
  assert_eq!(code, 0, "{test} failed out of sight");
  None
}

pub struct Home(pub PathBuf);

impl Home {
  pub fn new() -> Self {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let path = std::env::temp_dir().join(format!("nahual-test-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    std::fs::create_dir_all(&path).unwrap();
    Home(path)
  }

  /// Where the program keeps its keys instead of the real ones.
  fn keys(&self) -> String {
    format!(r"Software\{}", self.0.file_name().unwrap().display())
  }

  /// The same for any copy of the program.
  pub fn isolate<'a>(&self, command: &'a mut Command) -> &'a mut Command {
    command.env("LOCALAPPDATA", &self.0).env("NAHUAL_TEST_KEYS", self.keys())
  }

  pub fn clip(&self) -> PathBuf {
    self.0.join("Nahual").join("clip")
  }

  /// Every file copied so far.
  pub fn files(&self) -> Vec<PathBuf> {
    let list = |dir: &Path| std::fs::read_dir(dir).map(|d| d.map(|e| e.unwrap().path()).collect::<Vec<_>>()).unwrap_or_default();
    let mut files: Vec<_> = list(&self.clip()).iter().flat_map(|dir| list(dir)).collect();
    files.sort();
    files
  }

  pub fn command(&self, args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_nahual-helper"));
    self.isolate(&mut command).args(args).stdin(Stdio::piped()).stdout(Stdio::piped());
    command
  }

  /// Sends raw bytes and gives the answers. The only way to reach a clipboard, so it must be a private one.
  pub fn raw(&self, origin: &str, input: &[u8]) -> Vec<String> {
    assert!(isolated::has_own_clipboard(), "this is the clipboard of the person");
    let mut child = self.command(&[origin, "--parent-window=0"]).spawn().unwrap();
    // The program may stop reading after an error.
    let _ = child.stdin.take().unwrap().write_all(input);
    let Output { stdout, .. } = child.wait_with_output().unwrap();
    let mut answers = Vec::new();
    let mut rest = &stdout[..];
    while let Some((size, tail)) = rest.split_first_chunk::<4>() {
      let (text, tail) = tail.split_at(u32::from_le_bytes(*size) as usize);
      answers.push(String::from_utf8(text.to_vec()).unwrap());
      rest = tail;
    }
    answers
  }

  pub fn talk(&self, messages: &[String]) -> Vec<String> {
    self.raw(ORIGIN, &frames(messages))
  }

  pub fn copy(&self, name: &str, fmt: &str, bytes: &[u8], chunk: usize) -> Vec<String> {
    self.talk(&copy_messages(name, fmt, bytes, bytes.len() as u64, chunk))
  }
}

impl Drop for Home {
  fn drop(&mut self) {
    let _ = Command::new("reg").args(["delete", &format!(r"HKCU\{}", self.keys()), "/f"]).output();
    let _ = std::fs::remove_dir_all(&self.0);
  }
}

pub fn frames(messages: &[String]) -> Vec<u8> {
  messages.iter().flat_map(|m| [&(m.len() as u32).to_le_bytes()[..], m.as_bytes()].concat()).collect()
}

pub fn copy_messages(name: &str, fmt: &str, bytes: &[u8], size: u64, chunk: usize) -> Vec<String> {
  let name = name.replace('\\', "\\\\").replace('"', "\\\"").replace('\0', "\\u0000");
  let mut messages = vec![format!(r#"{{"op":"begin","name":"{name}","fmt":"{fmt}","size":{size}}}"#)];
  messages.extend(bytes.chunks(chunk).map(|c| format!(r#"{{"op":"data","b64":"{}"}}"#, base64(c))));
  messages.push(r#"{"op":"end"}"#.into());
  messages
}

pub fn base64(bytes: &[u8]) -> String {
  const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let mut out = String::new();
  for part in bytes.chunks(3) {
    let n = part.iter().fold(0u32, |n, &b| n << 8 | b as u32) << (8 * (3 - part.len()));
    for i in 0..4 {
      out.push(if i <= part.len() { ALPHABET[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
    }
  }
  out
}

pub fn fixture(name: &str) -> Vec<u8> {
  std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures").join(name)).unwrap()
}

/// The files on the clipboard, as any program would receive them.
pub fn pasted_files() -> Vec<PathBuf> {
  clipboard(CF_HDROP, |handle| unsafe {
    (0..DragQueryFileW(handle, u32::MAX, std::ptr::null_mut(), 0))
      .map(|i| {
        let mut path = [0u16; 1024];
        let length = DragQueryFileW(handle, i, path.as_mut_ptr(), 1024) as usize;
        PathBuf::from(String::from_utf16(&path[..length]).unwrap())
      })
      .collect()
  })
  .unwrap_or_default()
}

pub fn pasted_bytes(format: &str) -> Option<Vec<u8>> {
  let name: Vec<u16> = format.encode_utf16().chain([0]).collect();
  clipboard(unsafe { RegisterClipboardFormatW(name.as_ptr()) }, |handle| unsafe {
    let bytes = std::slice::from_raw_parts(GlobalLock(handle).cast::<u8>(), GlobalSize(handle)).to_vec();
    GlobalUnlock(handle);
    bytes
  })
}

fn clipboard<T>(format: u32, read: impl FnOnce(*mut core::ffi::c_void) -> T) -> Option<T> {
  assert!(isolated::has_own_clipboard(), "this is the clipboard of the person");
  unsafe {
    assert_ne!(OpenClipboard(std::ptr::null_mut()), 0);
    let handle = GetClipboardData(format);
    let result = (!handle.is_null()).then(|| read(handle));
    CloseClipboard();
    result
  }
}

pub const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Nahual";
pub const CHROME: &str = r"Software\Google\Chrome\NativeMessagingHosts\nahual.helper";

/// The program installed in a temporary folder.
pub struct Installed(pub Home);

impl Installed {
  pub fn new() -> Self {
    Self(Home::new())
  }

  /// A value as Windows sees it, or nothing when the key is missing.
  pub fn registry(&self, key: &str, value: Option<&str>) -> Option<String> {
    let mut command = Command::new("reg");
    command.args(["query", &format!(r"HKCU\{}\{key}", self.0.keys())]).stderr(Stdio::null());
    match value {
      Some(name) => command.args(["/v", name]),
      None => command.arg("/ve"),
    };
    let output = command.output().unwrap();
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    let line = text.lines().find(|line| line.contains("REG_"))?;
    let (_, value) = line.split_once("REG_")?;
    Some(value.split_once(char::is_whitespace)?.1.trim().to_owned())
  }

  pub fn set_number(&self, key: &str, value: &str, number: u32) {
    let key = format!(r"HKCU\{}\{key}", self.0.keys());
    let output =
      Command::new("reg").args(["add", &key, "/v", value, "/t", "REG_DWORD", "/d", &number.to_string(), "/f"]).output().unwrap();
    assert!(output.status.success());
  }

  pub fn silent(&self, args: &[&str]) {
    let status = self.0.command(args).stdin(Stdio::null()).status().unwrap();
    assert!(status.success(), "{args:?}: {status}");
  }

  pub fn folder(&self) -> PathBuf {
    self.0.0.join("Programs").join("Nahual")
  }
}
