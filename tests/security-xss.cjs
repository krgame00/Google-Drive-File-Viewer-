const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createVideoLibrary } = require('../video-library.js');

function makeMockEl(tag) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    className: '',
    type: '',
    title: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    children: [],
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; }
  };
}

test('video-library sanitizes malicious thumbnail URLs, file IDs, and avoids double-escaped tooltips', () => {
  const els = {
    cwHero: makeMockEl('div'),
    cwShelf: makeMockEl('div'),
    continueSection: makeMockEl('section')
  };
  const doc = {
    getElementById(id) { return els[id] || null; },
    createElement(tag) { return makeMockEl(tag); }
  };
  const badId = "abc123');alert(1);//";
  const badName = 'A & B "Clip" <img src=x onerror=alert(1)>';
  const app = {
    document: doc,
    window: {},
    mediaThumbs: {
      [badId]: 'javascript:alert(1)" onerror="alert(2)',
      'valid_id-2': 'https://lh3.googleusercontent.com/thumb.jpg?a=1&b=2'
    },
    lsGet: () => null,
    lsSet: () => {},
    lsRemove: () => {}
  };

  const lib = createVideoLibrary(app, { getOpenVideo: () => () => {} });
  const items = [
    { id: badId, name: badName, position: 30, duration: 120, updatedAt: Date.now() },
    { id: 'valid_id-2', name: 'Tom & Jerry', position: 45, duration: 120, updatedAt: Date.now() - 1000 }
  ];

  lib.renderCwHero(items);
  const heroThumb = els.cwHero.children[0];
  const heroInfo = els.cwHero.children[1];
  const heroTitle = heroInfo.children[1];

  assert.ok(!heroThumb.innerHTML.includes('javascript:'), 'hero thumb must strip javascript: URLs');
  assert.ok(!heroThumb.innerHTML.includes("alert(1)"), 'hero onerror must strip injection from file id');
  assert.ok(heroThumb.innerHTML.includes("window.tryLoadDriveThumbnail('abc123alert1',this)"), 'hero onerror keeps only safe Drive ID characters');
  assert.equal(heroTitle.title, badName, 'hero DOM .title property must not be double-escaped');

  lib.renderCwShelf(items);
  const shelfRow = els.cwShelf.children[1];
  const card0 = shelfRow.children[0];
  const card1 = shelfRow.children[1];

  assert.ok(!card0.innerHTML.includes('javascript:'), 'shelf card must strip javascript: URLs');
  assert.ok(!card0.innerHTML.includes('<img src=x'), 'shelf card must escape HTML in video name');
  assert.equal(card1.title, 'Tom & Jerry', 'shelf DOM .title property must not be double-escaped');
  assert.ok(card1.innerHTML.includes('https://lh3.googleusercontent.com/thumb.jpg?a=1&amp;b=2'), 'shelf preserves valid https thumb URL with attribute escaping');
});
