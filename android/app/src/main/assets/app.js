const $ = (id) => document.getElementById(id);
let s;
function render() {
  $("enabled").checked = s.enabled; $("bunker").checked = s.bunker;
  $("films").replaceChildren(...s.watchlist.map((f, i) => {
    const card = document.createElement("div"), row = document.createElement("div"), left = document.createElement("div"), b = document.createElement("b"), p = document.createElement("p"), x = document.createElement("button");
    card.className = "card"; row.className = "row"; b.textContent = f.title;
    p.textContent = self.unspoiltFilmTerms(f, s.bunker).length + " words blocked"; x.textContent = "Remove";
    x.onclick = () => { s.watchlist.splice(i, 1); save(); };
    left.append(b, p); row.append(left, x); card.append(row); return card;
  }));
}
async function save() { render(); await window.unspoilt.save(s); }
$("enabled").onchange = (e) => { s.enabled = e.target.checked; save(); };
$("bunker").onchange = (e) => { s.bunker = e.target.checked; save(); };
$("add").onsubmit = async (e) => {
  e.preventDefault();
  const t = $("title").value.trim(); if (!t) return;
  $("msg").textContent = "Finding words for “" + t + "”…";
  let f; try { f = await self.unspoiltNewFilm(t, []); } catch (_) { f = { title: t, keywords: [], franchise: [] }; }
  s.watchlist.push(f); $("title").value = ""; $("msg").textContent = "Added " + f.title + "."; save();
};
document.querySelectorAll("[data-t]").forEach((b) => { b.onclick = () => window.unspoilt.open(b.dataset.t); });
$("back").onclick = () => window.unspoilt.back();
$("report").onclick = async () => { const ok = await window.unspoilt.report(); $("report").textContent = ok ? "Copied" : "Open a site first"; setTimeout(() => { $("report").textContent = "Copy report"; }, 2000); };
window.unspoilt.onTab((n, login) => {
  const site = n === "youtube" ? "YouTube" : "TikTok";
  $("back").hidden = n === "films";
  $("home").textContent = "← Back to " + site;
  $("why").textContent = login === "google" ? "Google doesn’t let some accounts sign in here, including ones managed by Family Link. You can carry on without signing in."
    : "You can keep watching " + site + " without logging in.";
  document.documentElement.style.overflow = n === "films" ? "" : "hidden";
  if (n !== "films") scrollTo(0, 0); // the bar must stay at the top
  $("login").hidden = n === "youtube" || !!login;
  $("notice").hidden = !login;
  document.querySelectorAll("[data-t]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.t === n));
});
$("login").onclick = $("login2").onclick = () => window.unspoilt.login();
$("home").onclick = () => window.unspoilt.home();
window.unspoilt.get().then((x) => { s = x; render(); });
