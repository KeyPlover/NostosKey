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
test("Bitwarden only accepts supported logins without reprompt", () => {
  const result = parse(
    "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n" +
      "Group,,login,Example,,,0,,trial,sample,\n,,login,Second,,,1,,trial,sample,\n,,note,Third,,,0,,,,",
    [],
  );
  assert.equal(result.ready[0].tag, "Group");
  assert.equal(result.unsupported, 2);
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
