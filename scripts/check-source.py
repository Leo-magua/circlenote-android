"""Check the tree staged for public distribution. Never print token values."""
import re
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
def git(*args):
    return subprocess.check_output(["git", *args], cwd=root)

forbidden = {
    ".private", ".gradle", "node_modules", "vendor", "artifacts", "build", "dist", "www",
    "project-snapshot", "test-presets.json", "local.properties", "credentials.json",
}
binary = {".apk", ".aab", ".jks", ".pem", ".key", ".p12", ".keystore", ".sqlite", ".db", ".onnx"}
secrets = re.compile(
    rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{30,}"
    rb"|gh[pousr]_[a-zA-Z0-9_]{30,}|sk-[a-zA-Z0-9_-]{25,}|AKIA[A-Z0-9]{16}"
    rb"|(?:oc|om|ou)_[0-9a-f]{32}|/Users/[a-zA-Z0-9_.-]+/|[a-z0-9-]+\.ts\.net\b"
)
files = git("ls-files", "--stage", "-z").decode().rstrip("\0").split("\0")
bad = []
for line in files:
    fields, name = line.split("\t", 1)
    mode, oid, stage = fields.split()
    path = Path(name)
    if (mode not in {"100644", "100755"} or stage != "0"
            or forbidden.intersection(path.parts) or path.suffix in binary
            or path.name.startswith(".env") and name != ".env.hermes"):
        bad.append(name)
        continue
    data = git("cat-file", "blob", oid)
    if name == ".env.hermes" and set(data.splitlines()) != {
        b"VITE_OFFLINE=1", b"VITE_CLOUD_VOICE=1", b"VITE_EMBEDDED_HERMES=1"
    }:
        bad.append(name)
    if len(data) > 5_000_000 or secrets.search(data):
        bad.append(name)
print(f"Checked {len(files)} staged paths, {len(bad)} findings.")
if bad:
    raise SystemExit("Review before publishing: " + ", ".join(bad))
