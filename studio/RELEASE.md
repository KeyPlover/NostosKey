# NostosKey Studio 0.5.0-alpha.1

For isolated testing with invented credentials only. Independent review is outstanding.

## Recover after losing a phone

- During authenticator setup, choose **Include my private authenticator key and QR** before printing the Emergency Kit. The option starts off. A later reprint cannot recover that seed.
- For an existing account, open **Sessions → Replace authenticator** while you still have your original authenticator. Confirm your password and a fresh code. Save the new backup, then verify the new authenticator. Success signs out every session. Keep the old entry until confirmation.
- The workspace QR opens the sign-in page. The optional second QR restores the authenticator. Keep the backup offline and separate from passwords. Anyone with the second QR can generate your codes.

## Protect a new vault

Choose **Protect this vault with a Secret Key** during vault creation. Save the separate vault card before continuing. On a new device, sign in to the workspace and choose **Secret Key / device setup**. Paste the scanned text from a trusted offline reader or enter the email and key manually. The master password is still required.

Existing vaults retain their original login. This release cannot add a Secret Key to an existing vault. Losing the key can permanently prevent access. The card does not contain vault data or replace server backups.

## Also included

- Browser-local previews and encrypted import of supported 1Password, Bitwarden and KeePass exports. Review skipped records. Native 1PUX and KDBX archives are unsupported.
- Grouped authenticator codes, keyboard retry, passkey guidance and separate print layouts for the workspace and personal vault.
- Password generation, vault filters, multi-site editing and workspace revision review improvements.

## Upgrade notes

Preserve the complete installation and both hostnames. Take a verified backup before upgrading. Update the workspace, factor and mounted vault assets together. Verify the served files match the release, including the new QR script. Restarting the workspace ends active sessions. A replacement adds a pending-change table to the workspace database. If you restore an older backup, reconcile all factor and session changes before allowing access.

See [the Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.1/studio/README.md) for the recovery rehearsal and stock-client compatibility.
