use super::{Memory, Process, process_tree};
use std::{fs, path::Path};

fn cgroup_limit() -> Option<(u64, u64)> {
    let root = Path::new("/sys/fs/cgroup");
    let group = fs::read_to_string("/proc/self/cgroup").ok()?;
    let relative = group.lines().find_map(|line| line.strip_prefix("0::/"))?;
    let path = root.join(relative).canonicalize().ok()?;
    let mut limit = None;
    for dir in path.ancestors().take_while(|dir| dir.starts_with(root)) {
        let Ok(max) = fs::read_to_string(dir.join("memory.max")) else {
            continue;
        };
        if max.trim() == "max" {
            continue;
        }
        let capacity = max.trim().parse::<u64>().ok()?;
        let used = fs::read_to_string(dir.join("memory.current"))
            .ok()?
            .trim()
            .parse::<u64>()
            .ok()?;
        let available = capacity.saturating_sub(used);
        let (old_cap, old_free) = limit.unwrap_or((u64::MAX, u64::MAX));
        limit = Some((old_cap.min(capacity / 1024), old_free.min(available / 1024)));
    }
    limit
}

pub(super) fn memory() -> Option<Memory> {
    let info = fs::read_to_string("/proc/meminfo").ok()?;
    let value = |key: &str| {
        info.lines().find_map(|line| {
            line.strip_prefix(key)?
                .split_whitespace()
                .next()?
                .parse::<u64>()
                .ok()
        })
    };
    let mut ram = value("MemTotal:")?;
    let mut available = value("MemAvailable:")?;
    if let Some((limit, free)) = cgroup_limit() {
        ram = ram.min(limit);
        available = available.min(free);
    }
    let stalled = fs::read_to_string("/proc/pressure/memory")
        .ok()
        .and_then(|s| {
            s.lines().find_map(|line| {
                line.strip_prefix("full avg10=")?
                    .split_whitespace()
                    .next()?
                    .parse::<f32>()
                    .ok()
            })
        })
        .unwrap_or_default();
    Memory::from_available(ram, available, stalled >= 10.0)
}

fn read_process(pid: i32, page_kib: u64) -> Option<Process> {
    let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    // comm may contain spaces and closing parentheses. Field 3 is the state.
    let fields: Vec<_> = stat.rsplit_once(')')?.1.split_whitespace().collect();
    Some(Process {
        pid,
        parent: fields.get(1)?.parse().ok()?,
        group: fields.get(2)?.parse().ok()?,
        started: fields.get(19)?.parse().ok()?,
        rss: fields.get(21)?.parse::<u64>().ok()?.checked_mul(page_kib)?,
    })
}

pub(super) fn tree(root: Option<i32>, known: &[Process]) -> Option<Vec<Process>> {
    // SAFETY: sysconf has no pointer arguments.
    let unit = u64::try_from(unsafe { libc::sysconf(libc::_SC_PAGESIZE) }).ok()? / 1024;
    if unit == 0 {
        return None;
    }
    let processes: Vec<_> = fs::read_dir("/proc")
        .ok()?
        .flatten()
        .filter_map(|p| {
            let pid = p.file_name().to_str()?.parse().ok()?;
            read_process(pid, unit)
        })
        .collect();
    if processes.is_empty() || root.is_some_and(|pid| !processes.iter().any(|p| p.pid == pid)) {
        return None;
    }
    Some(process_tree(&processes, root, known))
}

pub(super) fn identity(pid: i32) -> Option<u64> {
    Some(read_process(pid, 1)?.started)
}

pub(super) fn signal(process: &Process, signal: i32) {
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    // The pidfd cannot be retargeted if the process exits between the
    // start-time check and delivery. Only signal our exact recorded instance.
    let fd = unsafe { libc::syscall(libc::SYS_pidfd_open, process.pid, 0) };
    if fd < 0 {
        return;
    }
    let fd = unsafe { OwnedFd::from_raw_fd(fd as i32) };
    if identity(process.pid) == Some(process.started) {
        unsafe {
            libc::syscall(
                libc::SYS_pidfd_send_signal,
                fd.as_raw_fd(),
                signal,
                std::ptr::null::<libc::siginfo_t>(),
                0,
            );
        }
    }
}
