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
for (const f of ["android/app/src/main/assets/unspoilt-page.js", "desktop/unspoilt-page.js"]) {
  if (process.argv[2] === "--check") {
    if (fs.readFileSync(path.join(root, f), "utf8") !== out) { console.error("FAIL " + f + " is out of date: run node tools/build_app_page.js"); process.exit(1); }
  } else fs.writeFileSync(path.join(root, f), out);
}
console.log(process.argv[2] === "--check" ? "App page script is up to date" : "Built app page script (" + out.length + " characters)");
