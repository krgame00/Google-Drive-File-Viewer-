#!/usr/bin/env node
// Unified pre-release health check for Google Drive File Viewer.
// Usage: node tools/health_check.js
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let errors = 0;

function ok(msg) { console.log('[PASS] ' + msg); }
function fail(msg) { errors++; console.error('[FAIL] ' + msg); }

// 1. Syntax check all root .js and .mjs files
const rootScripts = fs.readdirSync(ROOT).filter(f => f.endsWith('.js') || f.endsWith('.mjs')).sort();
for (const file of rootScripts) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
  } catch (err) {
    fail('Syntax error in ' + file + ': ' + (err.stderr ? err.stderr.toString().trim() : err.message));
  }
}
if (!errors) ok('Syntax check passed for all ' + rootScripts.length + ' root JS/MJS files');

// 2. Collection data sync check
try {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'collection_data.js'), 'check'], { encoding: 'utf8' });
  ok('Collection sync: ' + out.trim());
} catch (err) {
  fail('Collection sync mismatch: ' + (err.stderr ? err.stderr.toString().trim() : err.message));
}

// 3. index.html script integrity (exists, defer, cache-buster ?v=, IIFE isolation)
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scriptTagRe = /<script\s+([^>]+)>/g;
const iifeStart = /^(?:\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\r\n]*))*\s*\(function\s*\(/;
let localScriptCount = 0;
let m;
while ((m = scriptTagRe.exec(indexHtml)) !== null) {
  const attrs = m[1];
  const srcMatch = /\bsrc="([^"]+)"/.exec(attrs);
  if (!srcMatch) continue;
  const rawSrc = srcMatch[1];
  if (/^https?:\/\//i.test(rawSrc)) continue;
  localScriptCount++;
  const [file, query] = rawSrc.split('?');
  const fullPath = path.join(ROOT, file);
  if (!fs.existsSync(fullPath)) {
    fail('index.html references missing script: ' + file);
    continue;
  }
  if (!/\bdefer\b/.test(attrs)) {
    fail('index.html script missing defer attribute: ' + file);
  }
  if (!query || !/^v=\d{8}-r\d+$/.test(query)) {
    fail('index.html script missing valid ?v=YYYYMMDD-rN cache-buster: ' + rawSrc);
  }
  if (file !== 'collections-data.js' && file !== 'collections-alive.js') {
    const code = fs.readFileSync(fullPath, 'utf8');
    if (!iifeStart.test(code)) {
      fail('Classic-script module not wrapped in IIFE: ' + file);
    }
  }
}
if (localScriptCount < 10) fail('Expected at least 10 local scripts in index.html, found ' + localScriptCount);
else ok('index.html script tags verified (' + localScriptCount + ' local scripts: defer, ?v=, IIFE)');

if (errors > 0) {
  console.error('\nHealth check failed with ' + errors + ' error(s).');
  process.exit(1);
}
console.log('\nAll health checks passed.');
