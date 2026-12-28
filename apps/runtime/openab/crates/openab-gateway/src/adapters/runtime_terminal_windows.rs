//! Windows ConPTY transport. A terminal has a private job and a private
//! pseudoconsole. Closing it never targets another shell by name or PID.
use super::*;
use base64::Engine;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    env,
    ffi::OsStr,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Component, Path, PathBuf, Prefix},
    ptr::{null, null_mut},
    sync::{
        atomic::{AtomicU64, Ordering as AtomicOrdering},
        Arc,
    },
    time::{Duration as StdDuration, Instant as StdInstant},
};
use windows_sys::Win32::{
    Foundation::WAIT_OBJECT_0,
    Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE,
    },
    System::{Console::*, JobObjects::*, Pipes::CreatePipe, Threading::*},
};

static CAPACITY: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(16);

fn checked(ok: i32) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn wide(value: &OsStr) -> io::Result<Vec<u16>> {
    let mut units: Vec<_> = value.encode_wide().collect();
    if units.contains(&0) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    units.push(0);
    Ok(units)
}

// A project action is an sh command. Git for Windows supplies that shell.
// Never pass it through cmd.exe or pretend another dialect is compatible.
fn shell(name: &str) -> Option<PathBuf> {
    #[cfg(test)]
    if name == "native-fixture" {
        return Some(env::current_exe().ok()?);
    }
    if !matches!(name, "sh" | "bash") {
        return None;
    }
    let mut roots: Vec<_> = ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"]
        .into_iter()
        .filter_map(env::var_os)
        .map(|p| PathBuf::from(p).join("Git"))
        .collect();
    if let Some(home) = env::var_os("LOCALAPPDATA") {
        roots.push(PathBuf::from(home).join("Programs/Git"));
    }
    for dir in env::split_paths(&env::var_os("PATH").unwrap_or_default()) {
        if dir.is_absolute() && dir.join("git.exe").is_file() {
            if let Some(parent) = dir.parent() {
                roots.push(parent.to_owned());
            }
        }
    }
    roots
        .into_iter()
        .filter(|dir| dir.is_absolute())
        // The bin launcher delegates to a different process. Bind the job,
        // exit code and Ctrl+C to the actual MSYS shell in usr/bin.
        .map(|dir| dir.join("usr/bin/bash.exe"))
        .find(|exe| exe.is_file())
}

pub(super) fn available() -> bool {
    shell("sh").is_some()
}

// Pin every component while starting the shell. Only local drive paths are
// supported. Do not follow a replaced checkout, junction or directory symlink.
fn pin_directory(path: &Path) -> io::Result<Vec<File>> {
    if !path.is_absolute()
        || !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
        || path.components().any(|part| match part {
            Component::Normal(n) => n
                .to_str()
                .is_none_or(|s| s.contains(':') || s.ends_with(['.', ' '])),
            Component::ParentDir | Component::CurDir => true,
            _ => false,
        })
    {
        return Err(io::Error::other("A local drive path is required"));
    }
    let mut handles = Vec::new();
    let mut ancestors: Vec<_> = path.ancestors().filter(|p| p.is_absolute()).collect();
    ancestors.reverse();
    for directory in ancestors {
        let file = OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(directory)?;
        let meta = file.metadata()?;
        if !meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err(io::Error::other("Terminal working directory changed"));
        }
        handles.push(file);
    }
    Ok(handles)
}

fn environment(session: &str, executable: &Path) -> io::Result<Vec<u16>> {
    let mut home = PathBuf::from(
        env::var_os("OPENAB_RUNTIME_TERMINAL_HOME")
            .or_else(|| env::var_os("HOME"))
            .ok_or_else(|| io::Error::other("Missing terminal home"))?,
    );
    let _root = pin_directory(&home)?;
    for dir in [
        ".ngertiin",
        "session-homes",
        &format!("{:x}", Sha256::digest(session.as_bytes())),
    ] {
        home.push(dir);
        match fs::create_dir(&home) {
            Err(e) if e.kind() != io::ErrorKind::AlreadyExists => return Err(e),
            _ => {}
        }
        pin_directory(&home)?;
    }
    let _pinned = pin_directory(&home)?;
    // The reclaim job can distinguish this runtime's active leases without
    // inspecting other applications' command lines or private environments.
    let marker = home.join(format!(".ngertiin-owner-{}", std::process::id()));
    match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&marker)
    {
        Ok(_) => {}
        Err(e)
            if e.kind() == io::ErrorKind::AlreadyExists
                && fs::symlink_metadata(&marker)?.is_file() => {}
        Err(e) => return Err(e),
    }
    let mut vars = BTreeMap::new();
    for key in [
        "SYSTEMDRIVE",
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "USERNAME",
        "PROGRAMDATA",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "PROGRAMW6432",
    ] {
        if let Some(value) = env::var_os(key) {
            vars.insert(key, value);
        }
    }
    let home_text = home.to_str().ok_or(io::ErrorKind::InvalidInput)?;
    // The validated drive path is private to this session, including for
    // Windows tools which resolve ~ via HOMEDRIVE and HOMEPATH.
    vars.insert("HOMEDRIVE", home_text[..2].into());
    vars.insert("HOMEPATH", home_text[2..].into());
    let mut paths = vec![
        home.join(".local/bin"),
        executable.parent().unwrap().to_path_buf(),
    ];
    if let Some(root) = executable.ancestors().nth(3) {
        paths.push(root.join("mingw64/bin"));
        paths.push(root.join("cmd"));
    }
    paths.extend(
        env::split_paths(&env::var_os("PATH").unwrap_or_default()).filter(|p| p.is_absolute()),
    );
    vars.insert("PATH", env::join_paths(paths).map_err(io::Error::other)?);
    for (key, tail) in [
        ("HOME", ""),
        ("USERPROFILE", ""),
        ("NGERTIIN_SESSION_HOME", ""),
        ("APPDATA", "AppData/Roaming"),
        ("LOCALAPPDATA", "AppData/Local"),
        ("TEMP", "AppData/Local/Temp"),
        ("TMP", "AppData/Local/Temp"),
        ("XDG_CONFIG_HOME", ".config"),
        ("XDG_CACHE_HOME", ".cache"),
        ("XDG_DATA_HOME", ".local/share"),
        ("XDG_STATE_HOME", ".local/state"),
        ("GIT_CONFIG_GLOBAL", ".gitconfig"),
        ("NPM_CONFIG_USERCONFIG", ".npmrc"),
        ("GNUPGHOME", ".gnupg"),
    ] {
        let dir = if tail.is_empty() {
            home.clone()
        } else {
            home.join(tail)
        };
        if matches!(key, "APPDATA" | "LOCALAPPDATA" | "TEMP") {
            // Create one level at a time so an existing junction is checked
            // before using any descendant.
            let mut next = home.clone();
            for child in tail.split('/') {
                next.push(child);
                match fs::create_dir(&next) {
                    Err(e) if e.kind() != io::ErrorKind::AlreadyExists => return Err(e),
                    _ => {}
                }
                pin_directory(&next)?;
            }
        }
        vars.insert(key, dir.into_os_string());
    }
    for (key, value) in [
        ("TERM", "xterm-256color"),
        ("MSYSTEM", "MINGW64"),
        ("MSYS2_PATH_TYPE", "inherit"),
        ("LANG", "C.UTF-8"),
        ("CHERE_INVOKING", "1"),
        ("GIT_CONFIG_NOSYSTEM", "1"),
        ("NGERTIIN_SESSION_ID", session),
    ] {
        vars.insert(key, value.into());
    }
    #[cfg(test)]
    if session == "console-1" {
        vars.insert("PS1", "ngertiin-ready> ".into());
    }
    let mut block = Vec::new();
    for (key, value) in vars {
        block.extend(key.encode_utf16());
        block.push(u16::from(b'='));
        block.extend(wide(&value)?);
    }
    block.push(0);
    Ok(block)
}

fn pipe() -> io::Result<(File, File)> {
    let mut read = null_mut();
    let mut write = null_mut();
    // SAFETY: CreatePipe initializes two owned, non-inheritable handles.
    unsafe {
        checked(CreatePipe(&mut read, &mut write, null(), 0))?;
        Ok((File::from_raw_handle(read), File::from_raw_handle(write)))
    }
}

struct Console(HPCON);
impl Drop for Console {
    fn drop(&mut self) {
        // SAFETY: this is the sole owner of a successful CreatePseudoConsole.
        unsafe { ClosePseudoConsole(self.0) }
    }
}

struct Attributes(Vec<usize>);
impl Drop for Attributes {
    fn drop(&mut self) {
        // SAFETY: the list is initialized before construction and never resized.
        unsafe { DeleteProcThreadAttributeList(self.0.as_mut_ptr().cast()) }
    }
}

fn launch(
    console: &Console,
    job: &OwnedHandle,
    cwd: &Path,
    session: &str,
    name: &str,
) -> io::Result<OwnedHandle> {
    let executable =
        shell(name).ok_or_else(|| io::Error::other("Install Git for Windows to use this shell"))?;
    let _cwd = pin_directory(cwd)?;
    let env = environment(session, &executable)?;
    let cwd = wide(cwd.as_os_str())?;
    let application = wide(executable.as_os_str())?;
    // Use the same Git Bash executable for both dialects. Select POSIX
    // mode explicitly for sh and keep system and user startup files out
    // of the per-session terminal.
    let arguments = match name {
        "sh" => "--noprofile --norc --posix -i",
        "bash" => "--noprofile --norc -i",
        #[cfg(test)]
        "native-fixture" => "--ignored --nocapture conpty_console_client",
        _ => return Err(io::ErrorKind::InvalidInput.into()),
    };
    let mut line = wide(OsStr::new(&format!(
        "\"{}\" {arguments}",
        executable.display()
    )))?;
    // SAFETY: the attribute list has the size requested by the OS. The
    // pseudoconsole, argument, environment and cwd buffers live through spawn.
    unsafe {
        let mut bytes = 0;
        InitializeProcThreadAttributeList(null_mut(), 1, 0, &mut bytes);
        if bytes == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut list = vec![0usize; bytes.div_ceil(size_of::<usize>())];
        let ptr = list.as_mut_ptr().cast();
        checked(InitializeProcThreadAttributeList(ptr, 1, 0, &mut bytes))?;
        let _attributes = Attributes(list);
        checked(UpdateProcThreadAttribute(
            ptr,
            0,
            PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
            console.0 as *const _,
            size_of::<HPCON>(),
            null_mut(),
            null(),
        ))?;
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = size_of_val(&startup) as u32;
        // With redirected parent streams Windows can duplicate the host's
        // handles even if bInheritHandles is false. Explicit null standard
        // handles let the client attach all three streams to the console.
        // https://github.com/microsoft/terminal/issues/11276
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.lpAttributeList = ptr;
        let mut child = PROCESS_INFORMATION::default();
        checked(CreateProcessW(
            application.as_ptr(),
            line.as_mut_ptr(),
            null(),
            null(),
            0,
            CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED,
            env.as_ptr().cast(),
            cwd.as_ptr(),
            &startup.StartupInfo,
            &mut child,
        ))?;
        let process = OwnedHandle::from_raw_handle(child.hProcess);
        let thread = OwnedHandle::from_raw_handle(child.hThread);
        // Assign before executing any user code. A failed assignment cannot
        // leave a suspended or unsupervised command behind.
        if AssignProcessToJobObject(job.as_raw_handle(), process.as_raw_handle()) == 0
            || ResumeThread(thread.as_raw_handle()) == u32::MAX
        {
            let error = io::Error::last_os_error();
            TerminateProcess(process.as_raw_handle(), 1);
            return Err(error);
        }
        Ok(process)
    }
}

fn dimensions(rows: u16, cols: u16) -> COORD {
    COORD {
        X: cols as i16,
        Y: rows as i16,
    }
}

pub(super) fn start(
    id: &str,
    params: &Value,
    output: Output,
) -> io::Result<mpsc::Sender<PtyCommand>> {
    let permit = CAPACITY
        .try_acquire()
        .map_err(|_| io::Error::other("Too many terminals"))?;
    let session = params["sessionId"]
        .as_str()
        .filter(|s| super::super::runtime_login::valid_attempt_id(s))
        .ok_or_else(|| io::Error::other("Invalid session"))?;
    let cwd = match params.get("cwd") {
        Some(value) => PathBuf::from(
            value
                .as_str()
                .ok_or_else(|| io::Error::other("Invalid checkout"))?,
        ),
        None => PathBuf::from(
            env::var_os("OPENAB_RUNTIME_TERMINAL_CWD")
                .ok_or_else(|| io::Error::other("Invalid runtime cwd"))?,
        ),
    };
    let shell = params["shell"].as_str().unwrap_or("sh");
    let job = crate::windows_job::create()?;
    let (read_in, mut input) = pipe()?;
    let (mut reader, write_out) = pipe()?;
    let mut handle = 0;
    let initial = (size(&params["rows"], 24), size(&params["cols"], 80));
    // SAFETY: both pipe ends are live, synchronous handles. The console
    // obtains its own references. Keeping write_out would prevent EOF.
    let result = unsafe {
        CreatePseudoConsole(
            dimensions(initial.0, initial.1),
            read_in.as_raw_handle(),
            write_out.as_raw_handle(),
            0,
            &mut handle,
        )
    };
    if result < 0 {
        return Err(io::Error::other(format!(
            "CreatePseudoConsole failed ({result})"
        )));
    }
    let console = Arc::new(Console(handle));
    // Closing ConPTY can flush output synchronously on older Windows builds.
    // Even after a reader detaches, keep draining until the console signals EOF.
    let clock = StdInstant::now();
    let last_frame = Arc::new(AtomicU64::new(0));
    let output_clock = last_frame.clone();
    let (send_data, mut data) = mpsc::channel(8);
    tokio::task::spawn_blocking(move || {
        let mut buf = [0; 4096];
        let mut listening = true;
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    output_clock.store(clock.elapsed().as_millis() as u64, AtomicOrdering::Relaxed);
                    if listening {
                        listening = send_data.blocking_send(buf[..n].to_vec()).is_ok()
                    }
                }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
    });
    let process = launch(&console, &job, &cwd, session, shell)?;
    // Keep both original pipe handles until CreateProcessW completes.
    drop(read_in);
    drop(write_out);
    // Serialize resize with keyboard input. A resize on the async task can
    // overtake enqueued keys. MSYS also changes its console input mode at
    // startup and on resize, and can lose the first character of a command
    // sent during that transition. Buffer the first burst without replaying
    // or modifying any input. Output and cancellation stay independent.
    let (writer, mut writes) = mpsc::channel::<PtyCommand>(64);
    let control = Arc::downgrade(&console);
    tokio::task::spawn_blocking(move || {
        let mut ready = StdInstant::now() + StdDuration::from_millis(350);
        let mut last_input: Option<StdInstant> = None;
        let mut current = initial;
        let mut pending = None;
        while let Some(command) = pending.take().or_else(|| writes.blocking_recv()) {
            if writes.is_closed() {
                break;
            }
            match command {
                PtyCommand::Input(text) => {
                    if last_input.is_none() {
                        // A resize may redraw in multiple bursts. Give the
                        // shell time to restore its input mode after the last
                        // redraw, with a hard bound for streaming output.
                        let limit = ready + StdDuration::from_millis(400);
                        loop {
                            let frame = clock
                                + StdDuration::from_millis(
                                    last_frame.load(AtomicOrdering::Relaxed),
                                );
                            let until = ready.max(frame + StdDuration::from_millis(90)).min(limit);
                            let Some(delay) = until.checked_duration_since(StdInstant::now())
                            else {
                                break;
                            };
                            std::thread::sleep(delay);
                        }
                    }
                    if writes.is_closed() {
                        break;
                    }
                    // A burst just after a redraw can be consumed by MSYS
                    // while it switches console modes. Let the first key of
                    // plain text reach the reader separately, and a pasted
                    // line finish echoing before Enter. Echo may be disabled:
                    // bound the wait and never resend, inspect or buffer output.
                    let mut bytes = text.as_bytes();
                    let body = text
                        .strip_suffix("\r\n")
                        .or_else(|| text.strip_suffix(['\n', '\r']))
                        .unwrap_or(&text);
                    if body.len() > 1
                        && bytes[0].is_ascii_graphic()
                        && !body.chars().any(char::is_control)
                        && last_input
                            .is_none_or(|last| last.elapsed() >= StdDuration::from_millis(160))
                    {
                        let mut send = |chunk: &[u8]| -> io::Result<()> {
                            let previous = last_frame.load(AtomicOrdering::Relaxed);
                            input.write_all(chunk)?;
                            let deadline = StdInstant::now() + StdDuration::from_millis(125);
                            while last_frame.load(AtomicOrdering::Relaxed) == previous
                                && !writes.is_closed()
                                && StdInstant::now() < deadline
                            {
                                std::thread::sleep(StdDuration::from_millis(5));
                            }
                            std::thread::sleep(StdDuration::from_millis(15));
                            Ok(())
                        };
                        if send(&bytes[..1]).is_err() || writes.is_closed() {
                            break;
                        }
                        if body.len() == bytes.len() {
                            bytes = &bytes[1..];
                        } else {
                            if send(&bytes[1..body.len()]).is_err() {
                                break;
                            }
                            bytes = &bytes[body.len()..];
                        }
                    }
                    if writes.is_closed() || input.write_all(bytes).is_err() {
                        break;
                    }
                    last_input = Some(StdInstant::now());
                }
                PtyCommand::Resize { mut rows, mut cols } => {
                    // An interactive drag can queue many intermediate sizes.
                    // Coalesce only consecutive resizes, stopping at the first
                    // keyboard event so a later resize never overtakes it.
                    std::thread::sleep(StdDuration::from_millis(25));
                    while let Ok(next) = writes.try_recv() {
                        if let PtyCommand::Resize { rows: r, cols: c } = next {
                            (rows, cols) = (r, c);
                        } else {
                            pending = Some(next);
                            break;
                        }
                    }
                    if (rows, cols) == current {
                        continue;
                    }
                    let Some(pty) = control.upgrade() else {
                        break;
                    };
                    // SAFETY: hold the console through the call only. Closing
                    // the session can still interrupt a blocked input write.
                    let hr = unsafe { ResizePseudoConsole(pty.0, dimensions(rows, cols)) };
                    #[cfg(test)]
                    assert!(hr >= 0, "ResizePseudoConsole returned {hr:#x}");
                    // A transient resize failure must not end a shell.
                    if hr >= 0 {
                        current = (rows, cols);
                        ready = ready.max(StdInstant::now() + StdDuration::from_millis(300));
                        last_input = None;
                    }
                }
                PtyCommand::Ack(_) => unreachable!(),
            }
        }
    });
    let mut exited = tokio::task::spawn_blocking(move || {
        let mut status = 0;
        // SAFETY: process is owned for the entire wait, not reopened by PID.
        unsafe {
            if WaitForSingleObject(process.as_raw_handle(), INFINITE) == WAIT_OBJECT_0
                && GetExitCodeProcess(process.as_raw_handle(), &mut status) != 0
            {
                status as i32
            } else {
                -1
            }
        }
    });
    let id = id.to_owned();
    let (tx, mut rx) = mpsc::channel::<PtyCommand>(32);
    tokio::spawn(async move {
        let mut console = Some(console);
        let mut job = Some(job);
        let mut code = None;
        let mut sent = 0_u64;
        let mut acknowledged = 0_u64;
        loop {
            tokio::select! {
                result=&mut exited,if code.is_none()=>{
                    code=Some(result.unwrap_or(-1));
                    drop(job.take());
                    if let Some(pty)=console.take(){tokio::task::spawn_blocking(move||drop(pty));}
                }
                command=rx.recv()=>{
                    match command {
                        None=>break,
                        Some(PtyCommand::Ack(n))=>if n>acknowledged && n<=sent {acknowledged=n},
                        Some(command) => if code.is_none() &&
                            !matches!(tokio::time::timeout(StdDuration::from_secs(2), writer.send(command)).await, Ok(Ok(()))) {
                            break;
                        },
                    }
                }
                chunk=data.recv(), if sent-acknowledged<8=>{
                    let Some(chunk)=chunk else{break;};
                    sent+=1;
                    let encoded=base64::engine::general_purpose::STANDARD.encode(chunk);
                    let json=data_frame(&id,sent,&encoded);
                    if !output.send(PtyFrame::Data{sequence:sent,json}){break;}
                }
            }
        }
        drop(data);
        drop(writer);
        drop(job);
        if let Some(pty) = console {
            tokio::task::spawn_blocking(move || drop(pty));
        }
        let code = match code {
            Some(status) => status,
            None => exited.await.unwrap_or(-1),
        };
        #[cfg(test)]
        eprintln!("ConPTY process exited with status {code:#x}, {sent} frames");
        drop(permit);
        output.send(PtyFrame::Exit(json!({"jsonrpc":"2.0","method":FRAME_METHOD,"params":{"terminalId":id,"frame":{"type":"exit","code":code}}}).to_string()));
    });
    Ok(tx)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn refuses_unc_parent_and_device_paths() {
        for path in [
            r"\\server\files",
            r"\\?\C:\Windows",
            r"C:\Windows\..\Windows",
            r"C:\Windows:stream",
        ] {
            assert!(pin_directory(Path::new(path)).is_err());
        }
    }

    // Do not include raw terminal frames or filesystem paths in CI output.
    fn diagnosis(data: &[u8]) -> String {
        let s = String::from_utf8_lossy(data).to_lowercase();
        [
            "fatal error",
            "logout",
            "exit",
            "signal",
            "console",
            "warning",
            "denied",
            "failed",
            "cannot",
            "invalid",
            "usage",
            "cygheap",
            "permission denied",
            "no such file",
            "fork",
            "bad file descriptor",
            "could not",
            "not a tty",
            "stty",
            "printf",
            "rintf",
            "written.txt",
            "size.txt",
            "世界",
            "sleep 45",
            "msys",
            "rintf: command not found",
            "printf: command not found",
            "not found",
            "ngertiin-ready",
            "hello",
            "error",
        ]
        .into_iter()
        .filter(|word| s.contains(word))
        .collect::<Vec<_>>()
        .join(",")
    }

    // A native Windows client isolates the ConPTY handles and Job Object
    // from Git for Windows, MSYS and shell start-up.
    #[test]
    #[ignore = "spawned by conpty_native_client_round_trip"]
    fn conpty_console_client() {
        use std::io::IsTerminal;
        if env::var("NGERTIIN_SESSION_ID").as_deref() != Ok("console-fixture") {
            return;
        }
        assert!(io::stdin().is_terminal() && io::stdout().is_terminal());
        println!("native-console-ready");
        let mut line = String::new();
        io::stdin().read_line(&mut line).unwrap();
        assert_eq!(line.trim(), "ping");
        println!("native-console-replied");
        std::process::exit(7);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn conpty_native_client_round_trip() {
        let _serial = super::super::super::runtime_login::TEST_GUARD.lock().await;
        let root = env::temp_dir().join(format!("Console 日本語 {}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        env::set_var("OPENAB_RUNTIME_TERMINAL_HOME", &root);
        let params = json!({"sessionId":"console-fixture","cwd":root,"shell":"native-fixture"});
        let (tx, mut rx) = mpsc::unbounded_channel();
        let input = start("fixture", &params, Output::Replay(tx)).unwrap();
        tokio::time::timeout(Duration::from_secs(15), async {
            let mut bytes = Vec::new();
            let mut sent = false;
            loop {
                match rx.recv().await.unwrap() {
                    PtyFrame::Data { sequence, json } => {
                        let v: Value = serde_json::from_str(&json).unwrap();
                        bytes.extend(
                            base64::engine::general_purpose::STANDARD
                                .decode(v["params"]["frame"]["data"].as_str().unwrap())
                                .unwrap(),
                        );
                        let _ = input.send(PtyCommand::Ack(sequence)).await;
                        if !sent && String::from_utf8_lossy(&bytes).contains("native-console-ready")
                        {
                            sent = true;
                            input
                                .send(PtyCommand::Input("ping\r".into()))
                                .await
                                .unwrap();
                        }
                    }
                    PtyFrame::Exit(json) => {
                        let value: Value = serde_json::from_str(&json).unwrap();
                        assert_eq!(
                            value["params"]["frame"]["code"],
                            7,
                            "Input sent: {sent}; {}",
                            diagnosis(&bytes)
                        );
                        assert!(String::from_utf8_lossy(&bytes).contains("native-console-replied"));
                        break;
                    }
                }
            }
        })
        .await
        .expect("The console did not answer");
        env::remove_var("OPENAB_RUNTIME_TERMINAL_HOME");
        fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn conpty_resize_reconnect_interrupt_and_exit() {
        let _serial = super::super::super::runtime_login::TEST_GUARD.lock().await;
        // Input immediately after resize used to intermittently drop a key.
        // Exercise independent console processes, not a retry after failure.
        for count in 0..32 {
            resized_shell(count).await;
        }
    }

    async fn resized_shell(count: usize) {
        let root = env::temp_dir().join(format!("Terminal 日本語 {}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        env::set_var("OPENAB_RUNTIME_TERMINAL_CWD", &root);
        env::set_var("OPENAB_RUNTIME_TERMINAL_HOME", &root);
        assert_eq!(backend(), Some("conpty-v1"));
        // A completed terminal remains attachable for exit replay until expiry.
        let terminal_id = uuid::Uuid::new_v4().to_string();
        let mut params = json!({"terminalId":terminal_id,"sessionId":"console-1","binding":"a".repeat(32),"cwd":root,"shell":"sh","rows":28,"cols":94});
        let mut first = Terminals::new();
        let (out, mut frames) = mpsc::unbounded_channel();
        first.request("/start", &params, out.clone()).unwrap();
        // The initial ConPTY escape sequences can precede attachment
        // of the shell. Wait for its actual prompt before resizing it.
        let (first_frame, mut transcript) = tokio::time::timeout(Duration::from_secs(18), async {
            let mut first_frame = None;
            let mut bytes = Vec::new();
            loop {
                let message = frames.recv().await.unwrap();
                let value: Value = serde_json::from_str(&message).unwrap();
                let frame = &value["params"]["frame"];
                assert_ne!(
                    frame["type"],
                    "exit",
                    "Shell failed to initialize ({}) after {} bytes; {}",
                    frame["code"],
                    bytes.len(),
                    diagnosis(&bytes)
                );
                first_frame.get_or_insert(message);
                let data = base64::engine::general_purpose::STANDARD
                    .decode(frame["data"].as_str().unwrap())
                    .unwrap();
                bytes.extend(data);
                assert!(bytes.len() < 65536);
                params["sequence"] = frame["sequence"].clone();
                first.request("/ack", &params, out.clone()).unwrap();
                if bytes.windows(15).any(|part| part == b"ngertiin-ready>") {
                    break (first_frame.unwrap(), bytes);
                }
            }
        })
        .await
        .expect("Missing interactive shell prompt");
        for index in 0..=count % 4 {
            params["rows"] = json!(36 + index);
            params["cols"] = json!(99 + index);
            first.request("/resize", &params, out.clone()).unwrap();
        }
        first.request("/detach", &params, out).unwrap();
        let mut reader = Terminals::new();
        let (next, mut replay) = mpsc::unbounded_channel();
        let mut wrong = params.clone();
        wrong["binding"] = json!("b".repeat(32));
        assert!(reader.request("/attach", &wrong, next.clone()).is_err());
        let attachment = reader.request("/attach", &params, next.clone()).unwrap();
        assert_eq!(attachment["exited"], false, "Shell exited during resize");
        assert_eq!(replay.try_recv().unwrap(), first_frame);
        params["sequence"] = serde_json::from_str::<Value>(&first_frame).unwrap()["params"]
            ["frame"]["sequence"]
            .clone();
        reader.request("/ack", &params, next.clone()).unwrap();
        params["data"] =
            json!("printf 'Hello 世界' > written.txt; stty size > size.txt; sleep 45\r");
        reader.request("/input", &params, next.clone()).unwrap();
        // Consume and acknowledge echo and prompt frames while the shell
        // runs. An unacknowledged reader deliberately stalls after eight frames.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
        while fs::read_to_string(root.join("written.txt")).ok().as_deref() != Some("Hello 世界") {
            assert!(
                tokio::time::Instant::now() < deadline,
                "Console {count}: missing UTF-8 checkout output (file bytes {:?}, size file {}, frames {} bytes), synthetic PTY response {:?}",
                fs::metadata(root.join("written.txt")).map(|m| m.len()).ok(),
                root.join("size.txt").exists(),
                transcript.len(),
                diagnosis(&transcript)
            );
            if let Ok(message) =
                tokio::time::timeout(Duration::from_millis(50), replay.recv()).await
            {
                let value: Value = serde_json::from_str(&message.unwrap()).unwrap();
                let frame = &value["params"]["frame"];
                assert_ne!(
                    frame["type"],
                    "exit",
                    "Premature exit {:?}, synthetic PTY response {:?}",
                    frame["code"],
                    diagnosis(&transcript)
                );
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(frame["data"].as_str().unwrap())
                    .unwrap();
                transcript.extend(
                    bytes
                        .into_iter()
                        .take(4096usize.saturating_sub(transcript.len())),
                );
                params["sequence"] = frame["sequence"].clone();
                reader.request("/ack", &params, next.clone()).unwrap();
            }
        }
        let expected = format!("{} {}", params["rows"], params["cols"]);
        while !fs::read_to_string(root.join("size.txt")).is_ok_and(|v| v.trim() == expected) {
            assert!(
                tokio::time::Instant::now() < deadline,
                "Shell did not observe final size {expected}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        tokio::time::sleep(Duration::from_millis(350)).await;
        params["data"] = json!("\u{3}");
        reader.request("/input", &params, next.clone()).unwrap();
        tokio::time::sleep(Duration::from_millis(500)).await;
        params["data"] = json!("exit 7\r");
        reader.request("/input", &params, next.clone()).unwrap();
        let code = tokio::time::timeout(Duration::from_secs(12), async {
            loop {
                let value: Value = serde_json::from_str(&replay.recv().await.unwrap()).unwrap();
                let frame = &value["params"]["frame"];
                if frame["type"] == "exit" {
                    break frame["code"].as_i64();
                }
                params["sequence"] = frame["sequence"].clone();
                reader.request("/ack", &params, next.clone()).unwrap();
            }
        })
        .await
        .expect("Ctrl+C must interrupt the foreground process");
        assert_eq!(code, Some(7));
        // Reconnecting after exit must replay the final status exactly once.
        params["after"] = params["sequence"].clone();
        let (out, mut finished) = mpsc::unbounded_channel();
        let mut history = Terminals::new();
        assert_eq!(
            history.request("/attach", &params, out).unwrap()["exited"],
            true
        );
        let value: Value = serde_json::from_str(&finished.try_recv().unwrap()).unwrap();
        assert_eq!(value["params"]["frame"]["code"], 7);
        assert!(finished.try_recv().is_err());
        env::remove_var("OPENAB_RUNTIME_TERMINAL_CWD");
        env::remove_var("OPENAB_RUNTIME_TERMINAL_HOME");
        fs::remove_dir_all(root).unwrap();
    }
}
