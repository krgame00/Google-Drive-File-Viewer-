// collection-viewer.js — Collection Viewer IIFE
// Depends on: collections-data.js (COLL_CHECKED_AT, XBEP_COLLECTION)
// Depends on: window.GDVCollectionApi (the explicit boundary to the main app)
(function(){
  'use strict';

  const appApi = window.GDVCollectionApi;
  if (!appApi) throw new Error("Collection viewer requires GDVCollectionApi");

  const grid = document.getElementById("collGrid");

  const chipsWrap = document.getElementById("collChips");

  const qualWrap = document.getElementById("collQualityChips");

  const contentWrap = document.getElementById("collContentChips");

  const searchEl = document.getElementById("collSearch");

  const clearBtn = document.getElementById("collSearchClear");

  const toggleBtn = document.getElementById("collToggle");

  const emptyEl = document.getElementById("collEmpty");

  const countEl = document.getElementById("collCount");

  if(!grid) return;
  if(typeof XBEP_COLLECTION === "undefined"){
    var dataScript = document.createElement("script");
    dataScript.src = "collections-data.js";
    dataScript.onload = function(){
      var viewerScript = document.createElement("script");
      viewerScript.src = "collection-viewer.js";
      document.body.appendChild(viewerScript);
    };
    document.body.appendChild(dataScript);
    return;
  }

  // group dates for chips

  // sort dates newest first by d.m.yy

  function dateKey(d){
    var m=(d||"").match(/(\d{1,2})\.(\d{1,2})\.(\d{2})/);
    if(!m) return 0;
    var day=parseInt(m[1],10), mon=parseInt(m[2],10), yy=parseInt(m[3],10);
    if(mon<1||mon>12||day<1||day>31) return 0;
    var beYear = yy < 40 ? 2600 + yy : 2500 + yy;
    var ceYear = beYear - 543;
    var dt = new Date(Date.UTC(ceYear, mon - 1, day));
    if(dt.getUTCFullYear()!==ceYear||dt.getUTCMonth()!==mon-1||dt.getUTCDate()!==day) return 0;
    return beYear*10000+mon*100+day;
  }

  const allChip = {label:"ทั้งหมด", value:"all"};
  let dates = [];
  let chipList = [allChip];
  function buildChips(){
    dates = Array.from(new Set(XBEP_COLLECTION.map(function(c){return c.date||"ไม่ระบุ"}))).filter(Boolean);
    dates.sort(function(a,b){ return dateKey(b)-dateKey(a); });
    chipList = [allChip].concat(dates.map(function(d){ return {label:d, value:d}; }));
  }
  buildChips();

  let activeDate = localStorage.getItem("gdv_coll_date") || "all";

  if(chipList.findIndex(function(c){return c.value===activeDate})<0) activeDate="all";

  // ===== Quality chips — หมวดคุณภาพ/ความยาวที่ tools/tag_categories.py เขียนไว้ =====
  // มาจากข้อมูลจริงของ Drive (reports/media_meta.json) ฉะนั้นรายการที่ยังไม่ถูกสแกน
  // จะไม่มี category เหล่านี้ และจะไม่โผล่ในตัวกรองคุณภาพ
  const QUALITY_CHIPS = [
    {value:"all", label:"ทุกคุณภาพ"},
    {value:"uh4k", label:"4K/UHD"},
    {value:"hd1080", label:"1080p"},
    {value:"vertical", label:"แนวตั้ง 9:16"},
    {value:"long60m", label:"ยาว 60 นาที+"},
    {value:"short5m", label:"คลิปสั้น ≤5 นาที"}
  ];

  let activeQuality = localStorage.getItem("gdv_coll_quality") || "all";

  if(QUALITY_CHIPS.findIndex(function(c){return c.value===activeQuality})<0) activeQuality="all";

  const CONTENT_CHIPS = [
    {value:"all", label:"ทุกประเภท"},
    {value:"animation", label:"แอนิเมชัน"},
    {value:"cosplay", label:"คอสเพลย์"},
    {value:"asmr", label:"ASMR"},
    {value:"liveaction", label:"ไลฟ์แอ็กชัน"},
    {value:"3d", label:"3D"},
    {value:"vtuber", label:"VTuber"},
    {value:"game", label:"เกม"}
  ];

  let activeContent = localStorage.getItem("gdv_coll_content") || "all";

  if(CONTENT_CHIPS.findIndex(function(c){return c.value===activeContent})<0) activeContent="all";

  let q = "";
  let sortMode = localStorage.getItem("gdv_coll_sort") || "newest";
  if(!["newest","oldest","name","quality","size-desc","size-asc"].includes(sortMode)) sortMode="newest";
  const sortEl=document.getElementById("collSort");
  sortEl.value=sortMode;
  sortEl.addEventListener("change",function(){sortMode=sortEl.value;localStorage.setItem("gdv_coll_sort",sortMode);collPage=1;localStorage.setItem("gdv_coll_page","1");render();});
  let showDead = localStorage.getItem("gdv_coll_showDead")==="1";
  let showNoDate = localStorage.getItem("gdv_coll_showNoDate")!=="0"; // default show
  let showSoloSquirt = localStorage.getItem("gdv_coll_solo_squirt")==="1";
  // ===== Tag: น้ำพุ่ง (squirting) — local + Drive appData sync, last-write-wins =====
  var TAG_LS = "gdv_tags_v1", TAG_FILE_LS = "gdv_tags_fileid", TAG_NAME = "gdv-tags.json";
  function tagLoad(){ try { return JSON.parse(localStorage.getItem(TAG_LS)||"{}")||{}; } catch(_){ return {}; } }
  function tagSave(){ try { localStorage.setItem(TAG_LS, JSON.stringify(tagOverrides)); } catch(_){} }
  var tagOverrides = tagLoad();
  function effSq(c){ var o=tagOverrides[c.id]||(c.prev_id&&tagOverrides[c.prev_id]); if(o) return !!o.s; return !!c.squirting; }
  var tagPushTimer=null, tagFileId=localStorage.getItem(TAG_FILE_LS)||null, tagLastToken=null, tagBusy=false;
  function clearTagFileId(){ tagFileId=null; try{ if(localStorage && typeof localStorage.removeItem==="function") localStorage.removeItem(TAG_FILE_LS); }catch(_){} }
  function tagStatus(t){ var el=document.getElementById("collTagSyncStatus"); if(el) el.textContent=t; }
  function tagMerge(remote){
    var changed=false;
    Object.keys(remote||{}).forEach(function(id){
      var r=remote[id], l=tagOverrides[id];
      if(!l || (r.t||0)>(l.t||0)){ tagOverrides[id]=r; changed=true; }
    });
    if(changed){ tagSave(); render(); }
    return changed;
  }
  var tagPushInFlight=null;
  function tagFetch(url, opts){
    var init=opts||{};
    if(!init.signal && typeof AbortSignal!=="undefined" && typeof AbortSignal.timeout==="function"){
      init=Object.assign({}, init, {signal:AbortSignal.timeout(15000)});
    }
    return fetch(url, init);
  }
  async function tagApiList(token){
    var r=await tagFetch("https://www.googleapis.com/drive/v3/files?q="+encodeURIComponent("'appDataFolder' in parents and name='"+TAG_NAME+"' and trashed=false")+"&spaces=appDataFolder&fields=files(id,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=10",{headers:{Authorization:"Bearer "+token}});
    if(!r.ok) throw new Error("list "+r.status);
    return r.json();
  }
  async function tagPull(){
    if(tagBusy) return;
    try{
      if(!appApi.accessToken) return;
      tagBusy=true; tagStatus("กำลังซิงก์…");
      var token=appApi.accessToken, j=await tagApiList(token);
      if(j.files&&j.files.length){
        tagFileId=j.files[0].id; localStorage.setItem(TAG_FILE_LS,tagFileId);
        var d=await tagFetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(tagFileId)+"?alt=media",{headers:{Authorization:"Bearer "+token}});
        if(d.status===404){ clearTagFileId(); tagStatus("ยังไม่มีแท็กบน Drive"); }
        else if(d.ok){ var body=await d.json(); var ch=tagMerge(body.tags); tagStatus("ซิงก์แล้ว"+(ch?" (มีอัปเดต)":"")); tagPushMerged(token); }
        else tagStatus("ดึงไม่สำเร็จ (HTTP "+d.status+")");
      } else { clearTagFileId(); tagStatus("ยังไม่มีแท็กบน Drive"); }
    }catch(_){ tagStatus("ซิงก์ไม่สำเร็จ"); } finally { tagBusy=false; }
  }
  async function tagCreateFile(token){
    var c=await tagFetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({name:TAG_NAME,parents:["appDataFolder"],mimeType:"application/json"})});
    if(!c.ok) return null;
    var id=(await c.json()).id;
    tagFileId=id; localStorage.setItem(TAG_FILE_LS,tagFileId);
    return id;
  }
  async function tagPushMerged(token){
    var run=async function(){
      try{
        if(!tagFileId){
          try{
            var listed=await tagApiList(token);
            if(listed && listed.files && listed.files.length){
              tagFileId=listed.files[0].id; localStorage.setItem(TAG_FILE_LS,tagFileId);
            }
          }catch(_){}
        }
        if(!tagFileId){
          if(!(await tagCreateFile(token))) return false;
        }
        var payload=JSON.stringify({version:1,tags:tagOverrides});
        var u=await tagFetch("https://www.googleapis.com/upload/drive/v3/files/"+encodeURIComponent(tagFileId)+"?uploadType=media",{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:payload});
        if(u&&u.status===404){
          clearTagFileId();
          if(!(await tagCreateFile(token))) return false;
          u=await tagFetch("https://www.googleapis.com/upload/drive/v3/files/"+encodeURIComponent(tagFileId)+"?uploadType=media",{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:payload});
        }
        return !!(u&&u.ok);
      }catch(_){ return false; }
    };
    if(tagPushInFlight){ await tagPushInFlight.catch(function(){}); }
    var job=run();
    tagPushInFlight=job;
    try{ return await job; } finally { if(tagPushInFlight===job) tagPushInFlight=null; }
  }
  function tagSchedulePush(){
    if(!appApi.accessToken){ tagStatus("เก็บในเครื่อง (ยังไม่ sign-in)"); return; }
    clearTimeout(tagPushTimer);
    tagPushTimer=setTimeout(function(){ tagStatus("กำลังบันทึก…"); tagPushMerged(appApi.accessToken).then(function(ok){ tagStatus(ok?"บันทึกแล้ว ✓":"บันทึกไม่สำเร็จ"); }); },1500);
  }
  var lastOpenedCollectionId = null;
  function findActiveCollectionItem(){
    var driveIds = [];
    if (window.GDVVideo) {
      var vidId = typeof window.GDVVideo.currentId === "function"
        ? window.GDVVideo.currentId()
        : window.GDVVideo.vidCurrentId;
      if (vidId) driveIds.push(vidId);
    }
    if (Array.isArray(appApi.navStack)) {
      for (var i = 0; i < appApi.navStack.length; i++) {
        if (appApi.navStack[i] && appApi.navStack[i].id) driveIds.push(appApi.navStack[i].id);
      }
    }
    if (driveIds.length) {
      for (var j = 0; j < XBEP_COLLECTION.length; j++) {
        var c = XBEP_COLLECTION[j];
        var cid = appApi.extractId(c.url);
        if (cid && driveIds.indexOf(cid) !== -1) return c;
      }
    }
    if (lastOpenedCollectionId) {
      return XBEP_COLLECTION.find(function(x){ return x.id === lastOpenedCollectionId; }) || null;
    }
    return null;
  }
  function syncVideoTagButton(){
    var btn = document.getElementById("vidTagToggle");
    if (!btn) return;
    var item = findActiveCollectionItem();
    if (!item) {
      btn.hidden = true;
      btn.setAttribute("aria-pressed", "false");
      return;
    }
    var on = effSq(item);
    btn.hidden = false;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.title = (on ? "ถอดแท็ก 💦: " : "ติดแท็ก 💦: ") + (item.title || item.id) + " (T = สลับแท็ก · Shift+T = สลับแท็กแล้วไปคลิปถัดไป)";
  }
  function toggleTag(id){
    var item=XBEP_COLLECTION.find(function(x){return x.id===id});
    if(!item) return false;
    var nv=!effSq(item);
    tagOverrides[id]={s:nv?1:0,t:Date.now()};
    tagSave(); render(); tagSchedulePush(); syncVideoTagButton();
    appApi.showToast(nv?"ติดแท็ก 💦 น้ำพุ่งแล้ว ("+(item.title||item.id)+")":"ถอดแท็ก 💦 แล้ว ("+(item.title||item.id)+")");
    return nv;
  }
  window.GDVCollectionTag = {
    resolveActive: function(){
      var item = findActiveCollectionItem();
      return item ? { id: item.id, title: item.title || item.id, tagged: effSq(item) } : null;
    },
    toggleActive: function(){
      var item = findActiveCollectionItem();
      if (!item) return null;
      return { id: item.id, tagged: toggleTag(item.id) };
    },
    syncVideoButton: syncVideoTagButton
  };
  (function initVideoQuickTag(){
    var btn = document.getElementById("vidTagToggle");
    if (btn && !btn.dataset.wired) {
      btn.dataset.wired = "1";
      btn.addEventListener("click", function(ev){
        ev.stopPropagation();
        var item = findActiveCollectionItem();
        if (item) toggleTag(item.id);
      });
    }
    var modal = document.getElementById("videoModal");
    if (modal && typeof MutationObserver === "function") {
      new MutationObserver(function(){ syncVideoTagButton(); }).observe(modal, { attributes: true, attributeFilter: ["class", "aria-hidden"] });
    }
    document.addEventListener("keydown", function(ev){
      if (!modal || !modal.classList.contains("show")) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      var t = ev.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (ev.code === "KeyT" || ev.key === "t" || ev.key === "T") {
        var item = findActiveCollectionItem();
        if (!item) return;
        ev.preventDefault();
        toggleTag(item.id);
        if (ev.shiftKey && window.GDVVideo && typeof window.GDVVideo.onNav === "function") {
          window.GDVVideo.onNav(1);
        }
      }
    });
  })();
  function attachTagButtons(){
    grid.querySelectorAll("[data-tag]").forEach(function(btn){
      btn.addEventListener("click",function(ev){ ev.stopPropagation(); toggleTag(btn.getAttribute("data-tag")); });
    });
    var syncBtn=document.getElementById("collTagSync");
    if(syncBtn&&!syncBtn.dataset.wired){
      syncBtn.dataset.wired="1";
      syncBtn.addEventListener("click",function(){
        appApi.ensureToken().then(function(t){ if(t){ tagPull(); } else appApi.showToast("ลงชื่อเข้าใช้ไม่สำเร็จ"); });
      });
    }
  }
  var tagPollTimer=setInterval(function(){
    try{
      if(typeof document!=="undefined" && document.hidden) return;
      if(appApi.accessToken){
        if(appApi.accessToken!==tagLastToken){ tagLastToken=appApi.accessToken; tagPull(); }
      } else { clearTagFileId(); tagLastToken=null; }
    }catch(_){}
  },3000);
  function stopTagPoll(){ if(tagPollTimer!==null){ clearInterval(tagPollTimer); tagPollTimer=null; } }
  try{window.addEventListener("pagehide",stopTagPoll);}catch(_){}
  try{window.addEventListener("beforeunload",stopTagPoll);}catch(_){}
  try{window.addEventListener("gdv-auth",function(){ if(appApi.accessToken) tagPull(); else { clearTagFileId(); tagLastToken=null; } });}catch(_){}
  try{if(appApi.accessToken) tagPull();}catch(_){}
  let collPage = parseInt(localStorage.getItem("gdv_coll_page")||"1",10) || 1;
  let collPageMode = localStorage.getItem("gdv_coll_pagemode")!=="0";
  function collectionLayout(width, mobile) {
    const columns = Math.max(1, Math.floor((width + 10) / 230));
    return {pageSize: mobile ? 4 : columns * 2, buttons: width < 340 ? 1 : width < 480 ? 3 : 5};
  }
  let collLayout = collectionLayout(grid.clientWidth || 320, window.matchMedia('(max-width: 680px)').matches);
  let COLL_PAGE_SIZE = collLayout.pageSize;
  let collResizeTimer;
  function resizeCollectionPages() {
    clearTimeout(collResizeTimer);
    collResizeTimer = setTimeout(function () {
      if (!grid.clientWidth) return;
      const next = collectionLayout(grid.clientWidth, window.matchMedia('(max-width: 680px)').matches);
      if (next.pageSize === COLL_PAGE_SIZE && next.buttons === collLayout.buttons) return;
      const firstItem = (collPage - 1) * COLL_PAGE_SIZE;
      COLL_PAGE_SIZE = next.pageSize;
      collLayout = next;
      collPage = Math.floor(firstItem / COLL_PAGE_SIZE) + 1;
      localStorage.setItem('gdv_coll_page', String(collPage));
      render();
    }, 120);
  }
  if (window.ResizeObserver) new ResizeObserver(resizeCollectionPages).observe(grid);
  window.addEventListener('resize', resizeCollectionPages);

  let collapsed = localStorage.getItem("gdv_coll_collapsed")==="1";

  // Mobile 1 breakpoint — shared by applyCollapsed and the ⋯ menu block at the bottom.
  var collMobileMql = window.matchMedia("(max-width: 560px)");

  function applyCollapsed(){

    grid.style.display = collapsed ? "none" : "";

    if(chipsWrap) chipsWrap.style.display = collapsed ? "none" : "";

    if(qualWrap) qualWrap.style.display = collapsed ? "none" : "";

    if(contentWrap) contentWrap.style.display = collapsed ? "none" : "";
    var toolbarEl=document.getElementById("collToolbar");
    var row2El=document.getElementById("collRow2");
    var onMobile=collMobileMql.matches;
    // On mobile keep row 1 (search + ⋯ menu) visible so ซ่อนคลัง cannot lock the user out.
    if(toolbarEl) toolbarEl.style.display = (collapsed && !onMobile) ? "none" : "";
    if(row2El) row2El.style.display = (collapsed && onMobile) ? "none" : "";
    var pagination=document.getElementById("collPagi");if(pagination && collapsed) pagination.style.display="none";
    if(toggleBtn) toggleBtn.setAttribute("aria-expanded",String(!collapsed));

    if(emptyEl) emptyEl.style.display = "none";

    if(toggleBtn) toggleBtn.textContent = collapsed ? "แสดง" : "ซ่อน";

    // แถวม้วนรายเดือน: จุดเรียกเดียว — ครอบทั้งตอนเปิดหน้าและทุกครั้งที่พับ/แสดงคลังสด ๆ
    // (ไม่ผูกกับ render() เพราะ render() ถูกเรียกทุกคีสตรอกและจะ rebuild แถวจน scroll หลุด)
    renderMonthShelves();

    if(!collapsed){ renderQualityChips(); renderContentChips(); }

  }

  applyCollapsed();

  if(toggleBtn) toggleBtn.addEventListener("click", function(){

    collapsed=!collapsed; localStorage.setItem("gdv_coll_collapsed", collapsed?"1":"0"); applyCollapsed(); if(!collapsed){ renderChips(); render(); }

  });



  var chipsExpanded = localStorage.getItem("gdv_coll_chips_exp")==="1";
  function renderChips(){
    if(!chipsWrap || collapsed) return;
    chipsWrap.innerHTML="";
    chipsWrap.className = "filter-chips" + (chipsExpanded ? "" : " collapsed");
    chipList.forEach(function(c){
      var btn=document.createElement("button");
      btn.type="button"; btn.className="filter-chip"+(activeDate===c.value?" active":"");
      btn.dataset.date=c.value;
      var cnt = c.value==="all" ? XBEP_COLLECTION.length : XBEP_COLLECTION.filter(function(x){return (x.date||"ไม่ระบุ")===c.value}).length;
      btn.innerHTML = '<span>'+recoEsc(c.label)+'</span> <span style="opacity:.6">'+cnt+'</span>';
      btn.addEventListener("click", function(){ activeDate=c.value; localStorage.setItem("gdv_coll_date", activeDate); renderChips(); render(); });
      chipsWrap.appendChild(btn);
    });
    if(chipList.length > 12){
      var more=document.createElement("button");
      more.type="button"; more.className="filter-chip";
      more.style.borderStyle="dashed";
      more.textContent = chipsExpanded ? "ซ่อน ▲" : "…อีก "+(chipList.length-12)+" วัน ▾";
      more.addEventListener("click", function(){ chipsExpanded=!chipsExpanded; localStorage.setItem("gdv_coll_chips_exp", chipsExpanded?"1":"0"); renderChips(); });
      chipsWrap.appendChild(more);
    }
  }

  function qualCount(value){
    if(value==="all") return XBEP_COLLECTION.length;
    return XBEP_COLLECTION.filter(function(c){ return (c.category||[]).indexOf(value)!==-1; }).length;
  }

  function renderQualityChips(){
    if(!qualWrap || collapsed) return;
    qualWrap.innerHTML="";
    var shown=0;
    QUALITY_CHIPS.forEach(function(c){
      var n=qualCount(c.value);
      // ซ่อนหมวดที่ยังไม่มีข้อมูลจริงเลย เพื่อไม่ให้มีชิปที่กดแล้วว่างเปล่า
      if(c.value!=="all" && !n) return;
      var btn=document.createElement("button");
      btn.type="button"; btn.className="filter-chip"+(activeQuality===c.value?" active":"");
      btn.dataset.quality=c.value;
      btn.innerHTML = '<span>'+recoEsc(c.label)+'</span> <span style="opacity:.6">'+n+'</span>';
      btn.addEventListener("click", function(){
        activeQuality=c.value;
        localStorage.setItem("gdv_coll_quality", activeQuality);
        collPage=1; localStorage.setItem("gdv_coll_page","1");
        renderQualityChips(); render();
      });
      qualWrap.appendChild(btn);
      shown++;
    });
    // เหลือแต่ชิป "ทุกคุณภาพ" = ไม่มีข้อมูลคุณภาพจริงเลย → ซ่อนทั้งแถว
    qualWrap.style.display = shown > 1 ? "" : "none";
  }

  function contentCount(value){
    if(value==="all") return XBEP_COLLECTION.length;
    return XBEP_COLLECTION.filter(function(c){ return (c.content||[]).indexOf(value)!==-1; }).length;
  }

  function renderContentChips(){
    if(!contentWrap || collapsed) return;
    contentWrap.innerHTML="";
    var shown=0;
    CONTENT_CHIPS.forEach(function(c){
      var n=contentCount(c.value);
      if(c.value!=="all" && !n) return;
      var btn=document.createElement("button");
      btn.type="button"; btn.className="filter-chip"+(activeContent===c.value?" active":"");
      btn.dataset.content=c.value;
      btn.innerHTML = '<span>'+recoEsc(c.label)+'</span> <span style="opacity:.6">'+n+'</span>';
      btn.addEventListener("click", function(){
        activeContent=c.value;
        localStorage.setItem("gdv_coll_content", activeContent);
        collPage=1; localStorage.setItem("gdv_coll_page","1");
        renderContentChips(); render();
      });
      contentWrap.appendChild(btn);
      shown++;
    });
    contentWrap.style.display = shown > 1 ? "" : "none";
  }

  var activeSource = "all"; // "all" | "drive" | "mirror" | "dead"

  function sourceTier(c){
    if(!c.dead) return 2; // Drive พร้อม
    var hasMirror = (!!c.mega_url && !c.mega_dead) || !!c.od_url || !!c.mf_url;
    return hasMirror ? 1 : 0; // 1 = Mirror สำรอง, 0 = เสียทั้งหมด
  }

  function syncSourceFilterChips(){
    var el=document.getElementById("collMissing");
    if(!el) return;
    el.querySelectorAll("[data-source-filter]").forEach(function(b){
      var on = b.getAttribute("data-source-filter") === activeSource;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function scrollBehavior(){
    return (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth";
  }

  // Status banner — clickable source filter chips (Drive พร้อม / Mirror สำรอง / Drive เสีย)
  (function(){
    var el=document.getElementById("collMissing");
    if(!el) return;
    var dismissed = localStorage.getItem("gdv_coll_banner_dismiss")==="1";
    if(dismissed){ el.style.display="none"; return; }
    var totalCount = (typeof COLL_TOTAL_COUNT === "number") ? COLL_TOTAL_COUNT : XBEP_COLLECTION.length;
    var driveOk = XBEP_COLLECTION.filter(function(c){ return c.dead===false; }).length;
    var mirrorOnly = XBEP_COLLECTION.filter(function(c){ return c.dead===true && sourceTier(c)===1; }).length;
    var playableCount = driveOk + mirrorOnly;
    var driveDead = (typeof COLL_DRIVE_DEAD_COUNT === "number") ? COLL_DRIVE_DEAD_COUNT : XBEP_COLLECTION.filter(function(c){ return c.dead===true; }).length;
    var fullyDead = Math.max(0, totalCount - playableCount);
    el.innerHTML =
      '<button type="button" class="coll-stat-chip is-btn is-active" data-source-filter="all" aria-pressed="true">📦 เปิดได้ <b>' + playableCount + '</b> / ' + totalCount + '</button>' +
      '<button type="button" class="coll-stat-chip is-btn is-avail" data-source-filter="drive" aria-pressed="false">🟢 Drive พร้อม <b>' + driveOk + '</b></button>' +
      (mirrorOnly ? '<button type="button" class="coll-stat-chip is-btn is-mirror" data-source-filter="mirror" aria-pressed="false">🔗 เฉพาะ Mirror <b>' + mirrorOnly + '</b></button>' : '') +
      (driveDead ? '<button type="button" class="coll-stat-chip is-btn is-dead" data-source-filter="dead" aria-pressed="false">🔴 Drive เสีย <b>' + driveDead + '</b> (เสียถาวร ' + fullyDead + ')</button>' : '');
    el.style.display="flex";
    el.style.background="transparent";
    el.style.border="none";
    el.style.padding="4px 0";
    el.addEventListener("click", function(ev){
      var btn = ev.target && ev.target.closest ? ev.target.closest("[data-source-filter]") : null;
      if(!btn) return;
      var next = btn.getAttribute("data-source-filter") || "all";
      activeSource = (activeSource === next && next !== "all") ? "all" : next;
      syncSourceFilterChips();
      collPage = 1;
      if(activeSource === "dead" && typeof ensureDeadLoaded === "function"){
        ensureDeadLoaded().then(function(){ render(); });
      } else {
        render();
      }
    });
  })();



  function statusBadge(provider,dead){
    var state=dead===true ? 'unavailable' : dead===false ? 'available' : 'unknown';
    var dot=dead===true ? '🔴 ' : dead===false ? '🟢 ' : '⚪ ';
    var label=dead===true ? 'เสีย' : dead===false ? 'พร้อม' : 'ยังไม่ตรวจ';
    return '<span class="source-status '+state+'">'+dot+provider+' '+label+'</span>';
  }
  function collMatches(c){
    var driveAlive = !c.dead;
    var megaAlive = !!c.mega_url && !c.mega_dead;
    var anyAlive = driveAlive || megaAlive || !!c.od_url || !!c.mf_url;
    var srcMode = (typeof activeSource !== "undefined") ? activeSource : "all";
    if(srcMode === "drive" && !driveAlive) return false;
    if(srcMode === "mirror" && (driveAlive || !anyAlive)) return false;
    if(srcMode === "dead" && driveAlive) return false;
    if(srcMode !== "dead" && !anyAlive && !showDead) return false;
    var isNoDate = !c.dead && (!c.drive_name || c.drive_name==="มืด" || c.drive_name==="โฟลเดอร์ไม่มีชื่อ" || !/\d{1,2}\.\d{1,2}\.\d{2}/.test(c.drive_name||""));
    if(isNoDate && !showNoDate) return false;
    if((typeof showSoloSquirt !== "undefined" && showSoloSquirt) && !effSq(c)) return false;
    if(typeof activeQuality!=="undefined" && activeQuality!=="all" && (c.category||[]).indexOf(activeQuality)===-1) return false;
    if(typeof activeContent!=="undefined" && activeContent!=="all" && (c.content||[]).indexOf(activeContent)===-1) return false;
    var byDate = activeDate==="all" || (c.date||"ไม่ระบุ")===activeDate;
    if(!byDate) return false;
    if(!q) return true;
    var hay=(c.title+" "+(c.drive_name||"")+" "+c.desc+" "+c.date+" "+c.id+" "+(c.mega_url||"")).normalize("NFC").toLowerCase();
    return hay.indexOf(q)!==-1;
  }
  function openCollectionItem(item){
    if(item && item.id) lastOpenedCollectionId = item.id;
    if(typeof recordRandomVisit==="function" && item && item.id) recordRandomVisit(item.id);
    // ใช้ flow เดิมของ viewer
    appApi.driveLink.value = item.url;
    var extId = appApi.extractId(item.url);
    if(extId && item.kind==="file"){
      var mime=item.drive_mime||"";
      var name=item.drive_name||item.title||"";
      if(mime.startsWith("image/")) appApi.handleFileClick(extId,"image",name);
      else if(mime.startsWith("video/")) appApi.handleFileClick(extId,"video",name);
      else if(mime.toLowerCase()==="application/pdf"||/\.pdf$/i.test(name)) appApi.handleFileClick(extId,"doc",name,mime);
      else window.open("https://drive.google.com/file/d/"+encodeURIComponent(extId)+"/view","_blank","noopener");
      return;
    }
    if(extId){
      // รีเซ็ต navStack เป็นระดับบนสุด (ไม่ซ้อนทับเหมือนโฟลเดอร์ย่อยเมื่อกดเปิดจากคลังหรือปุ่มสุ่ม)
      appApi.navStack = [{id: extId, name: (item.date? item.date+" - ":"")+item.title.replace("📌","").trim()}];
      if (typeof document !== "undefined" && document.querySelectorAll) {
        document.querySelectorAll('details.coll-more[open]').forEach(function(d){ d.open = false; });
      }
      appApi.pushHash(extId);
      if (typeof window.GDVSetActiveView === "function") window.GDVSetActiveView("browser", true);
      appApi.openFolderAndReveal(extId);
    }
  }
  // เปิดรายการคลังตาม id ผ่าน bridge — เส้นทางเดียวกับการ์ดคลัง/ปุ่มสุ่ม (hero ดูต่อยิงมาที่นี่)
  // คืน false เมื่อ id ไม่อยู่ในคลัง เพื่อให้ผู้เรียก fallback เปิดหน้าไฟล์บน Drive แทน
  appApi.openItemById = function (id) {
    var list = typeof XBEP_COLLECTION !== "undefined" ? XBEP_COLLECTION : [];
    var item = list.find(function (x) { return x.id === id || appApi.extractId(x.url) === id; });
    if (!item) return false;
    openCollectionItem(item);
    return true;
  };
  function randomPick(pool, avoidId){
    if(!pool || !pool.length) return null;
    if(pool.length>1 && avoidId!=null){
      var avoidList = Array.isArray(avoidId) ? avoidId : (avoidId instanceof Set ? Array.from(avoidId) : [avoidId]);
      var avoidSet = new Set(avoidList.filter(function(x){ return x!=null; }));
      if(avoidSet.size){
        var notAvoid = pool.filter(function(c){ return !avoidSet.has(c.id); });
        if(notAvoid.length) pool = notAvoid;
        else if(avoidList[0]!=null){
          var notPrimary = pool.filter(function(c){ return c.id!==avoidList[0]; });
          if(notPrimary.length) pool = notPrimary;
        }
      }
    }
    var rand = (typeof crypto!=="undefined" && crypto.getRandomValues) ? (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) : Math.random();
    return pool[Math.floor(rand*pool.length)];
  }
  function render(){

    if(collapsed) return;

    var filtered = XBEP_COLLECTION.filter(collMatches);

    function qualityRank(item){
      var cats=Array.isArray(item&&item.category)?item.category:[];
      var base=cats.includes("uh4k")?4:cats.includes("hd1080")?3:cats.includes("hd720")?2:cats.includes("sd")?1:0;
      return base+(cats.includes("long60m")?0.5:0);
    }
    function cmpSize(a,b,asc){
      var sa=Number(a&&a.size), sb=Number(b&&b.size);
      var ha=Number.isFinite(sa)&&sa>0, hb=Number.isFinite(sb)&&sb>0;
      if(ha!==hb) return ha ? -1 : 1;
      if(!ha) return 0;
      return asc ? sa-sb : sb-sa;
    }
    function fmtCollSize(bytes){
      var n=Number(bytes);
      if(!Number.isFinite(n)||n<=0) return "";
      if(n<1024) return n+" B";
      if(n<1024*1024) return (n/1024).toFixed(1)+" KB";
      if(n<1024*1024*1024) return (n/1024/1024).toFixed(1)+" MB";
      return (n/1024/1024/1024).toFixed(1)+" GB";
    }
    filtered.sort(function(a,b){var idTie=function(){return String(a&&a.id||"").localeCompare(String(b&&b.id||""));};if(sortMode==="name"){var nd=(a.drive_name||a.title||"").localeCompare(b.drive_name||b.title||"","th",{numeric:true});return nd||idTie();}var td=sourceTier(b)-sourceTier(a);if(td && activeSource==="all") return td;if(sortMode==="quality"){var qd=qualityRank(b)-qualityRank(a);if(qd) return qd;}if(sortMode==="size-desc"||sortMode==="size-asc"){var szd=cmpSize(a,b,sortMode==="size-asc");if(szd) return szd;}var ad=dateKey(a.date),bd=dateKey(b.date);if(!ad || !bd) return ad ? -1 : bd ? 1 : idTie();var dd=sortMode==="oldest" ? ad-bd : bd-ad;return dd||idTie();});
    grid.innerHTML="";

    var totalDisplayCount = (typeof COLL_TOTAL_COUNT === "number") ? COLL_TOTAL_COUNT : XBEP_COLLECTION.length;
    if(countEl) countEl.textContent = "แสดง "+filtered.length+" จาก "+totalDisplayCount+" รายการ";

    if(!filtered.length){ if(emptyEl) emptyEl.style.display=""; var emptyPagi=document.getElementById("collPagi"); if(emptyPagi) emptyPagi.innerHTML=""; return; } else { if(emptyEl) emptyEl.style.display="none"; }

    // Keep complete rows for the current collection width.
    var sizeLabel = document.getElementById('collPageSizeLabel');
    if (sizeLabel) sizeLabel.textContent = 'แบ่งหน้า (' + COLL_PAGE_SIZE + ' รายการ)';
    var totalPages = collPageMode ? Math.max(1, Math.ceil(filtered.length / COLL_PAGE_SIZE)) : 1;
    if(collPage > totalPages) collPage = totalPages;
    if(collPage < 1) collPage = 1;
    var paged = collPageMode ? filtered.slice((collPage-1)*COLL_PAGE_SIZE, collPage*COLL_PAGE_SIZE) : filtered;
    // update paginator
    (function(){
      var el=document.getElementById("collPagi");
      if(!el) return;
      if(!collPageMode || filtered.length <= COLL_PAGE_SIZE){ el.style.display="none"; el.innerHTML=""; return; }
      el.style.display="flex";
      var h='';
      h+='<button type="button" id="cpPrev" '+(collPage<=1?'disabled':'')+'>‹ ก่อน</button>';
      var visiblePages = collLayout.buttons;
      var start=Math.max(1, collPage-Math.floor(visiblePages/2)), end=Math.min(totalPages, start+visiblePages-1);
      if(end-start<visiblePages-1) start=Math.max(1, end-visiblePages+1);
      for(var p=start;p<=end;p++){
        h+='<button type="button" aria-label="หน้า '+p+'" '+(p===collPage?'aria-current="page" ':'')+'class="'+(p===collPage?'active':'')+'" data-p="'+p+'">'+p+'</button>';
      }
      h+='<button type="button" id="cpNext" '+(collPage>=totalPages?'disabled':'')+'>ถัดไป ›</button>';
      h+='<span class="coll-pagi-info">หน้า '+collPage+'/'+totalPages+' • '+filtered.length+' รายการ</span>';
      el.innerHTML=h;
      var prev=document.getElementById("cpPrev"), nxt=document.getElementById("cpNext");
      if(prev) prev.addEventListener("click", function(){ if(collPage>1){ collPage--; localStorage.setItem("gdv_coll_page", String(collPage)); render(); document.getElementById("collectionsCard").scrollIntoView({behavior:scrollBehavior(), block:"start"}); }});
      if(nxt) nxt.addEventListener("click", function(){ if(collPage<totalPages){ collPage++; localStorage.setItem("gdv_coll_page", String(collPage)); render(); document.getElementById("collectionsCard").scrollIntoView({behavior:scrollBehavior(), block:"start"}); }});
      el.querySelectorAll("[data-p]").forEach(function(btn){
        btn.addEventListener("click", function(){ var p=parseInt(btn.getAttribute("data-p"),10); if(p!==collPage){ collPage=p; localStorage.setItem("gdv_coll_page", String(collPage)); render(); document.getElementById("collectionsCard").scrollIntoView({behavior:scrollBehavior(), block:"start"});} });
      });
    })();
    // render only paged
    paged.forEach(function(c, idx){
      var driveAlive = !c.dead;
      var megaAlive = !!c.mega_url && !c.mega_dead;
      var isDead = !driveAlive && !megaAlive && !c.od_url && !c.mf_url;
      var isNoDate = !isDead && driveAlive && (!c.drive_name || c.drive_name==="มืด" || c.drive_name==="โฟลเดอร์ไม่มีชื่อ" || !/\d{1,2}\.\d{1,2}\.\d{2}/.test(c.drive_name||""));
      var card=document.createElement("div");
      card.className="coll-card"+(isDead?" dead":"")+(isNoDate?" no-date":"");
      card.style.animationDelay=(Math.min(idx*0.02, .35))+"s";
      var kindCls = c.kind==="file" ? "file" : "folder";
      var kindTxt = c.kind==="file" ? "FILE" : "FOLDER";
      var driveNameTxt = c.drive_name ? c.drive_name : (isDead ? "(ใช้ไม่ได้ตามผลตรวจที่บันทึกไว้)" : "");
      var deadBadge = '';
      var noDateBadge = isNoDate ? ' <span class="coll-badge nodate">ชื่อ Drive ไม่มีวันที่</span>' : '';
      var approxBadge = c.approx ? ' <span class="coll-badge approx">ประมาณ</span>' : '';
      var soloBadge = effSq(c) ? ' <span class="coll-badge squirt">💦 น้ำพุ่ง</span>' : '';

      var dotCls = c.dead===true ? 'dead' : c.dead===false ? 'ok' : 'muted';
      var dateCls = isNoDate || isDead ? 'coll-date' : 'coll-date evt';
      var hasMega = !!c.mega_url && !c.mega_dead;
      var megaBadge = hasMega ? ' <span class="mega-badge">MEGA</span>' : '';
      var hasOD = !!c.od_url;
      var odBadge = hasOD ? ' <span class="od-badge">OD</span>' : '';
      var hasMF = !!c.mf_url;
      var mfBadge = hasMF ? ' <span class="mf-badge">MF</span>' : '';
      var driveAliveLocal = !c.dead;
      var megaAliveLocal = !!c.mega_url && !c.mega_dead;
      var safeDriveUrl = safeHttpUrl(c.url);
      var safeMegaUrl = safeHttpUrl(c.mega_url);
      var safeOdUrl = safeHttpUrl(c.od_url);
      var safeMfUrl = safeHttpUrl(c.mf_url);
      var driveBtn = (driveAliveLocal && safeDriveUrl) ? '<a class="btn-ghost" href="'+recoEsc(safeDriveUrl)+'" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;flex:1">Drive ↗</a>' : '';
      var megaBtn = (megaAliveLocal && safeMegaUrl) ? '<a class="btn-ghost btn-mega" href="'+recoEsc(safeMegaUrl)+'" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;flex:1">MEGA ↗</a>' : '';
      var odBtn = (hasOD && safeOdUrl) ? '<a class="btn-ghost btn-od" href="'+recoEsc(safeOdUrl)+'" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;flex:1">OneDrive ↗</a>' : '';
      var tagOn = effSq(c);
      var tagBtn = '<button type="button" class="btn-ghost btn-sm" data-tag="'+recoEsc(c.id)+'" title="ติด/ถอดแท็กน้ำพุ่ง" style="'+(tagOn?"border-color:var(--badge-squirt-border);color:var(--badge-squirt-text);background:var(--badge-squirt-bg);":"opacity:.55;")+'">💦</button>';
      var mfBtn = (hasMF && safeMfUrl) ? '<a class="btn-ghost btn-mf" href="'+recoEsc(safeMfUrl)+'" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;flex:1">MediaFire ↗</a>' : '';
      var sizeBadge = (Number(c.size) > 0) ? '<span class="source-status coll-size-badge">💾 ' + fmtCollSize(c.size) + '</span>' : '';
      card.innerHTML =
        '<div class="coll-head"><span class="'+dateCls+'">'+recoEsc(c.date||"-")+'</span><span class="coll-kind '+kindCls+'">'+kindTxt+'</span><span class="coll-dot '+dotCls+'"></span>'+deadBadge+noDateBadge+approxBadge+soloBadge+megaBadge+odBadge+mfBadge+'<span style="margin-left:auto;color:var(--muted-soft);font-size:10px">#'+(XBEP_COLLECTION.indexOf(c)+1)+'</span></div>'+
        '<div class="coll-title" title="'+recoEsc(c.desc)+'">'+recoEsc(c.title)+'</div>'+
        (driveNameTxt && driveNameTxt!=="มืด" ? '<div class="coll-id">'+recoEsc(driveNameTxt)+'</div>' : '')+
        '<div class="coll-status">' + statusBadge('Drive', c.dead) + (c.mega_url ? statusBadge('MEGA', c.mega_dead) : '') + sizeBadge + '</div>' +
        '<div class="coll-actions">'+
          (driveAliveLocal
            ? '<button type="button" class="btn-primary" data-open="'+recoEsc(c.id)+'" style="flex:1">เปิด</button>'
            : ((megaAliveLocal && safeMegaUrl)
                ? '<a class="btn-primary btn-mirror-primary" href="'+recoEsc(safeMegaUrl)+'" target="_blank" rel="noopener noreferrer">เปิด MEGA ↗</a>'
                : ((hasOD && safeOdUrl)
                    ? '<a class="btn-primary btn-mirror-primary" href="'+recoEsc(safeOdUrl)+'" target="_blank" rel="noopener noreferrer">เปิด OneDrive ↗</a>'
                    : ((hasMF && safeMfUrl)
                        ? '<a class="btn-primary btn-mirror-primary" href="'+recoEsc(safeMfUrl)+'" target="_blank" rel="noopener noreferrer">เปิด MediaFire ↗</a>'
                        : '<button type="button" class="btn-primary" data-open="'+recoEsc(c.id)+'" disabled title="ไม่มีลิงก์ที่ใช้งานได้" style="flex:1">ลิงก์เสีย</button>'))))+
          tagBtn+
          '<details class="coll-more"><summary title="ลิงก์สำรองและตรวจสอบลิงก์" aria-label="ตัวเลือกเพิ่มเติม">⋯</summary><div class="coll-more-links">'+driveBtn+megaBtn+odBtn+mfBtn+'</div></details>'+
        '</div>';
      if (driveAliveLocal && c.kind !== "file") {
        const folderId = appApi.extractId(c.url);
        if (folderId) {
          const cover = document.createElement("div");
          cover.className = "file-thumb collection-cover";
          cover.dataset.folderCover = folderId;
          cover.innerHTML = appApi.genericIconSvg("folder");
          card.prepend(cover);
        }
      }
      const checkLink=document.createElement('button');
      checkLink.type='button'; checkLink.className='btn-ghost btn-sm'; checkLink.textContent='ตรวจ Drive ซ้ำ';
      const checkResult=document.createElement('span'); checkResult.setAttribute('role','status'); checkResult.style.cssText='font-size:11px;overflow-wrap:anywhere';
      checkLink.addEventListener('click',async function(){
        const id=appApi.extractId(c.url), auth=appApi.authParams();
        if(!id || auth.mode==='none') {checkResult.textContent='ยังไม่ทราบ · ต้องตั้ง API Key หรือล็อกอิน';return;}
        checkLink.disabled=true; checkResult.textContent='กำลังตรวจ…';
        const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),10000);
        try {
          const response=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?fields=id&supportsAllDrives=true'+(auth.mode==='key'?'&key='+encodeURIComponent(appApi.apiKey):''),{headers:auth.headers||{},signal:controller.signal,cache:'no-store'});
          checkResult.textContent=(response.ok?'เข้าถึงได้ด้วยสิทธิ์ปัจจุบัน':response.status===404?'ไม่พบหรือไม่มีสิทธิ์เข้าถึง':'ยังไม่ทราบ · HTTP '+response.status)+' · '+new Date().toLocaleTimeString('th-TH');
        } catch(_){checkResult.textContent='ยังไม่ทราบ · เชื่อมต่อไม่สำเร็จ';}
        finally {clearTimeout(timer);checkLink.disabled=false;}
      });
      const moreLinks = card.querySelector('.coll-more-links');
      if (moreLinks) { moreLinks.appendChild(checkLink); moreLinks.appendChild(checkResult); }
      else { card.appendChild(checkLink); card.appendChild(checkResult); }
      grid.appendChild(card);
    });

    attachTagButtons();
    appApi.observeFolderCovers(grid);
    grid.querySelectorAll("[data-open]").forEach(function(btn){

      btn.addEventListener("click", function(){

        var id=btn.getAttribute("data-open");

        var item=XBEP_COLLECTION.find(function(x){return x.id===id});

        if(item) openCollectionItem(item);

      });

    });

  }



  if(searchEl){

    searchEl.addEventListener("input", function(){

      q = searchEl.value.trim().normalize("NFC").toLowerCase(); collPage=1; localStorage.setItem("gdv_coll_page","1");

      if(clearBtn) clearBtn.style.display = q ? "block":"none";

      render();

    });

  }

  if(clearBtn) clearBtn.addEventListener("click", function(){ searchEl.value=""; q=""; clearBtn.style.display="none"; render(); searchEl.focus(); });

  
  var showDeadEl=document.getElementById("collShowDead");
  var showNoDateEl=document.getElementById("collShowNoDate");
  var deadChunkLoaded = (typeof COLL_DEAD_COUNT !== "number") || COLL_DEAD_COUNT <= 0;
  var deadChunkLoading = null;
  function mergeDeadItems(deadItems) {
    if (!Array.isArray(deadItems) || !deadItems.length) return;
    var seen = new Set(XBEP_COLLECTION.map(function(x){ return (x.id || "") + "::" + (x.title || ""); }));
    var added = false;
    deadItems.forEach(function(item){
      var key = (item.id || "") + "::" + (item.title || "");
      if (!seen.has(key)) {
        seen.add(key);
        XBEP_COLLECTION.push(item);
        added = true;
      }
    });
    if (added) {
      buildChips();
      renderChips();
      renderQualityChips();
      renderContentChips();
    }
  }
  function ensureDeadLoaded() {
    if (deadChunkLoaded) return Promise.resolve();
    if (Array.isArray(window.XBEP_COLLECTION_DEAD)) {
      mergeDeadItems(window.XBEP_COLLECTION_DEAD);
      deadChunkLoaded = true;
      return Promise.resolve();
    }
    if (deadChunkLoading) return deadChunkLoading;
    deadChunkLoading = new Promise(function(resolve){
      if (typeof document === "undefined" || !document.createElement || !document.head) {
        deadChunkLoaded = true;
        resolve();
        return;
      }
      var ver = "";
      try {
        var aliveTag = document.querySelector('script[src*="collections-alive.js"]');
        if (aliveTag && aliveTag.src && aliveTag.src.indexOf("?") >= 0) ver = aliveTag.src.slice(aliveTag.src.indexOf("?"));
      } catch (_) {}
      var s = document.createElement("script");
      s.src = "collections-dead.js" + ver;
      s.onload = function(){
        mergeDeadItems(window.XBEP_COLLECTION_DEAD);
        deadChunkLoaded = true;
        deadChunkLoading = null;
        resolve();
      };
      s.onerror = function(){
        deadChunkLoading = null;
        resolve();
      };
      document.head.appendChild(s);
    });
    return deadChunkLoading;
  }
  if(showDeadEl){ showDeadEl.checked=showDead; showDeadEl.addEventListener("change", function(){ showDead=showDeadEl.checked; localStorage.setItem("gdv_coll_showDead", showDead?"1":"0"); collPage=1; localStorage.setItem("gdv_coll_page","1"); if(showDead){ ensureDeadLoaded().then(function(){ render(); }); } else { render(); } }); }
  if(showDead && !deadChunkLoaded){ ensureDeadLoaded().then(function(){ render(); }); }
  if(showNoDateEl){ showNoDateEl.checked=showNoDate; showNoDateEl.addEventListener("change", function(){ showNoDate=showNoDateEl.checked; localStorage.setItem("gdv_coll_showNoDate", showNoDate?"1":"0"); collPage=1; localStorage.setItem("gdv_coll_page","1"); render(); }); }
  var showSoloSquirtEl=document.getElementById("collSoloSquirt");
  if(showSoloSquirtEl){ showSoloSquirtEl.checked=showSoloSquirt; showSoloSquirtEl.addEventListener("change", function(){ showSoloSquirt=showSoloSquirtEl.checked; localStorage.setItem("gdv_coll_solo_squirt", showSoloSquirt?"1":"0"); collPage=1; localStorage.setItem("gdv_coll_page","1"); render(); }); }

  var modeEl=document.getElementById("collPageMode");
  if(modeEl){ modeEl.checked=collPageMode; modeEl.addEventListener("change", function(){ collPageMode=modeEl.checked; localStorage.setItem("gdv_coll_pagemode", collPageMode?"1":"0"); collPage=1; localStorage.setItem("gdv_coll_page","1"); render(); }); }
  var expandBtn=document.getElementById("collExpandAll");

  if(expandBtn) expandBtn.addEventListener("click", function(){

    if(collapsed){ collapsed=false; localStorage.setItem("gdv_coll_collapsed","0"); applyCollapsed(); }

    showDead=false; showNoDate=true; showSoloSquirt=false;
    if(showDeadEl) showDeadEl.checked=false;
    if(showNoDateEl) showNoDateEl.checked=true;
    if(showSoloSquirtEl) showSoloSquirtEl.checked=false;
    localStorage.setItem("gdv_coll_showDead","0");localStorage.setItem("gdv_coll_showNoDate","1");localStorage.setItem("gdv_coll_solo_squirt","0");
    activeDate="all"; q=""; collPage=1; localStorage.setItem("gdv_coll_page","1"); if(searchEl){ searchEl.value=""; searchEl.dispatchEvent(new Event("input", {bubbles:true})); } if(clearBtn) clearBtn.style.display="none";

    localStorage.setItem("gdv_coll_date","all"); 

    activeQuality="all"; localStorage.setItem("gdv_coll_quality","all");
    activeContent="all"; localStorage.setItem("gdv_coll_content","all");
    activeSource="all"; syncSourceFilterChips();

  // Missing days banner

  // Summary is calculated from the current collection above.



  renderChips(); renderQualityChips(); renderContentChips(); render();

    document.getElementById("collectionsCard").scrollIntoView({behavior:scrollBehavior(), block:"start"});

  });

  var mobileViewBtn=document.getElementById("collMobileView");
  function applyMobileView(list) {
    grid.classList.toggle("mobile-list", list);
    if(mobileViewBtn) {
      mobileViewBtn.textContent=list ? "มุมมองการ์ด" : "มุมมองรายการ";
      mobileViewBtn.setAttribute("aria-pressed", String(list));
    }
  }
  applyMobileView(appApi.lsGet('gdv_coll_view') === 'list');
  if(mobileViewBtn) mobileViewBtn.addEventListener("click", function(){
    var list=!grid.classList.contains("mobile-list");
    applyMobileView(list);
    appApi.lsSet('gdv_coll_view', list ? 'list' : 'cards');
  });
  var randomBtn=document.getElementById("collRandom");
  var RANDOM_SEEN_LS="gdv_coll_random_seen", RANDOM_RECENT_LS="gdv_coll_random_recent", RANDOM_LAST_LS="gdv_coll_random_last";
  var lastRandomId=appApi.lsGet(RANDOM_LAST_LS)||null;
  var lastBackedOutId=null;
  var randomSeen=new Set((function(){ try{ var a=JSON.parse(appApi.lsGet(RANDOM_SEEN_LS)||"[]"); return Array.isArray(a)?a:[]; }catch(_){ return []; } })());
  var randomRecentIds=(function(){ try{ var a=JSON.parse(appApi.lsGet(RANDOM_RECENT_LS)||"[]"); return Array.isArray(a)?a:[]; }catch(_){ return []; } })();
  var randomHistory=[];
  var randomBack=document.getElementById('collRandomBack');
  function saveRandomState(){
    appApi.lsSet(RANDOM_LAST_LS, lastRandomId||"");
    appApi.lsSet(RANDOM_SEEN_LS, JSON.stringify(Array.from(randomSeen).slice(-400)));
    appApi.lsSet(RANDOM_RECENT_LS, JSON.stringify(randomRecentIds.slice(0,50)));
  }
  function recordRandomVisit(id){
    if(!id) return;
    lastRandomId=id;
    randomSeen.add(id);
    randomRecentIds=[id].concat(randomRecentIds.filter(function(x){return x!==id;})).slice(0,50);
    saveRandomState();
  }
  function currentOpenFolderId(){
    if(Array.isArray(appApi.navStack) && appApi.navStack.length && appApi.navStack[0] && appApi.navStack[0].id) return appApi.navStack[0].id;
    var m=(location.hash||"").match(/^#\/f\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : null;
  }
  function openRandomItem(pick) {
    if(pick.dead) {
      recordRandomVisit(pick.id);
      var alt=safeHttpUrl((pick.mega_url&&!pick.mega_dead) ? pick.mega_url : (pick.od_url||pick.mf_url));
      if(alt) window.open(alt,'_blank','noopener,noreferrer');
    } else openCollectionItem(pick);
  }
  // สุ่มได้เฉพาะไฟล์ที่เปิดในแอปได้จริง — ไฟล์อื่นจะโดนเด้งไปหน้าดาวน์โหลดของ Drive (แท็บใหม่) แล้วผู้ใช้อ่านเป็น "สุ่มไม่เปลี่ยนหน้า"
  function randomOpenable(c){
    if(c.kind!=="file") return true;
    var mime=String(c.drive_mime||"");
    if(/^(video|image)\//.test(mime)||mime==="application/pdf") return true;
    return /\.(mp4|mkv|webm|mov|m4v|avi|jpe?g|png|webp|gif|bmp|pdf)(\?|#|$)/i.test(String(c.drive_name||c.title||""));
  }
  if(randomBack) randomBack.addEventListener('click', function(){
    if(randomHistory.length<2) return;
    var popped=randomHistory.pop();
    if(popped && popped.id) lastBackedOutId=popped.id;
    var previous=randomHistory[randomHistory.length-1];
    lastRandomId=previous.id;
    saveRandomState();
    randomBack.disabled=randomHistory.length<2;
    openRandomItem(previous);
  });
  if(randomBtn) randomBtn.addEventListener("click", function(){
    var curOpenId=currentOpenFolderId();
    if(curOpenId) randomSeen.add(curOpenId);
    function buildCandidates(){
      var pool = XBEP_COLLECTION.filter(collMatches);
      var openable = pool.filter(function(c){ return !c.dead && randomOpenable(c); });
      var fallback = pool.filter(function(c){ return c.dead && ((c.mega_url&&!c.mega_dead)||!!c.od_url||!!c.mf_url); });
      return openable.length ? openable : fallback;
    }
    var candidates = buildCandidates();
    var unseen = candidates.filter(function(c){ return !randomSeen.has(c.id) && c.id!==curOpenId; });
    // หากผู้ใช้เผลอค้างชิปเลือกวันที่เฉพาะวันไว้ แล้วสุ่มในวันนั้นครบแล้ว ให้ปลดเป็น "ทั้งหมด" อัตโนมัติเพื่อไม่ให้วนซ้ำแค่วันเดิม
    if(!unseen.length && activeDate!=="all"){
      activeDate="all";
      localStorage.setItem("gdv_coll_date","all");
      renderChips(); render();
      candidates = buildCandidates();
      unseen = candidates.filter(function(c){ return !randomSeen.has(c.id) && c.id!==curOpenId; });
      appApi.showToast("สุ่มครบวันเดิมแล้ว — สลับเป็นสุ่มจากทุกวันในคลัง");
    }
    var keepRecentCount = Math.min(Math.max(1, Math.floor(candidates.length / 2)), 20);
    var avoidIds = [curOpenId, lastRandomId, lastBackedOutId].concat(randomRecentIds.slice(0, keepRecentCount)).filter(Boolean);
    if(!unseen.length){
      candidates.forEach(function(c){ randomSeen.delete(c.id); });
      // กันรายการที่เพิ่งเปิดล่าสุดครึ่งวงไม่ให้ถูกสุ่มซ้ำทันทีตอนขึ้นรอบใหม่
      var keepSet = new Set(avoidIds);
      var fresh = candidates.filter(function(c){ return !keepSet.has(c.id); });
      if(fresh.length){
        keepSet.forEach(function(id){ randomSeen.add(id); });
        unseen = fresh;
      } else {
        // ทางเลือกน้อยจนทับกันหมด: ห้ามสุ่มโป้งตัวล่าสุดทันที และเลือกจากครึ่งที่ไม่ได้ถูกสุ่มนานที่สุด
        unseen = candidates.filter(function(c){ return c.id!==lastRandomId; });
        if(unseen.length>1){
          var rank=new Map(randomRecentIds.map(function(id,i){ return [id,i]; }));
          var oldest=unseen.slice().sort(function(a,b){
            var ra=rank.has(a.id)?rank.get(a.id):randomRecentIds.length;
            var rb=rank.has(b.id)?rank.get(b.id):randomRecentIds.length;
            return rb-ra;
          }).slice(0, Math.max(1, Math.ceil(unseen.length/2)));
          unseen = oldest;
        }
      }
    }
    var pick = randomPick(unseen, avoidIds);
    if(!pick) return;
    lastBackedOutId = null;
    recordRandomVisit(pick.id);
    randomHistory.push(pick);
    if(randomHistory.length>100) randomHistory.shift();
    if(randomBack) randomBack.disabled=randomHistory.length<2;
    openRandomItem(pick);
  });

  // ===== แนะนำให้ดู — สุ่มคลิปข้ามคลังจากแคตตาล็อกทั้งหมด (ปุ่มบนหัวเว็บ) =====

  var recoBtn=document.getElementById("recoBtn");
  var recoCard=document.getElementById("recoCard");
  var recoBody=document.getElementById("recoBody");
  var recoPlayBtn=document.getElementById("recoPlay");
  var recoRerollBtn=document.getElementById("recoReroll");
  var recoCloseBtn=document.getElementById("recoClose");
  var RECO_SEEN_LS="gdv_reco_seen", RECO_RECENT_LS="gdv_reco_recent";
  var recoSeen=new Set((function(){ try{ var a=JSON.parse(appApi.lsGet(RECO_SEEN_LS)||"[]"); return Array.isArray(a)?a:[]; }catch(_){ return []; } })());
  var recoRecentIds=(function(){ try{ var a=JSON.parse(appApi.lsGet(RECO_RECENT_LS)||"[]"); return Array.isArray(a)?a:[]; }catch(_){ return []; } })();
  var recoSkipFolders=new Set(); // คลังที่ลิสต์แล้วไม่มีคลิป/ลิงก์ตาย — จำเฉพาะในแท็บนี้
  var recoCurrent=null, recoAbort=null;
  var RECO_RESET_LS="gdv_reco_reset_at", RECO_RESET_MS=7*24*60*60*1000; // ลืมความจำการแนะนำเองทุก 7 วัน
  var recoResetAt=Number(appApi.lsGet(RECO_RESET_LS))||0;

  // รีระบบเอง: พ้นกำหนดแล้วล้าง seen/recent ให้เริ่มแนะนำใหม่สดๆ โดยไม่ต้องกดอะไร
  function recoMaybeAutoReset(){
    const now=Date.now();
    if(recoResetAt&&now-recoResetAt<RECO_RESET_MS) return false;
    recoSeen.clear(); recoRecentIds.length=0;
    recoResetAt=now;
    saveRecoState();
    appApi.lsSet(RECO_RESET_LS,String(now));
    return true;
  }
  recoMaybeAutoReset();

  function recoEsc(s){ return String(s==null?"":s).replace(/[&<>"']/g,function(ch){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]; }); }
  function safeHttpUrl(u){ var s=String(u==null?"":u).trim(); return /^https?:\/\//i.test(s) ? s : ""; }

  function saveRecoState(){
    appApi.lsSet(RECO_SEEN_LS, JSON.stringify(Array.from(recoSeen).slice(-400)));
    appApi.lsSet(RECO_RECENT_LS, JSON.stringify(recoRecentIds.slice(0,50)));
  }

  function recoRememberVideo(id){
    if(!id) return;
    recoSeen.add(id);
    recoRecentIds=[id].concat(recoRecentIds.filter(function(x){return x!==id;})).slice(0,50);
    saveRecoState();
  }

  // pure: เลือกคลังจาก pool (alive แล้ว) — เลี่ยงโฟลเดอร์ที่ว่าง/พัง (skip) กับที่เพิ่งสุ่ม (avoid) ก่อน ค่อย fallback ตามลำดับ
  function recoPickCollection(pool, skipIds, avoidIds){
    if(!pool||!pool.length) return null;
    var skip=new Set(skipIds||[]), avoid=new Set(avoidIds||[]);
    var c=pool.filter(function(x){ return !skip.has(x.id)&&!avoid.has(x.id); });
    if(!c.length) c=pool.filter(function(x){ return !skip.has(x.id); });
    if(!c.length&&skip.size){ skip.clear(); c=pool.filter(function(x){ return !avoid.has(x.id); }); }
    if(!c.length) c=pool.slice();
    return randomPick(c,null);
  }

  // pure: เลือกคลิปจากโฟลเดอร์ — ยังไม่เคยแนะนำก่อน (unseen-first), เลี่ยงที่เพิ่งดูล่าสุด, ครบวงแล้วล้าง seen
  function recoPickVideo(videos, seenSet, recentIds, avoidId){
    if(!videos||!videos.length) return null;
    var seen=seenSet||new Set(), avoid=new Set(recentIds||[]);
    if(avoidId) avoid.add(avoidId);
    var unseen=videos.filter(function(v){ return !seen.has(v.id)&&!avoid.has(v.id); });
    if(!unseen.length) unseen=videos.filter(function(v){ return !avoid.has(v.id); });
    if(!unseen.length){ seen.clear(); if(recentIds) recentIds.length=0; unseen=videos.filter(function(v){ return v.id!==avoidId; }); }
    if(!unseen.length) unseen=videos.slice();
    return randomPick(unseen,null);
  }

  async function recoListVideos(folderId, signal){
    const auth=appApi.authParams();
    if(auth.mode==="none"){ const e=new Error("ต้องลงชื่อเข้าใช้หรือใส่ API Key ก่อน"); e.kind="needauth"; throw e; }
    let collected=[], pageToken=null;
    while(true){
      var safeFolderId = String(folderId || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      let url="https://www.googleapis.com/drive/v3/files?q="+
        encodeURIComponent("'"+safeFolderId+"' in parents and trashed=false and mimeType contains 'video/'")+
        "&orderBy=name&pageSize=200&fields=files(id,name,mimeType,size,thumbnailLink,videoMediaMetadata(width,height)),nextPageToken";
      if(pageToken) url+="&pageToken="+encodeURIComponent(pageToken);
      if(auth.mode==="key"&&appApi.apiKey) url+="&key="+encodeURIComponent(appApi.apiKey);
      const res=await fetch(url,{headers:auth.headers||{},signal:signal});
      if(!res.ok){
        const err=await res.json().catch(function(){ return {}; });
        const failure=new Error((err.error&&err.error.message)||("HTTP "+res.status));
        failure.status=res.status; throw failure;
      }
      const data=await res.json();
      collected=collected.concat(data.files||[]);
      pageToken=data.nextPageToken;
      if(!pageToken) break;
    }
    return collected;
  }

  function recoRenderLoading(){
    if(recoBody) recoBody.innerHTML='<div class="reco-loading">🎲 กำลังสุ่มหาคลิปที่น่าสนใจ…</div>';
    if(recoPlayBtn){ recoPlayBtn.hidden=true; recoPlayBtn.disabled=true; }
    if(recoRerollBtn) recoRerollBtn.disabled=true;
  }

  function recoRenderPick(){
    if(!recoBody) return;
    const v=recoCurrent.video, c=recoCurrent.folder;
    const safeThumb=safeHttpUrl(v.thumbnailLink);
    const thumb=safeThumb
      ?'<div class="reco-media"><img class="reco-thumb" src="'+recoEsc(safeThumb)+'" alt="" referrerpolicy="no-referrer"></div>'
      :'<div class="reco-media reco-media-empty"></div>';
    recoBody.innerHTML=thumb+
      '<div class="reco-name">'+recoEsc(v.name)+'</div>'+
      '<div class="reco-from">จากคลัง '+recoEsc(c.title||c.id)+'</div>';
    const recoImg = recoBody.querySelector ? recoBody.querySelector(".reco-thumb") : null;
    if (recoImg && recoImg.addEventListener) {
      recoImg.addEventListener("error", function () {
        if (recoImg.parentNode && recoImg.parentNode.classList) recoImg.parentNode.classList.add("reco-media-empty");
        if (recoImg.remove) recoImg.remove();
      });
    }
    if(recoPlayBtn){ recoPlayBtn.hidden=false; recoPlayBtn.disabled=false; }
    if(recoRerollBtn) recoRerollBtn.disabled=false;
  }

  function recoRenderFail(err){
    if(!recoBody) return;
    let msg;
    if(err&&err.kind==="needauth") msg="ยังไม่ลงชื่อเข้าใช้และไม่มี API Key — เพิ่มอย่างใดอย่างหนึ่งก่อนถึงจะสุ่มแนะนำได้";
    else if(err&&err.status===401) msg="เซสชันหมดอายุ — ลงชื่อเข้าใช้ใหม่แล้วลองอีกครั้ง";
    else if(err&&err.status===403) msg="สิทธิ์/โควตา API ไม่พอสำหรับคลังนี้ — ลองกดเปลี่ยนอื่นอีกครั้ง";
    else if(err&&err.status===404) msg="คลังในแคตตาล็อกถูกลบไปแล้ว — ลองกดเปลี่ยนอื่นอีกครั้ง";
    else msg="สุ่มไม่สำเร็จ — ลองกดเปลี่ยนอื่นอีกครั้ง";
    recoBody.innerHTML='<div class="reco-error">'+recoEsc(msg)+'</div>';
    if(recoPlayBtn){ recoPlayBtn.hidden=true; recoPlayBtn.disabled=true; }
    if(recoRerollBtn) recoRerollBtn.disabled=false;
  }

  async function recoRoll(){
    if(!recoCard) return;
    if(recoCurrent&&recoCurrent.video) recoRememberVideo(recoCurrent.video.id);
    if(recoAbort) try{ recoAbort.abort(); }catch(_){}
    const ctrl=(typeof AbortController!=="undefined")?new AbortController():null;
    recoAbort=ctrl;
    const signal=ctrl?ctrl.signal:undefined;
    recoCard.hidden=false;
    recoRenderLoading();
    const pool=XBEP_COLLECTION.filter(function(c){ return !c.dead; });
    const prevFolderId=recoCurrent?recoCurrent.folder.id:null;
    const prevVideoId=recoCurrent&&recoCurrent.video?recoCurrent.video.id:null;
    recoCurrent=null;
    let lastErr=null;
    for(let attempt=0;attempt<6;attempt++){
      if(signal&&signal.aborted) return;
      const coll=recoPickCollection(pool,recoSkipFolders,attempt===0?[prevFolderId]:[]);
      if(!coll){ lastErr=new Error("ไม่มีคลังที่เปิดได้ในแคตตาล็อก"); break; }
      try{
        const videos=await recoListVideos(coll.id,signal);
        if(signal&&signal.aborted) return;
        if(!videos.length){ recoSkipFolders.add(coll.id); continue; }
        const video=recoPickVideo(videos,recoSeen,recoRecentIds,prevVideoId);
        if(!video){ recoSkipFolders.add(coll.id); continue; }
        recoCurrent={video:video,folder:coll,list:videos};
        recoRenderPick();
        return;
      }catch(e){
        if(signal&&signal.aborted) return;
        lastErr=e;
        if(e.kind==="needauth"||e.status===401) break; // ปัญหาสิทธิ์รวม — ลองคลังอื่นก็เจอแบบเดิม
        recoSkipFolders.add(coll.id);
      }
    }
    recoRenderFail(lastErr);
  }

  function recoPlayCurrent(){
    if(!recoCurrent||!recoCurrent.video) return;
    recoRememberVideo(recoCurrent.video.id);
    recoCard.hidden=true;
    const api=window.GDVVideo||(window.GDVVideoApi&&window.GDVVideoApi.video);
    if(api&&typeof api.open==="function") api.open(recoCurrent.video.id,recoCurrent.video.name);
    else if(api&&typeof api.openVideo==="function") api.openVideo(recoCurrent.video.id,recoCurrent.video.name);
    else if(appApi.showToast) appApi.showToast("เปิดเครื่องเล่นไม่ได้ — ลองใหม่อีกครั้ง");
  }

  function recoHide(){
    if(recoCard) recoCard.hidden=true;
    if(recoAbort) try{ recoAbort.abort(); }catch(_){}
  }

  if(recoBtn) recoBtn.addEventListener("click", recoRoll);
  if(recoRerollBtn) recoRerollBtn.addEventListener("click", recoRoll);
  if(recoPlayBtn) recoPlayBtn.addEventListener("click", recoPlayCurrent);
  if(recoCloseBtn) recoCloseBtn.addEventListener("click", recoHide);

  // ===== Reco end =====

  // ===== แถวม้วนรายเดือนบนหน้าหลัก (redesign A · round A) =====

  // Pure: เดือนจาก date "d.m.yy" → กลุ่ม "m.yy" เรียงใหม่→เก่า (เทียบปีก่อนแล้วค่อยเทียบเดือน)
  // รายการที่วันที่อ่านไม่ออกไม่เข้ากลุ่มใด
  function monthGroupsOf(items){
    var ABBR=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
    var byKey={};
    (items||[]).forEach(function(c){
      var m=(c.date||"").match(/^\d{1,2}\.(\d{1,2})\.(\d{2,4})$/);
      if(!m) return;
      var mo=parseInt(m[1],10), yy=m[2], key=mo+"."+yy;
      if(!byKey[key]) byKey[key]={month:key,label:(mo>=1&&mo<=12?ABBR[mo-1]+" "+yy:key),count:0,alive:0,items:[]};
      var g=byKey[key];
      g.count++; if(!c.dead) g.alive++;
      g.items.push(c);
    });
    return Object.keys(byKey).map(function(k){ return byKey[k]; }).sort(function(a,b){
      var pa=a.month.split("."), pb=b.month.split(".");
      return (parseInt(pb[1],10)-parseInt(pa[1],10)) || (parseInt(pb[0],10)-parseInt(pa[0],10));
    });
  }
  appApi.monthGroupsOf = monthGroupsOf;

  // เรนเดอร์แถวม้วน — mount #homeShelves ใน index.html · พับคลัง = ซ่อน · idempotent (ทับ innerHTML เดิม)
  // แสดงเฉพาะเดือนที่มี Drive พร้อม (alive > 0) และโชว์เฉพาะรายการที่เปิดได้จริงบนหน้าหลัก
  function renderMonthShelves(){
    var mount=document.getElementById("homeShelves");
    if(!mount) return;
    var groups = localStorage.getItem("gdv_coll_collapsed")==="1"
      ? []
      : monthGroupsOf(XBEP_COLLECTION).filter(function(g){ return g.alive > 0; }).slice(0,6);
    if(!groups.length){ mount.hidden=true; mount.innerHTML=""; return; }
    var html="";
    groups.forEach(function(g){
      var readyItems = g.items.filter(function(c){ return !c.dead; }).slice(0,12);
      if(!readyItems.length) return;
      html+='<div class="shelf-group">'+
        '<div class="shelf-head">'+
          '<h2 class="shelf-month">'+recoEsc(g.label)+'</h2>'+
          '<span class="shelf-count">'+(g.alive===g.count ? "พร้อมครบ "+g.count : "พร้อม "+g.alive+"/"+g.count)+'</span>'+
          '<button type="button" class="shelf-all" data-shelf-all>ดูทั้งหมด ›</button>'+
        '</div>'+
        '<div class="shelf-row">';
      readyItems.forEach(function(c){
        var folderId = c.kind!=="file" ? appApi.extractId(c.url) : null;
        html+='<button type="button" class="shelf-card" data-open="'+recoEsc(c.id)+'">'+
          '<span class="shelf-cover"><span class="file-thumb collection-cover"'+(folderId?' data-folder-cover="'+recoEsc(folderId)+'"':'')+'>'+appApi.genericIconSvg("folder")+'</span></span>'+
          '<span class="shelf-title">'+recoEsc(String(c.title||""))+'</span>'+
          '<span class="shelf-meta"><span class="shelf-dot ok"></span>พร้อม<span class="shelf-date">'+recoEsc(c.date||"")+'</span></span>'+
        '</button>';
      });
      html+='</div></div>';
    });
    mount.innerHTML=html;
    mount.hidden=false;
    appApi.observeFolderCovers(mount);
    // เปิดจากการ์ดใช้ flow เดิมของคลัง — ไม่สร้างเส้นทางเปิดโฟลเดอร์ใหม่
    mount.querySelectorAll("[data-open]").forEach(function(card){
      card.addEventListener("click", function(){
        var item=XBEP_COLLECTION.find(function(x){return x.id===card.getAttribute("data-open")});
        if(item) openCollectionItem(item);
      });
    });
    mount.querySelectorAll("[data-shelf-all]").forEach(function(btn){
      btn.addEventListener("click", function(){
        if (typeof window.GDVSetActiveView === "function") window.GDVSetActiveView("collections", true);
        var target=document.getElementById("collectionsCard");
        if(target) target.scrollIntoView({ block:"start" }); // instant เท่านั้น — smooth scrollIntoView พังใน IAB (บั๊ก 1569bbf)
      });
    });
  }



  

  // Missing days banner

  // Summary is calculated from the current collection above.



  // ===== Mobile 1 — เมนู ⋯ (≤560px) =====
  // At ≤560px the real toolbar controls MOVE (appendChild, no clones — every
  // getElementById binding above keeps working) into the #collMenuPanel rows and
  // the #collRow2 chip strip; at ≥561px they move back into their [data-slot]
  // homes in index.html.
  (function(){
    var panel=document.getElementById("collMenuPanel");
    var menuToggle=document.getElementById("collMenuToggle");
    if(!panel || !menuToggle) return;
    var drawer=document.getElementById("collFilterDrawer");
    var filterRowBtn=document.getElementById("collMenuFilterToggle");
    var MOVERS=["collRandom","collRandomBack","collMobileView","collToggle","collSoloSquirt","collTagSync","collTagSyncStatus","collFilterDrawer"];
    // collSoloSquirt's id sits on the checkbox inside the pill label — the pill is what moves.
    function movableFor(id){
      var el=document.getElementById(id);
      if(el && el.closest && el.closest("label.coll-pill")) el=el.closest("label.coll-pill");
      return el;
    }
    function closeMenu(){ panel.classList.remove("coll-menu-open"); menuToggle.setAttribute("aria-expanded","false"); }
    function applyLayout(mobile){
      MOVERS.forEach(function(id){
        var el=movableFor(id);
        var dst=document.querySelector((mobile ? '[data-menu-slot="' : '[data-slot="') + id + '"]');
        if(el && dst && el.parentNode!==dst) dst.appendChild(el);
      });
      if(!mobile) closeMenu();
    }
    function onMql(e){ applyLayout(e.matches); applyCollapsed(); }
    if(collMobileMql.addEventListener) collMobileMql.addEventListener("change",onMql);
    else if(collMobileMql.addListener) collMobileMql.addListener(onMql);
    applyLayout(collMobileMql.matches);
    menuToggle.addEventListener("click", function(){
      var open=panel.classList.toggle("coll-menu-open");
      menuToggle.setAttribute("aria-expanded",String(open));
    });
    // Outside click closes the ⋯ menu; guarded to mobile width only.
    document.addEventListener("click", function(e){
      if(!collMobileMql.matches || !panel.classList.contains("coll-menu-open")) return;
      if(panel.contains(e.target) || menuToggle.contains(e.target)) return;
      closeMenu();
    });
    // Tapping a row's description activates that row's control.
    panel.addEventListener("click", function(e){
      var row=e.target.closest(".coll-menu-row");
      if(!row || !panel.contains(row)) return;
      var ctrl=row.querySelector("button");
      if(!ctrl || ctrl===e.target || ctrl.contains(e.target)) return;
      ctrl.click();
    });
    // "ตัวเลือกมุมมอง" toggles the real drawer programmatically.
    if(filterRowBtn && drawer){
      filterRowBtn.addEventListener("click", function(){
        drawer.open=!drawer.open;
        if(drawer.open) closeMenu();
      });
      drawer.addEventListener("toggle", function(){ filterRowBtn.setAttribute("aria-expanded",String(!!drawer.open)); });
    }
  })();

  renderChips(); renderQualityChips(); renderContentChips(); render();

})();
