/* 口袋地铁 —— 界面与交互层（多城市运行时） */
(function () {
  'use strict';
  const MC = window.MetroCities;
  let globalProgress = MC.loadGlobal();
  let cityId = globalProgress.currentCity;
  let cityDef = MC.get(cityId) || MC.CITIES[0];
  let D = cityDef.data, P = D.PARAMS;
  let keys = MC.cityKeys(cityId);
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // 启动阶段不写盘：先核对全部存档来源，防止新空档覆盖旧进度（见 recoverFromIDB）
  let CitySim = MetroSim.createForCity(D, keys);
  let sim = new CitySim({ skipInitialSave: true });

  /* ---- 城市标识：统一来自当前城市数据包，新增城市只需配置 CITY.logo / CITY.accent ---- */
  function cityLogoMark() {
    const c = D.CITY || {};
    if (c.logo) return c.logo;
    return '<span class="brand-fallback">' + esc((c.name || '地').charAt(0)) + '</span>';
  }
  function renderCityBrand() {
    const c = D.CITY || {};
    const name = c.logoName || ((c.name || '城市') + '地铁');
    const brand = document.querySelector('.brand');
    if (brand) {
      brand.innerHTML = '<div class="brand-logo' + (c.logoWide ? ' wide' : '') + '">' + cityLogoMark() + '</div><div class="brand-name">' + esc(name) + '</div>';
      brand.title = name + ' · 口袋地铁';
    }
    const ab = document.querySelector('.about-logo');
    if (ab) { ab.innerHTML = cityLogoMark(); ab.classList.toggle('wide', !!c.logoWide); }
    document.documentElement.style.setProperty('--city-accent', c.accent || '#1f9944');
    document.title = '口袋地铁 · ' + (c.name || '深圳');
    // 城市专属 PWA 图标与清单：后续新增城市只需提供 icon-<id>-180/192/512.png 与 manifest-<id>.webmanifest
    const ip = cityId === 'sz' ? 'icon-' : 'icon-' + cityId + '-';
    const mf = 'manifest' + (cityId === 'sz' ? '' : '-' + cityId) + '.webmanifest';
    const at = document.querySelector('link[rel="apple-touch-icon"]'), ic = document.querySelector('link[rel="icon"]'), ml = document.querySelector('link[rel="manifest"]');
    if (at) at.href = ip + '180.png';
    if (ic) ic.href = ip + '192.png';
    if (ml) ml.href = mf;
  }

  /* ---- 多城市：通关解锁、按城独立存档、城市图鉴 ---- */
  let unlockNoticePending = false;
  let _cityChipKey = '';
  let _cityProgCache = {};
  function cityBadge(id) { return globalProgress.badges[id] || (globalProgress.badges[id] = { cleared: false }); }
  // 城市主线完成数：当前城市取运行态；其余城市优先徽章（已通关即满），再退回按城存档（带 1.5s 短缓存，避免主循环频繁解析存档）
  function cityTasksDone(id) {
    if (id === cityId && sim && sim.cityProgress) return sim.cityProgress().tasks;
    const b = globalProgress.badges[id];
    const c = MC.get(id);
    const total = c && c.data && c.data.TASKS ? c.data.TASKS.length : 0;
    if (b && b.cleared) return total;
    const now = Date.now();
    const hit = _cityProgCache[id];
    if (hit && now - hit.at < 1500) return hit.n;
    let n = 0;
    try {
      const raw = window.localStorage.getItem(MC.cityKeys(id).main);
      if (raw) {
        const o = JSON.parse(raw);
        if (o && o.state && o.state.tasks && Array.isArray(o.state.tasks.done)) n = o.state.tasks.done.length;
      }
    } catch (e) { n = 0; }
    _cityProgCache[id] = { n: n, at: now };
    return n;
  }
  function cityDoneOf(id) {
    const c = MC.get(id);
    if (!c || !c.ready || !c.data) return false;
    return cityTasksDone(id) >= c.data.TASKS.length;
  }
  // 解锁链末端：最后解锁的已上线城市。下一城的解锁取决于「最新解锁城市」是否完成全部铺轨主线任务，
  // 而不是当前所在城市——切回已通关的旧城不会绕过最新城市继续解锁。
  function frontierCity() {
    const readyMap = {}; MC.CITIES.forEach(c => { if (c.ready) readyMap[c.id] = c; });
    const chain = (globalProgress.unlocked || []).filter(id => readyMap[id]);
    if (!chain.length) return null;
    const id = chain[chain.length - 1];
    return { id: id, name: readyMap[id].name, def: readyMap[id] };
  }
  // 解锁判定：完成最新解锁城市的全部铺轨主线任务（T1–T9 / C1–C9），且仍有未解锁的已上线城市
  function cityUnlockInfo() {
    const prog = sim.cityProgress ? sim.cityProgress() : { done: false, tasks: 0, totalTasks: D.TASKS.length, stations: 0, totalStations: D.STATIONS_LIST.length, built: false };
    const ready = MC.CITIES.filter(c => c.ready);
    const cands = ready.filter(c => globalProgress.unlocked.indexOf(c.id) < 0);
    const fr = frontierCity();
    const frTotal = fr && fr.def.data && fr.def.data.TASKS ? fr.def.data.TASKS.length : D.TASKS.length;
    const frTasks = fr ? Math.min(cityTasksDone(fr.id), frTotal) : prog.tasks;
    const frontierDone = fr ? cityDoneOf(fr.id) : true;
    return { prog: prog, cands: cands, ready: ready, frontier: fr, frontierDone: frontierDone, frontierTasks: frTasks, frontierTotal: frTotal, canUnlock: frontierDone && cands.length > 0, allUnlocked: frontierDone && cands.length === 0 };
  }
  function checkCityUnlock() {
    const info = cityUnlockInfo();
    if (!info.prog.done) return;
    const b = cityBadge(cityId);
    if (!b.cleared) {
      // 兼容老存档：已通关但徽章未记录时自动补点亮；仅当本城为解锁链末端（最新解锁城市已通关）才补弹选城窗口
      b.cleared = true; b.clearedDay = sim.day; b.boarded = Math.round(sim.cumulative + sim.today.boarded);
      globalProgress.totalBoarded = Math.round((globalProgress.totalBoarded || 0) + b.boarded);
      MC.saveGlobal(globalProgress);
      if (info.canUnlock) unlockNoticePending = true;
    }
    // 主循环调用时若弹窗空闲立即弹出；若正被日报/周报等占用则留给下一帧（解锁弹窗优先，不丢失）
    if (unlockNoticePending && $('modal').hidden) { unlockNoticePending = false; showUnlockCity(); }
  }
  // 主界面城市浮标：常驻显示当前城市与主线进度；可解锁时高亮提示
  function syncCityChip() {
    const chip = $('cityChip'); if (!chip) return;
    const info = cityUnlockInfo();
    const fr = info.frontier;
    const mode = info.canUnlock ? 'unlock' : info.allUnlocked ? 'done' : 'normal';
    const key = [cityId, mode, info.prog.tasks, info.prog.totalTasks, globalProgress.unlocked.length, fr ? fr.id : '', info.frontierDone ? 1 : 0].join('|');
    if (key === _cityChipKey) return;
    _cityChipKey = key;
    chip.className = 'city-chip' + (mode === 'unlock' ? ' can-unlock pulse' : mode === 'done' ? ' all-done' : '');
    if (mode === 'unlock') {
      chip.innerHTML = '<span class="cc-ic">🎉</span><span class="cc-txt"><b>' + esc(D.CITY.name) + '已通关 · 解锁下一城</b><small>点击选择下一座城市</small></span><i class="cc-badge">' + info.cands.length + '</i>';
    } else if (mode === 'done') {
      chip.innerHTML = '<span class="cc-ic">🏙</span><span class="cc-txt"><b>' + esc(D.CITY.name) + ' · 已全解锁</b><small>城市图鉴 · 可自由切换</small></span>';
    } else {
      const sub = !info.cands.length ? '城市图鉴 · 可自由切换' : (fr && fr.id !== cityId ? ('通关 ' + fr.name + ' 解锁下一城') : '城市图鉴 · 通关解锁新城市');
      chip.innerHTML = '<span class="cc-ic">🏙</span><span class="cc-txt"><b>' + esc(D.CITY.name) + ' · 主线 ' + info.prog.tasks + '/' + info.prog.totalTasks + '</b><small>' + sub + '</small></span>';
    }
    chip.hidden = false;
  }
  function openCityEntry() {
    const info = cityUnlockInfo();
    if (info.canUnlock) { showUnlockCity(); return; }
    openSheet('cities');
  }
  async function switchCity(id) {
    const c = MC.get(id);
    if (!c || !c.ready) { toast('该城市仍在筹备中'); return; }
    if (globalProgress.unlocked.indexOf(id) < 0) { toast('完成当前城市全部铺轨任务后即可选择下一座城市'); return; }
    if (id === cityId) { closeSheet(); return; }
    try { sim.save(); flushMirror(); if (cloudDirty) cloudFlush(true); } catch (e) {}
    cityId = id; cityDef = c; D = c.data; P = D.PARAMS;
    keys = MC.cityKeys(id);
    AUTO = keys.main; BACKUP = keys.backup; SNAPS = keys.snaps;
    globalProgress.currentCity = id; MC.saveGlobal(globalProgress);
    CitySim = MetroSim.createForCity(D, keys);
    sim = new CitySim({ skipInitialSave: true });
    bindSimCallbacks();
    try {
      cloudState.code = ''; cloudState.ready = false; cloudState.started = false; cloudState.uploadedOnce = false;
      cloudState.lastError = ''; cloudState.busy = false; cloudPending = null; cloudDirty = false;
      if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
      const u = new URL(location.href); if (u.searchParams.has('save')) { u.searchParams.delete('save'); history.replaceState(null, '', u.pathname + '?' + u.searchParams.toString() + u.hash); }
    } catch (e) {}
    rebuildCityGeometry();
    ui.sheet = null; ui.selStation = D.CITY.startStation || D.LINES[0].stations[0];
    resetCityUiState();
    renderCityBrand();
    _cityChipKey = '';
    _cityProgCache = {};
    unlockNoticePending = false;
    _recoveryDone = false; _recoveryRunning = false;
    recoverFromIDB();
    updateHud(true); fitView(true, true); closeSheet(); syncWeatherChip();
    toast('已切换至 ' + D.CITY.name + ' · ' + (sim.day > 1 ? ('第 ' + sim.day + ' 天') : '新档'), 2400);
  }
  function showUnlockCity() {
    const info = cityUnlockInfo();
    const fr = info.frontier;
    const frName = fr ? fr.name : D.CITY.name;
    const nTotal = info.frontierTotal, nDone = info.frontierTasks, isDone = info.frontierDone;
    const lockedReady = info.cands;
    const ready = info.ready;
    const soon = MC.CITIES.filter(c => !c.ready);
    let h = '<div class="sheet-sub">' + (isDone ? '🎉 恭喜完成 ' + esc(frName) + ' 全部铺轨任务 · 选择下一座城市' : esc(frName) + ' 主线进度 ' + nDone + '/' + nTotal + ' · 完成全部铺轨任务即可解锁下一城') + '</div>';
    h += '<div class="card"><div class="card-name">解锁条件与规则</div><div class="meta">完成最新解锁城市（' + esc(frName) + '）全部 ' + nTotal + ' 条铺轨主线任务（当前 ' + nDone + '/' + nTotal + (isDone ? ' · 已达成' : '') + '），即可从候选池中任选一座已上线城市解锁；已解锁城市可随时回切，但下一城的解锁取决于最新解锁城市的通关进度。</div></div>';
    if (!lockedReady.length) h += '<div class="card"><div class="meta">全部已上线城市均已解锁，可在城市图鉴中自由切换。</div></div>';
    else {
      h += '<div class="sec">选择要解锁的城市 · 已上线 ' + ready.length + ' 座</div><div class="chips">';
      for (const c of lockedReady) h += '<button class="chip active" data-act="unlock-city" data-id="' + c.id + '">' + esc(c.name) + ' · 解锁并进入</button>';
      h += '</div>';
    }
    if (soon.length) h += '<div class="meta" style="margin-top:6px">筹备中：' + soon.map(c => esc(c.name)).join('、') + '（数据制作完成后开放）</div>';
    h += '<button class="btn block soft" data-act="unlock-to-cities" style="margin-top:10px">查看城市图鉴与全部城市</button>';
    h += '<button class="btn block ghost" data-act="close-report" style="margin-top:8px">稍后再选</button>';
    $('modalCard').innerHTML = h; $('modal').hidden = false;
  }
  function renderCities() {
    const info = cityUnlockInfo();
    const fr = info.frontier;
    const frName = fr ? fr.name : D.CITY.name;
    const frTotal = info.frontierTotal, frDone = info.frontierDone, frN = info.frontierTasks;
    let h = '<div class="sheet-sub">城市图鉴 · 已解锁 ' + globalProgress.unlocked.length + ' / ' + MC.CITIES.length + ' 座 · 各城进度与存档独立</div>';
    h += '<div class="card"><div class="card-row"><div class="card-name">累计运送乘客</div><span class="pill blue">' + fm(globalProgress.totalBoarded || 0) + ' 人次</span></div>';
    h += '<div class="meta">解锁条件：完成最新解锁城市（' + esc(frName) + '）全部 ' + frTotal + ' 条铺轨主线任务 · ' + esc(frName) + ' 主线进度 ' + frN + '/' + frTotal + (frDone ? ' · 已通关' : '') + '。切换查看其它已解锁城市不影响解锁进度。</div></div>';
    if (info.canUnlock) h += '<button class="btn block big" data-act="open-unlock" style="margin-bottom:8px">解锁下一座城市 · 由你选择</button>';
    else if (!frDone) {
      const left = Math.max(0, frTotal - frN);
      h += '<div class="card"><div class="meta">' + (fr && fr.id !== cityId
        ? '下一城解锁需先完成最新解锁城市 ' + esc(frName) + ' 的主线铺轨任务（还剩 ' + left + ' 条）。请在下方切换到 ' + esc(frName) + ' 继续铺轨，切回已通关城市不会解锁新城市。'
        : '继续完成 ' + esc(frName) + ' 主线铺轨任务（还剩 ' + left + ' 条），完成后回到这里或点击主界面左上角城市浮标即可解锁下一城。') + '</div></div>';
    }
    for (const c of MC.CITIES) {
      const unlocked = globalProgress.unlocked.indexOf(c.id) >= 0;
      const b = globalProgress.badges[c.id] || {};
      const cur = c.id === cityId;
      const canUnlockThis = !unlocked && c.ready && frDone;
      const isFrontier = !!fr && fr.id === c.id;
      const nTask = c.data && c.data.TASKS ? c.data.TASKS.length : frTotal;
      h += '<div class="card"><div class="card-row"><div class="card-name">' + esc(c.name) + (cur ? ' <span class="pill on">当前</span>' : unlocked ? ' <span class="pill blue">已解锁</span>' : ' <span class="pill off">' + (c.ready ? (canUnlockThis ? '可解锁' : '待解锁') : '筹备中') + '</span>') + '</div>';
      if (unlocked && c.ready && !cur) h += '<button class="btn soft small" data-act="switch-city" data-id="' + c.id + '">切换</button>';
      else if (canUnlockThis) h += '<button class="btn small" data-act="unlock-city" data-id="' + c.id + '">解锁并进入</button>';
      let meta;
      if (!c.ready) meta = ' · 数据制作中，后续开放';
      else if (b.cleared) meta = ' · 徽章已点亮（第 ' + b.clearedDay + ' 天通关，累计 ' + fm(b.boarded || 0) + ' 人次）';
      else if (unlocked) {
        const n = Math.min(cityTasksDone(c.id), nTask);
        meta = isFrontier ? ' · 最新解锁 · 主线 ' + n + '/' + nTask + '（通关后解锁下一城）' : ' · 主线 ' + n + '/' + nTask + '（可随时回切）';
      } else if (canUnlockThis) meta = ' · 最新解锁城市已通关，可立即解锁';
      else meta = ' · 需先完成最新解锁城市 ' + esc(frName) + ' 全部 ' + frTotal + ' 条主线铺轨任务';
      h += '</div><div class="meta">' + esc(c.logoName || (c.name + '地铁')) + meta + '</div></div>';
    }
    h += '<button class="btn block ghost" data-act="close-sheet" style="margin-top:6px">返回</button>';
    return h;
  }
  window.__metro = { get sim() { return sim; }, get view() { return view; }, get D() { return D; }, get elev() { return D.ELEVATED_SEGS || []; }, get ui() { return ui; }, get audio() { return AudioBox; }, get weatherFx() { return WeatherFX; }, get weatherAudio() { return WeatherAudio; }, get mailDigest() { return mailDigest; }, get cityId() { return cityId; }, get cityDef() { return cityDef; }, get keys() { return keys; }, get globalProgress() { return globalProgress; }, renderCityBrand, switchCity, checkCityUnlock, showUnlockCity, renderCities, openCityEntry, cityUnlockInfo, syncCityChip, cloudCodeKey, updateHud };

  let AUTO = keys.main, BACKUP = keys.backup, SNAPS = keys.snaps;
  function idbKeys() { return { autosave: keys.idb + 'autosave', snapshot_best: keys.idb + 'snapshot_best', snaps: [1, 2, 3].map(i => keys.idb + 'snap' + i) }; }
  function idbBootKeys() { const k = idbKeys(); return [k.autosave, k.snapshot_best]; }
  function idbAllKeys() { const k = idbKeys(); return [k.autosave, k.snapshot_best].concat(k.snaps); }
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  /* ---- 无感知自动存档：主档 + 备份 + 3 份进度单调快照 + IndexedDB 镜像/最佳快照 ---- */
  const SaveDB = (function () {
    const DB_NAME = 'pmetro_store', STORE = 'kv';
    let dbp = null;
    function open() {
      if (!('indexedDB' in window)) return Promise.reject(new Error('no-idb'));
      if (!dbp) dbp = new Promise(function (res, rej) {
        let done = false;
        const tm = setTimeout(function () { if (!done) { done = true; rej(new Error('idb-timeout')); } }, 4000);
        const settle = function (ok, val) { if (done) return; done = true; clearTimeout(tm); ok ? res(val) : rej(val); };
        try {
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = function () { try { req.result.createObjectStore(STORE); } catch (e) {} };
          req.onsuccess = function () {
            const db = req.result;
            try { db.onversionchange = function () { db.close(); dbp = null; }; } catch (e) {}
            try { db.onclose = function () { dbp = null; }; } catch (e) {}
            settle(true, db);
          };
          req.onerror = function () { settle(false, req.error || new Error('idb-open')); };
          req.onblocked = function () { settle(false, new Error('idb-blocked')); };
        } catch (e) { settle(false, e); }
      }).catch(function (e) { dbp = null; throw e; });
      return dbp;
    }
    function put(key, val) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          try {
            const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(val, key);
            tx.oncomplete = function () { res(true); }; tx.onerror = function () { rej(tx.error); }; tx.onabort = function () { rej(tx.error); };
          } catch (e) { rej(e); }
        });
      }).catch(function () { return false; });
    }
    function get(key) {
      return getStrict(key).catch(function () { return null; });
    }
    function getStrict(key) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          try { const tx = db.transaction(STORE, 'readonly'); const rq = tx.objectStore(STORE).get(key); rq.onsuccess = function () { res(rq.result == null ? null : rq.result); }; rq.onerror = function () { rej(rq.error || new Error('idb-get')); }; } catch (e) { rej(e); }
        });
      });
    }
    function del(key) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = function () { res(true); }; tx.onerror = function () { rej(tx.error); }; } catch (e) { rej(e); }
        });
      }).catch(function () { return false; });
    }
    return { open: open, put: put, get: get, getStrict: getStrict, del: del };
  })();
  let _booting = true, _recoveryDone = false, _recoveryRunning = false, _idbTimer = null, _idbPending = null, _snapPending = null, _warnedStorage = false;
  // IndexedDB 镜像写入同样做进度单调保护：只在没有旧镜像或新进度不低于旧镜像时才覆盖，
  // 防止冷启动/空档/半截档把更完整的旧镜像盖掉；读取旧镜像失败时宁可不写，避免误覆盖未知进度的旧档。
  function putIfBetter(key, json) {
    const nr = MetroSim.saveRank(json); if (nr[0] < 0) return Promise.resolve(false);
    return SaveDB.getStrict(key).then(function (old) {
      if (typeof old === 'string' && MetroSim.rankCmp(MetroSim.saveRank(old), nr) >= 0) return false;
      return SaveDB.put(key, json).then(function (ok) { return !!ok; });
    }).catch(function () { return false; });
  }
  function saveBestSnapshot(json) { putIfBetter(idbKeys().snapshot_best, json); }
  function flushMirror() {
    _idbTimer = null;
    const j = _idbPending; _idbPending = null;
    if (j) putIfBetter(idbKeys().autosave, j);
    const s = _snapPending; _snapPending = null;
    if (s) saveBestSnapshot(s);
  }
  function bindSimCallbacks() {
  sim.onSave = function (json) {
    _idbPending = json;
    if (!_booting && !_idbTimer) _idbTimer = setTimeout(flushMirror, 250);
    cloudSchedule(json);
  };
  sim.onSaveSnapshot = function (json) {
    _snapPending = json;
    if (_booting) return;
    saveBestSnapshot(json);
  };
  sim.onSaveError = function () {
    if (_warnedStorage) return; _warnedStorage = true;
    setTimeout(function () { try { toast('当前浏览器无法写入本地存储（无痕模式或存储受限），进度可能无法保留，建议退出无痕模式', 3600); } catch (e) {} }, 0);
  };
  }
  bindSimCallbacks();
  // 汇总所有存档来源，按「已铺通区间 → 天数 → 交路 → 列车 → 保存时间」排序，取进度最完整且可正常读取的一份
  function localCandidates() {
    const out = [];
    const push = (tag, raw) => { if (typeof raw === 'string' && raw) out.push({ tag: tag, raw: raw, rank: MetroSim.saveRank(raw) }); };
    push('自动存档', LS.get(AUTO)); push('自动备份', LS.get(BACKUP));
    SNAPS.forEach((k, i) => push('进度快照 ' + (i + 1), LS.get(k)));
    return out;
  }
  function readIDB(keys) {
    if (!('indexedDB' in window)) return Promise.resolve([]);
    return Promise.all(keys.map(k => SaveDB.get(k).then(raw => ({
      tag: k === 'autosave' ? '本地数据库镜像' : ('本地数据库·' + k),
      raw: raw, rank: typeof raw === 'string' ? MetroSim.saveRank(raw) : [-1, -1, -1],
    }))));
  }
  function applyBestCandidate(list, quiet) {
    const curRank = MetroSim.saveRank(sim.serialize());
    const sorted = list.filter(x => x.rank[0] >= 0 && MetroSim.rankCmp(x.rank, curRank) > 0)
      .sort((a, b) => MetroSim.rankCmp(b.rank, a.rank));
    for (const cand of sorted) {
      try {
        sim.loadState(cand.raw); sim.save();
        updateHud(true); fitView(false, true); if (ui.sheet) renderSheet();
        if (!quiet) toast('已从' + cand.tag + '恢复进度 · 第 ' + sim.day + ' 天', 2600);
        return true;
      } catch (e) { sim.reset(true); } // 该候选损坏：回到干净态再试下一份
    }
    return false;
  }
  // 启动核对：主档有效时立即放行常规自动保存，再异步比对 IndexedDB；主档缺失/损坏时先等待镜像恢复。
  // 关键：读取 IndexedDB 失败/超时时不初始化空档覆盖，并继续在后台重试；确认本地与镜像都没有存档后才写入新档。
  function recoverFromIDB() {
    if (_recoveryDone || _recoveryRunning) return;
    _recoveryRunning = true;
    if ('indexedDB' in window) SaveDB.open().catch(function () {}); // 预热本地数据库连接，缩短冷启动恢复耗时
    const local = localCandidates();
    const fastBoot = sim._loadInfo === 'main' && local.length > 0;
    if (fastBoot) { _booting = false; _recoveryDone = true; _recoveryRunning = false; try { cloudStart(); } catch (e) {} }
    if (!('indexedDB' in window)) {
      _booting = false; _recoveryDone = true; _recoveryRunning = false;
      if (!localCandidates().length) sim.save();
      try { cloudStart(); } catch (e) {}
      return;
    }
    // 最多阻塞写盘 2.5 秒；即使超时放行，后续镜像读到更高进度时仍会用 applyBestCandidate 接回（rank 单调 + putIfBetter 兜底）
    const release = setTimeout(function () { _booting = false; }, 2500);
    let tries = 0;
    const attempt = function () {
      Promise.all(idbBootKeys().map(k => SaveDB.getStrict(k).then(raw => ({
        tag: k === 'autosave' ? '本地数据库镜像' : ('本地数据库·' + k),
        raw: raw == null ? null : raw, rank: typeof raw === 'string' ? MetroSim.saveRank(raw) : [-1, -1, -1],
      })))).then(function (idb) {
        clearTimeout(release);
        const idbHave = idb.some(x => typeof x.raw === 'string');
        try { applyBestCandidate(local.concat(idb.filter(x => typeof x.raw === 'string')), false); } catch (e) {}
        if (!localCandidates().length && !idbHave) { try { sim.save(); } catch (e) {} }
        _booting = false; _recoveryDone = true; _recoveryRunning = false;
        try { flushMirror(); } catch (e) {}
        try { cloudStart(); } catch (e) {}
      }).catch(function () {
        tries++;
        if (tries < 6) { setTimeout(attempt, 900); return; } // 冷启动慢/被阻塞：继续等待并重试，期间不写空档
        clearTimeout(release); _booting = false; _recoveryRunning = false; // 保留待恢复标记：页面回到前台/重新可见时再尝试；putIfBetter 保证不覆盖更高进度镜像
        try { cloudStart(); } catch (e) {}
      });
    };
    attempt();
  }
  function scanAndRecover() {
    readIDB(idbAllKeys()).then(function (idb) {
      const all = localCandidates().concat(idb.filter(x => typeof x.raw === 'string'));
      const ok = applyBestCandidate(all, false);
      if (!ok) toast('已检查全部存档：当前即为最完整进度（第 ' + sim.day + ' 天）', 2000);
      renderSheet();
    });
  }

  /* ---- 云端存档：随机「同步码」（能力码）+ 同源云数据库 RPC ----
   * iOS Safari 会在长期未访问/清理缓存/无痕模式下清除本地存储，云端存档码可跨浏览器、跨设备找回进度：
   * 本地仍为主档（无感知自动保存），每次存档另外在 30 秒内（重要进度 2.5 秒内、切后台时立即）上传云端；
   * 启动时若云端进度更完整则自动接上；也可在「存档与备份」输入同步码或打开恢复链接（?save=CODE）恢复。 */
  const CLOUD_CFG = {
    endpoint: 'https://beijing-metro-sim-05690.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_93myRV6Cu7OFUbwZfMpISL_XznjfpOB7VNHytW9s3RJvypMoI8V0swI',
  };
  // 同步码按城市隔离：深圳保留旧键以兼容老玩家，新城市使用独立键
  function cloudCodeKey() { return keys.idb ? 'pmetro.cloud.code.' + cityId : 'pmetro.cloud.code'; }
  const CLOUD_CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
  const CLOUD_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cloudState = { client: null, code: '', ready: false, busy: false, started: false, lastSync: 0, lastError: '', cloudMeta: null, lastPushRank: null, uploadedOnce: false, fromUrl: false };
  let cloudTimer = null, cloudDue = 0, cloudPending = null, cloudDirty = false;

  function cloudAvailable() {
    return typeof WorkBuddyCloud !== 'undefined' && location.protocol === 'https:' && location.origin === CLOUD_CFG.endpoint;
  }
  function cloudClient() {
    if (cloudState.client) return cloudState.client;
    if (!cloudAvailable()) return null;
    try {
      cloudState.client = WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: CLOUD_CFG.endpoint, oauthRelayBaseUrl: CLOUD_CFG.oauthRelayBaseUrl, publishableKey: CLOUD_CFG.publishableKey,
      });
    } catch (e) { cloudState.client = null; cloudState.lastError = String((e && e.message) || e); }
    return cloudState.client;
  }
  function normalizeCloudCode(raw) {
    const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.length !== 12) return '';
    const c = s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
    return CLOUD_CODE_RE.test(c) ? c : '';
  }
  function newCloudCode() {
    const buf = new Uint8Array(12); let out = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
    else for (let i = 0; i < 12; i++) buf[i] = Math.floor(Math.random() * 256);
    for (let i = 0; i < 12; i++) out += CLOUD_CODE_ALPHABET[buf[i] % CLOUD_CODE_ALPHABET.length];
    return out.slice(0, 4) + '-' + out.slice(4, 8) + '-' + out.slice(8, 12);
  }
  function cloudUrlCode() {
    try { return normalizeCloudCode(new URLSearchParams(location.search).get('save')); } catch (e) { return ''; }
  }
  function cloudSetUrlCode(code) {
    try { const u = new URL(location.href); if (u.searchParams.get('save') === code) return; u.searchParams.set('save', code); history.replaceState(null, '', u.pathname + '?' + u.searchParams.toString() + u.hash); } catch (e) {}
  }
  function cloudRestoreLink() {
    try { const u = new URL(location.href); if (cloudState.code) u.searchParams.set('save', cloudState.code); return u.toString(); } catch (e) { return location.href; }
  }
  function cloudValidSave(raw) {
    try { const probe = new CitySim({ loadSave: false, skipInitialSave: true }); probe.loadState(raw); return true; } catch (e) { return false; }
  }
  // 存档 JSON 约 90–160KB，上传前用浏览器内置 gzip 压缩再 base64（通常缩到约 1/8）；旧版 Safari 无 CompressionStream 时自动回落明文
  function bytesToB64(u8) { let s = ''; const CH = 0x8000; for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + CH))); return btoa(s); }
  function b64ToBytes(b64) { const bin = atob(b64); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  async function cloudEncode(json) {
    try {
      if (typeof CompressionStream !== 'undefined') {
        const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
        const b64 = bytesToB64(new Uint8Array(await new Response(stream).arrayBuffer()));
        if (b64.length + 4 < json.length) return 'gz1:' + b64;
      }
    } catch (e) {}
    return json;
  }
  async function cloudDecode(payload) {
    if (typeof payload === 'string' && payload.indexOf('gz1:') === 0) {
      if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压云端存档');
      const stream = new Blob([b64ToBytes(payload.slice(4))]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).text();
    }
    return payload;
  }
  async function cloudFetch(code) {
    const c = cloudClient(); if (!c) return { ok: false, error: '云端同步不可用' };
    try {
      const { data, error } = await c.database.rpc('metro_save_get', { p_code: code });
      if (error) return { ok: false, error: String(error.message || error.code || error) };
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || typeof row.payload !== 'string') return { ok: true, row: null };
      const payload = await cloudDecode(row.payload);
      return { ok: true, row: { payload: payload, built: Number(row.built) || 0, day: Number(row.day) || 1, savedAt: Number(row.saved_at) || 0, updatedAt: row.updated_at || '' } };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function cloudUpload(code, json) {
    const c = cloudClient(); if (!c) return { ok: false, error: '云端同步不可用' };
    const r = MetroSim.saveRank(json);
    try {
      const payload = await cloudEncode(json);
      const { data, error } = await c.database.rpc('metro_save_put', { p_code: code, p_payload: payload, p_built: r[0], p_day: r[1], p_saved_at: r[2] });
      if (error) return { ok: false, error: String(error.message || error.code || error) };
      const out = Array.isArray(data) ? data[0] : data;
      return { ok: true, res: out || null };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function cloudSameCity(raw) {
    try { const j = JSON.parse(raw); return !j.city || j.city === cityId; } catch (e) { return false; }
  }
  async function cloudAdopt(row, quiet) {
    if (!row || typeof row.payload !== 'string') return false;
    if (!cloudSameCity(row.payload)) { toast('该同步码属于其他城市，请先在对应城市使用', 2400); return false; }
    if (!cloudValidSave(row.payload)) return false;
    const cur = MetroSim.saveRank(sim.serialize());
    const cr = MetroSim.saveRank(row.payload);
    if (cr[0] < 0 || MetroSim.rankCmp(cr, cur) <= 0) return false;
    try {
      const backup = sim.serialize();
      sim.loadState(row.payload); sim.save();
      cloudState.lastPushRank = cr;
      cloudState.cloudMeta = { day: row.day, built: row.built, savedAt: row.savedAt };
      updateHud(true); fitView(false, true); if (ui.sheet) renderSheet();
      if (!quiet) toast('已从云端存档恢复 · 第 ' + sim.day + ' 天', 2600);
      return true;
    } catch (e) { try { sim.loadState(backup); sim.save(); } catch (e2) {} return false; }
  }
  async function cloudPushInner() {
    if (!cloudState.ready || !cloudState.code) return false;
    const json = cloudPending || sim.serialize();
    const rank = MetroSim.saveRank(json);
    cloudDirty = false;
    const r = await cloudUpload(cloudState.code, json);
    if (!r.ok) { cloudState.lastError = r.error || '上传失败'; return false; }
    cloudState.lastError = '';
    cloudState.lastSync = Date.now();
    const res = r.res || {};
    if (res.kept === 'cloud') {
      // 云端已有更完整进度：拉回并采用（不覆盖云端）
      cloudState.cloudMeta = { day: Number(res.day) || 0, built: Number(res.built) || 0, savedAt: Number(res.saved_at) || 0 };
      const row = await cloudFetch(cloudState.code);
      if (row.ok && row.row) await cloudAdopt(row.row, false);
      return true;
    }
    cloudState.cloudMeta = { day: rank[1], built: rank[0], savedAt: rank[2] };
    cloudState.lastPushRank = rank; cloudState.uploadedOnce = true;
    return true;
  }
  async function cloudReconcile(boot) {
    if (!cloudState.ready || !cloudState.code || cloudState.busy) return;
    cloudState.busy = true;
    try {
      const row = await cloudFetch(cloudState.code);
      if (!row.ok) { cloudState.lastError = row.error || '读取失败'; return; }
      if (row.row && !cloudSameCity(row.row.payload)) { cloudState.lastError = '该同步码属于其他城市'; return; }
      if (row.row && cloudValidSave(row.row.payload)) {
        cloudState.cloudMeta = { day: row.row.day, built: row.row.built, savedAt: row.row.savedAt };
        const curRank = MetroSim.saveRank(sim.serialize());
        const cr = MetroSim.saveRank(row.row.payload);
        if (MetroSim.rankCmp(cr, curRank) > 0) {
          const okAdopt = await cloudAdopt(row.row, !boot);
          if (okAdopt) { cloudState.lastError = ''; cloudState.lastSync = Date.now(); cloudDirty = false; return; }
        }
      }
      await cloudPushInner();
    } catch (e) { cloudState.lastError = String((e && e.message) || e); }
    finally { cloudState.busy = false; renderSaveIfOpen(); if (cloudDirty) { try { cloudSchedule(cloudPending || sim.serialize()); } catch (e) {} } }
  }
  function cloudSchedule(json) {
    if (!cloudState.ready || !cloudState.code || _booting) return;
    cloudPending = json; cloudDirty = true;
    const nr = MetroSim.saveRank(json), lr = cloudState.lastPushRank;
    const important = !lr || nr[0] !== lr[0] || nr[1] !== lr[1]; // 新铺通区间或进入新一天：尽快上传
    const wait = important ? 2500 : 30000;
    const now = Date.now();
    if (cloudTimer && !(important && cloudDue - now > wait)) return;
    if (cloudTimer) clearTimeout(cloudTimer);
    cloudDue = now + wait;
    cloudTimer = setTimeout(function () { cloudTimer = null; cloudTick(); }, wait);
  }
  function cloudTick() { if (!cloudDirty && cloudState.uploadedOnce) return; cloudFlush(false); }
  function cloudFlush(force) {
    if (!cloudState.ready || !cloudState.code) return;
    if (cloudState.busy) { if (force) cloudDirty = true; return; }
    if (!cloudDirty && !force) return;
    cloudState.busy = true;
    Promise.resolve().then(function () { return cloudPushInner(); }).catch(function (e) { cloudState.lastError = String((e && e.message) || e); }).then(function () {
      cloudState.busy = false; renderSaveIfOpen();
      if (cloudDirty) { try { cloudSchedule(cloudPending || sim.serialize()); } catch (e) {} }
    });
  }
  function cloudStart() {
    if (cloudState.started || cloudState.ready) return;
    if (!cloudAvailable() || !cloudClient()) return;
    cloudState.started = true;
    const urlCode = cloudUrlCode();
    let code = urlCode || normalizeCloudCode(LS.get(cloudCodeKey()));
    if (!code) code = newCloudCode();
    cloudState.code = code; cloudState.fromUrl = !!urlCode;
    LS.set(cloudCodeKey(), code); cloudSetUrlCode(code);
    cloudState.ready = true;
    cloudReconcile(true).then(function () {
      if (cloudState.uploadedOnce && !cloudState.fromUrl) renderSaveIfOpen();
    }).catch(function () {});
  }
  async function cloudRestoreByCode(code) {
    if (!cloudAvailable()) { toast('云端同步仅在线发布版可用'); return; }
    cloudState.busy = true;
    try {
      const r = await cloudFetch(code);
      if (!r.ok) { toast('读取云端失败：' + (r.error || '网络异常')); return; }
      if (!r.row) { toast('同步码 ' + code + ' 暂无云端存档'); return; }
      if (!cloudSameCity(r.row.payload)) { toast('该同步码属于其他城市，请切换到对应城市后恢复', 2600); return; }
      if (!cloudValidSave(r.row.payload)) { toast('云端存档无效或已损坏，未做改动'); return; }
      const cur = MetroSim.saveRank(sim.serialize()), cr = MetroSim.saveRank(r.row.payload);
      if (MetroSim.rankCmp(cr, cur) <= 0) {
        toast('云端进度（第 ' + r.row.day + ' 天 · 已铺 ' + r.row.built + ' 段）不早于本机，已保留本机更完整进度', 2600);
        return;
      }
      if (!window.confirm('从云端恢复将覆盖本机当前进度（云端：第 ' + r.row.day + ' 天 · 已铺 ' + r.row.built + ' 段）。\n确认继续？')) return;
      cloudState.code = code; LS.set(cloudCodeKey(), code); cloudSetUrlCode(code);
      try { sim.loadState(r.row.payload); sim.save(); } catch (e) { toast('云端存档读取失败'); return; }
      cloudState.cloudMeta = { day: r.row.day, built: r.row.built, savedAt: r.row.savedAt };
      cloudState.lastPushRank = cr; cloudState.lastError = ''; cloudState.lastSync = Date.now(); cloudState.uploadedOnce = true;
      updateHud(true); fitView(false, true); renderSheet();
      toast('已从云端恢复 · 第 ' + sim.day + ' 天', 2600);
    } catch (e) { toast('云端恢复失败：' + ((e && e.message) || e)); }
    finally { cloudState.busy = false; renderSaveIfOpen(); }
  }
  function copyText(text) {
    return new Promise(function (resolve) {
      const legacy = function () {
        try {
          const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
          document.body.appendChild(ta); ta.focus(); ta.select(); try { ta.setSelectionRange(0, text.length); } catch (e) {}
          const ok = document.execCommand('copy'); ta.remove(); return !!ok;
        } catch (e) { return false; }
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(legacy()); }); return; }
      } catch (e) {}
      resolve(legacy());
    });
  }
  function renderSaveIfOpen() {
    if (ui.sheet !== 'save') return;
    const ae = document.activeElement; if (ae && ae.id === 'cloudCodeInput') return;
    const sc = document.getElementById('sheetBody'); const st = sc ? sc.scrollTop : 0;
    try { renderSheet(); } catch (e) {}
    const sc2 = document.getElementById('sheetBody'); if (sc2 && st) sc2.scrollTop = st;
  }
  window.__metroCloud = { state: cloudState, available: cloudAvailable, restore: cloudRestoreByCode, flush: cloudFlush, start: cloudStart };

  /* ---------------- 工具函数 ---------------- */
  function fm(v) {
    v = Math.round(v); const a = Math.abs(v);
    if (a >= 1e8) return (v / 1e8).toFixed(a >= 1e9 ? 2 : 1).replace(/\.0+$/, '') + ' 亿';
    if (a >= 1e4) {
      const w = Math.round(v / 1e4);
      if (Math.abs(w) >= 10000) return (v / 1e8).toFixed(2).replace(/\.?0+$/, '') + ' 亿';
      return w.toLocaleString('en-US') + ' 万';
    }
    return v.toLocaleString('en-US');
  }
  function money(v) { return '¥' + fm(v); }
  function pc(v) { return Math.round(v * 100) + '%'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function lineTag(id) { const L = sim.line(id); return '<span class="line-tag" style="background:' + L.color + '">' + L.name + ' ' + L.nick + '</span>'; }
  function compass(from, to) {
    const a = D.STATIONS[from], b = D.STATIONS[to];
    const deg = Math.atan2(b.lat - a.lat, b.lng - a.lng) * 180 / Math.PI;
    const names = ['东', '东北', '北', '西北', '西', '西南', '南', '东南'];
    return names[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
  }
  function totalInvest() { let s = sim.today.invest || 0; for (const h of sim.history) s += h.invest || 0; return s; }
  function totalSubsidy() { let s = sim.today.subsidy || 0; for (const h of sim.history) s += h.subsidy || 0; return s; }
  let toastTimer = null;
  function toast(msg, ms) {
    const el = $('toast'); el.textContent = msg; el.classList.toggle('long', String(msg).length > 24); el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms || 1800);
  }
  // 通知队列：每日任务 / 成就 / 城市事件等系统消息排队逐条弹出，避免同帧互相覆盖
  const _noteQueue = []; let _noteBusy = false;
  function notify(msg, ms, sfxKind) {
    _noteQueue.push({ msg, ms: ms || 2600, sfx: sfxKind || '' });
    if (_noteQueue.length > 5) _noteQueue.splice(0, _noteQueue.length - 5);
    pumpNotes();
  }
  function pumpNotes() {
    if (_noteBusy || !_noteQueue.length) return;
    const n = _noteQueue.shift(); _noteBusy = true;
    if (n.sfx) AudioBox.sfx(n.sfx);
    toast(n.msg, n.ms);
    setTimeout(() => { _noteBusy = false; pumpNotes(); }, Math.min(n.ms, 3200) + 200);
  }

  /* ---------------- 背景音乐：5 首 Web Audio 原生合成曲目 ---------------- */
  const MUSIC_TRACKS = [
    {
      name: '晨间通勤', style: '轻快电子 · 96 BPM', desc: '明亮木琴与轻快鼓点，像清晨首班车驶出罗湖。', bpm: 96,
      chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]],
      pad: 'warm', padVol: 0.9,
      lead: { type: 'marimba', dur: 1.8, vol: 1.0, notes: [
        72, null, 76, null, 79, null, null, 76, 74, null, 72, null, 76, null, null, null,
        69, null, 72, null, 76, null, null, 72, 71, null, 74, null, 72, null, null, null,
        72, null, 76, null, 79, null, 81, null, 79, 76, null, 74, 72, null, 76, null,
        74, null, 76, null, 79, null, 76, null, 72, null, null, 67, 72, null, null, null
      ] },
      bass: { steps: [0, 6, 8, 12], offs: [0, 0, 7, 0], dur: 2.4 },
      drums: {
        kick: [0.9, 0, 0, 0, 0, 0, 0, 0.5, 0.85, 0, 0, 0, 0, 0, 0, 0],
        snare: [0, 0, 0, 0, 0.55, 0, 0, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.15],
        hat: [0.3, 0, 0.18, 0, 0.3, 0, 0.2, 0, 0.3, 0, 0.18, 0, 0.3, 0, 0.22, 0.2]
      }
    },
    {
      name: '都市脉搏', style: 'Lo-fi 律动 · 88 BPM', desc: '慵懒电钢与松弛鼓点，写高峰通勤的都市节拍。', bpm: 88,
      chords: [[50, 53, 57, 60], [46, 50, 53, 57], [43, 46, 50, 53], [45, 49, 52, 55]],
      pad: 'warm', padVol: 0.55,
      keys: { type: 'epiano', steps: [0, 6, 10, 14], dur: 3.2, vol: 0.8 },
      lead: { type: 'epiano', dur: 2.2, vol: 0.9, notes: [
        62, null, null, 65, null, 69, null, null, 67, null, 65, null, 62, null, null, null,
        60, null, null, 62, null, 65, null, null, 64, null, 62, null, 60, null, null, null,
        62, null, null, 65, null, 69, null, 72, 70, null, 69, null, 65, null, null, null,
        67, null, 65, null, 62, null, null, null, 60, null, 62, null, 65, null, null, null
      ] },
      bass: { steps: [0, 7, 10], offs: [0, 0, 7], dur: 2.6 },
      drums: {
        kick: [1, 0, 0, 0, 0, 0, 0.55, 0, 0.85, 0, 0, 0, 0, 0, 0.35, 0],
        snare: [0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0, 0.62, 0, 0, 0],
        hat: [0.26, 0, 0.12, 0.16, 0.24, 0, 0.12, 0.18, 0.26, 0, 0.12, 0.16, 0.24, 0, 0.14, 0.2]
      }
    },
    {
      name: '深南夜行', style: '合成器浪潮 · 76 BPM', desc: '暖色合成垫与琶音，深南大道晚风与霓虹。', bpm: 76,
      chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 64]],
      pad: 'night', padVol: 1.0,
      arp: { type: 'pluck', pat: [0, -1, 2, 1, 3, -1, 2, 1, 0, -1, 2, 1, 3, 2, -1, 1], dur: 1.8, vol: 0.9, oct: 12 },
      lead: { type: 'pluck', dur: 3.2, vol: 0.6, notes: [
        76, null, null, null, null, null, 74, null, 72, null, null, null, null, null, 76, null,
        74, null, null, null, null, null, 72, null, 69, null, null, null, null, null, null, null,
        67, null, null, null, 72, null, 76, null, 79, null, null, null, 76, null, 74, null,
        72, null, null, null, null, null, null, null, 69, null, 67, null, 72, null, null, null
      ] },
      bass: { steps: [0, 4, 8, 12], offs: [0, 0, 7, 7], dur: 2.0 },
      drums: {
        kick: [0.9, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0, 0, 0.35, 0, 0, 0],
        snare: [0, 0, 0, 0, 0.58, 0, 0, 0, 0, 0, 0, 0, 0.62, 0, 0, 0],
        hat: [0.16, 0, 0.18, 0, 0.16, 0, 0.2, 0, 0.16, 0, 0.18, 0, 0.16, 0, 0.22, 0.2]
      }
    },
    {
      name: '海滨微风', style: '氛围钢琴 · 68 BPM', desc: '钢琴分解和弦与柔和铺底，像深圳湾的松弛海风。', bpm: 68,
      chords: [[53, 57, 60, 64], [50, 53, 57, 60], [46, 50, 53, 57], [48, 52, 55, 59]],
      pad: 'soft', padVol: 0.85,
      arp: { type: 'piano', pat: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 1, 2], dur: 2.2, vol: 0.8, oct: 12 },
      lead: { type: 'piano', dur: 4.5, vol: 0.55, notes: [
        72, null, null, null, null, null, 69, null, 65, null, null, null, null, null, null, null,
        69, null, null, null, null, null, 72, null, 74, null, null, null, null, null, null, null,
        72, null, null, null, null, null, 69, null, 67, null, null, null, null, null, null, null,
        65, null, null, null, null, null, 67, null, 69, null, null, null, null, null, null, null
      ] },
      bass: { steps: [0], offs: [0], dur: 12 },
      drums: null
    },
    {
      name: '鹏城节拍', style: '五声融合 · 108 BPM', desc: '类古筝拨弦配木鱼与轻鼓，带一点深圳本地味道。', bpm: 108,
      chords: [[55, 59, 62, 67], [52, 55, 59, 64], [48, 52, 55, 60], [50, 54, 57, 62]],
      pad: 'soft', padVol: 0.65,
      keys: { type: 'guzheng', steps: [0, 3, 6, 10, 12], dur: 2.2, vol: 0.5 },
      lead: { type: 'guzheng', dur: 2.6, vol: 0.95, notes: [
        67, 69, 71, 74, 76, null, 74, 71, 69, null, 67, 69, 71, null, 74, null,
        76, null, 74, 71, 69, 67, null, 69, 71, null, 69, 67, 64, null, null, null,
        67, 69, 71, 74, 76, 79, null, 76, 74, null, 71, 74, 76, null, 74, null,
        71, null, 69, 67, 69, 71, null, 74, 76, null, 74, 71, 67, null, null, null
      ] },
      bass: { steps: [0, 6, 8, 12], offs: [0, 0, 7, 0], dur: 2.0 },
      drums: {
        kick: [0.7, 0, 0, 0, 0, 0, 0.45, 0, 0.75, 0, 0, 0, 0, 0, 0.4, 0],
        wood: [0.5, 0, 0, 0.32, 0, 0.42, 0.32, 0, 0.5, 0, 0, 0.32, 0, 0.42, 0.32, 0.18],
        hat: [0.18, 0, 0.12, 0.16, 0.18, 0, 0.12, 0.18, 0.18, 0, 0.12, 0.16, 0.18, 0, 0.14, 0.18]
      }
    },
  ];
  // 城市包可覆盖曲名与文案，音乐本身（音符/编曲）保持共用
  function trackOf(idx) {
    const t = MUSIC_TRACKS[idx] || MUSIC_TRACKS[0];
    const ov = (D.CITY && D.CITY.music && D.CITY.music[idx]) || {};
    return ov.name || ov.desc || ov.style ? Object.assign({}, t, ov) : t;
  }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  const AudioBox = {
    ctx: null, unlocked: false, gen: 0, timer: null, playing: false,
    master: null, noiseBuf: null, _cur: -1, _tr: null, _step: 0, _nextTime: 0,
    ensure() {
      if (this.ctx) return this.ctx;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      try { this.ctx = new AC(); } catch (e) { return null; }
      try {
        const len = Math.floor(this.ctx.sampleRate * 0.8); const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate); const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      } catch (e) {}
      return this.ctx;
    },
    unlock() {
      const c = this.ensure(); if (!c) return;
      this.unlocked = true;
      if (c.state === 'suspended') { try { const p = c.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
    },
    stop() {
      this.gen++; this.playing = false;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      const c = this.ctx, m = this.master; this.master = null;
      if (c && m) {
        try {
          const t = c.currentTime; m.gain.cancelScheduledValues(t); m.gain.setTargetAtTime(0.0001, t, 0.035);
          setTimeout(() => { try { m.disconnect(); } catch (e) {} }, 280);
        } catch (e) {}
      }
    },
    play(idx) {
      if (!this.unlocked) return;
      const c = this.ensure(); if (!c) return;
      idx = Math.max(0, Math.min(MUSIC_TRACKS.length - 1, idx | 0));
      if (this.playing && this._cur === idx && this.master) return;
      this.gen++; const gen = this.gen;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      const old = this.master; this.master = null;
      if (old) { try { const t = c.currentTime; old.gain.cancelScheduledValues(t); old.gain.setTargetAtTime(0.0001, t, 0.035); setTimeout(() => { try { old.disconnect(); } catch (e) {} }, 280); } catch (e) {} }
      if (c.state === 'suspended') { try { const p = c.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
      const m = c.createGain(); m.gain.setValueAtTime(0.0001, c.currentTime); m.connect(c.destination);
      try { m.gain.exponentialRampToValueAtTime(0.8, c.currentTime + 0.9); } catch (e) { m.gain.value = 0.8; }
      this.master = m; this._cur = idx; this._tr = trackOf(idx);
      this._step = 0; this._nextTime = c.currentTime + 0.08; this.playing = true;
      this.tick();
      this.timer = setInterval(() => { if (this.gen === gen) this.tick(); }, 80);
    },
    tick() {
      const c = this.ctx, m = this.master, tr = this._tr;
      if (!c || !m || !tr || !this.playing) return;
      if (c.state !== 'running') { this._nextTime = Math.max(this._nextTime, c.currentTime + 0.06); return; }
      if (this._nextTime < c.currentTime - 0.06) this._nextTime = c.currentTime + 0.05;
      const spb = 15 / tr.bpm; let n = 0;
      while (this._nextTime < c.currentTime + 0.2 && n++ < 8) {
        try { this.schedule(tr, m, this._step, this._nextTime, spb); } catch (e) {}
        this._step++; this._nextTime += spb;
      }
    },
    schedule(tr, master, step, t, spb) {
      const bar = Math.floor(step / 16), s = step % 16; const chord = tr.chords[bar % tr.chords.length];
      if (s === 0 && tr.pad) this._pad(master, chord, t, spb * 15.6, tr.padVol || 1, tr.pad);
      if (tr.keys && tr.keys.steps.indexOf(s) >= 0) {
        for (const n of chord) this._note(master, tr.keys.type || 'epiano', n + (tr.keys.oct || 0), t, spb * (tr.keys.dur || 4), 0.035 * (tr.keys.vol || 1));
      }
      if (tr.bass && tr.bass.steps.indexOf(s) >= 0) {
        const k = tr.bass.steps.indexOf(s); const root = chord[0] > 52 ? chord[0] - 12 : chord[0];
        this._bass(master, mtof(root + ((tr.bass.offs && tr.bass.offs[k]) || 0)), t, spb * (tr.bass.dur || 2.2), 0.16);
      }
      if (tr.lead && tr.lead.notes) {
        const notes = tr.lead.notes; const n = notes[step % notes.length];
        if (n != null) this._note(master, tr.lead.type, n, t, spb * (tr.lead.dur || 1.8), 0.075 * (tr.lead.vol || 1));
      }
      if (tr.arp) {
        const p = tr.arp.pat[step % tr.arp.pat.length];
        if (p >= 0) { const n = chord[p % chord.length] + 12 + (tr.arp.oct || 0); this._note(master, tr.arp.type || 'pluck', n, t, spb * (tr.arp.dur || 1.4), 0.032 * (tr.arp.vol || 1)); }
      }
      if (tr.drums) {
        const d = tr.drums;
        if (d.kick && d.kick[s] > 0) this._kick(master, t, d.kick[s]);
        if (d.snare && d.snare[s] > 0) this._snare(master, t, d.snare[s]);
        if (d.hat && d.hat[s] > 0) this._hat(master, t, d.hat[s]);
        if (d.wood && d.wood[s] > 0) this._wood(master, t, d.wood[s], s);
      }
    },
    _note(master, type, midi, t, dur, vol) {
      const f = mtof(midi);
      if (type === 'marimba') {
        this._tone(master, 'sine', f, t, Math.min(dur, 0.55), vol);
        this._tone(master, 'sine', f * 4, t, Math.min(dur, 0.12), vol * 0.35);
      } else if (type === 'piano') {
        const d = Math.max(dur, 0.9);
        this._tone(master, 'triangle', f, t, d, vol);
        this._tone(master, 'sine', f * 2, t, d * 0.8, vol * 0.28);
      } else if (type === 'epiano') {
        this._tone(master, 'sine', f, t, dur, vol);
        this._tone(master, 'sine', f * 2, t, dur * 0.6, vol * 0.18);
      } else if (type === 'guzheng') {
        const d = Math.max(dur, 0.5);
        this._tone(master, 'sawtooth', f, t, d, vol, 2600);
        this._tone(master, 'sine', f * 2, t, Math.max(dur, 0.35), vol * 0.3);
      } else if (type === 'pluck') {
        this._tone(master, 'triangle', f, t, Math.max(dur, 0.35), vol, 2200);
      } else {
        this._tone(master, type || 'sine', f, t, dur, vol);
      }
    },
    _tone(master, type, freq, t, dur, vol, cutoff) {
      const c = this.ctx; if (!c || !(dur > 0)) return;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (cutoff) {
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t);
        f.frequency.exponentialRampToValueAtTime(Math.max(300, cutoff * 0.35), t + dur);
        o.connect(f); f.connect(g);
      } else o.connect(g);
      const att = Math.min(0.02, Math.max(0.005, dur * 0.15));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0006, vol), t + att);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.connect(master); o.start(t); o.stop(t + dur + 0.05);
    },
    _pad(master, notes, t, dur, volMul, kind) {
      const c = this.ctx; if (!c) return;
      const vol = 0.024 * (volMul || 1);
      for (const n of notes) {
        const f = mtof(n); const filt = c.createBiquadFilter(), g = c.createGain();
        filt.type = 'lowpass'; filt.frequency.setValueAtTime(kind === 'night' ? 1000 : (kind === 'warm' ? 1500 : 1100), t);
        filt.connect(g); g.connect(master);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.55);
        g.gain.setValueAtTime(vol, Math.max(t + 0.56, t + dur - 0.45));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        const dets = kind === 'night' ? [-7, 7] : [0];
        for (const d of dets) {
          const o = c.createOscillator(); o.type = kind === 'night' ? 'sawtooth' : (kind === 'warm' ? 'triangle' : 'sine');
          o.frequency.setValueAtTime(f, t); if (d) o.detune.setValueAtTime(d, t);
          o.connect(filt); o.start(t); o.stop(t + dur + 0.05);
        }
      }
    },
    _bass(master, freq, t, dur, vol) {
      const c = this.ctx; if (!c) return;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0005, vol * 0.55), t + Math.min(dur * 0.5, 0.45));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
    },
    _kick(master, t, vel) {
      const c = this.ctx; if (!c) return;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.42 * vel), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.25);
    },
    _noise(master, t, dur, vol, ftype, freq, q) {
      const c = this.ctx; if (!c || !this.noiseBuf) return;
      const src = c.createBufferSource(); src.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(freq, t); if (q) f.Q.setValueAtTime(q, t);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0005, vol), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur + 0.03);
    },
    _hat(master, t, vel) { this._noise(master, t, 0.045, 0.075 * vel, 'highpass', 7200, 0.7); },
    _snare(master, t, vel) {
      this._noise(master, t, 0.13, 0.115 * vel, 'bandpass', 1900, 0.8);
      this._tone(master, 'triangle', 170, t, 0.08, 0.035 * vel);
    },
    _wood(master, t, vel, s) {
      const f = (s % 2 === 0) ? 660 : 520;
      this._tone(master, 'triangle', f, t, 0.055, 0.11 * vel);
      this._tone(master, 'sine', f * 2, t, 0.03, 0.05 * vel);
    },
    /* 运营音效：独立于背景音乐，直接接在音频输出上（受 设置·运营音效 开关控制） */
    sfx(kind) {
      if (!this.unlocked) return;
      const s = sim && sim.settings ? sim.settings : {};
      if (s.sfx === false) return;
      const c = this.ensure(); if (!c || c.state !== 'running') return;
      const t = c.currentTime + 0.012; const g = c.createGain(); g.gain.value = 1; g.connect(c.destination);
      try {
        if (kind === 'task') { this._sfxTone(g, 'sine', 880, t, 0.09, 0.085); this._sfxTone(g, 'sine', 1318.5, t + 0.09, 0.16, 0.085); }
        else if (kind === 'achv') { [784, 988, 1175, 1568].forEach((f, i) => this._sfxTone(g, 'triangle', f, t + i * 0.085, 0.22, 0.07)); }
        else if (kind === 'event') { this._sfxTone(g, 'square', 440, t, 0.14, 0.03, 900); this._sfxTone(g, 'square', 330, t + 0.16, 0.22, 0.03, 800); }
        else if (kind === 'eventDone') { this._sfxTone(g, 'sine', 660, t, 0.1, 0.08); this._sfxTone(g, 'sine', 990, t + 0.1, 0.18, 0.08); }
        else if (kind === 'eventFail') { this._sfxTone(g, 'triangle', 392, t, 0.16, 0.06); this._sfxTone(g, 'triangle', 294, t + 0.16, 0.26, 0.06); }
        else if (kind === 'rating') { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._sfxTone(g, 'triangle', f, t + i * 0.1, 0.26, 0.065)); }
        else if (kind === 'report') { this._sfxTone(g, 'sine', 740, t, 0.09, 0.07); this._sfxTone(g, 'sine', 880, t + 0.1, 0.14, 0.07); }
        else if (kind === 'mail') { this._sfxTone(g, 'sine', 1046.5, t, 0.07, 0.05); this._sfxTone(g, 'sine', 1318.5, t + 0.07, 0.1, 0.045); }
      } catch (e) {}
      setTimeout(() => { try { g.disconnect(); } catch (e) {} }, 1800);
    },
    _sfxTone(g, type, freq, t, dur, vol, cutoff) {
      const c = this.ctx; if (!c) return;
      const o = c.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      const gg = c.createGain(); const att = Math.min(0.015, dur * 0.25);
      gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(Math.max(0.0006, vol), t + att); gg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      if (cutoff) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t); o.connect(f); f.connect(gg); } else o.connect(gg);
      gg.connect(g); o.start(t); o.stop(t + dur + 0.05);
    },
  };
  function syncAudio() {
    const s = sim.settings || {};
    if (!AudioBox.unlocked) return;
    if (s.muted) { AudioBox.stop(); return; }
    AudioBox.play(s.musicTrack || 0);
  }
  function musicStatusText() {
    const s = sim.settings || {}; const m = trackOf(s.musicTrack || 0);
    return s.muted ? '已关闭' : (m.name + ' · ' + m.style);
  }

  /* ---- A 批：天气环境音（复用 AudioBox 白噪声缓冲，独立于背景音乐，受静音与天气音效开关控制） ---- */
  const WeatherAudio = {
    src: null, gain: null, filter: null, mode: '', nextThunder: 0,
    update() {
      const s = sim.settings || {}, w = sim.weather || {};
      const want = (!s.muted && s.weatherSfx !== false && AudioBox.unlocked && (w.code === 'rain' || w.code === 'storm' || w.code === 'wind')) ? (w.code === 'wind' ? 'wind' : 'rain') : '';
      const c = AudioBox.ensure();
      if (!c || c.state !== 'running' || !want) {
        if (this.gain && c) { try { this.gain.gain.setTargetAtTime(0.0001, c.currentTime, 0.25); } catch (e) {} }
        this.mode = '';
        return;
      }
      if (this.mode !== want) {
        try {
          if (!this.src && AudioBox.noiseBuf) {
            const src = c.createBufferSource(); src.buffer = AudioBox.noiseBuf; src.loop = true;
            const f = c.createBiquadFilter(); const g = c.createGain(); g.gain.value = 0.0001;
            src.connect(f); f.connect(g); g.connect(c.destination); src.start();
            this.src = src; this.filter = f; this.gain = g;
          }
          if (this.filter && this.gain) {
            const t = c.currentTime;
            if (want === 'rain') {
              this.filter.type = 'lowpass'; this.filter.frequency.setTargetAtTime(w.code === 'storm' ? 1600 : 1100, t, 0.4);
              this.gain.gain.setTargetAtTime(w.level === 2 ? 0.038 : 0.022, t, 0.4);
            } else {
              this.filter.type = 'bandpass'; this.filter.frequency.setTargetAtTime(340, t, 0.4); this.filter.Q.value = 0.7;
              this.gain.gain.setTargetAtTime(w.level === 2 ? 0.04 : 0.022, t, 0.4);
            }
            this.mode = want;
          }
        } catch (e) {}
      }
      if (w.code === 'storm' && performance.now() >= this.nextThunder) {
        this.nextThunder = performance.now() + 5000 + Math.random() * 9000;
        this.thunder();
      }
    },
    thunder() {
      const c = AudioBox.ctx; if (!c || c.state !== 'running') return;
      const t = c.currentTime + 0.02;
      try {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(72, t); o.frequency.exponentialRampToValueAtTime(32, t + 1.1);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.065, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
        o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 1.4);
        if (AudioBox.noiseBuf) {
          const n = c.createBufferSource(); n.buffer = AudioBox.noiseBuf; n.loop = true;
          const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(220, t);
          const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.045, t + 0.04); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
          n.connect(f); f.connect(ng); ng.connect(c.destination); n.start(t); n.stop(t + 1.0);
        }
      } catch (e) {}
    },
    stop() {
      const c = AudioBox.ctx;
      if (this.gain && c) { try { this.gain.gain.setTargetAtTime(0.0001, c.currentTime, 0.15); } catch (e) {} }
      this.mode = '';
    },
  };

  /* ---------------- 城市默认车型 / 线路与界面状态 ---------------- */
  // 每个城市的车型与线路 ID 不同（深圳 a6/L1、成都 cd6b/C1），界面默认值必须随城市数据包取，不能写死深圳车型
  function cityDefaultModel() { const t = D.TRAINS || []; return (t[0] && t[0].id) || 'a6'; }
  function cityDefaultLine() { const ls = D.LINES || []; return (ls[0] && ls[0].id) || 'L1'; }
  function resetCityUiState() {
    const dm = cityDefaultModel(), dl = cityDefaultLine();
    ui.dispatch = { model: dm, consist: 'std', dir: null, hw: 480, service: 'local' };
    ui.newLine = { lineId: null, fromIdx: 0, toIdx: 1, model: dm, consist: 'std', hw: 480, service: 'local' };
    ui.shortturn = { lineId: dl, period: 'am', fromIdx: 0, toIdx: 1, stops: [], model: dm, consist: 'std', hw: 300, touched: false, dirty: false };
    ui.modelTarget = 'dispatch'; ui.modelConsist = 'std'; ui.changeRouteId = null;
    ui.buildGrade = 80; ui.segGrades = {};
  }
  // 残留的车型 / 线路若不属于当前城市或未解锁，静默回退到本城首个已解锁车型与可用线路，避免一键发车被「车型未解锁」卡住
  function ensureCityUiModels() {
    const dm = cityDefaultModel(), dl = cityDefaultLine();
    const pick = id => {
      if (sim.model(id) && sim.modelUnlocked(id)) return id;
      const alt = (D.TRAINS || []).find(x => sim.modelUnlocked(x.id)) || D.TRAINS[0];
      return alt ? alt.id : dm;
    };
    ['dispatch', 'newLine', 'shortturn'].forEach(k => {
      const st = ui[k]; if (!st) return;
      const nu = pick(st.model);
      if (nu !== st.model) { st.model = nu; st.consist = 'std'; }
    });
    if (ui.shortturn && (!ui.shortturn.lineId || !D.LINES.some(l => l.id === ui.shortturn.lineId))) {
      ui.shortturn.lineId = dl; ui.shortturn.fromIdx = 0; ui.shortturn.toIdx = 1; ui.shortturn.stops = []; ui.shortturn.touched = false;
    }
    if (ui.newLine && ui.newLine.lineId && !D.LINES.some(l => l.id === ui.newLine.lineId)) {
      ui.newLine.lineId = null; ui.newLine.fromIdx = 0; ui.newLine.toIdx = 1;
    }
  }

  /* ---------------- 状态 ---------------- */
  const ui = {
    sheet: null, args: {}, selStation: '',
    dispatch: { model: cityDefaultModel(), consist: 'std', dir: null, hw: 480, service: 'local' },
    buildGrade: 80, segGrades: {}, modelTarget: 'dispatch', modelConsist: 'std', changeRouteId: null, mailFilter: 'all',
    autoOpen: false, autoArmed: false,
    newLine: { lineId: null, fromIdx: 0, toIdx: 1, model: cityDefaultModel(), consist: 'std', hw: 480, service: 'local' },
    shortturn: { lineId: cityDefaultLine(), period: 'am', fromIdx: 0, toIdx: 1, stops: [], model: cityDefaultModel(), consist: 'std', hw: 300, touched: false, dirty: false },
    stationsQuery: '', stationsFilter: 'all', stBuiltSort: 'urgency', stUnbuiltShown: 24, stBuiltShown: 40, locateName: '', locateUntil: 0, settingsTracksOpen: false, importText: '', importConfirm: '', reportShown: false, report: null,
  };

  /* ---------------- 地图绘制 ---------------- */
  const canvas = $('map'), ctx = canvas.getContext('2d'), stage = $('mapWrap');
  let W = 0, H = 0, DPR = 1;
  const ST = {};
  /* ---- WGS-84（OSM 轨道/站点坐标）→ GCJ-02（高德地图瓦片坐标）：叠加层与高德底图同坐标系，消除约 500 m 偏移 ---- */
  function outOfChina(lng, lat) { return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271; }
  function _tLat(x, y) { let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)); r += (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3; r += (20 * Math.sin(y * Math.PI) + 40 * Math.sin(y / 3 * Math.PI)) * 2 / 3; r += (160 * Math.sin(y / 12 * Math.PI) + 320 * Math.sin(y * Math.PI / 30)) * 2 / 3; return r; }
  function _tLng(x, y) { let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)); r += (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3; r += (20 * Math.sin(x * Math.PI) + 40 * Math.sin(x / 3 * Math.PI)) * 2 / 3; r += (150 * Math.sin(x / 12 * Math.PI) + 300 * Math.sin(x / 30 * Math.PI)) * 2 / 3; return r; }
  function wgs2gcj(lng, lat) {
    if (outOfChina(lng, lat)) return [lng, lat];
    const a = 6378245.0, ee = 0.00669342162296594323;
    let dLat = _tLat(lng - 105.0, lat - 35.0), dLng = _tLng(lng - 105.0, lat - 35.0);
    const radLat = lat / 180.0 * Math.PI; let magic = Math.sin(radLat); magic = 1 - ee * magic * magic; const sm = Math.sqrt(magic);
    dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sm) * Math.PI);
    dLng = (dLng * 180.0) / (a / sm * Math.cos(radLat) * Math.PI);
    return [lng + dLng, lat + dLat];
  }
  function rebuildCityGeometry() {
    Object.keys(ST).forEach(k => delete ST[k]);
    const o = (D.CITY && D.CITY.origin) || [104.05, 30.63];
    MAP_LNG0 = GEO_LNG0 = o[0]; MAP_LAT0 = GEO_LAT0 = o[1];
    D.STATIONS_LIST.forEach(s => { const g = wgs2gcj(s.lng, s.lat); ST[s.name] = { x: (g[0] - o[0]) * 102.5, y: -(g[1] - o[1]) * 111.0 }; });
    Object.keys(GEO).forEach(k => delete GEO[k]);
    Object.keys(lineCache).forEach(k => delete lineCache[k]);
    if (typeof TILES !== 'undefined' && TILES.cache) TILES.cache.clear();
  }
  const view = { cx: 0, cy: 0, scale: 18, inited: false, shiftY: 0, shiftTarget: 0 };
  let minScale = 6;

  /* ---- A 批：独立天气粒子层（不触碰主地图 Canvas，pointer-events:none） ---- */
  const wCanvas = $('weatherCanvas'), wCtx = wCanvas ? wCanvas.getContext('2d') : null;
  const WeatherFX = {
    drops: [], streaks: [], flash: 0, nextFlash: 0, code: '',
    ensure() {
      const w = sim.weather || { code: 'clear', level: 1 };
      const key = w.code + ':' + w.level;
      if (this.code === key && this.drops.length) return;
      this.code = key;
      const n = Math.min(W < 420 ? 90 : 160, Math.max(0, Math.round(W * H / 5200)));
      this.drops = [];
      for (let i = 0; i < n; i++) this.drops.push({ x: Math.random() * W, y: Math.random() * H, v: 240 + Math.random() * 260, len: 8 + Math.random() * 12 });
      const sn = Math.min(W < 420 ? 24 : 40, Math.max(0, Math.round(W * H / 22000)));
      this.streaks = [];
      for (let i = 0; i < sn; i++) this.streaks.push({ x: Math.random() * W, y: Math.random() * H, v: 120 + Math.random() * 220, len: 24 + Math.random() * 46 });
    },
    draw(dt, paused) {
      if (!wCtx || !wCanvas) return;
      const s = sim.settings || {}, w = sim.weather || {};
      wCtx.setTransform(1, 0, 0, 1, 0, 0);
      wCtx.clearRect(0, 0, wCanvas.width, wCanvas.height);
      if (s.weatherFx === false || s.weatherMode === 'off' || paused || document.hidden) { this.code = ''; return; }
      const code = w.code || 'clear', level = w.level || 1;
      const d = Math.min(0.05, Math.max(0, dt));
      this.ensure();
      wCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
      if (code === 'fog') {
        wCtx.fillStyle = 'rgba(214,226,238,.22)'; wCtx.fillRect(0, 0, W, H);
        const g = wCtx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, 'rgba(235,241,248,.18)'); g.addColorStop(.5, 'rgba(235,241,248,.32)'); g.addColorStop(1, 'rgba(235,241,248,.10)');
        wCtx.fillStyle = g; wCtx.fillRect(0, 0, W, H);
      } else if (code === 'heat') {
        wCtx.fillStyle = 'rgba(255,196,116,.10)'; wCtx.fillRect(0, 0, W, H);
      } else if (code === 'overcast') {
        wCtx.fillStyle = 'rgba(120,142,168,.06)'; wCtx.fillRect(0, 0, W, H);
      }
      const rain = code === 'rain' || code === 'storm';
      if (rain) {
        const heavy = level === 2 || code === 'storm';
        const wind = code === 'storm' ? -0.42 : -0.22;
        wCtx.strokeStyle = heavy ? 'rgba(72,116,168,.46)' : 'rgba(84,132,184,.34)';
        wCtx.lineWidth = heavy ? 1.35 : 1;
        wCtx.beginPath();
        for (const p of this.drops) {
          p.x += wind * p.v * d; p.y += p.v * d;
          if (p.y > H + 16 || p.x < -16) { p.x = Math.random() * (W + 60); p.y = -16; }
          const L = p.len * (heavy ? 1.35 : 1);
          wCtx.moveTo(p.x, p.y); wCtx.lineTo(p.x + wind * L, p.y + L);
        }
        wCtx.stroke();
      }
      if (code === 'wind' || code === 'storm') {
        const strong = level === 2 || code === 'storm';
        wCtx.strokeStyle = strong ? 'rgba(90,126,166,.28)' : 'rgba(110,144,180,.20)';
        wCtx.lineWidth = strong ? 1.4 : 1;
        wCtx.beginPath();
        for (const p of this.streaks) {
          p.x += p.v * d * (strong ? 1.4 : 1); p.y += 18 * d;
          if (p.x > W + 60) { p.x = -60; p.y = Math.random() * H; }
          const L = p.len * (strong ? 1.3 : 1);
          wCtx.moveTo(p.x, p.y); wCtx.quadraticCurveTo(p.x + L * 0.5, p.y - 4, p.x + L, p.y);
        }
        wCtx.stroke();
      }
      if (code === 'storm') {
        const now = performance.now();
        if (now >= this.nextFlash) { this.flash = 1; this.nextFlash = now + 3500 + Math.random() * 6500; }
        if (this.flash > 0) {
          wCtx.fillStyle = 'rgba(235,245,255,' + (this.flash * 0.42).toFixed(3) + ')';
          wCtx.fillRect(0, 0, W, H);
          if (this.flash > 0.72) {
            const x0 = W * (0.2 + Math.random() * 0.6);
            wCtx.strokeStyle = 'rgba(255,255,255,.85)'; wCtx.lineWidth = 2;
            wCtx.beginPath(); wCtx.moveTo(x0, 0);
            let x = x0, y = 0;
            for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 46; y += H * 0.13; wCtx.lineTo(x, y); }
            wCtx.stroke();
          }
          this.flash = Math.max(0, this.flash - d * 6);
        }
      } else this.flash = 0;
    },
  };

  function resize() {
    const r = stage.getBoundingClientRect(); DPR = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    if (wCanvas) { wCanvas.width = Math.round(W * DPR); wCanvas.height = Math.round(H * DPR); WeatherFX.code = ''; }
    if (!view.inited) { fitView(false, true); view.inited = true; }
  }
  function fitView(all, keep, minSpan) {
    const names = all ? D.STATIONS_LIST.map(s => s.name) : (sim._builtList && sim._builtList.length ? sim._builtList.slice() : [D.CITY.startStation || D.LINES[0].stations[0], D.LINES[0].stations[1]]);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const n of names) { const p = ST[n]; if (!p) continue; minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    if (!all) {
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const mn = minSpan || 7.5; const spanX = Math.max(maxX - minX, mn), spanY = Math.max(maxY - minY, mn);
      minX = cx - spanX / 2; maxX = cx + spanX / 2; minY = cy - spanY / 2; maxY = cy + spanY / 2;
    }
    const padX = 34, top = 30, bottom = 30;
    const sc = Math.min((W - padX * 2) / Math.max(1, maxX - minX), (H - top - bottom) / Math.max(1, maxY - minY));
    view.scale = Math.max(1, sc); view.cx = (minX + maxX) / 2; view.cy = (minY + maxY) / 2;
    if (!keep) minScale = view.scale * 0.5;
  }
  function sxy(wx, wy) { return { x: (wx - view.cx) * view.scale + W / 2, y: (wy - view.cy) * view.scale + H / 2 + view.shiftY }; }
  function zoomAt(px, py, f) {
    const wx = view.cx + (px - W / 2) / view.scale, wy = view.cy + (py - H / 2) / view.scale;
    const ns = clamp(view.scale * f, minScale, 240);
    view.cx = wx - (px - W / 2) / ns; view.cy = wy - (py - H / 2) / ns; view.scale = ns;
  }
  const lineCache = {};
  function lineGeom(id) { if (lineCache[id]) return lineCache[id]; const L = sim.line(id); lineCache[id] = L.stations.map(n => ST[n]); return lineCache[id]; }

  /* ---- 真实线形几何：data.js 的 LINE.geo（每区间 lng/lat 扁平点列）→ 世界坐标（km）平滑曲线 + 弧长表 ---- */
  const GEO = {};
  const GEO_KX = 102.5, GEO_KY = 111.0; let GEO_LNG0 = 104.05, GEO_LAT0 = 30.63;
  function chaikin(pts, iters) {
    let P = pts;
    for (let it = 0; it < iters; it++) {
      if (P.length < 3) break;
      const Q = [P[0]]; const n = P.length;
      for (let i = 0; i < n - 1; i++) {
        const a = P[i], b = P[i + 1];
        Q.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        Q.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
      Q.push(P[n - 1]); P = Q;
    }
    return P;
  }
  function projectPolyline(pts, cum, target, minArc) {
    let best = { dist: 1e18, arc: 0 };
    let start = 0;
    if (minArc > 0) { let lo = 0, hi = pts.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= minArc) lo = m; else hi = m; } start = lo; }
    for (let i = start; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y; const L2 = dx * dx + dy * dy;
      let t = L2 > 0 ? ((target.x - a.x) * dx + (target.y - a.y) * dy) / L2 : 0; t = clamp(t, 0, 1);
      const d = Math.hypot(a.x + dx * t - target.x, a.y + dy * t - target.y);
      if (d < best.dist) best = { dist: d, arc: cum[i] + (cum[i + 1] - cum[i]) * t };
    }
    return best;
  }
  function finishGeo(pts, stops) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const total = cum[cum.length - 1] || 1e-6;
    const stopArc = []; let minArc = 0;
    for (let i = 0; i < stops.length; i++) {
      const pj = projectPolyline(pts, cum, stops[i], Math.max(0, minArc - 0.35));
      let arc = pj.arc;
      if (i > 0 && arc < stopArc[i - 1] + 0.02) arc = stopArc[i - 1] + 0.02; // 保证站序单调
      arc = Math.min(total, arc); stopArc.push(arc); minArc = Math.max(minArc, arc);
    }
    stopArc[0] = Math.max(0, Math.min(stopArc[0], 0.05)); // 首站对齐线路起点附近
    stopArc[stopArc.length - 1] = Math.max(stopArc[stopArc.length - 1], total - 0.05);
    return { pts, cum, total, stopArc, n: pts.length };
  }
  function buildGeo(id) {
    const L = sim.line(id);
    const stops = L.stations.map(n => ST[n]);
    const geo = L.geo;
    if (geo && geo.length === L.stations.length - 1) {
      const raw = [];
      for (let i = 0; i < geo.length; i++) {
        const f = geo[i];
        for (let k = 0; k < f.length; k += 2) {
          const g = wgs2gcj(f[k], f[k + 1]); const x = (g[0] - GEO_LNG0) * GEO_KX, y = -(g[1] - GEO_LAT0) * GEO_KY;
          if (k === 0 && raw.length) { const pr = raw[raw.length - 1]; if (Math.hypot(x - pr.x, y - pr.y) < 0.03) continue; }
          raw.push({ x, y });
        }
      }
      if (raw.length >= 2) return finishGeo(chaikin(chaikin(raw, 2)), stops);
    }
    // 无真实线形：退化为站点直线
    return finishGeo(stops.map(p => ({ x: p.x, y: p.y })), stops);
  }
  function geoOf(id) { return GEO[id] || (GEO[id] = buildGeo(id)); }
  function geoPoint(gL, arc) {
    arc = clamp(arc, 0, gL.total);
    let lo = 0, hi = gL.cum.length - 1;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (gL.cum[m] <= arc) lo = m; else hi = m; }
    const a = gL.pts[lo], b = gL.pts[lo + 1] || a;
    const seg = Math.max(1e-9, gL.cum[lo + 1] - gL.cum[lo]); const t = clamp((arc - gL.cum[lo]) / seg, 0, 1);
    let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx, ty, arc };
  }
  function arcAtStop(gL, p) {
    const n = gL.stopArc.length;
    if (p <= 0) return gL.stopArc[0];
    if (p >= n - 1) return gL.stopArc[n - 1];
    const i = Math.floor(p), f = p - i;
    return gL.stopArc[i] + (gL.stopArc[i + 1] - gL.stopArc[i]) * f;
  }
  // 沿曲线 [arcA, arcB] 追加路径到 Path2D/ctx（面板/轨道通用）；step 为弧长抽稀步长（km）
  function traceGeo(c, gL, arcA, arcB, step) {
    if (arcB < arcA) { const t = arcA; arcA = arcB; arcB = t; }
    const p0 = geoPoint(gL, arcA); const s0 = sxy(p0.x, p0.y);
    c.moveTo(s0.x, s0.y);
    const st = Math.max(0.006, step || 0.85 / view.scale);
    let arc = arcA + st;
    while (arc < arcB - st * 0.4) {
      const p = geoPoint(gL, arc); const s = sxy(p.x, p.y); c.lineTo(s.x, s.y); arc += st;
    }
    const pe = geoPoint(gL, arcB); const se = sxy(pe.x, pe.y); c.lineTo(se.x, se.y);
  }
  // 区间屏幕外裁剪（按世界坐标粗筛）
  function segOffscreen(gL, i) {
    const a = gL.stopArc[i], b = gL.stopArc[i + 1], m = 1.2;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    // 取区间内若干采样点求包围盒（按弧长步长 0.4km）
    const n = Math.max(2, Math.ceil((b - a) / 0.4));
    for (let k = 0; k <= n; k++) { const p = geoPoint(gL, a + (b - a) * k / n); if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    const lo = sxy(x0 - m, y0 - m), hi = sxy(x1 + m, y1 + m);
    return hi.x < -40 || lo.x > W + 40 || hi.y < -40 || lo.y > H + 40;
  }
  if (window.__metro) { window.__metro.geoOf = geoOf; window.__metro.geoPoint = geoPoint; window.__metro.arcAtStop = arcAtStop; window.__metro.sxy = sxy; }
  function hex2rgb(h) { h = String(h).replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function darken(h, f) { const c = hex2rgb(h); return 'rgb(' + c.map(v => Math.round(v * (1 - f))).join(',') + ')'; }
  function rgba(h, a) { const c = hex2rgb(h); return 'rgba(' + c.join(',') + ',' + a + ')'; }
  function rr(c, x, y, w, h, r) { r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function railScale() { return clamp(view.scale / 34, 0.62, 1.15); }
  // 双轨描边：粗色轨 + 中心白缝，一条路径两层描边，弯折处自然对齐
  function strokeRail(a, b, color, rs, dash, dashOff) {
    ctx.save(); ctx.lineCap = 'round';
    if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = dashOff || 0; }
    const path = () => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); };
    path(); ctx.strokeStyle = color; ctx.lineWidth = 7.6 * rs; ctx.stroke();
    path(); ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6 * rs; ctx.stroke();
    ctx.restore();
  }

  /* ---- 双轨绘制：两条平行彩轨 + 白色描边（参照口袋高铁） ---- */
  function drawDoubleRail(a, b, color, width, off, alpha, dash, dashOff, casing) {
    const dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1;
    ctx.save(); ctx.lineCap = 'round';
    if (len < 10 && !dash) {
      if (casing) { ctx.strokeStyle = 'rgba(255,255,255,.94)'; ctx.lineWidth = width * 3.1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width * 1.9; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore(); return;
    }
    const nx = -dy / len * off, ny = dx / len * off;
    ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width;
    if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = dashOff || 0; } else ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(a.x + nx, a.y + ny); ctx.lineTo(b.x + nx, b.y + ny); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a.x - nx, a.y - ny); ctx.lineTo(b.x - nx, b.y - ny); ctx.stroke();
    ctx.restore();
  }

  /* ---- 视觉列车层：与逻辑仿真解耦，保证任何倍速下都平滑滑动 ---- */
  const VIS = {};
  if (window.__metro) window.__metro.vis = VIS;
  function visMul() { return ({ 1: 1, 2: 1.45, 4: 2.0, 8: 2.6 })[sim.speed] || 1; }
  function syncVis(dt) {
    const active = {};
    for (const r of sim.routes) {
      // 区间快车窗口外回库：地图不显示运行列车
      if (r.service === 'shortturn' && !sim.routeActive(r)) continue;
      active[r.id] = 1;
      const a = r.fromIdx, e = r.toIdx;
      const count = Math.min(48, r.trains.length);
      const key = r.lineId + '|' + r.fromIdx + '|' + r.toIdx + '|' + r.service + '|' + r.consist + '|' + count + '|' + r.modelId;
      let b = VIS[r.id];
      if (!b || b.key !== key) {
        const span = e - a; const arr = [];
        for (let k = 0; k < count; k++) {
          const dir = k % 2 === 0 ? 1 : -1;
          const frac = count <= 1 ? 0.02 : (Math.floor(k / 2) + 0.55) / Math.ceil(count / 2);
          let p = dir === 1 ? a + frac * span : e - frac * span;
          p = clamp(p, a + 0.001, e - 0.001);
          arr.push({ p, dir, state: 'run', timer: 0, turnT: 0, turnDur: 0.7, parkFrom: null, delay: 0.1 + Math.random() * 0.9 });
        }
        b = VIS[r.id] = { key, tr: arr };
      }
      if (dt <= 0) continue;
      const m = visMul();
      for (const t of b.tr) {
        if (t.delay > 0) { t.delay -= dt; continue; }
        if (t.state === 'dwell') { t.timer -= dt; if (t.timer <= 0) { t.parkFrom = Math.round(t.p); t.state = 'run'; } continue; }
        if (t.state === 'turn') {
          t.turnT = Math.min(1, (t.turnT || 0) + dt / Math.max(0.18, t.turnDur || 0.7));
          if (t.turnT >= 1) { t.dir = -t.dir; t.turnT = 0; t.state = 'dwell'; t.timer = 0.26 / Math.sqrt(m); }
          continue;
        }
        const target = t.dir === 1 ? Math.min(e, Math.floor(t.p + 1e-6) + 1) : Math.max(a, Math.ceil(t.p - 1e-6) - 1);
        const segIdx = clamp(Math.min(Math.floor(t.p), Math.floor(target)), a, e - 1);
        const seg = sim.segs[r.lineId + ':' + segIdx]; const km = seg ? seg.km : 1;
        const visSec = clamp(0.52 + km * 0.26, 0.68, 1.75) / m;
        const np = t.p + t.dir * (dt / visSec);
        if ((t.dir === 1 && np >= target) || (t.dir === -1 && np <= target)) {
          t.p = target;
          if ((t.dir === 1 && target >= e) || (t.dir === -1 && target <= a)) { t.state = 'turn'; t.turnT = 0; t.turnDur = 0.9 / Math.sqrt(m); }
          else if (r._stopSet && r._stopSet.has(target)) { t.state = 'dwell'; t.timer = 0.3 / Math.sqrt(m); }
        } else t.p = np;
      }
    }
    for (const id in VIS) { if (!active[id]) delete VIS[id]; }
  }

  // 终点折返几何：P0 旧轨停靠位 → P1 站后回转 → P2 新轨停靠位（二次贝塞尔，切线自然掉头）
  function turnGeom(r, terminal, len) {
    const gL = geoOf(r.lineId); const rs = railScale();
    const atEnd = terminal === r.toIdx;
    const pT = geoPoint(gL, gL.stopArc[terminal]);
    const Q = sxy(pT.x, pT.y);
    // 端点处轨道切线：终点沿切线向外，起点逆切线向外
    let dx = pT.tx, dy = pT.ty; if (!atEnd) { dx = -dx; dy = -dy; }
    const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    const nx = -dy, ny = dx, off = 2.3 * rs;
    const maxPark = 7.6 * clamp(view.scale / 24, 0.85, 1.25) + len / 2 - 2;
    const p0 = { x: Q.x - dx * maxPark + nx * off, y: Q.y - dy * maxPark + ny * off };
    const p2 = { x: Q.x + dx * maxPark - nx * off, y: Q.y + dy * maxPark - ny * off };
    const bulge = 11 * rs + len * 0.28;
    const p1 = { x: p2.x + dx * bulge, y: p2.y + dy * bulge };
    return { p0, p1, p2 };
  }

  // 矢量列车：白底渐变车体 + 弹头车鼻 + 深色窗带 + 线路色腰带 + 头尾灯
  function drawTrainBody(len, h, color) {
    const r = h / 2, x0 = -len / 2, x1 = len / 2;
    // 远景（低倍率、多列车）用轻量画法，避免整网数百列车时逐车建渐变卡顿
    if (h < 6.8) {
      ctx.save(); ctx.translate(0.5, r * 0.4); ctx.fillStyle = 'rgba(20, 36, 60, .16)'; rr(ctx, x0 + 0.6, -r, len, h, r); ctx.fill(); ctx.restore();
      rr(ctx, x0, -r, len, h, r); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 0.9; ctx.strokeStyle = '#364b63'; ctx.stroke();
      ctx.save(); rr(ctx, x0, -r, len, h, r); ctx.clip();
      ctx.fillStyle = color; ctx.fillRect(x0, r - h * 0.32, len, h * 0.32);
      ctx.fillStyle = '#2f4d68'; ctx.fillRect(x0 + 2.0, -r * 0.5, Math.max(2, len - 4.5), Math.max(1.6, h * 0.32));
      ctx.restore();
      return;
    }
    // 投影
    ctx.save(); ctx.translate(0.6, r * 0.46); ctx.fillStyle = 'rgba(20, 36, 60, .20)'; rr(ctx, x0 + 0.8, -r, len, h, r); ctx.fill(); ctx.restore();
    // 车体路径：尾部小圆角、车头弹头流线
    const tailR = r * 0.95, nose = r * 1.65;
    const body = new Path2D();
    body.moveTo(x0 + tailR, -r); body.lineTo(x1 - nose, -r);
    body.bezierCurveTo(x1 - nose * 0.32, -r, x1, -r * 0.62, x1, 0);
    body.bezierCurveTo(x1, r * 0.62, x1 - nose * 0.32, r, x1 - nose, r);
    body.lineTo(x0 + tailR, r);
    body.bezierCurveTo(x0 + tailR * 0.3, r, x0, r * 0.55, x0, 0);
    body.bezierCurveTo(x0, -r * 0.55, x0 + tailR * 0.3, -r, x0 + tailR, -r);
    body.closePath();
    const grad = ctx.createLinearGradient(0, -r, 0, r);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.55, '#fdfeff'); grad.addColorStop(1, '#e7eef6');
    ctx.fillStyle = grad; ctx.fill(body);
    ctx.lineWidth = 1.0; ctx.strokeStyle = '#3a4f66'; ctx.stroke(body);
    // 车体内部：腰带 / 窗带 / 车顶空调
    ctx.save(); ctx.clip(body);
    ctx.fillStyle = color; ctx.globalAlpha = 0.95; ctx.fillRect(x0, r - h * 0.30, len, h * 0.30); ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.fillRect(x0, r - h * 0.30, len, 0.5);
    const bx0 = x0 + Math.max(2.0, len * 0.08), bx1 = x1 - Math.max(3.0, len * 0.21);
    const by = -r * 0.52, bh = Math.max(1.8, h * 0.30);
    rr(ctx, bx0, by, Math.max(2.2, bx1 - bx0), bh, Math.min(1.1, bh / 2)); ctx.fillStyle = '#31506b'; ctx.fill();
    const n = Math.max(2, Math.round((bx1 - bx0) / 2.7));
    ctx.fillStyle = 'rgba(228, 241, 252, .92)';
    for (let k = 1; k < n; k++) { const wx = bx0 + (bx1 - bx0) * k / n; ctx.fillRect(wx - 0.28, by + 0.3, 0.56, bh - 0.6); }
    ctx.fillStyle = 'rgba(188, 204, 220, .55)'; rr(ctx, x0 + len * 0.22, -r + 0.35, len * 0.32, 0.8, 0.4); ctx.fill();
    ctx.restore();
    // 车头风挡
    ctx.fillStyle = '#24415b';
    ctx.beginPath(); ctx.moveTo(x1 - nose * 0.92, -r * 0.42);
    ctx.quadraticCurveTo(x1 - nose * 0.34, -r * 0.36, x1 - nose * 0.16, -0.1);
    ctx.quadraticCurveTo(x1 - nose * 0.42, r * 0.34, x1 - nose * 0.92, r * 0.26);
    ctx.closePath(); ctx.fill();
    // 头灯 / 尾灯
    ctx.beginPath(); ctx.arc(x1 - nose * 0.22, 0.5, Math.max(0.7, r * 0.19), 0, Math.PI * 2); ctx.fillStyle = '#fff4c2'; ctx.fill();
    ctx.beginPath(); ctx.arc(x0 + 1.15, 0, Math.max(0.55, r * 0.14), 0, Math.PI * 2); ctx.fillStyle = '#e25b5b'; ctx.fill();
  }

  function loadTint(base, ratio) {
    if (ratio < 0.7) return base;
    const a = hex2rgb(base); const b = ratio >= 0.95 ? [229, 72, 77] : [243, 154, 30];
    const t = ratio >= 0.95 ? 0.62 : clamp((ratio - 0.7) / 0.25 * 0.5, 0, 0.5);
    return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')';
  }
  function drawTrains() {
    const heatOn = !sim.settings || sim.settings.heatMap !== false;
    for (const rid in VIS) {
      const r = sim.route(rid); if (!r) continue;
      const opSt = sim.lineStatus ? sim.lineStatus(r.lineId) : { open: true, tail: false };
      if (!opSt.open && !opSt.tail) continue; // 非运营时段：列车回库，线路不显示运行列车
      const L = sim.line(r.lineId); const b = VIS[rid];
      if (!b.tr.length) continue;
      const model = sim.model(r.modelId); const cars = r.consist === 'long' && model.longOk ? 8 : model.cars;
      const zf = clamp(view.scale / 46, 0.6, 1.08);
      const capLen = (14.4 + (cars - 6) * 3.1) * zf;
      const capH = 7.6 * clamp(zf, 0.88, 1.1);
      const rs = railScale(); const off = 2.3 * rs;
      const loads = [];
      if (heatOn) for (const tid of r.trains) { const tt = sim.trainById[tid]; loads.push(tt ? clamp((tt.load || 0) / Math.max(1, tt.capacity || 1), 0, 1.2) : 0); }
      // 折返线示意（细虚线小环）
      ctx.save(); ctx.lineCap = 'round'; ctx.setLineDash([2.4, 2.8]); ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(82, 106, 134, .46)';
      for (const terminal of [r.fromIdx, r.toIdx]) {
        const g = turnGeom(r, terminal, capLen);
        ctx.beginPath(); ctx.moveTo(g.p0.x, g.p0.y); ctx.quadraticCurveTo(g.p1.x, g.p1.y, g.p2.x, g.p2.y); ctx.stroke();
      }
      ctx.restore();
      let ti = 0;
      for (const t of b.tr) {
        const lr = loads.length ? (loads[ti % loads.length] || 0) : 0; ti++;
        const bodyCol = heatOn ? loadTint(L.color, lr) : L.color;
        const p = clamp(t.p, r.fromIdx, r.toIdx);
        // 折返动画：沿贝塞尔曲线平滑掉头
        if (t.state === 'turn') {
          const terminal = t.dir === 1 ? r.toIdx : r.fromIdx;
          const g = turnGeom(r, terminal, capLen);
          const u0 = clamp(t.turnT || 0, 0, 1); const u = u0 * u0 * (3 - 2 * u0); const v = 1 - u;
          const bx = v * v * g.p0.x + 2 * v * u * g.p1.x + u * u * g.p2.x;
          const by = v * v * g.p0.y + 2 * v * u * g.p1.y + u * u * g.p2.y;
          const tx = 2 * v * (g.p1.x - g.p0.x) + 2 * u * (g.p2.x - g.p1.x);
          const ty = 2 * v * (g.p1.y - g.p0.y) + 2 * u * (g.p2.y - g.p1.y);
          let hang = Math.atan2(ty, tx);
          if (Math.abs(tx) + Math.abs(ty) < 1e-4) hang = Math.atan2(g.p2.y - g.p1.y, g.p2.x - g.p1.x);
          if (bx < -40 || bx > W + 40 || by < -40 || by > H + 40) continue;
          ctx.save(); ctx.translate(bx, by); ctx.rotate(hang);
          drawTrainBody(capLen, capH, bodyCol);
          t._sx = bx; t._sy = by; t._r = capLen * 0.55; t._rid = rid;
          ctx.restore();
          continue;
        }
        // 沿真实线形曲线定位：回退像素换算为弧长，取回退点处的切线方向
        const gL2 = geoOf(r.lineId);
        const baseArc = arcAtStop(gL2, p);
        const q0 = geoPoint(gL2, baseArc); const qS = sxy(q0.x, q0.y);
        if (qS.x < -40 || qS.x > W + 40 || qS.y < -40 || qS.y > H + 40) continue;
        const atStation = Math.abs(p - Math.round(p)) < 0.003;
        const maxPark = 7.6 * clamp(view.scale / 24, 0.85, 1.25) + capLen / 2 - 2;
        let backPx = 0;
        if (t.state === 'dwell') backPx = maxPark;
        else {
          const nxt = t.dir === 1 ? Math.min(r.toIdx, Math.floor(p + 1e-6) + 1) : Math.max(r.fromIdx, Math.ceil(p - 1e-6) - 1);
          const isStop = nxt === r.fromIdx || nxt === r.toIdx || (r._stopSet && r._stopSet.has(nxt));
          if (isStop) {
            const remaining = Math.abs(arcAtStop(gL2, nxt) - baseArc) * view.scale;
            backPx = Math.max(0, clamp(maxPark - remaining, 0, maxPark));
            if (remaining > maxPark) t.parkFrom = null;
          } else t.parkFrom = null;
        }
        const backKm = backPx / view.scale;
        const centerArc = baseArc - (t.dir === 1 ? backKm : -backKm);
        const cp = geoPoint(gL2, centerArc);
        const offKm = off / view.scale;
        const sC = sxy(cp.x + (-cp.ty) * offKm, cp.y + cp.tx * offKm);
        let ang = Math.atan2(cp.ty, cp.tx); if (t.dir < 0) ang += Math.PI;
        ctx.save(); ctx.translate(sC.x, sC.y); ctx.rotate(ang);
        drawTrainBody(capLen, capH, bodyCol);
        t._sx = sC.x; t._sy = sC.y; t._r = capLen * 0.55; t._rid = rid;
        ctx.restore();
      }
    }
  }

  /* ---- 真实地图底图：高德在线瓦片（路网 style=8 / 卫星 style=6）；离线或加载失败自动回退标准底图 ---- */
  const MAP_W = 102.5, MAP_H = 111.0; let MAP_LNG0 = 104.05, MAP_LAT0 = 30.63; // 与 ST 坐标同一线性投影：1° 经度=102.5 km，1° 纬度=111 km
  const TILES = { cache: new Map(), failed: 0, ok: 0 };
  // 所有几何全局量声明完毕后初始化当前城市的站点投影与底图原点
  rebuildCityGeometry();
  function mercXf(lng, z) { return (lng + 180) / 360 * 256 * Math.pow(2, z); }
  function mercYf(lat, z) { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * Math.pow(2, z); }
  function invMercLat(py, z) { const n = Math.PI - 2 * Math.PI * py / (256 * Math.pow(2, z)); return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); }
  function tileURL(mode, z, x, y) {
    const s = 1 + ((x * 7 + y * 13 + z) & 3);
    return mode === 'sat'
      ? 'https://webst0' + s + '.is.autonavi.com/appmaptile?style=6&x=' + x + '&y=' + y + '&z=' + z
      : 'https://webrd0' + s + '.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=' + x + '&y=' + y + '&z=' + z;
  }
  function getTile(mode, z, x, y) {
    const key = mode + z + '/' + x + '/' + y;
    const hit = TILES.cache.get(key);
    if (hit !== undefined) return hit;
    const img = new Image(); img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    TILES.cache.set(key, null);
    img.onload = () => { TILES.ok++; TILES.cache.set(key, img); trimTiles(); };
    img.onerror = () => { TILES.failed++; TILES.cache.set(key, false); };
    img.src = tileURL(mode, z, x, y);
    return null;
  }
  function trimTiles() {
    if (TILES.cache.size <= 260) return;
    let evict = TILES.cache.size - 220;
    for (const [k, v] of TILES.cache) { if (v) { TILES.cache.delete(k); if (--evict <= 0) break; } }
  }
  function drawBaseTiles() {
    const mode = sim.settings.mapBase || 'std';
    if (mode !== 'road' && mode !== 'sat') return false;
    if (TILES.failed > 24 && TILES.ok === 0) return false; // 完全连不上瓦片服务：回退标准底图
    const scale = view.scale;
    const wL = view.cx - (W / 2) / scale, wR = view.cx + (W / 2) / scale;
    const wT = view.cy - (H / 2 + view.shiftY) / scale, wB = view.cy + (H / 2 - view.shiftY) / scale;
    const lngL = MAP_LNG0 + wL / MAP_W, lngR = MAP_LNG0 + wR / MAP_W;
    const latT = MAP_LAT0 - wT / MAP_H, latB = MAP_LAT0 - wB / MAP_H;
    const zz = clamp(Math.round(Math.log2(144.5 * scale)), 8, 17), n2 = Math.pow(2, zz);
    const x0 = Math.floor(mercXf(lngL, zz) / 256), x1 = Math.floor(mercXf(lngR, zz) / 256);
    const y0 = Math.floor(mercYf(latT, zz) / 256), y1 = Math.floor(mercYf(latB, zz) / 256);
    const px2screen = (mx, my) => {
      const lng = mx / (256 * n2) * 360 - 180; const lat = invMercLat(my, zz);
      return sxy((lng - MAP_LNG0) * MAP_W, -(lat - MAP_LAT0) * MAP_H);
    };
    let drawn = 0;
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        const img = getTile(mode, zz, tx, ty);
        if (!img) continue;
        const a = px2screen(tx * 256, ty * 256), b = px2screen((tx + 1) * 256, (ty + 1) * 256);
        ctx.drawImage(img, a.x, a.y, (b.x - a.x) + 0.8, (b.y - a.y) + 0.8);
        drawn++;
      }
    }
    if (!drawn) return false;
    // 卫星影像盖一层淡冷色罩、路网轻蒙白，保证线路与站名对比度
    ctx.fillStyle = mode === 'sat' ? 'rgba(233,241,250,.22)' : 'rgba(248,251,254,.08)';
    ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.font = '600 9px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(70,92,118,.66)'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('底图 © 高德地图', 8, H - 6); ctx.restore();
    return true;
  }

  function draw() {
    const TAU = Math.PI * 2;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const now = performance.now(); const rs = railScale();
    const zf = clamp(view.scale / 40, 0.78, 1.22);
    const heatOn = !sim.settings || sim.settings.heatMap !== false;
    const offscreen = (a, b) => Math.max(a.x, b.x) < -30 || Math.min(a.x, b.x) > W + 30 || Math.max(a.y, b.y) < -30 || Math.min(a.y, b.y) > H + 30;

    // 0) 背景：冷调浅纸面 + 中心柔光 + 点阵纹理
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#f8fbfe'); g.addColorStop(0.55, '#eff4fa'); g.addColorStop(1, '#e6eef7');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(W * 0.5, H * 0.43, 16, W * 0.5, H * 0.43, Math.max(W, H) * 0.74);
    rg.addColorStop(0, 'rgba(255,255,255,.95)'); rg.addColorStop(0.55, 'rgba(255,255,255,0)'); rg.addColorStop(1, 'rgba(180,203,228,.32)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    const tiled = drawBaseTiles();
    if (!tiled) {
      for (let y = 14, row = 0; y < H; y += 24, row++) {
        for (let x = 12 + ((row % 2) * 12); x < W; x += 24) ctx.rect(x, y, 1.5, 1.5);
      }
      ctx.fillStyle = 'rgba(116, 142, 172, .16)'; ctx.fill();
    }

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // 1) 规划线：只在「建设」面板打开时淡淡显示，平时隐藏不挡视线（沿真实线形曲线）
    const showPlan = ui.sheet === 'build';
    if (showPlan) {
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([4, 7]); ctx.lineWidth = 1.25;
      for (const L of D.LINES) {
        const gL = geoOf(L.id); ctx.strokeStyle = rgba(L.color, 0.34);
        ctx.beginPath(); let any = false;
        for (let i = 0; i < L.segKm.length; i++) {
          const seg = sim.segs[L.id + ':' + i]; if (seg.built || seg.building) continue;
          if (segOffscreen(gL, i)) continue;
          traceGeo(ctx, gL, gL.stopArc[i], gL.stopArc[i + 1], Math.max(0.02, 1.4 / view.scale)); any = true;
        }
        if (any) ctx.stroke();
      }
      ctx.restore();
    }

    // 2) 已建线路：沿真实线形曲线描边；双轨 = 粗色轨 + 中心白缝
    {
      const STEP = Math.max(0.012, 0.85 / view.scale);
      const drawParts = [];
      for (const L of D.LINES) {
        const gL = geoOf(L.id); const path = new Path2D(); let any = false;
        for (let i = 0; i < L.segKm.length; i++) {
          const seg = sim.segs[L.id + ':' + i]; if (!seg.built) continue;
          if (segOffscreen(gL, i)) continue;
          traceGeo(path, gL, gL.stopArc[i], gL.stopArc[i + 1], STEP); any = true;
        }
        if (any) drawParts.push({ path, color: L.color });
      }
      if (drawParts.length) {
        ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const p of drawParts) { ctx.strokeStyle = 'rgba(34, 58, 88, .10)'; ctx.lineWidth = 11.4 * rs; ctx.stroke(p.path); }
        for (const p of drawParts) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 9.4 * rs; ctx.stroke(p.path); }
        for (const p of drawParts) {
          ctx.strokeStyle = p.color; ctx.lineWidth = 7.6 * rs; ctx.stroke(p.path);
          ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6 * rs; ctx.stroke(p.path);
        }
        ctx.restore();
      }
    }

    // 2.5) 拥堵热力：列车满载区间高亮（≥68% 橙、≥95% 红），铺在轨道之上、列车之下
    if (heatOn) {
      const segHeat = {};
      for (const t of sim.trains) {
        if (t.state !== 'RUN' || !t.segId) continue;
        const r0 = clamp((t.load || 0) / Math.max(1, t.capacity || 1), 0, 1.2);
        if (!(segHeat[t.segId] >= r0)) segHeat[t.segId] = r0;
      }
      ctx.save(); ctx.lineCap = 'round';
      for (const segId in segHeat) {
        const r0 = segHeat[segId]; if (r0 < 0.68) continue;
        const sg = sim.segs[segId]; if (!sg || !sg.built) continue;
        const gL = geoOf(sg.line); if (segOffscreen(gL, sg.i)) continue;
        const hp = new Path2D(); traceGeo(hp, gL, gL.stopArc[sg.i], gL.stopArc[sg.i + 1], Math.max(0.012, 0.85 / view.scale));
        ctx.strokeStyle = rgba(r0 >= 0.95 ? '#e5484d' : '#f39a1e', 0.62); ctx.lineWidth = 3.6 * rs; ctx.stroke(hp);
      }
      ctx.restore();
    }

    // 3) 在建区间：沿真实线形画橙色双虚轨 + 已建进度 + 施工头 + 目标站进度环
    const targets = {};
    for (const id in sim.segs) {
      const s = sim.segs[id]; if (!s.building) continue;
      const L = sim.line(s.line); const gL = geoOf(s.line); const i = s.i;
      const aBuilt = sim.stations[s.a].built, bBuilt = sim.stations[s.b].built;
      const fromA = (aBuilt || !bBuilt);
      const tgt = fromA ? s.b : s.a;
      const pr = clamp(s.progress || 0, 0, 1);
      const arcS = fromA ? gL.stopArc[i] : gL.stopArc[i + 1];
      const arcE = fromA ? gL.stopArc[i + 1] : gL.stopArc[i];
      const arcP = arcS + (arcE - arcS) * pr;
      const STEP = Math.max(0.012, 0.85 / view.scale);
      const full = new Path2D(); traceGeo(full, gL, arcS, arcE, STEP);
      ctx.setLineDash([]); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 9.4 * rs; ctx.stroke(full);
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#f39a1e'; ctx.lineWidth = 7.6 * rs; ctx.setLineDash([6.5, 5.5]); ctx.lineDashOffset = -((now / 36) % 12); ctx.stroke(full);
      ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6 * rs; ctx.stroke(full);
      ctx.restore();
      if (pr > 0.003) {
        const part = new Path2D(); traceGeo(part, gL, arcS, arcP, STEP);
        ctx.setLineDash([]); ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 9.2 * rs; ctx.stroke(part);
        ctx.strokeStyle = L.color; ctx.lineWidth = 7.6 * rs; ctx.stroke(part);
        ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.6 * rs; ctx.stroke(part);
        const pp = geoPoint(gL, arcP); const mid = sxy(pp.x, pp.y);
        const pulse = 0.5 + 0.5 * Math.sin(now / 180);
        ctx.beginPath(); ctx.arc(mid.x, mid.y, 8.5 + pulse * 4.5, 0, TAU); ctx.fillStyle = 'rgba(243,154,30,' + (0.14 + pulse * 0.14) + ')'; ctx.fill();
        ctx.beginPath(); ctx.arc(mid.x, mid.y, 5.4, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#f39a1e'; ctx.stroke();
        ctx.beginPath(); ctx.arc(mid.x, mid.y, 2.0, 0, TAU); ctx.fillStyle = '#f39a1e'; ctx.fill();
        for (let k = 0; k < 3; k++) {
          const ph = ((now / 480) + k / 3) % 1; const sx = mid.x + Math.cos(k * 2.1 + 0.4) * 13 * ph; const sy = mid.y - 3 - Math.sin(k * 1.3 + 0.6) * 10 * ph;
          ctx.beginPath(); ctx.arc(sx, sy, 1.7 * (1 - ph), 0, TAU); ctx.fillStyle = 'rgba(255,184,60,' + (0.85 * (1 - ph)) + ')'; ctx.fill();
        }
      }
      if (!targets[tgt] || targets[tgt].p < pr) targets[tgt] = { p: pr, line: L };
    }

    // 4) 未建车站（小灰点）；从「车站管理」定位的车站加脉冲环与站名
    ctx.save();
    for (const s of D.STATIONS_LIST) {
      if (sim.stations[s.name].built || targets[s.name]) continue;
      const p = ST[s.name], q = sxy(p.x, p.y); if (q.x < -12 || q.x > W + 12 || q.y < -12 || q.y > H + 12) continue;
      ctx.beginPath(); ctx.arc(q.x, q.y, showPlan ? 2.3 : 2.0, 0, TAU); ctx.fillStyle = showPlan ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.72)'; ctx.fill();
      ctx.lineWidth = 1.0; ctx.strokeStyle = showPlan ? 'rgba(148, 166, 188, .68)' : 'rgba(148, 166, 188, .46)'; ctx.stroke();
      if (ui.locateName === s.name && now < (ui.locateUntil || 0)) {
        const pl = 0.5 + 0.5 * Math.sin(now / 260);
        ctx.beginPath(); ctx.arc(q.x, q.y, 9 + pl * 2.4, 0, TAU); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(47,107,255,.88)'; ctx.stroke();
        ctx.beginPath(); ctx.arc(q.x, q.y, 15, 0, TAU); ctx.fillStyle = 'rgba(47,107,255,.12)'; ctx.fill();
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = '800 11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
        ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(248,251,254,.96)'; ctx.strokeText(s.name, q.x + 13, q.y + 1);
        ctx.fillStyle = '#2f6bff'; ctx.fillText(s.name, q.x + 13, q.y + 1);
      }
    }
    ctx.restore();

    // 站内列车（停靠折返）统计
    const parkedMap = {};
    for (const t of sim.trains) {
      if (t.state !== 'TURN') continue;
      const r = sim.routeById[t.routeId]; if (!r) continue;
      const nm = sim.line(r.lineId).stations[t.cur]; parkedMap[nm] = (parkedMap[nm] || 0) + 1;
    }

    // 候车标识配色与分档：<400 人 畅通（绿）/ 400–900 人 积压（橙）/ ≥900 人 超过一列车定员（红）
    const WAIT_MID = 400, WAIT_HIGH = 900, WAIT_RING_FULL = 1800;
    const waitColor = c => c <= 0 ? '#95a6ba' : c >= WAIT_HIGH ? '#e5484d' : c >= WAIT_MID ? '#ef9a1b' : '#18a06a';

    // 5) 已建车站：白底贴纸式站点，换乘站按线路色分段圆环，枢纽加光环
    const labelList = [];
    for (const s of D.STATIONS_LIST) {
      const st = sim.stations[s.name]; if (!st.built) continue;
      const p = ST[s.name], q = sxy(p.x, p.y); if (q.x < -28 || q.x > W + 28 || q.y < -28 || q.y > H + 28) continue;
      const liveLines = [];
      for (const lid of s.lines) { const L = sim.line(lid); for (let i = 0; i < L.segKm.length; i++) { if (sim.segs[lid + ':' + i].built) { liveLines.push(lid); break; } } }
      if (!liveLines.length) continue;
      const liveColors = liveLines.map(lid => sim.line(lid).color);
      const inter = liveLines.length > 1; const hub = s.tier === 'hub';
      const sel = (ui.sheet === 'dispatch' && ui.args.station === s.name);
      const r = (hub ? 6.0 : inter ? 5.3 : 4.0) * zf * (sel ? 1.12 : 1);
      const ratio = st.waiting / Math.max(1, sim.capOf(s.name));
      const crowded = ratio > 0.72 || (parkedMap[s.name] || 0) > st.platforms;
      // 枢纽柔和光晕
      if (hub) { ctx.beginPath(); ctx.arc(q.x, q.y, r + 6.8, 0, TAU); ctx.fillStyle = rgba(liveColors[0], 0.11); ctx.fill(); }
      // 轻投影 + 白色贴纸底
      ctx.beginPath(); ctx.arc(q.x, q.y + 1.4, r + 1.6, 0, TAU); ctx.fillStyle = 'rgba(28, 46, 70, .10)'; ctx.fill();
      ctx.beginPath(); ctx.arc(q.x, q.y, r + 1.7, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill();
      if (liveColors.length > 1) {
        // 换乘站：分段彩色圆环，几种线路就分成几段
        const n = liveColors.length; const gap = Math.min(0.34, 2.2 / Math.max(6, r));
        for (let k = 0; k < n; k++) {
          const a0 = -Math.PI / 2 + k * TAU / n + gap / 2, a1 = -Math.PI / 2 + (k + 1) * TAU / n - gap / 2;
          ctx.beginPath(); ctx.arc(q.x, q.y, r - 0.35, a0, a1);
          ctx.lineWidth = Math.max(2.0, r * 0.42); ctx.strokeStyle = liveColors[k]; ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1.2, r * 0.22), 0, TAU); ctx.fillStyle = '#243a52'; ctx.fill();
      } else {
        // 普通站 / 单线枢纽：白底 + 线路色粗环，枢纽外加一圈深色细环
        ctx.beginPath(); ctx.arc(q.x, q.y, r - 0.2, 0, TAU); ctx.lineWidth = Math.max(2.0, r * 0.44); ctx.strokeStyle = liveColors[0]; ctx.stroke();
      }
      if (hub) { ctx.beginPath(); ctx.arc(q.x, q.y, r + 2.1, 0, TAU); ctx.lineWidth = 1.15; ctx.strokeStyle = 'rgba(31, 47, 68, .42)'; ctx.stroke(); }
      if (sel) {
        const pr = 0.5 + 0.5 * Math.sin(now / 300);
        ctx.beginPath(); ctx.arc(q.x, q.y, r + 5 + pr * 1.6, 0, TAU); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(47,107,255,.85)'; ctx.stroke();
        ctx.beginPath(); ctx.arc(q.x, q.y, r + 8.5, 0, TAU); ctx.fillStyle = 'rgba(47,107,255,.13)'; ctx.fill();
      }
      labelList.push({ s, q, r, inter, hub, sel, liveLines, liveColors, st, ratio, crowded });
    }

    // 候车人数气泡：高缩放显示全部站，缩放较小时按拥挤度优先保留前若干站
    const badgeAllZoom = view.scale >= 24;
    if (!sim.settings || sim.settings.waitBadge !== false) {
      const limit = badgeAllZoom ? 0 : view.scale >= 13 ? 16 : 7;
      const cands = labelList.filter(it => {
        if (it.st.waiting >= 1) return true;
        if (!badgeAllZoom || (sim._served && !sim._served.stops[it.s.name])) return false;
        // 放大时显示 0 人标识，但首班前 / 收车后不显示候车气泡
        return !sim.stationService || sim.stationService(it.s.name).open;
      });
      cands.sort((a, b) => ((b.crowded ? 1 : 0) - (a.crowded ? 1 : 0)) || (b.ratio - a.ratio) || (b.st.waiting - a.st.waiting));
      let shown = 0;
      for (const it of cands) {
        if (!limit) { it.badge = true; continue; }
        if (shown >= limit && !it.sel && !(it.crowded && shown < limit + 6)) continue;
        it.badge = true; shown++;
      }
    }

    // 5b) 站台负荷环：圆环进度 = 候车人数 / 1800（约两列车定员），颜色按积压分档
    for (const it of labelList) {
      const st = it.st;
      if (st.waiting < 1 && !it.crowded) continue;
      if (view.scale < 12 && !it.badge && !it.sel) continue;
      const rr0 = it.r + 5.6, cnt = Math.round(st.waiting);
      const col = it.crowded || cnt >= WAIT_HIGH ? '#e5484d' : waitColor(cnt);
      ctx.beginPath(); ctx.arc(it.q.x, it.q.y, rr0, 0, TAU); ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(92, 116, 142, .14)'; ctx.stroke();
      if (st.waiting >= 1) {
        const frac = clamp(st.waiting / WAIT_RING_FULL, 0.06, 1);
        ctx.beginPath(); ctx.arc(it.q.x, it.q.y, rr0, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.lineWidth = 2.3; ctx.strokeStyle = col; ctx.stroke();
      }
      if (it.crowded) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 260 + (it.s.name.length % 4));
        ctx.beginPath(); ctx.arc(it.q.x, it.q.y, rr0 + 3.0, 0, TAU); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(229,72,77,' + (0.18 + 0.28 * pulse) + ')'; ctx.stroke();
      }
      if (heatOn && it.ratio >= 0.95) {
        const ph = 0.5 + 0.5 * Math.sin(now / 240 + (it.s.name.length % 4));
        ctx.beginPath(); ctx.arc(it.q.x, it.q.y, it.r + 7.5 + ph * 1.8, 0, TAU); ctx.fillStyle = 'rgba(229,72,77,' + (0.10 + 0.10 * ph) + ')'; ctx.fill();
      }
    }

    // 6) 在建目标站：进度环 + 流动虚环 + 百分比
    ctx.textBaseline = 'middle';
    for (const name in targets) {
      if (sim.stations[name].built) continue;
      const p = ST[name], q = sxy(p.x, p.y); if (q.x < -28 || q.x > W + 28 || q.y < -28 || q.y > H + 28) continue;
      const pr = clamp(targets[name].p, 0, 1);
      ctx.beginPath(); ctx.arc(q.x, q.y, 4.4 * zf, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#95a6ba'; ctx.stroke();
      const rr0 = 11 * zf + 2;
      ctx.beginPath(); ctx.arc(q.x, q.y, rr0, 0, TAU); ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(243,154,30,.22)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(q.x, q.y, rr0, -Math.PI / 2, -Math.PI / 2 + TAU * pr); ctx.lineWidth = 2.8; ctx.strokeStyle = '#f39a1e'; ctx.stroke();
      ctx.setLineDash([3, 4]); ctx.lineDashOffset = -((now / 95) % 7);
      ctx.beginPath(); ctx.arc(q.x, q.y, rr0 + 4.0, 0, TAU); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(243,154,30,.75)'; ctx.stroke();
      ctx.setLineDash([]);
      const txt = Math.round(pr * 100) + '%';
      ctx.font = '800 10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      const tw = ctx.measureText(txt).width + 11;
      const bx = q.x - tw / 2, by = q.y + 18;
      rr(ctx, bx, by + 1, tw, 15, 7.5); ctx.fillStyle = 'rgba(30,50,76,.12)'; ctx.fill();
      rr(ctx, bx, by, tw, 15, 7.5); ctx.fillStyle = 'rgba(255,255,255,.97)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(243,154,30,.72)'; ctx.stroke();
      ctx.fillStyle = '#c97806'; ctx.textAlign = 'center'; ctx.fillText(txt, q.x, by + 8); ctx.textAlign = 'left';
      ctx.font = '700 11px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      const qa = sxy(p.x, p.y);
      ctx.lineWidth = 3.6; ctx.strokeStyle = 'rgba(248,251,254,.96)'; ctx.strokeText(name, qa.x + 11, qa.y + 2);
      ctx.fillStyle = '#5b7087'; ctx.fillText(name, qa.x + 11, qa.y + 2);
    }

    // 7) 列车
    drawTrains();

    // 8) 站名标签 + 多线色条 + 候车人数气泡
    const occupied = [];
    const showAll = labelList.length <= 30 || view.scale >= 30;
    labelList.sort((a, b) => ((b.sel ? 9 : 0) + (b.badge ? 6 : 0) + (b.crowded ? 5 : 0) + (b.hub ? 4 : b.inter ? 2 : 0) + b.s.weight)
      - ((a.sel ? 9 : 0) + (a.badge ? 6 : 0) + (a.crowded ? 5 : 0) + (a.hub ? 4 : a.inter ? 2 : 0) + a.s.weight));
    const chipFont = '800 10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    for (const it of labelList) {
      if (!showAll && !it.hub && !it.inter && !it.badge && it.s.weight < 1.8 && !it.sel) continue;
      const fs = it.hub ? 13 : it.inter ? 12 : 11;
      const nameFont = (it.hub || it.inter ? '800 ' : '700 ') + fs + 'px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.font = nameFont;
      const text = it.s.name; const tw = ctx.measureText(text).width + 8;
      const count = it.badge ? Math.max(0, Math.round(it.st.waiting)) : -1;
      const countTxt = count >= 0 ? (count === 0 ? '0' : count >= 10000 ? (count / 10000).toFixed(1) + '万' : count + '人') : '';
      let chipW = 0;
      if (count >= 0) { ctx.font = chipFont; chipW = Math.max(19, ctx.measureText(countTxt).width + 11); ctx.font = nameFont; }
      const bx = it.q.x + it.r + 6, by = it.q.y - 8;
      const strips = (it.liveColors.length > 1 || it.hub) ? it.liveColors.length : 0;
      const stripsW = strips ? strips * 9 - 2.5 : 0;
      const fullW = Math.max(tw + (chipW ? chipW + 3 : 0), stripsW);
      if (bx + fullW > W - 4 || by > H - 4) continue;
      const box = { x: bx - 2, y: by, w: fullW + 4, h: 15 + (strips ? 7 : 0) };
      if (!it.sel && occupied.some(o => !(box.x + box.w < o.x || box.x > o.x + o.w || box.y + box.h < o.y || box.y > o.y + o.h))) continue;
      occupied.push(box);
      if (it.sel) {
        rr(ctx, bx - 3, by + 0.2, tw - 2, 15.2, 5); ctx.fillStyle = '#2f6bff'; ctx.fill();
        ctx.font = nameFont; ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(text, bx + 2, by + 8.2);
      } else {
        ctx.font = nameFont;
        ctx.lineWidth = 3.8; ctx.strokeStyle = 'rgba(247, 251, 255, .96)'; ctx.strokeText(text, bx + 2, by + 8);
        ctx.fillStyle = '#1e3147'; ctx.fillText(text, bx + 2, by + 8);
      }
      if (count >= 0) {
        const cx = bx + tw + 3, cy = by + 0.2, ch = 14.6;
        const col = it.crowded ? '#e5484d' : waitColor(count);
        rr(ctx, cx, cy + 1, chipW, ch, 7.3); ctx.fillStyle = 'rgba(28, 46, 70, .14)'; ctx.fill();
        rr(ctx, cx, cy, chipW, ch, 7.3);
        if (it.crowded) { ctx.fillStyle = col; ctx.fill(); }
        else {
          ctx.fillStyle = 'rgba(255,255,255,.97)'; ctx.fill();
          ctx.lineWidth = 1.15; ctx.strokeStyle = col; ctx.stroke();
        }
        ctx.font = chipFont; ctx.fillStyle = it.crowded ? '#fff' : col;
        ctx.textAlign = 'center'; ctx.fillText(countTxt, cx + chipW / 2, cy + ch / 2 + 0.6); ctx.textAlign = 'left';
      }
      if (strips) {
        let dx = bx + 1;
        for (let k = 0; k < strips; k++) {
          rr(ctx, dx, by + 19.2, 6.5, 3.4, 1.7); ctx.fillStyle = it.liveColors[k]; ctx.fill();
          ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke(); dx += 9;
        }
      }
    }
    // 8.5) 区间快车常驻标识：无论是否在运行时段都显示（运行中实心 / 待命蓝框 / 已收班灰框），点击打开该快车设置
    ST_HITS = [];
    const stStack = {};
    for (const r of sim.routes) {
      if (r.service !== 'shortturn') continue;
      const info = sim.shortTurnInfo(r); if (!info) continue;
      const LSt = sim.line(r.lineId).stations;
      const anchorName = LSt[r.fromIdx], ap = ST[anchorName]; if (!ap) continue;
      const q = sxy(ap.x, ap.y);
      if (q.x < -70 || q.x > W + 70 || q.y < -50 || q.y > H + 40) continue;
      const k = stStack[anchorName] || 0; stStack[anchorName] = k + 1;
      const txt = '⚡' + info.shortLabel + ' ' + (info.statusKey === 'active' ? '运行中' : info.statusKey === 'wait' ? info.rangeLabel.split('–')[0] + ' 开行' : '已收班');
      ctx.save();
      ctx.font = '800 9.5px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      const tw = ctx.measureText(txt).width + 14;
      const bx = Math.max(6, Math.min(W - tw - 6, q.x - tw / 2));
      const by = q.y + 21 + k * 19;
      rr(ctx, bx, by, tw, 16, 8);
      if (info.statusKey === 'active') { ctx.fillStyle = '#2f6bff'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 1; ctx.stroke(); }
      else if (info.statusKey === 'wait') { ctx.fillStyle = 'rgba(255,255,255,.96)'; ctx.fill(); ctx.setLineDash([3, 2]); ctx.strokeStyle = '#2f6bff'; ctx.lineWidth = 1.1; ctx.stroke(); ctx.setLineDash([]); }
      else { ctx.fillStyle = 'rgba(255,255,255,.94)'; ctx.fill(); ctx.strokeStyle = '#a7b5c6'; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.fillStyle = info.statusKey === 'active' ? '#fff' : info.statusKey === 'wait' ? '#2f6bff' : '#7b8ea3';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx + tw / 2, by + 8.4); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.restore();
      ST_HITS.push({ x: bx - 3, y: by - 2, w: tw + 6, h: 20, routeId: r.id });
    }
    // 9) 待开通新站 / 待发车新线段：绿色（接入）与蓝色（发车）气泡 + 脉冲环，点击一键开通
    OPEN_HITS = [];
    const pendOpen = sim.pendingOpenings ? sim.pendingOpenings() : [];
    for (const p of pendOpen) {
      const q = sxy(ST[p.station].x, ST[p.station].y);
      if (q.x < -70 || q.x > W + 70 || q.y < -60 || q.y > H + 60) continue;
      const pulse = 0.5 + 0.5 * Math.sin(now / 320);
      const isNew = p.kind === 'newline';
      const accent = isNew ? '#2563eb' : '#12a068';
      const glow = isNew ? 'rgba(37,99,235,' : 'rgba(18,160,104,';
      ctx.save();
      ctx.setLineDash([4, 3.5]); ctx.lineDashOffset = -(now / 90) % 8;
      ctx.strokeStyle = glow + (0.5 + pulse * 0.38) + ')'; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.arc(q.x, q.y, 13 + pulse * 2.4, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      const label = (isNew ? '发车 · ' : '通车 · ') + p.lineName;
      ctx.font = '800 10.5px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      const tw = ctx.measureText(label).width + 20;
      const above = q.y > 92;
      const bx = Math.max(6, Math.min(W - tw - 6, q.x - tw / 2));
      const by = above ? q.y - 40 : q.y + 22;
      ctx.beginPath(); ctx.moveTo(q.x, above ? q.y - 15 : q.y + 15); ctx.lineTo(q.x, above ? by + 20 : by); ctx.strokeStyle = glow + '.62)'; ctx.lineWidth = 1.4; ctx.stroke();
      rr(ctx, bx, by + 1.5, tw, 19, 9.5); ctx.fillStyle = isNew ? 'rgba(24, 54, 120, .18)' : 'rgba(16, 70, 48, .18)'; ctx.fill();
      rr(ctx, bx, by, tw, 19, 9.5); ctx.fillStyle = accent; ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, bx + tw / 2, by + 10); ctx.textAlign = 'left';
      ctx.restore();
      OPEN_HITS.push({ x: bx - 4, y: by - 4, w: tw + 8, h: 27, station: p.station, routeId: p.routeId, kind: p.kind, fromIdx: p.fromIdx, toIdx: p.toIdx, lineId: p.lineId });
    }
    // 建设模式：可开工端点提示
    if (ui.sheet === 'build') {
      const seen = {};
      for (const seg of sim.buildableSegs()) {
        for (const n of [seg.a, seg.b]) {
          if (seen[n] || sim.stations[n].built) continue; seen[n] = 1;
          const p = ST[n], q = sxy(p.x, p.y);
          const pulse = 0.5 + 0.5 * Math.sin(now / 320 + (n.length % 5));
          ctx.setLineDash([4, 4]); ctx.lineDashOffset = -(now / 80) % 8;
          ctx.strokeStyle = 'rgba(238,146,20,' + (0.55 + pulse * 0.4) + ')'; ctx.lineWidth = 1.7;
          ctx.beginPath(); ctx.arc(q.x, q.y, 11 + pulse * 2.4, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }
  }

  /* ---------------- 交互：拖拽 / 缩放 / 点击 ---------------- */
  const pointers = new Map(); let drag = null, pinch = null, moved = false;
  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy }; moved = false; canvas.classList.add('dragging'); }
    else if (pointers.size === 2) { drag = null; const a = [...pointers.values()]; pinch = { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, scale: view.scale, mid: { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 }, cx: view.cx, cy: view.cy }; }
  });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const a = [...pointers.values()]; const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1;
      const ns = clamp(pinch.scale * d / pinch.d, minScale, 240);
      view.scale = ns; view.cx = pinch.cx; view.cy = pinch.cy;
    } else if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 5) moved = true;
      view.cx = drag.cx - dx / view.scale; view.cy = drag.cy - dy / view.scale;
    }
  });
  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag) {
      const d = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
      drag = null; canvas.classList.remove('dragging');
      if (d < 7 && !moved) {
        const rect = canvas.getBoundingClientRect(); handleTap(e.clientX - rect.left, e.clientY - rect.top);
      }
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', e => { e.preventDefault(); const r = canvas.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.14 : 0.88); }, { passive: false });

  function hitTrain(px, py) {
    let best = null, bd = 1e9;
    for (const rid in VIS) {
      const b = VIS[rid]; if (!b || !b.tr) continue;
      for (const t of b.tr) {
        if (t._sx == null) continue;
        const d = Math.hypot(t._sx - px, t._sy - py);
        if (d < Math.max(18, (t._r || 0) * 1.15) && d < bd) { bd = d; best = t; }
      }
    }
    if (!best || !best._rid) return null;
    const r = sim.route(best._rid); if (!r) return null;
    let lr = 0, cnt = 0;
    for (const tid of r.trains) { const tt = sim.trainById[tid]; if (tt) { lr += (tt.load || 0) / Math.max(1, tt.capacity || 1); cnt++; } }
    return { routeId: r.id, lineId: r.lineId, dir: best.dir, p: best.p, modelId: r.modelId, loadPct: cnt ? lr / cnt : null };
  }
  function hitStation(px, py) {
    let best = null, bd = 20;
    for (const s of D.STATIONS_LIST) {
      if (!sim.stations[s.name].built) continue;
      const p = ST[s.name]; const q = sxy(p.x, p.y); const d = Math.hypot(q.x - px, q.y - py);
      if (d < bd) { bd = d; best = s.name; }
    }
    if (best) return best;
    bd = 12;
    for (const s of D.STATIONS_LIST) {
      const p = ST[s.name]; const q = sxy(p.x, p.y); const d = Math.hypot(q.x - px, q.y - py);
      if (d < bd) { bd = d; best = s.name; }
    }
    return best;
  }
  let OPEN_HITS = [], ST_HITS = [];
  function autoOpenRoute(routeId, station, kind, fromIdx, toIdx, lineId) {
    ensureCityUiModels();
    const dm = ui.dispatch;
    let res;
    if (lineId) res = sim.openLineStation(lineId, station, { modelId: dm.model, consist: dm.consist, headway: dm.hw });
    else if (kind === 'newline') {
      res = sim.createRoute({ lineId, fromIdx, toIdx, modelId: dm.model, consist: dm.consist, headway: dm.hw, service: 'local' });
      if (res.ok) res.msg = '已发车 · ' + sim.routeLabel(res.route);
    } else res = sim.extendRoute(routeId, station);
    if (res.ok) { sim.save(); toast(res.msg, 1800); updateHud(true); if (ui.sheet && ui.sheet !== 'dispatch') renderSheet(); }
    else toast(res.msg);
    return res;
  }
  function handleTap(x, y) {
    // 0) 区间快车常驻标识：点击打开该快车设置
    for (const hit of ST_HITS) {
      if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
        const rt = sim.route(hit.routeId); if (!rt) continue;
        ui.shortturn.editRouteId = rt.id; ui.shortturn._editId = ''; ui.shortturn.touched = false; openSheet('shortturn'); return;
      }
    }
    // 1) 先判断是否点到「新站通车 / 新线发车」气泡
    for (const hit of OPEN_HITS) {
      if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
        autoOpenRoute(hit.routeId, hit.station, hit.kind, hit.fromIdx, hit.toIdx, hit.lineId); return;
      }
    }
    const hitT = hitTrain(x, y);
    if (hitT && window.MetroDrive) { window.MetroDrive.openTrainCard(hitT); return; }
    const name = hitStation(x, y);
    if (!name) { if (ui.sheet && ui.sheet !== 'dispatch' && ui.sheet !== 'models') closeSheet(); return; }
    if (!sim.stations[name].built) { toast(name + ' 尚未通车，先在「建设」铺轨'); return; }
    // 2) 点到待开通新站本身：直接自动通车
    const pend = sim.pendingOpenings ? sim.pendingOpenings() : [];
    const p = pend.find(p => p.station === name);
    if (p) { autoOpenRoute(p.routeId, name, p.kind, p.fromIdx, p.toIdx, p.lineId); return; }
    openDispatch(name);
  }

  /* ---------------- 车型 SVG ---------------- */
  function trainSVG(m, consist, colorOverride) {
    const long = consist === 'long' && m.longOk; const cars = long ? 8 : m.cars; const col = colorOverride || m.color;
    const Wd = 170, Ht = 44, x0 = 12, total = 150; const nose = (m.shape === 'fly' || m.shape === 'stream') ? 9 : 6;
    const carW = (total - nose) / cars; let h = '<svg viewBox="0 0 170 44" xmlns="http://www.w3.org/2000/svg">';
    // 轨道阴影
    h += '<rect x="6" y="37" width="158" height="2" rx="1" fill="#d8cfba"/>';
    // 车头
    if (m.shape === 'fly') h += '<path d="M' + (x0 - nose) + ' 29 Q' + (x0 - 2) + ' 17 ' + x0 + ' 12 L' + x0 + ' 30 Z" fill="' + col + '"/>';
    else if (m.shape === 'stream') h += '<path d="M' + (x0 - nose) + ' 28 Q' + (x0 - 3) + ' 20 ' + x0 + ' 12 L' + x0 + ' 30 Z" fill="' + col + '"/>';
    else h += '<rect x="' + (x0 - nose + 4) + '" y="12" width="' + nose + '" height="18" rx="3" fill="' + col + '"/>';
    for (let i = 0; i < cars; i++) {
      const x = x0 + i * carW + 0.6, w = carW - 1.6;
      h += '<rect x="' + x + '" y="11" width="' + w + '" height="19" rx="4" fill="#fbfcfe" stroke="#cdd8e4" stroke-width="0.9"/>';
      h += '<rect x="' + x + '" y="23.5" width="' + w + '" height="4.2" fill="' + col + '" opacity="0.92"/>';
      const nw = Math.max(1, Math.floor(w / 9));
      for (let k = 0; k < nw; k++) h += '<rect x="' + (x + 2.2 + k * (w - 3) / nw) + '" y="14.2" width="' + Math.max(2, (w - 4) / nw - 1.6) + '" height="5.4" rx="1" fill="#9fc6ea"/>';
      h += '<rect x="' + (x + w / 2 - 0.5) + '" y="18" width="1" height="11" fill="#dbe3ec"/>';
      if (m.id === 'air' && i >= cars - 2) h += '<rect x="' + x + '" y="12" width="' + w + '" height="5" rx="2" fill="#631538" opacity="0.85"/>';
      if (long && i === 0) h += '<circle cx="' + (x + 2.4) + '" cy="20" r="1.2" fill="#fff7c2"/>';
    }
    h += '</svg>'; return h;
  }

  /* ---------------- 抽屉框架 ---------------- */
  const sheetTitles = { tasks: '任务', build: '建设', routes: '线路管理', stations: '车站管理', stats: '经营统计', settings: '设置', save: '存档与备份', dispatch: '发车', models: '选择车型', newline: '快速开新线', routesettings: '线路设置', shortturn: '区间快车', achv: '成就墙', mail: '乘客来信', events: '城市动态' };
  function confirmLeaveShortTurnEdit() {
    if (ui.sheet === 'shortturn' && ui.shortturn.editRouteId && ui.shortturn.dirty) {
      return window.confirm('当前修改尚未保存，确认放弃并离开？');
    }
    return true;
  }
  function openSheet(tab, args) {
    if (!(tab === 'shortturn' && ui.sheet === 'shortturn')) {
      if (!confirmLeaveShortTurnEdit()) return;
      if (ui.sheet === 'shortturn' && ui.shortturn.editRouteId) { ui.shortturn.editRouteId = null; ui.shortturn._editId = ''; ui.shortturn.dirty = false; ui.shortturn.touched = false; }
    }
    ui.sheet = tab; ui.args = args || {}; ui.autoArmed = false;
    $('sheet').classList.add('open'); $('sheet').setAttribute('aria-hidden', 'false');
    $('sheet').classList.toggle('compact', tab === 'build');
    view.shiftTarget = tab === 'build' ? -H * 0.17 : 0;
    if (tab === 'build') fitView(false);
    renderSheet();
  }
  function closeSheet() {
    if (!confirmLeaveShortTurnEdit()) return;
    ui.sheet = null; ui.shortturn.dirty = false; $('sheet').classList.remove('open'); $('sheet').classList.remove('compact'); $('sheet').setAttribute('aria-hidden', 'true');
    view.shiftTarget = 0;
    $('sheetBody').innerHTML = '';
    _sheetSig = '';
  }
  function openDispatch(name) {
    ui.selStation = name; ui.dispatch.dir = null;
    openSheet('dispatch', { station: name });
  }
  function renderSheet() {
    if (!ui.sheet) return;
    ensureCityUiModels();
    let title = sheetTitles[ui.sheet] || '';
    let body = '';
    switch (ui.sheet) {
      case 'tasks': title = '任务 ' + sim.tasks.done.length + '/9'; body = renderTasks(); break;
      case 'build': title = '建设'; body = renderBuild(); break;
      case 'routes': title = '线路管理'; body = renderRoutes(); break;
      case 'stations': title = '车站管理'; body = renderStations(); break;
      case 'stats': title = '经营统计'; body = renderStats(); break;
      case 'settings': title = '设置'; body = renderSettings(); break;
      case 'music': title = '背景音乐'; body = renderMusic(); break;
      case 'save': title = '存档与备份'; body = renderSave(); break;
      case 'dispatch': title = ui.args.station + ' 发车'; body = renderDispatch(); break;
      case 'models': title = '选择车型'; body = renderModels(); break;
      case 'newline': title = '快速开新线'; body = renderNewLine(); break;
      case 'routesettings': title = '线路设置'; body = renderRouteSettings(); break;
      case 'shortturn': title = '区间快车'; body = renderShortTurn(); break;
      case 'achv': { const al = sim.achvList(); title = '成就墙 ' + al.filter(a => a.done).length + '/' + al.length; body = renderAchv(al); break; }
      case 'mail': title = '乘客来信'; body = renderMail(); break;
      case 'events': title = '城市动态'; body = renderEvents(); break;
      case 'cities': title = '城市图鉴'; body = renderCities(); break;
    }
    $('sheetTitle').textContent = title;
    const scroll = $('sheetBody').scrollTop;
    $('sheetBody').innerHTML = body;
    if (ui.sheet === 'dispatch' || ui.sheet === 'models' || ui.sheet === 'routesettings' || ui.sheet === 'newline') $('sheetBody').scrollTop = 0; else $('sheetBody').scrollTop = scroll;
    _sheetSig = sheetLiveSig();
  }
  // 线路管理 / 区间快车面板随时间推进自动刷新快车状态（运行中 / 待命 / 今日已收班），避免停留在旧状态
  let _sheetSig = '', _sheetSigAt = 0;
  function sheetLiveSig() {
    if (ui.sheet === 'cities') {
      const p = sim.cityProgress ? sim.cityProgress() : { tasks: 0, totalTasks: 0 };
      const ci = cityUnlockInfo();
      return 'cities|' + cityId + '|' + p.tasks + '|' + p.totalTasks + '|' + globalProgress.unlocked.length + '|' + Object.keys(globalProgress.badges).length + '|' + (ci.frontier ? ci.frontier.id : '') + '|' + ci.frontierTasks + '|' + (ci.frontierDone ? 1 : 0);
    }
    if (ui.sheet === 'tasks') {
      let sig = 'tasks|' + sim.day + '|' + (sim.tasks.current || '') + '|' + sim.tasks.done.length + '|';
      if (sim.daily) for (const t of sim.daily.tasks) sig += t.kind + ':' + (t.done ? 1 : 0) + ':' + Math.round(t.pct || 0) + ':' + t.target + ':' + t.reward + ';';
      return sig;
    }
    if (ui.sheet === 'events') {
      let sig = 'ev|' + sim.day + '|'; const hi = sim.holidayInfo ? sim.holidayInfo() : null; if (hi) sig += hi.name + ';';
      for (const ev of (sim.events ? sim.events.active : [])) sig += ev.id + ':' + Math.floor(Math.max(0, ev.end - sim.simTime) / 60000) + ';';
      sig += '|' + (sim.events ? sim.events.log.length : 0);
      return sig;
    }
    if (ui.sheet === 'mail') {
      let sig = 'mail|' + ui.mailFilter + '|' + (sim.mail && sim.mail.feed ? sim.mail.feed.length : 0) + '|';
      for (const t of (sim.tickets ? sim.tickets() : [])) sig += t.id + ':' + t.status + ':' + (t.repeat || 0) + ':' + Math.floor(Math.max(0, (t.checkAt || 0) - sim.simTime) / 60000) + ';';
      return sig;
    }
    if (ui.sheet !== 'routes' && ui.sheet !== 'shortturn') return '';
    let sig = ui.sheet + '|';
    for (const r of sim.routes) {
      if (r.service === 'shortturn') { const i = sim.shortTurnInfo(r); sig += r.id + ':' + i.statusKey + ':' + i.period + ':' + r.headway + ':' + r.trains.length + ':' + (r._stops ? r._stops.length : 0) + ';'; }
      else sig += r.id + ':' + r.headway + ':' + r.trains.length + ';';
    }
    return sig;
  }
  function refreshSheetLive(now) {
    if (!ui.sheet || (ui.sheet !== 'routes' && ui.sheet !== 'shortturn' && ui.sheet !== 'tasks' && ui.sheet !== 'events' && ui.sheet !== 'mail' && ui.sheet !== 'cities')) return;
    if (now - _sheetSigAt < 600) return; _sheetSigAt = now;
    const sig = sheetLiveSig();
    if (sig && sig !== _sheetSig) renderSheet();
  }

  /* ---------------- 各面板 ---------------- */
  function dailyTaskHTML(t, i) {
    const done = !!t.done;
    const pct = done ? 100 : Math.round(clamp(t.pct || 0, 0, 100));
    let prog = (t.val || 0) + ' / ' + t.target + ' ' + (t.unit || '');
    if (t.kind === 'pax') prog = fm(t.val || 0) + ' / ' + fm(t.target) + ' 人次';
    else if (t.kind === 'revenue') prog = '¥' + fm(t.val || 0) + ' / ¥' + fm(t.target);
    else if (t.kind === 'serveRate') prog = (t.val || 0) + '% / ' + t.target + '%' + (sim.dayTime < (t.gate || 0) ? ' · 12:00 后结算' : '');
    else if (t.kind === 'satEnd') prog = (t.val || 0) + '% / ' + t.target + '%' + (sim.dayTime < (t.gate || 0) ? ' · 20:00 后结算' : '');
    else if (t.kind === 'noCrowd') prog = '超员 ' + (t.val || 0) + ' 站' + (sim.dayTime < (t.gate || 0) ? ' · 16:00 后结算' : '');
    else if (t.kind === 'headway') prog = (t.val || 0) + ' / ' + t.target + ' 条';
    return '<div class="dtask' + (done ? ' done' : '') + '">' +
      '<div class="dtask-row"><div class="dtask-title"><b>' + esc(t.title) + '</b>' + (done ? '<span class="pill on">已完成</span>' : '<span class="pill blue">进行中</span>') + '</div>' +
      (done ? '<span class="dtask-rw">+' + money(t.reward) + '</span>' : '<button class="btn soft small" data-act="daily-swap" data-id="' + i + '">换一个</button>') + '</div>' +
      '<div class="meta">' + esc(t.desc) + '</div>' +
      '<div class="bar' + (done ? ' green' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="dtask-foot"><span>' + prog + '</span><span>' + (done ? '奖励已发放' : '完成奖励 ' + money(t.reward)) + '</span></div></div>';
  }
  function renderTasks() {
    const d = sim.daily;
    const dDone = d ? d.tasks.filter(t => t.done).length : 0; const dTot = d ? d.tasks.length : 0;
    let h = '<div class="sheet-sub">每日运营任务 06:00 刷新，完成即发放财政拨款；铺轨任务可获得拨款并解锁新车型。</div>';
    h += '<div class="sec">今日运营任务 · 第 ' + sim.day + ' 天<small>' + (dTot ? dDone + '/' + dTot + ' 已完成 · ' : '') + '今日奖励 ¥' + fm(d ? (d.reward || 0) : 0) + '</small></div>';
    if (d && d.tasks.length) h += '<div class="card hl daily-card">' + d.tasks.map((t, i) => dailyTaskHTML(t, i)).join('') + '</div>';
    else h += '<div class="card"><div class="meta" style="margin:0">今日暂无运营任务</div></div>';
    const al = sim.achvList(); const aDone = al.filter(a => a.done).length;
    h += '<div class="card"><button class="set-row" data-act="open-achv"><div class="set-main"><b>成就墙 · ' + aDone + ' / ' + al.length + '</b><small>运营里程碑与' + esc(D.CITY.name || '本城') + '地铁冷知识 · 点击查看</small></div><span class="arrow">›</span></button></div>';
    h += '<div class="sec">铺轨任务 · ' + sim.tasks.done.length + '/' + D.TASKS.length + '</div>';
    if (!sim.settings.oldPlayer) h += '<div class="card hl"><div class="card-name">新手引导 <span class="pill blue">第 1 天</span></div><div class="meta">① 点地图上的「' + esc(D.CITY.startStation || D.LINES[0].stations[0]) + '」→ 选择车型与方向 → 发车；② 在「建设」铺轨到下一站，完工后点地图上绿色「通车」气泡或新站即可自动通车；③ 每日 06:00 结算并弹出日报；④ 完成「今日运营任务」可额外领取财政拨款。</div></div>';
    for (const t of D.TASKS) {
      const done = sim.taskDone(t.id), cur = sim.tasks.current === t.id;
      h += '<div class="card ' + (cur ? 'hl' : '') + (done ? ' dim' : '') + '">' +
        '<div class="card-row"><div class="card-name">' + (done ? '<span class="pill on">✓ 已完成</span>' : '<span class="pill ' + (cur ? 'blue' : 'off') + '">' + (cur ? '进行中' : '待完成') + '</span>') + ' ' + t.id + ' ' + esc(t.name) + ' <span class="meta" style="margin:0">' + t.line + '</span></div>' +
        '<b style="font-size:12px;color:' + (done ? '#128a52' : '#d88600') + '">' + (done ? '已拨 ' : '财政拨款 ') + money(t.reward) + '</b></div>' +
        '<div class="meta">' + (done ? '已完成' : '下一步：' + esc(t.desc)) + '</div></div>';
    }
    if (sim.tasks.current) h += '<button class="btn block big orange" data-act="goto-build">前往建设 · 铺通 ' + esc(sim.task(sim.tasks.current).desc.replace('铺通 ', '')) + '</button>';
    else h += '<div class="empty">全部铺轨任务完成，继续自由经营' + esc(D.CITY.name || '本城') + '地铁网吧。</div>';
    return h;
  }

  /* ---------------- P0/P1：成就墙 / 乘客来信 / 城市动态 / 评级 ---------------- */
  function renderAchv(list) {
    list = list || sim.achvList();
    const doneN = list.filter(a => a.done).length;
    let h = '<div class="sheet-sub">共 ' + list.length + ' 项成就 · 已达成 ' + doneN + ' 项 · 达成后解锁对应的' + esc(D.CITY.name || '本城') + '地铁冷知识</div>';
    h += '<div class="card"><div class="card-row"><div class="card-name">收集进度</div><span class="pill ' + (doneN >= list.length ? 'on' : 'blue') + '">' + doneN + ' / ' + list.length + '</span></div><div class="bar ' + (doneN >= list.length ? 'green' : '') + '"><i style="width:' + Math.round(doneN / Math.max(1, list.length) * 100) + '%"></i></div></div>';
    for (const a of list) {
      const pct = a.target > 1 ? Math.round(clamp(a.cur / a.target, 0, 1) * 100) : (a.done ? 100 : 0);
      h += '<div class="card achv-card' + (a.done ? ' done' : '') + '">' +
        '<div class="card-row"><div class="card-name"><span class="achv-medal">' + (a.done ? '🏆' : '🔒') + '</span>' + esc(a.name) + '</div>' + (a.done ? '<span class="pill on">第 ' + a.day + ' 天达成</span>' : '<span class="pill off">未达成</span>') + '</div>' +
        '<div class="meta">' + esc(a.desc) + (a.target > 1 ? ' · ' + fm(Math.min(a.cur, a.target)) + ' / ' + fm(a.target) : '') + '</div>' +
        (a.target > 1 && !a.done ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '') +
        '<div class="achv-trivia">' + (a.done ? '💡 ' + esc(a.trivia) : '达成后解锁' + esc(D.CITY.name || '本城') + '地铁冷知识') + '</div></div>';
    }
    return h;
  }
  const MAIL_META = { complaint: { ic: '😤', name: '投诉', cls: 'bad' }, praise: { ic: '👍', name: '点赞', cls: 'good' }, news: { ic: '📰', name: '播报', cls: 'blue' }, event: { ic: '⚠', name: '城市事件', cls: 'warn' } };
  const TICKET_META = {
    headway: { ic: '⏱', name: '间隔过长' }, addTrain: { ic: '🚃', name: '运力不足' },
    platform: { ic: '🚉', name: '站台容量' }, delay: { ic: '🕒', name: '列车晚点' },
    event: { ic: '⚡', name: '突发扰动' }, satisfaction: { ic: '📊', name: '满意度反馈' },
    crowd: { ic: '👥', name: '大客流' },
  };
  const TICKET_STATUS = { open: { name: '待处理', cls: 'red' }, pending: { name: '处置中', cls: 'blue' }, resolved: { name: '已解决 ✓', cls: 'on' }, expired: { name: '待复查', cls: 'orange' } };
  function ticketCard(t) {
    const meta = TICKET_META[t.kind] || TICKET_META.crowd;
    const st = TICKET_STATUS[t.status] || TICKET_STATUS.open;
    const when = sim.dateString(t.createdDay || sim.day).slice(5) + ' ' + sim.hhmm((21600 + (t.createdAt || 0)) % 86400);
    let h = '<div class="card tk-card tk-' + t.status + '">' +
      '<div class="card-row"><div class="card-name"><span class="tk-ic">' + meta.ic + '</span>' + esc(meta.name) + ' · ' + esc(t.station) + '</div><span class="pill ' + st.cls + '">' + st.name + '</span></div>' +
      '<div class="meta" style="margin:2px 0 6px">' + when + (t.repeat > 0 ? ' · ' + (t.repeat < 9 ? t.repeat + 1 : '10+') + ' 位乘客反映' : '') + '</div>' +
      '<div class="tk-text">' + esc(t.text) + '</div>' +
      '<details class="tk-diag"><summary>站务诊断依据</summary><div class="tk-diag-body">' + esc(t.diagnosis || '') + '</div></details>';
    if (t.status === 'resolved') {
      h += '<div class="tk-res">' + esc(t.followUp || '') + '</div>';
    } else {
      if (t.status === 'pending') {
        h += '<div class="tk-pending">已执行「' + esc(t.actionLabel || t.actionType || '处置') + '」 · 约 ' + fmtDur(Math.max(0, (t.checkAt || 0) - sim.simTime)) + '后回访</div>';
        if (t.escalation) h += '<div class="tk-esc">' + esc(t.escalation) + '</div>';
      } else if (t.escalation) h += '<div class="tk-esc">' + esc(t.escalation) + '</div>';
      const pool = t.status === 'pending'
        ? (t.escalation ? (t.actions || []).map((a, i) => ({ a, i })).filter(x => x.a.type !== t.actionType) : [])
        : (t.actions || []).map((a, i) => ({ a, i }));
      const acts = pool.map(({ a, i }, k) => {
        const can = a.type === 'headway' || a.type === 'openShortTurn' || a.type === 'waitEvent' || (a.cost || 0) <= sim.cash;
        const cost = a.cost > 0 ? ' <small>(' + money(a.cost) + ')</small>' : '';
        const lb = t.status === 'pending' ? '追加处置：' + a.label : a.label;
        return '<button class="btn ' + (k === 0 ? 'soft' : 'ghost') + ' small" data-act="ticket-act" data-id="' + esc(t.id) + '" data-idx="' + i + '"' + (can ? '' : ' disabled') + '>' + esc(lb) + cost + '</button>';
      }).join('');
      if (acts) h += '<div class="tk-acts">' + acts + '</div>';
    }
    let go = '';
    if (t.station && sim.stations[t.station] && sim.stations[t.station].built) go = '<button class="btn ghost small" data-act="ticket-go" data-station="' + esc(t.station) + '">前往 ' + esc(t.station) + '</button>';
    else if (t.lineId) go = '<button class="btn ghost small" data-act="ticket-go" data-line="' + esc(t.lineId) + '">查看线路</button>';
    h += '<div class="btn-row">' + go + '</div></div>';
    return h;
  }
  function renderMail() {
    const feed = sim.readMail();
    const ts = sim.tickets ? sim.tickets().slice().reverse() : [];
    const st = sim.ticketStats ? sim.ticketStats() : { open: 0, pending: 0, resolved: 0, expired: 0, resolvedTotal: 0 };
    const flt = ui.mailFilter || 'all';
    let h = '<div class="sheet-sub">乘客诉求工单 · 系统诊断根因，一键处置并跟踪回访 · 累计妥善解决 ' + st.resolvedTotal + ' 条</div>';
    h += '<div class="card"><div class="card-row"><div class="card-name">服务台概览</div><span class="pill ' + (st.open > 0 ? 'red' : 'on') + '">待处理 ' + st.open + ' · 处置中 ' + st.pending + '</span></div>' +
      '<div class="meta">已解决 ' + st.resolved + ' · 待复查 ' + st.expired + ' · 当前诉求按根因自动生成，处置后 1 小时回访效果</div>' +
      '<div class="chips" style="margin-top:8px">' +
      [['all', '全部 ' + st.total], ['open', '待处理 ' + st.open], ['pending', '处置中 ' + st.pending], ['resolved', '已解决 ' + st.resolved], ['expired', '待复查 ' + st.expired]]
        .map(([k, lb]) => '<button class="chip' + (flt === k ? ' active' : '') + '" data-act="mail-filter" data-id="' + k + '">' + lb + '</button>').join('') +
      '</div></div>';
    const shown = flt === 'all' ? ts : ts.filter(t => t.status === flt);
    if (shown.length) for (const t of shown) h += ticketCard(t);
    else h += '<div class="empty">' + (ts.length ? '该状态下暂无诉求。' : '暂无乘客诉求。站台拥挤、发车间隔过长、晚点或突发事件时会自动生成可处置工单。') + '</div>';
    h += '<div class="sec">消息与播报 · ' + feed.length + ' 条</div>';
    if (!feed.length) h += '<div class="empty">暂无播报。发车、新站开通或城市事件发生时会出现在这里。</div>';
    const list = feed.slice(-16).reverse();
    for (const m of list) {
      const mm = MAIL_META[m.kind] || MAIL_META.news;
      let go = '';
      if (m.station) go = '<button class="btn soft small" data-act="mail-go" data-station="' + esc(m.station) + '">前往 ' + esc(m.station) + '</button>';
      else if (m.lineId) go = '<button class="btn soft small" data-act="mail-go" data-line="' + esc(m.lineId) + '">查看线路</button>';
      h += '<div class="card mail-item ' + mm.cls + '"><div class="card-row"><div class="card-name"><span class="mail-ic">' + mm.ic + '</span>' + mm.name + '</div><span class="meta" style="margin:0">' + sim.dateString(m.day).slice(5) + ' ' + esc(m.clock) + '</span></div>' +
        '<div class="mail-text">' + esc(m.text) + '</div>' + (go ? '<div class="btn-row">' + go + '</div>' : '') + '</div>';
    }
    h += '<button class="btn block ghost" data-act="open-events" style="margin-top:4px">查看城市动态</button>';
    return h;
  }
  function renderEvents() {
    const act = sim.activeEvents();
    let h = '<div class="sheet-sub">城市日历与突发事件 · 处置得当可获应急处置奖励 · 下一场随机事件：' + (sim.nextEventDays() > 0 ? sim.nextEventDays() + ' 天后' : '今天内') + '</div>';
    if (!act.length) h += '<div class="card"><div class="meta" style="margin:0">当前没有进行中的城市事件。平时把站台秩序与准点率维持好，突发事件来了也不慌。</div></div>';
    for (const e of act) {
      const go = e.holiday ? '<button class="btn soft small" data-act="open-stats">查看经营统计</button>' : (e.station ? '<button class="btn soft small" data-act="mail-go" data-station="' + esc(e.station) + '">前往 ' + esc(e.station) + ' 调度</button>' : '<button class="btn soft small" data-act="open-routes">前往线路管理</button>');
      h += '<div class="card ev-card ev-' + e.kind + '"><div class="card-row"><div class="card-name"><span class="ev-ic">' + e.icon + '</span>' + esc(e.title) + '</div><span class="pill ' + (e.holiday ? 'orange' : 'red') + '">' + (e.holiday ? '节日客流' : '剩余 ' + fmtDur(e.remain || 0)) + '</span></div>' +
        '<div class="meta">' + esc(e.desc) + '</div>' +
        '<div class="ev-tip">💡 ' + esc(e.tip) + (e.until && !e.holiday ? ' · 预计 ' + e.until + ' 结束' : '') + '</div>' +
        '<div class="btn-row">' + go + '</div></div>';
    }
    const log = sim.events ? sim.events.log.slice(-6).reverse() : [];
    h += '<div class="sec">近期事件记录</div>';
    if (!log.length) h += '<div class="empty">暂无历史事件</div>';
    for (const lg of log) h += '<div class="card"><div class="card-row"><div class="card-name">' + lg.icon + ' ' + esc(lg.title) + ' <span class="pill ' + (lg.success ? 'on' : 'off') + '">' + (lg.success ? '处置得当' : '未达标') + '</span></div><span class="meta" style="margin:0">第 ' + lg.day + ' 天</span></div><div class="meta">' + esc(lg.note) + (lg.reward ? ' · 奖励 ' + money(lg.reward) : '') + '</div></div>';
    h += '<button class="btn block ghost" data-act="open-mail" style="margin-top:4px">查看乘客来信</button>';
    return h;
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const h2 = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    return h2 > 0 ? (h2 + ' 小时 ' + m + ' 分') : (m + ' 分');
  }
  function gradeClass(g) { return g === 'S' ? 'gs' : g === 'A' ? 'ga' : g === 'B' ? 'gb' : 'gc'; }
  function ratingBadge(g) { return '<span class="grade-badge ' + gradeClass(g) + '">' + esc(g) + '</span>'; }
  function ratingDim(name, v, w) {
    v = Math.round(clamp(v || 0, 0, 100));
    return '<div class="rating-dim"><span>' + name + ' <i>' + w + '%</i></span><div class="bar ' + (v >= 85 ? 'green' : v >= 65 ? 'orange' : 'red') + '"><i style="width:' + v + '%"></i></div><b>' + v + '</b></div>';
  }
  function showRating(x, isMonth) {
    const parts = x.parts || {};
    const h = '<h3>' + (isMonth ? '月度运营评级' : '周报') + '</h3>' +
      '<div class="sub">' + esc(x.label) + ' · 共 ' + x.days + ' 天 · ' + sim.dateString(x.fromDay) + ' 至 ' + sim.dateString(x.toDay) + '</div>' +
      '<div class="rating-head"><div class="grade-badge huge ' + gradeClass(x.grade) + '">' + esc(x.grade) + '</div><div class="rating-head-main"><b>' + esc(x.title) + ' · 综合得分 ' + x.score + '</b><div class="meta" style="margin-top:3px">' + esc(x.comment) + '</div></div></div>' +
      '<div class="report-grid">' +
      '<div class="r-item"><span>客运量</span><b class="blue">' + fm(x.boarded) + ' 人次</b></div>' +
      '<div class="r-item"><span>票款收入</span><b class="green">+¥' + fm(x.revenue) + '</b></div>' +
      '<div class="r-item"><span>运营成本</span><b class="red">-¥' + fm(x.cost) + '</b></div>' +
      '<div class="r-item"><span>结余</span><b class="' + (x.profit >= 0 ? 'green' : 'red') + '">' + (x.profit >= 0 ? '+' : '-') + '¥' + fm(Math.abs(x.profit)) + '</b></div>' +
      '<div class="r-item"><span>平均满意度</span><b>' + Math.round(x.avgSat) + '%</b></div>' +
      '<div class="r-item"><span>运走率</span><b>' + pc(x.servedRate) + '</b></div>' +
      '<div class="r-item"><span>平均晚点率</span><b>' + pc(x.lateRate) + '</b></div>' +
      '<div class="r-item"><span>运走 / 拒载</span><b>' + fm(x.alighted) + ' / ' + fm(x.denied) + '</b></div></div>' +
      '<div class="rating-dims">' + ratingDim('满意度', parts.sat, 35) + ratingDim('准点率', parts.punctual, 20) + ratingDim('运走率', parts.served, 25) + ratingDim('盈利能力', parts.profitScore, 20) + '</div>' +
      '<div class="meta" style="margin-top:8px">评分 = 35% 满意度 + 20% 准点率 + 25% 运走率 + 20% 盈利能力 · 评级线：S ≥ 92 / A ≥ 82 / B ≥ 68 / C &lt; 68</div>' +
      (x.bonus ? '<div class="meta" style="color:#128a52">评级奖励已到账：+' + money(x.bonus) + '（财政拨款）</div>' : '<div class="meta">本周期未达 A 级，无评级奖励；继续优化指标即可提升。</div>') +
      '<button class="btn block big" data-act="close-report" style="margin-top:14px">' + (isMonth ? '继续经营' : '继续') + '</button>';
    $('modalCard').innerHTML = h; $('modal').hidden = false;
  }
  function showWeekly(w) { AudioBox.sfx('rating'); showRating(w, false); }
  function showMonthly(m) { AudioBox.sfx('rating'); showRating(m, true); }

  function renderBuild() {
    let h = '<div class="sheet-sub">资金 ' + money(sim.cash) + ' · 累计建设投入 ' + money(totalInvest()) + '</div>' +
      '<div class="card hl" style="margin-bottom:8px"><div class="meta" style="margin:0">按真实铺轨逻辑<b>一个站接一个站依次建设</b>：同一条线每次只推进 1 个区间，完工后才开放下一站，不会从同一座换乘站同时向两侧分叉或跳站。想换方向点「往 XX 方向」即可；不同线路之间可以同时开工。铺通任意 1 段即可点「发车 / 通车」接入本线主交路，无需整线铺完。</div></div>';
    const infos = [];
    for (const L of D.LINES) { const info = sim.buildLineInfo(L.id); if (info && (info.seg || info.busy)) infos.push(info); }
    const ready = infos.filter(x => x.seg);
    const building = [];
    for (const id in sim.segs) { const s = sim.segs[id]; if (s.building) building.push(s); }
    building.sort((a, b) => a.line.localeCompare(b.line) || a.id.localeCompare(b.id));

    h += '<div class="sec">可开工 ' + ready.length + ' 段 <span style="font-weight:400;font-size:11px;color:#718096">（每条线 1 站，依次推进）</span></div>';
    if (!ready.length) {
      h += '<div class="empty">' + (building.length ? '在建区间完工后自动开放下一站，也可在下方换向规划' : '暂无可开工区间：请先通车既有车站或等待在建完工') + '</div>';
    }
    for (const info of ready) {
      const s = info.seg; const L = sim.line(s.line); const grades = sim.gradesForLine(s.line);
      const picked = ui.segGrades[s.id]; const g = grades.indexOf(picked) >= 0 ? picked : L.vmax;
      const cost = sim.buildCost(s.id, g); const days = (s.km / P.buildKmPerDay).toFixed(2);
      const can = sim.cash >= cost;
      const nextBuilt = sim.stations[info.nextName].built;
      let gradeRow = '';
      if (grades.length > 1) {
        gradeRow = '<div class="grade-row" style="margin-top:6px">' + grades.map(gg => '<button class="chip sm ' + (gg === g ? 'on' : '') + '" data-act="seg-grade" data-id="' + s.id + '" data-g="' + gg + '">' + gg + ' 级 · ' + money(sim.buildCost(s.id, gg)) + '</button>').join('') + '</div>' +
          '<div class="meta">按 ' + g + ' km/h 建设 · 工期 ' + days + ' 天</div>';
      } else {
        gradeRow = '<div class="meta">本线限速 ' + L.vmax + ' km/h，按 ' + g + ' 级建设 · 工期 ' + days + ' 天</div>';
      }
      const dirChips = '<div class="chips" style="margin:6px 0 2px">' +
        '<button class="chip sm ' + (info.dir === -1 ? 'on' : '') + '" data-act="build-dir" data-line="' + s.line + '" data-dir="-1">往 ' + esc(info.term0) + ' 方向</button>' +
        '<button class="chip sm ' + (info.dir === 1 ? 'on' : '') + '" data-act="build-dir" data-line="' + s.line + '" data-dir="1">往 ' + esc(info.term1) + ' 方向</button></div>';
      const taskLine = info.taskHint ? '<div class="meta" style="color:#2f6bff;font-weight:600">' + esc(info.taskHint.id + ' ' + info.taskHint.name) + '：' + esc(info.taskHint.desc) + '</div>' : '';
      h += '<div class="card"><div class="seg-card"><div style="flex:1;min-width:0">' +
        '<div class="seg-name">' + lineTag(s.line) + ' ' + esc(s.a) + '—' + esc(s.b) + ' <span class="pill">' + g + ' 级</span></div>' +
        dirChips +
        '<div class="meta">' + s.km.toFixed(2) + ' km · 从「' + esc(info.anchorName) + '」延伸 · ' + (nextBuilt ? '接通已建站 <b>' + esc(info.nextName) + '</b>' : '新建 <b>' + esc(info.nextName) + '</b> 站') + '</div>' +
        taskLine + gradeRow +
        '<div class="meta">开工 <b style="color:#d88600">' + money(cost) + '</b> · 完工后自动开放下一站</div></div>' +
        '<button class="btn small ' + (can ? 'orange' : '') + '" data-act="build-start" data-id="' + s.id + '" ' + (can ? '' : 'disabled') + '>开工</button></div></div>';
    }
    if (building.length) {
      h += '<div class="sec">在建 ' + building.length + ' 段</div>';
      for (const s of building) {
        const g = s.grade;
        h += '<div class="card"><div class="card-row"><div class="card-name">' + lineTag(s.line) + ' ' + esc(s.a) + '—' + esc(s.b) + '</div><span class="pill orange live-pct" data-live-seg="' + s.id + '">' + Math.round((s.progress || 0) * 100) + '%</span></div>' +
          '<div class="bar orange"><i class="live-fill" data-live-seg="' + s.id + '" style="width:' + Math.round((s.progress || 0) * 100) + '%"></i></div><div class="meta">' + g + ' 级 · ' + s.km.toFixed(2) + ' km · 本线施工中，完工后开放下一站并可一键发车/通车</div></div>';
      }
    }
    h += '<div class="foot-note">提示：同一条线沿选定方向逐站延伸；如需改修另一侧（如大剧院往湖贝/莲塘），点「往 XX 方向」切换即可。新区间铺通后，地图与顶部会出现「通车 / 发车」气泡。</div>';
    return h;
  }

  function fmtMin(sec) { return (sec / 60).toFixed(1).replace(/\.0$/, ''); }
  function autoDetail(plan) {
    const changes = plan.headwayChanges || [];
    if (!plan.totalDeficit && !changes.length) return '<div class="meta" style="margin-top:8px">各线配车与发车间隔已满足当前客流，无需调整。</div>';
    let h = '<div style="margin-top:10px;border-top:1px dashed #dbe5f0;padding-top:8px">';
    for (const it of plan.items) {
      if (!it.deficit && !it.headwayChange) continue;
      const hwTxt = it.headwayChange ? ' · 间隔 ' + fmtMin(it.headwayNow) + '→' + fmtMin(it.headwayNeed) + ' 分钟' : '';
      h += '<div class="kv" style="margin-top:4px"><span>' + esc(it.label) + '</span><b>需 ' + it.need + ' 列 · 现有 ' + it.have + ' · 增开 ' + it.buy + hwTxt + '</b></div>';
      if (!it.headwayChange && it.relaxHeadway > it.headwayNow && it.needIfRelax < it.need) h += '<div class="meta">当前间隔 ' + fmtMin(it.headwayNow) + ' 分钟需 ' + it.need + ' 列；如放宽到 ' + fmtMin(it.relaxHeadway) + ' 分钟，只需 ' + it.needIfRelax + ' 列（可在「设置」里改间隔）</div>';
    }
    const buyTotal = plan.items.reduce((a, x) => a + (x.buy || 0), 0);
    const cost = plan.items.reduce((a, x) => a + (x.affordCost || 0), 0);
    const actTxt = buyTotal ? ('增开 ' + buyTotal + ' 列' + (changes.length ? '并调整 ' + changes.length + ' 条间隔' : '')) : ('调整 ' + changes.length + ' 条发车间隔');
    h += '<div class="meta" style="margin-top:8px">' + (buyTotal ? '增开 ' + buyTotal + ' 列 · 约 <b style="color:#d88600">' + money(cost) + '</b> · 增开后余额 ' + money(plan.cashAfter) + (plan.canFully ? '' : '（资金有限，仅配可负担部分）') : '') + (buyTotal && changes.length ? '；' : '') + (changes.length ? '同步调整 ' + changes.length + ' 条发车间隔' : '') + '</div>';
    if (plan.warnings.segments.length) {
      h += '<div class="meta" style="color:#c9502e">容量：' + plan.warnings.segments.slice(0, 2).map(w => w.a + '—' + w.b + ' ' + Math.round(w.load * 100) + '%（已饱和）').join('；') + '</div>';
    }
    if (plan.warnings.platforms.length) {
      const p = plan.warnings.platforms;
      h += '<div class="meta" style="color:#c9502e">站台：' + esc(p[0].station) + ' ' + p[0].need + '/' + p[0].platforms + '（已满载）' + (p.length > 1 ? ' 等 ' + p.length + ' 处' : '') + '</div>';
    }
    h += '<div class="btn-row"><button class="btn ' + (ui.autoArmed ? 'orange' : '') + '" data-act="auto-apply" ' + (buyTotal || changes.length ? '' : 'disabled') + '>' + (ui.autoArmed ? '再次点击确认' + actTxt : '确认' + actTxt) + '</button></div>';
    if (ui.autoArmed) h += '<div class="meta">再次点击确认 · 点击其他按钮即取消</div>';
    h += '</div>';
    return h;
  }

  function opBrief(lineId) {
    const op = (sim.line(lineId) || {}).op; if (!op) return '';
    return sim.hhmm(op.out[0]) + '–' + sim.hhmm(op.out[1]);
  }
  function opDetail(lineId) {
    const L = sim.line(lineId); const op = L && L.op; if (!op) return '';
    const n = L.stations; const a = n[0], b = n[n.length - 1]; const seg = w => sim.hhmm(w[0]) + '–' + sim.hhmm(w[1]);
    return '往' + b + ' ' + seg(op.out) + ' · 往' + a + ' ' + seg(op.in);
  }
  function shortTurnLabel(r) { const i = sim.shortTurnInfo(r); return i ? i.label : '区间快车'; }
  function shortTurnRouteOrder(r) { const i = sim.shortTurnInfo(r); return i ? ['am', 'pm', 'all'].indexOf(i.period) : 9; }
  function shortTurnStopsText(r) { const L = sim.line(r.lineId); return (r._stops || []).map(i => L.stations[i]).join(' → '); }
  // 区间快车总览：按线路分组，早/晚高峰/全天固定展示并标注当前状态，方便集中管理同一线路下的快车
  function renderShortTurnOverview() {
    const groups = {};
    for (const r of sim.routes) { if (r.service === 'shortturn') (groups[r.lineId] = groups[r.lineId] || []).push(r); }
    const lids = D.LINES.map(l => l.id).filter(id => groups[id]);
    if (!lids.length) return '';
    let h = '<div class="sec">区间快车 · 按线路管理 <span style="font-weight:400;font-size:11px;color:#718096">（早/晚高峰固定展示，不随当前时段隐藏）</span></div>';
    for (const lid of lids) {
      const list = groups[lid].slice().sort((a, b) => shortTurnRouteOrder(a) - shortTurnRouteOrder(b));
      h += '<div class="card st-line-card"><div class="card-row"><div class="card-name">' + lineTag(lid) + ' <span class="pill blue">' + list.length + ' 条快车</span></div>' +
        '<button class="btn soft small" data-act="open-shortturn" data-id="' + lid + '">＋ 增设时段</button></div>';
      for (const r of list) {
        const inf = sim.shortTurnInfo(r);
        h += '<div class="st-row"><div class="st-row-main"><div class="st-row-tags">' +
          '<span class="pill blue">⚡ ' + inf.label + '</span><span class="pill ' + inf.pillClass + '">' + inf.status + '</span></div>' +
          '<div class="meta">' + inf.rangeLabel + ' · ' + esc(sim.routeName(r)) + ' · 停 ' + (r._stops ? r._stops.length : 0) + ' 站 · ' + r.trains.length + ' 列 · 间隔 ' + Math.round(r.headway / 60) + ' 分</div></div>' +
          '<button class="btn soft small" data-act="edit-shortturn" data-id="' + r.id + '">编辑</button></div>';
      }
      h += '</div>';
    }
    return h;
  }
  function renderRoutes() {
    const plan = sim.computeAutoPlan(); ui.autoPlan = plan;
    const buyTotal = plan.items.reduce((a, x) => a + (x.buy || 0), 0);
    const changeN = (plan.headwayChanges || []).length;
    const stCount = sim.routes.filter(r => r.service === 'shortturn').length;
    let h = '<div class="sheet-sub">' + sim.routes.length + ' 条交路 · 运行中' + (stCount ? ' · 含 ' + stCount + ' 条区间快车（按线路与时段自动排序）' : '') + '</div>';
    h += '<div class="btn-row" style="margin-bottom:8px"><button class="btn soft small" data-act="new-line">＋ 快速开新线</button><button class="btn soft small" data-act="open-shortturn">⚡ 开通区间快车</button></div>';
    h += renderShortTurnOverview();
    h += '<div class="card hl"><div class="card-row"><div class="card-name">自动配车</div><span class="pill ' + ((plan.totalDeficit || changeN) ? (plan.totalDeficit && !plan.canFully ? 'orange' : 'on') : 'on') + '">' + ((plan.totalDeficit || changeN) ? (plan.totalDeficit && !plan.canFully ? '资金受限' : (plan.totalDeficit ? '本次可全部配足' : '建议调整间隔')) : '运力充足') + '</span></div>' +
      '<div class="meta">按当前客流与发车间隔估算' + (buyTotal ? ' · 本次可增开 ' + buyTotal + ' 列' : '') + (changeN ? ' · 建议调整 ' + changeN + ' 条间隔' : '') + '</div>' +
      '<div class="btn-row"><button class="btn soft small" data-act="auto-toggle">' + (ui.autoOpen ? '收起方案' : '查看方案') + '</button></div>' +
      (ui.autoOpen ? autoDetail(plan) : '') + '</div>';
    if (!sim.routes.length) { h += '<div class="empty">还没有交路。点地图上的车站「发车」，或使用「快速开新线」。</div>'; return h; }
    h += '<div class="sec">全部交路</div>';
    const lineOrder = {}; D.LINES.forEach((l, i) => { lineOrder[l.id] = i; });
    const svcOrder = r => r.service === 'local' ? 0 : r.service === 'express' ? 1 : r.service === 'shortturn' ? 2 : 3;
    const ordered = sim.routes.slice().sort((a, b) => (lineOrder[a.lineId] - lineOrder[b.lineId]) || (svcOrder(a) - svcOrder(b)) || (shortTurnRouteOrder(a) - shortTurnRouteOrder(b)) || (a.fromIdx - b.fromIdx));
    for (const r of ordered) {
      const L = sim.line(r.lineId); const sp = sim.routeSpeed(r);
      const trains = r.trains.map(id => sim.trainById[id]).filter(Boolean);
      const load = trains.reduce((a, t) => a + (t.load || 0), 0); const cap = trains.length * sim.trainCapacity(r);
      const bench = r.benchmark && sim.trainById[r.benchmark];
      const opSt = sim.lineStatus ? sim.lineStatus(r.lineId) : { open: true };
      const stInfo = r.service === 'shortturn' ? sim.shortTurnInfo(r) : null;
      const headPills = stInfo
        ? ' <span class="pill blue">⚡ ' + stInfo.label + '</span> <span class="pill ' + stInfo.pillClass + '">' + stInfo.status + '</span>'
        : (r.service === 'express' ? ' <span class="pill orange">大站快车</span>' : '');
      const lineClosedPill = (!stInfo && !opSt.open) ? ' <span class="pill off">已收车</span>' : '';
      const metaLine = stInfo
        ? '运营 ' + sp + ' km/h · 间隔 ' + Math.round(r.headway / 60) + ' 分钟 · 运行时段 ' + stInfo.rangeLabel + '（' + stInfo.shortLabel + '）· 今日载客 ' + Math.round(r.dayBoarded || 0) + ' 人'
        : '运营 ' + sp + ' km/h · 间隔 ' + Math.round(r.headway / 60) + ' 分钟 · 首末班 ' + opBrief(r.lineId) + ' · 今日载客 ' + Math.round(r.dayBoarded || 0) + ' 人';
      h += '<div class="card">' +
        '<div class="card-row"><div class="card-name">' + lineTag(r.lineId) + ' ' + esc(sim.routeName(r)) + headPills + (bench ? ' <span class="pill blue">标杆 ' + bench.id + '</span>' : '') + lineClosedPill + '</div>' +
        '<span class="pill">' + r.trains.length + ' 列</span></div>' +
        '<div class="meta">' + metaLine + '</div>' +
        (stInfo ? '<div class="meta" style="color:#2f6bff">停靠 ' + esc(shortTurnStopsText(r)) + '（停 ' + (r._stops ? r._stops.length : 0) + ' 站 · 跳 ' + Math.max(0, (r.toIdx - r.fromIdx + 1) - (r._stops ? r._stops.length : 0)) + ' 站）</div>' : '') +
        '<div class="kv-grid"><div class="kv"><span>车上 / 定员</span><b>' + Math.round(load) + ' / ' + cap + ' 人</b></div>' +
        '<div class="kv"><span>列车编组</span><b>' + (r.consist === 'long' ? '长编组' : '标准编组') + ' · ' + sim.model(r.modelId).name.replace('列车', '') + '</b></div></div>' +
        '<div class="btn-row">' + (stInfo ? '<button class="btn soft small" data-act="edit-shortturn" data-id="' + r.id + '">编辑快车</button>' : '') +
        '<button class="btn soft small" data-act="route-add" data-id="' + r.id + '">增开</button>' +
        '<button class="btn soft small" data-act="route-settings" data-id="' + r.id + '">设置</button>' +
        '<button class="btn soft small" data-act="route-bench" data-id="' + r.id + '">' + (bench ? '取消标杆' : '设标杆') + '</button>' +
        '<button class="btn warn small" data-act="route-close" data-id="' + r.id + '">关线</button></div></div>';
    }
    return h;
  }

  function renderNewLine() {
    const lineIds = {}; for (const id in sim.segs) { if (sim.segs[id].built) lineIds[sim.segs[id].line] = 1; }
    const ids = D.LINES.map(l => l.id).filter(id => lineIds[id]);
    if (!ids.length) return '<div class="empty">尚无已铺通的线路</div>';
    const nl = ui.newLine; if (!nl.lineId || ids.indexOf(nl.lineId) < 0) { nl.lineId = ids[0]; nl.fromIdx = 0; nl.toIdx = 1; }
    const L = sim.line(nl.lineId);
    const builtIdx = []; for (let i = 0; i < L.stations.length; i++) if (sim.stations[L.stations[i]].built) builtIdx.push(i);
    if (builtIdx.length >= 2) {
      if (builtIdx.indexOf(nl.fromIdx) < 0) nl.fromIdx = builtIdx[0];
      if (builtIdx.indexOf(nl.toIdx) < 0 || nl.toIdx === nl.fromIdx) nl.toIdx = builtIdx[builtIdx.length - 1];
    }
    let h = '<div class="sheet-sub">选择起点与途经站，确认车型与时刻后开通</div><div class="sec">选择线路</div><div class="chips">';
    for (const id of ids) { const l = sim.line(id); h += '<button class="chip ' + (nl.lineId === id ? 'on' : '') + '" data-act="nl-line" data-id="' + id + '"><span class="dot" style="background:' + l.color + '"></span>' + l.name + ' ' + l.nick + '</button>'; }
    h += '</div>';
    h += '<div class="meta" style="margin:2px 2px 0">运营时间（' + esc(D.CITY.name || '本城') + '地铁工作日时刻）：' + opDetail(nl.lineId) + '</div>';
    h += '<div class="sec">起点站 / 终点站</div><div class="consist-row">';
    h += '<div class="consist"><b style="font-size:11px;color:#7c8b9d;font-weight:600">起点站</b><select id="nlFrom" data-change="nl-from" style="width:100%;margin-top:4px;border:0;background:transparent;font-size:13px;font-weight:800;outline:none">' + builtIdx.map(i => '<option value="' + i + '" ' + (i === nl.fromIdx ? 'selected' : '') + '>' + L.stations[i] + '</option>').join('') + '</select></div>';
    h += '<div class="consist"><b style="font-size:11px;color:#7c8b9d;font-weight:600">终点站</b><select id="nlTo" data-change="nl-to" style="width:100%;margin-top:4px;border:0;background:transparent;font-size:13px;font-weight:800;outline:none">' + builtIdx.map(i => '<option value="' + i + '" ' + (i === nl.toIdx ? 'selected' : '') + '>' + L.stations[i] + '</option>').join('') + '</select></div></div>';
    if (builtIdx.length < 2) h += '<div class="meta" style="color:#c9502e">该线路已通车车站不足 2 座，先铺轨</div>';
    const m = sim.model(nl.model); const unlocked = sim.modelUnlocked(nl.model);
    h += '<div class="sec">车型</div><button class="card tap" style="width:100%;text-align:left" data-act="open-models"><div class="card-row"><div style="flex:1"><div class="card-name">' + m.name + ' <span class="pill ' + (unlocked ? 'on' : 'off') + '">' + m.tag + '</span></div><div class="meta">' + m.vmax + ' km/h · ' + (nl.consist === 'long' && m.longOk ? 8 : m.cars) + ' 节 · 定员 ' + sim.trainCapacityBy(m.id, nl.consist) + ' 人</div><div class="meta">车价 ' + money(sim.trainPrice(m.id, nl.consist)) + (unlocked ? '' : ' · 未解锁') + '</div></div><div class="model-art" style="width:104px;flex:0 0 104px">' + trainSVG(m, nl.consist, sim.line(nl.lineId).color) + '</div></div></button>';
    h += '<div class="sec">发车间隔</div><div class="chips">' + [120, 180, 300, 480].map(v => '<button class="chip ' + (nl.hw === v ? 'on' : '') + '" data-act="nl-hw" data-id="' + v + '">' + (v / 60) + ' 分钟</button>').join('') + '</div>';
    h += '<div class="sec">停站模式</div><div class="chips"><button class="chip ' + (nl.service === 'local' ? 'on' : '') + '" data-act="nl-svc" data-id="local">站站停</button><button class="chip ' + (nl.service === 'express' ? 'on' : '') + '" data-act="nl-svc" data-id="express">大站快车（仅枢纽/高权重站）</button><button class="chip" data-act="open-shortturn" data-id="' + esc(nl.lineId || '') + '">⚡ 自定义区间快车</button></div>';
    const price = sim.trainPrice(nl.model, nl.consist); const can = unlocked && sim.cash >= price && builtIdx.length >= 2;
    h += '<div style="height:12px"></div><button class="btn block big" data-act="create-route" ' + (can ? '' : 'disabled') + '>开通并购买 1 列（' + money(price) + '）</button><div class="foot-note">开通后可在「线路管理 → 自动配车」补足运力；在「设置」里延长交路。</div>';
    return h;
  }

  function renderRouteSettings() {
    const r = sim.route(ui.args.routeId); if (!r) return '<div class="empty">线路不存在</div>';
    const L = sim.line(r.lineId);
    const builtIdx = []; for (let i = 0; i < L.stations.length; i++) if (sim.stations[L.stations[i]].built) builtIdx.push(i);
    let h = '<div class="sheet-sub">' + lineTag(r.lineId) + ' ' + esc(sim.routeName(r)) + ' · 在跑 ' + r.trains.length + ' 列</div>';
    h += '<div class="card" style="margin-bottom:8px"><div class="meta" style="margin:0">运营时间（' + esc(D.CITY.name || '本城') + '地铁工作日时刻）：' + opDetail(r.lineId) + '。首班前与末班后列车回库停运，不载客；次日首班恢复。</div></div>';
    h += '<div class="sec">运行区间</div><div class="consist-row"><div class="consist"><b style="font-size:11px;color:#7c8b9d;font-weight:600">起点站</b><select data-change="rs-from" style="width:100%;margin-top:4px;border:0;background:transparent;font-size:13px;font-weight:800">' + builtIdx.map(i => '<option value="' + i + '" ' + (i === r.fromIdx ? 'selected' : '') + '>' + L.stations[i] + '</option>').join('') + '</select></div><div class="consist"><b style="font-size:11px;color:#7c8b9d;font-weight:600">终点站</b><select data-change="rs-to" style="width:100%;margin-top:4px;border:0;background:transparent;font-size:13px;font-weight:800">' + builtIdx.map(i => '<option value="' + i + '" ' + (i === r.toIdx ? 'selected' : '') + '>' + L.stations[i] + '</option>').join('') + '</select></div></div>';
    h += '<div class="foot-note">修改区间会立即使列车回到两端重新发车；用于把交路延长到新铺通的站。</div>';
    h += '<div class="sec">发车间隔</div><div class="chips">' + [120, 180, 300, 480].map(v => '<button class="chip ' + (r.headway === v ? 'on' : '') + '" data-act="rs-hw" data-id="' + v + '">' + (v / 60) + ' 分钟</button>').join('') + '</div>';
    h += '<div class="sec">停站模式</div><div class="chips"><button class="chip ' + (r.service === 'local' ? 'on' : '') + '" data-act="rs-svc" data-id="local">站站停</button><button class="chip ' + (r.service === 'express' ? 'on' : '') + '" data-act="rs-svc" data-id="express">大站快车</button><button class="chip ' + (r.service === 'shortturn' ? 'on' : '') + '" data-act="edit-shortturn" data-id="' + r.id + '">⚡ 区间快车设置</button></div>';
    if (r.service === 'shortturn') h += '<div class="meta" style="color:#2f6bff">' + shortTurnLabel(r) + ' · 停靠 ' + (r._stops || []).map(i => esc(L.stations[i])).join(' → ') + '</div>';
    const m = sim.model(r.modelId);
    h += '<div class="sec">车底</div><button class="card tap" style="width:100%;text-align:left" data-act="open-models-change"><div class="card-row"><div style="flex:1"><div class="card-name">' + m.name + ' <span class="pill">' + (r.consist === 'long' ? '长编组' : '标准编组') + '</span></div><div class="meta">' + m.vmax + ' km/h · 定员 ' + sim.trainCapacity(r) + ' 人 · 改车底需补差价</div></div><div class="model-art" style="width:104px;flex:0 0 104px">' + trainSVG(m, r.consist, L.color) + '</div></div></button>';
    h += '<div class="btn-row"><button class="btn soft" data-act="route-bench" data-id="' + r.id + '">' + (r.benchmark ? '取消本线标杆车' : '设为首列车为标杆车') + '</button><button class="btn ghost" data-act="back-routes">返回线路管理</button></div>';
    h += '<div class="btn-row"><button class="btn warn" data-act="route-close" data-id="' + r.id + '">关闭这条交路（不退款）</button></div>';
    return h;
  }

  // 保存区间快车（新建或编辑），成功返回 true 并回到线路管理
  function applyShortTurnSave() {
    const st = ui.shortturn; let res;
    try {
      if (st.editRouteId) {
        res = sim.setShortTurn(st.editRouteId, { fromIdx: st.fromIdx, toIdx: st.toIdx, stops: st.stops, period: st.period });
        if (res.ok) {
          sim.setRouteHeadway(st.editRouteId, st.hw);
          const rt = sim.route(st.editRouteId);
          res.msg += ' · 间隔 ' + Math.round((rt ? rt.headway : st.hw) / 60) + ' 分钟';
        }
      } else {
        const rec = sim.shortTurnRecommend(st.lineId, st.period);
        res = sim.createRoute({ lineId: st.lineId, fromIdx: st.fromIdx, toIdx: st.toIdx, modelId: st.model, consist: st.consist, headway: st.hw, service: 'shortturn', customStops: st.stops, runWindow: rec ? rec.window : [25200, 34200] });
      }
    } catch (err) { console.error(err); res = { ok: false, msg: '保存失败：' + ((err && err.message) || err) }; }
    if (res && res.ok) {
      sim.save(); toast(res.msg, 2000);
      st.editRouteId = null; st._editId = ''; st.touched = false; st.dirty = false;
      openSheet('routes'); updateHud(); return true;
    }
    toast((res && res.msg) || '保存失败'); return false;
  }

  function renderShortTurn() {
    const st = ui.shortturn;
    const editing = st.editRouteId ? sim.route(st.editRouteId) : null;
    if (editing) {
      st.lineId = editing.lineId;
      if (st._editId !== editing.id) {
        // 进入编辑模式仅首次从既有交路载入配置；之后保留玩家在当前面板里的修改（如切换晚高峰）
        st._editId = editing.id;
        st.period = editing.runWindow && editing.runWindow[0] === 61200 ? 'pm' : (editing.runWindow && editing.runWindow[0] === 21600 ? 'all' : 'am');
        st.fromIdx = editing.fromIdx; st.toIdx = editing.toIdx;
        st.stops = (editing.customStops || editing._stops || []).slice();
        st.hw = editing.headway; st.model = editing.modelId; st.consist = editing.consist;
        st._line = st.lineId; st._period = st.period; st.touched = true; st.dirty = false;
      }
    } else { st.editRouteId = null; st._editId = ''; }
    const ids = [];
    for (const L of D.LINES) { let n = 0; for (const nm of L.stations) if (sim.stations[nm].built) n++; if (n >= 2) ids.push(L.id); }
    if (!ids.length) return '<div class="empty">还没有可运行的线路，先到「建设」铺轨</div>';
    if (ids.indexOf(st.lineId) < 0) st.lineId = ids[0];
    const L = sim.line(st.lineId);
    const rec = sim.shortTurnRecommend(st.lineId, st.period);
    if (!rec) return '<div class="empty">' + L.name + ' 暂无连续已铺通区间，先到「建设」铺轨</div>';
    if (!editing && (!st.touched || st._line !== st.lineId || st._period !== st.period)) {
      st.fromIdx = rec.fromIdx; st.toIdx = rec.toIdx; st.stops = rec.stops.slice();
      st._line = st.lineId; st._period = st.period; st.touched = false;
    }
    st.fromIdx = Math.max(rec.fromIdx, Math.min(rec.toIdx, st.fromIdx));
    st.toIdx = Math.max(rec.fromIdx, Math.min(rec.toIdx, st.toIdx));
    if (st.toIdx <= st.fromIdx) { st.fromIdx = rec.fromIdx; st.toIdx = rec.toIdx; st.stops = rec.stops.slice(); }
    st.stops = (st.stops || []).filter(i => i >= st.fromIdx && i <= st.toIdx);
    if (st.stops[0] !== st.fromIdx) st.stops.unshift(st.fromIdx);
    if (st.stops[st.stops.length - 1] !== st.toIdx) st.stops.push(st.toIdx);
    st.stops = Array.from(new Set(st.stops)).sort((a, b) => a - b);

    const probe = { lineId: st.lineId, fromIdx: st.fromIdx, toIdx: st.toIdx, service: 'shortturn', customStops: st.stops };
    sim._buildStops(probe); const rtFast = sim.routeRoundTripSec(probe);
    const probeLocal = { lineId: st.lineId, fromIdx: st.fromIdx, toIdx: st.toIdx, service: 'local' };
    sim._buildStops(probeLocal); const rtLocal = sim.routeRoundTripSec(probeLocal);
    const savePct = Math.max(0, Math.round((1 - rtFast / Math.max(1, rtLocal)) * 100));
    // 按当前勾选统计覆盖热度
    const sel = new Set(st.stops);
    let totScore = 0, pickScore = 0;
    for (let i = st.fromIdx; i <= st.toIdx; i++) { const v = rec.scores[i] || 0; totScore += v; if (sel.has(i)) pickScore += v; }
    const coverPct = Math.round(pickScore / Math.max(1, totScore) * 100);
    const skipN = (st.toIdx - st.fromIdx + 1) - st.stops.length;
    const winLabel = rec.label;
    const m = sim.model(st.model); const price = sim.trainPrice(m.id, st.consist); const unlocked = sim.modelUnlocked(m.id);
    const can = editing ? unlocked : (unlocked && sim.cash >= price);

    let h = '<div class="sheet-sub">早/晚高峰只在客流量大的站之间往返，跳过低客流站以缩短周转、集中运力；系统按潮汐客流推荐，站点可自由勾选。</div>';
    if (editing) {
      h += '<div class="card" style="margin-bottom:4px"><div class="card-row"><div class="card-name">' + lineTag(st.lineId) + ' ' + esc(sim.routeName(editing)) + '</div><span class="pill blue">编辑中</span></div><div class="meta">修改运行时段、折返区间、停靠站或发车间隔后点下方「保存区间快车设置」；编辑中不可更换线路。</div></div>';
    } else {
      h += '<div class="sec">选择线路</div><div class="chips">';
      for (const id of ids) { const l = sim.line(id); h += '<button class="chip ' + (st.lineId === id ? 'on' : '') + '" data-act="st-line" data-id="' + id + '"><span class="dot" style="background:' + l.color + '"></span>' + l.name + ' ' + l.nick + '</button>'; }
      h += '</div>';
    }
    const existing = sim.routes.filter(r => r.service === 'shortturn' && r.lineId === st.lineId).sort((a, b) => shortTurnRouteOrder(a) - shortTurnRouteOrder(b));
    if (existing.length) {
      h += '<div class="card st-line-card" style="margin-bottom:4px"><div class="card-row"><div class="card-name">' + lineTag(st.lineId) + ' 本线已开通区间快车 <span class="pill blue">' + existing.length + ' 条</span></div></div>';
      for (const r of existing) {
        const inf = sim.shortTurnInfo(r); const isCur = st.editRouteId === r.id;
        h += '<div class="st-row"><div class="st-row-main"><div class="st-row-tags">' +
          '<span class="pill blue">⚡ ' + inf.label + '</span><span class="pill ' + inf.pillClass + '">' + inf.status + '</span></div>' +
          '<div class="meta">' + inf.rangeLabel + ' · ' + esc(sim.routeName(r)) + ' · 停 ' + (r._stops ? r._stops.length : 0) + ' 站 · ' + r.trains.length + ' 列</div></div>' +
          (isCur ? '<span class="pill on">编辑中</span>' : '<button class="btn soft small" data-act="edit-shortturn" data-id="' + r.id + '">编辑</button>') + '</div>';
      }
      h += '</div>';
    }
    h += '<div class="sec">运行时段</div><div class="chips">';
    for (const k of ['am', 'pm', 'all']) h += '<button class="chip ' + (st.period === k ? 'on' : '') + '" data-act="st-period" data-id="' + k + '">' + sim.shortTurnRecommend(st.lineId, k).label + '</button>';
    h += '</div>';
    h += '<div class="card hl" style="margin-top:8px"><div class="card-row"><div class="card-name">客流热力推荐 <span class="pill blue">' + winLabel + '</span></div><button class="btn soft small" data-act="st-apply-rec">一键套用</button></div>' +
      '<div class="meta">按本时段出发与到达热度，推荐停靠 ' + rec.stops.length + ' 站、覆盖 ' + rec.coverPct + '% 客流热度</div></div>';
    if (!editing) {
      const dup = existing.find(r => sim.shortTurnPeriod(r) === st.period);
      if (dup) h += '<div class="meta" style="margin:4px 2px 0;color:#c97806">提示：本线已开通「' + sim.shortTurnInfo(dup).label + '」（停 ' + (dup._stops ? dup._stops.length : 0) + ' 站）。如需修改停站或时段，建议点上方「编辑」；直接开通会在同线同时段新增第 2 条快车。</div>';
    }
    const range = []; for (let i = st.fromIdx; i <= st.toIdx; i++) range.push(i);
    h += '<div class="sec">运行区间</div><div class="consist-row">' +
      '<div class="consist"><b style="font-size:11px;color:#7c8b9d;font-weight:600">起点折返站</b><select data-change="st-from" style="width:100%;margin-top:4px;border:0;background:transparent;font-size:13px;font-weight:800;outline:none">' + range.map(i => '<option value="' + i + '" ' + (i === st.fromIdx ? 'selected' : '') + '>' + esc(L.stations[i]) + '</option>').join('') + '</select></div>' +
      '<div class="consist"><b style="font-size:11px;color:#7c8b9d;font-weight:600">终点折返站</b><select data-change="st-to" style="width:100%;margin-top:4px;border:0;background:transparent;font-size:13px;font-weight:800;outline:none">' + range.map(i => '<option value="' + i + '" ' + (i === st.toIdx ? 'selected' : '') + '>' + esc(L.stations[i]) + '</option>').join('') + '</select></div></div>';
    h += '<div class="sec">停靠站勾选 <span class="meta">（数字为当前时段客流热度）</span></div><div class="chips">';
    for (const i of range) {
      const end = i === st.fromIdx || i === st.toIdx;
      h += '<button class="chip ' + (sel.has(i) ? 'on' : '') + '" data-act="st-toggle" data-id="' + i + '" ' + (end ? 'disabled' : '') + '>' + esc(L.stations[i]) + ' <small style="opacity:.72">' + (rec.scores[i] || 0) + '</small></button>';
    }
    h += '</div>';
    h += '<div class="card" style="margin-top:10px"><div class="card-row"><div class="card-name">方案预估</div><span class="pill on">停 ' + st.stops.length + ' / 跳 ' + skipN + ' 站</span></div>' +
      '<div class="meta">覆盖客流热度 ' + coverPct + '% · 单列往返 ' + Math.round(rtFast / 60) + ' 分钟（站站停 ' + Math.round(rtLocal / 60) + ' 分钟，周转快 ' + savePct + '%）</div>' +
      '<div class="meta">运行时段 ' + winLabel + '；窗口外列车自动回库待命，不影响本线站站停交路。</div></div>';
    if (!editing) h += '<div class="sec">车型</div><button class="card tap" style="width:100%;text-align:left" data-act="st-open-models"><div class="card-row"><div style="flex:1"><div class="card-name">' + m.name + ' <span class="pill ' + (unlocked ? 'on' : 'off') + '">' + m.tag + '</span></div><div class="meta">' + m.vmax + ' km/h · 定员 ' + sim.trainCapacityBy(m.id, st.consist) + ' 人 · 车价 ' + money(price) + '</div></div><div class="model-art" style="width:100px;flex:0 0 100px">' + trainSVG(m, st.consist, L.color) + '</div></div></button>';
    h += '<div class="sec">发车间隔</div><div class="chips">' + [120, 180, 300, 480].map(v => '<button class="chip ' + (st.hw === v ? 'on' : '') + '" data-act="st-hw" data-id="' + v + '">' + (v / 60) + ' 分钟</button>').join('') + '</div>';
    h += '<div style="height:12px"></div><button class="btn block big" data-act="st-create" ' + (can ? '' : 'disabled') + '>' + (editing ? '保存区间快车设置' : '开通区间快车（' + money(price) + ' / 列）') + '</button>';
    if (editing) h += '<div class="btn-row"><button class="btn ghost" data-act="st-cancel-edit">取消编辑</button><button class="btn soft" data-act="st-create">保存并返回</button></div>';
    h += '<div class="foot-note">开通后自动购买 1 列并在「线路管理」生成区间快车交路；被跳过的站由站站停交路服务，可继续增加车辆或调整停站。</div>';
    return h;
  }

  function renderModels() {
    const target = ui.modelTarget;
    const std = ui.modelConsist;
    const mNow = target === 'dispatch' ? ui.dispatch.model : target === 'newline' ? ui.newLine.model : (sim.route(ui.changeRouteId) || {}).modelId || cityDefaultModel();
    let h = '<div class="sheet-sub">点击车型选择 · 上方可切换编组</div>';
    h += '<div class="consist-row"><button class="consist ' + (std === 'std' ? 'on' : '') + '" data-act="pick-consist" data-id="std"><b>标准编组</b><small>按车型原编组（6 节 / 8 节）</small></button>' +
      '<button class="consist ' + (std === 'long' ? 'on' : '') + '" data-act="pick-consist" data-id="long"><b>长编组</b><small>6 节加长至 8 节 · 定员与车价 ×1.33</small></button></div>';
    h += '<div class="sec">全部车型 · ' + D.TRAINS.length + ' 款</div><div class="model-grid">';
    for (const m of D.TRAINS) {
      const unlocked = sim.modelUnlocked(m.id); const consist = std === 'long' && m.longOk ? 'long' : 'std';
      const cars = consist === 'long' ? 8 : m.cars; const cap = sim.trainCapacityBy(m.id, consist); const price = sim.trainPrice(m.id, consist);
      h += '<button class="model-card ' + (mNow === m.id ? 'on' : '') + (unlocked ? '' : ' locked') + '" data-act="pick-model" data-id="' + m.id + '">' +
        '<div class="model-art">' + trainSVG(m, consist) + '</div>' +
        '<div class="m-name">' + m.name + '</div><div class="m-meta">' + m.ref + '</div>' +
        '<div class="m-meta">' + m.vmax + ' km/h · ' + cars + ' 节 · ' + cap + ' 人</div>' +
        '<div class="m-meta">舒适度：' + m.comfortWord + '</div>' +
        '<div class="m-price">' + money(price) + ' / 列 · ' + m.tag + '</div>' +
        (unlocked ? '' : '<span class="m-lock pill off">' + (m.unlockTask || '') + ' 解锁</span>') +
        '</button>';
    }
    h += '</div><div class="foot-note">车价与定员随「长编组」档位变化；列车在正线上的腰带颜色会自动取所在线路的官方标志色。部分 8 节车型不支持长编组。</div>';
    return h;
  }

  function renderDispatch() {
    const name = ui.args.station; const def = D.STATIONS[name]; const info = sim.stationInfo(name);
    let h = '<div class="sheet-sub">站内列车 ' + info.parked + ' 列 · 站台 ' + info.platforms + ' 座 · 资金 ' + money(sim.cash) + '</div>';
    if (!sim.stations[name].built) return h + '<div class="empty">该站尚未通车</div>';
    if (!info.served) h += '<div class="card hl" style="margin-bottom:8px"><div class="meta" style="margin:0;color:#b45309">本站已铺通但尚未接入交路：点下方「发车」或地图上的「通车 / 发车」气泡，即可把本线主交路一次性延长至所有已铺通车站并开始载客（无需整条线路铺完，也不会只建两站短交路）。</div></div>';
    const dirs = [];
    for (const lid of def.lines) {
      const L = sim.line(lid); const idx = L.stations.indexOf(name);
      for (const d of [-1, 1]) {
        const nb = idx + d; if (nb < 0 || nb >= L.stations.length) continue;
        const seg = sim.seg(lid + ':' + Math.min(idx, nb));
        if (!seg || !seg.built || seg.closed) continue;
        if (!dirs.find(x => x.nb === L.stations[nb])) dirs.push({ nb: L.stations[nb], lineId: lid });
      }
    }
    if (dirs.length && !dirs.find(d => d.nb === ui.dispatch.dir)) ui.dispatch.dir = dirs[0].nb;
    const dm = ui.dispatch; const m = sim.model(dm.model); const unlocked = sim.modelUnlocked(m.id);
    const cap = sim.trainCapacityBy(m.id, dm.consist), price = sim.trainPrice(m.id, dm.consist);
    h += '<div class="sec">车型</div><button class="card tap" style="width:100%;text-align:left" data-act="open-models"><div class="card-row"><div style="flex:1;min-width:0"><div class="card-name">' + m.name + ' <span class="pill ' + (unlocked ? 'on' : 'off') + '">' + m.tag + '</span></div><div class="meta">' + m.vmax + ' km/h · ' + (dm.consist === 'long' && m.longOk ? 8 : m.cars) + ' 节 · 定员 ' + cap + ' 人 · 舒适度：' + m.comfortWord + '</div><div class="meta">车价 ' + money(price) + (unlocked ? '' : ' · ' + (m.unlockTask || '') + ' 解锁') + '</div></div><div class="model-art" style="width:106px;flex:0 0 106px">' + trainSVG(m, dm.consist, sim.line(def.lines[0]).color) + '</div></div></button>';
    h += '<div class="sec">方向</div>';
    if (!dirs.length) h += '<div class="meta" style="color:#c9502e">与相邻车站的区间尚未铺通，先到「建设」铺轨。</div>';
    else { h += '<div class="dir-grid">'; for (const d of dirs) h += '<button class="dir-btn ' + (dm.dir === d.nb ? 'on' : '') + '" data-act="set-dir" data-id="' + d.nb + '"><span>下一站 ' + d.nb + '</span><small>' + compass(name, d.nb) + ' · ' + sim.line(d.lineId).name + '</small></button>'; h += '</div>'; }
    h += '<div class="sec">发车间隔</div><div class="chips">' + [120, 180, 300, 480].map(v => '<button class="chip ' + (dm.hw === v ? 'on' : '') + '" data-act="set-hw" data-id="' + v + '">' + (v / 60) + ' 分钟</button>').join('') + '</div>';
    h += '<div class="sec">停站模式</div><div class="chips"><button class="chip ' + (dm.service === 'local' ? 'on' : '') + '" data-act="set-svc" data-id="local">站站停</button><button class="chip ' + (dm.service === 'express' ? 'on' : '') + '" data-act="set-svc" data-id="express">大站快车</button><button class="chip" data-act="open-shortturn" data-id="' + esc(def.lines[0]) + '">⚡ 区间快车</button></div>';
    const can = !!dm.dir && unlocked && sim.cash >= price;
    h += '<div style="height:12px"></div><button class="btn block big" data-act="do-dispatch" ' + (can ? '' : 'disabled') + '>' + (dirs.length ? '发车（' + money(price) + ' / 列）' : '暂无可发方向') + '</button>';
    h += '<div class="btn-row"><button class="btn ghost" data-act="open-board" data-id="' + name + '">车站详情 · 本站大屏</button><button class="btn ghost" data-act="close-sheet">取消</button></div>';
    h += '<div class="foot-note">首次发车会购买 1 列，并把本线主交路一次性延长至所有已铺通车站；若该区间已有交路，发车会直接为该交路增开 1 列。</div>';
    return h;
  }

  function stBuiltCard(x) {
    const over = Math.max(0, x.parked - x.platforms);
    const tier = x.tier === 'hub' ? '枢纽站' : x.tier === 'interchange' ? '换乘站' : '普通站';
    const capNow = sim.cash >= x.expandCost; const maxed = x.platforms >= x.maxPlatforms;
    const perPlat = Math.round(x.cap / Math.max(1, x.platforms));
    const nextCap = x.cap + perPlat;
    const advCls = x.advice === '建议扩建' ? 'red' : x.advice === '视客流扩建' ? 'orange' : x.advice === '容量充足' ? 'on' : x.advice === '待通车' ? 'blue' : 'off';
    const needExpand = x.advice === '建议扩建' || x.advice === '视客流扩建';
    return '<div class="card"><div class="card-row"><div class="card-name">' + esc(x.name) + ' <span class="pill">' + tier + '</span>' + (x.served ? '' : ' <span class="pill blue">待通车</span>') + ' ' + x.def.lines.map(id => '<span class="dot" style="background:' + sim.line(id).color + '"></span>').join('') + '</div>' +
      '<span class="pill ' + (over ? 'red' : x.parked ? 'blue' : 'on') + '">站台 ' + x.platforms + '/' + x.maxPlatforms + ' · 站内 ' + x.parked + (over ? '（超' + over + '）' : '') + '</span></div>' +
      '<div class="kv-grid"><div class="kv"><span>待运</span><b>' + x.waiting + ' 人</b></div><div class="kv"><span>运走率</span><b class="' + (x.serveRate >= 0.95 ? 'good' : x.serveRate >= 0.7 ? 'warn' : 'bad') + '">' + pc(x.serveRate) + '</b></div>' +
      '<div class="kv"><span>日需求</span><b>' + fm(x.demand) + ' 人</b></div><div class="kv"><span>高峰负荷</span><b class="' + (x.peakRatio >= 0.75 ? 'bad' : x.peakRatio >= 0.5 ? 'warn' : 'good') + '">' + pc(x.peakRatio) + ' · ' + fm(x.peakWaiting) + '/' + fm(x.cap) + '</b></div></div>' +
      '<div class="bar ' + (x.peakRatio >= 0.75 ? 'red' : '') + '"><i style="width:' + Math.round(clamp(x.peakRatio, 0, 1) * 100) + '%"></i></div>' +
      '<div class="st-advice"><span class="pill ' + advCls + '">' + esc(x.advice) + '</span>' +
      (maxed ? '<span class="meta">站台容量已到顶</span>' : '<span class="meta">扩 1 座后容量 ' + fm(nextCap) + ' 人 · ' + money(x.expandCost) + '</span>') + '</div>' +
      '<div class="btn-row"><button class="btn soft small" data-act="open-board" data-id="' + x.name + '">查看详情</button>' +
      '<button class="btn small ' + (needExpand && capNow ? 'orange' : '') + '" data-act="expand-platform" data-id="' + x.name + '" ' + (maxed || !capNow ? 'disabled' : '') + '>' + (maxed ? '站台已到顶' : '+1 站台 · ' + money(x.expandCost)) + '</button></div></div>';
  }
  function stUnbuiltRow(u) {
    const q = u.quote;
    const tier = u.tier === 'hub' ? '枢纽站' : u.tier === 'interchange' ? '换乘站' : '普通站';
    const dots = u.lines.map(id => '<span class="dot" style="background:' + sim.line(id).color + '"></span>').join('');
    const stPill = u.status === 'ready' ? '<span class="pill on">可立即开工</span>' : u.status === 'building' ? '<span class="pill orange">在建 · 完工通车</span>' : '<span class="pill off">需先延伸</span>';
    return '<button class="ust-row" data-act="locate-st" data-id="' + esc(u.name) + '">' +
      '<span class="ust-main"><span class="ust-name">' + esc(u.name) + ' <span class="pill">' + tier + '</span> ' + dots + '</span>' +
      '<span class="meta">' + esc(q.lineName) + ' · 从 ' + esc(q.from) + ' 延伸 · ' + q.km.toFixed(2) + ' km · ' + q.grade + ' 级</span></span>' +
      '<span class="ust-side"><b class="ust-price">' + money(u.price) + '</b>' + stPill + '</span></button>';
  }
  function stListHTML() {
    const q = (ui.stationsQuery || '').trim();
    const f = ui.stationsFilter || 'all';
    const stats = sim.stationBuildStats();
    const match = name => !q || name.indexOf(q) >= 0;
    let h = '';
    // 1) 尚未建设：按预计建站造价从高到低，排在已建成车站之前
    if (f !== 'built' && stats.unbuilt > 0) {
      const allU = sim.unbuiltStations().filter(x => match(x.name) || (q && x.quote && String(x.quote.from).indexOf(q) >= 0));
      if (!q || allU.length) {
        const cap = q ? 300 : Math.max(24, ui.stUnbuiltShown || 24);
        const shown = allU.slice(0, cap);
        h += '<div class="card ust-card"><div class="ust-head"><b>尚未建设 ' + stats.unbuilt + ' 座</b><small>预计造价从高到低 · 点击可在图上定位</small></div>';
        for (const u of shown) h += stUnbuiltRow(u);
        if (allU.length > shown.length) h += '<button class="btn soft small block" data-act="st-more-unbuilt" style="margin-top:8px">展开更多（还有 ' + (allU.length - shown.length) + ' 座）</button>';
        else if (shown.length) h += '<div class="foot-note" style="margin:2px 0 4px">造价为从已建成邻站延伸该站的最低区间造价（按本线设计时速制式估算）；「可立即开工」可在「建设」面板直接开工。全部 ' + stats.unbuilt + ' 座已列出。</div>';
        h += '</div>';
      }
    }
    // 2) 已建成：排在后面；默认按扩建紧迫度，可切换按造价（已到顶排后）
    if (f !== 'unbuilt' && stats.built > 0) {
      const allB = sim._builtList.map(n => sim.stationInfo(n)).filter(x => match(x.name));
      if (!q || allB.length) {
        const sortMode = ui.stBuiltSort === 'price' ? 'price' : 'urgency';
        const rank = x => x.advice === '建议扩建' ? 0 : x.advice === '视客流扩建' ? 1 : x.advice === '容量充足' ? 2 : x.advice === '待通车' ? 3 : 4;
        allB.sort((a, b) => {
          if (sortMode === 'price') {
            const am = a.platforms >= a.maxPlatforms, bm = b.platforms >= b.maxPlatforms;
            if (am !== bm) return am ? 1 : -1;
            if (!am && b.expandCost !== a.expandCost) return b.expandCost - a.expandCost;
            return b.waitingExact - a.waitingExact || b.demand - a.demand;
          }
          const ar = rank(a), br = rank(b);
          if (ar !== br) return ar - br;
          return b.peakRatio - a.peakRatio || a.expandCost - b.expandCost || b.waitingExact - a.waitingExact;
        });
        const capB = q ? 300 : Math.max(40, ui.stBuiltShown || 40);
        const shownB = allB.slice(0, capB);
        h += '<div class="st-sort-row"><div class="sec" style="margin:0">已建成 ' + stats.built + ' 座 <small>' + (sortMode === 'price' ? '扩建价从高到低 · 已到顶排后' : '按高峰负荷紧迫度 · 同档造价低优先') + '</small></div>' +
          '<div class="chips">' + [['urgency', '按紧张度'], ['price', '按造价']].map(it => '<button class="chip ' + (sortMode === it[0] ? 'on' : '') + '" data-act="st-sort" data-id="' + it[0] + '">' + it[1] + '</button>').join('') + '</div></div>';
        for (const x of shownB) h += stBuiltCard(x);
        if (allB.length > shownB.length) h += '<button class="btn soft small block" data-act="st-more-built">展开更多（还有 ' + (allB.length - shownB.length) + ' 座）</button>';
        else if (shownB.length && allB.length > 12) h += '<div class="foot-note" style="margin:2px 0 4px">已列出全部 ' + allB.length + ' 座已建成车站；点击「查看详情」进入本站大屏。</div>';
      }
    }
    if (!h) h = '<div class="empty">' + (q ? '没有匹配的车站' : (f === 'unbuilt' ? '全部车站均已建成' : '暂无车站')) + '</div>';
    return h;
  }
  function renderStations() {
    const stats = sim.stationBuildStats();
    const f = ui.stationsFilter || 'all';
    const pct = Math.round(clamp(stats.pct, 0, 1) * 100);
    let h = '<div class="sheet-sub">全网 ' + stats.total + ' 座车站 · 已建成 ' + stats.built + ' 座 · 尚未建设 ' + stats.unbuilt + ' 座</div>';
    h += '<div class="card"><div class="card-row"><div class="card-name">车站建设进度</div><span class="pill ' + (stats.unbuilt ? 'blue' : 'on') + '">剩余 ' + stats.unbuilt + ' 座未建</span></div>' +
      '<div class="bar ' + (stats.unbuilt ? '' : 'green') + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="meta" style="margin-top:6px">已建成 ' + stats.built + '/' + stats.total + ' 座（' + pct + '%）· 已通车 ' + stats.served + ' 座' + (stats.waitOpen ? ' · 待通车 ' + stats.waitOpen + ' 座（通车后才产生客流）' : '') + ' · 在建 ' + stats.building + ' 段 · 当前可开工 ' + stats.ready + ' 段</div></div>';
    h += '<div class="chips" style="margin-bottom:8px">' + [['all', '全部 ' + stats.total], ['unbuilt', '尚未建设 ' + stats.unbuilt], ['built', '已建成 ' + stats.built]].map(it => '<button class="chip ' + (f === it[0] ? 'on' : '') + '" data-act="st-filter" data-id="' + it[0] + '">' + it[1] + '</button>').join('') + '</div>';
    h += '<input id="stSearch" placeholder="搜索车站名，如 ' + esc(D.LINES[0].stations[1]) + ' / ' + esc(D.LINES[0].stations[2]) + '" value="' + esc(ui.stationsQuery) + '" style="width:100%;padding:10px 12px;border:1px solid #e3ebf3;border-radius:12px;background:#fff;font-size:12px;outline:none;margin-bottom:8px">';
    h += '<div id="stList">' + stListHTML() + '</div>';
    return h;
  }

  function sparkline(vals, color) {
    if (!vals.length) return '<div class="empty">尚无历史数据</div>';
    const mx = Math.max.apply(null, vals) || 1; const w = 300, h = 44, pad = 3;
    const pts = vals.map((v, i) => { const x = pad + (w - pad * 2) * (vals.length > 1 ? i / (vals.length - 1) : 1); const y = h - pad - (h - pad * 2) * (v / mx); return x.toFixed(1) + ',' + y.toFixed(1); }).join(' ');
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  function renderStats() {
    const m = sim.metrics();
    const generated = sim.today.generated || 0, alighted = sim.today.alighted || 0;
    const served = generated > 0 ? alighted / generated : 1;
    let h = '<div class="sheet-sub">' + sim.dateLabel(m.day) + ' · 第 ' + m.day + ' 天 · ' + m.clock + ' · 资金 ' + money(m.cash) + '</div>';
    h += '<div class="stat4"><div class="kpi"><span>客运量</span><b>' + fm(m.pax) + ' 人</b></div><div class="kpi"><span>票款</span><b class="blue">+¥' + fm(sim.today.revenue) + '</b></div>' +
      '<div class="kpi"><span>结余</span><b class="' + (m.profit >= 0 ? 'green' : 'red') + '">' + (m.profit >= 0 ? '+' : '-') + '¥' + fm(Math.abs(m.profit)) + '</b></div><div class="kpi"><span>满意度</span><b class="' + (m.sat >= 85 ? 'green' : m.sat >= 60 ? 'orange' : 'red') + '">' + Math.round(m.sat) + '%</b></div></div>';
    const evAct = sim.activeEvents ? sim.activeEvents() : [];
    h += '<div class="btn-row" style="margin-bottom:10px"><button class="btn soft small" data-act="open-events">城市动态' + (evAct.length ? '（' + evAct.length + '）' : '') + '</button><button class="btn soft small" data-act="open-mail">乘客来信' + (sim.mail && sim.mail.unread ? '（' + sim.mail.unread + '）' : '') + '</button><button class="btn soft small" data-act="open-achv">成就墙</button></div>';
    const avgTicket = sim.today.boarded > 0 ? sim.today.revenue / sim.today.boarded : 0;
    const pp = D.PARAMS;
    h += '<div class="card"><div class="card-row"><div class="card-name">客流口径</div><span class="pill blue">' + fm(pp.officialDailyRidership || 10000000) + ' / 日</span></div><div class="meta">按 ' + esc(D.CITY.name || '本城') + '常住人口 ' + ((pp.population || 18248500) / 10000).toFixed(2) + ' 万（实际管理人口超 ' + Math.round((pp.actualPopulation || 22000000) / 10000) + ' 万）与官方日均客运量约 ' + fm(pp.officialDailyRidership || 10000000) + ' 人次标定：客流按真实人口与潮汐分布生成，换乘连续计费。</div></div>';
    const totalSt = D.STATIONS_LIST.length; const doneSt = sim._builtList.length;
    const ys = sim.yearStats || { days: 0, boarded: 0, revenue: 0 };
    const curYear = sim.dateParts(sim.day).y;
    const yStartDay = Math.round((Date.UTC(curYear, 0, 1) - Date.UTC(pp.startYear || 2026, 0, 1)) / 86400000) + 1;
    const daysInYear = Math.round((Date.UTC(curYear + 1, 0, 1) - Date.UTC(curYear, 0, 1)) / 86400000);
    const yDay = Math.max(1, sim.day - yStartDay + 1);
    h += '<div class="card"><div class="card-row"><div class="card-name">' + curYear + ' 年度进度</div><span class="pill ' + (doneSt >= totalSt ? 'on' : 'blue') + '">已通车 ' + doneSt + '/' + totalSt + ' 站</span></div>' +
      '<div class="bar ' + (doneSt >= totalSt ? 'green' : '') + '"><i style="width:' + Math.round(clamp(doneSt / Math.max(1, totalSt), 0, 1) * 100) + '%"></i></div>' +
      '<div class="meta" style="margin-top:6px">' + sim.dateString(sim.day) + ' · 第 ' + yDay + '/' + daysInYear + ' 天 · 年度客运量 ' + fm(ys.boarded) + ' 人次 · 年度票款 ¥' + fm(ys.revenue) + ' · 跨年后自动延续至下一年，模拟不中断</div></div>';
    h += '<div class="card"><div class="card-row"><div class="card-name">票款构成</div><span class="pill blue">人均 ¥' + avgTicket.toFixed(2) + '</span></div><div class="meta">按' + esc(D.CITY.name || '本城') + '现行里程分段计价（' + (D.CITY.fareNote || '2 元起步可乘 4 公里，里程越长分段跨度越大，线网最高 13 元') + '），换乘连续计费、出站一次结算；不含商务车厢加价与乘车优惠。</div></div>';
    h += '<div class="card"><div class="card-name">满意度明细</div>' +
      '<div class="kv-grid"><div class="kv"><span>运走率</span><b>' + pc(served) + ' · ' + fm(alighted) + '/' + fm(generated) + ' 人</b></div>' +
      '<div class="kv"><span>晚点率</span><b class="' + ((m.lateRate || 0) > 0.3 ? 'bad' : 'good') + '">' + pc(m.lateRate || 0) + '</b></div>' +
      '<div class="kv"><span>站台拥挤</span><b>' + m.crowded + ' 站超员 · 最高 ' + (m.maxCrowd * 100).toFixed(0) + '%</b></div>' +
      '<div class="kv"><span>满意度</span><b>' + Math.round(m.sat) + '%</b></div></div>' +
      '<div class="meta" style="margin-top:8px">满意度 = 100 − 60% 站台压力 − 40% 晚点</div></div>';
    h += '<div class="card"><div class="card-row"><span class="meta" style="margin:0">今日载客率</span><b style="font-size:12px">' + pc(served) + '</b></div><div class="bar green"><i style="width:' + Math.round(clamp(served, 0, 1) * 100) + '%"></i></div></div>';
    // 24h 小时曲线（服务时段 06–24）
    const hours = []; let mx = 0;
    for (let hh = 6; hh <= 23; hh++) { const v = sim.hourly[hh] || 0; mx = Math.max(mx, v); hours.push({ hh, v }); }
    h += '<div class="card"><div class="card-row"><div class="card-name">24 小时客流</div><span class="meta" style="margin:0">高峰 ' + (mx ? Math.round(mx) + ' 人/时' : '—') + '</span></div><div class="hchart">';
    for (const it of hours) { const hp = mx ? Math.round(it.v / mx * 100) : 0; h += '<div class="col ' + (it.v >= mx * 0.8 && mx > 0 ? 'hot' : '') + '"><i style="height:' + Math.max(2, hp) + '%"></i><span>' + (it.hh === 6 || it.hh === 12 || it.hh === 18 ? it.hh + '时' : '') + '</span></div>'; }
    h += '</div></div>';
    // 累计客运量
    const hist = sim.history.slice(-24).map(x => x.boarded);
    h += '<div class="card"><div class="card-row"><div class="card-name">累计客运量</div><span class="pill blue">' + fm(sim.cumulative + sim.today.boarded) + ' 人</span></div>' + sparkline(hist.length ? hist : [sim.today.boarded], '#2f6bff') + '<div class="meta">最近 ' + hist.length + ' 天日客运量</div></div>';
    // 瓶颈诊断
    if (sim.bottlenecks) {
      const bn = sim.bottlenecks();
      h += '<div class="sec">瓶颈诊断<small>自动定位最需要处理的车站、区间与交路</small></div><div class="card">';
      if (!bn.stations.length && !bn.segs.length && !bn.routes.length) h += '<div class="meta" style="margin:0">当前没有明显瓶颈：站台不拥挤、区间不满载、也没有晚点偏多的交路。</div>';
      for (const st of bn.stations) h += '<div class="bn-row"><span class="bn-tag ' + (st.crowded ? 'red' : 'orange') + '">站台</span><div class="bn-main"><b>' + esc(st.name) + '</b><small>候车 ' + fm(st.waiting) + ' 人 · 站台负荷 ' + Math.round(st.ratio * 100) + '%</small></div><button class="btn soft small" data-act="open-dispatch" data-id="' + esc(st.name) + '">去调度</button></div>';
      for (const sg of bn.segs) h += '<div class="bn-row"><span class="bn-tag ' + (sg.ratio >= 0.95 ? 'red' : 'orange') + '">区间</span><div class="bn-main"><b>' + esc(sim.line(sg.lineId).name) + ' ' + esc(sg.a) + '—' + esc(sg.b) + '</b><small>列车满载 ' + Math.round(sg.ratio * 100) + '%（' + fm(sg.load) + ' / ' + fm(sg.capacity) + ' 人）</small></div><button class="btn soft small" data-act="locate-st" data-id="' + esc(sg.a) + '">定位</button></div>';
      for (const rr of bn.routes) h += '<div class="bn-row"><span class="bn-tag red">晚点</span><div class="bn-main"><b>' + esc(rr.label) + '</b><small>晚点率 ' + Math.round(rr.lateRate * 100) + '% · 间隔 ' + Math.round(rr.headway / 60) + ' 分钟 · ' + rr.trains + ' 列</small></div><button class="btn soft small" data-act="route-settings" data-id="' + esc(rr.id) + '">调整</button></div>';
      h += '</div>';
    }
    // 运营评级记录
    {
      const rk = sim.ratings || { weeks: [], months: [] };
      h += '<div class="sec">运营评级<small>每 7 天周报、每自然月末月度评级</small></div><div class="card">';
      if (!rk.weeks.length && !rk.months.length) h += '<div class="meta" style="margin:0">还没有评级记录：第 7 天日结后生成第一份周报（S/A/B/C），月末生成月度评级；S / A 级有财政奖励。</div>';
      else {
        const mn = rk.months.slice(-3).reverse(), wkN = rk.weeks.slice(-6).reverse();
        if (mn.length) h += '<div class="rating-row"><span class="rating-lb">月度</span><div class="rating-chips">' + mn.map(x => '<span class="r-chip">' + ratingBadge(x.grade) + esc(String(x.label || '').split('（')[0]) + ' · ' + Math.round(x.score) + '</span>').join('') + '</div></div>';
        if (wkN.length) h += '<div class="rating-row"><span class="rating-lb">周报</span><div class="rating-chips">' + wkN.map(x => '<span class="r-chip">' + ratingBadge(x.grade) + esc(String(x.label || '').split('（')[0]) + ' · ' + Math.round(x.score) + '</span>').join('') + '</div></div>';
      }
      h += '</div>';
    }
    // 参考去向
    const stName = ui.selStation && sim.stations[ui.selStation] && sim.stations[ui.selStation].built ? ui.selStation : sim._builtList[0];
    if (stName) {
      const info = sim.stationInfo(stName);
      h += '<div class="sec">参考去向 · ' + esc(stName) + '</div><div class="card">';
      if (!info.dests.length) h += '<div class="meta">暂无可达去向</div>';
      for (const d of info.dests) h += '<div class="kv" style="margin-top:6px"><span>' + esc(d.name) + '</span><b>' + Math.round(d.share * 100) + '%</b></div><div class="bar"><i style="width:' + Math.round(d.share * 100) + '%"></i></div>';
      h += '<div class="meta" style="margin-top:8px">站台 ' + info.platforms + ' 座 · 站内 ' + info.parked + ' 列 · 待运 ' + info.waiting + ' 人 · 高峰负荷 ' + pc(info.peakRatio) + '（' + esc(info.advice) + '）</div>' +
        '<div class="btn-row"><button class="btn soft small" data-act="open-board" data-id="' + esc(stName) + '">停站与车次</button><button class="btn small" data-act="open-dispatch" data-id="' + esc(stName) + '">从本站发车</button></div></div>';
    }
    // 车站客流榜
    const ranking = sim._builtList.map(n => sim.stationInfo(n)).sort((a, b) => b.waitingExact - a.waitingExact).slice(0, 8);
    h += '<div class="sec">车站待运榜</div><div class="card">';
    ranking.forEach((x, i) => { h += '<div class="rank-row"><span class="rk">' + (i + 1) + '</span><span class="rn">' + esc(x.name) + '</span><span class="rv">待 ' + x.waiting + ' / 已运 ' + pc(x.serveRate) + '</span></div>'; });
    h += '</div>';
    return h;
  }

  function renderMusic() {
    const s = sim.settings; const cur = Math.max(0, Math.min(MUSIC_TRACKS.length - 1, s.musicTrack || 0)); const on = !s.muted;
    let h = '<div class="sheet-sub">5 首原生合成配乐 · 无需外部音频 · 首次点击后开始播放，可在下方随时切换</div>';
    const ct = trackOf(cur);
    h += '<div class="card"><button class="set-row" data-act="toggle-music"><div class="set-main"><b>背景音乐 · ' + (on ? '已开启' : '已关闭') + '</b><small>' + (on ? '正在播放：' + esc(ct.name) + ' · ' + esc(ct.style) : '点击开启；直接选择下方任意曲目也会自动开启') + '</small></div><span class="switch ' + (on ? 'on' : '') + '"></span></button></div>';
    h += '<div class="sec">选择音乐 · ' + MUSIC_TRACKS.length + ' 首</div>';
    MUSIC_TRACKS.forEach((_, i) => {
      const m = trackOf(i); const active = i === cur;
      h += '<button class="music-card ' + (active ? 'on' : '') + '" data-act="pick-music" data-id="' + i + '">' +
        '<span class="mc-idx">' + (i + 1) + '</span>' +
        '<span class="mc-main"><b>' + esc(m.name) + (active && on ? ' <i class="pill blue">播放中</i>' : active ? ' <i class="pill">已选</i>' : '') + '</b><small>' + esc(m.style) + '</small><em>' + esc(m.desc) + '</em></span>' +
        '<span class="mc-play">' + (active && on ? '♪' : '▶') + '</span></button>';
    });
    h += '<div class="foot-note">曲目为浏览器实时合成：轻电子 / Lo-fi / 合成器浪潮 / 氛围钢琴 / 五声融合；切到后台或锁屏自动暂停，回到游戏继续。若手机处于静音或媒体音量为 0，请调高媒体音量。</div>';
    h += '<button class="btn block ghost" data-act="open-settings" style="margin-top:8px">返回设置</button>';
    return h;
  }

  function renderSettings() {
    const s = sim.settings;
    let h = '<div class="sheet-sub">常规</div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-report"><div class="set-main"><b>每日日报 · ' + (s.dailyReport ? '已开启' : '已关闭') + '</b><small>' + (s.dailyReport ? '每日 06:00 弹出运营日报' : '点击重新开启日报') + '</small></div><span class="switch ' + (s.dailyReport ? 'on' : '') + '"></span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-old"><div class="set-main"><b>老玩家模式 · ' + (s.oldPlayer ? '已开启' : '已关闭') + '</b><small>跳过引导 · 线路与车型不限任务 · 开线自动配车 · 点击' + (s.oldPlayer ? '关闭' : '开启') + '</small></div><span class="switch ' + (s.oldPlayer ? 'on' : '') + '"></span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-wait"><div class="set-main"><b>站点候车标识 · ' + (s.waitBadge !== false ? '已开启' : '已关闭') + '</b><small>站名右侧气泡显示候车人数（满 400 人转橙、满 900 人转红）· 站外圆环显示积压程度</small></div><span class="switch ' + (s.waitBadge !== false ? 'on' : '') + '"></span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-heat"><div class="set-main"><b>拥堵热力 · ' + (s.heatMap !== false ? '已开启' : '已关闭') + '</b><small>列车满载度着色（≥70% 转橙、≥95% 转红）、满载区间高亮与超员站台光晕；也可点地图右下角「热」按钮快速切换</small></div><span class="switch ' + (s.heatMap !== false ? 'on' : '') + '"></span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-sfx"><div class="set-main"><b>运营音效 · ' + (s.sfx !== false ? '已开启' : '已关闭') + '</b><small>每日任务完成、成就达成、城市事件与评级弹窗的提示音（独立于背景音乐）</small></div><span class="switch ' + (s.sfx !== false ? 'on' : '') + '"></span></button></div>';
    h += '<div class="card"><div class="set-main" style="padding:9px 12px 4px"><b>地图底图</b><small>在右下角地图工具条顶部的「路网 / 卫星 / 标准」按钮切换（真实路网与卫星影像为在线瓦片，无网络自动回退标准图）</small></div></div>';
    h += '<div class="card"><button class="set-row" data-act="open-music"><div class="set-main"><b>背景音乐 · ' + musicStatusText() + '</b><small>5 首原生合成配乐可选 · 点击打开音乐面板</small></div><span class="arrow">›</span></button></div>';
    const wMode = s.weatherMode || 'random', wNow = sim.weatherInfo ? sim.weatherInfo() : null;
    const wModeTxt = wMode === 'live' ? '同步' + esc(D.CITY.name || '本城') + '实况' : wMode === 'off' ? '已关闭' : '游戏内天气（推荐）';
    h += '<div class="sheet-sub">城市与解锁</div>';
    h += '<div class="card"><button class="set-row" data-act="open-cities"><div class="set-main"><b>城市图鉴 · 已解锁 ' + globalProgress.unlocked.length + ' / ' + MC.CITIES.length + '</b><small>通关解锁新城市 · 已解锁城市自由切换 · 独立存档</small></div><span class="arrow">›</span></button></div>';
    h += '<div class="sheet-sub">天气系统</div>';
    h += '<div class="card"><button class="set-row" data-act="weather-mode"><div class="set-main"><b>天气模式 · ' + wModeTxt + '</b><small>' + (wNow ? '当前：' + esc(wNow.name) + ' ' + wNow.temp + '°C · ' + wNow.wind + '级 · 点击切换' : '点击切换模式') + '</small></div><span class="arrow">›</span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-weather-fx"><div class="set-main"><b>天气画面效果 · ' + (s.weatherFx !== false ? '已开启' : '已关闭') + '</b><small>雨线、闪电、大风流线、雾层与高温叠色 · 独立粒子层，不影响线路可读性</small></div><span class="switch ' + (s.weatherFx !== false ? 'on' : '') + '"></span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="toggle-weather-sfx"><div class="set-main"><b>天气环境音 · ' + (s.weatherSfx !== false ? '已开启' : '已关闭') + '</b><small>雨声、风声与雷声实时合成 · 独立于背景音乐与运营音效</small></div><span class="switch ' + (s.weatherSfx !== false ? 'on' : '') + '"></span></button></div>';
    h += '<div class="sheet-sub">数据与存档</div>';
    h += '<div class="card"><button class="set-row" data-act="sign-preview"><div class="set-main"><b>站名牌样式预览 · 六城</b><small>深圳 / 成都 / 广州 / 北京 / 上海 / 中国香港 站台灯牌与屏蔽门条带样式</small></div><span class="arrow">›</span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="open-save"><div class="set-main"><b>存档与备份</b><small>恢复 · 导出 · 导入</small></div><span class="arrow">›</span></button></div>';
    h += '<div class="card"><button class="set-row" data-act="restart"><div class="set-main"><b>重新开始</b><small>清空并重新开始</small></div><span class="arrow">›</span></button></div>';
    h += '<div class="sheet-sub">关于</div><div class="card"><div class="about-card"><div class="about-logo">' + cityLogoMark() + '</div><div><b>口袋地铁 · ' + esc(D.CITY.name || '深圳') + '</b><small>灵感来源：《口袋高铁》（人工智能Ding）· ' + esc(D.CITY.name || '深圳') + '地铁真实线网 ' + D.LINES.length + ' 条线 ' + D.STATIONS_LIST.length + ' 站 · 2026-01-01 起模拟自然年，跨年自动延续至 2027 及以后<br>线路线形 © OpenStreetMap contributors (ODbL) · 底图瓦片 © 高德地图<br>' + esc(D.CITY.name || '深圳') + '真实里程分段票价（普通车厢）· 客流按常住人口 ' + ((P.population || 18248500) / 10000).toFixed(2) + ' 万、官方日均客运量约 ' + fm(P.officialDailyRidership || 10000000) + ' 万人次标定<br>非官方同人作品 · 城市标识仅用于线路识别<br>构建 ' + sim.build + ' · 存档 v1</small></div></div></div>';
    h += '<button class="btn block ghost" data-act="close-sheet" style="margin-top:6px">返回</button>';
    return h;
  }

  function slotInfo(key) {
    const raw = LS.get(key); if (!raw) return null;
    try { const o = JSON.parse(raw); return { raw, meta: o.meta || {}, savedAt: o.savedAt || 0 }; } catch (e) { return { raw, meta: {}, savedAt: 0 }; }
  }
  function timeStr(ts) { if (!ts) return ''; const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function slotRow(label, key, canStore) {
    const s = slotInfo(key); const meta = s && s.meta;
    let h = '<div class="card"><div class="slot-row"><div class="s-main"><b>' + label + '</b><small>' + (meta && meta.day ? sim.dateString(meta.day) + ' · 第 ' + meta.day + ' 天 · ' + (meta.clock || '') + ' · ' + money(meta.cash || 0) + ' · ' + (meta.lines || 0) + ' 线 / ' + (meta.stations || 0) + ' 站 · ' + timeStr(s.savedAt) : '空') + '</small></div><div class="s-btns">' +
      (canStore ? '<button class="btn soft small" data-act="save-store" data-slot="' + key + '">存入</button>' : '') +
      '<button class="btn small" data-act="save-load" data-slot="' + key + '" ' + (s ? '' : 'disabled') + '>读取</button>' +
      (canStore ? '<button class="btn warn small" data-act="save-del" data-slot="' + key + '" ' + (s ? '' : 'disabled') + '>删</button>' : '') +
      '</div></div></div>';
    return h;
  }
  function cloudCodeDisplay() { return cloudState.code || normalizeCloudCode(LS.get(cloudCodeKey())) || ''; }
  function renderCloudSave() {
    let h = '';
    if (!cloudAvailable()) {
      h += '<div class="sec">云端存档</div><div class="card"><div class="meta" style="margin:0">云端存档仅在线上发布版本可用；当前离线/本地预览不会上传进度，请继续使用下方本机存档与 JSON 导出。</div></div>';
      return h;
    }
    const code = cloudCodeDisplay();
    const busy = cloudState.busy;
    const err = !!cloudState.lastError;
    const stTxt = busy ? '同步中' : err ? '同步异常' : (cloudState.lastSync ? '已同步' : '等待同步');
    const stCls = busy ? 'blue' : err ? 'orange' : (cloudState.lastSync ? 'on' : 'off');
    let last = '尚未完成首次云端同步';
    if (busy) last = '正在与云端核对 / 上传进度…';
    else if (err) last = '上次同步失败（网络或服务异常），本机进度不受影响，稍后会自动重试';
    else if (cloudState.lastSync) {
      const d = new Date(cloudState.lastSync);
      const tm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      const cm = cloudState.cloudMeta;
      last = '上次同步 ' + tm + (cm && cm.day ? ' · 云端第 ' + cm.day + ' 天 · 已铺 ' + cm.built + ' 段' : '');
    }
    h += '<div class="sec">云端存档 · 防丢档</div>';
    h += '<div class="card hl"><div class="card-row"><div class="card-name">云端同步 <span class="pill ' + stCls + '">' + stTxt + '</span></div><span class="cloud-code">' + esc(code || '—') + '</span></div>' +
      '<div class="meta">同步码是找回进度的唯一凭证。每次自动存档后约 30 秒内（铺通新站、进入新一天约 2.5 秒内，切到后台立即）上传云端；清缓存、换浏览器或换手机后，输入同步码或打开恢复链接即可找回。</div>' +
      '<div class="meta">' + esc(last) + '</div>' +
      '<div class="btn-row"><button class="btn soft small" data-act="cloud-copy-code">复制同步码</button><button class="btn small" data-act="cloud-copy-link">复制恢复链接</button><button class="btn soft small" data-act="cloud-sync-now">立即同步</button></div></div>';
    h += '<div class="card"><div class="card-name">用同步码恢复</div><div class="meta">换设备或本地存档被清理后，输入之前保存的 12 位同步码（或直接打开恢复链接）即可从云端找回。建议把恢复链接存进备忘录 / iCloud。</div>' +
      '<div class="cloud-in"><input id="cloudCodeInput" maxlength="16" placeholder="ABCD-EFGH-JKLM" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="btn small" data-act="cloud-restore-code">恢复</button></div></div>';
    return h;
  }
  function renderSave() {
    let h = '<div class="sheet-sub">进度全自动保存、无需手动操作：每次操作、每 3 秒、切到后台或关闭页面时写入本机（主档 + 备份 + 3 份进度快照 + 本地数据库镜像），并自动同步云端存档；刷新或版本更新后自动取最完整的一份接上。iOS Safari 清理网站数据后，可用同步码 / 恢复链接从云端找回。</div>';
    h += renderCloudSave();
    h += '<div class="card"><div class="slot-row"><div class="s-main"><b>当前本机存档状态</b><small>' +
      (sim._saveBroken ? '本地存储写入受限（无痕或空间不足），仅保存在本地数据库镜像' : '自动保存正常') +
      ' · 当前第 ' + sim.day + ' 天 · ' + sim.dateString(sim.day) + ' · ' + Object.keys(sim.segs).filter(k => sim.segs[k].built).length + ' 区间已铺通</small></div><div class="s-btns"><button class="btn soft small" data-act="save-scan">自检恢复</button></div></div></div>';
    h += slotRow('自动存档', AUTO, false);
    h += slotRow('上一次自动备份', BACKUP, false);
    SNAPS.forEach((k, i) => { h += slotRow('进度快照 ' + (i + 1), k, false); });
    for (let i = 1; i <= 3; i++) h += slotRow('手动槽位 ' + i, 'pmetro.slot' + i, true);
    h += '<div class="sec">导出</div><div class="card"><div class="meta">导出为 JSON 文件，或复制文本保存</div><div class="btn-row"><button class="btn small" data-act="export-file">下载 JSON</button><button class="btn soft small" data-act="export-copy">复制文本</button></div></div>';
    h += '<div class="sec">导入</div><div class="card"><div class="meta">粘贴存档文本，或选择之前导出的 JSON 文件；导入前会先备份当前进度</div>' +
      '<textarea class="imp" id="impText" placeholder="在此粘贴存档 JSON 文本…">' + esc(ui.importText || '') + '</textarea>' +
      '<input type="file" id="impFile" accept=".json,application/json,text/plain" style="margin-top:6px;font-size:11px;width:100%">' +
      (ui.importConfirm ? '<div class="meta" style="color:#2f6bff;margin-top:6px">已识别存档，再次点击「确认导入」将覆盖当前进度。</div>' : '') +
      '<div class="btn-row"><button class="btn ' + (ui.importConfirm ? 'orange' : 'soft') + ' small" data-act="import-apply">' + (ui.importConfirm ? '确认导入并覆盖' : '校验并导入') + '</button></div></div>';
    h += '<button class="btn block ghost" data-act="open-settings">返回设置</button>';
    return h;
  }

  /* ---------------- 大屏 / 日报 / 弹窗 ---------------- */
  function showBoard(name) {
    const info = sim.stationInfo(name); const arr = sim.stationArrivals(name, 12);
    const now = sim.clockSec();
    const legend = '<div class="board-legend"><span><i style="background:#3b82f6"></i>短编正编</span><span><i style="background:#eab308"></i>长编正编</span><span><i style="background:#a855f7"></i>短编反编</span><span><i style="background:#22c55e"></i>长编反编</span></div>';
    let rows = '';
    for (const a of arr) {
      const col = (a.cars >= 8 ? (a.dir === 1 ? '#eab308' : '#22c55e') : (a.dir === 1 ? '#3b82f6' : '#a855f7'));
      rows += '<tr><td class="id">' + a.trainId + '</td><td>' + esc(a.from) + '</td><td>' + esc(a.to) + '</td><td>' + sim.hhmm(now + a.eta) + '</td><td>' + a.platform + '</td><td><span style="display:inline-flex;align-items:center;gap:4px"><i style="width:7px;height:7px;border-radius:50%;background:' + col + ';display:inline-block"></i>' + a.cars + ' 节</span></td><td class="' + (a.late ? 'late' : 'ok') + '">' + (a.late ? '晚点' : '正点') + '</td></tr>';
    }
    const sst = sim.stationService(name);
    const serviceTag = sst.open ? '' : ' · 已收车' + (sst.first != null ? '（首班 ' + sim.hhmm(sst.first) + '）' : '');
    $('boardCard').innerHTML =
      '<div class="board-kicker">STATION BOARD · 本站大屏</div>' +
      '<div class="board-head"><h1>' + esc(name) + '</h1><div class="bclock">现在<b>' + sim.clockString() + '</b></div></div>' +
      '<div class="board-sub">' + sim.dateString(sim.day) + ' ' + sim.clockString() + ' · 在途 ' + sim.trains.filter(t => t.state !== 'IDLE').length + ' 列 · 站台 ' + info.platforms + ' 座 · 待运 ' + info.waiting + ' 人 · 当日 ' + info.def.lines.map(id => sim.line(id).name).join(' / ') + serviceTag + '</div>' +
      legend +
      '<table class="board-table"><thead><tr><th>车次</th><th>始发站</th><th>终到站</th><th>到/开</th><th>站台</th><th>编组</th><th>状态</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" style="text-align:center;color:#7f92ab;padding:26px 0">暂无列车经过本站</td></tr>') +
      '</tbody></table>' +
      '<div style="font-size:10.5px;color:#6f829a;margin-top:12px">仅显示本站接下来最多 12 趟列车</div>' +
      '<button class="board-close" data-act="close-board">关闭大屏</button>';
    $('boardModal').hidden = false;
  }
  function showReport(r) {
    const h = '<h3>' + sim.dateLabel(r.day) + ' 运营日报</h3><div class="sub">第 ' + r.day + ' 天 · 06:00 日终结算 · 资金 ' + money(r.cash) + '</div>' +
      '<div class="report-grid"><div class="r-item"><span>客运量</span><b class="blue">' + fm(r.boarded) + ' 人</b></div><div class="r-item"><span>票款</span><b class="green">+¥' + fm(r.revenue) + '</b></div>' +
      '<div class="r-item"><span>运营成本</span><b class="red">-¥' + fm(r.cost) + '</b></div><div class="r-item"><span>当日结余</span><b class="' + (r.profit >= 0 ? 'green' : 'red') + '">' + (r.profit >= 0 ? '+' : '-') + '¥' + fm(Math.abs(r.profit)) + '</b></div>' +
      '<div class="r-item"><span>满意度</span><b class="' + (r.sat >= 85 ? 'green' : r.sat >= 60 ? 'orange' : 'red') + '">' + Math.round(r.sat) + '%</b></div><div class="r-item"><span>运走率</span><b>' + pc(r.servedRate) + '</b></div>' +
      '<div class="r-item"><span>晚点率</span><b>' + pc(r.lateRate) + '</b></div><div class="r-item"><span>站台超员</span><b>' + r.crowded + ' 站 · 最高 ' + Math.round(r.maxCrowd * 100) + '%</b></div></div>' +
      (r.subsidy ? '<div class="meta" style="color:#128a52">财政拨款到账：+' + money(r.subsidy) + '</div>' : '') +
      (r.invest ? '<div class="meta">当日建设与购车投入：' + money(r.invest) + '</div>' : '') +
      (r.dailyTotal ? '<div class="meta" style="color:#1f4fa8">今日运营任务：' + r.dailyDone + '/' + r.dailyTotal + ' 完成' + (r.dailyReward ? ' · 奖励 ' + money(r.dailyReward) : '') + (r.dailyDone < r.dailyTotal ? ' · 未完成的任务已刷新' : '') + '</div>' : '') +
      '<button class="btn block big" data-act="close-report" style="margin-top:14px">知道了</button>';
    $('modalCard').innerHTML = h; $('modal').hidden = false; AudioBox.sfx('report');
  }
  function showAnnual(a) {
    const y = a.year; const profit = a.revenue - a.cost;
    const h = '<h3>' + y + ' 年度运营报告</h3><div class="sub">' + y + '-01-01 至 ' + y + '-12-31 · 共 ' + a.days + ' 天 · 已自动衔接 ' + (y + 1) + ' 年，模拟不中断</div>' +
      '<div class="report-grid">' +
      '<div class="r-item"><span>全年客运量</span><b class="blue">' + fm(a.boarded) + ' 人次</b></div>' +
      '<div class="r-item"><span>全年票款</span><b class="green">+¥' + fm(a.revenue) + '</b></div>' +
      '<div class="r-item"><span>运营成本</span><b class="red">-¥' + fm(a.cost) + '</b></div>' +
      '<div class="r-item"><span>全年结余</span><b class="' + (profit >= 0 ? 'green' : 'red') + '">' + (profit >= 0 ? '+' : '-') + '¥' + fm(Math.abs(profit)) + '</b></div>' +
      '<div class="r-item"><span>平均满意度</span><b>' + Math.round(a.avgSat) + '%</b></div>' +
      '<div class="r-item"><span>最高单日客流</span><b>' + fm(a.peakBoard) + ' 人' + (a.peakDate ? '<small style="display:block;font-weight:600;color:#7c8b9d">' + a.peakDate + '</small>' : '') + '</b></div>' +
      '<div class="r-item"><span>财政拨款</span><b>+¥' + fm(a.subsidy) + '</b></div>' +
      '<div class="r-item"><span>建设购车投入</span><b>¥' + fm(a.invest) + '</b></div></div>' +
      '<div class="meta" style="margin-top:8px">年末已通车 ' + a.endStations + ' 座车站 · 运营 ' + a.endLines + ' 条交路 · 完成任务 ' + a.endTasks + '/' + D.TASKS.length + ' · 年末资金 ' + money(a.endCash) + '</div>' +
      '<button class="btn block big" data-act="close-report" style="margin-top:14px">继续经营 ' + (y + 1) + ' 年（模拟持续运行）</button>';
    $('modalCard').innerHTML = h; $('modal').hidden = false; AudioBox.sfx('rating');
  }

  /* ---------------- 动作处理 ---------------- */
  function resetArmed() { ui.autoArmed = false; }
  function onSheetClick(e) {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act, id = el.dataset.id;
    if (act !== 'auto-apply' && act !== 'import-apply') resetArmed();
    switch (act) {
      case 'goto-build': openSheet('build'); break;
      case 'close-sheet': closeSheet(); break;
      case 'open-dispatch': openDispatch(id); break;
      case 'open-board': showBoard(id); break;
      case 'set-dir': ui.dispatch.dir = id; renderSheet(); break;
      case 'set-hw': ui.dispatch.hw = Number(id); renderSheet(); break;
      case 'set-svc': ui.dispatch.service = id; renderSheet(); break;
      case 'open-shortturn': {
        const lid = id && sim.line(id) ? id : ui.shortturn.lineId;
        ui.shortturn.editRouteId = null; ui.shortturn.touched = false; ui.shortturn._line = ''; ui.shortturn._period = ''; ui.shortturn.dirty = false;
        if (sim.line(lid)) ui.shortturn.lineId = lid;
        if (ui.sheet === 'dispatch') ui.selStation = ui.args.station;
        openSheet('shortturn'); break;
      }
      case 'edit-shortturn': {
        const r = sim.route(id); if (!r) break;
        ui.shortturn.editRouteId = r.id; ui.shortturn._editId = ''; ui.shortturn.touched = false; ui.shortturn.dirty = false;
        openSheet('shortturn'); break;
      }
      case 'st-cancel-edit': {
        if (!confirmLeaveShortTurnEdit()) break;
        ui.shortturn.editRouteId = null; ui.shortturn._editId = ''; ui.shortturn.touched = false; ui.shortturn.dirty = false; openSheet('routes'); break;
      }
      case 'st-line': ui.shortturn.lineId = id; ui.shortturn.touched = false; ui.shortturn._line = ''; renderSheet(); break;
      case 'st-period': ui.shortturn.period = id; ui.shortturn.touched = false; ui.shortturn._period = ''; if (ui.shortturn.editRouteId) ui.shortturn.dirty = true; renderSheet(); break;
      case 'st-apply-rec': {
        const rec = sim.shortTurnRecommend(ui.shortturn.lineId, ui.shortturn.period);
        if (rec) { ui.shortturn.fromIdx = rec.fromIdx; ui.shortturn.toIdx = rec.toIdx; ui.shortturn.stops = rec.stops.slice(); ui.shortturn.touched = true; if (ui.shortturn.editRouteId) ui.shortturn.dirty = true; renderSheet(); toast('已套用客流热力推荐', 1200); }
        break;
      }
      case 'st-toggle': {
        const st = ui.shortturn, i = Number(id);
        if (i === st.fromIdx || i === st.toIdx) break;
        const set = new Set(st.stops);
        if (set.has(i)) set.delete(i); else set.add(i);
        st.stops = Array.from(set).sort((a, b) => a - b); st.touched = true; if (st.editRouteId) st.dirty = true; renderSheet(); break;
      }
      case 'st-hw': ui.shortturn.hw = Number(id); ui.shortturn.touched = true; if (ui.shortturn.editRouteId) ui.shortturn.dirty = true; renderSheet(); break;
      case 'st-create': applyShortTurnSave(); break;
      case 'open-models': ui.modelTarget = ui.sheet === 'newline' ? 'newline' : (ui.sheet === 'shortturn' ? 'shortturn' : 'dispatch'); ui.modelConsist = ui.modelTarget === 'newline' ? ui.newLine.consist : (ui.modelTarget === 'shortturn' ? ui.shortturn.consist : ui.dispatch.consist); openSheet('models'); break;
      case 'open-models-change': ui.modelTarget = 'change'; ui.changeRouteId = ui.args.routeId; const rr = sim.route(ui.changeRouteId); ui.modelConsist = rr ? rr.consist : 'std'; openSheet('models'); break;
      case 'pick-consist': ui.modelConsist = id; renderSheet(); break;
      case 'pick-model': {
        const m = sim.model(id);
        if (!sim.modelUnlocked(id)) { toast(m.name + ' 需完成 ' + (m.unlockTask || '任务') + ' 解锁（或开启老玩家模式）'); return; }
        const consist = ui.modelConsist === 'long' && m.longOk ? 'long' : 'std';
        if (ui.modelTarget === 'dispatch') { ui.dispatch.model = id; ui.dispatch.consist = consist; openSheet('dispatch', { station: ui.selStation }); }
        else if (ui.modelTarget === 'newline') { ui.newLine.model = id; ui.newLine.consist = consist; openSheet('newline'); }
        else if (ui.modelTarget === 'shortturn') { ui.shortturn.model = id; ui.shortturn.consist = consist; ui.shortturn.touched = true; openSheet('shortturn'); }
        else if (ui.modelTarget === 'change') {
          const res = sim.setRouteModel(ui.changeRouteId, id, consist);
          if (res.ok) { sim.save(); toast(res.msg); openSheet('routesettings', { routeId: ui.changeRouteId }); }
          else { toast(res.msg); }
        }
        break;
      }
      case 'do-dispatch': {
        const dm = ui.dispatch; const res = sim.dispatchFrom(ui.args.station, dm.dir, dm.model, dm.consist, dm.hw, dm.service);
        if (res.ok) { sim.save(); toast(res.added ? '已为该交路增开 1 列' : '已发车 · ' + sim.routeLabel(res.route)); renderSheet(); updateHud(); }
        else toast(res.msg);
        break;
      }
      case 'new-line': openSheet('newline'); break;
      case 'nl-line': ui.newLine.lineId = id; ui.newLine.fromIdx = 0; ui.newLine.toIdx = 1; ui.newLine.hw = ui.newLine.hw || 480; renderSheet(); break;
      case 'nl-hw': ui.newLine.hw = Number(id); renderSheet(); break;
      case 'nl-svc': ui.newLine.service = id; renderSheet(); break;
      case 'create-route': {
        const nl = ui.newLine; const res = sim.createRoute({ lineId: nl.lineId, fromIdx: nl.fromIdx, toIdx: nl.toIdx, modelId: nl.model, consist: nl.consist, headway: nl.hw, service: nl.service });
        if (res.ok) { sim.save(); toast('已开通 ' + sim.routeLabel(res.route)); openSheet('routes'); }
        else toast(res.msg);
        break;
      }
      case 'auto-toggle': ui.autoOpen = !ui.autoOpen; renderSheet(); break;
      case 'auto-apply': {
        if (!ui.autoArmed) { ui.autoArmed = true; renderSheet(); return; }
        ui.autoArmed = false;
        const plan = sim.computeAutoPlan(); const buyTotal = plan.items.reduce((a, x) => a + (x.buy || 0), 0); const changeN = (plan.headwayChanges || []).length;
        if (!buyTotal && !changeN) { toast('无需调整'); renderSheet(); return; }
        sim.applyAutoPlan(plan); sim.save(); toast(buyTotal ? ('已增开 ' + buyTotal + ' 列' + (changeN ? '并调整 ' + changeN + ' 条间隔' : '')) : ('已调整 ' + changeN + ' 条间隔')); renderSheet(); updateHud();
        break;
      }
      case 'route-add': {
        const res = sim.addTrain(id); if (res.ok) { sim.save(); toast(res.msg); } else toast(res.msg); renderSheet(); updateHud(); break;
      }
      case 'route-settings': openSheet('routesettings', { routeId: id }); break;
      case 'route-bench': {
        const r = sim.route(id); if (r) { sim.setBenchmark(id, r.trains[0]); sim.save(); toast(r.benchmark ? '已设 ' + r.benchmark + ' 为本线标杆车' : '已取消标杆车'); }
        renderSheet(); break;
      }
      case 'route-close': {
        const r = sim.route(id); if (!r) break;
        if (!window.confirm('确认关闭「' + sim.routeName(r) + '」交路？列车将下线且不退款。')) break;
        sim.closeRoute(id); sim.save(); toast('已关线'); openSheet('routes'); updateHud(); break;
      }
      case 'back-routes': if (ui.sheet === 'shortturn' && ui.shortturn.editRouteId) { applyShortTurnSave(); break; } openSheet('routes'); break;
      case 'rs-hw': sim.setRouteHeadway(ui.args.routeId, Number(id)); sim.save(); renderSheet(); break;
      case 'rs-svc':
        if (id === 'shortturn') { ui.shortturn.editRouteId = ui.args.routeId; ui.shortturn._editId = ''; ui.shortturn.touched = false; openSheet('shortturn'); break; }
        sim.setRouteService(ui.args.routeId, id); sim.save(); renderSheet(); break;
      case 'seg-grade': ui.segGrades[id] = Number(el.dataset.g); renderSheet(); break;
      case 'build-dir': sim.setBuildDir(el.dataset.line, Number(el.dataset.dir)); sim.save(); renderSheet(); break;
      case 'build-start': {
        const s = sim.seg(id); const L = sim.line(s.line); const grades = sim.gradesForLine(s.line);
        const picked = ui.segGrades[id]; const g = grades.indexOf(picked) >= 0 ? picked : L.vmax;
        const res = sim.startBuild(id, g);
        if (res.ok) { sim.save(); toast(res.msg); } else toast(res.msg);
        renderSheet(); updateHud(); break;
      }
      case 'expand-platform': {
        const res = sim.expandPlatform(id); if (res.ok) { sim.save(); toast(res.msg); } else toast(res.msg);
        renderSheet(); updateHud(); break;
      }
      case 'st-filter': ui.stationsFilter = (id === 'built' || id === 'unbuilt') ? id : 'all'; ui.stUnbuiltShown = 24; ui.stBuiltShown = 40; renderSheet(); break;
      case 'st-sort': ui.stBuiltSort = id === 'price' ? 'price' : 'urgency'; ui.stBuiltShown = 40; renderSheet(); break;
      case 'st-more-unbuilt': ui.stUnbuiltShown = Math.max(24, ui.stUnbuiltShown || 24) + 40; renderSheet(); break;
      case 'st-more-built': ui.stBuiltShown = Math.max(40, ui.stBuiltShown || 40) + 40; renderSheet(); break;
      case 'locate-st': {
        const p = ST[id]; if (!p) break;
        view.cx = p.x; view.cy = p.y; view.scale = Math.max(view.scale, 12);
        ui.selStation = id; ui.locateName = id; ui.locateUntil = performance.now() + 6000;
        const st = sim.stations[id];
        let msg = '已定位：' + id;
        if (st && !st.built) { const u = sim.unbuiltStations().find(x => x.name === id); if (u) msg += ' · 尚未建设，预计造价 ' + money(u.price); }
        closeSheet(); toast(msg, 1800);
        break;
      }
      case 'toggle-report': sim.settings.dailyReport = !sim.settings.dailyReport; sim.save(); renderSheet(); break;
      case 'toggle-old': sim.settings.oldPlayer = !sim.settings.oldPlayer; sim.save(); renderSheet(); if (sim.settings.oldPlayer) toast('老玩家模式已开启：开线自动配车、车型全解锁'); break;
      case 'toggle-wait': sim.settings.waitBadge = sim.settings.waitBadge === false; sim.save(); renderSheet(); toast(sim.settings.waitBadge ? '已显示站点候车标识' : '已隐藏站点候车标识'); break;
      case 'toggle-heat': sim.settings.heatMap = sim.settings.heatMap === false; sim.save(); renderSheet(); updateHud(true); toast(sim.settings.heatMap !== false ? '已开启拥堵热力显示' : '已关闭拥堵热力显示'); break;
      case 'toggle-sfx': sim.settings.sfx = sim.settings.sfx === false; sim.save(); renderSheet(); toast(sim.settings.sfx !== false ? '运营音效已开启' : '运营音效已关闭'); if (sim.settings.sfx !== false) AudioBox.sfx('task'); break;
      case 'weather-mode': {
        const order = ['random', 'live', 'off'], cur = order.indexOf(sim.settings.weatherMode || 'random');
        const next = order[(cur + 1) % order.length];
        sim.settings.weatherMode = next; sim.save(); renderSheet(); syncWeatherChip();
        toast(next === 'live' ? '已切换同步' + esc(D.CITY.name || '本城') + '实况天气' : next === 'off' ? '已关闭天气系统' : '已切换游戏内天气', 1800);
        if (next === 'live') syncLiveWeather(true);
        break;
      }
      case 'toggle-weather-fx': sim.settings.weatherFx = sim.settings.weatherFx === false; sim.save(); renderSheet(); toast(sim.settings.weatherFx !== false ? '天气画面效果已开启' : '天气画面效果已关闭'); break;
      case 'toggle-weather-sfx': sim.settings.weatherSfx = sim.settings.weatherSfx === false; sim.save(); renderSheet(); if (sim.settings.weatherSfx === false) WeatherAudio.stop(); toast(sim.settings.weatherSfx !== false ? '天气环境音已开启' : '天气环境音已关闭'); break;
      case 'open-cities': openSheet('cities'); break;
      case 'open-unlock': showUnlockCity(); break;
      case 'unlock-city': {
        const uc = MC.get(id);
        if (uc && uc.ready && globalProgress.unlocked.indexOf(id) < 0) {
          const ci = cityUnlockInfo();
          if (!ci.canUnlock) { toast('需先完成最新解锁城市 ' + (ci.frontier ? ci.frontier.name : D.CITY.name) + ' 全部 ' + ci.frontierTotal + ' 条铺轨主线任务'); break; }
          unlockNoticePending = false;
          globalProgress.unlocked.push(id); MC.saveGlobal(globalProgress);
          $('modal').hidden = true;
          switchCity(id);
        }
        break;
      }
      case 'switch-city': switchCity(id); break;
      case 'open-weather': showWeather(); break;
      case 'open-achv': openSheet('achv'); break;
      case 'open-mail': openSheet('mail'); break;
      case 'open-events': openSheet('events'); break;
      case 'open-routes': openSheet('routes'); break;
      case 'open-stats': openSheet('stats'); break;
      case 'daily-swap': {
        const res = sim.swapDailyTask(Number(id));
        if (res.ok) { sim.save(); toast('已更换为：' + res.task.title); renderSheet(); } else toast(res.msg || '暂无可替换任务');
        break;
      }
      case 'mail-filter': ui.mailFilter = id || 'all'; renderSheet(); break;
      case 'ticket-act': {
        const r = sim.actTicket(el.dataset.id, el.dataset.idx);
        if (!r.ok) { toast(r.msg || '无法执行该处置'); break; }
        sim.save();
        notify('诉求处置 · ' + r.msg, 2600, 'task');
        if (r.goto) openSheet(r.goto); else renderSheet();
        break;
      }
      case 'mail-go': case 'ticket-go': {
        const stn = el.dataset.station, lid = el.dataset.line;
        if (stn && ST[stn] && sim.stations[stn] && sim.stations[stn].built) openDispatch(stn);
        else if (lid && sim.line(lid)) openSheet('routes');
        else openSheet('events');
        break;
      }
      case 'set-mapbase': setMapBase(id); break;
      case 'open-music': openSheet('music'); break;
      case 'pick-music': {
        sim.settings.musicTrack = Math.max(0, Math.min(MUSIC_TRACKS.length - 1, Number(id) || 0));
        sim.settings.muted = false; sim.save();
        AudioBox.unlock(); syncAudio(); renderSheet(); updateHud(true);
        toast('正在播放：' + trackOf(sim.settings.musicTrack).name, 1400);
        break;
      }
      case 'toggle-music': {
        sim.settings.muted = !sim.settings.muted; sim.save();
        if (!sim.settings.muted) AudioBox.unlock();
        syncAudio(); renderSheet(); updateHud(true);
        toast(sim.settings.muted ? '背景音乐已关闭' : '背景音乐已开启', 1200);
        break;
      }
      case 'open-save': openSheet('save'); break;
      case 'open-settings': openSheet('settings'); break;
      case 'restart': {
        if (!window.confirm('确认重新开始运营？当前进度会备份到「手动槽位 3」，自动备份与快照将清空。')) break;
        const prev = sim.serialize();
        LS.set('pmetro.slot3', prev); LS.del(BACKUP);
        SNAPS.forEach(k => LS.del(k));
        idbAllKeys().forEach(k => SaveDB.del(k));
        sim.reset(); sim.save(); closeSheet(); ui.stationQuery = ''; updateHud(); fitView(false, true);
        // 云端同步码同步更换：新局上传到新同步码；旧同步码的云端存档作为备份保留、不再被本次游戏覆盖
        if (cloudState.ready && cloudAvailable()) {
          if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
          cloudState.code = newCloudCode(); LS.set(cloudCodeKey(), cloudState.code); cloudSetUrlCode(cloudState.code);
          cloudState.cloudMeta = null; cloudState.lastPushRank = null; cloudState.uploadedOnce = false; cloudDirty = true; cloudPending = sim.serialize();
          cloudFlush(true);
          toast('已重新开始 · 新同步码 ' + cloudState.code + '（旧码云端存档仍保留，可随时恢复）', 3200);
        } else toast('已重新开始');
        // 删除完成后再写一次空档镜像，避免异步删除与镜像写入乱序复活旧进度
        Promise.all(idbAllKeys().map(k => SaveDB.del(k))).then(function () {
          _idbPending = sim.serialize(); _snapPending = _idbPending; flushMirror();
        });
        break;
      }
      case 'save-scan': scanAndRecover(); break;
      case 'cloud-copy-code': {
        const code = cloudCodeDisplay(); if (!code) { toast('云端同步暂不可用'); break; }
        copyText(code).then(function (ok) { toast(ok ? '已复制同步码：' + code : '复制失败，请手动记下同步码：' + code, 2400); });
        break;
      }
      case 'cloud-copy-link': {
        if (!cloudCodeDisplay()) { toast('云端同步暂不可用'); break; }
        const link = cloudRestoreLink();
        copyText(link).then(function (ok) { toast(ok ? '已复制恢复链接，建议粘贴到备忘录 / iCloud 保存' : '复制失败，请把当前地址栏网址存入备忘录', 2600); });
        break;
      }
      case 'cloud-sync-now': {
        if (!cloudAvailable()) { toast('云端同步仅在线发布版可用'); break; }
        if (!cloudState.ready) { try { cloudStart(); } catch (e) {} toast('正在连接云端存档…', 1400); break; }
        if (cloudState.busy) { toast('正在同步中…', 1200); break; }
        cloudFlush(true); toast('正在同步云端存档…', 1400);
        break;
      }
      case 'cloud-restore-code': {
        const inp = document.getElementById('cloudCodeInput');
        const code = normalizeCloudCode(inp && inp.value);
        if (!code) { toast('同步码格式不对：应为 12 位字母数字，例如 ABCD-EFGH-JKLM'); break; }
        cloudRestoreByCode(code);
        break;
      }
      case 'save-store': { const slot = el.dataset.slot; LS.set(slot, sim.serialize()); toast('已存入 ' + (slot.replace('pmetro.slot', '手动槽位 '))); renderSheet(); break; }
      case 'save-load': {
        const slot = el.dataset.slot; const raw = LS.get(slot); if (!raw) { toast('该槽位为空'); break; }
        if (!window.confirm('读取该存档将覆盖当前进度（当前进度会先写入备份），确认继续？')) break;
        try { LS.set(BACKUP, sim.serialize()); sim.loadState(raw); sim.save(); toast('读取成功 · 第 ' + sim.day + ' 天'); closeSheet(); updateHud(); fitView(false, true); }
        catch (err) { toast('存档损坏：' + err.message); }
        break;
      }
      case 'save-del': { const slot = el.dataset.slot; if (!window.confirm('删除该手动槽位？')) break; LS.del(slot); toast('已删除'); renderSheet(); break; }
      case 'export-file': {
        const raw = sim.serialize(); const blob = new Blob([raw], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '口袋地铁_第' + sim.day + '天_' + sim.clockString().replace(':', '') + '.json';
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('已导出 JSON 文件'); break;
      }
      case 'export-copy': {
        const raw = sim.serialize();
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(raw).then(() => toast('已复制存档文本'), () => { ui.importText = raw; renderSheet(); toast('已放入下方文本框，可手动复制'); });
        else { ui.importText = raw; renderSheet(); toast('已放入下方文本框，可手动复制'); }
        break;
      }
      case 'import-apply': {
        const raw = (ui.importText || '').trim(); if (!raw) { toast('请先粘贴存档文本或选择文件'); break; }
        if (ui.importConfirm !== raw) {
          try { const o = JSON.parse(raw); if (!o.state || !o.meta) throw new Error('缺少必要字段'); ui.importConfirm = raw; toast('已识别：第 ' + o.meta.day + ' 天 · ' + money(o.meta.cash || 0) + '，再点一次确认导入'); renderSheet(); }
          catch (err) { ui.importConfirm = ''; toast('存档无效：' + err.message); }
          return;
        }
        try { LS.set(BACKUP, sim.serialize()); sim.loadState(raw); sim.save(); ui.importConfirm = ''; ui.importText = ''; toast('导入成功 · 第 ' + sim.day + ' 天'); closeSheet(); updateHud(); fitView(false, true); }
        catch (err) { toast('导入失败：' + err.message); }
        break;
      }
    }
  }
  function onSheetChange(e) {
    const el = e.target.closest('[data-change]'); if (!el) return;
    const ch = el.dataset.change; const v = Number(el.value);
    if (ch === 'nl-from') { ui.newLine.fromIdx = v; if (ui.newLine.toIdx === v) ui.newLine.toIdx = v + 1; renderSheet(); }
    else if (ch === 'nl-to') { ui.newLine.toIdx = v; renderSheet(); }
    else if (ch === 'rs-from' || ch === 'rs-to') {
      const r = sim.route(ui.args.routeId); if (!r) return;
      const a = ch === 'rs-from' ? v : r.fromIdx, b = ch === 'rs-to' ? v : r.toIdx;
      const res = sim.setRouteRange(r.id, a, b);
      if (res.ok) { sim.save(); toast(res.msg); } else toast(res.msg);
      renderSheet();
    }
    else if (ch === 'st-from' || ch === 'st-to') {
      const st = ui.shortturn;
      if (ch === 'st-from') st.fromIdx = Math.min(v, st.toIdx - 1);
      else st.toIdx = Math.max(v, st.fromIdx + 1);
      const rec = sim.shortTurnRecommend(st.lineId, st.period);
      st.stops = rec ? rec.stops.filter(i => i >= st.fromIdx && i <= st.toIdx) : [];
      if (st.stops.indexOf(st.fromIdx) < 0) st.stops.push(st.fromIdx);
      if (st.stops.indexOf(st.toIdx) < 0) st.stops.push(st.toIdx);
      st.stops.sort((a, b) => a - b); st.touched = true; if (st.editRouteId) st.dirty = true; renderSheet();
    }
  }
  function onSheetInput(e) {
    if (e.target && e.target.id === 'stSearch') { ui.stationsQuery = e.target.value; const box = $('stList'); if (box) box.innerHTML = stListHTML(); }
    else if (e.target && e.target.id === 'impText') { ui.importText = e.target.value; ui.importConfirm = ''; }
  }
  $('sheetBody').addEventListener('click', onSheetClick);
  $('sheetBody').addEventListener('change', onSheetChange);
  $('sheetBody').addEventListener('input', onSheetInput);
  $('sheetBody').addEventListener('change', e => {
    if (e.target && e.target.id === 'impFile') {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const rd = new FileReader(); rd.onload = () => { ui.importText = String(rd.result || ''); ui.importConfirm = ''; renderSheet(); toast('已读入文件，请点击「校验并导入」'); }; rd.readAsText(f);
    }
  });
  $('sheetClose').addEventListener('click', closeSheet);

  /* ---------------- HUD / 循环 ---------------- */
  const MAPBASE_SHORT = { std: '标准', road: '路网', sat: '卫星' };
  let mapBaseShown = '';
  function syncMapBaseUI() {
    const mb = sim.settings.mapBase || 'road';
    if (mb === mapBaseShown) return; mapBaseShown = mb;
    const lb = $('mapBaseLabel'); if (lb) lb.textContent = MAPBASE_SHORT[mb] || '路网';
    document.querySelectorAll('#mapBaseMenu [data-mapbase]').forEach(b => b.classList.toggle('on', b.dataset.mapbase === mb));
  }
  function setMapBase(mode) {
    const mb = (mode === 'std' || mode === 'sat') ? mode : 'road';
    if (sim.settings.mapBase === mb) { syncMapBaseUI(); return; }
    sim.settings.mapBase = mb; sim.save(); syncMapBaseUI();
    toast(mb === 'std' ? '已切换标准底图' : (mb === 'sat' ? '已切换卫星影像底图' : '已切换真实路网底图'), 1200);
  }
  function uiPauses() {
    // 打开菜单 / 线路详情 / 统计等任何面板都不暂停运行；只有 HUD 暂停键能让时钟停下
    return false;
  }
  let lastHud = 0, _evBarKey = '', _newsSig = '';
  function syncEventBar() {
    const bar = $('eventBar'); if (!bar) return;
    const list = sim.activeEvents ? sim.activeEvents() : [];
    const key = list.slice(0, 2).map(e => (e.id || e.title) + ':' + (e.holiday ? 'h' : Math.round((e.remain || 0) / 60000))).join('|');
    if (key === _evBarKey) return; _evBarKey = key;
    if (!list.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = list.slice(0, 2).map(e => {
      const rem = e.holiday ? '全天' : (e.kind === 'holiday' ? '全天' : Math.max(0, Math.round((e.remain || 0) / 60)) + ' 分钟');
      return '<button class="ev-chip ev-' + e.kind + '" data-act="open-events"><span class="ev-ic">' + e.icon + '</span><b>' + esc(e.title) + '</b><small>' + rem + ' · 查看 ›</small></button>';
    }).join('');
  }
  /* ---- A 批：天气浮层与实时天气 ---- */
  let _weatherKey = '', _liveBusy = false;
  function syncWeatherChip() {
    const chip = $('weatherChip'); if (!chip || !sim.weatherInfo) return;
    const w = sim.weatherInfo();
    if (!w) { chip.hidden = true; return; }
    const key = [w.code, w.level, w.temp, w.wind, w.alert, sim.settings.weatherMode].join('|');
    if (key !== _weatherKey) {
      _weatherKey = key;
      chip.className = 'weather-chip' + (w.alert ? ' wa-' + w.alert : '') + (w.code === 'storm' || w.level === 2 ? ' severe' : '');
      chip.innerHTML = '<span class="w-ic">' + w.icon + '</span><span class="w-txt"><b>' + esc(w.name) + '</b><small>' + w.temp + '°C · ' + w.wind + '级</small></span>' + (w.alert ? '<i class="w-alert">' + (w.alert === 'red' ? '红' : w.alert === 'orange' ? '橙' : '黄') + '</i>' : '');
    }
    chip.hidden = false;
  }
  function showWeather() {
    const w = sim.weatherInfo && sim.weatherInfo(); if (!w) return;
    const mode = sim.settings.weatherMode || 'random';
    const modeTxt = mode === 'live' ? '同步' + esc(D.CITY.name || '本城') + '实况' : mode === 'off' ? '已关闭' : '游戏内天气';
    const eff = [];
    if (w.demandMul !== 1) eff.push('进站客流 ×' + w.demandMul.toFixed(2) + (w.code === 'rain' || w.code === 'storm' ? '（枢纽站上浮更多、居住区略降）' : ''));
    if (w.speedMul > 1) eff.push('露天/高架区段运行时间 ×' + w.speedMul.toFixed(2));
    if (w.faultMul > 1.1) eff.push('信号故障风险 ×' + w.faultMul.toFixed(1));
    if (!eff.length) eff.push('当前天气对客流与行车无额外影响');
    let h = '<div class="sheet-sub">城市天气 · ' + modeTxt + '</div>';
    h += '<div class="card wx-detail"><div class="wx-big"><span>' + w.icon + '</span><div><b>' + esc(w.name) + '</b><small>' + w.temp + '°C · 风力 ' + w.wind + ' 级' + (w.alert ? ' · ' + (w.alert === 'red' ? '红色' : w.alert === 'orange' ? '橙色' : '黄色') + '预警' : '') + '</small></div></div>';
    h += '<p class="wx-desc">' + esc(w.desc) + '</p>';
    if (w.source === 'live') h += '<div class="meta">数据来源：' + esc(D.CITY.name || '本城') + '实时天气（每日同步一次，网络异常时自动回退游戏内天气）</div>';
    else if (mode === 'live') h += '<div class="meta">实时天气暂未同步，当前为游戏内天气</div>';
    h += '<div class="wx-sec"><b>运营影响</b><ul>' + eff.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div>';
    h += '<div class="wx-sec"><b>调度建议</b><p>' + esc(w.advice) + '</p></div>';
    h += '<div class="meta">本阶段持续约 ' + Math.max(1, Math.round(w.remain / 60)) + ' 分钟（游戏时间）· 露天/高架区段共 ' + (D.ELEVATED_SEGS ? D.ELEVATED_SEGS.length : 0) + ' 段受天气限速影响</div>';
    h += '</div>';
    h += '<button class="btn block ghost" data-act="weather-to-settings" style="margin-top:8px">天气设置</button>';
    $('modalCard').innerHTML = h; $('modal').hidden = false;
  }
  function wmoToWeather(code, windKmh) {
    const c = Number(code) || 0, kmh = Number(windKmh) || 0;
    if (c >= 95) return { code: 'storm', level: 1 };
    if (c >= 61 && c <= 65) return { code: 'rain', level: c >= 65 ? 2 : 1 };
    if (c >= 80 && c <= 82) return { code: 'rain', level: c === 82 ? 2 : 1 };
    if (c >= 51 && c <= 57) return { code: 'rain', level: 1 };
    if (c >= 71 && c <= 77) return { code: 'overcast', level: 1 };
    if (kmh >= 88) return { code: 'wind', level: 2 };
    if (kmh >= 38) return { code: 'wind', level: 1 };
    if (c === 45 || c === 48) return { code: 'fog', level: 1 };
    if (c === 3) return { code: 'overcast', level: 1 };
    if (c === 2) return { code: 'cloudy', level: 1 };
    return { code: 'clear', level: 1 };
  }
  function syncLiveWeather(force) {
    const s = sim.settings || {};
    if (s.weatherMode !== 'live' || _liveBusy || typeof fetch !== 'function') return;
    const w = sim.weather;
    if (!force && w && w.source === 'live' && w.liveDay === sim.day) return;
    _liveBusy = true;
    const cl = D.CITY || {};
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + (cl.weatherLat || 22.5431) + '&longitude=' + (cl.weatherLon || 114.0579) + '&current=temperature_2m,weather_code,wind_speed_10m&timezone=Asia%2FShanghai';
    const timer = setTimeout(() => { _liveBusy = false; }, 7000);
    fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error('http'))).then(j => {
      clearTimeout(timer); _liveBusy = false;
      const cur = j && j.current; if (!cur) return;
      const m = wmoToWeather(cur.weather_code, cur.wind_speed_10m);
      sim.setLiveWeather({ code: m.code, level: m.level, temp: Math.round(cur.temperature_2m), wind: clamp(Math.round((Number(cur.wind_speed_10m) || 0) / 9), 1, 12) });
      sim.save(); syncWeatherChip(); updateHud(true);
    }).catch(() => {
      clearTimeout(timer); _liveBusy = false;
      if (force) toast('实时天气暂不可用，已使用游戏内天气', 2200);
    });
  }

  function syncNewsBtn() {
    const btn = $('newsBtn'); if (!btn) return;
    const n = (sim.mail && sim.mail.feed) ? sim.mail.feed.length : 0; const un = sim.mail ? (sim.mail.unread || 0) : 0;
    const openTk = sim.ticketStats ? sim.ticketStats().open : 0;
    const sig = n + '|' + un + '|' + openTk; if (sig === _newsSig) return; _newsSig = sig;
    if (!n && !openTk) { btn.hidden = true; return; }
    btn.hidden = false;
    btn.classList.toggle('has-new', un > 0);
    btn.classList.toggle('has-ticket', openTk > 0);
    const cnt = $('newsCount'); if (cnt) { cnt.hidden = un <= 0; cnt.textContent = un > 99 ? '99+' : String(un); }
    const lb = $('newsLabel'); if (lb) lb.textContent = un > 0 ? '新来信' : '乘客来信';
  }
  /* ---------------- B 层：同帧合并 + ≥8x 静默降级 ---------------- */
  const mailDigest = { lastAt: 0, silent: false, tickets: 0, mails: 0, resolved: 0, act: 0, sound: false };
  function _digestText(d) {
    const parts = [];
    if (d.tickets) parts.push(d.tickets + ' 条乘客诉求');
    if (d.mails) parts.push(d.mails + ' 条乘客来信');
    if (d.resolved) parts.push(d.resolved + ' 条诉求已解决');
    if (d.act) parts.push(d.act + ' 条处置受理');
    if (!parts.length) return '';
    return parts.join('、') + ' · 点右上角浮标处理';
  }
  function consumeSocialNotices(now) {
    const mn = sim.consumeMailNotices ? sim.consumeMailNotices() : null;
    const tkn = sim.consumeTicketNotices ? sim.consumeTicketNotices() : null;
    const add = { tickets: 0, mails: 0, resolved: 0, act: 0, sound: false };
    if (mn && mn.length) {
      if (mn.some(m => m && (m.kind === 'complaint' || m.kind === 'event' || m.kind === 'news'))) add.sound = true;
      for (const m of mn) add.mails += (m && m.summary) ? Math.max(1, m.count || 1) : 1;
    }
    if (tkn && tkn.length) {
      if (tkn.some(t => t && (t.type === 'new' || t.summary))) add.sound = true;
      for (const t of tkn) {
        if (t && t.summary) add.tickets += Math.max(1, t.count || 1);
        else if (t.type === 'new') add.tickets++;
        else if (t.type === 'resolved') add.resolved++;
        else if (t.type === 'act') add.act++;
      }
    }
    const silent = sim.speed >= 8;
    if (silent && !mailDigest.silent) mailDigest.lastAt = now; // 切入高倍速时重开 30 秒静默窗口
    mailDigest.silent = silent;
    const has = d => d.tickets + d.mails + d.resolved + d.act > 0;
    if (has(add)) {
      if (silent) {
        mailDigest.tickets += add.tickets; mailDigest.mails += add.mails;
        mailDigest.resolved += add.resolved; mailDigest.act += add.act;
        mailDigest.sound = mailDigest.sound || add.sound;
      } else {
        // 低倍速：同帧合并为 1 条；切入低倍速时把此前静默累计一并放出
        const total = {
          tickets: add.tickets + mailDigest.tickets, mails: add.mails + mailDigest.mails,
          resolved: add.resolved + mailDigest.resolved, act: add.act + mailDigest.act,
        };
        const sound = add.sound || mailDigest.sound;
        mailDigest.tickets = mailDigest.mails = mailDigest.resolved = mailDigest.act = 0; mailDigest.sound = false;
        mailDigest.lastAt = now;
        const txt = _digestText(total);
        if (txt) notify(txt, 3200, sound ? 'mail' : '');
      }
    }
    if (silent && (now - mailDigest.lastAt) >= 30000 && has(mailDigest)) {
      const txt = _digestText(mailDigest);
      if (txt) notify('高倍速已合并 ' + txt, 3200, mailDigest.sound ? 'mail' : '');
      mailDigest.tickets = mailDigest.mails = mailDigest.resolved = mailDigest.act = 0; mailDigest.sound = false;
      mailDigest.lastAt = now;
    }
  }
  function updateHud(force) {
    const now = performance.now(); if (!force && now - lastHud < 120) return; lastHud = now;
    const m = sim.metrics();
    const cashEl = $('hudCash'); const cashTxt = money(m.cash).replace(/ /g, '');
    cashEl.textContent = cashTxt; cashEl.classList.toggle('tight', cashTxt.length >= 9);
    $('hudSat').textContent = Math.round(m.sat) + '%';
    const satEl = $('hudSat'); satEl.className = 'sat ' + (m.sat >= 85 ? 'good' : m.sat >= 60 ? '' : 'bad');
    $('hudDate').textContent = sim.dateString(m.day);
    $('hudClock').textContent = m.clock;
    $('speedBtn').textContent = sim.speed + 'x';
    $('speedBtn').classList.toggle('active', sim.speed > 1);
    syncMapBaseUI();
    $('muteBtn').textContent = sim.settings.muted ? '♪' : '♫';
    $('muteBtn').classList.toggle('active', !sim.settings.muted);
    const curTask = sim.tasks.current ? sim.task(sim.tasks.current) : null;
    const focus = ui.selStation && sim.stations[ui.selStation] && sim.stations[ui.selStation].built ? ui.selStation : (D.CITY.startStation || D.LINES[0].stations[0]);
    $('tickerMain').textContent = focus + ' · ' + sim.dateString(m.day) + ' · 今日 ' + (sim.today.boarded / 10000).toFixed(1) + ' 万人 · 票款 ' + money(m.revenue);
    const totalSt = D.STATIONS_LIST.length;
    const cprog = sim.cityProgress ? sim.cityProgress() : null;
    let ttask = curTask ? (curTask.id + ' ' + curTask.name + ' · ' + curTask.desc) : (sim._builtList.length >= totalSt ? sim.dateParts(sim.day).y + ' 全网 ' + totalSt + ' 站已全部建成通车 · 自由运营并逐年延续' : '年度目标 · 已通车 ' + sim._builtList.length + '/' + totalSt + ' 站 · 建成全部 ' + D.LINES.length + ' 条线');
    if (!curTask && cprog && cprog.done) {
      const ci = cityUnlockInfo();
      if (ci.canUnlock) ttask = '主线 ' + cprog.tasks + '/' + cprog.totalTasks + ' 已通关 · 点左上角解锁下一城';
      else if (ci.frontier && ci.frontier.id !== cityId) ttask = '主线 ' + cprog.tasks + '/' + cprog.totalTasks + ' 已通关 · 通关 ' + ci.frontier.name + ' 后解锁下一城';
    }
    $('tickerTask').textContent = ttask;
    $('bTasks').textContent = curTask ? (D.TASKS.indexOf(curTask) + 1) : '✓';
    $('bBuild').textContent = sim.buildableSegs().length;
    $('bRoutes').textContent = sim.routes.length;
    $('bStations').textContent = sim._builtList.length;
    $('bStats').textContent = 'D' + m.day;
    const dPending = !!(sim.daily && sim.daily.tasks && sim.daily.tasks.some(t => !t.done));
    const bT = $('bTasks'); if (bT) bT.classList.toggle('daily-pending', dPending);
    const hb = $('heatBtn'); if (hb) hb.classList.toggle('active', sim.settings.heatMap !== false);
    syncEventBar(); syncNewsBtn(); syncCityChip();
    updateBuildStrip();
    const hint = $('hint');
    if (!sim.routes.length && !sim.settings.oldPlayer && $('buildStrip').hidden) { hint.style.display = 'block'; } else { hint.style.display = 'none'; }
  }
  function updateBuildStrip() {
    const el = $('buildStrip'); if (!el) return;
    const building = [];
    for (const id in sim.segs) { const s = sim.segs[id]; if (s.building) building.push(s); }
    const pending = sim.pendingOpenings ? sim.pendingOpenings() : [];
    if (!building.length && !pending.length) {
      el.hidden = true; el.innerHTML = ''; updateBuildStrip._key = '';
      return;
    }
    el.hidden = false;
    const key = pending.map(p => p.station + '|' + (p.kind || 'extend') + '|' + p.routeId).join(',') + '#' + building.map(s => s.id).join(',');
    if (updateBuildStrip._key !== key) {
      updateBuildStrip._key = key;
      let h = '';
      pending.slice(0, 3).forEach(p => {
        const isNew = p.kind === 'newline';
        h += '<button class="bchip open-link" data-act="auto-open" data-id="' + esc(p.station) + '" data-route="' + p.routeId + '" data-kind="' + (p.kind || 'extend') + '" data-from="' + p.fromIdx + '" data-to="' + p.toIdx + '" data-line="' + p.lineId + '"><span class="bdot" style="background:' + p.color + '"></span><span class="btxt">' + (isNew ? '新线 ' + esc(p.lineName) + ' · ' + esc(p.station) : '新站 ' + esc(p.station) + ' · ' + esc(p.lineName) + ' 延伸至全段') + '</span><b>' + (isNew ? '发车 ›' : '通车 ›') + '</b></button>';
      });
      if (pending.length > 3) h += '<div class="bchip more">+' + (pending.length - 3) + ' 个新站/新线待开通</div>';
      building.slice(0, 3).forEach(s => {
        const L = sim.line(s.line); const p = Math.round(clamp(s.progress || 0, 0, 1) * 100);
        h += '<div class="bchip"><span class="bdot" style="background:' + L.color + '"></span><span class="btxt">' + L.name + ' ' + s.a + '—' + s.b + '</span><b class="live-pct" data-live-seg="' + s.id + '">' + p + '%</b><i class="bbar"><em class="live-fill" data-live-seg="' + s.id + '" style="width:' + p + '%;background:' + L.color + '"></em></i></div>';
      });
      if (building.length > 3) h += '<div class="bchip more">+' + (building.length - 3) + ' 段在建</div>';
      el.innerHTML = h;
      if (ui.sheet === 'build') renderSheet();
    } else if (building.length) {
      building.forEach(s => {
        const v = Math.round(clamp(s.progress || 0, 0, 1) * 100);
        document.querySelectorAll('[data-live-seg="' + s.id + '"].live-pct').forEach(n => { n.textContent = v + '%'; });
        document.querySelectorAll('[data-live-seg="' + s.id + '"].live-fill').forEach(n => { n.style.width = v + '%'; });
      });
    }
  }
  function loop(now) {
    const dt = Math.min(0.1, (now - (loop.last || now)) / 1000); loop.last = now;
    const driving = !!(window.MetroDrive && window.MetroDrive.active);
    const pausedByUI = uiPauses() || driving;
    if (driving) { requestAnimationFrame(loop); return; }
    if (!pausedByUI) sim.update(dt);
    syncVis(pausedByUI ? 0 : dt);
    view.shiftY += (view.shiftTarget - view.shiftY) * Math.min(1, dt * 9);
    const modalHidden = $('modal').hidden;
    checkCityUnlock();
    if (modalHidden && unlockNoticePending) { unlockNoticePending = false; showUnlockCity(); }
    else if (sim.lastAnnual && modalHidden) { const annual = sim.consumeAnnual(); sim.consumeReport(); sim.consumeMonthly(); sim.consumeWeekly(); showAnnual(annual); }
    else if (modalHidden && sim.lastMonthly) { showMonthly(sim.consumeMonthly()); }
    else if (modalHidden && sim.lastWeekly) { showWeekly(sim.consumeWeekly()); }
    else if (modalHidden) { const rep = sim.consumeReport(); if (rep && sim.settings.dailyReport) { showReport(rep); } }
    const tn = sim.consumeTaskNotice(); if (tn) toast('任务完成：' + tn.id + ' ' + tn.name + ' · 财政拨款 ' + money(tn.reward), 2600);
    const dn = sim.consumeDailyNotices ? sim.consumeDailyNotices() : null;
    if (dn && dn.length) notify('今日任务完成：' + dn.map(n => n.title).join('、') + ' · 财政拨款 +' + money(dn.reduce((a, n) => a + (n.reward || 0), 0)), 2800, 'task');
    const an = sim.consumeAchvNotices ? sim.consumeAchvNotices() : null;
    if (an && an.length) notify('🏆 成就达成：' + an.map(n => n.name).join('、'), 2800, 'achv');
    const enn = sim.consumeEventNotices ? sim.consumeEventNotices() : null;
    if (enn && enn.length) for (const e0 of enn) notify(e0.text, 3400, e0.type === 'start' ? 'event' : (e0.success ? 'eventDone' : 'eventFail'));
    const wnn = sim.consumeWeatherNotices ? sim.consumeWeatherNotices() : null;
    if (wnn && wnn.length) {
      const severe = wnn.some(n => n.alert || n.code === 'storm' || n.level === 2);
      if (severe) notify(wnn[wnn.length - 1].text, 3200, 'event');
      syncLiveWeather(false);
    }
    consumeSocialNotices(now);
    refreshSheetLive(now);
    updateHud();
    syncWeatherChip();
    draw();
    WeatherFX.draw(dt, pausedByUI);
    WeatherAudio.update();
    requestAnimationFrame(loop);
  }

  /* ---------------- 事件绑定 ---------------- */
  $('buildStrip').addEventListener('click', e => {
    const btn = e.target.closest('[data-act="auto-open"]'); if (!btn) return;
    autoOpenRoute(btn.dataset.route, btn.dataset.id, btn.dataset.kind, Number(btn.dataset.from), Number(btn.dataset.to), btn.dataset.line);
  });
  $('dock').addEventListener('click', e => {
    const btn = e.target.closest('[data-tab]'); if (!btn) return;
    const tab = btn.dataset.tab;
    if (ui.sheet === tab) { closeSheet(); return; }
    openSheet(tab);
  });
  { const br = document.querySelector('.brand'); if (br) { br.style.cursor = 'pointer'; br.addEventListener('click', () => { if (ui.sheet === 'cities') closeSheet(); else openSheet('cities'); }); } }
  $('settingsBtn').addEventListener('click', () => { if (ui.sheet === 'settings') closeSheet(); else openSheet('settings'); });
  $('speedBtn').addEventListener('click', () => { const arr = [1, 2, 4, 8, 16, 32, 64, 128]; sim.speed = arr[(arr.indexOf(sim.speed) + 1) % arr.length]; const mins = Math.max(1, Math.round(365 * (86400 / D.PARAMS.timeScale) / 60 / sim.speed)); toast('速度 ' + sim.speed + 'x（' + sim.dateParts(sim.day).y + ' 全年约 ' + mins + ' 分钟）', 1200); updateHud(true); });
  $('muteBtn').addEventListener('click', () => { AudioBox.unlock(); if (ui.sheet === 'music') closeSheet(); else openSheet('music'); });
  $('fitBtn').addEventListener('click', () => { fitView(false); });
  $('zoomIn').addEventListener('click', () => zoomAt(W / 2, H / 2, 1.25));
  $('zoomOut').addEventListener('click', () => zoomAt(W / 2, H / 2, 0.8));
  $('mapBaseBtn').addEventListener('click', e => {
    e.stopPropagation();
    const menu = $('mapBaseMenu'); const open = menu.hidden;
    menu.hidden = !open; $('mapBaseBtn').classList.toggle('open', open);
    if (open) syncMapBaseUI();
  });
  $('mapBaseMenu').addEventListener('click', e => {
    const b = e.target.closest('[data-mapbase]'); if (!b) return;
    e.stopPropagation(); setMapBase(b.dataset.mapbase);
    $('mapBaseMenu').hidden = true; $('mapBaseBtn').classList.remove('open');
  });
  document.addEventListener('pointerdown', e => {
    const t = e.target;
    if (t && t.closest && (t.closest('#mapTools') || t.closest('#mapBaseMenu'))) return;
    $('mapBaseMenu').hidden = true; $('mapBaseBtn').classList.remove('open');
  });
  $('hint').addEventListener('click', () => openDispatch(D.CITY.startStation || D.LINES[0].stations[0]));
  { const evb = $('eventBar'); if (evb) evb.addEventListener('click', e => { if (e.target.closest('[data-act="open-events"]')) openSheet('events'); }); }
  { const nb = $('newsBtn'); if (nb) nb.addEventListener('click', () => { if (ui.sheet === 'mail') closeSheet(); else openSheet('mail'); }); }
  { const hb = $('heatBtn'); if (hb) hb.addEventListener('click', () => { sim.settings.heatMap = sim.settings.heatMap === false; sim.save(); updateHud(true); toast(sim.settings.heatMap !== false ? '已开启拥堵热力显示' : '已关闭拥堵热力显示', 1400); }); }
  { const wc = $('weatherChip'); if (wc) wc.addEventListener('click', () => showWeather()); }
  { const cc = $('cityChip'); if (cc) cc.addEventListener('click', () => openCityEntry()); }
  setInterval(() => { if (!document.hidden) syncLiveWeather(false); }, 60000);
  $('modalCard').addEventListener('click', e => {
    const el = e.target.closest('[data-act="close-report"]'); if (el) { unlockNoticePending = false; $('modal').hidden = true; }
    const ws = e.target.closest('[data-act="weather-to-settings"]'); if (ws) { $('modal').hidden = true; openSheet('settings'); }
    const tc = e.target.closest('[data-act="unlock-to-cities"]'); if (tc) { unlockNoticePending = false; $('modal').hidden = true; openSheet('cities'); }
    const uc = e.target.closest('[data-act="unlock-city"]'); if (uc && !uc.disabled) { const cid = uc.dataset.id; const c = MC.get(cid); if (c && c.ready && globalProgress.unlocked.indexOf(cid) < 0 && cityUnlockInfo().canUnlock) { unlockNoticePending = false; globalProgress.unlocked.push(cid); MC.saveGlobal(globalProgress); $('modal').hidden = true; switchCity(cid); } }
  });
  $('modal').addEventListener('click', e => { if (e.target === $('modal')) { unlockNoticePending = false; $('modal').hidden = true; } });
  $('boardCard').addEventListener('click', e => { if (e.target.closest('[data-act="close-board"]')) $('boardModal').hidden = true; });
  $('boardModal').addEventListener('click', e => { if (e.target === $('boardModal')) $('boardModal').hidden = true; });
  function unlockAudio() { AudioBox.unlock(); syncAudio(); }
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
  window.addEventListener('resize', () => { resize(); });
  // 无感知自动存档：页面隐藏/切后台/关闭/刷新/失焦时立即保存，运行中每 3 秒自动保存一次
  function saveNow(flush) {
    if (_booting) return;
    try { sim.save(); } catch (e) {}
    if (flush) { flushMirror(); try { if (cloudDirty) cloudFlush(true); } catch (e) {} }
  }
  window.addEventListener('pagehide', () => saveNow(true));
  window.addEventListener('beforeunload', () => saveNow(true));
  window.addEventListener('blur', () => saveNow(true));
  try { if ('onfreeze' in document) document.addEventListener('freeze', () => saveNow(true)); } catch (e) {}
  window.addEventListener('pageshow', function () { if (!_recoveryDone) { try { recoverFromIDB(); } catch (e) {} } });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      saveNow(true);
      try { if (AudioBox.ctx && AudioBox.ctx.state === 'running') AudioBox.ctx.suspend(); } catch (e) {}
    } else {
      if (!_recoveryDone) { try { recoverFromIDB(); } catch (e) {} }
      if (cloudState.ready && cloudState.lastError) { try { cloudFlush(true); } catch (e) {} }
      if (AudioBox.unlocked && !sim.settings.muted) {
        try { if (AudioBox.ctx && AudioBox.ctx.state === 'suspended') AudioBox.ctx.resume(); } catch (e) {}
        syncAudio();
      }
      WeatherAudio.update();
    }
  });
  setInterval(function () { if (!uiPauses()) saveNow(); }, 3000);

  // 移动端（尤其 iOS Safari）防误触缩放：快速双击空白区域不触发页面放大；多指手势只用于地图内部缩放
  let _lastTapT = 0, _lastTapX = 0, _lastTapY = 0;
  document.addEventListener('touchend', e => {
    const t = e.changedTouches && e.changedTouches[0]; if (!t) return;
    const now = Date.now();
    const el = e.target;
    const interactive = el && el.closest && el.closest('button, a, input, textarea, select, label, [data-act], [data-tab], [role="button"]');
    if (!interactive && e.touches.length === 0 && now - _lastTapT < 340 && Math.hypot(t.clientX - _lastTapX, t.clientY - _lastTapY) < 44) e.preventDefault();
    _lastTapT = now; _lastTapX = t.clientX; _lastTapY = t.clientY;
  }, { passive: false });
  document.addEventListener('touchmove', e => {
    if (e.touches && e.touches.length > 1 && !(e.target && e.target.id === 'map')) e.preventDefault();
  }, { passive: false });
  document.addEventListener('gesturestart', e => { e.preventDefault(); }, { passive: false });
  document.addEventListener('dblclick', e => {
    const el = e.target;
    if (!(el && el.closest && el.closest('input, textarea, select'))) e.preventDefault();
  }, { passive: false });

  /* ---------------- 启动 ---------------- */
  renderCityBrand();
  resize();
  updateHud(true);
  syncAudio();
  syncWeatherChip();
  syncLiveWeather(false);
  requestAnimationFrame(loop);
  // 申请持久化存储（Android Chrome / 支持的浏览器可降低被系统清理概率）
  try { if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); } } catch (e) {}
  // 启动即核对 IndexedDB 镜像，必要时无缝恢复
  try { recoverFromIDB(); } catch (e) {}
  // 首次进入：若完全没有运行中的交路，提示玩家点罗湖
  if (!sim.routes.length) { ui.selStation = D.CITY.startStation || D.LINES[0].stations[0]; }
})();
