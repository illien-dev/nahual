//! Names and formats. Nothing the browser says is trusted: the bytes decide the format and the name is only a name.

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Format {
  Png,
  Jpg,
  WebP,
  Avif,
  Gif,
  Tiff,
  Bmp,
  Ico,
  Svg,
}

use Format::*;

/// How many bytes are enough to recognize a format.
pub const SAMPLE: usize = 4096;
const MAX_NAME: usize = 120;

impl Format {
  pub fn parse(name: &str) -> Option<Self> {
    Some(match name {
      "PNG" => Png,
      "JPG" => Jpg,
      "WebP" => WebP,
      "AVIF" => Avif,
      "GIF" => Gif,
      "TIFF" => Tiff,
      "BMP" => Bmp,
      "ICO" => Ico,
      "SVG" => Svg,
      _ => return None,
    })
  }

  fn extension(self) -> &'static str {
    match self {
      Png => ".png",
      Jpg => ".jpg",
      WebP => ".webp",
      Avif => ".avif",
      Gif => ".gif",
      Tiff => ".tif",
      Bmp => ".bmp",
      Ico => ".ico",
      Svg => ".svg",
    }
  }

  /// Whether the first bytes of a file are of this format.
  pub fn matches(self, head: &[u8]) -> bool {
    let at = |start: usize, value: &[u8]| head.get(start..start + value.len()) == Some(value);
    match self {
      Png => at(0, b"\x89PNG\r\n\x1a\n"),
      Jpg => at(0, b"\xff\xd8\xff"),
      WebP => at(0, b"RIFF") && at(8, b"WEBP"),
      Avif => at(4, b"ftyp") && head[8..head.len().min(64)].windows(4).any(|w| w == b"avif" || w == b"avis"),
      Gif => at(0, b"GIF8"),
      Tiff => at(0, b"II*\0") || at(0, b"MM\0*"),
      Bmp => at(0, b"BM") && at(6, &[0; 4]),
      Ico => at(0, b"\0\0\x01\0") && head.len() > 6 && head[4..6] != [0, 0],
      Svg => is_svg(&head[..head.len().min(SAMPLE)]),
    }
  }
}

/// The first element has to be `<svg>`, after the usual declarations.
fn is_svg(head: &[u8]) -> bool {
  let text = String::from_utf8_lossy(head);
  let mut rest = text.trim_start_matches('\u{feff}').trim_start();
  loop {
    let lower = rest.get(..14).unwrap_or(rest).to_ascii_lowercase();
    let end = if lower.starts_with("<?") {
      rest.find("?>").map(|i| i + 2)
    } else if lower.starts_with("<!--") {
      rest.find("-->").map(|i| i + 3)
    } else if lower.starts_with("<!doctype svg") {
      // It may declare entities between brackets.
      let from = rest.find('[').filter(|i| *i < rest.find('>').unwrap_or(0)).and_then(|_| rest.find(']')).unwrap_or(0);
      rest[from..].find('>').map(|i| from + i + 1)
    } else {
      let name = lower.trim_start_matches('<').split([' ', '\t', '\r', '\n', '>', '/']).next().unwrap_or("");
      return lower.starts_with('<') && (name == "svg" || name.ends_with(":svg"));
    };
    match end {
      Some(end) => rest = rest[end..].trim_start(),
      None => return false,
    }
  }
}

/// A valid Windows file name with the extension of the format, whatever the browser sent.
pub fn safe_name(name: &str, format: Format) -> String {
  let extension = format.extension();
  let cut =
    name.len().checked_sub(extension.len()).filter(|&i| name.is_char_boundary(i) && name[i..].eq_ignore_ascii_case(extension));
  let mut stem = String::new();
  let mut length = 0;
  for c in name[..cut.unwrap_or(name.len())].chars() {
    let c = if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '\0' } else { c };
    length += c.len_utf16();
    if length > MAX_NAME - extension.len() {
      break;
    }
    // Several forbidden characters in a row become one space.
    if c != '\0' {
      stem.push(c);
    } else if !stem.ends_with('\0') {
      stem.push('\0');
    }
  }
  let stem = stem.replace('\0', " ");
  let stem = stem.trim_matches([' ', '.']);
  let stem = if stem.is_empty() || is_reserved(stem) { "image" } else { stem };
  format!("{stem}{extension}")
}

/// Names Windows keeps for devices, with or without an extension.
fn is_reserved(stem: &str) -> bool {
  let base = stem.split('.').next().unwrap_or(stem).trim_end().to_ascii_uppercase();
  match base.as_bytes() {
    b"CON" | b"PRN" | b"AUX" | b"NUL" => true,
    [b'C', b'O', b'M', d] | [b'L', b'P', b'T', d] => d.is_ascii_digit(),
    _ => false,
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn an_svg_is_recognized_by_its_first_element() {
    for text in [
      "<svg xmlns=\"x\">",
      "\u{feff} \n<svg>",
      "<?xml version=\"1.0\"?><!-- a > b --><svg/>",
      "<!DOCTYPE svg PUBLIC \"-//W3C//DTD SVG 1.1//EN\" \"x\"><svg>",
      "<!DOCTYPE svg [ <!ENTITY a \"<b>\"> ]>\n<s:svg xmlns:s=\"x\">",
      "<SVG>",
    ] {
      assert!(Svg.matches(text.as_bytes()), "{text}");
    }
    for text in ["", "svg", "<svgx>", "<html><svg>", "<!DOCTYPE html><svg>", "<!-- <svg>", "<?xml", "text <svg>", "<é"] {
      assert!(!Svg.matches(text.as_bytes()), "{text}");
    }
  }

  #[test]
  fn short_files_are_nothing() {
    for format in [Png, Jpg, WebP, Avif, Gif, Tiff, Bmp, Ico, Svg] {
      for length in 0..8 {
        assert!(!format.matches(&b"\0\0\0\0ftyp"[..length]));
      }
    }
    assert!(!Avif.matches(b"\0\0\0\x20ftyp"));
  }

  #[test]
  fn names_are_always_valid() {
    for (name, expected) in [
      ("a.PNG", "a.png"),
      ("a.webp", "a.webp.png"),
      ("nul.tar", "image.png"),
      ("lpt9 ", "image.png"),
      ("común", "común.png"),
      ("é", "é.png"),
      ("...", "image.png"),
      ("a. . ", "a.png"),
    ] {
      assert_eq!(safe_name(name, Png), expected);
    }
    let long = safe_name(&"🌊".repeat(300), WebP);
    assert!(long.encode_utf16().count() <= MAX_NAME && long.ends_with("🌊.webp"));
  }
}
