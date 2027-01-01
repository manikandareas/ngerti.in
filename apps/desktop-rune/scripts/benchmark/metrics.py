"""Linux application page residency and scoped process-tree measurements."""

import ctypes
import mmap
import os
import time
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

TICKS = os.sysconf("SC_CLK_TCK")
PAGE_SIZE = mmap.PAGESIZE
LIBC = ctypes.CDLL(None, use_errno=True)
LIBC.mincore.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p]


def resident_pages(file):
    """mincore inspects pages without reading them back into memory."""
    with mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_COPY) as region:
        count = (len(region) + PAGE_SIZE - 1) // PAGE_SIZE
        pages = (ctypes.c_ubyte * count)()
        start = ctypes.addressof(ctypes.c_char.from_buffer(region))
        if LIBC.mincore(start, len(region), pages):
            raise OSError(ctypes.get_errno(), "mincore failed")
        return sum(value & 1 for value in pages), count


def prepare_cache(binary, warm):
    """Only touch private copies of application files. Leave OS caches alone."""
    web = binary.parents[1] / "lib/Ngertiin/web"
    files = [binary]
    if binary.name == "ngertiin-desktop":
        if not (web / "index.html").is_file():
            raise ValueError("Expected the staged Vite bundle")
        files.extend(path for path in web.rglob("*") if path.is_file())
    ready = total = 0
    for path in files:
        info = path.lstat()
        if (
            path.resolve() != path
            or info.st_nlink != 1
            or info.st_uid != os.getuid()
            or not path.is_file()
        ):
            raise ValueError("Use private application copies without links")
        if not info.st_size:
            continue
        with path.open("rb") as file:
            if warm:
                while file.read(1 << 20):
                    pass
            else:
                os.fsync(file.fileno())
                os.posix_fadvise(file.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
            loaded, pages = resident_pages(file)
            ready += loaded
            total += pages
    if ready != (total if warm else 0):
        raise RuntimeError(f"Application page residency mismatch ({ready}/{total})")
    return {"resident": ready, "pages": total, "files": len(files)}


@dataclass(frozen=True)
class Process:
    started: int
    cpu: int
    rss: int
    pss: int


def tree(pid, skip=None):
    """Walk only the supplied process and descendants, including worker threads' children."""
    queue = [pid]
    while queue:
        current = queue.pop()
        if current == skip:
            continue
        path = Path("/proc") / str(current)
        try:
            stat = (path / "stat").read_text()
            name, fields = stat.rsplit(")", 1)
            name = name.split("(", 1)[1]
            fields = fields.split()
            if fields[0] == "Z":
                continue
            memory = {}
            for line in (path / "smaps_rollup").read_text().splitlines():
                key, _, value = line.partition(":")
                if key in ("Rss", "Pss"):
                    memory[key] = int(value.split()[0])
            yield (
                current,
                name,
                Process(
                    int(fields[19]),
                    int(fields[11]) + int(fields[12]),
                    memory["Rss"],
                    memory["Pss"],
                ),
            )
            for children in (path / "task").glob("*/children"):
                try:
                    queue.extend(map(int, children.read_text().split()))
                except (FileNotFoundError, ProcessLookupError):
                    continue
        except (FileNotFoundError, ProcessLookupError):
            if current == pid:
                raise


def snapshot(client, worker, sender=None):
    result = {}
    for root in (client, worker, sender):
        if root is None:
            continue
        for pid, name, sample in tree(root, skip=worker if root == sender else None):
            if pid in result:
                raise RuntimeError(
                    "The shared worker must be separate from the UI tree"
                )
            if root == sender:
                role = "sender"
            elif root == worker:
                role = "worker"
            elif pid == client:
                role = "host"
            else:
                role = "webkit" if name.startswith("WebKit") else "child"
            result[pid] = role, sample
    if client not in result or worker not in result:
        raise RuntimeError("A measured process exited")
    return time.monotonic(), result


def usage(previous, current):
    elapsed = current[0] - previous[0]
    samples = defaultdict(lambda: {"cpu": 0, "rss": 0, "pss": 0, "count": 0})
    for pid, (role, proc) in current[1].items():
        old = previous[1].get(pid)
        ticks = proc.cpu - old[1].cpu if old and old[1].started == proc.started else 0
        keys = [role]
        if role != "sender":
            keys.append("total")
        if role not in ("worker", "sender"):
            keys.append("ui")
        for key in keys:
            sample = samples[key]
            sample["count"] += 1
            sample["cpu"] += 100 * ticks / TICKS / elapsed
            sample["rss"] += proc.rss / 1024
            sample["pss"] += proc.pss / 1024
    return {
        role: {k: round(v, 2) for k, v in values.items()}
        for role, values in samples.items()
    }


def sample(client, worker, seconds, sender=None):
    start = snapshot(client, worker, sender)
    previous = start
    rows = []
    for offset in range(1, seconds + 1):
        time.sleep(max(0, start[0] + offset - time.monotonic()))
        current = snapshot(client, worker, sender)
        rows.append(usage(previous, current))
        previous = current
    return rows
