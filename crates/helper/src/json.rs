//! Reads the flat objects the extension sends: `{"text":"...","number":1}`.

use std::borrow::Cow;

#[derive(Debug, PartialEq)]
pub enum Value<'a> {
  Text(Cow<'a, str>),
  Number(u64),
}

#[derive(Debug)]
pub struct Object<'a>(Vec<(Cow<'a, str>, Value<'a>)>);

impl Object<'_> {
  pub fn text(&self, key: &str) -> Option<&str> {
    self.0.iter().find_map(|(k, v)| match v {
      Value::Text(text) if k == key => Some(&**text),
      _ => None,
    })
  }

  pub fn number(&self, key: &str) -> Option<u64> {
    self.0.iter().find_map(|(k, v)| match v {
      Value::Number(number) if k == key => Some(*number),
      _ => None,
    })
  }
}

pub fn parse(text: &str) -> Option<Object<'_>> {
  let mut reader = Reader { text, at: 0 };
  let mut fields = Vec::new();
  reader.expect(b'{')?;
  if !reader.accept(b'}') {
    loop {
      let key = reader.string()?;
      reader.expect(b':')?;
      fields.push((key, reader.value()?));
      if !reader.accept(b',') {
        break;
      }
    }
    reader.expect(b'}')?;
  }
  reader.space();
  (reader.at == text.len()).then_some(Object(fields))
}

struct Reader<'a> {
  text: &'a str,
  at: usize,
}

impl<'a> Reader<'a> {
  fn peek(&self) -> Option<u8> {
    self.text.as_bytes().get(self.at).copied()
  }

  fn space(&mut self) {
    while matches!(self.peek(), Some(b' ' | b'\t' | b'\r' | b'\n')) {
      self.at += 1;
    }
  }

  fn accept(&mut self, byte: u8) -> bool {
    self.space();
    let found = self.peek() == Some(byte);
    self.at += usize::from(found);
    found
  }

  fn expect(&mut self, byte: u8) -> Option<()> {
    self.accept(byte).then_some(())
  }

  fn value(&mut self) -> Option<Value<'a>> {
    self.space();
    if self.peek()? == b'"' {
      return self.string().map(Value::Text);
    }
    let start = self.at;
    while self.peek().is_some_and(|c| c.is_ascii_digit()) {
      self.at += 1;
    }
    self.text[start..self.at].parse().ok().map(Value::Number)
  }

  /// Borrows the text when it has no escapes, which is always the case for the bytes of an image.
  fn string(&mut self) -> Option<Cow<'a, str>> {
    self.expect(b'"')?;
    let mut owned = String::new();
    loop {
      let rest = &self.text[self.at..];
      let end = rest.bytes().position(|c| c == b'"' || c == b'\\' || c < 0x20)?;
      let part = &rest[..end];
      self.at += end + 1;
      match rest.as_bytes()[end] {
        b'"' if owned.is_empty() => return Some(Cow::Borrowed(part)),
        b'"' => return Some(Cow::Owned(owned + part)),
        b'\\' => {
          owned.push_str(part);
          owned.push(self.escape()?);
        }
        _ => return None,
      }
    }
  }

  fn escape(&mut self) -> Option<char> {
    let kind = self.peek()?;
    self.at += 1;
    Some(match kind {
      b'"' | b'\\' | b'/' => kind as char,
      b'b' => '\u{8}',
      b'f' => '\u{c}',
      b'n' => '\n',
      b'r' => '\r',
      b't' => '\t',
      b'u' => {
        let high = self.hex()?;
        if !(0xd800..0xdc00).contains(&high) {
          return char::from_u32(high);
        }
        if !self.text[self.at..].starts_with("\\u") {
          return None;
        }
        self.at += 2;
        let low = self.hex()?.checked_sub(0xdc00).filter(|low| *low < 0x400)?;
        return char::from_u32(0x10000 + ((high - 0xd800) << 10) + low);
      }
      _ => return None,
    })
  }

  fn hex(&mut self) -> Option<u32> {
    let digits = self.text.get(self.at..self.at + 4)?;
    self.at += 4;
    digits.bytes().try_fold(0, |n, c| Some(n << 4 | (c as char).to_digit(16)?))
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_text_and_numbers() {
    let object = parse(r#" { "op" : "begin", "size":22980 ,"name":"a\"b\\c\u003Cd\ud83c\udf0a\n🌊" } "#).unwrap();
    assert_eq!(object.text("op"), Some("begin"));
    assert_eq!(object.number("size"), Some(22980));
    assert_eq!(object.text("name"), Some("a\"b\\c<d🌊\n🌊"));
    assert_eq!((object.text("size"), object.number("op"), object.text("missing")), (None, None, None));
    assert!(matches!(&parse(r#"{"b64":"AAAA"}"#).unwrap().0[0].1, Value::Text(Cow::Borrowed("AAAA"))));
    assert!(parse("{}").is_some());
  }

  #[test]
  fn refuses_the_rest_without_failing() {
    for text in [
      "",
      "{",
      "{}x",
      "[]",
      "null",
      "{\"a\"}",
      "{\"a\":}",
      "{\"a\":1,}",
      "{\"a\":-1}",
      "{\"a\":1.5}",
      "{\"a\":{}}",
      "{\"a\":\"",
      "{\"a\":\"\\",
      "{\"a\":\"\\u12",
      "{\"a\":\"\\ud83c\"}",
      "{\"a\":\"\\ud83c\\u0041\"}",
      "{\"a\":\"\\udf0a\"}",
      "{\"a\":\"\\x\"}",
      "{\"a\":\"\n\"}",
      "{\"a\":99999999999999999999}",
      "{\"a\":\"\\u00é\"}",
    ] {
      assert!(parse(text).is_none(), "{text}");
    }
  }

  #[test]
  fn survives_any_cut_or_change() {
    let text = r#"{"op":"begin","name":"a\ud83c\udf0a\\🌊","size":123}"#;
    let mut seed = 7u32;
    for round in 0..20_000 {
      let mut bytes = text.as_bytes().to_vec();
      for _ in 0..1 + round % 3 {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let at = (seed >> 8) as usize % bytes.len();
        if seed & 1 == 0 { bytes[at] = (seed >> 24) as u8 } else { bytes.truncate(at.max(1)) }
      }
      if let Ok(text) = std::str::from_utf8(&bytes) {
        let _ = parse(text);
      }
    }
  }
}
