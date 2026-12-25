// Passes the films and modes to page-filter.js, which runs in the page itself and can't read them.
// Never sends the unlock code or any key.
(() => {
  const api = (typeof browser !== "undefined" && browser.runtime) ? browser : chrome;
  const send = () => api.storage.local.get(null).then((s) => {
    const all = Object.assign({}, self.UNSPOILT_DEFAULTS, s);
    document.dispatchEvent(new CustomEvent("unspoilt-settings", { detail: JSON.stringify({
      enabled: all.enabled, bunker: all.bunker, watchlist: all.watchlist, unlocked: self.unspoiltAccess(all, Date.now()).unlocked
    }) }));
  });
  document.addEventListener("unspoilt-ready", send);
  api.storage.onChanged.addListener((_c, area) => { if (area === "local") send(); });
  send();
})();
