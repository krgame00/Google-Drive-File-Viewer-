#!/usr/bin/env node
// Zero-dependency local static HTTP server used by start.bat when Python is unavailable.
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.txt', '.md']);

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
});

const BLOCKED_TOP_DIRS = new Set([
  'gemini-chatbot',
  'scripts',
  'reports',
  'driveviewer-portable',
]);

function resolveSafePath(rootDir, rawUrl) {
  const base = path.resolve(rootDir);
  const urlPart = String(rawUrl || '/').split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(urlPart);
  } catch (_) {
    return null;
  }
  const rel = decoded === '/' ? '/index.html' : decoded;
  if (!rel.startsWith('/') || rel.includes('\0') || rel.includes('\\')) return { forbidden: true };
  const resolved = path.resolve(base, '.' + rel);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    return { forbidden: true };
  }
  const relFromBase = path.relative(base, resolved);
  if (!relFromBase || relFromBase.startsWith('..') || path.isAbsolute(relFromBase)) {
    return { forbidden: true };
  }
  const segments = relFromBase.split(/[\\/]+/).filter(Boolean);
  if (!segments.length) return { forbidden: true };
  if (segments.some(seg => seg.startsWith('.'))) {
    return { forbidden: true };
  }
  if (BLOCKED_TOP_DIRS.has(segments[0].toLowerCase())) {
    return { forbidden: true };
  }
  if (path.basename(resolved).toLowerCase().endsWith('.bak')) {
    return { forbidden: true };
  }
  return { filePath: resolved };
}

function createDevServer(rootDir) {
  return http.createServer((req, res) => {
    const result = resolveSafePath(rootDir, req.url);
    if (!result) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end('Bad Request');
      return;
    }
    if (result.forbidden) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end('Forbidden');
      return;
    }
    let stat;
    try {
      stat = fs.statSync(result.filePath);
    } catch (_) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end('Not Found');
      return;
    }
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(result.filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const useGzip = req.method === 'GET' && COMPRESSIBLE_EXTS.has(ext) && /\bgzip\b/i.test(acceptEncoding);
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (useGzip) {
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(result.filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Error');
    });
    if (useGzip) {
      stream.pipe(zlib.createGzip({ level: 6 })).pipe(res);
    } else {
      stream.pipe(res);
    }
  });
}

function attachGracefulShutdown(server, proc = process, exit = code => proc.exit(code)) {
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const force = setTimeout(() => exit(0), 3000);
    if (typeof force.unref === 'function') force.unref();
    server.close(() => {
      clearTimeout(force);
      exit(0);
    });
  };
  proc.on('SIGINT', shutdown);
  proc.on('SIGTERM', shutdown);
  return shutdown;
}

if (require.main === module) {
  const port = Number(process.argv[2]) || 8000;
  const rootDir = path.resolve(__dirname, '..');
  const server = createDevServer(rootDir);
  attachGracefulShutdown(server);
  server.listen(port, '127.0.0.1', () => {
    console.log('Server running at http://127.0.0.1:' + port);
  });
}

module.exports = { MIME_TYPES, resolveSafePath, createDevServer, attachGracefulShutdown };
