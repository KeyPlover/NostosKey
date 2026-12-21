"""Device-bound workspace keys and atomic recovery operations."""

import hashlib
import json
import secrets
from urllib.parse import urlsplit

from .access import active, log, member_team
from .common import Failure, require

ERROR = "Security key verification failed"
LIMIT = 5
MANAGE = {"enroll", "add", "remove", "rotate"}
PURPOSES = MANAGE | {"signin", "recover", "reset"}


def setup(db):
    db.execute(
        "CREATE TABLE security_keys(name TEXT, slot TEXT PRIMARY KEY, credential BLOB, counter INTEGER, created INTEGER)"
    )
    db.execute(
        "CREATE TABLE recovery_codes(name TEXT PRIMARY KEY, verifier BLOB, failures INTEGER DEFAULT 0, until INTEGER DEFAULT 0)"
    )
    db.execute(
        "CREATE TABLE challenges(ticket BLOB PRIMARY KEY, name TEXT, purpose TEXT, sid TEXT, expires INTEGER, state TEXT)"
    )


def digest(value):
    return hashlib.sha256(value.encode()).digest()


def enrolled(db, name):
    return db.execute(
        "SELECT slot,credential,counter FROM security_keys WHERE name=? ORDER BY rowid",
        (name,),
    ).fetchall()


def inventory(db, name):
    return [
        {"id": slot, "created": created}
        for slot, created in db.execute(
            "SELECT slot,created FROM security_keys WHERE name=? ORDER BY rowid",
            (name,),
        )
    ]


def allowed(keys, purpose, target):
    if purpose == "remove":
        require(len(keys) > 1 and any(k[0] == target for k in keys), ERROR)
        return [k for k in keys if k[0] != target]
    if purpose == "add":
        require(len(keys) < LIMIT, ERROR)
    return keys


def ceremony(db, body, now, origin, raw, action):
    from fido2.server import Fido2Server, reject_cross_origin
    from fido2.webauthn import (
        AttestedCredentialData,
        AuthenticationResponse,
        AuthenticatorAttachment,
        PublicKeyCredentialRpEntity,
        PublicKeyCredentialUserEntity,
        UserVerificationRequirement,
    )

    from .sessions import check_password, derive, session, start_session

    server = Fido2Server(
        PublicKeyCredentialRpEntity(id=urlsplit(origin).hostname, name="NostosKey lab"),
        verify_origin=lambda value: value == origin,
        verify_top_origin=reject_cross_origin,
    )
    server.timeout = 60000
    uv = UserVerificationRequirement.REQUIRED
    db.execute("DELETE FROM challenges WHERE expires<=?", (now,))

    def issue(stage, pending=None):
        create = stage == "register"
        if create:
            options, state = server.register_begin(
                PublicKeyCredentialUserEntity(
                    id=secrets.token_bytes(32), name=name, display_name=name
                ),
                credentials=[AttestedCredentialData(k[1]) for k in keys],
                user_verification=uv,
                authenticator_attachment=AuthenticatorAttachment.CROSS_PLATFORM,
            )
        else:
            credentials = (
                [pending]
                if pending
                else [AttestedCredentialData(k[1]) for k in candidates]
            )
            options, state = server.authenticate_begin(
                credentials=credentials, user_verification=uv
            )
        state.update(
            stage=stage,
            target=target,
            pending=bytes(pending).hex() if pending else None,
        )
        ticket = secrets.token_urlsafe(32)
        db.execute("DELETE FROM challenges WHERE name=? AND purpose=?", (name, purpose))
        db.execute(
            "INSERT INTO challenges VALUES(?,?,?,?,?,?)",
            (digest(ticket), name, purpose, sid, now + 60, json.dumps(state)),
        )
        return {"ticket": ticket, "stage": stage, **dict(options)}, None

    if action == "key-begin":
        purpose = body.get("purpose")
        require(isinstance(purpose, str) and purpose in PURPOSES, ERROR)
        sid = ""
        if purpose in MANAGE:
            sid, name, _ = session(db, raw, now)
            require(sid == body.get("session") and name == body.get("name"), ERROR)
        name = check_password(db, body, now, purpose)
        keys = enrolled(db, name)
        target = body.get("target") if purpose == "remove" else None
        candidates = allowed(keys, purpose, target)
        return issue("register" if purpose in ("enroll", "recover") else "verify")

    ticket = body.get("ticket")
    require(isinstance(ticket, str), ERROR)
    row = db.execute(
        "DELETE FROM challenges WHERE ticket=? AND purpose NOT LIKE 'pk-%' RETURNING name,purpose,sid,state",
        (digest(ticket),),
    ).fetchone()
    require(row, ERROR)
    name, purpose, sid, serialized = row
    require(active(db, name, member_team(db, name)), ERROR)
    if sid:
        require(
            session(db, raw, now)[:2] == (sid, name) and body.get("session") == sid,
            ERROR,
        )
    state = json.loads(serialized)
    stage, target = state["stage"], state["target"]
    keys = enrolled(db, name)
    require((not keys) == (purpose == "enroll"), ERROR)
    candidates = allowed(keys, purpose, target)
    try:
        response = body["credential"]
        require(response.get("authenticatorAttachment") == "cross-platform", ERROR)
        if stage == "register":
            auth = server.register_complete(state, response)
            pending = auth.credential_data
            require(
                pending and not auth.is_backup_eligible() and not auth.is_backed_up(),
                ERROR,
            )
            require(
                all(
                    pending.credential_id != AttestedCredentialData(k[1]).credential_id
                    for k in keys
                ),
                ERROR,
            )
        else:
            assertion = AuthenticationResponse.from_dict(response)
            if stage == "confirm":
                pending = AttestedCredentialData(bytes.fromhex(state["pending"]))
                credentials = [pending]
                counter = 0
            else:
                eligible = {
                    AttestedCredentialData(c).credential_id: (slot, c, count)
                    for slot, c, count in candidates
                }
                slot, blob, counter = eligible[assertion.raw_id]
                credentials = [AttestedCredentialData(blob)]
            server.authenticate_complete(state, credentials, assertion)
            auth = assertion.response.authenticator_data
            require(
                not auth.is_backup_eligible()
                and not auth.is_backed_up()
                and (auth.counter > counter or auth.counter == counter == 0),
                ERROR,
            )
    except Exception:  # noqa: BLE001 - malformed authenticator input fails closed
        raise Failure(ERROR) from None

    if stage == "register":
        # A registration alone cannot displace a working key.
        return issue("confirm", pending)
    if stage == "verify":
        if purpose == "reset":
            password = body.get("newPassword")
            require(isinstance(password, str) and 16 <= len(password) <= 128, ERROR)
            salt = secrets.token_bytes(16)
            db.execute(
                "UPDATE login SET salt=?,password=? WHERE name=?",
                (salt, derive(password, salt), name),
            )
        db.execute(
            "UPDATE security_keys SET counter=? WHERE name=? AND slot=?",
            (auth.counter, name, slot),
        )
        if purpose == "signin":
            cookie = start_session(db, name, now, raw, slot)
            log(db, name, "key-signin", "allowed")
            return {}, cookie
        if purpose == "add":
            return issue("register")
        if purpose == "remove":
            db.execute(
                "DELETE FROM security_keys WHERE name=? AND slot=?", (name, target)
            )
    else:
        require(stage == "confirm" and purpose in ("recover", "enroll", "add"), ERROR)
        if purpose == "recover":
            db.execute("DELETE FROM security_keys WHERE name=?", (name,))
        target = secrets.token_hex(8)
        db.execute(
            "INSERT INTO security_keys VALUES(?,?,?,?,?)",
            (name, target, bytes(pending), auth.counter, now),
        )
    code = secrets.token_urlsafe(24)
    db.execute(
        "INSERT OR REPLACE INTO recovery_codes(name,verifier) VALUES(?,?)",
        (name, digest(code)),
    )
    db.execute("DELETE FROM sessions WHERE name=?", (name,))
    db.execute("DELETE FROM challenges WHERE name=?", (name,))
    log(db, name, "key-" + purpose, "allowed", subject=target)
    return {"recovery": code}, ""
