// monthGroupsOf — จัดกลุ่มคลังเป็นแถวม้วนรายเดือนบนหน้าหลัก (redesign A · round A)
// Slice the pure helper out of collection-viewer.js and run it in a vm,
// same convention as tests/collection-search.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const viewerJs = fs.readFileSync(path.join(__dirname, '..', 'collection-viewer.js'), 'utf8');

function loadMonthGroupsOf() {
  const start = viewerJs.indexOf('function monthGroupsOf(');
  assert(start >= 0, 'monthGroupsOf exists in collection-viewer.js');
  const end = viewerJs.indexOf('\n  }', start);
  assert(end > start, 'monthGroupsOf has its closing brace');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(viewerJs.slice(start, end + 4), ctx);
  return ctx.monthGroupsOf;
}

test('groups items by m.yy parsed from d.m.yy dates', () => {
  const monthGroupsOf = loadMonthGroupsOf();
  const groups = monthGroupsOf([
    { date: '1.5.69', dead: false },
    { date: '2.5.69', dead: true },
    { date: '1.6.69', dead: false },
  ]);
  assert.deepEqual(Array.from(groups.map(g => g.month)), ['6.69', '5.69'], 'one group per m.yy month');
  const may = groups.find(g => g.month === '5.69');
  assert.equal(may.count, 2, 'count covers every item of the month');
  assert.equal(may.items.length, 2, 'items holds the grouped records');
});

test('orders groups newest first, year before month', () => {
  const monthGroupsOf = loadMonthGroupsOf();
  const groups = monthGroupsOf([
    { date: '1.5.69', dead: false },
    { date: '1.1.70', dead: false },
    { date: '12.12.69', dead: false },
  ]);
  assert.deepEqual(Array.from(groups.map(g => g.month)), ['1.70', '12.69', '5.69']);
});

test('alive counts only items that are not dead', () => {
  const monthGroupsOf = loadMonthGroupsOf();
  const groups = monthGroupsOf([
    { date: '1.5.69', dead: false },
    { date: '2.5.69', dead: true },
    { date: '3.5.69', dead: true },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 3, 'count is the whole month');
  assert.equal(groups[0].alive, 1, 'alive counts !dead items only');
});

test('label names the month in Thai abbreviations', () => {
  const monthGroupsOf = loadMonthGroupsOf();
  const groups = monthGroupsOf([{ date: '9.9.69', dead: false }, { date: '1.1.70', dead: false }]);
  assert.equal(groups.find(g => g.month === '9.69').label, 'ก.ย. 69');
  assert.equal(groups.find(g => g.month === '1.70').label, 'ม.ค. 70');
});

test('items without a parseable date join no group', () => {
  const monthGroupsOf = loadMonthGroupsOf();
  const groups = monthGroupsOf([
    { date: '1.5.69', dead: false },
    { date: '', dead: false },
    { date: 'ไม่ระบุ', dead: false },
    { dead: false },
  ]);
  assert.equal(groups.length, 1, 'only the dated item forms a group');
  assert.equal(groups[0].count, 1);
});

test('the helper is exposed on the GDVCollectionApi bridge from inside the IIFE', () => {
  assert.match(viewerJs, /appApi\.monthGroupsOf\s*=\s*monthGroupsOf\s*;/, 'export assignment exists in collection-viewer.js');
});

test('renderMonthShelves hides dead-only months, shows only Drive-alive cards, and switches view on see-all', () => {
  const mgStart = viewerJs.indexOf('function monthGroupsOf(');
  const mgEnd = viewerJs.indexOf('\n  }', mgStart);
  const rmsStart = viewerJs.indexOf('function renderMonthShelves(');
  const rmsEnd = viewerJs.indexOf('\n  }', rmsStart);
  assert(mgStart >= 0 && mgEnd > mgStart, 'monthGroupsOf slice found');
  assert(rmsStart >= 0 && rmsEnd > rmsStart, 'renderMonthShelves slice found');

  const events = [];
  const seeAllBtn = {
    handler: null,
    addEventListener(type, fn) { if (type === 'click') this.handler = fn; },
  };
  const mount = {
    hidden: false,
    innerHTML: '',
    querySelectorAll(sel) { return sel === '[data-shelf-all]' ? [seeAllBtn] : []; },
  };
  const collectionsCard = {
    scrollIntoView(opts) { events.push('scroll:' + (opts && opts.block)); },
  };
  const ctx = {
    XBEP_COLLECTION: [
      { id: 'd1', date: '9.9.69', title: 'Dead Sep', dead: true, kind: 'folder', url: 'https://drive.google.com/drive/folders/d1' },
      { id: 'a1', date: '1.8.69', title: 'Alive Aug', dead: false, kind: 'folder', url: 'https://drive.google.com/drive/folders/a1' },
      { id: 'd2', date: '2.8.69', title: 'Dead Aug', dead: true, kind: 'folder', url: 'https://drive.google.com/drive/folders/d2' },
    ],
    localStorage: { getItem: () => null },
    recoEsc: (s) => String(s == null ? '' : s),
    appApi: {
      extractId: (u) => (String(u).split('/').pop() || null),
      genericIconSvg: () => '<svg></svg>',
      observeFolderCovers() {},
    },
    openCollectionItem() {},
    window: {
      GDVSetActiveView(view, scroll) { events.push('view:' + view + ':' + scroll); },
    },
    document: {
      getElementById(id) {
        if (id === 'homeShelves') return mount;
        if (id === 'collectionsCard') return collectionsCard;
        return null;
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(viewerJs.slice(mgStart, mgEnd + 4) + '\n' + viewerJs.slice(rmsStart, rmsEnd + 4), ctx);

  ctx.renderMonthShelves();
  assert.equal(mount.hidden, false);
  assert.equal(mount.innerHTML.includes('ส.ค. 69'), true, 'mixed month with alive item is rendered');
  assert.equal(mount.innerHTML.includes('Alive Aug'), true, 'alive card is rendered');
  assert.equal(mount.innerHTML.includes('ก.ย. 69'), false, 'dead-only month is hidden');
  assert.equal(mount.innerHTML.includes('Dead Aug'), false, 'dead card in mixed month is excluded');
  assert.equal(mount.innerHTML.includes('is-dead'), false, 'no dead styling appears on home shelves');
  assert.equal(mount.innerHTML.includes('เสีย'), false, 'no dead status label appears on home shelves');

  assert.equal(typeof seeAllBtn.handler, 'function', 'see-all button binds click listener');
  seeAllBtn.handler();
  assert.deepEqual(events, ['view:collections:true', 'scroll:start'], 'see-all switches to collections before scrolling');

  ctx.XBEP_COLLECTION = [
    { id: 'd3', date: '1.7.69', title: 'Only Dead', dead: true, kind: 'folder', url: '' },
  ];
  ctx.renderMonthShelves();
  assert.equal(mount.hidden, true, 'dead-only collection hides home shelves mount');
  assert.equal(mount.innerHTML, '', 'dead-only collection clears home shelves innerHTML');
});
