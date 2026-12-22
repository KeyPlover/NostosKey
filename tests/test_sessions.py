"""Access checks use generated credentials in disposable SQLite workspaces."""

import contextlib
import io
import secrets
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from lab.channel import USERS
from lab.common import Failure
from lab.factor import Custodian, totp
from lab.sessions import IDLE, LIFETIME, initialize, request
from lab.team import transaction


class Sessions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.folder = Path(temp.name)
        with contextlib.redirect_stdout(io.StringIO()):
            cls.db = initialize(cls.folder)

    def setUp(self):
        with transaction(self.db) as db:
            db.execute("DELETE FROM sessions")
            db.execute("DELETE FROM security_keys")
            db.execute("DELETE FROM recovery_codes")
            db.execute("DELETE FROM challenges")
            db.execute("UPDATE members SET revoked=0,expires=2000000000")
            db.execute("UPDATE login SET failures=0,until=0")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.seeds = Path(tmp.name)
        for name in USERS:
            (self.seeds / name).write_bytes(secrets.token_bytes(20))
        self.factor = Custodian(self.seeds)

        def call(service, **kwargs):
            self.assertEqual(service, "factor")
            return self.factor.verify(**kwargs)

        self.channel = patch("lab.sessions.call", side_effect=call).start()
        self.clock = patch("lab.sessions.time.time", return_value=1500000000).start()
        self.addCleanup(patch.stopall)

    def credentials(self, name):
        return {
            "name": name,
            "password": (self.folder / "passwords" / name).read_text(),
            "code": totp(
                (self.seeds / name).read_bytes(),
                self.clock.return_value,
            ),
        }

    def signin(self, name="alice"):
        raw = request(self.db, "", "login", self.credentials(name))[1]
        info = request(self.db, raw, "state", {})[0]
        return raw, info

    def send(self, browser, action, **kw):
        raw, info = browser
        return request(self.db, raw, action, {"session": info["sid"], **kw})[0]

    def test_authenticator_standard_vector(self):
        self.assertEqual(totp(b"12345678901234567890", 59), "287082")

    def test_both_factors_and_replay(self):
        args = self.credentials("alice")
        for bad in [
            dict(args, password="synthetic-wrong"),
            dict(args, code="invalid"),
            dict(args, name="bob"),
        ]:
            with self.assertRaises(Failure):
                request(self.db, "", "login", bad)
        self.signin()
        with self.assertRaises(Failure):
            self.signin()

    def test_backoff(self):
        for _ in range(5):
            with self.assertRaises(Failure):
                request(
                    self.db, "", "login", {**self.credentials("alice"), "code": "bad"}
                )
        with self.assertRaises(Failure):
            self.signin()
        self.clock.return_value += 61
        self.signin()

    def test_previous_preview_requires_checkout_and_history(self):
        editor = self.signin()
        original = editor[1]["project"]
        self.assertNotIn("previousFields", original)
        self.send(editor, "edit", revision=original["revision"],
                  fields={**original["fields"], "LABEL": "Revised label"})
        reviewer = self.signin("casey")[1]["project"]
        self.assertEqual(reviewer["previousFields"], original["fields"])
        self.assertEqual(reviewer["fields"]["LABEL"], "Revised label")
        for role in ("admin", "audit", "runner"):
            project = self.signin(role)[1]["project"]
            self.assertNotIn("previousFields", project)
            self.assertNotIn("fields", project)

    def test_vote_preview_changes_before_confirmation(self):
        self.db = Path(shutil.copy(self.db, self.seeds / "votes.db"))
        editor = self.signin()
        casey = self.signin("casey")
        drew = self.signin("drew")
        admin = self.signin("admin")
        original = editor[1]["project"]
        edited = self.send(editor, "edit", revision=original["revision"],
                           fields={**original["fields"], "LABEL": "Parallel review"})
        head = edited["project"]["revision"]
        version = self.send(admin, "state")["project"]["reviewVersion"]
        self.send(admin, "policy", revision=head, reviewVersion=version, required=2)
        self.send(editor, "submit", revision=head)
        self.send(casey, "review", revision=head)
        self.send(drew, "review", revision=head)
        preview = {"required": 2, "approvals": []}
        self.send(drew, "approve", revision=head, expectedVote=preview)
        for action in ("approve", "request-changes"):
            with self.assertRaisesRegex(Failure, "Refresh"):
                self.send(casey, action, revision=head, expectedVote=preview)
        self.assertEqual(self.send(casey, "state")["project"]["approvals"], ["drew"])
        preview = {"required": 2, "approvals": ["drew"]}
        approved = self.send(casey, "approve", revision=head, expectedVote=preview)
        self.assertEqual(approved["project"]["status"], "approved")
        with self.assertRaisesRegex(Failure, "Refresh"):
            self.send(drew, "withdraw", revision=head, expectedVote=preview)

    def test_policy_requires_current_revision_and_review_version(self):
        # Keep new revisions and policy events out of the shared class fixture.
        self.db = Path(shutil.copy(self.db, self.seeds / "policy.db"))
        admin = self.signin("admin")
        editor = self.signin()
        reviewer = self.signin("casey")
        self.assertNotIn("reviewVersion", reviewer[1]["project"])
        self.assertNotIn("eligibleReviewers", reviewer[1]["project"])
        self.assertEqual(admin[1]["project"]["eligibleReviewers"], 2)
        original = editor[1]["project"]
        edited = self.send(editor, "edit", revision=original["revision"],
                           fields={**original["fields"], "LABEL": "Policy trial"})
        head = edited["project"]["revision"]
        self.send(editor, "submit", revision=head)
        self.send(reviewer, "review", revision=head)
        before = self.send(admin, "state")["project"]["reviewVersion"]
        self.send(reviewer, "approve", revision=head)
        current = self.send(admin, "state")["project"]["reviewVersion"]
        for stale in [{}, {"revision": head, "reviewVersion": before},
                      {"revision": head - 1, "reviewVersion": current},
                      {"revision": head, "reviewVersion": True}]:
            with self.assertRaisesRegex(Failure, "Refresh"):
                self.send(admin, "policy", required=2, **stale)
        project = self.send(admin, "state")["project"]
        self.assertEqual(project["approvals"], ["casey"])
        self.assertEqual(project["required"], 1)
        updated = self.send(admin, "policy", revision=head, reviewVersion=current, required=2)
        self.assertEqual(updated["project"]["approvals"], [])
        self.assertEqual(updated["project"]["reviewed"], [])
        self.assertEqual(updated["project"]["required"], 2)
        changed = updated["project"]["reviewVersion"]
        self.assertGreater(changed, current)
        self.send(admin, "policy", revision=head, reviewVersion=changed, required=1)
        with self.assertRaisesRegex(Failure, "Refresh"):
            self.send(admin, "policy", revision=head, reviewVersion=current, required=2)
        self.assertEqual(self.send(admin, "state")["project"]["required"], 1)
        self.send(admin, "revoke", member="casey")
        self.assertEqual(self.send(admin, "state")["project"]["eligibleReviewers"], 1)
        with transaction(self.db) as db:
            db.execute("UPDATE members SET expires=0 WHERE name='drew'")
        state = self.send(admin, "state")
        self.assertEqual(state["project"]["eligibleReviewers"], 0)
        self.assertEqual([m["member"] for m in state["members"] if m["expired"]], ["drew"])
        self.assertNotIn("members", reviewer[1])

    def test_isolated_rows_and_roles(self):
        a, b = self.signin(), self.signin("admin")
        self.assertNotIn("items", a[1])
        self.assertNotIn("audit", a[1])
        self.assertNotIn("fields", b[1]["project"])
        with self.assertRaises(Failure):
            self.send(b, "reveal", id="sample", user="alice")
        self.assertEqual(self.channel.call_args.kwargs["user"], "admin")
        self.assertEqual(self.channel.call_args.args, ("factor",))
        with self.assertRaises(Failure):
            self.send(a, "revoke", member="admin")
        with self.assertRaises(Failure):
            self.send(a, "end", id=b[1]["sid"])
        with self.assertRaises(Failure):
            self.send(b, "state", session=a[1]["sid"])
        self.send(b, "check")

    def test_independent_logout_and_remote_termination(self):
        a = self.signin()
        self.clock.return_value += 30
        b = self.signin()
        self.assertEqual(len(b[1]["sessions"]), 2)
        self.send(a, "end", id=b[1]["sid"])
        with self.assertRaises(Failure):
            self.send(b, "state")
        self.send(a, "logout")
        with self.assertRaises(Failure):
            self.send(a, "state")

    def test_revoke_all_sessions(self):
        a = self.signin()
        self.clock.return_value += 30
        b = self.signin()
        self.send(b, "others")
        with self.assertRaises(Failure):
            self.send(a, "state")
        self.clock.return_value += 30
        c = self.signin()
        self.send(self.signin("admin"), "revoke", member="alice")
        for user in [b, c]:
            with self.assertRaises(Failure):
                self.send(user, "check")
        self.clock.return_value += 30
        with self.assertRaises(Failure):
            self.signin()

    def test_idle_checks_do_not_renew(self):
        a = self.signin()
        self.clock.return_value += IDLE - 1
        self.send(a, "check")
        self.clock.return_value += 1
        with self.assertRaises(Failure):
            self.send(a, "check")

    def test_absolute_limit(self):
        a = self.signin()
        for _ in range(LIFETIME // 60 - 1):
            self.clock.return_value += 60
            self.send(a, "state")
        self.clock.return_value += 60
        with self.assertRaises(Failure):
            self.send(a, "state")

    def test_workspace_has_no_vault_or_seed(self):
        with transaction(self.db) as db:
            self.assertFalse(
                db.execute("SELECT 1 FROM sqlite_master WHERE name='items'").fetchone()
            )
            self.assertNotIn(
                "seed", [v[1] for v in db.execute("PRAGMA table_info(login)")]
            )
        self.assertFalse((self.folder / "authenticators").exists())
        self.assertNotIn((self.seeds / "alice").read_bytes(), self.db.read_bytes())

    def test_missing_custodian_fails_closed(self):
        self.channel.side_effect = ConnectionRefusedError()
        with self.assertRaises(Failure):
            self.signin()

    def test_expired_or_replayed_code(self):
        code = self.credentials("alice")["code"]
        self.assertTrue(self.factor.verify("alice", code)["ok"])
        self.assertFalse(self.factor.verify("alice", code)["ok"])
        self.assertFalse(self.factor.verify("unknown", code)["ok"])

    def test_removed_personal_endpoints(self):
        a = self.signin()
        for action in (
            "unlock",
            "lock",
            "reveal",
            "save",
            "sync",
            "delete",
            "rotate",
            "favorite",
        ):
            with self.assertRaises(Failure):
                self.send(a, action, id="sample")
        self.send(a, "check")
        self.send(a, "logout")
        self.channel.reset_mock()
        with self.assertRaises(Failure):
            self.send(a, "unlock", grant="fake")
        self.channel.assert_not_called()

    def add_key(self):
        from lab.security_keys import digest

        code = secrets.token_urlsafe(24)
        with transaction(self.db) as db:
            db.execute(
                "INSERT INTO security_keys VALUES(?,?,?,?,?)",
                ("alice", "test", b"fixture", 0, 1),
            )
            db.execute(
                "INSERT INTO recovery_codes(name,verifier) VALUES(?,?)",
                ("alice", digest(code)),
            )
        return code

    def test_key_disables_totp_even_with_valid_code(self):
        self.add_key()
        with self.assertRaises(Failure):
            self.signin()
        self.channel.assert_not_called()

    def test_recovery_requires_both_password_and_code(self):
        from lab.sessions import check_password

        code = self.add_key()
        values = self.credentials("alice")
        with transaction(self.db) as db:
            for body in (
                values,
                dict(values, password="", code=code),
                dict(values, name="bob", code=code),
            ):
                with self.assertRaises(Failure):
                    check_password(db, body, self.clock.return_value, "recover")
            self.assertEqual(
                check_password(
                    db, dict(values, code=code), self.clock.return_value, "recover"
                ),
                "alice",
            )

    def test_revocation_excludes_recovery(self):
        from lab.sessions import check_password

        code = self.add_key()
        self.send(self.signin("admin"), "revoke", member="alice")
        with transaction(self.db) as db:
            for purpose in ("recover", "reset", "signin"):
                with self.assertRaises(Failure):
                    check_password(
                        db,
                        dict(self.credentials("alice"), code=code),
                        self.clock.return_value,
                        purpose,
                    )

    def test_key_begin_requires_origin(self):
        with self.assertRaises(Failure):
            request(self.db, "", "key-begin", self.credentials("alice"))

    def test_retained_key_required(self):
        from lab.security_keys import allowed

        keys = [("a", b"fixture", 1), ("b", b"second", 2)]
        self.assertEqual(allowed(keys, "remove", "a"), keys[1:])
        for subset, target in [(keys[:1], "a"), (keys, "foreign"), (keys, None)]:
            with self.assertRaises(Failure):
                allowed(subset, "remove", target)

    def test_key_limit(self):
        from lab.security_keys import LIMIT, allowed

        with self.assertRaises(Failure):
            allowed([("test", b"fixture", 0)] * LIMIT, "add", None)

    def test_inventory_excludes_credential_and_other_owners(self):
        from lab.security_keys import inventory

        self.add_key()
        with transaction(self.db) as db:
            self.assertEqual(inventory(db, "alice"), [{"id": "test", "created": 1}])
            self.assertEqual(inventory(db, "bob"), [])

    def test_password_checks_do_not_clear_recovery_throttle(self):
        from lab.sessions import check_password

        code = self.add_key()
        body = self.credentials("alice")
        now = self.clock.return_value
        with transaction(self.db) as db:
            for _ in range(5):
                check_password(db, body, now, "signin")
                with self.assertRaises(Failure):
                    check_password(db, body, now, "recover")
            with self.assertRaises(Failure):
                check_password(db, dict(body, code=code), now, "recover")
            self.assertEqual(
                check_password(db, dict(body, code=code), now + 61, "recover"), "alice"
            )
