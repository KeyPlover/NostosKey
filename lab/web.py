"""Private HTTPS service and interactive demo in a loopback-only namespace."""

import base64
import hashlib
import json
import os
import secrets
import signal
import ssl
import subprocess
import sys
import tempfile
import threading
from contextlib import contextmanager
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .common import Failure, require
from .sessions import DEFAULTS, ROOT, initialize, request
from .tunnel import bridge

FILES = {
    "/": ("index.html", "text/html"),
    "/mark.svg": ("items/mark.svg", "image/svg+xml"),
    "/qr.js": ("items/qr.js", "text/javascript"),
    "/ui.js": ("items/ui.js", "text/javascript"),
    "/app.js": ("app.js", "text/javascript"),
    "/style.css": ("style.css", "text/css"),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data, mime="application/json", cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src https://127.0.0.1:8443; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        if cookie is not None:
            self.send_header(
                "Set-Cookie",
                f"__Host-kp={cookie}; Path=/; Secure; HttpOnly; SameSite=Strict"
                + ("" if cookie else "; Max-Age=0"),
            )
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def valid_host(self):
        return self.headers.get("Host") == self.server.address

    def do_GET(self):
        if not self.valid_host() or self.path not in FILES:
            return self.reply(404, b"{}")
        path, mime = FILES[self.path]
        self.reply(200, (ROOT / "web" / path).read_bytes(), mime)

    def do_POST(self):
        if not (
            self.valid_host()
            and self.headers.get("Origin") == "https://" + self.server.address
            and self.headers.get("Content-Type") == "application/json"
            and self.path.startswith("/api/")
        ):
            return self.reply(403, b"{}")
        try:
            size = int(self.headers.get("Content-Length", "0"))
            require(0 < size <= 8192, "Invalid request")
            body = json.loads(self.rfile.read(size))
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
            raw = cookies["__Host-kp"].value if "__Host-kp" in cookies else ""
            result, cookie = request(
                self.server.db,
                raw,
                self.path[5:],
                body,
                "https://" + self.server.address,
            )
            self.reply(200, json.dumps(result).encode(), cookie=cookie)
        except Failure as err:
            self.reply(
                401 if str(err) == "Session ended" else 403,
                json.dumps({"error": str(err)}).encode(),
            )
        except (ValueError, TypeError, RecursionError, OverflowError):
            self.reply(400, b'{"error":"Invalid request"}')


class LocalServer(ThreadingHTTPServer):
    def handle_error(self, *args):
        # Never emit request diagnostics, credentials or audit data.
        pass


@contextmanager
def serve():
    net = (
        subprocess.check_output(["ip", "-o", "link"], text=True)
        if not Path("/.dockerenv").exists()
        else ""
    )
    require(
        len(net.splitlines()) == 1 and ": lo:" in net
        if net
        else os.listdir("/sys/class/net") == ["lo"],
        "isolated network required",
    )
    with (
        tempfile.TemporaryDirectory(dir="/dev/shm", prefix="kp-web-") as tmp,
        bridge(),
        LocalServer(("127.0.0.1", 9443), Handler) as server,
    ):
        folder = Path(tmp)
        server.db = initialize(folder)
        server.address = f"localhost:{server.server_port}"
        key, cert = folder / "key.pem", folder / "cert.pem"
        subprocess.run(
            [
                "openssl",
                "req",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-x509",
                "-days",
                "1",
                "-subj",
                "/CN=localhost",
                "-addext",
                "subjectAltName=DNS:localhost",
                "-keyout",
                key,
                "-out",
                cert,
            ],
            capture_output=True,
            check=True,
        )
        pub = subprocess.check_output(
            ["openssl", "x509", "-in", cert, "-pubkey", "-noout"]
        )
        der = subprocess.run(
            ["openssl", "pkey", "-pubin", "-outform", "DER"],
            input=pub,
            capture_output=True,
            check=True,
        ).stdout
        pin = base64.b64encode(hashlib.sha256(der).digest()).decode()
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield (
                folder,
                "https://" + server.address,
                pin + "," + (Path(os.environ["KP_CHANNELS"]) / "vault.pin").read_text(),
            )
        finally:
            server.shutdown()
            thread.join()


def launch():
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        sys.exit("Run ./kplo ui in a private interactive terminal")
    os.execvp(
        "unshare",
        [
            "unshare",
            "--user",
            "--map-current-user",
            "--net",
            "--keep-caps",
            "sh",
            "-ec",
            'ip link set lo up && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all "$@"',
            "ui",
            sys.executable,
            "-B",
            "-m",
            "lab.web",
        ],
    )


def interactive():
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    require(sys.stdin.isatty() and sys.stdout.isatty(), "private terminal required")
    with serve() as (folder, url, pin):
        browsers = []

        def window():
            profile = folder / secrets.token_hex(8)
            env = os.environ.copy()
            env.update(
                XDG_CACHE_HOME=str(profile / "cache"),
                XDG_CONFIG_HOME=str(profile / "config"),
                TMPDIR=str(folder),
            )
            browsers.append(
                subprocess.Popen(
                    [
                        "chromium",
                        "--no-first-run",
                        "--disable-sync",
                        "--disable-background-networking",
                        "--disable-extensions",
                        "--password-store=basic",
                        "--user-data-dir=" + str(profile),
                        "--ignore-certificate-errors-spki-list=" + pin,
                        "--app=" + url,
                    ],
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            )

        try:
            window()
            print("Synthetic users • " + ", ".join(DEFAULTS))
            print(
                "Enter a name to show its test password. Use 'new' for another profile or 'quit' to tear down."
            )
            while True:
                prompt = input("NostosKey › ").strip()
                if prompt == "quit":
                    break
                if prompt == "new":
                    window()
                elif prompt in DEFAULTS:
                    print((folder / "passwords" / prompt).read_text())
        except (EOFError, KeyboardInterrupt):
            pass
        finally:
            for browser in browsers:
                browser.terminate()
                try:
                    browser.wait(timeout=6)
                except subprocess.TimeoutExpired:
                    browser.kill()
                    browser.wait()


if __name__ == "__main__":
    interactive()
