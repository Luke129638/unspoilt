// "Copy report" in the test version: counts only. No comments, names or video titles.
self.__unspoiltReport = () => {
  const entry = Object.entries(self.UNSPOILT_RULES).find(([, r]) => r.match.test(location.hostname));
  const count = (list) => Object.fromEntries((list || []).map((q) => { try { return [q, document.querySelectorAll(q).length]; } catch (_) { return [q, -1]; } }).filter(([, n]) => n));
  const names = {};
  document.querySelectorAll('[class*="omment"],[data-e2e*="omment"],[class*="Desc"],[data-e2e*="desc"]').forEach((e) => {
    const n = e.tagName.toLowerCase() + "." + String(e.getAttribute("class") || "").slice(0, 90) + "|" + (e.getAttribute("data-e2e") || "");
    names[n] = (names[n] || 0) + 1;
  });
  return JSON.stringify({
    site: entry && entry[0], page: location.pathname.split("/")[1] ? location.pathname.replace(/[^/]{6,}/g, "*").replace(/@[^/]+/g, "@*").slice(0, 60) : "/",
    browser: navigator.userAgent, data: self.__unspoiltNet, page_check: self.__unspoilt && self.__unspoilt.stats,
    comments: entry && count(entry[1].text), videos: entry && count(entry[1].items),
    elements: Object.fromEntries(Object.entries(names).slice(0, 40))
  }, null, 1);
};
