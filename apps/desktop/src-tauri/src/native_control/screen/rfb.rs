//! The relay reassembles complete client messages before forwarding them.
//! Accept only RFB 3.8, TrueColor and the viewer's existing Tight JPEG decoder.
//! No clipboard, filesystem access or monitor reconfiguration is negotiated.
use super::{Input, Size};
use anyhow::{Result, bail, ensure};

pub(super) const VERSION: &[u8] = b"RFB 003.008\n";
const PIXELS: &[u8] = &[32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16, 0, 0, 0];

#[derive(Default)]
pub(super) enum Client {
    #[default]
    Version,
    Security,
    Init,
    Connected {
        tight: bool,
    },
}
#[derive(Default)]
pub(super) struct Request {
    pub reply: Vec<u8>,
    pub refresh: Option<bool>,
    pub input: Vec<Input>,
}

fn word(b: &[u8]) -> u16 {
    u16::from_be_bytes([b[0], b[1]])
}

impl Client {
    pub fn parse(&mut self, mut bytes: &[u8], size: Size, human: bool) -> Result<Request> {
        ensure!(!bytes.is_empty());
        let mut result = Request::default();
        while !bytes.is_empty() {
            let n = match self {
                Self::Version => {
                    ensure!(bytes.starts_with(VERSION));
                    result.reply.extend([1, 1]);
                    *self = Self::Security;
                    VERSION.len()
                }
                Self::Security => {
                    ensure!(bytes[0] == 1);
                    result.reply.extend([0; 4]);
                    *self = Self::Init;
                    1
                }
                Self::Init => {
                    // Shared viewers always get independent stream and lease state.
                    ensure!(bytes[0] <= 1);
                    let name = b"Ngertiin";
                    result.reply.extend(size.width.to_be_bytes());
                    result.reply.extend(size.height.to_be_bytes());
                    result.reply.extend(PIXELS);
                    result.reply.extend((name.len() as u32).to_be_bytes());
                    result.reply.extend(name);
                    *self = Self::Connected { tight: false };
                    1
                }
                Self::Connected { tight } => match bytes[0] {
                    0 => {
                        ensure!(bytes.get(4..20) == Some(PIXELS));
                        20
                    }
                    2 => {
                        ensure!(bytes.len() >= 4);
                        let n = 4 + 4 * usize::from(word(&bytes[2..]));
                        ensure!(n <= bytes.len() && n <= 4100);
                        *tight = bytes[4..n].as_chunks::<4>().0.contains(&[0, 0, 0, 7]);
                        ensure!(*tight, "Enable Tight JPEG in the desktop viewer");
                        n
                    }
                    3 => {
                        ensure!(bytes.len() >= 10 && *tight && bytes[1] <= 1);
                        let all = bytes[1] == 0;
                        result.refresh = Some(all || result.refresh == Some(true));
                        10
                    }
                    4 => {
                        ensure!(bytes.len() >= 8 && bytes[1] <= 1);
                        if human {
                            let key = u32::from_be_bytes(bytes[4..8].try_into()?);
                            ensure!(key != 0);
                            result.input.push(Input::Key {
                                key,
                                down: bytes[1] != 0,
                            });
                        }
                        8
                    }
                    5 => {
                        ensure!(bytes.len() >= 6 && bytes[1] & 0x80 == 0);
                        if human {
                            let x = word(&bytes[2..]);
                            let y = word(&bytes[4..]);
                            ensure!(x < size.width && y < size.height);
                            result.input.push(Input::Pointer {
                                x,
                                y,
                                mask: bytes[1],
                            });
                        }
                        6
                    }
                    6 => {
                        // Never share the local clipboard. Ignore a bounded paste.
                        ensure!(bytes.len() >= 8);
                        let length =
                            i32::from_be_bytes(bytes[4..8].try_into()?).unsigned_abs() as usize;
                        ensure!(length <= bytes.len() - 8);
                        8 + length
                    }
                    _ => bail!("Unsupported viewer message"),
                },
            };
            ensure!(result.input.len() <= 128);
            bytes = &bytes[n..];
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn viewer_is_read_only_until_granted() -> Result<()> {
        let mut client = Client::default();
        let size = Size::new(1366, 768)?;
        let mut hello = VERSION.to_vec();
        hello.extend([1, 1]);
        let reply = client.parse(&hello, size, false)?.reply;
        assert_eq!(&reply[0..6], &[1, 1, 0, 0, 0, 0]);
        assert_eq!(&reply[6..8], &1366u16.to_be_bytes());
        let init = [2, 0, 0, 1, 0, 0, 0, 7, 3, 0, 0, 0, 0, 0, 5, 86, 3, 0];
        assert_eq!(client.parse(&init, size, false)?.refresh, Some(true));
        let events = [4, 1, 0, 0, 0, 0, 0, 65, 5, 1, 0, 42, 0, 23];
        assert!(client.parse(&events, size, false)?.input.is_empty());
        assert_eq!(client.parse(&events, size, true)?.input.len(), 2);
        for bad in [
            &[5, 0, 5, 86, 0, 0][..],
            &[4, 1],
            &[6, 0],
            &[0],
            &[2, 0, 0, 1, 0, 0, 0, 0],
            &[251, 0],
        ] {
            assert!(client.parse(bad, size, true).is_err());
        }
        Ok(())
    }
}
