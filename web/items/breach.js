"use strict";
// Browser-only membership check against a user-selected file. The file handle
// and matched IDs live only in this unlocked vault. No API or persistent cache.
const breach = (() => {
  const maxScan = 32 * 1024 * 1024;
  let source, job = 0, status = "idle", matches = new Set(), checked = 0;
  function clear() {
    job++;
    source = null;
    matches.clear();
    checked = 0;
    status = "idle";
  }
  function record(line) {
    if (!/^[0-9a-f]{40}(?::[1-9][0-9]{0,14})?$/i.test(line)) throw Error();
    return line.slice(0,40).toUpperCase();
  }
  // Validate every line of a small list, including unsorted curated subsets.
  async function scan(file, targets, token) {
    let tail = "";
    const decoder = new TextDecoder("utf-8",{fatal:true});
    for (let offset=0; offset<file.size; offset+=524288) {
      const data = await file.slice(offset,offset+524288).arrayBuffer();
      if (token !== job) return;
      const lines = (tail + decoder.decode(data,{stream:true})).split("\n");
      tail = lines.pop();
      if (tail.length > 57) throw Error();
      for (const line of lines) {
        const ids = targets.get(record(line.replace(/\r$/,"")));
        if (ids) for (const id of ids) matches.add(id);
      }
    }
    tail += decoder.decode();
    if (tail) for (const id of targets.get(record(tail)) || []) matches.add(id);
  }
  // Large HIBP text files must be trusted and sorted by the full hash.
  // Read only a bounded window around a midpoint, never the entire corpus.
  async function contains(file, hash, token) {
    let lo = 0, hi = file.size, lower = "", upper = "G";
    while (lo < hi && token === job) {
      const mid = Math.floor((lo+hi)/2);
      const start = Math.max(lo,mid-64);
      const bytes = new Uint8Array(await file.slice(start,Math.min(hi,mid+64)).arrayBuffer());
      const left = mid === start ? 0 : bytes.lastIndexOf(10,mid-start-1)+1;
      const right = bytes.indexOf(10,mid-start);
      if ((!left && start !== lo) || (right < 0 && start+bytes.length !== hi)) throw Error();
      const raw = bytes.subarray(left,right < 0 ? bytes.length : right);
      const key = record(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw).replace(/\r$/,""));
      if (key < lower || key > upper) throw Error();
      if (key === hash) return true;
      if (key < hash) {
        lo = right < 0 ? hi : start+right+1;
        lower = key;
      } else {
        hi = start+left;
        upper = key;
      }
    }
    return false;
  }
  function paint() {
    const panel = $(".vh-scroll");
    if (!panel) {
      // A background recheck can finish after the editor returns to details.
      const badge = $(".detail .strength");
      if (badge) badge.outerHTML = strengthBadge(items.find(i => i.id === selected));
      return;
    }
    const position = panel.scrollTop;
    const expanded = panel.querySelector("details").open;
    panel.outerHTML = healthPanel();
    $(".vh details").open = expanded;
    $(".vh-scroll").scrollTop = position;
  }
  async function check() {
    if (!source) return;
    const token = ++job, file = source;
    matches.clear();
    checked = 0;
    status = "checking";
    paint();
    const targets = new Map();
    try {
      if (!file.size) throw Error();
      const encoder = new TextEncoder();
      for (const item of items) {
        if (item.deleted || !usesPassword(item) || !item.password) continue;
        // SHA-1 is the offline dataset identifier, never a password verifier.
        const digest = await crypto.subtle.digest("SHA-1",encoder.encode(item.password));
        if (token !== job) return;
        const hash = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
        if (!targets.has(hash)) targets.set(hash,[]);
        targets.get(hash).push(item.id);
        checked++;
      }
      if (file.size <= maxScan) await scan(file, targets, token);
      else {
        for (const [hash,ids] of targets) {
          const found = await contains(file,hash,token);
          if (token !== job) return;
          if (found) for (const id of ids) matches.add(id);
        }
      }
      if (token === job) status = "done";
    } catch {
      if (token !== job) return;
      clear();
      status = "invalid";
    } finally {
      targets.clear();
    }
    paint();
  }
  function render() {
    const done = status === "done", hit = done && matches.size > 0;
    const message = {
      idle:"Not checked · Choose a local Pwned Passwords text file.",
      invalid:"Not checked · Choose a readable list of full SHA-1 hashes, one per line.",
      sorted:"Not checked · Files over 32 MiB require a trusted list sorted by hash. Unsorted data can miss matches.",
      checking:"Checking saved passwords in this browser…",
      done: checked ? `${matches.size} of ${checked} items matched this list. ${hit ? "Change matching passwords at each service." : "Other breaches may be missing."}` : "No saved passwords to check.",
    }[status];
    return `<section id="breach-check" class="${hit ? "breach-hit" : ""}">
      <div>${icon("shield",22)}<div><h2>Offline breach check</h2><p role="status">${message}</p>
      ${done ? `<small>File modified ${esc(new Date(source.lastModified).toLocaleDateString())} · Rechecks on vault refresh until lock</small>` : ""}</div></div>
      <div class="breach-actions">
      ${hit ? '<button class="primary" data-a="nav" data-view="review:breach">Show items</button>' : ""}
      ${status === "sorted" ? '<button class="primary" data-a="sortedBreach">Use hash-sorted file</button>' : ""}
      ${status !== "checking" ? `<button class="border" data-a="loadBreach">${source ? "Replace list" : "Choose list"}</button>` : ""}
      <input hidden type="file" id="breach-file" accept=".txt,.sha1,text/plain">
      ${source ? `<button class="border" data-a="clearBreach">${done ? "Clear" : "Cancel"}</button>` : ""}
      </div></section>`;
  }
  document.addEventListener("change",event=>{
    if (event.target.id !== "breach-file" || !event.target.files.length || !account) return;
    const file = event.target.files[0];
    event.target.value = "";
    clear();
    source = file;
    if (file.size > maxScan) { status = "sorted"; paint(); }
    else check();
  });
  return {
    render, clear,
    refresh() { if (source && status !== "sorted") check(); },
    has(id) { return status === "done" && matches.has(id); },
    complete() { return status === "done"; },
    flagged() { return status === "done" && matches.size > 0; },
    choose() { $("#breach-file").click(); },
    cancel() { clear(); paint(); },
    confirm() { if (status === "sorted") check(); },
  };
})();
