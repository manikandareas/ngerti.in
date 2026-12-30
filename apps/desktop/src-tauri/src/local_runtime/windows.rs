use super::{Memory, Process, process_tree};
use std::{
    io,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr::null,
};
use windows_sys::Win32::{
    Foundation::{FILETIME, INVALID_HANDLE_VALUE},
    System::{
        Diagnostics::ToolHelp::*, JobObjects::*, ProcessStatus::*, SystemInformation::*,
        Threading::*,
    },
};

// The trusted node entry point blocks on its bootstrap pipe. Assign the job
// before delivering it, so all OpenAB, adapter and shell children inherit it.
pub(crate) fn bind(child: &tokio::process::Child) -> io::Result<OwnedHandle> {
    let handle = child
        .raw_handle()
        .ok_or_else(|| io::Error::other("Local host exited before bootstrap."))?;
    // SAFETY: the borrowed child handle remains live and the job is owned by
    // the supervisor. Dropping its last handle terminates only job members.
    unsafe {
        let raw = CreateJobObjectW(null(), null());
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(raw, handle) == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(job)
    }
}

pub(super) fn memory() -> Option<Memory> {
    let mut status = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: dwLength describes the entire writable structure.
    if unsafe { GlobalMemoryStatusEx(&mut status) } == 0 {
        return None;
    }
    Memory::from_available(
        status.ullTotalPhys / 1024,
        status.ullAvailPhys / 1024,
        status.dwMemoryLoad >= 97,
    )
}

fn read_process(p: &PROCESSENTRY32W) -> Option<Process> {
    // SAFETY: only inspect a process through the handle returned by OpenProcess.
    unsafe {
        let raw = OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ,
            0,
            p.th32ProcessID,
        );
        if raw.is_null() {
            return None;
        }
        let handle = OwnedHandle::from_raw_handle(raw);
        let mut counters = PROCESS_MEMORY_COUNTERS::default();
        let mut times = [FILETIME::default(); 4];
        if GetProcessTimes(
            handle.as_raw_handle(),
            &mut times[0],
            &mut times[1],
            &mut times[2],
            &mut times[3],
        ) == 0
            || GetProcessMemoryInfo(
                handle.as_raw_handle(),
                &mut counters,
                size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
            ) == 0
        {
            return None;
        }
        Some(Process {
            pid: p.th32ProcessID as i32,
            parent: p.th32ParentProcessID as i32,
            group: 0,
            started: (u64::from(times[0].dwHighDateTime) << 32) | u64::from(times[0].dwLowDateTime),
            rss: (counters.WorkingSetSize / 1024) as u64,
        })
    }
}

pub(super) fn tree(root: Option<i32>, known: &[Process]) -> Option<Vec<Process>> {
    // SAFETY: snapshot is owned until enumeration finishes. No process is
    // terminated by a PID from the table. Only the job owns termination.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return None;
        }
        let snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut item = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot.as_raw_handle(), &mut item) == 0 {
            return None;
        }
        let mut processes = vec![];
        loop {
            if let Some(row) = read_process(&item) {
                processes.push(row);
            }
            if Process32NextW(snapshot.as_raw_handle(), &mut item) == 0 {
                break;
            }
        }
        if processes.is_empty() || root.is_some_and(|pid| !processes.iter().any(|p| p.pid == pid)) {
            return None;
        }
        Some(process_tree(&processes, root, known))
    }
}
