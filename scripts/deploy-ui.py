"""Publish a signed build to private GitHub or the local update mirror."""
import argparse
import base64
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'android/app'
DEFAULT_ROOT = ROOT / 'artifacts' / 'mirror'


def verify(raw, shell, read):
    envelope = json.loads(raw)
    payload = envelope['payload'].encode()
    with tempfile.TemporaryDirectory() as tmp:
        key, sig = Path(tmp) / 'public.pem', Path(tmp) / 'signature'
        encoded = (APP / 'src/main/res/raw/ui_release_key.txt').read_text().strip()
        key.write_text('-----BEGIN PUBLIC KEY-----\n' + encoded + '\n-----END PUBLIC KEY-----\n')
        sig.write_bytes(base64.b64decode(envelope['signature'], validate=True))
        subprocess.run(['openssl', 'dgst', '-sha256', '-verify', str(key), '-signature', str(sig)],
                       input=payload, check=True)
    meta = json.loads(payload)
    if meta['channel'] != 'com.circlenote.standalone/ui-v1' or meta['shell'] != shell or meta['revision'] <= 0:
        raise ValueError('Unexpected release channel or version')
    blobs = {}
    for item in meta['files']:
        digest = item['hash']
        if not re.fullmatch('[0-9a-f]{64}', digest):
            raise ValueError('Invalid file hash')
        name = digest + '.bin'
        blobs[name] = read(name)
        data = gzip.decompress(blobs[name])
        if len(data) != item['bytes'] or hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Invalid release asset ' + name)
    return meta['revision'], blobs


REPO = os.environ.get('CIRCLENOTE_UI_REPO', '')
BRANCH = 'ui-updates'


def github(shell, raw, source, check_only):
    """A single fast-forward commit exposes the manifest and its immutable blobs together."""
    if not re.fullmatch(r'[A-Za-z0-9-]{1,39}/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}', REPO):
        raise ValueError('Set CIRCLENOTE_UI_REPO to your private owner/repository')
    def api(route):
        return subprocess.check_output(['gh', 'api', '--hostname', 'github.com',
            '-H', 'Accept: application/vnd.github.raw', 'repos/' + REPO + route])
    if json.loads(api(''))['private'] is not True:
        raise ValueError('Refusing to publish internal UI assets to a public repository')
    revision, blobs = verify(raw, shell, lambda name: (source / name).read_bytes())
    if not check_only:
        with tempfile.TemporaryDirectory() as tmp:
            def git(*args, data=None):
                return subprocess.check_output(['git', *args], input=data, cwd=tmp).decode().strip()
            git('init', '-q', '-b', BRANCH)
            git('remote', 'add', 'origin', 'https://github.com/' + REPO + '.git')
            parent = []
            if git('ls-remote', 'origin', 'refs/heads/' + BRANCH):
                git('fetch', '--quiet', '--depth=1', 'origin', 'refs/heads/' + BRANCH)
                parent = ['-p', git('rev-parse', 'FETCH_HEAD')]
                git('read-tree', 'FETCH_HEAD')
                manifest = f'{shell}/latest.json'
                if git('ls-tree', 'FETCH_HEAD', '--', manifest):
                    old = git('show', 'FETCH_HEAD:' + manifest)
                    if old.encode() != raw and json.loads(json.loads(old)['payload'])['revision'] >= revision:
                        raise ValueError('New revision must be greater than the remote one')
            for name, data in [*blobs.items(), ('latest.json', raw)]:
                oid = git('hash-object', '-w', '--stdin', data=data)
                git('update-index', '--add', '--cacheinfo', '100644', oid, f'{shell}/{name}')
            tree = git('write-tree')
            if not parent or tree != git('rev-parse', 'FETCH_HEAD^{tree}'):
                author = []
                for field in ('user.name', 'user.email'):
                    value = subprocess.check_output(['git','config',field],cwd=ROOT,text=True).strip()
                    author += ['-c', field + '=' + value]
                commit = git(*author, 'commit-tree', tree, *parent, '-m', f'Android {shell} UI revision {revision}')
                git('push', 'origin', commit + ':refs/heads/' + BRANCH)
                if git('ls-remote', 'origin', 'refs/heads/' + BRANCH).split()[0] != commit:
                    raise ValueError('Branch changed during verification')
                print('GitHub update commit:', commit)
    def read(name):
        return api(f'/contents/{shell}/{name}?ref={BRANCH}')
    if read('latest.json') != raw:
        raise ValueError('GitHub manifest does not match this build')
    verify(raw, shell, read)
    print(f'GitHub: shell {shell}, revision {revision}, {len(blobs)} verified assets')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--shell', type=int, required=True)
    parser.add_argument('--output', type=Path, default=DEFAULT_ROOT)
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--github', action='store_true', help='Publish and verify the private GitHub branch')
    action.add_argument('--verify-github', action='store_true', help='Verify GitHub without writing')
    action.add_argument('--verify-url', help='Check the deployed release without writing anything')
    args = parser.parse_args()
    source = ROOT / 'artifacts/ui' / str(args.shell)
    raw = (source / 'latest.json').read_bytes()
    if args.github or args.verify_github:
        return github(args.shell, raw, source, args.verify_github)
    if args.verify_url:
        # Keep tailnet-only requests on the local network stack.
        client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        def read(name):
            url = f"{args.verify_url.rstrip('/')}/{args.shell}/{name}"
            req = urllib.request.Request(url, headers={'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity'})
            with client.open(req, timeout=15) as response:
                if response.status != 200 or response.url != url:
                    raise ValueError('Update requires a direct 200 response')
                return response.read(7 * 1024 * 1024)
        if read('latest.json') != raw:
            raise ValueError('Remote manifest does not match this build')
        revision, blobs = verify(raw, args.shell, read)
    else:
        revision, blobs = verify(raw, args.shell, lambda name: (source / name).read_bytes())
        dest = args.output / str(args.shell)
        dest.mkdir(parents=True, exist_ok=True)
        latest = dest / 'latest.json'
        if latest.exists() and latest.read_bytes() != raw:
            previous = json.loads(json.loads(latest.read_bytes())['payload'])
            if previous['revision'] >= revision:
                raise ValueError('Refusing to replace the same or a newer revision')
        with tempfile.TemporaryDirectory(dir=dest) as tmp:
            for name, data in [*blobs.items(), ('latest.json', raw)]:
                stage = Path(tmp) / name
                stage.write_bytes(data)
                os.replace(stage, dest / name)
    print(f"Shell {args.shell}, revision {revision}, {len(blobs)} verified assets")


if __name__ == '__main__':
    main()
