// tests/helpers/source-functions.cjs
//
// A few legacy classic-script functions still depend on globals declared by
// the browser shell. Tests may isolate one such function in node:vm, but must
// pass the owning file's source explicitly. This helper never concatenates
// modules or loads index.html implicitly.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SOURCE_FILES = [
  'drive-explorer.js',
  'video-runners.js',
  'video-codec.js',
  'video-seek-preview.js',
  'video-trace.js',
  'video-library.js',
  'video-preview-layout.js',
  'video-player.js',
  'collection-viewer.js',
  'collections-data.js',
  'media-lightbox.js',
  'nav-shell.js',
  'app-state.js',
  'personal-sync.js',
  'library-drawer.js',
  'app-core.js',
  'index.html',
  'styles.css',
];

function readSource(name) {
  if (!SOURCE_FILES.includes(name)) {
    throw new Error('Unknown app source file: ' + name);
  }
  const fullPath = path.join(ROOT, name);
  if (!fs.existsSync(fullPath)) {
    throw new Error('App source file not found: ' + name);
  }
  return fs.readFileSync(fullPath, 'utf8');
}

function findFunctionDeclaration(name, source) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(?:^|\\r?\\n)([ \\t]*)(?:async[ \\t]+)?function[ \\t]+' + escaped + '[ \\t]*\\(');
  const match = re.exec(source);
  if (!match) return null;
  const lineStart = match[0].startsWith('\r\n') ? match.index + 2 : (match[0].startsWith('\n') ? match.index + 1 : match.index);
  return { start: lineStart, indent: match[1] };
}

/**
 * Extract a single function from the explicitly provided owning module.
 * Resilient to indentation level (matches the opening declaration's indent).
 */
function sliceFunction(name, source) {
  if (typeof source !== 'string') {
    throw new TypeError('sliceFunction requires the source text of one owning file');
  }
  const decl = findFunctionDeclaration(name, source);
  if (!decl) {
    throw new Error('function ' + name + ' not found in the provided source file');
  }
  const closeRe = new RegExp('\\r?\\n' + decl.indent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\}', 'g');
  closeRe.lastIndex = decl.start;
  const closeMatch = closeRe.exec(source);
  if (!closeMatch) {
    throw new Error('function ' + name + ' has no closing brace in the provided source file');
  }
  return source.slice(decl.start, closeMatch.index + closeMatch[0].length);
}

function fileDeclaring(name) {
  for (const file of SOURCE_FILES) {
    const source = readSource(file);
    if (findFunctionDeclaration(name, source)) return file;
  }
  return null;
}

module.exports = {
  ROOT,
  SOURCE_FILES,
  readSource,
  sliceFunction,
  fileDeclaring,
};
