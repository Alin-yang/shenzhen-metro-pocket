/* 生成 data/chengdu.js：官方站序 + OSM 站点坐标/轨道几何 + 真实票价与运营参数
 * 用法：node tools/build_chengdu.js <osmDataFile>
 * OSM 源：https://github.com/liteng16/metro-cities-map-poi (data/chengdu.js, ODbL 1.0)
 * 输出与深圳 data.js 严格同构，供 sim.js 的 createForCity() 注入
 */
const fs = require('fs');
const path = require('path');
const OFFICIAL = require('./chengdu_official.js');
const SZ = require('../data.js');
const OSM_FILE = process.argv[2] || path.join(require('os').tmpdir(), 'pwtest/metro-cities-map-poi/data/chengdu.js');
if (!fs.existsSync(OSM_FILE)) throw new Error('OSM data not found: ' + OSM_FILE + '\nPass path to metro-cities-map-poi/data/chengdu.js');
const vm = require('vm');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(OSM_FILE, 'utf8'), ctx);
const OSM = ctx.window.METRO_CITY_DETAILS.chengdu;

const hav = (a, b) => {
  const R = 6371000, t = d => d * Math.PI / 180;
  const dLat = t(b[1] - a[1]), dLng = t(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(t(a[1])) * Math.cos(t(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
const toSec = s => { const p = String(s).split(':'); return (+p[0]) * 3600 + (+p[1]) * 60; };
const round2 = v => Math.round(v * 100) / 100;
const round6 = v => Math.round(v * 1e6) / 1e6;

// OSM 站点坐标索引（WGS84，与深圳 data.js 坐标系一致）
const OSM_ST = {};
for (const f of OSM.stations.features) {
  const n = f.properties.name;
  const c = f.geometry.coordinates;
  if (!OSM_ST[n]) OSM_ST[n] = [c[1], c[0]];
}
// 同名站歧义处理：带括号注记的 OSM 名称归一到官方站名
const ALIAS = {
  '双流机场2航站楼东(出闸换乘)': '双流机场2航站楼东',
  '天府站(仅换乘)': '天府站',
  '成都西': '成都西站',
  '中医大·省医院': '中医大省医院',
  '九眼桥站': '九眼桥',
  '省体育馆': '省体育馆',
};
// OSM 未收录的站：采用维基百科条目坐标（WGS-84），避免用相邻站线性插值导致线路越界
const EXTRA_ST = {
  '明蜀王陵': [30.648347, 104.196428],
  '西河': [30.647461, 104.220498],
  '白仁店': [30.74343056, 104.09053889],
  '资阳临空': [30.17549, 104.58284],
  '幸福大道': [30.12966, 104.61932],
  '苌弘广场': [30.11188, 104.64822],
  '宝台': [30.11669, 104.67135],
  '资阳北': [30.12857778, 104.68080556],
};
// 应用 OSM 站名别名与维基补录坐标
for (const k in ALIAS) { const to = ALIAS[k]; if (OSM_ST[k] && !OSM_ST[to]) OSM_ST[to] = OSM_ST[k].slice(); }
for (const k in EXTRA_ST) { if (!OSM_ST[k]) OSM_ST[k] = EXTRA_ST[k].slice(); }

// 站点功能标定：真实城区职住与枢纽分布
const HUBS = new Set(['天府广场', '春熙路', '火车北站', '火车南站', '成都东客站', '成都西站', '犀浦', '太平园', '金融城', '孵化园', '西博城', '天府站', '福田', '双流机场1航站楼', '双流机场2航站楼', '双流机场2航站楼东', '天府机场1号2号航站楼', '天府机场北', '韦家碾', '中医大省医院', '春熙路', '火车南站', '省体育馆', '骡马市', '高升桥', '倪家桥', '桐梓林', '金石路', '东大路', '建设北路', '二仙桥', '人民北路', '春熙路']);
const CBD = new Set(['金融城', '孵化园', '锦城广场', '锦城广场东', '金融城东', '金融城北', '交子大道', '天府三街', '天府五街', '天府商务区', '益州大道', '天府公园', '兴隆湖', '骡马市', '天府广场', '锦江宾馆', '春熙路']);
const COM = new Set(['春熙路', '太古里', '宽窄巷子', '文殊院', '人民公园', '武侯祠', '杜甫草堂', '东郊记忆', '九眼桥', '骡马市', '天府广场', '锦里', '金沙博物馆', '三圣花乡', '幸福梅林', '望丛祠', '浣花里', '青羊宫', '建设路', '万象城', '东湖公园', '南湖立交', '怡心湖', '麓湖', '海昌路']);
const RES = new Set(['韦家碾', '升仙湖', '华桂路', '大丰', '柏水场', '廖家湾', '回龙', '龙港', '莲花', '文星', '西河', '十陵', '龙泉驿', '龙平路', '书房', '新平', '五津', '花桥', '黄水', '科学城', '兴隆湖', '兰家沟', '望丛祠', '郫筒', '和平街', '檬梓', '尚锦路', '红高路', '石佛', '慈义', '兴城大道', '三河场', '植物园', '军区总医院', '三圣寺', '赖家店', '石羊', '簇桥', '培风']);

const stationLines = {};
const stationOrder = {};
for (const L of OFFICIAL) {
  L.stations.forEach((n, i) => {
    (stationLines[n] = stationLines[n] || []).push(L.id);
    if (stationOrder[n] == null) stationOrder[n] = i;
  });
}

// 为每站解析 WGS84 坐标；缺失站按同线相邻站插值
const COORD = {};
for (const n of Object.keys(stationLines)) {
  if (OSM_ST[n]) COORD[n] = OSM_ST[n].slice();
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
    else COORD[n] = [30.657, 104.066];
  }
}
if (missing.length) console.log('  OSM 缺失站按相邻插值补齐:', missing.join('、'));

// ---------- 真实轨道几何：Overpass 关系链按站间弧长切片（tools/cities/track/cd.json）----------
// 区间几何 = 相邻两站在真实轨道链上的弧长区间；站名坐标 = 各线站台投影点均值
const TRACKLIB = require('./lib/track.js');
const TRACK = TRACKLIB.loadTrack('cd');
const RESOLVED = {};
if (TRACK && TRACK.lines) {
  const acc = {}, cnt = {};
  for (const def of OFFICIAL) {
    const tl = TRACK.lines[def.id];
    if (!tl) continue;
    const rl = TRACKLIB.resolveLine({ tl, stations: def.stations, alias: ALIAS, coords: COORD, stFix: (TRACK.stFix && TRACK.stFix[def.id]) || {} });
    RESOLVED[def.id] = rl;
    def.stations.forEach((n, i) => { const p = rl.snaps[i]; acc[n] = acc[n] || [0, 0]; acc[n][0] += p[0]; acc[n][1] += p[1]; cnt[n] = (cnt[n] || 0) + 1; });
  }
  for (const n in acc) COORD[n] = [acc[n][0] / cnt[n], acc[n][1] / cnt[n]];
  console.log('  [轨道链] 已接入线路', Object.keys(RESOLVED).length, '/', OFFICIAL.length);
}

function buildChain(ways) {
  let arr = ways.map(w => w.slice()).filter(w => w.length >= 2);
  arr = arr.filter(w => !(hav(w[0], w[w.length - 1]) < 15 && w.length < 25));
  arr.sort((a, b) => b.length - a.length);
  if (!arr.length) return { chain: [], gaps: 0 };
  let chain = arr.shift().slice(), rest = arr.slice(), gaps = 0;
  while (rest.length) {
    let hit = -1, mode = '', best = 1e9;
    const t = chain[chain.length - 1], h = chain[0];
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i], a = w[0], b = w[w.length - 1];
      const d1 = hav(t, a), d2 = hav(t, b);
      if (d1 < best && d1 <= 200) { best = d1; hit = i; mode = 'ta'; }
      if (d2 < best && d2 <= 200) { best = d2; hit = i; mode = 'tb'; }
    }
    if (hit < 0) for (let i = 0; i < rest.length; i++) {
      const w = rest[i], a = w[0], b = w[w.length - 1];
      const d1 = hav(h, b), d2 = hav(h, a);
      if (d1 < best && d1 <= 200) { best = d1; hit = i; mode = 'hb'; }
      if (d2 < best && d2 <= 200) { best = d2; hit = i; mode = 'ha'; }
    }
    if (hit < 0) { gaps++; rest.shift(); continue; }
    const w = rest.splice(hit, 1)[0];
    if (mode === 'ta') chain = chain.concat(w.slice(1));
    else if (mode === 'tb') chain = chain.concat(w.slice(0, -1).reverse());
    else if (mode === 'hb') chain = w.slice(0, -1).concat(chain);
    else chain = w.slice(1).reverse().concat(chain);
  }
  return { chain, gaps };
}

function cumArc(chain) {
  const cum = [0];
  for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + hav(chain[i - 1], chain[i]));
  return cum;
}
function project(chain, cum, pt, minArc) {
  let best = { dist: 1e18, arc: 0 };
  const lat0 = pt[0] * Math.PI / 180, kx = Math.cos(lat0) * 111320, ky = 110540;
  for (let i = 0; i + 1 < chain.length; i++) {
    if (minArc != null && cum[i + 1] < minArc - 500) continue;
    const a = chain[i], b = chain[i + 1];
    const ax = (a[0] - pt[1]) * kx, ay = (a[1] - pt[0]) * ky;
    const bx = (b[0] - pt[1]) * kx, by = (b[1] - pt[0]) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? -(ax * dx + ay * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    let arc = cum[i] + (cum[i + 1] - cum[i]) * t;
    if (minArc != null && arc < minArc) { t = Math.min(1, (minArc - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i])); arc = Math.max(minArc, cum[i] + (cum[i + 1] - cum[i]) * t); }
    const px = ax + dx * t, py = ay + dy * t;
    const d = Math.hypot(px, py);
    if (d < best.dist) best = { dist: d, arc };
  }
  return best;
}
function flatSlice(chain, cum, a0, a1) {
  const out = [];
  for (let i = 0; i < chain.length; i++) {
    if (cum[i] >= a0 - 1 && cum[i] <= a1 + 1) out.push(chain[i][0], chain[i][1]);
  }
  if (!out.length) return [];
  if (out.length < 4) {
    // 端点不足时用最近点补齐
    const p0 = atArc(chain, cum, a0), p1 = atArc(chain, cum, a1);
    return [p0[0], p0[1], p1[0], p1[1]];
  }
  return out;
}
function atArc(chain, cum, target) {
  for (let i = 1; i < chain.length; i++) {
    if (cum[i] >= target) {
      const t = (target - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
      return [chain[i - 1][0] + (chain[i][0] - chain[i - 1][0]) * t, chain[i - 1][1] + (chain[i][1] - chain[i - 1][1]) * t];
    }
  }
  return chain[chain.length - 1];
}

const OSM_LINE = {};
for (const f of OSM.lines.features) OSM_LINE[f.properties.line_ref] = f.geometry.coordinates;

// ---------- 逐段几何：OSM 线路数据含上下行重复轨道，全局拼链会往返或投影塌缩；
// 改为对每段站点对在所有 way 中选最优切片，无法匹配的段回退两站直线，保证无空段、无跨站跳跃 ----------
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

const lines = [];
const stations = {};
const elevated = [];
const ELEVATED_NAMES = new Set([
  '龙泉驿火车站', '大面铺', '连山坡', '界牌', '书房', '龙平路', '龙泉驿',
  '成都医学院', '石油大学', '钟楼', '马超西路', '团结新区', '锦水河', '三河场',
  '万盛', '杨柳河', '凤溪河', '南熏大道', '光华公园', '涌泉', '凤凰大街',
  '华桂路', '柏水场', '廖家湾', '北部商贸城', '幸福桥', '九道堰', '杜家碾', '大丰',
  '望丛祠', '和平街', '郫筒', '蜀新大道', '檬梓', '尚锦路', '红高路', '天宇路', '犀浦',
  '三岔', '福田', '天府机场1号2号航站楼', '天府机场北', '资阳临空', '幸福大道', '苌弘广场', '宝台', '资阳北',
  '石佛', '慈义', '兴城大道', '旃檀寺', '石门坎', '三圣寺', '范家巷', '鲤鱼湾', '白仁店', '赖家店',
  '金星', '黄石', '市五医院', '凤溪河', '温泉大道', '明光', '九江北', '龙桥路',
]);

for (const def of OFFICIAL) {
  const names = def.stations.slice();
  const coords = names.map(n => COORD[n]);
  const rawSegs = []; let raw = 0;
  for (let i = 1; i < names.length; i++) { const d = hav([coords[i - 1][1], coords[i - 1][0]], [coords[i][1], coords[i][0]]) / 1000; rawSegs.push(d); raw += d; }
  const scale = raw > 0 ? def.km / raw : 1;
  const segKm = rawSegs.map(d => round2(d * scale));
  const sum = segKm.reduce((a, b) => a + b, 0);
  segKm[segKm.length - 1] = round2(segKm[segKm.length - 1] + def.km - sum);

  // 区间几何：真实轨道链切片（相邻两站弧长区间）；输出平铺 [lng,lat,...]
  const rl = RESOLVED[def.id];
  const geo = [];
  if (!rl) throw new Error('缺少轨道链数据: ' + def.id);
  for (let i = 0; i + 1 < names.length; i++) {
    const g = rl.seg(i);
    const sa = rl.snaps[i], sb = rl.snaps[i + 1];
    g[0] = round6(sa[1]); g[1] = round6(sa[0]); g[g.length - 2] = round6(sb[1]); g[g.length - 1] = round6(sb[0]);
    geo.push(g);
  }
  console.log('  ' + def.name.padEnd(8) + ' 站 ' + String(names.length).padStart(2) + ' 段 ' + String(geo.length).padStart(2) + ' 几何比 ' + (geo.reduce((tt, g) => tt + polyLen(g), 0) / 1000 / def.km).toFixed(2) + ' [轨道链] 投影补位站 ' + (rl.resolvedByProj.length ? rl.resolvedByProj.join('、') : '无'));
  for (let i = 0; i < segKm.length; i++) {
    if (ELEVATED_NAMES.has(names[i]) && ELEVATED_NAMES.has(names[i + 1])) elevated.push(def.id + ':' + i);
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

const STATIONS_LIST = Object.keys(stations).sort().map(n => stations[n]);
const TRAINS = [
  { id: 'cd6b', name: '6B 型列车', ref: '1号线 / 3号线 市区主力', cars: 6, capacity: 1440, vmax: 80, price: 700000, comfortWord: '标准', unlockTask: null, longOk: true, shape: 'std', color: '#0068B7', tag: '标准', desc: '成都地铁市区线路主力 B 型车，6 节编组，适合中心城区高频通勤。' },
  { id: 'cd6a', name: '6A 型列车', ref: '1号线 / 2号线 干线', cars: 6, capacity: 1608, vmax: 80, price: 850000, comfortWord: '舒适', unlockTask: 'C1', longOk: true, shape: 'std', color: '#0068B7', tag: '舒适', desc: 'A 型 6 节编组，载客量高于 6B，承担 1、2 号线等主干走廊客流。' },
  { id: 'cd8a', name: '8A 型列车', ref: '5号线 / 6号线 大客流', cars: 8, capacity: 2144, vmax: 80, price: 1300000, comfortWord: '宽敞', unlockTask: 'C3', longOk: false, shape: 'stream', color: '#0089D0', tag: '宽敞', desc: '8 节 A 型长编组，用于 5、6、7 号线等大客流线路，缓解高峰站台积压。' },
  { id: 'cd8aauto', name: '8A 全自动列车', ref: '9号线 / 13号线 无人驾驶', cars: 8, capacity: 2144, vmax: 80, price: 1550000, comfortWord: '宽敞 · 智能', unlockTask: 'C5', longOk: false, shape: 'stream', color: '#00A0E9', tag: '智慧', desc: 'GoA4 全自动运行 8A 列车，发车间隔更稳定，适合新建全自动线路。' },
  { id: 'cd6a100', name: '6A 机场线列车', ref: '10号线 双流机场', cars: 6, capacity: 1608, vmax: 100, price: 1650000, comfortWord: '快捷 · 舒适', unlockTask: 'C7', longOk: true, shape: 'stream', color: '#D67300', tag: '快捷', desc: '10 号线 100 km/h 机场线列车，兼顾行李空间与通勤速度。' },
  { id: 'cd8afast', name: '8A 市域快线', ref: '18号线 / 19号线 天府机场', cars: 8, capacity: 2144, vmax: 140, price: 1900000, comfortWord: '豪华 · 高速', unlockTask: 'C8', longOk: false, shape: 'fly', color: '#C4161C', tag: '高速', desc: '18/19 号线市域快线 8A 列车，最高 140 km/h，连接天府机场与中心城区。' },
  { id: 'cd4a160', name: '4A 市域动车组', ref: 'S3 资阳线', cars: 4, capacity: 960, vmax: 160, price: 2100000, comfortWord: '商务 · 高速', unlockTask: 'C9', longOk: false, shape: 'fly', color: '#7B2C8F', tag: '商务', desc: 'S3 资阳市域铁路 4A 动车组，最高 160 km/h，跨城通勤专用。' },
  { id: 'cd8aair', name: '8A 机场快线', ref: '18号线 天府机场直快', cars: 8, capacity: 2144, vmax: 140, price: 2250000, comfortWord: '商务 · 豪华', unlockTask: 'C9', longOk: false, shape: 'fly', color: '#E4002B', tag: '豪华', desc: '面向天府机场大件行李与跨区快线客流的高规格 8A 市域列车。' },
];

// 9 条铺轨主线任务（对应成都最早开通与核心骨架线路），其余线路可在建设面板自由延伸
const TASK_LINES = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C9', 'C18'];
const TASKS = TASK_LINES.map((id, i) => {
  const L = lines.find(x => x.id === id);
  const segs = L.stations.slice(1, 4).map((_, k) => id + ':' + (k + 1));
  return {
    id: 'C' + (i + 1), name: L.name, line: L.name,
    from: L.stations[1], to: L.stations[3], segs,
    reward: 7500000 + i * 1200000,
    desc: '铺通 ' + L.stations[1] + '—' + L.stations[3] + '（经' + L.stations[2] + '）',
  };
});

const PARAMS = Object.assign({}, SZ.PARAMS, {
  population: 21000000,
  actualPopulation: 22000000,
  baseDemand: 13000,
  officialDailyRidership: 6500000,
  officialRidershipNote: '2026 年成都轨道交通日均客运量约 650 万人次（工作日约 720 万、暑运日均 644.25 万，成都轨道集团口径）',
});

const CITY = {
  id: 'cd', name: '成都', accent: '#0068B7', logoName: '成都地铁', logoEn: 'CHENGDU METRO',
  startStation: '韦家碾', origin: [104.05, 30.63], weatherLat: 30.657, weatherLon: 104.066,
  logo: '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="#0068B7"/><g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.85"><path d="M12 22c4-6 10-9 16-9"/><path d="M52 22c-4-6-10-9-16-9"/><path d="M12 42c4 6 10 9 16 9"/><path d="M52 42c-4 6-10 9-16 9"/></g><rect x="22" y="16" width="20" height="28" rx="6" fill="#fff"/><rect x="26" y="21" width="12" height="9" rx="2" fill="#0068B7"/><circle cx="27" cy="37" r="2" fill="#0068B7"/><circle cx="37" cy="37" r="2" fill="#0068B7"/><path d="M20 49h24M24 53h16" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>',
  music: {
    0: { desc: '明亮木琴与轻快鼓点，像清晨首班车驶出韦家碾。' },
    2: { name: '锦江夜行', desc: '暖色合成垫与琶音，锦江沿岸晚风与灯火。' },
    3: { desc: '钢琴分解和弦与柔和铺底，像蓉城慢生活的闲适气息。' },
    4: { name: '蓉城节拍', desc: '类古筝拨弦配木鱼与轻鼓，带一点成都本地味道。' },
  },
  venueStations: ['春熙路', '天府广场', '成都东客站', '西博城', '金融城', '东郊记忆', '宽窄巷子', '火车南站'],
  holidays: [
    { m: 1, d: 1, name: '元旦', icon: '🎉', mul: 1.20, tip: '元旦假期客流较平日上升约 20%' },
    { m: 2, d: 15, d2: 23, name: '春运返程', icon: '🧳', mul: 1.18, tip: '成都东客站与双流、天府机场客流明显上升' },
    { m: 5, d: 1, d2: 3, name: '劳动节假期', icon: '🎉', mul: 1.25, tip: '劳动节假期文旅客流较平日上升约 25%' },
    { m: 10, d: 1, d2: 7, name: '国庆黄金周', icon: '🎉', mul: 1.30, tip: '国庆黄金周客流较平日上升约 30%' },
    { m: 12, d: 31, name: '跨年夜', icon: '🎆', mul: 1.20, tip: '跨年夜春熙路、天府广场客流上升' },
  ],
  climate: {
    id: 'cd', name: '成都', alertPrefix: '成都市气象台',
    monthlyTemp: [6, 8, 12, 17, 22, 25, 27, 26, 22, 17, 12, 7],
    windBase: 1.5,
    weights: [
      { clear: 1, cloudy: 5, overcast: 5, rain: 1, storm: 0, wind: 1, fog: 4, heat: 0 },
      { clear: 1, cloudy: 5, overcast: 5, rain: 1, storm: 0, wind: 1, fog: 4, heat: 0 },
      { clear: 2, cloudy: 5, overcast: 4, rain: 2, storm: 0, wind: 1, fog: 3, heat: 0 },
      { clear: 2, cloudy: 5, overcast: 4, rain: 3, storm: 1, wind: 1, fog: 2, heat: 0 },
      { clear: 2, cloudy: 5, overcast: 3, rain: 4, storm: 1, wind: 1, fog: 1, heat: 0 },
      { clear: 2, cloudy: 4, overcast: 3, rain: 5, storm: 2, wind: 1, fog: 0, heat: 1 },
      { clear: 3, cloudy: 4, overcast: 2, rain: 5, storm: 2, wind: 1, fog: 0, heat: 2 },
      { clear: 3, cloudy: 4, overcast: 2, rain: 4, storm: 2, wind: 1, fog: 0, heat: 2 },
      { clear: 2, cloudy: 5, overcast: 3, rain: 4, storm: 1, wind: 1, fog: 1, heat: 0 },
      { clear: 1, cloudy: 5, overcast: 5, rain: 2, storm: 0, wind: 1, fog: 4, heat: 0 },
      { clear: 1, cloudy: 5, overcast: 5, rain: 1, storm: 0, wind: 1, fog: 5, heat: 0 },
      { clear: 1, cloudy: 5, overcast: 5, rain: 1, storm: 0, wind: 1, fog: 5, heat: 0 },
    ],
  },
};

// 成都本地冷知识成就（沿用引擎 28 条判定结构，替换 trivia 与城市名）
const CD_TRIVIA = [
  '2010 年 9 月 27 日，成都地铁 1 号线一期（升仙湖—世纪城）开通，成都成为中国西部首个拥有地铁的城市。',
  '2025 年 12 月 31 日，成都轨道交通单日客运量达 1003.09 万人次，首次突破千万，158 座车站刷新纪录。',
  '成都地铁以「一线一色一主题」闻名，1 号线蓝色代表稳重，2 号线橙色取意太阳的光芒。',
  '成都地铁 6 号线全长 68.88 公里、56 座车站，采用 8A 编组，是全网最长的地铁线路。',
  '2017 年 12 月 6 日开通的 7 号线是成都首条环线，串联金沙博物馆、成都东客站与火车南站。',
  '成都轨道交通 2026 年累计客运量突破 180 亿人次，相当于每位常住人口乘坐地铁超过 800 次。',
  '成都地铁实行里程计价：2 元起步可乘 4 公里，线网最高单程票价 13 元，换乘连续计费。',
  '成都地铁 18 号线最高运行时速 140 公里，火车南站至天府机场北最快仅 33 分钟。',
  '9 号线是我国中西部首条 GoA4 全自动运行线路，采用 8A 编组列车。',
  '2025 年 12 月 16 日，13 号线一期与 30 号线一期同日开通，线网运营里程增至 758 公里。',
  '成都地铁 19 号线采用国内首创时速 160 公里市域 4A 列车，并开行双机场直达车。',
  '成都地铁 7 号线金沙主题列车以「太阳神鸟」金饰为灵感，呈现古蜀文明与现代轨道交通的交汇。',
  '成都地铁 2 号线东段于 2026 年 9 月 28 日恢复运营，10 月 30 日新增龙泉驿火车站衔接铁路枢纽。',
  '成都地铁全线网已入驻 416 家门店，覆盖餐食、饮品、零售等 18 种业态。',
  '成都地铁每月 5 日为「绿色低碳出行日」，使用成都地铁 APP 或天府通可享 8 折优惠。',
  '成都地铁 3 号线以「盼达号」熊猫主题列车闻名，串联熊猫大道与动物园站。',
  '成都地铁在 400 多座车站设置纳凉区，暑运期间为候车乘客提供休憩空间。',
  '成都地铁 1 号线采用 Y 型交路，四河站分叉至科学城与五根松，高峰按 1:2 开行。',
  '成都地铁 27 号线是成都第二条全自动运行线路，于 2024 年 12 月 19 日开通。',
  '成都东客站是成都最重要的铁路枢纽，2026 年春假期间地铁出行分担率接近 70%。',
  '春熙路站是成都商圈「顶流」，2026 年春假日均进站量超过 12 万人次。',
  '成都地铁 10 号线三期开通后，与 19 号线、30 号线形成双流机场多线衔接。',
  '成都地铁 S3 资阳线于 2024 年 9 月 29 日开通，是成都都市圈首条跨市域轨道快线。',
  '成都地铁 station 站停时间一般为 35–60 秒，快线站停更短以压缩全程时间。',
  '成都轨道交通占公共交通出行比例约 65%，轨道 800 米覆盖通勤比重居全国超大城市第二。',
  '成都地铁 13 号线串联杜甫草堂、青羊宫、九眼桥与三圣花乡，被称为「文旅快线」。',
  '成都地铁在站台与车厢设置乘客意见二维码，建议可直达运营服务热线与站务处置流程。',
  '成都地铁全线网最晚末班已延至次日约 00:17，跨年夜还会额外延长运营 50–60 分钟。',
];
// 城市包仅提供本地冷知识文本；判定函数 cur 由引擎持有，避免 JSON 序列化丢失
const ACHV_TRIVIA = CD_TRIVIA.slice();

function fare(km) {
  if (km <= 4) return 2;
  if (km <= 12) return 2 + Math.ceil((km - 4) / 4);
  if (km <= 24) return 4 + Math.ceil((km - 12) / 6);
  if (km <= 40) return 6 + Math.ceil((km - 24) / 8);
  if (km <= 50) return 8 + Math.ceil((km - 40) / 10);
  return 9 + Math.ceil((km - 50) / 20);
}

// 真实官方标志（tools/cities/logos/cd.png，来源：维基共享资源 Chengdu Rail Transit icon.svg），横版图形使用加宽品牌盒
CITY.logo = '<img class="brand-img" alt="' + CITY.logoName + '" src="data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'cities/logos/cd.png')).toString('base64') + '">';
CITY.logoWide = true;

const data = { CITY, LINES: lines, STATIONS: stations, STATIONS_LIST, TRAINS, TASKS, PARAMS, ELEVATED_SEGS: elevated, fare, ACHV_TRIVIA };
// 单独注入 fare 函数（JSON 不能序列化函数）
const json = JSON.stringify(Object.assign({}, data, { fare: undefined }));
const src = '/* 成都地铁城市包 —— 由 tools/build_chengdu.js 生成，线形 © OpenStreetMap contributors (ODbL) */\n' +
  '(function (root) {\n  const D = ' + json + ';\n  D.fare = ' + fare.toString() + ';\n' +
  '  if (typeof module !== "undefined" && module.exports) module.exports = D;\n  root.MetroDataChengdu = D;\n})(typeof window !== "undefined" ? window : globalThis);\n';
fs.mkdirSync(path.join(__dirname, '../data'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '../data/chengdu.js'), src, 'utf8');
console.log('生成 data/chengdu.js:', lines.length, '线 /', STATIONS_LIST.length, '站 /', elevated.length, '露天区间 /', src.length, 'bytes');
