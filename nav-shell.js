(function () {
  'use strict';

  var fontLink = document.getElementById("googleFontsPreload");
  if (fontLink && fontLink.rel === "preload") fontLink.rel = "stylesheet";

  var rail = document.getElementById("pageRail");
  if (!rail) return;
  var tabs = document.getElementById("mobileTabs");
  var sections = [];
  [["home", null], ["collections", "collectionsCard"], ["browser", "browserCard"]].forEach(function (def) {
    var btns = [];
    var railBtn = rail.querySelector('[data-rail-section="' + def[0] + '"]');
    if (railBtn) btns.push(railBtn);
    var tabBtn = tabs ? tabs.querySelector('[data-rail-section="' + def[0] + '"]') : null;
    if (tabBtn) btns.push(tabBtn);
    if (!btns.length) return;
    sections.push({ name: def[0], el: def[1] ? document.getElementById(def[1]) : null, btns: btns });
  });
  if (!sections.length) return;

  function openLibrary() {
    var toggle = document.getElementById("myLibraryToggle");
    if (toggle) toggle.click();
  }

  // ปุ่มสุ่มบนแถบบน — ยิงผ่านปุ่มสุ่มเดิมของคลัง (wiring เดิมทั้งหมดอยู่ที่ collection-viewer.js)
  var topRandom = document.getElementById("topRandomBtn");
  if (topRandom) topRandom.addEventListener("click", function () {
    var rnd = document.getElementById("collRandom");
    if (rnd && !rnd.disabled) rnd.click();
  });

  // ช่องค้นหาบนแถบบน — กระจกสองทิศของ #collSearch (source of truth เดียวคือคลัง)
  // กันลูปด้วยการเทียบค่าก่อนเขียน ไม่มี flag ที่ต้องคอยรีเซ็ต · filter เดิมของ
  // collection-viewer.js (input listener บน #collSearch) ทำงานเองทั้งหมด
  var topSearch = document.getElementById("topSearch");
  var collSearch = document.getElementById("collSearch");

  // คีย์ลัด "/" หรือ Ctrl/Cmd+K โฟกัสช่องค้นหาบนแถบบน — ไม่แทรก / เข้าระหว่างพิมพ์ในช่องอื่น
  document.addEventListener("keydown", function (ev) {
    var isCmdK = (ev.ctrlKey || ev.metaKey) && !ev.altKey && (ev.key === "k" || ev.key === "K");
    var isSlash = ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    if (!isCmdK && !isSlash) return;
    var t = ev.target;
    if (isSlash && t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    var box = document.getElementById("topSearch");
    if (box) { ev.preventDefault(); box.focus(); box.select(); }
  });

  var shell = document.getElementById("pageShell");
  var activeView = "home";
  function setActiveView(name, shouldScroll) {
    if (name !== "home" && name !== "collections" && name !== "browser") name = "home";
    activeView = name;
    if (shell) shell.setAttribute("data-active-view", name);
    sections.forEach(function (s) {
      var isOn = s.name === name;
      s.btns.forEach(function (b) {
        b.classList.toggle("on", isOn);
        if (isOn) { if (typeof b.setAttribute === "function") b.setAttribute("aria-current", "page"); }
        else { if (typeof b.removeAttribute === "function") b.removeAttribute("aria-current"); }
      });
    });
    if (name === "browser") {
      var linkErr = document.getElementById("linkError");
      if (linkErr && linkErr.classList) linkErr.classList.remove("show");
    }
    if (shouldScroll) window.scrollTo(0, 0);
  }

  function goToSection(name) {
    setActiveView(name, true);
  }

  function isGoogleDriveLink(raw) {
    try {
      var parsed = new URL(String(raw || "").trim());
      return (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        (parsed.hostname === "drive.google.com" || parsed.hostname === "docs.google.com");
    } catch (_) {
      return false;
    }
  }

  if (topSearch && collSearch) {
    var syncTopFromColl = function () {
      if (topSearch.value !== collSearch.value) topSearch.value = collSearch.value;
    };
    topSearch.addEventListener("input", function () {
      if (isGoogleDriveLink(topSearch.value)) return;
      if (collSearch.value === topSearch.value) return;
      collSearch.value = topSearch.value;
      collSearch.dispatchEvent(new Event("input", { bubbles: true }));
    });
    collSearch.addEventListener("input", syncTopFromColl);
    // ปุ่มล้าง/ล้างตัวกรองของคลังตั้ง value ตรง ๆ โดยไม่ยิง input event → รอให้ handler ของ collection-viewer ทำงานก่อนแล้วค่อยซิงก์กระจกตาม
    var syncTopFromCollDeferred = function () {
      if (typeof queueMicrotask === "function") queueMicrotask(syncTopFromColl);
      else setTimeout(syncTopFromColl, 0);
    };
    var collClear = document.getElementById("collSearchClear");
    if (collClear) collClear.addEventListener("click", syncTopFromCollDeferred);
    var collExpandAll = document.getElementById("collExpandAll");
    if (collExpandAll) collExpandAll.addEventListener("click", syncTopFromCollDeferred);
  }

  if (topSearch) {
    topSearch.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      var rawVal = (topSearch.value || "").trim();
      // Unified Command Bar (Linear Studio): ถ้าวางลิงก์ Google Drive ในช่องบน ให้ส่งต่อไปเปิดในสำรวจไดรฟ์ทันที
      if (isGoogleDriveLink(rawVal)) {
        var driveInput = document.getElementById("driveLink");
        var openBtn = document.getElementById("openBtn");
        if (driveInput) {
          driveInput.value = rawVal;
          topSearch.value = "";
          if (collSearch && collSearch.value && (collSearch.value === rawVal || rawVal.indexOf(collSearch.value.trim()) === 0)) {
            collSearch.value = "";
            collSearch.dispatchEvent(new Event("input", { bubbles: true }));
          }
          setActiveView("browser", true);
          if (openBtn) openBtn.click();
          return;
        }
      }
      // Instant scroll only (บั๊ก 1569bbf): smooth scrollIntoView เงียบหายบน IAB
      setActiveView("collections", true);
      var card = document.getElementById("collectionsCard");
      if (card) card.scrollIntoView({ block: "start" });
    });
  }

  window.GDVSetActiveView = setActiveView;
  function syncViewFromHash() {
    if (location.hash && location.hash.indexOf("#/f/") === 0) {
      setActiveView("browser", true);
    } else if (activeView === "browser") {
      setActiveView("collections", true);
    }
  }
  window.addEventListener("hashchange", syncViewFromHash);
  window.addEventListener("popstate", syncViewFromHash);
  if (location.hash && location.hash.indexOf("#/f/") === 0) {
    setActiveView("browser", false);
  } else {
    setActiveView("home", false);
  }

  var mbHomeBtn = document.getElementById("mbHome");
  if (mbHomeBtn) mbHomeBtn.addEventListener("click", function () { setActiveView("collections", true); });

  rail.addEventListener("click", function (ev) {
    if (ev.target && ev.target.closest && ev.target.closest(".rail-logo")) {
      goToSection("home");
      return;
    }
    var btn = ev.target && ev.target.closest ? ev.target.closest(".rail-btn") : null;
    if (!btn) return;
    if (btn.id === "railLibraryBtn") { openLibrary(); return; }
    var name = btn.getAttribute("data-rail-section");
    if (!name) return;
    goToSection(name);
  });

  var emptyBtn = document.getElementById("emptyStateActionBtn");
  if (emptyBtn) {
    emptyBtn.addEventListener("click", function () {
      var input = document.getElementById("driveLink");
      if (input) {
        var scrollBehavior = (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth";
        input.scrollIntoView({ behavior: scrollBehavior, block: "center" });
        input.focus();
      }
    });
  }

  if (tabs) {
    tabs.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest(".mt-btn") : null;
      if (!btn) return;
      if (btn.id === "tabsLibraryBtn") { openLibrary(); return; }
      if (btn.id === "tabsSearchBtn") {
        setActiveView("collections", false);
        var card = document.getElementById("collectionsCard");
        var input = document.getElementById("collSearch");
        if (card) card.scrollIntoView({ block: "start" });
        if (input) input.focus({ preventScroll: true });
        return;
      }
      var name = btn.getAttribute("data-rail-section");
      if (!name) return;
      goToSection(name);
    });
  }
})();
