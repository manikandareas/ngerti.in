"""Disposable GNOME session services for installed WebKitGTK tests on Xvfb.

Run only inside the test's private dbus-run-session. Never replace a service.
The tray and notice clients, their callbacks and the application are real.
"""
import os
from pathlib import Path

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

if os.getenv("NGERTIIN_TEST_SHELL") != "1" or not os.getenv("DBUS_SESSION_BUS_ADDRESS"):
    raise SystemExit(2)

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
WATCH = "org.kde.StatusNotifierWatcher"
ITEM = "org.kde.StatusNotifierItem"
PROPS = "org.freedesktop.DBus.Properties"
NOTIFY = "org.freedesktop.Notifications"
SAVER = "org.gnome.ScreenSaver"
names = [dbus.service.BusName(name, bus=bus, do_not_queue=True)
         for name in [WATCH, NOTIFY, SAVER]]


def signal(name):
    Path(name).touch(mode=0o600)


class Tray(dbus.service.Object):
    item = None

    @dbus.service.method(WATCH, in_signature="s", sender_keyword="sender")
    def RegisterStatusNotifierItem(self, address, sender=None):
        if address.startswith("/"):
            self.item = (sender, address)
        else:
            self.item = (address, "/StatusNotifierItem")
        signal("registered")

    @dbus.service.method(PROPS, in_signature="ss", out_signature="v")
    def Get(self, interface, key):
        if interface != WATCH:
            raise dbus.exceptions.DBusException("Unknown interface")
        return self.GetAll(interface)[key]

    @dbus.service.method(PROPS, in_signature="s", out_signature="a{sv}")
    def GetAll(self, interface):
        return {"IsStatusNotifierHostRegistered": True,
                "RegisteredStatusNotifierItems": dbus.Array([], signature="s"),
                "ProtocolVersion": dbus.Int32(0)}

    def check(self):
        if not self.item or not Path("board").exists():
            return True
        try:
            service, path = self.item
            proxy = bus.get_object(service, path, introspect=False)
            target = dbus.Interface(proxy, PROPS).Get(ITEM, "Menu", timeout=2)
            menu = dbus.Interface(bus.get_object(service, target, introspect=False),
                                  "com.canonical.dbusmenu")
            _, tree = menu.GetLayout(dbus.Int32(0), dbus.Int32(-1),
                                     dbus.Array(["label", "enabled"], signature="s"), timeout=2)
            rows = {str(p.get("label", "")).replace("_", ""): (i, p.get("enabled", True))
                    for i, p, _ in tree[2]}
            signal("menu")
            if not all(key in rows for key in ["Open Ngertiin", "Open Board", "Quit Ngertiin"]):
                return True
            signal("labels")
            if not rows["Open Board"][1] or not any(key.startswith("Working") for key in rows):
                return True
            menu.Event(dbus.Int32(rows["Open Board"][0]), "clicked",
                       dbus.Int32(0, variant_level=1), dbus.UInt32(0), timeout=2)
            signal("clicked")
            return False
        except dbus.exceptions.DBusException:
            return True


class Notifications(dbus.service.Object):
    counter = 0
    active = {}

    @dbus.service.method(NOTIFY, out_signature="as")
    def GetCapabilities(self):
        return ["actions", "body", "body-markup"]

    @dbus.service.signal(NOTIFY, signature="us")
    def ActionInvoked(self, notice, key):
        pass

    @dbus.service.signal(NOTIFY, signature="uu")
    def NotificationClosed(self, notice, reason):
        pass

    @dbus.service.method(NOTIFY, in_signature="susssasa{sv}i", out_signature="u")
    def Notify(self, app, replace, icon, title, body, actions, hints, expires):
        self.counter += 1
        number = self.counter
        if (app == "Ngertiin" and title in ("open", "dismiss", "stale")
                and body == "Desktop &amp; &lt;sample&gt;" and actions[0] == "default"):
            self.active[number] = title
            signal("shown-" + title)
            if title == "open":
                GLib.timeout_add(250, self.ActionInvoked, number, "default")
            elif title == "dismiss":
                GLib.timeout_add(250, self.NotificationClosed, number, 2)
        return number

    @dbus.service.method(NOTIFY, in_signature="u")
    def CloseNotification(self, number):
        title = self.active.pop(number, None)
        if title:
            signal("closed-" + title)
            if title == "stale":
                GLib.timeout_add(100, self.ActionInvoked, number, "default")


class ScreenSaver(dbus.service.Object):
    locked = False

    @dbus.service.method(SAVER, out_signature="b")
    def GetActive(self):
        signal("observing")
        return self.locked

    @dbus.service.signal(SAVER, signature="b")
    def ActiveChanged(self, value):
        pass

    def update(self):
        active = Path("lock").exists()
        if self.locked != active:
            self.locked = active
            self.ActiveChanged(active)
        return True


tray = Tray(bus, "/StatusNotifierWatcher")
notifications = Notifications(bus, "/org/freedesktop/Notifications")
saver = ScreenSaver(bus, "/org/gnome/ScreenSaver")
GLib.timeout_add(300, tray.check)
GLib.timeout_add(100, saver.update)
signal("ready")
GLib.MainLoop().run()
