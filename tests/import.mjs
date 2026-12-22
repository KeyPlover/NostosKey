import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const parse = runInNewContext(
  readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
    "\nimportRows",
);
const header = "Account,Login Name,Password,Web Site,Comments\r\n";
test("KeePass preserves quoted values and deduplicates without overwriting", () => {
  const row = 'Example,trial,"  a,""b"" ",,"two\r\nlines"';
  const csv = "\uFEFF" + header + row + "\r\n" + row;
  const result = parse(csv, []);
  assert.equal(result.ready[0].password, '  a,"b" ');
  assert.equal(result.ready[0].notes, "two\r\nlines");
  assert.equal(result.duplicates, 1);
  assert.equal(parse(csv, result.ready).duplicates, 2);
});
test("1Password skips OTP, archived entries and unknown populated fields", () => {
  const result = parse(
    "Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes,Other\n" +
      "Example,,trial,sample,,1,0,tag,,\nSecond,,trial,sample,otp,,0,,,\n" +
      "Third,,trial,sample,,,1,,,\nFourth,,trial,sample,,,0,,,extra",
    [],
  );
  assert.equal(result.ready.length, 1);
  assert.equal(result.ready[0].favorite, true);
  assert.equal(result.unsupported, 3);
});
test("Bitwarden CSV separates notes and skips restricted logins", () => {
  const result = parse(
    "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n" +
      "Group,,login,Example,,,0,,trial,sample,\n,,login,Second,,,1,,trial,sample,\n,,note,Third,,,0,,,,",
    [],
  );
  assert.equal(result.ready[0].tag, "Group");
  assert.equal(result.ready[1].kind, "note");
  assert.equal(result.unsupported, 1);
});
test("reject malformed or oversized input without disclosing contents", () => {
  for (const csv of [
    "",
    "unknown",
    header + 'a,b,"c,,',
    header + "a,b",
    header + "a,b,c,,\n".repeat(501),
  ]) {
    assert.throws(
      () => parse(csv, []),
      (e) => e.message === "",
    );
  }
  assert.equal(
    parse(header + "a,b," + "x".repeat(257) + ",,", []).unsupported,
    1,
  );
});
test("skipped records explain omissions without revealing source values", () => {
  const csv =
    "Title,Url,Username,Password,OTPAuth,Archived,PrivateColumn\n" +
    "First,,demo,private,secret,,\nSecond,,demo,private,,true,\n" +
    "Third,,demo,private,,,custom\nFourth,,demo,private,,,\nFourth,,demo,private,,,";
  const { skipped } = parse(csv, []);
  assert.deepEqual(
    Array.from(skipped, (r) => r.record),
    [1, 2, 3, 5],
  );
  assert.match(skipped[0].reason, /one-time/);
  assert.match(skipped[1].reason, /Archived/);
  assert.match(skipped[2].reason, /Additional/);
  assert.match(skipped[3].reason, /Matching/);
  assert.doesNotMatch(
    JSON.stringify(skipped),
    /demo|private|secret|custom|First|Second|Third|Fourth/i,
  );
});
test("personal JSON maps folder, favorite and website rules and skips protected data", () => {
  const item = {
    type: 1,
    name: "Example",
    folderId: "f",
    favorite: true,
    reprompt: 0,
    organizationId: null,
    collectionIds: null,
    login: {
      username: "test",
      password: " sample ",
      uris: [
        { uri: "https://first.test", match: 0 },
        { uri: "https://second.test", match: 5 },
      ],
      fido2Credentials: [],
    },
  };
  const data = {
    encrypted: false,
    folders: [{ id: "f", name: "Test folder" }],
    items: [
      item,
      item,
      { ...item, reprompt: 1 },
      { ...item, login: { totp: "private" } },
      { ...item, fields: [{ value: "private" }] },
      { ...item, organizationId: "shared" },
      { ...item, login: { uris: [{ uri: "example", match: 9 }] } },
      { ...item, login: { password: "\ud800" } },
      { ...item, login: { fido2Credentials: [{}] } },
    ],
  };
  const result = parse(JSON.stringify(data), []);
  assert.equal(result.ready.length, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.unsupported, 7);
  const entry = result.ready[0];
  assert.equal(entry.password, " sample ");
  assert.equal(entry.tag, "Test folder");
  assert.equal(entry.favorite, true);
  assert.equal(entry.sites[0].match, 0);
  assert.equal(entry.sites[1].match, 5);
  assert.equal(entry.sites[1].url, "https://second.test");
  assert.doesNotMatch(JSON.stringify(result.skipped), /private|Example|https:/);
  assert.equal(parse(JSON.stringify(data), result.ready).duplicates, 2);
  for (const override of [
    { encrypted: true },
    { collections: [{}] },
    { items: Array(501).fill(item) },
  ])
    assert.throws(() => parse(JSON.stringify({ ...data, ...override }), []));
  assert.throws(
    () => parse('{"private":', []),
    (e) => e.message === "",
  );
});
test("secure notes retain multiline text, reject mixed payloads and deduplicate by kind", () => {
  const note = {
    name: "Shared title",
    type: 2,
    secureNote: { type: 0 },
    notes: "line one\nline two",
    favorite: true,
  };
  const json = (items) =>
    JSON.stringify({ encrypted: false, folders: [], items });
  const result = parse(
    json([
      note,
      note,
      { ...note, notes: "other" },
      { ...note, login: { username: "x" } },
      { ...note, secureNote: { type: 2 } },
      { ...note, fields: [{ type: 1 }] },
      { ...note, reprompt: 1 },
    ]),
    [{ kind: "login", title: note.name }],
  );
  assert.equal(result.ready.length, 2);
  assert.equal(result.ready[0].kind, "note");
  assert.equal(result.ready[0].notes, note.notes);
  assert.equal(result.ready[0].favorite, true);
  assert.equal(result.duplicates, 1);
  assert.equal(result.unsupported, 4);
  const csv =
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,note,Shared title,"line one\nline two",,0,,,,\n,,note,Invalid,,,,,user,,';
  const again = parse(csv, result.ready);
  assert.equal(again.duplicates, 1);
  assert.equal(again.unsupported, 1);
  assert.equal(again.ready.length, 0);
});
test("reject shared CSV even when a collection cell is empty", () => {
  assert.throws(() =>
    parse(
      "collections,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,note,Example,Sample,,0,,,,",
      [],
    ),
  );
});
test("custom fields retain visibility and reject reserved and linked data", () => {
  const item = {
    type: 2,
    secureNote: { type: 0 },
    name: "Sample",
    notes: "Test",
  };
  const plain = { type: 0, name: "Label", value: "Text", linkedId: null };
  const hidden = { type: 1, name: "Protected", value: "private marker" };
  const fields = [
    [plain, hidden],
    [{ ...hidden, type: 3 }],
    [{ ...plain, linkedId: 0 }],
    [{ ...plain, name: "KeyPlover tag" }],
    [{ ...hidden, value: "line\nbreak" }],
    Array(33).fill(plain),
  ];
  const result = parse(
    JSON.stringify({
      encrypted: false,
      folders: [],
      items: fields.map((fields) => ({ ...item, fields })),
    }),
    [],
  );
  assert.equal(result.ready.length, 1);
  assert.equal(result.ready[0].custom[1].type, 1);
  assert.equal(result.ready[0].custom[1].value, hidden.value);
  assert.equal(result.unsupported, 5);
  assert.doesNotMatch(
    JSON.stringify(result.skipped),
    /private marker|Protected/,
  );
});
test("KeePassXC accepts standard metadata but skips TOTP and unknown data", () => {
  const columns = '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"';
  const row = '"Root/Work","Demo","trial","sample","","two, lines","","1","2025-01-02T03:04:05Z","2024-01-01T00:00:00Z"';
  const result = parse(columns + "\n" + row, []);
  assert.equal(result.source, "KeePassXC");
  assert.equal(result.ready[0].tag, "Root/Work");
  assert.equal(result.ready[0].notes, "two, lines");
  assert.match(parse(columns + "\n" + row.replace(',"","1"', ',"otp","1"'), []).skipped[0].reason, /one-time/);
  assert.equal(parse(columns + ",Extra\n" + row + ",value", []).unsupported, 1);
});

test("matching logins warn about changed passwords without exposing values", () => {
  const original = parse(header + "Demo,trial,first,,", []).ready;
  const csv = parse(header + "Demo,trial,second,,\nDemo,trial,first,,", original);
  assert.equal(csv.ready.length, 0);
  assert.match(csv.skipped[0].reason, /different password/);
  assert.doesNotMatch(csv.skipped[1].reason, /different password/);
  const json = parse(JSON.stringify({
    encrypted: false, folders: [],
    items: [{ type: 1, name: "Demo", login: { username: "trial", password: "second" } }],
  }), original);
  assert.match(json.skipped[0].reason, /different password/);
  assert.doesNotMatch(JSON.stringify([json.skipped, csv.skipped]), /first|second|Demo|trial/);
  assert.equal(original[0].password, "first");
});
test("classic KeePass resolves escapes only after an explicit format choice", () => {
  const columns = '\uFEFF"Account","Login Name","Password","Web Site","Comments"\r\n';
  const csv = columns + '"Demo","trial","a\\\\b\\"c","","two\r\nlines"';
  assert.throws(() => parse(csv, []));
  assert.throws(() => parse(csv, [], "standard"));
  const [entry] = parse(csv, [], "classic").ready;
  assert.equal(entry.password, 'a\\b"c');
  assert.equal(entry.notes, "two\r\nlines");
  const ambiguous = columns + '"Demo","trial","a\\\\b","",""';
  assert.throws(() => parse(ambiguous, []));
  for (const prefix of ["\n", '\r\n"",""\r\n', '""\n\n']) {
    const padded = "\uFEFF" + prefix + ambiguous.slice(1);
    assert.throws(() => parse(padded, []));
    assert.equal(parse(padded, [], "standard").ready[0].password, "a\\\\b");
    assert.equal(parse(padded, [], "classic").ready[0].password, "a\\b");
  }
  assert.equal(parse(ambiguous, [], "standard").ready[0].password, "a\\\\b");
  assert.equal(parse(ambiguous, [], "classic").ready[0].password, "a\\b");
  assert.throws(() => parse(columns + '"Demo","trial","a\\q","",""', [], "classic"));
  assert.throws(() => parse(header + "Demo,trial,a\\\\b,,", [], "classic"));
  assert.equal(parse(header + "Demo,trial,a\\\\b,,", []).ready[0].password, "a\\\\b");
});
test("reordering a multi-site login does not create another import", () => {
  const source = (addresses, password = "sample") => JSON.stringify({
    encrypted: false, folders: [],
    items: [{ type: 1, name: "Trial", login: {
      username: "test", password, uris: addresses.map(uri => ({ uri })),
    } }],
  });
  const a = "https://first.test", b = "https://second.test", c = "https://third.test";
  const saved = parse(source([a, b]), []).ready;
  assert.equal(parse(source([b, a]), saved).duplicates, 1);
  assert.match(parse(source([b, a], "different"), saved).skipped[0].reason, /different password/);
  assert.equal(parse(source([b, c]), saved).ready.length, 1);
  assert.equal(parse(source([a, c]), saved).duplicates, 1);
  assert.equal(saved[0].sites[0].url, a);
});
test("migration diagnostics distinguish limits without returning source values", () => {
  for (const [text, code] of [
    [header + "private,user,value,,\n".repeat(501), "count"],
    [header + "private,user", "columns"],
    [header + "private,user,value,,\n" + header, "repeated"],
    [header + "private,user,value,,\nComments,Web Site,Password,Account,Login Name", "repeated"],
    [header.replaceAll(",", ";") + "private;a;b;;", "semicolon"],
    ["\uFEFF\r\n" + header.replaceAll(",", "\t") + "private\ta\tb\t\t", "tab"],
    ["private,user\na,b", "header"],
    ["Account,Login Name,Password,Web Site,\nprivate,a,b,,", "blank"],
    ["Title,Username,Password,URL, Password \nprivate,a,b,,", "duplicate"],
    ["Title,Username,Password,URL,Tags,Group\nprivate,a,b,,,", "ambiguous"],
    ["Title,Username,Password,URL,User Name\nprivate,a,b,,", "ambiguous"],
    ["Title,Username,Password,URL,Tags,Group,collections\nprivate,a,b,,,,", "shared"],
    [JSON.stringify({ encrypted: true, data: "private" }), "encrypted"],
    [JSON.stringify({ organizationId: "private" }), "shared"],
    [JSON.stringify({ encrypted: false, items: [], folders: [] }), "empty"],
    [JSON.stringify({ encrypted: false, items: Array(501).fill("private"), folders: [] }), "count"],
  ]) {
    assert.throws(() => parse(text, []), error => error.code === code && error.message === "");
  }
  assert.equal(parse(header + "private,user,value,,\n".repeat(500), []).duplicates, 499);
});

test("conflict hints name only fixed categories for a unique comparison", () => {
  const csv = "Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n" +
    "Example,,trial,sample,,1,0,omitted-tag,omitted-note";
  const existing = { title: "Example", username: "trial", password: "sample",
    custom: [{ type: 1, name: "omitted-name", value: "omitted-value" }] };
  const [row] = parse(csv, [existing]).skipped;
  assert.deepEqual(Array.from(row.differences), ["notes", "tags", "favorite status", "custom fields"]);
  assert.doesNotMatch(JSON.stringify(row), /omitted/);
  const ambiguous = [existing, { ...existing, notes: "another" }];
  assert.equal(parse(csv, ambiguous).skipped[0].differences, undefined);
  assert.equal(parse(csv, [{ ...existing, password: "other" }]).skipped[0].differences, undefined);
});

test("matching items flag different details without exposing source values", () => {
  const row = { type: 1, name: "Trial", login: { uris: [{ uri: "https://example.test", match: 0 }] } };
  const source = item => JSON.stringify({ encrypted: false, folders: [], items: [item] });
  const original = parse(source(row), []).ready;
  for (const variant of [
    { ...row, notes: "omitted-note" },
    { ...row, favorite: true },
    { ...row, fields: [{ type: 1, name: "hidden", value: "omitted-field" }] },
    { ...row, login: { uris: [{ ...row.login.uris[0], match: 1 }] } },
    { ...row, login: { uris: [...row.login.uris, { uri: "https://omitted-site.test" }] } },
  ]) {
    const result = parse(source(variant), original);
    assert.equal(result.ready.length, 0);
    assert.equal(result.duplicates, 1);
    assert.match(result.skipped[0].reason, /different details/);
    assert.doesNotMatch(JSON.stringify(result), /omitted/);
    if (variant.login !== row.login)
      assert.deepEqual(Array.from(result.skipped[0].differences), ["websites or matching rules"]);
    const exact = parse(source(variant), []).ready;
    assert.doesNotMatch(parse(source(variant), [...original, ...exact]).skipped[0].reason, /different/);
  }
  const note = { type: 2, name: "Trial", secureNote: { type: 0 }, notes: "note" };
  const existing = parse(source(note), []).ready;
  assert.match(parse(source({ ...note, favorite: true }), existing).skipped[0].reason, /different details/);
});

test("oversized fields report fixed limits without returning source data", () => {
  for (const [index, label, size] of [
    [0, "Title", 100], [1, "Username", 180], [2, "Password", 256],
    [3, "Website", 500], [4, "Notes", 2000],
  ]) {
    const row = ["Demo", "", "", "", ""];
    row[index] = "x".repeat(size);
    assert.equal(parse(header + row.join(","), []).ready.length, 1);
    row[index] += "private";
    const result = parse(header + row.join(","), []);
    assert.equal(result.skipped[0].reason, label + " exceeds the limit of " + size + " characters");
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
  const input = {
    encrypted: false, folders: [{ id: "one", name: "private".repeat(6) }],
    items: [
      { type: 1, name: "Trial", login: {}, folderId: "one" },
      { type: 1, name: "Trial", login: { uris: [{ uri: "private".repeat(80) }] } },
    ],
  };
  const result = parse(JSON.stringify(input), []);
  assert.match(result.skipped[0].reason, /Tag or folder exceeds the limit of 40/);
  assert.match(result.skipped[1].reason, /Website exceeds the limit of 500/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test("read-back verification checks all selected fields by ID, never by order", () => {
  const verify = runInNewContext(
    readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
      "\nverifiedImports",
  );
  const entry = parse(header + "Demo,trial,example,,", []).ready[0];
  const note = { kind: "note", title: "Test", notes: "example" };
  const saved = [{ ...note, id: "two" }, { ...entry, id: "one" }];
  const count = items => verify([entry, note], ["one", "two"], items);
  assert.equal(count(saved), 2);
  assert.equal(count(saved.slice(1)), 1);
  assert.equal(verify([entry, entry], ["one", "one"], saved), 1);
  for (const change of [
    { username: "other" }, { password: "other" }, { notes: "other" },
    { tags: ["other"] }, { favorite: true }, { sites: [{ url: "other" }] },
    { custom: [{ type: 1, name: "test", value: "other" }] },
  ]) assert.equal(count([saved[0], { ...saved[1], ...change }]), 1);
});

test("skipped rows distinguish saved matches from earlier ready records", () => {
  const csv = header + "Example,trial,sample,,\nExample,trial,changed,,";
  const fresh = parse(csv, []);
  assert.deepEqual(Array.from(fresh.skipped[0].sources), [1]);
  const existing = parse(csv, fresh.ready);
  for (const row of existing.skipped) assert.deepEqual(Array.from(row.sources), [null]);

  const record = (...addresses) => ({
    type: 1, name: "Synthetic title",
    login: { username: "trial", password: "example", uris: addresses.map(uri => ({ uri })) },
  });
  const source = items => JSON.stringify({ encrypted: false, folders: [], items });
  const a = "https://one.test", b = "https://two.test", c = "https://three.test";
  const saved = parse(source([record(a)]), []).ready;
  const rows = [record(b, a), record(a, b)];
  const mixed = parse(source([{ type: 3 }, ...rows]), saved);
  assert.deepEqual(Array.from(mixed.skipped[1].sources), [null, 2]);
  const two = parse(source([record(a, c), ...rows]), []);
  assert.deepEqual(Array.from(two.skipped[0].sources), [1, 2]);
  assert.doesNotMatch(JSON.stringify(two.skipped), /Synthetic|trial|example|https:/);
});

test("current-only JSON import requires explicit consent and discards previous values", () => {
  const login = { type: 1, name: "Trial", login: { password: "current-fixture" },
    passwordHistory: [{ password: "omitted-fixture", lastUsedDate: "2025-01-01T10:00:00Z" }] };
  const source = JSON.stringify({ encrypted: false, folders: [], items: [
    login,
    { ...login, name: "Restricted", reprompt: 1 },
    { ...login, name: "Extra", attachments: [{ id: "omitted" }] },
    { ...login, name: "Malformed", passwordHistory: "omitted" },
    { ...login, name: "Empty", login: {} },
    { ...login, name: "OTP", login: { ...login.login, totp: "omitted" } },
    { ...login, name: "Unexpected", passwordHistory: [{ password: "omitted", field: "omitted" }] },
  ] });
  for (const allow of [false, "true", 1]) {
    const result = parse(source, [], "", allow);
    assert.equal(result.ready.length, 0);
    assert.equal(result.unsupported, 7);
    assert.doesNotMatch(JSON.stringify(result), /omitted|current-fixture/);
  }
  const result = parse(source, [], "", true);
  assert.deepEqual([...result.historyRecords], [1]);
  assert.equal(result.ready.length, 1);
  assert.equal(result.ready[0].password, "current-fixture");
  assert.doesNotMatch(JSON.stringify(result), /omitted|lastUsedDate|passwordHistory/);
  assert.equal(parse(source, result.ready, "", true).duplicates, 1);
});

function privateExport(items, type = "P") {
  return JSON.stringify({ accounts: [{ vaults: [{ attrs: { type }, items }] }] });
}
function demoLogin() {
  return {
    categoryUuid: "001", state: "active", favIndex: 2,
    overview: {
      title: "Synthetic", url: "https://demo.test", tags: ["A", "B/C"],
      urls: [{ url: "https://demo.test", label: "" }, { url: "https://other.test" }],
    },
    details: {
      notesPlain: "one\ntwo", passwordHistory: [], sections: [],
      loginFields: [
        { type: "E", designation: "username", value: "trial" },
        { fieldType: "P", designation: "password", value: " demonstration " },
      ],
    },
  };
}

test("1Password data preserves private login details and checks all tags", () => {
  const login = demoLogin();
  const result = parse(privateExport([login, login]), []);
  assert.equal(result.duplicates, 1);
  const [item] = result.ready;
  assert.equal(item.sites.length, 2);
  assert.equal(item.sites[1].url, "https://other.test");
  assert.equal(item.tags.join(","), "A,B/C");
  assert.equal(item.favorite, true);
  assert.equal(item.password, " demonstration ");
  assert.equal(item.notes, "one\ntwo");
  login.overview.tags.pop();
  const conflict = parse(privateExport([login]), result.ready);
  assert.equal(conflict.ready.length, 0);
  assert.match(conflict.skipped[0].reason, /different details/);
});

test("1Password form usernames stay literal and empty extra text inputs carry no data", () => {
  for (const [type, value] of [["N", "000123"], ["U", "https://demo.test/user"]]) {
    const item = demoLogin();
    item.details.loginFields[0] = { type, value, designation: "username" };
    const extra = { type: "T", name: "optional", value: "" };
    item.details.loginFields.unshift(extra);
    const read = () => parse(privateExport([item]), []);
    assert.equal(read().ready[0].username, value);
    for (const change of [{ value: " " }, { value: "fixture" }, { type: "P" },
        { fieldType: "N" }, { designation: "username" }, { other: "extra" }]) {
      item.details.loginFields[0] = { ...extra, ...change };
      assert.equal(read().ready.length, 0);
    }
    item.details.loginFields = [extra];
    assert.equal(read().ready.length, 0);
  }
});

test("1Password malformed notes and inactive items never block valid logins", () => {
  const login = demoLogin();
  const result = parse(privateExport([
    login,
    { ...login, state: "archived" },
    { ...login, categoryUuid: "002" },
    { ...login, state: "private-marker" },
    { ...login, categoryUuid: "003", details: { notesPlain: "private-marker", loginFields: "" } },
    { ...login, overview: null },
  ]), []);
  assert.equal(result.ready.length, 1);
  assert.equal(result.unsupported, 5);
  assert.deepEqual(Array.from(result.skipped, row => [row.record, row.reason]), [
    [2, "Archived entry"],
    [3, "Unsupported item type"],
    [4, "Missing or unsupported item state"],
    [5, "Invalid form fields"],
    [6, "Missing item overview or details"],
  ]);
});

test("1Password data never merges vaults or imports ambiguous or partial logins", () => {
  for (const type of ["U", "E", null])
    assert.throws(() => parse(privateExport([demoLogin()], type), []), { code: "private" });
  const data = JSON.parse(privateExport([demoLogin()]));
  data.accounts[0].vaults.push(data.accounts[0].vaults[0]);
  assert.throws(() => parse(JSON.stringify(data), []), { code: "private" });
  assert.throws(() => parse(privateExport(Array(501).fill(demoLogin())), []), { code: "count" });
  const bad = [
    i => i.state = "archived",
    i => i.categoryUuid = "002",
    i => i.overview.tags.push("x".repeat(41)),
    i => i.overview.urls[0].label = "primary",
    i => i.details.sections.push({ fields: [{ otp: "private" }] }),
    i => i.details.loginFields.push(i.details.loginFields[0]),
    i => i.details.loginFields[0].type = "P",
    i => i.details.loginFields[1].designation = "username",
    i => i.details.passkeys = [{}],
    i => i.details.documentAttributes = {},
    i => i.details.passwordHistory.push({ value: "previous" }),
    i => i.overview.urls = Array(33).fill({ url: "https://other.test" }),
  ].map(change => {
    const item = demoLogin();
    change(item);
    return item;
  });
  const result = parse(privateExport(bad), [], "", true);
  assert.equal(result.unsupported, bad.length);
  assert.equal(result.ready.length, 0);
  assert.doesNotMatch(JSON.stringify(result.skipped), /Synthetic|previous|demonstration|private/);
});

test("1Password history stays out of current-only previews and saved fields", () => {
  const item = demoLogin();
  const prior = { value: "previous fixture", time: 1500000000 };
  item.details.passwordHistory = [prior];
  const text = privateExport([item]);
  for (const setting of [false, "current", 1]) {
    const result = parse(text, [], "", setting);
    assert.deepEqual([...result.historyRecords], [1]);
    assert.equal(result.ready.length, 0);
    assert.equal(result.unsupported, 1);
    assert.doesNotMatch(JSON.stringify(result), /previous fixture/);
  }
  const enabled = parse(text, [], "", true);
  assert.deepEqual([...enabled.historyRecords], [1]);
  assert.equal(enabled.ready[0].password, " demonstration ");
  assert.doesNotMatch(JSON.stringify(enabled), /previous fixture|1500000000/);
  for (const invalid of [{ ...prior, time: -1 }, { ...prior, extra: true }, null]) {
    item.details.passwordHistory = [invalid];
    const rejected = parse(privateExport([item]), [], "", true);
    assert.equal(rejected.ready.length, 0);
    assert.equal(rejected.historyRecords.size, 0);
  }
});

test("1Password section fields retain order and hidden types or skip the entire login", () => {
  const item = demoLogin();
  const field = { title: "Label", value: { string: "sample" } };
  const secret = { title: "Reference", value: { concealed: "concealed fixture" }, guarded: false };
  item.details.sections = [{ title: "Travel", fields: [field, secret] }];
  const run = () => parse(privateExport([item]), []);
  const fields = run().ready[0].custom;
  assert.equal(fields[0].name, "Travel · Label");
  assert.equal(fields[0].type, 0);
  assert.equal(fields[1].type, 1);
  assert.equal(fields[1].value, secret.value.concealed);
  for (const extra of [
    { ...field, value: { otp: "fixture" } },
    { ...field, value: { ...field.value, ...secret.value } },
    { ...field, guarded: true }, { ...field, multiline: true },
    { ...field, title: "x".repeat(80) }, { ...field, value: { string: "x".repeat(501) } },
    { ...field, value: { string: "two\nlines" } }, { ...field, linked: true },
  ]) {
    item.details.sections[0].fields = [secret, extra];
    const rejected = run();
    assert.equal(rejected.ready.length, 0);
    assert.equal(rejected.unsupported, 1);
    assert.doesNotMatch(JSON.stringify(rejected), /Travel|Reference|fixture/);
  }
  item.details.sections = [{ fields: [{ ...field, title: "KeyPlover tag" }] }];
  assert.equal(run().unsupported, 1);
  item.details.sections = [{ fields: Array(33).fill(field) }];
  assert.equal(run().unsupported, 1);
});

test("record filters merge overlaps and reject partially valid requests", () => {
  const numbers = runInNewContext(
    readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
      "\nrecordNumbers",
  );
  assert.deepEqual([...numbers("1, 3-5, 4 – 6, 500")], [1, 3, 4, 5, 6, 500]);
  assert.equal(numbers("1-500,1-500").size, 500);
  assert.equal(numbers(Array.from({ length: 500 }, (_, i) => i + 1).join(", ")).size, 500);
  assert.equal(numbers("1,".repeat(2048) + "5"), null);
  for (const bad of ["0", "1,", "1,,2", "1, 3-2", "5, 501", "1, 2a", "1, 2-"])
    assert.equal(numbers(bad), null);
});

test("Private text notes preserve lines and reject attachments or mixed content", () => {
  const note = {
    categoryUuid: "003", state: "active", favIndex: 1,
    overview: { title: "Test", tags: ["A", "B/C"], urls: [] },
    details: { notesPlain: "one\ntwo", loginFields: [], sections: [] },
  };
  const result = parse(privateExport([note, note, demoLogin()]), []);
  assert.equal(result.duplicates, 1);
  assert.equal(result.ready.length, 2);
  const item = result.ready[0];
  assert.equal(item.kind, "note");
  assert.equal(item.notes, "one\ntwo");
  assert.equal(item.favorite, true);
  assert.equal(item.tags[1], "B/C");
  for (const change of [
    n => n.details.loginFields = demoLogin().details.loginFields,
    n => n.overview.url = "https://demo.test",
    n => n.details.sections = [{ fields: [] }],
    n => n.details.documentAttributes = { fileName: "test" },
    n => n.details.notesPlain = " ",
    n => n.state = "archived",
  ]) {
    const row = structuredClone(note);
    change(row);
    assert.equal(parse(privateExport([row]), []).unsupported, 1);
  }
});

test("recovery guidance uses original positions and keeps gaps", () => {
  const { recordRanges, verifiedImports } = runInNewContext(
    readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
      "\n({ recordRanges, verifiedImports })",
  );
  assert.equal(recordRanges([2, 4, 5, 6, 8, 499, 500]), "2, 4–6, 8, 499–500");
  const entry = parse(header + "Demo,trial,example,,", []).ready[0];
  const mismatches = [];
  const count = verifiedImports([entry, entry, entry], ["a", "b", "c"],
    [{ ...entry, id: "b" }, { ...entry, id: "c", username: "changed" }], mismatches);
  assert.equal(count, 1);
  assert.deepEqual(mismatches, [0, 2]);
});

test("1Password standalone passwords become logins without an invented username", () => {
  const item = demoLogin();
  item.categoryUuid = "005";
  item.details.loginFields = [];
  item.details.password = " synthetic example ";
  const read = (row, current = false) => parse(privateExport([row]), [], "", current);
  const [entry] = read(item).ready;
  assert.equal(entry.kind, "login");
  assert.equal(entry.username, "");
  assert.equal(entry.password, item.details.password);
  assert.equal(entry.sites.length, 2);
  assert.equal(parse(privateExport([item]), [entry]).duplicates, 1);
  for (const fields of [
    { password: "" }, { password: null }, { password: "a\nb" },
    { loginFields: demoLogin().details.loginFields }, { loginFields: "invalid" },
    { documentAttributes: { fileName: "test" } },
  ]) assert.equal(read({ ...item, details: { ...item.details, ...fields } }).unsupported, 1);
  item.details.passwordHistory = [{ value: "former example", time: 1600000000 }];
  assert.equal(read(item).ready.length, 0);
  assert.equal(read(item, true).ready[0].password, item.details.password);
  assert.doesNotMatch(JSON.stringify(read(item, true)), /former example/);
});

test("reordered secure note tags match without combining different sources", () => {
  const note = (tags, notesPlain = "Example body") => ({
    categoryUuid: "003", state: "active", favIndex: 0,
    overview: { title: "Test", tags }, details: { notesPlain },
  });
  const a = note(["One", "Two"]);
  const b = note(["Two", "One"]);
  const result = parse(privateExport([a, b]), []);
  assert.equal(result.ready.length, 1);
  assert.deepEqual([...result.skipped[0].differences], ["tags"]);
  assert.deepEqual([...result.skipped[0].sources], [1]);
  assert.doesNotMatch(JSON.stringify(result.skipped), /Example body|One|Two/);
  const retry = parse(privateExport([b]), result.ready);
  assert.equal(retry.duplicates, 1);
  assert.deepEqual([...retry.skipped[0].sources], [null]);
  assert.equal(parse(privateExport([note(["Two", "Three"])]), result.ready).ready.length, 1);
  assert.equal(parse(privateExport([note(["Two", "One"], "Changed")]), result.ready).ready.length, 1);
});

test("only unambiguous active vault matches can be opened from the skip report", () => {
  const csv = header + "Example,trial,sample,,";
  const entry = { ...parse(csv, []).ready[0], id: "local-test-id" };
  const lookup = runInNewContext(
    readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
      "\n(text, saved) => importRows(text, saved).skipped[0][savedTarget]",
  );
  assert.equal(lookup(csv, [entry]), entry.id);
  assert.equal(lookup(csv, [entry, { ...entry, id: "second" }]), undefined);
  assert.doesNotMatch(JSON.stringify(parse(csv, [entry]).skipped), /local-test-id/);
});

test("optional masking preserves source fields, values and order", () => {
  const hide = runInNewContext(
    readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
      "\nhideImportedText",
  );
  const item = { notes: "Example", custom: [
    { type: 0, name: "First", value: " alpha " },
    { type: 1, name: "Second", value: "beta" },
  ] };
  const hidden = hide(item);
  assert.equal(item.custom[0].type, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(hidden)), {
    ...item, custom: item.custom.map(f => ({ ...f, type: 1 })),
  });
  assert.equal(hide(hidden), hidden);
});

test("1Password CSV comma splitting requires explicit consent and rejects ambiguous tag lists", () => {
  const csv = tags => 'Title,Url,Username,Password,Tags\nExample,,trial,fixture,"' + tags + '"';
  const text = csv("Office, Group/Trial");
  assert.equal(parse(text, []).ready[0].tag, "Office, Group/Trial");
  assert.equal(parse(text, [], "", false, "true").ready[0].tag, "Office, Group/Trial");
  const split = input => parse(input, [], "", false, true);
  const item = split(text).ready[0];
  assert.equal(item.tag, "Office");
  assert.deepEqual([...item.tags], ["Office", "Group/Trial"]);
  assert.equal(parse(text, [item], "", false, true).duplicates, 1);
  assert.equal(split(csv("A".repeat(40) + "," + "B".repeat(40))).ready.length, 1);
  for (const invalid of ["A,,B", "A, A", "A," + "B".repeat(41), Array.from({length: 33}, (_, i) => i).join(",")])
    assert.equal(split(csv(invalid)).unsupported, 1);
  const other = split('Title,Username,Password,URL,Group\nExample,trial,fixture,,"A,B"');
  assert.equal(other.ready[0].tag, "A,B");
  assert.equal(other.tagChoice, undefined);
});

test("an extra login tag preserves source identity and refuses overflow", () => {
  const tag = runInNewContext(
    readFileSync(new URL("../web/items/import.js", import.meta.url), "utf8") +
      "\ntagImportedLogins",
  );
  const source = parse(header + "Demo,trial,,,", []).ready;
  const note = { kind: "note", title: "Test", notes: "Example" };
  const tagged = tag([...source, note], "  Group  ");
  assert.equal(tagged.added, 1);
  assert.equal(tagged.entries[0].tag, "Group");
  assert.equal(tagged.entries[1], note);
  assert.equal(source[0].tag, "");
  assert.equal(parse(header + "Demo,trial,,,", tagged.entries).duplicates, 1);
  const tags = Array.from({ length: 32 }, (_, i) => String(i));
  const full = { ...source[0], tags, tag: tags[0] };
  assert.equal(tag([full], "2").added, 0);
  const selected = [...source, full];
  assert.equal(tag(selected, "Group").entries, selected);
  assert.match(tag(selected, "Group").error, /32 tags/);
  for (const invalid of [" ", "a".repeat(41), "one\ntwo", "\ud800"])
    assert.ok(tag(source, invalid).error);
});

test("CSV diagnostics count logical records without retaining source values", () => {
  const start = header + 'First,user,trial,,"two\r\nlines"\r\n\r\nSecond,user,trial,,\r\n';
  for (const [row, code] of [
    ["Third,marker", "columns"],
    ['Third,user,"marker,,', "quotes"],
    ["Third,user,marker\0,,", "nul"],
    [Array(65).fill("marker").join(","), "wide"],
    [header, "repeated"],
    ["Password,Username,Title,URL,Notes\nmarker,demo,Other,,", "repeated"],
    ["other,login_username,name,login_uri,login_password", "repeated"],
    [" Title, User Name, PASSWORD, URL, Extra", "repeated"],
  ]) {
    assert.throws(() => parse(start + row, []), error => {
      assert.equal(error.code, code);
      assert.equal(error.record, 3);
      if (code === "columns") {
        assert.equal(error.expected, 5);
        assert.equal(error.actual, 2);
      }
      assert.equal(error.message, "");
      assert.doesNotMatch(JSON.stringify(error), /marker|First|Second|Third/);
      return true;
    });
  }
  assert.throws(() => parse('"broken', []), error => error.record === 0);
  const classic = '"Account","Login Name","Password","Web Site","Comments"\n';
  assert.throws(() => parse(classic + '"A","B","a\\q","",""', [], "classic"),
    error => error.code === "escape" && error.record === 1);
});

test("1Password website labels require consent and stay hidden at their imported positions", () => {
  const item = demoLogin();
  item.overview.urls[1].label = " Synthetic label ";
  const read = () => parse(privateExport([item]), [], "", false, false, true);
  const skipped = parse(privateExport([item]), []);
  assert.equal(skipped.unsupported, 1);
  assert.ok(skipped.labelRecords.has(1));
  assert.doesNotMatch(JSON.stringify(skipped), /Synthetic label/);
  const login = read().ready[0];
  assert.equal(login.custom[0].name, "Imported website 2 label");
  assert.equal(login.custom[0].value, " Synthetic label ");
  assert.equal(login.custom[0].type, 1);
  assert.equal(parse(privateExport([item]), [login], "", false, false, true).duplicates, 1);
  item.overview.url = "https://first.test";
  assert.equal(read().ready[0].custom[0].name, "Imported website 3 label");
  const field = { title: "Imported website 3 label", value: { string: "example" } };
  item.details.sections = [{ fields: [field] }];
  assert.equal(read().unsupported, 1);
  item.details.sections = [{ fields: Array(32).fill({ ...field, title: "Other" }) }];
  assert.equal(read().unsupported, 1);
  item.details.sections = [];
  for (const invalid of ["line\nbreak", "a".repeat(501), {}, false]) {
    item.overview.urls[1].label = invalid;
    assert.equal(read().unsupported, 1);
  }
});

test("stock JSON accepts disabled HTTP authentication only", () => {
  for (const flag of [false, true, "false", 0]) {
    const login = { username: "test", password: "example", httpAuthenticationEnabled: flag };
    const items = [{ type: 1, name: "Example", login }];
    const result = parse(JSON.stringify({ encrypted: false, folders: [], items }), []);
    assert.equal(result.ready.length, flag === false ? 1 : 0);
    assert.equal(result.unsupported, flag === false ? 0 : 1);
  }
});
