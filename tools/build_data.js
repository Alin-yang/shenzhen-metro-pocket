/* 生成 data.js：合并官方站序 + 旧坐标 + 锚点插值 + 里程折算 */
const fs = require('fs');
const path = require('path');
const OFFICIAL = require('./official_lines.js');
const GEO_SHAPES = (() => { try { return require('./geo_shapes.json'); } catch (e) { return null; } })();
const old = require('../data.js');
const OLD = {};
(old.STATIONS_LIST || old.STATIONS.list).forEach(s => { OLD[s.name] = { lat: s.lat, lng: s.lng, weight: s.weight, type: s.type }; });

const ANCHORS = {
  // 2号线
  '深康': [22.548, 113.994], '侨香': [22.546, 114.008], '莲塘口岸': [22.555, 114.140], '仙湖路': [22.558, 114.148], '莲塘': [22.560, 114.156],
  // 3号线东延
  '梨园': [22.748, 114.268], '新生': [22.756, 114.276], '坪西': [22.764, 114.284], '低碳城': [22.772, 114.292], '白石塘': [22.780, 114.300], '富坪': [22.788, 114.308], '坪地六联': [22.796, 114.316],
  // 5/6
  '东门': [22.546, 114.122], '体育中心': [22.556, 114.098], '上芬': [22.626, 114.036], '松岗公园': [22.748, 113.812],
  // 6支
  '光明城': [22.710, 113.915], '虹桥公园': [22.706, 113.905], '碧眼': [22.703, 113.898], '圳美': [22.712, 113.908], '中大': [22.720, 113.918], '深理工': [22.728, 113.928],
  // 7号线北延
  '深大丽湖': [22.606, 113.982], '北大': [22.598, 113.972],
  // 8号线
  '梧桐山南': [22.560, 114.162], '沙头角': [22.558, 114.195], '海山': [22.560, 114.208], '盐田港西': [22.564, 114.220], '深外高中': [22.568, 114.232], '盐田路': [22.572, 114.244], '鸿安围': [22.577, 114.255], '盐田墟': [22.582, 114.266], '大梅沙': [22.594, 114.280], '小梅沙': [22.601, 114.294], '溪涌': [22.616, 114.312],
  // 9/10/11
  '梦海': [22.512, 113.894], '怡海': [22.506, 113.902], '南油西': [22.512, 113.918], '深湾': [22.518, 113.970], '红岭南': [22.545, 114.103], '鹿丹村': [22.542, 114.112], '人民南': [22.543, 114.120], '向西村': [22.546, 114.128], '文锦': [22.548, 114.135],
  '禾花': [22.725, 114.131], '福星': [22.541, 114.076], '华强南': [22.543, 114.090],
  // 12号线
  '左炮台东': [22.468, 113.896], '太子湾': [22.476, 113.902], '花果山': [22.494, 113.917], '四海': [22.500, 113.924], '南光': [22.517, 113.929], '南头古城': [22.543, 113.925], '中山公园': [22.552, 113.917], '同乐南': [22.558, 113.908], '新安公园': [22.562, 113.898], '上川': [22.570, 113.886], '流塘': [22.580, 113.880], '宝安客运站': [22.590, 113.874], '宝田一路': [22.600, 113.868], '平峦山': [22.610, 113.862], '西乡桃源': [22.620, 113.856], '钟屋南': [22.632, 113.848], '黄田': [22.640, 113.838], '兴围': [22.645, 113.828], '福围': [22.640, 113.812], '怀德': [22.652, 113.806], '桥头西': [22.660, 113.800], '福海西': [22.672, 113.795], '国展': [22.682, 113.792], '国展北': [22.690, 113.790], '海上田园南': [22.700, 113.792], '海上田园东': [22.712, 113.792], '蚝乡': [22.725, 113.800], '沙蚝': [22.736, 113.805], '沙井古墟': [22.745, 113.812], '步涌': [22.752, 113.814], '朗下': [22.760, 113.814],
  // 13号线
  '深圳湾口岸': [22.500, 113.945], '人才公园': [22.508, 113.948], '高新中': [22.545, 113.942], '高新北': [22.552, 113.940], '石鼓': [22.560, 113.938], '百旺': [22.583, 113.950], '应人石': [22.600, 113.952], '罗租': [22.614, 113.953], '石岩': [22.628, 113.952], '红坳公园': [22.690, 113.945], '德雅路': [22.696, 113.913], '月亮路': [22.712, 113.895], '将围': [22.720, 113.880], '新庄': [22.728, 113.868], '上村': [22.748, 113.862], '下村': [22.758, 113.866], '李松蓢': [22.768, 113.870],
  // 14
  '坪山围': [22.735, 114.290], '坪山广场': [22.742, 114.302], '坪山中心': [22.748, 114.312],
  // 16号线
  '园山西坑': [22.632, 114.200], '安良': [22.638, 114.205], '福坑': [22.644, 114.210], '大康': [22.650, 114.214], '园山': [22.657, 114.218], '大安': [22.664, 114.221], '吉溪': [22.672, 114.223], '金源': [22.680, 114.224],
  '大运中心': [22.696, 114.235], '龙城公园': [22.702, 114.243], '黄阁坑': [22.708, 114.250], '愉园': [22.713, 114.256], '回龙埔': [22.718, 114.262], '尚景': [22.723, 114.268], '盛平': [22.728, 114.274], '龙园': [22.734, 114.272],
  '新塘围': [22.747, 114.266], '龙东': [22.755, 114.272], '宝龙同乐': [22.763, 114.280], '坪山': [22.740, 114.295], '新和': [22.737, 114.302], '六和': [22.733, 114.307], '坪环': [22.740, 114.304], '东纵纪念馆': [22.746, 114.310], '沙壆': [22.752, 114.315], '燕子湖': [22.758, 114.320], '石井': [22.764, 114.325], '技术大学': [22.770, 114.330], '田心': [22.776, 114.335],
  // 20
  '国展南': [22.678, 113.790], '会展城': [22.700, 113.788],
};

const EXTRA_META = {
  '深圳湾口岸': [2.2, 'hub'], '莲塘口岸': [1.8, 'hub'], '红岭南': [2.0, 'hub'], '华强南': [1.9, 'com'], '福星': [1.5, 'cbd,com'],
  '坪山围': [1.8, 'hub'], '光明城': [1.8, 'hub'], '国展': [1.6, 'com'], '国展北': [1.5, 'com'], '会展城': [1.5, 'hub'],
  '机场北': [1.9, 'hub'], '溪涌': [1.2, 'res'], '沙田': [1.5, 'res'], '田心': [1.4, 'res'], '李松蓢': [1.4, 'res'],
  '左炮台东': [1.5, 'res'], '太子湾': [1.5, 'com'], '坪地六联': [1.3, 'res'], '深理工': [1.4, 'cbd'],
};

function haversine(a, b) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const stationMap = {};
function coordOf(name, line) {
  if (OLD[name]) return [OLD[name].lat, OLD[name].lng];
  if (ANCHORS[name]) return ANCHORS[name].slice();
  const i = line.stations.indexOf(name);
  let a = null, b = null;
  for (let k = i - 1; k >= 0; k--) { const c = coordOf(line.stations[k], line); if (c) { a = c; break; } }
  for (let k = i + 1; k < line.stations.length; k++) { const c = coordOf(line.stations[k], line); if (c) { b = c; break; } }
  let lat, lng;
  if (a && b) { const t = 0.5; lat = a[0] + (b[0] - a[0]) * t; lng = a[1] + (b[1] - a[1]) * t; }
  else if (a) { lat = a[0]; lng = a[1] + 0.01; }
  else if (b) { lat = b[0]; lng = b[1] - 0.01; }
  else { lat = 22.6; lng = 114.05; }
  ANCHORS[name] = [lat, lng];
  return [lat, lng];
}

const toSec = s => { const p = String(s).split(':'); return (+p[0]) * 3600 + (+p[1]) * 60; };
const lines = [];
const stMap = {};

// 8号线首站并入莲塘（与2号线贯通运营的接轨点）
const FIX = { L8: ['莲塘'].concat(OFFICIAL.find(l => l.id === 'L8').stations) };

// 真实轨道几何：Overpass 关系链按站间弧长切片（tools/cities/track/sz.json，17 条线全覆盖）
// 区间几何 = 相邻两站在真实轨道链上的弧长区间；线形完全贴合真实轨道，站名坐标取各线站台投影均值
const TRACKLIB = require('./lib/track.js');
const TRACK = TRACKLIB.loadTrack('sz');
const SNAP_ACC = {};
const round6 = v => Math.round(v * 1e6) / 1e6;

for (const def of OFFICIAL) {
  const names = FIX[def.id] || def.stations.slice();
  let coords = names.map(n => coordOf(n, def));
  let rl = null;
  if (TRACK && TRACK.lines && TRACK.lines[def.id]) {
    const cmap = {}; names.forEach((n, i) => { cmap[n] = coords[i]; });
    rl = TRACKLIB.resolveLine({ tl: TRACK.lines[def.id], stations: names, alias: {}, coords: cmap, stFix: (TRACK.stFix && TRACK.stFix[def.id]) || {} });
    coords = rl.snaps;
  }
  let raw = 0; const rawSegs = [];
  for (let i = 1; i < names.length; i++) { const d = haversine(coords[i - 1], coords[i]); rawSegs.push(d); raw += d; }
  const realKm = def.id === 'L8' ? def.km + 1.2 : def.km; // 含莲塘—梧桐山南接轨段
  const scale = raw > 0 ? realKm / raw : 1;
  const segKm = rawSegs.map(d => Math.round(d * scale * 100) / 100);
  // 校正尾差
  const sum = segKm.reduce((a, b) => a + b, 0);
  segKm[segKm.length - 1] = Math.round((segKm[segKm.length - 1] + realKm - sum) * 100) / 100;
  // 有 OSM 真实线形时：区间里程改用真实轨迹长度，并保留线形矢量
  const geoL = GEO_SHAPES && GEO_SHAPES.lines[def.id];
  if (geoL && geoL.segs && geoL.segs.length === segKm.length) {
    for (let i = 0; i < segKm.length; i++) { const f = geoL.segs[i]; let s = 0; for (let k = 0; k + 3 < f.length; k += 2) s += haversine([f[k + 1], f[k]], [f[k + 3], f[k + 2]]); segKm[i] = Math.round(s * 100) / 100; }
  }
  // 轨道链切片：区间几何与区间里程均取真实轨迹
  let rgeo = null;
  if (rl) {
    rgeo = [];
    for (let i = 0; i + 1 < names.length; i++) {
      const g = rl.seg(i); const sa = rl.snaps[i], sb = rl.snaps[i + 1];
      g[0] = round6(sa[1]); g[1] = round6(sa[0]); g[g.length - 2] = round6(sb[1]); g[g.length - 1] = round6(sb[0]);
      let sl = 0; for (let k = 0; k + 3 < g.length; k += 2) sl += haversine([g[k + 1], g[k]], [g[k + 3], g[k + 2]]);
      segKm[i] = Math.round(sl * 100) / 100;
      rgeo.push(g);
    }
  }
  const kmTrue = segKm.reduce((a, b) => a + b, 0);

  if (rl) console.log('  ' + def.id.padEnd(4) + ' ' + def.name.padEnd(8) + ' 站 ' + String(names.length).padStart(2) + ' 段 ' + String(rgeo.length).padStart(2) + ' 几何比 ' + (kmTrue / realKm).toFixed(2) + ' [轨道链]');
  names.forEach((n, i) => {
    if (rl) { const p = rl.snaps[i]; const a = SNAP_ACC[n] || (SNAP_ACC[n] = [0, 0, 0]); a[0] += p[0]; a[1] += p[1]; a[2]++; }
    if (!stMap[n]) {
      const meta = OLD[n] ? [OLD[n].weight, OLD[n].type] : (EXTRA_META[n] || [1.3, 'res']);
      stMap[n] = { name: n, lat: coords[i][0], lng: coords[i][1], weight: meta[0], type: meta[1], lines: [] };
    }
    if (!stMap[n].lines.includes(def.id)) stMap[n].lines.push(def.id);
  });
  lines.push({
    id: def.id, no: def.no, name: def.name, nick: def.nick,
    color: def.color, colorName: def.colorName, vmax: def.vmax, consist: def.consist,
    km: Math.round(kmTrue * 100) / 100, stations: names, segKm,
    geo: rgeo || (geoL ? geoL.segs : null),
    op: def.op ? { out: def.op.out.map(toSec), in: def.op.in.map(toSec) } : null,
  });
}

// 轨道链线路：站名坐标 = 各线站台投影点均值（真实换乘站多线站台有间距，取均值落在站体中心）
for (const n in SNAP_ACC) { const a = SNAP_ACC[n]; if (stMap[n]) { stMap[n].lat = Math.round(a[0] / a[2] * 10000) / 10000; stMap[n].lng = Math.round(a[1] / a[2] * 10000) / 10000; } }
// OSM 真实站点坐标修正（未接入轨道链的站点）
if (GEO_SHAPES && GEO_SHAPES.stations) { for (const n in GEO_SHAPES.stations) { if (stMap[n] && !SNAP_ACC[n]) { stMap[n].lat = GEO_SHAPES.stations[n][0]; stMap[n].lng = GEO_SHAPES.stations[n][1]; } } }

// 换乘站权重抬升
for (const n in stMap) {
  const s = stMap[n];
  if (s.lines.length >= 2) {
    s.weight = Math.max(s.weight, s.lines.length >= 3 ? 2.4 : 1.8);
    if (s.lines.length >= 3 && s.type.indexOf('hub') < 0) s.type = 'hub,' + s.type;
  }
  const t = s.type;
  s.tier = (s.weight >= 2.4 || (t.indexOf('hub') >= 0 && s.lines.length >= 2)) ? 'hub' : (s.lines.length >= 2 ? 'interchange' : 'normal');
}

const stationList = Object.values(stMap).sort((a, b) => b.weight - a.weight);

/* ---------------- 车辆、任务与参数 ---------------- */
const TRAINS = [
  { id: 'a6', name: '6A 型列车', tag: '舒适', ref: '1号线 罗宝线', cars: 6, capacity: 1608, vmax: 80, price: 850000, comfortWord: '舒适', shape: 'A', color: '#00AB4A', longOk: true, unlockTask: null, desc: '深圳地铁主力 A 型车，6 节编组，动力足、启停快，适合大客流干线。' },
  { id: 'b6', name: '6B 型列车', tag: '标准', ref: '3号线 龙岗线', cars: 6, capacity: 1460, vmax: 80, price: 700000, comfortWord: '标准', shape: 'B', color: '#00A3DE', longOk: true, unlockTask: 'T1', desc: 'B 型车体略窄，造价最低，适合东部通勤骨干线。' },
  { id: 'a6auto', name: '6A 无人驾驶', tag: '智能', ref: '12 / 16 号线', cars: 6, capacity: 1608, vmax: 80, price: 1050000, comfortWord: '智能', shape: 'A', color: '#A78EAD', longOk: true, unlockTask: 'T2', desc: 'GoA4 全自动运行，起停平稳，行车间隔更均匀。' },
  { id: 'a8', name: '8A 型列车', tag: '宽敞', ref: '10号线 坂田线', cars: 8, capacity: 2144, vmax: 80, price: 1300000, comfortWord: '宽敞', shape: 'A', color: '#EC7091', longOk: false, unlockTask: 'T4', desc: '8 节 A 型大编组，单列定员 2144 人，适合南北向大客流。' },
  { id: 'a8auto13', name: '8A 无人驾驶 · 石岩线', tag: '智慧', ref: '13号线 石岩线', cars: 8, capacity: 2144, vmax: 100, price: 1550000, comfortWord: '宽敞 · 智能', shape: 'A', color: '#D38407', longOk: false, unlockTask: 'T7', desc: '亮橙色带，100 km/h 全自动运行，串联深圳湾口岸与光明。' },
  { id: 'a8auto20', name: '8A 无人驾驶 · 20号线', tag: '智慧', ref: '20号线 福永线', cars: 8, capacity: 2144, vmax: 120, price: 1700000, comfortWord: '宽敞 · 智能', shape: 'fly', color: '#9CD5DB', longOk: false, unlockTask: 'T9', desc: '淡青色带，120 km/h 全自动运行，机场北—会展城快线。' },
  { id: 'a8auto14', name: '8A 无人驾驶 · 东部快线', tag: '豪华', ref: '14号线 东部快线', cars: 8, capacity: 2144, vmax: 120, price: 2000000, comfortWord: '豪华', shape: 'fly', color: '#ECCB5B', longOk: false, unlockTask: 'T8', desc: '“大鹏展翅”明黄涂装，大玻璃开放式车头，120 km/h 无人驾驶。' },
  { id: 'air', name: '8A 机场快线', tag: '商务', ref: '11号线 机场线', cars: 8, capacity: 1860, vmax: 120, price: 2150000, comfortWord: '商务 · 舒适', shape: 'stream', color: '#631538', longOk: false, unlockTask: 'T6', desc: '6 节普通车厢 + 2 节商务车厢，绛紫渐变腰带，120 km/h。' },
];

function segsOf(lineId, from, to) {
  const l = lines.find(x => x.id === lineId);
  const a = l.stations.indexOf(from), b = l.stations.indexOf(to);
  const ids = [];
  if (a < 0 || b < 0) return ids;
  for (let i = Math.min(a, b); i < Math.max(a, b); i++) ids.push(lineId + ':' + i);
  return ids;
}

const TASKS = [
  { id: 'T1', name: '罗宝线', line: '1号线', from: '国贸', to: '大剧院', segs: segsOf('L1', '国贸', '大剧院'), reward: 7500000, desc: '铺通 国贸—大剧院（经老街）' },
  { id: 'T2', name: '蛇口线', line: '2号线', from: '海上世界', to: '世界之窗', segs: segsOf('L2', '海上世界', '世界之窗'), reward: 20250000, desc: '铺通 海上世界—世界之窗' },
  { id: 'T3', name: '龙岗线', line: '3号线', from: '老街', to: '布吉', segs: segsOf('L3', '老街', '布吉'), reward: 10500000, desc: '铺通 老街—布吉' },
  { id: 'T4', name: '龙华线', line: '4号线', from: '福田口岸', to: '深圳北站', segs: segsOf('L4', '福田口岸', '深圳北站'), reward: 12750000, desc: '铺通 福田口岸—深圳北站' },
  { id: 'T5', name: '环中线', line: '5号线', from: '前海湾', to: '深圳北站', segs: segsOf('L5', '前海湾', '深圳北站'), reward: 24000000, desc: '铺通 前海湾—深圳北站' },
  { id: 'T6', name: '机场线', line: '11号线', from: '福田', to: '机场', segs: segsOf('L11', '福田', '机场'), reward: 15000000, desc: '铺通 福田—机场' },
  { id: 'T7', name: '坂田线', line: '10号线', from: '福田口岸', to: '华为', segs: segsOf('L10', '福田口岸', '华为'), reward: 22500000, desc: '铺通 福田口岸—华为' },
  { id: 'T8', name: '东部快线', line: '14号线', from: '岗厦北', to: '大运', segs: segsOf('L14', '岗厦北', '大运'), reward: 10500000, desc: '铺通 岗厦北—大运' },
  { id: 'T9', name: '盐田线', line: '8号线', from: '莲塘', to: '小梅沙', segs: segsOf('L8', '莲塘', '小梅沙'), reward: 10500000, desc: '铺通 莲塘—小梅沙' },
];
TASKS.forEach(t => { if (!t.segs.length) throw new Error('no segs for ' + t.id); });

const PARAMS = {
  initialCash: 6000000,
  fareScale: 1,                // 票价系数固定为 1：严格按深圳地铁现行里程分段票价结算（2 元起步，4/12/24 公里分段进位）
  timeScale: 96,            // 1x：现实 1 秒 = 游戏 96 秒（1 个游戏日 = 15 分钟，列车运行与进站动画更从容）
  dayStartSec: 21600,          // 06:00
  startYear: 2026,             // 第 1 天 = 2026-01-01，按自然年模拟（2026 年 365 天）
  baseDemand: 20000,           // 每权重单位日客流：全网满负荷（17 线、约 680 列）标定约 980–1000 万人次/日，对标 2026 深圳地铁日均客运量
  // 客流标定依据（2026-12 检索）：
  // · 2025 年末深圳常住人口 1824.85 万、实际管理人口超 2200 万（深圳市统计局 2025 年统计公报）
  // · 2026 年深圳城市轨道交通日均客运量：1–5 月 914.66 万、截至 7/10 为 918.69 万、暑运 1009.6 万、8 月 1029.8 万（首次月度日均破千万）
  //   普通工作日峰值 1148.62 万（2026-08-07）；2025 年全年日均 898.53 万
  // · 全网满负荷时游戏内客运量约 1000 万人次/日 ≈ 常住人口 54.8%、实际管理人口 45.5%
  population: 18248500,
  actualPopulation: 22000000,
  officialDailyRidership: 10000000,
  officialRidershipNote: '2026 年深圳城市轨道交通日均客运量约 1000 万人次（暑运 1009.6 万、8 月 1029.8 万，交通运输部/深铁集团口径）',
  demandSharePeak: 0.10,       // 高峰小时占全日比例
  fareCoefBySpeed: 1,
  trainCostPerDay: 15000,
  stationCostPerDay: 8000,
  kmCostPerDay: 2500,
  gradeCostWanPerKm: { 80: 45, 100: 60, 120: 75, 160: 120 }, // 万元/km（80 级全网铺通约 2.85 亿，配合 2026 全年节奏）
  buildKmPerDay: 10, // 每天铺轨公里数（工期 = 区间里程 ÷ 10 天）
  turnSec: 150,
  dwellBaseSec: 25,
  dwellMaxSec: 90,
  boardPerSec: 38,
  transferSec: 240,
  capPerPlatform: { normal: 7000, interchange: 10000, hub: 13000 },
  maxPlatforms: { normal: 4, interchange: 8, hub: 12 },
  initPlatforms: { normal: 2, interchange: 3, hub: 4 },
  platformCost: { normal: 300000, interchange: 600000, hub: 1000000 },
  platformGrowth: 1.2,
  minHeadwaySec: 120,
  maxHeadwaySec: 480,
  hourlyCurve: [0.10, 0.08, 0.05, 0.05, 0.08, 0.25, 0.65, 1.55, 2.00, 1.45, 0.95, 0.85, 0.90, 0.82, 0.80, 0.88, 1.05, 1.85, 2.10, 1.55, 1.10, 0.85, 0.60, 0.35],
};

const CURVESUM = PARAMS.hourlyCurve.reduce((a, b) => a + b, 0);
PARAMS.hourlyCurve = PARAMS.hourlyCurve.map(v => v * 24 / CURVESUM);

function fare(km) {
  if (km <= 4) return 2;
  if (km <= 12) return 2 + Math.ceil((km - 4) / 4);
  if (km <= 24) return 4 + Math.ceil((km - 12) / 6);
  return 6 + Math.ceil((km - 24) / 8);
}

// 城市标识与气候配置（tools/cities/sz_city.json；官方标志 tools/cities/logos/sz.png 内联）
const CITY = JSON.parse(fs.readFileSync(path.join(__dirname, 'cities/sz_city.json'), 'utf8'));
if (CITY.logoFile) { CITY.logo = '<img class="brand-img" alt="' + CITY.logoName + '" src="data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'cities', CITY.logoFile)).toString('base64') + '">'; delete CITY.logoFile; }
// 高架 / 露天区间（按站序索引，与官方高架段一致）
const ELEVATED_SEGS = ["L3:15","L3:16","L3:17","L3:18","L3:19","L3:20","L3:21","L3:22","L3:23","L3:24","L3:25","L3:26","L3:27","L3:28","L3:29","L3:30","L3:31","L3:32","L3:33","L3:34","L3:35","L3:36","L4:8","L4:9","L4:10","L4:11","L4:12","L4:13","L4:14","L4:15","L4:16","L4:17","L4:18","L4:19","L4:20","L4:21","L6:10","L6:11","L6:12","L6:13","L6:14","L6:15","L6:16","L6:17","L6:18","L6:19","L6:20","L6:21","L6:22","L6B:3","L6B:4","L6B:5","L14:12","L14:13","L14:14","L14:15","L14:16","L16:14","L16:15","L16:16","L16:17","L16:18","L16:19","L16:20","L16:21","L16:22","L16:23","L16:24","L16:25","L16:26","L16:27","L16:28","L16:29","L16:30","L20:0","L20:1","L20:2","L20:3"];
const MetroData = { CITY, LINES: lines, STATIONS: stMap, STATIONS_LIST: stationList, TRAINS, TASKS, PARAMS, ELEVATED_SEGS, fare };
const out = `/* 深圳地铁运营模拟 · 口袋地铁数据（官方线网，生成于 ${new Date().toISOString().slice(0, 10)}）\n * 线号/别名/标志色/站序来源：深圳市交通运输局、深圳地铁官网、百度百科；坐标仅用于示意。\n * 生成脚本：tools/build_data.js */\n(function (root) {\n  'use strict';\n  const MetroData = ${JSON.stringify(MetroData)};\n  MetroData.fare = function (km) { if (km <= 4) return 2; if (km <= 12) return 2 + Math.ceil((km - 4) / 4); if (km <= 24) return 4 + Math.ceil((km - 12) / 6); return 6 + Math.ceil((km - 24) / 8); };\n  root.MetroData = MetroData;\n  if (typeof module !== 'undefined' && module.exports) module.exports = MetroData;\n})(typeof window !== 'undefined' ? window : globalThis);\n`;
fs.writeFileSync(path.join(__dirname, '..', 'data.js'), out);
console.log('lines', lines.length, 'stations', stationList.length, 'segments', lines.reduce((a, l) => a + l.segKm.length, 0), 'size', (out.length / 1024).toFixed(1) + 'KB');
for (const l of lines) console.log(l.id, l.name, l.nick, l.stations.length + '站', l.km + 'km', l.color);
