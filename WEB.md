# NostosKey web lab

Every run starts with an empty stock Vaultwarden and separate synthetic workspace accounts. Only invented data belongs here. The workspace cannot decrypt the personal vault, recover its master password or access OpenBao.

## Preview the interface

Run `python3 -m lab.preview` in the checkout. Open [the preview](http://127.0.0.1:18765/) on the same machine. To choose another port, pass the number as an argument. Stop with Ctrl+C. The loopback server serves six fixed assets and accepts no data. It has no account connection or machine credentials. Use invented data even in the preview.

Try the slash shortcut to search, filter by tag, star a login, edit a note or generate a new password. On narrow screens, tap a row to enter its detail view. Refresh items reads the current tab's records. Reloading the page or locking the preview discards edits. The preview uses a temporary AES-GCM key in the tab and starts unlocked. The full lab below tests the Vaultwarden protocol.

## Check the welcome and passkey screens

With Playwright and its browsers installed, run `node tests/studio_welcome.cjs` for Chromium and `node tests/studio_welcome.cjs --firefox` for Firefox. The tests intercept requests, simulate a failed preference save and check keyboard retry at 320, 360 and 1440 pixels. They stop before passkey enrollment.

## Prepare the lab

Use Linux AMD64 with Python 3.12 or 3.13, local Docker Engine on a Unix socket, OpenSSL, a Chromium build supporting credentialless frames and WebAuthn JSON methods on PATH as `chromium`, iproute2 and util-linux with unprivileged user and network namespaces enabled. Prepare dependencies while connected, then run the lab in a private desktop terminal.

```sh
./kplo pull --web
python3 -m venv .venv
. .venv/bin/activate
python -m pip install --only-binary=:all: fido2==2.3.0
./kplo ui
```

With uv, use `uv venv .venv` and `uv pip install fido2==2.3.0` before activation instead. The automated drill uses the hash-pinned browser image and needs no host Python packages or physical key.

## Sign in and open the vault

1. Type `alice` at the launcher prompt to show the initial workspace password. In another private terminal, run `./kplo factor RUN_NAME alice` with the printed run name. Sign in with the username, password and six-digit code. Each 30-second step is accepted once.
2. Choose **Personal vault → Create personal vault**. Register a synthetic account such as `trial@example.com` in the NostosKey form using a distinct invented master password. Your vault opens after registration. Choose **Close setup** to return to the workspace.
3. Choose **Open vault** and unlock the NostosKey item editor with the vault email and master password. Choose **New item → Login**, add an invented login and save it. Edit, generate, reveal, copy, favorite, filter by tag or move a login to trash. Refresh before editing across profiles. The editor supports personal logins and secure notes with one tag. Wi-Fi, email, membership and software license templates use login records with an encrypted template field. Enter a domain in the chooser to prefill a website without contacting it. Shared items, archived items, protected re-prompts, other record types and trash management are outside this editor.
4. Use **Lock vault** in the profile area to return to unlock. The editor locks after four idle minutes and masks revealed passwords after twelve seconds or when hidden. The system clipboard is outside the tab. **Close vault** and workspace navigation remove the isolated frame and reload the workspace. Closing the frame does not revoke independent Vaultwarden sessions. Vault activity cannot extend the separate workspace timer. Save edits before leaving.
5. Type `new` to open a separate temporary profile. Type `quit` to remove the lab. Closing a window alone leaves it running. Images and build cache remain. The full lab publishes no host port.

Workspace sessions expire after five idle minutes or 30 minutes total. Background checks never renew the idle timer. Account access lasts one hour. Revocation applies on the next request and the page checks every ten seconds and on return to the foreground.

## Security keys and workspace recovery

For a manual trial use a dedicated test FIDO2 roaming key with user verification. The browser may prompt for its PIN or biometric. Never use a production credential. The automated test uses Chromium virtual CTAP2 USB devices.

1. In **Sessions → Add security key**, confirm your workspace password. Register the key and verify it again. The second prompt proves the new key works. Save the single-use recovery code offline, apart from your password and keys. The display clears after two minutes.
2. Choose **Security key** at sign-in. Use your workspace password and a registered key. TOTP no longer works for this account. **Sessions** marks the key used by this browser.
3. Choose **Add spare key**. Confirm your password and use a registered key. Swap to the spare when prompted, then register it and complete the verification prompt. Repeat up to five total keys. Store spares separately.
4. To retire a lost key, sign in with a spare. Select **Remove** next to the lost key and verify with a key you are keeping. The last key cannot be removed. Use **Replace recovery code** if the old code might be compromised.
5. If all keys are lost, choose **Replace a lost security key** at sign-in. Enter the password and recovery code. A successful registration and fresh assertion retire **all** old keys. Canceling before verification keeps the old credentials and code usable.
6. If the password is lost, choose **Reset a forgotten password**. Supply the recovery code, choose a new synthetic password of at least 16 characters and verify with a registered key. The launcher only shows the original password, which no longer works.

Every successful key change, code replacement or recovery ends all workspace sessions, clears pending challenges and rotates the recovery code. Save the new code and sign in again. Losing both factors, or losing one without a spare or recovery code, requires restarting the disposable lab. There is no administrator override. Recovery never unlocks Vaultwarden.

### Physical validation still pending

The automated test substitutes virtual USB devices. A future hardware trial needs two dedicated test keys with user verification. Follow steps 1–4 in the isolated desktop lab, unplug the first key, sign in with the spare and retire the first. Verify the removed key cannot sign in and the retained one still works. Cancel a replacement before the second prompt, then confirm the current key still signs in. Record only pass or fail, device model and browser version. Keep PINs, codes, device identifiers and credential material out of reports.

## Try collaborative review

- As **alice**, edit the development preview under Projects and submit the revision.
- Open a new profile as **casey**. Inspect the resolved message and mark the revision reviewed. Choose Approve to review the changes. When an earlier preview is available, expand Unchanged preview fields to see the rest of the configuration. Press Escape to cancel or confirm to record your vote.
- As **admin**, open **Projects** and choose **Require 2 approvals**. Check the revision, existing vote count and number of independent reviewers. Press Escape to cancel or confirm to clear the current reviews and votes. If someone voted in another browser, refresh and check the new totals before retrying.
- Revoke Casey in **Team** and return to **Projects**. Revocation ends Casey's sessions and invalidates their vote. With two approvals required, the page warns when only one reviewer remains. The count reflects membership at the last refresh. In a fresh installation, an owner can invite another reviewer from **Team**.
- As **audit**, open **Team** and select **Activity** for Casey. The **Involving** filter includes actions Casey performed, Casey’s enrollment and the revocation of Casey’s access. It uses the current workspace snapshot. Refresh to see later events. A matching role name or key identifier alone does not count as member activity.
- With both policy and member access, open **Projects → Independent reviewers at last refresh** to check who has reviewed the current revision or recorded a vote. Refresh after membership changes. The list excludes the author, expired members and revoked accounts. It cannot grant approval.
- In **Audit log**, choose **Event order → Oldest first** to follow a revision from submission through decisions. This reverses the displayed event sequence, including events in the same second. Refresh and **Clear filters** keep the order. Reopening the audit log from another section starts with the newest events.
- In **Audit log**, clear filters. Choose **revoke** under Action, **Admin** under Actor and **casey** under Subject. The actor performed the action. The subject identifies its target when recorded. **No subject** finds events without a recorded target. Clear the filters to see all authorized events again.

The [team rules](CONFIGURATION.md#synthetic-accounts-and-teams) are shared with the CLI. This lab creates a fresh dev workspace. Use the [service drills](README.md#try-it) for machine credentials and disaster recovery.

## Verification

Run `python3 -m unittest discover -s tests` and, after image preparation, `./tests/web.sh`. The drill creates a stock login, unlocks and edits it in the custom client, adds and trashes a second login, and reopens the edited note in a fresh stock client. It checks request bodies and a disposable backup for synthetic plaintext markers and inspects protected fields. The preview is exercised at desktop and mobile widths. It checks frame isolation and teardown, WebAuthn origin, expiry, replay, spare sign-in, retained-key removal, interrupted replacement, recovery rotation, password reset, session invalidation, TOTP custody and collaborative review.

Read the [security limitations](SECURITY.md#browser-lab) before extending this prototype. Workspace recovery is independent of [service disaster recovery](RECOVERY.md).
