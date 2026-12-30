//! File access on local Windows volumes. Keep ancestor handles open without
//! FILE_SHARE_DELETE and reject reparse points before descending.
use std::{
    fs::{File, OpenOptions},
    io,
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Component, Path, Prefix},
    ptr::{null, null_mut},
};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::{Authorization::*, *},
    Storage::FileSystem::*,
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

pub fn component(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.contains([':', '/', '\\', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control)
        && !matches!(
            stem.as_str(),
            "CON" | "CONIN$" | "CONOUT$" | "AUX" | "PRN" | "NUL" | "CLOCK$"
        )
        && !["COM", "LPT"].iter().any(|p| {
            stem.strip_prefix(p).is_some_and(|n| {
                n.len() == 1 && n.as_bytes()[0].is_ascii_digit() || matches!(n, "¹" | "²" | "³")
            })
        })
}

pub fn local_path(path: &Path) -> bool {
    path.is_absolute()
        && path.components().all(|part| match part {
            Component::Prefix(p) => matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)),
            Component::RootDir => true,
            Component::Normal(n) => n.to_str().is_some_and(component),
            _ => false,
        })
}

fn metadata(file: &File) -> io::Result<BY_HANDLE_FILE_INFORMATION> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the file remains open and Windows fills a correctly sized structure.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    if info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(info)
}

pub fn identity(file: &File) -> io::Result<(u64, u64)> {
    let info = metadata(file)?;
    if info.nNumberOfLinks != 1 || info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok((
        info.dwVolumeSerialNumber.into(),
        (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
    ))
}

pub(crate) fn pin_directory(path: &Path) -> io::Result<(File, (u64, u64))> {
    let file = OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let info = metadata(&file)?;
    if info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY == 0 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok((
        file,
        (
            info.dwVolumeSerialNumber.into(),
            (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
        ),
    ))
}

pub fn open_beneath(base: &Path, relative: &Path) -> io::Result<File> {
    if !local_path(base)
        || relative
            .components()
            .any(|part| !matches!(part,Component::Normal(n) if n.to_str().is_some_and(component)))
    {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut directory = base.to_path_buf();
    let mut parents = Vec::new();
    for part in relative.components() {
        let (file, _) = pin_directory(&directory)?;
        parents.push(file);
        directory.push(part);
    }
    let file = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(directory)?;
    identity(&file)?;
    Ok(file)
}

struct Allocation(*mut std::ffi::c_void);
impl Drop for Allocation {
    fn drop(&mut self) {
        // SAFETY: both GetSecurityInfo and SetEntriesInAclW transfer a LocalAlloc buffer.
        unsafe {
            LocalFree(self.0);
        }
    }
}
fn check(code: u32) -> io::Result<()> {
    if code == 0 {
        Ok(())
    } else {
        Err(io::Error::from_raw_os_error(code as i32))
    }
}

pub fn private(path: &Path, create: bool) -> io::Result<()> {
    if !local_path(path) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let file = OpenOptions::new()
        .access_mode(
            READ_CONTROL | FILE_READ_ATTRIBUTES | if create { WRITE_DAC | WRITE_OWNER } else { 0 },
        )
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(path)?;
    protect(&file, create)
}

pub fn protect(file: &File, create: bool) -> io::Result<()> {
    let info = metadata(file)?;
    if info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY == 0 && info.nNumberOfLinks != 1 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    let handle = file.as_raw_handle();
    // SAFETY: the caller keeps the file open. SID pointers live in the aligned
    // token buffer and the security descriptor until after the final ACL check.
    unsafe {
        let mut token = null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(io::Error::last_os_error());
        }
        let token = OwnedHandle::from_raw_handle(token);
        let mut buffer = [0usize; 128];
        let mut length = 0;
        if GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            buffer.as_mut_ptr().cast(),
            size_of_val(&buffer) as u32,
            &mut length,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        let user = (*(buffer.as_ptr().cast::<TOKEN_USER>())).User.Sid;
        let mut owner = null_mut();
        let mut acl = null_mut();
        let mut descriptor = null_mut();
        check(GetSecurityInfo(
            handle,
            SE_FILE_OBJECT,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            &mut owner,
            null_mut(),
            &mut acl,
            null_mut(),
            &mut descriptor,
        ))?;
        let _descriptor = Allocation(descriptor);
        // Elevated accounts can create entries owned by Administrators by
        // default. Assign only a newly created entry to this token's user.
        if owner.is_null()
            || (EqualSid(user, owner) == 0
                && (!create || IsWellKnownSid(owner, WinBuiltinAdministratorsSid) == 0))
        {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        if create {
            let rule = EXPLICIT_ACCESS_W {
                grfAccessPermissions: FILE_ALL_ACCESS,
                grfAccessMode: SET_ACCESS,
                grfInheritance: if info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0 {
                    SUB_CONTAINERS_AND_OBJECTS_INHERIT
                } else {
                    0
                },
                Trustee: TRUSTEE_W {
                    TrusteeForm: TRUSTEE_IS_SID,
                    TrusteeType: TRUSTEE_IS_USER,
                    ptstrName: user.cast(),
                    ..Default::default()
                },
            };
            let mut restricted = null_mut();
            check(SetEntriesInAclW(1, &rule, null(), &mut restricted))?;
            let _restricted = Allocation(restricted.cast());
            return check(SetSecurityInfo(
                handle,
                SE_FILE_OBJECT,
                OWNER_SECURITY_INFORMATION
                    | DACL_SECURITY_INFORMATION
                    | PROTECTED_DACL_SECURITY_INFORMATION,
                user,
                null_mut(),
                restricted,
                null(),
            ));
        }
        if acl.is_null() {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        for index in 0..(*acl).AceCount {
            let mut ace = null_mut();
            if GetAce(acl, index.into(), &mut ace) == 0 {
                return Err(io::Error::last_os_error());
            }
            let kind = (*ace.cast::<ACE_HEADER>()).AceType;
            if kind == 1 {
                continue;
            } // ACCESS_DENIED_ACE_TYPE
            if kind != 0 {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
            let sid = std::ptr::addr_of_mut!((*ace.cast::<ACCESS_ALLOWED_ACE>()).SidStart).cast();
            if EqualSid(user, sid) == 0
                && IsWellKnownSid(sid, WinLocalSystemSid) == 0
                && IsWellKnownSid(sid, WinBuiltinAdministratorsSid) == 0
            {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
        }
    }
    Ok(())
}

#[test]
fn rejects_device_paths_and_streams() {
    for name in [
        "con", "LPT1.txt", "COM²", "NUL .png", "alias. ", "a:b", "..",
    ] {
        assert!(!component(name));
    }
    assert!(local_path(Path::new(r"C:\Projects\Démonstration 1")));
    assert!(!local_path(Path::new(r"\\host\share\document")));
    assert!(!local_path(Path::new(r"\\.\C:\document")));
}
