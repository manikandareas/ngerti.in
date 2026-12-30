//! Private, non-inheritable process jobs. A handle identifies the owned tree
//! even when the original process exits and its numeric PID can be reused.
use std::{
    io,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr::null,
    sync::Arc,
};
use windows_sys::Win32::{
    Foundation::{INVALID_HANDLE_VALUE, WAIT_TIMEOUT},
    System::{Diagnostics::ToolHelp::*, JobObjects::*, Threading::*},
};

fn check(ok: i32) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

pub(crate) fn create() -> io::Result<OwnedHandle> {
    // SAFETY: unnamed job, owned here, and an exactly sized limit structure.
    unsafe {
        let raw = CreateJobObjectW(null(), null());
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        check(SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of_val(&limits) as u32,
        ))?;
        Ok(job)
    }
}

pub(crate) fn stop(job: &OwnedHandle) {
    // SAFETY: this never opens a process or job supplied by the caller.
    unsafe {
        TerminateJobObject(job.as_raw_handle(), 1);
    }
}

pub(crate) fn suspend(command: &mut tokio::process::Command) {
    command.creation_flags(CREATE_SUSPENDED | CREATE_NO_WINDOW);
}

pub(crate) fn supervise(child: &tokio::process::Child) -> io::Result<Arc<OwnedHandle>> {
    let process = child
        .raw_handle()
        .ok_or_else(|| io::Error::other("Child exited"))?;
    let job = create()?;
    // SAFETY: the live child owns process. Tokio closes the primary thread
    // handle on spawn. Find the still-suspended thread of that exact live
    // process, recheck its owner after opening it, and only then resume.
    unsafe {
        check(AssignProcessToJobObject(job.as_raw_handle(), process))?;
        let pid = GetProcessId(process);
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut thread = THREADENTRY32 {
            dwSize: size_of::<THREADENTRY32>() as u32,
            ..Default::default()
        };
        check(Thread32First(snapshot.as_raw_handle(), &mut thread))?;
        loop {
            if thread.th32OwnerProcessID == pid && pid != 0 {
                let handle = OpenThread(
                    THREAD_SUSPEND_RESUME | THREAD_QUERY_LIMITED_INFORMATION,
                    0,
                    thread.th32ThreadID,
                );
                if handle.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let handle = OwnedHandle::from_raw_handle(handle);
                if GetProcessIdOfThread(handle.as_raw_handle()) != pid
                    || WaitForSingleObject(process, 0) != WAIT_TIMEOUT
                {
                    return Err(io::Error::other("Child identity changed"));
                }
                if ResumeThread(handle.as_raw_handle()) != 1 {
                    return Err(io::Error::other("The runtime child could not resume"));
                }
                return Ok(Arc::new(job));
            }
            check(Thread32Next(snapshot.as_raw_handle(), &mut thread))?;
        }
    }
}

/// The desktop/CLI launcher holds the only writer to stdin. Losing that writer
/// must also reap this runtime's adapters when the launcher is terminated.
pub fn supervise_desktop_runtime() -> io::Result<Option<OwnedHandle>> {
    if std::env::var("OPENAB_DESKTOP_LIFETIME").as_deref() != Ok("stdin") {
        return Ok(None);
    }
    let job = create()?;
    // SAFETY: the current process is added before OpenAB starts any adapters.
    unsafe {
        check(AssignProcessToJobObject(
            job.as_raw_handle(),
            GetCurrentProcess(),
        ))?;
    }
    std::thread::Builder::new()
        .name("launcher-lifetime".into())
        .spawn(|| {
            use std::io::Read;
            // There are no commands or credentials on this channel.
            let _ = std::io::stdin().read(&mut [0]);
            std::process::exit(0);
        })?;
    Ok(Some(job))
}

/// Reclamation needs evidence that all earlier adapters, helpers and terminal
/// jobs have drained. A missing or unqueryable job never establishes idleness.
pub(crate) fn idle() -> bool {
    if std::env::var("OPENAB_DESKTOP_LIFETIME").as_deref() != Ok("stdin") {
        return false;
    }
    let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
    // SAFETY: a null job selects this process's current job. The structure
    // length matches the requested class.
    unsafe {
        QueryInformationJobObject(
            std::ptr::null_mut(),
            JobObjectBasicAccountingInformation,
            (&mut info as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(),
            size_of_val(&info) as u32,
            std::ptr::null_mut(),
        ) != 0
            && info.ActiveProcesses == 1
    }
}

/// Own one fixed project worker until it exits. An interrupted pipe owner
/// can terminate the supervisor by handle and Windows closes its whole job.
pub async fn run_project_worker() -> io::Result<i32> {
    let executable = std::env::current_exe()?;
    let directory = executable.parent().ok_or(io::ErrorKind::NotFound)?;
    let mut command = tokio::process::Command::new(directory.join("node.exe"));
    command
        .arg(directory.join("project-host.mjs"))
        .arg("--work")
        .stdin(std::process::Stdio::inherit())
        .stdout(std::process::Stdio::inherit())
        .stderr(std::process::Stdio::inherit())
        .kill_on_drop(true);
    suspend(&mut command);
    let mut child = command.spawn()?;
    let _job = supervise(&child)?;
    Ok(child.wait().await?.code().unwrap_or(1))
}
