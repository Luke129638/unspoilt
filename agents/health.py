#!/usr/bin/env python3
"""Health agent: checks the builds, the download files and user reports on GitHub.
Prints one JSON object: {"at", "status", "checks": [{name, status, detail}]}. Needs the gh CLI.
The website check is done separately by the agent (this machine can't reach it)."""
import json, subprocess, datetime

REPO = "Luke129638/unspoilt"
EXPECTED = ["Unspoilt-Android-test.apk", "unspoilt-chrome-edge-opera.zip", "unspoilt-firefox.xpi",
            "Unspoilt-phone-browser-install.html", "iphone-setup-copied.gif", "site-visit.gif"]

def gh(path, jq):
    r = subprocess.run(["gh", "api", path, "--jq", jq], capture_output=True, text=True)
    if r.returncode != 0: raise RuntimeError((r.stderr or r.stdout).strip()[:200])
    return r.stdout.strip()

checks = []
def add(name, status, detail): checks.append({"name": name, "status": status, "detail": detail})

try:
    run = json.loads(gh(f"repos/{REPO}/actions/runs?branch=main&per_page=1",
                        ".workflow_runs[0] | {status, conclusion, created_at, html_url, head_sha}"))
    if run["status"] != "completed":
        add("Latest build on main", "ok", f"A build is running now (started {run['created_at']}).")
    elif run["conclusion"] == "success":
        add("Latest build on main", "ok", f"Built and all tests passed ({run['created_at'][:16].replace('T',' ')} UTC).")
    else:
        add("Latest build on main", "fail", f"Build {run['conclusion']}: {run['html_url']}")
except Exception as e:
    add("Latest build on main", "warn", f"Couldn't read the build status: {e}")

try:
    rel = json.loads(gh(f"repos/{REPO}/releases/latest", "{tag: .tag_name, assets: [.assets[] | {name, size}]}"))
    names = {a["name"]: a["size"] for a in rel["assets"]}
    missing = [n for n in EXPECTED if n not in names]
    empty = [n for n, s in names.items() if s == 0]
    if missing or empty:
        add("Download files", "fail", f"{rel['tag']} is missing {', '.join(missing + empty)}. The website's buttons for these will fail.")
    else:
        add("Download files", "ok", f"All {len(EXPECTED)} files are on {rel['tag']}; the website's download buttons point here.")
except Exception as e:
    add("Download files", "fail", f"No latest release found, so the website's download buttons fail: {e}")

try:
    issues = json.loads(gh(f"repos/{REPO}/issues?state=open&per_page=50", "[.[] | select(.pull_request == null) | .title]"))
    if issues:
        add("User reports", "warn", f"{len(issues)} open on GitHub: " + "; ".join(issues[:3]))
    else:
        add("User reports", "ok", "No open problem reports on GitHub.")
except Exception as e:
    add("User reports", "warn", f"Couldn't read GitHub issues: {e}")

try:
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    idx = json.load(open(os.path.join(root, "docs", "films", "index.json")))
    missing = [f["id"] for f in idx["films"] if not os.path.exists(os.path.join(root, "docs", "films", f["id"] + ".txt"))]
    if missing:
        add("Film word lists", "fail", "Missing files for: " + ", ".join(missing))
    else:
        total = sum(f.get("count", 0) for f in idx["films"])
        add("Film word lists", "ok", f"{len(idx['films'])} films, {total:,} words in total, last updated {idx['updated'][:10]}.")
except Exception as e:
    add("Film word lists", "fail", f"Couldn't read docs/films/index.json: {e}")

order = {"ok": 0, "warn": 1, "fail": 2}
status = max((c["status"] for c in checks), key=lambda s: order[s])
print(json.dumps({"at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "status": status, "checks": checks}))
