//! Xorg only. Pin the physical output under the pointer when the request
//! arrives. Never fall back here from a missing or cancelled Wayland portal.
use super::{Event, Held, Size, Surface};
use anyhow::{Context, Result, ensure};
use std::collections::HashMap;
use x11rb::{
    connection::Connection,
    protocol::{
        randr::{ConnectionExt as _, MonitorInfo},
        xfixes::ConnectionExt as _,
        xproto::{
            BUTTON_PRESS_EVENT, BUTTON_RELEASE_EVENT, ConnectionExt as _, ImageFormat, ImageOrder,
            KEY_PRESS_EVENT, KEY_RELEASE_EVENT, MOTION_NOTIFY_EVENT, Window,
        },
        xtest::ConnectionExt as _,
    },
    rust_connection::RustConnection,
};

struct Display {
    connection: RustConnection,
    root: Window,
    output: MonitorInfo,
    timestamp: u32,
    label: String,
    keys: HashMap<u32, u8>,
    cursor: bool,
}

fn within(output: &MonitorInfo, x: i16, y: i16) -> bool {
    let x = i32::from(x) - i32::from(output.x);
    let y = i32::from(y) - i32::from(output.y);
    x >= 0 && y >= 0 && x < i32::from(output.width) && y < i32::from(output.height)
}

pub(super) fn select() -> Result<Box<dyn Surface>> {
    let (connection, screen) = x11rb::connect(None)?;
    let setup = connection.setup();
    let info = &setup.roots[screen];
    let root = info.root;
    ensure!(info.root_depth == 24 && setup.image_byte_order == ImageOrder::LSB_FIRST);
    ensure!(
        setup
            .pixmap_formats
            .iter()
            .any(|p| p.depth == 24 && p.bits_per_pixel == 32)
    );
    ensure!(
        info.allowed_depths
            .iter()
            .flat_map(|d| &d.visuals)
            .any(|v| v.visual_id == info.root_visual
                && (v.red_mask, v.green_mask, v.blue_mask) == (0xff0000, 0xff00, 0xff))
    );
    let version = connection.randr_query_version(1, 5)?.reply()?;
    ensure!((version.major_version, version.minor_version) >= (1, 5));
    let pointer = connection.query_pointer(root)?.reply()?;
    ensure!(pointer.same_screen);
    let mut monitors = connection
        .randr_get_monitors(root, true)?
        .reply()?
        .monitors
        .into_iter()
        .filter(|m| within(m, pointer.root_x, pointer.root_y));
    let output = monitors.next().context("No display at the pointer")?;
    ensure!(monitors.next().is_none() && !output.outputs.is_empty());
    let timestamp = connection
        .randr_get_screen_resources_current(root)?
        .reply()?
        .config_timestamp;
    let name = connection.get_atom_name(output.name)?.reply()?.name;
    let name = String::from_utf8(name)?;
    ensure!(name.len() <= 120 && !name.chars().any(char::is_control));
    let label = format!(
        "{name} · {} × {} · ({}, {})",
        output.width, output.height, output.x, output.y
    );
    let cursor = connection
        .xfixes_query_version(5, 0)
        .is_ok_and(|r| r.reply().is_ok());
    Ok(Box::new(Display {
        connection,
        root,
        output,
        timestamp,
        label,
        keys: HashMap::new(),
        cursor,
    }))
}

fn keys(connection: &RustConnection) -> Result<HashMap<u32, u8>> {
    connection.xtest_get_version(2, 2)?.reply()?;
    let setup = connection.setup();
    let map = connection
        .get_keyboard_mapping(setup.min_keycode, setup.max_keycode - setup.min_keycode + 1)?
        .reply()?;
    ensure!(map.keysyms_per_keycode > 0);
    let mut table = HashMap::new();
    for (i, symbols) in map
        .keysyms
        .chunks(usize::from(map.keysyms_per_keycode))
        .enumerate()
    {
        // The viewer sends modifiers separately. No system keymap changes.
        for &sym in symbols.iter().take(2).filter(|&&sym| sym != 0) {
            table
                .entry(sym)
                .or_insert(setup.min_keycode + u8::try_from(i)?);
        }
    }
    Ok(table)
}

fn emit(
    connection: &RustConnection,
    root: Window,
    keys: &HashMap<u32, u8>,
    event: Event,
) -> Result<()> {
    let (kind, code, x, y) = match event {
        Event::Key(key, down) => {
            let Some(code) = keys.get(&key) else {
                return Ok(());
            };
            (
                if down {
                    KEY_PRESS_EVENT
                } else {
                    KEY_RELEASE_EVENT
                },
                *code,
                0,
                0,
            )
        }
        Event::Button(button, down) => (
            if down {
                BUTTON_PRESS_EVENT
            } else {
                BUTTON_RELEASE_EVENT
            },
            button + 1,
            0,
            0,
        ),
        Event::Move(x, y) => (MOTION_NOTIFY_EVENT, 0, i16::try_from(x)?, i16::try_from(y)?),
    };
    connection
        .xtest_fake_input(kind, code, 0, root, x, y, 0)?
        .check()?;
    Ok(())
}

impl Display {
    fn current(&self) -> Result<()> {
        let resources = self
            .connection
            .randr_get_screen_resources_current(self.root)?;
        let monitors = self.connection.randr_get_monitors(self.root, true)?;
        ensure!(
            resources.reply()?.config_timestamp == self.timestamp
                && monitors.reply()?.monitors.contains(&self.output)
        );
        Ok(())
    }
    fn draw_cursor(&self, bytes: &mut [u8]) -> Result<()> {
        let image = self.connection.xfixes_get_cursor_image()?.reply()?;
        ensure!(image.width > 0 && image.height > 0 && image.width <= 512 && image.height <= 512);
        let x = i32::from(image.x) - i32::from(image.xhot) - i32::from(self.output.x);
        let y = i32::from(image.y) - i32::from(image.yhot) - i32::from(self.output.y);
        for (i, p) in image.cursor_image.into_iter().enumerate() {
            let px = x + (i as i32) % i32::from(image.width);
            let py = y + (i as i32) / i32::from(image.width);
            if px < 0
                || py < 0
                || px >= i32::from(self.output.width)
                || py >= i32::from(self.output.height)
            {
                continue;
            }
            let index = (py as usize * usize::from(self.output.width) + px as usize) * 4;
            let alpha = 255 - (p >> 24);
            for (dest, cursor) in bytes[index..index + 3].iter_mut().zip(p.to_le_bytes()) {
                *dest = cursor.saturating_add((u32::from(*dest) * alpha / 255) as u8);
            }
        }
        Ok(())
    }
    fn focused(&self) -> Result<()> {
        let focus = self.connection.get_input_focus()?.reply()?.focus;
        ensure!(focus > 1);
        let geometry = self.connection.get_geometry(focus)?.reply()?;
        let center = self
            .connection
            .translate_coordinates(
                focus,
                self.root,
                (geometry.width / 2) as i16,
                (geometry.height / 2) as i16,
            )?
            .reply()?;
        ensure!(center.same_screen && within(&self.output, center.dst_x, center.dst_y));
        Ok(())
    }
}
impl Surface for Display {
    fn label(&self) -> &str {
        &self.label
    }
    fn start(&mut self, input: bool) -> Result<(Size, bool)> {
        self.current()?;
        if input {
            self.keys = keys(&self.connection).unwrap_or_default();
        }
        Ok((
            Size::new(self.output.width, self.output.height)?,
            !self.keys.is_empty(),
        ))
    }
    fn capture(&mut self) -> Result<Option<Vec<u8>>> {
        self.current()?;
        let m = &self.output;
        let image = self
            .connection
            .get_image(
                ImageFormat::Z_PIXMAP,
                self.root,
                m.x,
                m.y,
                m.width,
                m.height,
                u32::MAX,
            )?
            .reply()?;
        let mut data = image.data;
        ensure!(image.depth == 24 && data.len() == Size::new(m.width, m.height)?.bytes());
        if self.cursor {
            self.draw_cursor(&mut data)?;
        }
        self.current()?;
        Ok(Some(data))
    }
    fn dispatch(&mut self, event: Event) -> Result<()> {
        self.current()?;
        let event = match event {
            Event::Move(x, y) => {
                let px = self
                    .output
                    .x
                    .checked_add(i16::try_from(x)?)
                    .context("Invalid horizontal position")?;
                let py = self
                    .output
                    .y
                    .checked_add(i16::try_from(y)?)
                    .context("Invalid vertical position")?;
                ensure!(within(&self.output, px, py));
                Event::Move(px.try_into()?, py.try_into()?)
            }
            Event::Button(_, _) => {
                let p = self.connection.query_pointer(self.root)?.reply()?;
                ensure!(p.same_screen && within(&self.output, p.root_x, p.root_y));
                event
            }
            Event::Key(_, _) => {
                self.focused()?;
                event
            }
        };
        emit(&self.connection, self.root, &self.keys, event)
    }
    fn release(&mut self, event: Event) {
        let _ = emit(&self.connection, self.root, &self.keys, event);
    }
}
pub(super) fn cleanup(held: Held) {
    if let Ok((connection, screen)) = x11rb::connect(None)
        && let Ok(table) = keys(&connection)
    {
        let root = connection.setup().roots[screen].root;
        for event in held.releases() {
            let _ = emit(&connection, root, &table, event);
        }
    }
}
