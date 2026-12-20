// Builds the no-install (bookmarklet) version from the shared extension code.
const fs = require("fs");
const path = require("path");
const { minify } = require(process.env.TERSER || "terser");
const EXT = process.argv[2];      // extension source folder
const OUT = process.argv[3];      // output folder
const here = __dirname;
const read = (f) => fs.readFileSync(f, "utf8");

(async () => {
  const css = read(path.join(EXT, "content.css")) + read(path.join(here, "panel.css"));
  const body = [
    read(path.join(EXT, "defaults.js")),
    read(path.join(EXT, "rules.js")),
    read(path.join(here, "shim.js")),
    read(path.join(EXT, "content.js")),
    read(path.join(here, "panel.js"))
  ].join("\n;\n");

  const source = `(function(){
  if (!/(^|\\.)(youtube|tiktok)\\.com$/.test(location.hostname)) {
    alert("Unspoilt works on YouTube and TikTok. Open one of those sites, then run it again.");
    return;
  }
  if (window.__unspoiltLoaded) { window.__unspoiltPanel && window.__unspoiltPanel.open(); return; }
  window.__unspoiltLoaded = true;
  var style = document.createElement("style");
  style.textContent = ${JSON.stringify(css)};
  document.head.appendChild(style);
  ${body}
})();`;

  const min = await minify(source, { compress: true, mangle: true, format: { comments: false } });
  if (min.error) throw min.error;
  const bookmarklet = "javascript:" + encodeURIComponent(min.code);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "unspoilt-runner.js"), min.code);
  fs.writeFileSync(path.join(OUT, "unspoilt-bookmarklet.txt"), bookmarklet);
  const page = read(path.join(here, "install-template.html"))
    .replace("__BOOKMARKLET_JSON__", JSON.stringify(bookmarklet).replace(/<\//g, "<\\/"));
  fs.writeFileSync(path.join(OUT, "install.html"), page);
  console.log("bookmarklet length:", bookmarklet.length, "chars; minified:", min.code.length);
})();
