"""Loopback-only, static UI preview with disposable in-tab synthetic fixtures."""

import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE = Path(__file__).resolve().parents[1] / "web"
FILES = {
    "/": "items/index.html",
    "/base.css": "style.css",
    "/items.css": "items/items.css",
    "/qr.js": "items/qr.js",
    "/ui.js": "items/ui.js",
    "/import.js": "items/import.js",
    "/words.js": "items/words.js",
    "/fields.js": "items/fields.js",
    "/breach.js": "items/breach.js",
    "/health.js": "items/health.js",
    "/items.js": "items/items.js",
    "/register.js": "items/register.js",
    "/store.js": "items/preview.js",
}


# Only serve the reviewed static assets loaded at startup.
ASSETS = {route: (BASE / name).read_bytes() for route, name in FILES.items()}


class Preview(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if (
            self.headers.get("Host") != "127.0.0.1:" + str(self.server.server_port)
            or self.path not in FILES
        ):
            return self.send_error(404)
        path = BASE / FILES[self.path]
        data = ASSETS[self.path]
        self.send_response(200)
        self.send_header(
            "Content-Type",
            {".html": "text/html", ".css": "text/css", ".js": "text/javascript"}[
                path.suffix
            ]
            + "; charset=utf-8",
        )
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    with ThreadingHTTPServer(
        ("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 18765), Preview
    ) as http:
        print(f"Preview on http://127.0.0.1:{http.server_port}/", flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass
