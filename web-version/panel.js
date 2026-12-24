// No-install version: a small floating button that opens the settings panel.
(() => {
  const api = self.unspoiltApi;
  const DEFAULTS = self.UNSPOILT_DEFAULTS;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const split = (s) => s.split(",").map((w) => w.trim()).filter(Boolean);

  const fab = el("button", "unspoilt-fab", "U");
  fab.type = "button";
  fab.title = "Unspoilt settings";
  const panel = el("div", "unspoilt-panel");
  panel.hidden = true;

  async function render() {
    const s = await api.storage.local.get(DEFAULTS);
    self.unspoiltKeepDrafts(panel, () => draw(s));
  }

  function draw(s) {
    panel.textContent = "";

    const head = el("div", "unspoilt-panel-head");
    head.append(el("strong", "", "Unspoilt"));
    const close = el("button", "unspoilt-x", "×");
    close.type = "button";
    close.addEventListener("click", () => { panel.hidden = true; });
    head.append(close);
    panel.append(head);

    // Plan: free week, beta, paid or paused, with a box for the unlock code.
    const a = self.unspoiltAccess(s, Date.now());
    const plan = el("div", "unspoilt-plan" + (!a.unlocked ? " off" : ""));
    plan.append(el("strong", "", self.unspoiltAccessText(a)));
    if (a.kind === "new") plan.append(el("div", "unspoilt-hint", "Add a card on our website to get your unlock code. Free for 7 days, then £3 a month unless you cancel."));
    if (a.kind !== "paid") {
      const buy = el("a", "unspoilt-btn unspoilt-buy", a.kind === "new" ? "Try free for 7 days" : "Get Unspoilt · from £3");
      buy.href = self.UNSPOILT_PLANS_URL;
      buy.target = "_blank";
      buy.rel = "noopener";
      const code = el("input");
      code.placeholder = "Unlock code, e.g. ABCD-EFGH-JKLM";
      code.maxLength = 20;
      code.dataset.unspoiltDraft = "code";
      const go = el("button", "unspoilt-link", "Unlock");
      go.type = "button";
      const msg = el("div", "unspoilt-hint", "");
      go.addEventListener("click", async () => {
        if (!code.value.trim()) return;
        msg.textContent = "Checking…";
        try {
          const st = await api.storage.local.get(DEFAULTS);
          const deviceId = st.deviceId || self.unspoiltRandomId();
          const lic = await self.unspoiltCheckCode(code.value.trim(), deviceId);
          if (!lic.active) throw new Error("That code's plan has ended.");
          await api.storage.local.set({ license: lic, deviceId });
          render();
        } catch (e) {
          msg.textContent = e.message || "Couldn't check the code. Are you online?";
        }
      });
      plan.append(buy, code, go, msg);
    }
    panel.append(plan);

    const toggle = (label, key, hint) => {
      const row = el("label", "unspoilt-row");
      const box = el("input");
      box.type = "checkbox";
      box.checked = !!s[key];
      box.addEventListener("change", () => api.storage.local.set({ [key]: box.checked }).then(render));
      row.append(box, el("span", "", " " + label));
      if (key === "bunker") row.append(el("span", "unspoilt-rec", "We recommend"));
      panel.append(row);
      if (hint) panel.append(el("div", "unspoilt-hint", hint));
    };
    toggle("Protection on", "enabled");
    toggle("Bunker mode", "bunker", "Also hides whole videos about these films and their franchise.");

    panel.append(el("div", "unspoilt-sub", "Films I haven't seen"));
    s.watchlist.forEach((film, i) => {
      const item = el("div", "unspoilt-film");
      const top = el("div", "unspoilt-film-top");
      top.append(el("span", "", film.title + " (" + self.unspoiltWordCount(film).normal + " words)"));
      const edit = el("button", "unspoilt-link", "Edit");
      const del = el("button", "unspoilt-link", "Remove");
      edit.type = del.type = "button";
      top.append(edit, del);
      item.append(top);
      const ed = el("div");
      ed.hidden = true;
      ed.dataset.unspoiltEditor = "";
      const kw = el("textarea");
      kw.value = (film.keywords || []).join(", ");
      kw.dataset.unspoiltDraft = "words:" + film.title;
      const fr = el("textarea");
      fr.value = (film.franchise || []).join(", ");
      fr.dataset.unspoiltDraft = "bunker:" + film.title;
      const save = el("button", "unspoilt-btn", "Save words");
      save.type = "button";
      ed.append(el("div", "unspoilt-hint", "Words to block"), kw, el("div", "unspoilt-hint", "Extra words for Bunker mode"), fr, save);
      item.append(ed);
      edit.addEventListener("click", () => { ed.hidden = !ed.hidden; });
      del.addEventListener("click", () => api.storage.local.set({ watchlist: s.watchlist.filter((_, j) => j !== i) }).then(render));
      save.addEventListener("click", () => {
        const list = s.watchlist.slice();
        list[i] = { ...film, keywords: split(kw.value), franchise: split(fr.value) };
        ed.hidden = true;
        api.storage.local.set({ watchlist: list }).then(render);
      });
      panel.append(item);
    });

    const title = el("input");
    title.placeholder = "Add a film, e.g. Avengers: Secret Wars";
    title.dataset.unspoiltDraft = "title";
    const add = el("button", "unspoilt-btn", "Add film");
    add.type = "button";
    add.addEventListener("click", () => {
      const t = title.value.trim();
      if (!t) return;
      title.value = "";
      add.disabled = true;
      add.textContent = "Finding words…";
      self.unspoiltNewFilm(t, []).then(async (film) => {
        // The list may have changed while the words were being found.
        const now = await api.storage.local.get(DEFAULTS);
        await api.storage.local.set({ watchlist: [...now.watchlist, film] });
      }).then(render);
    });
    panel.append(title, add);
    panel.append(el("div", "unspoilt-hint", "Settings are saved on this site in this browser. Run Unspoilt again after opening a new tab."));
  }

  // Start the free week the first time Unspoilt runs here. Settings saved before payments existed = beta user.
  (async () => {
    let hadDataBefore = false;
    try { hadDataBefore = !!localStorage.getItem("unspoilt-settings"); } catch (_) {}
    const st = await api.storage.local.get(DEFAULTS);
    const patch = self.unspoiltStartTrial(st, hadDataBefore, Date.now());
    if (Object.keys(patch).length) await api.storage.local.set(patch);
    const lic = await self.unspoiltRefreshLicense(Object.assign(st, patch));
    if (lic) await api.storage.local.set({ license: lic });
  })();

  fab.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) render();
  });
  document.body.append(fab, panel);
  self.__unspoiltPanel = { open: () => { panel.hidden = false; render(); } };
})();
