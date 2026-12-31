#!/usr/bin/env node
// ซิงก์ข้อมูลคลัง XBep ระหว่าง collections_merged.json กับโมดูลข้อมูลที่หน้าเว็บโหลด
// ใช้: node tools/collection_data.js extract | inject | check
//
//   extract  collections-data.js → collections_merged.json
//   inject   collections_merged.json → collections-data.js
//   check    เทียบสองฝั่ง ต่างกันให้ exit 1           (ใช้ใน CI / สคริปต์ประจำวันได้)
//
// คงรูปแบบ `const XBEP_COLLECTION = [...];` ไว้เพื่อให้สคริปต์บำรุงข้อมูลแก้ array ได้
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DATA_FILE = path.join(ROOT, "collections-data.js");
const ALIVE_FILE = path.join(ROOT, "collections-alive.js");
const DEAD_FILE = path.join(ROOT, "collections-dead.js");
const JSON_FILE = path.join(ROOT, "collections_merged.json");
const MARKER = "const XBEP_COLLECTION = ";

function readDataSide() {
  const source = fs.readFileSync(DATA_FILE, "utf8");
  const start = source.indexOf(MARKER);
  if (start < 0) throw new Error("หา '" + MARKER + "' ใน collections-data.js ไม่เจอ");
  const arrStart = source.indexOf("[", start);
  const end = source.indexOf("];", arrStart);
  if (end < 0) throw new Error("หาจุดจบของ array ใน collections-data.js ไม่เจอ");
  const arr = JSON.parse(source.slice(arrStart, end + 1));
  if (!Array.isArray(arr) || !arr.length) throw new Error("array ใน collections-data.js ว่างหรือไม่ใช่ array");
  return { source, start, end, arr };
}

function readJsonSide() {
  const arr = JSON.parse(fs.readFileSync(JSON_FILE, "utf8"));
  if (!Array.isArray(arr) || !arr.length) throw new Error("collections_merged.json ว่างหรือไม่ใช่ array");
  return arr;
}

function isAnyAlive(c) {
  return !c.dead || (!!c.mega_url && !c.mega_dead) || !!c.od_url || !!c.mf_url;
}

function atomicWriteFileSync(filePath, content) {
  const tmpPath = filePath + ".tmp." + process.pid;
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
    throw err;
  }
}

function writeSplitFiles(source, arr) {
  const checkedMatch = source.match(/^const COLL_CHECKED_AT = [^;]+;/m);
  const checkedLine = checkedMatch ? checkedMatch[0] + "\n" : "";
  const aliveArr = arr.filter(isAnyAlive);
  const deadArr = arr.filter(c => !isAnyAlive(c));
  const driveDeadCount = arr.filter(c => c.dead === true).length;
  const aliveContent =
    "// Auto-generated from collections-data.js by tools/collection_data.js (do not edit directly)\n" +
    checkedLine +
    "const COLL_TOTAL_COUNT = " + arr.length + ";\n" +
    "const COLL_DRIVE_DEAD_COUNT = " + driveDeadCount + ";\n" +
    "const COLL_DEAD_COUNT = " + deadArr.length + ";\n" +
    "const XBEP_COLLECTION = " + JSON.stringify(aliveArr) + ";\n";
  const deadContent =
    "// Auto-generated dead items (lazy-loaded when #collShowDead is enabled)\n" +
    "window.XBEP_COLLECTION_DEAD = " + JSON.stringify(deadArr) + ";\n";
  atomicWriteFileSync(ALIVE_FILE, aliveContent);
  atomicWriteFileSync(DEAD_FILE, deadContent);
  return { aliveCount: aliveArr.length, deadCount: deadArr.length };
}

function split() {
  const { source, arr } = readDataSide();
  const res = writeSplitFiles(source, arr);
  console.log("split: collections-alive.js (" + res.aliveCount + ") + collections-dead.js (" + res.deadCount + ")");
}

function extract() {
  const { source, arr } = readDataSide();
  atomicWriteFileSync(JSON_FILE, JSON.stringify(arr, null, 2) + "\n");
  const res = writeSplitFiles(source, arr);
  console.log("extract: เขียน " + arr.length + " รายการ จาก collections-data.js -> collections_merged.json + split (" + res.aliveCount + "/" + res.deadCount + ")");
}

function inject() {
  const arr = readJsonSide();
  const literal = JSON.stringify(arr);
  if (literal.includes("];")) throw new Error("ข้อมูลมี '];' ใน string — รูปแบบ marker จะพัง ห้าม inject");
  const { source, start, end, arr: live } = readDataSide();
  const next = source.slice(0, start) + MARKER + literal + ";" + source.slice(end + 2);
  if ((next.match(new RegExp(MARKER.replace(/ /g, "\\s*"), "g")) || []).length !== 1) {
    throw new Error("หลังแทนที่พบ marker ไม่ตรงหนึ่งเดียว — ยกเลิกการเขียน");
  }
  if (JSON.stringify(live) === literal) {
    console.log("inject: ข้อมูลสองฝั่งตรงกันอยู่แล้ว ไม่เขียนทับ");
    return;
  }
  atomicWriteFileSync(DATA_FILE, next);
  const res = writeSplitFiles(next, arr);
  console.log("inject: เขียน " + arr.length + " รายการ จาก collections_merged.json -> collections-data.js + split (" + res.aliveCount + "/" + res.deadCount + ")");
}

function check() {
  const allArr = readDataSide().arr;
  const jsonArr = readJsonSide();
  const a = JSON.stringify(allArr);
  const b = JSON.stringify(jsonArr);
  if (a !== b) {
    console.error("check: ข้อมูลใน collections-data.js กับ collections_merged.json ไม่ตรงกัน — รัน extract หรือ inject เพื่อซิงก์");
    process.exit(1);
  }
  if (fs.existsSync(ALIVE_FILE) && fs.existsSync(DEAD_FILE)) {
    const aliveSrc = fs.readFileSync(ALIVE_FILE, "utf8");
    const deadSrc = fs.readFileSync(DEAD_FILE, "utf8");
    const am = aliveSrc.match(/const XBEP_COLLECTION = (\[.*\]);/s);
    const dm = deadSrc.match(/window\.XBEP_COLLECTION_DEAD = (\[.*\]);/s);
    if (!am || !dm) {
      console.error("check: รูปแบบ collections-alive.js หรือ collections-dead.js ไม่ถูกต้อง");
      process.exit(1);
    }
    const expectedAlive = allArr.filter(isAnyAlive);
    const expectedDead = allArr.filter(c => !isAnyAlive(c));
    const expectedDriveDead = allArr.filter(c => c.dead === true).length;
    const actualAlive = JSON.parse(am[1]);
    const actualDead = JSON.parse(dm[1]);
    if (actualAlive.length + actualDead.length !== allArr.length ||
        JSON.stringify(actualAlive) !== JSON.stringify(expectedAlive) ||
        JSON.stringify(actualDead) !== JSON.stringify(expectedDead)) {
      console.error("check: ข้อมูลใน collections-alive.js หรือ collections-dead.js ไม่ตรงกับ collections-data.js — รัน node tools/collection_data.js split");
      process.exit(1);
    }
    const totalMatch = aliveSrc.match(/const COLL_TOTAL_COUNT = (\d+);/);
    const driveDeadMatch = aliveSrc.match(/const COLL_DRIVE_DEAD_COUNT = (\d+);/);
    const deadCountMatch = aliveSrc.match(/const COLL_DEAD_COUNT = (\d+);/);
    if (!totalMatch || Number(totalMatch[1]) !== allArr.length ||
        !driveDeadMatch || Number(driveDeadMatch[1]) !== expectedDriveDead ||
        !deadCountMatch || Number(deadCountMatch[1]) !== expectedDead.length) {
      console.error("check: ตัวนับใน collections-alive.js ไม่ตรงกับ collections-data.js — รัน node tools/collection_data.js split");
      process.exit(1);
    }
  }
  console.log("check: สองฝั่งตรงกัน (" + allArr.length + " รายการ)");
}

module.exports = { atomicWriteFileSync, isAnyAlive };
const cmd = process.argv[2];
if (require.main === module) {
  if (cmd === "extract") extract();
  else if (cmd === "inject") inject();
  else if (cmd === "split") split();
  else if (cmd === "check") check();
  else {
    console.error("ใช้: node tools/collection_data.js extract|inject|split|check");
    process.exit(1);
  }
}
