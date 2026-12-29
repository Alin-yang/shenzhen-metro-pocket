/* 城市注册表：全局解锁顺序由玩家决定，工程上线顺序由易到难 */
(function (root) {
  'use strict';
  const NODE_FILE = { sz: '../data.js', cd: './chengdu.js', gz: './guangzhou.js', bj: './beijing.js', sh: './shanghai.js', hk: './hongkong.js' };
  const BROWSER_KEY = { sz: 'MetroData', cd: 'MetroDataChengdu', gz: 'MetroDataGuangzhou', bj: 'MetroDataBeijing', sh: 'MetroDataShanghai', hk: 'MetroDataHongKong' };
  const get = (b, n) => {
    if (typeof require !== 'undefined' && module.exports) return NODE_FILE[n] ? require(NODE_FILE[n]) : null;
    return BROWSER_KEY[n] ? b[BROWSER_KEY[n]] : null;
  };
  const sz = get(root, 'sz') || root.MetroData;
  const cd = get(root, 'cd') || root.MetroDataChengdu;
  const gz = get(root, 'gz') || root.MetroDataGuangzhou;
  const bj = get(root, 'bj') || root.MetroDataBeijing;
  const sh = get(root, 'sh') || root.MetroDataShanghai;
  const hk = get(root, 'hk') || root.MetroDataHongKong;
  const CITIES = [
    { id: 'sz', name: '深圳', logoName: '深圳地铁', accent: '#1f9944', data: sz, ready: !!sz },
    { id: 'cd', name: '成都', logoName: '成都地铁', accent: '#0068B7', data: cd, ready: !!cd },
    { id: 'bj', name: '北京', logoName: '北京地铁', accent: '#007BAC', data: bj, ready: !!bj },
    { id: 'sh', name: '上海', logoName: '上海地铁', accent: '#E4002B', data: sh, ready: !!sh },
    { id: 'gz', name: '广州', logoName: '广州地铁', accent: '#E60012', data: gz, ready: !!gz },
    { id: 'hk', name: '中国香港', logoName: '港铁', accent: '#8C1D40', data: hk, ready: !!hk },
  ];
  function cityKeys(id) {
    if (id === 'sz') return {
      main: 'pmetro.save.v1', backup: 'pmetro.save.backup', corrupt: 'pmetro.save.corrupt',
      snaps: ['pmetro.save.snap1', 'pmetro.save.snap2', 'pmetro.save.snap3'], idb: '',
    };
    return {
      main: 'pmetro.save.' + id + '.v1', backup: 'pmetro.save.' + id + '.backup', corrupt: 'pmetro.save.' + id + '.corrupt',
      snaps: ['pmetro.save.' + id + '.snap1', 'pmetro.save.' + id + '.snap2', 'pmetro.save.' + id + '.snap3'], idb: id + ':',
    };
  }
  const GLOBAL_KEY = 'pmetro.global.v1';
  function defaultGlobal() { return { unlocked: ['sz'], currentCity: 'sz', badges: {}, totalBoarded: 0 }; }
  function loadGlobal() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(GLOBAL_KEY);
      if (!raw) return defaultGlobal();
      const o = JSON.parse(raw);
      const g = defaultGlobal();
      if (Array.isArray(o.unlocked)) g.unlocked = Array.from(new Set(['sz'].concat(o.unlocked.filter(x => typeof x === 'string'))));
      if (typeof o.currentCity === 'string' && g.unlocked.indexOf(o.currentCity) >= 0) g.currentCity = o.currentCity;
      if (o.badges && typeof o.badges === 'object') g.badges = o.badges;
      g.totalBoarded = Math.max(0, Number(o.totalBoarded) || 0);
      return g;
    } catch (e) { return defaultGlobal(); }
  }
  function saveGlobal(g) {
    try { if (root.localStorage) root.localStorage.setItem(GLOBAL_KEY, JSON.stringify(g)); } catch (e) {}
  }
  const API = { CITIES, cityKeys, GLOBAL_KEY, defaultGlobal, loadGlobal, saveGlobal, get: id => CITIES.find(c => c.id === id) };
  root.MetroCities = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
