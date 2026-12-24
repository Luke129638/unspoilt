const DEFAULTS = self.UNSPOILT_DEFAULTS;
const api = self.unspoiltApi;
const $ = (id) => document.getElementById(id);
let settings = { ...DEFAULTS };

const save = (patch) => {
  Object.assign(settings, patch);
  return api.storage.local.set(patch);
};
const splitWords = (s) => s.split(",").map((w) => w.trim()).filter(Boolean);

function renderWatchlist() {
  self.unspoiltKeepDrafts($("watchlist"), drawWatchlist);
  document.querySelectorAll("#watchlist .editor").forEach((ed) => {
    ed.parentNode.querySelector(".link").textContent = ed.hidden ? "Edit" : "Close";
  });
}

function drawWatchlist() {
  const ul = $("watchlist");
  ul.textContent = "";
  if (!settings.watchlist.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "No films yet. Nothing will be hidden.";
    ul.append(li);
    return;
  }
  settings.watchlist.forEach((film, i) => {
    const li = document.createElement("li");

    const top = document.createElement("div");
    top.className = "film-row";
    const text = document.createElement("div");
    text.className = "film";
    text.textContent = film.title;
    const counts = document.createElement("div");
    counts.className = "kw";
    const c = self.unspoiltWordCount(film);
    const k = c.normal, f = c.bunker;
    counts.textContent = k + " word" + (k === 1 ? "" : "s") + " blocked" + (f ? " · " + f + " more in Bunker mode" : "");
    text.append(counts);

    const edit = document.createElement("button");
    edit.className = "link";
    edit.textContent = "Edit";
    const remove = document.createElement("button");
    remove.className = "remove";
    remove.title = "Remove";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      save({ watchlist: settings.watchlist.filter((_, j) => j !== i) }).then(renderWatchlist);
    });
    top.append(text, edit, remove);

    const editor = document.createElement("div");
    editor.className = "editor";
    editor.hidden = true;
    editor.dataset.unspoiltEditor = "";
    const kwLabel = document.createElement("label");
    kwLabel.textContent = "Words to block (comma-separated)";
    const kwBox = document.createElement("textarea");
    kwBox.value = (film.keywords || []).join(", ");
    kwBox.dataset.unspoiltDraft = "words:" + film.title;
    kwLabel.append(kwBox);
    const frLabel = document.createElement("label");
    frLabel.textContent = "Extra words for Bunker mode (franchise, studio, hashtags)";
    const frBox = document.createElement("textarea");
    frBox.value = (film.franchise || []).join(", ");
    frBox.dataset.unspoiltDraft = "bunker:" + film.title;
    frLabel.append(frBox);
    const saveBtn = document.createElement("button");
    saveBtn.textContent = "Save words";
    saveBtn.addEventListener("click", () => {
      const list = settings.watchlist.slice();
      list[i] = { ...film, keywords: splitWords(kwBox.value), franchise: splitWords(frBox.value) };
      editor.hidden = true;
      save({ watchlist: list }).then(renderWatchlist);
    });
    if (film.auto && film.auto.keywords) {
      const note = document.createElement("p");
      note.className = "muted";
      note.textContent = "Plus " + (film.auto.keywords.length + (film.auto.franchise || []).length) +
        " words from Unspoilt's list for this film. They're hidden here so the list itself can't spoil anything, and they update by themselves.";
      editor.append(note);
    }
    editor.append(kwLabel, frLabel, saveBtn);
    edit.addEventListener("click", () => {
      editor.hidden = !editor.hidden;
      edit.textContent = editor.hidden ? "Edit" : "Close";
    });

    li.append(top, editor);
    ul.append(li);
  });
}

function renderMode() {
  document.querySelectorAll('input[name="mode"]').forEach((r) => (r.checked = r.value === settings.mode));
  $("ai-settings").hidden = settings.mode !== "ai";
}

function renderBunker() {
  $("bunker").checked = settings.bunker;
  $("bunker-box").classList.toggle("on", settings.bunker);
}

function renderError(lastError) {
  const box = $("error");
  if (lastError && settings.mode === "ai") {
    box.hidden = false;
    box.textContent = "AI check failed, using keywords instead: " + lastError.message;
  } else {
    box.hidden = true;
  }
}

// Ask the page for its stats. On Firefox for Android the panel opens as its own
// tab, so if the active tab doesn't answer, ask every tab and use the most recent.
async function fetchStats() {
  const [active] = await api.tabs.query({ active: true, currentWindow: true });
  try {
    const s = active && await api.tabs.sendMessage(active.id, { type: "stats" });
    if (s) return s;
  } catch (_) { /* not a YouTube/TikTok tab */ }
  const tabs = await api.tabs.query({});
  const answers = await Promise.all(tabs.map((t) =>
    api.tabs.sendMessage(t.id, { type: "stats" }).catch(() => null)
  ));
  return answers.filter(Boolean).sort((a, b) => (b.lastScanAt || 0) - (a.lastScanAt || 0))[0] || null;
}

async function renderStats() {
  try {
    const s = await fetchStats();
    if (!s) return;
    const site = s.site === "youtube" ? "YouTube" : "TikTok";
    let line = site + ": " + s.hidden + " comment" + (s.hidden === 1 ? "" : "s") + " hidden of " + s.checked + " checked";
    if (s.bunker) line += ", " + s.videos + " video" + (s.videos === 1 ? "" : "s") + " hidden";
    if (s.checking) line += " · checking " + s.checking + " more";
    $("stats").textContent = line + ".";
  } catch {
    // No YouTube/TikTok tab open; keep the default message.
  }
}

async function addFilm(title, typedWords) {
  const status = $("add-status");
  status.hidden = false;
  status.textContent = "Finding words for " + title + "…";
  $("add-btn").disabled = true;
  let film = await self.unspoiltNewFilm(title, typedWords);
  $("add-btn").disabled = false;
  status.textContent = "";
  status.hidden = true;

  if (film.auto) {
    status.hidden = false;
    status.textContent = "Found " + film.title + ": " + self.unspoiltWordCount(film).normal + " words added.";
  } else if (settings.apiKey) {
    status.hidden = false;
    status.textContent = "Finding related names and words…";
    $("add-btn").disabled = true;
    try {
      const r = await api.runtime.sendMessage({ type: "suggest", title });
      if (r && !r.error) film = self.unspoiltMergeWords(film, r);
      status.textContent = r && r.error ? "Couldn't fetch suggestions (" + r.error + "). Added with basic words." : "";
    } catch (err) {
      status.textContent = "Couldn't fetch suggestions. Added with basic words.";
    }
    $("add-btn").disabled = false;
    if (!status.textContent) status.hidden = true;
  } else if (!film.keywords.length) {
    status.hidden = false;
    status.textContent = title + " isn't in Unspoilt's list yet, so only its title is blocked for now. Click Edit to add names yourself.";
  }

  await save({ watchlist: [...settings.watchlist, film] });
  renderWatchlist();
}

function renderPlan() {
  const a = self.unspoiltAccess(settings, Date.now());
  $("plan-text").textContent = self.unspoiltAccessText(a);
  $("plan-dot").className = "plan-dot" + (!a.unlocked ? " off" : a.kind === "trial" && a.daysLeft <= 2 ? " warn" : "");
  $("plan-sub").textContent = a.kind === "paused"
    ? "Unspoilt has stopped hiding spoilers. Unlock it for £5 for one month, or £3 a month."
    : a.kind === "new" ? "Add a card on our website and you'll get an unlock code. Free for 7 days, then £3 a month unless you cancel."
    : a.kind === "paid" ? "Thanks for supporting Unspoilt. Your code: " + settings.license.code
    : a.kind === "beta" ? "Thanks for testing Unspoilt early. Plans start at £3 a month."
    : "Everything is unlocked during your free week.";
  $("plan-buy").hidden = a.kind === "paid";
  $("plan-buy").textContent = a.kind === "new" ? "Try free for 7 days" : "Get Unspoilt · from £3";
  $("plan-code-btn").textContent = a.kind === "paid" ? "Use a different code" : "I have a code";
}

async function unlockWithCode(raw) {
  const status = $("code-status");
  status.hidden = false;
  status.textContent = "Checking…";
  $("code-go").disabled = true;
  try {
    if (!settings.deviceId) await save({ deviceId: self.unspoiltRandomId() });
    const lic = await self.unspoiltCheckCode(raw, settings.deviceId);
    if (!lic.active) throw new Error("That code's plan has ended. Buy a new month to unlock again.");
    await save({ license: lic });
    status.textContent = "Unlocked. Thank you!";
    $("code-input").value = "";
    renderPlan();
  } catch (e) {
    status.textContent = e.message || "Couldn't check the code. Are you online?";
  } finally {
    $("code-go").disabled = false;
  }
}

async function init() {
  const stored = await api.storage.local.get({ ...DEFAULTS, lastError: null });
  settings = stored;

  $("enabled").checked = settings.enabled;
  $("apiKey").value = settings.apiKey;
  $("strictness").value = settings.strictness;
  $("hideWhileChecking").checked = settings.hideWhileChecking;
  $("model").value = settings.model;
  if (!settings.deviceId) await save(self.unspoiltStartTrial(settings, false, Date.now()));
  renderPlan();
  self.unspoiltRefreshLicense(settings).then((lic) => { if (lic) save({ license: lic }).then(renderPlan); });
  $("plan-buy").addEventListener("click", () => api.tabs.create({ url: self.UNSPOILT_PLANS_URL }));
  $("plan-code-btn").addEventListener("click", () => { $("code-form").hidden = !$("code-form").hidden; if (!$("code-form").hidden) $("code-input").focus(); });
  $("code-form").addEventListener("submit", (e) => { e.preventDefault(); const v = $("code-input").value.trim(); if (v) unlockWithCode(v); });
  renderWatchlist();
  self.unspoiltRefreshCatalog(settings.watchlist).then((list) => {
    if (!list) return;
    // Films may have been added, edited or removed meanwhile: only take the new word lists.
    const fresh = new Map(list.filter((f) => f.auto).map((f) => [f.auto.id, f.auto]));
    const merged = settings.watchlist.map((f) => (f.auto && fresh.has(f.auto.id) ? { ...f, auto: fresh.get(f.auto.id) } : f));
    save({ watchlist: merged }).then(renderWatchlist);
  });
  renderMode();
  renderBunker();
  renderError(stored.lastError);
  renderStats();
  setInterval(renderStats, 1500);

  $("enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
  $("bunker").addEventListener("change", (e) => save({ bunker: e.target.checked }).then(renderBunker));
  $("apiKey").addEventListener("change", (e) => save({ apiKey: e.target.value.trim() }));
  $("strictness").addEventListener("change", (e) => save({ strictness: e.target.value }));
  $("hideWhileChecking").addEventListener("change", (e) => save({ hideWhileChecking: e.target.checked }));
  $("model").addEventListener("change", (e) => save({ model: e.target.value.trim() || DEFAULTS.model }));
  document.querySelectorAll('input[name="mode"]').forEach((r) =>
    r.addEventListener("change", () => save({ mode: r.value }).then(renderMode))
  );

  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = $("new-title").value.trim();
    if (!title) return;
    const words = splitWords($("new-keywords").value);
    $("new-title").value = "";
    $("new-keywords").value = "";
    addFilm(title, words);
  });

  api.storage.onChanged.addListener((changes) => {
    if ("lastError" in changes) renderError(changes.lastError.newValue);
  });
}

init();
