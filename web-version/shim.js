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
      sendMessage: async () => ({ error: "AI filtering is part of Unspoilt Pro" }),
      onMessage: { addListener() {} }
    }
  };
})();
