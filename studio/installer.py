"""Loopback-only first-install handoff. No password, MFA seed or persistent grant."""

import json
import re
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.request import ProxyHandler, Request, build_opener

ORIGIN = "https://" + sys.argv[1]
LOCAL = "127.0.0.1:18778"
if not re.fullmatch(r"https://[a-z0-9.-]+", ORIGIN):
    raise SystemExit(2)
SCRIPT = """
const studio = ORIGIN;
const peer = window.opener;
if (peer) {
  window.onmessage = async event => {
    if (event.source !== peer || event.origin !== studio || event.data !== "authorize") return;
    window.onmessage = null;
    try {
      const result = await fetch("/verify", {method:"POST", headers:{"X-Installer":"1"}});
      if (!result.ok) throw Error();
      peer.postMessage({grant: await result.text()}, studio);
    } catch { peer.postMessage({grant:""}, studio); }
    window.close();
  };
  peer.postMessage("ready", studio);
} else {
  location.replace(studio);
}
""".replace("ORIGIN", json.dumps(ORIGIN))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body=b"", mime="text/plain"):
        self.send_response(status)
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host") == LOCAL:
            if self.path == "/":
                return self.reply(
                    200,
                    b"""<!doctype html><html lang="en"><head><meta charset="utf-8">
                    <title>Verify installation | NostosKey</title>
                    <style>
                    body{background:#0b1624;color:#ecfbf7;font:15px system-ui;margin:0;
                    display:grid;place-content:center;min-height:100vh;text-align:center}
                    strong{color:#83e4d4;letter-spacing:-.6px;font-size:21px}
                    p{margin:12px 0;color:#c3d6e5}
                    </style></head><body><strong>NostosKey</strong>
                    <p role="status">Verifying this computer&hellip;</p>
                    <script src="/verify.js"></script></body></html>""",
                    "text/html",
                )
            if self.path == "/verify.js":
                return self.reply(200, SCRIPT.encode(), "text/javascript")
        self.reply(404)

    def do_POST(self):
        if not (
            self.path == "/verify"
            and self.headers.get("Host") == LOCAL
            and self.headers.get("Origin") == "http://" + LOCAL
            and self.headers.get("X-Installer") == "1"
            and self.headers.get("Sec-Fetch-Site") == "same-origin"
        ):
            return self.reply(403)
        try:
            grant = subprocess.check_output(
                [
                    "ssh",
                    "-oBatchMode=yes",
                    "-oStrictHostKeyChecking=yes",
                    "-oConnectTimeout=5",
                    sys.argv[2],
                    "export PATH=/opt/homebrew/bin:$HOME/.orbstack/bin:$PATH; docker exec nostoskey-workspace-1 python -m studio.server issue",
                ],
                stdin=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10,
            )
        except subprocess.SubprocessError:
            return self.reply(503)
        if not re.fullmatch(rb"[A-Za-z0-9_-]{43}", grant):
            return self.reply(403)
        self.reply(200, grant)


class Installer(HTTPServer):
    def get_request(self):
        sock, peer = super().get_request()
        sock.settimeout(4)
        return sock, peer


def still_needed():
    req = Request(
        ORIGIN + "/api/welcome",
        b"{}",
        headers={"Origin": ORIGIN, "Content-Type": "application/json"},
    )
    try:
        with build_opener(ProxyHandler({})).open(req, timeout=4) as response:
            return json.load(response).get("first") is not False
    except (OSError, ValueError):
        return True


with Installer(("127.0.0.1", 18778), Handler) as http:
    http.timeout = 2
    check = 0
    while True:
        if time.monotonic() >= check:
            if not still_needed():
                break
            check = time.monotonic() + 30
        http.handle_request()
