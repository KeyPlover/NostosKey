"use strict";
const nativeV2 = !vault.preview && (location.hash === "#v2" || location.hash.startsWith("#v2="));
if (window.self !== window.top)
  document.documentElement.classList.add("embedded");
const mark = (i, big = false) =>
  i.kind && i.kind !== "login"
    ? badge(i.kind)
    : `<span aria-hidden="true" class="mark item-initials ${symbol(i)} ${big ? "big" : ""}">${esc(Array.from(i.title.trim()).slice(0,2).join("") || "•")}</span>`;
function itemTags(i) {
  return i.tags ?? (i.tag ? [i.tag] : []);
}
// Source folders remain ordinary tags. Match complete slash-delimited paths,
// including secondary tags, without conflating e.g. Work and Workshop.
function inTagTree(item, query) {
  const path = query.trim().toLowerCase();
  if (!path) return itemTags(item).length > 0;
  const prefix = path.endsWith("/") ? path : path + "/";
  return itemTags(item).some(tag => {
    const value = tag.toLowerCase();
    return value === path || value.startsWith(prefix);
  });
}
function websites(item) {
  return item?.sites ?? (item?.site ? [{ url: item.site }] : []);
}
// These are stored client preferences. Never interpret a saved expression here.
function websiteRule(match) {
  const rules = ["Base domain", "Host", "Starts with", "Exact", "Regular expression", "Never"];
  return (Number.isInteger(match) && rules[match]) || "Unknown";
}
function websiteLabel({ url, match }, index) {
  const parts = [index ? "Website " + (index + 1) : "Website"];
  if (plainHttp(url)) parts.push(match === 4 ? "HTTP pattern" : "Unencrypted HTTP");
  if (match != null) parts.push("Match rule · " + websiteRule(match));
  return parts.join(" · ");
}
// Local lookup only. Never fetch the address or change saved matching rules.
function websiteHostname(value) {
  const input = value.trim();
  if (!input || /[\s\\\x00-\x1f]/.test(input)) return "";
  const address = input.replace(/^https?:\/\//i, "");
  const authority = address.split(/[/?#]/, 1)[0];
  if (!authority || /[@%*]/.test(authority) || authority.endsWith(":")) return "";
  try {
    const host = new URL("https://" + address).hostname;
    return host.replace(/\.$/, "");
  } catch {
    return "";
  }
}
// Web origins require an explicit scheme. URL normalizes default ports.
function webOrigin(value) {
  const input = value.trim();
  if (!/^https?:\/\//i.test(input) || !websiteHostname(input)) return "";
  try {
    return new URL(input).origin;
  } catch {
    return "";
  }
}
function hasWebOrigin(entry, origin) {
  return websites(entry).some(site => {
    if (site.match === 4) return false;
    const candidate = webOrigin(site.url);
    return origin === null ? !!candidate : !!origin && candidate === origin;
  });
}
function literalHostname(site) {
  return site.match === 4 ? "" : websiteHostname(site.url);
}
// Only expand the literal name the user entered. No public suffix guesses,
// pattern evaluation, DNS lookups or changes to stored match rules.
function inHostTree(candidate, host) {
  return !!host && (candidate === host || candidate.endsWith("." + host));
}
function exactUsername(item, value) {
  return ["login", "email"].includes(item.kind || "login") &&
    Boolean(item.username) && (!value || item.username === value);
}
const searchFields = {
  title: "Title", exactTitle: "Exact title", username: "Username", exactUser: "Exact username", site: "Website", hostname: "Hostname", hostTree: "Host and subdomains", origin: "Web origin", pattern: "URL pattern", tag: "Tag", tree: "Tag and subtags", custom: "Field name",
};
// Explicitly allow searchable data. Neither hidden nor text field values are searched.
function searchableText(item, scope) {
  if (item.deleted) return item.title;
  if (scope === "pattern") return websites(item).filter(site => site.match === 4).map(site => site.url).join(" ");
  if (scope === "custom") return (item.custom || []).map(field => field.name).join(" ");
  const fields = {
    title: item.title,
    username: item.username,
    site: websites(item).map(site => site.url).join(" "),
    tag: itemTags(item).join(" "),
  };
  return scope ? fields[scope] || "" : Object.values(fields).join(" ");
}
// Use identical content tests before saving and after encrypted read-back.
// Only structure is inspected, never the values of custom fields.
const ruleFilters = Object.fromEntries([0, 1, 2, 3, 4, 5].map(rule => [
  "rule" + rule, ["Website rule · " + websiteRule(rule),
    item => websites(item).some(site => site.match === rule)],
]));
const importContents = {
  noUsername: ["Logins without usernames", item => (item.kind || "login") === "login" && !item.username?.trim()],
  noSite: ["Logins without websites", item => (item.kind || "login") === "login" && !websites(item).some(site => site.url.trim())],
  loginNotes: ["Logins with notes", item => (item.kind || "login") === "login" && !!item.notes],
  multiline: ["Multiline notes", item => /[\r\n]/.test(item.notes || "")],
  noOrigin: ["Sites outside web origin search", item =>
    websites(item).some(site => site.url.trim() && (site.match === 4 || !webOrigin(site.url)))],
  repeatedSite: ["Repeated website addresses", item => repeatedSites(websites(item)).length > 0],
  matchRules: ["Website match rules", item => websites(item).some(site => site.match != null)],
  ...ruleFilters,
  multiSite: ["Multiple websites", item => websites(item).length > 1],
  multiTag: ["Multiple tags", item => itemTags(item).length > 1],
  textField: ["Text fields", item => item.custom?.some(field => field.type === 0)],
  hiddenField: ["Hidden fields", item => item.custom?.some(field => field.type === 1)],
};
const importChecks = {
  reuse: ["Reused password", (item, groups = reused) => groups.has(item.id)],
  short: ["Under 16 characters", shortPassword],
  missing: ["No password", missingPassword],
  http: ["HTTP website", hasHttp],
};
const importFilters = {
  favorite: ["Favorites", item => item.favorite],
  ...importChecks, ...importContents,
  similar: ["Similar logins", item => relatedAccounts.has(item.id)],
};
function resetSearch() {
  query = fieldFilter = typeFilter = importFilter = batchTag = "";
}
const options = (entries, current) => Object.entries(entries).map(([key, label]) =>
    `<option value="${key}" ${key === current ? "selected" : ""}>${label}</option>`).join("");
const orders = { recent: "Newest", oldest: "Oldest", asc: "Title A–Z", desc: "Title Z–A" };
function sortOptions() {
  return view === "imported"
    ? options({ file: "File order", ...orders }, batchOrder)
    : options(orders, order);
}
function batchTags(batch) {
  const counts = new Map();
  for (const item of batch) {
    const tags = itemTags(item);
    for (const tag of tags.length ? new Set(tags) : [""])
      counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  // Keep the selected filter visible after the last item loses this tag.
  if (batchTag && !counts.has(batchTag.slice(1))) counts.set(batchTag.slice(1), 0);
  const choices = [...counts.keys()].sort().map(tag => {
    const label = tag ? "Tag · " + tag : "Untagged";
    return `<option value=":${esc(tag)}" ${batchTag === ":" + tag ? "selected" : ""}>${esc(label)} · ${counts.get(tag)}</option>`;
  });
  return `<select id="batch-tag" aria-label="Filter last import by tag or folder">
    <option value="">All tags and folders</option>${choices.join("")}
  </select>`;
}
function filters() {
  const batch = view === "imported" ? itemsInView() : null;
  const checks = batch && Object.fromEntries(Object.entries(importFilters).flatMap(([key, [label, matches]]) => {
    const count = batch.filter(item => matches(item)).length;
    // Keep an active rule visible if an edit removed its last match.
    if (!count && key !== importFilter && Object.hasOwn(ruleFilters, key)) return [];
    return [[key, label + " · " + count]];
  }));
  return `<div class="vault-filters">
    <select id="type-filter" aria-label="Filter by item type">
      <option value="">All types</option>
      ${options(Object.fromEntries(Object.entries(formats).map(([k,v]) => [k,v[0]])), typeFilter)}
    </select>
    <select id="field-filter" aria-label="Search in">
      <option value="">Basic fields</option>${options(searchFields, fieldFilter)}
      ${batch ? options({ record: "File record or range" }, fieldFilter) : ""}
    </select>
    ${btn("resetSearch", "close", "Clear search and filters")}
    ${batch ? `<select id="import-filter" aria-label="Review last import">
      <option value="">All imported items · ${batch.length}</option>
      ${options(checks, importFilter)}
    </select>${batchTags(batch)}` : ""}
  </div>`;
}
function list() {
  stopCode();
  const terms = query.toLowerCase().trim().split(/\s+/);
  const byRecord = view === "imported" && fieldFilter === "record";
  const records = byRecord && query.trim() ? recordNumbers(query) : undefined;
  const origin = fieldFilter === "origin" && query.trim() ? webOrigin(query) : null;
  const exactHost = fieldFilter === "hostname";
  const hostTree = fieldFilter === "hostTree";
  const host = exactHost || hostTree ? websiteHostname(query) : "";
  const items = itemsInView().filter((i) => {
    if (view === "imported" && importFilter && !importFilters[importFilter][1](i)) return false;
    if (view === "imported" && batchTag) {
      const tags = itemTags(i);
      if (batchTag === ":" ? tags.length : !tags.includes(batchTag.slice(1))) return false;
    }
    if (typeFilter && (i.kind || "login") !== typeFilter) return false;
    if (byRecord) return records === undefined || records?.has(lastImport.get(i.id));
    if (fieldFilter === "exactTitle") return !query || i.title === query;
    if (fieldFilter === "exactUser") return exactUsername(i, query);
    if (fieldFilter === "tree") return inTagTree(i, query);
    if (fieldFilter === "origin") return hasWebOrigin(i, origin);
    if (exactHost || hostTree) return websites(i).some(site => {
      const candidate = literalHostname(site);
      if (!query.trim()) return !!candidate;
      return hostTree ? inHostTree(candidate, host) : !!host && candidate === host;
    });
    if (fieldFilter === "pattern" && !websites(i).some(site => site.match === 4)) return false;
    if (fieldFilter === "custom" && !i.custom?.length) return false;
    const text = searchableText(i, fieldFilter).toLowerCase();
    return terms.every(term => text.includes(term));
  });
  const active = query || typeFilter || fieldFilter || importFilter || batchTag;
  $('[data-a="resetSearch"]').disabled = !active;
  $("#results").textContent = active ? `${items.length} ${items.length === 1 ? "match" : "matches"}` : "";
  $("#field-filter").hidden = $("#type-filter").hidden = view === "trash";
  $(".search input").placeholder = view === "trash" ? "Search deleted titles" : byRecord ? "File records, e.g. 3, 10-25, 42" : fieldFilter ? "Search by " + searchFields[fieldFilter].toLowerCase() : "Search personal vault";
  const sort = view === "imported" ? batchOrder : order;
  const byTitle = sort === "asc" || sort === "desc";
  const direction = sort === "oldest" || sort === "asc" ? 1 : -1;
  if (sort === "file") items.sort((a, b) => lastImport.get(a.id) - lastImport.get(b.id));
  else items.sort((a, b) => direction * (byTitle
    ? a.title.localeCompare(b.title)
    : Date.parse(a.updated) - Date.parse(b.updated)));
  const grouping = view === "reuse" ? reused : view === "similar" ? relatedAccounts : null;
  if (grouping) items.sort((a, b) => grouping.get(a.id) - grouping.get(b.id));
  const current = items.find((i) => i.id === selected) || items[0];
  const emptyVault = view === "vault" && !items.length && !active && !interruptedImport;
  selected = current?.id;
  $(".listtop h1").textContent = title();
  let group;
  function heading(i) {
    if (sort === "file") return "";
    const next = grouping ? (view === "reuse" ? "Group " : "Username ") + grouping.get(i.id) : byTitle
      ? Array.from(i.title)[0]?.toUpperCase()
      : new Date(i.updated).toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
        });
    if (next === group) return "";
    group = next;
    return `<h2 class="group">${esc(next)}</h2>`;
  }
  const totalsOpen = $("#import-totals")?.open;
  $(".listbody").innerHTML =
    items
      .map(
        (i) =>
          `${heading(i)}<button aria-pressed="${i.id === selected}" class="item ${i.id === selected ? "selected" : ""}" data-a="item:${esc(i.id)}">${mark(i)}<span><strong>${esc(i.title)}</strong><small>${view === "imported" ? `Record ${lastImport.get(i.id)} · ` : ""}${esc(i.deleted ? "Moved to trash" : i.username || i.site || formats[i.kind || "login"][0])}</small></span>${i.favorite ? `<span class="gold">${icon("star", 15)}</span>` : ""}</button>`,
      )
      .join("") ||
    (emptyVault
      ? `<section class="vault-start">
          <h2>Your vault is empty</h2>
          <p>Use invented data only. Try a sample from 1Password, Bitwarden or KeePass without exporting your passwords.</p>
          <button class="primary" data-a="samples">Try a sample import</button>
          <button class="border" data-a="pick:login">Create a login</button>
          ${trash.length ? '<button class="border" data-a="nav" data-view="trash">Review trash</button>' : ""}
        </section>`
      : view === "trash"
      ? `<p class="empty">${active ? "No deleted titles match." : "No items available to restore."}</p>`
      : view === "missing" && !active
      ? '<p class="empty">No logins, email accounts or Wi-Fi entries without a password.</p>'
      : view === "short" && !active
      ? '<p class="empty">No saved passwords under 16 characters in these categories.</p>'
      : view === "http" && !active
      ? '<p class="empty">No saved addresses start with http://.</p>'
      : view === "similar" && !relatedAccounts.size
      ? '<p class="empty">No saved accounts share both a username and a website hostname.</p>'
      : view === "reuse" && !reused.size
      ? '<p class="empty">No repeated passwords found in logins, email accounts or Wi-Fi networks.</p>'
      : '<p class="empty">No matching items. Try another search or add a new item.</p>');
  if (fieldFilter === "origin")
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Include http:// or https:// and the port, e.g. https://demo.test:8443. Paths and patterns are ignored.</p>');
  if (hostTree)
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">example.test includes mail.example.test. Ports, paths and saved patterns are ignored.</p>');
  if (exactHost)
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Exact hostname across saved addresses. Patterns, ports and paths are ignored. Subdomains are separate.</p>');
  if (fieldFilter === "exactTitle")
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Enter the full title, including capitalization and spaces.</p>');
  if (fieldFilter === "exactUser")
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Full login usernames and email addresses only. Case, spaces and email tags must match.</p>');
  if (fieldFilter === "tree")
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Work includes Work/Team. Use Work/ to search only below Work.</p>');
  if (fieldFilter === "pattern")
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Search saved regular expressions as plain text. Patterns never run here.</p>');
  if (view === "imported") {
    const hint = records === null ? (query.length > 4096
      ? "The record filter exceeds 4,096 characters. Shorten it with ranges."
      : "Use record numbers from 1 to 500, separated by commas or ascending ranges.") : {
      similar: "Open Similar logins to compare these entries with the rest of the vault.",
      noUsername: "A standalone password may have no username. Compare the original before adding one.",
      noSite: "Some logins are for apps. Add a website only after checking the address against the source.",
      loginNotes: "Compare the notes on each login with the source. Secure notes are listed separately.",
      multiline: "Check line breaks in imported login notes and secure notes.",
      repeatedSite: "The same address appears more than once in each item. Compare matching rules before removing anything.",
      matchRules: "Check each website’s saved match rule. NostosKey does not run imported patterns.",
      multiSite: "Compare website order and matching rules with your source.",
      multiTag: "Check each tag, including nested paths.",
      textField: "Check the labels and values of visible custom fields.",
      hiddenField: "Hidden fields stay masked until you reveal them individually.",
      reuse: "These imported passwords also appear elsewhere in the active vault. Open Reused passwords to see the groups.",
      short: "These passwords have fewer than 16 characters. Length alone cannot establish strength.",
      missing: "An empty password may be intentional. Compare it with the original vault.",
      http: "At least one address uses HTTP. Verify the destination before signing in.",
    }[Object.hasOwn(ruleFilters, importFilter) ? "matchRules" : importFilter] || "Numbers refer to the original file records, excluding the header. Locking clears this list. Your saved items stay in the vault.";
    $(".listbody").insertAdjacentHTML("afterbegin", `<p class="reuse-info">${esc(hint)}</p>`);
    if (lastImportTotals) {
      const { total, matching, unsupported, unchecked, verified } = lastImportTotals;
      const { uncheckedRanges, matchingRanges, unsupportedRanges, unattemptedRecords } = lastImportTotals;
      $(".listbody").insertAdjacentHTML("afterbegin", `<details class="reuse-info" id="import-totals" ${totalsOpen ? "open" : ""}>
        <summary>Import summary · ${verified} verified${unattemptedRecords.length ? ` · ${unattemptedRecords.length} not attempted` : ""}</summary>
        <p>At import · ${total} record${total === 1 ? "" : "s"} · ${unchecked} unchecked · ${matching} matching · ${unsupported} unsupported.</p>
        <p>Saved file records · ${esc(recordRanges([...lastImport.values()]))}</p>
        ${unattempted(unattemptedRecords)}
        ${unchecked ? `<p>Unchecked file records · ${esc(uncheckedRanges)}</p>` : ""}
        ${matching ? `<p>Matching file records · ${esc(matchingRanges)}</p>` : ""}
        ${unsupported ? `<p>Unsupported file records · ${esc(unsupportedRanges)}</p>` : ""}
        <p>These totals stay the same after edits or filtering. Locking clears this summary.</p>
      </details>`);
    }
  }
  if (view.startsWith("review:"))
    $(".listbody").insertAdjacentHTML("afterbegin", `<div class="reuse-info"><button class="vh-return" data-a="nav" data-view="health">${icon("back",15)} Vault Health</button><p>${view === "review:breach" ? "Change the matching password at each service, then save the replacement here." : healthChecks[view.slice(7)][2]}</p></div>`);
  if (view === "missing" && items.length)
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">An empty password can be intentional. If you imported these items, compare them with your source vault. A new password here will not change the account at the service.</p>');
  if (view === "short")
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Saved login, email and Wi-Fi passwords under 16 characters. Length alone cannot establish strength. Change passwords at the service before updating the vault.</p>');
  if (view === "http" && items.length)
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">These items include a plain HTTP address. Verify the correct HTTPS address before signing in. No websites were contacted.</p>');
  if (view === "similar" && items.length)
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Grouped by exact username. Each login shares at least one hostname with another entry. Accounts on different paths may be separate. Compare them before making changes.</p>');
  if (view === "reuse" && items.length)
    $(".listbody").insertAdjacentHTML("afterbegin", '<p class="reuse-info">Each group shares one password. Change it with each service first, then update the saved item. Checked in this browser only.</p>');
  $(".detail").innerHTML =
    btn("back", "back", "Back to items", "back") +
    (current
      ? detail(current)
      : emptyVault
      ? '<p class="empty">Preview samples in this browser. Nothing is saved until you choose to import.</p>'
      : '<p class="empty">Select an item to see its details.</p>');
  requestAnimationFrame(resumeCodes);
  $(".detail .matches")?.addEventListener("toggle", () => matchingLogins(current));

}
// Group numbers alone cannot tell which sites two accounts share.
function matchingLogins(item) {
  const section = $(".detail .matches");
  if (!section?.open || !section.isConnected || item.id !== selected) return;
  const hosts = new Set(websites(item).map(literalHostname).filter(Boolean));
  const links = [];
  for (const other of items) {
    if (other.id === item.id || !exactUsername(other, item.username)) continue;
    const shared = new Set(websites(other).map(literalHostname).filter(host => hosts.has(host)));
    if (shared.size)
      links.push(`<button data-a="match:${esc(other.id)}"><strong>${esc(other.title)}</strong><small>${esc([...shared].join(", "))}</small></button>`);
  }
  section.querySelector("div").innerHTML = links.join("");
}
function updatedLabel(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Update time unavailable";
  const label = date.toLocaleString("en-US", {dateStyle:"full", timeStyle:"long"});
  return `Last updated <time datetime="${date.toISOString()}">${esc(label)}</time>`;
}
function strengthBadge(i) {
  if (!i?.password || !usesPassword(i)) return "";
  const match = breach.has(i.id);
  const band = match ? 0 : healthBand(i.password);
  const label = match ? "Breach match" : ["Weak","Fair","Good","Strong"][band];
  return `<span class="strength band-${band}" title="Vault Health estimate">${label}</span>`;
}
function detail(i) {
  if (i.deleted)
    return `<div class="content trash-detail">
      <div class="summary row">${icon("history", 25)}<h1>${esc(i.title)}</h1></div>
      <p>Moved to trash ${time(Date.parse(i.updated) / 1000)}</p>
      <p>Restore this item to view or edit it. Items in trash may expire under your server’s retention policy.</p>
      <button class="primary" data-a="restore">Restore item</button></div>`;
  const [label, symbol, user, secret] = formats[i.kind || "login"];
  const codes = [], others = [];
  (i.custom || []).forEach((f,n) => {
    (extraInfo(f).kind === "otp" ? codes : others).push(extraDetail(f,n));
  });

  const field = (title, value, action, extra = "") =>
    `<div class="data between"><div><small>${title}</small><div class="value">${esc(value || "—")}</div></div><div class="actions">${extra}${value ? btn("copy:" + action, "copy", "Copy " + title.toLowerCase()) : ""}</div></div>`;
  return `<div class="detailbar between"><div class="row">${icon("vault", 16)} Personal <span> / </span> ${icon(symbol, 16)} ${label}</div>
 <div class="actions">${btn("favorite", "star", i.favorite ? "Remove favorite" : "Add favorite", i.favorite ? "icon gold" : "icon")}<button data-a="editItem" class="border">${icon("edit", 16)} Edit</button></div></div>
 <div class="content"><div class="summary row">${mark(i, true)}<h1>${esc(i.title)}</h1></div>
 ${
   i.kind === "note"
     ? ""
     : `<div class="card">${field(user, i.username, "username",
        exactUsername(i, "") ? btn("sameUser", "search", "Find items with this exact username") : "")}
 ${i.hasPasskey ? `<div class="data between saved-key"><div><small>Passkey</small><div class="value">Saved with this login</div></div>${icon("key",18)}</div>` : ""}
 <div class="data between password-line"><div><small>${secret}</small>${i.password
   ? '<div class="value password">••••••••••••</div>'
   : `<div class="value muted">${secret === "Password" ? "No password saved" : "No value saved"}</div>`}</div>
   ${i.password ? `<div class="actions">${strengthBadge(i)}${btn("reveal", "eye", "Reveal password")}${btn("copy:password", "copy", "Copy password")}</div>` : ""}</div>
 ${codes.join("")}</div>`
 }${i.kind === "note" ? codes.join("") : ""}${websites(i).map((site, index) => field(websiteLabel(site, index), site.url, "url-" + index,
   literalHostname(site) ? btn("sameHost:" + index, "search", "Find items on the same hostname as website " + (index + 1)) : "")).join("")}
 ${others.join("")}
 ${i.notes ? `<div class="data between"><div><small>Notes</small><div class="note">${esc(i.notes)}</div></div>${btn("copy:notes", "copy", "Copy notes")}</div>` : ""}
 ${itemTags(i).length ? `<div class="data"><small>Tags</small><div class="item-tags">${itemTags(i).map(tag =>
  `<button class="pill" data-a="nav" data-view="tag:${esc(tag)}">${icon("tag",13)}${esc(tag)}</button>`).join("")}</div></div>` : ""}
 ${relatedAccounts.has(i.id) ? '<details class="matches"><summary>Other logins with this username and site</summary><div></div></details>' : ""}
 <div class="foot row">${icon("history", 15)} <span>${updatedLabel(i.updated)}</span></div></div>`;
}
const lastImport = new Map();
let lastImportTotals = null;
let items = [],
  trash = [],
  view = "vault",
  selected,
  order = "recent",
  batchOrder = "file",
  query = "",
  fieldFilter = "",
  typeFilter = "",
  importFilter = "",
  batchTag = "",
  timer,
  mask,
  idle,
  account = "",
  generation = 0,
  busy = false;
const symbols = [
  "field",
  "orbit",
  "leaf",
  "layers",
  "sun",
  "relay",
  "wave",
  "star",
];
function symbol(i) {
  const ix = [
    "Fieldwork",
    "Orbit Mail",
    "Evergreen",
    "Studio Layers",
    "Daybreak",
    "Relay",
    "Tidal",
    "Northstar",
  ].indexOf(i.title);
  return symbols[
    ix < 0
      ? Array.from(i.title).reduce((a, c) => a + c.codePointAt(0), 0) %
        symbols.length
      : ix
  ];
}
const defaultSymbols = "!@#$%_-";
// Printable ASCII punctuation only. Keep the symbol set separate from letters and digits.
const validSymbols = value => /^[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]+$/.test(value);
// Limit exclusions so both letter cases and at least six digits remain
// available even when similar characters are omitted.
function validExclusions(value) {
  return /^[a-zA-Z0-9]*$/.test(value) && value.replace(/[0-9]/g, "").length <= 8 &&
    value.replace(/[a-zA-Z]/g, "").length <= 2;
}
function syncExclusions() {
  const field = $("#excluded");
  const valid = validExclusions(field.value);
  field.setAttribute("aria-invalid", String(!valid));
  $("#exclude-error").textContent = valid ? "" : "Use up to 8 letters (A–Z, a–z) and 2 digits without spaces. Set punctuation in Allowed symbols.";
  return valid;
}
function generate(length = 24, numbers = true, symbols = true, avoid = true, allowed = defaultSymbols,
    minNumbers = 1, minSymbols = 1, excluded = "") {
  // Bound rejection costs when a site permits just one punctuation mark.
  if (![1, 2, 3].includes(minNumbers) || ![1, 2, 3].includes(minSymbols)) throw Error();
  if (!Number.isInteger(length) || length < 16 || length > 128) throw Error();
  if (symbols && !validSymbols(allowed)) throw Error();
  const groups = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz"];
  const minima = [1, 1];
  if (numbers) minima.push(minNumbers);
  if (symbols) minima.push(minSymbols);
  if (numbers) groups.push("0123456789");
  if (symbols) groups.push([...new Set(allowed)].join(""));
  if (!validExclusions(excluded)) throw Error();
  const alphabet = groups.join("").split("").filter(c => !excluded.includes(c)).join("");
  const chars = avoid ? alphabet.replace(/[IOlo01]/g, "") : alphabet;
  const limit = 256 - (256 % chars.length);
  // Reject out-of-range bytes and candidates missing a selected group.
  for (;;) {
    let candidate = "";
    while (candidate.length < length) {
      for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
        if (byte < limit) candidate += chars[byte % chars.length];
        if (candidate.length === length) break;
      }
    }
    const counts = groups.map(() => 0);
    for (const c of candidate) counts[groups.findIndex(group => group.includes(c))]++;
    if (counts.every((count, i) => count >= minima[i]))
      return candidate;
  }
}
// Reject the incomplete final interval so each choice is equally likely.
function randomIndex(size) {
  if (!Number.isInteger(size) || size < 1 || size > 65536) throw Error();
  const draw = new Uint16Array(1);
  const limit = 65536 - (65536 % size);
  do { crypto.getRandomValues(draw); } while (draw[0] >= limit);
  return draw[0] % size;
}
function generateUsername() {
  const words = phraseWords.filter(word => /^[a-z]{3,8}$/.test(word));
  const word = () => words[randomIndex(words.length)];
  return word() + word() + String(randomIndex(1000)).padStart(3, "0");
}
// Offer plus tags only for simple untagged addresses that still fit the
// username field and the local-part limit. This never queries a provider.
function canAddEmailTag(value) {
  if (value.length > 171) return false;
  const [local, domain, extra] = value.split("@");
  if (extra !== undefined || !domain || local.length > 55 ||
      !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(local)) return false;
  const labels = domain.split(".");
  return labels.length >= 2 && labels.every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
function updateEmailTag() {
  const section = $("#email-tag");
  if (section) section.hidden = !canAddEmailTag($("#username").value);
}
const validSeparator = value => value === " " || (value.length === 1 && validSymbols(value));
function generatePhrase(count, separator, capitalize, addDigit) {
  if (!Number.isInteger(count) || count < 6 || count > 12 ||
      !validSeparator(separator) || phraseWords.length !== 7776) throw Error();
  const words = Array.from({ length: count }, () => {
    const word = phraseWords[randomIndex(phraseWords.length)];
    return capitalize ? word[0].toUpperCase() + word.slice(1) : word;
  });
  if (addDigit) words[randomIndex(count)] += String(randomIndex(10));
  return words.join(separator);
}
function syncLength() {
  const input = $("#exact-size");
  const valid = /^[1-9][0-9]{1,2}$/.test(input.value) &&
    Number(input.value) >= 16 && Number(input.value) <= 128;
  if (valid) $("#size").value = input.value;
  input.setAttribute("aria-invalid", String(!valid));
  $("#size-error").textContent = valid ? "" : "Enter a whole number from 16 to 128.";
  return valid;
}
function generatorOptions() {
  return `<button type="button" class="undo-generation" hidden>Undo password generation</button>
    <details class="password-options">
    <summary>Password options · <span id="size-label">24 characters</span></summary>
    <button type="button" class="border" data-a="restoreGenerator">Restore generator defaults</button>
    <label>Generate<select id="generator-mode"><option value="random">Characters</option><option value="phrase">Passphrase</option></select></label>
    <div id="phrase-options" hidden>
      <label>Words<input id="word-count" type="range" min="6" max="12" value="8"></label>
      <label>Separator<select id="separator"><option value=".">Period</option><option value="-">Hyphen</option><option value="_">Underscore</option><option value=" ">Space</option><option value="custom">Custom</option></select></label>
      <div id="custom-separator" hidden>
        <label>Separator character<input id="separator-char" autocomplete="off" spellcheck="false" aria-describedby="separator-error" placeholder="!"></label>
        <div id="separator-error" role="alert"></div>
      </div>
      <label><input id="phrase-capitalize" type="checkbox"> Capitalize each word</label>
      <label><input id="phrase-digit" type="checkbox"> Add a digit to one random word</label>
      <small>Choose Generate to replace the password with random words from the EFF Long Wordlist stored in this app.</small>
    </div>
    <div id="character-options">
    <div class="length-row">
      <label>Length<input id="size" type="range" min="16" max="128" value="24"></label>
      <input id="exact-size" inputmode="numeric" autocomplete="off" value="24"
        aria-label="Exact password length" aria-describedby="size-error">
    </div>
    <div id="size-error" role="alert"></div>
    ${["numbers", "symbols"].map(group => `<div class="generator-group">
      <label><input id="${group}" type="checkbox" checked> ${group === "numbers" ? "Numbers" : "Symbols"}</label>
      <label>Minimum<select id="min-${group}" aria-label="Minimum ${group}">
        <option>1</option><option>2</option><option>3</option>
      </select></label>
    </div>`).join("")}
    <label>Allowed symbols<input id="allowed-symbols" value="${defaultSymbols}" maxlength="64" autocomplete="off" spellcheck="false" aria-describedby="symbols-error"></label>
    <div id="symbols-error" role="alert"></div>
    <label><input id="avoid" type="checkbox" checked> Avoid similar characters</label>
    <label>Exclude characters<input id="excluded" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="exclude-help exclude-error"></label>
    <div id="exclude-error" role="alert"></div>
    <small id="exclude-help">Optional · Up to 8 letters and 2 digits, case-sensitive. Exclusions reduce the available characters. Use only if required.</small>
    <small>Includes upper and lowercase letters. Choose Generate to replace the password.</small>
    </div>
  </details>`;
}
// Keep only the pre-generation value on this editor's undo handler.
// Manual input invalidates it, and closing the editor drops the controls.
function offerGenerationUndo(input, undo) {
  if (!undo.hidden) return;
  const previous = input.value;
  const clear = () => {
    undo.hidden = true;
    undo.onclick = null;
    input.removeEventListener("input", clear);
  };
  input.addEventListener("input", clear);
  undo.hidden = false;
  undo.onclick = () => {
    if (busy) return;
    conceal();
    input.value = previous;
    if (input.id === "username") updateEmailTag();
    clear();
    input.focus();
    toast(input.id === "username" ? "Previous username restored" : "Previous password restored");
  };
}
function toast(message) {
  clearTimeout(timer);
  $("#toast").textContent = message;
  timer = setTimeout(() => ($("#toast").textContent = ""), 2600);
}
function usesPassword(item) {
  return ["login", "wifi", "email"].includes(item.kind || "login");
}
function missingPassword(item) {
  return usesPassword(item) && !item.password;
}
// Group locally while unlocked. Only item IDs and group numbers survive the scan.
function passwordGroups(entries) {
  const groups = new Map(), result = new Map();
  for (const i of entries) {
    if (!i.password || !usesPassword(i)) continue;
    if (!groups.has(i.password)) groups.set(i.password, []);
    groups.get(i.password).push(i.id);
  }
  let number = 0;
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    number++;
    for (const id of ids) result.set(id, number);
  }
  return result;
}
let reused = new Map();
// Keep only IDs and temporary group numbers. The same username can occur
// across multiple pairs of matching hosts, so group by account name.
const relatedAccounts = new Map();
function groupRelatedAccounts(entries) {
  relatedAccounts.clear();
  const names = new Map();
  for (const entry of accountOverlaps(entries, []).keys()) {
    if (!names.has(entry.username)) names.set(entry.username, names.size + 1);
    relatedAccounts.set(entry.id, names.get(entry.username));
  }
}
// A length filter for migration review, not a password strength estimate.
function shortPassword(i) {
  return usesPassword(i) && Boolean(i.password) && Array.from(i.password).length < 16;
}
function plainHttp(url) {
  return /^http:\/\//i.test(url.trim());
}
function hasHttp(item) {
  return websites(item).some(site => plainHttp(site.url));
}
function title() {
  if (view === "review:breach") return "Breach matches";
  if (view.startsWith("review:")) return healthChecks[view.slice(7)][0];
  if (view === "imported") return "Last import";
  if (view === "trash") return "Trash";
  if (view === "missing") return "No saved password";
  if (view === "short") return "Under 16 characters";
  if (view === "http") return "HTTP websites";
  if (view === "similar") return "Similar logins";
  if (view === "reuse") return "Reused passwords";
  return view === "vault"
    ? "All items"
    : view === "star"
      ? "Favorites"
      : view === "untagged"
        ? "Untagged"
        : view.slice(4);
}
function itemsInView() {
  if (view === "review:breach") return items.filter(i => breach.has(i.id));
  if (view.startsWith("review:")) {
    const ids = healthReport(items,reused).findings[view.slice(7)];
    return items.filter(i => ids.has(i.id));
  }
  if (view === "imported") return items.filter(i => lastImport.has(i.id));
  if (view === "trash") return trash;
  if (view === "missing") return items.filter(missingPassword);
  if (view === "short") return items.filter(shortPassword);
  if (view === "http") return items.filter(hasHttp);
  if (view === "similar") return items.filter(i => relatedAccounts.has(i.id));
  if (view === "reuse") return items.filter(i => reused.has(i.id));
  return items.filter(
    (i) =>
      view === "vault" ||
      (view === "star"
        ? i.favorite
        : view === "untagged"
          ? !itemTags(i).length
          : itemTags(i).includes(view.slice(4))),
  );
}
function shell() {
  stopCode();
  const nav = (v, k, t, n) =>
    `<button data-a="nav" data-view="${esc(v)}" class="${view === v ? "active" : ""} ${k === "tag" ? "navtag" : ""}">${icon(k)}<span class="navtext">${esc(t)}</span><span class="count">${n}</span></button>`;
  const counts = new Map();
  for (const item of items)
    for (const tag of itemTags(item)) counts.set(tag, (counts.get(tag) || 0) + 1);
  const tags = [...counts.keys()].sort();
  const untagged = items.filter((i) => !itemTags(i).length).length;
  root.innerHTML = `<div class="shell">
  <header>${vault.preview ? brand : ""}${btn("menu", "menu", "Vault navigation", "mobile icon")}
  <div class="search">${icon("search")}<input type="search" autocomplete="off" spellcheck="false" aria-label="Search vault" placeholder="Search personal vault" value="${esc(query)}"><kbd>/</kbd></div>
  <div class="actions">${btn("sync", "refresh", "Refresh items")}<button class="primary" data-a="new" aria-label="New item">${icon("plus")}<span class="newlabel">New item</span></button></div></header>
  <aside><div class="profile"><span class="avatar">${esc(account[0].toUpperCase())}</span><div><strong>Personal vault</strong><small>${esc(account)}</small></div>${btn("menu", "close", "Close menu", "mobile icon")}</div>
  <div class="sidebar-nav">${nav("vault", "vault", "All items", items.length)}${nav("star", "star", "Favorites", items.filter((i) => i.favorite).length)}
  ${nav("health", "shield", "Vault Health", "")}
  ${lastImport.size ? nav("imported", "history", "Last import", items.filter(i => lastImport.has(i.id)).length) : ""}
  ${nav("trash", "history", "Trash", trash.length)}
  <button data-a="sync:menu">${icon("refresh")}Refresh items</button>
  <p class="navlabel">Security</p>
  ${nav("similar", "user", "Similar logins", relatedAccounts.size)}
  ${nav("reuse", "shield", "Reused passwords", reused.size)}
  ${nav("short", "key", "Short passwords", items.filter(shortPassword).length)}
  ${nav("missing", "key", "No password", items.filter(missingPassword).length)}
  ${nav("http", "globe", "HTTP websites", items.filter(hasHttp).length)}
  <p class="navlabel">Tags</p>
  ${tags.length >= 4 ? `<input type="search" id="tag-search" aria-label="Filter tags" placeholder="Filter tags" spellcheck="false" autocomplete="off" maxlength="100">
  <small role="status" id="tag-count"></small>` : ""}
  ${tags.map((t) => nav("tag:" + t, "tag", t, counts.get(t))).join("")}
  ${untagged || view === "untagged" ? nav("untagged", "tag", "Untagged", untagged) : ""}</div>
  ${vault.preview ? '<div class="previewLabel"><b>Local preview</b>Synthetic items only. Reload to reset your changes.</div>' : ""}
  ${nativeV2 ? '<button data-a="copyV1">' + icon("history") + 'Copy from V1</button>' : ""}
  <button data-a="import">${icon("plus")}Import items</button>
  <button data-a="lock">${icon("lock")}Lock vault</button></aside>
  <section class="workspace"><div class="split"><section class="list"><div class="listtop between"><h1></h1><select id="sort-order" aria-label="Sort items">${sortOptions()}</select></div>${filters()}<div id="results" role="status"></div><div class="listbody"></div><div class="item-status">${icon("shield", 15)}${vault.preview ? "Preview in this tab" : "Encrypted in this browser"}</div></section><section class="detail"></section></div></section></div>`;
  if (view === "health") {
    $(".split").hidden = true;
    $(".workspace").insertAdjacentHTML("afterbegin", healthPanel());
  } else list();
  if (interruptedImport) showImportReminder();
  const filter = $("#tag-search");
  if (!filter) return;
  const buttons = [...document.querySelectorAll("aside .navtag")];
  filter.oninput = () => {
    const term = filter.value.trim().toLowerCase();
    let count = 0;
    for (const button of buttons) {
      button.hidden = !button.querySelector(".navtext").textContent.toLowerCase().includes(term);
      if (!button.hidden) count++;
    }
    $("#tag-count").textContent = !term ? "" : count ? `${count} of ${buttons.length}` : "No matching tags";
  };
  filter.onkeydown = event => {
    if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "Escape" && filter.value) {
      event.preventDefault();
      event.stopPropagation();
      filter.value = "";
      filter.oninput();
    }
    const matches = buttons.filter(button => !button.hidden);
    if (event.key === "ArrowDown" && matches.length) {
      event.preventDefault();
      matches[0].focus();
    }
    if (event.key === "Enter" && matches.length === 1 && !busy) {
      event.preventDefault();
      matches[0].click();
      $(".search input").focus();
    }
  };
}
function resetTimer() {
  clearTimeout(idle);
  if (account) idle = setTimeout(lock, 240000);
}
function lock() {
  stopCode();
  document.body.classList.remove("desk");
  generation++;
  busy = false;
  clearTimeout(idle);
  clearTimeout(mask);
  vault.lock();
  items = [];
  trash = [];
  lastImport.clear();
  lastImportTotals = null;
  interruptedImport = null;
  mutedChecks.clear();
  breach.clear();
  reused.clear();
  relatedAccounts.clear();
  selected = null;
  view = "vault";
  account = "";
  order = "recent";
  batchOrder = "file";
  resetSearch();
  modal.close();
  modal.innerHTML = "";
  $("#toast").textContent = "";
  root.innerHTML = `<div class="login"><form class="loginbox" id="unlock" autocomplete="off">${brand}<h1>Unlock your personal vault</h1><p class="muted">${vault.preview ? "Preview closed. Reopen with fresh synthetic items." : "Use your vault email and separate master password."}</p>${vault.preview ? "" : '<label class="fieldlabel" for="email">Vault email</label><input id="email" name="email" type="email" required maxlength="160"><label class="fieldlabel" for="master">Vault master password</label><input id="master" name="master" type="password" required maxlength="256" autocomplete="off">'}<p class="error" role="alert"></p><button class="primary">${icon("lock")} ${vault.preview ? "Restart preview" : "Unlock vault"}</button><small>Isolated lab · Use invented data only</small></form></div>`;
  if (nativeV2) {
    $("#unlock h1").textContent = "Unlock your V2 vault";
    $("#unlock .muted").textContent = "Use your V2 email and master password. Logins and secure notes open here.";
  } else if (!vault.preview) addKeyInput($("#unlock"));
  if (setupOrigin || standaloneCreation) {
    const back = document.createElement("button");
    back.className = "border";
    back.type = "button";
    back.textContent = "Back to vault creation";
    back.onclick = () => {
      if (!busy) createVaultForm();
    };
    $("#unlock small").before(back);
  }
}
async function refresh(run, showAll = false) {
  const next = await vault.read();
  if (run !== generation) return;
  if (showAll || interruptedImport) {
    view = "vault";
    resetSearch();
    selected = null;
  }
  interruptedImport = null;
  trash = next.filter(i => i.deleted);
  items = next.filter(i => !i.deleted);
  reused = passwordGroups(items);
  if (view === "review:breach") { view = "health"; resetSearch(); selected = null; }
  breach.refresh();
  groupRelatedAccounts(items);
  shell();
  resetTimer();
}
const formats = {
  login: ["Login", "key", "Username", "Password", "website account password"],
  note: ["Secure note", "note", "", "", "text memo"],
  wifi: [
    "Wi-Fi",
    "wifi",
    "Network name (SSID)",
    "Network password",
    "router wireless",
  ],
  email: ["Email account", "mail", "Email address", "Password", "mail inbox"],
  member: [
    "Membership",
    "member",
    "Member ID",
    "PIN or password",
    "loyalty card",
  ],
  license: [
    "Software license",
    "license",
    "Registered to",
    "License key",
    "serial activation",
  ],
};
Object.assign(paths, {
  globe:
    "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0",
  note: "M5 3h14v14l-4 4H5z M9 8h6M9 12h6M14 21v-5h5",
  wifi: "M2 8q10-9 20 0M5 12q7-6 14 0M8 16q4-3 8 0M12 20h.1",
  mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  member:
    "M2 5h20v14H2z M14 10h5m-5 4h3M5 16q3-5 6 0M10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  license: "M3 4h18v16H3z M3 9h18M7 6.5h.2M9 13l-2 2 2 2m6-4 2 2-2 2",
});
const badge = (kind) =>
  `<span class="kind-badge kind-${kind}">${icon(formats[kind][1], 23)}</span>`;
function choose() {
  modal.removeAttribute("aria-describedby");
  modal.dataset.id = "";
  modal.innerHTML = `<section class="chooser">
    <button class="icon dismiss" data-a="cancel" aria-label="Close">${icon("close")}</button>
    <h2 id="item-heading">Add to your vault</h2>
    <label class="type-search">${icon("search")}<input type="search" id="type-search" placeholder="Find a template or enter a website" aria-label="Find an item template" maxlength="100" autocomplete="off" spellcheck="false"></label>
    <div class="type-grid">${Object.entries(formats)
      .map(
        ([k, [label]]) =>
          `<button data-a="pick:${k}">${badge(k)}<span>${label}</span></button>`,
      )
      .join("")}</div>
    <button hidden id="custom-login" data-a="pick:website">${badge("login")}<span></span></button>
    <div class="item-destination">${icon("lock", 15)} Personal vault <span>·</span> Synthetic data only</div></section>`;
  modal.setAttribute("aria-labelledby", "item-heading");
  modal.showModal();
  const search = $("#type-search"),
    custom = $("#custom-login");
  search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    for (const button of modal.querySelectorAll(".type-grid button")) {
      const k = button.dataset.a.split(":")[1];
      button.hidden = !formats[k].join(" ").toLowerCase().includes(q);
    }
    custom.hidden = !!modal.querySelector(".type-grid button:not([hidden])");
    custom.querySelector("span:last-child").textContent = custom.hidden
      ? ""
      : "Create login for “" + search.value.trim() + "”";
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      (
        modal.querySelector(".type-grid button:not([hidden])") || custom
      ).click();
    }
  };
  search.focus();
}
// Each open editor owns its removed rows. Restore the original inputs, including
// their source indexes, so a saved website keeps its matching rule.
function removeDraftRow(row, kind) {
  const parent = row.parentElement;
  const position = Array.from(parent.children).indexOf(row);
  const undo = $("#undo-" + kind);
  const previous = undo.onclick;
  if (row.dataset.source || [...row.querySelectorAll("input")].some(input =>
    input.value || input.dataset.source))
    $("#edit").dataset.dirty = "true";
  row.remove();
  if (kind === "site") numberWebsites();
  undo.hidden = false;
  undo.onclick = () => {
    if (busy) return;
    parent.insertBefore(row, parent.children[position] || null);
    if (kind === "site") numberWebsites();
    undo.onclick = previous;
    undo.hidden = !previous;
    row.querySelector("input").focus();
  };
  undo.focus();
}
// Keep different paths, case, and patterns distinct. Report positions only.
function repeatedSites(sites) {
  const seen = new Map(), repeats = [];
  sites.forEach(({ url, match }, index) => {
    if (!url.trim()) return;
    const first = seen.get(url);
    if (!first) seen.set(url, { index, match });
    else repeats.push({
      first: first.index + 1, next: index + 1,
      differentRules: (first.match ?? null) !== (match ?? null),
    });
  });
  return repeats;
}
function checkWebsiteRows() {
  const warning = $("#website-warning");
  if (!warning) return;
  const sites = Array.from(document.querySelectorAll(".website-row input"), input =>
    ({ url: input.value, match: input.dataset.rule }));
  const messages = repeatedSites(sites).map(({ first, next, differentRules }) =>
    `Websites ${first} and ${next} repeat an address` +
    (differentRules ? " with different matching rules." : "."));
  if (messages.length) messages.push("Saving keeps all entries.");
  const http = [];
  sites.forEach(({ url, match }, index) => {
    if (match !== websiteRule(4) && plainHttp(url)) http.push(index + 1);
  });
  if (http.length) {
    const where = http.length === 1 ? "Website " + http[0] + " uses" : "Websites " + http.join(", ") + " use";
    messages.push(where + " HTTP. Check whether HTTPS is available before signing in.");
  }
  const text = messages.join(" ");
  if (warning.textContent !== text) warning.textContent = text;
}
function numberWebsites() {
  document.querySelectorAll(".website-row").forEach((el, n) => {
    const input = el.querySelector("input"), label = el.querySelector("label");
    input.id = label.htmlFor = n ? "site-" + n : "site";
    label.textContent = (n ? "Website " + (n + 1) : "Primary website") +
      (input.dataset.rule ? " · " + input.dataset.rule : "");
    el.querySelector('[data-a="removeSite"]').setAttribute("aria-label", "Remove website " + (n + 1));
    const promote = el.querySelector('[data-a="primarySite"]');
    const earlier = el.querySelector('[data-a="earlierSite"]');
    earlier.hidden = n < 2;
    earlier.setAttribute("aria-label", "Move up one position for website " + (n + 1));
    promote.hidden = !n;
    promote.setAttribute("aria-label", "Make website " + (n + 1) + " primary");
  });
  checkWebsiteRows();
}
function websiteRow(url, source, n, match) {
  const id = n ? "site-" + n : "site";
  return `<div class="entry website-row">${icon("globe", 17)}
    <label for="${id}">${n ? "Website " + (n + 1) : "Primary website"}</label>
    <input id="${id}" data-source="${source ?? ""}" data-rule="${match == null ? "" : websiteRule(match)}" value="${esc(url)}"
      placeholder="https://example.com" maxlength="500" spellcheck="false">
    <button class="icon" type="button" data-a="primarySite" title="Make primary" aria-label="Make website ${n + 1} primary" ${n ? "" : "hidden"}>${icon("back",16)}</button>
    <button type="button" data-a="earlierSite" hidden>Move up</button>
    <button class="icon" type="button" aria-label="Remove website ${n + 1}" data-a="removeSite">${icon("close",16)}</button></div>`;
}
function websiteEditor(i, suggestion) {
  const sites = [...websites(i)];
  if (!sites.length) sites.push({url:suggestion});
  return `<div class="website-list">${sites.map((s,n) => websiteRow(s.url,s.index,n,s.match)).join("")}
    <button type="button" data-a="addSite">${icon("plus",14)} Add website</button></div>
    <small role="status" id="website-warning"></small>
    <button class="undo-row" type="button" id="undo-site" hidden>Undo website removal</button>`;
}
function appendTag(value = "") {
  const row = document.createElement("div");
  row.className = "entry extra-tag";
  row.innerHTML = `${icon("tag",17)}<label>Additional tag<input maxlength="40" list="tag-options" spellcheck="false"></label>
    <button class="icon" type="button" aria-label="Remove tag" data-a="removeTag">${icon("close",16)}</button>`;
  const input = row.querySelector("input");
  input.defaultValue = value;
  $("#extra-tags").append(row);
  return input;
}
// Single-line controls strip line breaks. Omit those fields from FormData
// so unrelated edits retain the original value without exposing it.
const multilineValue = value => /[\r\n]/.test(value ?? "");
const preservedValue = label =>
  `<p class="preserved-value">${esc(label)} contains line breaks and will be kept unchanged.</p>`;
function editor(i, kind = i?.kind || "login", suggestion = "") {
  const keepTitle = multilineValue(i?.title);
  const keepTags = i && itemTags(i).some(multilineValue);
  const keepSites = websites(i).some(site => multilineValue(site.url));
  const keepUser = multilineValue(i?.username);
  const keepSecret = multilineValue(i?.password);
  const [label, , user, secret] = formats[kind];
  const site = /^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(suggestion)
    ? /^https?:/i.test(suggestion)
      ? suggestion
      : "https://" + suggestion
    : "";
  const tagOptions = [
    ...new Set(items.flatMap(itemTags).filter(tag => !multilineValue(tag))),
  ].sort();
  const field = (k, name, max, placeholder, value = i?.[k] || "") =>
    `<div class="entry entry-${k}">${icon({ username: "user", site: "globe", tag: "tag" }[k], 17)}<label for="${k}">${name}</label><input name="${k}" id="${k}" ${k === "tag" ? 'list="tag-options"' : ""} value="${esc(value)}" placeholder="${placeholder}" maxlength="${max}" spellcheck="false"></div>`;
  modal.setAttribute("aria-labelledby", "item-heading");
  modal.innerHTML = `<form id="edit" ${kind === "note" ? "data-note" : ""} autocomplete="off">
    <div class="edit-bar">${i ? "<span></span>" : `<button type="button" class="icon" data-a="choose" aria-label="Back to templates">${icon("back")}</button>`}
    <h2 id="item-heading">${i ? "Edit item" : "New item"}</h2>
    <button type="button" class="icon" data-a="cancel" aria-label="Close editor">${icon("close")}</button></div>
    <div class="edit-body">
    <div class="item-title">${badge(kind)}${keepTitle ? preservedValue("Title") : `<div class="title-input"><label for="title">${label}</label><input name="title" id="title" aria-label="Title" placeholder="Enter a title" required maxlength="100" value="${esc(i?.title || suggestion)}"></div>`}</div>
    ${
      kind === "note"
        ? ""
        : `<div class="entry-group">
    ${keepUser ? preservedValue(user) : kind === "login"
      ? `<div class="entry secret-entry">${icon("user", 17)}
        <div><label for="username">Username</label><input id="username" name="username" maxlength="180" spellcheck="false" placeholder="Email or username" value="${esc(i?.username || "")}"></div>
        <button type="button" class="generate" data-a="generateUser" aria-label="Suggest username" title="Suggest a random username">${icon("refresh", 14)} Suggest</button></div>`
      : field("username", user, 180, user)}
    ${keepSecret ? preservedValue(secret) : `<div class="entry secret-entry">${icon("lock", 17)}<div><label for="password">${secret}</label><input id="password" type="password" name="password" placeholder="Enter ${secret.toLowerCase()}" autocomplete="new-password" maxlength="256"></div>
    <button type="button" class="icon" aria-label="Show password" data-a="show">${icon("eye")}</button>
    ${["login", "wifi", "email"].includes(kind) ? `<button type="button" class="generate" data-a="generate">${icon("refresh", 14)} Generate</button>` : ""}</div>`}</div>
    ${kind === "login" && !keepUser ? `<div id="email-tag" hidden>
      <button type="button" class="undo-row" data-a="addEmailTag" aria-describedby="tag-help">Add random email tag</button>
      <small id="tag-help">Use only if your mailbox accepts +tags. Your original address stays visible.</small>
    </div><button type="button" class="undo-row" id="undo-user" hidden>Undo username suggestion</button>` : ""}
    ${!keepSecret && ["login", "wifi", "email"].includes(kind) ? generatorOptions() : ""}
    ${kind === "wifi" ? "" : keepSites ? preservedValue("The website list") : websiteEditor(i, site)}`
    }
    <div id="custom-rows"></div>
    ${extraMenu()}
    <button class="undo-row" type="button" id="undo-field" hidden>Undo field removal</button>
    <div class="entry entry-notes">${icon("note", 17)}<label for="notes">${kind === "note" ? "Secure note" : "Notes"}</label><textarea id="notes" name="notes" maxlength="2000" spellcheck="false" placeholder="Add notes about this item…"></textarea></div>
    ${keepTags ? preservedValue("The tag list") : `${field("tag", "Tag", 40, tagOptions.length ? "Choose or create a tag" : "Add a tag", i?.tag ?? (view.startsWith("tag:") ? title() : ""))}
    <div id="extra-tags"></div>
    <button type="button" data-a="addTag">${icon("plus",14)} Add another tag</button>
    <button class="undo-row" type="button" id="undo-tag" hidden>Undo tag removal</button>
    <datalist id="tag-options">${tagOptions.map((t) => `<option value="${esc(t)}"></option>`).join("")}</datalist>`}
    ${i ? '<button type="button" class="danger" data-a="delete">Move to trash</button>' : ""}
    <p class="error" role="alert"></p></div>
    <div class="edit-foot"><span>${icon("vault", 16)} Personal vault</span><button type="button" class="icon" data-a="cancel">Cancel</button><button class="primary">Save</button></div></form>`;
  // Parsing textarea markup would drop the first newline of an imported note.
  $("#notes").value = i?.notes ?? "";
  if (!keepTags) for (const tag of i?.tags?.slice(1) || []) appendTag(tag);
  setupExtraMenu();
  for (const field of i?.custom || []) addCustomField(field);
  modal.dataset.id = i?.id || "";
  modal.dataset.kind = kind;
  updateEmailTag();
  if ($("#password"))
    $("#password").value =
      i?.password ?? (["login", "email"].includes(kind) ? generate() : "");
  numberWebsites();
  modal.showModal();
  ($("#title") || $("#notes")).focus();
}
function conceal() {
  for (const b of document.querySelectorAll('[data-a="extraReveal"]')) {
    b.closest(".custom-row").querySelectorAll("input")[1].type = "password";
    b.setAttribute("aria-label","Reveal answer or password");
    b.innerHTML = icon("eye");
  }
  concealImportUsers();
  clearTimeout(mask);
  for (const b of document.querySelectorAll(".custom-data [data-a^=customReveal]")) {
    b.closest(".custom-data").querySelector(".value").textContent = "••••••••";
    b.setAttribute("aria-label", "Reveal hidden field");
    b.title = "Reveal hidden field";
    b.innerHTML = icon("eye");
  }
  const node = $(".password");
  if (node) {
    node.textContent = "••••••••••••";
    node.classList.remove("reveal");
  }
  if ($("#password")) $("#password").type = "password";
  for (const a of ["reveal", "show"]) {
    const b = $('[data-a="' + a + '"]');
    if (b) {
      b.innerHTML = icon("eye");
      b.title = "Reveal password";
      b.setAttribute("aria-label", b.title);
    }
  }
}
// A confirmed write must never be resubmitted just because the next read failed.
async function refreshAfterWrite(run) {
  if (run !== generation) return false;
  try {
    await refresh(run);
    return run === generation;
  } catch {
    if (run !== generation) return false;
    conceal();
    closeEditor();
    root.innerHTML = `<div class="login"><section class="loginbox" id="saved-refresh">
      ${brand}<h1>Change saved</h1>
      <p class="muted">The vault could not reload your items. Refresh to see the latest version. Your change will not be sent again.</p>
      <p class="error" role="alert"></p>
      <div class="actions"><button class="border" data-a="lock">Lock vault</button>
        <button class="primary" data-a="retryRead">Refresh vault</button></div>
    </section></div>`;
    $('[data-a="retryRead"]').focus();
    return false;
  }
}
async function save(item, run) {
  const id = await vault.save({ ...item, updated: null });
  if (run !== generation) return;
  selected = id;
  view = "vault";
  resetSearch();
  // A confirmed draft must no longer accept edits while its replacement loads.
  modal.innerHTML = `<section id="saving-status">
    <h2 id="item-heading" aria-live="polite" tabindex="-1">Item saved. Refreshing vault…</h2>
    <button class="border" data-a="lock">Lock vault</button></section>`;
  $("#item-heading").focus();
  if (await refreshAfterWrite(run)) {
    closeEditor();
    $(".split").classList.add("viewing");
    toast("Item saved");
  }
}
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  const form = e.target,
    fields = Object.fromEntries(new FormData(form)),
    run = generation;
  busy = true;
  form.querySelector(".primary").disabled = true;
  try {
    if (form.id === "unlock" || form.id === "createVault") {
      const creating = form.id === "createVault";
      const keyed = creating ? $("#useSecret").checked : $("#vaultKey")?.closest("details").open;
      let password = fields.master;
      if (keyed) {
        const field = creating ? $("#keyProof") : $("#vaultKey");
        const key = parseKey(field.value);
        if (!key || (creating && key !== $("#generatedKey").textContent)) {
          form.querySelector(".error").textContent = "Check your Secret Key against the vault card.";
          field.focus();
          return;
        }
        password = key + ":" + fields.master;
        if (password.length > 256) {
          form.querySelector(".error").textContent = "With a Secret Key, use at most 212 master password characters.";
          return;
        }
      }
      if (form.id === "createVault") {
        if (fields.master !== fields.repeat) {
          form.querySelector(".error").textContent =
            "The master passwords don’t match.";
          $("#repeat").focus();
          return;
        }
        form.querySelector(".error").textContent = "";
        form.querySelector(".primary").textContent = "Encrypting your vault…";
        form.inert = true;
        await vault.register(fields.email, password);
        if (run !== generation) return;
        form.dataset.created = "true";
      }
      if (form.id === "unlock") {
        form.querySelector(".error").textContent = "";
        form.querySelector(".primary").textContent = "Unlocking…";
        form.setAttribute("aria-busy", "true");
        for (const control of form.elements) control.disabled = true;
      }
      form.reset();
      await vault.unlock(fields.email, password, nativeV2);
      if (run !== generation) return;
      account = fields.email || "Alice";
      document.body.classList.remove("desk");
      await refresh(run);
      if (run === generation) standaloneCreation = false;
      if (run === generation && nativeV2 && location.hash.startsWith("#v2=") && window.parent !== window) {
        const origin = decodeURIComponent(location.hash.slice(4));
        if (origin.startsWith("https://") && new URL(origin).origin === origin)
          window.parent.postMessage("kp:vault-ready", origin);
      }
      if (run === generation && setupOrigin) {
        window.parent.postMessage("kp:vault-ready", setupOrigin);
        setupOrigin = null;
      }
    } else {
      const original = items.find(i => i.id === modal.dataset.id);
      // Browsers normalize textarea line breaks. Retain the source text when
      // the visible content is unchanged, including mixed CRLF and LF.
      if (original?.notes && fields.notes === original.notes.replace(/\r\n?/g, "\n"))
        fields.notes = original.notes;
      if (form.querySelector("#tag")) {
        fields.tags = [...new Set(Array.from(form.querySelectorAll("#tag, #extra-tags input"),
          input => original && input.value === input.defaultValue
            ? input.value : input.value.trim()).filter(Boolean))];
        fields.tag = fields.tags[0] || "";
      }
      fields.custom = [];
      for (const row of form.querySelectorAll(".custom-row")) {
        const [name, value] = row.querySelectorAll("input");
        if (!name.value.trim() || ["KeyPlover template", "KeyPlover tag"].includes(name.value.trim())) {
          form.querySelector(".error").textContent = "Choose a nonempty, non-reserved field name.";
          name.focus();
          return;
        }
        fields.custom.push({
          index: row.dataset.source === "" ? undefined : Number(row.dataset.source),
          type: Number(row.dataset.type), name: extraPrefix(row.dataset.kind) + name.value, value: value.value,
        });
      }
      if (form.querySelector(".website-list")) {
        fields.sites = Array.from(form.querySelectorAll(".website-row input"), input => ({
          index: input.dataset.source === "" ? undefined : Number(input.dataset.source),
          url: input.value,
          match: original?.sites?.[input.dataset.source]?.match ?? null,
        })).filter(site => site.url || site.index !== undefined);
        if (fields.sites.some(site => !site.url.trim())) {
          form.querySelector(".error").textContent = "Use Remove website to delete an existing address.";
          return;
        }
        fields.site = fields.sites[0]?.url || "";
      }
      if (form.querySelector("#title")) {
        if (fields.title !== original?.title) fields.title = fields.title.trim();
        if (!fields.title.trim()) {
          form.querySelector(".error").textContent =
            "Enter a title for this item.";
          $("#title").focus();
          return;
        }
      }
      conceal();
      form.querySelector(".edit-body").inert = true;
      form.querySelector(".primary").textContent = "Saving…";
      await save(
        {
          ...original,
          ...fields,
          kind: modal.dataset.kind,
        },
        run,
      );
    }
  } catch (error) {
    if (run === generation) {
      if (form.id === "createVault") {
        if (form.dataset.created) {
          lock();
          $(".error").textContent = "Vault created. Unlock it to finish setup.";
        } else {
          form.querySelector(".primary").textContent = "Create encrypted vault";
          form.querySelector(".error").textContent =
            "Couldn’t create the vault. If you already registered this email, choose I already have a vault. Otherwise check the address and your session.";
        }
      } else if (form.id === "unlock") {
        lock();
        $(".error").textContent =
          error?.message === "Unsupported vault version"
            ? "Unlock failed. This account needs a newer client. Close this view and choose Open V2 vault in Chromium."
            : nativeV2 ? "Unlock failed. Check your V2 credentials and PBKDF2 settings. For other accounts use Vaultwarden web."
            : "Unlock failed. Check your vault credentials and supported encryption settings.";
      } else
        form.querySelector(".error").textContent =
          "Save not confirmed. Your draft is still open. Check the vault before trying again.";
    }
  } finally {
    if (run === generation) busy = false;
    if (form.id === "createVault") form.inert = false;
    if (form.id === "edit" && form.isConnected) {
      form.querySelector(".edit-body").inert = false;
      form.querySelector(".primary").textContent = "Save";
    }
    form.querySelector(".primary").disabled = false;
  }
});
// Keep the draft only in the open form. Locking always clears the dialog.
function closeEditor() {
  modal.close();
  modal.replaceChildren();
}
modal.addEventListener("focusin", ({ target }) => {
  if (target.form?.id === "edit" && target.matches("input, textarea"))
    target.form.dataset.lastField = target.id;
});
function leaveEditor(back = false) {
  const form = $("#edit");
  if (!form?.dataset.dirty) return back ? choose() : closeEditor();
  conceal();
  form.hidden = true;
  modal.insertAdjacentHTML("beforeend", `
    <section id="discard-choice" data-back="${back}">
      ${badge(modal.dataset.kind)}
      <h2 id="discard-title">Discard unsaved changes?</h2>
      <p id="discard-hint">${back ? "Choosing another template will clear this draft." : "Your changes haven’t been saved to your vault."}</p>
      <div class="actions"><button data-a="keep">Keep editing</button>
      <button data-a="discard">Discard changes</button></div>
    </section>`);
  modal.setAttribute("aria-labelledby", "discard-title");
  modal.setAttribute("aria-describedby", "discard-hint");
  $('[data-a="keep"]').focus();
}
function keepEditing() {
  $("#discard-choice").remove();
  modal.removeAttribute("aria-describedby");
  modal.setAttribute("aria-labelledby", "item-heading");
  const form = $("#edit");
  form.hidden = false;
  (form.elements.namedItem(form.dataset.lastField) || $("#title") || $("#notes")).focus();
}
// Handle keyboard navigation within review before the browser requests
// dialog closure. Repeated native cancel events can be non-cancelable.
modal.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
  const back = $("#review-selection");
  if (!back && !(event.repeat && $("#choose-import"))) return;
  event.preventDefault();
  if (!busy && !event.repeat) back?.click();
});
modal.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (busy) return;
  if ($("#copy-v1")) return modal.close();
  if ($("#review-selection")) $("#review-selection").click();
  else if ($("#discard-choice")) keepEditing();
  else leaveEditor();
});
modal.addEventListener("close", () => {
  if (!modal.open) {
    modal.removeAttribute("aria-describedby");
    modal.innerHTML = "";
  }
});
document.addEventListener("click", async (e) => {
  resetTimer();
  const button = e.target.closest("[data-a]");
  if (!button) {
    if (e.target.closest("#tag-search")) return;
    $("aside")?.classList.remove("open");
    return;
  }
  const [action, value] = button.dataset.a.split(":"),
    item = (view === "trash" ? trash : items).find(
      (i) => i.id === (modal.open ? modal.dataset.id : selected),
    ),
    run = generation;
  if (action === "lock") return lock();
  if (busy) return;
  try {
    if (action === "copyV1" && nativeV2) return copyWizard(run);
    if (action === "import" || action === "samples") {
      if (view === "health") { view = "vault"; shell(); }
      return openImport(run, action === "samples");
    }
    if (action === "menu") return $("aside").classList.toggle("open");
    if (action === "loadBreach") return breach.choose();
    if (action === "clearBreach") return breach.cancel();
    if (action === "sortedBreach") return breach.confirm();
    if (action === "copyScore") {
      const {score} = healthReport(items,reused);
      if (score !== null) {
        try {
          await navigator.clipboard.writeText(score + " / 1000");
          if (run === generation) toast("Score copied");
        } catch {
          if (run === generation) toast("Clipboard blocked. Check browser permissions.");
        }
      }
      return;
    }
    if (action === "muteCheck" || action === "restoreChecks") {
      if (action === "muteCheck") mutedChecks.add(value);
      else mutedChecks.clear();
      const position = $(".vh-scroll").scrollTop;
      shell();
      $(".vh-scroll").scrollTop = position;
      ($('[data-a="restoreChecks"]') || $(".vh h1")).focus({preventScroll:true});
      return;
    }
    if (action === "nav") {
      conceal();
      view = button.dataset.view;
      selected = null;
      resetSearch();
      shell();
      if (view === "health") $(".vh h1").focus({preventScroll:true});
      if (view.startsWith("review:")) $(".vh-return").focus();
      return;
    }
    if (action === "sameHost" || action === "sameUser") {
      const byUser = action === "sameUser";
      const term = byUser ? item.username : literalHostname(websites(item)[Number(value)]);
      if (!term) return;
      conceal();
      view = "vault";
      resetSearch();
      fieldFilter = byUser ? "exactUser" : "hostname";
      query = term;
      shell();
      $(".search input").focus();
      return;
    }
    if (action === "resetSearch") {
      resetSearch();
      $("#field-filter").value = $("#type-filter").value = $(".search input").value = "";
      if ($("#import-filter")) $("#import-filter").value = $("#batch-tag").value = "";
      $(".split").classList.remove("viewing");
      list();
      $(".search input").focus();
      return;
    }
    if (action === "match") return openRelatedItem(value, "similar");
    if (action === "item") return openRelatedItem(value, null, e.detail === 0);
    if (action === "back") {
      returnToList();
      return;
    }
    if (action === "cancel" || action === "choose")
      return leaveEditor(action === "choose");
    if (action === "keep") return keepEditing();
    if (action === "discard") {
      const back = $("#discard-choice").dataset.back === "true";
      return back ? choose() : closeEditor();
    }
    if (action === "new") {
      conceal();
      return choose();
    }
    if (action === "pick")
      return editor(
        null,
        value === "website" ? "login" : value,
        button.id === "custom-login" ? $("#type-search").value.trim() : "",
      );
    if (action === "editItem") {
      conceal();
      return editor(item);
    }
    if (action === "addTag") {
      appendTag().focus();
      return;
    }
    if (action === "removeTag") return removeDraftRow(button.closest(".extra-tag"), "tag");
    if (action === "addField") {
      $("#extra-menu").hidePopover();
      const input = addCustomField({kind:value});
      if (["question","password"].includes(value)) $("#edit").dataset.dirty = "true";
      input.focus();
      return;
    }
    if (action === "extraReveal") {
      const field = button.closest(".custom-row").querySelectorAll("input")[1];
      const reveal = field.type === "password";
      conceal();
      if (reveal) {
        field.type = "text";
        button.setAttribute("aria-label","Hide value");
        button.innerHTML = icon("hide");
        mask = setTimeout(conceal,12000);
      }
      return;
    }
    if (action === "extraGenerate") {
      conceal();
      const field = button.closest(".custom-row").querySelectorAll("input")[1];
      field.value = generate(20,true,false);
      $("#edit").dataset.dirty = "true";
      field.focus();
      return;
    }
    if (action === "showCode") return toggleCode(button);
    if (action === "draftCode") return await copyDraftCode(button, run);
    if (action === "copyCode") {
      const now = Date.now();
      const code = await rollingCode(item.custom[Number(value)].value, now);
      if (run !== generation || !button.isConnected || document.hidden) return;
      if (Date.now() - now >= 30000 - now % 30000) return toast("Code expired. Try again.");
      try {
        await navigator.clipboard.writeText(code);
        toast("Current code copied");
      } catch { toast("Clipboard blocked. Check browser permissions."); }
      return;
    }
    if (action === "hideField") {
      const row = button.closest(".custom-row");
      if (row.dataset.type !== "0") return;
      const input = row.querySelectorAll("input")[1];
      input.type = "password";
      input.parentElement.firstChild.textContent = "Hidden value";
      row.dataset.type = "1";
      row.dataset.kind = "1";
      $("#edit").dataset.dirty = "true";
      button.remove();
      input.focus();
      toast("Value masked. Save to keep it hidden.");
      return;
    }
    if (action === "removeField") {
      conceal();
      return removeDraftRow(button.closest(".custom-row"), "field");
    }
    if (action === "customReveal") {
      const showing = button.getAttribute("aria-label") === "Hide field";
      conceal();
      if (!showing) {
        button.closest(".custom-data").querySelector(".value").textContent = extraValue(item.custom[Number(value)]);
        button.setAttribute("aria-label","Hide field");
        button.title = "Hide field";
        button.innerHTML = icon("hide");
        mask = setTimeout(conceal,12000);
      }
      return;
    }
    if (action === "addSite") {
      const n = document.querySelectorAll(".website-row").length;
      button.insertAdjacentHTML("beforebegin", websiteRow("", undefined, n));
      numberWebsites();
      button.previousElementSibling.querySelector("input").focus();
      return;
    }
    if (action === "primarySite" || action === "earlierSite") {
      const row = button.closest(".website-row"), input = row.querySelector("input");
      if (!input.value.trim()) {
        input.focus();
        toast("Enter a website first");
        return;
      }
      if (action === "earlierSite") {
        const previous = row.previousElementSibling;
        if (!previous?.previousElementSibling) return;
        previous.before(row);
      } else row.parentElement.prepend(row);
      numberWebsites();
      $("#edit").dataset.dirty = "true";
      input.focus();
      return;
    }
    if (action === "removeSite") return removeDraftRow(button.closest(".website-row"), "site");
    if (action === "generateUser" || action === "addEmailTag") {
      const input = $("#username");
      const tagged = action === "addEmailTag";
      if (tagged && !canAddEmailTag(input.value)) return;
      const next = tagged
        ? input.value.replace("@", "+" + crypto.randomUUID().slice(0, 8) + "@")
        : generateUsername();
      offerGenerationUndo(input, $("#undo-user"));
      input.value = next;
      updateEmailTag();
      if (tagged) input.focus();
      $("#edit").dataset.dirty = "true";
      conceal();
      toast("Username suggested. Availability hasn’t been checked.");
      return;
    }
    if (action === "restoreGenerator") {
      const options = button.closest(".password-options");
      for (const field of options.querySelectorAll("input, select")) {
        if (field.tagName === "SELECT") field.selectedIndex = 0;
        else if (field.type === "checkbox") field.checked = field.defaultChecked;
        else field.value = field.defaultValue;
      }
      $("#generator-mode").dispatchEvent(new Event("input", { bubbles: true }));
      toast("Generator defaults restored. Password unchanged.");
      return;
    }
    if (action === "generate") {
      const allowed = $("#allowed-symbols");
      const phrase = $("#generator-mode").value === "phrase";
      if (!phrase && !syncLength()) {
        $(".password-options").open = true;
        $("#exact-size").focus();
        return;
      }
      if (!phrase && $("#symbols").checked && !validSymbols(allowed.value)) {
        $(".password-options").open = true;
        allowed.focus();
        return;
      }
      if (!phrase && !syncExclusions()) {
        $(".password-options").open = true;
        $("#excluded").focus();
        return;
      }
      const separator = $("#separator").value;
      const character = separator === "custom" ? $("#separator-char").value : separator;
      if (phrase && !validSeparator(character)) {
        $(".password-options").open = true;
        $("#separator-char").focus();
        return;
      }
      const password = phrase ? generatePhrase(
        $("#word-count").valueAsNumber, character,
        $("#phrase-capitalize").checked, $("#phrase-digit").checked,
      ) : generate(
        $("#size").valueAsNumber, $("#numbers").checked,
        $("#symbols").checked, $("#avoid").checked, allowed.value,
        Number($("#min-numbers").value), Number($("#min-symbols").value), $("#excluded").value,
      );
      offerGenerationUndo($("#password"), $(".undo-generation"));
      $("#password").value = password;
      $("#edit").dataset.dirty = "true";
      toast("New password generated");
      conceal();
      return;
    }
    if (action === "show" || action === "reveal") {
      const input = $("#password");
      if (
        input
          ? input.type === "text"
          : $(".password").classList.contains("reveal")
      )
        return conceal();
      conceal();
      if (input) input.type = "text";
      else {
        $(".password").textContent = item.password;
        $(".password").classList.add("reveal");
      }
      button.innerHTML = icon("hide");
      button.title = "Hide password";
      button.setAttribute("aria-label", button.title);
      clearTimeout(mask);
      mask = setTimeout(conceal, 12000);
      return;
    }
    if (action === "copy") {
      const text = value.startsWith("custom-") ? extraValue(item.custom[Number(value.slice(7))]) : value.startsWith("url-") ? websites(item)[Number(value.slice(4))].url : item[value];
      conceal();
      try {
        await navigator.clipboard.writeText(text);
        if (run === generation) toast("Copied to clipboard");
      } catch {
        if (run === generation) toast("Clipboard blocked. Check browser permissions.");
      }
      return;
    }
    busy = true;
    if (action === "restore" && item?.deleted) {
      await vault.restore(item);
      if (run !== generation) return;
      selected = item.id;
      view = "vault";
      resetSearch();
      if (await refreshAfterWrite(run) && selected === item.id) {
        $(".split").classList.add("viewing");
        toast("Item restored");
      }
      return;
    }
    if (action === "favorite") {
      const showing = $(".split").classList.contains("viewing");
      await vault.save({ ...item, favorite: !item.favorite, updated: null });
      if (await refreshAfterWrite(run) && showing && selected === item.id)
        $(".split")?.classList.add("viewing");
    }
    if (action === "delete") {
      button.textContent = "Confirm move to trash";
      button.dataset.a = "confirmDelete";
      return;
    }
    if (action === "confirmDelete") {
      await vault.remove(item);
      if (run !== generation) return;
      modal.close();
      await refreshAfterWrite(run);
    }
    if (action === "retryRead") {
      button.disabled = true;
      try {
        await refresh(run);
        if (run === generation) {
          $(".search input").focus();
          toast("Vault refreshed");
        }
      } catch {
        if (run !== generation) return;
        $("#saved-refresh .error").textContent = "Refresh failed. Check your connection or lock the vault and sign in again.";
        button.disabled = false;
        button.focus();
      }
      return;
    }
    if (action === "sync") {
      await refresh(run);
      if (run === generation) toast("Items refreshed");
    }
  } catch {
    if (run === generation) {
      if (modal.open)
        modal.querySelector(".error").textContent =
          "Action failed. Refresh and retry.";
      else toast("Action unavailable. Refresh and retry.");
    }
  } finally {
    if (run === generation) busy = false;
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "sort-order") {
    resetTimer();
    if (view === "imported") batchOrder = e.target.value;
    else order = e.target.value;
    list();
    $(".listbody").scrollTop = 0;
    return;
  }
  if (!e.target.closest(".vault-filters")) return;
  resetTimer();
  typeFilter = $("#type-filter").value;
  fieldFilter = $("#field-filter").value;
  importFilter = $("#import-filter")?.value || "";
  batchTag = $("#batch-tag")?.value || "";
  $(".split").classList.remove("viewing");
  list();
});
document.addEventListener("input", (e) => {
  resetTimer();
  if (e.target.id === "username") updateEmailTag();
  if (e.target.matches(".website-row input")) checkWebsiteRows();
  if (e.target.closest(".password-options")) {
    const phrase = $("#generator-mode").value === "phrase";
    $("#phrase-options").hidden = !phrase;
    const custom = phrase && $("#separator").value === "custom";
    $("#custom-separator").hidden = !custom;
    const character = $("#separator-char");
    const badSeparator = custom && !validSeparator(character.value);
    character.setAttribute("aria-invalid", String(badSeparator));
    $("#separator-error").textContent = badSeparator
      ? "Use one punctuation mark such as !, + or #, or a space." : "";
    $("#character-options").hidden = phrase;
    if (e.target.id === "size") $("#exact-size").value = e.target.value;
    if (!phrase) syncExclusions();
    const validLength = phrase || syncLength();
    $("#size-label").textContent = !validLength ? "Check length" : phrase
      ? $("#word-count").value + " words" : $("#size").value + " characters";
    const allowed = $("#allowed-symbols");
    $("#min-numbers").disabled = !$("#numbers").checked;
    $("#min-symbols").disabled = !$("#symbols").checked;
    allowed.disabled = !$("#symbols").checked;
    const invalid = !allowed.disabled && !validSymbols(allowed.value);
    allowed.setAttribute("aria-invalid", String(invalid));
    $("#symbols-error").textContent = invalid
      ? "Enter punctuation only, such as !#%, or turn off Symbols."
      : "";
    return;
  }
  if (e.target.id === "type-search") return;
  if (e.target.form?.id === "edit") {
    e.target.form.dataset.dirty = "true";
    return;
  }
  if (e.target.matches(".search input")) {
    query = e.target.value;
    if (view === "health") {
      view = "vault";
      shell();
      $(".search input").focus();
      return;
    }
    $(".split").classList.remove("viewing");
    list();
    $(".listbody").scrollTop = 0;
  }
});
function openRelatedItem(id, destination, focus = true) {
  conceal();
  selected = id;
  if (destination) {
    view = destination;
    resetSearch();
    shell();
    $('.item[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  } else list();
  $(".split").classList.add("viewing");
  $(".detail").scrollTop = 0;
  if (focus) {
    const heading = $(".detail h1");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}
function returnToList() {
  if (matchMedia("(max-width:660px)").matches) stopCode();
  conceal();
  $(".split").classList.remove("viewing");
  $('.item[aria-pressed="true"]')?.focus();
}
function navigateResults(e) {
  const search = e.target.matches(".search input");
  if (!search && !e.target.matches(".listbody .item")) return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || busy) return;
  if (search && e.key === "Enter") {
    e.preventDefault();
    if (!e.repeat) $(".listbody .item")?.click();
    return;
  }
  if (!["ArrowDown", "ArrowUp"].includes(e.key) &&
      (search || !["Home", "End"].includes(e.key))) return;
  const rows = [...document.querySelectorAll(".listbody .item")];
  if (!rows.length) return;
  e.preventDefault();
  $(".split").classList.remove("viewing");
  conceal();
  const index = rows.indexOf(e.target);
  if (e.key === "Home") return rows[0].focus();
  if (e.key === "End") return rows.at(-1).focus();
  if (e.key === "ArrowUp") {
    if (search) return rows.at(-1).focus();
    return (rows[index - 1] || $(".search input")).focus();
  }
  (rows[index + 1] || rows.at(-1)).focus();
}
document.addEventListener("keydown", (e) => {
  resetTimer();
  // Generator inputs share the item form. Enter must never save the draft.
  if (e.key === "Enter" && e.target.matches(".password-options input")) e.preventDefault();
  if (!account || modal.open || $("#saved-refresh")) return;
  navigateResults(e);
  if (e.key === "/" && e.target.type !== "search" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    conceal();
    $("aside")?.classList.remove("open");
    $(".split").classList.remove("viewing");
    $(".search input").focus();
  }
  if (e.key === "Escape") {
    $("aside")?.classList.remove("open");
    if (e.target.closest(".detail")) return returnToList();
    conceal();
    $(".split").classList.remove("viewing");
  }
});
// A workspace control or another window can take focus while the vault
// remains visible. Listen on the window only, not individual form fields.
window.addEventListener("blur", () => { stopCode(); conceal(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) conceal();
});
window.addEventListener("pagehide", lock);
let setupOrigin = null;
let standaloneCreation = false;
lock();
if (
  !vault.preview &&
  window.parent !== window &&
  location.hash.startsWith("#create=")
) {
  const origin = decodeURIComponent(location.hash.slice(8));
  history.replaceState(null, "", location.pathname);
  if (origin.startsWith("https://") && new URL(origin).origin === origin) {
    setupOrigin = origin;
    createVaultForm();
  }
}
if (!vault.preview && window.parent !== window && location.hash === "#new") {
  history.replaceState(null, "", location.pathname);
  standaloneCreation = true;
  createVaultForm();
}
if (vault.preview) $("#unlock").requestSubmit();

// V1 credentials, preview and verification stay in the unlocked V2 frame.
function copyWizard(run) {
  $("aside")?.classList.remove("open");
  modal.dataset.id = "";
  modal.setAttribute("aria-labelledby","copy-heading");
  modal.innerHTML = `<form id="copy-v1" class="migration" autocomplete="off">
    <h2 id="copy-heading">Copy from a V1 vault</h2>
    <p>Destination · <strong>${esc(account)}</strong></p>
    <p>Start with an empty V2 account. Resume only your own interrupted copy. Keep a verified backup.</p>
    <div id="copy-proof">
      <label for="copy-server">Source server</label>
      <select id="copy-server"><option value="">This server</option></select>
      <label class="resume-copy"><input type="checkbox" id="copy-resume"> Resume interrupted copy</label>
      <label for="copy-email">V1 vault email</label>
      <input id="copy-email" name="email" type="email" required maxlength="160">
      <label for="copy-master">V1 master password</label>
      <input id="copy-master" type="password" required maxlength="256" autocomplete="off">
      <label for="copy-otp">Source authenticator code (if enabled)</label>
      <input id="copy-otp" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off">
      <div class="error" role="alert"></div>
    </div>
    <p role="status"></p>
    <div class="row"><button type="button" class="border">Cancel</button>
    <button class="primary">Review copy</button></div>
  </form>`;
  const form = $("#copy-v1"), next = form.querySelector(".primary"),
    cancel = form.querySelector(".border"), status = form.querySelector("[role=status]");
  addKeyInput(form);
  const active = () => generation === run && modal.open && form.isConnected;
  const servers = $("#copy-server");
  fetch("/nk-source/info", {redirect:"error", cache:"no-store", credentials:"same-origin"})
    .then(res => res.ok ? res.text() : "")
    .then(origin => {
      if (active() && /^https:\/\/[a-z0-9.-]+$/.test(origin))
        servers.add(new Option(origin, origin));
    }).catch(() => {});
  let plan, finished = false;
  cancel.onclick = () => { if (!busy) modal.close(); };
  form.onsubmit = async event => {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !active() || finished) return;
    busy = next.disabled = cancel.disabled = true;
    try {
      if (!plan) {
        const email = $("#copy-email").value.trim();
        const key = $("#vaultKey").closest("details").open ? parseKey($("#vaultKey").value) : "";
        if (key === null) { status.textContent = "Check your V1 Secret Key."; return; }
        const password = (key ? key + ":" : "") + $("#copy-master").value;
        const server = servers.value, otp = $("#copy-otp").value, resume = $("#copy-resume").checked;
        form.reset();
        $("#copy-proof").hidden = true;
        $("#copy-proof").querySelectorAll("input").forEach(i=>i.disabled=true);
        status.textContent = "Checking both vaults and testing encryption…";
        plan = await vault.planCopy(email, password, active, Boolean(server), otp, resume);
        if (!active()) return;
        status.textContent = `From ${email} on ${server || location.origin} · ${plan.count} ready · ${plan.folderCount} folders · ${plan.skipped} unsupported. ` +
          (plan.skipped ? "Copy blocked to prevent omissions. Nothing was copied." :
          `${plan.matched} already matched · ${plan.count-plan.matched} to create. Keep both vaults idle and this window open.`);
        next.textContent = resume ? "Resume and verify" : "Copy and verify";
        if (!plan.count || plan.skipped) finished = true;
      } else {
        let written = 0;
        try {
          status.textContent = "Checking for changes…";
          await plan.copy(count => {
            written = count;
            if (active()) status.textContent = `Saved ${count} of ${plan.count-plan.matched}. Verifying against V1…`;
          });
          if (active()) status.textContent = `Verified ${plan.count} copies and ${plan.folderCount} folders. Keep the original and your backup.`;
        } catch {
          if (active()) status.textContent = `Verification incomplete. ${written} item saves acknowledged. Folders may have been created. Inspect both vaults, then choose Resume interrupted copy. Your V1 records were not modified.`;
        }
        finished = true;
        if (active()) await refresh(run);
      }
    } catch {
      if (active()) status.textContent = plan
        ? "Refresh your V2 vault to review the copy. Keep the V1 original."
        : "Review stopped. Check credentials and formats. Start empty or resume an exact partial copy. Nothing was copied.";
      finished = true;
    } finally {
      if (active()) {
        busy = cancel.disabled = next.disabled = false;
        if (finished) { next.hidden = true; cancel.textContent = "Done"; plan = null; }
      }
    }
  };
  modal.showModal();
  $("#copy-email").focus();
}
