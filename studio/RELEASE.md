# NostosKey Studio 0.5.0-alpha.3

For isolated testing with invented credentials only. Independent review is outstanding.

## Vault Health

Unlock your personal vault and choose **Vault Health** below Favorites. Select **Show items** on a card to review the matching records. Change a password at the service before updating its saved login. Hiding a check lasts until lock and does not change the score. **Copy score** copies only the score and scale.

- The score out of 1,000 is the fraction of saved primary login, email and Wi-Fi passwords that are unique, at least 16 characters long and pass basic pattern checks. Missing passwords, custom fields and trash are excluded. With no passwords, the score is unrated.
- Strength is a local estimate based on length and basic predictable patterns. A long reused password can still be flagged for reuse. This release has no breach feed or compromised-password database.
- Expiration alerts include overdue dates and the next 30 calendar days. Use **Add more → Date** and name the field **Expiry**. Other recognized names are Expires, Expiration, Expiry date, Expiration date and Valid until.
- HTTP alerts highlight saved addresses that start with http://. The scanner contacts no websites and does not send passwords, hashes or hostnames anywhere.
- Passkey and two-factor suggestions use a small offline list of exact service hosts. They cannot confirm account eligibility or settings on another device. A saved passkey suppresses both suggestions, and a stored authenticator key suppresses the two-factor suggestion. Keep your workspace authenticator separate.

The initial provider list draws on the account guidance from [GitHub](https://docs.github.com/en/authentication/authenticating-with-a-passkey/about-passkeys), [Google](https://support.google.com/accounts/answer/13548313?hl=en), [Microsoft](https://support.microsoft.com/en-us/accounts-billing/security/create-save-passkey), [Apple](https://support.apple.com/guide/icloud/sign-in-and-use-icloudcom-mm281e3e7d/icloud) and [Dropbox](https://help.dropbox.com/account-access/passkey-log-in).

## Upgrade from alpha.2

Verify a complete backup before upgrading. Keep both hostnames, the state directory and existing vaults. Update the full web assets together, including web/items/health.js, and verify the vault container serves the new files. No database migration or new network permissions are required.

See the [Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.3/studio/README.md) for setup and recovery.
