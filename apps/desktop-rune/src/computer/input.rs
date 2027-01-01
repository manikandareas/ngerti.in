//! Each key chord is one ordered packet. A detached reader can never leave
//! a modifier down between separate UI callbacks.
use rune::{Key, KeyEvent};

fn key(bytes: &mut Vec<u8>, symbol: u32, pressed: bool) {
    bytes.extend([4, u8::from(pressed), 0, 0]);
    bytes.extend(symbol.to_be_bytes());
}

pub(super) fn chord(event: &KeyEvent) -> Option<Vec<u8>> {
    let mods = event.mods;
    if event.is_command('q')
        || event.is_command('w')
        || matches!(event.key, Key::Function(4) if mods.alt)
        || matches!(event.key, Key::Function(9) if mods.shift && mods.ctrl)
    {
        return None;
    }
    let symbol = match &event.key {
        Key::Enter => 0xff0d,
        Key::Backspace => 0xff08,
        Key::Delete => 0xffff,
        Key::Insert => 0xff63,
        Key::Left => 0xff51,
        Key::Up => 0xff52,
        Key::Right => 0xff53,
        Key::Down => 0xff54,
        Key::Home => 0xff50,
        Key::End => 0xff57,
        Key::PageUp => 0xff55,
        Key::PageDown => 0xff56,
        Key::Tab => 0xff09,
        Key::Function(n @ 1..=24) if *n != 11 => 0xffbd + u32::from(*n),
        Key::Text(text) => {
            let mut chars = text.chars();
            let c = chars.next()?;
            if c.is_control() || chars.next().is_some() {
                return None;
            }
            if u32::from(c) <= 255 {
                c.into()
            } else {
                0x1000000 | u32::from(c)
            }
        }
        Key::Command(c) if !c.is_control() => u32::from(*c),
        _ => return None,
    };
    let held = [
        (
            mods.ctrl || (mods.cmd && !cfg!(target_os = "macos")),
            0xffe3,
        ),
        (mods.alt, 0xffe9),
        (mods.logo || (mods.cmd && cfg!(target_os = "macos")), 0xffeb),
        (mods.shift, 0xffe1),
    ];
    let mut bytes = Vec::with_capacity(80);
    for (pressed, k) in held {
        if pressed {
            key(&mut bytes, k, true);
        }
    }
    key(&mut bytes, symbol, true);
    key(&mut bytes, symbol, false);
    for (pressed, k) in held.into_iter().rev() {
        if pressed {
            key(&mut bytes, k, false);
        }
    }
    Some(bytes)
}

pub(super) fn click(x: u16, y: u16, mask: u8) -> Vec<u8> {
    let mut down = super::pointer(x, y, mask);
    down.extend(super::pointer(x, y, 0));
    down
}

#[cfg(test)]
mod tests {
    use super::*;
    use rune::Mods;

    #[test]
    fn modifiers_bracket_one_remote_shortcut_and_leave_escape_local() {
        let event = KeyEvent {
            key: Key::Command('a'),
            mods: Mods::CTRL | Mods::SHIFT,
        };
        let bytes = chord(&event).unwrap();
        let (events, tail) = bytes.as_chunks::<8>();
        assert!(tail.is_empty());
        let events = events
            .iter()
            .map(|b| (b[1], u32::from_be_bytes(b[4..].try_into().unwrap())))
            .collect::<Vec<_>>();
        assert_eq!(
            events,
            [
                (1, 0xffe3),
                (1, 0xffe1),
                (1, 97),
                (0, 97),
                (0, 0xffe1),
                (0, 0xffe3)
            ]
        );
        assert!(chord(&Key::Escape.into()).is_none());
        assert!(
            chord(&KeyEvent {
                key: Key::Function(9),
                ..event
            })
            .is_none()
        );
        assert_eq!(click(5, 7, 4), [5, 4, 0, 5, 0, 7, 5, 0, 0, 5, 0, 7]);
    }
}
