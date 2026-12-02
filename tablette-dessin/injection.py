"""Injection des événements stylet / clavier dans le système du PC.

Chaque « backend » expose la même interface :
    name                -> description courte
    pressure            -> True si la pression est transmise aux logiciels
    monitors()          -> liste de dicts {x, y, w, h, name, primary}
    pen(kind, x, y, pressure, tilt_x, tilt_y, flags)
        kind  : HOVER, DOWN, MOVE, UP, LEAVE
        x, y  : coordonnées écran (pixels, peuvent être flottants)
        pressure : 0..1 ; tilt : -90..90 degrés
        flags : FLAG_BARREL (bouton du stylet), FLAG_ERASER (gomme)
    key(combo, action)  -> combo "ctrl+shift+z", action "tap" | "down" | "up"
    release_all()       -> relâche stylet et touches maintenues
    close()

Aucune dépendance externe : uniquement ctypes / ioctl de la bibliothèque standard.
"""

import os
import re
import struct
import subprocess
import sys
import time

HOVER, DOWN, MOVE, UP, LEAVE = 0, 1, 2, 3, 4
FLAG_BARREL, FLAG_ERASER = 1, 2

MODIFIERS = ("ctrl", "shift", "alt", "win", "cmd", "altgr")


def parse_combo(combo):
    """'ctrl+shift+z' -> (['ctrl', 'shift'], 'z'). '+' s'écrit 'plus'."""
    parts = [p.strip().lower() for p in str(combo).split("+") if p.strip()]
    mods = [p for p in parts if p in MODIFIERS]
    keys = [p for p in parts if p not in MODIFIERS]
    if len(keys) > 1:
        raise ValueError("une seule touche (hors modificateurs) par raccourci : %r" % combo)
    return mods, (keys[0] if keys else None)


class BaseBackend:
    name = "?"
    pressure = False

    def __init__(self):
        self._held = {}  # combo -> nombre d'appuis maintenus

    def monitors(self):
        return [dict(x=0, y=0, w=1920, h=1080, name="Écran", primary=True)]

    def pen(self, kind, x, y, pressure, tilt_x, tilt_y, flags):
        raise NotImplementedError

    # ----- clavier : les backends implémentent _key_event(nom, appui) -----
    def key(self, combo, action="tap"):
        mods, key = parse_combo(combo)
        names = mods + ([key] if key else [])
        if action in ("tap", "down"):
            for n in names:
                self._key_event(n, True)
        if action == "tap":
            time.sleep(0.01)
        if action in ("tap", "up"):
            for n in reversed(names):
                self._key_event(n, False)
        if action == "down":
            self._held[combo] = names
        elif action == "up":
            self._held.pop(combo, None)

    def _key_event(self, name, down):
        raise NotImplementedError

    def release_all(self):
        try:
            self.pen(LEAVE, 0, 0, 0, 0, 0, 0)
        except Exception:
            pass
        for names in list(self._held.values()):
            for n in reversed(names):
                try:
                    self._key_event(n, False)
                except Exception:
                    pass
        self._held.clear()

    def close(self):
        self.release_all()


# =====================================================================
# Backend de test : n'injecte rien, affiche les événements
# =====================================================================
class DummyBackend(BaseBackend):
    name = "test (aucune injection)"
    pressure = True

    def __init__(self, verbose=True):
        super().__init__()
        self.verbose = verbose
        self.log = []

    def pen(self, kind, x, y, pressure, tilt_x, tilt_y, flags):
        ev = ("pen", kind, round(x, 1), round(y, 1), round(pressure, 3), tilt_x, tilt_y, flags)
        self.log.append(ev)
        if self.verbose and kind in (DOWN, UP, LEAVE):
            print("  [test] stylet", ["survol", "pose", "trait", "levé", "sortie"][kind],
                  "(%d, %d) pression %.2f" % (x, y, pressure))

    def _key_event(self, name, down):
        self.log.append(("key", name, down))
        if self.verbose:
            print("  [test] touche", name, "appui" if down else "relâche")


# =====================================================================
# Windows : vrai stylet (Pointer Injection, Windows 10 1809+) avec
# pression et inclinaison, sinon repli sur la souris.
# =====================================================================
class WindowsBackend(BaseBackend):
    def __init__(self, force_mouse=False):
        super().__init__()
        import ctypes
        from ctypes import wintypes as wt

        self.ct = ctypes
        self.user32 = ctypes.WinDLL("user32", use_last_error=True)

        # Coordonnées en pixels physiques, même avec une mise à l'échelle 125 %/150 %.
        try:
            self.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except Exception:
            try:
                ctypes.windll.shcore.SetProcessDpiAwareness(2)
            except Exception:
                self.user32.SetProcessDPIAware()

        class POINT(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        class RECT(ctypes.Structure):
            _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long),
                        ("right", ctypes.c_long), ("bottom", ctypes.c_long)]

        class POINTER_INFO(ctypes.Structure):
            _fields_ = [("pointerType", ctypes.c_uint32), ("pointerId", ctypes.c_uint32),
                        ("frameId", ctypes.c_uint32), ("pointerFlags", ctypes.c_uint32),
                        ("sourceDevice", wt.HANDLE), ("hwndTarget", wt.HWND),
                        ("ptPixelLocation", POINT), ("ptHimetricLocation", POINT),
                        ("ptPixelLocationRaw", POINT), ("ptHimetricLocationRaw", POINT),
                        ("dwTime", wt.DWORD), ("historyCount", ctypes.c_uint32),
                        ("InputData", ctypes.c_int32), ("dwKeyStates", wt.DWORD),
                        ("PerformanceCount", ctypes.c_uint64), ("ButtonChangeType", ctypes.c_int)]

        class POINTER_PEN_INFO(ctypes.Structure):
            _fields_ = [("pointerInfo", POINTER_INFO), ("penFlags", ctypes.c_uint32),
                        ("penMask", ctypes.c_uint32), ("pressure", ctypes.c_uint32),
                        ("rotation", ctypes.c_uint32), ("tiltX", ctypes.c_int32),
                        ("tiltY", ctypes.c_int32)]

        class POINTER_TOUCH_INFO(ctypes.Structure):
            _fields_ = [("pointerInfo", POINTER_INFO), ("touchFlags", ctypes.c_uint32),
                        ("touchMask", ctypes.c_uint32), ("rcContact", RECT),
                        ("rcContactRaw", RECT), ("orientation", ctypes.c_uint32),
                        ("pressure", ctypes.c_uint32)]

        class _PTI_UNION(ctypes.Union):
            _fields_ = [("touchInfo", POINTER_TOUCH_INFO), ("penInfo", POINTER_PEN_INFO)]

        class POINTER_TYPE_INFO(ctypes.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", ctypes.c_uint32), ("u", _PTI_UNION)]

        ULONG_PTR = ctypes.c_size_t

        class MOUSEINPUT(ctypes.Structure):
            _fields_ = [("dx", ctypes.c_long), ("dy", ctypes.c_long), ("mouseData", wt.DWORD),
                        ("dwFlags", wt.DWORD), ("time", wt.DWORD), ("dwExtraInfo", ULONG_PTR)]

        class KEYBDINPUT(ctypes.Structure):
            _fields_ = [("wVk", wt.WORD), ("wScan", wt.WORD), ("dwFlags", wt.DWORD),
                        ("time", wt.DWORD), ("dwExtraInfo", ULONG_PTR)]

        class HARDWAREINPUT(ctypes.Structure):
            _fields_ = [("uMsg", wt.DWORD), ("wParamL", wt.WORD), ("wParamH", wt.WORD)]

        class _INPUT_UNION(ctypes.Union):
            _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]

        class INPUT(ctypes.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", wt.DWORD), ("u", _INPUT_UNION)]

        self.RECT, self.INPUT, self.POINTER_TYPE_INFO = RECT, INPUT, POINTER_TYPE_INFO
        self.user32.SendInput.argtypes = [ctypes.c_uint, ctypes.POINTER(INPUT), ctypes.c_int]
        self.user32.VkKeyScanW.restype = ctypes.c_short
        self.user32.VkKeyScanW.argtypes = [wt.WCHAR]

        self._monitors = self._enum_monitors()
        self._contact = False
        self._in_range = False
        self._mouse_down = False
        self.device = None

        if not force_mouse:
            try:
                f = self.user32.CreateSyntheticPointerDevice
                f.restype = wt.HANDLE
                f.argtypes = [ctypes.c_uint32, ctypes.c_uint32, ctypes.c_int]
                inj = self.user32.InjectSyntheticPointerInput
                inj.restype = wt.BOOL
                inj.argtypes = [wt.HANDLE, ctypes.POINTER(POINTER_TYPE_INFO), ctypes.c_uint32]
                PT_PEN, POINTER_FEEDBACK_DEFAULT = 3, 1
                self.device = f(PT_PEN, 1, POINTER_FEEDBACK_DEFAULT)
                if not self.device:
                    print("  ! CreateSyntheticPointerDevice a échoué (erreur %d)" % ctypes.get_last_error())
            except AttributeError:
                print("  ! Injection stylet indisponible (Windows 10 version 1809 minimum).")
                self.device = None

        if self.device:
            self.name = "Windows – stylet virtuel (pression + inclinaison)"
            self.pressure = True
        else:
            self.name = "Windows – souris (sans pression)"
            self.pressure = False

    # ---------- écrans ----------
    def _enum_monitors(self):
        ct = self.ct
        from ctypes import wintypes as wt
        RECT = self.RECT

        class MONITORINFOEXW(ct.Structure):
            _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", RECT), ("rcWork", RECT),
                        ("dwFlags", wt.DWORD), ("szDevice", wt.WCHAR * 32)]

        result = []
        PROC = ct.WINFUNCTYPE(wt.BOOL, wt.HMONITOR, wt.HDC, ct.POINTER(RECT), wt.LPARAM)

        def cb(hmon, hdc, rect, lparam):
            info = MONITORINFOEXW()
            info.cbSize = ct.sizeof(MONITORINFOEXW)
            if self.user32.GetMonitorInfoW(hmon, ct.byref(info)):
                r = info.rcMonitor
                result.append(dict(x=r.left, y=r.top, w=r.right - r.left, h=r.bottom - r.top,
                                   name=info.szDevice.replace("\\\\.\\", ""),
                                   primary=bool(info.dwFlags & 1)))
            return True

        self.user32.EnumDisplayMonitors(None, None, PROC(cb), 0)
        result.sort(key=lambda m: (not m["primary"], m["x"], m["y"]))
        return result or [dict(x=0, y=0, w=self.user32.GetSystemMetrics(0),
                               h=self.user32.GetSystemMetrics(1), name="Écran", primary=True)]

    def monitors(self):
        return self._monitors

    # ---------- stylet ----------
    def pen(self, kind, x, y, pressure, tilt_x, tilt_y, flags):
        if self.device:
            if not self._pen_inject(kind, x, y, pressure, tilt_x, tilt_y, flags):
                err = self.ct.get_last_error()
                print("  ! Injection stylet refusée (erreur %d) : passage en mode souris." % err)
                self.device = None
                self.pressure = False
                self.name = "Windows – souris (sans pression)"
                self._mouse(kind, x, y, flags)
        else:
            self._mouse(kind, x, y, flags)

    def _pen_inject(self, kind, x, y, pressure, tilt_x, tilt_y, flags):
        INRANGE, INCONTACT, FIRSTBUTTON = 0x2, 0x4, 0x10
        PRIMARY, DOWN_F, UPDATE, UP_F = 0x2000, 0x10000, 0x20000, 0x40000
        PEN_BARREL, PEN_INVERTED, PEN_ERASER = 0x1, 0x2, 0x4
        PEN_MASK = 0x1 | 0x4 | 0x8  # pression + inclinaisons

        # Machine à états : garantit une séquence valide pour Windows.
        if kind in (DOWN, MOVE):
            if not self._contact:
                kind = DOWN
        elif kind == UP and not self._contact:
            return True
        elif kind in (HOVER, LEAVE) and self._contact:
            self._pen_inject(UP, x, y, 0, tilt_x, tilt_y, flags)
        if kind == LEAVE and not self._in_range:
            return True

        if kind == DOWN:
            pflags, change = INRANGE | INCONTACT | PRIMARY | FIRSTBUTTON | DOWN_F, 1
        elif kind == MOVE:
            pflags, change = INRANGE | INCONTACT | PRIMARY | FIRSTBUTTON | UPDATE, 0
        elif kind == UP:
            pflags, change = INRANGE | PRIMARY | UP_F, 2
        elif kind == HOVER:
            pflags, change = INRANGE | PRIMARY | UPDATE, 0
        else:  # LEAVE
            pflags, change = PRIMARY | UPDATE, 0

        pen_flags = 0
        if flags & FLAG_BARREL:
            pen_flags |= PEN_BARREL
        if flags & FLAG_ERASER:
            pen_flags |= PEN_INVERTED | (PEN_ERASER if kind in (DOWN, MOVE) else 0)

        info = self.POINTER_TYPE_INFO()
        info.type = 3  # PT_PEN
        p = info.penInfo
        pi = p.pointerInfo
        pi.pointerType = 3
        pi.pointerId = 0
        pi.pointerFlags = pflags
        pi.ptPixelLocation.x = int(round(x))
        pi.ptPixelLocation.y = int(round(y))
        pi.ButtonChangeType = change
        p.penFlags = pen_flags
        p.penMask = PEN_MASK
        p.pressure = int(max(0.0, min(1.0, pressure)) * 1024) if kind in (DOWN, MOVE) else 0
        p.tiltX = int(max(-90, min(90, tilt_x)))
        p.tiltY = int(max(-90, min(90, tilt_y)))

        ok = self.user32.InjectSyntheticPointerInput(self.device, self.ct.byref(info), 1)
        if ok:
            self._contact = kind in (DOWN, MOVE)
            self._in_range = kind != LEAVE
        return bool(ok)

    def _mouse(self, kind, x, y, flags):
        MOVE_F, LDOWN, LUP, RDOWN, RUP = 0x1, 0x2, 0x4, 0x8, 0x10
        ABSOLUTE, VIRTUALDESK = 0x8000, 0x4000
        vx, vy = self.user32.GetSystemMetrics(76), self.user32.GetSystemMetrics(77)
        vw, vh = self.user32.GetSystemMetrics(78), self.user32.GetSystemMetrics(79)
        dx = int(round((x - vx) * 65535 / max(1, vw - 1)))
        dy = int(round((y - vy) * 65535 / max(1, vh - 1)))
        right = bool(flags & FLAG_BARREL)
        evs = [MOVE_F | ABSOLUTE | VIRTUALDESK]
        if kind == DOWN or (kind == MOVE and not self._mouse_down):
            evs.append(RDOWN if right else LDOWN)
            self._mouse_down = "R" if right else "L"
        elif kind in (UP, HOVER, LEAVE) and self._mouse_down:
            evs.append(RUP if self._mouse_down == "R" else LUP)
            self._mouse_down = False
        if kind == LEAVE and len(evs) == 1:
            return
        arr = (self.INPUT * len(evs))()
        for i, f in enumerate(evs):
            arr[i].type = 0
            arr[i].mi.dx, arr[i].mi.dy, arr[i].mi.dwFlags = dx, dy, f
        self.user32.SendInput(len(evs), arr, self.ct.sizeof(self.INPUT))

    # ---------- clavier ----------
    VK = {"ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B, "cmd": 0x11, "altgr": 0xA5,
          "space": 0x20, "tab": 0x09, "enter": 0x0D, "esc": 0x1B, "backspace": 0x08,
          "delete": 0x2E, "suppr": 0x2E, "insert": 0x2D, "home": 0x24, "end": 0x23,
          "pageup": 0x21, "pagedown": 0x22, "left": 0x25, "up": 0x26, "right": 0x27,
          "down": 0x28, "plus": 0x6B, "minus": 0x6D, "multiply": 0x6A, "divide": 0x6F}
    EXTENDED = {0x2E, 0x2D, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x6F, 0xA5}

    def _vk_for(self, name):
        if name in self.VK:
            return self.VK[name], []
        m = re.fullmatch(r"f(\d{1,2})", name)
        if m and 1 <= int(m.group(1)) <= 24:
            return 0x6F + int(m.group(1)), []
        if len(name) == 1:
            if name.isalnum() and name.isascii():
                return ord(name.upper()), []
            r = self.user32.VkKeyScanW(name)
            if r == -1:
                raise ValueError("touche inconnue sur ce clavier : %r" % name)
            vk, st = r & 0xFF, (r >> 8) & 0xFF
            extra = []
            if st & 6 == 6:
                extra.append("altgr")
            else:
                if st & 2:
                    extra.append("ctrl")
                if st & 4:
                    extra.append("alt")
            if st & 1:
                extra.append("shift")
            return vk, extra
        raise ValueError("touche inconnue : %r" % name)

    def _send_vk(self, vk, down):
        arr = (self.INPUT * 1)()
        arr[0].type = 1
        arr[0].ki.wVk = vk
        arr[0].ki.dwFlags = (0 if down else 0x2) | (0x1 if vk in self.EXTENDED else 0)
        self.user32.SendInput(1, arr, self.ct.sizeof(self.INPUT))

    def _key_event(self, name, down):
        vk, extra = self._vk_for(name)
        seq = [self.VK[e] for e in extra] + [vk]
        for v in (seq if down else reversed(seq)):
            self._send_vk(v, down)

    def close(self):
        super().close()
        if self.device:
            try:
                self.user32.DestroySyntheticPointerDevice(self.device)
            except Exception:
                pass
            self.device = None


# =====================================================================
# Linux : tablette graphique virtuelle via /dev/uinput (X11 et Wayland)
# =====================================================================
def _IOW(nr, size):
    return (1 << 30) | (size << 16) | (ord("U") << 8) | nr


LINUX_KEYS = {
    "esc": 1, "backspace": 14, "tab": 15, "enter": 28, "ctrl": 29, "shift": 42, "alt": 56,
    "space": 57, "altgr": 100, "win": 125, "cmd": 29, "home": 102, "up": 103, "pageup": 104,
    "left": 105, "right": 106, "end": 107, "down": 108, "pagedown": 109, "insert": 110,
    "delete": 111, "suppr": 111, "plus": 78, "minus": 74, "multiply": 55, "divide": 98,
    "-": 12, "=": 13, "[": 26, "]": 27, ";": 39, "'": 40, "`": 41, "\\": 43, ",": 51,
    ".": 52, "/": 53,
}
for _i, _c in enumerate("1234567890"):
    LINUX_KEYS[_c] = 2 + _i
for _row, _start in (("qwertyuiop", 16), ("asdfghjkl", 30), ("zxcvbnm", 44)):
    for _i, _c in enumerate(_row):
        LINUX_KEYS[_c] = _start + _i
for _i in range(1, 11):
    LINUX_KEYS["f%d" % _i] = 58 + _i
LINUX_KEYS["f11"], LINUX_KEYS["f12"] = 87, 88
# Clavier AZERTY : position physique des lettres qui changent
AZERTY_SWAP = {"a": 16, "q": 30, "z": 17, "w": 44, "m": 39}


class LinuxBackend(BaseBackend):
    ABS_MAX = 65535
    PRESSURE_MAX = 4096

    def __init__(self, layout=None):
        super().__init__()
        import fcntl
        self.fcntl = fcntl
        self.layout = layout or self._detect_layout()
        self._desktop, self._monitors = self._detect_screens()
        try:
            self.pen_fd = self._create_tablet()
            self.kbd_fd = self._create_keyboard()
        except PermissionError:
            raise RuntimeError(
                "Accès refusé à /dev/uinput. Lance le serveur avec sudo, ou ajoute ton "
                "utilisateur au groupe 'input' (voir README).")
        except FileNotFoundError:
            raise RuntimeError("/dev/uinput introuvable : charge le module avec 'sudo modprobe uinput'.")
        self._contact = False
        self._in_range = False
        self.name = "Linux – tablette virtuelle uinput (pression + inclinaison)"
        self.pressure = True
        time.sleep(0.3)  # laisse le temps au système de reconnaître les périphériques

    @staticmethod
    def _detect_layout():
        try:
            out = subprocess.run(["setxkbmap", "-query"], capture_output=True, text=True, timeout=2).stdout
            m = re.search(r"layout:\s*(\S+)", out)
            if m and m.group(1).split(",")[0] in ("fr", "be"):
                return "azerty"
        except Exception:
            pass
        return "qwerty"

    @staticmethod
    def _detect_screens():
        try:
            out = subprocess.run(["xrandr", "--listmonitors"], capture_output=True, text=True,
                                 timeout=2).stdout
            mons = []
            for line in out.splitlines()[1:]:
                m = re.search(r"(\d+)/\d+x(\d+)/\d+\+(-?\d+)\+(-?\d+)\s+(\S+)", line)
                if m:
                    w, h, x, y, name = int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4)), m.group(5)
                    mons.append(dict(x=x, y=y, w=w, h=h, name=name, primary="*" in line.split()[1]))
            if mons:
                dw = max(m["x"] + m["w"] for m in mons)
                dh = max(m["y"] + m["h"] for m in mons)
                mons.sort(key=lambda m: (not m["primary"], m["x"], m["y"]))
                return (dw, dh), mons
        except Exception:
            pass
        try:
            import tkinter
            r = tkinter.Tk()
            r.withdraw()
            w, h = r.winfo_screenwidth(), r.winfo_screenheight()
            r.destroy()
            return (w, h), [dict(x=0, y=0, w=w, h=h, name="Écran", primary=True)]
        except Exception:
            return (1920, 1080), [dict(x=0, y=0, w=1920, h=1080, name="Écran (taille supposée)", primary=True)]

    def monitors(self):
        return self._monitors

    def _open(self):
        return os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)

    def _setup(self, fd, name, product):
        # struct uinput_setup { input_id {bustype, vendor, product, version}; char name[80]; u32 ff }
        setup = struct.pack("HHHH80sI", 0x03, 0x1209, product, 1, name.encode()[:79], 0)
        self.fcntl.ioctl(fd, _IOW(3, len(setup)), setup)
        self.fcntl.ioctl(fd, 0x5501)  # UI_DEV_CREATE

    def _create_tablet(self):
        fd = self._open()
        io = self.fcntl.ioctl
        EV_KEY, EV_ABS = 1, 3
        io(fd, _IOW(100, 4), 0)       # UI_SET_EVBIT EV_SYN
        io(fd, _IOW(100, 4), EV_KEY)
        io(fd, _IOW(100, 4), EV_ABS)
        for btn in (0x140, 0x141, 0x14A, 0x14B, 0x14C):  # TOOL_PEN, TOOL_RUBBER, TOUCH, STYLUS, STYLUS2
            io(fd, _IOW(101, 4), btn)  # UI_SET_KEYBIT
        io(fd, _IOW(110, 4), 0x01)     # UI_SET_PROPBIT INPUT_PROP_DIRECT
        for code, lo, hi, res in ((0x00, 0, self.ABS_MAX, 200), (0x01, 0, self.ABS_MAX, 200),
                                  (0x18, 0, self.PRESSURE_MAX, 0), (0x1A, -90, 90, 57),
                                  (0x1B, -90, 90, 57)):
            io(fd, _IOW(103, 4), code)  # UI_SET_ABSBIT
            # struct uinput_abs_setup { u16 code; input_absinfo {value,min,max,fuzz,flat,resolution} }
            abs_setup = struct.pack("Hxx6i", code, 0, lo, hi, 0, 0, res)
            io(fd, _IOW(4, len(abs_setup)), abs_setup)
        self._setup(fd, "Tablette Samsung (dessin)", 0x5444)
        return fd

    def _create_keyboard(self):
        fd = self._open()
        io = self.fcntl.ioctl
        io(fd, _IOW(100, 4), 0)
        io(fd, _IOW(100, 4), 1)
        for code in range(1, 249):
            io(fd, _IOW(101, 4), code)
        self._setup(fd, "Tablette Samsung (raccourcis)", 0x544B)
        return fd

    @staticmethod
    def _write(fd, events):
        now = time.time()
        sec, usec = int(now), int((now % 1) * 1e6)
        data = b"".join(struct.pack("llHHi", sec, usec, t, c, v) for t, c, v in events)
        data += struct.pack("llHHi", sec, usec, 0, 0, 0)  # SYN_REPORT
        os.write(fd, data)

    def pen(self, kind, x, y, pressure, tilt_x, tilt_y, flags):
        dw, dh = self._desktop
        ax = int(max(0, min(self.ABS_MAX, x / max(1, dw - 1) * self.ABS_MAX)))
        ay = int(max(0, min(self.ABS_MAX, y / max(1, dh - 1) * self.ABS_MAX)))
        tool = 0x141 if flags & FLAG_ERASER else 0x140
        ev = []
        if kind == LEAVE:
            if self._contact:
                ev += [(1, 0x14A, 0), (3, 0x18, 0)]
            if self._in_range:
                ev += [(1, 0x140, 0), (1, 0x141, 0), (1, 0x14B, 0)]
                self._write(self.pen_fd, ev)
            self._contact = self._in_range = False
            return
        if not self._in_range:
            ev.append((1, tool, 1))
            self._in_range = True
        ev += [(3, 0x00, ax), (3, 0x01, ay), (3, 0x1A, int(tilt_x)), (3, 0x1B, int(tilt_y)),
               (1, 0x14B, 1 if flags & FLAG_BARREL else 0)]
        touching = kind in (DOWN, MOVE)
        ev.append((3, 0x18, int(max(0, min(1, pressure)) * self.PRESSURE_MAX) if touching else 0))
        if touching != self._contact:
            ev.append((1, 0x14A, 1 if touching else 0))
            self._contact = touching
        self._write(self.pen_fd, ev)

    def _key_event(self, name, down):
        if self.layout == "azerty" and name in AZERTY_SWAP:
            code = AZERTY_SWAP[name]
        elif name in LINUX_KEYS:
            code = LINUX_KEYS[name]
        else:
            raise ValueError("touche inconnue : %r" % name)
        self._write(self.kbd_fd, [(1, code, 1 if down else 0)])

    def close(self):
        super().close()
        for fd in (getattr(self, "pen_fd", None), getattr(self, "kbd_fd", None)):
            if fd is not None:
                try:
                    self.fcntl.ioctl(fd, 0x5502)  # UI_DEV_DESTROY
                    os.close(fd)
                except OSError:
                    pass


# =====================================================================
# macOS : souris via Quartz (pression transmise au champ « pressure »)
# =====================================================================
MAC_KEYS = {
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11,
    "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21,
    "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31,
    "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "k": 40, "n": 45, "m": 46,
    "enter": 36, "tab": 48, "space": 49, "backspace": 51, "esc": 53, "delete": 117,
    "suppr": 117, "plus": 69, "minus": 78, "left": 123, "right": 124, "down": 125, "up": 126,
    "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
    "cmd": 55, "shift": 56, "alt": 58, "ctrl": 59, "win": 55, "altgr": 58,
}
MAC_FLAGS = {"shift": 1 << 17, "ctrl": 1 << 18, "alt": 1 << 19, "cmd": 1 << 20}


class MacBackend(BaseBackend):
    name = "macOS – souris Quartz"
    pressure = True

    def __init__(self, ctrl_is_cmd=True):
        super().__init__()
        import ctypes
        import ctypes.util
        self.ct = ctypes
        self.ctrl_is_cmd = ctrl_is_cmd
        q = ctypes.cdll.LoadLibrary(ctypes.util.find_library("ApplicationServices"))
        cf = ctypes.cdll.LoadLibrary(ctypes.util.find_library("CoreFoundation"))

        class CGPoint(ctypes.Structure):
            _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]

        class CGSize(ctypes.Structure):
            _fields_ = [("width", ctypes.c_double), ("height", ctypes.c_double)]

        class CGRect(ctypes.Structure):
            _fields_ = [("origin", CGPoint), ("size", CGSize)]

        self.CGPoint = CGPoint
        vp = ctypes.c_void_p
        q.CGEventCreateMouseEvent.restype = vp
        q.CGEventCreateMouseEvent.argtypes = [vp, ctypes.c_uint32, CGPoint, ctypes.c_uint32]
        q.CGEventCreateKeyboardEvent.restype = vp
        q.CGEventCreateKeyboardEvent.argtypes = [vp, ctypes.c_uint16, ctypes.c_bool]
        q.CGEventSetFlags.argtypes = [vp, ctypes.c_uint64]
        q.CGEventSetDoubleValueField.argtypes = [vp, ctypes.c_uint32, ctypes.c_double]
        q.CGEventPost.argtypes = [ctypes.c_uint32, vp]
        q.CGDisplayBounds.restype = CGRect
        q.CGDisplayBounds.argtypes = [ctypes.c_uint32]
        q.CGMainDisplayID.restype = ctypes.c_uint32
        cf.CFRelease.argtypes = [vp]
        self.q, self.cf = q, cf
        self._down = False
        self._flags = 0

        ids = (ctypes.c_uint32 * 16)()
        count = ctypes.c_uint32(0)
        q.CGGetActiveDisplayList(16, ids, ctypes.byref(count))
        main = q.CGMainDisplayID()
        self._monitors = []
        for i in range(count.value):
            r = q.CGDisplayBounds(ids[i])
            self._monitors.append(dict(x=r.origin.x, y=r.origin.y, w=r.size.width, h=r.size.height,
                                       name="Écran %d" % (i + 1), primary=ids[i] == main))
        self._monitors.sort(key=lambda m: not m["primary"])

    def monitors(self):
        return self._monitors or super().monitors()

    def _post_mouse(self, etype, x, y, pressure=None, button=0):
        ev = self.q.CGEventCreateMouseEvent(None, etype, self.CGPoint(x, y), button)
        if pressure is not None:
            self.q.CGEventSetDoubleValueField(ev, 2, pressure)  # kCGMouseEventPressure
        if self._flags:
            self.q.CGEventSetFlags(ev, self._flags)
        self.q.CGEventPost(0, ev)
        self.cf.CFRelease(ev)

    def pen(self, kind, x, y, pressure, tilt_x, tilt_y, flags):
        right = bool(flags & FLAG_BARREL)
        if kind in (DOWN, MOVE):
            if not self._down:
                self._down = "R" if right else "L"
                self._post_mouse(3 if right else 1, x, y, pressure, 1 if right else 0)
            else:
                drag = 7 if self._down == "R" else 6
                self._post_mouse(drag, x, y, pressure, 1 if self._down == "R" else 0)
        else:
            if self._down:
                self._post_mouse(4 if self._down == "R" else 2, x, y, 0.0, 1 if self._down == "R" else 0)
                self._down = False
            if kind == HOVER:
                self._post_mouse(5, x, y)

    def _key_event(self, name, down):
        if self.ctrl_is_cmd and name == "ctrl":
            name = "cmd"
        if name not in MAC_KEYS:
            raise ValueError("touche inconnue : %r" % name)
        if name in MAC_FLAGS:
            self._flags = (self._flags | MAC_FLAGS[name]) if down else (self._flags & ~MAC_FLAGS[name])
        ev = self.q.CGEventCreateKeyboardEvent(None, MAC_KEYS[name], down)
        self.q.CGEventSetFlags(ev, self._flags)
        self.q.CGEventPost(0, ev)
        self.cf.CFRelease(ev)


def create_backend(kind="auto", layout=None):
    if kind == "test":
        return DummyBackend()
    if kind == "souris" and sys.platform == "win32":
        return WindowsBackend(force_mouse=True)
    if sys.platform == "win32":
        return WindowsBackend()
    if sys.platform.startswith("linux"):
        return LinuxBackend(layout=layout)
    if sys.platform == "darwin":
        return MacBackend()
    raise RuntimeError("Système non pris en charge : %s" % sys.platform)
