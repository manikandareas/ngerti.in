"""Pin the Compose release bundle to the four images built for this candidate."""

import json
import re
import sys
from pathlib import Path

manifest = json.loads(Path(sys.argv[1]).read_text())
repository, commit = sys.argv[2:]
components = {
    "backend": "BACKEND",
    "web": "WEB",
    "runtime-codex": "RUNTIME",
    "cloud-computer": "CLOUD_COMPUTER",
}
images = manifest["images"]
if (
    not re.fullmatch("[a-f0-9]{40}", commit)
    or not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+-beta\.[0-9]+", manifest["version"])
    or manifest["commit"] != commit
    or len(images) != len(components)
    or {item["component"] for item in images} != set(components)
):
    raise SystemExit("Incomplete or mismatched release manifest")

template = Path("deploy/production/.env.example")
text = template.read_text()
pins = {
    "NGERTIIN_IMAGE_VERSION": manifest["version"],
    "NGERTIIN_IMAGE_REVISION": commit,
}
for item in images:
    component = item["component"]
    prefix = f"ghcr.io/{repository.lower()}/{component}@sha256:"
    if item["commit"] != commit or not re.fullmatch(re.escape(prefix) + "[a-f0-9]{64}", item["image"]):
        raise SystemExit(f"Invalid {component} digest or revision")
    pins[f"NGERTIIN_{components[component]}_IMAGE"] = item["image"]

for key, value in pins.items():
    text, count = re.subn(f"^{key}=.*$", f"{key}={value}", text, flags=re.M)
    if count != 1:
        raise SystemExit(f"Expected exactly one {key} entry")
template.write_text(text)
