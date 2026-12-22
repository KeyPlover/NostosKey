"""Disposable authenticator replacement checks. Only the factor channel is simulated."""

import secrets
import sqlite3
import time
import unittest
from unittest.mock import patch

from lab import access, sessions
from lab.common import Failure
from studio import rotation


class Replacement(unittest.TestCase):
    def setUp(self):
        db = self.db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        access.schema(db, "dev")
        sessions.schema(db)
        db.execute("CREATE TABLE bindings(name TEXT PRIMARY KEY, factor TEXT UNIQUE)")
        db.execute("CREATE TABLE passes(sid TEXT)")
        db.execute("INSERT INTO members VALUES('trial','owners',NULL,NULL,0)")
        db.execute("INSERT INTO bindings VALUES('trial','original')")
        self.password = secrets.token_urlsafe(24)
        salt = secrets.token_bytes(16)
        db.execute("INSERT INTO login VALUES('trial',?,?,0,0)",
                   (salt, sessions.derive(self.password, salt)))
        self.now = int(time.time())
        raw = sessions.start_session(db, "trial", self.now, "")
        self.sid = sessions.session(db, raw, self.now)[0]
        db.execute("INSERT INTO passes VALUES(?)", (self.sid,))
        self.proof = {"password": self.password, "code": "123456"}
        self.seed = secrets.token_hex(20)
        channel = patch.object(rotation, "call", return_value={"id": "new", "secret": self.seed})
        self.issue = channel.start()
        self.addCleanup(channel.stop)
        verify = patch.object(sessions, "verify", side_effect=lambda user, code:
                              code == {"original": "123456", "new": "654321"}[user])
        verify.start()
        self.addCleanup(verify.stop)

    def change(self, body, begin=False, sid=None, delay=0):
        return rotation.replace(self.db, sid or self.sid, "trial", body, self.now + delay, begin)

    def test_bad_current_proof_does_not_issue_seed(self):
        for field in ("password", "code"):
            with self.assertRaises(Failure):
                self.change({**self.proof, field: ""}, True)
        self.issue.assert_not_called()
        self.assertEqual(self.db.execute("SELECT failures FROM login").fetchone()[0], 2)

    def test_only_confirmed_session_can_replace(self):
        pending = self.change(self.proof, True)
        confirmation = {"ticket": pending["ticket"], "code": "654321"}
        for wrong in ({"ticket": ""}, {"code": "123456"}):
            with self.assertRaises(Failure):
                self.change({**confirmation, **wrong})
        with self.assertRaises(Failure):
            self.change(confirmation, sid="different")
        self.assertEqual(sessions.factor_user(self.db, "trial"), "original")
        self.change(confirmation)
        self.assertEqual(sessions.factor_user(self.db, "trial"), "new")
        with self.assertRaises(Failure):
            self.change(confirmation)
        for table in ("sessions", "passes", "factor_changes"):
            self.assertFalse(self.db.execute("SELECT 1 FROM " + table).fetchone())
        dump = "".join(self.db.iterdump())
        self.assertNotIn(self.seed, dump)
        self.assertNotIn(self.password, dump)

    def test_expired_replacement_keeps_original(self):
        pending = self.change(self.proof, True)
        with self.assertRaises(Failure):
            self.change({"ticket": pending["ticket"], "code": "654321"}, delay=600)
        self.assertEqual(sessions.factor_user(self.db, "trial"), "original")
