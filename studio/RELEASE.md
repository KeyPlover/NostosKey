# NostosKey Studio 0.5.0-alpha.6

For isolated testing with invented credentials only.

## Vaultwarden security update

The lab and Studio now pin [Vaultwarden 1.38.0](https://github.com/dani-garcia/vaultwarden/releases/tag/1.38.0) by digest. This includes upstream fixes for admin role changes and account recovery enrollment. The native client sends the required version header on login.

## Account compatibility

NostosKey still creates and opens V1 PBKDF2 vaults. It rejects V2 key metadata. Stock Vaultwarden registration can create V2 accounts that this editor cannot open. No automatic account conversion is performed. Keep using the NostosKey registration flow for this lab.

The importer now recognizes the stock web client’s disabled HTTP authentication flag. Entries requiring HTTP authentication remain unsupported. A daily GitHub Actions check compares the latest stable Vaultwarden image with both application pins.

## Upgrade from alpha.5

Verify an encrypted backup and isolated restore before switching images. Update the server and client together. Keep the existing origins and state directories. Check account and item integrity after startup. For rollback use the matching pre-upgrade database and images. Do not run an older server on an upgraded database.

Alpha.5 offline breach checks and draft OTP copying remain available. See the [Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.6/studio/README.md).
