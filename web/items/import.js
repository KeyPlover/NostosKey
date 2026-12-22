// Only fixed guidance reaches the UI. Never render parser or file-system errors.
const importGuidance = new Map([
  ["size", "File exceeds 2 MiB. Choose a smaller synthetic export."],
  ["count", "Limit exceeded. Choose at most 500 records and 500 folders per export."],
  ["empty", "No records found. Choose an export containing test items."],
  ["encoding", "Choose a UTF-8 export. Check the encoding in the source application."],
  ["archive", "Archives cannot be opened here. Try a sample above without extracting any files."],
  ["1pux", "Archives in 1PUX format cannot be opened here. Try a simulated export.data file without unpacking your vault."],
  ["kdbx", "KeePass databases cannot be opened here. Try a KeePassXC CSV sample without exporting your database."],
  ["kdb", "KeePass databases cannot be opened here. Try a KeePass CSV sample without exporting your database."],
  ["encrypted", "Encrypted JSON is unsupported. Try the Bitwarden sample without exporting your vault."],
  ["private", "Choose one 1Password account with a single Private vault."],
  ["shared", "Shared exports are unsupported. Choose a personal test vault."],
  ["tab", "Tab-separated files are unsupported. Choose a comma-separated UTF-8 test export."],
  ["semicolon", "Semicolon-separated files are unsupported. Choose a comma-separated UTF-8 test export."],
  ["header", "Unrecognized CSV columns. Keep the original header row from a supported exporter."],
  ["blank", "CSV header has a blank column name. Choose an original test export with named columns."],
  ["duplicate", "CSV header has a repeated column name. Choose a fresh export with unique columns."],
  ["repeated", "CSV contains another header row. Choose one original test export at a time."],
  ["ambiguous", "CSV header matches multiple export formats. Choose one original test export at a time."],
  ["nul", "CSV contains a null character. Choose a fresh UTF-8 test export."],
  ["wide", "CSV supports up to 64 columns. Check the original export format."],
  ["quotes", "Cannot read this CSV. Check quoting and separators."],
  ["escape", "Cannot read this KeePass escape sequence. Check the original CSV format choice."],
  ["columns", "The number of CSV fields differs from the header. Check quoting and separators."],
  ["json", "Cannot read this JSON. Choose Bitwarden personal JSON or 1Password export.data."],
]);

class ImportProblem extends Error {
  constructor(code, record, expected, actual) {
    super();
    this.code = code;
    // Keep diagnostics numeric. Never attach a source row to an error.
    if (Number.isInteger(record) && record >= 0 && record <= 501) this.record = record;
    if ([expected, actual].every(n => Number.isInteger(n) && n > 0 && n <= 64)) {
      this.expected = expected;
      this.actual = actual;
    }
  }
}

function importMessage(error) {
  if (!(error instanceof ImportProblem) || !importGuidance.has(error.code))
    return "Cannot read this export. Check the file format and CSV quoting.";
  const where = error.record === undefined ? "" :
    error.record === 0 ? "Header · " : `Record ${error.record} · `;
  if (error.code === "columns" && error.actual)
    return where + `Found ${error.actual} field${error.actual === 1 ? "" : "s"}. The header has ${error.expected}. Check quoting and separators.`;
  return where + importGuidance.get(error.code);
}

function importIdentity(i) {
  return i.kind === "note"
    ? JSON.stringify(["note", i.title, i.tag || "", i.notes || ""])
    : JSON.stringify([
        i.kind || "login",
        i.title,
        i.username || "",
        i.site || "",
      ]);
}

// Reordering websites or note tags must not duplicate a reimported item.
// Compare complete sets in addition to the original primary value.
function importKeys(item) {
  const keys = [importIdentity(item)];
  if (item.kind === "note" && item.tags?.length > 1) {
    const tags = [...new Set(item.tags)].sort();
    keys.push(JSON.stringify(["note", item.title, tags, item.notes || ""]));
  }
  if (item.kind !== "note" && item.sites?.length > 1) {
    const urls = [...new Set(item.sites.map(s => s.url))].sort();
    keys.push(JSON.stringify([item.kind || "login", item.title, item.username || "", urls]));
  }
  return keys;
}

const passwordConflict = "Matching login with a different password. Review the original before migrating.";

const detailConflict = "Matching item with different details. Review the original before migrating.";

function importDetails(item) {
  const sites = item.sites ?? (item.site ? [{ url: item.site }] : []);
  return JSON.stringify([
    item.notes || "",
    item.tags ?? (item.tag ? [item.tag] : []),
    !!item.favorite,
    sites.map(s => [s.url, s.match ?? null]),
    (item.custom || []).map(f => [f.type, f.name, f.value]),
  ]);
}

// A symbol keeps navigation targets out of serialized skip reports.
const savedTarget = Symbol("saved match");
// Only compare secrets in memory. Report record numbers, never values.
function importMatches(existing) {
  const seen = new Map();
  function remember(item, source) {
    const password = item.password ?? "";
    const details = importDetails(item);
    for (const key of importKeys(item)) {
      if (!seen.has(key)) seen.set(key, { source, passwords: new Map(), id: item.id });
      else seen.get(key).id = null; // More than one saved item has this key.
      const { passwords } = seen.get(key);
      if (!passwords.has(password)) passwords.set(password, new Set());
      passwords.get(password).add(details);
    }
  }
  // A key is owned by either the vault or one earlier ready row. A login
  // with multiple keys can match both, or two different source rows.
  existing.forEach(item => remember(item, null));
  return (item, record) => {
    const matches = importKeys(item).map(key => seen.get(key)).filter(Boolean);
    if (!matches.length) {
      remember(item, record);
      return "";
    }
    const variants = matches.map(({ passwords }) => passwords.get(item.password ?? "")).filter(Boolean);
    const sources = [...new Set(matches.map(match => match.source))];
    const reason = matchReason(item, variants);
    const result = { matching: true, sources, reason };
    const saved = new Set(matches.filter(m => m.source === null).map(m => m.id));
    const [target] = saved;
    if (saved.size === 1 && target) result[savedTarget] = target;
    // Two lookup keys can point to the same details. Only explain differences
    // when the comparison is unambiguous. Never display field names from a file.
    if (reason === detailConflict && variants.length && variants.every(set => set.size === 1)) {
      const [reference] = variants[0];
      if (variants.every(set => set.has(reference))) {
        const previous = JSON.parse(reference);
        const incoming = JSON.parse(importDetails(item));
        const labels = ["notes", "tags", "favorite status", "websites or matching rules", "custom fields"];
        result.differences = labels.filter((_, i) =>
          JSON.stringify(previous[i]) !== JSON.stringify(incoming[i]));
      }
    }
    return result;
  };
  function matchReason(item, variants) {
    if (!variants.length && item.kind !== "note") return passwordConflict;
    const details = importDetails(item);
    if (!variants.some(values => values.has(details))) return detailConflict;
    return item.kind === "note"
      ? "Matching note title, tag and text"
      : "Matching title, username and website";
  }
}

// Only fixed field labels and supported limits belong in the skip report.
function importLimit({ title, username, password, site, notes, tag }) {
  for (const [label, value, max] of [
    ["Title", title, 100],
    ["Username", username, 180],
    ["Password", password, 256],
    ["Website", site, 500],
    ["Notes", notes, 2000],
    ["Tag or folder", tag, 40],
  ]) {
    if (typeof value === "string" && value.length > max)
      return label + " exceeds the limit of " + max + " characters";
  }
  return "";
}

const validImportText = (s, max, multiline = false) =>
  typeof s === "string" &&
  s.length <= max &&
  !/[\0\uD800-\uDFFF]/u.test(s) &&
  (multiline || !/[\r\n]/.test(s));
const hasImportExtras = (object, allowed) =>
  Object.entries(object).some(
    ([key, value]) =>
      !allowed.includes(key) &&
      value != null &&
      value !== "" &&
      !(Array.isArray(value) && !value.length),
  );

// Only record numbers survive the parser, never the history entries.
function acceptCurrentOnly(result, record, currentOnly) {
  result.historyRecords.add(record);
  if (currentOnly === true) return true;
  result.skipped.push({
    record, reason: "Contains previous passwords. Choose current passwords only to review this login.",
  });
  result.unsupported++;
  return false;
}

// Flatten named sections into custom field labels. Reject the entire login
// if even one field cannot retain its value and visibility.
function onePasswordFields(sections) {
  if (sections == null) return [];
  if (!Array.isArray(sections) || sections.length > 32) return null;
  const custom = [];
  for (const section of sections) {
    if (!Array.isArray(section?.fields) ||
        !validImportText(section.title ?? "", 80) ||
        hasImportExtras(section, ["name", "title", "fields"]) ||
        (!section.fields.length && section.title)) return null;
    for (const field of section.fields) {
      if (custom.length >= 32 || !validImportText(field?.title, 80) ||
          !field.title.trim() || !field.value || typeof field.value !== "object" ||
          Object.keys(field.value).length !== 1 ||
          (field.guarded != null && field.guarded !== false) ||
          (field.multiline != null && field.multiline !== false) ||
          hasImportExtras(field, ["id", "title", "value", "indexAtSource",
            "guarded", "multiline", "dontGenerate", "inputTraits"])) return null;
      const [key] = Object.keys(field.value);
      if (key !== "string" && key !== "concealed") return null;
      const value = field.value[key];
      const name = section.title ? section.title + " · " + field.title : field.title;
      if (!validImportText(value, 500) || !validImportText(name, 80) ||
          ["KeyPlover template", "KeyPlover tag"].includes(name.trim())) return null;
      custom.push({ name, value, type: key === "concealed" ? 1 : 0 });
    }
  }
  return custom;
}

// Standalone export.data only. Never unpack archives or combine vaults.
function onePasswordItems(data, existing, currentOnly, keepLabels) {
  const account = data.accounts?.[0];
  const vault = account?.vaults?.[0];
  if (!Array.isArray(data.accounts) || data.accounts.length !== 1 ||
      !Array.isArray(account?.vaults) || account.vaults.length !== 1 ||
      vault?.attrs?.type !== "P" || !Array.isArray(vault.items) ||
      hasImportExtras(data, ["accounts"]) ||
      hasImportExtras(account, ["attrs", "vaults"]) ||
      hasImportExtras(vault, ["attrs", "items"]))
    throw new ImportProblem("private");
  if (!vault.items.length) throw new ImportProblem("empty");
  if (vault.items.length > 500) throw new ImportProblem("count");
  const match = importMatches(existing);
  const result = {
    source: "1Password data", historyRecords: new Set(), labelRecords: new Set(),
    ready: [], skipped: [], duplicates: 0, unsupported: 0,
  };
  for (const [i, record] of vault.items.entries()) {
    const skip = reason => {
      result.skipped.push({ record: i + 1, reason });
      result.unsupported++;
    };
    const info = record?.overview;
    const details = record?.details;
    const note = record?.categoryUuid === "003";
    const standalone = record?.categoryUuid === "005";
    const login = record?.categoryUuid === "001";
    if (record?.state !== "active") {
      skip(record?.state === "archived" ? "Archived entry" : "Missing or unsupported item state");
      continue;
    }
    if (!note && !standalone && !login) {
      skip("Unsupported item type");
      continue;
    }
    if (!info || !details) {
      skip("Missing item overview or details");
      continue;
    }
    if ((login || details.loginFields != null) && !Array.isArray(details.loginFields)) {
      skip("Invalid form fields");
      continue;
    }
    if (standalone && (typeof details.password !== "string" || !details.password ||
        (details.loginFields != null && (!Array.isArray(details.loginFields) || details.loginFields.length)))) {
      skip("Missing password or conflicting form fields");
      continue;
    }
    if (note && (hasImportExtras(details, ["notesPlain"]) ||
        hasImportExtras(info, ["title", "subtitle", "tags"]) ||
        typeof details.notesPlain !== "string" || !details.notesPlain.trim())) {
      skip("Expected a text-only secure note");
      continue;
    }
    if (hasImportExtras(record, ["uuid", "favIndex", "createdAt", "updatedAt",
          "state", "categoryUuid", "overview", "details"]) ||
        hasImportExtras(info, ["title", "subtitle", "url", "urls", "tags", "ps", "pbe", "pgrng"]) ||
        hasImportExtras(details, [standalone ? "password" : "loginFields", "notesPlain", "passwordHistory", "sections"])) {
      skip("Contains attachments or other unsupported data");
      continue;
    }
    const fields = new Map();
    const validForm = (details.loginFields ?? []).every(field => {
      if (typeof field?.value !== "string" ||
          hasImportExtras(field, ["id", "name", "fieldType", "type", "designation", "value"]))
        return false;
      const key = field.designation;
      const type = field.fieldType ?? field.type;
      if (field.type != null && field.type !== type) return false;
      // Web Form Details can include empty controls alongside the login.
      // Never infer a username from a name, type or position.
      const text = ["T", "E", "TEL", "N", "U"].includes(type);
      if (key == null || key === "") return text && field.value === "";
      if (fields.has(key) || !(key === "username" ? text : key === "password" && type === "P"))
        return false;
      fields.set(key, field.value);
      return true;
    });
    if (login && (!fields.size || !validForm)) {
      skip("Ambiguous or unsupported form fields");
      continue;
    }
    const title = info.title, notes = details.notesPlain ?? "";
    const username = fields.get("username") ?? "";
    const password = standalone ? details.password : fields.get("password") ?? "";
    const limit = importLimit({ title, username, password, notes });
    if (limit || !validImportText(title, 100) || !title.trim() ||
        !validImportText(notes, 2000, true) || !validImportText(username, 180) ||
        !validImportText(password, 256) || (!note && !username && !password) ||
        !Number.isSafeInteger(record.favIndex) || record.favIndex < 0) {
      skip(limit || "Unsupported item value");
      continue;
    }
    const tags = info.tags ?? [];
    if (!Array.isArray(tags) || tags.length > 32 || new Set(tags).size !== tags.length ||
        tags.some(tag => !validImportText(tag, 40) || !tag.trim())) {
      skip("Expected up to 32 distinct tags of up to 40 characters");
      continue;
    }
    const primary = info.url ?? "", urls = info.urls ?? [];
    if (!validImportText(primary, 500) || (primary && !primary.trim()) ||
        !Array.isArray(urls) || urls.length > 32 ||
        urls.some(u => !validImportText(u?.url, 500) || !u.url.trim() ||
          !validImportText(u.label ?? "", 500) || hasImportExtras(u, ["url", "label"]))) {
      skip("Invalid website or label");
      continue;
    }
    const sites = urls.map(({ url }) => ({ url, match: null }));
    if (primary && primary !== sites[0]?.url) {
      if (sites.length === 32 || sites.some(s => s.url === primary)) {
        skip("Too many websites or inconsistent primary website");
        continue;
      }
      sites.unshift({ url: primary, match: null });
    }
    const custom = onePasswordFields(details.sections);
    if (!custom) {
      skip("Unsupported section or custom field");
      continue;
    }
    // Retain labels as hidden snapshots, never as URL matching instructions.
    const labels = [];
    for (const [index, site] of urls.entries()) {
      if (!site.label) continue;
      const number = index + 1 + sites.length - urls.length;
      labels.push({ type: 1, name: "Imported website " + number + " label", value: site.label });
    }
    if (labels.length) {
      if (custom.length + labels.length > 32 ||
          labels.some(label => custom.some(field => field.name.trim() === label.name))) {
        skip("Website labels exceed the custom field limit or conflict with a field name");
        continue;
      }
      result.labelRecords.add(i + 1);
      if (keepLabels !== true) {
        skip("Labeled websites. Choose hidden website labels to review this item.");
        continue;
      }
      custom.push(...labels);
    }
    const history = details.passwordHistory;
    if (history != null && (!Array.isArray(history) || (history.length && (
      !password || history.some(change =>
        typeof change?.value !== "string" ||
        !Number.isSafeInteger(change.time) || change.time < 0 ||
        Object.keys(change).some(key => key !== "value" && key !== "time"))
    )))) {
      skip("Unsupported password history");
      continue;
    }
    if (history?.length && !acceptCurrentOnly(result, i + 1, currentOnly)) continue;
    const item = {
      kind: note ? "note" : "login", title, username, password, notes, tags, tag: tags[0] || "",
      sites, site: sites[0]?.url || "", favorite: record.favIndex > 0,
      custom, updated: new Date().toISOString(),
    };
    const conflict = match(item, i + 1);
    if (conflict) {
      result.skipped.push({ record: i + 1, ...conflict });
      result.duplicates++;
    } else result.ready.push(item);
  }
  return result;
}

// Accept plain personal exports only. Discard source IDs and report unsupported
// records without disclosing any source values or user-defined field names.
function jsonItems(text, existing, currentOnly, keepLabels) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportProblem("json");
  }
  if (data?.encrypted === true) throw new ImportProblem("encrypted");
  if (data?.organizationId || data?.collections?.length) throw new ImportProblem("shared");
  if (data && Object.hasOwn(data, "accounts")) return onePasswordItems(data, existing, currentOnly, keepLabels);
  if (data?.items?.length > 500 || data?.folders?.length > 500)
    throw new ImportProblem("count");
  if (Array.isArray(data?.items) && !data.items.length)
    throw new ImportProblem("empty");
  if (
    data?.encrypted !== false ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.folders)
  )
    throw new ImportProblem("json");
  const folders = new Map();
  for (const folder of data.folders) {
    if (
      !validImportText(folder?.id, 128) ||
      !folder.id ||
      folders.has(folder.id) ||
      !validImportText(folder.name, 1024)
    )
      throw Error();
    folders.set(folder.id, folder.name);
  }
  const match = importMatches(existing);
  const result = {
    source: "Bitwarden JSON",
    historyRecords: new Set(),
    ready: [],
    skipped: [],
    duplicates: 0,
    unsupported: 0,
  };
  for (const [i, record] of data.items.entries()) {
    const skip = (reason) => {
      result.skipped.push({ record: i + 1, reason });
      result.unsupported++;
    };
    const note = record?.type === 2;
    const payload = note ? record.secureNote : record?.login;
    if (
      (!note && record?.type !== 1) ||
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      (note &&
        ((payload.type !== undefined && payload.type !== 0) ||
          hasImportExtras(payload, ["type"])))
    ) {
      skip("Unsupported item type or format");
      continue;
    }
    const login = note ? {} : payload;
    if (record.organizationId || record.collectionIds?.length) {
      skip("Shared entry");
      continue;
    }
    if (record.deletedDate) {
      skip("Deleted entry");
      continue;
    }
    if (record.reprompt != null && record.reprompt !== 0) {
      skip("Requires password confirmation");
      continue;
    }
    const passkey = login.fido2Credentials?.length;
    if (login.totp || passkey) {
      skip(login.totp && passkey ? "Contains a one-time code and passkey"
        : passkey ? "Contains a passkey" : "Contains a one-time code");
      continue;
    }
    const history = record.passwordHistory;
    if (history != null && (!Array.isArray(history) || (history.length && (
      note || !login.password || history.some(change =>
        typeof change?.password !== "string" ||
        (change.lastUsedDate != null && typeof change.lastUsedDate !== "string") ||
        hasImportExtras(change, ["password", "lastUsedDate"]))
    )))) {
      skip("Unsupported password history");
      continue;
    }
    if (
      hasImportExtras(record, [
        "passwordHistory",
        "id",
        "type",
        "name",
        note ? "secureNote" : "login",
        "notes",
        "favorite",
        "fields",
        "folderId",
        "creationDate",
        "revisionDate",
        "reprompt",
      ]) ||
      hasImportExtras(login, [
        "username", "password", "uris", "passwordRevisionDate",
        ...(login.httpAuthenticationEnabled === false ? ["httpAuthenticationEnabled"] : []),
      ])
    ) {
      skip("Additional populated fields or history");
      continue;
    }
    const custom = record.fields ?? [];
    if (
      !Array.isArray(custom) ||
      custom.length > 32 ||
      custom.some(
        (f) =>
          ![0, 1].includes(f?.type) ||
          !validImportText(f.name, 80) ||
          !f.name.trim() ||
          ["KeyPlover template", "KeyPlover tag"].includes(f.name.trim()) ||
          !validImportText(f.value ?? "", 500) ||
          hasImportExtras(f, ["name", "value", "type"]),
      )
    ) {
      skip("Unsupported custom field");
      continue;
    }
    const title = record.name,
      username = login.username ?? "",
      password = login.password ?? "",
      notes = record.notes ?? "",
      tag = record.folderId == null ? "" : folders.get(record.folderId),
      uris = login.uris ?? [];
    const limit = importLimit({ title, username, password, notes, tag });
    if (limit) {
      skip(limit);
      continue;
    }
    if (
      !validImportText(title, 100) ||
      !title.trim() ||
      !validImportText(username, 180) ||
      !validImportText(password, 256) ||
      !validImportText(notes, 2000, true) ||
      !validImportText(tag, 40) ||
      typeof (record.favorite ?? false) !== "boolean"
    ) {
      skip("Unsupported field value, length or folder");
      continue;
    }
    if (!Array.isArray(uris) || uris.length > 32) {
      skip("Expected a list of up to 32 websites");
      continue;
    }
    const websiteLimit = uris.map(u => importLimit({ site: u?.uri })).find(Boolean);
    if (websiteLimit) {
      skip(websiteLimit);
      continue;
    }
    if (
      uris.some(
        (u) =>
          !validImportText(u?.uri, 500) ||
          !u.uri.trim() ||
          hasImportExtras(u, ["uri", "match"]) ||
          (u.match != null && ![0, 1, 2, 3, 4, 5].includes(u.match)),
      )
    ) {
      skip("Unsupported website or matching rule");
      continue;
    }
    if (history?.length && !acceptCurrentOnly(result, i + 1, currentOnly)) continue;
    const sites = uris.map((u) => ({ url: u.uri, match: u.match ?? null }));
    const item = {
      kind: note ? "note" : "login",
      title,
      username,
      password,
      notes,
      tag,
      custom: custom.map((f) => ({
        type: f.type,
        name: f.name,
        value: f.value ?? "",
      })),
      sites,
      site: sites[0]?.url || "",
      favorite: record.favorite ?? false,
      updated: new Date().toISOString(),
    };
    const conflict = match(item, i + 1);
    if (conflict) {
      result.skipped.push({ record: i + 1, ...conflict });
      result.duplicates++;
      continue;
    }
    result.ready.push(item);
  }
  return result;
}

// Parse a bounded, UTF-8 CSV in memory. Never include source values in errors.
function classicEscapes(text) {
  // The parser skips empty records, including rows of quoted empty fields.
  // They must never hide an ambiguous password from the format chooser.
  return /^\uFEFF?[\r\n,"]*"Account","Login Name","Password","Web Site","Comments"[\r\n]/i.test(text) &&
    text.includes("\\");
}

function importRows(text, existing, dialect = "", currentOnly = false, splitTags = false, keepLabels = false) {
  text = text.replace(/^\uFEFF/, "");
  const classic = dialect === "classic";
  if (classicEscapes(text) ? !["classic", "standard"].includes(dialect) : dialect)
    throw Error();
  if (text.trimStart().startsWith("{")) return jsonItems(text, existing, currentOnly, keepLabels);
  // Diagnose common alternate delimiters without guessing how to parse values.
  const firstLine = /^[^\r\n]*/.exec(text.trimStart())[0];
  if (!firstLine.includes(",")) {
    if (firstLine.split(";", 4).length === 4) throw new ImportProblem("semicolon");
    if (firstLine.split("\t", 4).length === 4) throw new ImportProblem("tab");
  }
  const rows = [];
  let row = [],
    value = "",
    quoted = false,
    closed = false;
  function endField() {
    if (classic && !closed && (row.length || value)) throw new ImportProblem("quotes", rows.length);
    if (row.length >= 64) throw new ImportProblem("wide", rows.length);
    row.push(value);
    value = "";
    closed = false;
  }
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (ch === "\0") throw new ImportProblem("nul", rows.length);
    if (quoted) {
      if (ch === undefined) throw new ImportProblem("quotes", rows.length);
      if (classic && ch === "\\") {
        const next = text[++i];
        if (next !== "\\" && next !== '"') throw new ImportProblem("escape", rows.length);
        value += next;
      } else if (ch !== '"') value += ch;
      else if (!classic && text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ",") {
      if (classic && !closed) throw new ImportProblem("quotes", rows.length);
      endField();
    } else if (ch === "\n" || ch === "\r" || ch === undefined) {
      endField();
      if (row.some(Boolean)) rows.push(row);
      if (rows.length > 501) throw new ImportProblem("count");
      row = [];
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else if (closed) throw new ImportProblem("quotes", rows.length);
    else if (ch === '"') {
      if (value) throw new ImportProblem("quotes", rows.length);
      quoted = true;
    } else if (classic) throw new ImportProblem("quotes", rows.length);
    else value += ch;
  }
  if (rows.length < 2) throw new ImportProblem("empty");
  const header = rows.shift().map((x) => x.trim().toLowerCase());
  if (header.includes("collections")) throw new ImportProblem("shared");
  if (header.includes("")) throw new ImportProblem("blank");
  if (new Set(header).size !== header.length) throw new ImportProblem("duplicate");
  // These two layouts share title, username, password and URL. Classify
  // their distinguishing columns before considering any row values.
  const onePassword = header.includes("tags") || header.includes("otpauth");
  const keepassXC = ["group", "totp", "icon", "last modified", "created"]
    .some(key => header.includes(key));
  const formats = [
    [
      "Bitwarden",
      [
        "name",
        "login_username",
        "login_password",
        "login_uri",
        "notes",
        "folder",
        "favorite",
        "type",
      ],
    ],
    [
      "1Password",
      ["title", "username", "password", "url", "notes", "tags", "favorite"],
    ],
    [
      "KeePass",
      ["account", "login name", "password", "web site", "comments", "group"],
    ],
    ["KeePass", ["title", "user name", "password", "url", "notes", "group"]],
    ["KeePassXC", ["title", "username", "password", "url", "notes", "group"]],
  ];
  const candidates = formats.filter(
    ([source, keys]) =>
      keys.slice(0, 4).every((k) => header.includes(k)) &&
      (source !== "1Password" || onePassword) &&
      (source !== "KeePassXC" || !onePassword || keepassXC),
  );
  if (!candidates.length) throw new ImportProblem("header");
  if (candidates.length > 1) throw new ImportProblem("ambiguous");
  const [source, keys] = candidates[0];
  // KeePassXC exports these metadata columns by default. They do not map
  // to editable vault fields. Never exempt arbitrary extra columns.
  const metadata = source === "KeePassXC"
    ? ["icon", "last modified", "created"]
    : [];
  const match = importMatches(existing);
  const result = {
    source,
    ready: [],
    duplicates: 0,
    unsupported: 0,
    skipped: [],
  };
  for (const [index, fields] of rows.entries()) {
    if (fields.length !== header.length) throw new ImportProblem("columns", index + 1, header.length, fields.length);
    // A pasted second export may have the same width but put its password
    // under the original title column. Check every supported core layout.
    const names = new Set(fields.map(field => field.trim().toLowerCase()));
    if (formats.some(([, columns]) => columns.slice(0, 4).every(name => names.has(name))))
      throw new ImportProblem("repeated", index + 1);
    const [title, username, password, site, notes, tag, favorite, type] =
      keys.map((k) => fields[header.indexOf(k)] || "");
    const get = (name) => fields[header.indexOf(name)];
    // CSV cannot distinguish a comma in a tag from a list separator.
    // Only reinterpret the Tags column when explicitly requested for this file.
    const hasList = source === "1Password" && tag.includes(",");
    if (hasList) result.tagChoice = true;
    const tags = hasList && splitTags === true
      ? tag.split(",", 33).map(part => part.trim()) : null;
    const limit = importLimit({ title, username, password, site, notes, tag: tags ? "" : tag });
    let reason;
    const note = source === "Bitwarden" && type === "note";
    if (note && (username || password || site))
      reason = "Note contains login fields";
    else if (!note && type && type !== "login")
      reason = "Unsupported item type";
    else if (!title.trim()) reason = "Missing title";
    else if (get("otpauth") || get("login_totp") || get("totp"))
      reason = "Contains a one-time code";
    else if (
      source === "Bitwarden" &&
      get("reprompt") &&
      get("reprompt") !== "0"
    )
      reason = "Requires password confirmation";
    else if (
      source === "1Password" &&
      get("archived") &&
      !/^(0|false|no)$/i.test(get("archived"))
    )
      reason = "Archived entry";
    else if (source === "Bitwarden" && site.includes(","))
      reason = "Website list cannot be separated safely";
    else if (tags && (tags.length > 32 || new Set(tags).size !== tags.length ||
        tags.some(part => !part || !validImportText(part, 40))))
      reason = "Expected up to 32 distinct nonempty tags of up to 40 characters";
    else if (limit) reason = limit;
    else if (
      !/^(?:0|1|true|false|yes|no)?$/i.test(favorite || "") ||
      [title, username, password, site, tag].some((x) => /[\r\n]/.test(x))
    )
      reason = "Unsupported field format";
    else if (
      fields.some(
        (x, n) =>
          x &&
          !keys.includes(header[n]) &&
          !metadata.includes(header[n]) &&
          !(source === "Bitwarden" && header[n] === "reprompt") &&
          !(source === "1Password" && header[n] === "archived"),
      )
    )
      reason = "Additional populated fields";
    if (reason) {
      result.skipped.push({ record: index + 1, reason });
      result.unsupported++;
      continue;
    }
    const item = {
      kind: note ? "note" : "login",
      title,
      username,
      password,
      site,
      notes,
      ...(tags ? { tags, tag: tags[0] } : { tag }),
      favorite: /^(?:1|true|yes)$/i.test(favorite || ""),
      updated: new Date().toISOString(),
    };
    const conflict = match(item, index + 1);
    if (conflict) {
      result.skipped.push({ record: index + 1, ...conflict });
      result.duplicates++;
      continue;
    }
    result.ready.push(item);
  }
  return result;
}

// Exercise the real parser and review path without a plaintext file on disk.
function sampleExport(source) {
  const password = crypto.randomUUID();
  const url = "https://demo.test";
  if (source === "Bitwarden")
    return JSON.stringify({
      encrypted: false,
      folders: [],
      items: [
        {
          type: 1,
          name: "Bitwarden demo",
          favorite: true,
          login: { username: "trial", password, uris: [
            { uri: url, match: 3 },
            { uri: "https://secondary.demo.test/team", match: 5 },
          ] },
        },
        { type: 2, name: "Demo memo", notes: "Sample text", secureNote: { type: 0 } },
      ],
    });
  if (source === "1Password data") {
    const login = {
      categoryUuid: "001", state: "active", favIndex: 1,
      overview: {
        title: "Private login demo", tags: ["Demo", "Work/Trial"], url,
        urls: [{ url }, { url: "https://alternate.demo.test" }],
      },
      details: {
        loginFields: [
          { designation: "username", fieldType: "T", value: "trial" },
          { designation: "password", fieldType: "P", value: password },
        ],
        notesPlain: "A private vault example",
        sections: [{ title: "Travel", fields: [
          { title: "Label", value: { string: "Demo text" } },
          { title: "Reference", value: { concealed: crypto.randomUUID() } },
        ] }],
      },
    };
    const archived = { ...login, state: "archived" };
    const note = {
      categoryUuid: "003", state: "active", favIndex: 0,
      overview: { title: "Private note demo", tags: ["Demo"] },
      details: { notesPlain: "A sample travel list\nNotebook and charger" },
    };
    const standalone = {
      categoryUuid: "005", state: "active", favIndex: 0,
      overview: { title: "Private password demo" },
      details: { password: crypto.randomUUID() },
    };
    const vault = { attrs: { type: "P" }, items: [login, archived, note, standalone] };
    return JSON.stringify({ accounts: [{ vaults: [vault] }] });
  }
  if (source === "1Password")
    return (
      "Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n" +
      `1Password demo,${url},trial,${password},,1,0,Demo,"A sample, with punctuation"`
    );
  if (source === "Bitwarden CSV")
    return [
      "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp",
      `Team,1,login,CSV login demo,Sample text,,0,https://csv.demo.test,trial,${password},`,
      'Team,0,note,CSV note demo,"Sample, with punctuation",,0,,,,',
    ].join("\n");
  if (source === "KeePassXC")
    return [
      '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"',
      `"Root/Work","Work demo","trial","${password}","https://work.demo.test","Line one\nLine two","","1","2025-01-02T03:04:05Z","2024-01-01T00:00:00Z"`,
      `"Root/Home","Home demo","trial","${crypto.randomUUID()}","https://home.demo.test","Sample text","","2","",""`,
    ].join("\n");
  if (source === "KeePass")
    return (
      "Account,Login Name,Password,Web Site,Comments\n" +
      `KeePass demo,trial,${password},${url},Sample text`
    );
  throw Error();
}

// Compare the selected fields after the normal encrypted save and vault read.
// No source content is retained for retries.
function verifiedImports(entries, ids, current, mismatches = []) {
  const byId = new Map(current.map(item => [item.id, item]));
  let verified = 0;
  for (const [index, entry] of entries.entries()) {
    const item = byId.get(ids[index]);
    byId.delete(ids[index]);
    if (item && importIdentity(item) === importIdentity(entry) &&
        (item.password ?? "") === (entry.password ?? "") &&
        importDetails(item) === importDetails(entry)) verified++;
    else mismatches.push(index);
  }
  return verified;
}

// Only counts and file positions survive a failed attempt. Never store item values.
function recordRanges(numbers) {
  const ranges = [];
  for (let n = 0; n < numbers.length; n++) {
    const start = numbers[n];
    while (numbers[n + 1] === numbers[n] + 1) n++;
    ranges.push(start === numbers[n] ? String(start) : start + "–" + numbers[n]);
  }
  return ranges.join(", ");
}
function unattempted(numbers) {
  return numbers.length ? `<p>File records not attempted · ${esc(recordRanges(numbers))}</p>` : "";
}
let interruptedImport = null;
// Keep the unresolved state visible if the dialog is dismissed. Reopening
// only shows the existing report. A successful refresh rebuilds the shell.
function showImportReminder() {
  const button = $('aside [data-a="import"]');
  if (!button || $("#import-reminder")) return;
  button.textContent = "Review interrupted import";
  const reminder = document.createElement("button");
  reminder.id = "import-reminder";
  reminder.className = "border";
  reminder.textContent = "Check your last import";
  reminder.onclick = () => {
    if (!busy && interruptedImport) openImport(generation);
  };
  $(".item-status").before(reminder);
}
function reviewInterruption(run) {
  showImportReminder();
  $(".split").classList.remove("viewing");
  const { saved, total, verified, uncertain, remaining, changed } = interruptedImport;
  const mismatch = verified !== undefined;
  modal.innerHTML = `<section class="migration">
    <h2 id="import-title">${mismatch ? "Check your imported items" : saved === total ? "Vault refresh failed" : "Import interrupted"}</h2>
    <p role="status">${saved} of ${total} saves confirmed.</p>
    <p>${mismatch ? `Only ${verified} of ${total} items matched after reading the vault. Keep your original vault intact and review Last import.` :
      saved === total ? "The vault could not be checked after saving." : "The last attempted item may also have been saved."}
    Refresh to check all items before importing again. Refreshing does not retry any saves.</p>
    ${uncertain ? `<p>File record ${esc(String(uncertain))} has an unknown save status. Check it before retrying.</p>` : ""}
    ${mismatch ? `<p>File records to verify · ${esc(recordRanges(changed))}</p>` : ""}
    ${unattempted(remaining)}
    <p class="error" role="alert"></p>
    <div class="actions"><button data-a="cancel">Close</button><button class="primary" id="review-import">Refresh vault</button></div>
  </section>`;
  const retry = $("#review-import");
  retry.onclick = async () => {
    if (busy || run !== generation) return;
    busy = retry.disabled = true;
    try {
      await refresh(run, true);
      if (run !== generation) return;
      closeEditor();
      toast("Vault refreshed. Review all items before importing again.");
    } catch {
      if (run === generation)
        $(".migration .error").textContent = "Refresh failed. Check your connection and try again.";
    } finally {
      if (run === generation) busy = retry.disabled = false;
    }
  };
  if (!modal.open) modal.showModal();
  retry.focus();
}

const exportLimits = new Map([
  ["1Password", "1Password CSV omits custom fields, security questions and linked items."],
  ["Bitwarden", "Bitwarden CSV omits cards, identities, passkeys and SSH keys. Trash and Sends are excluded."],
  ["Bitwarden JSON", "Bitwarden excludes trash and Sends from personal exports."],
]);

const importCoverage = new Map([
  ["1Password data", "Single Private vault only. Password items become logins with a blank username. Text-only secure notes and active logins with basic username and password fields, websites, tags and notes. Website labels require opting into hidden fields. Text and concealed fields use section titles as label prefixes. Previous passwords never transfer."],
  ["1Password", "1Password CSV covers Login and Password items only. Passkeys and linked items are absent. Rows with one-time codes are skipped."],
  ["Bitwarden", "CSV supports one website per login here. For multiple websites or supported custom fields, try a synthetic personal JSON export."],
  ["Bitwarden JSON", "Only personal logins and secure notes are supported. Attachments, passkeys and password histories are outside this import."],
  ["KeePass", "This CSV import reads login fields, comments and groups. It cannot restore attachments or entry history from a KeePass database."],
  ["KeePassXC", "Groups become tags. Source icons and timestamps are omitted. Rows containing one-time codes are skipped."],
]);

// Reject the whole filter if any part is invalid. File numbers remain stable
// across skipped entries and overlapping ranges never select an item twice.
function recordNumbers(term) {
  // A complete list of 500 positions fits. Reject longer input as a whole
  // instead of letting an input maxlength silently cut a pasted record.
  if (term.length > 4096) return null;
  const numbers = new Set();
  for (const part of term.split(",")) {
    const range = /^([1-9]\d{0,2})(?:\s*[-–]\s*([1-9]\d{0,2}))?$/.exec(part.trim());
    if (!range) return null;
    const start = Number(range[1]), end = Number(range[2] ?? start);
    if (start > end || end > 500) return null;
    for (let n = start; n <= end; n++) numbers.add(n);
  }
  return numbers;
}

// Advisory only. A matching account on a different path may be intentional.
// Index ready rows by exact username and literal hostname. Keep values out of
// the review labels and never compare passwords for this check.
function accountOverlaps(ready, active) {
  const users = new Map(), file = new Set(), vault = new Set();
  for (const entry of ready) {
    if (!exactUsername(entry, "")) continue;
    const hosts = users.get(entry.username) || new Map();
    for (const site of websites(entry)) {
      const host = literalHostname(site);
      if (!host) continue;
      const rows = hosts.get(host) || new Set();
      rows.add(entry);
      hosts.set(host, rows);
    }
    users.set(entry.username, hosts);
  }
  for (const hosts of users.values())
    for (const rows of hosts.values())
      if (rows.size > 1) for (const entry of rows) file.add(entry);
  for (const item of active) {
    const hosts = users.get(item.username);
    if (!hosts || !exactUsername(item, "")) continue;
    for (const site of websites(item)) {
      const host = literalHostname(site);
      const rows = hosts.get(host);
      if (!rows) continue;
      for (const entry of rows) vault.add(entry);
      hosts.delete(host);
    }
  }
  const labels = new Map();
  for (const entry of ready) {
    if (vault.has(entry))
      labels.set(entry, file.has(entry) ? "Similar login in vault and file" : "Similar login in vault");
    else if (file.has(entry)) labels.set(entry, "Similar login in file");
  }
  return labels;
}

// Never mutate the source preview. Back to selection must be reversible.
function hideImportedText(item) {
  if (!item.custom?.some(field => field.type === 0)) return item;
  return { ...item, custom: item.custom.map(field =>
    field.type === 0 ? { ...field, type: 1 } : field) };
}

// Note identity includes the primary tag. Never change it during migration.
function tagImportedLogins(entries, value) {
  const tag = value.trim();
  if (!value) return { entries, added: 0 };
  if (!tag || !validImportText(tag, 40))
    return { entries, error: "Enter a tag of 1–40 characters or clear the field." };
  let added = 0;
  const tagged = [];
  for (const entry of entries) {
    const tags = entry.tags ?? (entry.tag ? [entry.tag] : []);
    if (entry.kind === "note" || tags.includes(tag)) tagged.push(entry);
    else {
      if (tags.length >= 32)
        return { entries, blocked: tagged.length, error: "A selected login already has 32 tags. Deselect it or clear the extra tag." };
      tagged.push({ ...entry, tag: tags[0] || tag, tags: [...tags, tag] });
      added++;
    }
  }
  return { entries: tagged, added, tag };
}

function selectionTotals(entries) {
  const totals = {
    "Logins": 0, "Secure notes": 0, "Websites": 0, "Tagged items": 0,
    "Favorites": 0, "Text fields": 0, "Hidden fields": 0,
  };
  for (const entry of entries) {
    totals[entry.kind === "note" ? "Secure notes" : "Logins"]++;
    totals.Websites += entry.sites?.length ?? (entry.site ? 1 : 0);
    if (entry.tag) totals["Tagged items"]++;
    if (entry.favorite) totals.Favorites++;
    for (const field of entry.custom || [])
      totals[field.type === 1 ? "Hidden fields" : "Text fields"]++;
  }
  return totals;
}

// Preview IDs are unique symbols, distinct from saved vault IDs. Keep the
// password comparison local and discard the temporary groups after counting.
function selectionChecks(chosen) {
  const preview = chosen.map(entry => ({ ...entry, id: Symbol() }));
  const groups = passwordGroups(items.concat(preview));
  return Object.values(importChecks).map(([label, matches]) => [
    label, preview.filter(entry => matches(entry, groups)).length,
  ]);
}

function concealImportUsers() {
  const toggle = $("#show-import-users");
  if (!toggle?.checked) return;
  toggle.checked = false;
  for (const name of document.querySelectorAll("#import-options bdi")) name.textContent = "";
}

// Only count ready records. A title alone never determines item identity.
function titleOverlaps(ready, active) {
  const saved = new Set(active.map(item => item.title));
  const counts = new Map();
  for (const { title } of ready) counts.set(title, (counts.get(title) || 0) + 1);
  const labels = new Map();
  for (const [title, count] of counts) {
    const parts = [];
    if (count > 1) parts.push("Same title in file");
    if (saved.has(title)) parts.push("Same title in vault");
    if (parts.length) labels.set(title, parts.join(" · "));
  }
  return labels;
}

function openImport(run, focusSamples = false, rehearsal = false) {
  conceal();
  $("aside").classList.remove("open");
  modal.setAttribute("aria-labelledby", "import-title");
  if (interruptedImport) return reviewInterruption(run);
  modal.innerHTML = `<section class="migration">
    <h2 id="import-title">Import items</h2>
    <p>1Password, Bitwarden, KeePass or KeePassXC CSV, Bitwarden personal JSON or standalone 1Password export.data. UTF-8 · 500 items · 2 MiB.</p>
    <p>Use invented data only. Exports are readable in plain text. Remove the test file afterwards.</p>
    <p>Review happens in this browser. ${vault.preview ? "Preview items disappear on reload." : "The file stays here. Your server receives encrypted contents and metadata such as item type and favorite status when you save."}</p>
    <button class="border" id="preview-only" type="button">Disable saving for this preview</button>
    <p id="rehearsal-notice" tabindex="-1" hidden>Preview only · Saving is off. Close and reopen Import items to enable saving.</p>
    <div class="samples" role="group" aria-label="Try a sample export">
      <span>Try a sample</span>
      <button data-format="1Password">1Password CSV</button><button>1Password data</button>
      <button data-format="Bitwarden">Bitwarden JSON</button><button>Bitwarden CSV</button>
      <button data-format="KeePass">KeePass CSV</button><button data-format="KeePassXC">KeePassXC CSV</button>
    </div>
    <details id="format-guide">
      <summary>Which file can I use?</summary>
      <label for="guide-source">Compare supported formats</label>
      <select id="guide-source"></select>
      <p id="guide-text" aria-live="polite"></p>
      <button id="guide-sample" type="button" class="border">Try this sample</button>
    </details>
    <label for="csv">Or choose a test export</label><input id="csv" type="file" accept=".csv,text/csv,.json,.data,application/json">
    <button id="clear-export" type="button" hidden>Clear preview</button>
    <div id="csv-format" hidden>
      <label for="csv-dialect">How was this KeePass file exported?</label>
      <select id="csv-dialect">
        <option value="">Choose a format</option>
        <option value="classic">KeePass classic · escaped backslashes</option>
        <option value="standard">Standard CSV · literal backslashes</option>
      </select>
      <small>Choose the original exporter’s format to keep passwords intact. Select items again whenever you change this choice.</small>
    </div>
    <div id="tag-choice" hidden>
      <label><input type="checkbox" id="split-tags" aria-describedby="split-help"> Split 1Password CSV tags at commas</label>
      <small id="split-help">Leave off for literal commas. Splitting trims spaces around each tag. Changing this setting clears your selection.</small>
    </div>
    <div id="label-choice" hidden>
      <label><input id="website-labels" type="checkbox" autocomplete="off" aria-describedby="label-help"> Keep website labels as hidden fields</label>
      <small id="label-help">Off skips items with labeled websites. Numbers refer to the website order at import and stay fixed after edits. Changing this option clears the selection.</small>
    </div>
    <div id="history-choice" hidden>
      <label for="history-mode">Logins with password history</label>
      <select id="history-mode" aria-describedby="history-help">
        <option value="skip">Skip these logins</option>
        <option value="current">Review current passwords only</option>
      </select>
      <small id="history-help">Previous passwords never transfer. Changing this choice clears your selection. Choose the items again before saving.</small>
    </div>
    <p role="status"></p>
    <details id="skipped-records" hidden><summary>Review skipped records</summary>
      <select id="skip-filter" aria-label="Filter skipped records" hidden></select>
      <input hidden type="search" id="skip-record" aria-label="Find skipped records by number" aria-describedby="skip-count" placeholder="Record numbers, e.g. 3, 5–8" autocomplete="off" spellcheck="false">
      <small id="skip-count" aria-live="polite"></small>
      <ul></ul>
    </details>
    <details id="choose-import" hidden><summary>Choose items</summary>
      <select id="import-scope" aria-label="Search ready items by">
        <option value="title">Title</option>
        <option value="exactTitle">Exact title</option>
        <option value="username">Username</option>
        <option value="exactUser">Exact username</option>
        <option value="site">Website</option>
        <option value="hostname">Exact hostname</option>
        <option value="origin">Web origin</option>
        <option value="hostTree">Host and subdomains</option>
        <option value="custom">Field name</option>
        <option value="tree">Tag and subtags</option>
        <option value="record">File record or range</option>
      </select>
      <input type="search" id="import-search" aria-label="Filter by item title" placeholder="Filter by item title" autocomplete="off" spellcheck="false">
      <select id="import-state" aria-label="Filter by selection">
        <option value="">All selection states</option>
        <option value="yes">Selected items</option>
        <option value="no">Unchecked items</option>
      </select>
      <select id="import-kind" aria-label="Filter items to import" aria-describedby="kind-count-help">
        <option value="">All ready items</option>
        <option value="login">Logins with passwords</option>
        <option value="empty">Logins without passwords</option>
        <option value="note">Secure notes</option>
        <option value="currentOnly" hidden>Current password only</option>
        <optgroup label="Inspect item contents">
          ${Object.entries(importContents).map(([key, [label]]) =>
            `<option value="${key}">${label}</option>`).join("")}
        </optgroup>
        <optgroup label="Check all ready items">
          <option value="sameTitle" hidden>Repeated titles</option>
          <option value="similar">Similar logins</option>
          <option value="reuse">Reused passwords</option>
          <option value="short">Passwords under 16 characters</option>
          <option value="http">HTTP websites</option>
        </optgroup>
      </select>
      <small id="kind-count-help">Counts cover all ready items, including unchecked ones.</small>
      <select id="reuse-group" aria-label="Filter by password reuse group" hidden></select>
      <small id="reuse-scope" hidden>Reuse compares all ready logins, including unchecked ones, with each other and your active vault.</small>
      <select id="import-tag" aria-label="Filter by source tag or folder" hidden></select>
      <label hidden><input type="checkbox" id="import-favorites"> Favorites only</label>
      <div id="import-matches" aria-live="polite"></div>
      <div id="import-selection" role="group" aria-label="Change matching items" hidden>
        <button id="only-matches">Select only matches</button>
        <button id="add-matches">Select matches</button>
        <button id="remove-matches">Deselect matches</button>
        <button id="clear-import-filters">Clear filters</button>
      </div>
      <label hidden><input type="checkbox" id="show-import-users" autocomplete="off"> Show usernames in this preview</label>
      <label><input id="select-import" type="checkbox"> Select all items</label>
      <button type="button" class="border" id="first-ten" hidden>Select only first 10 shown</button>
      <button type="button" class="border" id="next-ten" hidden></button>
      <button type="button" class="border" id="undo-selection" hidden>Undo bulk selection</button>
      <div id="import-options"></div></details>
    <div id="login-tag-choice" hidden>
      <label for="login-batch-tag">Extra tag for selected logins (optional)</label>
      <input id="login-batch-tag" autocomplete="off" spellcheck="false" aria-describedby="login-tag-help login-tag-error">
      <small id="login-tag-help">Keep existing tags and folders. Secure notes stay unchanged. Filters use the original tags.</small>
      <p id="login-tag-error" role="alert"></p>
      <button type="button" class="border" id="review-full-tag" hidden></button>
    </div>
    <div id="import-privacy" hidden>
      <label><input id="hide-import-text" type="checkbox" aria-describedby="hide-import-help"> Save text fields as hidden</label>
      <small id="hide-import-help">Mask custom text values in new items. Field names, usernames and notes stay visible. Source filters still use the original types.</small>
    </div>
    <details id="import-coverage" hidden><summary>What will transfer?</summary>
      <p></p><dl></dl><small>These counts cover selected items only. Compare them with your source vault before saving.</small>
    </details>
    <details id="import-checks" hidden><summary>Check selected items</summary>
      <dl></dl><small>Counts can overlap. Reuse compares selected logins with each other and your active vault. These checks run in this browser.</small>
    </details>
    <button type="button" class="border" id="preview-selection" hidden disabled>Review selection before saving</button>
    <p class="error" role="alert"></p>
    <button id="sample-recovery" class="border" hidden></button>
    <div class="actions"><button data-a="cancel">Cancel</button><button class="primary" disabled>Import items</button></div></section>`;
  const privacy = $("#import-privacy");
  const hideText = $("#hide-import-text");
  hideText.onchange = updateSelection;
  const loginTag = $("#login-batch-tag");
  loginTag.oninput = updateSelection;
  const splitTags = $("#split-tags");
  const input = $("#csv"),
    labelChoice = $("#label-choice"),
    websiteLabels = $("#website-labels"),
    historyChoice = $("#history-choice"),
    historyMode = $("#history-mode"),
    format = $("#csv-format"),
    dialect = $("#csv-dialect"),
    status = $(".migration [role=status]"),
    details = $("#skipped-records"),
    skipRecord = $("#skip-record"),
    skipCount = $("#skip-count"),
    skipFilter = $("#skip-filter"),
    skippedList = details.querySelector("ul"),
    picker = $("#choose-import"),
    showUsers = $("#show-import-users"),
    coverage = $("#import-coverage"),
    checks = $("#import-checks"),
    all = $("#select-import"),
    search = $("#import-search"),
    scope = $("#import-scope"),
    stateFilter = $("#import-state"),
    kind = $("#import-kind"),
    reuseGroup = $("#reuse-group"),
    tagFilter = $("#import-tag"),
    favorites = $("#import-favorites"),
    matches = $("#import-matches"),
    selection = $("#import-selection"),
    only = $("#only-matches"),
    add = $("#add-matches"),
    remove = $("#remove-matches"),
    options = $("#import-options"),
    previewSelection = $("#preview-selection"),
    submit = $(".migration .primary"),
    error = $(".migration .error");
  // Preview rows are immutable. Index only on demand and let discarded rows
  // take their index with them when the user replaces the file or closes.
  const originsByRow = new WeakMap();
  function matchesOrigin(entry, origin) {
    if (!origin) return false;
    let origins = originsByRow.get(entry);
    if (!origins) {
      origins = new Set();
      for (const site of websites(entry)) {
        if (site.match !== 4) origins.add(webOrigin(site.url));
      }
      originsByRow.set(entry, origins);
    }
    return origins.has(origin);
  }
  const hostsByRow = new WeakMap();
  function hasHostname(entry, host, includeChildren) {
    let hosts = hostsByRow.get(entry);
    if (!hosts) {
      hosts = new Set();
      for (const site of websites(entry)) {
        hosts.add(literalHostname(site));
      }
      hostsByRow.set(entry, hosts);
    }
    if (includeChildren) {
      for (const candidate of hosts) if (inHostTree(candidate, host)) return true;
      return false;
    }
    return hosts.has(host);
  }
  // Keep the reuse filter stable as users deselect a pair. Unlike the
  // selected counts, this snapshot covers every ready login in this file.
  let repeatedTitles = new Map();
  let similar = new Map();
  let reusedRows;
  function indexReuse() {
    const preview = pending.map(row => ({ ...row, id: Symbol() }));
    const groups = passwordGroups(items.concat(preview));
    const active = new Set(items.map(item => groups.get(item.id)));
    // Number only groups appearing in this file. Never retain passwords or
    // display the titles of existing vault items in the migration report.
    const labels = new Map();
    reusedRows = new WeakMap();
    reuseGroup.append(new Option("All reuse groups", ""));
    preview.forEach(({ id }, index) => {
      const group = groups.get(id);
      if (!group) return;
      if (!labels.has(group)) {
        const scope = active.has(group) ? "Also in vault" : "File only";
        const label = "Group " + (labels.size + 1) + " · " + scope;
        labels.set(group, label);
        reuseGroup.append(new Option(label, label));
      }
      reusedRows.set(pending[index], labels.get(group));
    });
  }
  const currentOnlyRows = new WeakSet();
  function matchesKind(entry, key, group = "") {
    if (key === "currentOnly") return currentOnlyRows.has(entry);
    if (!key) return true;
    if (key === "sameTitle") return repeatedTitles.has(entry.title);
    if (key === "similar") return similar.has(entry);
    if (Object.hasOwn(importContents, key)) return importContents[key][1](entry);
    if (key === "reuse")
      return reusedRows.has(entry) && (!group || reusedRows.get(entry) === group);
    if (key === "short") return shortPassword(entry);
    if (key === "http") return hasHttp(entry);
    return category(entry) === key;
  }
  // Snapshot once per file. Selection and search have their own live totals.
  const kindLabels = new Map(Array.from(kind.options, option => [option, option.text]));
  function countReadyItems() {
    if (pending.length) indexReuse();
    for (const [option, label] of kindLabels) {
      const count = pending.filter(entry => matchesKind(entry, option.value)).length;
      if (option.value === "sameTitle" || option.value === "currentOnly" || Object.hasOwn(ruleFilters, option.value)) option.hidden = !count;
      option.text = pending.length ? label + " · " + count : label;
    }
  }
  let fileCounts;
  let pending = [],
    revision = 0;
  function filterSkipped() {
    const term = skipRecord.value.trim();
    const numbers = term ? recordNumbers(term) : null;
    skipRecord.setAttribute("aria-invalid", String(!!term && !numbers));
    const filter = skipFilter.value;
    let visible = 0;
    for (const row of skippedList.children) {
      row.hidden = (!!filter && filter !== row.dataset.group && filter !== row.dataset.issue &&
        !row.dataset.criteria?.split("|").includes(filter))
        || (!!term && !numbers?.has(Number(row.dataset.record)));
      if (!row.hidden) visible++;
    }
    skipCount.textContent = term && !numbers
      ? "Use numbers from 1 to 500 or ascending ranges, e.g. 3, 5–8."
      : visible ? `${visible} of ${skippedList.children.length} skipped records shown`
      : "No skipped records match these filters.";
    skippedList.scrollTop = 0;
  }
  skipFilter.onchange = skipRecord.oninput = filterSkipped;
  function category(entry) {
    if (entry.kind === "note") return "note";
    return entry.password ? "login" : "empty";
  }
  function renderCounts(section, counts) {
    const totals = section.querySelector("dl");
    totals.replaceChildren();
    for (const [label, value] of counts) {
      const name = document.createElement("dt");
      const number = document.createElement("dd");
      name.textContent = label;
      number.textContent = value;
      totals.append(name, number);
    }
  }
  function updateSelection() {
    const chosen = pending.filter((entry, index) => options.children[index].firstElementChild.checked);
    const checkedRows = options.querySelectorAll("input:checked");
    const selectedRows = new Set(Array.from(checkedRows, box => box.dataset.record));
    for (const link of skippedList.querySelectorAll("[data-source]")) {
      const row = link.dataset.source;
      const state = selectedRows.has(row) ? "selected for import" : "not selected";
      link.textContent = `File record ${row} (${state})`;
    }
    const count = chosen.length;
    stateFilter.options[1].text = "Selected items · " + count;
    stateFilter.options[2].text = "Unchecked items · " + (pending.length - count);
    const tagged = tagImportedLogins(chosen, loginTag.value);
    $("#login-tag-error").textContent = tagged.error || "";
    const blocked = checkedRows[tagged.blocked];
    const jump = $("#review-full-tag");
    jump.hidden = !blocked;
    jump.textContent = blocked ? "Review file record " + blocked.dataset.record : "";
    jump.onclick = blocked ? () => focusRecord(blocked) : null;
    loginTag.setAttribute("aria-invalid", String(!!tagged.error));
    const projected = hideText.checked ? tagged.entries.map(hideImportedText) : tagged.entries;
    renderCounts(coverage, pending.length ? Object.entries(selectionTotals(projected)) : []);
    checks.hidden = !count;
    renderCounts(checks, count ? selectionChecks(chosen) : []);
    all.checked = count > 0 && count === pending.length;
    all.indeterminate = count > 0 && count < pending.length;
    picker.querySelector("summary").textContent =
      `Choose items · ${count} of ${pending.length} selected`;
    submit.textContent = count
      ? `Import ${count} item${count === 1 ? "" : "s"}`
      : "Import items";
    filterRows();
  }
  function filterRows() {
    const reuse = kind.value === "reuse";
    if (!reuse) reuseGroup.value = "";
    reuseGroup.hidden = !reuse || reuseGroup.options.length < 3;
    $("#reuse-scope").hidden = !reuse;
    const hint = { title: "Filter by item title", exactTitle: "Full title, case-sensitive", username: "Filter by username", exactUser: "Full username, case-sensitive", site: "Website or path, e.g. /team", hostname: "Hostname or website URL", hostTree: "Parent host, e.g. example.test", origin: "e.g. https://demo.test:8443", custom: "Custom field names only", tree: "Parent path, e.g. Work or Work/Team", record: "File records, e.g. 3, 10-25, 42" };
    search.placeholder = hint[scope.value];
    search.setAttribute("aria-label", search.placeholder);
    const count = options.querySelectorAll("input:checked").length;
    const origin = scope.value === "origin" ? webOrigin(search.value) : "";
    const byHost = scope.value === "hostname" || scope.value === "hostTree";
    const host = byHost ? websiteHostname(search.value) : "";
    const term = ["exactUser", "exactTitle"].includes(scope.value) ? search.value : search.value.trim().toLowerCase();
    const fieldTerms = ["custom", "site"].includes(scope.value) ? term.split(/\s+/) : null;
    const byRecord = scope.value === "record" && !!term;
    const numbers = byRecord ? recordNumbers(term) : null;
    const invalid = byRecord && !numbers;
    search.setAttribute("aria-invalid", String(invalid));
    function matchesTerm(entry, box) {
      if (fieldTerms) {
        const text = searchableText(entry, scope.value).toLowerCase();
        return !!text && fieldTerms.every(word => text.includes(word));
      }
      if (scope.value === "exactTitle" && term) return entry.title === term;
      if (scope.value === "exactUser" && term) return exactUsername(entry, term);
      if (!term) return true;
      if (byRecord) {
        const number = Number(box.dataset.record);
        return !invalid && numbers.has(number);
      }
      if (scope.value === "origin") return matchesOrigin(entry, origin);
      if (byHost) return !!host && hasHostname(entry, host, scope.value === "hostTree");
      if (scope.value === "tree") return inTagTree(entry, term);
      if (scope.value === "username") return (entry.username || "").toLowerCase().includes(term);
      return entry.title.toLowerCase().includes(term);
    }
    const filterTag = tagFilter.selectedIndex > 0;
    const filtered = !!(fieldTerms || term || kind.value || stateFilter.value || filterTag || favorites.checked);
    let shown = 0, hiddenSelected = 0;
    for (const [index, label] of Array.from(options.children).entries()) {
      const entry = pending[index];
      const group = reuse && reusedRows.get(entry);
      const hint = group ? " · " + group : "";
      const description = label.lastElementChild;
      if (description.lastChild.data !== hint) description.lastChild.data = hint;
      label.hidden = !matchesTerm(entry, label.firstElementChild) ||
        (stateFilter.value && label.firstElementChild.checked !== (stateFilter.value === "yes")) ||
        (favorites.checked && !entry.favorite) ||
        (filterTag && !(itemTags(entry).length ? itemTags(entry) : [""]).includes(tagFilter.value.slice(1))) ||
        !matchesKind(entry, kind.value, reuseGroup.value);
      const name = description.firstElementChild;
      const username = showUsers.checked && !label.hidden && entry.username ? " · " + entry.username : "";
      if (name.textContent !== username) name.textContent = username;
      if (!label.hidden) shown++;
      else if (label.firstElementChild.checked) hiddenSelected++;
    }
    submit.disabled = !count || (byRecord && !shown) || loginTag.getAttribute("aria-invalid") === "true";
    previewSelection.hidden = !pending.length;
    previewSelection.disabled = submit.disabled;
    if (invalid) {
      matches.textContent = term.length > 4096
        ? "The record filter exceeds 4,096 characters. Shorten it with ranges."
        : "Use numbers from 1 to 500 or ascending ranges separated by commas, such as 3, 10-25.";
    } else if (byRecord && !shown) {
      matches.textContent = "No ready records match. Check skipped records or clear filters.";
    } else {
      matches.textContent = filtered
        ? `${shown} matching · ${hiddenSelected} selected outside this filter`
        : "";
    }
    selection.hidden = !filtered;
    firstTen.hidden = shown <= 10;
    const visibleSelected = count - hiddenSelected;
    const extra = Math.min(10, shown - visibleSelected);
    nextTen.hidden = pending.length <= 10 || !count || !extra;
    if (!nextTen.hidden) nextTen.textContent = `Add ${extra} more from view`;
    only.disabled = shown === 0;
    add.disabled = visibleSelected === shown;
    remove.disabled = visibleSelected === 0;
  }
  function clearFilters() {
    search.value = kind.value = stateFilter.value = "";
    scope.value = "title";
    favorites.checked = false;
    tagFilter.selectedIndex = 0;
  }
  skippedList.onclick = ({ target }) => {
    if (busy || !target.matches("button[data-source]")) return;
    const box = Array.from(options.querySelectorAll("input")).find(
      input => input.dataset.record === target.dataset.source,
    );
    if (box) focusRecord(box);
  };
  function focusRecord(box) {
    if (box.parentElement.hidden) {
      clearFilters();
      updateSelection();
    }
    picker.open = true;
    box.focus();
    box.scrollIntoView({ block: "nearest" });
  }
  $("#clear-import-filters").onclick = () => {
    clearFilters();
    updateSelection();
    search.focus();
  };
  search.oninput = filterRows;
  // Only booleans from this preview. A new file or a manual change
  // invalidates undo so it cannot overwrite later individual decisions.
  const undoSelection = $("#undo-selection");
  const firstTen = $("#first-ten");
  firstTen.onclick = () => {
    if (busy || firstTen.hidden || run !== generation) return;
    // Snapshot visibility before a selection filter can change the list.
    const first = new Set([...options.querySelectorAll("label:not([hidden]) input")].slice(0, 10));
    const boxes = [...options.querySelectorAll("input")];
    if (first.size !== 10 || boxes.every(box => box.checked === first.has(box))) return;
    rememberSelection(true);
    for (const box of boxes) box.checked = first.has(box);
    updateSelection();
    undoSelection.focus();
  };
  const nextTen = $("#next-ten");
  nextTen.onclick = () => {
    if (busy || nextTen.hidden || run !== generation) return;
    const batch = [...options.querySelectorAll("label:not([hidden]) input:not(:checked)")].slice(0, 10);
    if (!batch.length) return;
    rememberSelection(true);
    for (const box of batch) box.checked = true;
    updateSelection();
    undoSelection.focus();
  };
  let previousSelection = null;
  function rememberSelection(remember) {
    previousSelection = remember
      ? Array.from(options.children, label => label.firstElementChild.checked)
      : null;
    undoSelection.hidden = !remember;
  }
  undoSelection.onclick = () => {
    if (busy || !previousSelection || previousSelection.length !== pending.length) return;
    previousSelection.forEach((checked, i) => {
      options.children[i].firstElementChild.checked = checked;
    });
    rememberSelection(false);
    updateSelection();
    all.focus();
  };
  selection.onclick = ({ target }) => {
    if (![only, add, remove].includes(target) || target.disabled) return;
    rememberSelection(true);
    for (const label of options.children) {
      if (label.hidden && target !== only) continue;
      label.firstElementChild.checked = !label.hidden && target !== remove;
    }
    updateSelection();
    if (target.disabled) {
      const next = target === add ? remove : add;
      (next.disabled ? $("#clear-import-filters") : next).focus();
    }
  };
  picker.ontoggle = () => {
    if (!picker.open && picker.isConnected) concealImportUsers();
  };
  picker.onchange = (event) => {
    if (event.target !== all && !options.contains(event.target)) return filterRows();
    rememberSelection(event.target === all);
    if (event.target === all)
      for (const box of options.querySelectorAll("input"))
        box.checked = all.checked;
    updateSelection();
    // A changed row can disappear immediately in selection-filtered views.
    if (options.contains(event.target) && event.target.parentElement.hidden) {
      const visible = Array.from(options.querySelectorAll("label:not([hidden]) input"));
      const next = visible.find(box => Number(box.dataset.record) > Number(event.target.dataset.record));
      (next || visible.at(-1) || stateFilter).focus();
    }
  };
  const previewLock = $("#preview-only");
  function disableSaving() {
    rehearsal = true;
    previewLock.hidden = submit.hidden = true;
    $("#rehearsal-notice").hidden = false;
    previewSelection.textContent = "Review selection";
  }
  if (rehearsal) disableSaving();
  previewLock.onclick = () => {
    if (busy || run !== generation) return;
    disableSaving();
    $("#rehearsal-notice").focus();
  };
  const clearExport = $("#clear-export");
  clearExport.onclick = () => {
    if (busy || run !== generation) return;
    // Invalidate in-flight reads and detach the entire review, including
    // callbacks that reference source rows. Keep the dialog open.
    revision++;
    input.value = "";
    pending = [];
    openImport(run, false, rehearsal);
  };
  input.onchange = () => review(input.files[0]);
  splitTags.onchange = () => review(input.files[0], false, "", "", splitTags.checked);
  historyMode.onchange = websiteLabels.onchange = () =>
    review(input.files[0], false, "", historyMode.value, null, websiteLabels.checked);
  dialect.onchange = () => review(input.files[0], false, dialect.value);
  const samples = $(".samples");
  const guide = $("#format-guide");
  const source = $("#guide-source");
  const formats = [...samples.querySelectorAll("button")];
  const advice = {
    "1Password data": "Use a simulated export.data file. Do not select or unpack a real 1PUX archive.",
    "Bitwarden JSON": "Use a plain personal export with invented items. This importer cannot read encrypted JSON.",
    KeePass: "Use a comma-separated UTF-8 test file. KDB and KDBX databases cannot be opened here.",
    KeePassXC: "Choose UTF-8 CSV from a disposable test database. KDBX files are unsupported.",
  };
  for (const button of formats)
    source.append(new Option(button.textContent, button.textContent.replace(/ CSV$/, "")));
  source.onchange = () => {
    const key = source.value;
    $("#guide-text").textContent = [advice[key], importCoverage.get(key), exportLimits.get(key)]
      .filter(Boolean).join(" ");
  };
  source.onchange();
  $("#guide-sample").onclick = () => {
    const button = formats[source.selectedIndex];
    guide.open = false;
    button.focus();
    button.click();
  };
  const recovery = $("#sample-recovery");
  const alternatives = new Map([
    ["1pux", "1Password data"], ["kdbx", "KeePassXC CSV"],
    ["kdb", "KeePass CSV"], ["encrypted", "Bitwarden JSON"],
  ]);
  samples.onclick = (event) => {
    if (busy || !event.target.matches("button")) return;
    input.value = "";
    review(new Blob([sampleExport(event.target.dataset.format || event.target.textContent)]), true);
  };
  async function review(file, sample = false, mode = "", history = "", split = null, keepLabels = false) {
    clearExport.hidden = !file;
    guide.open = false;
    guide.hidden = !!file;
    showUsers.checked = false;
    showUsers.parentElement.hidden = true;
    splitTags.checked = split === true;
    $("#tag-choice").hidden = split === null;
    websiteLabels.checked = keepLabels;
    if (!history) labelChoice.hidden = true;
    historyMode.value = history || "skip";
    if (!history) historyChoice.hidden = true;
    format.hidden = !mode;
    dialect.value = mode;
    loginTag.value = "";
    $("#login-tag-choice").hidden = true;
    privacy.hidden = true;
    hideText.checked = false;
    recovery.hidden = true;
    recovery.onclick = null;
    const current = ++revision;
    similar.clear();
    repeatedTitles.clear();
    reusedRows = undefined;
    reuseGroup.replaceChildren();
    rememberSelection(false);
    pending = [];
    countReadyItems();
    picker.hidden = true;
    picker.open = false;
    coverage.hidden = true;
    checks.open = coverage.open = false;
    coverage.querySelector("p").textContent = "";
    clearFilters();
    favorites.parentElement.hidden = true;
    tagFilter.replaceChildren();
    tagFilter.hidden = true;
    options.replaceChildren();
    updateSelection();
    details.hidden = true;
    details.open = false;
    skippedList.replaceChildren();
    skipFilter.replaceChildren();
    skipFilter.hidden = true;
    skipRecord.hidden = true;
    skipRecord.value = "";
    skipRecord.removeAttribute("aria-invalid");
    skipCount.textContent = "";
    submit.disabled = true;
    error.textContent = status.textContent = "";
    if (!file) return;
    try {
      const archive = /\.(1pux|kdbx?|zip)$/i.exec(file.name || "")?.[1].toLowerCase();
      if (archive) throw new ImportProblem(archive === "zip" ? "archive" : archive);
      if (file.size > 2 * 1024 * 1024) throw new ImportProblem("size");
      if (!file.size) throw new ImportProblem("empty");
      const bytes = await file.arrayBuffer();
      if (run !== generation || !input.isConnected || current !== revision)
        return;
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new ImportProblem("encoding");
      }
      if (classicEscapes(text)) {
        format.hidden = false;
        if (!mode) {
          status.textContent = "Choose a CSV format before reviewing items.";
          return;
        }
      }
      const result = importRows(text, items, mode, history === "current", split, keepLabels);
      $("#tag-choice").hidden = !result.tagChoice || sample;
      labelChoice.hidden = !result.labelRecords?.size;
      historyChoice.hidden = !result.historyRecords?.size;
      pending = result.ready;
      fileCounts = {
        total: pending.length + result.duplicates + result.unsupported,
        matching: result.duplicates, unsupported: result.unsupported,
        // Keep only file positions, never the source entries or match targets.
        matchingRanges: recordRanges(result.skipped.filter(row => row.matching).map(row => row.record)),
        unsupportedRanges: recordRanges(result.skipped.filter(row => !row.matching).map(row => row.record)),
      };
      $("#login-tag-choice").hidden = !pending.some(entry => entry.kind === "login");
      privacy.hidden = !pending.some(item => importContents.textField[1](item));
      repeatedTitles = titleOverlaps(pending, items);
      similar = accountOverlaps(pending, items);
      favorites.parentElement.hidden = !pending.some(entry => entry.favorite) ||
        pending.every(entry => entry.favorite);
      const tags = [...new Set(pending.flatMap(entry => itemTags(entry).length ? itemTags(entry) : [""]))].sort();
      if (tags.length > 1) {
        tagFilter.append(new Option("All tags and folders", ""));
        for (const tag of tags)
          tagFilter.append(new Option(tag ? "Tag · " + tag : "Untagged", ":" + tag));
        tagFilter.hidden = false;
      }
      const groups = new Map(), issues = new Map(), changes = new Map();
      const locations = new Map();
      for (const { record, reason, matching, sources, differences, [savedTarget]: target } of result.skipped) {
        const group = reason === passwordConflict ? "Password differences"
          : reason === detailConflict ? "Other differences"
          : matching ? "Unchanged matches" : "Unsupported";
        groups.set(group, (groups.get(group) || 0) + 1);
        const li = document.createElement("li");
        li.textContent = `Record ${record} · ${reason}`;
        // Count each record once per location even if it matches two file rows.
        const criteria = [...(differences || [])];
        if (sources?.length) {
          const origins = [];
          if (sources.includes(null)) origins.push("Active vault");
          if (sources.some(source => source !== null)) origins.push("Earlier in file");
          if (origins.length === 2) origins.push("Both locations");
          for (const origin of origins)
            locations.set(origin, (locations.get(origin) || 0) + 1);
          criteria.push(...origins);
        }
        li.dataset.criteria = criteria.join("|");
        if (differences?.length) {
          li.append(" Check " + differences.join(", ") + ".");
          for (const field of differences)
            changes.set(field, (changes.get(field) || 0) + 1);
        }
        for (const source of sources || []) {
          if (source === null) {
            li.append(" · Active vault match");
            if (target) {
              const link = document.createElement("button");
              link.type = "button";
              link.className = "open-match";
              link.textContent = "Close preview and open saved item";
              link.onclick = () => {
                if (busy || run !== generation || current !== revision || !link.isConnected) return;
                if (!items.some(item => item.id === target)) return;
                closeEditor();
                openRelatedItem(target, "vault");
              };
              li.append(" · ", link);
            }
          } else {
            const link = document.createElement("button");
            link.type = "button";
            link.dataset.source = source;
            li.append(" · ", link);
          }
        }
        if (group === "Unsupported") {
          issues.set(reason, (issues.get(reason) || 0) + 1);
          li.dataset.issue = ":" + reason;
        }
        li.dataset.group = group;
        li.dataset.record = record;
        skippedList.append(li);
      }
      if (groups.size > 1 || issues.size > 1 || changes.size > 1 || locations.size > 1) {
        skipFilter.append(new Option("All skipped · " + result.skipped.length, ""));
        if (groups.size > 1) {
          for (const [group, count] of groups)
            skipFilter.append(new Option(group + " · " + count, group));
        }
        if (locations.size > 1) {
          const origins = document.createElement("optgroup");
          origins.label = "Match location";
          for (const [location, count] of locations)
            origins.append(new Option(location + " · " + count, location));
          skipFilter.append(origins);
        }
        if (changes.size) {
          const fields = document.createElement("optgroup");
          fields.label = "Known differences by field";
          for (const [field, count] of changes)
            fields.append(new Option("Different " + field + " · " + count, field));
          skipFilter.append(fields);
        }
        if (issues.size > 1) {
          const reasons = document.createElement("optgroup");
          reasons.label = "Unsupported by reason";
          for (const [reason, count] of issues)
            reasons.append(new Option(reason + " · " + count, ":" + reason));
          skipFilter.append(reasons);
        }
        skipFilter.hidden = false;
      }
      if (result.skipped.length > 1) {
        skipRecord.hidden = false;
        filterSkipped();
      }
      details.hidden = !result.skipped.length;
      status.textContent = `${sample ? "Sample · " : ""}${result.source} · ${pending.length} ready · ${result.duplicates} matching · ${result.unsupported} unsupported. Matches and unsupported records are skipped.`;
      const limit = exportLimits.get(result.source);
      if (limit) status.textContent += ` Counts cover only records in this file. ${limit}`;
      if (result.source === "KeePassXC")
        status.textContent += " Groups become tags. Source icons and timestamps are omitted.";
      if (result.skipped.some((row) => row.reason === passwordConflict))
        status.textContent += sample
          ? " Password differences found. Samples generate new random passwords each time. Matching items stay unchanged. Review skipped records."
          : " Password differences found. Review skipped records.";
      if (result.skipped.some((row) => row.reason === detailConflict))
        status.textContent += " Item details differ. Review skipped records.";
      if (similar.size)
        status.textContent += ` Similar logins: ${similar.size} ready. These share an exact username and hostname with another ready or saved login. Review them before saving.`;
      const missing = pending.filter(entry => category(entry) === "empty").length;
      if (missing)
        status.textContent += ` No password in export for ${missing} ready login${missing === 1 ? "" : "s"}. Check the source before importing.`;
      const omitted = new Set(result.skipped.map((row) => row.record));
      let record = 0;
      for (const entry of pending) {
        do {
          record++;
        } while (omitted.has(record));
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.record = record;
        box.checked = !mode && !history && split === null;
        const labeled = result.labelRecords?.has(record);
        if (labeled) box.dataset.labeled = "true";
        const omitHistory = result.historyRecords?.has(record);
        if (omitHistory) {
          currentOnlyRows.add(entry);
          box.dataset.currentOnly = "true";
        }
        const description = document.createElement("span");
        description.append(
          document.createTextNode(
            `${record}. ${entry.title} · ${entry.kind === "note" ? "Secure note" : entry.password ? "Login" : "Login · No password"}${entry.favorite ? " · Favorite" : ""}${omitHistory ? " · Current password only" : ""}`,
          ),
        );
        if (labeled) description.append(" · Hidden website labels");
        const httpSites = [], httpPatterns = [];
        websites(entry).forEach((site, index) => {
          if (plainHttp(site.url)) (site.match === 4 ? httpPatterns : httpSites).push(index + 1);
        });
        if (httpSites.length) description.append(" · Unencrypted HTTP: " + httpSites.join(", "));
        if (httpPatterns.length) description.append(" · HTTP pattern: " + httpPatterns.join(", "));
        const repeats = repeatedSites(websites(entry));
        if (repeats.length) description.append(repeats.some(pair => pair.differentRules)
          ? " · Repeated address with different rules" : " · Repeated address");
        const rules = websites(entry).filter(site => site.match != null);
        if (rules.length) {
          const names = new Set(rules.map(site => websiteRule(site.match)));
          description.append(" · Website rules: " + [...names].join(", "));
        }
        if (repeatedTitles.has(entry.title)) description.append(" · " + repeatedTitles.get(entry.title));
        if (similar.has(entry)) description.append(" · " + similar.get(entry));
        description.append(document.createElement("bdi"), document.createTextNode(""));
        label.append(box, description);
        options.append(label);
      }
      countReadyItems();
      showUsers.parentElement.hidden = !pending.some(item => item.username);
      picker.hidden = !pending.length;
      picker.open = (!!mode || !!history || split !== null) && !!pending.length;
      coverage.querySelector("p").textContent = importCoverage.get(result.source);
      coverage.hidden = false;
      updateSelection();
    } catch (problem) {
      if (run !== generation || !input.isConnected || current !== revision) return;
      pending = [];
      picker.hidden = true;
      options.replaceChildren();
      updateSelection();
      labelChoice.hidden = historyChoice.hidden = true;
      $("#tag-choice").hidden = true;
      if (format.hidden) input.value = "";
      error.textContent = importMessage(problem);
      const label = problem instanceof ImportProblem && alternatives.get(problem.code);
      if (label) {
        const button = [...samples.querySelectorAll("button")].find(b => b.textContent === label);
        recovery.textContent = "Preview " + label + " sample";
        recovery.hidden = false;
        recovery.onclick = () => {
          if (busy || run !== generation || current !== revision) return;
          button.focus();
          button.click();
        };
      }
    }
  }
  previewSelection.onclick = () => reviewSelection(true);
  submit.onclick = () => reviewSelection(false);
  function reviewSelection(previewOnly) {
    if (rehearsal && !previewOnly) return;
    if (busy || submit.disabled || !pending.length || run !== generation || $("#confirm-import")) return;
    concealImportUsers();
    const boxes = options.querySelectorAll("input");
    const selectedItems = pending.filter((entry, index) => boxes[index].checked);
    const masked = hideText.checked ? selectionTotals(selectedItems)["Text fields"] : 0;
    const tagged = tagImportedLogins(selectedItems, loginTag.value);
    if (tagged.error) return updateSelection();
    const chosen = masked ? tagged.entries.map(hideImportedText) : tagged.entries;
    if (!chosen.length) return;
    // Retain original positions through selection, including gaps for skipped rows.
    const positions = Array.from(boxes).filter(box => box.checked).map(box => Number(box.dataset.record));
    const hidden = options.querySelectorAll("label[hidden] input:checked").length;
    const labeled = options.querySelector("input[data-labeled]:checked");
    const withoutHistory = options.querySelectorAll("input[data-current-only]:checked").length;
    const overlaps = similar.size ? accountOverlaps(chosen, items).size : 0;
    const separated = splitTags.checked && chosen.some(item => item.tags?.length > 1);
    const escaping = !format.hidden && dialect.value;
    if (!previewOnly && !labeled && !escaping && !tagged.tag && !separated && chosen.length < 10 && !hidden && !withoutHistory && !overlaps && !masked) return saveSelection(chosen, positions);

    const reviewPage = submit.closest(".migration");
    reviewPage.hidden = true;
    const destination = rehearsal ? "local review" : vault.preview ? "this temporary preview" : "your personal vault";
    modal.insertAdjacentHTML("beforeend", `<section class="migration" id="confirm-import">
      <h2 id="confirm-title">${rehearsal ? "Preview only" : "Confirm import"}</h2>
      <p id="confirm-summary">You selected ${chosen.length} of ${pending.length} ready items for ${destination}.
        ${hidden ? `Your filters hide ${hidden} selected item${hidden === 1 ? "" : "s"}. The import includes hidden selections.` : "No selected items are hidden by filters."}</p>
      ${overlaps ? `<p id="similar-warning">Similar logins in this selection: ${overlaps}. A matching username and hostname can represent different accounts. Saving creates separate entries.</p>` : ""}
      ${escaping ? `<p id="dialect-summary">${escaping === "classic"
        ? "KeePass classic turns each pair of backslashes into one backslash."
        : "Standard CSV keeps both backslashes in a pair."} This also applies to passwords. Check the original export format before saving.</p>` : ""}
      ${separated ? "<p>Commas in the Tags column will separate tags. Go back if a comma belongs inside a tag.</p>" : ""}
      ${tagged.tag ? `<p id="batch-summary">${rehearsal ? "Would add" : "Adding"} “<bdi>${esc(tagged.tag)}</bdi>” to ${tagged.added} selected login${tagged.added === 1 ? "" : "s"}. Existing tags and secure notes stay unchanged.</p>` : ""}
      ${masked ? `<p id="mask-summary">${rehearsal ? "Would save" : "Saving"} ${masked} custom text field${masked === 1 ? "" : "s"} as hidden. Values will be masked until revealed.</p>` : ""}
      ${labeled ? "<p>Hidden website labels use the website numbers at import. Reordering websites later leaves these field names unchanged.</p>" : ""}
      ${withoutHistory ? `<p>Current passwords only for ${withoutHistory} selected login${withoutHistory === 1 ? "" : "s"}. Previous passwords will stay in the source vault.</p>` : ""}
      <details id="selected-records" ${previewOnly ? "open" : ""}><summary>Review selected records</summary>
        <p>Selected file records · <span id="selection-ranges">${esc(recordRanges(positions))}</span></p>
        <p>Choose a record to return to its checkbox. Hidden records appear first. Opening one clears your filters.</p>
        <ul></ul>
      </details>
      <p>${rehearsal ? "Saving is disabled for this preview. Nothing will be imported." : "Saving creates individual items. Stopping later keeps completed saves."}</p>
      <div class="actions"><button id="review-selection" class="border">Back to selection</button>
      ${rehearsal ? '<button data-a="cancel">Close preview</button>' : `<button id="save-selection" class="primary">Import ${chosen.length} item${chosen.length === 1 ? "" : "s"}</button>`}</div>
    </section>`);
    modal.setAttribute("aria-labelledby", "confirm-title");
    modal.setAttribute("aria-describedby", overlaps ? "confirm-summary similar-warning" : "confirm-summary");
    const back = $("#review-selection");
    back.onclick = () => {
      $("#confirm-import").remove();
      modal.setAttribute("aria-labelledby", "import-title");
      modal.removeAttribute("aria-describedby");
      reviewPage.hidden = false;
      (previewOnly ? previewSelection : submit).focus();
    };
    const records = $("#selected-records ul");
    const selected = Array.from(boxes).filter(box => box.checked);
    selected.sort((a, b) => Number(b.parentElement.hidden) - Number(a.parentElement.hidden));
    for (const box of selected) {
      const row = document.createElement("li");
      const jump = document.createElement("button");
      jump.type = "button";
      jump.textContent = (box.parentElement.hidden ? "Hidden · " : "") + box.parentElement.textContent;
      jump.onclick = () => {
        back.click();
        focusRecord(box);
      };
      row.append(jump);
      records.append(row);
    }
    back.focus();
    if (rehearsal) return;
    $("#save-selection").onclick = () => {
      if (busy || run !== generation || !back.isConnected) return;
      modal.setAttribute("aria-labelledby", "import-title");
      modal.removeAttribute("aria-describedby");
      return saveSelection(chosen, positions);
    };
  }
  async function saveSelection(chosen, positions) {
    if (rehearsal) return;
    similar.clear();
    repeatedTitles.clear();
    const unchecked = pending.length - chosen.length;
    const uncheckedRanges = recordRanges(Array.from(
      options.querySelectorAll("input:not(:checked)"), box => Number(box.dataset.record),
    ));
    pending = chosen;
    busy = true;
    input.value = "";
    modal.innerHTML = `<section class="migration">
      <h2 id="import-title">Importing items</h2>
      <p role="status"></p>
      <p>Locking ends this import immediately. A save already sent may still finish. Check your vault before importing again.</p>
      <div class="actions"><button data-a="lock">Lock vault</button>
        <button id="stop-import" class="border">Stop after current item</button></div>
    </section>`;
    const progress = $(".migration [role=status]");
    const stop = $("#stop-import");
    let stopping = false;
    stop.hidden = pending.length < 2;
    if (!stop.hidden) stop.focus();
    stop.onclick = () => {
      stopping = stop.disabled = true;
      progress.textContent = "Finishing the current item before stopping…";
    };
    const ids = [];
    let saved = 0;
    lastImport.clear();
    lastImportTotals = null;
    try {
      for (const entry of pending) {
        if (run !== generation) return;
        stop.hidden = saved + 1 === pending.length;
        progress.textContent = `Importing ${saved + 1} of ${pending.length}…`;
        const id = await vault.save(entry);
        if (run !== generation) return;
        // Never persist the file name, source, or batch membership.
        ids.push(id);
        lastImport.set(id, positions[saved]);
        saved++;
        if (stopping) break;
      }
      stop.hidden = true;
      progress.textContent = "Checking saved items…";
      // Only confirmed writes are eligible for verification. A failed write
      // still enters the uncertain-response path with the full selection.
      const remaining = pending.length - saved;
      pending.length = saved;
      await refresh(run, true);
      if (run !== generation) return;
      const mismatches = [];
      const verified = verifiedImports(pending, ids, items, mismatches);
      if (verified !== saved) {
        interruptedImport = {
          saved, total: pending.length, verified, remaining: positions.slice(saved),
          changed: mismatches.map(index => positions[index]),
        };
        reviewInterruption(run);
        return;
      }
      // Keep verified progress even after the stop dialog closes. Unchecked
      // records were excluded by choice and must stay separate from the rest.
      lastImportTotals = {
        ...fileCounts, unchecked, uncheckedRanges, verified, unattemptedRecords: positions.slice(saved),
      };
      if (remaining) {
        modal.innerHTML = `<section class="migration">
          <h2 id="import-title">Import stopped</h2>
          <p role="status">${saved} saved and verified. ${remaining} remaining.</p>
          ${unattempted(positions.slice(saved))}
          <p>Review Last import. To continue, reopen the same export and check the selection. Matching records will be skipped.</p>
          <div class="actions"><button data-a="cancel" class="primary">Done</button></div>
        </section>`;
        $(".migration .primary").focus();
        return;
      }
      closeEditor();
      toast(`Imported and verified ${saved} item${saved === 1 ? "" : "s"} · See Last import`);
    } catch {
      if (run !== generation) return;
      const uncertain = saved < pending.length ? positions[saved] : null;
      interruptedImport = {
        saved, total: pending.length, uncertain,
        remaining: positions.slice(saved + (uncertain ? 1 : 0)),
      };
      reviewInterruption(run);
    } finally {
      pending = [];
      input.value = "";
      if (run === generation) busy = false;
    }
  }
  modal.showModal();
  (focusSamples ? samples.querySelector("button") : input).focus();
}
