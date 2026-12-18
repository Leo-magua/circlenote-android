"""Build a signed, file-level CircleNote UI revision. No APK or private notes."""
import argparse
import base64
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'android/app'
SHELL = int(re.search(r'versionCode\s+(\d+)', (APP/'build.gradle').read_text())[1])
SAFE = re.compile(r'assets/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,150}\.(js|css|woff2?|svg|png|webp|jpg)')
SENSITIVE = re.compile(rb'github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{30,}|-----BEGIN (?:EC |RSA )?PRIVATE KEY|my\.feishu\.cn/docx/|/Users/[^/]+/|project-snapshot/')
CHANNEL = 'com.circlenote.standalone/ui-v1'


def package(web, revision, key):
    public = subprocess.check_output(['openssl','pkey','-in',str(key),'-pubout','-outform','DER'])
    expected = (APP/'src/main/res/raw/ui_release_key.txt').read_text().strip()
    if base64.b64encode(public).decode() != expected:
        raise ValueError('Signing key does not match the Android shell')
    if not 0 < revision <= 2147483647:
        raise ValueError('Revision must be positive')
    items, blobs = [], {}
    for src in sorted(web.rglob('*')):
        path = src.relative_to(web).as_posix()
        if src.is_symlink():
            raise ValueError('Unexpected symlink')
        if src.is_dir():
            continue
        if not src.is_file() or not (path == 'index.html' or SAFE.fullmatch(path)):
            raise ValueError('Not a UI asset: ' + path)
        data = src.read_bytes()
        if not 0 < len(data) <= 6*1024*1024 or SENSITIVE.search(data):
            raise ValueError('Unsafe or oversized UI asset: ' + path)
        digest = hashlib.sha256(data).hexdigest()
        blobs[digest+'.bin'] = gzip.compress(data, compresslevel=9, mtime=0)
        items.append(dict(path=path, hash=digest, bytes=len(data)))
    if not 2 <= len(items) <= 512 or sum(x['bytes'] for x in items) > 24*1024*1024:
        raise ValueError('Invalid bundle size')
    paths = {item['path'] for item in items}
    refs = re.findall(r"""(?:src|href)=["']/([^"']+)["']""", (web/'index.html').read_text())
    if not any(x.endswith('.js') for x in refs) or not set(refs).issubset(paths):
        raise ValueError('Incomplete entry point')
    payload = json.dumps(dict(channel=CHANNEL, shell=SHELL, revision=revision, files=items), separators=(',',':'))
    sig = subprocess.run(['openssl','dgst','-sha256','-sign',str(key)],input=payload.encode(),
                         stdout=subprocess.PIPE,check=True).stdout
    manifest = json.dumps(dict(payload=payload,signature=base64.b64encode(sig).decode()), separators=(',',':')).encode()
    if len(manifest) > 128*1024:
        raise ValueError('Manifest too large')
    return manifest, blobs


def publish(dest, revision, manifest, blobs):
    dest.mkdir(parents=True, exist_ok=True)
    # The directory itself is the publication lock. Never serve signing material.
    lock = os.open(dest, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        latest = dest/'latest.json'
        if latest.exists():
            old = json.loads(json.loads(latest.read_bytes())['payload'])
            if revision <= old['revision']:
                raise ValueError('Revision must increase for this APK')
        with tempfile.TemporaryDirectory(dir=dest) as tmp:
            for name, data in [*blobs.items(), ('latest.json',manifest)]:
                if name != 'latest.json' and (dest/name).exists() and (dest/name).read_bytes() == data:
                    continue
                stage = Path(tmp)/name
                stage.write_bytes(data)
                stage.chmod(0o644)
                os.replace(stage, dest/name)
    finally:
        os.close(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--revision', type=int, required=True)
    parser.add_argument('--key', type=Path, default=ROOT/'.private/circlenote-ui-p256.pem')
    parser.add_argument('--output', type=Path, default=ROOT/'artifacts/ui')
    parser.add_argument('--skip-build', action='store_true', help='Only for a verified, prebuilt www/')
    parser.add_argument('--base-apk', type=Path, help='Offline ZIP can reuse identical built-in assets from this APK')
    parser.add_argument('--device', help='Send the signed update to this authorized ADB serial')
    args = parser.parse_args()
    if not args.skip_build:
        env = {k:v for k,v in os.environ.items() if not k.startswith('VITE_') and k != 'CIRCLENOTE_BASE_PATH'}
        subprocess.run(['npm','run','build:hermes'], cwd=ROOT, env=env, check=True)
    manifest, blobs = package(ROOT/'www', args.revision, args.key)
    dest = args.output / str(SHELL)
    publish(dest, args.revision, manifest, blobs)
    omitted = set()
    if args.base_apk:
        with zipfile.ZipFile(args.base_apk) as apk:
            for item in json.loads(json.loads(manifest)['payload'])['files']:
                key = 'assets/public/' + item['path']
                if key in apk.namelist() and hashlib.sha256(apk.read(key)).hexdigest() == item['hash']:
                    omitted.add(item['hash'] + '.bin')
    archive = args.output / f'CircleNote-ui-{SHELL}-r{args.revision}.zip'
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_STORED) as z:
        z.writestr('latest.json', manifest)
        for name, data in blobs.items():
            if name not in omitted:
                z.writestr(name, data)
    if args.device:
        adb = ['adb', '-s', args.device]
        folder = '/sdcard/Android/data/com.circlenote.standalone/files'
        meta = subprocess.check_output(adb+['shell','dumpsys','package','com.circlenote.standalone'],text=True)
        if not re.search(rf'\bversionCode={SHELL}\b',meta):
            raise ValueError(f'The selected device needs CircleNote shell {SHELL}')
        subprocess.run(adb+['shell','mkdir','-p',folder],check=True)
        subprocess.run(adb+['push',str(archive),folder+'/ui-staging.tmp'],check=True)
        subprocess.run(adb+['shell','mv',folder+'/ui-staging.tmp',folder+'/circlenote-ui.zip'],check=True)
        print('Delivered to device. Check Settings → 界面更新 for activation.')
    print('Offline update:', archive)
    print(f'Shell {SHELL}, revision {args.revision}, {len(blobs)} compressed files, {sum(map(len, blobs.values()))} bytes: {dest}')


if __name__ == '__main__':
    main()
