"""Discoverable, user-verified workspace credentials. No vault key material."""

import json
import secrets
import time
from urllib.parse import urlsplit

from fido2.server import Fido2Server, reject_cross_origin
from fido2.webauthn import (
    AttestedCredentialData,
    AuthenticationResponse,
    PublicKeyCredentialRpEntity,
    PublicKeyCredentialUserEntity,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from lab import access, sessions, team
from lab.common import Failure, require

ERROR = "Passkey verification failed. Try again or use your password."
LIMIT = 5


def setup(db):
    db.execute("CREATE TABLE IF NOT EXISTS guide_hidden(name TEXT PRIMARY KEY)")
    db.execute("CREATE TABLE IF NOT EXISTS guide_seen(sid TEXT PRIMARY KEY)")
    db.execute("""CREATE TRIGGER IF NOT EXISTS forget_guide_session
        AFTER DELETE ON sessions BEGIN DELETE FROM guide_seen WHERE sid=OLD.id; END""")
    db.execute("""CREATE TABLE IF NOT EXISTS passkeys(
        id BLOB PRIMARY KEY, name TEXT NOT NULL, handle BLOB NOT NULL,
        credential BLOB NOT NULL, counter INTEGER NOT NULL, created INTEGER NOT NULL,
        slot TEXT UNIQUE NOT NULL, label TEXT NOT NULL, eligible INTEGER NOT NULL)""")
    # Account recovery and revocation also retire passwordless access.
    for event, condition, key in [
        ("UPDATE OF password ON login", "1", "reset"),
        ("UPDATE OF revoked ON members", "NEW.revoked=1", "revoke"),
        (
            "DELETE ON security_keys",
            "NOT EXISTS(SELECT 1 FROM security_keys WHERE name=OLD.name)",
            "recover",
        ),
    ]:
        db.execute(f"""CREATE TRIGGER IF NOT EXISTS clear_passkeys_{key}
           AFTER {event} WHEN {condition} BEGIN
           DELETE FROM passkeys WHERE name=OLD.name;
           END""")


def guide_available(db, name, sid):
    return not db.execute(
        """SELECT 1 FROM guide_hidden WHERE name=?
        UNION ALL SELECT 1 FROM guide_seen WHERE sid=?
        UNION ALL SELECT 1 FROM passkeys WHERE name=? LIMIT 1""",
        (name, sid, name),
    ).fetchone()


def dismiss_guide(db, name, sid, hide):
    require(type(hide) is bool, "Invalid preference")
    db.execute("INSERT OR IGNORE INTO guide_seen VALUES(?)", (sid,))
    if hide:
        db.execute("INSERT OR IGNORE INTO guide_hidden VALUES(?)", (name,))


def inventory(db, name):
    return [
        {"id": slot, "label": label, "created": created}
        for slot, label, created in db.execute(
            "SELECT slot,label,created FROM passkeys WHERE name=? ORDER BY created",
            (name,),
        )
    ]


def request(path, origin, raw, action, body):
    now = int(time.time())
    with team.transaction(path) as db:
        db.execute("DELETE FROM challenges WHERE expires<=?", (now,))
        try:
            return ceremony(db, origin, raw, action, body, now)
        except Failure:
            # Commit consumed tickets and password attempt limits, never a partial enrollment.
            db.commit()
            raise


def ceremony(db, origin, raw, action, body, now):
    server = Fido2Server(
        PublicKeyCredentialRpEntity(id=urlsplit(origin).hostname, name="NostosKey"),
        verify_origin=lambda value: value == origin,
        verify_top_origin=reject_cross_origin,
    )
    server.timeout = 60000
    uv = UserVerificationRequirement.REQUIRED
    name = sid = ""

    def issue(stage, options, state, **extra):
        ticket = secrets.token_urlsafe(32)
        state.update(extra)
        db.execute(
            "INSERT INTO challenges VALUES(?,?,?,?,?,?)",
            (
                sessions.fingerprint(ticket),
                name,
                "pk-" + stage,
                sid,
                now + 60,
                json.dumps(state),
            ),
        )
        return {"ticket": ticket, "stage": stage, **dict(options)}, None

    if action == "passkey-login":
        require(
            db.execute(
                "SELECT COUNT(*) FROM challenges WHERE purpose='pk-login'"
            ).fetchone()[0]
            < 128,
            "Please wait a minute and try again.",
        )
        return issue("login", *server.authenticate_begin(user_verification=uv))
    if action in ("passkey-add", "passkey-remove"):
        sid, name, _ = sessions.session(db, raw, now)
        require(sid == body.get("session"), ERROR)
        started, slot = db.execute(
            "SELECT started,key_slot FROM sessions WHERE id=?", (sid,)
        ).fetchone()
        require(
            started > now - 300 and not (slot or "").startswith("pk-"),
            "Sign in again with your password and second factor before managing passkeys.",
        )
        sessions.check_password(
            db,
            {"name": name, "password": body.get("password")},
            now,
            "signin" if sessions.security_keys.enrolled(db, name) else "enroll",
        )
        if action == "passkey-remove":
            target = body.get("target")
            require(
                isinstance(target, str)
                and db.execute(
                    "DELETE FROM passkeys WHERE name=? AND slot=?", (name, target)
                ).rowcount
                == 1,
                ERROR,
            )
            db.execute(
                "DELETE FROM sessions WHERE name=? AND key_slot=?", (name, target)
            )
            db.execute(
                "DELETE FROM challenges WHERE name=? AND purpose LIKE 'pk-%'", (name,)
            )
            access.log(db, name, "passkey-remove", "allowed", subject=target)
            return {}, None
        label = body.get("label")
        require(
            isinstance(label, str)
            and 0 < len(label.strip()) <= 48
            and label.isprintable(),
            "Enter a short passkey name.",
        )
        keys = db.execute(
            "SELECT handle,credential FROM passkeys WHERE name=?", (name,)
        ).fetchall()
        require(len(keys) < LIMIT, "Remove a passkey before adding another.")
        handle = keys[0][0] if keys else secrets.token_bytes(32)
        db.execute(
            "DELETE FROM challenges WHERE name=? AND purpose LIKE 'pk-%'", (name,)
        )
        options, state = server.register_begin(
            PublicKeyCredentialUserEntity(id=handle, name=name, display_name=name),
            credentials=[AttestedCredentialData(k[1]) for k in keys],
            resident_key_requirement=ResidentKeyRequirement.REQUIRED,
            user_verification=uv,
        )
        return issue(
            "register", options, state, handle=handle.hex(), label=label.strip()
        )
    require(action == "passkey-finish" and isinstance(body.get("ticket"), str), ERROR)
    row = db.execute(
        """DELETE FROM challenges WHERE ticket=? AND purpose LIKE 'pk-%'
        RETURNING name,sid,purpose,state""",
        (sessions.fingerprint(body["ticket"]),),
    ).fetchone()
    require(row, ERROR)
    name, sid, purpose, serialized = row
    state = json.loads(serialized)
    if sid:
        require(
            sessions.session(db, raw, now)[:2] == (sid, name)
            and body.get("session") == sid,
            ERROR,
        )
    try:
        if purpose == "pk-register":
            auth = server.register_complete(state, body["credential"])
            cred = auth.credential_data
            require(
                cred
                and not db.execute(
                    "SELECT 1 FROM passkeys WHERE id=?", (cred.credential_id,)
                ).fetchone(),
                ERROR,
            )
            return issue(
                "confirm",
                *server.authenticate_begin(credentials=[cred], user_verification=uv),
                pending=bytes(cred).hex(),
                handle=state["handle"],
                label=state["label"],
                eligible=auth.is_backup_eligible(),
            )
        response = AuthenticationResponse.from_dict(body["credential"])
        if purpose == "pk-confirm":
            cred = AttestedCredentialData(bytes.fromhex(state["pending"]))
            handle = bytes.fromhex(state["handle"])
            eligible = state["eligible"]
        else:
            require(purpose == "pk-login", ERROR)
            name, handle, blob, counter, slot, eligible = db.execute(
                "SELECT name,handle,credential,counter,slot,eligible FROM passkeys WHERE id=?",
                (response.raw_id,),
            ).fetchone()
            cred = AttestedCredentialData(blob)
        require(access.active(db, name, access.member_team(db, name)), ERROR)
        server.authenticate_complete(state, [cred], response)
        auth = response.response.authenticator_data
        require(
            auth.is_backup_eligible() == bool(eligible)
            and (not auth.is_backed_up() or eligible),
            ERROR,
        )
        require(
            response.response.user_handle == handle
            or (purpose == "pk-confirm" and response.response.user_handle is None),
            ERROR,
        )
    except Exception:  # noqa: BLE001 - malformed authenticator responses fail closed
        raise Failure(ERROR) from None
    if purpose == "pk-confirm":
        require(len(inventory(db, name)) < LIMIT, ERROR)
        slot = "pk-" + secrets.token_hex(12)
        db.execute(
            "INSERT INTO passkeys VALUES(?,?,?,?,?,?,?,?,?)",
            (
                cred.credential_id,
                name,
                handle,
                bytes(cred),
                auth.counter,
                now,
                slot,
                state["label"],
                eligible,
            ),
        )
        access.log(db, name, "passkey-add", "allowed", subject=slot)
        return {}, None
    require(auth.counter > counter or auth.counter == counter == 0, ERROR)
    db.execute("UPDATE passkeys SET counter=? WHERE slot=?", (auth.counter, slot))
    cookie = sessions.start_session(db, name, now, raw, slot)
    access.log(db, name, "passkey-login", "allowed", subject=slot)
    return {}, cookie
