/* 口袋地铁 —— 纯逻辑仿真引擎（无 DOM，可在 Node 中运行；按城市数据包实例化） */
(function (root) {
  'use strict';
  const DEFAULT_DATA = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.MetroData;
  function createMetroSimClass(D, keys) {
  const P = D.PARAMS;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const toInt = (v, d) => { const n = (typeof v === 'number') ? v : Number(v); return Number.isFinite(n) ? Math.round(n) : d; };
  const LINE = {}; D.LINES.forEach(l => { LINE[l.id] = l; });
  const DEF = D.STATIONS;
  const MODEL = {}; D.TRAINS.forEach(t => { MODEL[t.id] = t; });
  const DEFAULT_MODEL_ID = (D.TRAINS && D.TRAINS[0] && D.TRAINS[0].id) || 'a6';
  const TASK = {}; D.TASKS.forEach(t => { TASK[t.id] = t; });
  const ELEVATED = {}; (D.ELEVATED_SEGS || []).forEach(id => { ELEVATED[id] = 1; });
  const SEGDEF = {};
  D.LINES.forEach(l => { for (let i = 0; i < l.segKm.length; i++) SEGDEF[l.id + ':' + i] = { id: l.id + ':' + i, line: l.id, i, a: l.stations[i], b: l.stations[i + 1], km: l.segKm[i], elevated: !!ELEVATED[l.id + ':' + i] }; });
  const LINELIST = D.LINES.map(l => l.id); const LINEIDX = {}; LINELIST.forEach((id, i) => { LINEIDX[id] = i; });
  const LONG_FACTOR = 1.333;
  // ---------------- 通勤潮汐模型：早高峰居住区 → 就业区，晚高峰就业区 → 居住区 ----------------
  // 区间快车可选运行时段（运营日秒数：21600=06:00，86400=次日 00:00）
  const SHORT_WINDOWS = {
    am: [25200, 34200, '早高峰 07:00–09:30'],
    pm: [61200, 70200, '晚高峰 17:00–19:30'],
    all: [21600, 82800, '全天 06:00–23:00'],
  };
  // ---------------- P0/P1：每日运营任务 / 城市事件 / 节日 / 成就 ----------------
  // 可承接大型演出 / 展会客流的枢纽站（用于「大客流」城市事件）
  const VENUE_STATIONS = D.CITY && D.CITY.venueStations || ['会展中心', '后海', '大运', '深圳湾公园', '世界之窗', '福田', '市民中心', '岗厦北'];
  // 固定日期节日客流（按月/日，mul 为当日全网客流倍率）
  const HOLIDAYS = (D.CITY && D.CITY.holidays) || [
    { m: 1, d: 1, name: '元旦', icon: '🎉', mul: 1.20, tip: '元旦假期客流较平日上升约 20%' },
    { m: 5, d: 1, d2: 3, name: '劳动节假期', icon: '🎉', mul: 1.25, tip: '劳动节假期客流较平日上升约 25%' },
    { m: 10, d: 1, d2: 7, name: '国庆黄金周', icon: '🎉', mul: 1.30, tip: '国庆黄金周客流较平日上升约 30%' },
    { m: 12, d: 31, name: '跨年夜', icon: '🎆', mul: 1.20, tip: '跨年夜客流较平日上升约 20%' },
  ];
  // A 批：城市天气系统（8 类天气，按 CITY.climate 逐月权重由游戏时钟驱动）
  // demand/hub/res：客流乘数（全网/枢纽/居住区）；speed：露天高架区段运行时间乘数；fault：故障倾向权重
  const WEATHER_DEFS = {
    clear:    { name: '晴', icon: '☀', alert: '', demand: 1,    hub: 1,    res: 1,    speed: 1,    fault: 1,    transfer: 1,    desc: '天气晴朗，线网运行平稳。', advice: '常规运营即可，可趁客流平稳安排站台维护。' },
    cloudy:   { name: '多云', icon: '⛅', alert: '', demand: 1,    hub: 1,    res: 1,    speed: 1,    fault: 1,    transfer: 1,    desc: '多云间晴，客流与运行无异常。', advice: '保持既定班次与配车计划。' },
    overcast: { name: '阴', icon: '☁', alert: '', demand: 0.99, hub: 1.01, res: 0.99, speed: 1,    fault: 1,    transfer: 1,    desc: '阴天，全市客流基本平稳。', advice: '关注午后可能出现的短时降雨。' },
    rain:     { name: '降雨', icon: '🌧', alert: '', demand: 1.08, hub: 1.16, res: 0.94, speed: 1.06, fault: 1.1, transfer: 1.08, desc: '雨天进站客流上升，换乘通道湿滑、站台滞留略增。', advice: '早高峰前适当加密班次，留意枢纽站候车积压。' },
    storm:    { name: '雷暴', icon: '⛈', alert: 'orange', demand: 1.14, hub: 1.22, res: 0.90, speed: 1.18, fault: 1.6, transfer: 1.12, desc: '雷电伴强降雨，露天及高架区段限速，信号故障风险上升。', advice: '提前为高架线路备车，缩短间隔并关注信号故障预警。' },
    wind:     { name: '大风', icon: '💨', alert: 'yellow', demand: 0.96, hub: 1.05, res: 0.91, speed: 1.22, fault: 1.3, transfer: 1.05, desc: '大风影响高架区段运行，乘客候车耐心下降。', advice: '高架线路适当降速保安全，增开班次缩短候车时间。' },
    fog:      { name: '回南天 / 雾', icon: '🌫', alert: '', demand: 0.98, hub: 1.02, res: 0.98, speed: 1.08, fault: 1.1, transfer: 1.10, desc: '湿度高、能见度下降，换乘步行与地面段运行略慢。', advice: '保持站内引导，适当放宽换乘缓冲时间。' },
    heat:     { name: '高温', icon: '☀', alert: 'yellow', demand: 0.97, hub: 1.03, res: 0.97, speed: 1,    fault: 1.05, transfer: 1,    desc: '高温天气，车厢空调负荷与乘客舒适度诉求上升。', advice: '留意空调与拥挤类乘客诉求，高峰保障运力。' },
  };
  const WEATHER_CODES = Object.keys(WEATHER_DEFS);
  const DAILY_KINDS = ['pax', 'revenue', 'serveRate', 'build', 'expand', 'headway', 'shortturn', 'satEnd', 'noCrowd', 'ticket'];
  // A 批：可解释的乘客诉求工单（乘客画像 / 根因类型）
  const TICKET_KINDS = ['headway', 'addTrain', 'platform', 'delay', 'event', 'satisfaction', 'crowd'];
  const PERSONAS = {
    commuter: { name: '通勤族', ic: '💼' },
    student: { name: '学生', ic: '🎒' },
    elder: { name: '长者', ic: '👵' },
    business: { name: '商务客', ic: '👔' },
    tourist: { name: '游客', ic: '🧳' },
    parent: { name: '带娃家长', ic: '🧸' },
  };
  const fmtInt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  // 成就墙：cur(s) 返回进度值，达到 target 即解锁；判定函数由引擎持有，城市包只提供本地冷知识
  const BASE_ACHV_DEFS = [
    { id: 'first_run', name: '首发列车', desc: '发出第一条交路', target: 1, cur: s => (s.routes.length > 0 ? 1 : 0), trivia: '2004 年 12 月 28 日，深圳地铁一期工程（1 号线罗湖—世界之窗、4 号线福田口岸—少年宫）开通试运营，深圳由此进入「地铁时代」。' },
    { id: 'pax_100k', name: '客流起步', desc: '单日客运量达到 10 万人次', target: 100000, cur: s => s.achv.stats.bestBoarded, trivia: '2019 年 5 月，深圳地铁自主研发的「车厢拥挤度智能显示系统」上线，可实时采集列车载重与位置信息，动态显示各车厢拥挤度。' },
    { id: 'pax_1m', name: '百万客流', desc: '单日客运量达到 100 万人次', target: 1000000, cur: s => s.achv.stats.bestBoarded, trivia: '2024 年是深圳地铁开通 20 周年，20 年累计运送乘客超过 206 亿人次。' },
    { id: 'pax_5m', name: '五百万级', desc: '单日客运量达到 500 万人次', target: 5000000, cur: s => s.achv.stats.bestBoarded, trivia: '2021 年深圳地铁线网日均客运强度达 1.45 万人次/公里，位居全国前列。' },
    { id: 'cum_10m', name: '千万人次', desc: '累计运送乘客达到 1000 万人次', target: 10000000, cur: s => s.cumulative + s.today.boarded, trivia: '1 号线（罗宝线）是深圳最早的地铁线路，连接罗湖口岸与深圳机场东，线路色为绿色。' },
    { id: 'cum_100m', name: '亿级网络', desc: '累计运送乘客达到 1 亿人次', target: 100000000, cur: s => s.cumulative + s.today.boarded, trivia: '2022 年深圳新开通 128 公里地铁线路，其中 126 公里为全自动运行线路。' },
    { id: 'rev_1m', name: '单日票款破百万', desc: '单日票款达到 ¥100 万', target: 1000000, cur: s => s.achv.stats.bestRevenue, trivia: '深圳地铁按里程分段计价：2 元起步可乘 4 公里；超过 24 公里后每 1 元可乘 8 公里。' },
    { id: 'profit_first', name: '首次盈利', desc: '任意一天运营结余为正', target: 1, cur: s => (((s.today.revenue - s.today.cost) > 0) || s.history.some(x => (x.profit || 0) > 0) ? 1 : 0), trivia: '深圳地铁 11 号线（机场线）于 2016 年 6 月 28 日开通，最高运行时速 120 公里，串联福田、南山、宝安与机场。' },
    { id: 'st_50', name: '五十站', desc: '全网已通车 50 座车站', target: 50, cur: s => (s._builtList ? s._builtList.length : 0), trivia: '2004 年一期工程开通时，深圳地铁只有 1 号线与 4 号线两条线路、20 座车站、21.3 公里。' },
    { id: 'st_200', name: '两百站', desc: '全网已通车 200 座车站', target: 200, cur: s => (s._builtList ? s._builtList.length : 0), trivia: '深圳地铁全网首班车一般在 06:00 前后发出，末班车在 23:00–24:00 之间，各线路略有差异——本作按各线真实运营时间模拟。' },
    { id: 'st_all', name: '全网贯通', desc: '深圳地铁全部 ' + D.STATIONS_LIST.length + ' 座车站建成通车', target: D.STATIONS_LIST.length, cur: s => (s._builtList ? s._builtList.length : 0), trivia: '深圳地铁 20 号线一期于 2021 年 12 月 28 日开通，是深圳首条全自动运行线路。' },
    { id: 'line_10', name: '十线运营', desc: '同时运营 10 条不同线路的交路', target: 10, cur: s => { const m = {}; for (const r of s.routes) if (!r.closed) m[r.lineId] = 1; return Object.keys(m).length; }, trivia: '深圳地铁 14 号线（东部快线）2022 年 10 月 28 日开通，按 GoA4 全自动运行标准建设，列车最高时速 120 公里。' },
    { id: 'tasks_all', name: '蓝图完成', desc: '完成全部 ' + D.TASKS.length + ' 个铺轨任务', target: D.TASKS.length, cur: s => s.tasks.done.length, trivia: '深圳地铁 5 号线（环中线）一期（前海湾—黄贝岭）于 2011 年 6 月 22 日开通。' },
    { id: 'auto_first', name: '无人驾驶', desc: '投入首条无人驾驶车型的线路', target: 1, cur: s => (s.trains.some(t => { const m = MODEL[t.modelId]; return m && /无人驾驶/.test(m.name); }) ? 1 : 0), trivia: '2022 年开通的 12 号线、14 号线、16 号线及 6 号线支线均采用 GoA4 全自动驾驶技术。' },
    { id: 'long_first', name: '八节长编', desc: '投入首列 8 节长编组列车', target: 1, cur: s => (s.routes.some(r => r.consist === 'long') ? 1 : 0), trivia: '深圳地铁 20 号线首次采用 A 型 8 节编组全自动驾驶列车，最高运行时速 120 公里。' },
    { id: 'models_all', name: '车型图鉴', desc: '让全部 ' + D.TRAINS.length + ' 种车型都投入运营', target: D.TRAINS.length, cur: s => { const m = {}; for (const t of s.trains) m[t.modelId] = 1; return Object.keys(m).length; }, trivia: '深圳地铁各线路采用 A 型、B 型车混编运行，11 号线、14 号线等快线采用 8 节编组 A 型车。' },
    { id: 'st_first', name: '首班快车', desc: '首次开行区间快车', target: 1, cur: s => s.achv.stats.stTotal, trivia: '深圳地铁 1 号线 2011 年 6 月 15 日开通深大至机场东段，把南山科技园与深圳机场连了起来。' },
    { id: 'st_100', name: '百班快车', desc: '累计开行 100 班区间快车', target: 100, cur: s => s.achv.stats.stTotal, trivia: '深圳地铁 8 号线（盐田线）开往盐田海滨片区，终点站小梅沙是地铁直达的海滨之一。' },
    { id: 'streak_7', name: '准点七日', desc: '连续 7 天晚点率低于 2%', target: 7, cur: s => s.achv.stats.noLateStreak, trivia: '深圳地铁 3 号线（龙岗线）一期（双龙—草埔）于 2010 年 12 月 28 日开通。' },
    { id: 'streak_30', name: '准点满月', desc: '连续 30 天晚点率低于 2%', target: 30, cur: s => s.achv.stats.noLateStreak, trivia: '2020 年 8 月 18 日，深圳地铁 6 号线与 10 号线同日开通试运营。' },
    { id: 'sat_7', name: '口碑七日', desc: '连续 7 天满意度不低于 92%', target: 7, cur: s => s.achv.stats.satStreak, trivia: '深圳地铁 2 号线（蛇口线）2010 年 12 月 28 日开通赤湾至世界之窗段。' },
    { id: 'station_100k', name: '超级车站', desc: '单站单日运走 10 万人次', target: 100000, cur: s => s.achv.stats.bestStationServed, trivia: '2026 年深圳地铁日均客运量约 1000 万人次，暑运高峰单日可破 1000 万。' },
    { id: 'build_120', name: '时速 120', desc: '建成 1 段 120 km/h 标准的区间', target: 1, cur: s => { for (const id in s.segs) { const g = s.segs[id]; if (g.built && g.grade >= 120) return 1; } return 0; }, trivia: '深圳地铁 11 号线、14 号线与 20 号线的最高运行速度为 120 公里/小时，高于多数市区线路的 80 公里/小时。' },
    { id: 'expand_50', name: '扩建大师', desc: '累计扩建站台 50 次', target: 50, cur: s => s.achv.stats.expandTotal, trivia: '车公庙站是深圳地铁 1、7、9、11 号线的换乘枢纽，地下四层集约布置在深南大道之下。' },
    { id: 'year_1', name: '运营满周岁', desc: '连续运营满 365 天', target: 366, cur: s => s.day, trivia: '2004 年 12 月 28 日通车当天，开站前一个半小时，等车长龙绵延近千米，2 万余名市民见证了第一列列车。' },
    { id: 'cash_100m', name: '亿级资金', desc: '资金达到 ¥1 亿', target: 100000000, cur: s => s.cash, trivia: '2004 年 12 月 28 日开通至今，深圳地铁已从「十字」线网成长为覆盖全市的密集轨道网络。' },
    { id: 'ticket_10', name: '服务之星', desc: '累计妥善处置 10 条乘客诉求', target: 10, cur: s => (s.achv && s.achv.stats ? s.achv.stats.resolvedTickets : 0), trivia: '深圳地铁自 2018 年起在车站推行「服务之星」评选，以乘客满意度与现场处置效率为主要依据。' },
    { id: 'ticket_sat', name: '口碑回访', desc: '处置回访时满意度达到 95%', target: 1, cur: s => (s.achv && s.achv.stats && s.achv.stats.bestResolvedSat >= 95 ? 1 : 0), trivia: '深圳地铁多条线路在站台与车厢设置乘客意见二维码，建议可直达运营服务热线与站务处置流程。' },
  ];
  const CITY_ACHV_TRIVIA = D.ACHV_TRIVIA || (D.ACHV_DEFS || []).map(x => x && x.trivia) || [];
  const CITY_NAME = (D.CITY && D.CITY.name) || '深圳';
  const ACHV_DEFS = BASE_ACHV_DEFS.map((a, i) => Object.assign({}, a, {
    desc: a.desc.replace('深圳地铁', CITY_NAME + '地铁'),
    trivia: CITY_ACHV_TRIVIA[i] || a.trivia,
  }));
  const ACHV_BY_ID = {}; ACHV_DEFS.forEach(a => { ACHV_BY_ID[a.id] = a; });
  // 各小时方向耦合强度（0–23 时；6–10 时为早高峰，16–21 时为晚高峰）
  const MORNING_W = [0, 0, 0, 0, 0, 0.08, 0.45, 0.95, 1, 0.72, 0.25, 0.05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const EVENING_W = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.08, 0.45, 0.92, 1, 0.8, 0.42, 0.15, 0.04, 0];
  const PROFILE = {};
  (function buildProfiles() {
    for (const n in DEF) {
      const t = String(DEF[n].type || '').split(',');
      const has = k => t.indexOf(k) >= 0;
      const home = Math.min(1.2, (has('res') ? 1.0 : 0) + (has('hub') ? 0.35 : 0) + (has('com') ? 0.25 : 0) + (has('cbd') ? 0.08 : 0));
      const job = Math.min(1.2, (has('cbd') ? 1.0 : 0) + (has('com') ? 0.75 : 0) + (has('hub') ? 0.5 : 0) + (has('res') ? 0.08 : 0));
      const resCore = has('res') ? 1 : 0, cbdCore = has('cbd') ? 1 : 0;
      PROFILE[n] = {
        home, job, resCore, cbdCore,
        mo: Math.max(0.08, 1 + 1.15 * home - 0.95 * cbdCore), // 早高峰出发强度：居住区高、CBD 低
        eo: Math.max(0.08, 1 + 1.15 * job - 0.65 * resCore),  // 晚高峰出发强度：就业区高、纯居住区低
        md: Math.max(0.18, 1 + 1.35 * job - 0.55 * resCore),  // 早高峰目的地吸引：就业区高
        ed: Math.max(0.15, 0.45 + 1.55 * resCore + 0.55 * home - 0.25 * cbdCore), // 晚高峰目的地吸引：纯居住区高、商办枢纽低
        avg: 1,
      };
    }
    // 按小时曲线做日加权归一：潮汐只改变方向与时段分布，不改变各站全天总量
    for (const n in PROFILE) {
      const p = PROFILE[n]; let num = 0, den = 0;
      for (let h = 0; h < 24; h++) { const w = P.hourlyCurve[h] || 0; num += (1 + (p.mo - 1) * (MORNING_W[h] || 0) + (p.eo - 1) * (EVENING_W[h] || 0)) * w; den += w; }
      p.avg = (num / (den || 1)) || 1;
    }
  })();
  const K = keys || {};
  const SAVE_KEY = K.main || 'pmetro.save.v1';
  const SAVE_BACKUP_KEY = K.backup || 'pmetro.save.backup';
  const SAVE_CORRUPT_KEY = K.corrupt || 'pmetro.save.corrupt';
  const SAVE_SNAP_KEYS = K.snaps || ['pmetro.save.snap1', 'pmetro.save.snap2', 'pmetro.save.snap3'];
  // 存档“进度等级”：已铺通区间数 → 天数 → 保存时间。
  // 只以不可回退的建设/日历进度作单调保护：空新档/半截档不能覆盖更完整的进度，
  // 而玩家主动关线、减车等正常操作（区间数与天数不变、保存时间更新）仍可正常保存。
  function saveRank(raw) {
    try {
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!o || !o.state || typeof o.state !== 'object') return [-1, -1, -1];
      const s = o.state;
      let built = 0;
      if (s.segs && typeof s.segs === 'object') { for (const k in s.segs) { if (s.segs[k] && s.segs[k].built) built++; } }
      return [built, Math.max(1, Math.round(Number(s.day) || 1)), Number(o.savedAt) || 0];
    } catch (e) { return [-1, -1, -1]; }
  }
  function rankCmp(a, b) { for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return a[i] - b[i]; } return 0; }

  class MinHeap {
    constructor() { this.a = []; }
    size() { return this.a.length; }
    push(d, k) { const a = this.a; a.push([d, k]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; const t = a[p]; a[p] = a[i]; a[i] = t; i = p; } }
    pop() { const a = this.a; const top = a[0]; const last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = i * 2 + 1, r = l + 1, m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; const t = a[m]; a[m] = a[i]; a[i] = t; i = m; } } return top; }
  }

  class MetroSim {
    constructor(opts) {
      opts = opts || {};
      this.build = '2026-12-30k';
      this.cityId = (D.CITY && D.CITY.id) || 'sz';
      this.cityName = (D.CITY && D.CITY.name) || '深圳';
      this.speed = 1; this.paused = false; this._saveBroken = false; this._allowDowngrade = false;
      const raw = opts.loadSave === false ? null : this._readStore();
      this._loadInfo = 'none'; this._savedAt = 0;
      this.reset(true);
      const candidates = [];
      if (raw) candidates.push(['main', raw]);
      const bk = opts.loadSave === false ? null : this._readStore(SAVE_BACKUP_KEY);
      if (bk) candidates.push(['backup', bk]);
      if (opts.loadSave !== false) for (const k of SAVE_SNAP_KEYS) { const sv = this._readStore(k); if (sv) candidates.push([k, sv]); }
      candidates.sort((a, b) => rankCmp(saveRank(b[1]), saveRank(a[1])));
      let ok = false;
      for (const [tag, txt] of candidates) {
        try { this.loadState(txt); ok = true; this._loadInfo = tag; break; } catch (e) { console.warn('存档读取失败，尝试下一份', tag, e); }
      }
      if (candidates.length && !ok) {
        this._loadInfo = 'corrupt';
        // 全部读不出：保留损坏现场，先以新档启动，不覆盖既有备份/快照
        try { const ls = this._store(); if (ls) ls.setItem(SAVE_CORRUPT_KEY, String(raw).slice(0, 200000)); } catch (e3) {}
        this.reset(true);
      }
      // 启动时不主动写盘：避免空新档或落后档覆盖已有的更好快照（IDB 恢复由上层在启动核对后写入）
      if (!opts.skipInitialSave && (!ok || this._loadInfo !== 'main')) this._saveStore();
    }

    /* ---------------- 初始状态 ---------------- */
    reset(skipSave) {
      this.day = 1; this.dayTime = 0; this.simTime = 0;
      this.cash = P.initialCash; this.sat = 100;
      this.routes = []; this.trains = []; this.routeById = {}; this.trainById = {};
      this.stations = {};
      for (const n in DEF) {
        const d = DEF[n];
        this.stations[n] = { built: false, platforms: P.initPlatforms[d.tier], waiting: 0, groups: {}, gkm: {}, dests: [], served: 0, generated: 0, denied: 0, dayGen: 0, dayServed: 0, expanded: 0, dayPeak: 0, lastPeak: 0 };
      }
      this.segs = {};
      for (const id in SEGDEF) {
        const d = SEGDEF[id]; const L = LINE[d.line];
        this.segs[id] = { id, line: d.line, i: d.i, a: d.a, b: d.b, km: d.km, built: false, building: false, progress: 0, grade: L.vmax, buildDur: 0, limit: 0, closed: false };
      }
      this.tasks = { done: [], current: D.TASKS[0].id };
      this.today = this._blankToday();
      this.history = []; this.cumulative = 0; this.hourly = new Array(24).fill(0);
      this.yearStats = this._blankYear(P.startYear || 2026); this.lastAnnual = null;
      this.counters = { route: 1, train: 1, event: 1, mail: 1 };
      this.settings = { dailyReport: true, oldPlayer: false, muted: false, sfx: true, waitBadge: true, heatMap: true, mapBase: 'road', tracks: [true, false, false, false, false, false], musicTrack: 0, weatherMode: 'random', weatherFx: true, weatherSfx: true };
      this.lastReport = null; this._satT = -1;
      this._builtList = []; this._builtKm = 0; this._building = new Set(); this._shareHour = -1;
      const firstLine = D.LINES[0];
      this.buildDir = {}; this.buildDir[firstLine.id] = 1;
      this._buildDone(firstLine.id + ':0', true);
      this.stations[D.CITY.startStation || firstLine.stations[0]].built = true; this.stations[firstLine.stations[1]].built = true;
      this.tasks.current = D.TASKS[0].id;
      this._rebuildCaches();
      this.recomputeNetwork();
      this.sat = 100;
      // P0/P1 状态：成就 / 评级 / 城市事件 / 乘客来信 / 每日任务
      this.achv = this._blankAchv();
      this.ratings = { weeks: [], months: [] };
      this.events = this._blankEvents();
      this.mail = this._blankMail();
      this.lastWeekly = null; this.lastMonthly = null; this.daily = null;
      this._dailyT = -1; this._holiDay = -1; this._holiCache = null; this._pendingRatingBonus = 0;
      this._ticketT = -1e9; this._ticketCheckT = -1e9;
      this.realClock = 0; // 真实经过秒数：与游戏倍速解耦，用于消息产出限速
      this._newDaily(1);
      this._checkAchievements();
      this._weatherNotices = []; this._mailNotices = []; this._ticketNotices = [];
      this.weather = this._makeWeather('clear', { dur: 4 * 3600, source: 'random' });
      if (!skipSave) { this._allowDowngrade = true; this._saveStore(); this._allowDowngrade = false; }
    }

    _blankToday() {
      return { day: this.day, boarded: 0, alighted: 0, revenue: 0, cost: 0, transferred: 0, denied: 0, generated: 0, subsidy: 0, invest: 0, crowbad: 0, maxCrowd: 0, buildDone: 0, expand: 0, stDepart: 0, dailyReward: 0, ticketsDone: 0 };
    }
    _blankAchv() {
      return { unlocked: {}, stats: { bestBoarded: 0, bestStationServed: 0, bestRevenue: 0, bestProfit: 0, noLateStreak: 0, satStreak: 0, stTotal: 0, expandTotal: 0, buildTotal: 0, firstRunDay: 0, resolvedTickets: 0, bestResolvedSat: 0 } };
    }
    _blankEvents() { return { active: [], log: [], nextDay: 2, nextAt: 3600, seed: 20260101 }; }
    _blankMail() { return { feed: [], unread: 0, lastByKey: {}, lastAutoAt: -1e9, lastAutoReal: -1e9, lastTicketReal: -1e9, tickets: [], stats: { created: 0, resolved: 0, overdue: 0 }, seq: 1 }; }
    _blankYear(year) {
      return { year: year, days: 0, boarded: 0, alighted: 0, generated: 0, denied: 0, revenue: 0, cost: 0, subsidy: 0, invest: 0, satSum: 0, peakBoard: 0, peakDay: 0, peakDate: '' };
    }

    /* ---------------- 基础查询 ---------------- */
    line(id) { return LINE[id]; }
    model(id) { return MODEL[id]; }
    route(id) { return this.routeById[id]; }
    station(name) { return this.stations[name]; }
    stationDef(name) { return DEF[name]; }
    segDef(id) { return SEGDEF[id] || null; }
    capOf(name) { const st = this.stations[name]; return st.platforms * P.capPerPlatform[DEF[name].tier]; }
    platformExpandCost(name) {
      const st = this.stations[name]; const d = DEF[name];
      const cap = { normal: 800000, interchange: 2000000, hub: 5000000 }[d.tier] || 5000000;
      return Math.min(cap, Math.round(P.platformCost[d.tier] * Math.pow(P.platformGrowth, Math.max(0, st.platforms - P.initPlatforms[d.tier]))));
    }
    isServiceTime() { return this.dayTime < 64800; }
    clockSec() { return (21600 + this.dayTime) % 86400; }
    // 运营日时刻（秒）：04:00 前算作运营日的 24:xx，用于跨零点比较末班经过时刻
    serviceSec() { const c = this.clockSec(); return c < 14400 ? c + 86400 : c; }
    clockString() { const s = Math.floor(this.clockSec()); return String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0'); }
    /* 日历：第 1 天 = 2026-01-01（赛历按公历，2026 年共 365 天） */
    dateParts(day) {
      const t = Date.UTC(P.startYear || 2026, 0, 1) + (Math.max(1, Math.floor(day || 1)) - 1) * 86400000;
      const d = new Date(t);
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay() };
    }
    dateString(day) { const p = this.dateParts(day); return p.y + '-' + String(p.m).padStart(2, '0') + '-' + String(p.d).padStart(2, '0'); }
    dateLabel(day) { const p = this.dateParts(day); return this.dateString(day) + ' 周' + ['日', '一', '二', '三', '四', '五', '六'][p.wd]; }
    hhmm(sec) { sec = ((sec % 86400) + 86400) % 86400; return String(Math.floor(sec / 3600)).padStart(2, '0') + ':' + String(Math.floor(sec % 3600 / 60)).padStart(2, '0'); }
    /* 运营时间：各线按本城工作日首末班（data.js 的 op，out = 首站→末站方向，in = 末站→首站方向） */
    lineOp(lineId, dir) {
      const L = LINE[lineId]; const op = L && L.op;
      if (!op) return [21600, 86400];
      return dir < 0 ? op.in : op.out;
    }
    inService(lineId, dir) {
      const c = this.clockSec(); const w = this.lineOp(lineId, dir);
      return c >= w[0] && c <= w[1];
    }
    waitNextService(lineId, dir) {
      const c = this.clockSec(); const w = this.lineOp(lineId, dir);
      if (c >= w[0] && c <= w[1]) return 0;
      return c < w[0] ? (w[0] - c) : (86400 - c + w[0]);
    }
    // 线路当前是否在运营（任一方向在窗口内，或末班后 25 分钟内仍有列车在途）
    lineStatus(lineId) {
      const op = (LINE[lineId] || {}).op;
      const c = this.clockSec();
      if (!op) return { open: true, tail: false, first: 21600, last: 86400, clock: c };
      const open = (c >= op.out[0] && c <= op.out[1]) || (c >= op.in[0] && c <= op.in[1]);
      const last = Math.max(op.out[1], op.in[1]);
      const tail = !open && c > last && c <= last + 1500;
      return { open, tail, first: Math.min(op.out[0], op.in[0]), last, clock: c };
    }
    // 车站当前是否处于运营时段（首班经过前 / 末班经过后为已收车）
    stationService(name) {
      const st = this.stations[name];
      if (!st || st._openAt == null || st._closeAt == null) return { open: false, first: null, last: null };
      const svc = this.serviceSec();
      return { open: svc >= st._openAt - 1e-6 && svc <= st._closeAt, first: st._openAt, last: st._closeAt };
    }
    trainPrice(modelId, consist) { const m = MODEL[modelId]; return Math.round(m.price * (consist === 'long' ? LONG_FACTOR : 1)); }
    trainCapacityBy(modelId, consist) { const m = MODEL[modelId]; return Math.round(m.capacity * (consist === 'long' ? LONG_FACTOR : 1)); }
    trainCapacity(route) { return this.trainCapacityBy(route.modelId, route.consist); }
    modelUnlocked(modelId) { const m = MODEL[modelId]; if (!m) return false; return this.settings.oldPlayer || !m.unlockTask || this.tasks.done.indexOf(m.unlockTask) >= 0; }
    completedTasks() { return this.tasks.done; }
    task(id) { return TASK[id]; }
    taskDone(id) { return this.tasks.done.indexOf(id) >= 0; }
    segTravelSec(seg) {
      const L = LINE[seg.line];
      const v = Math.min(seg.grade || L.vmax, L.vmax, seg.limit || 999);
      return Math.max(12, seg.km / (v * 0.72) * 3600);
    }
    routeSpeed(route) {
      const L = LINE[route.lineId]; let vmax = 0;
      for (let i = route.fromIdx; i < route.toIdx; i++) { const s = this.segs[route.lineId + ':' + i]; vmax = Math.max(vmax, Math.min(s.grade || L.vmax, L.vmax, s.limit || 999)); }
      return vmax || L.vmax;
    }

    _rebuildCaches() {
      this._builtList = []; let km = 0; this._building = new Set();
      for (const n in this.stations) if (this.stations[n].built) this._builtList.push(n);
      for (const id in this.segs) { const sg = this.segs[id]; if (sg.built) km += sg.km; if (sg.building) this._building.add(id); }
      this._builtKm = km;
      // 各站所属线路的合并运营时段（最早首班 ~ 最晚末班），用于限定客流生成时间
      for (const n in this.stations) {
        const st = this.stations[n]; const ls = (DEF[n] && DEF[n].lines) || []; let f = 1e9, l = -1;
        for (const lid of ls) { const op = LINE[lid] && LINE[lid].op; if (!op) continue; for (const w of [op.out, op.in]) { if (w[0] < f) f = w[0]; if (w[1] > l) l = w[1]; } }
        st._opFirst = f === 1e9 ? 21600 : f; st._opLast = l < 0 ? 82800 : l;
      }
    }

    /* ---------------- 网络 / 路径 / 去向 ---------------- */
    // 已通车范围：被未关闭交路覆盖的区间 + 交路实际停靠的站；未通车的站/区间不产生也不吸引客流
    _servedIndex() {
      const stops = {}, segs = {};
      for (const r of this.routes) {
        if (r.closed) continue;
        const L = LINE[r.lineId]; if (!L) continue;
        if (!r._stopSet) this._buildStops(r);
        for (const i of r._stops) stops[L.stations[i]] = 1;
        for (let i = r.fromIdx; i < r.toIdx; i++) segs[r.lineId + ':' + i] = 1;
      }
      return { stops, segs };
    }
    recomputeNetwork() {
      const served = this._servedIndex(); this._served = served;
      const names = this._builtList || [];
      const idOf = {}; names.forEach((n, i) => { idOf[n] = i; });
      const N = names.length; const adj = new Array(N); for (let i = 0; i < N; i++) adj[i] = [];
      const pair = new Map();
      for (const id in this.segs) {
        const sg = this.segs[id]; if (!sg.built || sg.closed || !served.segs[id]) continue;
        const ia = idOf[sg.a], ib = idOf[sg.b]; if (ia === undefined || ib === undefined) continue;
        const li = LINEIDX[sg.line]; const sec = this.segTravelSec(sg);
        adj[ia].push({ to: ib, li, line: sg.line, sec, km: sg.km });
        adj[ib].push({ to: ia, li, line: sg.line, sec, km: sg.km });
        pair.set((ia * 512 + ib) * 32 + li, sg.km); pair.set((ib * 512 + ia) * 32 + li, sg.km);
      }
      const net = { names, adj, pair };
      this._net = net;
      for (let oi = 0; oi < N; oi++) {
        const st = this.stations[names[oi]];
        if (!served.stops[names[oi]]) {
          // 未通车/无交路停靠：清空候车与去向，不参与客流
          st.dests = []; st._wHour = -1; st._shares = null; st._originF = 1;
          st.waiting = 0; st.groups = {}; st.gkm = {};
          continue;
        }
        st.dests = this._computeDests(oi, net);
        st._wHour = -1; st._shares = null; st._originF = 1;
        const valid = {}; st.dests.forEach(d => { valid[d.name] = 1; });
        let sum = 0;
        for (const k in st.groups) { if (valid[k]) sum += st.groups[k]; else { delete st.groups[k]; if (st.gkm) delete st.gkm[k]; } }
        if (st.gkm) for (const k in st.gkm) if (!valid[k] || !st.groups[k]) delete st.gkm[k];
        st.waiting = sum;
      }
      this._shareHour = -1;
      this._rebuildServiceWindows();
    }
    // 每个站各线路、各方向的首班/末班经过时刻（按当前交路与站距推算，运营日秒制）
    _rebuildServiceWindows() {
      const win = {};
      const put = (name, lineId, dir, tFirst, tLast) => {
        let w = win[name] || (win[name] = { byDir: {}, first: Infinity, last: -1 });
        const key = lineId + '|' + dir; const cur = w.byDir[key];
        if (!cur) w.byDir[key] = { first: tFirst, last: tLast };
        else { if (tFirst < cur.first) cur.first = tFirst; if (tLast > cur.last) cur.last = tLast; }
        if (tFirst < w.first) w.first = tFirst;
        if (tLast > w.last) w.last = tLast;
      };
      for (const r of this.routes) {
        if (r.closed) continue;
        const L = LINE[r.lineId]; if (!L) continue;
        if (!r._stopSet) this._buildStops(r);
        const stops = r._stops || []; if (stops.length < 2) continue;
        const outW = (L.op && L.op.out) || [21600, 86400], inW = (L.op && L.op.in) || [21600, 86400];
        let t = 0;
        for (let k = 0; k < stops.length; k++) {
          const s = stops[k];
          if (k > 0) {
            const prev = stops[k - 1];
            for (let i = prev; i < s; i++) t += this.segTravelSec(this.segs[r.lineId + ':' + i]);
            t += P.dwellBaseSec;
          }
          put(L.stations[s], r.lineId, 1, outW[0] + t, outW[1] + t);
        }
        t = 0;
        for (let k = stops.length - 1; k >= 0; k--) {
          const s = stops[k];
          if (k < stops.length - 1) {
            const prev = stops[k + 1];
            for (let i = s; i < prev; i++) t += this.segTravelSec(this.segs[r.lineId + ':' + i]);
            t += P.dwellBaseSec;
          }
          put(L.stations[s], r.lineId, -1, inW[0] + t, inW[1] + t);
        }
      }
      this._win = win;
      for (const n in this.stations) {
        const st = this.stations[n]; const w = win[n];
        st._byDir = w ? w.byDir : null;
        st._openAt = w ? w.first : null;
        st._closeAt = w ? w.last : null;
      }
    }
    // 按当前小时刷新各站出发强度与去向份额（早/晚高峰方向不同）
    _refreshHourShares(hour) {
      const m = MORNING_W[hour] || 0, e = EVENING_W[hour] || 0;
      for (const n of this._builtList) {
        const st = this.stations[n]; const ds = st.dests; if (!ds || !ds.length) continue;
        const p = PROFILE[n];
        st._originF = Math.max(0.05, (1 + (p.mo - 1) * m + (p.eo - 1) * e) / p.avg);
        const sc = []; let tot = 0;
        for (const d of ds) {
          const q = d.prof || PROFILE[d.name];
          const attr = Math.max(0.15, 1 + (q.md - 1) * m + (q.ed - 1) * e);
          const v = Math.max(1e-6, (d.weight || 1) * attr / (1 + d.time / 1800));
          sc.push(v); tot += v;
        }
        st._shares = sc.map(v => v / tot);
        for (let i = 0; i < ds.length; i++) ds[i].share = st._shares[i];
      }
      this._shareHour = hour;
    }

    _computeDests(oi, net) {
      const { names, adj, pair } = net; const N = names.length; const S = N * 32;
      const dist = new Float64Array(S); dist.fill(Infinity);
      const prev = new Int32Array(S); prev.fill(-3);
      const best = new Float64Array(N); best.fill(Infinity);
      const bestS = new Int32Array(N); bestS.fill(-1);
      const hd = [], hs = [];
      const push = (d, s) => {
        let i = hd.length; hd.push(d); hs.push(s);
        while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= d) break; hd[i] = hd[p]; hs[i] = hs[p]; i = p; }
        hd[i] = d; hs[i] = s;
      };
      const pop = () => {
        const d0 = hd[0], s0 = hs[0]; const ld = hd.pop(), ls = hs.pop(); const n = hd.length;
        if (n) {
          let i = 0;
          for (;;) {
            let l = i * 2 + 1, r = l + 1, m = i;
            if (l < n && hd[l] < ld) m = l;
            if (r < n && (m === i ? hd[r] < ld : hd[r] < hd[m])) m = r;
            if (m === i) break;
            hd[i] = hd[m]; hs[i] = hs[m]; i = m;
          }
          hd[i] = ld; hs[i] = ls;
        }
        return [d0, s0];
      };
      for (const e of adj[oi]) {
        const s = (e.to << 5) | e.li;
        if (e.sec < dist[s]) { dist[s] = e.sec; prev[s] = -2; push(e.sec, s); }
      }
      while (hd.length) {
        const it = pop(); const d = it[0], s = it[1];
        if (d > dist[s]) continue;
        const si = s >> 5;
        if (best[si] === Infinity) { best[si] = d; bestS[si] = s; }
        const L = s & 31; const list = adj[si];
        for (const e of list) {
          const nd = d + e.sec + (e.li !== L ? P.transferSec : 0);
          const ns = (e.to << 5) | e.li;
          if (nd < dist[ns]) { dist[ns] = nd; prev[ns] = s; push(nd, ns); }
        }
      }
      const cands = [];
      const srvd = this._served && this._served.stops;
      for (let si = 0; si < N; si++) {
        if (si === oi || best[si] === Infinity || best[si] > 7200) continue;
        const nm = names[si]; if (srvd && !srvd[nm]) continue;
        const wgt = DEF[nm].weight; const pr = PROFILE[nm];
        const near = 1 + best[si] / 1800;
        cands.push({ si, name: nm, time: best[si], wgt, base: wgt / near, job: wgt * pr.md / near, home: wgt * pr.ed / near });
      }
      const pick = (key, k) => cands.slice().sort((a, b) => b[key] - a[key]).slice(0, k);
      const chosen = [];
      const add = arr => { for (const c of arr) { if (!chosen.some(x => x.si === c.si)) chosen.push(c); } };
      add(pick('base', 2)); add(pick('job', 3)); add(pick('home', 3));
      if (chosen.length > 7) chosen.sort((a, b) => Math.max(b.base, b.job, b.home) - Math.max(a.base, a.job, a.home)).splice(7);
      const sumBase = chosen.reduce((acc, c) => acc + c.base, 0) || 1;
      return chosen.map(c => {
        const steps = []; let st = bestS[c.si]; let guard = 0;
        while (st >= 0 && guard++ < 400) {
          const fromState = prev[st]; const toIdx = st >> 5, li = st & 31;
          const fromIdx = fromState === -2 ? oi : (fromState >> 5);
          const km = pair.get((fromIdx * 512 + toIdx) * 32 + li) || 0;
          steps.unshift({ toIdx, line: LINELIST[li], km });
          if (fromState === -2) break; st = fromState;
        }
        const path = [{ name: names[oi], line: null }]; const edges = [];
        for (const stp of steps) { path.push({ name: names[stp.toIdx], line: stp.line }); edges.push({ line: stp.line, km: stp.km }); }
        const ed0 = edges[0]; const L0 = LINE[ed0.line];
        const step0 = L0 ? (L0.stations.indexOf(path[1].name) - L0.stations.indexOf(names[oi])) : 1;
        return { name: c.name, time: c.time, w: c.base, weight: c.wgt, prof: PROFILE[c.name], share: c.base / sumBase, path, edges, dest: c.name, _line: ed0.line, _dir: step0 > 0 ? 1 : -1 };
      });
    }

    /* ---------------- 建设 ---------------- */
    seg(id) { return this.segs[id]; }
    // 某条线当前在建的区间（同一条线同一时刻只允许 1 段在建，严格逐站依次推进）
    lineBuildingSeg(lineId) {
      for (const id in this.segs) { const sg = this.segs[id]; if (sg.line === lineId && sg.building) return sg; }
      return null;
    }
    setBuildDir(lineId, dir) {
      dir = Number(dir) === -1 ? -1 : 1;
      if (!LINE[lineId]) return { ok: false, msg: '线路不存在' };
      this.buildDir = this.buildDir || {};
      this.buildDir[lineId] = dir;
      return { ok: true, dir };
    }
    // 默认推进方向：优先沿用存档/已选方向；新线优先朝当前任务未铺段方向延伸，否则往站序增大方向
    _defaultBuildDir(lineId) {
      if (this.buildDir && (this.buildDir[lineId] === 1 || this.buildDir[lineId] === -1)) return this.buildDir[lineId];
      const L = LINE[lineId]; let dir = 1;
      const curT = (this.tasks && this.tasks.current) ? TASK[this.tasks.current] : null;
      let t = (curT && curT.segs.some(id => SEGDEF[id] && SEGDEF[id].line === lineId && this.segs[id] && !this.segs[id].built)) ? curT
        : D.TASKS.find(tt => tt.segs.some(id => SEGDEF[id] && SEGDEF[id].line === lineId && this.segs[id] && !this.segs[id].built));
      if (t) {
        let sum = 0, cnt = 0;
        for (const id of t.segs) { const d = SEGDEF[id]; if (d && d.line === lineId && this.segs[id] && !this.segs[id].built) { sum += d.i + 0.5; cnt++; } }
        if (cnt) {
          const center = sum / cnt;
          // 找距任务目标最近的已建换乘站作为锚点
          let bestAnchor = -1, bestDist = 1e9;
          for (let i = 0; i < L.stations.length; i++) {
            if (!this.stations[L.stations[i]].built) continue;
            const dist = Math.abs(i - center);
            if (dist < bestDist) { bestDist = dist; bestAnchor = i; }
          }
          if (bestAnchor >= 0) { if (center > bestAnchor + 0.1) dir = 1; else if (center < bestAnchor - 0.1) dir = -1; }
        }
      }
      return dir; // 纯函数不写盘：避免只读预览把未开工线路的方向提前固化
    }
    // 计算某条线在当前方向下的唯一「下一站」候选（不同线可并行，同一条线绝不同时放出两段）
    _nextBuildForLine(lineId, dir) {
      const L = LINE[lineId]; if (!L) return null;
      if (this.lineBuildingSeg(lineId)) return null; // 本线有在建段：完工后再开放下一站
      if (!this._builtRuns) return null;
      const n = L.stations.length;
      const runs = this._builtRuns(lineId); // [{a,b}] 站序号连续已铺通区间
      const dirs = dir === -1 ? [-1, 1] : [1, -1];
      for (const dd of dirs) {
        let found = null;
        if (runs.length) {
          if (dd === 1) {
            const run = runs[runs.length - 1]; let k = run.b;
            while (k < n - 1 && this.segs[lineId + ':' + k] && this.segs[lineId + ':' + k].built) k++;
            if (k >= 0 && k < n - 1) {
              const sg = this.segs[lineId + ':' + k];
              if (sg && !sg.built && !sg.building && !sg.closed) found = { seg: sg, dir: 1, anchorIdx: k, nextIdx: k + 1 };
            }
          } else {
            const run = runs[0]; let k = run.a - 1;
            while (k >= 0 && this.segs[lineId + ':' + k] && this.segs[lineId + ':' + k].built) k--;
            if (k >= 0 && k < n - 1) {
              const sg = this.segs[lineId + ':' + k];
              if (sg && !sg.built && !sg.building && !sg.closed) found = { seg: sg, dir: -1, anchorIdx: k + 1, nextIdx: k };
            }
          }
        } else {
          // 本线尚未铺通任何轨道（但可能有换乘站已由其他线建好）：从已建站向指定方向引出第 1 段
          let bestScore = 1e18;
          for (let k = 0; k < n - 1; k++) {
            const sg = this.segs[lineId + ':' + k];
            if (!sg || sg.built || sg.building || sg.closed) continue;
            const anchorIdx = dd === 1 ? k : k + 1, nextIdx = dd === 1 ? k + 1 : k;
            if (!this.stations[L.stations[anchorIdx]].built) continue;
            // 优先新建未建站，其次靠近线路任务目标
            let score = this.stations[L.stations[nextIdx]].built ? 1000 : 0;
            score += Math.abs(nextIdx - (dd === 1 ? n : 0)) * 0.001 + k * 0.0001;
            if (score < bestScore) { bestScore = score; found = { seg: sg, dir: dd, anchorIdx, nextIdx }; }
          }
        }
        if (found) return found; // 当前方向已到终点时，自动回退到另一端反向延伸
      }
      return null;
    }
    // 建设面板与引擎共用的单线建设状态
    buildLineInfo(lineId) {
      const L = LINE[lineId]; if (!L) return null;
      this.buildDir = this.buildDir || {};
      const dir = this._defaultBuildDir(lineId);
      const info = this._nextBuildForLine(lineId, dir);
      if (info && this.buildDir[lineId] === 1 || info && this.buildDir[lineId] === -1) {
        if (this.buildDir[lineId] !== info.dir) this.buildDir[lineId] = info.dir; // 已开工线路到终点自动折返时同步标记
      }
      const effDir = info ? info.dir : (this.buildDir[lineId] || dir);
      const t0 = L.stations[0], t1 = L.stations[L.stations.length - 1];
      return {
        lineId, lineName: L.name, dir: effDir, busy: !!this.lineBuildingSeg(lineId), building: this.lineBuildingSeg(lineId),
        seg: info ? info.seg : null, anchorName: info ? L.stations[info.anchorIdx] : null, nextName: info ? L.stations[info.nextIdx] : null,
        dirLabel: effDir === -1 ? ('往 ' + t0 + ' 方向') : ('往 ' + t1 + ' 方向'),
        term0: t0, term1: t1,
        taskHint: this._lineTaskHint(lineId),
      };
    }
    _lineTaskHint(lineId) {
      const curT = (this.tasks && this.tasks.current) ? TASK[this.tasks.current] : null;
      const t = (curT && curT.segs.some(id => SEGDEF[id] && SEGDEF[id].line === lineId && this.segs[id] && !this.segs[id].built)) ? curT : null;
      return t ? { id: t.id, name: t.name, desc: t.desc } : null;
    }
    buildableSegs() {
      const out = [];
      for (const lid of LINELIST) {
        const info = this.buildLineInfo(lid);
        if (info && info.seg) out.push(info.seg);
      }
      return out;
    }
    // 全网车站建设总览：已建成 / 已通车 / 待通车 / 尚未建设 / 在建区间 / 当前可开工段数
    stationBuildStats() {
      const total = D.STATIONS_LIST.length;
      let built = 0, served = 0;
      for (const n in this.stations) {
        const st = this.stations[n]; if (!st.built) continue;
        built++;
        if (this._served && this._served.stops && this._served.stops[n]) served++;
      }
      let building = 0;
      for (const id in this.segs) if (this.segs[id].building) building++;
      let ready = 0;
      for (const L of D.LINES) { const info = this.buildLineInfo(L.id); if (info && info.seg) ready++; }
      return { total, built, served, waitOpen: built - served, unbuilt: Math.max(0, total - built), building, ready, pct: total ? built / total : 0 };
    }
    // 尚未建设的车站清单：按预计建站造价从高到低排序
    // 造价 = 可从已建成邻站延伸的相邻未建区间中最低者（无已建邻站时取全部相邻未建区间中最低者，按该线设计时速制式估算）
    // status：ready 当前可立即开工 / building 相邻区间在建（完工后通车）/ far 需先逐站延伸
    unbuiltStations() {
      const nextByStation = {};
      for (const L of D.LINES) {
        const info = this.buildLineInfo(L.id);
        if (info && info.seg && info.nextName) nextByStation[info.nextName] = { lineId: L.id, segId: info.seg.id };
      }
      const out = [];
      for (const n in this.stations) {
        if (this.stations[n].built) continue;
        const d = DEF[n]; const cands = [];
        for (const lid of (d.lines || [])) {
          const L = LINE[lid]; if (!L) continue;
          const idx = L.stations.indexOf(n); if (idx < 0) continue;
          for (const si of [idx - 1, idx]) {
            if (si < 0 || si >= L.segKm.length) continue;
            const sg = this.segs[lid + ':' + si]; if (!sg || sg.built || sg.closed) continue;
            const grade = L.vmax;
            const cost = Math.round(sg.km * (P.gradeCostWanPerKm[grade] || P.gradeCostWanPerKm[80]) * 10000);
            const nb = L.stations[si === idx ? idx + 1 : idx - 1];
            cands.push({
              segId: sg.id, lineId: lid, lineName: L.name, nick: L.nick, grade, km: sg.km, cost,
              from: nb, fromBuilt: !!(this.stations[nb] && this.stations[nb].built), building: !!sg.building,
            });
          }
        }
        if (!cands.length) continue;
        const reach = cands.filter(c => c.fromBuilt);
        const pool = reach.length ? reach : cands;
        const paid = pool.filter(c => c.cost > 0); // 数据里个别 0 里程区间造价为 0，报价优先取有效造价的相邻区间
        const best = (paid.length ? paid : pool).slice().sort((a, b) => a.cost - b.cost || a.km - b.km || (a.segId < b.segId ? -1 : a.segId > b.segId ? 1 : 0))[0];
        const bld = cands.find(c => c.building) || null;
        const ready = nextByStation[n] || null;
        out.push({
          name: n, tier: d.tier, weight: d.weight, lines: d.lines || [], price: best.cost, quote: best,
          building: bld ? { segId: bld.segId, lineName: bld.lineName, from: bld.from } : null,
          ready: ready ? { lineId: ready.lineId, segId: ready.segId } : null,
          status: ready ? 'ready' : bld ? 'building' : 'far',
        });
      }
      out.sort((a, b) => b.price - a.price || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      return out;
    }
    buildCost(segId, grade) {
      const s = this.segs[segId]; const g = grade || LINE[s.line].vmax;
      return Math.round(s.km * (P.gradeCostWanPerKm[g] || P.gradeCostWanPerKm[80]) * 10000);
    }
    gradesForLine(lineId) { const v = LINE[lineId].vmax; return [80, 100, 120, 160].filter(g => g <= v); }
    startBuild(segId, grade) {
      const s = this.segs[segId]; if (!s || s.built || s.building) return { ok: false, msg: '该区间已建成或在建' };
      const L = LINE[s.line]; grade = grade || L.vmax;
      if (this.gradesForLine(s.line).indexOf(grade) < 0) grade = L.vmax;
      if (!this.stations[s.a].built && !this.stations[s.b].built) return { ok: false, msg: '需从已铺通区间向相邻车站逐站延伸' };
      const busy = this.lineBuildingSeg(s.line);
      if (busy) return { ok: false, msg: L.name + ' 正在施工「' + busy.a + '—' + busy.b + '」，同一条线按顺序一站接一站建设，完工后即可开工下一站' };
      // 校验目标区间是否为本线当前方向（或反向换向后）的唯一下一站，杜绝跳站或从孤立换乘站同时分叉
      this.buildDir = this.buildDir || {};
      this._defaultBuildDir(s.line);
      let info = this._nextBuildForLine(s.line, this.buildDir[s.line]);
      if (!info || info.seg.id !== segId) {
        const otherDir = this.buildDir[s.line] === 1 ? -1 : 1;
        const alt = this._nextBuildForLine(s.line, otherDir);
        if (alt && alt.seg.id === segId) { info = alt; this.buildDir[s.line] = alt.dir; }
      }
      if (!info || info.seg.id !== segId) {
        const cur = this._nextBuildForLine(s.line, this.buildDir[s.line]);
        return { ok: false, msg: cur ? ('需依次逐站建设：本线下一段为「' + cur.seg.a + '—' + cur.seg.b + '」（可点换向调整延伸方向）') : '本线当前方向已无可延伸区间，请换向延伸另一端' };
      }
      this.buildDir[s.line] = info.dir;
      const cost = this.buildCost(segId, grade);
      if (this.cash < cost) return { ok: false, msg: '资金不足' };
      this.cash -= cost; this.today.invest += cost;
      s.building = true; s.progress = 0; s.grade = grade; s.buildDur = s.km / P.buildKmPerDay * 86400; if (!this._building) this._building = new Set(); this._building.add(segId);
      return { ok: true, cost, msg: '已开工 ' + L.name + ' ' + s.a + '—' + s.b + '（' + (info.dir === -1 ? '往 ' + L.stations[0] : '往 ' + L.stations[L.stations.length - 1]) + ' 方向）' };
    }
    _buildDone(segId, silent) {
      const s = this.segs[segId]; if (!s) return;
      s.built = true; s.building = false; s.progress = 1;
      const opened = [];
      for (const n of [s.a, s.b]) { if (!this.stations[n].built) { this.stations[n].built = true; opened.push(n); } }
      this._rebuildCaches();
      if (!silent) {
        this.recomputeNetwork(); this._checkTasks();
        if (this.today) this.today.buildDone = (this.today.buildDone || 0) + 1;
        if (this.achv && this.achv.stats) this.achv.stats.buildTotal++;
        const L = LINE[s.line];
        if (this._mail) this._mail('news', '【新站开通】' + L.name + '（' + L.nick + '）「' + s.a + '—' + s.b + '」区间建成' + (opened.length ? '，' + opened.join('、') + '站正式迎客！' : '，本线运力进一步提升。'), { key: 'build:' + segId, lineId: s.line });
      }
    }
    expandPlatform(name) {
      const st = this.stations[name]; const d = DEF[name];
      if (!st || !st.built) return { ok: false, msg: '车站尚未开通' };
      if (st.platforms >= P.maxPlatforms[d.tier]) return { ok: false, msg: '站台已达上限' };
      const cost = this.platformExpandCost(name);
      if (this.cash < cost) return { ok: false, msg: '资金不足' };
      this.cash -= cost; st.platforms++; st.expanded++; this.today.invest += cost;
      this.today.expand = (this.today.expand || 0) + 1;
      if (this.achv && this.achv.stats) this.achv.stats.expandTotal++;
      if (this._mail) this._mail('news', '【站台扩建】' + name + ' 站台扩建至 ' + st.platforms + ' 座，高峰时段可同时容纳更多列车折返与停靠。', { key: 'expand:' + name, station: name });
      return { ok: true, cost, msg: name + ' 站台扩至 ' + st.platforms + ' 座' };
    }

    /* ---------------- 任务 ---------------- */
    _checkTasks() {
      for (const t of D.TASKS) {
        if (this.tasks.done.indexOf(t.id) >= 0) continue;
        let ok = true;
        for (const id of t.segs) { if (!this.segs[id] || !this.segs[id].built) { ok = false; break; } }
        if (ok) {
          this.tasks.done.push(t.id); this.cash += t.reward; this.today.subsidy += t.reward;
          this._taskNotice = { id: t.id, name: t.name, reward: t.reward };
        }
      }
      const cur = D.TASKS.find(t => this.tasks.done.indexOf(t.id) < 0);
      this.tasks.current = cur ? cur.id : null;
    }
    consumeTaskNotice() { const n = this._taskNotice || null; this._taskNotice = null; return n; }
    // 通关判定：主线铺轨任务全部完成（以任务为主，避免尾站卡进度）；返回 { done, tasks, stations, totalStations, built }
    cityProgress() {
      const totalStations = D.STATIONS_LIST.length;
      const built = this._builtList ? this._builtList.length : 0;
      return { done: this.tasks.done.length >= D.TASKS.length, tasks: this.tasks.done.length, totalTasks: D.TASKS.length, stations: built, totalStations, built: built >= totalStations };
    }

    /* ---------------- P0：每日动态任务 ---------------- */
    _demandPotential() {
      const factor = 0.4 + 0.6 * this.sat / 100; let pot = 0;
      for (const n of this._builtList) {
        const st = this.stations[n]; if (!st) continue;
        pot += DEF[n].weight * P.baseDemand * factor * (st._originF || 1) * this.demandMulAt(n);
      }
      return pot;
    }
    _makeDailyTask(kind, scale) {
      const sc = clamp(scale == null ? 1 : Number(scale) || 1, 0.1, 1);
      const sb = Math.max(0.3, sc);
      const pot = this._demandPotential();
      const rwBase = clamp(Math.round(pot * 0.25 / 1000) * 1000, 10000, 150000);
      const reward = k => Math.max(5000, Math.round(rwBase * k * sb / 1000) * 1000);
      switch (kind) {
        case 'pax': return { kind, title: '客运达标', desc: '今日运走 ' + fmtInt(Math.max(1000, Math.round(pot * 0.5 * sc / 1000) * 1000)) + ' 人次', target: Math.max(1000, Math.round(pot * 0.5 * sc / 1000) * 1000), unit: '人次', reward: reward(1), gate: 0, val: 0, pct: 0, done: false };
        case 'revenue': { const last = this.history[this.history.length - 1]; const fare = last && last.boarded > 0 ? clamp(last.revenue / last.boarded, 2, 8) : 2.4; const tg = Math.max(5000, Math.round(pot * 0.5 * fare * sc / 1000) * 1000); return { kind, title: '票款目标', desc: '今日票款达到 ¥' + fmtInt(tg), target: tg, unit: '元', reward: reward(1), gate: 0, val: 0, pct: 0, done: false }; }
        case 'serveRate': return { kind, title: '高效疏运', desc: '12:00 后当日运走率达到 85%', target: 85, unit: '%', reward: reward(0.8), gate: 21600, val: 0, pct: 0, done: false };
        case 'satEnd': if (!this.routes.some(r => !r.closed)) return null; return { kind, title: '口碑运营', desc: '20:00 后满意度保持 90% 以上', target: 90, unit: '%', reward: reward(0.8), gate: 50400, val: 0, pct: 0, done: false };
        case 'noCrowd': if (this._builtList.length < 3 || !this.routes.some(r => !r.closed)) return null; return { kind, title: '站台有序', desc: '16:00 后全网没有超员站台', target: 0, unit: '站', reward: reward(0.7), gate: 36000, val: 0, pct: 0, done: false };
        case 'build': { let any = this.buildableSegs().length > 0; if (!any) for (const id in this.segs) { if (this.segs[id].building) { any = true; break; } } if (!any) return null; return { kind, title: '推进建设', desc: '今日建成 1 段新区间', target: 1, unit: '段', reward: reward(1.5), gate: 0, val: 0, pct: 0, done: false }; }
        case 'expand': { let any = false; for (const n of this._builtList) { if (this.stations[n].platforms < P.maxPlatforms[DEF[n].tier]) { any = true; break; } } if (!any) return null; return { kind, title: '扩建站台', desc: '今日扩建 1 座车站站台', target: 1, unit: '座', reward: reward(0.8), gate: 0, val: 0, pct: 0, done: false }; }
        case 'headway': { const rs = this.routes.filter(r => !r.closed); const slow = rs.filter(r => r.headway > 240); if (!slow.length) return null; const cur = rs.length - slow.length; return { kind, title: '加密班次', desc: '让 ' + (cur + 1) + ' 条交路发车间隔降至 240 秒以内', target: cur + 1, unit: '条', reward: reward(0.6), gate: 0, val: 0, pct: 0, done: false }; }
        case 'shortturn': if (!this.routes.some(r => !r.closed && r.service === 'shortturn')) return null; return { kind, title: '开行快车', desc: '今日完成 3 班区间快车', target: 3, unit: '班', reward: reward(1), gate: 0, val: 0, pct: 0, done: false };
        case 'ticket': if (!this.routes.some(r => !r.closed)) return null; return { kind, title: '服务响应', desc: '今日处置 2 条乘客诉求', target: 2, unit: '条', reward: reward(0.8), gate: 0, val: 0, pct: 0, done: false };
      }
      return null;
    }
    _newDaily(scale) {
      scale = clamp(scale == null ? 1 : Number(scale) || 1, 0.1, 1);
      const coin = (this.day % 2 === 0);
      const pool = [coin ? 'pax' : 'revenue', 'serveRate'];
      for (const k of ['build', 'expand', 'headway', 'shortturn', 'satEnd', 'noCrowd', 'ticket']) { if (this._makeDailyTask(k, scale)) pool.push(k); }
      if (pool.length < 3) pool.push(coin ? 'revenue' : 'pax');
      this.dailySeq = ((this.dailySeq || 0) + 1) >>> 0;
      let seed = ((this.day * 7919 + this.dailySeq * 104729) ^ 0x5bd1e995) >>> 0;
      const rnd = () => { seed = ((seed * 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; }
      const kinds = [];
      for (const k of pool) { if (kinds.indexOf(k) >= 0) continue; kinds.push(k); if (kinds.length >= 3) break; }
      const tasks = [];
      for (let i = 0; i < kinds.length; i++) { const t = this._makeDailyTask(kinds[i], scale); if (!t) continue; t.id = 'D' + this.day + '-' + (tasks.length + 1); tasks.push(t); }
      this.daily = { day: this.day, tasks, done: 0, total: tasks.length, reward: 0, scale, swaps: 0 };
      this._updateDailyTasks();
    }
    _dailyTaskValue(t) {
      const tgt = t.target || 0; let val = 0, gateOk = !t.gate || this.dayTime >= t.gate, done = false, pct = 0;
      switch (t.kind) {
        case 'pax': val = Math.round(this.today.alighted); done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 100; break;
        case 'revenue': val = Math.round(this.today.revenue); done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 100; break;
        case 'serveRate': val = this.today.generated > 0 ? Math.round(clamp(this.today.alighted / this.today.generated, 0, 1) * 100) : 0; done = gateOk && val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
        case 'satEnd': val = Math.round(this.sat); done = gateOk && val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
        case 'noCrowd': val = this._crowded || 0; done = gateOk && val <= 0; pct = val <= 0 ? (gateOk ? 100 : 55) : Math.max(5, 100 - val * 25); break;
        case 'build': val = this.today.buildDone || 0; done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
        case 'expand': val = this.today.expand || 0; done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
        case 'headway': val = 0; for (const r of this.routes) if (!r.closed && r.headway <= 240) val++; done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
        case 'shortturn': val = this.today.stDepart || 0; done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
        case 'ticket': val = this.today.ticketsDone || 0; done = val >= tgt; pct = tgt > 0 ? val / tgt * 100 : 0; break;
      }
      return { val, done, pct: clamp(pct, 0, 100) };
    }
    _updateDailyTasks() {
      const d = this.daily; if (!d || d.day !== this.day || !Array.isArray(d.tasks)) return;
      let done = 0, reward = 0;
      for (const t of d.tasks) {
        if (t.done) { done++; reward += t.reward || 0; continue; }
        const r = this._dailyTaskValue(t); t.val = r.val; t.pct = r.done ? 100 : r.pct;
        if (r.done) {
          t.done = true; t.doneAt = this.dayTime; done++; reward += t.reward || 0;
          this.cash += t.reward || 0; this.today.subsidy += t.reward || 0; this.today.dailyReward = (this.today.dailyReward || 0) + (t.reward || 0);
          (this._dailyNotices = this._dailyNotices || []).push({ id: t.id, title: t.title, reward: t.reward || 0 });
        }
      }
      d.done = done; d.reward = reward;
    }
    swapDailyTask(idx) {
      const d = this.daily; if (!d || d.day !== this.day || !d.tasks || !d.tasks[idx]) return { ok: false, msg: '任务不存在' };
      if (d.tasks[idx].done) return { ok: false, msg: '已完成的任务不能更换' };
      const used = d.tasks.map(t => t.kind); const scale = d.scale || 1;
      const cands = DAILY_KINDS.filter(k => used.indexOf(k) < 0 && this._makeDailyTask(k, scale));
      if (!cands.length) return { ok: false, msg: '今日已没有其他可替换的任务' };
      d.swaps = (d.swaps || 0) + 1;
      const pick = cands[(this.day + idx * 3 + d.swaps * 5) % cands.length];
      const fresh = this._makeDailyTask(pick, scale); if (!fresh) return { ok: false, msg: '暂无可替换任务' };
      fresh.id = d.tasks[idx].id; fresh.swapped = true;
      d.tasks[idx] = fresh; this._updateDailyTasks();
      return { ok: true, task: fresh };
    }
    consumeDailyNotices() { const a = this._dailyNotices || []; this._dailyNotices = []; return a; }

    /* ---------------- P0：成就墙 ---------------- */
    _checkAchievements() {
      const a = this.achv; if (!a || !a.stats) return false;
      const s = a.stats;
      if (this.routes.length && !s.firstRunDay) s.firstRunDay = this.day;
      if (this.today.boarded > s.bestBoarded) s.bestBoarded = this.today.boarded;
      if (this.today.revenue > s.bestRevenue) s.bestRevenue = this.today.revenue;
      const prof = this.today.revenue - this.today.cost; if (prof > s.bestProfit) s.bestProfit = prof;
      for (const n of this._builtList) { const d = this.stations[n].dayServed || 0; if (d > s.bestStationServed) s.bestStationServed = d; }
      let any = false;
      for (const def of ACHV_DEFS) {
        if (a.unlocked[def.id]) continue;
        let cur = 0; try { cur = Number(def.cur(this)) || 0; } catch (e) { cur = 0; }
        if (cur >= def.target) {
          a.unlocked[def.id] = this.day;
          (this._achvNotices = this._achvNotices || []).push({ id: def.id, name: def.name, desc: def.desc });
          any = true;
        }
      }
      return any;
    }
    achvList() {
      const out = [];
      for (const def of ACHV_DEFS) {
        let cur = 0; try { cur = Number(def.cur(this)) || 0; } catch (e) { cur = 0; }
        const day = this.achv && this.achv.unlocked ? (this.achv.unlocked[def.id] || 0) : 0;
        out.push({ id: def.id, name: def.name, desc: def.desc, trivia: def.trivia, target: def.target, cur: Math.max(0, cur), done: !!day, day: day || 0 });
      }
      return out;
    }
    consumeAchvNotices() { const a = this._achvNotices || []; this._achvNotices = []; return a; }

    /* ---------------- P0：周报 / 月度评级 ---------------- */
    _aggregate(days) {
      const a = { days: days.length, boarded: 0, alighted: 0, revenue: 0, cost: 0, subsidy: 0, invest: 0, denied: 0, generated: 0, satSum: 0, lateSum: 0, crowdedSum: 0, maxCrowd: 0 };
      for (const d of days) {
        a.boarded += d.boarded || 0; a.alighted += d.alighted || 0; a.revenue += d.revenue || 0; a.cost += d.cost || 0;
        a.subsidy += d.subsidy || 0; a.invest += d.invest || 0; a.denied += d.denied || 0;
        a.satSum += d.sat || 0; a.lateSum += d.lateRate || 0; a.crowdedSum += d.crowded || 0;
        if ((d.maxCrowd || 0) > a.maxCrowd) a.maxCrowd = d.maxCrowd;
        const sr = Number(d.servedRate); const g = (sr && sr > 0.0001) ? (d.alighted || 0) / sr : 0; a.generated += g;
      }
      a.avgSat = a.days ? a.satSum / a.days : 100;
      a.lateRate = a.days ? a.lateSum / a.days : 0;
      a.avgCrowded = a.days ? a.crowdedSum / a.days : 0;
      a.servedRate = a.generated > 0 ? clamp(a.alighted / a.generated, 0, 1) : 0;
      a.profit = a.revenue - a.cost;
      return a;
    }
    _gradeOf(a) {
      const sat = clamp(a.avgSat, 0, 100);
      const punctual = clamp(1 - (a.lateRate || 0), 0, 1) * 100;
      const served = clamp(a.servedRate || 0, 0, 1) * 100;
      const margin = a.revenue > 0 ? clamp((a.revenue - a.cost) / a.revenue, -1, 1) : (a.cost > 0 ? -1 : 0);
      const profitScore = clamp(55 + margin * 110, 0, 100);
      const score = 0.35 * sat + 0.20 * punctual + 0.25 * served + 0.20 * profitScore;
      let grade, title;
      if (score >= 92) { grade = 'S'; title = '卓越运营'; }
      else if (score >= 82) { grade = 'A'; title = '优秀运营'; }
      else if (score >= 68) { grade = 'B'; title = '稳定运营'; }
      else { grade = 'C'; title = '有待提升'; }
      const dims = [
        { k: '满意度', v: sat, w: 0.35 }, { k: '准点率', v: punctual, w: 0.20 }, { k: '运走率', v: served, w: 0.25 }, { k: '盈利能力', v: profitScore, w: 0.20 },
      ].sort((x, y) => (x.v * x.w) - (y.v * y.w));
      const weak = dims[0];
      let comment = '各项指标均衡，继续保持。';
      if (weak.v < 82) comment = weak.k === '满意度' ? '站台拥挤与晚点在拉低口碑，优先处理超员站台与晚点交路。' : weak.k === '准点率' ? '晚点率偏高：检查发车间隔是否过密、折返站台是否够用。' : weak.k === '运走率' ? '乘客滞留偏多：高峰时段加开列车或缩短发车间隔。' : '经营结余偏低：控制运营成本并提升票款收入。';
      return { score, grade, title, comment, parts: { sat, punctual, served, profitScore } };
    }
    _ratingBonus(type, grade, rev) {
      const r = Math.max(0, rev || 0); const month = type === 'month';
      const num = x => Math.round(x / 1000) * 1000;
      if (grade === 'S') return clamp(num(r * (month ? 0.05 : 0.03)), month ? 50000 : 20000, month ? 800000 : 300000);
      if (grade === 'A') return clamp(num(r * (month ? 0.025 : 0.015)), month ? 20000 : 10000, month ? 300000 : 120000);
      return 0;
    }
    _buildRating(type, fromDay, toDay) {
      const days = this.history.filter(x => x.day >= fromDay && x.day <= toDay);
      if (!days.length) return null;
      const agg = this._aggregate(days);
      agg.type = type; agg.fromDay = fromDay; agg.toDay = toDay;
      const pd = this.dateParts(toDay);
      agg.key = type === 'month' ? (pd.y + '-' + String(pd.m).padStart(2, '0')) : ('W' + Math.ceil(toDay / 7));
      agg.label = type === 'month' ? (pd.y + ' 年 ' + pd.m + ' 月') : ('第 ' + Math.ceil(toDay / 7) + ' 周（' + this.dateString(fromDay).slice(5) + ' 至 ' + this.dateString(toDay).slice(5) + '）');
      const g = this._gradeOf(agg);
      agg.score = Math.round(g.score * 10) / 10; agg.grade = g.grade; agg.title = g.title; agg.comment = g.comment; agg.parts = g.parts;
      agg.bonus = this._ratingBonus(type, agg.grade, agg.revenue);
      agg.brief = { key: agg.key, label: agg.label, grade: agg.grade, score: agg.score, bonus: agg.bonus, toDay: toDay, days: agg.days };
      return agg;
    }
    consumeWeekly() { const w = this.lastWeekly; this.lastWeekly = null; return w; }
    consumeMonthly() { const m = this.lastMonthly; this.lastMonthly = null; return m; }

    /* ---------------- P1：城市事件 / 节日客流 ---------------- */
    holidayInfo() {
      if (this._holiDay === this.day) return this._holiCache || null;
      this._holiDay = this.day; let hit = null;
      const p = this.dateParts(this.day);
      for (const h of HOLIDAYS) { if (p.m === h.m && p.d >= h.d && p.d <= (h.d2 || h.d)) { hit = h; break; } }
      this._holiCache = hit || null;
      return this._holiCache;
    }
    _rnd() { const e = this.events; e.seed = ((e.seed * 1664525) + 1013904223) >>> 0; return e.seed / 4294967296; }
    _venueStation() {
      const cands = VENUE_STATIONS.filter(n => { const st = this.stations[n]; return st && st.built && st.dests && st.dests.length > 0; });
      if (!cands.length) return null;
      return cands[Math.floor(this._rnd() * cands.length)];
    }
    /* ---------------- A 批：天气状态机与运营影响 ---------------- */
    _weatherMul(key) {
      const w = this.weather; if (!w || !WEATHER_DEFS[w.code]) return 1;
      const d = WEATHER_DEFS[w.code];
      if (w.code === 'clear' || w.code === 'cloudy' || w.code === 'overcast') return 1;
      if (w.level === 2 && w.code === 'rain') {
        if (key === 'demand') return 1.15;
        if (key === 'hub') return 1.22;
        if (key === 'speed') return 1.10;
      } else if (w.level === 2 && w.code === 'wind') {
        if (key === 'demand') return 0.84;
        if (key === 'hub') return 0.96;
        if (key === 'res') return 0.76;
        if (key === 'speed') return 1.32;
        if (key === 'fault') return 1.8;
      }
      return d[key] != null ? d[key] : 1;
    }
    _makeWeather(code, opts) {
      opts = opts || {};
      const d = WEATHER_DEFS[code] || WEATHER_DEFS.clear;
      const cl = D.CITY.climate || {};
      const m = this.dateParts(this.day).m;
      const base = (cl.monthlyTemp && cl.monthlyTemp[m - 1]) || 23;
      const temp = opts.temp != null ? opts.temp : Math.round(base + (this._rnd() * 4 - 2) - (code === 'rain' || code === 'storm' ? 2 : 0) + (code === 'heat' ? 3 : 0));
      const wind = opts.wind != null ? opts.wind : (opts.level === 2 && code === 'wind' ? 10 : code === 'wind' || code === 'storm' ? 6 : (cl.windBase || 2) + Math.floor(this._rnd() * 2));
      const alert = opts.alert != null ? opts.alert : (opts.level === 2 && code === 'wind' ? 'orange' : d.alert || '');
      return {
        code, level: opts.level || 1, temp, wind, alert, source: opts.source || 'random',
        since: this.simTime, until: opts.until != null ? opts.until : this.simTime + (opts.dur || 4 * 3600),
        name: d.name, icon: d.icon, desc: d.desc, advice: d.advice,
      };
    }
    _weatherPick() {
      const cl = D.CITY.climate || {};
      const m = this.dateParts(this.day).m;
      const wts = (cl.weights && cl.weights[m - 1]) || {};
      let sum = 0; for (const c of WEATHER_CODES) sum += Math.max(0, wts[c] || 0);
      let r = this._rnd() * sum, code = 'clear';
      for (const c of WEATHER_CODES) { r -= Math.max(0, wts[c] || 0); if (r <= 0) { code = c; break; } }
      const dur = (3 + Math.floor(this._rnd() * 5)) * 3600;
      let level = 1;
      if (code === 'rain' && this._rnd() < (m >= 4 && m <= 9 ? 0.45 : 0.18)) level = 2;
      if (code === 'wind' && this._rnd() < (m >= 7 && m <= 9 ? 0.35 : 0.10)) level = 2;
      return this._makeWeather(code, { level, dur });
    }
    _updateWeather() {
      const mode = this.settings && this.settings.weatherMode;
      if (mode === 'off') {
        if (!this.weather || this.weather.code !== 'clear' || this.weather.source !== 'off') this.weather = this._makeWeather('clear', { until: Infinity, source: 'off' });
        return;
      }
      const w = this.weather;
      if (w && this.simTime < (w.until || 0)) return;
      const next = this._weatherPick();
      this.weather = next;
      (this._weatherNotices = this._weatherNotices || []).push({
        code: next.code, level: next.level, alert: next.alert, title: this.weatherInfo().name,
        text: '天气变化 · ' + this.weatherInfo().name + '：' + next.desc,
      });
    }
    setLiveWeather(info) {
      if (!info || !WEATHER_DEFS[info.code]) return false;
      const w = this._makeWeather(info.code, {
        level: info.level || 1, temp: info.temp, wind: info.wind, alert: info.alert || '', source: 'live',
        until: this.simTime + Math.max(3600, 86400 - this.dayTime),
      });
      w.liveDay = this.day;
      this.weather = w;
      (this._weatherNotices = this._weatherNotices || []).push({
        code: w.code, level: w.level, alert: w.alert, title: this.weatherInfo().name, live: true,
        text: this.cityName + '实况天气 · ' + this.weatherInfo().name + '：' + w.desc,
      });
      return true;
    }
    weatherInfo() {
      const w = this.weather; if (!w) return null;
      const d = WEATHER_DEFS[w.code] || WEATHER_DEFS.clear;
      const rem = Math.max(0, (w.until || 0) - this.simTime);
      const name = w.level === 2 ? (w.code === 'wind' ? '台风' : '大雨') : (w.code === 'rain' ? '阵雨' : d.name);
      const desc = w.level === 2 && w.code === 'wind' ? '台风影响，露天高架区段显著限速，枢纽客流与出行结构同时变化。'
        : (w.level === 2 && w.code === 'rain' ? '持续强降雨，进站客流与站台滞留明显上升，露天区段限速。' : d.desc);
      return {
        code: w.code, level: w.level, name, icon: d.icon, temp: w.temp, wind: w.wind,
        alert: w.alert, source: w.source, desc, advice: d.advice,
        demandMul: this._weatherMul('demand'), speedMul: this._weatherMul('speed'), faultMul: this._weatherMul('fault'),
        elevatedOnly: true, remain: rem, liveDay: w.liveDay || 0,
      };
    }
    consumeWeatherNotices() { const n = this._weatherNotices || []; this._weatherNotices = []; return n; }

    demandMulAt(name) {
      let m = 1; const h = this.holidayInfo(); if (h) m *= h.mul;
      const dm = this._weatherMul('demand'), hm = this._weatherMul('hub'), rm = this._weatherMul('res');
      if (dm !== 1 || hm !== 1 || rm !== 1) {
        const def = DEF[name] || {};
        const isRes = /res/.test(String(def.type || ''));
        m *= def.tier === 'hub' ? hm : (isRes ? rm : dm);
      }
      const act = this.events && this.events.active;
      const wetNow = this.weather && (this.weather.code === 'rain' || this.weather.code === 'storm');
      if (act) for (const ev of act) {
        if (ev.kind === 'rain' && !wetNow) m *= ev.mul || 1.15;
        else if (ev.kind === 'crowd' && ev.station === name) m *= ev.mul || 2.2;
      }
      return m;
    }
    _travelMul(lineId, segId) {
      let m = 1;
      if (segId && ELEVATED[segId]) { const sm = this._weatherMul('speed'); if (sm > 1) m *= sm; }
      const act = this.events && this.events.active;
      if (act) for (const ev of act) if (ev.kind === 'fault' && ev.lineId === lineId) return m * (ev.mul || 1.35);
      return m;
    }
    _makeEvent(kind) {
      const now = this.simTime;
      if (kind === 'rain') return { id: 'E' + (this.counters.event++), kind: 'rain', icon: '🌧', title: '暴雨橙色预警', desc: '暴雨来袭，全市地铁进站客流上升约 15%，请提前加密班次、备足运力。', tip: '事件结束时全网满意度不低于 85% 即可获得应急处置奖励。', mul: 1.15, start: now, end: now + 4 * 3600, station: '', lineId: '' };
      if (kind === 'fault') {
        const lines = []; for (const r of this.routes) { if (!r.closed && r.trains.length && lines.indexOf(r.lineId) < 0) lines.push(r.lineId); }
        if (!lines.length) return null;
        const lid = lines[Math.floor(this._rnd() * lines.length)]; const L = LINE[lid];
        const wf = this.weather && (this.weather.code === 'storm' || this.weather.code === 'wind' || this.weather.code === 'rain') ? '受' + this.weatherInfo().name + '影响，' : '';
        return { id: 'E' + (this.counters.event++), kind: 'fault', icon: '🛠', title: L.name + ' 信号故障', desc: wf + L.name + '（' + L.nick + '）出现信号故障，列车区间运行时间增加约 35%，预计持续 2 小时。', tip: '可增派车辆或调整间隔缓解，事件结束时满意度不低于 80% 即可获得奖励。', mul: 1.35, start: now, end: now + 2 * 3600, station: '', lineId: lid };
      }
      if (kind === 'crowd') {
        const name = this._venueStation(); if (!name) return null; const st = this.stations[name];
        return { id: 'E' + (this.counters.event++), kind: 'crowd', icon: '🎤', title: name + ' 大客流', desc: name + ' 周边有大型演出 / 展会活动，进站客流约为平时的 2.2 倍，预计持续 3 小时。', tip: '为该站加大运力、缩短间隔，避免站台超员与乘客滞留即可获得奖励。', mul: 2.2, start: now, end: now + 3 * 3600, station: name, lineId: '', denied0: st.denied || 0, gen0: st.generated || 0, wait0: st.waiting || 0 };
      }
      return null;
    }
    _triggerEvent() {
      const e = this.events; if (!e) return;
      const actKinds = {}; for (const ev of e.active) actKinds[ev.kind] = 1;
      const kinds = [];
      const fm = this._weatherMul('fault');
      if (!actKinds.fault && this.routes.some(r => !r.closed && r.trains.length)) {
        const fn = fm >= 1.5 ? 3 : (fm > 1.1 ? 2 : 1);
        for (let i = 0; i < fn; i++) kinds.push('fault');
      }
      const wetNow = this.weather && (this.weather.code === 'rain' || this.weather.code === 'storm');
      if (!actKinds.rain && !wetNow) kinds.push('rain');
      if (!actKinds.crowd && this._venueStation()) kinds.push('crowd');
      let ev = null;
      if (kinds.length) ev = this._makeEvent(kinds[Math.floor(this._rnd() * kinds.length)]);
      if (ev) {
        e.active.push(ev); if (e.active.length > 3) e.active.shift();
        (this._eventNotices = this._eventNotices || []).push({ type: 'start', id: ev.id, kind: ev.kind, title: ev.title, text: '城市事件 · ' + ev.title + '：' + ev.desc });
        this._mail('event', '【城市事件】' + ev.title + '：' + ev.desc, { key: 'ev:' + ev.id, station: ev.station, lineId: ev.lineId });
        if (this.mail && ev.station) {
          const rt = ev.lineId ? (this.routes.find(r => !r.closed && r.lineId === ev.lineId) || this._routeServing(ev.station)) : this._routeServing(ev.station);
          this._makeTicket('event', ev.station, rt || null, ev, this._ticketSnapshot(ev.station, rt || null), true);
        }
      }
      e.nextDay = this.day + 2 + Math.floor(this._rnd() * 3);
      e.nextAt = 3600 + Math.floor(this._rnd() * 36000);
    }
    _resolveEvent(ev) {
      const pot = this._demandPotential();
      const rw = clamp(Math.round(pot * 0.15 / 1000) * 1000, 8000, 100000);
      if (ev.kind === 'rain') { const ok = this.sat >= 85; return { success: ok, reward: ok ? rw : 0, note: ok ? '暴雨期间运营平稳，满意度保持在 ' + Math.round(this.sat) + '%。' : '暴雨期间满意度降至 ' + Math.round(this.sat) + '%，运力仍有提升空间。' }; }
      if (ev.kind === 'fault') { const L = LINE[ev.lineId]; const ok = this.sat >= 80; return { success: ok, reward: ok ? rw : 0, note: ok ? (L ? L.name : '故障线路') + ' 信号已恢复，期间满意度 ' + Math.round(this.sat) + '%。' : (L ? L.name : '故障线路') + ' 故障期间满意度降至 ' + Math.round(this.sat) + '%。' }; }
      if (ev.kind === 'crowd') {
        const st = this.stations[ev.station] || { generated: 0, denied: 0, waiting: 0 };
        const dGen = Math.max(0, (st.generated || 0) - (ev.gen0 || 0)); const dDenied = Math.max(0, (st.denied || 0) - (ev.denied0 || 0));
        const ratio = (st.waiting || 0) / Math.max(1, this.capOf(ev.station));
        const ok = dDenied <= Math.max(300, dGen * 0.15) && ratio < 0.95;
        return { success: ok, reward: ok ? rw : 0, note: ok ? ev.station + ' 大客流疏导有序，共疏散 ' + fmtInt((st.served || 0)) + ' 人，滞留率 ' + Math.round(dDenied / Math.max(1, dGen) * 100) + '%。' : ev.station + ' 出现乘客滞留：约 ' + fmtInt(dDenied) + ' 人未能上车，站台负荷 ' + Math.round(ratio * 100) + '%。' };
      }
      return { success: false, reward: 0, note: '事件结束' };
    }
    _updateEvents() {
      const e = this.events; if (!e) return;
      for (let i = e.active.length - 1; i >= 0; i--) {
        const ev = e.active[i]; if (this.simTime < ev.end) continue;
        const res = this._resolveEvent(ev);
        e.active.splice(i, 1);
        e.log.push({ key: ev.id, kind: ev.kind, icon: ev.icon, title: ev.title, day: this.day, success: res.success, note: res.note, reward: res.reward || 0, station: ev.station || '', lineId: ev.lineId || '' });
        if (e.log.length > 12) e.log.shift();
        if (res.success && res.reward) { this.cash += res.reward; this.today.subsidy += res.reward; }
        (this._eventNotices = this._eventNotices || []).push({ type: 'end', success: res.success, title: ev.title, text: '城市事件结束 · ' + ev.title + '：' + res.note + (res.success ? ' 应急处置奖励 ' + this._wan(res.reward) : ''), station: ev.station || '', lineId: ev.lineId || '' });
        this._mail(res.success ? 'praise' : 'event', (res.success ? '【处置得当】' : '【事件结束】') + ev.title + '：' + res.note, { key: 'evend:' + ev.id, station: ev.station, lineId: ev.lineId });
      }
      if (this.day > e.nextDay || (this.day === e.nextDay && this.dayTime >= e.nextAt)) this._triggerEvent();
      if (e.active.length > 3) e.active.splice(0, e.active.length - 3);
    }
    activeEvents() {
      const out = [];
      const h = this.holidayInfo();
      if (h) out.push({ kind: 'holiday', holiday: true, icon: h.icon, title: h.name, desc: h.tip, tip: '节日客流高峰，注意加密班次与站台疏导。', station: '', lineId: '', remain: 0, until: '全天' });
      if (this.events) for (const ev of this.events.active) {
        const remain = Math.max(0, ev.end - this.simTime);
        out.push({ id: ev.id, kind: ev.kind, icon: ev.icon, title: ev.title, desc: ev.desc, tip: ev.tip, station: ev.station || '', lineId: ev.lineId || '', remain, until: this.hhmm((this.clockSec() + remain) % 86400) });
      }
      return out;
    }
    nextEventDays() { if (!this.events) return 0; return Math.max(0, this.events.nextDay - this.day); }
    consumeEventNotices() { const a = this._eventNotices || []; this._eventNotices = []; return a; }

    /* ---------------- P1：乘客来信 / 站台播报 ---------------- */
    _mail(kind, text, opt) {
      const m = this.mail; if (!m || !text) return;
      opt = opt || {};
      const now = this.simTime;
      const key = opt.key || ((opt.station ? 'st:' + opt.station : opt.lineId ? 'ln:' + opt.lineId : 'all') + ':' + kind);
      if (m.lastByKey && m.lastByKey[key] != null && now - m.lastByKey[key] < 6 * 3600) return;
      const item = { id: 'M' + (this.counters.mail++), day: this.day, clock: this.clockString(), kind, text: String(text).slice(0, 300), station: opt.station || '', lineId: opt.lineId || '', read: false, t: now };
      m.feed.push(item); if (m.feed.length > 40) m.feed.shift();
      m.unread = Math.min(99, (m.unread || 0) + 1);
      if (m.lastByKey) m.lastByKey[key] = now;
      this._pushNotice('_mailNotices', item);
    }
    // 通知队列按现实产出限速：最多 3 条，超出合并为摘要，避免高倍速刷屏
    _pushNotice(field, item) {
      const list = this[field] || (this[field] = []);
      if (list.length < 3) { list.push(item); return; }
      const sum = list.find(x => x && x.summary);
      if (sum) sum.count = (sum.count || 0) + 1;
      else list.push({ summary: true, count: 1, text: '另有更多播报已合并，可在乘客来信中查看' });
    }
    _updateMail() {
      const m = this.mail; if (!m) return;
      // 自动播报（拥挤 / 晚点 / 点赞）双重节流：2 游戏小时 + 2.5 现实秒，同类同站 6 游戏小时冷却
      const autoRealOk = this.realClock - (m.lastAutoReal == null ? -1e9 : m.lastAutoReal) >= 2.5;
      const autoOk = autoRealOk && (this.simTime - (m.lastAutoAt == null ? -1e9 : m.lastAutoAt) >= 7200);
      let sent = 0;
      if (autoOk) {
        for (const n of this._builtList) {
          if (sent >= 2) break;
          const st = this.stations[n]; const cap = Math.max(1, this.capOf(n)); const ratio = st.waiting / cap;
          const was = !!st._mCrowd; st._mCrowd = ratio > 0.92;
          if (ratio > 0.92 && !was) { this._mail('complaint', '【拥挤】' + n + '站候车 ' + fmtInt(st.waiting) + ' 人，站台接近上限，乘客排队到了站厅……', { key: 'crowd:' + n, station: n }); sent++; }
          else if (ratio < 0.55 && was) { this._mail('praise', '【点赞】' + n + '站台恢复通畅，候车 ' + fmtInt(st.waiting) + ' 人，乘客：终于不用等三趟车了。', { key: 'clear:' + n, station: n }); sent++; }
        }
        if (sent < 2) for (const r of this.routes) {
          if (sent >= 2) break;
          if (r.closed || r.departCount <= 4) continue;
          const lr = r.lateCount / Math.max(1, r.departCount);
          if (lr > 0.3) { const before = (m.lastByKey || {})['late:' + r.lineId]; if (before == null || this.simTime - before >= 6 * 3600) { this._mail('complaint', '【晚点】' + LINE[r.lineId].name + ' ' + this.routeName(r) + ' 晚点偏多（约 ' + Math.round(lr * 100) + '%），乘客吐槽：等车全靠运气。', { key: 'late:' + r.lineId, lineId: r.lineId }); sent++; } }
        }
        if (this.dayTime >= 32400 && this.dayTime < 34200 && this.sat >= 96 && this.today.boarded > 0) { const before = (m.lastByKey || {})['praise:d' + this.day]; if (before == null) { this._mail('praise', '【点赞】今天地铁又准又稳，满意度 ' + Math.round(this.sat) + '%，上班路都变顺了。', { key: 'praise:d' + this.day }); sent++; } }
        if (sent > 0) { m.lastAutoAt = this.simTime; m.lastAutoReal = this.realClock; }
      }
    }
    readMail() { const m = this.mail; if (!m) return []; m.unread = 0; for (const it of m.feed) it.read = true; return m.feed; }
    consumeMailNotices() { const a = this._mailNotices || []; this._mailNotices = []; return a; }

    /* ---------------- A 批：可解释乘客诉求工单 ---------------- */
    tickets() { return (this.mail && Array.isArray(this.mail.tickets)) ? this.mail.tickets : []; }
    ticketStats() {
      const ts = this.tickets();
      const out = { open: 0, pending: 0, resolved: 0, expired: 0, total: ts.length, resolvedTotal: this.mail && this.mail.stats ? this.mail.stats.resolved : 0 };
      for (const t of ts) { if (out[t.status] != null) out[t.status]++; }
      return out;
    }
    consumeTicketNotices() { const a = this._ticketNotices || []; this._ticketNotices = []; return a; }
    _personaFor(def, holiday) {
      const type = String((def && def.type) || '');
      const hour = Math.floor(this.dayTime / 3600);
      const pick = arr => arr[Math.floor(this._rnd() * arr.length)];
      if (holiday && /hub|scenic/.test(type)) return pick(['tourist', 'parent']);
      if (hour >= 7 && hour <= 9) return pick(['commuter', 'student', 'business']);
      if (hour >= 17 && hour <= 19) return pick(['commuter', 'parent', 'elder']);
      if (/cbd/.test(type)) return pick(['business', 'commuter']);
      if (/res/.test(type)) return pick(['elder', 'parent', 'student']);
      if (/hub|scenic/.test(type)) return pick(['tourist', 'commuter']);
      return pick(['commuter', 'student', 'elder', 'business']);
    }
    _routeServing(name) {
      const idx = LINE && this._served && this._served.stops ? this._served.stops[name] : null;
      let best = null;
      for (const r of this.routes) {
        if (r.closed) continue;
        const L = LINE[r.lineId]; if (!L) continue;
        const i = L.stations.indexOf(name);
        if (i < r.fromIdx || i > r.toIdx || !r._stopSet || !r._stopSet.has(i)) continue;
        if (!best || (r.service === 'local' && best.service !== 'local') || (r.service === best.service && r.trains.length > best.trains.length)) best = r;
      }
      return best;
    }
    _routeAvgLoad(route) {
      if (!route || !route.trains.length) return 0;
      let sum = 0, n = 0;
      for (const tid of route.trains) { const t = this.trainById[tid]; if (t && t.state !== 'IDLE') { sum += (t.load || 0) / Math.max(1, t.capacity || 1); n++; } }
      return n ? sum / n : 0;
    }
    _ticketSnapshot(name, route) {
      const st = this.stations[name];
      const cap = st ? this.capOf(name) : 1;
      const peak = st ? Math.max(st.dayPeak || 0, st.lastPeak || 0) : 0;
      const tcap = route ? this.trainCapacityBy(route.modelId, route.consist) : 1608;
      const queueTrains = st ? st.waiting / Math.max(1, tcap) : 0;
      return {
        waiting: Math.round(st ? st.waiting : 0), cap, ratio: st ? st.waiting / Math.max(1, cap) : 0,
        peakRatio: peak / Math.max(1, cap),
        queueTrains: Math.round(queueTrains * 10) / 10, pressure: clamp(queueTrains / 0.8, 0, 1),
        platforms: st ? st.platforms : 0, headway: route ? route.headway : P.maxHeadwaySec,
        trains: route ? route.trains.length : 0, loadPct: Math.round(this._routeAvgLoad(route) * 100),
        lateRate: route && route.departCount > 3 ? route.lateCount / Math.max(1, route.departCount) : 0,
        sat: Math.round(this.sat),
      };
    }
    _ticketActions(kind, name, route, ev) {
      const st = this.stations[name]; const acts = [];
      const curH = route ? route.headway : 480;
      // 可行性：单列往返时间 ÷ 配车数决定最小不晚点间隔；低于该值会直接诱发晚点
      const rt = route ? this.routeRoundTripSec(route) : 0;
      const minFeasible = route && route.trains.length ? Math.ceil(rt / route.trains.length / 60) * 60 : P.minHeadwaySec;
      const safeTarget = Math.max(P.minHeadwaySec, Math.ceil((minFeasible * 1.05) / 60) * 60);
      const targetH = (curH > 360 ? Math.max(P.minHeadwaySec, 180) : Math.max(P.minHeadwaySec, 240));
      const feasibleH = Math.max(safeTarget, targetH);
      const price = route ? this.trainPrice(route.modelId, route.consist) : 0;
      const expandCost = st ? this.platformExpandCost(name) : 0;
      const snap = st ? this._ticketSnapshot(name, route) : null;
      const needPlatform = snap && (snap.ratio > 0.65 || snap.peakRatio > 0.75);
      const canExpand = st && st.platforms < P.maxPlatforms[DEF[name].tier] && (kind === 'platform' || (kind === 'event' && ev && ev.kind === 'crowd') || needPlatform);
      const addTrain = route ? { type: 'addTrain', label: '加购 1 列车', routeId: route.id, station: '', sec: 0, cost: price, note: '为 ' + this.routeName(route) + ' 增开 1 列，约 ' + this._wan(price) } : null;
      const shorten = route && feasibleH < curH ? { type: 'headway', label: '缩短间隔至 ' + Math.round(feasibleH / 60) + ' 分', routeId: route.id, station: '', sec: feasibleH, cost: 0, note: this.routeName(route) + ' 间隔 ' + Math.round(curH / 60) + ' 分 → ' + Math.round(feasibleH / 60) + ' 分（配车可承受）' } : null;
      const expand = canExpand ? { type: 'expandPlatform', label: '扩建站台', routeId: '', station: name, sec: 0, cost: expandCost, note: name + ' 站台扩至 ' + (st.platforms + 1) + ' 座，约 ' + this._wan(expandCost) } : null;
      const express = route ? { type: 'openShortTurn', label: '开行区间快车', routeId: route.id, station: '', sec: 0, cost: 0, note: '为 ' + LINE[route.lineId].name + ' 增设高峰快车分流' } : null;
      if (kind === 'headway') { if (shorten) acts.push(shorten); if (addTrain) acts.push(addTrain); }
      else if (kind === 'addTrain') { if (addTrain) acts.push(addTrain); if (shorten) acts.push(shorten); }
      else if (kind === 'platform') { if (expand) acts.push(expand); if (addTrain) acts.push(addTrain); if (express) acts.push(express); }
      else if (kind === 'delay') { if (shorten) acts.push(shorten); if (addTrain) acts.push(addTrain); }
      else if (kind === 'event') {
        if (ev && ev.kind === 'crowd' && expand) acts.push(expand);
        if (addTrain) acts.push(addTrain);
        acts.push({ type: 'waitEvent', label: '已知悉，加强监控', routeId: '', station: '', sec: 0, cost: 0, note: '事件结束后自动回访运营状态' });
      }
      else if (kind === 'satisfaction') {
        if (this._lateRate > 0.12) { if (shorten) acts.push(shorten); if (addTrain) acts.push(addTrain); }
        else { if (addTrain) acts.push(addTrain); if (expand) acts.push(expand); }
        if (!acts.length) acts.push({ type: 'waitEvent', label: '记录反馈', routeId: '', station: '', sec: 0, cost: 0, note: '保持当前运营，持续观察' });
      } else if (kind === 'crowd') { if (express) acts.push(express); if (expand) acts.push(expand); }
      return acts.filter(Boolean).slice(0, 2);
    }
    _ticketText(kind, persona, name, route, ev, snap) {
      const L = route ? LINE[route.lineId] : null;
      const ln = L ? L.name : '';
      const waitMin = Math.round((snap.headway || 480) / 60);
      const q = (snap.queueTrains != null ? snap.queueTrains : 0).toFixed(1);
      const load = snap.loadPct;
      const late = Math.round((snap.lateRate || 0) * 100);
      if (kind === 'headway') return '[' + persona.name + '] ' + name + '站等了 ' + waitMin + ' 分钟才来一班车，候车 ' + snap.waiting + ' 人（约 ' + q + ' 列车定员），发车间隔太长了，能不能加密？';
      if (kind === 'addTrain') return '[' + persona.name + '] ' + name + '站候车约 ' + q + ' 列车定员' + (load >= 60 ? '，' + ln + '列车平均满载 ' + load + '%、每趟车都挤不上去' : '，间隔 ' + waitMin + ' 分钟仍排着长队') + '，建议加开车辆，不然高峰赶不上班。';
      if (kind === 'platform') return '[' + persona.name + '] ' + name + '站候车 ' + snap.waiting + ' 人、站台负荷 ' + Math.round(snap.ratio * 100) + '%，列车来了也一下上不完，建议扩建站台。';
      if (kind === 'delay') return '[' + persona.name + '] ' + ln + '最近晚点约 ' + late + '%，今天差点迟到，麻烦调整班次或补点车。';
      if (kind === 'event') return '[' + persona.name + '] ' + (ev ? ev.title : '突发状况') + '期间' + name + '站候车 ' + snap.waiting + ' 人，运行明显变慢，请加车疏导。';
      if (kind === 'satisfaction') return '[' + persona.name + '] 最近乘车体验不太稳定，满意度 ' + Math.round(this.sat) + '%' + (this._lateRate > 0.12 ? '，晚点有点多' : '，高峰候车太挤') + '，希望尽快改善。';
      return '[' + persona.name + '] ' + name + '站一时涌入太多乘客（候车 ' + snap.waiting + ' 人），建议加开区间快车或扩建站台分流。';
    }
    _makeTicket(kind, name, route, ev, snap, force) {
      const m = this.mail; if (!m) return null;
      if (!Array.isArray(m.tickets)) m.tickets = [];
      if (!m.stats) m.stats = { created: 0, resolved: 0, overdue: 0 };
      if (!m.seq) m.seq = 1;
      const lid = route ? route.lineId : '';
      const key = kind + '|' + name + '|' + lid;
      const actions = this._ticketActions(kind, name, route, ev);
      if (!actions.length) return null;
      const now = this.simTime;
      let dup = null;
      for (const t of m.tickets) {
        if (t.status === 'resolved' || t.key !== key || now - Math.max(t.createdAt, t.repeatAt || 0) >= 6 * 3600) continue;
        if (!dup || (t.repeatAt || t.createdAt) > (dup.repeatAt || dup.createdAt)) dup = t;
      }
      if (dup) {
        dup.repeatAt = now;
        dup.snap = snap; dup.actions = actions;
        if (now - (dup.lastRepeatAt || -1e9) >= 1800) { dup.repeat = (dup.repeat || 0) + 1; dup.lastRepeatAt = now; }
        if (dup.status === 'expired') { dup.status = 'open'; dup.createdAt = now; dup.dueAt = now + 6 * 3600; dup.escalation = ''; }
        const diagTxt = '站务诊断：' + name + '候车 ' + snap.waiting + ' 人（约 ' + snap.queueTrains + ' 列车定员）' +
          (route ? '，' + LINE[route.lineId].name + ' 间隔 ' + Math.round(snap.headway / 60) + ' 分、' + snap.trains + ' 列' + (snap.loadPct > 0 ? '、平均满载 ' + snap.loadPct + '%' : '') : '') +
          (snap.lateRate > 0.03 ? '，晚点率 ' + Math.round(snap.lateRate * 100) + '%' : '') +
          (ev ? '，受「' + ev.title + '」影响' : '') + '。';
        dup.diagnosis = diagTxt;
        dup.text = this._ticketText(kind, PERSONAS[dup.persona] || PERSONAS.commuter, name, route, ev, snap) + (dup.repeat > 0 ? '（已有 ' + (dup.repeat < 9 ? dup.repeat + 1 : '10+') + ' 位乘客反映）' : '');
        return dup;
      }
      // 新工单双重节流 + 待办积压保护：游戏 10 分钟 + 现实 4 秒，待处理满 5 条暂缓产出
      const realOk = this.realClock - (m.lastTicketReal == null ? -1e9 : m.lastTicketReal) >= 4;
      const openCount = m.tickets.reduce((a, t) => a + ((t.status === 'open' || t.status === 'pending') ? 1 : 0), 0);
      if (!force && (!realOk || openCount >= 5 || now - (m.lastTicketAt == null ? -1e9 : m.lastTicketAt) < 600)) return null;
      const persona = this._personaFor(DEF[name], !!this.holidayInfo());
      const diag = '站务诊断：' + name + '候车 ' + snap.waiting + ' 人（约 ' + snap.queueTrains + ' 列车定员）' +
        (route ? '，' + LINE[route.lineId].name + ' 间隔 ' + Math.round(snap.headway / 60) + ' 分、' + snap.trains + ' 列' + (snap.loadPct > 0 ? '、平均满载 ' + snap.loadPct + '%' : '') : '') +
        (snap.lateRate > 0.03 ? '，晚点率 ' + Math.round(snap.lateRate * 100) + '%' : '') +
        (ev ? '，受「' + ev.title + '」影响' : '') + '。';
      const tk = {
        id: 'K' + (m.seq++), key, kind, persona,
        text: this._ticketText(kind, PERSONAS[persona] || PERSONAS.commuter, name, route, ev, snap),
        diagnosis: diag, snap, actions, actionType: '', actionLabel: '',
        station: name, lineId: lid, routeId: route ? route.id : '', eventId: ev ? ev.id : '',
        status: 'open', createdAt: now, createdDay: this.day, dueAt: now + 6 * 3600, checkAt: 0,
        baseline: null, followUp: '', escalation: '', followUps: 0, repeat: 0,
      };
      m.tickets.push(tk);
      if (m.tickets.length > 30) m.tickets.shift();
      m.lastTicketAt = now; m.lastTicketReal = this.realClock; m.stats.created++;
      this._pushNotice('_ticketNotices', { type: 'new', id: tk.id, text: '乘客诉求 · ' + name + '站：' + tk.text });
      return tk;
    }
    _diagnoseTickets() {
      const m = this.mail; if (!m || !this.routes.some(r => !r.closed)) return;
      const act = (this.events && this.events.active) || [];
      // 1) 站点拥挤 / 间隔 / 运力 / 站台 / 事件扰动
      const cands = [];
      for (const name of this._builtList) {
        const st = this.stations[name]; if (!st || !st.dests || !st.dests.length) continue;
        const cap = this.capOf(name); const ratio = st.waiting / Math.max(1, cap);
        if (st.waiting >= 180 || ratio > 0.70) cands.push({ name, ratio, waiting: st.waiting });
      }
      cands.sort((a, b) => b.waiting - a.waiting || b.ratio - a.ratio);
      for (const c of cands.slice(0, 4)) {
        const route = this._routeServing(c.name); const snap = this._ticketSnapshot(c.name, route);
        const ev = act.find(e => (e.station && e.station === c.name) || (e.lineId && route && e.lineId === route.lineId) || e.kind === 'rain') || null;
        let kind;
        const minFeasible = route && route.trains.length ? Math.ceil(this.routeRoundTripSec(route) / route.trains.length / 60) * 60 : 480;
        if (ev) kind = 'event';
        else if (snap.pressure > 0.45 || c.waiting >= 350) {
          if (route && snap.headway > 240 && snap.headway > minFeasible * 1.05) kind = 'headway';
          else if (route && (snap.loadPct >= 80 || snap.trains <= 2 || minFeasible > snap.headway)) kind = 'addTrain';
          else if (c.ratio > 0.65 && this.stations[c.name].platforms < P.maxPlatforms[DEF[c.name].tier]) kind = 'platform';
          else kind = 'crowd';
        } else if (c.waiting >= 220 && route && snap.headway > 300 && snap.headway > minFeasible * 1.05) kind = 'headway';
        if (kind) { if (this._makeTicket(kind, c.name, route, ev, snap)) break; }
      }
      // 2) 突发延误（非拥挤站但晚点突出）
      if ((this._ticketNotices || []).length < 3) {
        for (const r of this.routes) {
          if (r.closed || r.departCount <= 5) continue;
          const lr = r.lateCount / Math.max(1, r.departCount);
          if (lr < 0.18) continue;
          const ev = act.find(e => e.lineId === r.lineId) || null;
          if (ev) continue;
          const L = LINE[r.lineId]; const name = L.stations[r.fromIdx];
          const snap = this._ticketSnapshot(name, r);
          if (this._makeTicket('delay', name, r, null, snap)) break;
        }
      }
      // 3) 满意度问卷（每 4 游戏小时最多 1 次，满意度显著低于 82 时）
      if (this.sat < 82 && this.simTime - (m.lastSurveyAt == null ? -1e9 : m.lastSurveyAt) >= 4 * 3600) {
        const worst = this._builtList.length ? this._builtList[0] : (D.CITY.startStation || D.LINES[0].stations[0]);
        const route = this._routeServing(worst);
        const snap = this._ticketSnapshot(worst, route);
        if (this._makeTicket('satisfaction', worst, route, null, snap)) m.lastSurveyAt = this.simTime;
      }
    }
    actTicket(id, idx) {
      const tk = this.tickets().find(t => t.id === id);
      if (!tk) return { ok: false, msg: '诉求不存在' };
      if (tk.status === 'resolved') return { ok: false, msg: '该诉求已解决' };
      const act = tk.actions && tk.actions[Number(idx) || 0];
      if (!act) return { ok: false, msg: '暂无可执行处置' };
      const route = act.routeId ? this.routeById[act.routeId] : null;
      const baseline = this._ticketSnapshot(tk.station, this._routeServing(tk.station));
      let res = { ok: true, msg: '' }, cost = 0;
      if (act.type === 'headway') {
        if (!route) return { ok: false, msg: '交路已不存在' };
        if (!this.setRouteHeadway(route.id, act.sec)) return { ok: false, msg: '调整间隔失败' };
        res.msg = this.routeName(route) + ' 间隔已缩至 ' + Math.round(act.sec / 60) + ' 分钟';
      } else if (act.type === 'addTrain') {
        if (!route) return { ok: false, msg: '交路已不存在' };
        res = this.addTrain(route.id); if (!res.ok) return res;
        cost = this.trainPrice(route.modelId, route.consist);
        res.msg = '已为 ' + this.routeName(route) + ' 加开 1 列车';
      } else if (act.type === 'expandPlatform') {
        res = this.expandPlatform(act.station); if (!res.ok) return res;
        cost = res.cost || 0; res.msg = res.msg;
      } else if (act.type === 'openShortTurn') {
        res = { ok: true, msg: '已前往区间快车设置，开通后自动回访', goto: 'shortturn' };
      } else if (act.type === 'waitEvent') {
        res = { ok: true, msg: '已记录反馈，事件结束后自动回访' };
      } else return { ok: false, msg: '未知处置方式' };
      tk.actionType = act.type; tk.actionLabel = act.label; tk.status = 'pending';
      tk.baseline = baseline;
      tk.checkAt = act.type === 'waitEvent' ? this.simTime + 1800 : this.simTime + 3600;
      tk.dueAt = Math.max(tk.dueAt, tk.checkAt + 3600);
      this.today.ticketsDone = (this.today.ticketsDone || 0) + 1;
      this._pushNotice('_ticketNotices', { type: 'act', id: tk.id, text: '诉求处置 · ' + tk.station + '：' + res.msg + (cost ? '（' + this._wan(cost) + '）' : '') });
      return Object.assign({ cost }, res);
    }
    _updateTickets() {
      const m = this.mail; if (!m || !Array.isArray(m.tickets)) return;
      const now = this.simTime;
      let changed = false;
      for (const tk of m.tickets) {
        if (tk.status === 'resolved' || tk.status === 'expired') continue;
        if (tk.status === 'open') {
          if (now > tk.dueAt) { tk.status = 'expired'; m.stats.overdue = (m.stats.overdue || 0) + 1; changed = true; }
          continue;
        }
        if (tk.status !== 'pending' || now < tk.checkAt) continue;
        const route = tk.routeId ? this.routeById[tk.routeId] : this._routeServing(tk.station);
        const snap = this._ticketSnapshot(tk.station, route);
        const base = tk.baseline || snap;
        const drop = base.waiting - snap.waiting;
        const evActive = (this.events && this.events.active || []).some(e => (e.station && e.station === tk.station) || (e.lineId && route && e.lineId === route.lineId) || e.kind === 'rain');
        let ok = false;
        if (tk.actionType === 'waitEvent') ok = !evActive && (snap.pressure < 0.50 || this.sat >= 85);
        else if (tk.actionType === 'openShortTurn') ok = this.routes.some(r => !r.closed && r.service === 'shortturn' && route && r.lineId === route.lineId) && snap.pressure <= base.pressure + 0.05;
        else {
          const acted = (tk.actionType === 'headway' && snap.headway <= (tk.actions.find(a => a.type === 'headway') || {}).sec) ||
            (tk.actionType === 'expandPlatform' && snap.platforms > base.platforms) ||
            (tk.actionType === 'addTrain' && snap.trains > base.trains);
          ok = (snap.pressure < 0.45 || drop >= Math.max(80, base.waiting * 0.3) || (acted && snap.pressure < base.pressure - 0.05)) && this.sat >= base.sat - 3;
        }
        if (ok) {
          tk.status = 'resolved'; tk.followUp = '【回访】' + tk.station + '候车 ' + snap.waiting + ' 人（约 ' + snap.queueTrains + ' 列车定员），满意度 ' + Math.round(this.sat) + '%，乘客反馈已改善。';
          const rw = clamp(Math.round(this._demandPotential() * 0.008 / 1000) * 1000, 2000, 20000);
          this.cash += rw; this.today.subsidy += rw;
          m.stats.resolved = (m.stats.resolved || 0) + 1;
          if (!this.achv || !this.achv.stats) this.achv = this._blankAchv();
          this.achv.stats.resolvedTickets = (this.achv.stats.resolvedTickets || 0) + 1;
          this.achv.stats.bestResolvedSat = Math.max(this.achv.stats.bestResolvedSat || 0, this.sat);
          this._mail('praise', tk.followUp + ' 服务口碑奖励 ' + this._wan(rw) + '。', { key: 'tkres:' + tk.id, station: tk.station });
          this._pushNotice('_ticketNotices', { type: 'resolved', id: tk.id, text: '诉求已解决 · ' + tk.station + '：' + tk.followUp + ' 奖励 ' + this._wan(rw) });
        } else if (now > tk.dueAt || (tk.followUps || 0) >= 2) {
          tk.status = 'expired'; m.stats.overdue = (m.stats.overdue || 0) + 1;
          tk.escalation = '复查仍未达标，建议结合线路管理进一步调整运力或站台容量。';
        } else {
          tk.followUps = (tk.followUps || 0) + 1;
          tk.checkAt = now + 3600;
          const alt = tk.actions && tk.actions.find(a => a.type !== tk.actionType);
          tk.escalation = alt ? '回访未达标：当前候车 ' + snap.waiting + ' 人（约 ' + snap.queueTrains + ' 列车定员），可尝试「' + alt.label + '」。' : '回访未达标：当前候车 ' + snap.waiting + ' 人（约 ' + snap.queueTrains + ' 列车定员），建议继续加密班次。';
        }
        changed = true;
      }
      if (changed) this._checkAchievements();
    }

    /* ---------------- P1：瓶颈诊断 ---------------- */
    bottlenecks() {
      const stations = [];
      for (const n of this._builtList) {
        const st = this.stations[n]; const cap = Math.max(1, this.capOf(n)); const ratio = st.waiting / cap;
        if (st.waiting >= 100 || ratio > 0.55) stations.push({ name: n, waiting: Math.round(st.waiting), ratio, crowded: ratio > 0.95 });
      }
      stations.sort((a, b) => (b.ratio - a.ratio) || (b.waiting - a.waiting));
      const segMap = {};
      for (const t of this.trains) {
        if (t.state !== 'RUN' || !t.segId) continue;
        const sg = this.segs[t.segId]; if (!sg) continue;
        const r = clamp((t.load || 0) / Math.max(1, t.capacity || 1), 0, 1.5);
        const cur = segMap[t.segId]; if (!cur || cur.ratio < r) segMap[t.segId] = { segId: t.segId, lineId: sg.line, a: sg.a, b: sg.b, ratio: r, load: Math.round(t.load || 0), capacity: t.capacity || 0 };
      }
      const segs = Object.keys(segMap).map(k => segMap[k]).sort((a, b) => b.ratio - a.ratio).slice(0, 4);
      const routes = [];
      for (const r of this.routes) {
        if (r.closed) continue;
        const lr = r.departCount > 3 ? r.lateCount / Math.max(1, r.departCount) : 0;
        if (lr > 0.08) routes.push({ id: r.id, label: this.routeLabel(r), lateRate: lr, headway: r.headway, trains: r.trains.length, lineId: r.lineId });
      }
      routes.sort((a, b) => b.lateRate - a.lateRate);
      return { stations: stations.slice(0, 4), segs, routes: routes.slice(0, 3) };
    }
    _tickSystems() {
      this._updateWeather();
      this._updateDailyTasks();
      this._checkAchievements();
      this._updateEvents();
      this._updateMail();
      if (this.simTime - (this._ticketCheckT == null ? -1e9 : this._ticketCheckT) >= 60) { this._ticketCheckT = this.simTime; this._updateTickets(); }
      if (this.simTime - (this._ticketT == null ? -1e9 : this._ticketT) >= 60) { this._ticketT = this.simTime; this._diagnoseTickets(); }
    }

    /* ---------------- 交路 / 列车 ---------------- */
    _buildStops(route) {
      const L = LINE[route.lineId]; const stops = [];
      let custom = null;
      if (route.service === 'shortturn' && Array.isArray(route.customStops)) {
        const cs = route.customStops.filter(x => Number.isInteger(x) && x >= route.fromIdx && x <= route.toIdx).sort((a, b) => a - b);
        if (cs.length >= 2 && cs[0] === route.fromIdx && cs[cs.length - 1] === route.toIdx) custom = new Set(cs);
      }
      for (let i = route.fromIdx; i <= route.toIdx; i++) {
        if (custom) { if (!custom.has(i)) continue; }
        else if (route.service === 'express' && i !== route.fromIdx && i !== route.toIdx && DEF[L.stations[i]].weight < 2.0) continue;
        stops.push(i);
      }
      route._stops = stops; route._stopSet = new Set(stops);
    }
    // 区间快车仅在设定时段载客运行；窗口外回库待命，不占用正线
    routeActive(route) {
      if (!route || route.closed) return false;
      if (route.service === 'shortturn' && Array.isArray(route.runWindow) && route.runWindow.length === 2) {
        const s = this.serviceSec();
        return s >= route.runWindow[0] && s <= route.runWindow[1];
      }
      return true;
    }
    waitNextWindow(route) {
      if (route.service === 'shortturn' && Array.isArray(route.runWindow) && route.runWindow.length === 2) {
        const start = route.runWindow[0], end = route.runWindow[1], daySec = this.serviceSec() % 86400;
        if (daySec >= start && daySec <= end) return 1; // 当前就在运行时段内：1 秒后即可发车
        return Math.max(1, daySec < start ? start - daySec : 86400 - daySec + start);
      }
      return this.waitNextService(route.lineId, 1);
    }
    // 区间快车时段归类（容错旧档/近似时段）：am 早高峰 07:00–09:30 / pm 晚高峰 17:00–19:30 / all 全天 06:00–23:00
    shortTurnPeriod(route) {
      const w = route && route.runWindow;
      if (!Array.isArray(w) || w.length < 2) return 'am';
      if (w[0] === SHORT_WINDOWS.pm[0]) return 'pm';
      if (w[0] === SHORT_WINDOWS.all[0]) return 'all';
      if (w[0] === SHORT_WINDOWS.am[0]) return 'am';
      const s = Number(w[0]) || 0; let best = 'am', bd = 1e9;
      for (const k of ['am', 'pm', 'all']) { const dd = Math.abs(s - SHORT_WINDOWS[k][0]); if (dd < bd) { bd = dd; best = k; } }
      return best;
    }
    // 区间快车展示信息：时段名称、时间窗、当前状态（运行中 / 待命 HH:MM 开行 / 今日已收班）
    shortTurnInfo(route) {
      if (!route) return null;
      const period = this.shortTurnPeriod(route);
      const W = SHORT_WINDOWS[period] || SHORT_WINDOWS.am;
      const w = Array.isArray(route.runWindow) && route.runWindow.length >= 2 ? [Number(route.runWindow[0]) || W[0], Number(route.runWindow[1]) || W[1]] : [W[0], W[1]];
      const shortLabel = period === 'pm' ? '晚高峰' : period === 'all' ? '全天' : '早高峰';
      const active = this.routeActive(route);
      const now = this.serviceSec() % 86400;
      let statusKey = 'done', status = '今日已收班';
      if (active) { statusKey = 'active'; status = '运行中'; }
      else if (now < w[0]) { statusKey = 'wait'; status = '待命 ' + this.hhmm(w[0]) + ' 开行'; }
      return {
        period, window: [w[0], w[1]], windowLabel: W[2], rangeLabel: this.hhmm(w[0]) + '–' + this.hhmm(w[1]),
        shortLabel, label: shortLabel + '快车', active, statusKey, status,
        pillClass: statusKey === 'active' ? 'on' : statusKey === 'wait' ? 'blue' : 'off',
      };
    }
    // 按潮汐客流推荐区间快车：高峰出发与到达热度最高的站 + 覆盖走廊
    shortTurnRecommend(lineId, period) {
      const L = LINE[lineId]; if (!L) return null;
      const p = SHORT_WINDOWS[period] || SHORT_WINDOWS.am;
      const hr = Math.floor((p[0] + 1800) / 3600);
      const mw = MORNING_W[hr] || 0, ew = EVENING_W[hr] || 0;
      // 取本线最长连续已铺通区间段，保证推荐交路可实际运行
      let min = -1, max = -1, bestLen = 0, a = -1;
      for (let i = 0; i < L.stations.length - 1; i++) {
        const sg = this.segs[lineId + ':' + i];
        const ok = sg && sg.built && !sg.closed && this.stations[sg.a].built && this.stations[sg.b].built;
        if (ok) { if (a < 0) a = i; if (i - a + 1 > bestLen) { bestLen = i - a + 1; min = a; max = i + 1; } }
        else a = -1;
      }
      if (min < 0 || max - min < 1) return null;
      const scores = {};
      for (let i = min; i <= max; i++) {
        const n = L.stations[i], st = this.stations[n], pf = PROFILE[n];
        if (!st || !st.built) continue;
        const oF = pf ? Math.max(0.05, (1 + (pf.mo - 1) * mw + (pf.eo - 1) * ew) / pf.avg) : 1;
        const iF = pf ? Math.max(0.05, (1 + (pf.md - 1) * mw + (pf.ed - 1) * ew) / pf.avg) : 1;
        scores[i] = Math.round(DEF[n].weight * (oF * 0.55 + iF * 0.45) * 100) / 100;
      }
      const ordered = Object.keys(scores).map(Number).sort((a, b) => scores[b] - scores[a]);
      const n = max - min + 1;
      const target = clamp(Math.ceil(n * 0.45), Math.min(3, n), Math.min(10, n));
      const pick = new Set(ordered.slice(0, target)); pick.add(min); pick.add(max);
      const stops = Array.from(pick).sort((a, b) => a - b);
      const total = Object.values(scores).reduce((a, b) => a + b, 0);
      const cover = stops.reduce((a, i) => a + (scores[i] || 0), 0);
      return {
        lineId, period: SHORT_WINDOWS[period] ? period : 'am', window: [p[0], p[1]], label: p[2],
        fromIdx: min, toIdx: max, stops, scores,
        coverPct: Math.round(cover / Math.max(1, total) * 100),
        skipCount: n - stops.length,
      };
    }
    nextStopIdx(route, fromIdx, dir) {
      const stops = route._stops || [];
      if (dir === 1) { for (const s of stops) if (s > fromIdx) return s; }
      else { for (let k = stops.length - 1; k >= 0; k--) if (stops[k] < fromIdx) return stops[k]; }
      return undefined;
    }
    routeName(route) { const L = LINE[route.lineId]; return L.stations[route.fromIdx] + ' → ' + L.stations[route.toIdx]; }
    routeLabel(route) { const L = LINE[route.lineId]; return L.name + ' ' + L.nick + ' · ' + this.routeName(route); }
    routeRoundTripSec(route) {
      const stops = route._stops || [route.fromIdx, route.toIdx]; let one = 0;
      for (let k = 1; k < stops.length; k++) {
        for (let i = stops[k - 1]; i < stops[k]; i++) one += this.segTravelSec(this.segs[route.lineId + ':' + i]) * this._travelMul(route.lineId, route.lineId + ':' + i);
        one += 55;
      }
      return 2 * one + 2 * P.turnSec;
    }
    createRoute(o) {
      const L = LINE[o.lineId]; if (!L) return { ok: false, msg: '线路不存在' };
      const fromIdx = Math.min(o.fromIdx, o.toIdx), toIdx = Math.max(o.fromIdx, o.toIdx);
      if (fromIdx === toIdx) return { ok: false, msg: '起终点不能相同' };
      for (let i = fromIdx; i < toIdx; i++) { const s = this.segs[o.lineId + ':' + i]; if (!s || !s.built || s.closed) return { ok: false, msg: '区间尚未铺通' }; }
      const modelId = o.modelId || DEFAULT_MODEL_ID;
      if (!this.modelUnlocked(modelId)) return { ok: false, msg: '车型未解锁' };
      const consist = o.consist === 'long' && MODEL[modelId].longOk ? 'long' : 'std';
      const price = this.trainPrice(modelId, consist);
      if (this.cash < price) return { ok: false, msg: '资金不足，无法购车' };
      const route = {
        id: 'R' + (this.counters.route++), lineId: o.lineId, fromIdx, toIdx,
        modelId, consist, headway: clamp(o.headway || 480, P.minHeadwaySec, P.maxHeadwaySec),
        service: ['local', 'express', 'shortturn'].indexOf(o.service) >= 0 ? o.service : 'local',
        customStops: o.service === 'shortturn' && Array.isArray(o.customStops) ? o.customStops.slice() : null,
        runWindow: o.service === 'shortturn' && Array.isArray(o.runWindow) && o.runWindow.length === 2 ? o.runWindow.slice() : null,
        first: o.first == null ? this.lineOp(o.lineId, 1)[0] : o.first, last: o.last == null ? this.lineOp(o.lineId, 1)[1] : o.last,
        trains: [], departCount: 0, lateCount: 0, lastDepart: { '1': -1e9, '-1': -1e9 },
        boarded: 0, rev: 0, dayBoarded: 0, dayRev: 0, createdDay: this.day, closed: false, benchmark: null,
      };
      if (route.service === 'shortturn') {
        if (!route.runWindow) route.runWindow = SHORT_WINDOWS.am.slice(0, 2);
        this._buildStops(route);
        if (route._stops.length < 2) {
          const rec = this.shortTurnRecommend(o.lineId, 'am');
          route.customStops = rec ? rec.stops : null;
          this._buildStops(route);
        }
      } else this._buildStops(route);
      this.routes.push(route); this.routeById[route.id] = route;
      this.recomputeNetwork();
      this._buyTrain(route, 1);
      if (this.settings.oldPlayer) {
        const plan = this.computeAutoPlan();
        const item = plan.items.find(x => x.routeId === route.id);
        if (item) { if (item.headwayChange) this.setRouteHeadway(route.id, item.headwayNeed); if (item.buy > 0) this._buyTrain(route, item.buy); }
      }
      if (this._mail) this._mail('news', '【新线发车】' + L.name + '（' + L.nick + '）新交路「' + this.routeName(route) + '」首班车已发出，间隔 ' + Math.round(route.headway / 60) + ' 分钟。', { key: 'route:' + route.id, lineId: route.lineId });
      return { ok: true, route };
    }
    _buyTrain(route, n) {
      for (let k = 0; k < n; k++) {
        const idx = route.trains.length;
        const atIdx = idx % 2 === 0 ? route.fromIdx : route.toIdx;
        const dir = idx % 2 === 0 ? 1 : -1;
        const price = this.trainPrice(route.modelId, route.consist);
        if (this.cash < price) break;
        this.cash -= price; this.today.invest += price;
        const t = {
          id: String(LINE[route.lineId].no).padStart(2, '0') + String(this.counters.train++).padStart(4, '0'),
          routeId: route.id, modelId: route.modelId, consist: route.consist,
          capacity: this.trainCapacityBy(route.modelId, route.consist),
          cur: atIdx, toIdx: atIdx, dir, state: 'DWELL', timer: 4, progress: 0, segId: null, runTime: 0, onboard: {}, load: 0,
        };
        this.trains.push(t); this.trainById[t.id] = t; route.trains.push(t.id);
      }
    }
    addTrain(routeId) {
      const route = this.routeById[routeId]; if (!route) return { ok: false, msg: '线路不存在' };
      const price = this.trainPrice(route.modelId, route.consist);
      if (this.cash < price) return { ok: false, msg: '资金不足' };
      const before = route.trains.length; this._buyTrain(route, 1);
      return { ok: before !== route.trains.length, msg: before !== route.trains.length ? '已增开 1 列' : '资金不足' };
    }
    dispatchFrom(stationName, dirStationName, modelId, consist, headway, service) {
      const d = DEF[stationName];
      let lineId = null, i = -1, j = -1;
      for (const lid of d.lines) {
        const L = LINE[lid]; const a = L.stations.indexOf(stationName), b = L.stations.indexOf(dirStationName);
        if (a >= 0 && b >= 0 && Math.abs(a - b) === 1) {
          const s = this.segs[lid + ':' + Math.min(a, b)];
          if (s && s.built && !s.closed) { lineId = lid; i = Math.min(a, b); j = Math.max(a, b); break; }
        }
      }
      if (lineId == null) return { ok: false, msg: '与相邻站之间尚未铺通' };
      const main = this._mainRoute(lineId);
      if (main && main.fromIdx <= i && main.toIdx >= j) {
        const r = this.addTrain(main.id);
        return r.ok ? { ok: true, route: main, added: true } : r;
      }
      const res = this.openLineStation(lineId, stationName, { modelId, consist, headway, service });
      if (!res.ok) return res;
      if (!res.created) {
        const add = this.addTrain(res.route.id);
        if (!add.ok) return { ok: true, route: res.route, added: false, msg: res.msg + '，资金不足未增开列车' };
      }
      return { ok: true, route: res.route, added: true, msg: res.msg };
    }
    closeRoute(routeId) {
      const r = this.routeById[routeId]; if (!r) return { ok: false };
      r.closed = true;
      for (const tid of r.trains) { const t = this.trainById[tid]; if (t) delete this.trainById[tid]; }
      this.trains = this.trains.filter(t => t.routeId !== routeId);
      this.routes = this.routes.filter(x => x.id !== routeId); delete this.routeById[routeId];
      this.recomputeNetwork();
      return { ok: true };
    }
    setRouteRange(routeId, fromIdx, toIdx) {
      const r = this.routeById[routeId]; if (!r) return { ok: false, msg: '线路不存在' };
      const L = LINE[r.lineId];
      const a = Math.max(0, Math.min(fromIdx, toIdx)), b = Math.min(L.stations.length - 1, Math.max(fromIdx, toIdx));
      if (a === b) return { ok: false, msg: '至少选择两站' };
      for (let i = a; i < b; i++) { const sg = this.segs[r.lineId + ':' + i]; if (!sg || !sg.built || sg.closed) return { ok: false, msg: '区间尚未铺通' }; }
      r.fromIdx = a; r.toIdx = b; this._buildStops(r);
      r.trains.forEach((tid, k) => { const t = this.trainById[tid]; if (t) { t.cur = k % 2 === 0 ? a : b; t.dir = k % 2 === 0 ? 1 : -1; t.state = 'TURN'; t.timer = 5; t.onboard = {}; t.load = 0; t.progress = 0; } });
      r.lastDepart = { '1': -1e9, '-1': -1e9 }; r.departCount = 0; r.lateCount = 0;
      this.recomputeNetwork();
      return { ok: true, msg: '交路已调整为 ' + L.stations[a] + '—' + L.stations[b] };
    }
    // 本线所有「最大连续已铺通区间段」，返回站序号区间 [{a,b}]：站 a 到站 b 之间每个区间均已铺通
    _builtRuns(lineId) {
      const L = LINE[lineId]; if (!L) return [];
      const runs = []; let cur = null;
      for (let i = 0; i < L.stations.length - 1; i++) {
        const sg = this.segs[lineId + ':' + i];
        const ok = sg && sg.built && !sg.closed && this.stations[sg.a] && this.stations[sg.a].built && this.stations[sg.b] && this.stations[sg.b].built;
        if (ok) { if (!cur) cur = { a: i, b: i + 1 }; else cur.b = i + 1; }
        else if (cur) { runs.push(cur); cur = null; }
      }
      if (cur) runs.push(cur);
      return runs;
    }
    // 本线主交路：站站停（local）中跨度最大的一条；区间快车/大站快车属于附加运力，不算主线
    _mainRoute(lineId) {
      let best = null;
      for (const r of this.routes) {
        if (r.closed || r.lineId !== lineId || r.service !== 'local') continue;
        const span = r.toIdx - r.fromIdx, bs = best ? best.toIdx - best.fromIdx : -1;
        if (!best || span > bs || (span === bs && r.trains.length > best.trains.length) ||
          (span === bs && r.trains.length === best.trains.length && r.createdDay < best.createdDay)) best = r;
      }
      return best;
    }
    // 合并同线首尾相接/重叠的站站停交路为一条连续主交路（不重置在途列车，车辆与收益统计全部保留）
    // 用于修复「每开通一站就多出一条两站短交路」的旧存档与旧操作
    _healLocalRoutes(lineId) {
      const locals = this.routes.filter(r => !r.closed && r.lineId === lineId && r.service === 'local')
        .sort((a, b) => a.fromIdx - b.fromIdx || a.toIdx - b.toIdx);
      if (locals.length < 2) return false;
      const clusters = []; let cur = [];
      for (const r of locals) {
        if (!cur.length || r.fromIdx <= cur[cur.length - 1].toIdx + 1) cur.push(r);
        else { clusters.push(cur); cur = [r]; }
      }
      if (cur.length) clusters.push(cur);
      let changed = false;
      for (const cl of clusters) {
        if (cl.length < 2) continue;
        const a = Math.min(...cl.map(r => r.fromIdx)), b = Math.max(...cl.map(r => r.toIdx));
        let allBuilt = true;
        for (let i = a; i < b; i++) { const sg = this.segs[lineId + ':' + i]; if (!sg || !sg.built || sg.closed) { allBuilt = false; break; } }
        if (!allBuilt) continue;
        const primary = cl.slice().sort((x, y) => (y.toIdx - y.fromIdx) - (x.toIdx - x.fromIdx) || y.trains.length - x.trains.length || x.createdDay - y.createdDay)[0];
        primary.fromIdx = a; primary.toIdx = b; this._buildStops(primary);
        for (const r of cl) {
          if (r === primary) continue;
          for (const tid of r.trains) {
            const t = this.trainById[tid]; if (!t) continue;
            t.routeId = primary.id;
            t.cur = Math.max(a, Math.min(b, t.cur));
            t.toIdx = Math.max(a, Math.min(b, t.toIdx));
            primary.trains.push(tid);
          }
          primary.boarded += r.boarded; primary.rev += r.rev;
          primary.dayBoarded = (primary.dayBoarded || 0) + (r.dayBoarded || 0); primary.dayRev = (primary.dayRev || 0) + (r.dayRev || 0);
          primary.departCount += r.departCount; primary.lateCount += r.lateCount;
          for (const d of ['1', '-1']) primary.lastDepart[d] = Math.max(primary.lastDepart[d], r.lastDepart[d]);
          this.routes = this.routes.filter(x => x !== r); delete this.routeById[r.id];
        }
        changed = true;
      }
      return changed;
    }
    // 一键通车 / 发车：按线路主交路一次性扩展到整段连续已铺通区间，而不是只在相邻两站之间开短交路
    openLineStation(lineId, stationName, opts) {
      const L = LINE[lineId]; if (!L) return { ok: false, msg: '线路不存在' };
      const idx = L.stations.indexOf(stationName);
      if (idx < 0) return { ok: false, msg: '该站不在本线' };
      if (!this.stations[stationName] || !this.stations[stationName].built) return { ok: false, msg: '车站尚未铺通' };
      const runs = this._builtRuns(lineId);
      const run = runs.find(x => idx >= x.a && idx <= x.b) || runs.find(x => x.b === idx - 1) || runs.find(x => x.a === idx + 1);
      if (!run) return { ok: false, msg: '相邻区间尚未铺通' };
      this._healLocalRoutes(lineId);
      const main = this._mainRoute(lineId);
      const o = opts || {};
      const linked = main && main.fromIdx <= run.b + 1 && main.toIdx >= run.a - 1 ? main : null;
      if (linked) {
        if (linked.fromIdx <= run.a && linked.toIdx >= run.b) return { ok: true, route: linked, created: false, msg: '本线已通车至 ' + stationName };
        const a = Math.min(linked.fromIdx, run.a), b = Math.max(linked.toIdx, run.b);
        for (let i = a; i < b; i++) { const sg = this.segs[lineId + ':' + i]; if (!sg || !sg.built || sg.closed) return { ok: false, msg: '区间尚未铺通' }; }
        linked.fromIdx = a; linked.toIdx = b; this._buildStops(linked);
        this._healLocalRoutes(lineId); // 扩展后可能连通另一段独立交路，继续合并为一条主线
        this.recomputeNetwork();
        return { ok: true, route: this._mainRoute(lineId) || linked, created: false, msg: '已通车 · ' + L.name + ' 交路延伸至 ' + L.stations[a] + '—' + L.stations[b] };
      }
      const service = o.service === 'express' ? 'express' : 'local';
      const res = this.createRoute({ lineId, fromIdx: run.a, toIdx: run.b, modelId: o.modelId || DEFAULT_MODEL_ID, consist: o.consist, headway: o.headway || 480, service });
      if (res.ok) { res.created = true; res.msg = '已发车 · ' + L.name + ' ' + L.stations[run.a] + '—' + L.stations[run.b]; }
      return res;
    }
    // 待开通新站 / 待发车新线段：按「主线交路 vs 最大连续已铺通段」判断，一次通车新增整段站点
    pendingOpenings() {
      const map = {};
      for (const lid in LINE) {
        const L = LINE[lid]; if (!L) continue;
        const main = this._mainRoute(lid);
        for (const run of this._builtRuns(lid)) {
          if (main && main.fromIdx <= run.a && main.toIdx >= run.b) continue;
          const linked = main && main.fromIdx <= run.b + 1 && main.toIdx >= run.a - 1 ? main : null;
          let anchor;
          if (linked) anchor = linked.toIdx < run.b ? run.b : run.a;
          else {
            let bestW = -1; anchor = run.a;
            for (let i = run.a; i <= run.b; i++) { const w = DEF[L.stations[i]].weight || 0; if (w > bestW) { bestW = w; anchor = i; } }
          }
          const cand = {
            station: L.stations[anchor], lineId: lid, lineName: L.name, nick: L.nick, color: L.color,
            kind: linked ? 'extend' : 'newline', routeId: linked ? linked.id : null,
            fromIdx: run.a, toIdx: run.b, trains: linked ? linked.trains.length : 0, span: run.b - run.a,
            label: L.stations[run.a] + '—' + L.stations[run.b]
          };
          const cur = map[cand.station];
          if (!cur || cand.span > cur.span) map[cand.station] = cand;
        }
      }
      return Object.values(map);
    }
    // 兼容旧入口：把新站并入本线主交路整段（保留在途列车，不重置运行）
    extendRoute(routeId, stationName) {
      const r = this.routeById[routeId]; if (!r || r.closed) return { ok: false, msg: '交路不存在' };
      return this.openLineStation(r.lineId, stationName);
    }
    setRouteHeadway(routeId, sec) {
      const r = this.routeById[routeId]; if (!r) return false;
      r.headway = clamp(sec, P.minHeadwaySec, P.maxHeadwaySec); r.lastDepart = { '1': -1e9, '-1': -1e9 };
      return true;
    }
    setRouteService(routeId, service, period) {
      const r = this.routeById[routeId]; if (!r) return false;
      r.service = ['local', 'express', 'shortturn'].indexOf(service) >= 0 ? service : 'local';
      if (r.service === 'shortturn') {
        const per = (period && SHORT_WINDOWS[period]) ? period : this.shortTurnPeriod(r);
        if (!r.runWindow || period) { const W = SHORT_WINDOWS[per] || SHORT_WINDOWS.am; r.runWindow = [W[0], W[1]]; }
        if (!r.customStops) { const rec = this.shortTurnRecommend(r.lineId, per); r.customStops = rec ? rec.stops : null; }
      }
      this._buildStops(r);
      r.trains.forEach((tid, k) => { const t = this.trainById[tid]; if (t) { t.cur = k % 2 === 0 ? r.fromIdx : r.toIdx; t.dir = k % 2 === 0 ? 1 : -1; t.state = 'TURN'; t.timer = 5; t.onboard = {}; t.load = 0; t.progress = 0; } });
      this.recomputeNetwork();
      return true;
    }
    setShortTurn(routeId, o) {
      const r = this.routeById[routeId]; if (!r || r.closed) return { ok: false, msg: '交路不存在' };
      const L = LINE[r.lineId]; o = o || {};
      const lastIdx = L.stations.length - 1;
      let a = Math.max(0, Math.min(lastIdx - 1, toInt(o.fromIdx, r.fromIdx)));
      let b = Math.max(0, Math.min(lastIdx, toInt(o.toIdx, r.toIdx)));
      if (a > b) { const t = a; a = b; b = t; }
      if (a === b) { if (b < lastIdx) b++; else a--; }
      for (let i = a; i < b; i++) { const sg = this.segs[r.lineId + ':' + i]; if (!sg || !sg.built || sg.closed) return { ok: false, msg: '所选区间尚未铺通' }; }
      const w = SHORT_WINDOWS[o.period] || SHORT_WINDOWS.am;
      let stops = Array.isArray(o.stops) ? o.stops.filter(x => Number.isInteger(x) && x >= a && x <= b).sort((x, y) => x - y) : [];
      if (stops.length < 2 || stops[0] !== a || stops[stops.length - 1] !== b) {
        const rec = this.shortTurnRecommend(r.lineId, o.period || 'am');
        stops = rec ? rec.stops.filter(x => x >= a && x <= b) : [];
        if (stops.length < 2 || stops[0] !== a || stops[stops.length - 1] !== b) stops = [a, b];
      }
      r.fromIdx = a; r.toIdx = b; r.service = 'shortturn'; r.customStops = stops; r.runWindow = [w[0], w[1]];
      this._buildStops(r);
      r.trains.forEach((tid, k) => {
        const t = this.trainById[tid]; if (!t) return;
        t.cur = k % 2 === 0 ? a : b; t.dir = k % 2 === 0 ? 1 : -1;
        t.state = 'IDLE'; t.timer = this.waitNextWindow(r); t.onboard = {}; t.load = 0; t.progress = 0;
      });
      this.recomputeNetwork();
      return { ok: true, msg: '区间快车已更新 · ' + w[2] + ' · 停 ' + stops.length + ' 站' };
    }
    setRouteModel(routeId, modelId, consist) {
      const r = this.routeById[routeId]; if (!r) return { ok: false, msg: '线路不存在' };
      if (!this.modelUnlocked(modelId)) return { ok: false, msg: '车型未解锁' };
      consist = consist === 'long' && MODEL[modelId].longOk ? 'long' : 'std';
      const oldP = this.trainPrice(r.modelId, r.consist), newP = this.trainPrice(modelId, consist);
      const diff = Math.max(0, newP - oldP) * r.trains.length;
      if (this.cash < diff) return { ok: false, msg: '资金不足，换底需 ' + this._wan(diff) };
      this.cash -= diff; this.today.invest += diff;
      r.modelId = modelId; r.consist = consist;
      for (const tid of r.trains) { const t = this.trainById[tid]; if (t) { t.modelId = modelId; t.consist = consist; t.capacity = this.trainCapacityBy(modelId, consist); } }
      return { ok: true, msg: '已更换车底' };
    }
    setBenchmark(routeId, trainId) { const r = this.routeById[routeId]; if (!r) return; r.benchmark = trainId === r.benchmark ? null : trainId; }
    _wan(v) { return (v / 10000).toFixed(0) + ' 万'; }

    /* ---------------- 自动配车 ---------------- */
    // 高峰小时该交路单方向最大上客需求：按各站去向的首跳方向与交路停站匹配后汇总
    _routePeak(route, factor) {
      const hr = Math.floor(((this.dayTime + 21600) % 86400) / 3600);
      if (this._shareHour !== hr) this._refreshHourShares(hr);
      const mw = MORNING_W[hr] || 0, ew = EVENING_W[hr] || 0;
      const L = LINE[route.lineId]; const stops = route._stops || [route.fromIdx, route.toIdx];
      const maxCurve = P._peakCurve || (P._peakCurve = Math.max.apply(null, P.hourlyCurve));
      const hourShare = maxCurve / 24;
      const daily = { '1': 0, '-1': 0 };
      for (const i of stops) {
        const name = L.stations[i]; const st = this.stations[name];
        if (!st.dests || !st.dests.length) continue;
        const pf = PROFILE[name];
        const oF = Math.max(0.05, (1 + (pf.mo - 1) * mw + (pf.eo - 1) * ew) / pf.avg);
        const wDaily = DEF[name].weight * P.baseDemand * factor * oF * this.demandMulAt(name);
        for (const d of st.dests) {
          if (!d.edges || !d.edges.length) continue;
          if (d.edges[0].line !== route.lineId) continue;
          const hop = d.path[1] && d.path[1].name; if (!hop) continue;
          const hopIdx = L.stations.indexOf(hop); if (hopIdx < 0) continue;
          const step = hopIdx - i; if (step !== 1 && step !== -1) continue;
          if (this.nextStopIdx(route, i, step) !== hopIdx) continue;
          daily[step > 0 ? '1' : '-1'] += wDaily * d.share;
        }
      }
      return Math.max(daily['1'], daily['-1']) * hourShare;
    }
    computeAutoPlan() {
      const factor = 0.4 + 0.6 * this.sat / 100;
      const items = []; const warnings = { segments: [], platforms: [] };
      const lineWarn = {};
      const presets = [480, 300, 180, 120];
      for (const route of this.routes) {
        if (route.closed) continue;
        const L = LINE[route.lineId]; const stops = route._stops || [route.fromIdx, route.toIdx];
        const rt = this.routeRoundTripSec(route);
        const cap = this.trainCapacity(route);
        const peak = this._routePeak(route, factor);
        // 平均每位乘客乘坐的站数（均匀 OD 近似），据此估算一列车一趟能运送的人次（含座位周转）
        const nStops = stops.length;
        const avgRideStops = clamp((nStops + 1) / 3, 1, Math.max(1, nStops - 1));
        const turnover = clamp((nStops - 1) / avgRideStops, 1, Math.max(1, nStops - 1));
        const tripsPerTrain = cap * turnover;
        const hwCap = 3600 * tripsPerTrain / Math.max(1, peak); // 满足断面客流的最大发车间隔
        // 建议间隔：当前间隔够用则保持；不够则缩短到能承载客流的最大预设档（120/180/300/480）
        let hwTarget = route.headway;
        if (hwCap < hwTarget) {
          hwTarget = presets.find(v => v <= hwCap) || P.minHeadwaySec;
          hwTarget = clamp(hwTarget, P.minHeadwaySec, P.maxHeadwaySec);
        }
        // 在满足客流前提下可放宽到的最大预设间隔（间隔过密会多配不必要的车）
        const hwRelax = clamp(presets.find(v => v <= hwCap) || P.minHeadwaySec, P.minHeadwaySec, P.maxHeadwaySec);
        const needIfRelax = Math.max(1, Math.ceil(rt / hwRelax));
        const have = route.trains.length;
        const price = this.trainPrice(route.modelId, route.consist);
        // 若按当前间隔增配的车辆总价已超出可动用资金，则退回到满足客流的经济间隔（少买车、放宽间隔）
        let need = Math.max(1, Math.ceil(rt / hwTarget));
        if (need > have && hwRelax > hwTarget && needIfRelax < need && (need - have) * price > this.cash) {
          hwTarget = hwRelax; need = needIfRelax;
        }
        const deficit = Math.max(0, need - have);
        const cost = deficit * price;
        const load = peak / Math.max(1, (3600 / hwTarget) * tripsPerTrain);
        if (load > 0.95) {
          for (let i = route.fromIdx; i < route.toIdx; i++) {
            const key = route.lineId + ':' + i;
            if (!lineWarn[key] || lineWarn[key].load < load) lineWarn[key] = { segId: key, lineId: route.lineId, a: L.stations[i], b: L.stations[i + 1], load, deficit };
          }
        }
        // 站台：折返作业同时占用 ceil(折返时间 / 间隔) 个站台，再加 1 个到发缓冲
        const needHere = Math.max(1, Math.ceil(P.turnSec / hwTarget) + 1);
        for (const idx of [route.fromIdx, route.toIdx]) {
          const name = L.stations[idx]; const st = this.stations[name];
          if (needHere > st.platforms) warnings.platforms.push({ station: name, need: needHere, platforms: st.platforms });
        }
        items.push({ routeId: route.id, lineId: route.lineId, label: L.name + ' ' + this.routeName(route), deficit, need, have, cost, price, modelId: route.modelId, consist: route.consist, headwayNeed: Math.round(hwTarget), headwayNow: route.headway, headwayChange: hwTarget !== route.headway, relaxHeadway: hwRelax, needIfRelax, load });
      }
      let left = this.cash, full = true, totalAffordCost = 0;
      for (const it of items) {
        if (!it.deficit) { it.buy = 0; it.affordCost = 0; continue; }
        const canBuy = Math.min(it.deficit, Math.floor(left / it.price));
        it.buy = canBuy; const c = canBuy * it.price; it.affordCost = c; left -= c; totalAffordCost += c;
        if (canBuy < it.deficit) full = false;
      }
      let totalCost = 0, totalDeficit = 0;
      for (const it of items) { totalCost += it.cost; totalDeficit += it.deficit; }
      const headwayChanges = items.filter(it => it.headwayChange);
      warnings.segments = Object.values(lineWarn).sort((a, b) => b.load - a.load).slice(0, 5);
      warnings.platforms.sort((a, b) => (b.need / b.platforms) - (a.need / a.platforms));
      return { items, warnings, totalCost, totalDeficit, totalAffordCost, canFully: full, cashAfter: this.cash - totalAffordCost, headwayChanges };
    }
    applyAutoPlan(plan) {
      const added = [];
      for (const it of plan.items) {
        const r = this.routeById[it.routeId]; if (!r) continue;
        if (it.headwayChange && it.headwayNeed) this.setRouteHeadway(r.id, it.headwayNeed);
        if (!it.buy) continue;
        const before = r.trains.length; this._buyTrain(r, it.buy);
        if (r.trains.length !== before) added.push({ routeId: r.id, n: r.trains.length - before });
      }
      return added;
    }

    /* ---------------- 需求生成 ---------------- */
    generateDemand(dt) {
      if (this.dayTime >= 64800) return;
      const clockHour = Math.floor(((this.dayTime + 21600) % 86400) / 3600);
      const curve = P.hourlyCurve[clockHour] || 0; if (curve <= 0) return;
      if (this._shareHour !== clockHour) this._refreshHourShares(clockHour);
      const factor = 0.4 + 0.6 * this.sat / 100;
      const svc = this.serviceSec();
      const actLines = {};
      for (const r of this.routes) if (!r.closed && this.routeActive(r)) actLines[r.lineId] = 1;
      this._activeLines = actLines;
      for (const n of this._builtList) {
        if (this._served && !this._served.stops[n]) continue;
        const st = this.stations[n]; if (!st.dests.length) continue;
        // 该站所在线路若仅有区间快车且当前不在运行时段：不生成候车
        if (!st.dests.some(d => actLines[d._line])) continue;
        // 运营时段外（首班前 / 末班后）不产生候车；首末班按该站实际交路经过时刻
        if (st._openAt != null && (svc < st._openAt || svc > st._closeAt)) continue;
        // 出发强度随站点属性与时段变化（早高峰居住区多、晚高峰就业区多），日总量已归一
        const daily = DEF[n].weight * P.baseDemand * factor * (st._originF || 1) * this.demandMulAt(n);
        const add = daily / 86400 * dt * curve;
        if (add <= 0) continue;
        const cap = this.capOf(n);
        if (st.waiting >= cap - 1e-6) { st.denied += add; this.today.denied += add; continue; }
        const room = cap - st.waiting; let placed = 0;
        const shares = st._shares || null;
        // 某一去向的首跳方向末班已过：不再生成该方向候车，并在现有候车中剔除
        const ok = []; let avail = 0;
        for (let di = 0; di < st.dests.length; di++) {
          const d = st.dests[di]; const w = st._byDir && st._byDir[d._line + '|' + d._dir];
          const open = !w || svc <= w.last;
          ok.push(open);
          if (open) avail += shares ? shares[di] : d.share;
        }
        if (avail <= 0) continue;
        for (let di = 0; di < st.dests.length; di++) {
          if (!ok[di]) continue;
          const d = st.dests[di];
          let q = add * ((shares ? shares[di] : d.share) / avail);
          if (placed + q > room) q = Math.max(0, room - placed);
          if (q <= 0) continue;
          st.groups[d.name] = (st.groups[d.name] || 0) + q;
          placed += q;
        }
        st.waiting += placed; st.generated += placed; st.dayGen += placed; this.today.generated += placed; this.hourly[clockHour] += placed;
        if (placed < add - 1e-9) { st.denied += add - placed; this.today.denied += add - placed; }
      }
    }
    // 停运清场：末班已过 / 线路已无在途列车的方向与车站，把等不到车的残留候车清零（不再显示有人）
    _sweepClosedWaiting() {
      const svc = this.serviceSec();
      const activeLine = {};
      for (const t of this.trains) {
        if (t.state === 'IDLE') continue;
        const r = this.routeById[t.routeId]; if (r && !r.closed && this.routeActive(r)) activeLine[r.lineId] = 1;
      }
      const noneActive = !Object.keys(activeLine).length;
      for (const n of this._builtList) {
        const st = this.stations[n];
        const hasGroups = st.groups && Object.keys(st.groups).length > 0;
        if (!(st.waiting > 0) && !hasGroups) continue;
        if (noneActive || st._closeAt == null || svc > st._closeAt || svc < st._openAt) { st.waiting = 0; st.groups = {}; st.gkm = {}; continue; }
        if (!hasGroups) { st.waiting = 0; st.gkm = {}; continue; }
        let changed = false;
        for (const dest in st.groups) {
          const entry = st.dests.find(d => d.name === dest);
          if (!entry) { delete st.groups[dest]; if (st.gkm) delete st.gkm[dest]; changed = true; continue; }
          const w = st._byDir && st._byDir[entry._line + '|' + entry._dir];
          // 该方向末班已过，或该线路当天已无任何在途/待发列车：乘客不再等待
          if ((w && svc > w.last) || !activeLine[entry._line]) { delete st.groups[dest]; if (st.gkm) delete st.gkm[dest]; changed = true; }
        }
        if (changed) {
          let sum = 0; for (const k in st.groups) sum += st.groups[k];
          st.waiting = sum;
        }
      }
    }

    /* ---------------- 列车运行 ---------------- */
    advanceTrains(dt) {
      for (const t of this.trains) {
        const route = this.routeById[t.routeId]; if (!route) continue;
        this._advanceTrain(t, route, dt);
      }
    }
    _advanceTrain(t, route, dt) {
      let remain = dt, guard = 0; const L = LINE[route.lineId];
      while (remain > 1e-6 && guard++ < 5) {
        if (t.state === 'IDLE') {
          // 区间快车窗口外：直接按当前时钟校准回库等待，避免读档/快进跨时段后仍沉睡
          if (route.service === 'shortturn' && !this.routeActive(route)) { t.timer = this.waitNextWindow(route); break; }
          // 回库待命：等到该方向首班时刻再上客出发
          const step = Math.min(remain, t.timer); t.timer -= step; remain -= step;
          if (t.timer <= 1e-6) {
            if (!this.routeActive(route)) { t.timer = this.waitNextWindow(route); break; }
            this._boardAt(t, route, t.cur);
            t.state = 'DWELL';
            t.timer = clamp(P.dwellBaseSec + t._lastBoard / P.boardPerSec, P.dwellBaseSec, P.dwellMaxSec);
          }
        } else if (t.state === 'DWELL' || t.state === 'TURN') {
          const step = Math.min(remain, t.timer); t.timer -= step; remain -= step;
          if (t.timer <= 1e-6) {
            if (t.state === 'TURN') {
              t.dir = -t.dir;
              if (!this.inService(route.lineId, t.dir)) {
                // 末班已过（或首班未到）：不载客，回库等下一个运营时段
                t.state = 'IDLE'; t.timer = this.waitNextService(route.lineId, t.dir);
              } else if (!this.routeActive(route)) {
                // 区间快车窗口外：回库等下一个高峰时段
                t.state = 'IDLE'; t.timer = this.waitNextWindow(route);
              } else {
                this._boardAt(t, route, t.cur);
                t.state = 'DWELL';
                t.timer = clamp(P.dwellBaseSec + t._lastBoard / P.boardPerSec, P.dwellBaseSec, P.dwellMaxSec);
              }
            } else {
              const atTerminal = (t.cur === route.fromIdx && t.dir === 1) || (t.cur === route.toIdx && t.dir === -1);
              if (atTerminal && !this.inService(route.lineId, t.dir)) {
                // 终点站到了末班 / 首班前的时刻：不发车，回库待命
                t.state = 'IDLE'; t.timer = this.waitNextService(route.lineId, t.dir);
                continue;
              }
              if (atTerminal && !this.routeActive(route)) {
                t.state = 'IDLE'; t.timer = this.waitNextWindow(route);
                continue;
              }
              if (atTerminal) this._recordDeparture(route, t.dir);
              const ns = this.nextStopIdx(route, t.cur, t.dir);
              if (ns === undefined) { t.state = 'TURN'; t.timer = 2; continue; }
              const nxt = t.cur + t.dir;
              const seg = this.segs[route.lineId + ':' + Math.min(t.cur, nxt)];
              t.state = 'RUN'; t.progress = 0; t.segId = seg.id; t.toIdx = nxt; t.runTime = this.segTravelSec(seg) * this._travelMul(seg.line, seg.id);
            }
          }
        } else if (t.state === 'RUN') {
          const need = t.runTime * (1 - t.progress);
          const step = Math.min(remain, need);
          t.progress = Math.min(1, t.progress + step / Math.max(0.1, t.runTime));
          remain -= step;
          if (t.progress >= 1 - 1e-9) {
            t.cur = t.toIdx; t.progress = 0;
            const isStop = route._stopSet.has(t.cur);
            const terminal = t.cur === route.fromIdx || t.cur === route.toIdx;
            if (terminal) {
              this._alightAt(t, route, L.stations[t.cur]);
              t.onboard = {}; t.load = 0;
              t.state = 'TURN'; t.timer = P.turnSec;
            } else if (!this.routeActive(route)) {
              // 区间快车时段刚结束：空车通过至终点回库，不中途乘降
              const nxt = t.cur + t.dir;
              const seg = this.segs[route.lineId + ':' + Math.min(t.cur, nxt)];
              t.state = 'RUN'; t.progress = 0; t.segId = seg.id; t.toIdx = nxt; t.runTime = this.segTravelSec(seg) * this._travelMul(seg.line, seg.id);
            } else if (isStop) {
              this._alightAt(t, route, L.stations[t.cur]);
              this._boardAt(t, route, t.cur);
              t.state = 'DWELL';
              t.timer = clamp(P.dwellBaseSec + (t._lastBoard + t._lastAlight) / P.boardPerSec, P.dwellBaseSec, P.dwellMaxSec);
            } else {
              const nxt = t.cur + t.dir;
              const seg = this.segs[route.lineId + ':' + Math.min(t.cur, nxt)];
              t.state = 'RUN'; t.progress = 0; t.segId = seg.id; t.toIdx = nxt; t.runTime = this.segTravelSec(seg) * this._travelMul(seg.line, seg.id);
            }
          }
        } else break;
      }
    }
    _alightAt(t, route, stationName) {
      const st = this.stations[stationName]; let al = 0, load = 0;
      for (const key in t.onboard) {
        const g = t.onboard[key];
        if (g.alightAt === stationName) {
          if (g.dest === stationName) {
            // 严格按本城现行里程分段票价结算（不加综合系数/车型系数）
            const rev = D.fare(g.km) * g.count;
            this.cash += rev; this.today.revenue += rev; route.rev += rev; route.dayRev = (route.dayRev || 0) + rev; this.today.alighted += g.count;
          } else {
            const entry = st.dests.find(d => d.name === g.dest);
            const w = entry && st._byDir && st._byDir[entry._line + '|' + entry._dir];
            const svc = this.serviceSec();
            // 若换乘方向末班已过 / 站已收车：乘客不会滞留，直接出站离开
            if (entry && (!w || svc <= w.last)) {
              st.groups[g.dest] = (st.groups[g.dest] || 0) + g.count;
              if (!st.gkm) st.gkm = {};
              st.gkm[g.dest] = (st.gkm[g.dest] || 0) + (g.km || 0) * g.count; // 换乘连续里程：带上前一程已乘里程
              st.waiting += g.count; this.today.transferred += g.count;
            }
          }
          delete t.onboard[key]; al += g.count;
        } else load += g.count;
      }
      t.load = load; t._lastAlight = al;
    }
    _boardAt(t, route, idx) {
      const L = LINE[route.lineId]; const stationName = L.stations[idx]; const st = this.stations[stationName];
      const nextIdx = this.nextStopIdx(route, idx, t.dir); if (nextIdx === undefined) { t._lastBoard = 0; return; }
      const nextName = L.stations[nextIdx];
      let space = t.capacity - t.load; let boarded = 0;
      for (const dest in st.groups) {
        const count = st.groups[dest]; if (count <= 1e-9) continue;
        const entry = st.dests.find(d => d.name === dest); if (!entry || !entry.path[1]) continue;
        if (entry.path[1].name !== nextName) continue;
        if (entry.edges[0].line !== route.lineId) continue;
        let j = 1, km = entry.edges[0].km;
        while (j < entry.edges.length && entry.edges[j].line === route.lineId) { km += entry.edges[j].km; j++; }
        const alightName = entry.path[j].name;
        const alightIdx = L.stations.indexOf(alightName);
        if (!route._stopSet.has(alightIdx)) continue;
        const take = Math.min(count, space); if (take <= 0) break;
        // 换乘连续计费：记录每位乘客在本站之前已乘坐的里程（同一去向取平均）
        const avgKm = (st.gkm && st.gkm[dest]) ? st.gkm[dest] / Math.max(1e-9, count) : 0;
        st.groups[dest] -= take;
        if (st.gkm && st.gkm[dest] != null) st.gkm[dest] -= avgKm * take;
        if (st.groups[dest] < 1e-6) { delete st.groups[dest]; if (st.gkm) delete st.gkm[dest]; }
        st.waiting = Math.max(0, st.waiting - take); st.served += take; st.dayServed += take;
        const key = alightName + '|' + dest;
        const g = t.onboard[key] || (t.onboard[key] = { dest, alightAt: alightName, count: 0, km: 0 });
        g.km = ((g.km || 0) * g.count + (avgKm + km) * take) / (g.count + take);
        g.count += take;
        space -= take; boarded += take;
        this.today.boarded += take; route.boarded += take; route.dayBoarded = (route.dayBoarded || 0) + take;
      }
      t.load = t.capacity - space; t._lastBoard = boarded;
    }
    _recordDeparture(route, dir) {
      if (route.service === 'shortturn') { if (this.today) this.today.stDepart = (this.today.stDepart || 0) + 1; if (this.achv && this.achv.stats) this.achv.stats.stTotal++; }
      const k = dir > 0 ? '1' : '-1'; const last = route.lastDepart[k]; const now = this.simTime;
      if (last > -1e8) {
        route.departCount++;
        if (now - last > route.headway * 1.8) route.lateCount++;
      } else route.departCount++;
      route.lastDepart[k] = now;
    }

    /* ---------------- 满意度 / 指标 ---------------- */
    computeSatisfaction() {
      let maxCrowd = 0, crowded = 0;
      for (const n of this._builtList) {
        const st = this.stations[n];
        const cap = this.capOf(n); const ratio = st.waiting / Math.max(1, cap);
        if (st.waiting > (st.dayPeak || 0)) st.dayPeak = st.waiting;
        if (ratio > maxCrowd) maxCrowd = ratio;
        if (ratio > 0.95) crowded++;
      }
      const parked = {};
      for (const t of this.trains) {
        if (t.state !== 'TURN') continue;
        const route = this.routeById[t.routeId]; if (!route) continue;
        const name = LINE[route.lineId].stations[t.cur];
        parked[name] = (parked[name] || 0) + 1;
      }
      let parkRatio = 0;
      for (const n in parked) { const r = parked[n] / Math.max(1, this.stations[n].platforms); if (r > parkRatio) parkRatio = r; }
      const parkScore = clamp((parkRatio - 1) / 2, 0, 1);
      const crowdScore = clamp((maxCrowd - 0.75) / 0.25, 0, 1);
      let dep = 0, late = 0;
      for (const r of this.routes) { dep += r.departCount; late += r.lateCount; }
      const lateRate = dep > 0 ? late / dep : 0;
      const pressure = Math.max(parkScore, crowdScore);
      this.sat = clamp(100 - 60 * pressure - 40 * lateRate, 0, 100);
      this._crowded = crowded; this._maxCrowd = maxCrowd; this._lateRate = lateRate; this._parkRatio = parkRatio;
      return this.sat;
    }

    /* ---------------- 时间推进 ---------------- */
    update(dtReal) {
      if (this.paused) return;
      const rdt = Math.min(0.1, Math.max(0, dtReal));
      const dt = rdt * this.speed * P.timeScale;
      if (dt <= 0) return;
      const n = Math.min(90, Math.max(1, Math.ceil(dt / 5.0)));
      const step = dt / n, rstep = rdt / n;
      for (let i = 0; i < n; i++) this._step(step, rstep);
    }
    _step(dt, rdt) {
      // realClock 始终按真实推进（缺省时按当前倍速折算回 1x 真实秒），保证高倍速下消息限速生效
      this.realClock = (this.realClock || 0) + (rdt != null ? rdt : Math.min(0.1, Math.max(0, dt / (P.timeScale * Math.max(1, this.speed)))));
      this.dayTime += dt; this.simTime += dt;
      if (this.dayTime >= 86400) { this.dayTime -= 86400; this._rollDay(); }
      if (this._building.size) {
        const done = [];
        for (const id of this._building) { const s = this.segs[id]; s.progress += dt / Math.max(1, s.buildDur); if (s.progress >= 1) done.push(id); }
        for (const id of done) { this._building.delete(id); this._buildDone(id, false); }
      }
      this.generateDemand(dt);
      this.advanceTrains(dt);
      if (this.dayTime > 57600) this._sweepClosedWaiting(); // 22:00 后随时清理已收车方向/车站的残留候车
      const cost = (this.trains.length * P.trainCostPerDay + this._builtList.length * P.stationCostPerDay + this._builtKm * P.kmCostPerDay) * dt / 86400;
      this.today.cost += cost; this.cash -= cost;
      if (this.simTime - this._satT >= 5) { this._satT = this.simTime; this.computeSatisfaction(); this._tickSystems(); }
    }
    _rollDay() {
      this._updateDailyTasks();
      this.computeSatisfaction();
      const t = this.today;
      const summary = {
        day: this.day, boarded: Math.round(t.boarded), alighted: Math.round(t.alighted), revenue: Math.round(t.revenue),
        cost: Math.round(t.cost), profit: Math.round(t.revenue - t.cost), sat: Math.round(this.sat * 10) / 10,
        servedRate: t.generated > 0 ? clamp(t.alighted / t.generated, 0, 1) : 1, lateRate: this._lateRate || 0,
        crowded: this._crowded || 0, maxCrowd: this._maxCrowd || 0, subsidy: Math.round(t.subsidy), invest: Math.round(t.invest),
        denied: Math.round(t.denied), cash: Math.round(this.cash),
        dailyDone: this.daily ? this.daily.tasks.filter(x => x.done).length : 0, dailyTotal: this.daily ? this.daily.tasks.length : 0, dailyReward: this.daily ? (this.daily.reward || 0) : 0,
      };
      this.history.push(summary); if (this.history.length > 90) this.history.shift();
      this.cumulative += summary.boarded;
      this.lastReport = summary;
      // 成就统计与连续天数（先更新连续计数再检查解锁）
      if (this.achv && this.achv.stats) {
        const st = this.achv.stats;
        st.bestBoarded = Math.max(st.bestBoarded || 0, summary.boarded); st.bestRevenue = Math.max(st.bestRevenue || 0, summary.revenue);
        st.bestProfit = Math.max(st.bestProfit || 0, summary.profit);
        for (const n of this._builtList) { const d = this.stations[n].dayServed || 0; if (d > st.bestStationServed) { st.bestStationServed = d; } }
        if (summary.boarded > 0) {
          if ((summary.lateRate || 0) < 0.02) st.noLateStreak = (st.noLateStreak || 0) + 1; else st.noLateStreak = 0;
          if ((summary.sat || 0) >= 92) st.satStreak = (st.satStreak || 0) + 1; else st.satStreak = 0;
        }
      }
      this._checkAchievements();
      // 周报 / 月度评级（基于 history 聚合；奖励先记账，跨天后计入新一天财政拨款）
      this._pendingRatingBonus = 0;
      if (this.day % 7 === 0) {
        const wk = this._buildRating('week', this.day - 6, this.day);
        if (wk) {
          this.lastWeekly = wk;
          this.ratings.weeks.push(wk.brief); if (this.ratings.weeks.length > 12) this.ratings.weeks.shift();
          if (wk.bonus > 0) { this.cash += wk.bonus; this._pendingRatingBonus += wk.bonus; }
        }
      }
      {
        const pd = this.dateParts(this.day), nd = this.dateParts(this.day + 1);
        if (nd.y !== pd.y || nd.m !== pd.m) {
          const monthStart = Math.round((Date.UTC(pd.y, pd.m - 1, 1) - Date.UTC(P.startYear || 2026, 0, 1)) / 86400000) + 1;
          const mo = this._buildRating('month', monthStart, this.day);
          if (mo) {
            this.lastMonthly = mo;
            this.ratings.months.push(mo.brief); if (this.ratings.months.length > 12) this.ratings.months.shift();
            if (mo.bonus > 0) { this.cash += mo.bonus; this._pendingRatingBonus += mo.bonus; }
          }
        }
      }
      // 年度累计（2026-01-01 起；跨年后自动生成上一年度报告并开启新年度累计）
      const y = this.dateParts(summary.day).y;
      if (!this.yearStats || this.yearStats.year !== y) this.yearStats = this._blankYear(y);
      const ys = this.yearStats;
      ys.days++; ys.boarded += summary.boarded; ys.alighted += summary.alighted; ys.revenue += summary.revenue; ys.cost += summary.cost;
      ys.subsidy += summary.subsidy; ys.invest += summary.invest; ys.denied += summary.denied; ys.satSum += summary.sat;
      if (summary.boarded > ys.peakBoard) { ys.peakBoard = summary.boarded; ys.peakDay = summary.day; ys.peakDate = this.dateString(summary.day); }
      const nextY = this.dateParts(summary.day + 1).y;
      if (nextY !== y) {
        this.lastAnnual = Object.assign({}, ys, { avgSat: ys.days ? ys.satSum / ys.days : 0, endCash: Math.round(this.cash), endStations: this._builtList.length, endLines: this.routes.length, endTasks: this.tasks.done.length });
        this.yearStats = this._blankYear(nextY);
      }
      this.day++;
      this.today = this._blankToday(); this.today.day = this.day;
      if (this._pendingRatingBonus) { this.today.subsidy += this._pendingRatingBonus; this._pendingRatingBonus = 0; }
      for (const n of this._builtList) { const st = this.stations[n]; st.lastPeak = st.dayPeak || 0; st.dayPeak = 0; st.waiting = 0; st.groups = {}; st.gkm = {}; st.dayGen = 0; st.dayServed = 0; }
      for (const r of this.routes) { r.departCount = Math.round(r.departCount * 0.5); r.lateCount = Math.round(r.lateCount * 0.5); r.lastDepart = { '1': -1e9, '-1': -1e9 }; r.dayBoarded = 0; r.dayRev = 0; }
      this.hourly = new Array(24).fill(0);
      if (this.settings.oldPlayer) { try { const plan = this.computeAutoPlan(); if (plan.totalDeficit || (plan.headwayChanges && plan.headwayChanges.length)) this.applyAutoPlan(plan); } catch (e) {} }
      this._newDaily(1);
      this._checkAchievements();
      if (this._mail) this._mail('news', '【今日早报】' + this.dateLabel(this.day) + '：昨日运走 ' + fmtInt(summary.alighted) + ' 人次，票款 ¥' + fmtInt(summary.revenue) + '，满意度 ' + Math.round(summary.sat) + '%。', { key: 'morning:' + this.day });
      this._saveStore();
    }
    consumeReport() { const r = this.lastReport; this.lastReport = null; return r; }
    consumeAnnual() { const a = this.lastAnnual; this.lastAnnual = null; return a; }

    /* ---------------- 统计辅助 ---------------- */
    metrics() {
      const built = this._builtList;
      let waiting = 0; for (const n of built) waiting += this.stations[n].waiting;
      return {
        day: this.day, clock: this.clockString(), cash: this.cash, sat: this.sat,
        pax: Math.round(this.today.boarded), revenue: Math.round(this.today.revenue), cost: Math.round(this.today.cost),
        profit: Math.round(this.today.revenue - this.today.cost), waiting: Math.round(waiting),
        lines: this.routes.length, stations: built.length, lateRate: this._lateRate || 0, maxCrowd: this._maxCrowd || 0, crowded: this._crowded || 0,
      };
    }
    stationInfo(name) {
      const st = this.stations[name]; const d = DEF[name];
      const cap = this.capOf(name); const ratio = st.waiting / Math.max(1, cap);
      const peakWaiting = Math.round(Math.max(st.dayPeak || 0, st.lastPeak || 0));
      const peakRatio = peakWaiting / Math.max(1, cap);
      const maxPlatforms = Math.max(P.maxPlatforms[d.tier], st.platforms); // 旧档保留已建站台，不回退资产
      let parked = 0;
      for (const t of this.trains) {
        if (t.state !== 'TURN') continue;
        const r = this.routeById[t.routeId]; if (!r) continue;
        if (LINE[r.lineId].stations[t.cur] === name) parked++;
      }
      const serveRate = st.dayGen > 0 ? clamp(st.dayServed / st.dayGen, 0, 1) : 1;
      const served = !!(this._served && this._served.stops[name]);
      const demand = served ? Math.round(d.weight * P.baseDemand * (0.4 + 0.6 * this.sat / 100) * (st._originF || 1) * this.demandMulAt(name)) : 0;
      const advice = maxPlatforms <= st.platforms ? '到顶' : !served ? '待通车' : peakRatio >= 0.75 ? '建议扩建' : peakRatio >= 0.5 ? '视客流扩建' : '容量充足';
      return { name, def: d, built: st.built, served, platforms: st.platforms, maxPlatforms, cap, waiting: Math.round(st.waiting), waitingExact: st.waiting, ratio, peakWaiting, peakRatio, advice, parked, serveRate, demand, denied: st.denied, tier: d.tier, expandCost: this.platformExpandCost(name), groups: st.groups, dests: st.dests };
    }
    stationArrivals(name, limit) {
      limit = limit || 12; const out = [];
      for (const t of this.trains) {
        if (t.state === 'IDLE') continue; // 回库待命，不显示为即将到站列车
        const route = this.routeById[t.routeId]; if (!route) continue;
        const L = LINE[route.lineId]; const target = L.stations.indexOf(name);
        if (target < route.fromIdx || target > route.toIdx || !route._stopSet.has(target)) continue;
        let eta = 0;
        if (t.state === 'DWELL' || t.state === 'TURN') eta += Math.max(0, t.timer);
        if (t.state === 'RUN') eta += t.runTime * (1 - t.progress);
        let cur = t.cur, dir = t.dir, guard = 0;
        while (cur !== target && guard++ < 80) {
          const forward = dir === 1 ? target > cur : target < cur;
          if (!forward) break;
          const nxt = cur + dir; const seg = this.segs[route.lineId + ':' + Math.min(cur, nxt)];
          eta += this.segTravelSec(seg) + (route._stopSet.has(nxt) ? P.dwellBaseSec : 0) + ((nxt === route.fromIdx || nxt === route.toIdx) ? P.turnSec : 0);
          cur = nxt;
        }
        if (cur !== target) continue;
        out.push({ trainId: t.id, routeId: route.id, lineId: route.lineId, from: L.stations[route.fromIdx], to: L.stations[route.toIdx], dir: t.dir, eta: Math.max(0, eta), cars: t.consist === 'long' ? 8 : MODEL[t.modelId].cars, platform: ((parseInt(t.id.slice(-2), 10) || 1) % Math.max(1, this.stations[name].platforms)) + 1, load: t.load, capacity: t.capacity, late: route.departCount > 0 && route.lateCount / route.departCount > 0.3 });
      }
      out.sort((a, b) => a.eta - b.eta);
      return out.slice(0, limit);
    }

    /* ---------------- 存档 ---------------- */
    serialize() {
      const st = {};
      for (const n in this.stations) { const x = this.stations[n]; st[n] = { built: x.built, platforms: x.platforms, waiting: x.waiting, groups: x.groups, gkm: x.gkm || {}, served: x.served, generated: x.generated, denied: x.denied, dayGen: x.dayGen, dayServed: x.dayServed, expanded: x.expanded, dayPeak: x.dayPeak || 0, lastPeak: x.lastPeak || 0 }; }
      const sg = {};
      for (const id in this.segs) { const x = this.segs[id]; sg[id] = { built: x.built, building: x.building, progress: x.progress, grade: x.grade, buildDur: x.buildDur, limit: x.limit, closed: x.closed }; }
      return JSON.stringify({
        v: 1, build: this.build, city: this.cityId, savedAt: Date.now(),
        meta: { day: this.day, clock: this.clockString(), cash: Math.round(this.cash), sat: Math.round(this.sat), lines: this.routes.length, stations: Object.keys(this.stations).filter(n => this.stations[n].built).length },
        state: {
          day: this.day, dayTime: this.dayTime, simTime: this.simTime, cash: this.cash, sat: this.sat,
          routes: this.routes.map(r => ({ id: r.id, lineId: r.lineId, fromIdx: r.fromIdx, toIdx: r.toIdx, modelId: r.modelId, consist: r.consist, headway: r.headway, service: r.service, customStops: r.customStops, runWindow: r.runWindow, first: r.first, last: r.last, trains: r.trains, departCount: r.departCount, lateCount: r.lateCount, lastDepart: r.lastDepart, boarded: r.boarded, rev: r.rev, dayBoarded: r.dayBoarded || 0, dayRev: r.dayRev || 0, createdDay: r.createdDay, benchmark: r.benchmark })),
          trains: this.trains.map(t => ({ id: t.id, routeId: t.routeId, modelId: t.modelId, consist: t.consist, capacity: t.capacity, cur: t.cur, toIdx: t.toIdx, dir: t.dir, state: t.state, timer: t.timer, progress: t.progress, segId: t.segId, runTime: t.runTime, onboard: t.onboard, load: t.load })),
          stations: st, segs: sg, tasks: this.tasks, today: this.today, history: this.history,
          cumulative: this.cumulative, counters: this.counters, settings: this.settings, hourly: this.hourly, yearStats: this.yearStats, buildDir: this.buildDir || {},
          daily: this.daily, achv: this.achv, ratings: this.ratings, events: this.events,
          weather: this.weather ? { code: this.weather.code, level: this.weather.level, temp: this.weather.temp, wind: this.weather.wind, alert: this.weather.alert, source: this.weather.source, since: this.weather.since, until: this.weather.until, name: this.weather.name, icon: this.weather.icon, desc: this.weather.desc, advice: this.weather.advice, liveDay: this.weather.liveDay || 0 } : null,
          mail: this.mail ? { feed: this.mail.feed, unread: this.mail.unread, tickets: this.mail.tickets, stats: this.mail.stats, seq: this.mail.seq, lastTicketAt: this.mail.lastTicketAt, lastSurveyAt: this.mail.lastSurveyAt } : null,
        },
      });
    }
    loadState(raw) {
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!o || typeof o !== 'object' || !o.state || typeof o.state !== 'object') throw new Error('无效存档');
      if (o.v > 1) throw new Error('存档版本过高');
      const s = o.state;
      const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
      const int = (v, d) => Math.round(num(v, d));
      const clampN = (v, a, b, d) => Math.min(b, Math.max(a, num(v, d)));
      this._savedAt = num(o.savedAt, 0);
      this.day = Math.max(1, int(s.day, 1));
      this.dayTime = clampN(s.dayTime, 0, 86399.999, 0);
      this.simTime = Math.max(0, num(s.simTime, 0));
      this.cash = num(s.cash, P.initialCash);
      this.sat = clampN(s.sat, 0, 100, 100);

      // ---- 线路（过滤失效/越界条目，兼容旧版本与数据更新） ----
      const validModels = {}; for (const id in MODEL) validModels[id] = 1;
      const savedRoutes = Array.isArray(s.routes) ? s.routes : [];
      const routes = []; const usedIds = {};
      for (const r of savedRoutes) {
        if (!r || typeof r !== 'object') continue;
        const L = LINE[r.lineId]; if (!L) continue;
        let a = int(r.fromIdx, NaN), b = int(r.toIdx, NaN);
        if (!isFinite(a) || !isFinite(b)) continue;
        if (a > b) { const t = a; a = b; b = t; }
        if (a < 0 || b >= L.stations.length || b - a < 1) continue; // 索引越界：整条交路丢弃，不臆造区间
        const modelId = validModels[r.modelId] ? r.modelId : DEFAULT_MODEL_ID;
        let id = (typeof r.id === 'string' && r.id && !usedIds[r.id]) ? r.id : '';
        if (!id) { let k = routes.length + 1; do { id = 'R' + (k++); } while (usedIds[id]); }
        usedIds[id] = 1;
        routes.push({
          id, lineId: r.lineId, fromIdx: a, toIdx: b, modelId,
          consist: (r.consist === 'long' && MODEL[modelId].longOk) ? 'long' : 'std',
          headway: clampN(r.headway, P.minHeadwaySec, P.maxHeadwaySec, 480),
          service: ['local', 'express', 'shortturn'].indexOf(r.service) >= 0 ? r.service : 'local',
          customStops: Array.isArray(r.customStops) ? r.customStops.filter(x => Number.isInteger(x)) : null,
          runWindow: Array.isArray(r.runWindow) && r.runWindow.length === 2 ? [num(r.runWindow[0], 25200), num(r.runWindow[1], 34200)] : null,
          first: num(r.first, 21600), last: num(r.last, 86400),
          trains: Array.isArray(r.trains) ? r.trains.filter(x => typeof x === 'string') : [],
          departCount: Math.max(0, int(r.departCount, 0)), lateCount: Math.max(0, int(r.lateCount, 0)),
          lastDepart: (r.lastDepart && typeof r.lastDepart === 'object') ? { '1': num(r.lastDepart['1'], -1e9), '-1': num(r.lastDepart['-1'], -1e9) } : { '1': -1e9, '-1': -1e9 },
          boarded: Math.max(0, num(r.boarded, 0)), rev: Math.max(0, num(r.rev, 0)),
          dayBoarded: Math.max(0, num(r.dayBoarded, 0)), dayRev: Math.max(0, num(r.dayRev, 0)),
          createdDay: Math.max(1, int(r.createdDay, 1)), benchmark: typeof r.benchmark === 'string' ? r.benchmark : null, closed: false,
        });
      }
      this.routes = routes; this.routeById = {};
      for (const r of this.routes) {
        this.routeById[r.id] = r;
        if (r.service === 'shortturn' && !r.runWindow) r.runWindow = SHORT_WINDOWS.am.slice(0, 2);
        this._buildStops(r);
      }

      // ---- 列车 ----
      const savedTrains = Array.isArray(s.trains) ? s.trains : [];
      const trains = []; const trainIds = {}; const OK_STATE = { DWELL: 1, TURN: 1, RUN: 1, IDLE: 1 };
      for (const t of savedTrains) {
        if (!t || typeof t !== 'object') continue;
        const r = this.routeById[t.routeId]; if (!r) continue;
        let id = (typeof t.id === 'string' && t.id && !trainIds[t.id]) ? t.id : '';
        if (!id) { let n = trains.length + 1, cand; do { cand = r.lineId.replace(/^L/, '').padStart(2, '0') + String(n++).padStart(4, '0'); } while (trainIds[cand]); id = cand; }
        trainIds[id] = 1;
        const modelId = validModels[t.modelId] ? t.modelId : r.modelId;
        const consist = (t.consist === 'long' && MODEL[modelId].longOk) ? 'long' : 'std';
        const cur = Math.max(r.fromIdx, Math.min(r.toIdx, int(t.cur, r.fromIdx)));
        const onboard = {};
        if (t.onboard && typeof t.onboard === 'object') {
          for (const k in t.onboard) {
            const g = t.onboard[k];
            if (g && typeof g === 'object' && typeof g.dest === 'string' && typeof g.alightAt === 'string' && num(g.count, 0) > 0) {
              onboard[k] = { dest: g.dest, alightAt: g.alightAt, count: num(g.count, 0), km: Math.max(0, num(g.km, 0)) };
            }
          }
        }
        trains.push({
          id, routeId: r.id, modelId, consist, capacity: Math.max(1, num(t.capacity, this.trainCapacityBy(modelId, consist))),
          cur, toIdx: Math.max(r.fromIdx, Math.min(r.toIdx, int(t.toIdx, cur))), dir: t.dir === -1 ? -1 : 1,
          state: OK_STATE[t.state] ? t.state : 'DWELL', timer: Math.max(0, num(t.timer, 4)),
          progress: clampN(t.progress, 0, 1, 0), segId: typeof t.segId === 'string' ? t.segId : null,
          runTime: Math.max(1, num(t.runTime, 60)), onboard, load: Math.max(0, num(t.load, 0)),
          _lastBoard: 0, _lastAlight: 0,
        });
      }
      this.trains = trains; this.trainById = {};
      for (const t of this.trains) this.trainById[t.id] = t;
      for (const r of this.routes) {
        const mine = trains.filter(t => t.routeId === r.id).map(t => t.id);
        r.trains = mine.length ? mine : r.trains.filter(id => trainIds[id]);
      }
      // ---- 站点 ----
      this.stations = {};
      for (const n in DEF) {
        const base = { built: false, platforms: P.initPlatforms[DEF[n].tier], waiting: 0, groups: {}, gkm: {}, dests: [], served: 0, generated: 0, denied: 0, dayGen: 0, dayServed: 0, expanded: 0, dayPeak: 0, lastPeak: 0 };
        const sv = (s.stations && typeof s.stations === 'object' && s.stations[n]) || {};
        base.built = !!sv.built;
        // 旧档兼容：参数下调后保留已建站台数，不强制回收玩家资产
        base.platforms = Math.max(1, Math.min(999, Math.max(P.maxPlatforms[DEF[n].tier], int(sv.platforms, base.platforms))));
        base.waiting = Math.max(0, num(sv.waiting, 0));
        if (sv.groups && typeof sv.groups === 'object') { for (const k in sv.groups) { const v = num(sv.groups[k], 0); if (v > 0) base.groups[k] = v; } }
        if (sv.gkm && typeof sv.gkm === 'object') { for (const k in sv.gkm) { if (base.groups[k]) { const v = num(sv.gkm[k], 0); if (v >= 0) base.gkm[k] = v; } } }
        base.served = Math.max(0, num(sv.served, 0)); base.generated = Math.max(0, num(sv.generated, 0));
        base.denied = Math.max(0, num(sv.denied, 0)); base.dayGen = Math.max(0, num(sv.dayGen, 0)); base.dayServed = Math.max(0, num(sv.dayServed, 0)); base.expanded = Math.max(0, int(sv.expanded, 0));
        base.dayPeak = Math.max(0, num(sv.dayPeak, 0)); base.lastPeak = Math.max(0, num(sv.lastPeak, 0));
        this.stations[n] = base;
      }

      // ---- 区间 ----
      this.segs = {};
      for (const id in SEGDEF) {
        const d = SEGDEF[id]; const L = LINE[d.line];
        const base = { id, line: d.line, i: d.i, a: d.a, b: d.b, km: d.km, built: false, building: false, progress: 0, grade: L.vmax, buildDur: 0, limit: 0, closed: false };
        const sv = (s.segs && typeof s.segs === 'object' && s.segs[id]) || {};
        base.built = !!sv.built;
        base.building = !!sv.building && !base.built;
        base.progress = base.built ? 1 : clampN(sv.progress, 0, 1, 0);
        const g = Number(sv.grade); base.grade = (g === 80 || g === 100 || g === 120 || g === 160) ? g : L.vmax;
        base.buildDur = Math.max(1, num(sv.buildDur, base.km / P.buildKmPerDay * 86400));
        base.limit = Math.max(0, num(sv.limit, 0));
        base.closed = !!sv.closed;
        this.segs[id] = base;
      }
      // 已铺通区间两端站自动视为已建（修复残缺旧档）
      for (const id in this.segs) {
        const sg = this.segs[id];
        if (sg.built) { if (!this.stations[sg.a].built) this.stations[sg.a].built = true; if (!this.stations[sg.b].built) this.stations[sg.b].built = true; }
      }
      // 没有任何已铺通区间的存档视为残缺（如空壳 state），抛出以走备份/新档流程
      let _anyBuilt = false; for (const id in this.segs) { if (this.segs[id].built) { _anyBuilt = true; break; } }
      if (!_anyBuilt) throw new Error('存档缺少已建区间');
      // 合并历史碎片化站站停交路（如「罗湖→国贸」「国贸→老街」两条两站短交路）为一条连续主线
      for (const lid in LINE) this._healLocalRoutes(lid);

      // ---- 任务 / 当日 / 历史 ----
      const done = (s.tasks && Array.isArray(s.tasks.done)) ? s.tasks.done.filter(id => TASK[id]) : [];
      const curTask = (s.tasks && typeof s.tasks.current === 'string' && TASK[s.tasks.current]) ? s.tasks.current : ((D.TASKS.find(t => done.indexOf(t.id) < 0) || {}).id || null);
      this.tasks = { done, current: curTask };
      this.today = this._blankToday();
      if (s.today && typeof s.today === 'object') { for (const k in this.today) { const v = s.today[k]; if (typeof v === 'number' && isFinite(v)) this.today[k] = Math.max(0, v); } }
      this.history = Array.isArray(s.history) ? s.history.filter(x => x && typeof x === 'object' && isFinite(x.day)).slice(-90) : [];
      this.cumulative = Math.max(0, num(s.cumulative, 0));
      this.yearStats = this._blankYear(this.dateParts(this.day).y);
      if (s.yearStats && typeof s.yearStats === 'object' && s.yearStats.year === this.yearStats.year) {
        for (const k of ['days', 'boarded', 'alighted', 'generated', 'denied', 'revenue', 'cost', 'subsidy', 'invest', 'satSum', 'peakBoard', 'peakDay']) this.yearStats[k] = Math.max(0, num(s.yearStats[k], 0));
        this.yearStats.peakDate = typeof s.yearStats.peakDate === 'string' ? s.yearStats.peakDate : '';
      }
      this.hourly = (Array.isArray(s.hourly) && s.hourly.length === 24) ? s.hourly.map(v => Math.max(0, num(v, 0))) : new Array(24).fill(0);
      this.counters = { route: Math.max(1, int(s.counters && s.counters.route, 1)), train: Math.max(1, int(s.counters && s.counters.train, 1)), event: Math.max(1, int(s.counters && s.counters.event, 1)), mail: Math.max(1, int(s.counters && s.counters.mail, 1)) };
      for (const r of this.routes) { const m = /^R(\d+)$/.exec(r.id); if (m) this.counters.route = Math.max(this.counters.route, Number(m[1]) + 1); }
      for (const t of this.trains) { const m = /(\d{4})$/.exec(t.id); if (m) this.counters.train = Math.max(this.counters.train, Number(m[1]) + 1); }

      // ---- 设置 ----
      const sv2 = (s.settings && typeof s.settings === 'object') ? s.settings : {};
      const tracks = Array.isArray(sv2.tracks) ? sv2.tracks.map(Boolean).slice(0, 6) : [true, false, false, false, false, false];
      while (tracks.length < 6) tracks.push(false);
      this.settings = {
        dailyReport: sv2.dailyReport !== false, oldPlayer: !!sv2.oldPlayer, muted: !!sv2.muted, sfx: sv2.sfx !== false, waitBadge: sv2.waitBadge !== false, heatMap: sv2.heatMap !== false,
        mapBase: (sv2.mapBase === 'std' || sv2.mapBase === 'sat' || sv2.mapBase === 'road') ? sv2.mapBase : 'road', tracks, musicTrack: Math.min(4, Math.max(0, int(sv2.musicTrack, 0))),
        weatherMode: (sv2.weatherMode === 'live' || sv2.weatherMode === 'off' || sv2.weatherMode === 'random') ? sv2.weatherMode : 'random',
        weatherFx: sv2.weatherFx !== false, weatherSfx: sv2.weatherSfx !== false,
      };

      this.buildDir = {};
      if (s.buildDir && typeof s.buildDir === 'object') {
        for (const lid in LINE) { if (s.buildDir[lid] === 1 || s.buildDir[lid] === -1) this.buildDir[lid] = s.buildDir[lid]; }
      }
      this.lastReport = null; this._satT = -1; this._shareHour = -1;
      this._rebuildCaches();
      this.recomputeNetwork();
      this.computeSatisfaction();

      // ---- P0/P1：成就 / 评级 / 事件 / 来信 / 每日任务（旧存档缺省自动初始化） ----
      this.achv = this._blankAchv();
      if (s.achv && typeof s.achv === 'object') {
        const un = (s.achv.unlocked && typeof s.achv.unlocked === 'object') ? s.achv.unlocked : {};
        for (const id in un) { if (ACHV_BY_ID[id] && isFinite(Number(un[id]))) this.achv.unlocked[id] = Math.max(0, int(un[id], 0)); }
        const stt = (s.achv.stats && typeof s.achv.stats === 'object') ? s.achv.stats : {};
        for (const k in this.achv.stats) this.achv.stats[k] = Math.max(0, num(stt[k], 0));
      }
      this.ratings = { weeks: [], months: [] };
      if (s.ratings && typeof s.ratings === 'object') {
        for (const key of ['weeks', 'months']) {
          const arr = Array.isArray(s.ratings[key]) ? s.ratings[key] : [];
          for (const it of arr) {
            if (!it || typeof it !== 'object' || typeof it.grade !== 'string' || !/^[SABC]$/.test(it.grade)) continue;
            this.ratings[key].push({ key: String(it.key || ''), label: String(it.label || ''), grade: it.grade, score: num(it.score, 0), bonus: Math.max(0, int(it.bonus, 0)) });
          }
          if (this.ratings[key].length > 12) this.ratings[key] = this.ratings[key].slice(-12);
        }
      }
      this.events = this._blankEvents();
      if (s.events && typeof s.events === 'object') {
        const ev0 = s.events, base = this.events;
        base.nextDay = Math.max(1, int(ev0.nextDay, this.day + 1)); base.nextAt = clampN(ev0.nextAt, 0, 86400, 7200); base.seed = (Math.floor(num(ev0.seed, 20260101)) >>> 0) || 20260101;
        if (Array.isArray(ev0.active)) for (const ev of ev0.active) {
          if (!ev || typeof ev !== 'object' || ['rain', 'fault', 'crowd'].indexOf(ev.kind) < 0) continue;
          base.active.push({
            id: String(ev.id || ('E' + (this.counters.event++))), kind: ev.kind, icon: String(ev.icon || '⚠'), title: String(ev.title || '城市事件').slice(0, 60), desc: String(ev.desc || '').slice(0, 200), tip: String(ev.tip || '').slice(0, 200),
            mul: clampN(ev.mul, 1, 3, 1), start: num(ev.start, this.simTime), end: num(ev.end, this.simTime + 3600),
            station: (typeof ev.station === 'string' && this.stations[ev.station]) ? ev.station : '', lineId: (typeof ev.lineId === 'string' && LINE[ev.lineId]) ? ev.lineId : '',
            denied0: Math.max(0, num(ev.denied0, 0)), gen0: Math.max(0, num(ev.gen0, 0)), wait0: Math.max(0, num(ev.wait0, 0)),
          });
          if (base.active.length >= 3) break;
        }
        if (Array.isArray(ev0.log)) for (const lg of ev0.log.slice(-12)) {
          if (!lg || typeof lg !== 'object' || typeof lg.title !== 'string') continue;
          base.log.push({ key: String(lg.key || ''), kind: String(lg.kind || ''), icon: String(lg.icon || '•'), title: lg.title.slice(0, 60), day: Math.max(1, int(lg.day, this.day)), success: !!lg.success, note: String(lg.note || '').slice(0, 200), reward: Math.max(0, int(lg.reward, 0)), station: String(lg.station || ''), lineId: String(lg.lineId || '') });
        }
      }
      this.mail = this._blankMail();
      if (s.mail && typeof s.mail === 'object') {
        if (Array.isArray(s.mail.feed)) for (const m of s.mail.feed.slice(-40)) {
          if (!m || typeof m !== 'object' || typeof m.text !== 'string') continue;
          this.mail.feed.push({ id: String(m.id || ('M' + (this.counters.mail++))), day: Math.max(1, int(m.day, this.day)), clock: String(m.clock || '00:00'), kind: ['complaint', 'praise', 'news', 'event'].indexOf(m.kind) >= 0 ? m.kind : 'news', text: m.text.slice(0, 300), station: String(m.station || ''), lineId: String(m.lineId || ''), read: !!m.read, t: num(m.t, 0) });
        }
        this.mail.unread = Math.min(99, Math.max(0, int(s.mail.unread, 0)));
        this.mail.seq = Math.max(1, int(s.mail.seq, 1));
        for (const m of this.mail.feed) { const mm = /^M(\d+)$/.exec(m.id); if (mm) this.counters.mail = Math.max(this.counters.mail, Number(mm[1]) + 1); }
        if (Array.isArray(s.mail.tickets)) {
          for (const tk of s.mail.tickets.slice(-30)) {
            if (!tk || typeof tk !== 'object' || typeof tk.text !== 'string' || !this.stations[tk.station]) continue;
            this.mail.tickets.push({
              id: String(tk.id || ('K' + (this.mail.seq++))), key: String(tk.key || ''),
              kind: TICKET_KINDS.indexOf(tk.kind) >= 0 ? tk.kind : 'crowd', persona: PERSONAS[tk.persona] ? tk.persona : 'commuter',
              text: tk.text.slice(0, 300), diagnosis: String(tk.diagnosis || '').slice(0, 300),
              snap: (tk.snap && typeof tk.snap === 'object') ? tk.snap : this._ticketSnapshot(tk.station, null),
              actions: Array.isArray(tk.actions) ? tk.actions.slice(0, 2) : [],
              actionType: String(tk.actionType || ''), actionLabel: String(tk.actionLabel || ''),
              station: String(tk.station), lineId: (typeof tk.lineId === 'string' && LINE[tk.lineId]) ? tk.lineId : '',
              routeId: String(tk.routeId || ''), eventId: String(tk.eventId || ''),
              status: ['open', 'pending', 'resolved', 'expired'].indexOf(tk.status) >= 0 ? tk.status : 'open',
              createdAt: num(tk.createdAt, this.simTime), createdDay: Math.max(1, int(tk.createdDay, this.day)),
              repeatAt: num(tk.repeatAt, 0), lastRepeatAt: num(tk.lastRepeatAt, -1e9), dueAt: num(tk.dueAt, this.simTime + 3600), checkAt: num(tk.checkAt, 0),
              baseline: (tk.baseline && typeof tk.baseline === 'object') ? tk.baseline : null,
              followUp: String(tk.followUp || '').slice(0, 300), escalation: String(tk.escalation || '').slice(0, 300),
              followUps: Math.max(0, int(tk.followUps, 0)), repeat: Math.max(0, int(tk.repeat, 0)),
            });
            const kk = /^K(\d+)$/.exec(String(tk.id || '')); if (kk) this.mail.seq = Math.max(this.mail.seq, Number(kk[1]) + 1);
          }
          if (s.mail.stats && typeof s.mail.stats === 'object') this.mail.stats = { created: Math.max(0, int(s.mail.stats.created, 0)), resolved: Math.max(0, int(s.mail.stats.resolved, 0)), overdue: Math.max(0, int(s.mail.stats.overdue, 0)) };
          this.mail.lastTicketAt = num(s.mail.lastTicketAt, -1e9); this.mail.lastSurveyAt = num(s.mail.lastSurveyAt, -1e9);
        }
      }
      this.lastWeekly = null; this.lastMonthly = null; this.daily = null; this._dailyT = -1; this._holiDay = -1; this._holiCache = null; this._pendingRatingBonus = 0;
      if (s.daily && typeof s.daily === 'object' && s.daily.day === this.day && Array.isArray(s.daily.tasks) && s.daily.tasks.length) {
        const scale = clampN(s.daily.scale, 0.1, 1, 1); const tasks = [];
        for (const t of s.daily.tasks.slice(0, 4)) {
          if (!t || typeof t !== 'object' || DAILY_KINDS.indexOf(t.kind) < 0) continue;
          const done = !!t.done;
          tasks.push({
            kind: t.kind, id: String(t.id || ('D' + this.day + '-' + (tasks.length + 1))), title: String(t.title || t.kind).slice(0, 30), desc: String(t.desc || '').slice(0, 80),
            target: Math.max(0, num(t.target, 1)), unit: String(t.unit || ''), reward: Math.max(0, int(t.reward, 0)), gate: Math.max(0, num(t.gate, 0)),
            done, doneAt: done ? Math.max(0, num(t.doneAt, 0)) : 0, swapped: !!t.swapped, val: done ? num(t.val, 0) : 0, pct: done ? 100 : 0,
          });
        }
        if (tasks.length) this.daily = { day: this.day, tasks, done: tasks.filter(x => x.done).length, total: tasks.length, reward: tasks.filter(x => x.done).reduce((a, x) => a + (x.reward || 0), 0), scale, swaps: Math.max(0, int(s.daily.swaps, 0)) };
      }
      if (!this.daily) {
        const remain = clamp((64800 - this.dayTime) / 64800, 0.15, 1);
        this._newDaily(remain);
      } else {
        for (const t of this.daily.tasks) { if (t.done) continue; const r = this._dailyTaskValue(t); t.val = r.val; t.pct = r.pct; }
      }
      // ---- A 批：天气（旧档缺省为晴，不改动历史进度） ----
      this._weatherNotices = [];
      const sw = s.weather;
      if (sw && typeof sw === 'object' && WEATHER_DEFS[sw.code]) {
        const wd = WEATHER_DEFS[sw.code];
        this.weather = {
          code: sw.code, level: sw.level === 2 ? 2 : 1, temp: int(sw.temp, 23), wind: Math.max(0, int(sw.wind, 2)),
          alert: typeof sw.alert === 'string' ? sw.alert : (wd.alert || ''),
          source: (sw.source === 'live' || sw.source === 'off' || sw.source === 'random') ? sw.source : 'random',
          since: Math.max(0, num(sw.since, 0)), until: num(sw.until, this.simTime + 3600),
          name: typeof sw.name === 'string' ? sw.name : wd.name, icon: wd.icon,
          desc: typeof sw.desc === 'string' ? sw.desc : wd.desc, advice: typeof sw.advice === 'string' ? sw.advice : wd.advice,
          liveDay: Math.max(0, int(sw.liveDay, 0)),
        };
      } else {
        this.weather = this._makeWeather('clear', { dur: 4 * 3600, source: 'random' });
      }
      this._checkAchievements();
      return this;
    }
    _store() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }
    _readStore(key) { const ls = this._store(); if (!ls) return null; try { return ls.getItem(key || SAVE_KEY); } catch (e) { return null; } }
    _saveStore() {
      const ls = this._store();
      let json = null;
      try { json = this.serialize(); } catch (e) { json = null; }
      let ok = false;
      const curRank = json ? saveRank(json) : [-1, -1, -1, -1, -1];
      if (ls && json) {
        try {
          const prev = ls.getItem(SAVE_KEY);
          if (!this._allowDowngrade && prev && prev !== json) {
            const pr = saveRank(prev);
            if (pr[0] >= 0) {
              // 仅当上一份主档不比当前备份更差时才轮换备份，防止空档把好备份顶掉
              const oldBk = ls.getItem(SAVE_BACKUP_KEY);
              if (!oldBk || rankCmp(pr, saveRank(oldBk)) >= 0) { try { ls.setItem(SAVE_BACKUP_KEY, prev); } catch (e) {} }
            } else { try { ls.setItem(SAVE_CORRUPT_KEY, String(prev).slice(0, 200000)); } catch (e) {} }
          }
          // 三份滚动快照：只替换进度更低的槽位，至少保留最近 3 个更高/不同的进度档，空档永不覆盖
          if (!this._allowDowngrade) {
          const snaps = SAVE_SNAP_KEYS.map(k => ({ k, raw: ls.getItem(k) }));
          const worst = snaps.filter(x => !x.raw || rankCmp(saveRank(x.raw), curRank) < 0)
            .sort((a, b) => rankCmp(saveRank(a.raw), saveRank(b.raw)))[0];
          if (worst) { try { ls.setItem(worst.k, json); } catch (e) {} }
          }
          // 主档同样受单调保护：当前进度明显低于主档且主档有效时，不回退主档
          if (this._allowDowngrade || !prev || rankCmp(saveRank(prev), curRank) <= 0) ls.setItem(SAVE_KEY, json);
          ok = true; this._saveBroken = false;
        } catch (e) {
          this._saveBroken = true;
          if (typeof this.onSaveError === 'function') { try { this.onSaveError(e); } catch (e2) {} }
        }
      } else {
        this._saveBroken = true;
        if (typeof this.onSaveError === 'function') { try { this.onSaveError(new Error('no-localstorage')); } catch (e2) {} }
      }
      // 无论 localStorage 是否可用，都把最新档交给上层镜像（IndexedDB），无痕/被禁时仍可恢复；
      // 快照回调只会升级更完整的进度，空档不会覆盖镜像
      if (json) {
        if (typeof this.onSave === 'function') { try { this.onSave(json); } catch (e) {} }
        if (typeof this.onSaveSnapshot === 'function') { try { this.onSaveSnapshot(json); } catch (e) {} }
      }
      return ok;
    }
    save() { return this._saveStore(); }
  }

  MetroSim.ACHIEVEMENTS = ACHV_DEFS;
  MetroSim.DAILY_KINDS = DAILY_KINDS;
  MetroSim.saveRank = saveRank;
  MetroSim.rankCmp = rankCmp;
  MetroSim.SAVE_KEYS = { main: SAVE_KEY, backup: SAVE_BACKUP_KEY, corrupt: SAVE_CORRUPT_KEY, snaps: SAVE_SNAP_KEYS };
  return MetroSim;
  }

  const MetroSim = createMetroSimClass(DEFAULT_DATA);
  MetroSim.createForCity = function (data, keys) {
    const C = createMetroSimClass(data, keys);
    C.createForCity = MetroSim.createForCity;
    return C;
  };
  root.MetroSim = MetroSim;
  root.MetroDataDefault = DEFAULT_DATA;
  if (typeof module !== 'undefined' && module.exports) module.exports = MetroSim;
})(typeof window !== 'undefined' ? window : globalThis);
