// Inside the Unspoilt browser (Android and Windows), the app passes the settings in and
// changes them by reloading the page, so storage here is read-only.
(() => {
  const given = window.__UNSPOILT_APP__ || {};
  try { delete window.__UNSPOILT_APP__; } catch (_) { /* ignore */ }
  const now = Date.now();
  const saved = {
    enabled: given.enabled !== false,
    bunker: !!given.bunker,
    mode: "keywords", // the test version sends nothing to the AI check
    watchlist: given.watchlist || [],
    // The app has already checked the plan or code.
    license: given.unlocked ? { code: "app", active: true, plan: "monthly", until: now + 30 * 864e5, checkedAt: now } : null
  };
  self.unspoiltNetSettings = Promise.resolve(saved);
  self.unspoiltNetSettings.now = saved;
  self.unspoiltApi = {
    storage: {
      local: { async get(defaults) { return Object.assign({}, defaults, saved); }, async set() {} },
      onChanged: { addListener() {} }
    },
    runtime: { async sendMessage() { return { error: "Not available here" }; }, onMessage: { addListener() {} } }
  };
})();
