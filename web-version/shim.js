// No-install version: there's no extension API, so settings live in the
// site's own storage and there's no background worker (keyword + Bunker only).
(() => {
  const KEY = "unspoilt-settings";
  const listeners = [];
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (_) { return {}; } };
  self.unspoiltApi = {
    storage: {
      local: {
        async get(defaults) {
          const base = typeof defaults === "object" && defaults ? JSON.parse(JSON.stringify(defaults)) : {};
          return Object.assign(base, read(), { mode: "keywords" });
        },
        async set(patch) {
          const old = read();
          const next = Object.assign({}, old, patch);
          try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (_) { /* storage full or blocked */ }
          const changes = {};
          for (const k in patch) changes[k] = { oldValue: old[k], newValue: patch[k] };
          listeners.forEach((l) => l(changes, "local"));
        }
      },
      onChanged: { addListener: (l) => listeners.push(l) }
    },
    runtime: {
      // The phone version has no background page: ask Unspoilt's AI check directly.
      sendMessage: async (msg) => {
        if (!msg || msg.type !== "classify") return { error: "Not available here" };
        try {
          const s = await self.unspoiltApi.storage.local.get(self.UNSPOILT_DEFAULTS);
          return await self.unspoiltServerClassify(s, msg.context, msg.items);
        } catch (e) {
          return { error: String((e && e.message) || e) };
        }
      },
      onMessage: { addListener() {} }
    }
  };
})();
