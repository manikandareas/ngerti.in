#!/usr/bin/env python3
"""Paired, foreground Linux release measurements. See the Rune baseline for setup."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import time
from pathlib import Path

from metrics import prepare_cache, sample
from screen import Screen, now
from workloads import scroll, streaming, tabs, viewer


def paths(args, app):
    """Restrict launches to Client Only profiles on the same test API."""
    root = args.root.resolve()
    if (
        os.environ.get("NGERTIIN_TEST_SESSION") != "1"
        or not root.name.startswith("ngertiin-parity-")
        or not root.is_dir()
    ):
        raise ValueError("Use an isolated Ngertiin fixture and NGERTIIN_TEST_SESSION=1")
    run = app == "rune"
    binary = (
        args.stage.resolve()
        / "usr/bin"
        / ("ngertiin-desktop-rune" if run else "ngertiin-desktop")
    )
    env = os.environ.copy()
    home = root / ("rune-home" if run else "c-home")
    profile = root / ("Private account with spaces" if run else "Client")
    local = json.loads((root / "Private account with spaces/profile.json").read_text())
    reference = root / "Client"
    client = json.loads((reference / "profile.json").read_text())
    origin = local["serverOrigin"]
    if (
        not re.fullmatch(r"https://127\.0\.0\.1:[0-9]{1,5}", origin)
        or origin != client["serverOrigin"]
    ):
        raise ValueError("Expected a matching Client Only reference profile")
    # Tauri stores mode preferences under the signed-in account. Older
    # profiles may also resume the supervisor with no explicit mode.
    runtime = reference / "local-runtime"
    for path in runtime.rglob("desktop-mode.json"):
        if json.loads(path.read_text())["mode"] != "client_only":
            raise ValueError("Disable the reference profile's local runtime")
    for path in runtime.rglob("resume-on-open.json"):
        if json.loads(path.read_text()) is not False:
            raise ValueError(
                "Disable automatic runtime startup in the reference profile"
            )
    env.update(
        HOME=str(home), USERPROFILE=str(home), NGERTIIN_DESKTOP_HOME=str(profile)
    )
    if run:
        env["NGERTIIN_RUNE_FIXTURE"] = str(root)
    else:
        env.pop("NGERTIIN_RUNE_FIXTURE", None)
    return binary, home, env


def emit(**values):
    print(json.dumps(values, separators=(",", ":")), flush=True)


def launch(args, screen):
    apps = ("rune", "tauri")
    for app in apps:
        binary, _, _ = paths(args, app)
        with binary.open("rb") as file:
            emit(app=app, sha256=hashlib.file_digest(file, "sha256").hexdigest())
    # Alternate first application and cache condition. Both start fresh each time.
    for pair in range(args.pairs):
        order = apps if pair % 2 == 0 else apps[::-1]
        for warm in (False, True) if pair % 2 == 0 else (True, False):
            for app in order:
                binary, home, env = paths(args, app)
                cache = prepare_cache(binary, warm)
                start = now()
                process = subprocess.Popen(
                    [binary],
                    env=env,
                    cwd=home,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                )
                try:
                    timing = screen.confirm_workspace(process.pid, app, start)
                    emit(app=app, pair=pair, warm=warm, cache=cache, **timing)
                    if warm and pair == args.pairs - 1 and args.idle:
                        time.sleep(3)
                        idle = sample(process.pid, args.worker, args.idle, args.sender)
                        if not screen.active(process.pid):
                            raise RuntimeError("Window lost focus")
                        emit(app=app, idle=idle)
                finally:
                    if screen.active(process.pid):
                        screen.key("q", ctrl=True)
                    try:
                        process.wait(6)
                    except subprocess.TimeoutExpired:
                        process.terminate()
                        process.wait(6)
                        raise
                if process.returncode:
                    raise RuntimeError(f"{app} exited with {process.returncode}")
                time.sleep(1)


def measure(args, screen):
    binary, _, env = paths(args, args.app)
    process = Path(f"/proc/{args.pid}")
    if process.joinpath("exe").resolve() != binary or not screen.active(args.pid):
        raise ValueError("Focus the selected 1280 x 900 test window")
    if os.fsencode("NGERTIIN_DESKTOP_HOME=" + env["NGERTIIN_DESKTOP_HOME"]) not in (
        process / "environ"
    ).read_bytes().split(b"\0"):
        raise ValueError("The selected app must use its disposable profile")
    if args.mode == "stream":
        result = streaming(screen, *args.composer, args.area)
    elif args.mode == "viewer":
        if args.source == os.environ.get("DISPLAY"):
            raise ValueError("Expected a second private display")
        if args.authority:
            os.environ["XAUTHORITY"] = str(args.authority)
        source = Screen(args.source)
        result = viewer(screen, args.area, source, args.editor)
    elif args.mode == "tabs":
        result = tabs(screen, args.files, args.diff, args.area)
    elif args.mode == "scroll":
        result = scroll(screen, args.area)
    else:
        result = {"samples": sample(args.pid, args.worker, args.seconds, args.sender)}
    if not screen.active(args.pid):
        raise RuntimeError("Window lost focus")
    emit(app=args.app, **result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--root", type=Path, required=True, help="Disposable desktop fixture"
    )
    parser.add_argument(
        "--stage", type=Path, required=True, help="Private copies under usr/bin"
    )
    parser.add_argument(
        "--worker", type=int, required=True, help="Shared local runtime PID"
    )
    parser.add_argument("--sender", type=int, help="Separate source desktop host PID")
    modes = parser.add_subparsers(dest="mode", required=True)
    startup = modes.add_parser("launch")
    startup.add_argument("--pairs", type=int, default=4)
    startup.add_argument(
        "--idle", type=int, default=12, help="One-second samples per app"
    )
    startup.set_defaults(run=launch)
    for name in ("stream", "scroll", "tabs", "viewer", "usage"):
        mode = modes.add_parser(name)
        mode.add_argument("app", choices=("rune", "tauri"))
        mode.add_argument("pid", type=int)
        if name == "viewer":
            mode.add_argument("--source", required=True, help="Private editor DISPLAY")
            mode.add_argument("--authority", type=Path, help="Editor Xauthority file")
            mode.add_argument(
                "--editor",
                type=int,
                nargs=4,
                required=True,
                metavar=("X", "Y", "W", "H"),
            )
        if name == "tabs":
            for option in ("--files", "--diff"):
                mode.add_argument(
                    option, type=int, nargs=2, required=True, metavar=("X", "Y")
                )
        if name == "stream":
            mode.add_argument(
                "--composer", type=int, nargs=2, required=True, metavar=("X", "Y")
            )
        if name == "usage":
            mode.add_argument("--seconds", type=int, default=12)
        else:
            mode.add_argument(
                "--area", type=int, nargs=4, required=True, metavar=("X", "Y", "W", "H")
            )
        mode.set_defaults(run=measure)
    args = parser.parse_args()
    args.run(args, Screen())


if __name__ == "__main__":
    main()
