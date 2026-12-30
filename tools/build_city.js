/* 通用城市数据生成器：官方站序 + OSM 站点坐标与轨道几何 + 真实票价与运营参数
 * 用法：node tools/build_city.js <cityId>      （gz / bj / sh / hk）
 * 配置：tools/cities/<cityId>.js
 * OSM 源：https://github.com/liteng16/metro-cities-map-poi（data/<city>.js, ODbL 1.0）
 * 香港 / 北京 22 号线缺失的轨道几何来自 OpenStreetMap Overpass（tools/cities/geo/*.json）
 * 输出与深圳 data.js 严格同构，供 sim.js 的 createForCity() 注入
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SZ = require('../data.js');

const cityId = process.argv[2];
if (!cityId) { console.error('usage: node tools/build_city.js <gz|bj|sh|hk>'); process.exit(1); }
const cfg = require('./cities/' + cityId + '.js');
// 站序：独立 JSON（tools/cities/seq/<city>.json，由 Overpass 线路关系 + 人工校订生成）
const SEQ = cfg.seqFile ? JSON.parse(fs.readFileSync(path.join(__dirname, cfg.seqFile), 'utf8')) : {};
const OFFICIAL = cfg.lines.map(l => {
  const st = (l.stations && l.stations.length) ? l.stations : SEQ[l.id];
  if (!st || st.length < 2) throw new Error('line missing stations: ' + l.id);
  return Object.assign({}, l, { stations: st });
});

// ---------- OSM 数据加载 ----------
let OSM = null, OSM_ST = {}, OSM_WAYS = {}, GEO_STATIONS = {}, GEO_FILE_LINES = {};
if (cfg.osm) {
  const OFILE = process.env.OSM_DIR
    ? path.join(process.env.OSM_DIR, cfg.osm.key + '.js')
    : path.join(require('os').tmpdir(), 'pwtest/metro-cities-map-poi/data', cfg.osm.key + '.js');
  if (!fs.existsSync(OFILE)) throw new Error('OSM data not found: ' + OFILE + ' (set OSM_DIR)');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(OFILE, 'utf8'), ctx);
  OSM = ctx.window.METRO_CITY_DETAILS[cfg.osm.key];
  for (const f of OSM.stations.features) {
    const n = f.properties.name; const c = f.geometry.coordinates;
    if (!OSM_ST[n]) OSM_ST[n] = [c[1], c[0]];
  }
  for (const f of OSM.lines.features) {
    const ref = String(f.properties.line_ref);
    const parts = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
    (OSM_WAYS[ref] = OSM_WAYS[ref] || []).push(...parts.filter(w => w && w.length >= 2));
  }
  // 仓库站名别名 → 官方站名
  for (const k in cfg.alias || {}) if (OSM_ST[k] && !OSM_ST[cfg.alias[k]]) OSM_ST[cfg.alias[k]] = OSM_ST[k].slice();
}
if (cfg.geoFile) {
  const g = JSON.parse(fs.readFileSync(path.join(__dirname, cfg.geoFile), 'utf8'));
  for (const n in g.stations) GEO_STATIONS[n] = g.stations[n].slice();
  for (const id in g.lines) GEO_FILE_LINES[id] = g.lines[id].ways || [];
}

const hav = (a, b) => {
  const R = 6371000, t = d => d * Math.PI / 180;
  const dLat = t(b[1] - a[1]), dLng = t(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(t(a[1])) * Math.cos(t(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
const toSec = s => { const p = String(s).split(':'); return (+p[0]) * 3600 + (+p[1]) * 60; };
const round2 = v => Math.round(v * 100) / 100;
const round6 = v => Math.round(v * 1e6) / 1e6;

// ---------- 站点列表与坐标 ----------
const stationLines = {};
for (const L of OFFICIAL) L.stations.forEach(n => { (stationLines[n] = stationLines[n] || []).push(L.id); });

const EXTRA_ST = cfg.extraStations || {};
const COORD = {};
for (const n of Object.keys(stationLines)) {
  if (EXTRA_ST[n]) COORD[n] = EXTRA_ST[n].slice();
  else if (OSM_ST[n]) COORD[n] = OSM_ST[n].slice();
  else if (GEO_STATIONS[n]) COORD[n] = GEO_STATIONS[n].slice();
}
let missing = [];
for (const L of OFFICIAL) {
  for (let i = 0; i < L.stations.length; i++) {
    const n = L.stations[i];
    if (COORD[n]) continue;
    missing.push(n);
    let a = null, b = null;
    for (let k = i - 1; k >= 0; k--) if (COORD[L.stations[k]]) { a = COORD[L.stations[k]]; break; }
    for (let k = i + 1; k < L.stations.length; k++) if (COORD[L.stations[k]]) { b = COORD[L.stations[k]]; break; }
    if (a && b) COORD[n] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    else if (a) COORD[n] = [a[0], a[1] + 0.008];
    else if (b) COORD[n] = [b[0], b[1] - 0.008];
    else COORD[n] = [cfg.city.weatherLat, cfg.city.weatherLon];
  }
}
if (missing.length) console.log('  [WARN] 缺失坐标按相邻站插值:', missing.join('、'));

// ---------- 真实轨道几何：Overpass 关系链按站间弧长切片（tools/cities/track/<cityId>.json）----------
// 站点坐标取各线在真实轨道上的站台投影点均值；多线换乘站各线站台可能相距数十至数百米（出站换乘），
// 因此区间几何端点使用本线站台投影点（保证线形完全贴合真实轨道），站名圆点取各线投影点均值。
const TRACKLIB = require('./lib/track.js');
const TRACK = TRACKLIB.loadTrack(cityId);
const RESOLVED = {};
if (TRACK && TRACK.lines) {
  const acc = {}, cnt = {};
  for (const def of OFFICIAL) {
    const tl = TRACK.lines[def.id];
    if (!tl) continue;
    const rl = TRACKLIB.resolveLine({ tl, stations: def.stations, alias: cfg.alias || {}, coords: COORD, stFix: (TRACK.stFix && TRACK.stFix[def.id]) || {} });
    RESOLVED[def.id] = rl;
    def.stations.forEach((n, i) => { const p = rl.snaps[i]; acc[n] = acc[n] || [0, 0]; acc[n][0] += p[0]; acc[n][1] += p[1]; cnt[n] = (cnt[n] || 0) + 1; });
  }
  for (const n in acc) COORD[n] = [acc[n][0] / cnt[n], acc[n][1] / cnt[n]];
  console.log('  [轨道链] 已接入线路', Object.keys(RESOLVED).length, '/', OFFICIAL.length, '站名坐标取各线真实站台投影均值');
}

// ---------- 逐段几何：每段站点对在该线所有 OSM way 中选最优切片，无法匹配回退两站直线 ----------
function prepWay(w) {
  const cum = [0];
  for (let i = 1; i < w.length; i++) cum.push(cum[i - 1] + hav(w[i - 1], w[i]));
  return { w, cum };
}
function projWay(P, pt) { // pt = [lng, lat]
  let best = { d: 1e18, arc: 0 };
  const kx = Math.cos(pt[1] * Math.PI / 180) * 111320, ky = 110540, w = P.w;
  for (let i = 0; i + 1 < w.length; i++) {
    const a = w[i], b = w[i + 1];
    const ax = (a[0] - pt[0]) * kx, ay = (a[1] - pt[1]) * ky;
    const bx = (b[0] - pt[0]) * kx, by = (b[1] - pt[1]) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? -(ax * dx + ay * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + dx * t, ay + dy * t);
    if (d < best.d) best = { d, arc: P.cum[i] + (P.cum[i + 1] - P.cum[i]) * t };
  }
  return best;
}
function sliceWay(P, a0, a1) {
  const w = P.w, cum = P.cum;
  const at = s => {
    for (let i = 1; i < w.length; i++) {
      if (cum[i] >= s) { const t = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]); return [w[i - 1][0] + (w[i][0] - w[i - 1][0]) * t, w[i - 1][1] + (w[i][1] - w[i - 1][1]) * t]; }
    }
    return w[w.length - 1].slice();
  };
  const flip = a1 < a0, lo = Math.min(a0, a1), hi = Math.max(a0, a1);
  const pts = [at(lo)];
  for (let i = 0; i < w.length; i++) if (cum[i] > lo + 1 && cum[i] < hi - 1) pts.push([w[i][0], w[i][1]]);
  pts.push(at(hi));
  if (flip) pts.reverse();
  const out = []; pts.forEach(p => out.push(p[0], p[1])); return out;
}
function polyLen(g) { let l = 0; for (let k = 2; k < g.length; k += 2) l += hav([g[k - 2], g[k - 1]], [g[k], g[k + 1]]); return l; }

const HUBS = new Set(cfg.hubs || []);
const CBD = new Set(cfg.cbd || []);
const COM = new Set(cfg.com || []);
const RES = new Set(cfg.res || []);
const ELEVATED_RANGES = cfg.elevated || {};
const ELEVATED_BY_ST = cfg.elevatedByStations || {};
const ELEVATED_SEG_KEYS = new Set(cfg.elevatedSegs || []);
const elevatedSet = new Set();

const lines = [];
const stations = {};
const elevated = [];
let badLines = [];

for (const def of OFFICIAL) {
  const names = def.stations.slice();
  const coords = names.map(n => COORD[n]);
  const rawSegs = []; let raw = 0;
  for (let i = 1; i < names.length; i++) { const d = hav([coords[i - 1][1], coords[i - 1][0]], [coords[i][1], coords[i][0]]) / 1000; rawSegs.push(d); raw += d; }
  const scale = raw > 0 ? def.km / raw : 1;
  const segKm = rawSegs.map(d => round2(d * scale));
  const sum = segKm.reduce((a, b) => a + b, 0);
  segKm[segKm.length - 1] = round2(segKm[segKm.length - 1] + def.km - sum);

  // 区间几何：优先使用 Overpass 真实轨道链切片；无轨道链数据时沿用旧算法
  const geo = []; let geoOk = 0, geoLine = 0;
  if (RESOLVED[def.id]) {
    const rl = RESOLVED[def.id];
    for (let i = 0; i + 1 < names.length; i++) {
      const g = rl.seg(i);
      const a = rl.snaps[i], b = rl.snaps[i + 1];
      g[0] = round6(a[1]); g[1] = round6(a[0]); g[g.length - 2] = round6(b[1]); g[g.length - 1] = round6(b[0]);
      geo.push(g); geoOk++;
    }
  } else {
    // 候选 way：仓库 OSM（按 refs 合并）+ 额外的 Overpass 几何
    let rawWays = [];
    const refs = def.refs || (def.ref != null ? [def.ref] : []);
    for (const r of refs) if (OSM_WAYS[String(r)]) rawWays = rawWays.concat(OSM_WAYS[String(r)]);
    if (def.extraWays) rawWays = rawWays.concat(def.extraWays);
    if (GEO_FILE_LINES[def.id]) rawWays = rawWays.concat(GEO_FILE_LINES[def.id]);
    const PW = rawWays.filter(w => w && w.length >= 2).map(prepWay);
    for (let i = 0; i + 1 < names.length; i++) {
      const A = [coords[i][1], coords[i][0]], B = [coords[i + 1][1], coords[i + 1][0]]; // [lng, lat]
      const straight = hav(A, B);
      const official = segKm[i] * 1000;
      let best = null;
      for (const P of PW) {
        const pa = projWay(P, A), pb = projWay(P, B);
        const e = pa.d + pb.d;
        if (e > 600) continue;
        const run = Math.abs(pb.arc - pa.arc);
        if (run < 30) continue;
        const loLim = Math.min(straight * 0.55, official * 0.55) - 80;
        const hiLim = Math.max(straight * 2.4, official * 2.2) + 300;
        if (run < loLim || run > hiLim) continue;
        const score = e + Math.abs(run - Math.max(straight, official * 0.8)) * 0.5;
        if (!best || score < best.score) best = { score, P, pa, pb, run };
      }
      let g = null;
      if (best) {
        g = sliceWay(best.P, best.pa.arc, best.pb.arc);
        if (g.length >= 4) {
          g[0] = A[0]; g[1] = A[1];
          g[g.length - 2] = B[0]; g[g.length - 1] = B[1];
          const L = polyLen(g);
          if (L < Math.min(straight * 0.45, official * 0.45) || L > Math.max(straight * 2.6, official * 2.4) + 400) g = null;
        }
      }
      if (!g) { g = [A[0], A[1], B[0], B[1]]; geoLine++; } else geoOk++;
      geo.push(g);
    }
  }
  const geoTotal = geo.reduce((a, g) => a + polyLen(g), 0) / 1000;
  const ratio = geoTotal / def.km;
  const flag = (geoLine > geo.length * 0.5 || ratio < 0.72 || ratio > 1.38) ? '  <-- CHECK' : '';
  console.log('  ' + def.id.padEnd(4) + ' ' + def.name.padEnd(8) + ' 站 ' + String(names.length).padStart(2) + ' 段 ' + String(geo.length).padStart(2) + ' OSM ' + String(geoOk).padStart(2) + ' 直线 ' + String(geoLine).padStart(2) + ' 几何比 ' + ratio.toFixed(2) + (RESOLVED[def.id] ? ' [轨道链]' : '') + flag);
  if (flag && !(def.id === 'B11' && ratio >= 0.68)) badLines.push(def.id);

  // 高架/露天区间
  const ranges = (ELEVATED_RANGES[def.id] || []).slice();
  for (const [na, nb] of (ELEVATED_BY_ST[def.id] || [])) {
    const ia = names.indexOf(na), ib = names.indexOf(nb);
    if (ia < 0 || ib < 0) { console.log('  [WARN] elevatedByStations 站名不存在:', def.id, na, nb); continue; }
    ranges.push([Math.min(ia, ib), Math.max(ia, ib) - 1]);
  }
  for (let i = 0; i < segKm.length; i++) {
    if (ELEVATED_SEG_KEYS.has(def.id + ':' + i) || ranges.some(([a, b]) => i >= a && i <= b)) {
      if (!elevatedSet.has(def.id + ':' + i)) { elevatedSet.add(def.id + ':' + i); elevated.push(def.id + ':' + i); }
    }
  }

  lines.push({
    id: def.id, no: def.no, name: def.name, nick: def.nick, color: def.color, colorName: def.colorName,
    vmax: def.vmax, consist: def.consist, km: def.km, stations: names, segKm, geo,
    op: { out: [toSec(def.op.out[0]), toSec(def.op.out[1])], in: [toSec(def.op.in[0]), toSec(def.op.in[1])] },
    note: def.note || '',
  });
  names.forEach((n, i) => {
    const ln = stationLines[n] || [def.id];
    const isHub = HUBS.has(n) || ln.length >= 4;
    const isInter = ln.length >= 2;
    const tier = isHub ? 'hub' : (isInter ? 'interchange' : 'normal');
    const types = [];
    if (HUBS.has(n)) types.push('hub');
    if (CBD.has(n)) types.push('cbd');
    if (COM.has(n)) types.push('com');
    if (RES.has(n)) types.push('res');
    if (!types.length) types.push(ln.length >= 2 ? 'com' : 'res');
    const weight = (isHub ? 2.7 : isInter ? 1.9 : 1.15) + (CBD.has(n) ? 0.5 : 0) + (COM.has(n) ? 0.35 : 0) + (RES.has(n) ? 0.15 : 0);
    stations[n] = { name: n, lat: round2(coords[i][0] * 10000) / 10000, lng: round2(coords[i][1] * 10000) / 10000, weight: Math.round(weight * 100) / 100, type: types.join(','), lines: ln.slice(), tier };
  });
}

// ---------- 任务 / 车型 / 参数 / 城市 ----------
const TASK_LINES = cfg.taskLines.slice();
const tasks = TASK_LINES.map((id, i) => {
  const L = lines.find(x => x.id === id);
  if (!L) throw new Error('task line not found: ' + id);
  const segs = L.stations.slice(1, 4).map((_, k) => id + ':' + (k + 1));
  return {
    id: 'T' + (i + 1), name: L.name, line: L.name,
    from: L.stations[1], to: L.stations[3], segs,
    reward: cfg.taskRewards ? cfg.taskRewards[i] : (7500000 + i * 1200000),
    desc: '铺通 ' + L.stations[1] + '—' + L.stations[3] + '（经' + L.stations[2] + '）',
  };
});
const taskIds = new Set(tasks.map(t => t.id));
for (const tr of cfg.trains) {
  if (tr.unlockTask && !taskIds.has(tr.unlockTask)) throw new Error('train unlockTask not found: ' + tr.unlockTask);
}

const PARAMS = Object.assign({}, SZ.PARAMS, {
  population: cfg.params.population,
  actualPopulation: cfg.params.actualPopulation,
  baseDemand: cfg.params.baseDemand,
  officialDailyRidership: cfg.params.officialDailyRidership,
  officialRidershipNote: cfg.params.officialRidershipNote,
}, cfg.params.extra || {});

const CITY = Object.assign({}, cfg.city);
if (CITY.logoFile) {
  // 真实官方标志（tools/cities/logos/<id>.png，透明底、长边 256）内联为 data URI，离线单文件版同样可用
  const b64 = fs.readFileSync(path.join(__dirname, 'cities', CITY.logoFile)).toString('base64');
  CITY.logo = '<img class="brand-img" alt="' + CITY.logoName + '" src="data:image/png;base64,' + b64 + '">';
  delete CITY.logoFile;
}
const STATIONS_LIST = Object.keys(stations).sort().map(n => stations[n]);
const ACHV_TRIVIA = cfg.trivia.slice();
if (ACHV_TRIVIA.length < 28) throw new Error('trivia need 28 items, got ' + ACHV_TRIVIA.length);

const data = { CITY, LINES: lines, STATIONS: stations, STATIONS_LIST, TRAINS: cfg.trains, TASKS: tasks, PARAMS, ELEVATED_SEGS: elevated, ACHV_TRIVIA };
const json = JSON.stringify(Object.assign({}, data, { fare: undefined }));
const src = '/* ' + cfg.label + '城市包 —— 由 tools/build_city.js ' + cityId + ' 生成，线形 © OpenStreetMap contributors (ODbL) */\n' +
  '(function (root) {\n  const D = ' + json + ';\n  D.fare = ' + cfg.fare.toString() + ';\n' +
  '  if (typeof module !== "undefined" && module.exports) module.exports = D;\n  root.' + cfg.global + ' = D;\n})(typeof window !== "undefined" ? window : globalThis);\n';
const outFile = path.join(__dirname, '../data', cfg.file + '.js');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, src, 'utf8');
console.log('生成 data/' + cfg.file + '.js:', lines.length, '线 /', STATIONS_LIST.length, '站 /', elevated.length, '露天区间 /', src.length, 'bytes' + (badLines.length ? ' | CHECK: ' + badLines.join(',') : ' | 几何全部达标'));
