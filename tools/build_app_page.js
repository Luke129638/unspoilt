// Builds the script the Unspoilt browser runs inside YouTube and TikTok, from the shared
// extension code. Run after changing extension/ or app-browser/:  node tools/build_app_page.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const css = read("extension/content.css");
const out = `// Built by tools/build_app_page.js. Don't edit: change extension/ or app-browser/ instead.
(function(){
if (!/(^|\\.)(youtube|tiktok)\\.com$/.test(location.hostname)) return;
if (window.__unspoiltLoaded) return;
window.__unspoiltLoaded = true;
var unspoiltStart = function () {
  var style = document.createElement("style");
  style.textContent = ${JSON.stringify(css)};
  (document.head || document.documentElement).appendChild(style);
${read("extension/content.js")}
};
${["extension/defaults.js", "extension/rules.js", "app-browser/shim.js", "app-browser/net-filter.js", "app-browser/report.js"].map(read).join("\n;\n")}
;
// The page may not have its first element yet this early; start the moment it does.
if (document.documentElement) unspoiltStart();
else new MutationObserver(function (m, o) { if (document.documentElement) { o.disconnect(); unspoiltStart(); } }).observe(document, { childList: true });
})();
`;
// The same data filter for the browser extension. Everything stays private to one function, and the
// settings arrive from page-settings.js.
const ext = `// Built by tools/build_app_page.js. Don't edit: change extension/defaults.js or app-browser/ instead.
(function(){
if (window.top !== window && !/^\\/live_chat/.test(location.pathname)) return; // only the page, and YouTube's live chat
var self = { fetch: function () { return window.fetch.apply(window, arguments); } };
${read("extension/defaults.js")}
;
self.unspoiltNetSettings = new Promise(function (resolve) {
  setTimeout(function () { resolve(null); }, 3000); // never hold a page up for long
  document.addEventListener("unspoilt-settings", function (e) {
    var now = Date.now(), g;
    try { g = JSON.parse(e.detail); } catch (_) { return; }
    g.license = g.unlocked ? { code: "ext", active: true, plan: "monthly", until: now + 30 * 864e5, checkedAt: now } : null;
    if (self.unspoiltNetUpdate) self.unspoiltNetUpdate(g);
    resolve(g);
  });
});
${read("app-browser/net-filter.js")}
;
document.dispatchEvent(new CustomEvent("unspoilt-ready"));
})();
`;
for (const f of ["extension/page-filter.js", "android/app/src/main/assets/unspoilt-page.js", "desktop/unspoilt-page.js"]) {
  if (process.argv[2] === "--check") {
    if (fs.readFileSync(path.join(root, f), "utf8") !== (f.startsWith("extension/") ? ext : out)) { console.error("FAIL " + f + " is out of date: run node tools/build_app_page.js"); process.exit(1); }
  } else fs.writeFileSync(path.join(root, f), f.startsWith("extension/") ? ext : out);
}
// The Android app shows the Windows app's own "My films" page. A phone can't scan itself, so the
// login card there offers the ordinary login page instead of a QR code.
const swap = (s, a, b) => { if (!s.includes(a)) throw new Error("app.html changed: " + a); return s.replace(a, b); };
let films = read("desktop/app.html");
films = swap(films, '<script src="defaults.js">', '<script src="android-bridge.js"></script><script src="defaults.js">');
films = swap(films, "Log in once, no typing", "Log in to TikTok");
films = swap(films, "Show QR code", "Log in");
films = swap(films, "Scan the code with your phone’s camera and tap Confirm in TikTok. You stay logged in after that.", "You stay logged in after the first time.");
const copies = { "desktop/defaults.js": read("extension/defaults.js"), "android/app/src/main/assets/app.html": films, "android/app/src/main/assets/app.js": read("desktop/app.js"),
  "android/app/src/main/assets/defaults.js": read("extension/defaults.js"), "android/app/src/main/assets/android-bridge.js": read("app-browser/android-bridge.js") };
for (const [f, text] of Object.entries(copies)) {
  if (process.argv[2] !== "--check") fs.writeFileSync(path.join(root, f), text);
  else if (read(f) !== text) { console.error("FAIL " + f + " is out of date: run node tools/build_app_page.js"); process.exit(1); }
}
console.log(process.argv[2] === "--check" ? "App page script is up to date" : "Built app page script (" + out.length + " characters)");
