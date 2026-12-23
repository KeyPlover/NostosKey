# NostosKey Studio 0.5.0-alpha.8

## Native V2 editing and Vault Health

In Chromium, choose **Personal vault → Open V2 vault** to edit supported PBKDF2 personal logins and secure notes. Vault Health checks those items locally in the vault frame. Use **Create V2 vault** for registration and **Vaultwarden web** for advanced items, including attached files and passkeys. Existing V1 accounts still use **Open vault**.

## Optional V1 copy

Verify a backup first. Open a separate empty V2 account, choose **Copy from V1**, supply the V1 credentials and optional Secret Key, then review counts before confirming. The source remains in V1. Only eligible personal logins and secure notes outside folders are copied. The destination receives new item IDs, keys and dates. The V1 Secret Key stays with the source.

Keep both accounts idle on other devices. The copy verifies saved content after sync. Interruption can leave partial copies. Inspect both vaults and retain the original. No automatic conversion, retries or deletions occur.

## Upgrade

Synthetic data only. Independent review is pending. Before building, run `python3 lab/prepare_sdk.py` and include the generated SDK assets in the read-only vault mount. Verify with `python3 lab/prepare_sdk.py --verify`. See the [Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.8/studio/README.md#v2-vaults).
