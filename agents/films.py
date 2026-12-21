#!/usr/bin/env python3
"""Builds the film keyword catalog served at https://getunspoilt.com/films/.

Source lists live in agents/films-src/<id>.json:
  {"id", "title", "year", "kind": "film" | "series", "aliases": [...],
   "keywords": [...], "franchise": [...], "sources": [...]}

`keywords` are names specific to the film (characters, cast, places, things).
`franchise` are broader words, only used in Bunker mode.

This script cleans each list (trims, removes duplicates and words too short to
match safely, moves everyday words to Bunker-only so normal mode doesn't hide
unrelated comments), then writes docs/films/<id>.json and docs/films/index.json.

Run: python3 agents/films.py            (build)
     python3 agents/films.py --check    (build to a temp folder and report only)
"""
import json, os, re, sys, glob, datetime, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "agents", "films-src")
OUT = os.path.join(ROOT, "docs", "films")

# Everyday words and very common first names. As a single word these match far
# too many unrelated comments, so they only count in Bunker mode.
EVERYDAY = set("""
a about after again all also am an and any are as at back be because been before being best big both but by
can come could day did do does done down each end even every first for from get give go going good got great
had has have he her here him his how i if in into is it its just know last let life like little live long look
made make man many may me men more most much must my never new next no not now of off old on one only or other
our out over own people really right said same see she should show so some still such take than that the their
them then there these they thing think this those through time to too two up us use very want was way we well
were what when where which while who why will with without world would year yes yet you your
part three two one four five six seven eight nine ten final finale ending end episode season series film movie
movies trailer review reviews spoiler spoilers scene scenes cast crew director writer studio box office
king queen lord lady prince princess sister brother mother father son daughter baby boy girl family friend
house home city island world planet earth sun moon star stars space war wars battle army fight power magic
dark light night red blue green black white gold silver golden fire water ice storm sand desert spice game
games jungle ghost monster monsters beast titan titans god gods doom death dead dies die kill killed hero
heroes villain team doctor professor captain general agent master mister miss mrs mr dr sir
vision rocket cable domino sprite ego rogue bishop snap blip titan nova thing cap val mel blade morph watcher
apex maker navigator oracle harvester thumper abomination prescience prescient regency regent chamber dragon
unicorn centaur centaurs detention ministry gamekeeper founders fang fluffy bane errol peeves ghost storm beast
phoenix mystique wasp falcon hawkeye mantis drax nebula wong hope thunder mischief herbie sentry void
jihad mahdi messiah guild voice twins hut troll castle seeker snitch muggle muggles howler sorting hat
gauntlet ice cosmic colosseum pyramid rome egypt mother tribe radiation spines roar fiji
""".split())

FIRST_NAMES = set("""
adam alex alice amy andrew anna ben bill bob charlie chris dan daniel david emma eric fred george grace harry
helen jack jake james jane jess jessica jim joe john jon kate laura leo lily lucy luke mark mary matt max
michael mike nick paul peter rachel ron rose ryan sam sarah scott steve tom tony will duncan lucius luna
neville ginny percy molly arthur vernon petunia dudley bill charlie oliver lee frank alan victor reed sue
johnny ben scott hope carol natalie wanda pietro clint bruce stephen wade logan hank jean kurt erik remy
""".split())


def norm(s):
    s = unicodedata.normalize("NFKC", s or "").lower()
    return " ".join(re.sub(r"[^\w]+", " ", s, flags=re.UNICODE).replace("_", " ").split())


def clean_list(words):
    seen, out = set(), []
    for w in words:
        w = " ".join(str(w).split())
        k = norm(w)
        if len(k.replace(" ", "")) < 3 or k in seen:
            continue
        seen.add(k)
        out.append(w)
    return out


def too_broad(w):
    k = norm(w)
    if " " in k:
        return all(t in EVERYDAY for t in k.split())
    return k in EVERYDAY or k in FIRST_NAMES or k.isdigit()


def build(src, check=False):
    s = json.load(open(src, encoding="utf-8"))
    for f in ("id", "title", "keywords"):
        if not s.get(f):
            raise SystemExit(f"{src}: missing {f}")
    if not re.fullmatch(r"[a-z0-9-]+", s["id"]):
        raise SystemExit(f"{src}: id must be lower-case letters, digits and dashes")
    kw, fr = [], []
    for w in clean_list(s["keywords"]):
        (fr if too_broad(w) else kw).append(w)
    fr = clean_list(fr + list(s.get("franchise", [])))
    kwset = {norm(w) for w in kw}
    fr = [w for w in fr if norm(w) not in kwset]
    aliases = clean_list([s["title"]] + list(s.get("aliases", [])))
    return {
        "id": s["id"], "title": s["title"], "year": s.get("year"), "kind": s.get("kind", "film"),
        "aliases": aliases, "keywords": kw, "franchise": fr, "count": len(kw) + len(fr),
        "updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": [u for u in s.get("sources", []) if str(u).startswith("https://")],
    }


def main():
    check = "--check" in sys.argv
    films = [build(p, check) for p in sorted(glob.glob(os.path.join(SRC, "*.json")))]
    ids = [f["id"] for f in films]
    if len(ids) != len(set(ids)):
        raise SystemExit("duplicate film ids")
    if not check:
        os.makedirs(OUT, exist_ok=True)
        for old in glob.glob(os.path.join(OUT, "*.json")) + glob.glob(os.path.join(OUT, "*.txt")):
            os.remove(old)
        for f in films:
            with open(os.path.join(OUT, f["id"] + ".json"), "w", encoding="utf-8") as fh:
                json.dump(f, fh, ensure_ascii=False, separators=(",", ":"))
        index = {"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                 "films": [{k: f[k] for k in ("id", "title", "year", "kind", "aliases", "count")} for f in films]}
        with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as fh:
            json.dump(index, fh, ensure_ascii=False, separators=(",", ":"))
        # Plain-text copies for the Android app (no JSON library needed there).
        txt = lambda w: " ".join(str(w).replace("|", " ").replace("\t", " ").split())
        with open(os.path.join(OUT, "index.txt"), "w", encoding="utf-8") as fh:
            for f in films:
                fh.write("\t".join([f["id"], txt(f["title"]), str(f["year"] or ""), "|".join(txt(a) for a in f["aliases"])]) + "\n")
        for f in films:
            with open(os.path.join(OUT, f["id"] + ".txt"), "w", encoding="utf-8") as fh:
                fh.write("\t".join([f["id"], txt(f["title"]), f["updated"]]) + "\n")
                fh.write("|".join(txt(w) for w in f["keywords"]) + "\n")
                fh.write("|".join(txt(w) for w in f["franchise"]) + "\n")
    for f in films:
        print(f"{f['id']:<34} {len(f['keywords']):>4} specific + {len(f['franchise']):>3} Bunker-only = {f['count']}")
    print(f"{len(films)} films")


if __name__ == "__main__":
    main()
