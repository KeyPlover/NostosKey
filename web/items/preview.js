// The visual preview has no API, persistence or account access.
const vault = (() => {
  const fixtures = [
    [
      "Fieldwork",
      "alice@fieldwork.test",
      "Design",
      "Shared design library for the studio.\nUse the illustrated guides for new projects.",
    ],
    [
      "Orbit Mail",
      "alice@orbit.test",
      "Personal",
      "Personal inbox and calendar.",
    ],
    [
      "Evergreen",
      "alice@evergreen.test",
      "Shopping",
      "Garden supplies and seasonal orders.",
    ],
    [
      "Studio Layers",
      "alice@layers.test",
      "Design",
      "Illustrations and typography.",
    ],
    [
      "Daybreak",
      "alice@daybreak.test",
      "Travel",
      "Saved trips and itineraries.",
    ],
    ["Relay", "alice@relay.test", "Personal", "Family photo albums."],
    ["Tidal", "alice@tidal.test", "Travel", "Ferry tickets and passes."],
    ["Northstar", "alice@northstar.test", "Shopping", "Outdoor equipment."],
  ];
  let key, serial = 0,
    records = new Map();
  async function save(item) {
    const run = serial;
    const id = item.id || crypto.randomUUID(),
      iv = crypto.getRandomValues(new Uint8Array(12));
    const payload = new TextEncoder().encode(
      JSON.stringify({
        ...item,
        id,
        updated: item.updated || new Date().toISOString(),
      }),
    );
    const sealed = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      payload,
    );
    if (run !== serial) throw Error("Preview closed");
    records.set(id, { iv, sealed });
    return id;
  }
  return {
    preview: true,
    async unlock() {
      const run = ++serial;
      const next = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
      if (run !== serial) throw Error("Preview closed");
      key = next;
      records.clear();
      for (const [n, [title, username, tag, notes]] of fixtures.entries())
        await save({
          title,
          username,
          tag,
          notes,
          site: "https://" + username.split("@")[1],
          password: generate(),
          favorite: [0, 1, 4].includes(n),
          updated: new Date(Date.now() - (n + 1) * 3600000).toISOString(),
        });
    },
    async read() {
      return Promise.all(
        [...records.values()].map(async ({ iv, sealed, deleted }) => {
          const item = JSON.parse(
            new TextDecoder().decode(
              await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed),
            ),
          );
          item.sites?.forEach((site, index) => { site.index = index; });
          return deleted ? {id:item.id, title:item.title, updated:deleted, deleted:true} : item;
        }),
      );
    },
    save,
    async remove(item) {
      const record = records.get(item.id);
      record.deleted = new Date().toISOString();
    },
    async restore(item) {
      delete records.get(item.id).deleted;
    },
    lock() {
      serial++;
      records.clear();
      key = null;
    },
  };
})();
