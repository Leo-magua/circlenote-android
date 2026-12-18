"""Loopback origin behind Tailscale Serve. Only Android UI assets are routable."""
import argparse
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Updates(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(True)

    def do_HEAD(self):
        self.respond(False)

    def respond(self, body):
        # Serve may strip the mount point when proxying a subpath.
        match = re.fullmatch(r'/(?:circlenote/)?([1-9][0-9]{0,9})/(latest\.json|[a-f0-9]{64}\.bin)', self.path)
        if not match:
            return self.send_error(404)
        shell, name = match.groups()
        directory = self.server.root / shell
        target = directory / name
        manifest = name == 'latest.json'
        limit = 128 * 1024 if manifest else 6 * 1024 * 1024 + 65536
        try:
            if directory.is_symlink() or target.is_symlink() or not target.is_file():
                return self.send_error(404)
            with target.open('rb') as stream:
                data = stream.read(limit + 1)
        except OSError:
            return self.send_error(404)
        if not 0 < len(data) <= limit:
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type', 'application/json' if manifest else 'application/octet-stream')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store' if manifest else 'private, max-age=31536000, immutable')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if body:
            self.wfile.write(data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--port', type=int, default=38762)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), Updates) as server:
        server.root = args.root.resolve(strict=True)
        server.serve_forever()
