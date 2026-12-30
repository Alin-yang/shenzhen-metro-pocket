/* 口袋地铁 · 驾驶模式（第一阶段）
 * 1) 六城站名牌样式配置 + Canvas 绘制 + 预览
 * 2) 任意列车的真实几何第一人称驾驶（WebGL 透视 + Canvas2D 站名贴图）
 *    真实线路几何/站距/站名/露天高架/天气昼夜；站台模板、屏蔽门、乘客、远景楼群均为程序生成
 * 3) 推进/制动/停车开门、停车精度评分、本班记录
 * 所有资源在运行时生成，不增加离线包外部依赖。
 */
(function () {
  'use strict';
  if (window.MetroDrive) return;
  var FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';
  var TAU = Math.PI * 2;
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var LSKEY = 'pmetro.drive.v1';

  /* ===================== 一、六城站名牌样式 ===================== */
  var SIGN = {
    sz: { name: '深圳地铁', short: '深圳', bg: '#ffffff', fg: '#101820', sub: '#55606d', accent: '#1f9944', border: '#1f9944', radius: 6, motif: 'sz' },
    cd: { name: '成都地铁', short: '成都', bg: '#f3f8ff', fg: '#0b2a5b', sub: '#3c5f95', accent: '#0068b7', border: '#0068b7', radius: 12, motif: 'cd' },
    gz: { name: '广州地铁', short: '广州', bg: '#15171c', fg: '#ffffff', sub: '#c4cad4', accent: '#d2232a', border: '#3a3f47', radius: 3, motif: 'gz' },
    bj: { name: '北京地铁', short: '北京', bg: '#0a2f68', fg: '#ffffff', sub: '#d3e0f6', accent: '#e6b652', border: '#e6b652', radius: 2, motif: 'bj' },
    sh: { name: '上海地铁', short: '上海', bg: '#ffffff', fg: '#101418', sub: '#5a6470', accent: '#ec1c24', border: '#cfd6de', radius: 20, motif: 'sh' },
    hk: { name: '港铁', short: '香港', bg: '#ffffff', fg: '#111111', sub: '#444b55', accent: '#8c1d40', border: '#1b1b1b', radius: 3, motif: 'hk' }
  };
  var CITY_ORDER = ['sz', 'cd', 'gz', 'bj', 'sh', 'hk'];

  function hexRgb(hex) {
    var h = String(hex || '#888888').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lum(hex) { var c = hexRgb(hex); return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; }
  function onColor(hex) { return lum(hex) > 0.68 ? '#101418' : '#ffffff'; }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function fitText(ctx, text, x, y, maxW, size, weight, color, align) {
    var fs = size; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    for (; fs > 22; fs -= 3) { ctx.font = weight + ' ' + fs + 'px ' + FONT; if (ctx.measureText(text).width <= maxW) break; }
    ctx.font = weight + ' ' + fs + 'px ' + FONT; ctx.fillStyle = color; ctx.fillText(text, x, y);
    return fs;
  }
  function drawPill(ctx, x, y, label, lc, size) {
    size = size || 27;
    ctx.font = '700 ' + size + 'px ' + FONT;
    var tw = ctx.measureText(label).width, h = size + 18, w = tw + 34, r = Math.min(10, h / 2);
    rr(ctx, x, y, w, h, r); ctx.fillStyle = lc; ctx.fill();
    ctx.fillStyle = onColor(lc); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 17, y + h / 2 + 1);
    return w;
  }
  function mosaic(ctx, x, y, cols, rows, cell, lc) {
    var base = hexRgb(lc), alt = [255 - base[0] * 0.82, 255 - base[1] * 0.82, 255 - base[2] * 0.82];
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var t = ((r * 3 + c * 5) % 4) / 4;
      var col = t < 0.45 ? base : (t < 0.75 ? alt : [Math.min(255, base[0] + 40), Math.min(255, base[1] + 40), Math.min(255, base[2] + 40)]);
      ctx.fillStyle = 'rgb(' + (col[0] | 0) + ',' + (col[1] | 0) + ',' + (col[2] | 0) + ')';
      ctx.fillRect(x + c * cell, y + r * cell, cell - 1.5, cell - 1.5);
    }
  }

  /** 站台大型站名牌（默认 640×320 逻辑画布） */
  function drawBoard(ctx, W, H, city, d) {
    var c = SIGN[city] || SIGN.sz, lc = d.lineColor || c.accent;
    var nm = d.station || '站名', dirTxt = d.direction ? ('往 ' + d.direction) : '', nextTxt = d.next ? ('下一站 ' + d.next) : '';
    ctx.save(); ctx.scale(W / 640, H / 320);
    ctx.clearRect(0, 0, 640, 320);
    rr(ctx, 0, 0, 640, 320, c.radius); ctx.fillStyle = c.bg; ctx.fill();
    ctx.save(); ctx.clip();
    var nameX = 74, nameY = 144, maxW = 500, align = 'left';
    if (c.motif === 'sz') {
      for (var i = 0; i < 4; i++) { ctx.strokeStyle = 'rgba(31,153,68,.14)'; ctx.lineWidth = 20; ctx.beginPath(); ctx.moveTo(596 + i * 40, -10); ctx.lineTo(530 + i * 40, 330); ctx.stroke(); }
      ctx.fillStyle = c.accent; ctx.fillRect(0, 0, 24, 320);
      ctx.fillStyle = lc; ctx.fillRect(0, 282, 640, 38);
      ctx.font = '700 24px ' + FONT; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(c.name, 612, 302);
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.textAlign = 'left'; ctx.fillText(d.lineName || '', 44, 302);
      nameX = 74; nameY = 142;
    } else if (c.motif === 'bj') {
      ctx.fillStyle = lc; ctx.fillRect(0, 0, 640, 16);
      ctx.strokeStyle = c.accent; ctx.lineWidth = 6; ctx.strokeRect(18, 32, 604, 256);
      ctx.strokeStyle = 'rgba(230,182,82,.55)'; ctx.lineWidth = 2; ctx.strokeRect(31, 45, 578, 230);
      nameX = 320; nameY = 132; align = 'center'; maxW = 520;
    } else if (c.motif === 'sh') {
      ctx.fillStyle = lc; ctx.fillRect(0, 0, 640, 16);
      ctx.fillStyle = lc; ctx.beginPath(); ctx.arc(84, 156, 40, 0, TAU); ctx.fill();
      ctx.fillStyle = onColor(lc); ctx.font = '700 26px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.lineNo || (d.lineName || '').replace(/[^0-9]/g, '') || 'M', 84, 158);
      ctx.strokeStyle = c.border; ctx.lineWidth = 3; rr(ctx, 2, 2, 636, 316, c.radius - 2); ctx.stroke();
      nameX = 146; nameY = 150; maxW = 460;
    } else if (c.motif === 'gz') {
      ctx.fillStyle = lc; ctx.fillRect(0, 0, 22, 320);
      ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 3; ctx.strokeRect(42, 26, 570, 268);
      ctx.fillStyle = lc; ctx.fillRect(42, 26, 92, 6);
      nameX = 70; nameY = 142; maxW = 520;
    } else if (c.motif === 'cd') {
      ctx.fillStyle = 'rgba(0,104,183,.07)'; ctx.beginPath(); ctx.arc(566, 66, 118, 0, TAU); ctx.fill();
      ctx.strokeStyle = c.accent; ctx.lineWidth = 5; rr(ctx, 4, 4, 632, 312, 9); ctx.stroke();
      ctx.fillStyle = lc; ctx.fillRect(38, 38, 8, 244);
      ctx.font = '700 22px ' + FONT; ctx.fillStyle = c.accent; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(c.name, 612, 46);
      nameX = 76; nameY = 142; maxW = 500;
    } else if (c.motif === 'hk') {
      ctx.fillStyle = lc; ctx.fillRect(0, 0, 640, 12);
      mosaic(ctx, 22, 32, 4, 12, 17, lc);
      ctx.strokeStyle = c.border; ctx.lineWidth = 5; ctx.strokeRect(3, 3, 634, 314);
      nameX = 116; nameY = 146; maxW = 470;
    }
    // 站名
    var fs = fitText(ctx, nm, nameX, nameY, maxW, 96, '800', c.fg, align);
    // 线路徽标
    var pillY = c.motif === 'bj' ? 196 : 214, pillX = align === 'center' ? 262 : nameX;
    var pw = drawPill(ctx, pillX, pillY, d.lineName || c.short, lc, 27);
    // 方向 / 下一站
    ctx.textBaseline = 'middle';
    if (c.motif === 'bj') {
      var s1 = dirTxt + (nextTxt ? '  ·  ' + nextTxt : '');
      fitText(ctx, s1, 320, 262, 520, 24, '600', c.sub, 'center');
    } else if (c.motif === 'sz') {
      fitText(ctx, dirTxt, 606, 236, 300, 25, '600', c.sub, 'right');
    } else {
      fitText(ctx, dirTxt, 606, 236, 260, 25, '600', c.sub, 'right');
      if (nextTxt) fitText(ctx, nextTxt, align === 'center' ? 320 : pillX + pw + 16, 236, 260, 23, '500', c.sub, align === 'center' ? 'center' : 'left');
    }
    ctx.restore();
    if (c.motif !== 'sz' && c.motif !== 'hk') { rr(ctx, 1, 1, 638, 318, Math.max(0, c.radius - 1)); ctx.strokeStyle = 'rgba(0,0,0,.16)'; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.restore();
    void fs;
  }

  /** 屏蔽门上方站名条带（默认 1024×96 逻辑画布） */
  function drawStrip(ctx, W, H, city, d) {
    var c = SIGN[city] || SIGN.sz, lc = d.lineColor || c.accent;
    var nm = d.station || '站名';
    ctx.save(); ctx.scale(W / 1024, H / 96);
    ctx.clearRect(0, 0, 1024, 96);
    ctx.fillStyle = c.motif === 'sh' || c.motif === 'cd' ? c.bg : (c.motif === 'sz' ? '#ffffff' : (c.motif === 'bj' ? '#0d3470' : (c.motif === 'gz' ? '#181b21' : '#ffffff')));
    ctx.fillRect(0, 0, 1024, 96);
    if (c.motif === 'sz') { ctx.fillStyle = c.accent; ctx.fillRect(0, 0, 18, 96); ctx.fillStyle = lc; ctx.fillRect(0, 86, 1024, 10); }
    else if (c.motif === 'bj') { ctx.fillStyle = c.accent; ctx.fillRect(0, 0, 1024, 5); ctx.fillStyle = lc; ctx.fillRect(0, 88, 1024, 8); ctx.strokeStyle = c.accent; ctx.lineWidth = 3; ctx.strokeRect(12, 14, 1000, 70); }
    else if (c.motif === 'sh') { ctx.fillStyle = lc; ctx.fillRect(0, 0, 1024, 10); ctx.strokeStyle = c.border; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 1020, 92); }
    else if (c.motif === 'gz') { ctx.fillStyle = lc; ctx.fillRect(0, 0, 16, 96); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(24, 14, 986, 2); }
    else if (c.motif === 'cd') { ctx.fillStyle = lc; ctx.fillRect(0, 88, 1024, 8); ctx.strokeStyle = c.accent; ctx.lineWidth = 4; ctx.strokeRect(3, 3, 1018, 90); }
    else if (c.motif === 'hk') { ctx.fillStyle = lc; ctx.fillRect(0, 0, 1024, 9); mosaic(ctx, 10, 16, 2, 5, 13, lc); ctx.strokeStyle = c.border; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 1020, 92); }
    var xs = [c.motif === 'hk' ? 96 : 66, 566];
    for (var k = 0; k < xs.length; k++) {
      ctx.fillStyle = lc; ctx.beginPath(); ctx.arc(xs[k], 46, 11, 0, TAU); ctx.fill();
      fitText(ctx, nm, xs[k] + 24, 48, 400, 46, '800', c.fg, 'left');
      if (k === 0) { ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(520, 16, 2, 62); }
    }
    ctx.restore();
  }

  function boardCanvas(city, opt, W, H) {
    var cv = document.createElement('canvas'); cv.width = W || 640; cv.height = H || 320;
    drawBoard(cv.getContext('2d'), cv.width, cv.height, city, opt);
    return cv;
  }
  function stripCanvas(city, opt, W, H) {
    var cv = document.createElement('canvas'); cv.width = W || 1024; cv.height = H || 96;
    drawStrip(cv.getContext('2d'), cv.width, cv.height, city, opt);
    return cv;
  }
  var SAMPLE_SIGN = {
    sz: { station: '车公庙', lineName: '1号线', lineNo: '1', lineColor: '#00AB4A', direction: '机场东', next: '香蜜湖' },
    cd: { station: '天府广场', lineName: '1号线', lineNo: '1', lineColor: '#2B2D8E', direction: '科学城', next: '锦江宾馆' },
    gz: { station: '体育西路', lineName: '3号线', lineNo: '3', lineColor: '#ECA154', direction: '番禺广场', next: '珠江新城' },
    bj: { station: '国贸', lineName: '1号线', lineNo: '1', lineColor: '#C23A30', direction: '环球度假区', next: '永安里' },
    sh: { station: '人民广场', lineName: '1号线', lineNo: '1', lineColor: '#E3002B', direction: '莘庄', next: '黄陂南路' },
    hk: { station: '金钟', lineName: '荃湾线', lineNo: 'TW', lineColor: '#E2231A', direction: '荃湾', next: '中环' }
  };

  /* ===================== 通用弹窗 / 样式 ===================== */
  function injectStyle() {
    if (document.getElementById('driveStyle')) return;
    var css = [
      '#driveFab{position:fixed;left:10px;bottom:calc(90px + env(safe-area-inset-bottom,0px));z-index:6;border:none;border-radius:14px;padding:9px 13px;background:linear-gradient(180deg,#1a7f4b,#11663a);color:#fff;font-size:13px;font-weight:700;box-shadow:0 6px 16px rgba(16,80,46,.38);display:flex;align-items:center;gap:6px}',
      '#driveFab:active{transform:scale(.95)}',
      '.dv-modal{position:fixed;inset:0;z-index:70;background:rgba(8,14,24,.62);backdrop-filter:blur(4px);display:flex;align-items:flex-end;justify-content:center}',
      '.dv-card{width:100%;max-width:520px;max-height:86vh;overflow:auto;background:#fff;border-radius:20px 20px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 40px rgba(0,0,0,.3)}',
      '.dv-card h3{margin:0 0 4px;font-size:17px;color:#12212f}',
      '.dv-card .sub{font-size:12px;color:#607084;margin-bottom:10px}',
      '.dv-card .x{float:right;border:none;background:#eef2f6;border-radius:10px;width:30px;height:30px;font-size:16px;color:#44546a}',
      '.dv-row{display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid #eef1f5}',
      '.dv-row:last-child{border-bottom:none}',
      '.dv-row .dot{width:12px;height:12px;border-radius:50%;flex:0 0 12px}',
      '.dv-row .nm{flex:1;min-width:0;font-size:14px;font-weight:700;color:#16212c}',
      '.dv-row .nm small{display:block;font-weight:400;color:#7a8796;font-size:11px;margin-top:2px}',
      '.dv-btn{border:none;border-radius:10px;padding:8px 12px;font-size:13px;font-weight:700;background:#e8f1ea;color:#14603a}',
      '.dv-btn.primary{background:#147a45;color:#fff}',
      '.dv-btn.ghost{background:#eef2f6;color:#33445a}',
      '.dv-traincard{position:fixed;left:10px;right:10px;bottom:calc(88px + env(safe-area-inset-bottom,0px));z-index:65;max-width:500px;margin:0 auto;background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(10,30,50,.28);padding:12px 14px;border:1px solid #e3ebf2}',
      '.dv-traincard .t{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:800;color:#14212d}',
      '.dv-traincard .t .bd{width:10px;height:10px;border-radius:50%}',
      '.dv-traincard .meta{font-size:12px;color:#66768a;margin:6px 0 10px;line-height:1.55}',
      '.dv-traincard .acts{display:flex;gap:8px;justify-content:flex-end}',
      '#dvRoot{position:fixed;inset:0;z-index:80;background:#05070a;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none}',
      '#dvCanvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
      '.dv-top{position:absolute;left:0;right:0;top:0;padding:10px 12px calc(10px + env(safe-area-inset-top,0px));display:flex;gap:8px;align-items:flex-start;pointer-events:none;background:linear-gradient(180deg,rgba(4,10,18,.72),rgba(4,10,18,0))}',
      '.dv-top>*{pointer-events:auto}',
      '.dv-line{display:flex;align-items:center;gap:6px;background:rgba(10,18,28,.72);color:#fff;border-radius:11px;padding:6px 10px;font-size:12px;font-weight:700;white-space:nowrap}',
      '.dv-line i{width:10px;height:10px;border-radius:50%;display:block}',
      '.dv-line span{opacity:.7;font-weight:500}',
      '.dv-next{flex:1;min-width:0;background:rgba(10,18,28,.72);color:#fff;border-radius:11px;padding:5px 10px;text-align:center}',
      '.dv-next small{display:block;font-size:10px;letter-spacing:1px;opacity:.65}',
      '.dv-next b{display:block;font-size:16px;line-height:1.25}',
      '.dv-next span{display:block;font-size:11px;color:#9fe3bd;font-variant-numeric:tabular-nums}',
      '.dv-exit{border:none;border-radius:11px;padding:8px 10px;background:rgba(10,18,28,.72);color:#fff;font-size:11px;font-weight:700;white-space:nowrap}',
      '.dv-view{border:none;border-radius:11px;padding:8px 9px;background:rgba(10,18,28,.72);color:#9fe3bd;font-size:11px;font-weight:700;white-space:nowrap}',
      '.dv-msg{position:absolute;left:50%;top:96px;transform:translateX(-50%);max-width:86%;text-align:center;padding:7px 14px;border-radius:12px;background:rgba(8,16,26,.82);color:#eaf3fb;font-size:13px;font-weight:700;opacity:0;transition:opacity .2s;pointer-events:none;white-space:nowrap}',
      '.dv-msg.show{opacity:1}',
      '.dv-msg.warn{background:rgba(140,32,24,.88);color:#ffe9e5}',
      '.dv-msg.good{background:rgba(18,96,56,.9);color:#e7fff1}',
      '.dv-bottom{position:absolute;left:0;right:0;bottom:0;padding:8px 12px calc(12px + env(safe-area-inset-bottom,0px));display:flex;gap:10px;align-items:flex-end;background:linear-gradient(0deg,rgba(4,10,18,.82),rgba(4,10,18,0))}',
      '.dv-speed{flex:0 0 auto;min-width:104px;background:rgba(8,16,26,.78);border-radius:14px;padding:8px 10px;color:#fff;text-align:center}',
      '.dv-speed b{font-size:34px;line-height:1;font-variant-numeric:tabular-nums;display:block}',
      '.dv-speed small{font-size:10px;opacity:.7;margin-right:2px}',
      '.dv-speed .lim{display:block;font-size:11px;color:#ffd66e;margin-top:4px;font-weight:700}',
      '.dv-speed .md{display:inline-block;margin-top:4px;font-size:11px;font-style:normal;padding:2px 8px;border-radius:8px;background:rgba(255,255,255,.14)}',
      '.dv-speed .md.power{background:#1a8a4f;color:#fff}',
      '.dv-speed .md.brake{background:#c9861a;color:#fff}',
      '.dv-speed .md.emerg{background:#c22e22;color:#fff}',
      '.dv-ctrl{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:6px}',
      '.dv-ctrl button{border:none;border-radius:12px;min-height:42px;font-size:13px;font-weight:800;color:#eaf2fa;background:rgba(34,50,68,.88);position:relative}',
      '.dv-ctrl button kbd{display:block;font-size:9px;font-weight:500;opacity:.6;margin-top:1px}',
      '.dv-ctrl button.hold.on.power{background:#1a8a4f;color:#fff}',
      '.dv-ctrl button.hold.on.brake{background:#c9861a;color:#fff}',
      '.dv-ctrl button.hold.on.emerg{background:#c22e22;color:#fff}',
      '.dv-ctrl button.door.on{background:#1467b3;color:#fff}',
      '.dv-ctrl button:disabled{opacity:.38}',
      '.dv-grade{position:absolute;right:12px;bottom:calc(126px + env(safe-area-inset-bottom,0px));background:rgba(8,16,26,.72);color:#cfe3f4;border-radius:10px;padding:4px 9px;font-size:11px;pointer-events:none}',
      '.dv-grade b{color:#ffd66e}',
      '.dv-result{position:absolute;inset:0;background:rgba(5,10,18,.74);display:flex;align-items:center;justify-content:center;padding:20px}',
      '.dv-result .box{width:100%;max-width:360px;background:#fff;border-radius:18px;padding:18px;text-align:center;color:#16232f}',
      '.dv-result h4{margin:0 0 4px;font-size:18px}',
      '.dv-result .big{font-size:44px;font-weight:900;color:#147a45;line-height:1.1}',
      '.dv-result .st{font-size:12px;color:#6a798c;line-height:1.7;margin:8px 0 12px}',
      '.dv-result .acts{display:flex;gap:8px;justify-content:center}',
      '.dv-preview-grid{display:grid;gap:10px}',
      '.dv-pv{background:#f4f7fa;border-radius:14px;padding:8px}',
      '.dv-pv .hd{display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:#213246;margin:2px 2px 6px}',
      '.dv-pv .hd small{font-weight:500;color:#728196}',
      '.dv-pv canvas{width:100%;display:block;border-radius:8px;margin-bottom:6px;box-shadow:0 1px 4px rgba(20,40,70,.12)}'
    ].join('\n');
    var st = document.createElement('style'); st.id = 'driveStyle'; st.textContent = css; document.head.appendChild(st);
  }

  function makeModal(html, onClose) {
    var ov = document.createElement('div'); ov.className = 'dv-modal';
    ov.innerHTML = '<div class="dv-card">' + html + '</div>';
    ov.addEventListener('click', function (e) {
      if (e.target === ov || (e.target.classList && e.target.classList.contains('dv-close'))) { ov.remove(); if (onClose) onClose(); }
    });
    document.body.appendChild(ov);
    return ov;
  }

  /** 六城站名牌样式预览 */
  function previewSigns() {
    injectStyle();
    var old = document.getElementById('dvPreviewModal'); if (old) old.remove();
    var grid = document.createElement('div'); grid.className = 'dv-preview-grid';
    CITY_ORDER.forEach(function (cid) {
      var cfg = SIGN[cid], smp = SAMPLE_SIGN[cid];
      var box = document.createElement('div'); box.className = 'dv-pv';
      var hd = document.createElement('div'); hd.className = 'hd';
      hd.innerHTML = '<span>' + cfg.name + '</span><small>站名牌 · 屏蔽门条带</small>';
      box.appendChild(hd);
      box.appendChild(boardCanvas(cid, smp, 640, 320));
      box.appendChild(stripCanvas(cid, smp, 1024, 96));
      grid.appendChild(box);
    });
    var ov = makeModal('<button class="x dv-close" aria-label="关闭">✕</button><h3>六城站名牌样式预览</h3><div class="sub">由各城市样式配置 + 真实站名实时绘制（运行时 Canvas 贴图，可继续按你的反馈调整）</div>');
    ov.id = 'dvPreviewModal';
    ov.querySelector('.dv-card').appendChild(grid);
    return ov;
  }

  /* ===================== 二、数据/工具 ===================== */
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function loadRec() { try { return JSON.parse(localStorage.getItem(LSKEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveRec(r) { try { localStorage.setItem(LSKEY, JSON.stringify(r)); } catch (e) {} }
  function gradeOf(score) { return score >= 95 ? 'S' : score >= 85 ? 'A' : score >= 72 ? 'B' : score >= 58 ? 'C' : 'D'; }

  /* ===================== 三、贴图与程序素材 ===================== */
  var TEX_CACHE = {};
  function passengerCanvas(variant) {
    var cv = document.createElement('canvas'); cv.width = 72; cv.height = 180;
    var ctx = cv.getContext('2d'); var r = rng(1000 + variant * 77);
    var skin = ['#f0c9a8', '#e8b98f', '#d9a06f', '#f7d7bd'][variant % 4];
    var coat = ['#2f4a6d', '#7a3340', '#3d5a48', '#565b66', '#8a5a2b', '#3a3f7a'][variant % 6];
    var pants = ['#222a35', '#2e3440', '#1c222c'][variant % 3];
    // 腿
    ctx.fillStyle = pants; ctx.fillRect(24, 118, 11, 54); ctx.fillRect(37, 118, 11, 54);
    // 鞋
    ctx.fillStyle = '#1a1d22'; ctx.fillRect(21, 168, 16, 9); ctx.fillRect(35, 168, 16, 9);
    // 身体
    ctx.fillStyle = coat; rr(ctx, 16, 56, 40, 66, 12); ctx.fill();
    // 手臂
    ctx.fillStyle = coat; ctx.fillRect(8, 62, 10, 44); ctx.fillRect(54, 62, 10, 44);
    ctx.fillStyle = skin; ctx.fillRect(8, 102, 10, 9); ctx.fillRect(54, 102, 10, 9);
    // 头
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(36, 38, 17, 0, TAU); ctx.fill();
    ctx.fillStyle = ['#20242b', '#3a2a1e', '#15171b', '#4a3a2c'][variant % 4];
    ctx.beginPath(); ctx.arc(36, 32, 17, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    if (variant % 3 === 1) { ctx.fillRect(19, 30, 34, 5); } // 帽子/发带
    if (variant % 4 === 2) { ctx.fillStyle = '#6b7b8c'; ctx.fillRect(52, 84, 14, 26); } // 背包
    // 柔化边缘
    return cv;
  }
  function buildingCanvas(variant) {
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
    var ctx = cv.getContext('2d'); var r = rng(500 + variant * 31);
    var w = 92 + (r() * 28 | 0), x = (128 - w) / 2, top = 10 + (r() * 40 | 0);
    var night = variant % 2 === 0;
    var g = ctx.createLinearGradient(0, top, 0, 256);
    g.addColorStop(0, night ? '#27364c' : '#6d7f95'); g.addColorStop(1, night ? '#151f2e' : '#4a5b70');
    ctx.fillStyle = g; ctx.fillRect(x, top, w, 256 - top);
    ctx.fillStyle = night ? '#0d1522' : '#3c4c60'; ctx.fillRect(x + w * 0.3, top - 10, w * 0.16, 12);
    for (var yy = top + 14; yy < 240; yy += 16) for (var xx = x + 8; xx < x + w - 8; xx += 13) {
      var lit = r() < (night ? 0.42 : 0.16);
      ctx.fillStyle = lit ? '#ffd98a' : (night ? '#101a2b' : '#5a6d84');
      ctx.fillRect(xx, yy, 7, 8);
    }
    return cv;
  }

  /* ===================== 四、驾驶会话 ===================== */
  var EYE = 2.35, STEP = 7, MAXD = 448, SAMPLE_N = Math.floor(MAXD / STEP);
  var S = null;
  var live = {}; // 当前城市贴图缓存

  function n(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function ensureTex(gl, key, w, h, drawFn, opt) {
    if (live[key]) return live[key];
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    drawFn(cv.getContext('2d'), w, h);
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    var rep = opt && opt.repeat;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (opt && opt.mip) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    var o = { tex: tex, alphaTest: 0 }; live[key] = o; return o;
  }

  var VS = 'attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol; attribute vec2 aUV; uniform mat4 uMVP; varying vec3 vP; varying vec3 vN; varying vec4 vC; varying vec2 vU;' +
    'void main(){ vP=aPos; vN=aNrm; vC=aCol; vU=aUV; gl_Position=uMVP*vec4(aPos,1.0); }';
  var FS = 'precision mediump float; varying vec3 vP; varying vec3 vN; varying vec4 vC; varying vec2 vU;' +
    'uniform sampler2D uTex; uniform float uUseTex; uniform float uAlphaTest; uniform vec3 uFog; uniform float uFogK; uniform float uFogMax;' +
    'uniform vec3 uAmb; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform vec3 uHeadCol; uniform float uHeadRange; uniform vec3 uFill;' +
    'void main(){ vec4 c = uUseTex>0.5 ? texture2D(uTex,vU)*vC : vC; if(uAlphaTest>0.5 && c.a<0.42) discard;' +
    ' float em = step(dot(vN,vN), 0.3); vec3 N = normalize(vN + vec3(0.0,0.001,0.0));' +
    ' vec3 lit = uAmb + uFill;' +
    ' if(em < 0.5){ lit += uSunCol * max(dot(N, uSunDir), 0.0);' +
    '  vec3 Lv = uHeadPos - vP; float ld = length(Lv); vec3 L = Lv / max(ld, 0.001);' +
    '  float cone = smoothstep(0.78, 0.96, dot(-L, uHeadDir)); float att = max(0.0, 1.0 - ld/max(uHeadRange,1.0)) / (1.0 + 0.00055*ld*ld);' +
    '  lit += uHeadCol * cone * att * max(dot(N, L), 0.0); }' +
    ' c.rgb *= mix(min(lit, vec3(1.28)), vec3(1.0), em);' +
    ' float dist = length(vP); float f = clamp(1.0 - exp(-dist*uFogK), 0.0, 1.0)*uFogMax;' +
    ' gl_FragColor = vec4(mix(c.rgb, uFog, f), c.a); }';
  function compile(gl, type, src) { var sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(sh)); return sh; }
  function createGL(canvas) {
    var gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' }) || canvas.getContext('experimental-webgl');
    if (!gl) return null;
    var prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(prog));
    var loc = {};
    ['aPos', 'aNrm', 'aCol', 'aUV'].forEach(function (nm) { loc[nm] = gl.getAttribLocation(prog, nm); });
    ['uMVP', 'uTex', 'uUseTex', 'uAlphaTest', 'uFog', 'uFogK', 'uFogMax', 'uAmb', 'uSunDir', 'uSunCol', 'uHeadPos', 'uHeadDir', 'uHeadCol', 'uHeadRange', 'uFill'].forEach(function (nm) { loc[nm] = gl.getUniformLocation(prog, nm); });
    var buf = gl.createBuffer();
    var white = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, white); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return { gl: gl, prog: prog, loc: loc, buf: buf, white: white };
  }
  function persp(fov, aspect, near, far) {
    var f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }

  /* ===================== 五、六城站名牌贴图生成 ===================== */
  function stationSignOpts(info, idx) {
    var line = info.line, stations = line.stations, n2 = stations.length;
    var dir = info.dir;
    var nextIdx = clamp(idx + dir, 0, n2 - 1);
    var term = stations[dir > 0 ? n2 - 1 : 0];
    return {
      station: stations[idx], lineName: line.name || '', lineNo: String(line.no != null ? line.no : '').replace(/^.*?(\d+).*$/, '$1'),
      lineColor: line.color || '#1f9944', direction: term, next: stations[nextIdx], terminal: idx === 0 || idx === n2 - 1,
      cityId: info.cityId, idx: idx
    };
  }

  /* ===================== 六、启动/停止驾驶 ===================== */
  function initSession(o) {
    var m = window.__metro; if (!m) throw new Error('no metro');
    var sim = m.sim; var line = sim.line(o.lineId); if (!line) throw new Error('line?');
    var gL = m.geoOf(o.lineId);
    var nSt = line.stations.length;
    var dir = o.dir < 0 ? -1 : 1;
    var startIdx = o.startIdx != null ? clamp(o.startIdx | 0, 0, nSt - 1) : (dir > 0 ? 0 : nSt - 1);
    var model = sim.model ? (sim.model(o.modelId) || null) : null;
    var limitKmh = o.limitKmh || Math.min(100, Math.max(60, (model && model.vmax) || line.vmax || 80));
    var D = m.D || null;
    var elevList = (D && D.ELEVATED_SEGS) || m.elev || [];
    var elevSet = {}; for (var i = 0; i < elevList.length; i++) elevSet[elevList[i]] = 1;
    // 等待人数参考
    var waitCount = function (stName) { try { var s = sim.stations[stName]; return s ? (s.waiting || 0) : 0; } catch (e) { return 0; } };
    var cityId = m.cityId || (D && D.CITY && D.CITY.id) || 'sz';
    var cityName = (D && D.CITY && D.CITY.name) || cityId;

    var st = {
      active: true, cityId: cityId, cityName: cityName, lineId: o.lineId, line: line, lineName: line.name || o.lineId, lineNick: line.nick || '',
      lineColor: line.color || '#1f9944', modelName: (model && model.name) || (line.name + '列车'),
      dir: dir, startIdx: startIdx, nextStop: clamp(startIdx + dir, -1, nSt),
      arc0: m.arcAtStop(gL, startIdx), gL: gL, nSt: nSt, limitKmh: limitKmh,
      elevSet: elevSet, waitCount: waitCount,
      s: 0, v: 0, v0: 0, control: 'idle', doorOpen: false, doorT: 0, doorDwell: 0, doorReady: false,
      stopState: 'run', stopErr: null, stopScore: null, stopGrade: null, stationDone: false,
      overspeedT: 0, overspeedWarned: false, emergActive: false, emergUse: 0, stops: [], sessionScore: null,
      terminalReached: false, resultOpen: false, msgT: 0, time: 0,
      startRoom: darken(o), view: 'cab', _tx: null, _pax: null, _scrLast: 0, _dbg: null
    };
    st.arcCur = st.arc0;
    return st;
  }
  function darken(o) { return !!o; }

  function launch(o) {
    if (S && S.active) hardStop();
    injectStyle();
    var m = window.__metro, sim = m.sim;
    var line = sim.line(o.lineId);
    if (!line) { return { ok: false, msg: '线路不存在' }; }
    // 至少两站
    if (!line.stations || line.stations.length < 2) return { ok: false, msg: '该线路站点不足' };
    var st;
    try { st = initSession(o); } catch (e) { return { ok: false, msg: String(e && e.message || e) }; }

    // DOM
    var root = document.createElement('div'); root.id = 'dvRoot';
    root.innerHTML =
      '<canvas id="dvCanvas"></canvas>' +
      '<div class="dv-top">' +
        '<div class="dv-line"><i style="background:' + st.lineColor + '"></i><b>' + esc(st.lineName) + '</b><span>' + esc(st.lineNick || st.cityName) + '</span></div>' +
        '<div class="dv-next"><small>下一站 NEXT</small><b id="dvNext">—</b><span id="dvDist">—</span></div>' +
        '<button class="dv-view" id="dvView">视角·司机室</button>' +
      '<button class="dv-exit" id="dvExit">返回地图</button>' +
      '</div>' +
      '<div class="dv-msg" id="dvMsg"></div>' +
      '<div class="dv-bottom">' +
        '<div class="dv-speed"><b id="dvSpeed">0</b><small>km/h</small><span class="lim" id="dvLimit">ATP ' + st.limitKmh + '</span><em class="md" id="dvMode">惰行</em></div>' +
        '<div class="dv-ctrl">' +
          '<button class="hold power" id="dvPower">牵引<kbd>W / ↑</kbd></button>' +
          '<button class="hold brake" id="dvBrake">制动<kbd>S / ↓</kbd></button>' +
          '<button class="hold emerg" id="dvEmer">紧急<kbd>E</kbd></button>' +
          '<button class="door" id="dvDoor" disabled>车门<kbd>空格</kbd></button>' +
        '</div>' +
      '</div>' +
      '<div class="dv-grade" id="dvGrade"></div>' +
      '<div class="dv-result" id="dvResult" hidden></div>';
    document.body.appendChild(root);
    st.root = root;
    st.canvas = root.querySelector('#dvCanvas');
    st.els = {
      next: root.querySelector('#dvNext'), dist: root.querySelector('#dvDist'), speed: root.querySelector('#dvSpeed'), limit: root.querySelector('#dvLimit'),
      mode: root.querySelector('#dvMode'), msg: root.querySelector('#dvMsg'), grade: root.querySelector('#dvGrade'), door: root.querySelector('#dvDoor'),
      power: root.querySelector('#dvPower'), brake: root.querySelector('#dvBrake'), emerg: root.querySelector('#dvEmer'), result: root.querySelector('#dvResult'),
      view: root.querySelector('#dvView')
    };
    st.G = createGL(st.canvas);
    if (!st.G) { root.remove(); return { ok: false, msg: '当前设备不支持 WebGL，驾驶模式无法启动' }; }
    live = {};
    S = st;
    bindControls(st);

    // 初始 HUD
    st.els.next.textContent = line.stations[st.nextStop] || '终点';
    st.els.grade.textContent = '本班 0 站';
    setMsg(st, '按住「牵引」发车 · 到站对准站台停车标后开门', 'good', 3000);
    st.last = performance.now();
    st.raf = requestAnimationFrame(function tick(now) {
      if (S !== st) return;
      var dt = Math.min(0.05, Math.max(0, (now - st.last) / 1000)); st.last = now;
      stepSim(st, dt);
      renderScene(st, dt);
      st.raf = requestAnimationFrame(tick);
    });
    syncGlSize(st);
    return { ok: true, state: st };
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function setMsg(st, text, cls, dur) {
    if (!st.els) return;
    var e = st.els.msg; e.textContent = text; e.className = 'dv-msg show' + (cls ? ' ' + cls : '');
    st.msgT = dur || 2200; st.msgText = text;
  }
  function setMsgRaw(st, text, cls) {
    var e = st.els.msg; e.textContent = text; e.className = 'dv-msg show' + (cls ? ' ' + cls : ''); st.msgT = -1; st.msgText = text;
  }

  function bindControls(st) {
    var root = st.root;
    var down = function (btn, mode) {
      btn.addEventListener('pointerdown', function (e) { e.preventDefault(); if (st.resultOpen || !st.active) return; if (st.doorOpen && (mode === 'power')) { setMsg(st, '车门未关闭，禁止牵引', 'warn', 1500); return; } st.control = mode; if (mode === 'emerg') { st.emergActive = true; st.emergUse++; } btn.classList.add('on'); });
      var up = function () { btn.classList.remove('on'); if (st.control === mode) st.control = 'idle'; };
      btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('pointerleave', function () { btn.classList.remove('on'); if (st.control === mode) st.control = 'idle'; });
    };
    down(st.els.power, 'power'); down(st.els.brake, 'brake'); down(st.els.emerg, 'emerg');
    st.els.door.addEventListener('click', function () { toggleDoor(st); });
    root.querySelector('#dvExit').addEventListener('click', function () { requestExit(st); });
    if (st.els.view) st.els.view.addEventListener('click', function () { cycleView(st); });
    st.onKey = function (e) {
      if (!S || S !== st || !st.active) return;
      var k = e.code;
      if (k === 'KeyW' || k === 'ArrowUp') { e.preventDefault(); if (!st.doorOpen) { st.control = 'power'; st.els.power.classList.add('on'); } else setMsg(st, '车门未关闭，禁止牵引', 'warn', 1200); }
      else if (k === 'KeyS' || k === 'ArrowDown') { e.preventDefault(); st.control = 'brake'; st.els.brake.classList.add('on'); }
      else if (k === 'KeyE') { e.preventDefault(); if (st.control !== 'emerg') { st.emergUse++; } st.control = 'emerg'; st.els.emerg.classList.add('on'); }
      else if (k === 'Space') { e.preventDefault(); toggleDoor(st); }
      else if (k === 'KeyC') { e.preventDefault(); cycleView(st); }
      else if (k === 'Escape') { e.preventDefault(); requestExit(st); }
    };
    st.onKeyUp = function (e) {
      if (!S || S !== st) return;
      var k = e.code;
      if (k === 'KeyW' || k === 'ArrowUp') { if (st.control === 'power') st.control = 'idle'; st.els.power.classList.remove('on'); }
      else if (k === 'KeyS' || k === 'ArrowDown') { if (st.control === 'brake') st.control = 'idle'; st.els.brake.classList.remove('on'); }
      else if (k === 'KeyE') { if (st.control === 'emerg') st.control = 'idle'; st.els.emerg.classList.remove('on'); }
    };
    window.addEventListener('keydown', st.onKey);
    window.addEventListener('keyup', st.onKeyUp);
  }

  /* ===================== 七、物理与规则 ===================== */
  function stationDist(st, k) { return st.dir * (st.gL.stopArc[k] - st.arc0) * 1000; }
  function stopScoreOf(err) {
    var a = Math.abs(err);
    return a <= 0.3 ? 100 : a <= 0.7 ? 88 : a <= 1.2 ? 72 : a <= 2.0 ? 55 : 30;
  }
  function toggleDoor(st) {
    if (st.resultOpen) return;
    if (!st.doorOpen) {
      if (st.v > 0.25) { setMsg(st, '列车未停稳，不能开门', 'warn', 1500); return; }
      var rem = stationDist(st, st.nextStop) - st.s;
      if (Math.abs(rem) > 2.2) { setMsg(st, '未对准停车标（偏差 ' + Math.abs(rem).toFixed(1) + ' m）', 'warn', 1600); return; }
      st.stopErr = -rem; st.stopScore = stopScoreOf(rem); st.stopGrade = gradeOf(st.stopScore);
      st.doorOpen = true; st.doorT = 0;
      var nm = st.line.stations[st.nextStop];
      st.doorDwell = 4.5 + Math.min(6, (st.waitCount(nm) || 0) / 140);
      st.els.door.classList.add('on'); st.els.door.textContent = '关门';
      setMsg(st, '开门 · ' + nm + ' · 停车偏差 ' + Math.abs(rem).toFixed(2) + ' m · 精度 ' + st.stopGrade, 'good', 2600);
    } else {
      if (st.doorT < 1.2) { setMsg(st, '上下客中，请稍候…', '', 900); return; }
      st.doorOpen = false; st.els.door.classList.remove('on'); st.els.door.textContent = '车门';
      finishStop(st);
    }
  }
  function finishStop(st) {
    if (st.stationDone) return;
    st.stationDone = true;
    var nm = st.line.stations[st.nextStop];
    st.stops.push({ station: nm, err: st.stopErr, score: st.stopScore, grade: st.stopGrade });
    var avg = st.stops.reduce(function (a, b) { return a + b.score; }, 0) / st.stops.length;
    st.sessionScore = Math.round(avg - Math.min(20, st.overspeedT * 2) - Math.min(15, st.emergUse * 3));
    st.els.grade.innerHTML = '本班 ' + st.stops.length + ' 站 · <b>' + gradeOf(st.sessionScore) + '</b>';
    setMsg(st, '关门发车 · ' + nm + ' 已记录 ' + st.stopGrade, 'good', 2200);
    // 下一站
    if (st.nextStop + st.dir < 0 || st.nextStop + st.dir >= st.nSt) {
      st.terminalReached = true;
      showResult(st, true);
      return;
    }
    st.nextStop += st.dir; st.stationDone = false; st.stopState = 'run'; st.stopErr = null; st.stopScore = null; st.stopGrade = null;
    st.els.next.textContent = st.line.stations[st.nextStop];
  }
  function showResult(st, terminal) {
    st.resultOpen = true; st.resultHiddenBy = terminal ? 'terminal' : 'exit';
    var sc = st.sessionScore != null ? st.sessionScore : 0;
    var grade = gradeOf(sc);
    var box = st.els.result;
    box.hidden = false;
    box.innerHTML = '<div class="box"><h4>' + (terminal ? '到达终点 · ' + esc(st.line.stations[st.nextStop]) : '结束驾驶') + '</h4>' +
      '<div class="big">' + (st.stops.length ? grade : '—') + '</div>' +
      '<div class="st">完成 ' + st.stops.length + ' 站 · 综合评分 ' + (st.stops.length ? sc : '-') + '<br>' +
      (st.stops.length ? st.stops.slice(-4).map(function (x) { return esc(x.station) + ' ' + x.grade + '（' + (x.err >= 0 ? '+' : '') + x.err.toFixed(2) + 'm）'; }).join(' · ') : '尚未完成停站') + '</div>' +
      '<div class="acts">' + (terminal ? '<button class="dv-btn" id="dvReverse">折返继续</button>' : '') +
      '<button class="dv-btn primary" id="dvDone">返回地图</button></div></div>';
    box.querySelector('#dvDone').onclick = function () { hardStop(); };
    var rv = box.querySelector('#dvReverse'); if (rv) rv.onclick = function () { reverse(st); };
    saveRun(st);
  }
  function reverse(st) {
    st.dir = -st.dir; st.startIdx = st.nextStop; st.arc0 = window.__metro.arcAtStop(st.gL, st.startIdx);
    st.s = 0; st.v = 0; st.doorOpen = false; st.doorT = 0; st.stationDone = false; st.terminalReached = false; st.resultOpen = false;
    st.els.result.hidden = true; st.els.result.innerHTML = '';
    st.nextStop = st.startIdx + st.dir;
    if (st.nextStop < 0 || st.nextStop >= st.nSt) { st.nextStop = st.startIdx; }
    st.els.next.textContent = st.line.stations[st.nextStop] || '—';
    setMsg(st, '折返 · 开往 ' + (st.line.stations[st.dir > 0 ? st.nSt - 1 : 0]), 'good', 2400);
    st.els.door.textContent = '车门'; st.els.door.classList.remove('on');
  }
  function requestExit(st) {
    if (st.resultOpen) { hardStop(); return; }
    if (!st.stops.length) { hardStop(); return; }
    showResult(st, false);
  }
  function saveRun(st) {
    if (!st.stops.length) return;
    var rec = loadRec(); var c = rec[st.cityId] || { runs: 0, best: 0, bestGrade: '', stops: 0 };
    c.runs++; c.stops += st.stops.length;
    var sc = st.sessionScore || 0;
    if (sc > (c.best || 0)) { c.best = sc; c.bestGrade = gradeOf(sc); }
    rec[st.cityId] = c; saveRec(rec);
  }

  function stepSim(st, dt) {
    if (st.resultOpen) return;
    st.time += dt;
    if (st.msgT > 0) { st.msgT -= dt; if (st.msgT <= 0) st.els.msg.classList.remove('show'); }
    var maxV = st.limitKmh / 3.6;
    // 车门
    if (st.doorOpen) {
      st.doorT += dt;
      if (st.doorT >= st.doorDwell) {
        // 到时提示可关门
        if (!st._dwellMsg) { st._dwellMsg = true; setMsg(st, '上下客完毕 · 按「车门 / 空格」关门', 'good', 2400); }
      }
      if (st.v > 0.05) st.v = Math.max(0, st.v - 2.2 * dt);
    } else {
      st._dwellMsg = false;
      var a = 0;
      if (st.control === 'power') {
        a = 1.15 * Math.max(0.12, 1 - (st.v / maxV) * 0.94);
      } else if (st.control === 'brake') {
        a = -1.25;
      } else if (st.control === 'emerg') {
        a = -1.75;
      } else {
        a = -(0.025 + 0.0007 * st.v * st.v);
      }
      // 超速（ATP）
      if (st.v > maxV + 0.35) {
        st.overspeedT += dt;
        if (!st.overspeedWarned) { st.overspeedWarned = true; setMsg(st, '超速！ATP 触发常用制动', 'warn', 1800); }
        a = Math.min(a, -1.15);
      } else if (st.v < maxV * 0.98) st.overspeedWarned = false;
      var nv = st.v + a * dt;
      if (nv < 0) nv = 0;
      // 不允许倒车
      st.v = nv;
      if (st.v > maxV * 1.25) st.v = maxV * 1.25;
    }
    var ds = st.v * dt;
    st.s += ds;
    st.arcCur = clamp(st.arc0 + st.dir * st.s / 1000, 0, st.gL.total);

    // 到站判定
    if (st.nextStop >= 0 && st.nextStop < st.nSt) {
      var rem = stationDist(st, st.nextStop) - st.s;
      // 过站未停
      if (rem < -2.2 && !st.doorOpen) {
        if (st.v < 0.05) {
          if (!st._overshootMsg) { st._overshootMsg = true; setMsg(st, '已过停车标 ' + (-rem).toFixed(1) + ' m · 本站无法开门', 'warn', 2600); }
        }
        if (rem < -28 || (st.v < 0.05 && st._overshootMsg)) {
          // 记一次未停靠并切下一站（或到终点结算）
          st._overshootMsg = false;
          var nmMiss = st.line.stations[st.nextStop];
          st.stops.push({ station: nmMiss, err: -rem, score: 20, grade: 'D' });
          st.sessionScore = Math.round(st.stops.reduce(function (a2, b) { return a2 + b.score; }, 0) / st.stops.length);
          if (st.nextStop + st.dir < 0 || st.nextStop + st.dir >= st.nSt) { st.terminalReached = true; st.resultOpen = true; showResult(st, true); st.resultOpen = true; return; }
          st.nextStop += st.dir; st.els.next.textContent = st.line.stations[st.nextStop];
          setMsg(st, '越站 · ' + nmMiss + ' 未停靠，下一站 ' + st.line.stations[st.nextStop], 'warn', 2400);
        }
      }
      // 停车对位
      if (st.v < 0.05 && !st.doorOpen && !st._overshootMsg) {
        if (Math.abs(rem) <= 2.2) {
          st.stopState = 'stopped';
          st.els.door.disabled = false;
          if (!st._readyMsg) { st._readyMsg = true; setMsg(st, '已停稳 · 偏差 ' + Math.abs(rem).toFixed(2) + ' m · 按「车门 / 空格」开门', 'good', 2600); }
        } else if (rem > 2.2) {
          st.stopState = 'run'; st.els.door.disabled = true; st._readyMsg = false;
        }
      } else if (st.v > 0.3 || st.doorOpen) { st.els.door.disabled = !st.doorOpen; st._readyMsg = false; }
      st.dRem = rem;
    } else { st.dRem = 0; }
  }

  function syncGlSize(st) {
    var cv = st.canvas; var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  function envAt(st) {
    var sim = window.__metro.sim;
    var hh = 8;
    try { var cs = (sim.clockString() || '08:00').split(':'); hh = (+cs[0]) + (+cs[1]) / 60; } catch (e) {}
    var w = 'clear'; try { w = (sim.weather && sim.weather.code) || 'clear'; } catch (e) {}
    var day = [140, 197, 238];
    if (w === 'rain' || w === 'storm') day = [118, 134, 152];
    else if (w === 'overcast' || w === 'cloudy') day = [166, 179, 192];
    else if (w === 'fog') day = [198, 207, 215];
    else if (w === 'heat') day = [162, 204, 234];
    var night = [8, 14, 32], dawn = [96, 138, 194], dusk = [236, 150, 96];
    var mix = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
    var c;
    if (hh < 5 || hh >= 20) c = night;
    else if (hh < 7) c = mix(night, dawn, (hh - 5) / 2);
    else if (hh < 18) c = day;
    else if (hh < 20) c = mix(day, dusk, (hh - 18) / 2);
    else c = night;
    return { sky: [c[0] / 255, c[1] / 255, c[2] / 255], night: hh < 6 || hh >= 19, rain: w === 'rain' || w === 'storm', weather: w };
  }
  function elevAtArc(st, arc) {
    var sa = st.gL.stopArc, nS = sa.length;
    if (arc <= sa[0]) return !!st.elevSet[st.lineId + ':0'];
    if (arc >= sa[nS - 1]) return !!st.elevSet[st.lineId + ':' + (nS - 2)];
    var lo = 0, hi = nS - 1;
    while (lo < hi - 1) { var mid = (lo + hi) >> 1; if (sa[mid] <= arc) lo = mid; else hi = mid; }
    return !!st.elevSet[st.lineId + ':' + lo];
  }

  /* ===================== 八、WebGL 场景渲染（真实化：车体/司机室/隧道/轨道/站台/3D 乘客） ===================== */
  var D_MIN = -70, D_MAX = 600, STEP_M = 5;
  var NSEG = Math.round((D_MAX - D_MIN) / STEP_M);
  var CAB_EYE = [0, 2.34, 1.58];
  var VIEWS = ['cab', 'front', 'chase'];
  var VIEW_LABEL = { cab: '司机室', front: '车头外', chase: '跟车' };
  var CAR_LEN = 22, CAR_N = 3, TRAIN_LEN = CAR_LEN * CAR_N;
  var DOOR_OFFS = [3.0, 8.0, 13.0, 18.0];
  var TRAIN_DOORS = [];
  (function () { for (var c = 0; c < CAR_N; c++) for (var j = 0; j < DOOR_OFFS.length; j++) TRAIN_DOORS.push(c * CAR_LEN + DOOR_OFFS[j]); })();
  var PL = 60, PLAT_Y = 1.02, WALL_X = 10.9, PLXD = 2.35;
  var TUN_R = 2.86, TUN_YC = 1.32, BOX_HX = 4.55, BOX_H = 5.55;
  var TUNNEL_STYLE = { sz: 'circle', cd: 'circle', gz: 'circle', bj: 'box', sh: 'circle', hk: 'box' };
  var FLOOR_PAL = {
    sz: ['#d5d9d7', '#b7cbbd', '#9fb3a5'],
    cd: ['#d4dbe2', '#b9cfe3', '#9bb9d4'],
    gz: ['#d3d2ce', '#d9c7a4', '#c0aa86'],
    bj: ['#d5d4cd', '#e0d0a8', '#c6b487'],
    sh: ['#d7d6d2', '#e3c8c4', '#c9aaa6'],
    hk: ['#d8d2ca', '#c9a9a0', '#b78d82']
  };
  var C = {
    concrete: [0.62, 0.63, 0.65], concreteD: [0.46, 0.47, 0.50], concreteL: [0.72, 0.73, 0.75],
    railTop: [0.80, 0.83, 0.87], railSide: [0.38, 0.31, 0.26],
    steel: [0.56, 0.59, 0.62], dark: [0.16, 0.18, 0.21], darker: [0.09, 0.10, 0.12],
    yellow: [0.92, 0.77, 0.20], white: [0.90, 0.91, 0.92],
    glass: [0.07, 0.11, 0.15], body: [0.88, 0.90, 0.92], roof: [0.64, 0.67, 0.70], skirt: [0.20, 0.22, 0.25],
    lamp: [1.0, 0.95, 0.82], lampCool: [0.93, 0.96, 1.0], red: [1.0, 0.22, 0.15], green: [0.22, 0.95, 0.45],
    wood: [0.56, 0.42, 0.30], exitG: [0.12, 0.85, 0.42], panel: [0.78, 0.80, 0.83], ceil: [0.76, 0.78, 0.81],
    platFace: [0.50, 0.52, 0.55], paxGlass: [0.64, 0.80, 0.90]
  };
  var PAX_COAT = [[0.18, 0.28, 0.42], [0.48, 0.20, 0.25], [0.24, 0.35, 0.28], [0.34, 0.36, 0.40], [0.54, 0.36, 0.18], [0.23, 0.25, 0.48], [0.62, 0.62, 0.64], [0.72, 0.30, 0.22], [0.30, 0.45, 0.52]];
  var PAX_PANTS = [[0.13, 0.15, 0.19], [0.18, 0.20, 0.25], [0.11, 0.13, 0.17], [0.24, 0.24, 0.28]];
  var PAX_SKIN = [[0.91, 0.76, 0.63], [0.86, 0.70, 0.55], [0.80, 0.62, 0.46], [0.94, 0.82, 0.70]];
  var PAX_HAIR = [[0.08, 0.08, 0.09], [0.12, 0.09, 0.07], [0.07, 0.07, 0.08], [0.20, 0.15, 0.11]];
  var ONE = [1, 1, 1], ZUV = [0, 0, 0, 0, 0, 0, 0, 0];

  /* ---- 顶点写入：单 FloatArray，多批次共享，一帧一次上传 ---- */
  var VB = new Float32Array(1600000), vp = 0, batches = [], curB = null;
  function vbNeed(k2) { if (vp + k2 > VB.length) { var nv = new Float32Array(Math.max((VB.length * 1.6) | 0, vp + k2)); nv.set(VB.subarray(0, vp)); VB = nv; } }
  function batch(tex, kind) {
    if (curB) curB.end = vp;
    curB = { tex: tex || null, kind: kind || 0, start: vp, end: vp };
    batches.push(curB);
  }
  function vtx(x, y, z, nx, ny, nz, r, g, b, a, u, v) {
    vbNeed(12); var o = vp; VB[o] = x; VB[o + 1] = y; VB[o + 2] = z; VB[o + 3] = nx; VB[o + 4] = ny; VB[o + 5] = nz;
    VB[o + 6] = r; VB[o + 7] = g; VB[o + 8] = b; VB[o + 9] = a; VB[o + 10] = u; VB[o + 11] = v; vp = o + 12;
  }
  function qN(a, b, c, d, n, col, al, uv) {
    al = al == null ? 1 : al; uv = uv || ZUV;
    var r = col[0], g = col[1], bl = col[2], nx = n[0], ny = n[1], nz = n[2];
    vtx(a[0], a[1], a[2], nx, ny, nz, r, g, bl, al, uv[0], uv[1]);
    vtx(b[0], b[1], b[2], nx, ny, nz, r, g, bl, al, uv[2], uv[3]);
    vtx(c[0], c[1], c[2], nx, ny, nz, r, g, bl, al, uv[4], uv[5]);
    vtx(a[0], a[1], a[2], nx, ny, nz, r, g, bl, al, uv[0], uv[1]);
    vtx(c[0], c[1], c[2], nx, ny, nz, r, g, bl, al, uv[4], uv[5]);
    vtx(d[0], d[1], d[2], nx, ny, nz, r, g, bl, al, uv[6], uv[7]);
  }
  /** 轴对齐盒子（在 x 偏移 lx 的局部系内），mask 字母：l(-x) r(+x) t(+y) d(-y) b(-z) k(+z) */
  function boxAt(lx, x0, x1, y0, y1, z0, z1, col, mask, al) {
    mask = mask || 'lrtbk';
    if (mask.indexOf('l') >= 0) qN([lx + x0, y0, z1], [lx + x0, y0, z0], [lx + x0, y1, z0], [lx + x0, y1, z1], [-1, 0, 0], col, al);
    if (mask.indexOf('r') >= 0) qN([lx + x1, y0, z0], [lx + x1, y0, z1], [lx + x1, y1, z1], [lx + x1, y1, z0], [1, 0, 0], col, al);
    if (mask.indexOf('t') >= 0) qN([lx + x0, y1, z1], [lx + x1, y1, z1], [lx + x1, y1, z0], [lx + x0, y1, z0], [0, 1, 0], col, al);
    if (mask.indexOf('d') >= 0) qN([lx + x0, y0, z0], [lx + x1, y0, z0], [lx + x1, y0, z1], [lx + x0, y0, z1], [0, -1, 0], col, al);
    if (mask.indexOf('b') >= 0) qN([lx + x0, y0, z0], [lx + x1, y0, z0], [lx + x1, y1, z0], [lx + x0, y1, z0], [0, 0, -1], col, al);
    if (mask.indexOf('k') >= 0) qN([lx + x1, y0, z1], [lx + x0, y0, z1], [lx + x0, y1, z1], [lx + x1, y1, z1], [0, 0, 1], col, al);
  }
  function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function nrm3v(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  /** 任意方向方杆（扶手/雨刮/手柄/吊杆） */
  function bar3(p1, p2, rad, col, al, emis) {
    var d = nrm3v([p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]]);
    var h = Math.abs(d[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    var u = nrm3v(cross3(d, h)), v = cross3(d, u);
    var cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (var i = 0; i < 4; i++) {
      var a = cs[i], b = cs[(i + 1) % 4];
      var nx = u[0] * (a[0] + b[0]) + v[0] * (a[1] + b[1]);
      var ny = u[1] * (a[0] + b[0]) + v[1] * (a[1] + b[1]);
      var nz = u[2] * (a[0] + b[0]) + v[2] * (a[1] + b[1]);
      var nl = Math.hypot(nx, ny, nz) || 1;
      if (emis) { nx = ny = nz = 0; } else { nx /= nl; ny /= nl; nz /= nl; }
      var A = [p1[0] + (u[0] * a[0] + v[0] * a[1]) * rad, p1[1] + (u[1] * a[0] + v[1] * a[1]) * rad, p1[2] + (u[2] * a[0] + v[2] * a[1]) * rad];
      var Bp = [p1[0] + (u[0] * b[0] + v[0] * b[1]) * rad, p1[1] + (u[1] * b[0] + v[1] * b[1]) * rad, p1[2] + (u[2] * b[0] + v[2] * b[1]) * rad];
      var Cp = [p2[0] + (u[0] * b[0] + v[0] * b[1]) * rad, p2[1] + (u[1] * b[0] + v[1] * b[1]) * rad, p2[2] + (u[2] * b[0] + v[2] * b[1]) * rad];
      var Dp = [p2[0] + (u[0] * a[0] + v[0] * a[1]) * rad, p2[1] + (u[1] * a[0] + v[1] * a[1]) * rad, p2[2] + (u[2] * a[0] + v[2] * a[1]) * rad];
      qN(A, Bp, Cp, Dp, [nx, ny, nz], col, al);
    }
  }
  function cyL(lx, cx, cz, rad, y0, y1, col, segs) {
    segs = segs || 10;
    for (var i = 0; i < segs; i++) {
      var a0 = i / segs * TAU, a1 = (i + 1) / segs * TAU;
      var x0 = lx + cx + Math.cos(a0) * rad, z0 = cz + Math.sin(a0) * rad, x1 = lx + cx + Math.cos(a1) * rad, z1 = cz + Math.sin(a1) * rad;
      var nm = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2);
      qN([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], [nm, 0, nz], col, 1);
    }
  }

  /* ---- 矩阵工具 ---- */
  function mat4mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function lookAt(eye, target, up) {
    var zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    var zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    var xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
  }
  function vPoint(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; }
  function vDir(m, d) { return [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]]; }

  /* ---- 程序化贴图 ---- */
  function drawTrackTex(c, w, h) {
    c.fillStyle = '#8f9397'; c.fillRect(0, 0, w, h);
    var r = rng(77), i;
    for (i = 0; i < 1500; i++) { var v = 70 + (r() * 90 | 0); c.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 4) + ',' + (0.10 + r() * 0.14).toFixed(2) + ')'; c.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3); }
    c.fillStyle = 'rgba(38,40,44,.22)'; c.fillRect(64, 0, 24, h); c.fillRect(168, 0, 24, h);
    for (var k = 0; k < 4; k++) {
      var cy = 32 + k * 64;
      c.fillStyle = '#6c7076'; c.fillRect(30, cy - 11, 196, 22);
      c.fillStyle = 'rgba(255,255,255,.16)'; c.fillRect(30, cy - 11, 196, 3);
      c.fillStyle = 'rgba(0,0,0,.32)'; c.fillRect(30, cy + 12, 196, 6);
      [74, 182].forEach(function (fx) {
        c.fillStyle = '#383b40'; c.fillRect(fx - 10, cy - 9, 20, 18);
        c.fillStyle = '#7b8086'; c.fillRect(fx - 10, cy - 9, 20, 3);
        c.fillStyle = '#c9a14a'; c.fillRect(fx - 4, cy - 4, 8, 8);
      });
    }
  }
  function drawTunTex(c, w, h) {
    c.fillStyle = '#8a8f94'; c.fillRect(0, 0, w, h);
    var r = rng(9), i;
    for (i = 0; i < 1100; i++) { var v = 100 + (r() * 70 | 0); c.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 4) + ',0.14)'; c.fillRect(r() * w, r() * h, 2 + r() * 2, 2 + r() * 2); }
    c.fillStyle = 'rgba(34,37,41,.62)'; c.fillRect(0, 0, 4, h); c.fillRect(w - 4, 0, 4, h); c.fillRect(0, 0, w, 4); c.fillRect(0, h - 4, w, 4);
    c.fillStyle = 'rgba(255,255,255,.09)'; c.fillRect(4, 4, w - 8, 2);
    [[26, 26], [w - 26, 26], [26, h - 26], [w - 26, h - 26]].forEach(function (p) {
      c.fillStyle = 'rgba(26,29,33,.78)'; c.beginPath(); c.arc(p[0], p[1], 9, 0, TAU); c.fill();
      c.fillStyle = 'rgba(150,155,160,.5)'; c.beginPath(); c.arc(p[0], p[1], 4.5, 0, TAU); c.fill();
    });
    for (i = 0; i < 6; i++) {
      var x = r() * w, wd = 6 + r() * 22, g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(34,38,42,.22)'); g.addColorStop(1, 'rgba(34,38,42,0)'); c.fillStyle = g; c.fillRect(x, 0, wd, h);
    }
  }
  function drawWallTex(c, w, h, tun) {
    if (tun) {
      c.fillStyle = '#9aa0a5'; c.fillRect(0, 0, w, h);
      var r = rng(31), i;
      for (i = 0; i < 700; i++) { var v = 120 + (r() * 60 | 0); c.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 4) + ',0.12)'; c.fillRect(r() * w, r() * h, 2, 2); }
      c.strokeStyle = 'rgba(40,44,48,.55)'; c.lineWidth = 4;
      c.strokeRect(2, 2, w - 4, h - 4);
      c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
      c.fillStyle = 'rgba(255,255,255,.10)'; c.fillRect(6, 6, w / 2 - 12, 3);
      [[22, 22], [w - 22, 22], [22, h - 22], [w - 22, h - 22], [w / 2 - 26, 22], [w / 2 + 26, 22]].forEach(function (p) {
        c.fillStyle = 'rgba(30,33,37,.7)'; c.beginPath(); c.arc(p[0], p[1], 6, 0, TAU); c.fill();
      });
      for (i = 0; i < 5; i++) {
        var x = r() * w, wd = 8 + r() * 26, g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(40,44,48,.20)'); g.addColorStop(1, 'rgba(40,44,48,0)'); c.fillStyle = g; c.fillRect(x, 0, wd, h);
      }
    } else {
      c.fillStyle = '#e3e6e9'; c.fillRect(0, 0, w, h);
      var r2 = rng(57);
      for (var py = 0; py < 2; py++) for (var px = 0; px < 2; px++) {
        var t = 0.92 + r2() * 0.10;
        c.fillStyle = 'rgb(' + ((227 * t) | 0) + ',' + ((230 * t) | 0) + ',' + ((233 * t) | 0) + ')';
        c.fillRect(px * 128 + 3, py * 128 + 3, 122, 122);
        c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(px * 128 + 3, py * 128 + 3, 122, 2);
      }
      c.strokeStyle = 'rgba(120,126,132,.7)'; c.lineWidth = 3;
      c.strokeRect(0, 0, w, h);
      c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
      var g2 = c.createLinearGradient(0, h - 60, 0, h); g2.addColorStop(0, 'rgba(90,96,102,0)'); g2.addColorStop(1, 'rgba(90,96,102,.30)');
      c.fillStyle = g2; c.fillRect(0, h - 60, w, 60);
    }
  }
  function drawFloorTex(c, w, h, city) {
    var pal = FLOOR_PAL[city] || FLOOR_PAL.sz;
    c.fillStyle = '#aeb2b5'; c.fillRect(0, 0, w, h);
    var r = rng(19);
    for (var ty = 0; ty < 4; ty++) for (var tx = 0; tx < 4; tx++) {
      var q = r(), col = pal[0];
      if (q < 0.10) col = pal[1]; else if (q < 0.15) col = pal[2];
      var rgb = hexRgb(col), t = 0.94 + r() * 0.10;
      c.fillStyle = 'rgb(' + Math.min(255, rgb[0] * t | 0) + ',' + Math.min(255, rgb[1] * t | 0) + ',' + Math.min(255, rgb[2] * t | 0) + ')';
      c.fillRect(tx * 64 + 2, ty * 64 + 2, 60, 60);
      c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(tx * 64 + 2, ty * 64 + 2, 60, 2);
    }
  }
  function drawDestTex(c, w, h, st) {
    c.fillStyle = '#050607'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(90,80,50,.55)'; c.lineWidth = 2; c.strokeRect(1, 1, w - 2, h - 2);
    var term = st.line.stations[st.dir > 0 ? st.nSt - 1 : 0];
    var txt = (st.lineName || '') + '  开往 ' + term;
    var fs = 64; c.font = '800 ' + fs + 'px ' + FONT;
    while (fs > 20 && c.measureText(txt).width > w - 36) { fs -= 3; c.font = '800 ' + fs + 'px ' + FONT; }
    c.fillStyle = '#ffb43a'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(txt, w / 2, h / 2 + 4);
  }
  function drawAdTex(c, w, h, st, i) {
    var PALS = [['#0b4f9c', '#59b8f0', '#fff'], ['#0c6b46', '#7fd6a4', '#fff'], ['#9e2b24', '#f7b267', '#fff'], ['#34287a', '#a99cf2', '#fff']];
    var TT = [['绿色出行', '低碳每一天'], ['城市地铁', '文明相伴'], ['新线开通', '畅行全城'], ['扫码乘车', '便捷出行']];
    var p = PALS[i % 4], t = TT[i % 4];
    var g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, p[0]); g.addColorStop(1, p[1]);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.globalAlpha = 0.22; c.fillStyle = '#fff';
    c.beginPath(); c.arc(w * 0.82, h * 0.25, h * 0.42, 0, TAU); c.fill();
    c.beginPath(); c.arc(w * 0.1, h * 0.95, h * 0.35, 0, TAU); c.fill();
    c.globalAlpha = 1;
    c.fillStyle = p[2]; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.font = '800 34px ' + FONT; c.fillText(t[0], 20, h * 0.36);
    c.font = '700 26px ' + FONT; c.fillText(t[1], 20, h * 0.62);
    c.font = '600 12px ' + FONT; c.globalAlpha = 0.85;
    c.fillText((SIGN[st.cityId] || SIGN.sz).name + ' · 公益广告', 20, h * 0.86);
    c.globalAlpha = 1;
  }
  function drawCabScreen(c, w, h, st) {
    var g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#13294a'); g.addColorStop(1, '#060d16');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = st.lineColor || '#1f9944'; c.fillRect(0, 0, w, 12);
    c.fillStyle = '#dff2ff'; c.font = '700 19px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(st.lineName + (st.lineNick ? ' · ' + st.lineNick : ''), 16, 34);
    var term = st.line.stations[st.dir > 0 ? st.nSt - 1 : 0];
    c.textAlign = 'right'; c.fillStyle = '#8fd8b0'; c.font = '600 16px ' + FONT; c.fillText('开往 ' + term, w - 16, 34);
    c.textAlign = 'left'; c.fillStyle = '#ffffff'; c.font = '900 88px ' + FONT; c.fillText(String(Math.round(st.v * 3.6)), 16, 120);
    c.font = '600 17px ' + FONT; c.fillStyle = '#7fb6d9'; c.fillText('km/h', 16, 174);
    c.fillStyle = '#ffd66e'; c.font = '700 19px ' + FONT; c.fillText('ATP 限速 ' + st.limitKmh, 16, 206);
    var modeTxt = st.control === 'power' ? '牵引' : st.control === 'brake' ? '常用制动' : st.control === 'emerg' ? '紧急制动' : '惰行';
    c.fillStyle = st.control === 'power' ? '#5ef08a' : st.control === 'idle' ? '#9fb6c8' : '#ffb14d'; c.fillText(modeTxt, 16, 236);
    c.fillStyle = 'rgba(255,255,255,.10)'; c.fillRect(244, 20, 2, h - 36);
    var nx = 260;
    c.fillStyle = '#8fb6d4'; c.font = '600 17px ' + FONT; c.fillText('下一站', nx, 44);
    var nm = (st.nextStop >= 0 && st.nextStop < st.nSt) ? st.line.stations[st.nextStop] : '终点';
    var fs = 40; c.font = '800 40px ' + FONT;
    while (fs > 22 && c.measureText(nm).width > w - nx - 12) { fs -= 3; c.font = '800 ' + fs + 'px ' + FONT; }
    c.fillStyle = '#ffffff'; c.fillText(nm, nx, 90);
    var rem = st.dRem != null ? st.dRem : 0;
    c.fillStyle = '#9fe3bd'; c.font = '700 21px ' + FONT;
    c.fillText(rem > 0.5 ? (Math.round(rem) + ' m') : (Math.abs(rem) <= 2.2 ? '到达停车窗' : '已过标'), nx, 128);
    c.fillStyle = st.doorOpen ? '#ffb14d' : '#4bd07a'; c.beginPath(); c.arc(nx + 11, 170, 7, 0, TAU); c.fill();
    c.fillStyle = '#d5e7f4'; c.font = '600 18px ' + FONT; c.fillText(st.doorOpen ? '车门开启' : '车门关闭', nx + 26, 171);
    c.fillStyle = rem > 30 ? '#4bd07a' : (rem > 0 ? '#ffd66e' : '#ff5a4a'); c.fillRect(nx, 198, w - nx - 16, 14);
    c.fillStyle = '#8fb6d4'; c.font = '600 15px ' + FONT;
    c.fillText('信号   ' + (rem > 30 ? '绿灯 · 区间空闲' : (rem > 0 ? '黄灯 · 注意进站' : '红灯 · 停车标')), nx, 232);
  }
  function prepTextures(st) {
    if (st._tx) return st._tx;
    var gl = st.G.gl; live = {};
    var T = {};
    T.track = ensureTex(gl, 'txTrack', 256, 256, drawTrackTex, { repeat: 1, mip: 1 });
    T.tun = ensureTex(gl, 'txTun', 256, 256, drawTunTex, { repeat: 1, mip: 1 });
    T.wallT = ensureTex(gl, 'txWallT', 256, 256, function (c, w, h) { drawWallTex(c, w, h, true); }, { repeat: 1, mip: 1 });
    T.wallS = ensureTex(gl, 'txWallS', 256, 256, function (c, w, h) { drawWallTex(c, w, h, false); }, { repeat: 1, mip: 1 });
    T.floor = ensureTex(gl, 'txFloor', 256, 256, function (c, w, h) { drawFloorTex(c, w, h, st.cityId); }, { repeat: 1, mip: 1 });
    T.ad = [];
    for (var i = 0; i < 4; i++) {
      T.ad.push(ensureTex(gl, 'txAd' + i, 256, 128, (function (ii) { return function (c, w, h) { drawAdTex(c, w, h, st, ii); }; })(i), { mip: 1 }));
    }
    T.bld = [];
    for (i = 0; i < 4; i++) {
      T.bld.push(ensureTex(gl, 'txBld' + i, 128, 256, (function (ii) { return function (c, w, h) { var src = buildingCanvas(ii); c.drawImage(src, 0, 0, w, h); }; })(i), { mip: 1 }));
    }
    st._scrCv = document.createElement('canvas'); st._scrCv.width = 512; st._scrCv.height = 256;
    T.scr = ensureTex(gl, 'txScr', 512, 256, function (c, w, h) { drawCabScreen(c, w, h, st); }, { mip: 0 });
    T.dest = ensureTex(gl, 'txDest', 512, 128, function (c, w, h) { drawDestTex(c, w, h, st); }, { mip: 1 });
    st._scrLast = 0;
    st._tx = T;
    return T;
  }
  function updateCabScreen(st, T) {
    if ((st.view || 'cab') !== 'cab') return;
    var now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (st._scrLast && now - st._scrLast < 140) return;
    st._scrLast = now;
    var cv = st._scrCv, ctx = cv.getContext('2d');
    drawCabScreen(ctx, cv.width, cv.height, st);
    var gl = st.G.gl;
    gl.bindTexture(gl.TEXTURE_2D, T.scr.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  }
  function paxData(st, k) {
    st._pax = st._pax || {};
    if (st._pax[k]) return st._pax[k];
    var nm = st.line.stations[k], wcnt = st.waitCount(nm) || 0;
    var rnd = rng(hashStr(st.cityId + '|pax|' + nm));
    var count = clamp(8 + Math.floor(wcnt / 60) + (rnd() * 5 | 0), 8, 28);
    var arr = [];
    for (var i = 0; i < count; i++) {
      var px, dd;
      if (i < 3) { px = 3.10 + rnd() * 1.5; dd = 7 + i * 6.5 + rnd() * 4; }
      else {
        px = 3.0 + Math.pow(rnd(), 1.35) * 3.4;
        if (rnd() < 0.12) px = 6.9 + rnd() * 2.3;
        dd = (rnd() + rnd() - 1) * (PL - 8);
      }
      arr.push({ d: dd, x: px, h: 0.92 + rnd() * 0.16, c: (rnd() * 9) | 0, p: (rnd() * 4) | 0, pc: (rnd() * 4) | 0, bag: rnd() < 0.28 });
    }
    st._pax[k] = arr; return arr;
  }

  function renderScene(st, dt) {
    var G = st.G, gl = G.gl, L = G.loc;
    syncGlSize(st);
    var W = st.canvas.width, H = st.canvas.height;
    gl.viewport(0, 0, W, H);
    var env = envAt(st);
    var T = prepTextures(st);
    updateCabScreen(st, T);
    var arc = st.arcCur, gL = st.gL, dir = st.dir, sa = gL.stopArc;
    var view = st.view || 'cab';
    var m = window.__metro;
    var p0 = m.geoPoint(gL, arc);
    var Fx = p0.tx * dir, Fy = p0.ty * dir, Rx = -Fy, Ry = Fx;
    var i, k, d, de2, a, b2, c2, d2, j;

    /* ---- 站点相对位置 ---- */
    var nearSt = [];
    for (k = 0; k < st.nSt; k++) {
      var sKk = dir * (sa[k] - st.arc0) * 1000 - st.s;
      if (sKk > D_MIN - PL - 30 && sKk < D_MAX + PL + 30) nearSt.push({ k: k, sK: sKk });
    }
    function staAt(dd) { for (var q = 0; q < nearSt.length; q++) if (Math.abs(dd - nearSt[q].sK) <= PL) return nearSt[q].k; return -1; }
    function sAt(dd) { return arc * 1000 + dir * dd; }
    function tintTun(dd) {
      var ph = sAt(dd) / 8; ph = ph - Math.floor(ph);
      var bb = 0.72 + 0.28 * Math.pow(Math.cos((ph - 0.5) * Math.PI), 2);
      return [bb, bb, bb];
    }
    var tKind = TUNNEL_STYLE[st.cityId] || 'circle';
    if (st.cityId === 'bj' && /(10|14|15|16|17|19)\s*号线/.test(st.lineName || '')) tKind = 'circle';
    var overhead = st.cityId !== 'hk';
    var lcRgb = (function () { var c = hexRgb(st.lineColor || '#1f9944'); return [c[0] / 255, c[1] / 255, c[2] / 255]; })();
    function zoneAt(dd) {
      if (staAt(dd) >= 0) return 'st';
      return elevAtArc(st, clamp(arc + dir * dd / 1000, 0, gL.total)) ? 'elev' : tKind;
    }

    /* ---- 中心线采样（含车后段） ---- */
    var smp = new Array(NSEG + 1);
    for (i = 0; i <= NSEG; i++) {
      var dd0 = D_MIN + i * STEP_M;
      var gp = m.geoPoint(gL, clamp(arc + dir * dd0 / 1000, 0, gL.total));
      smp[i] = (gp.x - p0.x) * 1000 * Rx + (gp.y - p0.y) * 1000 * Ry;
    }
    function latAt(dd) {
      var f = (dd - D_MIN) / STEP_M;
      if (f <= 0) return smp[0]; if (f >= NSEG) return smp[NSEG];
      var i0 = f | 0, tt = f - i0; return smp[i0] + (smp[i0 + 1] - smp[i0]) * tt;
    }
    function P(dd, dx, y) { return [latAt(dd) + dx, y, -dd]; }
    function stripX(dd, de3, x0, x1, y, col, al) { qN(P(dd, x0, y), P(dd, x1, y), P(de3, x1, y), P(de3, x0, y), [0, 1, 0], col, al); }
    function vqX(dd, de3, x, y0, y1, col, nx, al) { qN(P(dd, x, y0), P(de3, x, y0), P(de3, x, y1), P(dd, x, y1), [nx, 0, 0], col, al); }

    /* ---- 相机 ---- */
    var aspect = W / Math.max(1, H);
    var extFov = Math.min(74, Math.max(52, 2 * Math.atan(0.46 / aspect) * 180 / Math.PI));
    var cam;
    if (view === 'front') cam = { eye: [-2.15, 2.05, -7.4], target: [0.25, 1.85, 1.2], fov: extFov };
    else if (view === 'chase') cam = { eye: [1.90, 2.75, -12.5], target: [-0.05, 1.90, 2.2], fov: extFov };
    else cam = { eye: [CAB_EYE[0], CAB_EYE[1], CAB_EYE[2]], target: [0, 0.20, -40], fov: 64 };
    var viewM = lookAt(cam.eye, cam.target, [0, 1, 0]);
    var mvp = mat4mul(persp(cam.fov * Math.PI / 180, aspect, 0.08, 820), viewM);

    /* ---- 光照 ---- */
    var dayF = clamp((env.sky[1] - 0.03) / 0.62, 0, 1);
    var camZone = zoneAt(view === 'cab' ? 0 : -cam.eye[2]);
    var amb, sunCol, fill = [0, 0, 0], fogCol, fogK;
    if (camZone === 'elev') {
      var nt = env.night || dayF < 0.15;
      amb = nt ? [0.20, 0.24, 0.34] : [0.52 + 0.10 * dayF, 0.55 + 0.10 * dayF, 0.62 + 0.08 * dayF];
      sunCol = nt ? [0, 0, 0] : [0.42 * dayF, 0.38 * dayF, 0.30 * dayF];
      fogCol = [env.sky[0], env.sky[1], env.sky[2]]; fogK = 0.0022;
    } else if (camZone === 'st') {
      amb = [0.58, 0.60, 0.64]; sunCol = [0, 0, 0];
      fogCol = [0.050, 0.056, 0.068]; fogK = 0.0042;
    } else {
      amb = [0.40, 0.42, 0.47]; sunCol = [0, 0, 0];
      fogCol = [0.022, 0.027, 0.038]; fogK = 0.0052;
    }
    if (view === 'cab') fill = [0.11, 0.11, 0.12]; else fill = [0.10, 0.11, 0.13];
    var sunView = vDir(viewM, [0.42, 0.78, -0.46]);
    var headPosV = vPoint(viewM, [0, 1.06, -0.20]);
    var headDirV = view === 'cab' ? vDir(viewM, nrm3v([0, -0.055, -1])) : [0, 0, -1];
    var headCol = view === 'cab' ? [1.30, 1.22, 1.05] : [0, 0, 0], headRange = 165;

    /* ================= 几何构建 ================= */
    vp = 0; batches = []; curB = null;

    /* ---------- 车体（车外视角） ---------- */
    var buildTrain = function () {
      var body = C.body, roof = C.roof, glass = C.glass, lc = lcRgb;
      var dkF = [0.10, 0.12, 0.15], skF = [0.21, 0.23, 0.26], glassF = [0.09, 0.13, 0.18];
      var ii, jj, bs;
      // 车头断面（前缘 bb → 车身 bb）
      var NZ = [
        { b: 0.04, hw: 1.20, yb: 0.55, yt: 3.44, rb: 1.13 },
        { b: 0.95, hw: 1.41, yb: 0.44, yt: 3.74, rb: 1.34 },
        { b: 2.20, hw: 1.44, yb: 0.36, yt: 3.80, rb: 1.44 },
        { b: 3.60, hw: 1.44, yb: 0.26, yt: 3.80, rb: 1.44 }
      ];
      var l0 = latAt(0.04);
      var F = function (x, y, bb) { return [l0 + x, y, bb]; };
      // 前脸横带
      var bandF = function (y0, y1, hw0, hw1, col) {
        qN(F(-hw0, y0, 0.04), F(hw0, y0, 0.04), F(hw1, y1, 0.04), F(-hw1, y1, 0.04), [0, 0, -1], col);
      };
      bandF(0.55, 0.98, 1.17, 1.19, skF);
      bandF(0.98, 1.24, 1.19, 1.20, body);
      bandF(1.24, 1.50, 1.20, 1.20, lc);
      bandF(1.50, 2.04, 1.20, 1.20, body);
      // 风挡两侧黑框
      qN(F(-1.20, 2.04, 0.04), F(-1.05, 2.04, 0.04), F(-1.05, 2.96, 0.04), F(-1.20, 2.96, 0.04), [0, 0, -1], dkF);
      qN(F(1.05, 2.04, 0.04), F(1.20, 2.04, 0.04), F(1.20, 2.96, 0.04), F(1.05, 2.96, 0.04), [0, 0, -1], dkF);
      bandF(2.96, 3.44, 1.14, 1.14, body);
      bandF(3.00, 3.40, 0.70, 0.70, [0.045, 0.05, 0.06]);
      // 后倾风挡
      qN(F(-1.05, 2.04, 0.05), F(1.05, 2.04, 0.05), F(1.00, 2.96, 0.50), F(-1.00, 2.96, 0.50), [0, 0.42, -0.91], glassF);
      // 雨刮
      bar3(F(-0.44, 2.12, 0.085), F(-0.12, 2.64, 0.40), 0.014, [0.04, 0.04, 0.05]);
      bar3(F(0.12, 2.12, 0.085), F(0.44, 2.64, 0.40), 0.014, [0.04, 0.04, 0.05]);
      // 风挡上檐（眉板）
      qN(F(-1.00, 2.96, 0.50), F(1.00, 2.96, 0.50), F(1.14, 3.44, 0.04), F(-1.14, 3.44, 0.04), [0, 0.80, 0.59], body);
      // 目的地显示屏（前脸上部，贴图）
      batch(T.dest.tex, 0);
      qN(F(-0.66, 3.05, 0.03), F(0.66, 3.05, 0.03), F(0.66, 3.35, 0.03), F(-0.66, 3.35, 0.03), [0, 0, -1], [1, 1, 1], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
      batch(null, 0);
      // 前照灯 / 日行灯
      for (bs = -1; bs <= 1; bs += 2) {
        var hx0 = bs * 0.80 - 0.17, hx1 = bs * 0.80 + 0.17;
        qN(F(hx0, 1.02, 0.026), F(hx1, 1.02, 0.026), F(hx1, 1.15, 0.026), F(hx0, 1.15, 0.026), [0, 0, 0], [1.0, 0.96, 0.84]);
        qN(F(hx0, 1.180, 0.026), F(hx1, 1.180, 0.026), F(hx1, 1.212, 0.026), F(hx0, 1.212, 0.026), [0, 0, 0], [0.82, 0.90, 1.0]);
      }
      // 车钩
      boxAt(l0, -0.26, 0.26, 0.40, 0.76, -0.24, 0.30, [0.13, 0.14, 0.16], 'lrtbk');
      boxAt(l0, -0.12, 0.12, 0.46, 0.66, -0.36, -0.22, [0.20, 0.21, 0.24], 'lrtbk');
      // 车头侧壁 / 黑化窗带 / 圆角肩部 / 顶面
      for (var q = 0; q < NZ.length - 1; q++) {
        var A = NZ[q], B = NZ[q + 1];
        for (var sd = -1; sd <= 1; sd += 2) {
          var gn = [sd, 0, -0.2];
          qN([l0 + sd * A.hw, A.yb, A.b], [l0 + sd * B.hw, B.yb, B.b], [l0 + sd * B.hw, 2.04, B.b], [l0 + sd * A.hw, 2.04, A.b], gn, body);
          if (q <= 1) {
            qN([l0 + sd * A.hw, 2.04, A.b], [l0 + sd * B.hw, 2.04, B.b], [l0 + sd * B.hw, B.yt - 0.24, B.b], [l0 + sd * A.hw, A.yt - 0.24, A.b], gn, glassF);
          } else {
            qN([l0 + sd * (A.hw + 0.004), 1.24, A.b], [l0 + sd * (B.hw + 0.004), 1.24, B.b], [l0 + sd * (B.hw + 0.004), 1.50, B.b], [l0 + sd * (A.hw + 0.004), 1.50, A.b], gn, lc);
            qN([l0 + sd * (A.hw + 0.004), 2.04, A.b], [l0 + sd * (B.hw + 0.004), 2.04, B.b], [l0 + sd * (B.hw + 0.004), 2.92, B.b], [l0 + sd * (A.hw + 0.004), 2.92, A.b], gn, glassF);
            qN([l0 + sd * (A.hw + 0.002), 2.92, A.b], [l0 + sd * (B.hw + 0.002), 2.92, B.b], [l0 + sd * B.hw, B.yt - 0.24, B.b], [l0 + sd * A.hw, A.yt - 0.24, A.b], gn, body);
          }
          qN([l0 + sd * A.hw, A.yt - 0.24, A.b], [l0 + sd * B.hw, B.yt - 0.24, B.b], [l0 + sd * B.rb, B.yt, B.b], [l0 + sd * A.rb, A.yt, A.b], [sd * 0.7, 0.7, 0], body);
        }
        qN([l0 - A.rb, A.yt, A.b], [l0 - B.rb, B.yt, B.b], [l0 + B.rb, B.yt, B.b], [l0 + A.rb, A.yt, A.b], [0, 1, 0], roof);
      }
      void dkF;
      function BP(bb, dx, y) { return [latAt(-bb) + dx, y, bb]; }
      // 车身（3m 分段随弯）
      var hwB = 1.44, yBB = 0.26, yTB = 3.80;
      for (var b0 = 3.6; b0 < TRAIN_LEN - 0.01; b0 += 3.0) {
        var b1 = Math.min(TRAIN_LEN, b0 + 3.0);
        qN(BP(b0, -hwB, yBB), BP(b1, -hwB, yBB), BP(b1, -hwB, yTB), BP(b0, -hwB, yTB), [-1, 0, 0], body);
        qN(BP(b0, hwB, yBB), BP(b1, hwB, yBB), BP(b1, hwB, yTB), BP(b0, hwB, yTB), [1, 0, 0], body);
        qN(BP(b0, -hwB, yTB), BP(b1, -hwB, yTB), BP(b1, hwB, yTB), BP(b0, hwB, yTB), [0, 1, 0], roof);
        qN(BP(b0, -hwB - 0.012, 1.45), BP(b1, -hwB - 0.012, 1.45), BP(b1, -hwB - 0.012, 2.02), BP(b0, -hwB - 0.012, 2.02), [-1, 0, 0], lc);
        qN(BP(b0, hwB + 0.012, 1.45), BP(b1, hwB + 0.012, 1.45), BP(b1, hwB + 0.012, 2.02), BP(b0, hwB + 0.012, 2.02), [1, 0, 0], lc);
        qN(BP(b0, -hwB - 0.006, 0.26), BP(b1, -hwB - 0.006, 0.26), BP(b1, -hwB - 0.006, 0.90), BP(b0, -hwB - 0.006, 0.90), [-1, 0, 0], [0.34, 0.36, 0.39]);
        qN(BP(b0, hwB + 0.006, 0.26), BP(b1, hwB + 0.006, 0.26), BP(b1, hwB + 0.006, 0.90), BP(b0, hwB + 0.006, 0.90), [1, 0, 0], [0.34, 0.36, 0.39]);
      }
      // 尾盖 + 尾灯
      var lT = latAt(-TRAIN_LEN);
      qN([lT - hwB, yBB, TRAIN_LEN], [lT + hwB, yBB, TRAIN_LEN], [lT + hwB, yTB, TRAIN_LEN], [lT - hwB, yTB, TRAIN_LEN], [0, 0, 1], body);
      for (var ts = -1; ts <= 1; ts += 2) {
        var tl0 = lT + ts * 0.82 - 0.16, tl1 = lT + ts * 0.82 + 0.16;
        qN([tl0, 1.15, TRAIN_LEN + 0.02], [tl1, 1.15, TRAIN_LEN + 0.02], [tl1, 1.36, TRAIN_LEN + 0.02], [tl0, 1.36, TRAIN_LEN + 0.02], [0, 0, 0], [1.0, 0.18, 0.12]);
      }
      // 车窗
      var wins = [];
      for (var ci = 0; ci < CAR_N; ci++) {
        var base = ci * CAR_LEN, edges = [base + 0.8];
        for (jj = 0; jj < DOOR_OFFS.length; jj++) edges.push(base + DOOR_OFFS[jj] - 1.05, base + DOOR_OFFS[jj] + 1.05);
        edges.push(base + CAR_LEN - 0.8);
        for (jj = 0; jj + 1 < edges.length; jj += 2) if (edges[jj + 1] - edges[jj] > 0.6 && edges[jj] > 4.1) wins.push([edges[jj], edges[jj + 1]]);
      }
      for (var wi = 0; wi < wins.length; wi++) {
        var w0 = wins[wi][0], w1 = wins[wi][1], gw = 1.455;
        qN(BP(w0, -gw, 1.92), BP(w1, -gw, 1.92), BP(w1, -gw, 2.80), BP(w0, -gw, 2.80), [-1, 0, 0], glass);
        qN(BP(w0, gw, 1.92), BP(w1, gw, 1.92), BP(w1, gw, 2.80), BP(w0, gw, 2.80), [1, 0, 0], glass);
        qN(BP(w0, -gw - 0.01, 2.80), BP(w1, -gw - 0.01, 2.80), BP(w1, -gw - 0.01, 2.85), BP(w0, -gw - 0.01, 2.85), [-1, 0, 0], [0.24, 0.26, 0.29]);
        qN(BP(w0, gw + 0.01, 2.80), BP(w1, gw + 0.01, 2.80), BP(w1, gw + 0.01, 2.85), BP(w0, gw + 0.01, 2.85), [1, 0, 0], [0.24, 0.26, 0.29]);
      }
      // 车门
      var dOpen = !!st.doorOpen;
      for (var di = 0; di < TRAIN_DOORS.length; di++) {
        var db2 = TRAIN_DOORS[di];
        if (db2 < 4.4 || db2 > TRAIN_LEN - 1.5) continue;
        for (var sd = -1; sd <= 1; sd += 2) {
          var gx = sd * 1.452;
          if (dOpen) {
            qN(BP(db2 - 0.70, sd * 1.40, 0.36), BP(db2 + 0.70, sd * 1.40, 0.36), BP(db2 + 0.70, sd * 1.40, 2.86), BP(db2 - 0.70, sd * 1.40, 2.86), [0, 0, 0], [0.78, 0.76, 0.68]);
            qN(BP(db2 - 0.70, sd * 1.44, 0.36), BP(db2 + 0.70, sd * 1.44, 0.36), BP(db2 + 0.70, sd * 1.40, 0.36), BP(db2 - 0.70, sd * 1.40, 0.36), [0, 1, 0], [0.45, 0.45, 0.46]);
            bar3(BP(db2, sd * 1.38, 0.40), BP(db2, sd * 1.38, 2.70), 0.022, C.yellow, 1, 1);
            qN(BP(db2 - 0.76, gx, 0.36), BP(db2 - 0.70, gx, 0.36), BP(db2 - 0.70, gx, 2.86), BP(db2 - 0.76, gx, 2.86), [sd, 0, 0], [0.22, 0.24, 0.27]);
            qN(BP(db2 + 0.70, gx, 0.36), BP(db2 + 0.76, gx, 0.36), BP(db2 + 0.76, gx, 2.86), BP(db2 + 0.70, gx, 2.86), [sd, 0, 0], [0.22, 0.24, 0.27]);
          } else {
            qN(BP(db2 - 0.70, gx, 0.36), BP(db2 - 0.02, gx, 0.36), BP(db2 - 0.02, gx, 2.86), BP(db2 - 0.70, gx, 2.86), [sd, 0, 0], [0.82, 0.84, 0.86]);
            qN(BP(db2 + 0.02, gx, 0.36), BP(db2 + 0.70, gx, 0.36), BP(db2 + 0.70, gx, 2.86), BP(db2 + 0.02, gx, 2.86), [sd, 0, 0], [0.82, 0.84, 0.86]);
            qN(BP(db2 - 0.62, gx + sd * 0.004, 1.55), BP(db2 - 0.10, gx + sd * 0.004, 1.55), BP(db2 - 0.10, gx + sd * 0.004, 2.55), BP(db2 - 0.62, gx + sd * 0.004, 2.55), [sd, 0, 0], glass);
            qN(BP(db2 + 0.10, gx + sd * 0.004, 1.55), BP(db2 + 0.62, gx + sd * 0.004, 1.55), BP(db2 + 0.62, gx + sd * 0.004, 2.55), BP(db2 + 0.10, gx + sd * 0.004, 2.55), [sd, 0, 0], glass);
            qN(BP(db2 - 0.02, gx + sd * 0.006, 0.36), BP(db2 + 0.02, gx + sd * 0.006, 0.36), BP(db2 + 0.02, gx + sd * 0.006, 2.86), BP(db2 - 0.02, gx + sd * 0.006, 2.86), [sd, 0, 0], [0.16, 0.18, 0.20]);
          }
        }
      }
      // 转向架 / 车顶空调 / 受电弓
      for (ci = 0; ci < CAR_N; ci++) {
        var cb = ci * CAR_LEN;
        for (var bi = 0; bi < 2; bi++) {
          var bb = cb + (bi ? 18.0 : 4.0), lb = latAt(-bb);
          boxAt(lb, -1.20, 1.20, 0.10, 0.62, bb - 1.55, bb + 1.55, [0.12, 0.13, 0.15], 'lrk');
          boxAt(lb, -1.36, -1.22, 0.12, 0.72, bb - 1.1, bb - 0.45, [0.15, 0.16, 0.18], 'lrk');
          boxAt(lb, -1.36, -1.22, 0.12, 0.72, bb + 0.45, bb + 1.1, [0.15, 0.16, 0.18], 'lrk');
          boxAt(lb, 1.22, 1.36, 0.12, 0.72, bb - 1.1, bb - 0.45, [0.15, 0.16, 0.18], 'lrk');
          boxAt(lb, 1.22, 1.36, 0.12, 0.72, bb + 0.45, bb + 1.1, [0.15, 0.16, 0.18], 'lrk');
          var ab = cb + (bi ? 14.8 : 6.2), la = latAt(-ab);
          boxAt(la, -0.85, 0.85, 3.80, 4.06, ab - 1.7, ab + 1.7, [0.72, 0.74, 0.77], 'lrtbk');
          boxAt(la, -0.45, 0.45, 4.06, 4.12, ab - 0.7, ab + 0.7, [0.45, 0.47, 0.50], 'lrtbk');
        }
      }
      if (overhead) {
        var pb = 11.0, lpb = latAt(-pb);
        bar3([lpb - 0.32, 3.86, pb + 1.2], [lpb, 4.58, pb], 0.03, [0.24, 0.25, 0.27]);
        bar3([lpb + 0.32, 3.86, pb + 1.2], [lpb, 4.58, pb], 0.03, [0.24, 0.25, 0.27]);
        boxAt(lpb, -0.70, 0.70, 4.58, 4.64, pb - 0.10, pb + 0.10, [0.42, 0.34, 0.30], 'lrtbk');
      }
    };

    /* ---------- 司机室内部（车内视角） ---------- */
    var buildCab = function () {
      var dk = [0.10, 0.11, 0.13], md = [0.15, 0.17, 0.20], lt = [0.22, 0.24, 0.28], lt2 = [0.36, 0.39, 0.44];
      var cowlY = 1.98, cowlZ = 0.10, topY = 2.96, px = 1.04, hwC = 1.34;
      var pTopY = cowlY, pTopZ = cowlZ + 0.01, pBotY = 1.70, pBotZ = 0.46;
      var i1;
      // 顶棚 + 顶灯
      qN([-hwC, topY, 0.04], [hwC, topY, 0.04], [hwC, topY, 2.2], [-hwC, topY, 2.2], [0, -1, 0], lt);
      qN([-0.24, topY - 0.012, 0.22], [0.24, topY - 0.012, 0.22], [0.24, topY - 0.012, 1.5], [-0.24, topY - 0.012, 1.5], [0, 0, 0], [1.0, 0.96, 0.88]);
      // 侧壁 / 侧窗 / 饰线
      qN([-hwC, 0.95, 0.04], [-hwC, 0.95, 2.2], [-hwC, topY, 2.2], [-hwC, topY, 0.04], [1, 0, 0], lt);
      qN([hwC, 0.95, 2.2], [hwC, 0.95, 0.04], [hwC, topY, 0.04], [hwC, topY, 2.2], [-1, 0, 0], lt);
      qN([-hwC + 0.012, 1.76, 0.16], [-hwC + 0.012, 1.76, 1.02], [-hwC + 0.012, 2.60, 1.02], [-hwC + 0.012, 2.60, 0.16], [1, 0, 0], C.glass);
      qN([hwC - 0.012, 1.76, 1.02], [hwC - 0.012, 1.76, 0.16], [hwC - 0.012, 2.60, 0.16], [hwC - 0.012, 2.60, 1.02], [-1, 0, 0], C.glass);
      qN([-hwC + 0.008, 2.66, 0.08], [-hwC + 0.008, 2.66, 1.04], [-hwC + 0.008, 2.74, 1.04], [-hwC + 0.008, 2.74, 0.08], [1, 0, 0], lcRgb);
      qN([hwC - 0.008, 2.66, 1.04], [hwC - 0.008, 2.66, 0.08], [hwC - 0.008, 2.74, 0.08], [hwC - 0.008, 2.74, 1.04], [-1, 0, 0], lcRgb);
      // A 柱
      boxAt(0, px, hwC, cowlY - 0.02, topY, 0.04, 0.24, lt2, 'rbk');
      boxAt(0, -hwC, -px, cowlY - 0.02, topY, 0.04, 0.24, lt2, 'lbk');
      // 风挡下沿檐口 + 遮阳板
      boxAt(0, -hwC, hwC, cowlY - 0.03, cowlY + 0.012, cowlZ - 0.06, cowlZ + 0.05, lt2, 'rtk');
      qN([-px - 0.04, topY - 0.11, cowlZ + 0.02], [px + 0.04, topY - 0.11, cowlZ + 0.02], [px + 0.04, topY - 0.07, 0.34], [-px - 0.04, topY - 0.07, 0.34], [0, -1, 0.3], dk);
      // 雨刮
      bar3([-0.40, cowlY + 0.03, cowlZ + 0.02], [-0.24, 2.36, cowlZ + 0.015], 0.007, [0.05, 0.05, 0.06]);
      bar3([0.22, cowlY + 0.03, cowlZ + 0.02], [0.38, 2.36, cowlZ + 0.015], 0.007, [0.05, 0.05, 0.06]);
      // 仪表台：倾斜面板 + 平桌面 + 前立面
      var pN = nrm3v([0, 0.35, 0.28]);
      qN([-hwC, pBotY, pBotZ], [hwC, pBotY, pBotZ], [hwC, pTopY, pTopZ], [-hwC, pTopY, pTopZ], pN, md);
      qN([-hwC, pBotY, pBotZ], [hwC, pBotY, pBotZ], [hwC, pBotY, 0.95], [-hwC, pBotY, 0.95], [0, 1, 0], dk);
      qN([-hwC, 0.95, 0.95], [hwC, 0.95, 0.95], [hwC, pBotY, 0.95], [-hwC, pBotY, 0.95], [0, 0, 1], md);
      var PT = function (x, t, lift) {
        return [x, pTopY + (pBotY - pTopY) * t + pN[1] * lift, pTopZ + (pBotZ - pTopZ) * t + pN[2] * lift];
      };
      // 显示屏外框 + 屏面（贴图，自发光）
      qN(PT(-0.245, 0.13, 0.008), PT(0.245, 0.13, 0.008), PT(0.245, 0.85, 0.008), PT(-0.245, 0.85, 0.008), pN, [0.035, 0.04, 0.05]);
      batch(T.scr.tex, 0);
      qN(PT(-0.215, 0.16, 0.015), PT(0.215, 0.16, 0.015), PT(0.215, 0.82, 0.015), PT(-0.215, 0.82, 0.015), pN, [1, 1, 1], 1, [0, 0, 1, 0, 1, 1, 0, 1]);
      batch(null, 0);
      // 屏下按键指示灯（随操纵状态点亮的 4 枚小灯）
      var btnCols = [[0.20, 0.92, 0.42], [1.00, 0.76, 0.24], [1.00, 0.30, 0.24], [0.40, 0.72, 1.00]];
      for (i1 = 0; i1 < 4; i1++) {
        var bx0 = -0.15 + i1 * 0.08;
        qN(PT(bx0, 0.875, 0.012), PT(bx0 + 0.05, 0.875, 0.012), PT(bx0 + 0.05, 0.915, 0.012), PT(bx0, 0.915, 0.012), pN, btnCols[i1]);
      }
      // 牵引/制动手柄（台面两侧，横屏可见）
      var lever = function (lx, knob) {
        boxAt(0, lx - 0.085, lx + 0.085, 1.70, 1.79, 0.52, 0.70, [0.09, 0.10, 0.12], 'lrtbk');
        bar3([lx, 1.77, 0.60], [lx, 2.02, 0.50], 0.024, [0.17, 0.18, 0.21]);
        boxAt(0, lx - 0.04, lx + 0.04, 2.00, 2.09, 0.46, 0.56, knob, 'lrtbk');
      };
      lever(0.58, [0.20, 0.85, 0.45]);
      lever(-0.58, [0.95, 0.55, 0.15]);
      // 台面小物
      boxAt(0, 0.78, 0.96, 1.70, 1.725, 0.62, 0.78, [0.82, 0.84, 0.87], 'lrtbk');
      boxAt(0, -0.95, -0.77, 1.70, 1.78, 0.62, 0.80, [0.14, 0.15, 0.18], 'lrtbk');
    };

    /* ---------- 车站 ---------- */
    var buildStation = function (kk, sK) {
      var dA = Math.max(sK - PL, D_MIN - 6), dB = Math.min(sK + PL, D_MAX + 6);
      if (dB - dA < 10) return;
      var elev = elevAtArc(st, clamp(sa[kk], 0, gL.total));
      var opt = stationSignOpts({ cityId: st.cityId, line: st.line, dir: dir }, kk);
      var btex = ensureTex(gl, 'b' + kk, 640, 320, (function (oo) { return function (c, w, h) { drawBoard(c, w, h, st.cityId, oo); }; })(opt));
      var stex = ensureTex(gl, 's' + kk, 1024, 96, (function (oo) { return function (c, w, h) { drawStrip(c, w, h, st.cityId, oo); }; })(opt));
      var paxOpen = st.doorOpen && kk === st.nextStop;
      var ceilY = elev ? 5.02 : 5.30, seg = 3.0, dd, de3;
      var dp, dpil, dl;
      // 站台地面（贴图）
      batch(T.floor.tex, 0);
      for (dd = dA; dd < dB - 0.01; dd += seg) {
        de3 = Math.min(dB, dd + seg);
        qN(P(dd, PLXD, PLAT_Y), P(de3, PLXD, PLAT_Y), P(de3, WALL_X, PLAT_Y), P(dd, WALL_X, PLAT_Y), [0, 1, 0], elev ? [1, 1, 1] : [0.97, 0.97, 0.98], 1,
          [0, dd / 2.4, 0, de3 / 2.4, (WALL_X - PLXD) / 2.4, de3 / 2.4, (WALL_X - PLXD) / 2.4, dd / 2.4]);
      }
      batch(null, 0);
      // 站台边缘 / 警示带 / 盲道 / 屏蔽门顶梁
      for (dd = dA; dd < dB - 0.01; dd += seg) {
        de3 = Math.min(dB, dd + seg);
        vqX(dd, de3, PLXD, 0, PLAT_Y, C.platFace, -1);
        stripX(dd, de3, 2.36, 2.74, PLAT_Y + 0.008, C.yellow);
        stripX(dd, de3, 4.05, 4.45, PLAT_Y + 0.008, [0.84, 0.68, 0.24]);
        vqX(dd, de3, 2.36, 2.75, 3.15, [0.24, 0.27, 0.32], -1);
        qN(P(dd, 2.36, 2.75), P(de3, 2.36, 2.75), P(de3, 2.60, 2.75), P(dd, 2.60, 2.75), [0, -1, 0], [0.20, 0.22, 0.26]);
        qN(P(dd, 2.36, 3.15), P(de3, 2.36, 3.15), P(de3, 2.60, 3.15), P(dd, 2.60, 3.15), [0, 1, 0], [0.30, 0.33, 0.38]);
        // 屏蔽门上下横档
        vqX(dd, de3, 2.41, PLAT_Y + 0.02, PLAT_Y + 0.10, [0.30, 0.33, 0.38], -1);
        vqX(dd, de3, 2.41, 2.66, 2.75, [0.30, 0.33, 0.38], -1);
      }
      // 屏蔽门立柱
      for (dp = Math.ceil((dA - sK) / 2.25) * 2.25 + sK; dp <= dB; dp += 2.25) {
        boxAt(latAt(dp), 2.37, 2.46, PLAT_Y, 2.75, -dp - 0.035, -dp + 0.035, [0.26, 0.29, 0.34], 'lrkb');
      }
      // 站台立柱
      var pilX = elev ? 8.9 : 6.6;
      for (dpil = Math.ceil((dA - sK) / 9) * 9 + sK; dpil <= dB; dpil += 9) {
        var lpl = latAt(dpil);
        if (elev) {
          boxAt(lpl, pilX - 0.24, pilX + 0.24, PLAT_Y, ceilY, -dpil - 0.24, -dpil + 0.24, [0.82, 0.84, 0.86], 'lrkb');
        } else {
          boxAt(lpl, pilX - 0.28, pilX + 0.28, PLAT_Y, ceilY, -dpil - 0.28, -dpil + 0.28, [0.84, 0.85, 0.87], 'lrkb');
          boxAt(lpl, pilX - 0.30, pilX + 0.30, ceilY - 0.62, ceilY - 0.30, -dpil - 0.30, -dpil + 0.30, lcRgb, 'lrkb');
          boxAt(lpl, pilX - 0.31, pilX + 0.31, PLAT_Y, PLAT_Y + 0.22, -dpil - 0.31, -dpil + 0.31, [0.34, 0.36, 0.39], 'lrkb');
        }
      }
      // 吊顶 / 雨棚 / 灯带
      for (dd = dA; dd < dB - 0.01; dd += seg) {
        de3 = Math.min(dB, dd + seg);
        if (!elev) {
          qN(P(dd, -4.3, ceilY), P(de3, -4.3, ceilY), P(de3, WALL_X, ceilY), P(dd, WALL_X, ceilY), [0, -1, 0], C.ceil);
        } else {
          qN(P(dd, 1.9, 5.04), P(de3, 1.9, 5.04), P(de3, 10.0, 5.04), P(dd, 10.0, 5.04), [0, -1, 0], [0.72, 0.74, 0.77]);
          qN(P(dd, 1.9, 5.22), P(de3, 1.9, 5.22), P(de3, 10.0, 5.22), P(dd, 10.0, 5.22), [0, 1, 0], [0.84, 0.86, 0.88]);
          vqX(dd, de3, 1.9, 5.04, 5.22, [0.78, 0.80, 0.83], -1);
          vqX(dd, de3, 10.0, 5.04, 5.22, [0.78, 0.80, 0.83], 1);
        }
      }
      var lampRows = elev ? [[3.2, 5.2], [6.6, 8.6]] : [[3.0, 5.0], [6.6, 8.6], [-2.4, -1.0]];
      for (dl = Math.ceil((dA - sK) / 6) * 6 + sK; dl <= dB - 1; dl += 6) {
        var llx = latAt(dl), lz0 = -dl - 1.5, lz1 = -dl + 1.5;
        for (var li = 0; li < lampRows.length; li++) {
          qN([llx + lampRows[li][0], ceilY - 0.03, lz1], [llx + lampRows[li][1], ceilY - 0.03, lz1], [llx + lampRows[li][1], ceilY - 0.03, lz0], [llx + lampRows[li][0], ceilY - 0.03, lz0], [0, 0, 0], C.lampCool);
        }
      }
      // 墙面贴图
      if (!elev) {
        batch(T.wallS.tex, 0);
        for (dd = dA; dd < dB - 0.01; dd += seg) {
          de3 = Math.min(dB, dd + seg);
          qN(P(dd, -4.3, 0), P(de3, -4.3, 0), P(de3, -4.3, ceilY), P(dd, -4.3, ceilY), [1, 0, 0], [1, 1, 1], 1,
            [dd / 2.4, ceilY / 2.4, de3 / 2.4, ceilY / 2.4, de3 / 2.4, 0, dd / 2.4, 0]);
          qN(P(dd, WALL_X, PLAT_Y), P(de3, WALL_X, PLAT_Y), P(de3, WALL_X, ceilY), P(dd, WALL_X, ceilY), [-1, 0, 0], [1, 1, 1], 1,
            [-dd / 2.4, (ceilY - PLAT_Y) / 2.4, -de3 / 2.4, (ceilY - PLAT_Y) / 2.4, -de3 / 2.4, 0, -dd / 2.4, 0]);
        }
        batch(null, 0);
        for (dd = dA; dd < dB - 0.01; dd += seg) {
          de3 = Math.min(dB, dd + seg);
          vqX(dd, de3, -4.28, 0, 0.36, [0.34, 0.36, 0.40], 1);
          vqX(dd, de3, -4.27, 2.50, 2.86, lcRgb, 1);
          vqX(dd, de3, WALL_X - 0.02, PLAT_Y, PLAT_Y + 0.30, [0.34, 0.36, 0.40], -1);
          vqX(dd, de3, WALL_X - 0.03, 2.46, 2.82, lcRgb, -1);
        }
      } else {
        for (dd = dA; dd < dB - 0.01; dd += seg) {
          de3 = Math.min(dB, dd + seg);
          vqX(dd, de3, WALL_X - 0.05, PLAT_Y, PLAT_Y + 0.55, [0.74, 0.76, 0.79], -1);
          stripX(dd, de3, WALL_X - 0.16, WALL_X + 0.02, PLAT_Y + 0.60, [0.78, 0.80, 0.83]);
        }
      }
      // 左侧墙大站牌 + 广告灯箱
      if (!elev) {
        var bd0 = Math.max(sK - 2.4, dA + 1), bd1 = Math.min(sK + 2.4, dB - 1);
        if (bd1 - bd0 > 2) {
          vqX(bd0 - 0.10, bd1 + 0.10, -4.25, 1.25, 3.65, [0.14, 0.16, 0.19], 1);
          batch(btex.tex, 0);
          qN(P(bd0, -4.22, 1.35), P(bd1, -4.22, 1.35), P(bd1, -4.22, 3.55), P(bd0, -4.22, 3.55), [1, 0, 0], [1.15, 1.15, 1.15], 1, [0, 1, 1, 1, 1, 0, 0, 0]);
        }
        var adOffs = [-44, -30, 30, 44];
        for (var ai = 0; ai < adOffs.length; ai++) {
          var ac = sK + adOffs[ai], a0 = Math.max(ac - 1.6, dA + 0.5), a1 = Math.min(ac + 1.6, dB - 0.5);
          if (a1 - a0 < 2.4) continue;
          vqX(a0 - 0.08, a1 + 0.08, -4.25, 1.42, 3.18, [0.14, 0.16, 0.19], 1);
          batch(T.ad[(kk + ai) % 4].tex, 0);
          qN(P(a0, -4.22, 1.50), P(a1, -4.22, 1.50), P(a1, -4.22, 3.10), P(a0, -4.22, 3.10), [1, 0, 0], [1.22, 1.22, 1.22], 1, [0, 1, 1, 1, 1, 0, 0, 0]);
        }
        // 背墙广告灯箱
        var adB = [-40, -26, 26, 40];
        for (ai = 0; ai < adB.length; ai++) {
          var bc = sK + adB[ai], c0 = Math.max(bc - 1.6, dA + 0.5), c1 = Math.min(bc + 1.6, dB - 0.5);
          if (c1 - c0 < 2.4) continue;
          vqX(c0 - 0.08, c1 + 0.08, WALL_X - 0.04, 1.42, 3.18, [0.14, 0.16, 0.19], -1);
          batch(T.ad[(kk + ai + 2) % 4].tex, 0);
          qN(P(c0, WALL_X - 0.08, 1.50), P(c1, WALL_X - 0.08, 1.50), P(c1, WALL_X - 0.08, 3.10), P(c0, WALL_X - 0.08, 3.10), [-1, 0, 0], [1.22, 1.22, 1.22], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
        }
        batch(null, 0);
      } else {
        // 高架站：独立灯箱广告
        var adE = [-36, -12, 12, 36];
        for (var aei = 0; aei < 4; aei++) {
          var ec = sK + adE[aei], e0 = Math.max(ec - 1.2, dA + 1), e1 = Math.min(ec + 1.2, dB - 1);
          if (e1 - e0 < 2.0) continue;
          batch(T.ad[(kk + aei) % 4].tex, 0);
          qN(P(e0, 8.4, 1.45), P(e1, 8.4, 1.45), P(e1, 8.4, 2.65), P(e0, 8.4, 2.65), [-1, 0, 0], [1.22, 1.22, 1.22], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
          boxAt(latAt(ec), 8.42, 8.52, 1.05, 2.95, -ec - 0.95, -ec + 0.95, [0.30, 0.33, 0.37], 'lrtbk');
          batch(null, 0);
        }
      }
      // 屏蔽门上方站名条带（灯箱贴图）
      batch(stex.tex, 0);
      for (var sA0 = sK - 50; sA0 < sK + 58; sA0 += 10) {
        var sA = Math.max(sA0, dA + 0.5), sB = Math.min(sA0 + 8, dB - 0.5);
        if (sB - sA < 2) continue;
        qN(P(sA, 2.44, 3.20), P(sB, 2.44, 3.20), P(sB, 2.44, 3.94), P(sA, 2.44, 3.94), [-1, 0, 0], [1.18, 1.18, 1.18], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
      }
      batch(null, 0);
      // 悬挂式大站名牌（停车点前 18m，横跨轨道）
      var dBn = sK + 18;
      if (dBn > D_MIN + 4 && dBn < D_MAX - 4) {
        var lBn = latAt(dBn), zBn = -dBn;
        batch(btex.tex, 0);
        qN([lBn - 2.0, 2.70, zBn + 0.06], [lBn + 2.4, 2.70, zBn + 0.06], [lBn + 2.4, 4.90, zBn + 0.06], [lBn - 2.0, 4.90, zBn + 0.06], [0, 0, 1], [1.1, 1.1, 1.1], 1, [0, 1, 1, 1, 1, 0, 0, 0]);
        batch(null, 0);
        boxAt(lBn, -2.10, 2.50, 4.86, 4.98, zBn - 0.02, zBn + 0.10, [0.08, 0.10, 0.13], 'bk');
        boxAt(lBn, -2.10, 2.50, 2.62, 2.74, zBn - 0.02, zBn + 0.10, [0.08, 0.10, 0.13], 'bk');
        bar3([lBn - 1.6, 4.90, zBn + 0.04], [lBn - 1.6, ceilY, zBn + 0.04], 0.03, [0.20, 0.22, 0.26]);
        bar3([lBn + 2.0, 4.90, zBn + 0.04], [lBn + 2.0, ceilY, zBn + 0.04], 0.03, [0.20, 0.22, 0.26]);
      }
      // 座椅 / 垃圾桶（3D 小件）
      if (!elev) {
        for (var bo = -30; bo <= 30; bo += 20) {
          var bd = sK + bo; if (bd < dA + 3 || bd > dB - 3) continue;
          var lbd = latAt(bd);
          boxAt(lbd, WALL_X - 0.62, WALL_X - 0.10, PLAT_Y + 0.40, PLAT_Y + 0.48, -bd - 1.1, -bd + 1.1, C.wood, 'lrtbdk');
          boxAt(lbd, WALL_X - 0.60, WALL_X - 0.54, PLAT_Y, PLAT_Y + 0.40, -bd - 1.0, -bd - 0.92, [0.30, 0.32, 0.35], 'lrkb');
          boxAt(lbd, WALL_X - 0.60, WALL_X - 0.54, PLAT_Y, PLAT_Y + 0.40, -bd + 0.92, -bd + 1.0, [0.30, 0.32, 0.35], 'lrkb');
        }
        for (var to = -18; to <= 36; to += 27) {
          var td = sK + to; if (td < dA + 3 || td > dB - 3) continue;
          boxAt(latAt(td), 6.95, 7.35, PLAT_Y, PLAT_Y + 0.85, -td - 0.20, -td + 0.20, [0.28, 0.32, 0.36], 'lrtbk');
          boxAt(latAt(td), 6.93, 7.37, PLAT_Y + 0.85, PLAT_Y + 0.93, -td - 0.22, -td + 0.22, [0.42, 0.46, 0.50], 'lrtbk');
        }
      }
      // 3D 乘客
      var camD = view === 'cab' ? 0 : -cam.eye[2];
      if (Math.abs(sK - camD) < 200) {
        var arr = paxData(st, kk);
        for (var pi = 0; pi < arr.length; pi++) {
          var p = arr[pi], pd = sK + p.d;
          if (pd < D_MIN + 4 || pd > D_MAX - 4) continue;
          var lxp = latAt(pd), pz = -pd, h = p.h, y0 = PLAT_Y, x0 = p.x;
          var coat = PAX_COAT[p.c], pants = PAX_PANTS[p.p], skin = PAX_SKIN[p.pc], hair = PAX_HAIR[p.pc];
          boxAt(lxp, x0 - 0.13, x0 - 0.015, y0, y0 + 0.86 * h, pz - 0.07, pz + 0.07, pants, 'lrkb');
          boxAt(lxp, x0 + 0.015, x0 + 0.13, y0, y0 + 0.86 * h, pz - 0.07, pz + 0.07, pants, 'lrkb');
          boxAt(lxp, x0 - 0.14, x0 - 0.01, y0, y0 + 0.07, pz - 0.11, pz + 0.08, [0.07, 0.07, 0.08], 'lrtbk');
          boxAt(lxp, x0 + 0.01, x0 + 0.14, y0, y0 + 0.07, pz - 0.11, pz + 0.08, [0.07, 0.07, 0.08], 'lrtbk');
          boxAt(lxp, x0 - 0.19, x0 + 0.19, y0 + 0.84 * h, y0 + 1.42 * h, pz - 0.11, pz + 0.11, coat, 'lrtbk');
          boxAt(lxp, x0 - 0.255, x0 - 0.185, y0 + 0.90 * h, y0 + 1.40 * h, pz - 0.07, pz + 0.07, coat, 'lrkb');
          boxAt(lxp, x0 + 0.185, x0 + 0.255, y0 + 0.90 * h, y0 + 1.40 * h, pz - 0.07, pz + 0.07, coat, 'lrkb');
          boxAt(lxp, x0 - 0.085, x0 + 0.085, y0 + 1.45 * h, y0 + 1.63 * h, pz - 0.085, pz + 0.085, skin, 'lrtbk');
          boxAt(lxp, x0 - 0.095, x0 + 0.095, y0 + 1.60 * h, y0 + 1.68 * h, pz - 0.095, pz + 0.095, hair, 'lrtbk');
          if (p.bag) boxAt(lxp, x0 + 0.19, x0 + 0.26, y0 + 0.95 * h, y0 + 1.35 * h, pz - 0.10, pz + 0.10, [0.25, 0.27, 0.32], 'lrtbk');
        }
      }
      void paxOpen;
    };

    /* ---------- 逐段分类 ---------- */
    var segs = [];
    for (i = 0; i < NSEG; i++) {
      var d0 = D_MIN + i * STEP_M, d1 = d0 + STEP_M, mid = d0 + 2.5;
      var eM = elevAtArc(st, clamp(arc + dir * mid / 1000, 0, gL.total));
      var kSt = staAt(mid);
      segs.push({ d0: d0, d1: d1, kind: kSt >= 0 ? 'st' : (eM ? 'elev' : tKind), st: kSt, tint: tintTun(mid) });
    }

    /* ---------- 轨道板（贴图） ---------- */
    batch(T.track.tex, 0);
    for (i = 0; i < NSEG; i++) {
      var sg = segs[i], ta = sg.d0, tb = sg.d1;
      var tk = sg.kind === 'elev' ? [1.04, 1.04, 1.05] : (sg.kind === 'st' ? [1.06, 1.06, 1.06] : sg.tint);
      qN(P(ta, -1.75, 0.004), P(tb, -1.75, 0.004), P(tb, 1.75, 0.004), P(ta, 1.75, 0.004), [0, 1, 0], tk, 1,
        [0, ta / 2.4, 0, tb / 2.4, 1, tb / 2.4, 1, ta / 2.4]);
    }

    /* ---------- 隧道壁（贴图） ---------- */
    if (tKind === 'circle') {
      batch(T.tun.tex, 0);
      var NTH = 16, TH0 = -32 * Math.PI / 180, TH1 = 212 * Math.PI / 180;
      for (i = 0; i < NSEG; i++) {
        var sc = segs[i]; if (sc.kind !== 'circle') continue;
        var sa2 = sc.d0, sb2 = sc.d1;
        for (j = 0; j < NTH; j++) {
          var t0 = TH0 + (TH1 - TH0) * j / NTH, t1 = TH0 + (TH1 - TH0) * (j + 1) / NTH;
          var cx0 = Math.cos(t0) * TUN_R, cy0 = TUN_YC + Math.sin(t0) * TUN_R;
          var cx1 = Math.cos(t1) * TUN_R, cy1 = TUN_YC + Math.sin(t1) * TUN_R;
          var uu0 = TUN_R * (t0 - TH0) / 2.0, uu1 = TUN_R * (t1 - TH0) / 2.0;
          qN(P(sa2, cx0, cy0), P(sb2, cx0, cy0), P(sb2, cx1, cy1), P(sa2, cx1, cy1), [-Math.cos((t0 + t1) / 2), -Math.sin((t0 + t1) / 2), 0], sc.tint, 1,
            [uu0, sa2 / 2.4, uu0, sb2 / 2.4, uu1, sb2 / 2.4, uu1, sa2 / 2.4]);
        }
      }
    } else {
      batch(T.wallT.tex, 0);
      for (i = 0; i < NSEG; i++) {
        var sbo = segs[i]; if (sbo.kind !== 'box') continue;
        var wA = sbo.d0, wB = sbo.d1, tvv = sbo.tint, vTop = 0, vBot = BOX_H / 2.4;
        qN(P(wA, BOX_HX, 0), P(wB, BOX_HX, 0), P(wB, BOX_HX, BOX_H), P(wA, BOX_HX, BOX_H), [-1, 0, 0], tvv, 1,
          [-wA / 2.4, vBot, -wB / 2.4, vBot, -wB / 2.4, vTop, -wA / 2.4, vTop]);
        qN(P(wA, -BOX_HX, 0), P(wB, -BOX_HX, 0), P(wB, -BOX_HX, BOX_H), P(wA, -BOX_HX, BOX_H), [1, 0, 0], tvv, 1,
          [wA / 2.4, vBot, wB / 2.4, vBot, wB / 2.4, vTop, wA / 2.4, vTop]);
      }
    }

    /* ---------- 实心几何：轨道、隧道、高架 ---------- */
    batch(null, 0);
    for (i = 0; i < NSEG; i++) {
      var s2 = segs[i], da = s2.d0, db = s2.d1, kd = s2.kind, tv2 = s2.tint;
      // 道床肩部
      stripX(da, db, -2.35, -1.75, 0.0, kd === 'elev' ? C.concreteL : C.concreteD);
      stripX(da, db, 1.75, 2.35, 0.0, kd === 'elev' ? C.concreteL : C.concreteD);
      vqX(da, db, -2.35, -0.22, 0, C.concreteD, 1);
      vqX(da, db, 2.35, -0.22, 0, C.concreteD, -1);
      // 钢轨
      for (var rgs = -1; rgs <= 1; rgs += 2) {
        var xc = rgs * 0.7175;
        qN(P(da, xc - 0.036, 0.128), P(db, xc - 0.036, 0.128), P(db, xc + 0.036, 0.128), P(da, xc + 0.036, 0.128), [0, 1, 0], C.railTop);
        var rside = (kd === 'circle' || kd === 'box') ? [C.railSide[0] * 0.8, C.railSide[1] * 0.8, C.railSide[2] * 0.8] : C.railSide;
        vqX(da, db, xc - 0.036, 0.0, 0.128, rside, -1);
        vqX(da, db, xc + 0.036, 0.0, 0.128, rside, 1);
      }
      // 第三轨（无架空接触网的城市）
      if (!overhead) {
        stripX(da, db, 1.30, 1.44, 0.44, [0.46, 0.42, 0.34]);
        vqX(da, db, 1.30, 0.30, 0.44, [0.30, 0.28, 0.25], -1);
      }
      // 接触网导线
      if (overhead) {
        var wy = kd === 'circle' ? 3.90 : (kd === 'box' ? 4.85 : 4.72);
        stripX(da, db, -0.03, 0.03, wy, [0.10, 0.10, 0.12]);
        if (kd === 'box') stripX(da, db, -0.06, 0.06, wy + 0.22, [0.52, 0.55, 0.58]);
      }
      if (kd === 'circle') {
        // 检修道 / 黄线 / 扶手 / 电缆支架
        stripX(da, db, -2.64, -1.55, 0.24, [0.58 * tv2[0], 0.60 * tv2[1], 0.62 * tv2[2]]);
        vqX(da, db, -1.55, 0, 0.24, [0.48, 0.50, 0.52], 1);
        stripX(da, db, -1.96, -1.74, 0.246, [C.yellow[0] * tv2[0], C.yellow[1] * tv2[1], C.yellow[2] * tv2[2]]);
        stripX(da, db, -1.70, -1.62, 1.14, C.yellow);
        vqX(da, db, -1.62, 1.12, 1.16, C.yellow, 1);
        stripX(da, db, 1.95, 2.62, 0.18, [0.50 * tv2[0], 0.52 * tv2[1], 0.54 * tv2[2]]);
        vqX(da, db, 1.95, 0, 0.18, [0.42, 0.44, 0.46], -1);
        vqX(da, db, -2.42, 1.30, 1.48, [0.30, 0.31, 0.34], 1);
        stripX(da, db, -2.60, -2.42, 1.48, [0.38, 0.39, 0.42]);
        vqX(da, db, -2.42, 1.70, 1.84, [0.30, 0.31, 0.34], 1);
        stripX(da, db, -2.60, -2.42, 1.84, [0.38, 0.39, 0.42]);
        stripX(da, db, 2.28, 2.36, 2.55, [0.42, 0.38, 0.34]);
      } else if (kd === 'box') {
        // 顶板 / 墙裙 / 腰线 / 检修道 / 电缆槽
        qN(P(da, -BOX_HX, BOX_H), P(db, -BOX_HX, BOX_H), P(db, BOX_HX, BOX_H), P(da, BOX_HX, BOX_H), [0, -1, 0], [0.38, 0.40, 0.43]);
        vqX(da, db, -BOX_HX + 0.02, 0, 0.42, [0.42, 0.44, 0.47], 1);
        vqX(da, db, BOX_HX - 0.02, 0, 0.42, [0.42, 0.44, 0.47], -1);
        vqX(da, db, -BOX_HX + 0.03, 1.20, 1.36, [0.82 * tv2[0], 0.84 * tv2[1], 0.86 * tv2[2]], 1);
        vqX(da, db, BOX_HX - 0.03, 1.20, 1.36, [0.82 * tv2[0], 0.84 * tv2[1], 0.86 * tv2[2]], -1);
        stripX(da, db, -4.35, -2.90, 0.22, [0.58 * tv2[0], 0.60 * tv2[1], 0.62 * tv2[2]]);
        vqX(da, db, -2.90, 0, 0.22, [0.48, 0.50, 0.52], 1);
        stripX(da, db, -3.30, -3.08, 0.226, [C.yellow[0] * tv2[0], C.yellow[1] * tv2[1], C.yellow[2] * tv2[2]]);
        stripX(da, db, -3.06, -2.98, 1.14, C.yellow);
        vqX(da, db, -2.98, 1.12, 1.16, C.yellow, 1);
        stripX(da, db, 3.0, 4.35, 0.12, [0.50 * tv2[0], 0.52 * tv2[1], 0.54 * tv2[2]]);
        vqX(da, db, 3.0, 0, 0.12, [0.42, 0.44, 0.46], -1);
        vqX(da, db, 4.28, 1.30, 1.52, [0.30, 0.31, 0.34], -1);
        stripX(da, db, 4.28, 4.50, 1.52, [0.38, 0.39, 0.42]);
      } else if (kd === 'elev') {
        // 桥面 / 梁侧 / 护栏墙 / 压顶 / 声屏障立柱
        stripX(da, db, -4.9, -2.35, -0.02, C.concreteL);
        stripX(da, db, 2.35, 4.9, -0.02, C.concreteL);
        vqX(da, db, -4.9, -0.95, -0.02, [0.55, 0.57, 0.60], -1);
        vqX(da, db, 4.9, -0.95, -0.02, [0.55, 0.57, 0.60], 1);
        vqX(da, db, -4.9, -0.02, 0.95, [0.70, 0.72, 0.75], -1);
        vqX(da, db, -4.82, -0.02, 0.95, [0.66, 0.68, 0.71], 1);
        stripX(da, db, -4.92, -4.80, 1.00, [0.74, 0.76, 0.79]);
        vqX(da, db, 4.9, -0.02, 0.95, [0.70, 0.72, 0.75], 1);
        vqX(da, db, 4.82, -0.02, 0.95, [0.66, 0.68, 0.71], -1);
        stripX(da, db, 4.80, 4.92, 1.00, [0.74, 0.76, 0.79]);
        boxAt(latAt(da), -5.02, -4.92, 0.95, 2.75, -da - 0.05, -da + 0.05, [0.42, 0.45, 0.49], 'lrk');
        boxAt(latAt(da), 4.92, 5.02, 0.95, 2.75, -da - 0.05, -da + 0.05, [0.42, 0.45, 0.49], 'lrk');
      }
    }

    /* ---------- 隧道附属：明挖柱梁 / 灯槽 / 壁灯 / 应急灯 / 信号机 ---------- */
    var sRangeA = Math.min(sAt(D_MIN), sAt(D_MAX)), sRangeB = Math.max(sAt(D_MIN), sAt(D_MAX));
    if (tKind === 'box') {
      var sG0 = Math.ceil((sRangeA - 9) / 9) * 9;
      for (var sG = sG0; sG <= sRangeB + 9; sG += 9) {
        var dG = dir * (sG - arc * 1000);
        if (dG < D_MIN + 1 || dG > D_MAX - 1 || zoneAt(dG) !== 'box') continue;
        var lg = latAt(dG), zg = -dG;
        boxAt(lg, -BOX_HX, BOX_HX, 5.02, BOX_H, zg - 0.26, zg + 0.26, [0.47, 0.49, 0.52], 'bdk');
        boxAt(lg, -BOX_HX, -3.60, 0, 5.02, zg - 0.27, zg + 0.27, [0.66, 0.68, 0.71], 'lrkb');
        boxAt(lg, 3.60, BOX_HX, 0, 5.02, zg - 0.27, zg + 0.27, [0.66, 0.68, 0.71], 'lrkb');
        boxAt(lg, -BOX_HX, -3.56, 0, 0.55, zg - 0.31, zg + 0.31, [0.28, 0.30, 0.33], 'lrkb');
        boxAt(lg, 3.56, BOX_HX, 0, 0.55, zg - 0.31, zg + 0.31, [0.28, 0.30, 0.33], 'lrkb');
      }
      for (var sL = Math.ceil((sRangeA - 6) / 6) * 6; sL <= sRangeB + 6; sL += 6) {
        var dL = dir * (sL - arc * 1000);
        if (dL < D_MIN || dL > D_MAX || zoneAt(dL) !== 'box') continue;
        var ll = latAt(dL), zl = -dL;
        for (var lri = 0; lri < 2; lri++) {
          var lxo = lri ? 2.3 : -2.3;
          qN([ll + lxo - 0.12, 5.0, zl + 1.4], [ll + lxo + 0.12, 5.0, zl + 1.4], [ll + lxo + 0.12, 5.0, zl - 1.4], [ll + lxo - 0.12, 5.0, zl - 1.4], [0, 0, 0], C.lamp);
        }
      }
      // 消防栓箱（每 60m）
      for (var sH = Math.ceil((sRangeA - 60) / 60) * 60 + 23; sH < sRangeB; sH += 60) {
        var dH = dir * (sH - arc * 1000);
        if (dH < D_MIN + 2 || dH > D_MAX - 2 || zoneAt(dH) !== 'box') continue;
        boxAt(latAt(dH), 4.34, BOX_HX - 0.02, 0.92, 1.82, -dH - 0.42, -dH + 0.42, [0.62, 0.12, 0.10], 'lkd');
      }
    }
    if (tKind === 'circle') {
      for (var sE = Math.ceil((sRangeA - 12) / 12) * 12 + 6; sE < sRangeB; sE += 12) {
        var dE = dir * (sE - arc * 1000);
        if (dE < D_MIN || dE > D_MAX || zoneAt(dE) !== 'circle') continue;
        var lE = latAt(dE), zE = -dE;
        var xw = Math.cos(52 * Math.PI / 180) * TUN_R, yw = TUN_YC + Math.sin(52 * Math.PI / 180) * TUN_R;
        qN([lE - xw + 0.06, yw - 0.09, zE + 0.32], [lE - xw + 0.06, yw - 0.09, zE - 0.32], [lE - xw + 0.06, yw + 0.09, zE - 0.32], [lE - xw + 0.06, yw + 0.09, zE + 0.32], [0, 0, 0], C.lamp);
        qN([lE + xw - 0.06, yw - 0.09, zE - 0.32], [lE + xw - 0.06, yw - 0.09, zE + 0.32], [lE + xw - 0.06, yw + 0.09, zE + 0.32], [lE + xw - 0.06, yw + 0.09, zE - 0.32], [0, 0, 0], C.lamp);
      }
    }
    if (tKind === 'circle' || tKind === 'box') {
      // 应急疏散指示灯
      for (var sG2 = Math.ceil((sRangeA - 48) / 48) * 48 + 18; sG2 < sRangeB; sG2 += 48) {
        var dQ = dir * (sG2 - arc * 1000);
        if (dQ < D_MIN + 1 || dQ > D_MAX - 1 || zoneAt(dQ) !== tKind) continue;
        var lQ = latAt(dQ), zQ = -dQ, xq = tKind === 'circle' ? -2.80 : -BOX_HX + 0.05;
        qN([lQ + xq, 1.42, zQ + 0.22], [lQ + xq, 1.42, zQ - 0.22], [lQ + xq, 1.62, zQ - 0.22], [lQ + xq, 1.62, zQ + 0.22], [0, 0, 0], C.exitG);
      }
      // 信号机（每 210m）
      for (var sS = Math.ceil((sRangeA - 210) / 210) * 210 + 65; sS < sRangeB; sS += 210) {
        var dS = dir * (sS - arc * 1000);
        if (dS < D_MIN + 4 || dS > D_MAX - 4 || zoneAt(dS) !== tKind) continue;
        var lS = latAt(dS), zS = -dS, sx = tKind === 'circle' ? 2.12 : 3.25;
        boxAt(lS, sx, sx + 0.32, 1.62, 2.30, zS - 0.10, zS + 0.10, C.darker, 'lrtbd');
        var isG = (Math.floor(sS / 210) % 2 === 0);
        qN([lS + sx + 0.09, 2.02, zS + 0.12], [lS + sx + 0.23, 2.02, zS + 0.12], [lS + sx + 0.23, 2.16, zS + 0.12], [lS + sx + 0.09, 2.16, zS + 0.12], [0, 0, 0], isG ? C.green : [0.15, 0.15, 0.16]);
        qN([lS + sx + 0.09, 1.74, zS + 0.12], [lS + sx + 0.23, 1.74, zS + 0.12], [lS + sx + 0.23, 1.88, zS + 0.12], [lS + sx + 0.09, 1.88, zS + 0.12], [0, 0, 0], isG ? [0.15, 0.15, 0.16] : C.red);
      }
    }

    /* ---------- 高架：桥墩、地面、接触网立柱 ---------- */
    for (var sP = Math.ceil((sRangeA - 30) / 30) * 30 + 15; sP < sRangeB + 30; sP += 30) {
      var dP = dir * (sP - arc * 1000);
      if (dP < D_MIN + 1 || dP > D_MAX - 1 || zoneAt(dP) !== 'elev') continue;
      var lP = latAt(dP), zP = -dP;
      boxAt(lP, -0.9, 0.9, -10.5, -1.75, zP - 0.75, zP + 0.75, [0.58, 0.60, 0.62], 'lrbk');
      boxAt(lP, -2.6, 2.6, -1.75, -0.95, zP - 0.62, zP + 0.62, [0.56, 0.58, 0.61], 'lrtbk');
      qN([lP - 160, -10.5, zP + 16], [lP + 160, -10.5, zP + 16], [lP + 160, -10.5, zP - 16], [lP - 160, -10.5, zP - 16], [0, 1, 0], [0.30, 0.35, 0.30]);
      if (overhead) {
        bar3([lP - 4.55, 0.95, zP], [lP - 4.55, 5.6, zP], 0.075, [0.40, 0.43, 0.47]);
        bar3([lP - 4.55, 5.35, zP], [lP + 0.25, 5.05, zP], 0.04, [0.40, 0.43, 0.47]);
        bar3([lP + 0.25, 5.05, zP], [lP, 4.74, zP], 0.025, [0.30, 0.30, 0.32]);
      }
    }

    /* ---------- 车站 ---------- */
    for (var si = 0; si < nearSt.length; si++) buildStation(nearSt[si].k, nearSt[si].sK);

    /* ---------- 高架远景楼群（视角无关，贴图） ---------- */
    for (var bdAbs = Math.ceil((st.s + D_MIN + 40) / 46) * 46; bdAbs < st.s + D_MAX; bdAbs += 46) {
      var dRel = st.s - bdAbs;
      var arcB = arc + dir * dRel / 1000;
      if (!elevAtArc(st, clamp(arcB, 0, gL.total))) continue;
      if (staAt(dRel) >= 0) continue;
      var rb = rng(hashStr(st.lineId + '|b|' + bdAbs));
      for (var side = 0; side < 2; side++) {
        var latB = (side ? 1 : -1) * (30 + rb() * 40);
        var bw = 11 + rb() * 15, bh = 16 + rb() * 38;
        var texB = T.bld[(rb() * 4) | 0];
        var zB2 = -(dRel + rb() * 20);
        batch(texB.tex, 0);
        qN([latB - bw / 2, bh - 14, zB2], [latB + bw / 2, bh - 14, zB2], [latB + bw / 2, -10.5, zB2], [latB - bw / 2, -10.5, zB2], [0, 0, 1], [1, 1, 1], 1, [0, 0, 1, 0, 1, 1, 0, 1]);
      }
    }

    /* ---------- 车体 / 司机室 ---------- */
    batch(null, 0);
    if (view === 'cab') buildCab(); else buildTrain();

    /* ---------- 透明批次：玻璃 / 风挡反光 ---------- */
    batch(null, 1);
    // 站台屏蔽门玻璃
    for (var sgi = 0; sgi < nearSt.length; sgi++) {
      var sn = nearSt[sgi], ksK = sn.sK;
      var sA3 = Math.max(ksK - PL, D_MIN - 6), sB3 = Math.min(ksK + PL, D_MAX + 6);
      if (sB3 - sA3 < 10) continue;
      var openS = st.doorOpen && sn.k === st.nextStop;
      for (var dg = sA3; dg < sB3 - 0.01; dg += 1.5) {
        var dg1 = Math.min(sB3, dg + 1.5), mg = (dg + dg1) / 2, openBay = false;
        if (openS) {
          for (j = 0; j < TRAIN_DOORS.length; j++) if (Math.abs(mg - (ksK - TRAIN_DOORS[j])) < 1.02) { openBay = true; break; }
        }
        if (openBay) continue;
        qN(P(dg, 2.42, PLAT_Y + 0.10), P(dg1, 2.42, PLAT_Y + 0.10), P(dg1, 2.42, 2.66), P(dg, 2.42, 2.66), [-1, 0, 0], C.paxGlass, 0.20);
      }
    }
    // 高架声屏障玻璃
    for (i = 0; i < NSEG; i++) {
      var sg3 = segs[i]; if (sg3.kind !== 'elev') continue;
      var e0 = sg3.d0, e1 = sg3.d1;
      qN(P(e0, -4.97, 1.05), P(e1, -4.97, 1.05), P(e1, -4.97, 2.72), P(e0, -4.97, 2.72), [1, 0, 0], [0.68, 0.82, 0.94], 0.13);
      qN(P(e0, 4.97, 1.05), P(e1, 4.97, 1.05), P(e1, 4.97, 2.72), P(e0, 4.97, 2.72), [-1, 0, 0], [0.68, 0.82, 0.94], 0.13);
    }
    // 司机室风挡玻璃与反光
    if (view === 'cab') {
      qN([-1.05, 1.98, 0.075], [1.05, 1.98, 0.075], [1.05, 2.96, 0.075], [-1.05, 2.96, 0.075], [0, 0, 1], [0.60, 0.76, 0.92], 0.07);
      qN([-0.34, 2.02, 0.065], [-0.20, 2.02, 0.065], [0.10, 2.92, 0.065], [-0.04, 2.92, 0.065], [0, 0, 1], [1, 1, 1], 0.045);
      qN([0.16, 2.02, 0.065], [0.22, 2.02, 0.065], [0.44, 2.60, 0.065], [0.38, 2.60, 0.065], [0, 0, 1], [1, 1, 1], 0.035);
    }

    /* ============ 上传并绘制 ============ */
    if (curB) { curB.end = vp; curB = null; }
    gl.clearColor(fogCol[0] * 0.85, fogCol[1] * 0.85, fogCol[2] * 0.85, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.useProgram(G.prog);
    gl.uniformMatrix4fv(L.uMVP, false, mvp);
    gl.uniform3fv(L.uFog, fogCol); gl.uniform1f(L.uFogK, fogK); gl.uniform1f(L.uFogMax, 1);
    gl.uniform3fv(L.uAmb, amb); gl.uniform3fv(L.uSunDir, sunView); gl.uniform3fv(L.uSunCol, sunCol);
    gl.uniform3fv(L.uHeadPos, headPosV); gl.uniform3fv(L.uHeadDir, headDirV); gl.uniform3fv(L.uHeadCol, headCol);
    gl.uniform1f(L.uHeadRange, headRange); gl.uniform3fv(L.uFill, fill);
    gl.bindBuffer(gl.ARRAY_BUFFER, G.buf);
    gl.bufferData(gl.ARRAY_BUFFER, VB.subarray(0, vp), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(L.aPos); gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 48, 0);
    gl.enableVertexAttribArray(L.aNrm); gl.vertexAttribPointer(L.aNrm, 3, gl.FLOAT, false, 48, 12);
    gl.enableVertexAttribArray(L.aCol); gl.vertexAttribPointer(L.aCol, 4, gl.FLOAT, false, 48, 24);
    gl.enableVertexAttribArray(L.aUV); gl.vertexAttribPointer(L.aUV, 2, gl.FLOAT, false, 48, 40);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(L.uTex, 0);
    var drawList = function (blend) {
      for (var bi3 = 0; bi3 < batches.length; bi3++) {
        var bb3 = batches[bi3]; if ((bb3.kind === 1) !== blend) continue;
        var cnt = (bb3.end - bb3.start) / 12; if (cnt <= 0) continue;
        gl.uniform1f(L.uUseTex, bb3.tex ? 1 : 0);
        gl.uniform1f(L.uAlphaTest, 0);
        gl.bindTexture(gl.TEXTURE_2D, bb3.tex ? bb3.tex : G.white);
        gl.drawArrays(gl.TRIANGLES, bb3.start / 12, cnt);
      }
    };
    drawList(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    drawList(true);
    gl.depthMask(true); gl.disable(gl.BLEND);

    st._dbg = { verts: vp / 12, batches: batches.length, view: view, zone: camZone, tKind: tKind };

    // —— HUD ——
    var kmh = Math.round(st.v * 3.6);
    st.els.speed.textContent = kmh;
    var modeTxt = st.control === 'power' ? '牵引' : st.control === 'brake' ? '制动' : st.control === 'emerg' ? '紧急' : '惰行';
    st.els.mode.textContent = modeTxt; st.els.mode.className = 'md' + (st.control !== 'idle' ? ' ' + st.control : '');
    if (st.dRem != null && st.nextStop >= 0 && st.nextStop < st.nSt) {
      st.els.dist.textContent = st.dRem > 1 ? Math.round(st.dRem) + ' m' : (Math.abs(st.dRem) <= 2.2 ? '已到停车窗' : '已过标 ' + Math.abs(st.dRem).toFixed(1) + ' m');
    }
    st.els.limit.textContent = 'ATP ' + st.limitKmh + (st.limitKmh < ((st.line.vmax || 80)) ? '' : ' km/h');
    st.els.door.disabled = st.doorOpen ? false : !(st.v < 0.05 && Math.abs(st.dRem || 99) <= 2.2 && st.nextStop >= 0 && st.nextStop < st.nSt);
    if (st.els.view && st.els.view.dataset.v !== view) { st.els.view.dataset.v = view; st.els.view.textContent = '视角·' + VIEW_LABEL[view]; }
    void dt; void c2; void d2;
  }

  function hardStop() {
    if (!S) return;
    var st = S; S = null;
    try { if (st.onKey) window.removeEventListener('keydown', st.onKey); if (st.onKeyUp) window.removeEventListener('keyup', st.onKeyUp); } catch (e) {}
    try { cancelAnimationFrame(st.raf); } catch (e) {}
    try { if (st.root && st.root.parentNode) st.root.parentNode.removeChild(st.root); } catch (e) {}
    try {
      var gl = st.G && st.G.gl; if (gl) { for (var k in live) { try { gl.deleteTexture(live[k].tex); } catch (e2) {} } }
    } catch (e3) {}
    live = {};
    if (st.resultOpen) { /* 已保存 */ }
    var rec = loadRec()[st.cityId];
    if (window.__metro && window.__metro.toast && st.stops.length) {
      window.__metro.toast('驾驶结束 · ' + st.lineName + ' ' + st.stops.length + ' 站 · 本班 ' + gradeOf(st.sessionScore || 0) + (rec ? ' · 该城最佳 ' + rec.bestGrade : ''), 2600);
    }
  }

  function cycleView(st) {
    if (!st || !st.active) return;
    var i = VIEWS.indexOf(st.view || 'cab');
    st.view = VIEWS[(i + 1) % VIEWS.length];
    if (st.els && st.els.view) { st.els.view.dataset.v = st.view; st.els.view.textContent = '视角·' + VIEW_LABEL[st.view]; }
    setMsg(st, '视角 · ' + VIEW_LABEL[st.view] + '（C 键 / 点「视角」切换）', '', 1500);
  }

  /* ===================== 九、入口：列车卡片 / 快速驾驶 ===================== */
  function closeTrainCard() { var e = document.getElementById('dvTrainCard'); if (e) e.remove(); }
  function openTrainCard(t) {
    injectStyle(); closeTrainCard();
    var m = window.__metro; if (!m) return;
    var sim = m.sim; var route = sim.route ? sim.route(t.routeId) : null;
    var line = sim.line(t.lineId); if (!line) return;
    var nSt = line.stations.length;
    var dir = t.dir < 0 ? -1 : 1;
    var p = clamp(t.p, 0, nSt - 1);
    var nextIdx = dir > 0 ? Math.min(nSt - 1, Math.floor(p + 1e-6) + 1) : Math.max(0, Math.ceil(p - 1e-6) - 1);
    var term = line.stations[dir > 0 ? nSt - 1 : 0];
    var model = sim.model ? sim.model(t.modelId) : null;
    var loadTxt = t.loadPct != null ? ('满载约 ' + Math.round(t.loadPct * 100) + '%') : '';
    var card = document.createElement('div'); card.className = 'dv-traincard'; card.id = 'dvTrainCard';
    card.innerHTML = '<div class="t"><i class="bd" style="background:' + (line.color || '#1f9944') + '"></i><span>' + esc(line.name) + (line.nick ? ' · ' + esc(line.nick) : '') + '</span><span style="margin-left:auto;font-size:12px;color:#607084;font-weight:600">开往 ' + esc(term) + '</span></div>' +
      '<div class="meta">下一站 <b>' + esc(line.stations[nextIdx] || term) + '</b> · ' + esc((model && model.name) || '列车') + (loadTxt ? ' · ' + loadTxt : '') + '<br>进入驾驶室后可亲自推手柄、到站停车、开关门；退出后列车交还自动调度，不影响运营。</div>' +
      '<div class="acts"><button class="dv-btn ghost" id="dvCardClose">关闭</button><button class="dv-btn primary" id="dvCardGo">进入驾驶室</button></div>';
    document.body.appendChild(card);
    card.querySelector('#dvCardClose').onclick = closeTrainCard;
    card.querySelector('#dvCardGo').onclick = function () {
      closeTrainCard();
      var r = launch({ lineId: t.lineId, dir: dir, startIdx: dir > 0 ? Math.min(Math.floor(p), nSt - 2) : Math.max(Math.ceil(p), 1), modelId: t.modelId });
      if (!r.ok) { if (m.toast) m.toast(r.msg || '无法进入驾驶室'); }
    };
    return card;
  }

  function showPicker() {
    injectStyle();
    var old = document.getElementById('dvPicker'); if (old) old.remove();
    var m = window.__metro; if (!m) return;
    var sim = m.sim; var D = m.D || {};
    var rows = '';
    (D.LINES || []).forEach(function (l) {
      var line = sim.line(l.id); if (!line) return;
      rows += '<div class="dv-row"><span class="dot" style="background:' + l.color + '"></span><span class="nm">' + esc(l.name) + ' ' + esc(l.nick || '') +
        '<small>' + l.stations.length + ' 站 · ' + (l.km ? l.km.toFixed(1) + ' km' : '') + ' · 开往 ' + esc(l.stations[l.stations.length - 1]) + ' / ' + esc(l.stations[0]) + '</small></span>' +
        '<button class="dv-btn" data-line="' + l.id + '" data-dir="1">开往 ' + esc(l.stations[l.stations.length - 1].slice(0, 3)) + ' ›</button>' +
        '<button class="dv-btn ghost" data-line="' + l.id + '" data-dir="-1">‹ ' + esc(l.stations[0].slice(0, 3)) + '</button></div>';
    });
    var ov = makeModal('<button class="x dv-close">✕</button><h3>快速驾驶 · ' + esc(D.CITY && D.CITY.name || '') + '</h3><div class="sub">选择线路与方向直接进入驾驶室；也可以点地图上任意列车进入。驾驶期间世界时钟暂停，退出后恢复。</div>' + rows);
    ov.id = 'dvPicker';
    ov.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-line]'); if (!b) return;
      var lid = b.getAttribute('data-line'), dir = +b.getAttribute('data-dir');
      ov.remove();
      var line = sim.line(lid); var nSt = line.stations.length;
      var res = launch({ lineId: lid, dir: dir, startIdx: dir > 0 ? 0 : nSt - 1 });
      if (!res.ok && m.toast) m.toast(res.msg || '无法启动');
    });
    return ov;
  }

  function injectFab() {
    if (document.getElementById('driveFab')) return;
    injectStyle();
    var b = document.createElement('button'); b.id = 'driveFab'; b.title = '驾驶模式';
    b.innerHTML = '<span style="font-size:15px">🚇</span><span>驾驶</span>';
    b.addEventListener('click', showPicker);
    document.body.appendChild(b);
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act="sign-preview"]');
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    previewSigns();
  }, true);

  function boot() { try { injectStyle(); injectFab(); } catch (e) {} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  /* ===================== 对外接口 ===================== */
  window.MetroDrive = {
    get active() { return !!(S && S.active); },
    openTrainCard: openTrainCard,
    closeTrainCard: closeTrainCard,
    showPicker: showPicker,
    previewSigns: previewSigns,
    start: function (opts) { return launch(opts || {}); },
    stop: function () { hardStop(); },
    signCanvas: function (city, opt) { return { board: boardCanvas(city, opt || SAMPLE_SIGN[city] || SAMPLE_SIGN.sz, 640, 320), strip: stripCanvas(city, opt || SAMPLE_SIGN[city] || SAMPLE_SIGN.sz, 1024, 96) }; },
    SIGNS: SIGN,
    _state: function () { return S ? { lineId: S.lineId, dir: S.dir, s: S.s, v: S.v, nextStop: S.nextStop, dRem: S.dRem, doorOpen: S.doorOpen, stops: S.stops.slice(), sessionScore: S.sessionScore, resultOpen: S.resultOpen, active: S.active, limitKmh: S.limitKmh, control: S.control, elev: elevAtArc(S, S.arcCur), arc: S.arcCur, view: S.view || 'cab', views: VIEWS.slice() } : null; },
    _setView: function (v) { if (S && VIEWS.indexOf(v) >= 0) { S.view = v; if (S.els && S.els.view) { S.els.view.dataset.v = v; S.els.view.textContent = '视角·' + VIEW_LABEL[v]; } return true; } return false; },
    _dbg: function () { return S ? S._dbg : null; },
    _warp: function (sM, vv) { if (!S) return; S.s = Math.max(0, sM); S.arcCur = clamp(S.arc0 + S.dir * S.s / 1000, 0, S.gL.total); if (vv != null) S.v = vv; S._readyMsg = false; S._overshootMsg = false; },
    _step: function (dt) { if (S) stepSim(S, dt); },
    _debug: function () { return S ? { elev: elevAtArc(S, S.arcCur), arc: S.arcCur, v: S.v, s: S.s } : null; }
  };
})();
