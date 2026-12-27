//! Restrict native input to the normal interactive desktop and a process
//! in this user's session with the same token integrity level.
use anyhow::{Result, ensure};
use std::{
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr::null_mut,
};
use windows_sys::Win32::{
    Foundation::{HANDLE, HWND},
    Security::*,
    System::{RemoteDesktop::ProcessIdToSessionId, StationsAndDesktops::*, Threading::*},
    UI::WindowsAndMessaging::GetWindowThreadProcessId,
};

pub fn unlocked() -> bool {
    // SAFETY: close only the new OpenInputDesktop handle. Windows writes a
    // bounded, zero-terminated name to the provided UTF-16 buffer.
    unsafe {
        let desktop = OpenInputDesktop(0, 0, DESKTOP_READOBJECTS);
        if desktop.is_null() {
            return false;
        }
        let mut name = [0u16; 64];
        let mut length = 0;
        let ok = GetUserObjectInformationW(
            desktop,
            UOI_NAME,
            name.as_mut_ptr().cast(),
            size_of_val(&name) as u32,
            &mut length,
        );
        CloseDesktop(desktop);
        ok != 0
            && name
                .iter()
                .copied()
                .take_while(|n| *n != 0)
                .eq("Default".encode_utf16())
    }
}

fn token(process: HANDLE) -> Result<OwnedHandle> {
    let mut raw = null_mut();
    // SAFETY: process is a live handle or the current process pseudo-handle.
    unsafe {
        ensure!(OpenProcessToken(process, TOKEN_QUERY, &mut raw) != 0);
        Ok(OwnedHandle::from_raw_handle(raw))
    }
}

fn identity(token: &OwnedHandle, kind: TOKEN_INFORMATION_CLASS) -> Result<Box<[usize; 128]>> {
    let mut buffer = Box::new([0usize; 128]);
    let mut n = 0;
    // SAFETY: the box keeps the token's embedded SID pointers stable.
    ensure!(
        unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                kind,
                buffer.as_mut_ptr().cast(),
                size_of_val(buffer.as_ref()) as u32,
                &mut n,
            )
        } != 0
    );
    ensure!(n as usize >= size_of::<SID_AND_ATTRIBUTES>());
    Ok(buffer)
}

pub fn process(window: HWND) -> Result<(u32, OwnedHandle)> {
    ensure!(unlocked());
    let mut pid = 0;
    let (mut local, mut remote) = (0, 0);
    // SAFETY: all output pointers are live. The two classes queried below
    // start with SID_AND_ATTRIBUTES. Both buffers outlive EqualSid.
    unsafe {
        ensure!(GetWindowThreadProcessId(window, &mut pid) != 0 && pid != 0);
        ensure!(
            ProcessIdToSessionId(GetCurrentProcessId(), &mut local) != 0
                && ProcessIdToSessionId(pid, &mut remote) != 0
                && local != 0
                && local == remote
        );
        let handle = OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            0,
            pid,
        );
        ensure!(!handle.is_null());
        let handle = OwnedHandle::from_raw_handle(handle);
        let this = token(GetCurrentProcess())?;
        let target = token(handle.as_raw_handle())?;
        for kind in [TokenUser, TokenIntegrityLevel] {
            let a = identity(&this, kind)?;
            let b = identity(&target, kind)?;
            ensure!(
                EqualSid(
                    (*(a.as_ptr().cast::<SID_AND_ATTRIBUTES>())).Sid,
                    (*(b.as_ptr().cast::<SID_AND_ATTRIBUTES>())).Sid
                ) != 0
            );
        }
        Ok((pid, handle))
    }
}
pub fn executable(handle: &OwnedHandle) -> Result<String> {
    let mut path = vec![0u16; 32768];
    let mut n = path.len() as u32;
    // SAFETY: the length is in UTF-16 units and handle remains borrowed.
    ensure!(
        unsafe { QueryFullProcessImageNameW(handle.as_raw_handle(), 0, path.as_mut_ptr(), &mut n) }
            != 0
    );
    Ok(String::from_utf16(&path[..n as usize])?)
}
