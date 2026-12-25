// Unspoilt for Windows (test): the real YouTube and TikTok sites, with the spoiler check
// running inside each page before anything is drawn.
const { app, BaseWindow, WebContentsView, ipcMain, shell, clipboard, session } = require("electron");
const fs = require("fs"), path = require("path");
const PAGE = fs.readFileSync(path.join(__dirname, "unspoilt-page.js"), "utf8");
const HOMES = { tiktok: "https://www.tiktok.com/", youtube: "https://www.youtube.com/" };
const TEST_ENDS = Date.UTC(2027, 1, 1); // the test version stops filtering after 31 January 2027
const BAR = 56, NOTICE = 60;
const LOGIN = "https://www.tiktok.com/login/qrcode"; // scan with your phone; "Go back" there lists the other ways
// "google", "login" or "" for the page a tab is on.
const loginPage = (v) => {
  try {
    const u = new URL(v.webContents.getURL());
    if (u.hostname === "accounts.google.com") return "google";
    return /^\/(login|signup|signin|ServiceLogin)\b/.test(u.pathname) ? "login" : "";
  } catch (_) { return ""; }
};
const file = () => path.join(app.getPath("userData"), "settings.json");
const load = () => { try { return JSON.parse(fs.readFileSync(file(), "utf8")); } catch (_) { return { enabled: true, bunker: false, watchlist: [] }; } };

let win, bar, settings, current = "films";
const views = {}, scripts = {};

const inside = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ["tiktok.com", "youtube.com", "accounts.google.com", "consent.google.com"].some((h) => u.hostname === h || u.hostname.endsWith("." + h));
  } catch (_) { return false; }
};
// Sign-in windows that TikTok opens itself. They need to stay linked to the page to finish.
const LOGINS = ["facebook.com", "accounts.google.com", "appleid.apple.com"];
const isLogin = (url) => {
  try { const u = new URL(url); return u.protocol === "https:" && LOGINS.some((h) => u.hostname === h || u.hostname.endsWith("." + h)); } catch (_) { return false; }
};
const outside = (url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); };

// Runs before any of the site's own code, on every page load.
async function setScript(name) {
  const d = views[name].webContents.debugger;
  if (!d.isAttached()) { d.attach("1.3"); await d.sendCommand("Page.enable"); }
  if (scripts[name]) await d.sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier: scripts[name] });
  const given = { ...settings, unlocked: Date.now() < TEST_ENDS };
  const r = await d.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: "window.__UNSPOILT_APP__=" + JSON.stringify(given) + ";\n" + PAGE });
  scripts[name] = r.identifier;
}

async function open(name) {
  if (name !== "films" && !views[name]) {
    const n0 = name;
    const v = views[name] = new WebContentsView({ webPreferences: { partition: "persist:sites", sandbox: true, contextIsolation: true, nodeIntegration: false } });
    v.setBackgroundColor("#000000");
    v.webContents.setWindowOpenHandler(({ url }) => {
      if (isLogin(url)) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 720, title: "Log in", autoHideMenuBar: true, webPreferences: { partition: "persist:sites", sandbox: true, contextIsolation: true, nodeIntegration: false } } };
      if (inside(url)) v.webContents.loadURL(url); else outside(url); return { action: "deny" };
    });
    v.webContents.on("will-navigate", (e) => { if (!inside(e.url) && !isLogin(e.url)) { e.preventDefault(); outside(e.url); } });
    v.webContents.on("did-navigate", () => { if (n0 === current) refresh(); });
    v.webContents.on("did-navigate-in-page", (_e, _u, main) => { if (main && n0 === current) refresh(); });
    win.contentView.addChildView(v);
    try {
      await v.webContents.loadURL("about:blank"); // gives the check a page to attach to
      await setScript(name); // never load a site without the check in place
      v.webContents.loadURL(HOMES[name]).catch(() => {});
    } catch (err) { console.error(err); }
  }
  current = name;
  refresh();
}

// Google decides who can sign in inside other apps; explain it and offer the way back.
function refresh() {
  layout();
  bar.webContents.send("tab", current, views[current] ? loginPage(views[current]) : "");
}

function layout() {
  const { width, height } = win.getContentBounds();
  const top = BAR + (views[current] && loginPage(views[current]) ? NOTICE : 0);
  bar.setBounds({ x: 0, y: 0, width, height: current === "films" ? height : top });
  for (const n in views) {
    const on = n === current;
    views[n].setVisible(on);
    views[n].webContents.setAudioMuted(!on);
    views[n].setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  }
}

app.whenReady().then(() => {
  settings = load();
  session.fromPartition("persist:sites").setPermissionRequestHandler((_w, p, ok) => ok(p === "fullscreen"));
  win = new BaseWindow({ width: 1280, height: 860, minWidth: 700, minHeight: 500, title: "Unspoilt", backgroundColor: "#0A0C12", autoHideMenuBar: true });
  win.setMenuBarVisibility(false);
  bar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true } });
  bar.setBackgroundColor("#0A0C12");
  win.contentView.addChildView(bar);
  bar.webContents.loadFile(path.join(__dirname, "app.html"));
  win.on("resize", layout);
  win.on("closed", () => app.quit());
  layout();
});
app.on("window-all-closed", () => app.quit());

const fromBar = (e) => bar && e.sender === bar.webContents;
ipcMain.handle("get", (e) => fromBar(e) ? settings : null);
ipcMain.handle("save", async (e, s) => {
  if (!fromBar(e)) return;
  settings = { enabled: !!s.enabled, bunker: !!s.bunker, watchlist: Array.isArray(s.watchlist) ? s.watchlist : [] };
  fs.writeFileSync(file(), JSON.stringify(settings));
  for (const n in views) { await setScript(n); views[n].webContents.reload(); }
});
ipcMain.on("open", (e, n) => { if (fromBar(e) && (n === "films" || HOMES[n])) open(n); });
ipcMain.on("home", (e) => { if (fromBar(e) && views[current]) views[current].webContents.loadURL(HOMES[current]).catch(() => {}); });
ipcMain.on("back", (e) => { const v = fromBar(e) && views[current]; if (!v) return; if (v.webContents.navigationHistory.canGoBack()) v.webContents.navigationHistory.goBack(); else v.webContents.loadURL(HOMES[current]).catch(() => {}); });
ipcMain.on("login", async (e) => {
  if (!fromBar(e)) return;
  await open("tiktok");
  views.tiktok.webContents.loadURL(LOGIN).catch(() => {});
});
ipcMain.handle("report", async (e) => {
  const v = fromBar(e) && views[current];
  if (!v) return false;
  clipboard.writeText(String(await v.webContents.executeJavaScript("window.__unspoiltReport ? window.__unspoiltReport() : 'Unspoilt is not running on this page'")));
  return true;
});
module.exports = { state: () => ({ views, win, bar, open }) }; // for the start-up test
