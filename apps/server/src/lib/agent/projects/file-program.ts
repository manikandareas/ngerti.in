// Fixed host program. It accepts data only, and never reads outside the bound checkout.
export const PROJECT_FILE_PROGRAM = String.raw`
const fs = await import('node:fs/promises');
const path = await import('node:path');
const crypto = await import('node:crypto');
const c = (await import('node:fs')).constants;
const readLimit = 512 * 1024;
const writeLimit = 48 * 1024;
const transferLimit = 100 * 1024 * 1024;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fail = code => { throw Error(code); };
let handle, temporary, localTemporary;
try {
  const input = JSON.parse(Buffer.from(process.argv.at(-1), 'base64').toString('utf8'));
  const root = process.platform === 'win32' ? path.normalize(input.root) : input.root;
  if (typeof root !== 'string' || !path.isAbsolute(root) || await fs.realpath(root) !== root ||
      !(await fs.lstat(root)).isDirectory()) fail('forbidden_path');
  const validPart = part => part && part !== '.' && part !== '..' &&
      part.toLowerCase() !== '.git' && !/[\x00-\x1f\x7f\/]/.test(part) &&
      (process.platform !== 'win32' || (!/[\\:*?"<>|]|[. ]$/.test(part) &&
       !/^(con|conin\$|conout\$|prn|aux|nul|clock\$|(com|lpt)[0-9¹²³])$/i.test(part.split('.')[0].trimEnd())));
  const parts = input.path ? input.path.split('/') : [];
  if (typeof input.path !== 'string' || input.path.length > 4096 ||
      (input.path && !parts.every(validPart))) fail('forbidden_path');
  let target = root;
  for (let i = 0; i < parts.length; i++) {
    target = path.join(target, parts[i]);
    const stat = await fs.lstat(target).catch(error => {
      if (error.code === 'ENOENT' && i === parts.length - 1 && (input.action === 'import' || (input.action === 'write' && input.expectedRevision === null))) return null;
      throw error;
    });
    if (stat && (stat.isSymbolicLink() || (i !== parts.length - 1 && !stat.isDirectory()) ||
        await fs.realpath(target) !== target)) fail('forbidden_path');
  }
  const read = async (file, needHash = true) => {
    const fd = await fs.open(file, c.O_RDONLY | (c.O_NOFOLLOW || 0) | (c.O_NONBLOCK || 0));
    try {
      const stat = await fd.stat();
      if (!stat.isFile()) fail('not_a_file');
      const visible = await fs.lstat(file);
      if (stat.nlink !== 1 || visible.isSymbolicLink() || stat.dev !== visible.dev ||
          stat.ino !== visible.ino || await fs.realpath(file) !== file) fail('forbidden_path');
      if (stat.size > readLimit) fail('file_too_large');
      let buffer = Buffer.allocUnsafe(Math.min(stat.size + 1, readLimit + 1));
      let size = 0;
      while (size <= readLimit) {
        if (size === buffer.length) {
          const grown = Buffer.allocUnsafe(readLimit + 1);
          buffer.copy(grown, 0, 0, size);
          buffer = grown;
        }
        const { bytesRead } = await fd.read(buffer, size, buffer.length - size, size);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > readLimit) fail('file_too_large');
      const bytes = buffer.subarray(0, size);
      return { stat, bytes, revision: needHash ? hash(bytes) : '' };
    } finally { await fd.close(); }
  };
  const textOf = bytes => {
    if (bytes.includes(0)) return null;
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
  };
  if (input.action === 'applications' || input.action === 'open') {
    const available = [];
    const launchers = new Map();
    const discover = async (name, choices) => {
      for (const file of choices) {
        if (!file || !path.isAbsolute(file) || !(await fs.stat(file).catch(()=>null))?.isFile()) continue;
        try { await fs.access(file, c.X_OK); } catch { continue; }
        available.push(name);
        launchers.set(name, file);
        break;
      }
    };
    if (process.platform === 'win32') {
      const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,'Programs'),process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean);
      await discover('File Explorer', [process.env.SystemRoot && path.join(process.env.SystemRoot,'explorer.exe')]);
      for (const [name, file] of [['Visual Studio Code','Microsoft VS Code/Code.exe'],['Cursor','cursor/Cursor.exe'],['Zed','Zed/Zed.exe'],['Sublime Text','Sublime Text/sublime_text.exe']])
        await discover(name, roots.map(p=>path.join(p,file)));
    } else if (process.platform === 'linux' && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) {
      await discover('Files',['/usr/bin/nautilus','/usr/bin/xdg-open']);
      for (const [name, bin] of [['Visual Studio Code','code'],['Cursor','cursor'],['Zed','zed'],['Sublime Text','subl']])
        await discover(name,['/usr/bin','/usr/local/bin','/snap/bin',path.join(process.env.HOME||'','.local/bin')].map(p=>path.join(p,bin)));
    } else if (process.platform === 'darwin') {
      available.push('Finder');
      for (const name of ['Visual Studio Code', 'Cursor', 'Zed', 'Xcode', 'Sublime Text']) {
        const bundle = '/Applications/' + name + '.app';
        if (await fs.realpath(bundle).catch(() => null) === bundle && (await fs.lstat(bundle)).isDirectory())
          available.push(name);
      }
    }
    if (input.action === 'open') {
      if (!available.includes(input.application)) fail('editor_missing');
      const info = await fs.lstat(target);
      if (input.path && !info.isFile()) fail('not_a_file');
      if (!input.path && !info.isDirectory()) fail('not_a_directory');
      const { execFileSync, spawn } = await import('node:child_process');
      try {
        if (process.platform === 'darwin') {
          const args = input.application === 'Finder' ? ['-R', target] :
            ['-a', '/Applications/' + input.application + '.app', target];
          execFileSync('/usr/bin/open', args, { stdio: 'ignore', timeout: 8000 });
        } else {
          const file = launchers.get(input.application);
          const args = input.application === 'File Explorer' ? ['/select,',target] :
            input.application === 'Files' ? (file.endsWith('/nautilus') ? ['--select',target] : [info.isDirectory()?target:path.dirname(target)]) : [target];
          await new Promise((resolve,reject)=>{
            const child = spawn(file,args,{detached:true,stdio:'ignore',windowsHide:false});
            child.once('error',reject);
            child.once('spawn',()=>{child.unref();resolve();});
          });
        }
      } catch { fail('editor_missing'); }
    }
    process.stdout.write(JSON.stringify({ available }));
  } else if (input.action === 'list') {
    if (!(await fs.stat(target)).isDirectory()) fail('not_a_directory');
    const entries = [];
    let truncated = false;
    const dir = await fs.opendir(target);
    for await (const entry of dir) {
      if (!validPart(entry.name) || entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile())) continue;
      if (entries.length >= 500) { truncated = true; break; }
      entries.push({ name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file' });
    }
    entries.sort((a,b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1);
    process.stdout.write(JSON.stringify({ entries, truncated }));
  } else if (input.action === 'search') {
    const query = input.query.toLowerCase();
    const queue = [''];
    const entries = [];
    const deadline = Date.now() + 8000;
    let scanned = 0;
    let visited = 0;
    let truncated = false;
    scan: while (queue.length && entries.length < 100 && visited < 12000) {
      const relative = queue.pop();
      const folder = path.join(root, relative);
      if (await fs.realpath(folder).catch(() => '') !== folder) continue;
      const dir = await fs.opendir(folder).catch(() => null);
      if (!dir) continue;
      for await (const entry of dir) {
        if (++visited > 12000 || entries.length >= 100 || Date.now() > deadline || scanned > 32 * 1024 * 1024) {
          truncated = true; break scan;
        }
        if (!validPart(entry.name) || entry.isSymbolicLink()) continue;
        const candidate = relative ? relative + '/' + entry.name : entry.name;
        if (candidate.length > 4096) continue;
        if (input.content) {
          if (entry.isDirectory() && !['node_modules','.cache','.next','target','dist','vendor'].includes(entry.name)) queue.push(candidate);
          if (!entry.isFile()) continue;
          const filename = path.join(root,candidate);
          if (await fs.realpath(filename).catch(() => '') !== filename) continue;
          const file = await read(filename, false).catch(() => null);
          if (!file) continue;
          scanned += file.bytes.length;
          const text = textOf(file.bytes);
          if (!text || !text.toLowerCase().includes(query)) continue;
          let line = 0;
          for (const source of text.split('\n')) {
            line++;
            const index = source.toLowerCase().indexOf(query);
            if (index === -1) continue;
            const start = Math.max(0,index-70);
            entries.push({ path:candidate, kind:'file', line, column:index+1, snippet:source.slice(start,start+240).trim() });
            if (entries.length === 100) { truncated = true; break scan; }
          }
          continue;
        }
        if (candidate.toLowerCase().includes(query) && (entry.isFile() || entry.isDirectory()))
          entries.push({ path: candidate, kind: entry.isDirectory() ? 'directory' : 'file' });
        if (entry.isDirectory()) queue.push(candidate);
      }
    }
    process.stdout.write(JSON.stringify({ entries, truncated: truncated || queue.length > 0 }));
  } else if (input.action === 'index') {
    // The browser ranks file mentions itself, so it receives the checkout's path list once.
    let names = null, partial = false;
    try {
      const { execFileSync } = await import('node:child_process');
      names = execFileSync(process.platform==='win32' ? process.env.NGERTIIN_PROJECT_GIT : 'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: root, stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000, maxBuffer: 64 * 1024 * 1024,
      }).toString('utf8').split('\0').filter(Boolean);
    } catch {}
    if (!names) {
      names = [];
      const skip = ['node_modules','.cache','.next','target','dist','build','vendor','.venv'];
      const queue = [''];
      const deadline = Date.now() + 8000;
      let visited = 0;
      while (queue.length && visited < 50000 && Date.now() < deadline) {
        const relative = queue.shift();
        const folder = path.join(root, relative);
        if (await fs.realpath(folder).catch(() => '') !== folder) continue;
        const dir = await fs.opendir(folder).catch(() => null);
        if (!dir) continue;
        for await (const entry of dir) {
          if (++visited > 50000) break;
          if (!validPart(entry.name) || entry.isSymbolicLink()) continue;
          const candidate = relative ? relative + '/' + entry.name : entry.name;
          if (entry.isDirectory()) { if (!skip.includes(entry.name)) queue.push(candidate); }
          else if (entry.isFile()) names.push(candidate);
        }
      }
      partial = queue.length > 0;
    }
    const paths = [];
    let bytes = 0;
    for (const name of new Set(names)) {
      if (name.length > 4096 || !name.split('/').every(validPart)) continue;
      bytes += name.length + 3;
      if (paths.length >= 20000 || bytes > 640 * 1024) { partial = true; break; }
      paths.push(name);
    }
    process.stdout.write(JSON.stringify({ paths, truncated: partial }));
  } else if (input.action === 'read') {
    if (!parts.length) fail('not_a_file');
    const file = await read(target);
    const text = textOf(file.bytes);
    process.stdout.write(JSON.stringify({ size: file.bytes.length, revision: file.revision, binary: text === null, data: text === null && !input.preview ? undefined : file.bytes.toString('base64') }));
  } else if (input.action === 'import') {
    if (!parts.length || !Number.isSafeInteger(input.size) || input.size <= 0 || input.size > transferLimit) fail('file_too_large');
    if (await fs.lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) fail('file_changed');
    const parent = path.dirname(target);
    if (await fs.realpath(parent) !== parent) fail('forbidden_path');
    const staging = await fs.realpath(input.background && process.env.NGERTIIN_PROJECT_RECEIPT || parent);
    if (!(await fs.lstat(staging)).isDirectory()) fail('forbidden_path');
    const candidate = path.join(staging, '.ngertiin-import-' + crypto.randomUUID());
    handle = await fs.open(candidate, c.O_WRONLY | c.O_CREAT | c.O_EXCL | (c.O_NOFOLLOW || 0), 384);
    temporary = candidate;
    const checksum = crypto.createHash('sha256');
    let size = 0;
    const response = await fetch(input.url, { redirect: 'error', signal: AbortSignal.timeout(input.background ? 12 * 60 * 1000 : 24000) }).catch(() => fail('transfer_failed'));
    let percent = -1;
    const progress = () => {
      const next = Math.min(99, Math.floor(size * 100 / input.size));
      if (input.background && next !== percent) {
        percent = next; process.stderr.write('Downloading attachment: ' + percent + '%\n');
      }
    };
    progress();
    if (!response.ok || !response.body) fail('transfer_failed');
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > input.size) fail('transfer_failed');
      checksum.update(chunk);
      await handle.writeFile(chunk);
      progress();
    }
    if (size !== input.size) fail('transfer_failed');
    await handle.sync();
    await handle.close();
    handle = undefined;
    if (await fs.realpath(parent) !== parent) fail('forbidden_path');
    try { await fs.link(temporary, target); } catch (error) {
      if (error.code === 'EEXIST') fail('file_changed');
      if (error.code !== 'EXDEV') throw error;
      // A checkout on another volume needs a short, exclusive local staging copy.
      const candidate = path.join(parent, '.ngertiin-import-' + crypto.randomUUID());
      await fs.copyFile(temporary, candidate, c.COPYFILE_EXCL);
      localTemporary = candidate;
      const copy = await fs.open(localTemporary, c.O_RDONLY | (c.O_NOFOLLOW || 0));
      try { await copy.sync(); } finally { await copy.close(); }
      if (await fs.realpath(parent) !== parent) fail('forbidden_path');
      await fs.link(localTemporary, target).catch(error => { if (error.code === 'EEXIST') fail('file_changed'); throw error; });
    }
    process.stdout.write(JSON.stringify({ size, revision: checksum.digest('hex') }));
  } else if (input.action === 'write') {
    if (!parts.length || typeof input.text !== 'string') fail('invalid_path');
    const bytes = Buffer.from(input.text, 'utf8');
    if (bytes.length > writeLimit) fail('file_too_large');
    const current = await read(target).catch(error => {
      if (error.code === 'ENOENT' && input.expectedRevision === null) return null;
      throw error;
    });
    if (current && textOf(current.bytes) === null) fail('not_a_file');
    if ((current?.revision ?? null) !== input.expectedRevision) fail('file_changed');
    const parent = path.dirname(target);
    if (await fs.realpath(parent) !== parent) fail('forbidden_path');
    temporary = path.join(parent, '.ngertiin-edit-' + crypto.randomUUID());
    handle = await fs.open(temporary, c.O_WRONLY | c.O_CREAT | c.O_EXCL | (c.O_NOFOLLOW || 0), current ? current.stat.mode & 511 : 384);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    if (await fs.realpath(parent) !== parent) fail('forbidden_path');
    if (input.expectedRevision === null) {
      await fs.link(temporary, target).catch(error => { if (error.code === 'EEXIST') fail('file_changed'); throw error; });
    } else {
      const checked = await read(target);
      if (checked.revision !== input.expectedRevision || checked.stat.ino !== current.stat.ino ||
          checked.stat.dev !== current.stat.dev || await fs.realpath(target) !== target) fail('file_changed');
      await fs.rename(temporary, target);
      temporary = undefined;
    }
    process.stdout.write(JSON.stringify({ revision: hash(bytes), size: bytes.length }));
  } else fail('invalid_path');
} catch (error) {
  const code = error.code === 'ENOENT' ? 'file_not_found' : ['EACCES', 'ELOOP'].includes(error.code) ? 'forbidden_path' : error.message;
  const codes = { file_changed: 17, forbidden_path: 18, invalid_path: 19, file_too_large: 20, file_not_found: 21, not_a_file: 22, not_a_directory: 22, transfer_failed: 24, editor_missing: 25 };
  const status = codes[code] || 1;
  process.stdout.write(JSON.stringify({ error: status === 1 ? 'file_operation_failed' : code }));
  process.exitCode = status;
} finally {
  await handle?.close().catch(() => {});
  if (temporary) await fs.unlink(temporary).catch(() => {});
  if (localTemporary) await fs.unlink(localTemporary).catch(() => {});
}
`
