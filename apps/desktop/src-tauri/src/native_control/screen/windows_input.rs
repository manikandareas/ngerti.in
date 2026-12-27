use super::{Display, Event};
use anyhow::{Context, Result, ensure};
use windows_sys::Win32::UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::WHEEL_DELTA};

fn mouse(flags: u32, dx: i32, dy: i32, data: i32) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: data as u32,
                dwFlags: flags,
                ..Default::default()
            },
        },
    }
}

fn position(value: i32, start: i32, extent: i32) -> Result<i32> {
    let n = i64::from(value) - i64::from(start);
    ensure!(extent > 0 && n >= 0 && n < i64::from(extent));
    // Aim for the centre of the selected physical pixel on the virtual desktop.
    Ok((((2 * n + 1) * 32768) / i64::from(extent)).min(65535) as i32)
}
fn key(keysym: u32, down: bool) -> Vec<INPUT> {
    let stroke = |vk, scan, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags | if down { 0 } else { KEYEVENTF_KEYUP },
                ..Default::default()
            },
        },
    };
    let vk = match keysym {
        0xff08 => VK_BACK,
        0xff09 => VK_TAB,
        0xff0d => VK_RETURN,
        0xff1b => VK_ESCAPE,
        0xff50 => VK_HOME,
        0xff51 => VK_LEFT,
        0xff52 => VK_UP,
        0xff53 => VK_RIGHT,
        0xff54 => VK_DOWN,
        0xff55 => VK_PRIOR,
        0xff56 => VK_NEXT,
        0xff57 => VK_END,
        0xff63 => VK_INSERT,
        0xffff => VK_DELETE,
        0xffe1 => VK_LSHIFT,
        0xffe2 => VK_RSHIFT,
        0xffe3 => VK_LCONTROL,
        0xffe4 => VK_RCONTROL,
        0xffe5 => VK_CAPITAL,
        0xffe9 => VK_LMENU,
        0xffea => VK_RMENU,
        0xffeb | 0xffe7 => VK_LWIN,
        0xffec | 0xffe8 => VK_RWIN,
        0xffbe..=0xffd5 => VK_F1 + (keysym - 0xffbe) as u16,
        0x20..=0x7e => {
            // SAFETY: a single printable BMP character, no pointers.
            let mapping = unsafe { VkKeyScanW(keysym as u16) };
            if mapping == -1 {
                0
            } else {
                mapping as u16 & 0xff
            }
        }
        _ => 0,
    };
    if vk != 0 {
        let extended = matches!(
            vk,
            VK_INSERT
                | VK_DELETE
                | VK_HOME
                | VK_END
                | VK_PRIOR
                | VK_NEXT
                | VK_RIGHT
                | VK_LEFT
                | VK_UP
                | VK_DOWN
                | VK_RCONTROL
                | VK_RMENU
                | VK_LWIN
                | VK_RWIN
        );
        return vec![stroke(
            vk,
            0,
            if extended { KEYEVENTF_EXTENDEDKEY } else { 0 },
        )];
    }
    let symbol = match keysym {
        0x20..=0xff => keysym,
        0x01000000..=0x0110ffff => keysym & 0xffffff,
        _ => return vec![],
    };
    let Some(ch) = char::from_u32(symbol).filter(|ch| !ch.is_control()) else {
        return vec![];
    };
    ch.encode_utf16(&mut [0; 2])
        .iter()
        .map(|unit| stroke(0, *unit, KEYEVENTF_UNICODE))
        .collect()
}

pub(super) fn emit(event: Event, display: Option<&Display>) -> Result<()> {
    let inputs = match event {
        Event::Move(x, y) => {
            let monitor = display.context("A display must be selected")?;
            let point = monitor.point(x, y)?;
            let (left, top, width, height) = monitor.desktop;
            vec![mouse(
                MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
                position(point.x, left, width)?,
                position(point.y, top, height)?,
                0,
            )]
        }
        Event::Button(n, down) if n < 3 => {
            let (press, release) = [
                (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
                (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
                (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
            ][usize::from(n)];
            vec![mouse(if down { press } else { release }, 0, 0, 0)]
        }
        Event::Button(n, true) => {
            let sign = if n == 3 || n == 6 { 1 } else { -1 };
            vec![mouse(
                if n < 5 {
                    MOUSEEVENTF_WHEEL
                } else {
                    MOUSEEVENTF_HWHEEL
                },
                0,
                0,
                sign * WHEEL_DELTA as i32,
            )]
        }
        Event::Button(_, false) => return Ok(()),
        Event::Key(keysym, down) => key(keysym, down),
    };
    if !inputs.is_empty() {
        let n = inputs.len() as u32;
        // SAFETY: a live array of exactly n initialized INPUTs. Do not
        // retry partial delivery or bypass Windows input integrity checks.
        ensure!(unsafe { SendInput(n, inputs.as_ptr(), size_of::<INPUT>() as i32) } == n);
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn virtual_desktop_pixels_and_unicode() {
        for x in [-1920, -110, 0, 2559] {
            assert_eq!((position(x, -1920, 4480).unwrap() * 4480 / 65536) - 1920, x);
        }
        assert!(position(-1921, -1920, 4480).is_err());
        assert_eq!(key(0x0101f642, true).len(), 2);
        assert!(key(0x00fffe, true).is_empty());
    }
}
