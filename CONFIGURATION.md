# Working with synthetic profiles

Use the [sample project](examples/project.json) as the starting point. Work only with invented data. Ordinary text fields cannot tell a real secret from a test string. The commands below need Python 3.10+ and no Docker daemon.

```sh
./kplo validate
./kplo plan --environment dev
./kplo plan --environment staging
```

## Edit and compare

This example simulates another developer changing the dev label after your baseline was recorded. The preview also changes the label, so both the label and the message that references it conflict.

```sh
work=$(mktemp -d)
cp examples/project.json "$work/proposed.json"
python3 - "$work" <<'PY'
import json, pathlib, sys
work = pathlib.Path(sys.argv[1])
project = json.loads((work / 'proposed.json').read_text())
project['environments']['dev']['base']['LABEL'] = 'Alternate'
(work / 'observed.json').write_text(json.dumps(project))
PY
./kplo validate --spec "$work/proposed.json"
./kplo plan --environment dev --spec "$work/proposed.json" --observed "$work/observed.json"
```

Expect exit 3 and `blocked: true`. The output contains field names, states, mapping and the layer defining each preview template. It omits resolved values. Exit 2 means invalid input. Exit 0 means the comparison passed. No command reads a live environment. Without an observed file the baseline is assumed unchanged.

Review divergent changes manually. To keep the other developer's label, update the proposed base to match the observed base and remove the preview label override. Re-run the comparison before exercising the resulting proposal. A successful plan never writes to a service. A demo always starts from scratch and cannot apply to the observed file or an existing server.

```sh
# After editing and reviewing the synthetic proposal
./kplo plan --environment dev --spec "$work/proposed.json" --observed "$work/observed.json" &&
  ./kplo demo --environment dev --spec "$work/proposed.json"
rm "$work/proposed.json" "$work/observed.json"
rmdir "$work"
```

## Resolution rules

- Version 1 accepts only project `demo` and both `dev` and `staging`. Custom plans and demos require an explicit environment. Validation checks both environments and the defaults.
- Each base inherits defaults. Preview inherits its own base. Empty strings override inherited text. Whitespace, newlines and Unicode survive import.
- Resolve `${LABEL}`, `${SUFFIX}` and `${MESSAGE}` after merging each layer. References stay inside the selected configuration. Unknown fields, cycles, token references, shell expressions, duplicate keys and NUL fail validation. Input is limited to 128 KiB and each resolved field to 64 KiB in UTF-8.
- Only `MESSAGE` maps to `DEMO_MESSAGE`. The administrator generates `DEMO_TOKEN` separately. The consumer receives these two fields. A preview rotates the token even if text is unchanged. Rollback restores only the previous message.
- The three-way comparison uses the proposed base, observed base and proposed preview. An observed-only edit is drift. Different edits to the same field conflict. Matching edits converge. Reconcile drift and conflicts before proceeding.

The [upstream trial](https://github.com/KeyPlover/research/blob/main/docs/research/trial.md) motivated keeping explicit child environment filtering. This lab has no arbitrary shell runner, dotenv importer, external provider or automatic merge.

## Editing and reviewing a shared draft

The **Projects** sidebar shows your next task for the current revision. Reviewers see **Review** before marking a revision reviewed and **Decide** when they can vote. Check the resolved message in the confirmation dialog. If another reviewer changes the votes or the required count changes, the browser asks you to **Refresh revision** before deciding again. Refreshing never casts a vote. Older clients without a vote snapshot still use the existing server authorization and revision checks.

In the browser, members with audit access can choose **Projects → Revision activity** to see events for the displayed revision. The **Revision** selector uses an exact number, so revision 2 excludes revisions 20 and 21. Combine it with an exact actor, action or outcome. The actor carried out the action. To find the member affected by a revocation, select the revoke action and search for the member’s name. **No revision** shows events without a revision number. The list uses the current workspace snapshot. Use the workspace **Refresh** button to load newer decisions while keeping the selected revision and filters.

On **Team**, filter by role and revocation status. **Not revoked** includes memberships that might have expired. Filtering never changes access. Both pages support **Clear filters**. Filters stay in the current view only and clear on navigation, browser reload or sign-out.

After image preparation, run `python3 tests/review_demo.py` for dev or `python3 tests/review_demo.py --staging-web` for a two-reviewer staging run with Chromium. Both scripts create a private temporary workspace, check denial before approval, run the approved revision, revoke a reviewer and verify that the same revision is blocked. They inspect the audit decisions and remove the workspace on exit.

### Synthetic accounts and teams

Each database covers one environment. Initialization creates seven independent, one-hour bearer credentials. The CLI derives the actor and team from the supplied credential. File names have no authority. All active members can use `status` to see the current revision, approval threshold, valid votes and review state.

|Team|Initial members|Additional permissions|
|---|---|---|
|admins|admin|List members, enroll non-admins, revoke non-admins, change policy and read audit history|
|editors|alice, bob|Check out, edit, submit own revision and read revision history|
|reviewers|casey, drew|Check out, review, approve, withdraw own vote, request changes and read revision history|
|operators|runner|Run an approved snapshot and read revision history|
|auditors|audit|List members and read audit and revision history|

These are local lab identities. Use only generated test credentials with a fresh workspace. Older name-based databases have no credentials and must be recreated. The same OS account owns every file in this exercise. See [trust boundaries](SECURITY.md#review-and-vm-boundaries).

### Manual walkthrough

Use a private memory-backed directory. Only pass credential file paths on the command line. Never print their contents.

```sh
work=$(mktemp -d /dev/shm/kp-review-XXXXXXXX)
db="$work/review.db"
ids="$work/ids"
./kplo team "$db" init --directory "$ids" --environment dev --spec examples/project.json
./kplo team "$db" checkout --credential "$ids/alice.kp-id" --revision 1 --out "$work/alice.json"
./kplo team "$db" checkout --credential "$ids/bob.kp-id" --revision 1 --out "$work/bob.json"
```

In Alice's file, change only `environments.dev.preview.LABEL`. In Bob's file, change only `environments.dev.preview.SUFFIX`. Use invented text. Apply both edits from the same starting revision.

```sh
./kplo team "$db" edit --revision 1 --credential "$ids/alice.kp-id" --spec "$work/alice.json"
./kplo team "$db" edit --revision 1 --credential "$ids/bob.kp-id" --spec "$work/bob.json"
./kplo team "$db" submit --revision 3 --credential "$ids/bob.kp-id"
./kplo team "$db" review --revision 3 --credential "$ids/casey.kp-id" --out "$work/review.json"
./kplo team "$db" history --credential "$ids/audit.kp-id"
```

Review the field-level plan and the private copy of the merged fixture. Confirm both edits. The token remains a generation instruction. File outputs refuse to overwrite existing files. If the draft needs correction, use `request-changes` with the same revision and reviewer credential. An editor must then create and submit a new revision. Otherwise continue with approval.

```sh
./kplo team "$db" approve --revision 3 --credential "$ids/casey.kp-id"
./kplo team "$db" status --credential "$ids/runner.kp-id"
./kplo demo --approved "$db" --revision 3 --environment dev --credential "$ids/runner.kp-id"
./kplo team "$db" revoke --credential "$ids/admin.kp-id" --member casey
./kplo team "$db" status --credential "$ids/runner.kp-id"
./kplo team "$db" audit --credential "$ids/audit.kp-id"
```

The second status should report pending with no valid approvals. Repeating the demo now exits with code 2 before Docker starts. Read the audit again to see the denied admission. To exercise a replacement reviewer and a stricter policy, run the following commands while the workspace is still open.

```sh
./kplo team "$db" enroll --credential "$ids/admin.kp-id" --member river --team reviewers --directory "$ids"
./kplo team "$db" members --credential "$ids/audit.kp-id"
./kplo team "$db" policy --credential "$ids/admin.kp-id" --required 2
```

Drew and River must each review revision 3 into a different output file and approve it with their own credential. A reviewer can retract their vote using `withdraw --revision 3` with their credential. Remove the disposable files when done.

```sh
rm "$ids"/*.kp-id "$work/alice.json" "$work/bob.json" "$work/review.json" "$db"
rmdir "$ids" "$work"
```

### How races and decisions work

- SQLite serializes short transactions. Only the selected preview can change. Independent template edits merge. Conflicting edits to a field fail without changing the draft. Check out the newest revision, reconcile the field manually and retry. The merged configuration must still validate, including reference cycles.
- Alice owns the first draft. Only the latest author can submit. Each new edit starts a fresh draft. Each eligible reviewer must review the same revision before voting. A request for changes closes that revision. Policy changes discard earlier reviews and votes.
- In the web workspace, confirm the revision, environment and changes before approving, requesting changes or withdrawing a vote. Cancel leaves the decision unchanged.
- The web policy control checks the displayed revision and its review event count inside the write transaction. If a submission, review, vote, withdrawal, policy change or newer edit intervenes, refresh and check the latest decision before trying again. A successful policy change clears previous reviews and votes.
- Dev requires one or two distinct approvals. Staging requires two. Duplicate votes never count. Withdrawing a vote requires a fresh review before voting again. Revocation is permanent in the workspace. A revoked or expired reviewer loses their vote, an inactive author blocks the revision, and an inactive operator cannot start a run.
- Admission checks the current revision, environment, stored digest, active memberships and policy in one transaction. An admitted run uses its snapshot to completion. The audit records admission separately from the result of the Docker drill. Standalone demos use independent synthetic data and have no access to the team database.
