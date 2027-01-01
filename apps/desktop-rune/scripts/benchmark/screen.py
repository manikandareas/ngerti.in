"""X11 timing from injected events to observable pixels on a disposable display."""

import time

from PIL import Image
from Xlib import XK, X, display, error
from Xlib.ext import xtest

now = time.monotonic


def elapsed(start):
    return round((now() - start) * 1000, 2)


def wait(predicate, seconds=4, interval=0.002):
    deadline = now() + seconds
    while now() < deadline:
        if predicate():
            return now()
        time.sleep(interval)
    raise TimeoutError(f"Timed out in {predicate.__name__}")


def ink(image, threshold=207):
    return sum(image.histogram()[:threshold])


class Capture(display.Display):
    def list_extensions(self):
        # python-xlib 0.33 shares the event table across displays. Xvnc and
        # Xvfb assign different codes. The editor needs only core GetImage.
        return []


class Screen:
    def __init__(self, name=None):
        self.display = display.Display() if name is None else Capture(name)
        if (
            name is None and not self.display.has_extension("XTEST")
        ) or self.display.screen().root_depth != 24:
            raise ValueError("Expected a 24-bit XTEST display")
        self.root = self.display.screen().root
        self.pid_atom = self.display.intern_atom("_NET_WM_PID")
        self.window_atom = self.display.intern_atom("_NET_ACTIVE_WINDOW")
        self.x = self.y = 0

    def active(self, pid):
        prop = self.root.get_full_property(self.window_atom, X.AnyPropertyType)
        if prop is None or not prop.value[0]:
            return False
        window = self.display.create_resource_object("window", prop.value[0])
        try:
            owner = window.get_full_property(self.pid_atom, X.AnyPropertyType)
            if owner is None or owner.value[0] != pid:
                return False
            box = window.get_geometry()
            if (box.width, box.height) != (1280, 900):
                return False
            origin = self.root.translate_coords(window, 0, 0)
            self.x, self.y = origin.x, origin.y
            return True
        except (error.BadWindow, error.BadDrawable):
            return False

    def pixels(self, x, y, w, h):
        area = self.root.get_image(self.x + x, self.y + y, w, h, X.ZPixmap, 0xFFFFFFFF)
        return Image.frombytes("RGB", (w, h), area.data, "raw", "BGRX").convert("L")

    def move(self, x, y):
        xtest.fake_input(self.display, X.MotionNotify, x=self.x + x, y=self.y + y)
        self.display.sync()

    def button(self, button=1):
        xtest.fake_input(self.display, X.ButtonPress, button)
        xtest.fake_input(self.display, X.ButtonRelease, button)
        self.display.flush()

    def click(self, x, y):
        self.move(x, y)
        self.button()

    def key(self, name, ctrl=False):
        def event(key, direction):
            code = self.display.keysym_to_keycode(XK.string_to_keysym(key))
            if not code:
                raise ValueError(f"Missing test key {key}")
            xtest.fake_input(self.display, direction, code)

        if ctrl:
            event("Control_L", X.KeyPress)
        event(name, X.KeyPress)
        event(name, X.KeyRelease)
        if ctrl:
            event("Control_L", X.KeyRelease)
        self.display.flush()

    def confirm_workspace(self, pid, app, start):
        """Require a loaded Pia conversation, placeholder, typed glyph and clean removal."""
        x, y = (451, 784) if app == "rune" else (455, 779)

        def empty():
            return 100 < ink(self.pixels(x + 26, y, 85, 26)) < 570

        def ready():
            return (
                self.active(pid)
                and empty()
                and 600 < ink(self.pixels(443, 500, 260, 160)) < 8200
            )

        def typed():
            image = self.pixels(x, y, 111, 26)
            return (
                ink(image.crop((26, 0, 111, 26))) < 15
                and ink(image.crop((0, 0, 26, 26))) > 42
            )

        wait(ready, seconds=20, interval=0.005)
        visible = elapsed(start)
        self.click(x + 84, y + 13)
        # Include the same click-to-key gap on both clients so the editor can acquire focus.
        time.sleep(0.080)
        self.key("m")
        wait(typed)
        usable = elapsed(start)
        self.key("BackSpace")
        wait(empty)
        self.move(1160, 450)
        return {"visible": visible, "usable": usable}
