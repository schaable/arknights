const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const repository = path.resolve(__dirname, '../../..');
const root = path.resolve(process.env.VN_ARTIFACT || repository);
const basePath = process.env.VN_BASE_PATH ?? '/arknights/';
if (!/^\/(?:[\w-]+\/)*$/.test(basePath)) throw new Error('VN_BASE_PATH must be / or a directory such as /arknights/');
const offline = process.env.VN_OFFLINE === '1';
const mime = { '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json',
  '.txt': 'text/plain', '.png': 'image/png', '.ico': 'image/x-icon' };

// Mount only the selected tree. A missing asset or wrong base must produce a
// real 404, even if the source checkout contains a file with that path.
function createServer(mounts = [basePath]) {
  return http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const mount = mounts.find((prefix) => pathname.startsWith(prefix));
      if (!mount) return response.writeHead(404).end();
      const name = pathname.slice(mount.length) + (pathname.endsWith('/') ? 'index.html' : '');
      const file = path.resolve(root, name);
      if (!file.startsWith(root + path.sep)) return response.writeHead(403).end();
      response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
      response.end(await fs.readFile(file));
    } catch { response.writeHead(404).end(); }
  });
}

function launch() {
  const { chromium } = require(process.env.VN_PLAYWRIGHT_MODULE || 'playwright');
  const args = ['--no-sandbox'];
  if (offline) args.push('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
  return chromium.launch({ executablePath: process.env.VN_BROWSER_PATH || undefined, args });
}

async function stubMedia(context) {
  if (!offline) return;
  await context.route(/^https:\/\//, (route) => route.request().resourceType() === 'image'
    ? route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"/>' })
    : route.abort());
}

module.exports = { root, repository, basePath, createServer, launch, offline, stubMedia };
