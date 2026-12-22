"""Ephemeral browser identities. Only the server holds the session database."""

import hashlib
import hmac
import secrets
import time
from pathlib import Path
from types import SimpleNamespace

from . import security_keys
from .access import DEFAULTS, TEAMS, active, log, manage, member_team
from .channel import call
from .common import Failure, require
from .profiles import resolve
from .recovery import write_once
from .team import cli, decision, edit, revision, transaction, transition

ROOT = Path(__file__).resolve().parents[1]
IDLE = 300
LIFETIME = 1800


def factor_user(db, name):
    if db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='bindings'"
    ).fetchone():
        return db.execute(
            "SELECT factor FROM bindings WHERE name=?", (name,)
        ).fetchone()[0]
    return name


def verify(user, code):
    try:
        return call("factor", user=user, code=code).get("ok") is True
    except (OSError, ValueError, KeyError):
        return False


def derive(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def schema(db):
    db.execute(
        "CREATE TABLE login(name TEXT PRIMARY KEY,salt BLOB,password BLOB,failures INTEGER,until INTEGER)"
    )
    db.execute(
        "CREATE TABLE sessions(id TEXT PRIMARY KEY,verifier BLOB UNIQUE,name TEXT,started INTEGER,seen INTEGER,key_slot TEXT)"
    )
    security_keys.setup(db)


def initialize(folder):
    dbpath = folder / "lab.db"
    ids = folder / "cli"
    cli(
        [
            str(dbpath),
            "init",
            "--environment",
            "dev",
            "--directory",
            str(ids),
            "--spec",
            str(ROOT / "examples/project.json"),
        ]
    )
    # No CLI bearer credentials needed by this separate, disposable web lab.
    for path in ids.iterdir():
        path.unlink()
    ids.rmdir()
    (folder / "passwords").mkdir(mode=0o700)
    with transaction(dbpath) as db:
        schema(db)
        for name in DEFAULTS:
            password = secrets.token_urlsafe(16)
            salt = secrets.token_bytes(16)
            db.execute(
                "INSERT INTO login VALUES(?,?,?,0,0)",
                (name, salt, derive(password, salt)),
            )
            write_once(folder / "passwords" / name, password.encode())
    return dbpath


def fingerprint(raw):
    return hashlib.sha256(raw.encode()).digest()


def check_password(db, body, now, purpose):
    name = body.get("name")
    password = body.get("password", "")
    code = body.get("code", "")
    require(
        all(isinstance(x, str) and len(x) <= 128 for x in (name, password, code)),
        "Sign-in failed",
    )
    row = db.execute(
        "SELECT salt,password,failures,until FROM login WHERE name=?", (name,)
    ).fetchone()
    salt, expected, fails, until = row or (bytes(16), bytes(32), 0, 0)
    require(now >= until, "Sign-in failed")
    correct = hmac.compare_digest(derive(password, salt), expected)
    valid = (
        row
        and (correct or purpose == "reset")
        and active(db, name, member_team(db, name))
    )
    recovery = purpose in ("recover", "reset")
    if recovery:
        count, blocked = db.execute(
            "SELECT failures,until FROM recovery_codes WHERE name=?", (name,)
        ).fetchone() or (0, 0)
        require(now >= blocked, "Sign-in failed")
    if valid:
        key = security_keys.enrolled(db, name)
        if purpose == "totp":
            valid = not key and verify(factor_user(db, name), code)
        elif purpose in ("recover", "reset"):
            record = db.execute(
                "SELECT verifier FROM recovery_codes WHERE name=?", (name,)
            ).fetchone()
            valid = key and record and hmac.compare_digest(record[0], fingerprint(code))
        elif purpose == "enroll":
            valid = not key
        else:
            valid = bool(key)
    if not valid:
        if recovery:
            db.execute(
                "UPDATE recovery_codes SET failures=?,until=? WHERE name=?",
                ((count + 1) % 5, now + 60 if count == 4 else 0, name),
            )
        db.execute(
            "UPDATE login SET failures=?,until=? WHERE name=?",
            ((fails + 1) % 5, now + 60 if fails == 4 else 0, name),
        )
        raise Failure("Sign-in failed")
    db.execute("UPDATE login SET failures=0,until=0 WHERE name=?", (name,))
    return name


def start_session(db, name, now, previous, slot=None):
    db.execute("DELETE FROM sessions WHERE verifier=?", (fingerprint(previous),))
    raw = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions VALUES(?,?,?,?,?,?)",
        (secrets.token_hex(8), fingerprint(raw), name, now, now, slot),
    )
    return raw


def session(db, raw, now):
    db.execute(
        "DELETE FROM sessions WHERE seen<=? OR started<=?", (now - IDLE, now - LIFETIME)
    )
    row = db.execute(
        "SELECT s.id,s.name,m.team FROM sessions s JOIN members m ON m.name=s.name WHERE s.verifier=?",
        (fingerprint(raw),),
    ).fetchone()
    require(row and active(db, row[1], row[2]), "Session ended")
    return row


def rows(cursor):
    keys = [col[0] for col in cursor.description]
    return [dict(zip(keys, row, strict=True)) for row in cursor]


def review_version(db, head):
    # Review events are append-only for each revision. Count withdrawals and
    # policy changes too, even if the visible quorum returns to its old value.
    return db.execute("SELECT count(*) FROM events WHERE rev=?", (head,)).fetchone()[0]


def state(db, who, team, sid):
    has_project = db.execute("SELECT 1 FROM revisions LIMIT 1").fetchone()
    head, env, spec, author = revision(db) if has_project else (0, "dev", None, None)
    permissions = TEAMS[team]
    result = {
        "name": who,
        "team": team,
        "permissions": sorted(permissions),
        "sid": sid,
        "keys": security_keys.inventory(db, who),
        "keyLimit": security_keys.LIMIT,
        "sessions": rows(
            db.execute(
                "SELECT id,started,seen,key_slot FROM sessions WHERE name=? ORDER BY started DESC",
                (who,),
            )
        ),
        "project": {
            "revision": head,
            "author": author,
            "environment": env,
            **decision(db, head),
        }
        if has_project
        else None,
    }
    now = int(time.time())
    if has_project and "policy" in permissions:
        result["project"]["reviewVersion"] = review_version(db, head)
        # Advisory snapshot only. Votes still require active membership at decision time.
        result["project"]["eligibleReviewers"] = db.execute(
            "SELECT count(*) FROM members WHERE team='reviewers' AND name!=? "
            "AND revoked=0 AND (expires IS NULL OR expires>?)",
            (author, now),
        ).fetchone()[0]
    if has_project and "checkout" in permissions:
        result["project"]["fields"] = spec["environments"][env]["preview"]
        result["project"]["message"] = resolve(spec, env, "preview")[0]["MESSAGE"]
        if head > 1 and "history" in permissions:
            _, previous_env, previous, _ = revision(db, head - 1)
            if previous_env == env:
                result["project"]["previousFields"] = previous["environments"][env]["preview"]
    for action in ("members", "audit"):
        if action in permissions:
            result[action] = manage(db, SimpleNamespace(action=action), head, env, who)
    for member in result.get("members", []):
        expiry = member["expires"]
        member["expired"] = expiry is not None and expiry <= now
    return result


def perform(db, action, body, who, team, sid):
    if action == "end":
        require(type(body.get("id")) is str, "Session unavailable")
        cursor = db.execute(
            "DELETE FROM sessions WHERE name=? AND id=?", (who, body.get("id"))
        )
        require(cursor.rowcount == 1, "Session unavailable")
        return
    if action == "others":
        db.execute("DELETE FROM sessions WHERE name=? AND id!=?", (who, sid))
        return
    require(action in TEAMS[team], "Permission denied")
    if action == "revoke":
        head, env, spec = (
            db.execute("SELECT max(id) FROM revisions").fetchone()[0],
            "dev",
            None,
        )
    else:
        head, env, spec, _ = revision(db)
    if action in ("policy", "revoke"):
        args = SimpleNamespace(
            action=action, member=body.get("member"), required=body.get("required")
        )
        require(
            (
                action == "revoke"
                and type(args.member) is str
                and member_team(db, args.member) is not None
            )
            or (
                action == "policy"
                and type(args.required) is int
                and args.required in (1, 2)
            ),
            "Invalid request",
        )
        if action == "policy":
            require(
                type(body.get("revision")) is int
                and body["revision"] == head
                and type(body.get("reviewVersion")) is int
                and body["reviewVersion"] == review_version(db, head),
                "Project or reviews changed. Refresh before changing the policy.",
            )
        manage(db, args, head, env, who)
        if action == "revoke":
            db.execute("DELETE FROM challenges WHERE name=?", (args.member,))
            db.execute("DELETE FROM sessions WHERE name=?", (args.member,))
        return
    require(body.get("revision") == head, "Revision changed. Refresh and retry.")
    # Compare the decision shown in the browser inside the write transaction.
    # Older clients omit the snapshot. All callers still pass transition checks.
    if action in ("approve", "request-changes", "withdraw") and "expectedVote" in body:
        expected = body["expectedVote"]
        current = decision(db, head)
        require(
            type(expected) is dict
            and type(expected.get("required")) is int
            and expected["required"] == current["required"]
            and expected.get("approvals") == current["approvals"],
            "Approval status changed. Refresh and review the current votes.",
        )
    if action == "edit":
        spec["environments"][env]["preview"] = body.get("fields")
        edit(db, head, who, spec)
    else:
        transition(db, head, who, action)


ACTIONS = {
    "state",
    "check",
    "login",
    "logout",
    "others",
    "end",
    "key-begin",
    "key-finish",
    "review",
    "submit",
    "approve",
    "request-changes",
    "withdraw",
    "edit",
    "policy",
    "revoke",
}


def request(path, raw, action, body, origin=None):
    require(action in ACTIONS and type(body) is dict, "Invalid request")
    who = "unknown"
    with transaction(path) as db:
        now = int(time.time())
        try:
            if action in ("key-begin", "key-finish"):
                require(origin, "Missing origin")
                return security_keys.ceremony(db, body, now, origin, raw, action)
            if action == "login":
                who = check_password(db, body, now, "totp")
                raw_new = start_session(db, who, now, raw)
                log(db, who, action, "allowed")
                return {}, raw_new
            sid, who, team = session(db, raw, now)
            db.execute("SAVEPOINT change")
            require(
                (action == "state" and "session" not in body)
                or body.get("session") == sid,
                "Session ended",
            )
            if action == "check":
                return {}, None
            if action == "logout":
                db.execute("DELETE FROM sessions WHERE id=?", (sid,))
                log(db, who, action, "allowed")
                return {}, ""
            db.execute("UPDATE sessions SET seen=? WHERE id=?", (now, sid))
            extra = (
                {} if action == "state" else perform(db, action, body, who, team, sid)
            )
            if action != "state":
                subject = (
                    body.get("member")
                    if action == "revoke"
                    else str(body["required"])
                    if action == "policy"
                    else None
                )
                log(
                    db,
                    who,
                    action,
                    "allowed",
                    db.execute("SELECT max(id) FROM revisions").fetchone()[0],
                    subject,
                )
            if action == "end" and body["id"] == sid:
                return {}, ""
            return {**state(db, who, team, sid), **(extra or {})}, None
        except Failure:
            if who != "unknown":
                db.execute("ROLLBACK TO change")
            log(db, who, action, "denied")
            db.commit()
            raise
