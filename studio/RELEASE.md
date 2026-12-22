# NostosKey Studio 0.5.0-alpha.2

For isolated testing with invented credentials only. Independent review is outstanding.

## Add more to a personal vault item

Choose **New item → Login → Add more**, or edit an existing item. Use the arrow keys to browse options and Escape to close the menu without leaving the draft.

- Group fields with a section heading. Add text, URLs, email addresses, addresses, dates, phone numbers and hidden fields. **Sign in with** records a provider or account as a label. It does not initiate a sign-in.
- Generate a masked security answer or extra password in the browser. Review the value before saving. Changing a saved value here does not update the external service.
- Enter a site's Base32 setup key under **One-Time Password**. Show or copy a current six-digit code from the saved item. Only SHA-1 with a 30-second period is supported. Storing both factors together means an unlocked vault exposes both. Keep your workspace authenticator separate.
- **Attach a File** accepts small UTF-8 text files up to 8 KiB. Reveal or copy the text after saving. Binary files, file downloads and native attachment sync are unsupported.

These additions use encrypted custom fields. Stock clients display typed labels with an `[NK1/…]` prefix and may display the underlying setup key or JSON-encoded text when a hidden value is revealed. Keep those values private. Custom field names and values are not a substitute for a backup.

## Upgrade from alpha.1

Back up and verify the whole installation first. Preserve both hostnames, the state directory and existing vaults. Update the complete web assets together, including `web/items/fields.js`, and refresh the browser. This release adds no database migration. The vault iframe retains its existing sandbox restrictions.

See [the Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.2/studio/README.md) for setup and recovery.
