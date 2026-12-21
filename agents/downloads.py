#!/usr/bin/env python3
"""Downloads agent: adds up GitHub download counts for every Unspoilt build.
Prints one JSON object: {"at": ..., "totals": {...}, "byRelease": [...]}. Needs the gh CLI."""
import json, subprocess, datetime

REPO = "Luke129638/unspoilt"

def kind(name):
    n = name.lower()
    if n.endswith(".apk"): return "android"
    if "chrome" in n and n.endswith(".zip"): return "computer"
    if n.startswith("iphone-setup-copied"): return "iphone"
    if n.startswith("site-visit"): return "visits"
    return "other"

out = subprocess.run(["gh", "api", "--paginate", f"repos/{REPO}/releases?per_page=100",
                      "--jq", ".[] | {tag: .tag_name, assets: [.assets[] | {name, download_count}]}"],
                     capture_output=True, text=True, check=True).stdout
totals = {"android": 0, "computer": 0, "iphone": 0, "other": 0, "visits": 0}
by_release = []
for line in out.splitlines():
    if not line.strip(): continue
    r = json.loads(line)
    sub = {k: 0 for k in totals}
    for a in r["assets"]:
        sub[kind(a["name"])] += a["download_count"]
    for k in totals: totals[k] += sub[k]
    by_release.append({"tag": r["tag"], **sub})
totals["total"] = sum(totals[k] for k in ("android", "computer", "iphone", "other"))
print(json.dumps({"at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "totals": totals, "releases": len(by_release), "byRelease": by_release[:10]}))
