# Builds the Firefox (desktop + Android) version of Unspoilt from the shared source folder.
import json, shutil, sys, zipfile, pathlib
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(sys.argv[2])
m = json.loads((src / "manifest.json").read_text())
m["background"] = {"scripts": ["defaults.js", "background.js"]}
m["browser_specific_settings"] = {
    "gecko": {"id": "unspoilt@unspoilt.app", "strict_min_version": "140.0",
              "data_collection_permissions": {"required": ["websiteContent"]}},
    "gecko_android": {"strict_min_version": "142.0"}
}
out.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(src.rglob("*")):
        if f.is_file() and f.name != "manifest.json":
            z.write(f, f.relative_to(src).as_posix())
    z.writestr("manifest.json", json.dumps(m, indent=2))
print("built", out)
