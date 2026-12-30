/* 真实轨道几何工具（Node 端，供 tools/build_*.js 生成数据使用）
 * 数据源：tools/cities/track/<cityId>.json —— OpenStreetMap Overpass route=subway 关系（ODbL 1.0）
 * 每条线路按相邻站点在真实轨道链上的弧长切片，替代“逐段在全部 way 中挑切片”的旧算法，
 * 彻底消除线路脱离真实走向（错位、直线回退、跨站跳跃）的问题。
 */
const fs = require('fs');
const path = require('path');
const TRACK_DIR = path.join(__dirname, '..', 'cities', 'track');

function hav(aLat, aLng, bLat, bLng) {
  const R = 6371000, t = Math.PI / 180;
  const dLat = (bLat - aLat) * t, dLng = (bLng - aLng) * t;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * t) * Math.cos(bLat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function chainArc(chain) {
  const cum = [0];
  for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + hav(chain[i - 1][0], chain[i - 1][1], chain[i][0], chain[i][1]));
  return cum;
}
function polyLen(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += hav(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  return l;
}
/* 点到轨道链投影；lo/hi 为可选弧长窗口（超出窗口时取窗口端点并计真实距离） */
function projectOnChain(chain, cum, lat, lng, lo, hi) {
  const total = cum[cum.length - 1];
  if (lo == null) lo = 0; if (hi == null) hi = total;
  lo = Math.max(0, lo); hi = Math.min(total, hi);
  if (hi < lo) { const t = lo; lo = hi; hi = t; }
  let best = { d: 1e18, arc: lo, pt: null };
  const kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 110540;
  const dist = (pLat, pLng) => Math.hypot((pLng - lng) * kx, (pLat - lat) * ky);
  for (let i = 0; i + 1 < chain.length; i++) {
    const a = chain[i], b = chain[i + 1];
    if (cum[i + 1] < lo || cum[i] > hi) continue;
    const ax = (a[1] - lng) * kx, ay = (a[0] - lat) * ky, bx = (b[1] - lng) * kx, by = (b[0] - lat) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? -(ax * dx + ay * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    let arc = cum[i] + (cum[i + 1] - cum[i]) * t;
    if (arc < lo) { arc = lo; t = Math.max(0, Math.min(1, (lo - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i]))); }
    else if (arc > hi) { arc = hi; t = Math.max(0, Math.min(1, (hi - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i]))); }
    const pLat = a[0] + (b[0] - a[0]) * t, pLng = a[1] + (b[1] - a[1]) * t;
    const d = dist(pLat, pLng);
    if (d < best.d) best = { d, arc, pt: [pLat, pLng] };
  }
  return best;
}
function atArc(chain, cum, s) {
  if (s <= 0) return chain[0].slice();
  const total = cum[cum.length - 1];
  if (s >= total) return chain[chain.length - 1].slice();
  let i = 1; while (i < chain.length && cum[i] < s) i++;
  const t = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
  return [chain[i - 1][0] + (chain[i][0] - chain[i - 1][0]) * t, chain[i - 1][1] + (chain[i][1] - chain[i - 1][1]) * t];
}
function sliceChain(chain, cum, a0, a1) {
  const flip = a1 < a0, lo = Math.min(a0, a1), hi = Math.max(a0, a1);
  const pts = [atArc(chain, cum, lo)];
  for (let i = 0; i < chain.length; i++) if (cum[i] > lo + 0.5 && cum[i] < hi - 0.5) pts.push([chain[i][0], chain[i][1]]);
  pts.push(atArc(chain, cum, hi));
  if (flip) pts.reverse();
  return pts;
}
function flatOf(pts) { const out = []; for (const p of pts) out.push(p[1], p[0]); return out; } // [[lat,lng]] -> [lng,lat,lng,lat,...]
function rotateChain(chain, cum, cut) {
  const total = cum[cum.length - 1];
  if (!(cut > 1) || cut >= total - 1) return { chain: chain.map(p => [p[0], p[1]]), cum: cum.slice(), total };
  const nc = [atArc(chain, cum, cut)];
  for (let i = 0; i < chain.length; i++) if (cum[i] > cut + 0.5 && cum[i] < total - 0.5) nc.push([chain[i][0], chain[i][1]]);
  nc.push(atArc(chain, cum, total - 0.01));
  for (let i = 0; i < chain.length; i++) if (cum[i] > 0.5 && cum[i] < cut - 0.5) nc.push([chain[i][0], chain[i][1]]);
  nc.push(atArc(chain, cum, cut));
  const c2 = chainArc(nc);
  return { chain: nc, cum: c2, total: c2[c2.length - 1] };
}
function baseName(s) {
  return String(s == null ? '' : s).trim()
    .replace(/\s+/g, '')
    .replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '')
    .replace(/[·・]/g, '');
}
function keysOf(s, alias) {
  const out = new Set(), b = baseName(s);
  const add = k => { if (!k) return; out.add(k); if (/站$/.test(k) && k.length > 2) out.add(k.slice(0, -1)); };
  add(b);
  if (alias) {
    if (alias[b]) add(alias[b]);
    const stripped = b.replace(/站$/, '');
    if (alias[stripped]) add(alias[stripped]);
    if (/站$/.test(b) && alias[b.replace(/站$/, '') + '站']) add(alias[b.replace(/站$/, '') + '站']);
  }
  return out;
}
function intersects(a, b) { for (const x of a) if (b.has(x)) return true; return false; }
function loadTrack(cityId) {
  const f = path.join(TRACK_DIR, cityId + '.json');
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/* 解析单条线路：返回真实轨道帧下的站点弧长、吸附点与区间切片函数 */
function resolveLine(o) {
  const { tl, stations, alias, coords, stFix, minGap = 120 } = o;
  const stKeys = stations.map(n => keysOf(n, alias));
  const fix = stFix || {};
  const coordOf = n => fix[n] || (coords && coords[n]) || null;
  const orig = tl.chain.map(p => [p[0], p[1]]);
  const origCum = chainArc(orig);
  const origTotal = origCum[origCum.length - 1];
  const closed = orig.length > 6 && hav(orig[0][0], orig[0][1], orig[orig.length - 1][0], orig[orig.length - 1][1]) < 160 && origTotal > 4000;

  const stopArcsOf = (chain, cum) => (tl.stops || []).map(s => { const p = projectOnChain(chain, cum, s[1], s[2]); return { keys: keysOf(s[0], alias), arc: p.arc, d: p.d }; });
  function greedy(chain, cum, total, anchorCut) {
    const st = stopArcsOf(chain, cum);
    const cand = stKeys.map(ks => {
      const arr = st.filter(p => intersects(ks, p.keys)).map(p => p.arc).sort((a, b) => a - b), out = [];
      for (const a of arr) if (!out.length || a - out[out.length - 1] > 15) out.push(a);
      return out;
    });
    const arcs = new Array(stations.length).fill(null);
    let lastArc = -1e9, lastIdx = -1, cnt = 0;
    for (let i = 0; i < stations.length; i++) {
      const gapNeed = lastIdx < 0 ? 0 : minGap * (i - lastIdx);
      const c = cand[i].find(a => a > lastArc + gapNeed);
      if (c != null) { arcs[i] = c; lastArc = c; lastIdx = i; cnt++; }
    }
    return { arcs, cnt, st };
  }

  let best = null;
  for (const rev of [false, true]) {
    let chain = (rev ? orig.slice().reverse() : orig).map(p => [p[0], p[1]]);
    let cum = chainArc(chain), total = cum[cum.length - 1];
    if (closed) {
      // 环形线路：以我们站序的首站为起点旋转轨道链，保证站序沿链单调递增
      const st0 = stopArcsOf(chain, cum);
      const cuts = st0.filter(p => intersects(stKeys[0], p.keys)).map(p => p.arc).sort((a, b) => a - b);
      if (!cuts.length) cuts.push(0);
      for (const cut of cuts) {
        const rot = rotateChain(chain, cum, cut);
        const r = greedy(rot.chain, rot.cum, rot.total, cut);
        if (!best || r.cnt > best.cnt) best = { cnt: r.cnt, arcs: r.arcs, chain: rot.chain, cum: rot.cum, total: rot.total, rev, cut };
      }
    } else {
      const r = greedy(chain, cum, total, 0);
      if (!best || r.cnt > best.cnt) best = { cnt: r.cnt, arcs: r.arcs, chain, cum, total, rev, cut: 0 };
    }
  }

  const { chain, cum, total } = best;
  const arcs = best.arcs, proj = {};
  // 未匹配站：优先用补充/现有坐标投影到相邻匹配站窗口内，否则在窗口内按间距插值
  let i = 0;
  while (i < stations.length) {
    if (arcs[i] != null) { i++; continue; }
    let e = i; while (e + 1 < stations.length && arcs[e + 1] == null) e++;
    const m = e - i + 1, prevArc = i > 0 ? arcs[i - 1] : null, nextArc = e + 1 < stations.length ? arcs[e + 1] : null;
    const placed = new Array(m).fill(null);
    for (let j = 0; j < m; j++) {
      const n = stations[i + j], pt = coordOf(n);
      if (!pt) continue;
      const lo = prevArc != null ? prevArc + minGap * (j + 1) : 0;
      const hi = nextArc != null ? nextArc - minGap * (m - j) : total;
      if (hi - lo < minGap * 0.4) continue;
      const p = projectOnChain(chain, cum, pt[0], pt[1], lo, hi);
      if (p.d <= 450) { placed[j] = p.arc; proj[n] = { d: Math.round(p.d), arc: Math.round(p.arc) }; }
    }
    // 插值补齐
    for (let j = 0; j < m; j++) {
      if (placed[j] != null) continue;
      let j0 = j - 1; while (j0 >= 0 && placed[j0] == null) j0--;
      let j1 = j + 1; while (j1 < m && placed[j1] == null) j1++;
      const a0 = j0 >= 0 ? placed[j0] : (prevArc != null ? prevArc : (nextArc != null ? nextArc - minGap * (m + 1) : 0));
      const i0 = j0 >= 0 ? j0 : -1;
      const a1 = j1 < m ? placed[j1] : (nextArc != null ? nextArc : a0 + minGap * (m + 1));
      const i1 = j1 < m ? j1 : m;
      placed[j] = a0 + (a1 - a0) * (j - i0) / (i1 - i0);
    }
    for (let j = 0; j < m; j++) arcs[i + j] = placed[j];
    i = e + 1;
  }
  // 单调与最小间距兜底
  for (let k = 1; k < stations.length; k++) if (arcs[k] < arcs[k - 1] + minGap) arcs[k] = arcs[k - 1] + minGap;
  const snaps = arcs.map(a => atArc(chain, cum, a));
  return {
    chain, cum, total, arcs, snaps, matched: best.cnt, rev: best.rev, closed,
    totalOrig: origTotal, chainLen: total,
    proj, resolvedByProj: Object.keys(proj),
    // 区间切片：返回平铺 [lng,lat,...]
    seg(i) { return flatOf(sliceChain(this.chain, this.cum, this.arcs[i], this.arcs[i + 1])); },
  };
}

module.exports = { TRACK_DIR, hav, chainArc, polyLen, projectOnChain, atArc, sliceChain, flatOf, rotateChain, baseName, keysOf, intersects, loadTrack, resolveLine };
