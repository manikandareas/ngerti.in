//! Read only the selection requested in the public transcript. No URLs, files,
//! shell interpolation, clipboard transfers or text on the command line.
use super::*;
use crate::workspace::Reading;
use rune::PopupItem;
use std::{
    io::Write,
    process::{Child, Command, Stdio},
    time::Duration,
};

pub(super) struct Speech(Child);
impl Drop for Speech {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn voice(rate: Reading) -> Command {
    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("/usr/bin/say");
        command.args([
            "-r",
            match rate {
                Reading::Slow => "125",
                Reading::Fast => "225",
                _ => "175",
            },
            "-f",
            "-",
        ]);
        command
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        let mut command = Command::new(
            std::path::PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe"),
        );
        let speed = match rate {
            Reading::Slow => -3,
            Reading::Fast => 3,
            _ => 0,
        };
        command.creation_flags(0x08000000).args(["-NoProfile","-NonInteractive","-Command",
            &format!("$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech; [Console]::InputEncoding=[System.Text.Encoding]::UTF8; $reader=New-Object System.Speech.Synthesis.SpeechSynthesizer; $reader.Rate={speed}; $reader.Speak([Console]::In.ReadToEnd())")]);
        command
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let mut command = Command::new("espeak-ng");
        command.args([
            "--stdin",
            "-s",
            match rate {
                Reading::Slow => "125",
                Reading::Fast => "225",
                _ => "175",
            },
        ]);
        command
    }
}

fn start(text: &str, rate: Reading) -> std::io::Result<Speech> {
    let mut speech = Speech(
        voice(rate)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?,
    );
    let mut pipe = speech.0.stdin.take().unwrap();
    // Keep platform-specific inline speech directives inert.
    let text = text.replace("[[", "[ [");
    std::thread::spawn(move || {
        let _ = pipe.write_all(text.as_bytes());
    });
    Ok(speech)
}

pub(super) fn menu(history: El) -> El {
    history.selection_menu(
        |s: &State, context, menu| {
            if s.nav.tasks.reading != Reading::Off && !context.text().trim().is_empty() {
                menu.item(PopupItem::new("read-aloud", tr("Read aloud")))
            } else {
                menu
            }
        },
        |s: &mut State, action, context, tx| {
            if action != "read-aloud"
                || s.nav.tasks.reading == Reading::Off
                || !s.composing_here()
                || s.nav.has_overlay()
                || context.text().trim().is_empty()
            {
                return;
            }
            s.transcript.speech = None;
            match start(context.text(), s.nav.tasks.reading) {
                Ok(child) => {
                    s.transcript.speech = Some(child);
                    tx.wake_after(Duration::from_millis(120));
                }
                Err(_) => s.notice = unavailable().into(),
            }
        },
    )
}

fn unavailable() -> &'static str {
    if cfg!(target_os = "linux") {
        tr("Read aloud requires eSpeak NG and an audio output.")
    } else {
        tr("Read aloud requires a local voice and an audio output.")
    }
}

pub(crate) fn poll(s: &mut State, tx: &mut Tx) -> bool {
    let active =
        s.composing_here() && s.platform.foreground() && s.nav.tasks.reading != Reading::Off;
    let Some(child) = &mut s.transcript.speech else {
        return false;
    };
    if active {
        match child.0.try_wait() {
            Ok(None) => {
                tx.wake_after(Duration::from_millis(200));
                return false;
            }
            Ok(Some(status)) if status.success() => {}
            _ => s.notice = unavailable().into(),
        }
    }
    s.transcript.speech = None;
    true
}
