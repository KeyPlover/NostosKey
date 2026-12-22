"""Private first-run deployment. No seed users, passwords or project revisions."""

import base64
import io
import json
import os
import re
import secrets
import sys
import time
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import quote

import qrcode
from qrcode.image.svg import SvgPathFillImage

from lab import access, sessions, team
from lab.channel import call
from lab.common import Failure, require
from lab.profiles import load
from lab.web import Handler, LocalServer
from studio import passkeys, rotation

DB = Path("/data/workspace.db")
HOST = os.environ["WORKSPACE_HOST"]
VAULT = os.environ["VAULT_HOST"]
ROOT = Path("/app")
access.TEAMS["owners"] = access.TEAMS["admins"] | access.TEAMS["editors"]
digest = sessions.fingerprint
os.umask(0o077)


def initialize():
    if DB.exists():
        with team.transaction(DB) as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS onboarding(name TEXT PRIMARY KEY, step TEXT)"
            )
            passkeys.setup(db)
            db.execute("DELETE FROM sessions")
            db.execute("DELETE FROM challenges")
            db.execute("DELETE FROM passes")
        return
    path = DB.with_suffix(".initial")
    path.unlink(missing_ok=True)
    with team.transaction(path, True) as db:
        access.schema(db, "dev")
        sessions.schema(db)
        passkeys.setup(db)
        db.execute(
            "CREATE TABLE revisions(id INTEGER PRIMARY KEY,env TEXT,body TEXT,fingerprint TEXT,author TEXT)"
        )
        db.execute("CREATE TABLE events(rev INTEGER,actor TEXT,action TEXT)")
        db.execute("CREATE TABLE bindings(name TEXT PRIMARY KEY,factor TEXT UNIQUE)")
        db.execute(
            "CREATE TABLE offers(hash BLOB PRIMARY KEY,role TEXT,issuer TEXT,expires INT,pending BLOB,factor TEXT,name TEXT,salt BLOB,password BLOB)"
        )
        db.execute(
            "CREATE TABLE passes(hash BLOB PRIMARY KEY,sid TEXT,expires INT,redeemed INT)"
        )
        db.execute("CREATE TABLE project(title TEXT)")
        db.execute("CREATE TABLE onboarding(name TEXT PRIMARY KEY, step TEXT)")
    path.rename(DB)


def empty(db):
    return not db.execute("SELECT 1 FROM members LIMIT 1").fetchone()


def offer(db, role, issuer):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM offers WHERE expires<=?", (int(time.time()),))
    if role == "owners":
        require(empty(db), "Owner already registered")
        db.execute("DELETE FROM offers")
    db.execute(
        "INSERT INTO offers(hash,role,issuer,expires) VALUES(?,?,?,?)",
        (digest(token), role, issuer, int(time.time()) + 1800),
    )
    return token


def qr(name, secret):
    url = f"otpauth://totp/NostosKey:{quote(name)}?secret={secret}&issuer=NostosKey"
    stream = io.BytesIO()
    qrcode.make(url, image_factory=SvgPathFillImage, box_size=5).save(stream)
    return "data:image/svg+xml;base64," + base64.b64encode(stream.getvalue()).decode()


def custom(db, raw, a, b):
    now = int(time.time())
    if a == "welcome":
        return {"first": empty(db)}, None
    if a == "prepare":
        name = b.get("name", "")
        pw = b.get("password", "")
        require(
            isinstance(name, str)
            and re.fullmatch("[a-z][a-z0-9_]{1,23}", name)
            and name not in ("unknown", "bootstrap"),
            "Account names need 2 to 24 letters, numbers or underscores. Start with a letter.",
        )
        require(
            isinstance(pw, str) and 16 <= len(pw) <= 128, "Use 16 to 128 characters."
        )
        key = digest(b["invite"])
        row = db.execute(
            "SELECT role FROM offers WHERE hash=? AND expires>?", (key, now)
        ).fetchone()
        require(
            row and (row[0] == "owners") == empty(db), "Invalid or expired setup code."
        )
        require(not access.member_team(db, name), "Account name already in use.")
        factor = call("factor", user="@new")
        ticket = secrets.token_urlsafe(32)
        salt = secrets.token_bytes(16)
        db.execute(
            "UPDATE offers SET pending=?,name=?,salt=?,password=?,factor=? WHERE hash=?",
            (digest(ticket), name, salt, sessions.derive(pw, salt), factor["id"], key),
        )
        return {
            "ticket": ticket,
            "secret": factor["secret"],
            "qr": qr(name, factor["secret"]),
        }, None
    if a == "finish":
        row = db.execute(
            "SELECT role,name,salt,password,factor,issuer FROM offers WHERE pending=? AND expires>?",
            (digest(b["ticket"]), now),
        ).fetchone()
        require(row and (row[0] == "owners") == empty(db), "Start setup again.")
        role, name, salt, pw, factor, issuer = row
        require(not access.member_team(db, name), "Name already taken. Restart setup.")
        require(
            sessions.verify(factor, b["code"]),
            "Check the current six-digit code and try again.",
        )
        db.execute("INSERT INTO members VALUES(?,?,NULL,NULL,0)", (name, role))
        db.execute("INSERT INTO login VALUES(?,?,?,0,0)", (name, salt, pw))
        db.execute("INSERT INTO bindings VALUES(?,?)", (name, factor))
        db.execute("INSERT INTO onboarding VALUES(?, 'vault')", (name,))
        db.execute("DELETE FROM offers WHERE pending=?", (digest(b["ticket"]),))
        access.log(db, issuer, "enroll", "allowed", None, name + "/" + role)
        return {}, sessions.start_session(db, name, now, raw)
    sid, name, role = sessions.session(db, raw, now)
    require(b.get("session") == sid, "Session ended")
    if a in ("replace-begin", "replace-finish"):
        result = rotation.replace(db, sid, name, b, now, a == "replace-begin")
        if "secret" in result:
            result["qr"] = qr(name, result["secret"])
        return result, None
    if a == "dismiss-guide":
        passkeys.dismiss_guide(db, name, sid, b.get("hide"))
        return {}, None
    if a == "vault-ready":
        db.execute("UPDATE onboarding SET step='kit' WHERE name=?", (name,))
        return {}, None
    if a == "setup-done":
        db.execute("DELETE FROM onboarding WHERE name=?", (name,))
        return {}, None
    if a == "close-vault":
        db.execute("DELETE FROM passes WHERE sid=?", (sid,))
        return {}, None
    if a == "pass":
        code = secrets.token_urlsafe(32)
        db.execute("DELETE FROM passes WHERE expires<=?", (now,))
        db.execute("INSERT INTO passes VALUES(?,?,?,0)", (digest(code), sid, now + 45))
        return {"ticket": code}, None
    if a == "invite":
        require(
            role == "owners"
            and b["role"]
            in ("editors", "reviewers", "operators", "auditors", "admins"),
            "Permission denied",
        )
        access.log(db, name, "invite", "allowed", None, b["role"])
        return {"invite": offer(db, b["role"], name)}, None
    if a == "create":
        require(
            "edit" in access.TEAMS[role]
            and not db.execute("SELECT 1 FROM revisions").fetchone(),
            "Project unavailable",
        )
        title = b["title"].strip()
        require(0 < len(title) <= 60, "Enter a project name.")
        spec = load(ROOT / "examples/project.json")
        spec["environments"]["dev"]["preview"] = {k: b[k] for k in ("LABEL", "SUFFIX")}
        db.execute("INSERT INTO project VALUES(?)", (title,))
        team.save(db, 1, "dev", spec, name)
        access.log(db, name, "create", "allowed", 1)
        return {}, None
    raise Failure("Unknown action")


def api(raw, a, body):
    if a.startswith("passkey-"):
        return passkeys.request(DB, "https://" + HOST, raw, a, body)
    # All account lookup paths share one identity, challenge and lockout bucket.
    if a in ("prepare", "login", "key-begin") and "name" in body:
        body = {**body, "name": access.account_name(body["name"])}
    if a in (
        "welcome",
        "prepare",
        "finish",
        "pass",
        "close-vault",
        "vault-ready",
        "setup-done",
        "dismiss-guide",
        "replace-begin",
        "replace-finish",
        "invite",
        "create",
    ):
        with team.transaction(DB) as db:
            return custom(db, raw, a, body)
    result, cookie = sessions.request(DB, raw, a, body, "https://" + HOST)
    if a == "state" and result.get("name"):
        with team.transaction(DB) as db:
            row = db.execute(
                "SELECT step FROM onboarding WHERE name=?", (result["name"],)
            ).fetchone()
            result["setup"] = row[0] if row else None
            result["passkeys"] = passkeys.inventory(db, result["name"])
            result["showGuide"] = passkeys.guide_available(
                db, result["name"], result["sid"]
            )
    if result.get("project"):
        with team.transaction(DB) as db:
            result["project"]["title"] = db.execute(
                "SELECT title FROM project"
            ).fetchone()[0]
    return result, cookie


def valid_pass(token, redeem=False):
    now = int(time.time())
    with team.transaction(DB) as db:
        row = db.execute(
            """SELECT 1 FROM passes p JOIN sessions s ON p.sid=s.id JOIN members m ON m.name=s.name
        WHERE p.hash=? AND p.redeemed=? AND p.expires>? AND s.started>? AND s.seen>? AND m.revoked=0""",
            (
                digest(token),
                int(not redeem),
                now,
                now - sessions.LIFETIME,
                now - sessions.IDLE,
            ),
        ).fetchone()
        require(row, "Vault session ended")
        if redeem:
            cookie = secrets.token_urlsafe(32)
            db.execute(
                "UPDATE passes SET redeemed=1,hash=?,expires=? WHERE hash=?",
                (digest(cookie), now + sessions.LIFETIME, digest(token)),
            )
            return cookie


class Web(Handler):
    def setup(self):
        super().setup()
        self.connection.settimeout(12)

    def send_header(self, k, v):
        if k == "Content-Security-Policy":
            v = v.replace("https://127.0.0.1:8443", "https://" + VAULT)
            if self.headers.get("Host") == VAULT:
                v = v.replace(
                    "frame-ancestors 'none'", "frame-ancestors https://" + HOST
                )
        if k == "Set-Cookie" and self.headers.get("Host") == VAULT:
            # Drop prior registration client state on this dedicated origin.
            super().send_header("Clear-Site-Data", '"storage", "cache"')
        super().send_header(k, v)

    def cookie(self):
        c = SimpleCookie(self.headers.get("Cookie", "")).get("__Host-kp")
        return c.value if c else ""

    def do_GET(self):
        if self.headers.get("Host") == VAULT:
            if self.path.partition("?")[0] == "/check":
                try:
                    valid_pass(self.cookie())
                    return self.reply(200, b"{}")
                except Exception:  # noqa: BLE001 - never disclose request details
                    return self.reply(403, b"{}")
            if self.path == "/gate.css":
                return self.reply(200, (ROOT / "web/style.css").read_bytes(), "text/css")
            if self.path == "/favicon.ico":
                return self.reply(200, (ROOT / "web/items/mark.svg").read_bytes(), "image/svg+xml")
            if self.path in ("/gate", "/gate.js"):
                return self.reply(
                    200,
                    (ROOT / "studio" / self.path[1:]).read_bytes(),
                    "text/html" if self.path == "/gate" else "text/javascript",
                )
            return self.reply(404, b"{}")
        if self.valid_host() and self.path in ("/setup.js", "/kit.js"):
            return self.reply(
                200, (ROOT / "studio" / self.path[1:]).read_bytes(), "text/javascript"
            )
        return super().do_GET()

    def do_POST(self):
        try:
            host = self.headers.get("Host")
            require(
                host in (HOST, VAULT)
                and self.headers.get("Origin") == "https://" + host
                and self.headers.get("Content-Type") == "application/json"
                and not self.headers.get("Transfer-Encoding"),
                "Denied",
            )
            size = int(self.headers["Content-Length"])
            require(0 < size <= 8192, "Invalid request")
            b = json.loads(self.rfile.read(size))
            require(type(b) is dict, "Invalid request")
            if host == VAULT:
                require(self.path == "/redeem", "Denied")
                return self.reply(
                    200,
                    json.dumps({"workspace": "https://" + HOST}).encode(),
                    cookie=valid_pass(b["ticket"], True),
                )
            require(self.path.startswith("/api/"), "Denied")
            result, cookie = api(self.cookie(), self.path[5:], b)
            self.reply(200, json.dumps(result).encode(), cookie=cookie)
        except Failure as e:
            self.reply(
                401 if str(e) == "Session ended" else 403,
                json.dumps({"error": str(e)}).encode(),
            )
        except Exception:  # noqa: BLE001 - never disclose request details
            self.reply(
                400, b'{"error":"Request failed. Check your details and retry."}'
            )


if __name__ == "__main__":
    if sys.argv[1:] == ["issue"]:
        with team.transaction(DB) as db:
            if not empty(db):
                sys.exit("Setup is closed.")
            print(offer(db, "owners", "bootstrap"), end="")
    else:
        initialize()
        with LocalServer(("0.0.0.0", 8000), Web) as srv:
            srv.address = HOST
            srv.serve_forever()
