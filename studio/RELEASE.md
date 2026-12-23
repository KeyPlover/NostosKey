# NostosKey Studio 0.5.0-alpha.7

## V2 personal vaults

Choose **Personal vault → Create V2 vault** or **Open V2 vault** in Chromium. The pinned Vaultwarden 1.38.0 web client runs in a separate, credentialless frame. It handles V2 registration, keys, signed account state, unlocking, item encryption and sync. During first setup, finish registration or sign in before choosing **Continue to kit**. Use **Close vault** to end the view.

## Compatibility

This release adds a second editor. It does not convert V1 accounts or implement V2 in the custom editor. Keep using **Open vault** for NostosKey V1 accounts, including accounts with a Secret Key. The custom Vault Health, offline list and OTP draft tools remain V1 features. Workspace recovery cannot decrypt either vault. V2 requires a browser with credentialless frame support. The workspace kit cannot replace the master password.

## Upgrade

Use synthetic data only. Verify a complete encrypted backup and isolated restore. Update the application, static assets and Studio edge configuration together. Recreate the edge to load its new authenticated route. Keep the existing origins, state and pinned Vaultwarden server. No database or key migration is requested. See the [Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.7/studio/README.md).
