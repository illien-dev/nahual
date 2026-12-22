const SKIP: u8 = 0xff;

const VALUES: [u8; 256] = {
  let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let mut table = [SKIP; 256];
  let mut i = 0;
  while i < 64 {
    table[alphabet[i] as usize] = i as u8;
    i += 1;
  }
  table
};

/// Decodes padded base64. `None` when anything is out of place.
pub fn decode(text: &[u8]) -> Option<Vec<u8>> {
  let (groups, rest) = text.as_chunks::<4>();
  if !rest.is_empty() {
    return None;
  }
  let padding = text.iter().rev().take(2).take_while(|&&c| c == b'=').count();
  let mut out = Vec::with_capacity(groups.len() * 3);
  for (i, group) in groups.iter().enumerate() {
    let last = i + 1 == groups.len();
    let mut value = 0;
    for (j, &c) in group.iter().enumerate() {
      let digit = if last && j >= 4 - padding { 0 } else { VALUES[c as usize] };
      if digit == SKIP {
        return None;
      }
      value = value << 6 | u32::from(digit);
    }
    out.extend_from_slice(&value.to_be_bytes()[1..]);
  }
  out.truncate(out.len() - padding);
  Some(out)
}

#[cfg(test)]
mod tests {
  use super::decode;

  #[test]
  fn decodes_every_length() {
    for (text, bytes) in [("", ""), ("Zg==", "f"), ("Zm8=", "fo"), ("Zm9v", "foo"), ("Zm9vYmFy", "foobar")] {
      assert_eq!(decode(text.as_bytes()).unwrap(), bytes.as_bytes());
    }
    assert_eq!(decode(b"+/+/").unwrap(), [0xfb, 0xff, 0xbf]);
  }

  #[test]
  fn refuses_anything_else() {
    for text in ["Zg", "Zg=", "Zg==Zg==", "Z===", "====", "Zm9*", "Zm 9v", "Zm9v\n"] {
      assert_eq!(decode(text.as_bytes()), None, "{text}");
    }
  }
}
