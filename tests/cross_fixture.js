async ([email, password, marker, mode]) => {
  const count = 888, logins = 569, folders = 11;
  const title = i => marker + " item " + i;
  const folder = i => marker + (i ? "/Group " + i : "");
  const history = i => [0,1].map(n => ({
    password:marker+" previous "+i+"-"+n,
    lastUsedDate:"2025-01-0"+(2-n)+"T12:00:00.000Z",
  }));
  const check = (v, label) => { if (!v) throw Error(label); };
  if (mode === "seed") await vault.register(email, password);
  if (mode !== "source") await vault.unlock(email, password, mode === "verify");
  const s = vault.current();
  const api = (path, body) => vault.api("/api/"+path, body ? "POST":"GET", body, s.token);
  if (mode === "seed") {
    const encrypt = value => vault.seal(s.key, vault.bytes(value));
    const ids = [];
    for (let i=0;i<folders;i++)
      ids.push((await api("folders", {name:await encrypt(folder(i))})).id);
    for (let i=0;i<count;i++) {
      const row = {
        type:i<logins ? 1:2, name:await encrypt(title(i)), notes:await encrypt(marker+"\n"+i),
        folderId:ids[i%folders], favorite:i%7===0, reprompt:0, organizationId:null,
        fields:[{type:0,name:await encrypt("Label"),value:await encrypt(marker+" text "+i)},
                {type:1,name:await encrypt("Hidden"),value:await encrypt(marker+" hidden "+i)}],
      };
      if (i<logins) {
        row.login = {username:await encrypt("user"+i),password:await encrypt(marker+" current "+i)};
        row.passwordHistory = await Promise.all(history(i).map(async entry =>
          ({...entry,password:await encrypt(entry.password)})));
      } else row.secureNote = {type:0};
      await api("ciphers",row);
    }
  }
  const snapshot = await api("sync");
  check(snapshot.ciphers.length===count && snapshot.folders.length===folders,"totals");
  if (mode !== "verify") {
    const order = rows => rows.sort((a,b)=>a.id.localeCompare(b.id));
    const data = JSON.stringify([order(snapshot.folders),order(snapshot.ciphers)]);
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",vault.bytes(data))));
  }
  const names = new Map(snapshot.folders.map(f=>[f.id,s.sdk.openFolder(f)]));
  const seen = new Set();
  for (const raw of snapshot.ciphers) {
    const v = await s.sdk.decrypt(raw), i = Number(v.name.split(" ").pop());
    check(Number.isInteger(i) && i>=0 && i<count && !seen.has(i) && v.name===title(i),"identity");
    seen.add(i);
    check(names.get(raw.folderId)===folder(i%folders),"folder membership");
    check(v.notes===marker+"\n"+i && v.favorite===(i%7===0),"metadata");
    const [a,b] = v.fields;
    check(v.fields.length===2 && a.type===0 && a.name==="Label" && a.value===marker+" text "+i &&
      b.type===1 && b.name==="Hidden" && b.value===marker+" hidden "+i,"custom fields");
    if (i<logins) {
      check(v.type===1 && v.login.username==="user"+i && v.login.password===marker+" current "+i,"login");
      check(v.passwordHistory.length===2 && history(i).every((h,n)=>
        v.passwordHistory[n].password===h.password &&
        Date.parse(v.passwordHistory[n].lastUsedDate)===Date.parse(h.lastUsedDate)),"history");
    } else check(v.type===2 && v.secureNote.type===0,"secure note");
  }
  return seen.size;
}
