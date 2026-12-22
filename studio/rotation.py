"""Replace a TOTP binding without ever exporting the active seed."""

import secrets

from lab import access, sessions
from lab.channel import call
from lab.common import Failure, require


def replace(db, sid, name, body, now, begin):
    require(not sessions.security_keys.enrolled(db, name), "Use security key settings.")
    db.execute("""CREATE TABLE IF NOT EXISTS factor_changes(
        name TEXT PRIMARY KEY, sid TEXT, previous TEXT, candidate TEXT,
        ticket BLOB, expires INTEGER)""")
    db.execute("DELETE FROM factor_changes WHERE expires<=?", (now,))
    previous = sessions.factor_user(db, name)
    if begin:
        try:
            sessions.check_password(db, {**body, "name": name}, now, "totp")
        except Failure:
            # Preserve the shared sign-in attempt limit on a failed proof.
            db.commit()
            raise
        new = call("factor", user="@new")
        ticket = secrets.token_urlsafe(32)
        db.execute(
            "INSERT OR REPLACE INTO factor_changes VALUES(?,?,?,?,?,?)",
            (name, sid, previous, new["id"], sessions.fingerprint(ticket), now + 600),
        )
        access.log(db, name, "authenticator-prepare", "allowed")
        return {"ticket": ticket, "secret": new["secret"]}

    row = db.execute(
        """SELECT candidate FROM factor_changes
        WHERE name=? AND sid=? AND previous=? AND ticket=?""",
        (name, sid, previous, sessions.fingerprint(body.get("ticket", ""))),
    ).fetchone()
    require(row, "Replacement expired. Start again with the original authenticator.")
    require(sessions.verify(row[0], body.get("code")), "Check the new six-digit code.")
    db.execute("UPDATE bindings SET factor=? WHERE name=?", (row[0], name))
    db.execute("DELETE FROM factor_changes WHERE name=?", (name,))
    db.execute("DELETE FROM passes WHERE sid IN (SELECT id FROM sessions WHERE name=?)", (name,))
    db.execute("DELETE FROM sessions WHERE name=?", (name,))
    access.log(db, name, "authenticator-replaced", "allowed")
    return {}
