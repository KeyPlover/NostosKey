# NostosKey Studio 0.5.0-alpha.4

For isolated testing with invented credentials only. Independent review is outstanding.

## Live codes and item details

- Open a saved login with a NostosKey **One-Time Password** field. Its six digits appear in two groups alongside a countdown ring and seconds remaining. The code renews automatically every 30 seconds. The final five seconds use an amber indicator.
- Use the eye to hide the code or the copy button to copy six digits without separators. The code is visible to anyone who can see your active screen. It hides when the vault loses focus, a dialog opens or the vault locks. The setup key stays out of the item detail markup.
- Use **Edit → Add more → One-Time Password** with a synthetic Base32 key for a six-digit SHA-1 authenticator. Keep workspace MFA separate. This change covers existing NostosKey code fields. It adds no new import formats or authentication methods.
- Login initials, the Vault Health strength estimate and a saved passkey indicator help distinguish entries. **Last updated** shows the weekday, full date, local time with seconds and time zone. The timestamp comes from the item revision.
- Vault Health remains available below Favorites.

## Upgrade from alpha.3

Verify a complete backup before upgrading. Keep both hostnames, the state directory and existing vaults. Update and verify the complete web assets together. This release adds no database migration or network permissions.

See the [Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.4/studio/README.md) for setup and recovery.
