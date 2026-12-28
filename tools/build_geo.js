/* 生成真实线路线形：从 OSM 地铁 relation 的 ways 拼出连续轨道折线，把每条线按站序切成区间形状点。
 * 站点位置：优先用 relation 里按顺序排列的 stop 节点投影到轨道上；停靠节点不全的线（2/8 号线）按官方站间距插值定位。
 * 输入：Overpass 抓取的 relation JSON（out geom），默认放在 系统临时目录/ovgeo；
 * 输出：tools/geo_shapes.json { stations:{name:[lat,lng]}, lines:{L1:{segs:[[lng,lat,...]...]}} }
 * 用法：node tools/build_geo.js <ovgeo目录>
 */
const fs = require('fs');
const path = require('path');
const DATA = require('../data.js');
const SRC = process.argv[2] || path.join(require('os').tmpdir(), 'ovgeo');
const RELOF = { L1: 'L1', L2: 'L2', L3: 'L3', L4: 'L4', L5: 'L5', L6: 'L6', L6B: 'L6B', L7: 'L7', L8: 'L2', L9: 'L9', L10: 'L10', L11: 'L11', L12: 'L12', L13: 'L13', L14: 'L14', L16: 'L16', L20: 'L20' };

function hav(a, b) {
  const R = 6371000, t = d => d * Math.PI / 180;
  const dLat = t(b[0] - a[0]), dLng = t(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const near = (a, b, tol) => hav(a, b) <= (tol || 8);

function chainRelation(fname) {
  const o = JSON.parse(fs.readFileSync(path.join(SRC, fname + '.json'), 'utf8'));
  const rel = o.elements.find(e => e.type === 'relation' && e.members);
  if (!rel) throw new Error('no relation in ' + fname);
  // 只取轨道 way（role 为空或 route），排除 platform 等站台 way
  const ways = rel.members.filter(m => m.type === 'way' && m.geometry && m.geometry.length && (!m.role || m.role === '' || m.role === 'route')).map(m => m.geometry.map(p => [p.lon, p.lat]));
  const stops = rel.members.filter(m => m.type === 'node' && (m.role || '').indexOf('stop') === 0 && isFinite(m.lat)).map(m => [m.lat, m.lon]);
  if (!ways.length) throw new Error('no ways in ' + fname);
  let chain = ways[0].slice(); const rest = ways.slice(1).slice();
  let gaps = 0;
  while (rest.length) {
    let hit = -1, mode = '', bestD = 1e9;
    const t = chain[chain.length - 1], h = chain[0];
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i], a = w[0], b = w[w.length - 1];
      const dta = hav([t[1], t[0]], [a[1], a[0]]), dtb = hav([t[1], t[0]], [b[1], b[0]]);
      if (dta < bestD && dta <= 30) { bestD = dta; hit = i; mode = 'ta'; }
      if (dtb < bestD && dtb <= 30) { bestD = dtb; hit = i; mode = 'tb'; }
    }
    if (hit < 0) {
      for (let i = 0; i < rest.length; i++) {
        const w = rest[i], a = w[0], b = w[w.length - 1];
        const dhb = hav([h[1], h[0]], [b[1], b[0]]), dha = hav([h[1], h[0]], [a[1], a[0]]);
        if (dhb < bestD && dhb <= 30) { bestD = dhb; hit = i; mode = 'hb'; }
        if (dha < bestD && dha <= 30) { bestD = dha; hit = i; mode = 'ha'; }
      }
    }
    if (hit < 0) { gaps++; rest.shift(); continue; }
    const w = rest.splice(hit, 1)[0];
    if (mode === 'ta') chain = chain.concat(w.slice(1));
    else if (mode === 'tb') chain = chain.concat(w.slice(0, -1).reverse());
    else if (mode === 'hb') chain = w.slice(0, -1).concat(chain);
    else chain = w.slice(1).reverse().concat(chain);
  }
  return { chain, stops, ways: ways.length, members: rel.members.length, gaps };
}

// 点到折线的最近投影（可限定只搜索弧长 >= minArc 的部分）；返回 {arc, lat, lng, dist}
function projectChain(chain, cum, pt, minArc) {
  let best = { dist: 1e18, arc: 0, lat: 0, lng: 0 };
  const lat0 = pt[0] * Math.PI / 180, kx = Math.cos(lat0) * 111320, ky = 110540;
  const i0 = minArc > 0 ? Math.max(0, findSeg(cum, minArc) - 1) : 0;
  for (let i = i0; i + 1 < chain.length; i++) {
    const a = chain[i], b = chain[i + 1];
    const ax = (a[0] - pt[1]) * kx, ay = (a[1] - pt[0]) * ky;
    const bx = (b[0] - pt[1]) * kx, by = (b[1] - pt[0]) * ky;
    const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? -(ax * dx + ay * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    let arc = cum[i] + (cum[i + 1] - cum[i]) * t;
    if (minArc > 0 && arc < minArc - 0.5) { t = Math.min(1, (minArc - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i])); arc = Math.max(minArc, cum[i] + (cum[i + 1] - cum[i]) * t); }
    const lng = a[0] + (b[0] - a[0]) * t, lat = a[1] + (b[1] - a[1]) * t;
    const d = Math.hypot((lng - pt[1]) * kx, (lat - pt[0]) * ky);
    if (d < best.dist) best = { dist: d, arc, lat, lng };
  }
  return best;
}
function findSeg(cum, arc) { let lo = 0, hi = cum.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= arc) lo = m; else hi = m; } return lo; }
function pointAtArc(chain, cum, arc) {
  arc = Math.max(0, Math.min(cum[cum.length - 1], arc)); const i = findSeg(cum, arc);
  const t = (arc - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i]);
  const a = chain[i], b = chain[i + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function rdp(points, eps) {
  if (points.length < 3) return points.slice();
  const keep = new Array(points.length).fill(false); keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  const lat0 = points[0][1] * Math.PI / 180, kx = Math.cos(lat0) * 111320, ky = 110540;
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const a = points[i0], b = points[i1];
    const bx = (b[0] - a[0]) * kx, by = (b[1] - a[1]) * ky; const L2 = bx * bx + by * by; let md = -1, mi = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const px = (points[i][0] - a[0]) * kx, py = (points[i][1] - a[1]) * ky;
      let t = L2 > 0 ? (px * bx + py * by) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - bx * t, py - by * t);
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = true; stack.push([i0, mi], [mi, i1]); }
  }
  return points.filter((_, i) => keep[i]);
}
const round5 = v => Math.round(v * 1e5) / 1e5;

const out = { stations: {}, lines: {}, meta: {} };
const snapAcc = {}; const REPORT = [];
const LINES = {}; DATA.LINES.forEach(l => { LINES[l.id] = l; });

// OSM 车站节点（按站名，用于把游戏站名对齐到真实轨道位置）
const NAME_IDX = {};
try {
  const sop = JSON.parse(fs.readFileSync(path.join(SRC, 'stations.json'), 'utf8'));
  for (const e of sop.elements || []) {
    const nm = (e.tags && e.tags.name) || '';
    if (!nm) continue;
    const base = nm.replace(/站$/, '').replace(/地铁站$/, '').trim();
    // 名称片段：去掉英文/括号备注，如 "岗厦北 GANGXIA North" / "岗厦北站"
    const zh = base.split(/[\s(（]/)[0].replace(/站$/, '');
    const push = k => { if (k) (NAME_IDX[k] = NAME_IDX[k] || []).push([e.lat, e.lon]); };
    push(nm); push(base); push(zh);
  }
} catch (e) { console.warn('no stations.json, fallback to stop alignment:', e.message); }

for (const def of DATA.LINES) {
  const fname = RELOF[def.id]; if (!fname) continue;
  const names = def.stations.slice(); const N = names.length;
  const C = [0]; for (let i = 1; i < N; i++) C.push(C[i - 1] + (def.segKm[i - 1] || 1.2));
  const cr = chainRelation(fname);
  let chain = cr.chain; const stops = cr.stops.slice();
  if (stops.length >= 2) {
    const dS = Math.min(hav([chain[0][1], chain[0][0]], stops[0]), hav([chain[chain.length - 1][1], chain[chain.length - 1][0]], stops[0]));
    const chainStartNear = hav([chain[0][1], chain[0][0]], stops[0]) <= hav([chain[chain.length - 1][1], chain[chain.length - 1][0]], stops[0]);
    if (!chainStartNear) chain = chain.slice().reverse();
  }
  const cum = [0]; for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + hav([chain[i - 1][1], chain[i - 1][0]], [chain[i][1], chain[i][0]]));
  const total = cum[cum.length - 1];
  const Cm = C.map(v => v * 1000); // 官方累计里程（米）
  const kScale = Cm[N - 1] / total; // 轨道链长度 → 官方累计里程 比例

  // 1) stop 节点投影 → 弧长候选（按顺序、单调）
  const stopArcs = []; let minArc = 0; let maxStopDist = 0;
  for (const sp of stops) {
    const pj = projectChain(chain, cum, sp, minArc);
    stopArcs.push(pj); minArc = Math.max(minArc, pj.arc - 30); maxStopDist = Math.max(maxStopDist, pj.dist);
  }
  // 2) 把站名对齐到轨道弧长：优先用 OSM 同名车站节点，缺失的站按相邻已定位站+官方间距插值
  let stationArc = new Array(N).fill(null); let stationPt = new Array(N).fill(null); let mapped = 0; let nameMiss = [];
  {
    let minArc = 0;
    for (let i = 0; i < N; i++) {
      const nm = names[i] === '莲塘' ? '莲塘' : names[i];
      const cands = (NAME_IDX[nm] || []).filter(p => { const d = hav(p, [chain[Math.floor(chain.length / 2)][1], chain[Math.floor(chain.length / 2)][0]]); return d < 50000; });
      let best = null;
      for (const p of cands) { const pj = projectChain(chain, cum, p, Math.max(0, minArc - 60)); if (pj.dist < 700 && (!best || pj.dist < best.dist)) best = pj; }
      if (best) { stationArc[i] = best.arc; stationPt[i] = [best.lng, best.lat]; mapped++; minArc = Math.max(minArc, best.arc - 5); }
      else nameMiss.push(nm);
    }
    for (let k = 0; k < N; k++) {
      if (stationArc[k] != null) continue;
      let l = k - 1; while (l >= 0 && stationArc[l] == null) l--;
      let r = k + 1; while (r < N && stationArc[r] == null) r++;
      let arc;
      if (l >= 0 && r < N) { const f = (Cm[k] - Cm[l]) / Math.max(1e-6, Cm[r] - Cm[l]); arc = stationArc[l] + (stationArc[r] - stationArc[l]) * f; }
      else if (l >= 0) arc = stationArc[l] + (Cm[k] - Cm[l]) * kScale;
      else if (r < N) arc = stationArc[r] - (Cm[r] - Cm[k]) * kScale;
      else arc = (Cm[k] / Cm[N - 1]) * total;
      stationArc[k] = Math.max(0, Math.min(total, arc));
      stationPt[k] = pointAtArc(chain, cum, stationArc[k]);
    }
  }
  // 强制弧长单调
  for (let i = 1; i < N; i++) { if (stationArc[i] < stationArc[i - 1] + 5) { stationArc[i] = stationArc[i - 1] + 5; stationPt[i] = pointAtArc(chain, cum, stationArc[i]); } }
  // 站点坐标累计
  for (let i = 0; i < N; i++) (snapAcc[names[i]] = snapAcc[names[i]] || []).push([stationPt[i][1], stationPt[i][0]]);

  // 3) 切段
  const segs = [];
  for (let si = 0; si + 1 < N; si++) {
    const A = stationPt[si], B = stationPt[si + 1]; const a0 = stationArc[si], b0 = stationArc[si + 1];
    const pts = [A.slice()];
    for (let k = 1; k < chain.length - 1; k++) { const c = cum[k]; if (c > a0 + 1 && c < b0 - 1) pts.push([chain[k][0], chain[k][1]]); }
    pts.push(B.slice());
    const simp = rdp(pts, 6);
    const clean = [[round5(simp[0][0]), round5(simp[0][1])]];
    for (let k = 1; k < simp.length; k++) { const q = [round5(simp[k][0]), round5(simp[k][1])]; const l = clean[clean.length - 1]; if (q[0] !== l[0] || q[1] !== l[1]) clean.push(q); }
    if (clean.length < 2) clean.push([round5(B[0]), round5(B[1])]);
    const flat = []; clean.forEach(p => flat.push(p[0], p[1]));
    segs.push(flat);
  }
  out.lines[def.id] = { segs };
  if (process.env.DBG && process.env.DBG.split(',').indexOf(def.id) >= 0) { console.log('=== ' + def.id + ' totalChainKm', (total/1000).toFixed(1), 'kScale', kScale.toFixed(4)); for (let i = 0; i < N; i++) console.log('  ', names[i], 'arcKm', (stationArc[i]/1000).toFixed(2), 'C', (Cm[i]/1000).toFixed(2), 'diff', ((stationArc[i]*kScale - Cm[i])/1000).toFixed(2)); }
  // 偏差诊断：吸附弧长换算成公里 vs 官方累计里程
  const devi = []; for (let i = 0; i < N; i++) { const dv = stationArc[i] * kScale - Cm[i]; if (Math.abs(dv) > 350) devi.push(names[i] + (dv > 0 ? '+' : '') + Math.round(dv) + 'm'); }
  REPORT.push({ id: def.id, N, segs: segs.length, stops: stops.length, mapped, gaps: cr.gaps, trackKm: +(total / 1000).toFixed(1), gameKm: +C[N - 1].toFixed(1), stopDist: Math.round(maxStopDist), pts: segs.reduce((a, x) => a + x.length / 2, 0), nameMiss, devi });
}
for (const nm in snapAcc) {
  const arr = snapAcc[nm]; let lat = 0, lng = 0; arr.forEach(p => { lat += p[0]; lng += p[1]; }); out.stations[nm] = [round5(lat / arr.length), round5(lng / arr.length)];
}
for (const s of DATA.STATIONS_LIST) if (!out.stations[s.name]) out.stations[s.name] = [s.lat, s.lng];
out.meta = { source: 'OpenStreetMap contributors (ODbL), Shenzhen Metro subway relations (Overpass API out geom)', builtAt: new Date().toISOString().slice(0, 10), report: REPORT };
fs.writeFileSync(path.join(__dirname, 'geo_shapes.json'), JSON.stringify(out));
console.log('geo_shapes.json', (fs.statSync(path.join(__dirname, 'geo_shapes.json')).size / 1024).toFixed(1) + ' KB');
for (const r of REPORT) console.log([r.id.padEnd(4), 'mapped', r.mapped + '/' + r.N, 'gaps', r.gaps, 'track', r.trackKm + 'km', 'dev>350m:', r.devi.length ? r.devi.join(' ') : 'none', r.nameMiss.length ? 'miss:[' + r.nameMiss.join(',') + ']' : ''].join(' | '));
