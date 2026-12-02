#!/usr/bin/env python3
"""Tablette de dessin : transforme une tablette (Samsung Galaxy Tab + S Pen…) en
tablette graphique pour le PC, via le Wi-Fi.

    python serveur.py              # lance le serveur
    python serveur.py --help       # options

Puis, sur la tablette, ouvre dans Chrome / Samsung Internet l'adresse affichée.
Aucune dépendance : Python 3.8+ seulement.
"""

import argparse
import asyncio
import base64
import hashlib
import json
import mimetypes
import os
import random
import socket
import struct
import sys
import urllib.parse
from pathlib import Path

import injection

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
CONFIG = HERE / "config.json"
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_FRAME = 1 << 20

mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("text/javascript", ".js")


# ---------------------------------------------------------------------
# Configuration persistante (code d'appairage, écran choisi)
# ---------------------------------------------------------------------
def load_config():
    try:
        return json.loads(CONFIG.read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def save_config(cfg):
    try:
        CONFIG.write_text(json.dumps(cfg, indent=2), "utf-8")
    except OSError as e:
        print("  ! Impossible d'enregistrer config.json :", e)


def local_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))  # aucun paquet envoyé : sert à trouver l'interface
        ips.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in ips and not ip.startswith("127."):
                ips.append(ip)
    except OSError:
        pass
    return ips or ["127.0.0.1"]


# ---------------------------------------------------------------------
# WebSocket minimal (RFC 6455)
# ---------------------------------------------------------------------
def _unmask(data, mask):
    n = len(data)
    if not n:
        return data
    m = (mask * (n // 4 + 1))[:n]
    return (int.from_bytes(data, "little") ^ int.from_bytes(m, "little")).to_bytes(n, "little")


def ws_frame(payload, opcode=1):
    if isinstance(payload, str):
        payload = payload.encode("utf-8")
    n = len(payload)
    head = bytes([0x80 | opcode])
    if n < 126:
        head += bytes([n])
    elif n < 65536:
        head += bytes([126]) + struct.pack("!H", n)
    else:
        head += bytes([127]) + struct.pack("!Q", n)
    return head + payload


async def ws_recv(reader, writer=None):
    """Renvoie (opcode, données) d'un message complet (ou d'une fermeture).
    Les ping reçus en cours de route reçoivent leur pong sans perdre le message."""
    buf, first_op = bytearray(), None
    while True:
        h = await reader.readexactly(2)
        fin, op = h[0] & 0x80, h[0] & 0x0F
        masked, n = h[1] & 0x80, h[1] & 0x7F
        if n == 126:
            n = struct.unpack("!H", await reader.readexactly(2))[0]
        elif n == 127:
            n = struct.unpack("!Q", await reader.readexactly(8))[0]
        if n > MAX_FRAME:
            raise ValueError("trame trop grande")
        mask = await reader.readexactly(4) if masked else None
        data = await reader.readexactly(n)
        if mask:
            data = _unmask(data, mask)
        if op == 8:
            return op, data
        if op == 9:  # ping (peut s'intercaler dans un message fragmenté)
            if writer is not None:
                writer.write(ws_frame(data, 10))
            continue
        if op == 10:  # pong
            continue
        if op:
            first_op = op
        buf += data
        if len(buf) > MAX_FRAME:
            raise ValueError("message trop grand")
        if fin:
            return first_op, bytes(buf)


# ---------------------------------------------------------------------
# Serveur
# ---------------------------------------------------------------------
class Server:
    def __init__(self, backend, code, cfg, verbose=False):
        self.backend = backend
        self.code = code
        self.cfg = cfg
        self.verbose = verbose
        mons = backend.monitors()
        self.monitor = min(max(0, int(cfg.get("monitor", 0))), len(mons) - 1)
        self.clients = set()

    # ---------- HTTP ----------
    async def handle(self, reader, writer):
        sock = writer.get_extra_info("socket")
        if sock is not None:
            try:
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except OSError:
                pass
        try:
            head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 15)
        except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError,
                ConnectionError):
            writer.close()
            return
        lines = head.decode("latin-1").split("\r\n")
        try:
            method, target, _ = lines[0].split(" ", 2)
        except ValueError:
            writer.close()
            return
        headers = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        url = urllib.parse.urlsplit(target)
        query = urllib.parse.parse_qs(url.query)

        if url.path == "/ws" and headers.get("upgrade", "").lower() == "websocket":
            await self.websocket(reader, writer, headers, query)
        else:
            await self.static(writer, method, url.path)

    async def static(self, writer, method, path):
        if path in ("", "/"):
            path = "/index.html"
        file = (WEB / urllib.parse.unquote(path).lstrip("/")).resolve()
        if method not in ("GET", "HEAD") or WEB.resolve() not in file.parents or not file.is_file():
            body, status, ctype = b"Introuvable", "404 Not Found", "text/plain; charset=utf-8"
        else:
            body, status = file.read_bytes(), "200 OK"
            ctype = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype.endswith(("javascript", "json")):
                ctype += "; charset=utf-8"
        writer.write(("HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n"
                      "Cache-Control: no-cache\r\nConnection: close\r\n\r\n"
                      % (status, ctype, len(body))).encode())
        if method != "HEAD":
            writer.write(body)
        try:
            await writer.drain()
        except ConnectionError:
            pass
        writer.close()

    # ---------- WebSocket ----------
    async def websocket(self, reader, writer, headers, query):
        key = headers.get("sec-websocket-key", "")
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        writer.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n"
                      "Connection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n" % accept).encode())
        peer = writer.get_extra_info("peername")
        peer = peer[0] if peer else "?"

        def send(obj):
            writer.write(ws_frame(json.dumps(obj, separators=(",", ":"))))

        if query.get("code", [""])[0].strip() != self.code:
            await asyncio.sleep(1)  # freine les essais au hasard
            send({"t": "error", "m": "Code incorrect. Le code est affiché sur le PC."})
            writer.write(ws_frame(struct.pack("!H", 4001), 8))
            try:
                await writer.drain()
            except ConnectionError:
                pass
            writer.close()
            print("  Connexion refusée (mauvais code) depuis", peer)
            return

        print("  ✓ Tablette connectée :", peer)
        self.clients.add(writer)
        send(self.info())
        try:
            while True:
                op, data = await ws_recv(reader, writer)
                if op == 8:
                    break
                if op != 1:
                    continue
                try:
                    msg = json.loads(data)
                    reply = self.on_message(msg)
                except Exception as e:  # message invalide : on le signale sans couper
                    reply = {"t": "warn", "m": str(e)}
                    if self.verbose:
                        print("  ! ", e)
                if reply is not None:
                    send(reply)
                    await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError, ValueError):
            pass
        finally:
            self.clients.discard(writer)
            self.backend.release_all()
            try:
                writer.write(ws_frame(b"", 8))
                writer.close()
            except Exception:
                pass
            print("  ✗ Tablette déconnectée :", peer)

    def info(self):
        return {"t": "info", "backend": self.backend.name, "pressure": self.backend.pressure,
                "platform": sys.platform, "monitors": self.backend.monitors(),
                "monitor": self.monitor}

    def on_message(self, msg):
        t = msg.get("t")
        if t == "p":
            mons = self.backend.monitors()
            m = mons[min(self.monitor, len(mons) - 1)]
            area = msg.get("a")  # zone de l'écran (x, y, l, h en fraction), optionnelle
            ax, ay, aw, ah = (area if area and len(area) == 4 else (0, 0, 1, 1))
            for ev in msg.get("e", ()):
                kind, x, y, p, tx, ty, fl = (list(ev) + [0] * 7)[:7]
                x = min(1.0, max(0.0, ax + float(x) * aw))
                y = min(1.0, max(0.0, ay + float(y) * ah))
                self.backend.pen(int(kind), m["x"] + x * (m["w"] - 1), m["y"] + y * (m["h"] - 1),
                                 float(p), float(tx), float(ty), int(fl))
            return None
        if t == "k":
            self.backend.key(str(msg.get("c", "")), msg.get("a", "tap"))
            if self.verbose:
                print("  raccourci", msg.get("c"), msg.get("a", "tap"))
            return None
        if t == "ping":
            return {"t": "pong", "n": msg.get("n")}
        if t == "mon":
            self.monitor = min(max(0, int(msg.get("i", 0))), len(self.backend.monitors()) - 1)
            self.cfg["monitor"] = self.monitor
            save_config(self.cfg)
            return self.info()
        if t == "hello":
            return self.info()
        return {"t": "warn", "m": "message inconnu : %r" % t}


def main():
    ap = argparse.ArgumentParser(description="Utilise ta tablette comme tablette graphique pour le PC.")
    ap.add_argument("--port", type=int, default=8765, help="port HTTP (défaut 8765)")
    ap.add_argument("--code", help="code d'appairage à utiliser (sinon généré et mémorisé)")
    ap.add_argument("--nouveau-code", action="store_true", help="génère un nouveau code")
    ap.add_argument("--mode", choices=["auto", "souris", "test"], default="auto",
                    help="auto = stylet avec pression ; souris = simple souris (Windows) ; "
                         "test = n'injecte rien (pour essayer)")
    ap.add_argument("--clavier", choices=["azerty", "qwerty"],
                    help="disposition du clavier (Linux uniquement, détectée sinon)")
    ap.add_argument("-v", "--verbose", action="store_true", help="affiche plus de détails")
    args = ap.parse_args()

    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass

    cfg = load_config()
    if args.code:
        cfg["code"] = args.code
    if args.nouveau_code or not cfg.get("code"):
        cfg["code"] = "%06d" % random.SystemRandom().randrange(10 ** 6)
    save_config(cfg)

    try:
        backend = injection.create_backend(args.mode, layout=args.clavier)
    except Exception as e:
        print("\n  ERREUR :", e)
        print("  (tu peux essayer l'interface sans injection avec : --mode test)\n")
        sys.exit(1)

    server = Server(backend, cfg["code"], cfg, verbose=args.verbose)

    async def run():
        srv = await asyncio.start_server(server.handle, "0.0.0.0", args.port)
        print()
        print("  ===========  Tablette de dessin  ===========")
        print("  Mode     :", backend.name)
        for i, m in enumerate(backend.monitors()):
            print("  Écran %d  : %s %dx%d%s" % (i + 1, m["name"], m["w"], m["h"],
                                                " (principal)" if m["primary"] else ""))
        print()
        print("  Sur la tablette (même Wi-Fi), ouvre dans Chrome :")
        for ip in local_ips():
            print("      http://%s:%d/?code=%s" % (ip, args.port, cfg["code"]))
        print()
        print("  Code d'appairage :", cfg["code"])
        print("  Ctrl+C pour arrêter.")
        print("  ============================================")
        print()
        async with srv:
            await srv.serve_forever()

    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        pass
    except OSError as e:
        print("\n  ERREUR : impossible d'ouvrir le port %d (%s)." % (args.port, e))
        print("  Un autre programme l'utilise peut-être : essaie --port 8766\n")
    finally:
        backend.close()
        print("  Serveur arrêté.")


if __name__ == "__main__":
    main()
