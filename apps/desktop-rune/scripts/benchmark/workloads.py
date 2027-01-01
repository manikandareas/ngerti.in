"""Workloads run on an already selected fixture task or personal viewer."""

import time

from PIL import ImageChops
from screen import elapsed, ink, now, wait


def difference(first, last):
    # Ignore subpixel jitter, including small changes from video compression.
    return sum(ImageChops.difference(first, last).histogram()[26:])


def streaming(screen, x, y, transcript, repeats=30):
    """Time repeated insertions without submitting or replacing an existing draft."""

    def field():
        return screen.pixels(x, y, 104, 24)

    before = field()
    tail = before.crop((26, 0, 104, 24))
    if not 80 < ink(tail) < 620:
        raise ValueError("Expected an empty composer with placeholder")

    def empty():
        return difference(field().crop((26, 0, 104, 24)), tail) < 20

    def typed():
        current = field()
        return (
            ink(current.crop((26, 0, 104, 24))) < 15
            and ink(current.crop((0, 0, 26, 24))) > 42
        )

    screen.click(x + 76, y + 12)
    time.sleep(0.08)
    initial = now()
    last = screen.pixels(*transcript)
    edits = []
    changes = 0
    for step in range(repeats):
        time.sleep(max(0, initial + step * 0.5 - now()))
        if not empty():
            raise RuntimeError("Composer changed during the read")
        start = now()
        screen.key("m")
        wait(typed, seconds=1)
        edits.append(elapsed(start))
        screen.key("BackSpace")
        wait(empty, seconds=1)
        current = screen.pixels(*transcript)
        changes += difference(current, last) > 180
        last = current
    if changes < repeats // 3:
        raise RuntimeError("Expected visible streaming text during input")
    return {"input": edits, "transcript_changes": changes}


def scroll(screen, area, count=48):
    """Observe visual updates during an identical sequence of 60 Hz wheel steps."""
    x, y, w, h = area
    screen.move(x + w // 2, y + h // 2)
    time.sleep(0.25)
    runs = []
    for button in [4, 5] * 3:
        start = now()
        previous = screen.pixels(*area)
        sent = []
        frames = []
        while now() < start + count / 60 + 0.15:
            if len(sent) < count and now() >= start + len(sent) / 60:
                sent.append(elapsed(start))
                screen.button(button)
            current = screen.pixels(*area)
            if difference(previous, current) > 180:
                frames.append(elapsed(start))
                previous = current
            time.sleep(0.001)
        if len(sent) != count or len(frames) < 3:
            raise RuntimeError("No scrollable fixture or incomplete input")
        runs.append({"button": button, "events": sent, "frames": frames})
        time.sleep(0.4)
    return {"scroll": runs}


def tabs(screen, files, diff, area):
    """Time matched destination pixels instead of a highlight on the tab button."""
    templates = []
    for point in (files, diff):
        screen.click(*point)
        time.sleep(1)
        templates.append(screen.pixels(*area))
    distance = difference(*templates)
    if distance < 480 or any(ink(image) < 160 for image in templates):
        raise RuntimeError("Expected two distinct populated panels")

    def switch(point, previous, target):
        if difference(screen.pixels(*area), previous) > distance / 6:
            raise RuntimeError("Starting panel no longer matches")
        screen.move(*point)
        start = now()
        screen.button()
        wait(lambda: difference(screen.pixels(*area), target) < distance / 6)
        duration = elapsed(start)
        time.sleep(0.65)
        if difference(screen.pixels(*area), target) > distance / 6:
            raise RuntimeError("The displayed panel did not persist after refresh")
        return duration

    samples = []
    for _ in range(6):
        samples.append(
            {
                "files": switch(files, templates[1], templates[0]),
                "diff": switch(diff, templates[0], templates[1]),
            }
        )
    return {"tabs": samples}


def viewer(screen, viewer_area, source, editor_area):
    """Alternate Ctrl+A and End over disposable text. Never type into the viewer."""

    def threshold(area):
        return area[2] * area[3] * 0.3

    screen.key("End")
    time.sleep(0.75)
    pairs = []
    for _ in range(12):
        for key in ("a", "End"):
            field = source.pixels(*editor_area)
            image = screen.pixels(*viewer_area)
            source_time = viewer_time = None
            start = now()
            screen.key(key, ctrl=key == "a")
            while source_time is None or viewer_time is None:
                if now() - start > 3:
                    raise TimeoutError(
                        "Expected the selection to change on both displays"
                    )
                if source_time is None and difference(
                    field, source.pixels(*editor_area)
                ) > threshold(editor_area):
                    source_time = elapsed(start)
                if viewer_time is None and difference(
                    image, screen.pixels(*viewer_area)
                ) > threshold(viewer_area):
                    viewer_time = elapsed(start)
                time.sleep(0.001)
            pairs.append({"source": source_time, "viewer": viewer_time})
            time.sleep(0.25)
    return {"selection": pairs}
