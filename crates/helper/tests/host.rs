#![cfg(windows)]
mod common;

use common::*;

const OK: &str = r#"{"ok":true}"#;

fn error(code: &str) -> Vec<String> {
  vec![format!(r#"{{"ok":false,"error":"{code}"}}"#)]
}

#[test]
fn says_its_version() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  assert_eq!(
    home.talk(&[r#"{"op":"hello"}"#.into()]),
    [concat!(r#"{"ok":true,"version":""#, env!("CARGO_PKG_VERSION"), r#""}"#)]
  );
}

#[test]
fn the_pasted_file_is_the_original() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bytes = fixture("photo.webp");
  assert_eq!(home.copy("lago azul.webp", "WebP", &bytes, 9_000), [OK]);
  let files = pasted_files();
  assert_eq!(files.len(), 1);
  assert_eq!(files[0].file_name().unwrap(), "lago azul.webp");
  assert!(files[0].starts_with(home.clip()));
  assert_eq!(std::fs::read(&files[0]).unwrap(), bytes);
  assert_eq!(pasted_bytes("Preferred DropEffect").unwrap(), [1, 0, 0, 0], "a copy, not a move");
}

#[test]
fn every_format_is_accepted_with_its_own_extension() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bmp = [&b"BM\x3a\0\0\0\0\0\0\0\x36\0\0\0"[..], &[0; 44]].concat();
  let ico = [&b"\0\0\x01\0\x01\0"[..], &[0; 40]].concat();
  for (fmt, extension, bytes) in [
    ("PNG", "png", fixture("photo.png")),
    ("JPG", "jpg", fixture("photo.jpg")),
    ("AVIF", "avif", fixture("alpha.avif")),
    ("GIF", "gif", fixture("animated.gif")),
    ("SVG", "svg", fixture("drawing.svg")),
    ("TIFF", "tif", b"II*\0\x08\0\0\0\0\0".to_vec()),
    ("BMP", "bmp", bmp),
    ("ICO", "ico", ico),
  ] {
    assert_eq!(home.copy("x", fmt, &bytes, 1 << 20), [OK], "{fmt}");
    assert_eq!(pasted_files()[0].file_name().unwrap(), format!("x.{extension}").as_str());
  }
}

#[test]
fn an_svg_can_also_be_pasted_as_a_drawing() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bytes = fixture("drawing.svg");
  assert_eq!(home.copy("d.svg", "SVG", &bytes, 1 << 20), [OK]);
  let pasted = pasted_bytes("image/svg+xml").unwrap();
  assert_eq!(&pasted[..bytes.len()], bytes);
  assert_eq!(pasted[bytes.len()], 0);
  home.copy("p.webp", "WebP", &fixture("photo.webp"), 1 << 20);
  assert_eq!(pasted_bytes("image/svg+xml"), None);
}

#[test]
fn another_extension_is_refused() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let hello = frames(&[r#"{"op":"hello"}"#.into()]);
  assert_eq!(home.raw("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/", &hello), error("origin"));
}

#[test]
fn what_is_not_the_announced_format_is_refused() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  assert_eq!(home.copy("x", "WebP", &fixture("photo.jpg"), 1 << 20), error("format"));
  assert_eq!(home.copy("x", "PNG", b"MZ\x90\0 a program", 1 << 20), error("format"));
  assert_eq!(home.copy("x", "SVG", b"<html><svg></svg></html>", 1 << 20), error("format"));
  assert_eq!(home.copy("x", "EXE", b"MZ\x90\0", 1 << 20), error("format"));
  assert_eq!(home.copy("x", "PNG", b"", 1 << 20), error("size"));
  assert_eq!(home.files(), Vec::<std::path::PathBuf>::new());
}

#[test]
fn a_size_that_does_not_match_is_refused() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bytes = fixture("photo.webp");
  let size = bytes.len() as u64;
  for announced in [size - 1, size + 1, 256 * 1024 * 1024 + 1, u64::MAX] {
    assert_eq!(home.talk(&copy_messages("x", "WebP", &bytes, announced, 1 << 20)), error("size"), "{announced}");
  }
  assert_eq!(home.files(), Vec::<std::path::PathBuf>::new());
}

#[test]
fn broken_messages_leave_nothing_behind() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bytes = fixture("photo.webp");
  let whole = frames(&copy_messages("x", "WebP", &bytes, bytes.len() as u64, 10_000));
  assert_eq!(home.raw(ORIGIN, &whole[..whole.len() / 2]), error("io"), "cut in the middle of a message");
  assert_eq!(home.raw(ORIGIN, &whole[..whole.len() - 16]), Vec::<String>::new(), "closed before the end");
  assert_eq!(home.raw(ORIGIN, &[0xff; 64]), error("size"), "a message too large");
  for text in [
    "",
    "{",
    "[]",
    "null",
    r#"{"op":1}"#,
    r#"{"op":"nothing"}"#,
    r#"{"op":"data","b64":"AAAA"}"#,
    r#"{"op":"end"}"#,
    r#"{"op":"begin"}"#,
    "\u{1F30A}",
  ] {
    assert_eq!(home.talk(&[text.into()]), error("io"), "{text}");
  }
  let mut bad = copy_messages("x", "WebP", &bytes, bytes.len() as u64, 1 << 20);
  bad[1] = bad[1].replace("\"}", "*\"}");
  assert_eq!(home.talk(&bad), error("io"));
  assert_eq!(home.files(), Vec::<std::path::PathBuf>::new());
}

#[test]
fn names_never_leave_the_folder() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bytes = fixture("small.png");
  let long = "x".repeat(300);
  for (name, expected) in [
    (r"..\..\x", "x.png"),
    ("../../etc/passwd", "etc passwd.png"),
    (r"C:\Windows\a", "C Windows a.png"),
    ("CON", "image.png"),
    ("com1.png", "image.png"),
    ("a.exe", "a.exe.png"),
    ("a\u{0}b:stream", "a b stream.png"),
    ("", "image.png"),
    ("🌊 ola", "🌊 ola.png"),
    (&long, &format!("{}.png", &long[..116])),
  ] {
    assert_eq!(home.copy(name, "PNG", &bytes, 1 << 20), [OK], "{name}");
    let file = &pasted_files()[0];
    assert_eq!(file.file_name().unwrap(), expected);
    assert_eq!(file.parent().unwrap().parent().unwrap(), home.clip());
  }
}

#[test]
fn old_copies_are_deleted_and_recent_ones_kept() {
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
  let hours = |n: u128| home.clip().join((now - n * 3_600_000).to_string());
  for dir in [hours(25), hours(23), home.clip().join("not ours")] {
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("a.png"), "a").unwrap();
  }
  assert_eq!(home.copy("x", "PNG", b"not a png", 1 << 20), error("format"));
  assert!(hours(25).exists(), "still on the clipboard until another copy works");
  assert_eq!(home.copy("x", "PNG", &fixture("small.png"), 1 << 20), [OK]);
  assert!(!hours(25).exists());
  assert!(hours(23).exists());
  assert!(home.clip().join("not ours").exists());
}

#[test]
fn waits_for_a_busy_clipboard() {
  use windows_sys::Win32::System::DataExchange::{CloseClipboard, OpenClipboard};
  let Some(_clipboard) = private_clipboard() else { return };
  let home = Home::new();
  let bytes = fixture("small.png");
  std::thread::scope(|scope| {
    let (open, opened) = std::sync::mpsc::channel();
    let (close, closed) = std::sync::mpsc::channel::<()>();
    scope.spawn(move || unsafe {
      assert_ne!(OpenClipboard(std::ptr::null_mut()), 0);
      open.send(()).unwrap();
      let _ = closed.recv();
      CloseClipboard();
    });
    opened.recv().unwrap();
    assert_eq!(home.copy("x", "PNG", &bytes, 1 << 20), error("clipboard"));
    close.send(()).unwrap();
  });
  assert_eq!(home.copy("x", "PNG", &bytes, 1 << 20), [OK]);
}
