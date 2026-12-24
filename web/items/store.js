"use strict";
// Narrow adapter for the pinned Vaultwarden lab's PBKDF2 accounts and
// V1 type-2 fields or SDK-managed V2 items. All key handles stay in this frame.
const vault = (() => {
  const subtle = crypto.subtle,
    utf8 = new TextEncoder(),
    text = new TextDecoder("utf-8", { fatal: true });
  const bytes = (s) => utf8.encode(s),
    b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
  const decode = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  const hmac = { name: "HMAC", hash: "SHA-256" };
  const require = (ok) => {
    if (!ok) throw Error("Unsupported vault data");
  };
  async function derive(input, salt, iterations) {
    const key = await subtle.importKey("raw", input, "PBKDF2", false, [
      "deriveBits",
    ]);
    return subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", iterations, salt },
      key,
      256,
    );
  }
  async function keys(raw) {
    require(raw.length === 64);
    try {
      return {
        aes: await subtle.importKey(
          "raw",
          raw.subarray(0, 32),
          "AES-CBC",
          false,
          ["encrypt", "decrypt"],
        ),
        mac: await subtle.importKey("raw", raw.subarray(32), hmac, false, [
          "verify",
          "sign",
        ]),
      };
    } finally {
      raw.fill(0);
    }
  }
  async function stretch(master) {
    // First HKDF-Expand block for each of the two protocol labels.
    const prk = await subtle.importKey("raw", master, hmac, false, ["sign"]);
    const expand = async (label) =>
      new Uint8Array(await subtle.sign("HMAC", prk, bytes(label + "\x01")));
    return keys(
      new Uint8Array([...(await expand("enc")), ...(await expand("mac"))]),
    );
  }
  async function open(key, field) {
    require(
      typeof field === "string" &&
        field.startsWith("2.") &&
        field.length < 65536,
    );
    const parts = field.slice(2).split("|");
    require(parts.length === 3);
    const [iv, cipher, tag] = parts.map(decode);
    require(
      iv.length === 16 &&
        tag.length === 32 &&
        (await subtle.verify(
          "HMAC",
          key.mac,
          tag,
          new Uint8Array([...iv, ...cipher]),
        )),
    );
    return new Uint8Array(
      await subtle.decrypt({ name: "AES-CBC", iv }, key.aes, cipher),
    );
  }
  async function seal(key, raw) {
    const iv = random(16),
      cipher = new Uint8Array(
        await subtle.encrypt({ name: "AES-CBC", iv }, key.aes, raw),
      );
    const tag = await subtle.sign(
      "HMAC",
      key.mac,
      new Uint8Array([...iv, ...cipher]),
    );
    return "2." + [iv, cipher, tag].map(b64).join("|");
  }
  let session = null,
    serial = 0;
  async function api(path, method = "GET", body, token, modern = false) {
    const headers = {};
    // 1.38 requires a version on login. Only the SDK path accepts V2.
    if (path.endsWith("/identity/connect/token"))
      headers["Bitwarden-Client-Version"] = modern ? "2026.11.5" : "0.5.0";
    if (token) headers.Authorization = "Bearer " + token;
    if (body && !(body instanceof URLSearchParams)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const response = await fetch(path, {
      method,
      headers,
      body,
      // Studio checks a host-only session cookie on the isolated vault origin.
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (path === "/identity/connect/token" && response.status === 400) {
      const problem = await response.json();
      if (problem?.error === "invalid_client_version")
        throw Error("Unsupported vault version");
    }
    if (!response.ok) throw Error("Vault request failed");
    const payload = await response.text();
    if (
      path === "/identity/accounts/register/send-verification-email" &&
      !payload.startsWith('"')
    )
      return payload;
    return payload ? JSON.parse(payload) : null;
  }
  function lock() {
    serial++;
    session?.sdk?.dispose();
    session = null;
  }
  // Pinned server's no-SMTP registration protocol. Reuse its type-2
  // wrapping format and derive the password proof entirely in this frame.
  async function register(email, password) {
    lock();
    const run = serial;
    email = email.trim().toLowerCase();
    require(email && password.length >= 16 && password.length <= 256);
    const path = "/identity/accounts/register/";
    const emailVerificationToken = await api(
      path + "send-verification-email",
      "POST",
      {
        email,
        name: null,
        receiveMarketingEmails: false,
      },
    );
    require(
      typeof emailVerificationToken === "string" && emailVerificationToken,
    );
    const kdf = { iterations: 600000, kdfType: 0 };
    const master = new Uint8Array(
      await derive(bytes(password), bytes(email), kdf.iterations),
    );
    const user = random(64);
    let pkcs8;
    try {
      const pair = await subtle.generateKey(
        {
          name: "RSA-OAEP",
          modulusLength: 2048,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: "SHA-256",
        },
        true,
        ["encrypt", "decrypt"],
      );
      pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", pair.privateKey));
      const masterKeyWrappedUserKey = await seal(await stretch(master), user);
      const encryptedPrivateKey = await seal(await keys(user), pkcs8);
      const publicKey = b64(await subtle.exportKey("spki", pair.publicKey));
      const masterPasswordAuthenticationHash = b64(
        await derive(master, bytes(password), 1),
      );
      require(run === serial);
      await api(path + "finish", "POST", {
        email,
        emailVerificationToken,
        masterPasswordHint: "",
        userAsymmetricKeys: { publicKey, encryptedPrivateKey },
        masterPasswordAuthentication: {
          salt: email,
          kdf,
          masterPasswordAuthenticationHash,
        },
        masterPasswordUnlock: { salt: email, kdf, masterKeyWrappedUserKey },
      });
    } finally {
      master.fill(0);
      user.fill(0);
      pkcs8?.fill(0);
    }
  }
  async function authenticate(email, password, modern, source = false, remote = false, otp = "") {
    require(!remote || (source && !modern));
    const prefix = remote ? "/nk-source" : "";
    const run = serial;
    email = email.trim().toLowerCase();
    const pre = await api(prefix + "/identity/accounts/prelogin", "POST", { email });
    require(
      pre.kdf === 0 &&
        !pre.salt &&
        Number.isInteger(pre.kdfIterations) &&
        pre.kdfIterations >= 600000 &&
        pre.kdfIterations <= 2000000,
    );
    const master = new Uint8Array(
      await derive(bytes(password), bytes(email), pre.kdfIterations),
    );
    try {
      require(run === serial);
      const proof = b64(await derive(master, bytes(password), 1));
      const result = await api(
        prefix + "/identity/connect/token",
        "POST",
        new URLSearchParams({
          ...(source && otp ? {twoFactorProvider:"0",twoFactorToken:otp,twoFactorRemember:"0"} : {}),
          grant_type: "password",
          username: email,
          password: proof,
          scope: "api offline_access",
          client_id: "web",
          deviceType: "9",
          deviceIdentifier: crypto.randomUUID(),
          deviceName: "NostosKey lab",
        }), undefined, modern,
      );
      require(
        (modern || (!result.AccountKeys?.signatureKeyPair && !result.AccountKeys?.securityState)) &&
          result.Kdf === 0 &&
          result.KdfIterations === pre.kdfIterations &&
          result.access_token,
      );
      require(run === serial);
      if (modern || source) {
        const { connect } = await import("./v2.js");
        require(run === serial);
        const snapshot = await api(prefix + "/api/sync", "GET", undefined, result.access_token);
        require(run === serial);
        const sdk = await connect(result, snapshot.profile, email, password, modern);
        if (run !== serial) { sdk.dispose(); throw Error("Locked"); }
        return {sdk, prefix, token:result.access_token, owner:snapshot.profile.id, records:new Map(), snapshot};
      }
      const key = await keys(await open(await stretch(master), result.Key));
      require(run === serial);
      return { key, token: result.access_token, records: new Map() };
    } finally {
      master.fill(0);
    }
  }
  async function unlock(email, password, modern = false) {
    lock();
    const run = serial;
    const next = await authenticate(email, password, modern);
    if (run !== serial) { next.sdk?.dispose(); throw Error("Locked"); }
    session = next;
  }
  async function read() {
    const s = session,
      result = s.snapshot ?? await api("/api/sync", "GET", undefined, s.token);
    delete s.snapshot;
    require(s === session && (!s.sdk || s.owner === result.profile.id));
    const records = new Map(),
      items = [];
    for (const raw of result.ciphers) {
      if (raw.archivedDate || raw.organizationId || raw.reprompt ||
          raw.viewPassword === false || ![1,2].includes(raw.type)) continue;
      const c = s.sdk ? await s.sdk.decrypt(raw) : raw;
      if (
        c.archivedDate ||
        c.organizationId ||
        c.reprompt ||
        !(
          (c.type === 1 && c.login) ||
          (c.type === 2 && c.secureNote?.type === 0)
        ) ||
        c.viewPassword === false
      )
        continue;
      require(/^[0-9a-f-]{36}$/i.test(c.id));
      const key = s.sdk ? null : c.key ? await keys(await open(s.key, c.key)) : s.key;
      const field = async (value) =>
        value == null ? "" : s.sdk ? value : text.decode(await open(key, value));
      if (s.sdk && (c.attachments?.length || c.login?.fido2Credentials?.length ||
          c.login?.httpAuthenticationEnabled || c.fields?.some(f => ![0,1].includes(f.type) || f.linkedId != null))) continue;
      if (c.deletedDate) {
        // Only display the title for Trash. Restore by ID without resaving fields.
        if (c.edit === true) {
          const item = { id: c.id, title: await field(c.name), deleted: true, updated: c.deletedDate };
          records.set(c.id, { c });
          items.push(item);
        }
        continue;
      }
      let kind = c.type === 2 ? "note" : "login";
      const custom = [];
      const tags = [], tagIndexes = new Set();
      for (const [index, f] of (c.fields || []).entries()) {
        if (![0, 1].includes(f.type) || f.linkedId != null) continue;
        const name = await field(f.name);
        if (f.type === 0 && name === "KeyPlover template" && c.type === 1) {
          const value = await field(f.value);
          if (["email", "member", "wifi", "license"].includes(value))
            kind = value;
        }
        if (f.type === 0 && name === "KeyPlover tag") {
          const tag = await field(f.value);
          if (tag && !tags.includes(tag)) tags.unshift(tag);
          tagIndexes.add(index);
        } else if (name.trim() && !["KeyPlover template", "KeyPlover tag"].includes(name)) {
          const value = await field(f.value);
          // Keep unrepresentable or linked records opaque when editing other data.
          const attachment = f.type === 1 && /^\[NK1\/file\] .+/.test(name) && validTextFile(value);
          if (name.length <= 80 && (value.length <= 500 || attachment) && !/[\r\n]/.test(name + value))
            custom.push({index, name, value, type: f.type});
        }
      }
      const sites = await Promise.all((c.login?.uris || []).map(
        async (entry, index) => ({ index, url: await field(entry.uri), match: entry.match ?? null }),
      ));
      if (!sites.length && c.login?.uri)
        sites.push({ index: 0, url: await field(c.login.uri) });
      const i = {
        id: c.id,
        kind,
        hasTotp: Boolean(c.login?.totp),
        hasPasskey: Boolean(c.login?.fido2Credentials?.length),
        custom,
        title: await field(c.name),
        username: await field(c.login?.username),
        password: await field(c.login?.password),
        sites,
        site: sites[0]?.url || "",
        notes: await field(c.notes),
        favorite: c.favorite,
        tags,
        tag: tags[0] || "",
        updated: c.revisionDate,
      };
      records.set(c.id, { key, c, tagIndexes, original: i });
      items.push(i);
    }
    require(s === session);
    s.records = records;
    s.owner = result.profile.id;
    return items;
  }
  async function save(item) {
    const s = session,
      existing = s.records.get(item.id);
    require(!item.id || (existing?.c.edit === true && !existing.c.deletedDate));
    let key = existing?.key,
      wrapped = existing?.c.key;
    if (!existing && !s.sdk) {
      const raw = random(64);
      wrapped = await seal(s.key, raw);
      key = await keys(raw);
    }
    const field = (value) => s.sdk ? (value || undefined) : (value ? seal(key, bytes(value)) : null);
    const c = existing?.c;
    const fields = [];
    const originals = new Map((existing?.original.custom || []).map(f => [f.index, f]));
    const edited = new Map();
    const added = [];
    for (const f of item.custom || []) {
      require([0, 1].includes(f.type) && f.name.trim() &&
        !["KeyPlover template", "KeyPlover tag"].includes(f.name));
      if (f.index == null) added.push(f);
      else {
        const old = originals.get(f.index);
        // An existing text field can become hidden, never the reverse.
        require(old && (old.type === f.type || (old.type === 0 && f.type === 1)) &&
          !edited.has(f.index));
        edited.set(f.index, f);
      }
    }
    const encryptField = async f => ({
      type: f.type, name: await field(f.name), value: await field(f.value),
    });
    for (const [index, raw] of (c?.fields || []).entries()) {
      if (existing.tagIndexes.has(index)) continue;
      const old = originals.get(index), next = edited.get(index);
      if (!old) fields.push(raw);
      else if (next) fields.push(old.name === next.name && old.value === next.value
        ? {...raw, type: next.type} : {...raw, ...await encryptField(next)});
    }
    for (const f of added) fields.push(await encryptField(f));
    if (!existing && ["email", "member", "wifi", "license"].includes(item.kind))
      fields.push({
        type: 0,
        name: await field("KeyPlover template"),
        value: await field(item.kind),
      });
    // Older clients read the final tag as the primary one.
    const tags = item.tags ?? (item.tag ? [item.tag] : []);
    for (const tag of [...tags].reverse())
      fields.push({
        type: 0,
        name: await field("KeyPlover tag"),
        value: await field(tag),
      });
    // Keep each URI tied to its source row even if earlier rows were removed.
    const sites = item.sites ?? (item.site ? [{ url: item.site }] : []);
    const uris = [];
    for (const { index, url, match } of sites) {
      const previous = c?.login?.uris?.[index];
      if (previous && existing.original.sites[index].url === url) {
        uris.push(previous);
      } else {
        uris.push({
          ...previous,
          match: previous ? previous.match ?? null : match ?? null,
          uri: await field(url),
          uriChecksum: await field(b64(await subtle.digest("SHA-256", bytes(url)))),
        });
      }
    }
    let payload = {
      encryptedFor: s.owner,
      type: item.kind === "note" ? 2 : 1,
      key: wrapped,
      organizationId: null,
      folderId: c?.folderId ?? null,
      reprompt: 0,
      name: await field(item.title),
      notes: await field(item.notes),
      favorite: !!item.favorite,
      fields,
      passwordHistory: c?.passwordHistory ?? null,
      lastKnownRevisionDate: c?.revisionDate ?? null,
      ...(item.kind === "note"
        ? { secureNote: { type: 0 } }
        : {
            login: {
              ...c?.login,
              username: await field(item.username),
              password: await field(item.password),
              uris,
              uri: uris[0]?.uri ?? null,
            },
          }),
    };
    require(s === session);
    if (s.sdk) {
      const now = new Date().toISOString();
      const view = { collectionIds: [], organizationUseTotp: false, edit: true, viewPassword: true,
        creationDate: now, revisionDate: now, ...c, ...payload };
      if (view.login && c?.login?.password && view.login.password !== c.login.password) {
        view.passwordHistory = [{password:c.login.password,lastUsedDate:now},
          ...(c.passwordHistory || [])].slice(0,5);
        view.login.passwordRevisionDate = now;
      }
      payload = await s.sdk.seal(view);
      require(s === session);
    }
    const result = await api(
      "/api/ciphers" + (c ? "/" + c.id : ""),
      c ? "PUT" : "POST",
      payload,
      s.token,
    );
    return result.id;
  }
  async function remove(item) {
    const s = session,
      record = s.records.get(item.id);
    require(record?.c.edit === true && !record.c.deletedDate);
    await api(
      "/api/ciphers/" + record.c.id + "/delete",
      "PUT",
      undefined,
      s.token,
    );
  }
  async function restore(item) {
    const s = session, record = s.records.get(item.id);
    require(record?.c.edit === true && record.c.deletedDate);
    await api("/api/ciphers/" + record.c.id + "/restore", "PUT", undefined, s.token);
  }
  // Copy supported records into a separate empty account. Never call write
  // endpoints with the source token, even when resuming after a failed copy.
  async function planCopy(email, password, active, remote = false, otp = "", resume = false) {
    const dest = session;
    const valid = () => require(dest === session && active());
    require(dest?.sdk);
    const source = await authenticate(email, password, false, true, remote, otp);
    try {
      valid();
      require(source.owner !== dest.owner);
      const sync = async account => {
        valid();
        const snapshot = await api(account.prefix + "/api/sync", "GET", undefined, account.token);
        valid();
        require(snapshot.profile.id === account.owner);
        return snapshot;
      };
      const empty = snapshot => !snapshot.ciphers.length && !snapshot.folders.length;
      const baseline = await sync(dest);
      require(resume ? !empty(baseline) : empty(baseline));
      const records = source.snapshot.ciphers, ready = [], folders = new Map();
      const ordered = rows => [...rows].sort((a,b) => a.id.localeCompare(b.id));
      const fingerprint = snapshot => JSON.stringify([ordered(snapshot.folders), ordered(snapshot.ciphers)]);
      const original = fingerprint(source.snapshot);
      for (const folder of source.snapshot.folders) {
        valid();
        require(!folders.has(folder.id));
        const name = source.sdk.openFolder(folder);
        folders.set(folder.id, {name, payload:dest.sdk.sealFolder(name)});
      }
      // URI checksums are generated by the SDK. Compare each actual URL
      // and matching rule in order, normalizing absent optional defaults.
      const content = v => JSON.stringify([
        v.type, v.name, v.notes ?? "", v.favorite,
        v.login ? {
          ...v.login,
          uris: (v.login.uris ?? []).map(({uri,match}) => ({uri,match:match ?? null})),
          httpAuthenticationEnabled: v.login.httpAuthenticationEnabled ?? false,
        } : null,
        v.secureNote ?? null, v.fields ?? [], v.passwordHistory ?? [],
      ], (_, value) => value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
      for (const raw of records) {
        if (raw.organizationId || raw.deletedDate || raw.archivedDate ||
            raw.collectionIds?.length || raw.attachments?.length || raw.reprompt ||
            raw.viewPassword === false || ![1,2].includes(raw.type)) continue;
        valid();
        const view = await source.sdk.decrypt(raw);
        require((raw.login?.uris?.length ?? 0) === (view.login?.uris?.length ?? 0) &&
          (raw.fields?.length ?? 0) === (view.fields?.length ?? 0) &&
          (raw.passwordHistory?.length ?? 0) === (view.passwordHistory?.length ?? 0) &&
          Boolean(raw.login?.totp) === Boolean(view.login?.totp));
        if (view.login?.fido2Credentials?.length || view.attachments?.length ||
            view.login?.httpAuthenticationEnabled || view.fields?.some(f => ![0,1].includes(f.type) || f.linkedId != null)) continue;
        const now = new Date().toISOString();
        // No V1 item ID or key crosses accounts. The SDK generates a fresh key.
        const payload = await dest.sdk.seal({
          name:view.name, type:view.type, login:view.login, secureNote:view.secureNote,
          notes:view.notes, fields:view.fields, passwordHistory:view.passwordHistory,
          favorite:view.favorite, collectionIds:[], edit:true, viewPassword:true,
          reprompt:0, organizationUseTotp:false, creationDate:now, revisionDate:now,
        });
        const trial = await dest.sdk.decrypt({...payload,id:raw.id,collectionIds:[],
          edit:true,viewPassword:true,organizationUseTotp:false,creationDate:now,revisionDate:now});
        require(content(trial) === content(view));
        require(!raw.folderId || folders.has(raw.folderId));
        ready.push({ payload, folder:raw.folderId, expected:content(view) });
      }
      // No persistent journal or cleartext export. Reconcile only exact
      // multisets, including repeated identical items and folder membership.
      const byId = new Map(), created = new Map();
      if (resume) {
        require(ready.length === records.length);
        const names = new Map();
        for (const [sourceId, folder] of folders) {
          require(!names.has(folder.name));
          names.set(folder.name, sourceId);
        }
        for (const f of baseline.folders) {
          const name = dest.sdk.openFolder(f), src = names.get(name);
          require(src && !folders.get(src).id && !byId.has(f.id));
          folders.get(src).id = f.id;
          byId.set(f.id, name);
        }
        const groups = new Map();
        for (const entry of ready) {
          const key = JSON.stringify([entry.folder ?? null, entry.expected]);
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(entry);
        }
        for (const row of baseline.ciphers) {
          valid();
          require(!row.organizationId && !row.archivedDate && !row.deletedDate &&
            !row.attachments?.length && !row.collectionIds?.length && row.id && !created.has(row.id));
          const view = await dest.sdk.decrypt(row);
          require(!view.attachments?.length && !view.login?.fido2Credentials?.length);
          const expected = content(view), folderId = row.folderId ?? null;
          const sourceFolder = folderId === null ? null : names.get(byId.get(folderId));
          require(sourceFolder !== undefined);
          const entry = groups.get(JSON.stringify([sourceFolder, expected]))?.pop();
          require(entry);
          entry.matched = true;
          created.set(row.id, {expected, folderId});
        }
      }
      valid();
      const matched = created.size;
      let used = false;
      return {
        count: ready.length, matched, folderCount:folders.size, skipped: records.length - ready.length,
        async copy(progress) {
          valid();
          require(!used && ready.length && ready.length === records.length);
          used = true;
          require(fingerprint(await sync(source)) === original);
          require(fingerprint(await sync(dest)) === fingerprint(baseline));
          for (const folder of folders.values()) {
            valid();
            if (folder.id) continue;
            const saved = await api("/api/folders", "POST", folder.payload, dest.token);
            valid();
            require(saved.id && !byId.has(saved.id) && dest.sdk.openFolder(saved) === folder.name);
            folder.id = saved.id;
            byId.set(saved.id, folder.name);
          }
          for (const {payload,expected,folder,matched:done} of ready) {
            if (done) continue;
            valid();
            const folderId = folder ? folders.get(folder).id : null;
            const saved = await api("/api/ciphers", "POST", {...payload, folderId}, dest.token);
            require(saved.id && !created.has(saved.id));
            created.set(saved.id, {expected, folderId});
            progress(created.size - matched);
          }
          const after = await sync(dest);
          require(after.ciphers.length === ready.length && after.folders.length === byId.size);
          for (const folder of after.folders) {
            require(byId.get(folder.id) === dest.sdk.openFolder(folder));
            byId.delete(folder.id);
          }
          require(!byId.size);
          for (const row of after.ciphers) {
            valid();
            const saved = created.get(row.id);
            require(saved && (row.folderId ?? null) === saved.folderId &&
              content(await dest.sdk.decrypt(row)) === saved.expected);
            created.delete(row.id);
          }
          require(!created.size && fingerprint(await sync(source)) === original);
          valid();
        },
      };
    } finally { source.sdk.dispose(); }
  }
  return { register, unlock, read, save, remove, restore, lock, planCopy };
})();
