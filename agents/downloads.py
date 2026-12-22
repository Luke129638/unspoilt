#!/usr/bin/env python3
"""Downloads agent: adds up GitHub download counts for every Unspoilt build.
Prints one JSON object: {"at": ..., "totals": {...}, "filmsAdded": [...], "byRelease": [...]}. Needs the gh CLI."""
import json, os, subprocess, datetime

REPO = "Luke129638/unspoilt"

def kind(name):
    n = name.lower()
    if n.endswith(".apk"): return "android"
    if "chrome" in n and n.endswith(".zip"): return "computer"
    if n.startswith("iphone-setup-copied"): return "iphone"
    if n.startswith("site-visit"): return "visits"
    if n.startswith("film-added-"): return "films"
    return "other"

def film_id(name):
    return name[len("film-added-"):].rsplit(".", 1)[0]

try:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "films", "index.json")) as f:
        TITLES = {x["id"]: x["title"] for x in json.load(f)["films"]}
except Exception:
    TITLES = {}
TITLES["other"] = "Films not in the catalog"

out = subprocess.run(["gh", "api", "--paginate", f"repos/{REPO}/releases?per_page=100",
                      "--jq", ".[] | {tag: .tag_name, assets: [.assets[] | {name, download_count}]}"],
                     capture_output=True, text=True, check=True).stdout
totals = {"android": 0, "computer": 0, "iphone": 0, "other": 0, "visits": 0}
films = {}
by_release = []
for line in out.splitlines():
    if not line.strip(): continue
    r = json.loads(line)
    sub = {k: 0 for k in totals}
    for a in r["assets"]:
        k = kind(a["name"])
        if k == "films":
            fid = film_id(a["name"])
            films[fid] = films.get(fid, 0) + a["download_count"]
            continue
        sub[k] += a["download_count"]
    for k in totals: totals[k] += sub[k]
    by_release.append({"tag": r["tag"], **sub})
totals["total"] = sum(totals[k] for k in ("android", "computer", "iphone", "other"))
print(json.dumps({"at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "totals": totals,
                  # Films people added in the apps, most first (not part of the download total).
                  "filmsAdded": sorted(({"id": k, "title": TITLES.get(k, k), "count": v} for k, v in films.items()),
                                       key=lambda x: (-x["count"], x["id"])),
                  "releases": len(by_release), "byRelease": by_release[:10]}))
