use super::Action;
use crate::native_control::windows_session;
use anyhow::{Context, Result, ensure};
use std::{
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::Path,
};
use windows::{
    Win32::{System::Com::*, UI::Accessibility::*},
    core::BSTR,
};
use windows_sys::Win32::{
    Foundation::{HWND, INVALID_HANDLE_VALUE, WAIT_TIMEOUT},
    System::{Diagnostics::ToolHelp::*, Threading::*},
    UI::WindowsAndMessaging::*,
};

pub(super) fn verify_parent() -> Result<()> {
    // SAFETY: the snapshot and parent handles are owned here. No process
    // rights beyond querying the parent's image path are needed.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        ensure!(snapshot != INVALID_HANDLE_VALUE);
        let snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        ensure!(Process32FirstW(snapshot.as_raw_handle(), &mut entry) != 0);
        while entry.th32ProcessID != GetCurrentProcessId() {
            ensure!(Process32NextW(snapshot.as_raw_handle(), &mut entry) != 0);
        }
        let parent = OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            entry.th32ParentProcessID,
        );
        ensure!(!parent.is_null());
        let parent = OwnedHandle::from_raw_handle(parent);
        ensure!(Path::new(&windows_session::executable(&parent)?) == std::env::current_exe()?);
    }
    Ok(())
}

fn automation() -> Result<IUIAutomation> {
    ensure!(windows_session::unlocked());
    // SAFETY: this is the isolated worker's only COM thread. It never owns
    // the app window, and no interface crosses the lifetime of this process.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        Ok(CoCreateInstance(
            &CUIAutomation,
            None,
            CLSCTX_INPROC_SERVER,
        )?)
    }
}

pub(super) fn probe() -> Result<()> {
    let _ = automation()?;
    Ok(())
}

struct Candidate {
    window: HWND,
    path: String,
    title: String,
    pid: u32,
    process: OwnedHandle,
}
fn title(window: HWND) -> Result<String> {
    let mut name = [0u16; 514];
    // SAFETY: pointer and declared UTF-16 capacity refer to the same buffer.
    let n = unsafe { GetWindowTextW(window, name.as_mut_ptr(), name.len() as i32) };
    ensure!((1..=512).contains(&n));
    let value = String::from_utf16(&name[..n as usize])?;
    ensure!(!value.chars().any(char::is_control));
    Ok(value)
}

struct Search<'a> {
    name: &'a str,
    found: Vec<Candidate>,
}
unsafe extern "system" fn collect(window: HWND, arg: isize) -> i32 {
    // SAFETY: EnumWindows calls synchronously with the Search stack pointer.
    let search = unsafe { &mut *(arg as *mut Search<'_>) };
    if unsafe { IsWindowVisible(window) == 0 || IsIconic(window) != 0 } {
        return 1;
    }
    if let Ok((pid, process)) = windows_session::process(window)
        && let Ok(path) = windows_session::executable(&process)
        && Path::new(&path)
            .file_name()
            .and_then(|p| p.to_str())
            .is_some_and(|s| s.eq_ignore_ascii_case(search.name))
        && let Ok(title) = title(window)
    {
        search.found.push(Candidate {
            window,
            path,
            title,
            pid,
            process,
        });
    }
    1
}

pub(super) struct Target {
    pub label: String,
    app: Candidate,
    api: IUIAutomation,
    root: IUIAutomationElement,
}

pub(super) struct Selection {
    element: Option<IUIAutomationElement>,
    description: String,
    remaining: usize,
}

impl Target {
    pub fn select(action: &Action) -> Result<Self> {
        let api = automation()?;
        let mut search = Search {
            name: action.app(),
            found: vec![],
        };
        // SAFETY: collect cannot outlive this call or the search record.
        unsafe {
            ensure!(EnumWindows(Some(collect), (&mut search as *mut Search<'_>) as isize) != 0);
        }
        ensure!(search.found.len() == 1);
        let app = search.found.pop().context("No matching window")?;
        // SAFETY: the HWND was observed on the current desktop. The PID and
        // root are pinned and checked again before any action.
        let root = unsafe { api.ElementFromHandle(windows::Win32::Foundation::HWND(app.window))? };
        ensure!(unsafe { root.CurrentProcessId()? } as u32 == app.pid);
        let label = format!("{}\n{}", app.path, app.title);
        Ok(Self {
            label,
            app,
            api,
            root,
        })
    }

    pub fn active(&self) -> bool {
        let app = &self.app;
        // SAFETY: the process handle stays owned by Candidate. Recheck the
        // input desktop, owning PID, caption and foreground window each time.
        unsafe {
            GetForegroundWindow() == app.window
                && WaitForSingleObject(app.process.as_raw_handle(), 0) == WAIT_TIMEOUT
                && windows_session::process(app.window).is_ok_and(|(pid, _)| pid == app.pid)
                && title(app.window).is_ok_and(|s| s == app.title)
        }
    }

    fn visit(
        &self,
        node: &IUIAutomationElement,
        walker: &IUIAutomationTreeWalker,
        selection: &mut Selection,
        action: &Action,
        depth: usize,
    ) -> Result<()> {
        ensure!(depth < 20 && selection.remaining > 0);
        selection.remaining -= 1;
        // SAFETY: UIA element references stay on this initialized COM worker.
        // Skip embedded processes, passwords and inaccessible subtrees.
        unsafe {
            if node.CurrentProcessId()? as u32 != self.app.pid
                || node.CurrentIsPassword()?.as_bool()
            {
                return Ok(());
            }
            let ty = node.CurrentControlType()?;
            let enabled =
                node.CurrentIsEnabled()?.as_bool() && !node.CurrentIsOffscreen()?.as_bool();
            let button = ty == UIA_ButtonControlTypeId;
            let editable = (ty == UIA_EditControlTypeId || ty == UIA_DocumentControlTypeId)
                && node.CurrentHasKeyboardFocus()?.as_bool()
                && self
                    .api
                    .CompareElements(node, &self.api.GetFocusedElement()?)?
                    .as_bool();
            if enabled && (editable || button) {
                let name = if button {
                    node.CurrentName()?.to_string()
                } else {
                    String::new()
                };
                match action {
                    Action::Inspect { .. } => {
                        if editable {
                            selection.description.push_str("Focused text field\n");
                        }
                        if button && name.len() <= 120 {
                            selection.description.push_str(&format!("Button: {name}\n"));
                        }
                    }
                    Action::Click { button: label, .. } if button && label == &name => {
                        ensure!(selection.element.replace(node.clone()).is_none())
                    }
                    Action::Type { .. } | Action::Read { .. } if editable => {
                        ensure!(selection.element.replace(node.clone()).is_none())
                    }
                    _ => (),
                }
                return Ok(());
            }
            let mut child = walker.GetFirstChildElement(node);
            while let Ok(element) = child {
                self.visit(&element, walker, selection, action, depth + 1)?;
                child = walker.GetNextSiblingElement(&element);
            }
        }
        Ok(())
    }

    pub fn prepare(&self, action: &Action) -> Result<Selection> {
        ensure!(self.active());
        let mut selection = Selection {
            element: None,
            description: String::new(),
            remaining: 512,
        };
        // SAFETY: only descend from the approved root on this COM thread.
        self.visit(
            &self.root,
            &unsafe { self.api.ControlViewWalker()? },
            &mut selection,
            action,
            0,
        )?;
        ensure!(matches!(action, Action::Inspect { .. }) || selection.element.is_some());
        Ok(selection)
    }

    pub fn apply(&self, action: &Action, prior: Selection) -> Result<String> {
        let current = self.prepare(action)?;
        if matches!(action, Action::Inspect { .. }) {
            return Ok(if current.description.is_empty() {
                "No supported controls.".into()
            } else {
                current.description
            });
        }
        let node = current.element.context("Missing control")?;
        let expected = prior.element.context("Missing original control")?;
        // SAFETY: actions exclusively target the same verified element via
        // UI Automation. No focus redirection, key synthesis or clipboard.
        unsafe {
            ensure!(
                self.api.CompareElements(&node, &expected)?.as_bool()
                    && !node.CurrentIsPassword()?.as_bool()
            );
            if matches!(action, Action::Click { .. }) {
                let button: IUIAutomationInvokePattern =
                    node.GetCurrentPatternAs(UIA_InvokePatternId)?;
                ensure!(self.active());
                button.Invoke()?;
                return Ok("Button activated.".into());
            }
            let field: IUIAutomationValuePattern = node.GetCurrentPatternAs(UIA_ValuePatternId)?;
            ensure!(!field.CurrentIsReadOnly()?.as_bool() && field.CurrentValue()?.len() <= 8192);
            ensure!(self.active() && node.CurrentHasKeyboardFocus()?.as_bool());
            if let Action::Type { text, .. } = action {
                field.SetValue(&BSTR::from(text.as_str()))?;
                ensure!(field.CurrentValue()?.to_string() == *text);
                return Ok("Text replaced and verified.".into());
            }
            Ok(field.CurrentValue()?.to_string())
        }
    }
}
