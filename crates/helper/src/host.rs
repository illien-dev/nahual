//! Talks to the extension: messages of JSON, each after its length, on the standard streams.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::file::{Format, SAMPLE, safe_name};
use crate::{base64, clipboard, json, name};

const MAX_IMAGE: u64 = 256 << 20;
/// The most a browser sends in one message.
const MAX_MESSAGE: usize = 64 << 20;
const DAY: u128 = 24 * 3_600_000;

type Result<T = ()> = std::result::Result<T, &'static str>;

pub fn run(origin: &str) {
  let mut input = io::stdin().lock();
  let answer = if origin == name::ORIGIN { serve(&mut input) } else { Err("origin") };
  if let Err(code) = answer {
    reply(&format!(r#"{{"ok":false,"error":"{code}"}}"#));
    // Leaving with messages unread would look like a crash to the browser.
    let _ = io::copy(&mut input, &mut io::sink());
  }
}

fn reply(text: &str) {
  let mut out = io::stdout().lock();
  let _ =
    out.write_all(&(text.len() as u32).to_le_bytes()).and_then(|()| out.write_all(text.as_bytes())).and_then(|()| out.flush());
}

fn serve(input: &mut impl Read) -> Result {
  let mut buffer = Vec::new();
  let mut copy: Option<Copy> = None;
  while let Some(text) = receive(input, &mut buffer)? {
    let message = json::parse(text).ok_or("io")?;
    match message.text("op").ok_or("io")? {
      "hello" => reply(&format!(r#"{{"ok":true,"version":"{}"}}"#, name::VERSION)),
      "begin" => {
        let field = |key| message.text(key).ok_or("io");
        copy = Some(Copy::begin(field("name")?, field("fmt")?, message.number("size").ok_or("io")?)?);
      }
      "data" => {
        let bytes = message.text("b64").and_then(|b64| base64::decode(b64.as_bytes())).ok_or("io")?;
        copy.as_mut().ok_or("io")?.add(&bytes)?;
      }
      "end" => {
        copy.take().ok_or("io")?.finish()?;
        reply(r#"{"ok":true}"#);
      }
      _ => return Err("io"),
    }
  }
  Ok(())
}

/// The next message, or nothing when the browser has finished.
fn receive<'a>(input: &mut impl Read, buffer: &'a mut Vec<u8>) -> Result<Option<&'a str>> {
  let mut size = [0; 4];
  if input.read(&mut size[..1]).map_err(|_| "io")? == 0 {
    return Ok(None);
  }
  input.read_exact(&mut size[1..]).map_err(|_| "io")?;
  let size = u32::from_le_bytes(size) as usize;
  if size > MAX_MESSAGE {
    return Err("size");
  }
  buffer.resize(size, 0);
  input.read_exact(buffer).map_err(|_| "io")?;
  std::str::from_utf8(buffer).map(Some).map_err(|_| "io")
}

/// A file being received. Its folder disappears unless it reaches the clipboard.
struct Copy {
  format: Format,
  size: u64,
  received: u64,
  /// The start of the file until its format is checked, and all of an SVG.
  head: Vec<u8>,
  checked: bool,
  file: File,
  path: PathBuf,
  kept: bool,
}

impl Copy {
  fn begin(name: &str, format: &str, size: u64) -> Result<Self> {
    let format = Format::parse(format).ok_or("format")?;
    if size == 0 || size > MAX_IMAGE {
      return Err("size");
    }
    // A folder for each copy: the previous file may still be in use where it was pasted.
    let dir = clip_dir().ok_or("io")?.join(now().to_string());
    fs::create_dir_all(&dir).map_err(|_| "io")?;
    let path = dir.join(safe_name(name, format));
    let file = File::create(&path).map_err(|_| "io")?;
    Ok(Self { format, size, received: 0, head: Vec::new(), checked: false, file, path, kept: false })
  }

  fn add(&mut self, bytes: &[u8]) -> Result {
    self.received += bytes.len() as u64;
    if self.received > self.size {
      return Err("size");
    }
    if !self.checked || self.format == Format::Svg {
      self.head.extend_from_slice(bytes);
      if !self.checked && (self.head.len() >= SAMPLE || self.received == self.size) {
        self.checked = true;
        if !self.format.matches(&self.head) {
          return Err("format");
        }
      }
    }
    self.file.write_all(bytes).map_err(|_| "io")
  }

  fn finish(mut self) -> Result {
    if self.received != self.size {
      return Err("size");
    }
    let svg = (self.format == Format::Svg).then_some(&self.head[..]);
    if !clipboard::copy_file(&self.path, svg) {
      return Err("clipboard");
    }
    self.kept = true;
    if let Some(dir) = clip_dir() {
      delete_old(&dir);
    }
    Ok(())
  }
}

impl Drop for Copy {
  fn drop(&mut self) {
    if !self.kept
      && let Some(dir) = self.path.parent()
    {
      let _ = fs::remove_dir_all(dir);
    }
  }
}

fn now() -> u128 {
  SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis())
}

pub fn clip_dir() -> Option<PathBuf> {
  Some(Path::new(&std::env::var_os("LOCALAPPDATA")?).join(name::NAME).join("clip"))
}

/// Each folder is named after the moment it was made. Anything else in there is not ours.
fn delete_old(dir: &Path) {
  for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
    let made = entry.file_name().to_str().and_then(|name| name.parse::<u128>().ok());
    if made.is_some_and(|made| made + DAY < now()) {
      let _ = fs::remove_dir_all(entry.path());
    }
  }
}
