# NostosKey

NostosKey continues the [KeyPlover project](https://github.com/KeyPlover/KeyPlover) with its original history. Existing lab command names and encrypted field identifiers are preserved for compatibility. [Studio setup](studio/README.md) uses a separate installation and storage.

[![Synthetic lab](https://github.com/KeyPlover/NostosKey/actions/workflows/lab.yml/badge.svg)](https://github.com/KeyPlover/NostosKey/actions/workflows/lab.yml)

**Experimental · synthetic credentials only.** NostosKey runs stock Vaultwarden and OpenBao side by side. A workload receives one configuration while the personal vault stays locked. The lab tests changes, revocation and recovery by removing the entire source stack, then restoring both services in fresh containers.

## Explore the interface

![KeyPlover custom login editor with synthetic preview items](docs/vault.png)

For a visual trial, run `python3 -m lab.preview` and open [the loopback preview](http://127.0.0.1:18765/). It uses the same item interface with eight disposable sample logins and no backend. Reloading resets everything.

Follow the [web walkthrough](WEB.md) to start the isolated desktop lab. A sandboxed NostosKey item editor encrypts personal logins in Chromium and syncs them to stock Vaultwarden. Workspace users can enroll up to five WebAuthn security keys and recover a lost key or forgotten password with an offline code and their remaining factor. The interface has no machine-secret backend.

## Try it

Use Linux AMD64 with Python 3.10+ and local Docker Engine on a Unix socket. The host needs no additional Python packages.

```sh
git clone https://github.com/KeyPlover/NostosKey.git
cd NostosKey
./kplo validate
./kplo plan --environment staging
./kplo pull --web
./kplo demo --web --environment staging
```

- **Validate and plan** check a [synthetic project](examples/project.json) offline. Compare your proposed configuration with an observed fixture, review field-level drift and conflicts, and preview rollback. See the [developer walkthrough](CONFIGURATION.md).
- **Pull** downloads pinned images and builds the optional Chromium test image with hash-checked dependencies. This is the only step of the lab requiring external network access.
- **Demo** runs offline with no published ports. Choose `dev` (default) or `staging`. With `--web`, a headless browser creates a disposable account, saves a synthetic item and locks the vault. A fresh browser logs into the restored database, verifies the item contents and locks again before machine access resumes. Omit `--web` from both pull and demo for a lighter endpoint-only Vaultwarden check.

A successful run reports the elapsed time for the recovery phase and exits with code zero. Allow space in the local temporary directory and /dev/shm for the disposable recovery set. No backup, key or live service is retained. Images and build cache remain available for reuse.

### Review activity for a day

In **Audit log**, select **Date (UTC)** to see events for a single day. Times include seconds and use UTC so reviewers in different time zones can compare the same events. Combine the date with a revision, actor or outcome. **Clear filters** returns to the full event list available to your account.

## Additional drills

- [Two virtual hosts](RECOVERY.md#two-host-drill-with-disposable-virtual-machines) run the full web recovery test across two independent Linux boots on a single KVM host. The source VM exits before the target starts.
- [Collaborative review](CONFIGURATION.md#editing-and-reviewing-a-shared-draft) uses generated identities and five teams to separate editing, approval, execution, administration and audit. Run `python3 tests/review_demo.py --staging-web` after the pull step to test two approvals and revocation.

## What the checks prove

1. **Separate authority.** A privileged container initializes OpenBao 2.7.4. A separate broker receives a one-use [AppRole](https://openbao.org/docs/auth/approle/) grant through stdin. Its token lasts at most 60 seconds. Reads of adjacent configurations, history, role information, policy and snapshots fail. A fixed process under UID 65534 checks two exact values and cannot access the broker's token file.
2. **Safe publication.** A restricted KV v2 journal stages revisions using compare-and-set. A single KV v1 record publishes the complete current configuration. The lab pauses between stage and publish, tests a stale writer and retries a completed operation. Rolling back a message preserves the new credential. See [the original history finding](https://github.com/KeyPlover/research/blob/main/docs/research/trial.md).
3. **Recovery before readmission.** The lab exports an encrypted Raft snapshot, post-snapshot replay ledger, audit sample and Vaultwarden SQLite backup. All source containers and their controller process exit. The new stack uses separate temporary recovery material on the same host. The administrator checks the recovered data, replays the revocation and replacement, and invalidates old AppRole credentials before starting another broker. A checkpoint links the source and recovery audit samples.
4. **Failure behavior.** Revocation and sealing prevent new launches. Vaultwarden 1.38.0 remains available after OpenBao is sealed. Previously delivered plaintext cannot be recalled.

See the [recovery walkthrough](RECOVERY.md), [trust boundaries](SECURITY.md) and [roadmap](ROADMAP.md). This is a disposable single-writer exercise. Use invented text only. Credentials are generated internally. The launcher offers no external service target or arbitrary command execution.

## V2 personal vaults

In alpha.10, **Open V2 vault** opens the NostosKey editor and local Vault Health for supported personal logins and secure notes. Chromium with credentialless frames is required. Registration still uses the bundled client. See [V2 setup and copy limits](studio/README.md#v2-vaults) before testing. Alpha.7 uses the bundled client for all V2 access.

## AI assistants

Use the optional [local MCP tools](agents/README.md) with Codex, Claude Code or Gemini CLI to review migration counts, check rehearsal results and compare synthetic project plans and run a separately authorized one-shot development probe. Vault access is excluded.

## Contribute

Read [contributing](CONTRIBUTING.md) and the [research](https://github.com/KeyPlover/research). Original KeyPlover code is licensed under [AGPL-3.0-only](LICENSE). Upstream images are fetched independently and retain their own licenses. KeyPlover is unaffiliated with Bitwarden, Vaultwarden and OpenBao.

### Rehearse a migration with invented logins

Unlock the personal vault and choose **Try a sample import** in an empty vault or **Import items** from the sidebar. Under **Try a sample**, select **1Password CSV**, **1Password data**, **Bitwarden JSON**, **Bitwarden CSV**, **KeePass CSV** or **KeePassXC CSV**. The KeePassXC sample includes two groups and a multiline note. The **1Password data** example includes a login with two websites and two tags, a skipped archived record, a text-only secure note and a standalone password. After importing all three active items, try searching **Last import** for file record 3 to find the note. The browser creates an invented export in memory. Previewing a sample writes nothing. Confirming import saves the selected demo entries in your vault. Open **Last import** to review the latest batch of confirmed saves. Choose **Logins without usernames** or **Logins without websites** before and after transfer to review missing fields. Both filters exclude secure notes. Standalone passwords may intentionally lack these fields. Use **Multiple websites**, **Multiple tags**, **Text fields** and **Hidden fields** in both **Choose items** and **Last import** to compare complex items before and after transfer. Each filter counts items, even if a single login has several matching fields. The review menu counts short, reused and missing passwords and items with HTTP websites. Counts cover the whole active batch, so they can overlap. **Last import** starts in file order, with gaps for skipped and unselected records. Switch to title or update order without changing how the rest of the vault is sorted. Select an exact tag or folder, including secondary tags, or choose **Untagged**. Combine it with **Favorites**, another review filter or a record range. Counts reflect the active batch before filtering and update after editing. Reuse compares against the entire active vault while showing only imported items. Choose **File record or range** in **Last import** to trace items back to their preview numbers, including gaps for skipped rows. This temporary filter uses item IDs and record numbers in memory. Locking clears the filter and leaves saved items intact. Repeat the sample to check duplicate detection. Each run generates new passwords. A repeated sample can report password differences while leaving saved items intact.

Compare the preview with the original synthetic vault as well as the file. [1Password CSV](https://support.1password.com/export/) leaves out custom fields, security questions and linked items. [Bitwarden exports](https://bitwarden.com/help/export-your-data/) leave out trash and Sends. Its CSV also omits cards, identities, passkeys and SSH keys. These omissions cannot appear in the skipped count.

Before choosing a file, expand **Which file can I use?** and select a format to see its limits. **Try this sample** loads invented data for that format. It leaves the file picker empty. **Clear preview** returns to the format guide.

For a read-only rehearsal, choose **Disable saving for this preview**. You can compare records against the unlocked vault, adjust your selection and review the list. Saving stays off across samples, file changes and **Clear preview**. Close the dialog and reopen **Import items** to start a new import with saving enabled.

Choose **Clear preview** to discard the current import selection, filters and file choice without closing the dialog. This leaves saved items and the original file alone. Remove any plaintext test export from disk separately.

Use commas as CSV separators. If your exporter uses tabs or semicolons, choose comma-separated output in the source application. Replacing separators throughout the file could change passwords and notes.

For a synthetic file, choose a UTF-8 CSV with one original header row, plain Bitwarden personal JSON or standalone 1Password `export.data` (up to 500 records, 500 folders and 2 MiB). Review the counts and expand **Choose items** to select records by title. All supported, unmatched items are selected initially. Check the count of logins without an exported password. Some services use passwordless sign-in, and exports can omit information. Filter by title, logins with or without passwords, or secure notes. If ready items span multiple tags or folders, narrow the list to a source group or untagged items. Filtering leaves the selection unchanged. **Select matches** and **Deselect matches** change just the visible rows. Use them to combine several folders or exclude a category. **Select only matches** deselects every hidden row. Expand **What will transfer?** to see counts of selected logins, secure notes, websites, tagged items, favorites and custom fields. Compare these with the source vault. The preview cannot detect content omitted by the exporter. Expand **Review skipped records** for the reason each omitted record was skipped. Test with invented records only. Plain exports expose passwords to anyone who can read the file. Keep them out of shared or synchronized folders and remove them after testing.

- 1Password CSV supports Title, Url, Username, Password, Notes, Tags and Favorite. The Tags cell is one literal tag by default. If your synthetic file uses commas between separate tags, check **Split 1Password CSV tags at commas**. This applies to every row in the file, trims spaces around each separated tag and clears the selection. Check the resulting tags and select the intended items again. Rows with empty, repeated or oversized tags in a list are skipped.
- [1Password export.data](https://support.1password.com/1pux-format/) supports one account with one Private vault. Active logins with basic designated form fields, standalone Password items and text-only secure notes are eligible. A Password item becomes a login with a blank username. Designated numeric and URL usernames stay exactly as written, including leading zeros. Empty unassigned text controls are ignored. Conflicting fields or extra populated inputs cause a skip. Notes with sections or other extra content are skipped. Multiple websites and tags, notes and favorites transfer. Labeled websites cause a skip by default. Choose **Keep website labels as hidden fields** to preserve single-line labels as hidden values such as **Imported website 2 label**. These refer to the initial website order and remain fixed after edits. They count toward the custom field limit. Review the selection again and confirm before importing. Single-line text and concealed section fields become text and hidden custom fields. Named sections prefix labels, for example `Travel · Reference`. The limit is 32 fields with 80 characters per combined label and 500 per value. Unsupported field types, attachments or passkeys cause the entire record to be skipped. Logins with password history are skipped by default. Vault metadata, timestamps and IDs are omitted. Test with simulated JSON only. The importer does not open 1PUX archives. If it recognizes a 1PUX, KDB, KDBX or encrypted Bitwarden JSON file, it clears the file selection and offers a local sample for that source. Previewing a sample never imports the rejected file.
- Bitwarden CSV supports secure notes and login rows with one website and a folder mapped to a tag.
- Bitwarden personal JSON supports secure notes and logins with up to 32 website addresses and their matching rules. The importer skips shared, restricted or deleted records, unsupported custom fields, passkeys and one-time codes. Logins with password history are skipped by default. Each item can include up to 32 single-line text and hidden fields. It maps folders to tags and creates new item IDs.
- KeePass CSV supports Account, Login Name, Password, Web Site and Comments. When a fully quoted classic export contains backslashes, select **KeePass classic** for the original KeePass escape rules or **Standard CSV** for literal backslashes. Select the records after choosing a format. Changing the format clears the selection. Check the backslash interpretation on the confirmation screen before saving. Title, User Name, Password, URL and Notes are also recognized.
- KeePassXC CSV maps Group to a tag and reads Title, Username, Password, URL and Notes. Source icons and timestamps are omitted. Rows containing TOTP secrets are skipped.

The **Bitwarden JSON** sample has a favorite login with two addresses and a separate note. Choose **Website rule · Exact** and **Website rule · Never** in turn. Both find the same login. For Bitwarden JSON, select **Website match rules** in **Choose items** to see logins with an explicit website preference. The preview lists rule names without printing the addresses. To isolate one rule, choose an option such as **Website rule · Never** in preview or **Last import**. Each filter counts a login once even if multiple addresses have the same rule. A login with multiple rules can appear in more than one filter. After saving, use the same filter in **Last import** to check each website against the source. Imported regular expressions stay inert.

**Save text fields as hidden** is optional when a preview contains custom text values. The selection counts under **What will transfer?** reflect the change. Review the number of fields before confirming. The source and existing items stay unchanged. This masks new custom values on display and leaves field names, usernames and notes visible. Both field types are encrypted when saved. Choose the option again after changing files or history settings. Repeating the original import can flag a difference in custom fields because their saved types changed.

For services on different paths, choose **Website** in **Choose items** or vault search. Enter part of an address such as `/team/`. All search words must occur across the item's addresses. This includes secondary addresses and treats saved patterns as plain text. Preview keeps the addresses out of the results list.

Use **Host and subdomains** in **Choose items** or vault search to find a group of related sites. Searching for `example.test` includes `mail.example.test` and excludes `otherexample.test`. Use **Exact hostname** in preview or **Hostname** in vault search for one host. Both modes check secondary addresses locally, ignore ports and paths, skip saved regular expressions and leave website match rules unchanged.

Use **Web origin** to distinguish services on one server. Enter a full address such as `https://demo.test:8443`. The scheme, hostname and port must match. Default ports are equivalent to an omitted port. This search ignores paths and skips patterns and addresses without an explicit HTTP or HTTPS scheme.

Select **Tag and subtags** under **Choose items** or in vault search. Enter `Work` to match both `Work` and `Work/Team`, including secondary tags, while excluding `Workshop`. Matching ignores case. Enter `Work/` for descendants of that path. The source paths remain ordinary tags. The exact tag dropdown still selects a single tag.

**Keep CSV sources separate.** A blank or repeated column name stops the preview. A row repeating the same header names also stops the preview, even if the columns are reordered. The importer ignores case and surrounding spaces when comparing column names. A header combining layouts such as 1Password Tags and KeePassXC Group is ambiguous. Choose separate original test exports. The error message omits column names and row values. For quoting errors and mismatched field counts, use the record number to locate the problem. Count from 1 after the header, skipping empty rows. A quoted note spanning multiple lines still counts as a single record. The preview stops before saving anything.

**Review password history omissions.** If you choose to import current passwords only, use **Choose items → Current password only** to isolate affected ready logins in Bitwarden JSON or 1Password `export.data`. This filter leaves the selection alone. Verify the count before saving. Previous passwords never transfer.

**Group imported logins.** Enter an optional tag such as `Trial/December` to find the batch again after locking. The confirmation shows how many selected logins will get the tag. Existing tags and folders stay first. Exact matches are never added twice. Secure notes keep their original tags because those help identify matching notes. The extra tag resets when you change files or parsing options. Up to 32 tags fit per login, each up to 40 characters. Reimporting the original file can show a tag difference. Matching logins still skip.

**Tell similar titles apart.** Under **Choose items**, turn on **Show usernames in this preview** to compare visible rows. Usernames start hidden and disappear when you collapse the list, leave the window, change files or open the selection review. This display choice never changes what gets saved.

**Review skipped records.** When several kinds of differences appear, use **Known differences by field** to find matches with changed notes, tags, favorites, websites or custom fields. Counts overlap when one record has several changes. Combine a field with a record range to narrow the list. Only unambiguous detail comparisons appear in these counts. Check password differences separately.

If matches occur in both the current vault and the export, **Match location** separates items already saved from repeats of an earlier file record. A login can match both locations through different website addresses. **Both locations** isolates those rows, which count toward each location. Filtering leaves your import selection unchanged.

**Review repeated addresses.** Choose **Repeated website addresses** before or after import to find identical addresses within one item. The preview flags different match settings. The importer keeps every address, including repeated ones. Check the rules before removing an address.

**Review HTTP websites by position.** In **Choose items** and the selection review, **Unencrypted HTTP** lists the website numbers beginning with HTTP. **HTTP pattern** lists regular expressions starting with the same prefix separately. Compare the numbered websites in your synthetic source. The preview keeps addresses hidden and never opens them.

**Check website search coverage.** In **Choose items** or **Last import**, select **Sites outside web origin search**. A login appears if any nonempty address is a regular expression or lacks a recognized HTTP or HTTPS origin. This includes bare hostnames and app links. Such addresses can be intentional. The filter leaves them unchanged. Use **Website** to search their text.

**Review notes.** Choose **Logins with notes** to find logins with attached text. **Multiline notes** includes both logins and secure notes with line breaks. These filters work in **Choose items** and **Last import**. The preview keeps note text out of the results. Try the KeePassXC sample to compare the two filters.

Use **Selected items** or **Unchecked items** in **Choose items** to audit the selection. Counts cover the full ready list. Combine the selection filter with a website, folder or item filter to narrow the results. Ticking a box moves that record out of the unchecked view. **Clear filters** shows the full list and keeps your choices.

After a fully verified save, open **Last import → Import summary**. It shows the original total, verified items, unchecked items, matches and unsupported records. Later edits and filters do not change these counts. Locking or starting another save clears the summary. Interrupted batches use the recovery view instead.

**Undo bulk selection** restores the checkboxes from before the last bulk action, including items outside the current filter. The undo lasts until you change an individual checkbox, choose a new file or leave the preview. It cannot undo a saved import.

Under **Choose items**, the filter menu counts all ready records, including unchecked ones. Use the selection total to see how many will transfer. Search by **Title**, **Username**, **Field name** or **Exact hostname**. Choose **Field name** with an empty search to find all items with custom fields. Enter words in any order to search their labels, including imported section names. Try `demo.test` with a built-in sample. Hostname search includes secondary addresses, skips regular expression rules and never contacts the website. Passwords, notes and custom field values stay out of search. Check the selection count before confirming.

**Bitwarden JSON or 1Password export.data with password history.** For a synthetic login with a current password and previous passwords, choose **Review current passwords only**. Changing this option clears the selection. Check the desired items again and confirm that previous passwords will be omitted. Other unsupported entries stay excluded. The next file starts with the default skip setting.

**Import a small batch.** When more than ten ready records are visible, **Select only first 10 shown** selects ten in file order and clears all other selections, including hidden rows. **Add 10 more from view** keeps your choices and adds the next ten visible unchecked records, or fewer if fewer remain. **Undo bulk selection** restores your previous choices. Review the file numbers before confirming. After verification, **Last import → Import summary** lists saved, unchecked, matching and unsupported file numbers until lock. To revisit unchecked rows, reopen the same unchanged file and use those numbers in **File record or range**. Choose **Select only matches** to exclude other rows. To specify different positions, choose **File record or range** and enter `1-10` or combine records and ranges with commas, for example `1, 5-8, 12`. Overlaps count once. An invalid range blocks saving until corrected or cleared. Numbers refer to the original records, excluding a CSV header. Skipped entries keep their numbers. Click **Select only matches** to exclude other entries before saving. Filtering alone preserves all selections.

**Try favorites first.** Choose the Bitwarden sample, open **Choose items**, check **Favorites only** and click **Select only matches**. Click **Clear filters** to verify that just the favorite login is checked. You can combine this filter with title, item type and folder. It appears when the ready list contains both favorites and other items.

In **Choose items**, filter for reused passwords, passwords under 16 characters or HTTP websites. The reuse filter includes every ready login and your active vault. Deselecting one entry leaves the others visible for review. **Also in vault** means the same password appears in the unlocked vault. **File only** means it repeats among ready entries alone. When several groups appear, choose one to review it separately. The numbers apply to this preview only. No passwords appear in the results.

Before saving, open **Check selected items**. The browser counts logins with a missing password, a password under 16 characters, a reused password or an HTTP website. Reuse includes matches with your active vault. Deselect a login to exclude it from the comparison. Filtering alone leaves your selection intact.

If several kinds of records were skipped, open **Review skipped records** and filter by **Password differences**, **Other differences**, **Unchanged matches** or **Unsupported**. With two or more skips, enter record numbers or ranges such as `2, 4–8` to narrow the results further. Clear the number field to see the entire group. When more than one problem appears, **Unsupported by reason** lets you isolate each one and see its count. The numbers refer to source records, excluding the CSV header. Check those records in the original vault. Changing this filter never adds a skipped record to the import.

**Similar logins** finds ready entries sharing an exact nonempty username and any literal website hostname with another ready login or an active vault account. Titles, passwords, paths and ports may differ. Subdomains stay separate and regular expression rules are excluded. This comparison does not visit the websites. The filter covers all ready records, even unchecked ones. Before saving, the browser checks just the selection against itself and the active vault. If there are still similar logins, it asks for confirmation. Saving creates separate entries. Deselect any unwanted copies. The check cannot establish that two records belong to the same account.

**Active vault match** means an item in your unlocked vault matches the identifying fields. For a single unambiguous match, **Close preview and open saved item** discards the current selection and opens the masked item without writing anything. Reopen the original export when ready to continue. **File record** points to an earlier entry in this export and shows whether you selected it. Click its record number to find the original without changing your selection. This clears filters if the entry was hidden. If that entry is unchecked, neither copy will be imported. A matching title and login can still have different passwords or notes. Compare both records before saving.

**Review selection before saving** opens a list of the records you selected, even for one item. Nothing is written until you choose **Import**. Choose a record to return to its checkbox, or press Escape to return without changing the selection.

**Confirm import** appears before saving 10 or more items or when a filter hides a selected entry. Review the total and the number hidden. Press Escape or choose **Back to selection** to keep your checkboxes and filters without saving. Confirmations also appear for similar logins, current-only passwords, tag splitting or masking text fields. Other small selections start saving when you choose **Import**.

**Lock vault** closes the vault during import and prevents further items from being sent. A save already in flight can still finish. Unlock again and use **Refresh items** in the toolbar or the phone navigation menu. Check the saved records before resuming.

**Check your last import** reopens the interruption report after you close it. The sidebar also offers **Review interrupted import**. Refreshing reads the vault without retrying any saves. The reminder clears after a successful refresh or when you lock the vault.

**Stop after current item** is available while there are still more selected records to write. The browser finishes the current write, checks the confirmed saves and lists the remaining file record numbers. After a verified stop, **Last import → Import summary** keeps unattempted numbers separate from unchecked ones until you lock or start another save. File positions count nonempty records after the CSV header, including skipped items. Multiline records count once. An interrupted write with an unknown outcome is listed separately. Check that record in the vault before retrying. If a read-back differs, check the listed records against the source. Saved items stay in your vault. To continue, review **Last import**, reopen the original export and check the selection again. The importer skips matches and does not remember earlier exclusions.

The file limits apply before item selection. Review skipped records for field limits. Titles support 100 characters, usernames 180, passwords 256, websites 500, notes 2,000 and tags or folder names 40. Oversized records are skipped without truncation. Larger exports are rejected as a whole. Try a smaller synthetic export from the source application. An unreadable file clears the previous selection and disables import. You can try another file or a built-in sample without closing the dialog.

Secure notes match by title, first tag and exact text. A multi-tag note with the same title, text and complete tag set also matches when the first tag changes. Tag order differences appear in the skipped record review. Login matches use title, username and either the first website or the same complete set of multiple websites. Review skipped records for password differences. When passwords match, the preview flags differences in notes, tags, favorites, website order or matching rules, and supported custom fields without showing their values. Matching entries are never overwritten. Native 1PUX, encrypted JSON and KDBX archives are unsupported. Exporters may omit data. The importer skips rows with unsupported populated fields such as OTP secrets, oversized values or a matching item. Check the original separately. A batch saves one entry at a time. After saving, the browser checks the supported fields against the entries it reads back and decrypts. A mismatch shows a count only. Keep the original vault and review **Last import** before trying again. If a write is interrupted, the final attempted entry might already be saved. **Refresh vault** reads the vault without retrying writes. Check **All items** for unconfirmed entries, then reopen the file to review matches. A failed refresh after all saves needs only a refresh. Locking clears the temporary counts. Keep your original vault intact.

The browser parses the file in memory and encrypts the login contents before saving to your own Vaultwarden server. The server still sees metadata such as item type and favorite status. This is self-hosted storage. It does not provide device-only offline storage. The disposable preview resets on reload.

### Edit existing items with line breaks

The editor keeps an existing multiline title, username or password unchanged when you edit other fields. If a tag or website contains a line break, the editor preserves that entire list. A message identifies each affected field. Ordinary multiline notes remain editable. This safeguard for existing vault entries does not expand the accepted import formats.

### Recover from an interrupted refresh

If an edit, favorite change, move to trash or restore succeeds but the next read fails, **Change saved** replaces the stale list. Use **Refresh vault** to read the current items without resending the change, or lock the vault. If an editor save was never confirmed, the draft stays open. Check the vault before retrying because a response may have been lost.

### Copy a field

The copy button beside a login field or note writes its value to the system clipboard and masks any revealed secrets. Entries without a saved password have no password copy or reveal controls. A blocked write shows an error. The vault never reads or automatically clears your clipboard. Clipboard history and sync can retain copies after you lock the vault, so use invented values only.

### Suggest a username

In a login editor, choose **Suggest** beside Username. The browser combines two short words from the bundled list with three digits. It sends no availability check to the website. Use **Undo username suggestion** to restore your original username after one or more suggestions. Typing in the field or closing the editor ends this undo opportunity. Password generation has a separate undo. Saving the item does not register or rename an account on the website.

For a simple email username such as `trial@example.test`, **Add random email tag** inserts a plus sign and eight random hexadecimal characters before the @ sign. Use only with a test mailbox that accepts plus tags. The original address remains apparent. NostosKey does not contact a mail provider, verify delivery or create a forwarding address. Existing tags are left alone.

### Generate a password for a site's rules

Expand **Password options** in the login, email or Wi-Fi editor. Type a length from 16 to 128 or move the slider. Enter only the ASCII punctuation the site accepts in **Allowed symbols**. Repeating a symbol does not increase its chance of selection. Turn off **Symbols** for a letters-and-digits policy. Both letter cases and every enabled group are required. Set **Minimum** beside **Numbers** or **Symbols** to require one, two or three characters from that group. The result can include more. Changing options leaves the password untouched until you choose **Generate**. Options reset when the editor closes.

Use **Exclude characters** only for site restrictions. Enter up to eight ASCII letters and two digits together, without spaces. Case matters. Use **Allowed symbols** for punctuation. These choices apply to character passwords in this editor and leave passphrases unchanged.

### Generate a passphrase

In the login editor, open **Password options**, select **Passphrase**, choose 6–12 words and a separator, then click **Generate**. Choose a period, hyphen, underscore, space or one custom ASCII punctuation mark. For sites requiring uppercase letters or numbers, you can capitalize the first letter of each word and append a single digit to one randomly chosen word. Both options start unchecked. The browser draws words locally. Changing the options leaves your draft intact. **Undo password generation** restores the original value before you edit it manually.

The bundled [EFF Long Wordlist](https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt) by the Electronic Frontier Foundation is distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). NostosKey removes the dice indices and reformats whitespace, preserving all 7,776 words in their original order. See [EFF’s guide](https://www.eff.org/dice).

**Restore generator defaults** resets both modes, clears exclusions and returns to 24 characters. It leaves the draft password and its Undo action intact. Enter in a generator input keeps the editor open.

### Undo a generated password

Use **Undo password generation** to restore the value from before the first press of **Generate** in a series. The browser keeps this one value in the open editor. Typing a password, saving, discarding the draft or locking the vault ends the undo opportunity. This does not change the password at the original website.

**Repeated titles.** In **Choose items**, this filter appears when a ready item shares its exact title with another ready record or an active vault item. Labels show where the title occurs. Capitalization and spaces matter. A shared title alone never skips, merges or deselects an item. Counts include unchecked ready records and exclude skipped records.

### Compare a full item title

Select **Exact title** during import or in the vault. Enter the complete title with its original capitalization and spaces to distinguish similar names. Several records can have the same title. Compare the usernames and websites before selecting any for import.

### Match an account exactly

Choose **Exact username** in vault search or **Choose items** during import. The complete username must match, including case, spaces and plus tags. The search icon beside a login username or email address fills in the exact value and searches the active vault. This excludes Wi-Fi names, membership IDs and license fields. For a partial, case-insensitive match, choose **Username**.

### Navigate vault results with the keyboard

Press **/** to focus search. Press **Enter** in search to open the first result, or **↓** and **↑** to focus the first or last result. Move between items with the arrow keys and jump to either end with **Home** and **End**. Press **Enter** to open the focused item. **Escape** from the details masks revealed values and returns focus to the selected result.

### Find accounts on the same hostname

Choose the search icon beside a website to find matching items across the personal vault. The **Hostname** filter compares the full hostname of every primary and secondary address. It ignores ports, paths and query strings. Subdomains are separate. Use a hostname or HTTP(S) URL without embedded credentials. Lookup runs in the browser, makes no website requests and leaves saved matching rules intact. Saved regular expressions are excluded from hostname matching. Patterns beginning with HTTP still appear in the HTTP review. Choose **URL pattern** to list these items and search the patterns as plain text. **Website** still offers partial text search across all addresses.

### Undo a removal while editing

Each section offers an undo button after removing a website, custom field or additional tag. Press it again to restore earlier removals in that section. Hidden fields remain masked. Saving, discarding the editor or locking the vault ends undo.

### Choose the primary website

For Bitwarden JSON imports, the website label shows any explicit [URI matching rule](https://bitwarden.com/help/uri-match-detection/). These rules describe how compatible clients match addresses. NostosKey displays them for review without running expressions or autofilling other sites.

Edit a login and use the up arrow beside a secondary website to move it to the top. With three or more addresses, choose **Move up** to swap a secondary website with the one above it while keeping the primary address in place. Save to keep the new order. The other addresses retain their relative order and matching rules. Reordering an unchanged set of addresses still counts as a match on repeat JSON import.

### Review saved logins locally

Choose **Security → Similar logins** to compare saved logins and email accounts sharing an exact username and at least one literal website hostname. Each group uses one username and may include different pairs of matching hosts. The count is the number of affected items. **Last import → Similar logins** narrows this check to the recent batch while still comparing against the active vault. Editing, trashing or restoring an entry updates the check on refresh. No entries are merged.

In the unlocked personal vault, open **Security → Reused passwords** to see groups of logins, email accounts and Wi-Fi networks with identical nonempty passwords. The count covers affected items. Change a reused password at the service before updating the saved login. **HTTP websites** lists items with at least one address starting with `http://`, including secondary addresses. Verify the correct destination independently.

**No password** finds logins, email accounts and Wi-Fi entries with an empty password, including after a migration. Compare these with the source vault. Some accounts use passwordless sign-in. Secure notes and trashed entries are excluded.

**Short passwords** lists nonempty login, email and Wi-Fi passwords below 16 Unicode code points to help review migrations. A shorter password can warrant attention. A longer one can still be predictable or reused.

These checks run in the browser on unlocked data. They do not contact saved addresses or breach services. These checks cannot establish password strength or whether a password has been compromised.

### Restore an item

Choose **Edit → Move to trash**, then confirm. Open **Trash** to search supported, editable personal items by title. Select **Restore item** to return one to the active vault. The client asks the server to restore the original encrypted record by ID. The trash view does not show passwords or notes, and deleted items stay out of normal search and security reports. Availability depends on server retention. Keep separate backups.


### Custom fields

To mask a visible custom field after import, edit the item and choose **Convert to hidden field** beside that field. Save to keep the value masked. Cancel the draft to abandon the change. Conversion is one-way in this editor and affects display only. Anyone who can unlock the item can still reveal its value.

In the item editor, choose **Text field** for a visible value or **Hidden field** for a masked one. Both names and values are encrypted in the browser. Revealed passwords and hidden custom values are masked again after 12 seconds, when the tab becomes hidden or when focus moves outside the vault window or frame. This preserves your draft and leaves the vault unlocked until its normal timeout. The default **Basic fields** search covers titles, usernames, websites and tags. Choose **Field name** to list items with custom fields, then type a label to narrow the results. Custom values, notes and passwords stay out of search. Trash searches titles only. The editor supports single-line names up to 80 characters and values up to 500 characters. It preserves unsupported existing fields when saving other changes.

### Organize a personal item

With four or more tags, use **Filter tags** in the sidebar to narrow the list by part of a name or an imported folder path. Press **Enter** to open a single match, **↓** to focus the first match or **Escape** to clear the filter. This searches tag names locally and leaves the main results alone until you choose a tag.

Choose **Add another tag** in the editor to assign an item to multiple groups. Select a tag on an item to see all matching entries, or use the Tag search filter. New items started from a tag view inherit that tag. Removing a tag from an item leaves other entries unchanged.
