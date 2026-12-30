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
      '.dv-top{position:absolute;left:0;right:0;top:0;padding:10px 12px calc(10px + env(safe-area-inset-top,0px));display:flex;gap:6px;align-items:flex-start;pointer-events:none;background:linear-gradient(180deg,rgba(4,10,18,.72),rgba(4,10,18,0))}',
      '.dv-top>*{pointer-events:auto}',
      '.dv-line{display:flex;align-items:center;gap:6px;flex:0 1 auto;min-width:0;overflow:hidden;background:rgba(10,18,28,.72);color:#fff;border-radius:11px;padding:6px 10px;font-size:12px;font-weight:700;white-space:nowrap}',
      '.dv-line i{width:10px;height:10px;border-radius:50%;display:block}',
      '.dv-line span{opacity:.7;font-weight:500}',
      '.dv-next{flex:1;min-width:0;background:rgba(10,18,28,.72);color:#fff;border-radius:11px;padding:5px 10px;text-align:center}',
      '.dv-next small{display:block;font-size:10px;letter-spacing:1px;opacity:.65}',
      '.dv-next b{display:block;font-size:16px;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dv-next span{display:block;font-size:11px;color:#9fe3bd;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.dv-exit{border:none;border-radius:11px;padding:8px 10px;background:rgba(10,18,28,.72);color:#fff;font-size:11px;font-weight:700;white-space:nowrap}',
      '.dv-view{border:none;border-radius:11px;padding:8px 8px;background:rgba(10,18,28,.72);color:#9fe3bd;font-size:11px;font-weight:700;white-space:nowrap;flex:0 0 auto}',
      '@media (max-width:430px){.dv-line span{display:none}}',
      '.dv-snd{padding:6px 7px;font-size:14px;line-height:1.1;min-width:30px}',
      '.dv-snd[data-on="0"]{color:#ff9a86;opacity:.8}',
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

  var VS = 'attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol; attribute vec2 aUV; attribute vec2 aMat; uniform mat4 uMVP; uniform mat4 uMV;' +
    'varying vec3 vP; varying vec3 vN; varying vec4 vC; varying vec2 vU; varying vec2 vM;' +
    'void main(){ vec4 vp = uMV*vec4(aPos,1.0); vP = vp.xyz; vN = mat3(uMV[0].xyz, uMV[1].xyz, uMV[2].xyz)*aNrm; vC=aCol; vU=aUV; vM=aMat; gl_Position=uMVP*vec4(aPos,1.0); }';
  var FS = 'precision mediump float; varying vec3 vP; varying vec3 vN; varying vec4 vC; varying vec2 vU; varying vec2 vM;' +
    'uniform sampler2D uTex; uniform float uUseTex; uniform float uAlphaTest; uniform vec3 uFog; uniform float uFogK; uniform float uFogMax;' +
    'uniform vec3 uAmb; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform vec3 uHeadCol; uniform float uHeadRange; uniform vec3 uFill;' +
    'uniform vec3 uSky; uniform vec3 uUpV; uniform float uExpo; uniform float uWet;' +
    'void main(){ vec4 c = uUseTex>0.5 ? texture2D(uTex,vU)*vC : vC; if(uAlphaTest>0.5 && c.a<0.42) discard;' +
    ' if(uUseTex>0.5){ float gr = fract(sin(dot(floor(vU*vec2(180.0,120.0)), vec2(12.9898,78.233)))*43758.5453); c.rgb *= 0.94 + 0.10*gr; }' +
    ' float em = step(dot(vN,vN), 0.3); vec3 N = normalize(vN + vec3(0.0,0.001,0.0)); vec3 V = normalize(-vP);' +
    ' vec3 lit = uAmb + uFill; vec3 spec = vec3(0.0);' +
    ' if(em < 0.5){' +
    '  float sp = max(vM.x, 0.0), gl = max(vM.y, 1.0);' +
    '  float hy = dot(N, uUpV)*0.5 + 0.5; lit += uSky*0.24*hy;' +
    '  float ndl = max(dot(N, uSunDir), 0.0); lit += uSunCol*ndl;' +
    '  float sunL = dot(uSunCol, vec3(0.3333));' +
    '  vec3 H1 = normalize(uSunDir + V); float s1 = pow(max(dot(N,H1),0.0), gl)*sp*sunL;' +
    '  vec3 Lv = uHeadPos - vP; float ld = length(Lv); vec3 L = Lv / max(ld, 0.001);' +
    '  float cone = smoothstep(0.78, 0.96, dot(-L, uHeadDir)); float att = max(0.0, 1.0 - ld/max(uHeadRange,1.0)) / (1.0 + 0.00055*ld*ld);' +
    '  float hk = cone*att; lit += uHeadCol*hk*max(dot(N,L),0.0);' +
    '  vec3 H2 = normalize(L + V); float s2 = pow(max(dot(N,H2),0.0), gl)*sp*hk*dot(uHeadCol, vec3(0.3333));' +
    '  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0)*sp;' +
    '  spec = uSky*fres*0.55 + uHeadCol*s2*0.95 + vec3(1.0,0.95,0.86)*s1*0.35 + uSky*fres*uWet*0.85;' +
    '  float wet = uWet*smoothstep(0.6, 1.0, dot(N, uUpV)); lit *= mix(1.0, 0.84, wet);' +
    '  float vg = 1.0 - 0.14*smoothstep(0.25, 1.0, length(vP)/90.0); lit *= vg;' +
    '  c.rgb = c.rgb*min(lit, vec3(1.30)) + spec;' +
    ' }' +
    ' float dist = length(vP); float f = clamp(1.0 - exp(-dist*uFogK), 0.0, 1.0)*uFogMax;' +
    ' gl_FragColor = vec4(mix(c.rgb*uExpo, uFog, f), c.a); }';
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
    ['aPos', 'aNrm', 'aCol', 'aUV', 'aMat'].forEach(function (nm) { loc[nm] = gl.getAttribLocation(prog, nm); });
    ['uMVP', 'uTex', 'uUseTex', 'uAlphaTest', 'uFog', 'uFogK', 'uFogMax', 'uAmb', 'uSunDir', 'uSunCol', 'uHeadPos', 'uHeadDir', 'uHeadCol', 'uHeadRange', 'uFill', 'uMV', 'uSky', 'uUpV', 'uExpo', 'uWet'].forEach(function (nm) { loc[nm] = gl.getUniformLocation(prog, nm); });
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
      startRoom: darken(o), view: 'cab', _tx: null, _pax: null, _scrLast: 0, _dbg: null,
      accel: 0, doorAnim: 0, cam: null, chunks: null, _cx: null, _stopM: null, _bufT: null, _bufW: null, _bufA: null, _clackD: 0, _ms: null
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
      '<button class="dv-view dv-snd" id="dvSnd" title="音效开关">🔊</button>' +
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
      view: root.querySelector('#dvView'), snd: root.querySelector('#dvSnd')
    };
    st.G = createGL(st.canvas);
    if (!st.G) { root.remove(); return { ok: false, msg: '当前设备不支持 WebGL，驾驶模式无法启动' }; }
    live = {};
    S = st;
    bindControls(st);
    try { audInit(st); if (st.els.snd) { st.els.snd.textContent = AUD.on ? '🔊' : '🔇'; st.els.snd.dataset.on = AUD.on ? '1' : '0'; } } catch (e) {}

    // 初始 HUD
    st.els.next.textContent = line.stations[st.nextStop] || '终点';
    st.els.grade.textContent = '本班 0 站';
    setMsg(st, '按住「牵引」发车 · 到站对准站台停车标后开门', 'good', 3000);
    st.last = performance.now();
    st.raf = requestAnimationFrame(function tick(now) {
      if (S !== st) return;
      var dt = Math.min(0.05, Math.max(0, (now - st.last) / 1000)); st.last = now;
      var _p0 = performance.now(), _pv = st.v;
      stepSim(st, dt);
      if (dt > 0.0006) { var _ac = (st.v - _pv) / dt; if (_ac > 3) _ac = 3; else if (_ac < -3) _ac = -3; st.accel += (_ac - st.accel) * (1 - Math.exp(-dt / 0.28)); }
      var _dT = st.doorOpen ? 1 : 0; st.doorAnim += (_dT - st.doorAnim) * (1 - Math.exp(-dt / 0.32));
      var _p1 = performance.now();
      renderScene(st, dt);
      var _p2 = performance.now();
      var ms = st._ms || (st._ms = { sim: 0, build: 0, draw: 0, frame: 0, n: 0 });
      ms.sim = ms.sim * 0.9 + (_p1 - _p0) * 0.1; ms.frame = ms.frame * 0.9 + (_p2 - _p0) * 0.1; ms.n++;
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
    if (st.els.snd) st.els.snd.addEventListener('click', function () { audSet(st, !AUD.on); });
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
      st.doorOpen = true; st.doorT = 0; try { audChime(true); } catch (e) {}
      var nm = st.line.stations[st.nextStop];
      st.doorDwell = 4.5 + Math.min(6, (st.waitCount(nm) || 0) / 140);
      st.els.door.classList.add('on'); st.els.door.textContent = '关门';
      setMsg(st, '开门 · ' + nm + ' · 停车偏差 ' + Math.abs(rem).toFixed(2) + ' m · 精度 ' + st.stopGrade, 'good', 2600);
    } else {
      if (st.doorT < 1.2) { setMsg(st, '上下客中，请稍候…', '', 900); return; }
      st.doorOpen = false; st.els.door.classList.remove('on'); st.els.door.textContent = '车门'; try { audChime(false); } catch (e) {}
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

  /* ===================== 八、WebGL 场景渲染 v3（样条中心线 / 分块世界缓存 / 高光光照 / 车辆环境动画 / 音效） ===================== */
  var D_MIN = -70, D_MAX = 600, STEP_M = 5, CHUNK = 40;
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

  /* ---- 顶点写入：单 FloatArray（14 float/顶点：pos3 nrm3 col4 uv2 spec1 gloss1） ---- */
  var VF = 14, VBYTES = 56;
  var VB = new Float32Array(1100000), vp = 0, batches = [], curB = null, curSpec = 0, curGloss = 8;
  function mat(spec, gloss) { curSpec = spec; curGloss = gloss; }
  function vbNeed(k2) { if (vp + k2 > VB.length) { var nv = new Float32Array(Math.max((VB.length * 1.6) | 0, vp + k2)); nv.set(VB.subarray(0, vp)); VB = nv; } }
  function batch(tex, kind) {
    if (curB) curB.end = vp;
    curB = { tex: tex || null, kind: kind || 0, start: vp, end: vp };
    batches.push(curB);
  }
  function vtx(x, y, z, nx, ny, nz, r, g, b, a, u, v) {
    vbNeed(VF); var o = vp; VB[o] = x; VB[o + 1] = y; VB[o + 2] = z; VB[o + 3] = nx; VB[o + 4] = ny; VB[o + 5] = nz;
    VB[o + 6] = r; VB[o + 7] = g; VB[o + 8] = b; VB[o + 9] = a; VB[o + 10] = u; VB[o + 11] = v; VB[o + 12] = curSpec; VB[o + 13] = curGloss; vp = o + VF;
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
  /** 轴对齐盒子（局部系内），mask 字母：l(-x) r(+x) t(+y) d(-y) b(-z) k(+z) */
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
  function matT(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; }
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
  function drawGlowTex(c, w, h) {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    var g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.62)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.20)'); g.addColorStop(0.75, 'rgba(255,255,255,0.045)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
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
    T.glow = ensureTex(gl, 'txGlow', 128, 128, drawGlowTex, { mip: 0 });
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

  /* ---- 中心线样条（每条线缓存一次）：1 m 重采样 + 高斯平滑 + 解析切线/曲率 ---- */
  var SPL = {};
  function getSpline(st) {
    var sp = SPL[st.lineId];
    if (sp && sp.gL === st.gL) return sp;
    var gL = st.gL, n = Math.max(3, Math.round(gL.total * 1000) + 1);
    var rx = new Float32Array(n), ry = new Float32Array(n), i, k;
    var cum = gL.cum, pts = gL.pts, lo = 0, nc = cum.length;
    for (i = 0; i < n; i++) {
      var a = Math.min(gL.total, i / 1000);
      while (lo < nc - 2 && cum[lo + 1] < a) lo++;
      var seg = Math.max(1e-9, cum[lo + 1] - cum[lo]), f = clamp((a - cum[lo]) / seg, 0, 1);
      rx[i] = (pts[lo].x + (pts[lo + 1].x - pts[lo].x) * f) * 1000;
      ry[i] = (pts[lo].y + (pts[lo + 1].y - pts[lo].y) * f) * 1000;
    }
    // 高斯平滑位置（σ=3.2 m, R=9）去除折点，形成 C2 曲率
    var R = 9, w = new Float64Array(2 * R + 1), ws = 0;
    for (k = -R; k <= R; k++) { w[k + R] = Math.exp(-(k * k) / (2 * 10.24)); ws += w[k + R]; }
    var xs = new Float32Array(n), ys = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var sx = 0, sy = 0;
      for (k = -R; k <= R; k++) { var j = i + k; if (j < 0) j = 0; else if (j >= n) j = n - 1; var ww = w[k + R]; sx += rx[j] * ww; sy += ry[j] * ww; }
      xs[i] = sx / ws; ys[i] = sy / ws;
    }
    var tx = new Float32Array(n), ty = new Float32Array(n), kk = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var i0 = i > 1 ? i - 1 : 0, i1 = i < n - 2 ? i + 1 : n - 1;
      var dx = xs[i1] - xs[i0], dy = ys[i1] - ys[i0], l = Math.hypot(dx, dy) || 1;
      tx[i] = dx / l; ty[i] = dy / l;
    }
    for (i = 0; i < n; i++) {
      var a0 = i > 2 ? i - 2 : 0, a1 = i < n - 3 ? i + 2 : n - 1;
      kk[i] = (tx[a0] * ty[a1] - ty[a0] * tx[a1]) / Math.max(1, a1 - a0);
    }
    // 曲率再轻微平滑
    var ks = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var s2 = 0, c2 = 0;
      for (k = -3; k <= 3; k++) { var j2 = i + k; if (j2 < 0) j2 = 0; else if (j2 >= n) j2 = n - 1; s2 += kk[j2]; c2++; }
      ks[i] = s2 / c2;
    }
    // 用于车体/相机侧倾的大尺度曲率：两次盒式滤波（等效 σ≈25 m），滤掉几何数据在 5–10 m 尺度上的抖动
    var W = 30, pre = new Float64Array(n + 1), kb = new Float32Array(n), kr = new Float32Array(n), k2;
    for (k2 = 0; k2 < n; k2++) pre[k2 + 1] = pre[k2] + ks[k2];
    for (k2 = 0; k2 < n; k2++) { var lo2 = Math.max(0, k2 - W), hi2 = Math.min(n, k2 + W + 1); kb[k2] = (pre[hi2] - pre[lo2]) / (hi2 - lo2); }
    for (k2 = 0; k2 < n; k2++) pre[k2 + 1] = pre[k2] + kb[k2];
    for (k2 = 0; k2 < n; k2++) { var lo3 = Math.max(0, k2 - W), hi3 = Math.min(n, k2 + W + 1); kr[k2] = (pre[hi3] - pre[lo3]) / (hi3 - lo3); }
    sp = { gL: gL, n: n, xs: xs, ys: ys, tx: tx, ty: ty, k: ks, kr: kr };
    SPL[st.lineId] = sp;
    return sp;
  }
  var _sr = [0, 0, 0, 0, 0, 0];
  function spRaw(sp, s, o) {
    var n = sp.n;
    if (s < 0) { o[0] = sp.xs[0] + sp.tx[0] * s; o[1] = sp.ys[0] + sp.ty[0] * s; o[2] = sp.tx[0]; o[3] = sp.ty[0]; o[4] = 0; o[5] = sp.kr[0]; return; }
    if (s > n - 1) { var e = n - 1, d = s - e; o[0] = sp.xs[e] + sp.tx[e] * d; o[1] = sp.ys[e] + sp.ty[e] * d; o[2] = sp.tx[e]; o[3] = sp.ty[e]; o[4] = 0; o[5] = sp.kr[e]; return; }
    var i = s | 0, t = s - i, j = i + 1 < n ? i + 1 : i;
    o[0] = sp.xs[i] + (sp.xs[j] - sp.xs[i]) * t; o[1] = sp.ys[i] + (sp.ys[j] - sp.ys[i]) * t;
    o[2] = sp.tx[i] + (sp.tx[j] - sp.tx[i]) * t; o[3] = sp.ty[i] + (sp.ty[j] - sp.ty[i]) * t;
    o[4] = sp.k[i] + (sp.k[j] - sp.k[i]) * t; o[5] = sp.kr[i] + (sp.kr[j] - sp.kr[i]) * t;
  }

  /* ---- 音效（WebAudio 合成：牵引变频 / 轨缝节拍 / 风噪 / 制动泄气 / 开关门提示） ---- */
  var AUD = { ctx: null, g: null, nodes: null, on: true };
  function audPref() { try { return localStorage.getItem('pmetro.drive.sound') !== '0'; } catch (e) { return true; } }
  function audInit(st) {
    audStop(st);
    AUD.on = audPref();
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      var ctx = new AC(), g = ctx.createGain(); g.gain.value = AUD.on ? 0.9 : 0; g.connect(ctx.destination);
      var len = Math.max(1, Math.round(ctx.sampleRate * 2)), buf = ctx.createBuffer(1, len, ctx.sampleRate), ch = buf.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      var osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 40;
      var osc2 = ctx.createOscillator(); osc2.type = 'triangle'; osc2.frequency.value = 80;
      var tf = ctx.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 600; tf.Q.value = 2.5;
      var tg = ctx.createGain(); tg.gain.value = 0;
      osc.connect(tf); osc2.connect(tf); tf.connect(tg); tg.connect(g); osc.start(); osc2.start();
      var ns = ctx.createBufferSource(); ns.buffer = buf; ns.loop = true;
      var nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 380; nf.Q.value = 0.8;
      var ng = ctx.createGain(); ng.gain.value = 0;
      ns.connect(nf); nf.connect(ng); ng.connect(g); ns.start();
      var bs = ctx.createBufferSource(); bs.buffer = buf; bs.loop = true;
      var bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 2400; bf.Q.value = 1.2;
      var bg = ctx.createGain(); bg.gain.value = 0;
      bs.connect(bf); bf.connect(bg); bg.connect(g); bs.start();
      AUD.ctx = ctx; AUD.nodes = { osc: osc, osc2: osc2, tf: tf, tg: tg, nf: nf, ng: ng, bg: bg, buf: buf };
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
    } catch (e) { AUD.ctx = null; AUD.nodes = null; }
  }
  function audStop(st) {
    try { if (AUD.ctx && AUD.ctx.close) AUD.ctx.close(); } catch (e) {}
    AUD.ctx = null; AUD.nodes = null;
  }
  function audSet(st, on) {
    AUD.on = !!on;
    try { localStorage.setItem('pmetro.drive.sound', on ? '1' : '0'); } catch (e) {}
    if (AUD.g && AUD.ctx) { try { AUD.g.gain.setTargetAtTime(on ? 0.9 : 0, AUD.ctx.currentTime, 0.03); } catch (e) {} }
    if (st && st.els && st.els.snd) { st.els.snd.textContent = on ? '🔊' : '🔇'; st.els.snd.dataset.on = on ? '1' : '0'; }
  }
  function audClack(lvl, tunnel) {
    if (!AUD.ctx || !AUD.nodes) return;
    try {
      var ctx = AUD.ctx, t = ctx.currentTime;
      var s = ctx.createBufferSource(); s.buffer = AUD.nodes.buf;
      var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = tunnel ? 1500 : 1100; f.Q.value = 1.1;
      var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(lvl, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      s.connect(f); f.connect(g); g.connect(AUD.g);
      s.start(t, Math.random() * 1.5, 0.12);
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(74, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.08);
      var og = ctx.createGain(); og.gain.setValueAtTime(lvl * 0.9, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(og); og.connect(AUD.g); o.start(t); o.stop(t + 0.12);
    } catch (e) {}
  }
  function audChime(open) {
    if (!AUD.ctx || !AUD.g) return;
    try {
      var ctx = AUD.ctx, t = ctx.currentTime, seq = open ? [659, 523] : [523, 659];
      for (var i = 0; i < 2; i++) {
        var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = seq[i];
        var g = ctx.createGain(), t0 = t + i * 0.16;
        g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.09, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
        o.connect(g); g.connect(AUD.g); o.start(t0); o.stop(t0 + 0.16);
      }
    } catch (e) {}
  }
  function audTick(st, dt, tunnel) {
    if (!AUD.ctx || !AUD.nodes) return;
    var t = AUD.ctx.currentTime, nd = AUD.nodes, v = st.v || 0, spd = Math.min(1, v / 20);
    var f0 = 26 + v * 26;
    try {
      nd.osc.frequency.setTargetAtTime(f0, t, 0.06);
      nd.osc2.frequency.setTargetAtTime(f0 * 2.02, t, 0.06);
      nd.tf.frequency.setTargetAtTime(240 + v * 85 + (st.control === 'power' ? 380 : 0), t, 0.08);
      var tw = st.control === 'power' ? (0.050 + 0.075 * (1 - 0.55 * Math.min(1, v / 22))) : (st.control === 'brake' ? 0.020 : 0.010);
      if (st.doorOpen) tw = 0.005;
      nd.tg.gain.setTargetAtTime(tw, t, 0.08);
      nd.ng.gain.setTargetAtTime(Math.pow(spd, 1.5) * (tunnel ? 0.085 : 0.042) + 0.005 * spd, t, 0.15);
      nd.nf.frequency.setTargetAtTime(300 + v * 22, t, 0.2);
      var bwg = (st.control === 'brake' || st.control === 'emerg') && v > 0.6 ? Math.min(0.075, 0.02 + v * 0.004) : 0;
      nd.bg.gain.setTargetAtTime(bwg, t, 0.12);
    } catch (e) {}
    if (v > 0.5) {
      st._clackD = (st._clackD || 0) + v * dt;
      if (st._clackD >= 12.5) { st._clackD -= 12.5; audClack(Math.min(1, v / 13) * (tunnel ? 0.11 : 0.065), tunnel); }
    }
  }

  /* ---- 世界系几何辅助（G_SP/G_OX/G_OZ/G_DIR：当前样条、网格原点、行进方向） ---- */
  var G_SP = null, G_OX = 0, G_OZ = 0, G_DIR = 1;
  function PW(s, dx, y) {
    spRaw(G_SP, s, _sr);
    var d = G_DIR, tx = _sr[2], ty = _sr[3];
    return [_sr[0] + d * ty * dx - G_OX, y, -_sr[1] + d * tx * dx - G_OZ];
  }
  function NW(s, lx, ly) { spRaw(G_SP, s, _sr); var d = G_DIR; return [d * _sr[3] * lx, ly, d * _sr[2] * lx]; }
  function FWn(s) { spRaw(G_SP, s, _sr); var d = G_DIR; return [d * _sr[2], 0, -d * _sr[3]]; }
  function qX(s0, s1, dx, y0, y1, nx, col, al) { qN(PW(s0, dx, y0), PW(s1, dx, y0), PW(s1, dx, y1), PW(s0, dx, y1), NW((s0 + s1) * 0.5, nx, 0), col, al); }
  function stripX(s0, s1, x0, x1, y, col, al) { qN(PW(s0, x0, y), PW(s1, x0, y), PW(s1, x1, y), PW(s0, x1, y), [0, 1, 0], col, al); }
  /** 沿轨道方向的长方盒：sC 中心绝对弧长，half 半长，dx0/dx1 横向，mask 同 boxAt（b=前进端 k=后退端） */
  function boxS(sC, half, dx0, dx1, y0, y1, col, mask, al) {
    mask = mask || 'lrtbk';
    var d = G_DIR, sf = sC + d * half, sb = sC - d * half;
    if (mask.indexOf('l') >= 0) qN(PW(sb, dx0, y0), PW(sf, dx0, y0), PW(sf, dx0, y1), PW(sb, dx0, y1), NW(sC, -1, 0), col, al);
    if (mask.indexOf('r') >= 0) qN(PW(sf, dx1, y0), PW(sb, dx1, y0), PW(sb, dx1, y1), PW(sf, dx1, y1), NW(sC, 1, 0), col, al);
    if (mask.indexOf('t') >= 0) qN(PW(sb, dx0, y1), PW(sb, dx1, y1), PW(sf, dx1, y1), PW(sf, dx0, y1), [0, 1, 0], col, al);
    if (mask.indexOf('d') >= 0) qN(PW(sb, dx0, y0), PW(sf, dx0, y0), PW(sf, dx1, y0), PW(sb, dx1, y0), [0, -1, 0], col, al);
    if (mask.indexOf('b') >= 0) { var fw = FWn(sC); qN(PW(sf, dx0, y0), PW(sf, dx1, y0), PW(sf, dx1, y1), PW(sf, dx0, y1), fw, col, al); }
    if (mask.indexOf('k') >= 0) { var fw2 = FWn(sC); qN(PW(sb, dx0, y0), PW(sb, dx1, y0), PW(sb, dx1, y1), PW(sb, dx0, y1), [-fw2[0], 0, -fw2[2]], col, al); }
  }
  /** 3D 块面乘客（站台 / 走动共用），坐标均为世界系（经 PW → 当前原点局部系） */
  function paxFig(sC, x0, y0, h, coat, pants, skin, hair, bag, swing) {
    var d = G_DIR, sA = sC + d * (swing || 0), sB = sC - d * (swing || 0);
    boxS(sA + 0.07, 0.07, x0 - 0.13, x0 - 0.015, y0, y0 + 0.86 * h, pants, 'lrkb');
    boxS(sB - 0.07, 0.07, x0 + 0.015, x0 + 0.13, y0, y0 + 0.86 * h, pants, 'lrkb');
    boxS(sA + 0.07, 0.085, x0 - 0.14, x0 - 0.01, y0, y0 + 0.07, [0.07, 0.07, 0.08], 'lrtbk');
    boxS(sB - 0.07, 0.085, x0 + 0.01, x0 + 0.14, y0, y0 + 0.07, [0.07, 0.07, 0.08], 'lrtbk');
    boxS(sC, 0.11, x0 - 0.19, x0 + 0.19, y0 + 0.84 * h, y0 + 1.42 * h, coat, 'lrtbk');
    boxS(sC, 0.07, x0 - 0.255, x0 - 0.185, y0 + 0.90 * h, y0 + 1.40 * h, coat, 'lrkb');
    boxS(sC, 0.07, x0 + 0.185, x0 + 0.255, y0 + 0.90 * h, y0 + 1.40 * h, coat, 'lrkb');
    boxS(sC, 0.085, x0 - 0.085, x0 + 0.085, y0 + 1.45 * h, y0 + 1.63 * h, skin, 'lrtbk');
    boxS(sC, 0.095, x0 - 0.095, x0 + 0.095, y0 + 1.60 * h, y0 + 1.68 * h, hair, 'lrtbk');
    if (bag) boxS(sC, 0.10, x0 + 0.19, x0 + 0.26, y0 + 0.95 * h, y0 + 1.35 * h, [0.25, 0.27, 0.32], 'lrtbk');
  }

  /** 构建 40 m 世界几何分块（静态缓存，仅随行进新进入视野时生成） */
  function buildChunk(cx, ci) {
    var st = cx.st, sp = cx.sp, T = cx.T, tKind = cx.tKind, overhead = cx.overhead, lcRgb = cx.lcRgb, dir = cx.dir, stopM = cx.stopM, nSt = cx.nSt;
    var gl = st.G.gl;
    var a0 = ci * CHUNK, a1 = a0 + CHUNK;
    spRaw(sp, a0 + CHUNK * 0.5, _sr);
    var ox = _sr[0], oz = -_sr[1];
    G_SP = sp; G_OX = ox; G_OZ = oz; G_DIR = dir;
    vp = 0; batches = []; curB = null; mat(0, 8); batch(null, 0);
    var lights = [];
    function addL(s, dx, y, col, size, inten) { var p = PW(s, dx, y); lights.push({ x: p[0], y: p[1], z: p[2], r: col[0], g: col[1], b: col[2], s: size, a: inten }); }
    function staAtM(s) {
      var lo = 0, hi = nSt - 1;
      while (lo <= hi) { var m = (lo + hi) >> 1, v = stopM[m]; if (Math.abs(s - v) <= PL) return m; if (s < v) hi = m - 1; else lo = m + 1; }
      return -1;
    }
    function elevM(s) { return elevAtArc(st, clamp(s / 1000, 0, st.gL.total)); }
    function zoneM(s) { return staAtM(s) >= 0 ? 'st' : (elevM(s) ? 'elev' : tKind); }
    function tintM(s) { var ph = s / 8; ph -= Math.floor(ph); var b = 0.72 + 0.28 * Math.pow(Math.cos((ph - 0.5) * Math.PI), 2); return [b, b, b]; }
    var cells = [], s0, s1, i, j, k;
    for (s0 = a0; s0 < a1 - 1e-6; s0 += STEP_M) {
      s1 = Math.min(a1, s0 + STEP_M);
      var mid = (s0 + s1) / 2, kSt = staAtM(mid);
      cells.push({ s0: s0, s1: s1, kind: kSt >= 0 ? 'st' : (elevM(mid) ? 'elev' : tKind), st: kSt, tint: tintM(mid) });
    }

    /* ---------- 道床贴图 ---------- */
    batch(T.track.tex, 0); mat(0.16, 18);
    for (i = 0; i < cells.length; i++) {
      var c = cells[i], ta = c.s0, tb = c.s1;
      var tk = c.kind === 'elev' ? [1.04, 1.04, 1.05] : (c.kind === 'st' ? [1.06, 1.06, 1.06] : c.tint);
      qN(PW(ta, -1.75, 0.004), PW(tb, -1.75, 0.004), PW(tb, 1.75, 0.004), PW(ta, 1.75, 0.004), [0, 1, 0], tk, 1, [0, ta / 2.4, 0, tb / 2.4, 1, tb / 2.4, 1, ta / 2.4]);
    }
    mat(0, 8);

    /* ---------- 隧道壁贴图 ---------- */
    if (tKind === 'circle') {
      batch(T.tun.tex, 0); mat(0.05, 12);
      var NTH = 12, TH0 = -28 * Math.PI / 180, TH1 = 208 * Math.PI / 180;
      for (i = 0; i < cells.length; i++) {
        var cc = cells[i]; if (cc.kind !== 'circle') continue;
        for (j = 0; j < NTH; j++) {
          var t0 = TH0 + (TH1 - TH0) * j / NTH, t1 = TH0 + (TH1 - TH0) * (j + 1) / NTH, tm = (t0 + t1) / 2;
          var cx0 = Math.cos(t0) * TUN_R, cy0 = TUN_YC + Math.sin(t0) * TUN_R, cx1 = Math.cos(t1) * TUN_R, cy1 = TUN_YC + Math.sin(t1) * TUN_R;
          var uu0 = TUN_R * (t0 - TH0) / 2.0, uu1 = TUN_R * (t1 - TH0) / 2.0;
          qN(PW(cc.s0, cx0, cy0), PW(cc.s1, cx0, cy0), PW(cc.s1, cx1, cy1), PW(cc.s0, cx1, cy1), NW((cc.s0 + cc.s1) * 0.5, -Math.cos(tm), -Math.sin(tm)), cc.tint, 1,
            [uu0, cc.s0 / 2.4, uu0, cc.s1 / 2.4, uu1, cc.s1 / 2.4, uu1, cc.s0 / 2.4]);
        }
      }
      mat(0, 8);
    } else {
      batch(T.wallT.tex, 0); mat(0.05, 12);
      for (i = 0; i < cells.length; i++) {
        var cb0 = cells[i]; if (cb0.kind !== 'box') continue;
        var wA = cb0.s0, wB = cb0.s1, tvv = cb0.tint, vTop = 0, vBot = BOX_H / 2.4;
        qN(PW(wA, BOX_HX, 0), PW(wB, BOX_HX, 0), PW(wB, BOX_HX, BOX_H), PW(wA, BOX_HX, BOX_H), NW((wA + wB) * 0.5, -1, 0), tvv, 1,
          [-wA / 2.4, vBot, -wB / 2.4, vBot, -wB / 2.4, vTop, -wA / 2.4, vTop]);
        qN(PW(wA, -BOX_HX, 0), PW(wB, -BOX_HX, 0), PW(wB, -BOX_HX, BOX_H), PW(wA, -BOX_HX, BOX_H), NW((wA + wB) * 0.5, 1, 0), tvv, 1,
          [wA / 2.4, vBot, wB / 2.4, vBot, wB / 2.4, vTop, wA / 2.4, vTop]);
      }
      mat(0, 8);
    }

    /* ---------- 实心几何：道床、钢轨、隧道、高架 ---------- */
    batch(null, 0);
    for (i = 0; i < cells.length; i++) {
      var cs = cells[i], da = cs.s0, db = cs.s1, kd = cs.kind, tv2 = cs.tint;
      stripX(da, db, -2.35, -1.75, 0.0, kd === 'elev' ? C.concreteL : C.concreteD);
      stripX(da, db, 1.75, 2.35, 0.0, kd === 'elev' ? C.concreteL : C.concreteD);
      qX(da, db, -2.35, -0.22, 0, 1, C.concreteD, 1);
      qX(da, db, 2.35, -0.22, 0, -1, C.concreteD, 1);
      // 钢轨（高光轨顶）
      mat(0.85, 48);
      for (var rgs = -1; rgs <= 1; rgs += 2) {
        var xc = rgs * 0.7175;
        qN(PW(da, xc - 0.036, 0.128), PW(db, xc - 0.036, 0.128), PW(db, xc + 0.036, 0.128), PW(da, xc + 0.036, 0.128), [0, 1, 0], C.railTop);
      }
      mat(0.30, 22);
      for (rgs = -1; rgs <= 1; rgs += 2) {
        xc = rgs * 0.7175;
        var rside = (kd === 'circle' || kd === 'box') ? [C.railSide[0] * 0.8, C.railSide[1] * 0.8, C.railSide[2] * 0.8] : C.railSide;
        qX(da, db, xc - 0.036, 0.0, 0.128, -1, rside, 1);
        qX(da, db, xc + 0.036, 0.0, 0.128, 1, rside, 1);
      }
      mat(0, 8);
      if (!overhead) { mat(0.55, 30); stripX(da, db, 1.30, 1.44, 0.44, [0.46, 0.42, 0.34]); mat(0, 8); qX(da, db, 1.30, 0.30, 0.44, -1, [0.30, 0.28, 0.25], 1); }
      if (overhead) {
        var wy = kd === 'circle' ? 3.90 : (kd === 'box' ? 4.85 : 4.72);
        stripX(da, db, -0.03, 0.03, wy, [0.10, 0.10, 0.12]);
        if (kd === 'box') stripX(da, db, -0.06, 0.06, wy + 0.22, [0.52, 0.55, 0.58]);
      }
      if (kd === 'circle') {
        stripX(da, db, -2.64, -1.55, 0.24, [0.58 * tv2[0], 0.60 * tv2[1], 0.62 * tv2[2]]);
        qX(da, db, -1.55, 0, 0.24, 1, [0.48, 0.50, 0.52], 1);
        stripX(da, db, -1.96, -1.74, 0.246, [C.yellow[0] * tv2[0], C.yellow[1] * tv2[1], C.yellow[2] * tv2[2]]);
        stripX(da, db, -1.70, -1.62, 1.14, C.yellow);
        qX(da, db, -1.62, 1.12, 1.16, 1, C.yellow, 1);
        stripX(da, db, 1.95, 2.62, 0.18, [0.50 * tv2[0], 0.52 * tv2[1], 0.54 * tv2[2]]);
        qX(da, db, 1.95, 0, 0.18, -1, [0.42, 0.44, 0.46], 1);
        qX(da, db, -2.42, 1.30, 1.48, 1, [0.30, 0.31, 0.34], 1);
        stripX(da, db, -2.60, -2.42, 1.48, [0.38, 0.39, 0.42]);
        qX(da, db, -2.42, 1.70, 1.84, 1, [0.30, 0.31, 0.34], 1);
        stripX(da, db, -2.60, -2.42, 1.84, [0.38, 0.39, 0.42]);
        stripX(da, db, 2.28, 2.36, 2.55, [0.42, 0.38, 0.34]);
      } else if (kd === 'box') {
        qN(PW(da, -BOX_HX, BOX_H), PW(db, -BOX_HX, BOX_H), PW(db, BOX_HX, BOX_H), PW(da, BOX_HX, BOX_H), [0, -1, 0], [0.38, 0.40, 0.43]);
        qX(da, db, -BOX_HX + 0.02, 0, 0.42, 1, [0.42, 0.44, 0.47], 1);
        qX(da, db, BOX_HX - 0.02, 0, 0.42, -1, [0.42, 0.44, 0.47], 1);
        qX(da, db, -BOX_HX + 0.03, 1.20, 1.36, 1, [0.82 * tv2[0], 0.84 * tv2[1], 0.86 * tv2[2]], 1);
        qX(da, db, BOX_HX - 0.03, 1.20, 1.36, -1, [0.82 * tv2[0], 0.84 * tv2[1], 0.86 * tv2[2]], 1);
        stripX(da, db, -4.35, -2.90, 0.22, [0.58 * tv2[0], 0.60 * tv2[1], 0.62 * tv2[2]]);
        qX(da, db, -2.90, 0, 0.22, 1, [0.48, 0.50, 0.52], 1);
        stripX(da, db, -3.30, -3.08, 0.226, [C.yellow[0] * tv2[0], C.yellow[1] * tv2[1], C.yellow[2] * tv2[2]]);
        stripX(da, db, -3.06, -2.98, 1.14, C.yellow);
        qX(da, db, -2.98, 1.12, 1.16, 1, C.yellow, 1);
        stripX(da, db, 3.0, 4.35, 0.12, [0.50 * tv2[0], 0.52 * tv2[1], 0.54 * tv2[2]]);
        qX(da, db, 3.0, 0, 0.12, -1, [0.42, 0.44, 0.46], 1);
        qX(da, db, 4.28, 1.30, 1.52, -1, [0.30, 0.31, 0.34], 1);
        stripX(da, db, 4.28, 4.50, 1.52, [0.38, 0.39, 0.42]);
      } else if (kd === 'elev') {
        stripX(da, db, -4.9, -2.35, -0.02, C.concreteL);
        stripX(da, db, 2.35, 4.9, -0.02, C.concreteL);
        qX(da, db, -4.9, -0.95, -0.02, -1, [0.55, 0.57, 0.60], 1);
        qX(da, db, 4.9, -0.95, -0.02, 1, [0.55, 0.57, 0.60], 1);
        qX(da, db, -4.9, -0.02, 0.95, -1, [0.70, 0.72, 0.75], 1);
        qX(da, db, -4.82, -0.02, 0.95, 1, [0.66, 0.68, 0.71], 1);
        stripX(da, db, -4.92, -4.80, 1.00, [0.74, 0.76, 0.79]);
        qX(da, db, 4.9, -0.02, 0.95, 1, [0.70, 0.72, 0.75], 1);
        qX(da, db, 4.82, -0.02, 0.95, -1, [0.66, 0.68, 0.71], 1);
        stripX(da, db, 4.80, 4.92, 1.00, [0.74, 0.76, 0.79]);
        mat(0.3, 24);
        boxS(da + 2.5, 0.05, -5.02, -4.92, 0.95, 2.75, [0.42, 0.45, 0.49], 'lrk');
        boxS(da + 2.5, 0.05, 4.92, 5.02, 0.95, 2.75, [0.42, 0.45, 0.49], 'lrk');
        mat(0, 8);
      }
    }

    /* ---------- 隧道附属（明挖柱梁/灯槽/消防箱、盾构壁灯、应急灯、信号机） ---------- */
    if (tKind === 'box') {
      for (var sG = Math.ceil(a0 / 9) * 9; sG < a1; sG += 9) {
        if (zoneM(sG) !== 'box') continue;
        boxS(sG, 0.26, -BOX_HX, BOX_HX, 5.02, BOX_H, [0.47, 0.49, 0.52], 'bdk');
        boxS(sG, 0.27, -BOX_HX, -3.60, 0, 5.02, [0.66, 0.68, 0.71], 'lrkb');
        boxS(sG, 0.27, 3.60, BOX_HX, 0, 5.02, [0.66, 0.68, 0.71], 'lrkb');
        boxS(sG, 0.31, -BOX_HX, -3.56, 0, 0.55, [0.28, 0.30, 0.33], 'lrkb');
        boxS(sG, 0.31, 3.56, BOX_HX, 0, 0.55, [0.28, 0.30, 0.33], 'lrkb');
      }
      for (var sL = Math.ceil(a0 / 6) * 6; sL < a1; sL += 6) {
        if (zoneM(sL) !== 'box') continue;
        for (var lri = 0; lri < 2; lri++) {
          var lxo = lri ? 2.3 : -2.3;
          qN(PW(sL - 1.4, lxo - 0.12, 5.0), PW(sL - 1.4, lxo + 0.12, 5.0), PW(sL + 1.4, lxo + 0.12, 5.0), PW(sL + 1.4, lxo - 0.12, 5.0), [0, 0, 0], C.lamp);
          addL(sL, lxo, 4.92, [1.0, 0.93, 0.80], 0.85, 0.40);
        }
      }
      for (var sH = 23 + Math.ceil((a0 - 23) / 60) * 60; sH < a1; sH += 60) {
        if (zoneM(sH) !== 'box') continue;
        boxS(sH, 0.42, 4.34, BOX_HX - 0.02, 0.92, 1.82, [0.62, 0.12, 0.10], 'lk');
      }
    }
    if (tKind === 'circle') {
      var xw = Math.cos(52 * Math.PI / 180) * TUN_R, yw = TUN_YC + Math.sin(52 * Math.PI / 180) * TUN_R;
      for (var sE = 6 + Math.ceil((a0 - 6) / 12) * 12; sE < a1; sE += 12) {
        if (zoneM(sE) !== 'circle') continue;
        qN(PW(sE - 0.32, -xw + 0.06, yw - 0.09), PW(sE + 0.32, -xw + 0.06, yw - 0.09), PW(sE + 0.32, -xw + 0.06, yw + 0.09), PW(sE - 0.32, -xw + 0.06, yw + 0.09), [0, 0, 0], C.lamp);
        qN(PW(sE + 0.32, xw - 0.06, yw - 0.09), PW(sE - 0.32, xw - 0.06, yw - 0.09), PW(sE - 0.32, xw - 0.06, yw + 0.09), PW(sE + 0.32, xw - 0.06, yw + 0.09), [0, 0, 0], C.lamp);
        addL(sE, -xw + 0.14, yw, [1.0, 0.93, 0.78], 0.95, 0.55);
        addL(sE + 3, xw - 0.14, yw, [1.0, 0.93, 0.78], 0.95, 0.55);
      }
    }
    if (tKind === 'circle' || tKind === 'box') {
      for (var sG2 = 18 + Math.ceil((a0 - 18) / 48) * 48; sG2 < a1; sG2 += 48) {
        if (zoneM(sG2) !== tKind) continue;
        var xq = tKind === 'circle' ? -2.80 : -BOX_HX + 0.05;
        qN(PW(sG2 - 0.22, xq, 1.42), PW(sG2 + 0.22, xq, 1.42), PW(sG2 + 0.22, xq, 1.62), PW(sG2 - 0.22, xq, 1.62), [0, 0, 0], C.exitG);
        addL(sG2, xq + 0.12, 1.52, [0.25, 0.95, 0.55], 0.5, 0.5);
      }
      for (var sS = 65 + Math.ceil((a0 - 65) / 210) * 210; sS < a1; sS += 210) {
        if (zoneM(sS) !== tKind) continue;
        var sx = tKind === 'circle' ? 2.12 : 3.25, isG = (Math.floor(sS / 210) % 2 === 0);
        boxS(sS, 0.10, sx, sx + 0.32, 1.62, 2.30, C.darker, 'lrtbd');
        var sgn = FWn(sS);
        qN(PW(sS + 0.10, sx + 0.09, 2.02), PW(sS + 0.10, sx + 0.23, 2.02), PW(sS + 0.10, sx + 0.23, 2.16), PW(sS + 0.10, sx + 0.09, 2.16), [0, 0, 0], isG ? C.green : [0.15, 0.15, 0.16]);
        qN(PW(sS + 0.10, sx + 0.09, 1.74), PW(sS + 0.10, sx + 0.23, 1.74), PW(sS + 0.10, sx + 0.23, 1.88), PW(sS + 0.10, sx + 0.09, 1.88), [0, 0, 0], isG ? [0.15, 0.15, 0.16] : C.red);
        addL(sS, sx + 0.16, isG ? 2.09 : 1.81, isG ? [0.25, 0.95, 0.45] : [1.0, 0.25, 0.18], 0.55, 0.62);
        void sgn;
      }
    }

    /* ---------- 高架：桥墩、地面、接触网立柱 ---------- */
    for (var sP = 15 + Math.ceil((a0 - 15) / 30) * 30; sP < a1; sP += 30) {
      if (zoneM(sP) !== 'elev') continue;
      boxS(sP, 0.75, -0.9, 0.9, -10.5, -1.75, [0.58, 0.60, 0.62], 'lrkb');
      boxS(sP, 0.62, -2.6, 2.6, -1.75, -0.95, [0.56, 0.58, 0.61], 'lrtbk');
      qN(PW(sP - 16, -160, -10.5), PW(sP - 16, 160, -10.5), PW(sP + 16, 160, -10.5), PW(sP + 16, -160, -10.5), [0, 1, 0], [0.30, 0.35, 0.30]);
      if (overhead) {
        bar3(PW(sP, -4.55, 0.95), PW(sP, -4.55, 5.6), 0.075, [0.40, 0.43, 0.47]);
        bar3(PW(sP, -4.55, 5.35), PW(sP, 0.25, 5.05), 0.04, [0.40, 0.43, 0.47]);
        bar3(PW(sP, 0.25, 5.05), PW(sP, 0, 4.74), 0.025, [0.30, 0.30, 0.32]);
      }
    }

    /* ---------- 车站（分块内部分） ---------- */
    function buildStation(stK) {
      var sK = stopM[stK];
      var dA = Math.max(sK - PL, a0), dB = Math.min(sK + PL, a1);
      if (dB - dA < 1) return;
      var elev = elevM(sK);
      var opt = stationSignOpts({ cityId: st.cityId, line: st.line, dir: dir }, stK);
      var btex = ensureTex(gl, 'b' + stK, 640, 320, (function (oo) { return function (c, w, h) { drawBoard(c, w, h, st.cityId, oo); }; })(opt));
      var stex = ensureTex(gl, 's' + stK, 1024, 96, (function (oo) { return function (c, w, h) { drawStrip(c, w, h, st.cityId, oo); }; })(opt));
      var ceilY = elev ? 5.02 : 5.30, seg = 3.0, dd, de3, dp, dpil, dl;
      // 站台地面
      batch(T.floor.tex, 0); mat(0.26, 24);
      for (dd = dA; dd < dB - 0.01; dd += seg) {
        de3 = Math.min(dB, dd + seg);
        qN(PW(dd, PLXD, PLAT_Y), PW(de3, PLXD, PLAT_Y), PW(de3, WALL_X, PLAT_Y), PW(dd, WALL_X, PLAT_Y), [0, 1, 0], elev ? [1, 1, 1] : [0.97, 0.97, 0.98], 1,
          [0, dd / 2.4, 0, de3 / 2.4, (WALL_X - PLXD) / 2.4, de3 / 2.4, (WALL_X - PLXD) / 2.4, dd / 2.4]);
      }
      mat(0, 8); batch(null, 0);
      // 站台边缘 / 警示带 / 盲道 / 屏蔽门横档
      for (dd = dA; dd < dB - 0.01; dd += seg) {
        de3 = Math.min(dB, dd + seg);
        qX(dd, de3, PLXD, 0, PLAT_Y, -1, C.platFace, 1);
        stripX(dd, de3, 2.36, 2.74, PLAT_Y + 0.008, C.yellow);
        stripX(dd, de3, 4.05, 4.45, PLAT_Y + 0.008, [0.84, 0.68, 0.24]);
        qX(dd, de3, 2.36, 2.75, 3.15, -1, [0.24, 0.27, 0.32], 1);
        qN(PW(dd, 2.36, 2.75), PW(de3, 2.36, 2.75), PW(de3, 2.60, 2.75), PW(dd, 2.60, 2.75), [0, -1, 0], [0.20, 0.22, 0.26]);
        qN(PW(dd, 2.36, 3.15), PW(de3, 2.36, 3.15), PW(de3, 2.60, 3.15), PW(dd, 2.60, 3.15), [0, 1, 0], [0.30, 0.33, 0.38]);
        qX(dd, de3, 2.41, PLAT_Y + 0.02, PLAT_Y + 0.10, -1, [0.30, 0.33, 0.38], 1);
        qX(dd, de3, 2.41, 2.66, 2.75, -1, [0.30, 0.33, 0.38], 1);
      }
      // 屏蔽门立柱
      mat(0.35, 22);
      for (dp = Math.ceil((dA - sK) / 2.25) * 2.25 + sK; dp <= dB + 0.01; dp += 2.25) {
        boxS(dp, 0.035, 2.37, 2.46, PLAT_Y, 2.75, [0.26, 0.29, 0.34], 'lrkb');
      }
      // 站台立柱
      var pilX = elev ? 8.9 : 6.6;
      for (dpil = Math.ceil((dA - sK) / 9) * 9 + sK; dpil <= dB + 0.01; dpil += 9) {
        if (elev) {
          boxS(dpil, 0.24, pilX - 0.24, pilX + 0.24, PLAT_Y, ceilY, [0.82, 0.84, 0.86], 'lrkb');
        } else {
          boxS(dpil, 0.28, pilX - 0.28, pilX + 0.28, PLAT_Y, ceilY, [0.84, 0.85, 0.87], 'lrkb');
          boxS(dpil, 0.30, pilX - 0.30, pilX + 0.30, ceilY - 0.62, ceilY - 0.30, lcRgb, 'lrkb');
          boxS(dpil, 0.31, pilX - 0.31, pilX + 0.31, PLAT_Y, PLAT_Y + 0.22, [0.34, 0.36, 0.39], 'lrkb');
        }
      }
      mat(0, 8);
      // 吊顶 / 雨棚 / 灯带
      for (dd = dA; dd < dB - 0.01; dd += seg) {
        de3 = Math.min(dB, dd + seg);
        if (!elev) {
          qN(PW(dd, -4.3, ceilY), PW(de3, -4.3, ceilY), PW(de3, WALL_X, ceilY), PW(dd, WALL_X, ceilY), [0, -1, 0], C.ceil);
        } else {
          qN(PW(dd, 1.9, 5.04), PW(de3, 1.9, 5.04), PW(de3, 10.0, 5.04), PW(dd, 10.0, 5.04), [0, -1, 0], [0.72, 0.74, 0.77]);
          qN(PW(dd, 1.9, 5.22), PW(de3, 1.9, 5.22), PW(de3, 10.0, 5.22), PW(dd, 10.0, 5.22), [0, 1, 0], [0.84, 0.86, 0.88]);
          qX(dd, de3, 1.9, 5.04, 5.22, -1, [0.78, 0.80, 0.83], 1);
          qX(dd, de3, 10.0, 5.04, 5.22, 1, [0.78, 0.80, 0.83], 1);
        }
      }
      var lampRows = elev ? [[3.2, 5.2], [6.6, 8.6]] : [[3.0, 5.0], [6.6, 8.6], [-2.4, -1.0]];
      for (dl = Math.ceil((dA - sK) / 6) * 6 + sK; dl < dB - 1; dl += 6) {
        if (dl - 1.5 < sK - PL || dl + 1.5 > sK + PL) continue;
        for (var li = 0; li < lampRows.length; li++) {
          var lx0 = lampRows[li][0], lx1 = lampRows[li][1];
          qN(PW(dl + 1.5, lx0, ceilY - 0.03), PW(dl + 1.5, lx1, ceilY - 0.03), PW(dl - 1.5, lx1, ceilY - 0.03), PW(dl - 1.5, lx0, ceilY - 0.03), [0, 0, 0], C.lampCool);
          addL(dl, (lx0 + lx1) / 2, ceilY - 0.14, [0.95, 0.97, 1.0], 0.8, elev ? 0.22 : 0.30);
        }
      }
      // 墙面
      if (!elev) {
        batch(T.wallS.tex, 0); mat(0.2, 20);
        for (dd = dA; dd < dB - 0.01; dd += seg) {
          de3 = Math.min(dB, dd + seg);
          qN(PW(dd, -4.3, 0), PW(de3, -4.3, 0), PW(de3, -4.3, ceilY), PW(dd, -4.3, ceilY), NW((dd + de3) * 0.5, 1, 0), [1, 1, 1], 1,
            [dd / 2.4, ceilY / 2.4, de3 / 2.4, ceilY / 2.4, de3 / 2.4, 0, dd / 2.4, 0]);
          qN(PW(dd, WALL_X, PLAT_Y), PW(de3, WALL_X, PLAT_Y), PW(de3, WALL_X, ceilY), PW(dd, WALL_X, ceilY), NW((dd + de3) * 0.5, -1, 0), [1, 1, 1], 1,
            [-dd / 2.4, (ceilY - PLAT_Y) / 2.4, -de3 / 2.4, (ceilY - PLAT_Y) / 2.4, -de3 / 2.4, 0, -dd / 2.4, 0]);
        }
        batch(null, 0); mat(0, 8);
        for (dd = dA; dd < dB - 0.01; dd += seg) {
          de3 = Math.min(dB, dd + seg);
          qX(dd, de3, -4.28, 0, 0.36, 1, [0.34, 0.36, 0.40], 1);
          qX(dd, de3, -4.27, 2.50, 2.86, 1, lcRgb, 1);
          qX(dd, de3, WALL_X - 0.02, PLAT_Y, PLAT_Y + 0.30, -1, [0.34, 0.36, 0.40], 1);
          qX(dd, de3, WALL_X - 0.03, 2.46, 2.82, -1, lcRgb, 1);
        }
      } else {
        for (dd = dA; dd < dB - 0.01; dd += seg) {
          de3 = Math.min(dB, dd + seg);
          qX(dd, de3, WALL_X - 0.05, PLAT_Y, PLAT_Y + 0.55, -1, [0.74, 0.76, 0.79], 1);
          stripX(dd, de3, WALL_X - 0.16, WALL_X + 0.02, PLAT_Y + 0.60, [0.78, 0.80, 0.83]);
        }
      }
      // 左侧大站牌 / 广告灯箱
      if (!elev) {
        if (sK >= a0 && sK < a1) {
          var bd0 = Math.max(sK - 2.4, sK - PL + 1), bd1 = Math.min(sK + 2.4, sK + PL - 1);
          if (bd1 - bd0 > 2) {
            qX(bd0 - 0.10, bd1 + 0.10, -4.25, 1.25, 3.65, 1, [0.14, 0.16, 0.19], 1);
            batch(btex.tex, 0);
            qN(PW(bd0, -4.22, 1.35), PW(bd1, -4.22, 1.35), PW(bd1, -4.22, 3.55), PW(bd0, -4.22, 3.55), NW(sK, 1, 0), [1.12, 1.12, 1.12], 1, [0, 1, 1, 1, 1, 0, 0, 0]);
            batch(null, 0);
            addL(sK, -4.05, 2.45, [0.95, 0.95, 1.0], 1.3, 0.15);
          }
        }
        var adOffs = [-44, -30, 30, 44];
        for (var ai = 0; ai < adOffs.length; ai++) {
          var ac = sK + adOffs[ai]; if (ac < a0 || ac >= a1) continue;
          var aA = ac - 1.6, aB = ac + 1.6;
          if (aA < sK - PL + 0.5 || aB > sK + PL - 0.5) continue;
          qX(aA - 0.08, aB + 0.08, -4.25, 1.42, 3.18, 1, [0.14, 0.16, 0.19], 1);
          batch(T.ad[(stK + ai) % 4].tex, 0);
          qN(PW(aA, -4.22, 1.50), PW(aB, -4.22, 1.50), PW(aB, -4.22, 3.10), PW(aA, -4.22, 3.10), NW(ac, 1, 0), [1.2, 1.2, 1.2], 1, [0, 1, 1, 1, 1, 0, 0, 0]);
          batch(null, 0);
          addL(ac, -4.08, 2.30, [1.0, 0.92, 0.78], 1.15, 0.15);
        }
        var adB = [-40, -26, 26, 40];
        for (ai = 0; ai < adB.length; ai++) {
          var bc = sK + adB[ai]; if (bc < a0 || bc >= a1) continue;
          var cA = bc - 1.6, cB = bc + 1.6;
          if (cA < sK - PL + 0.5 || cB > sK + PL - 0.5) continue;
          qX(cA - 0.08, cB + 0.08, WALL_X - 0.04, 1.42, 3.18, -1, [0.14, 0.16, 0.19], 1);
          batch(T.ad[(stK + ai + 2) % 4].tex, 0);
          qN(PW(cA, WALL_X - 0.08, 1.50), PW(cB, WALL_X - 0.08, 1.50), PW(cB, WALL_X - 0.08, 3.10), PW(cA, WALL_X - 0.08, 3.10), NW(bc, -1, 0), [1.2, 1.2, 1.2], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
          batch(null, 0);
          addL(bc, WALL_X - 0.2, 2.30, [1.0, 0.92, 0.78], 1.15, 0.15);
        }
      } else {
        var adE = [-36, -12, 12, 36];
        for (var aei = 0; aei < 4; aei++) {
          var ec = sK + adE[aei]; if (ec < a0 || ec >= a1) continue;
          var eA = ec - 1.2, eB = ec + 1.2;
          if (eA < sK - PL + 1 || eB > sK + PL - 1) continue;
          batch(T.ad[(stK + aei) % 4].tex, 0);
          qN(PW(eA, 8.4, 1.45), PW(eB, 8.4, 1.45), PW(eB, 8.4, 2.65), PW(eA, 8.4, 2.65), NW(ec, -1, 0), [1.2, 1.2, 1.2], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
          batch(null, 0);
          boxS(ec, 0.95, 8.42, 8.52, 1.05, 2.95, [0.30, 0.33, 0.37], 'lrtbk');
        }
      }
      // 站名条带
      batch(stex.tex, 0);
      for (var sA0 = sK - 50; sA0 < sK + 58; sA0 += 10) {
        var csB = sA0 + 4; if (csB < a0 || csB >= a1) continue;
        var sA = Math.max(sA0, sK - PL + 0.5), sB = Math.min(sA0 + 8, sK + PL - 0.5);
        if (sB - sA < 2) continue;
        qN(PW(sA, 2.44, 3.20), PW(sB, 2.44, 3.20), PW(sB, 2.44, 3.94), PW(sA, 2.44, 3.94), NW((sA + sB) * 0.5, -1, 0), [1.16, 1.16, 1.16], 1, [1, 1, 0, 1, 0, 0, 1, 0]);
      }
      batch(null, 0);
      // 悬挂大站牌
      var sBn = sK + dir * 18;
      if (sBn >= a0 && sBn < a1 && sBn > sK - PL + 2 && sBn < sK + PL - 2) {
        var fwB = FWn(sBn);
        batch(btex.tex, 0);
        qN(PW(sBn, -2.0, 2.70), PW(sBn, 2.4, 2.70), PW(sBn, 2.4, 4.90), PW(sBn, -2.0, 4.90), [-fwB[0], 0, -fwB[2]], [1.1, 1.1, 1.1], 1, [0, 1, 1, 1, 1, 0, 0, 0]);
        batch(null, 0);
        boxS(sBn, 0.06, -2.10, 2.50, 4.86, 4.98, [0.08, 0.10, 0.13], 'bk');
        boxS(sBn, 0.06, -2.10, 2.50, 2.62, 2.74, [0.08, 0.10, 0.13], 'bk');
        bar3(PW(sBn, -1.6, 4.90), PW(sBn, -1.6, ceilY), 0.03, [0.20, 0.22, 0.26]);
        bar3(PW(sBn, 2.0, 4.90), PW(sBn, 2.0, ceilY), 0.03, [0.20, 0.22, 0.26]);
        addL(sBn, 0.2, 3.85, [0.90, 0.95, 1.0], 1.4, 0.12);
      }
      // 座椅 / 垃圾桶
      if (!elev) {
        for (var bo = -30; bo <= 30; bo += 20) {
          var bds = sK + bo; if (bds < a0 || bds >= a1 || bds < sK - PL + 3 || bds > sK + PL - 3) continue;
          boxS(bds, 1.1, WALL_X - 0.62, WALL_X - 0.10, PLAT_Y + 0.40, PLAT_Y + 0.48, C.wood, 'lrtbdk');
          boxS(bds - 0.96, 0.04, WALL_X - 0.60, WALL_X - 0.54, PLAT_Y, PLAT_Y + 0.40, [0.30, 0.32, 0.35], 'lrkb');
          boxS(bds + 0.96, 0.04, WALL_X - 0.60, WALL_X - 0.54, PLAT_Y, PLAT_Y + 0.40, [0.30, 0.32, 0.35], 'lrkb');
        }
        for (var to = -18; to <= 36; to += 27) {
          var tds = sK + to; if (tds < a0 || tds >= a1 || tds < sK - PL + 3 || tds > sK + PL - 3) continue;
          boxS(tds, 0.20, 6.95, 7.35, PLAT_Y, PLAT_Y + 0.85, [0.28, 0.32, 0.36], 'lrtbk');
          boxS(tds, 0.22, 6.93, 7.37, PLAT_Y + 0.85, PLAT_Y + 0.93, [0.42, 0.46, 0.50], 'lrtbk');
        }
      }
      // 3D 乘客
      var arr = paxData(st, stK);
      for (var pi = 0; pi < arr.length; pi++) {
        var p = arr[pi], pd = sK + dir * p.d;
        if (pd < a0 || pd >= a1 || pd < sK - PL + 1 || pd > sK + PL - 1) continue;
        paxFig(pd, p.x, PLAT_Y, p.h, PAX_COAT[p.c], PAX_PANTS[p.p], PAX_SKIN[p.pc], PAX_HAIR[p.pc], p.bag, 0);
      }
    }
    for (k = 0; k < nSt; k++) if (stopM[k] + PL > a0 && stopM[k] - PL < a1) buildStation(k);

    /* ---------- 高架远景楼群 ---------- */
    for (var sBld = Math.ceil(a0 / 46) * 46; sBld < a1; sBld += 46) {
      if (zoneM(sBld) !== 'elev') continue;
      var rb = rng(hashStr(st.lineId + '|b|' + sBld));
      for (var side = 0; side < 2; side++) {
        var latB = (side ? 1 : -1) * (30 + rb() * 40);
        var bw = 11 + rb() * 15, bh = 16 + rb() * 38;
        var texB = T.bld[(rb() * 4) | 0];
        var sB2 = sBld - dir * (rb() * 20);
        var fwB2 = FWn(sB2);
        batch(texB.tex, 0);
        qN(PW(sB2, latB - bw / 2, bh - 14), PW(sB2, latB + bw / 2, bh - 14), PW(sB2, latB + bw / 2, -10.5), PW(sB2, latB - bw / 2, -10.5), [-fwB2[0], 0, -fwB2[2]], [1, 1, 1], 1, [0, 0, 1, 0, 1, 1, 0, 1]);
        batch(null, 0);
      }
    }

    if (curB) curB.end = vp;
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, VB.subarray(0, vp), gl.STATIC_DRAW);
    var bl = [];
    for (i = 0; i < batches.length; i++) {
      var b = batches[i], cntF = b.end - b.start; if (cntF <= 0) continue;
      bl.push({ tex: b.tex, kind: b.kind, s: b.start / VF, n: cntF / VF });
    }
    curB = null; batches = [];
    return { ci: ci, buf: buf, n: vp / VF, batches: bl, lights: lights, ox: ox, oz: oz };
  }

  /* ---- 车体（车外视角，车体局部系：x 右 / y 上 / z=车后方向，车头在 z≈0） ---- */
  function buildTrainLocal(st, T, latAt, ctx) {
    var body = C.body, roof = C.roof, glass = C.glass, lc = ctx.lcRgb, doorFrac = ctx.doorFrac;
    var dkF = [0.10, 0.12, 0.15], skF = [0.21, 0.23, 0.26], glassF = [0.09, 0.13, 0.18];
    var ii, jj, bs;
    var NZ = [
      { b: 0.04, hw: 1.20, yb: 0.55, yt: 3.44, rb: 1.13 },
      { b: 0.95, hw: 1.41, yb: 0.44, yt: 3.74, rb: 1.34 },
      { b: 2.20, hw: 1.44, yb: 0.36, yt: 3.80, rb: 1.44 },
      { b: 3.60, hw: 1.44, yb: 0.26, yt: 3.80, rb: 1.44 }
    ];
    var l0 = latAt(0.04);
    var F = function (x, y, bb) { return [l0 + x, y, bb]; };
    var bandF = function (y0, y1, hw0, hw1, col) {
      qN(F(-hw0, y0, 0.04), F(hw0, y0, 0.04), F(hw1, y1, 0.04), F(-hw1, y1, 0.04), [0, 0, -1], col);
    };
    mat(0.42, 34);
    bandF(0.55, 0.98, 1.17, 1.19, skF);
    bandF(0.98, 1.24, 1.19, 1.20, body);
    bandF(1.24, 1.50, 1.20, 1.20, lc);
    bandF(1.50, 2.04, 1.20, 1.20, body);
    qN(F(-1.20, 2.04, 0.04), F(-1.05, 2.04, 0.04), F(-1.05, 2.96, 0.04), F(-1.20, 2.96, 0.04), [0, 0, -1], dkF);
    qN(F(1.05, 2.04, 0.04), F(1.20, 2.04, 0.04), F(1.20, 2.96, 0.04), F(1.05, 2.96, 0.04), [0, 0, -1], dkF);
    bandF(2.96, 3.44, 1.14, 1.14, body);
    mat(0.55, 60); bandF(3.00, 3.40, 0.70, 0.70, glassF);
    // 后倾风挡
    mat(0.7, 90);
    qN(F(-1.05, 2.04, 0.05), F(1.05, 2.04, 0.05), F(1.00, 2.96, 0.50), F(-1.00, 2.96, 0.50), [0, 0.42, -0.91], glassF);
    // 雨刮（车外视角静态）
    mat(0, 8);
    bar3(F(-0.44, 2.12, 0.085), F(-0.12, 2.64, 0.40), 0.014, [0.04, 0.04, 0.05]);
    bar3(F(0.12, 2.12, 0.085), F(0.44, 2.64, 0.40), 0.014, [0.04, 0.04, 0.05]);
    mat(0.42, 34);
    qN(F(-1.00, 2.96, 0.50), F(1.00, 2.96, 0.50), F(1.14, 3.44, 0.04), F(-1.14, 3.44, 0.04), [0, 0.80, 0.59], body);
    // 目的地 LED 屏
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
    mat(0.5, 30);
    boxAt(l0, -0.26, 0.26, 0.40, 0.76, -0.24, 0.30, [0.13, 0.14, 0.16], 'lrtbk');
    boxAt(l0, -0.12, 0.12, 0.46, 0.66, -0.36, -0.22, [0.20, 0.21, 0.24], 'lrtbk');
    mat(0.42, 34);
    // 车头侧壁 / 黑化窗带 / 圆角肩部 / 顶面
    for (var q = 0; q < NZ.length - 1; q++) {
      var A = NZ[q], B = NZ[q + 1];
      for (var sd = -1; sd <= 1; sd += 2) {
        var gn = [sd, 0, -0.2];
        mat(0.42, 34);
        qN([l0 + sd * A.hw, A.yb, A.b], [l0 + sd * B.hw, B.yb, B.b], [l0 + sd * B.hw, 2.04, B.b], [l0 + sd * A.hw, 2.04, A.b], gn, body);
        if (q <= 1) {
          mat(0.65, 80);
          qN([l0 + sd * A.hw, 2.04, A.b], [l0 + sd * B.hw, 2.04, B.b], [l0 + sd * B.hw, B.yt - 0.24, B.b], [l0 + sd * A.hw, A.yt - 0.24, A.b], gn, glassF);
        } else {
          mat(0.3, 20);
          qN([l0 + sd * (A.hw + 0.004), 1.24, A.b], [l0 + sd * (B.hw + 0.004), 1.24, B.b], [l0 + sd * (B.hw + 0.004), 1.50, B.b], [l0 + sd * (A.hw + 0.004), 1.50, A.b], gn, lc);
          mat(0.65, 80);
          qN([l0 + sd * (A.hw + 0.004), 2.04, A.b], [l0 + sd * (B.hw + 0.004), 2.04, B.b], [l0 + sd * (B.hw + 0.004), 2.92, B.b], [l0 + sd * (A.hw + 0.004), 2.92, A.b], gn, glassF);
          mat(0.42, 34);
          qN([l0 + sd * (A.hw + 0.002), 2.92, A.b], [l0 + sd * (B.hw + 0.002), 2.92, B.b], [l0 + sd * B.hw, B.yt - 0.24, B.b], [l0 + sd * A.hw, A.yt - 0.24, A.b], gn, body);
        }
        qN([l0 + sd * A.hw, A.yt - 0.24, A.b], [l0 + sd * B.hw, B.yt - 0.24, B.b], [l0 + sd * B.rb, B.yt, B.b], [l0 + sd * A.rb, A.yt, A.b], [sd * 0.7, 0.7, 0], body);
      }
      mat(0.25, 18);
      qN([l0 - A.rb, A.yt, A.b], [l0 - B.rb, B.yt, B.b], [l0 + B.rb, B.yt, B.b], [l0 + A.rb, A.yt, A.b], [0, 1, 0], roof);
    }
    void dkF;
    function BP(bb, dx, y) { return [latAt(-bb) + dx, y, bb]; }
    // 车身（3 m 分段随弯）
    var hwB = 1.44, yBB = 0.26, yTB = 3.80;
    for (var b0 = 3.6; b0 < TRAIN_LEN - 0.01; b0 += 3.0) {
      var b1 = Math.min(TRAIN_LEN, b0 + 3.0);
      mat(0.42, 34);
      qN(BP(b0, -hwB, yBB), BP(b1, -hwB, yBB), BP(b1, -hwB, yTB), BP(b0, -hwB, yTB), [-1, 0, 0], body);
      qN(BP(b0, hwB, yBB), BP(b1, hwB, yBB), BP(b1, hwB, yTB), BP(b0, hwB, yTB), [1, 0, 0], body);
      mat(0.25, 18);
      qN(BP(b0, -hwB, yTB), BP(b1, -hwB, yTB), BP(b1, hwB, yTB), BP(b0, hwB, yTB), [0, 1, 0], roof);
      mat(0.3, 20);
      qN(BP(b0, -hwB - 0.012, 1.45), BP(b1, -hwB - 0.012, 1.45), BP(b1, -hwB - 0.012, 2.02), BP(b0, -hwB - 0.012, 2.02), [-1, 0, 0], lc);
      qN(BP(b0, hwB + 0.012, 1.45), BP(b1, hwB + 0.012, 1.45), BP(b1, hwB + 0.012, 2.02), BP(b0, hwB + 0.012, 2.02), [1, 0, 0], lc);
      mat(0.28, 22);
      qN(BP(b0, -hwB - 0.006, 0.26), BP(b1, -hwB - 0.006, 0.26), BP(b1, -hwB - 0.006, 0.90), BP(b0, -hwB - 0.006, 0.90), [-1, 0, 0], [0.34, 0.36, 0.39]);
      qN(BP(b0, hwB + 0.006, 0.26), BP(b1, hwB + 0.006, 0.26), BP(b1, hwB + 0.006, 0.90), BP(b0, hwB + 0.006, 0.90), [1, 0, 0], [0.34, 0.36, 0.39]);
    }
    // 尾盖 + 尾灯
    mat(0.42, 34);
    var lT = latAt(-TRAIN_LEN);
    qN([lT - hwB, yBB, TRAIN_LEN], [lT + hwB, yBB, TRAIN_LEN], [lT + hwB, yTB, TRAIN_LEN], [lT - hwB, yTB, TRAIN_LEN], [0, 0, 1], body);
    qN([lT - hwB, 0.26, TRAIN_LEN + 0.006], [lT + hwB, 0.26, TRAIN_LEN + 0.006], [lT + hwB, 0.95, TRAIN_LEN + 0.006], [lT - hwB, 0.95, TRAIN_LEN + 0.006], [0, 0, 1], [0.18, 0.20, 0.23]);
    mat(0.3, 22);
    qN([lT - hwB, 1.24, TRAIN_LEN + 0.006], [lT + hwB, 1.24, TRAIN_LEN + 0.006], [lT + hwB, 1.50, TRAIN_LEN + 0.006], [lT - hwB, 1.50, TRAIN_LEN + 0.006], [0, 0, 1], lc);
    mat(0.65, 80);
    qN([lT - 0.98, 2.04, TRAIN_LEN + 0.006], [lT + 0.98, 2.04, TRAIN_LEN + 0.006], [lT + 0.98, 2.86, TRAIN_LEN + 0.006], [lT - 0.98, 2.86, TRAIN_LEN + 0.006], [0, 0, 1], glassF);
    mat(0.42, 34);
    qN([lT - 1.12, 3.08, TRAIN_LEN + 0.006], [lT + 1.12, 3.08, TRAIN_LEN + 0.006], [lT + 1.12, 3.32, TRAIN_LEN + 0.006], [lT - 1.12, 3.32, TRAIN_LEN + 0.006], [0, 0, 1], [0.13, 0.14, 0.16]);
    for (var ts = -1; ts <= 1; ts += 2) {
      var tl0 = lT + ts * 0.82 - 0.16, tl1 = lT + ts * 0.82 + 0.16;
      qN([tl0, 1.06, TRAIN_LEN + 0.02], [tl1, 1.06, TRAIN_LEN + 0.02], [tl1, 1.18, TRAIN_LEN + 0.02], [tl0, 1.18, TRAIN_LEN + 0.02], [0, 0, 0], [1.0, 0.18, 0.12]);
    }
    // 车窗
    var wins = [];
    for (var ci = 0; ci < CAR_N; ci++) {
      var base = ci * CAR_LEN, edges = [base + 0.8];
      for (jj = 0; jj < DOOR_OFFS.length; jj++) edges.push(base + DOOR_OFFS[jj] - 1.05, base + DOOR_OFFS[jj] + 1.05);
      edges.push(base + CAR_LEN - 0.8);
      for (jj = 0; jj + 1 < edges.length; jj += 2) if (edges[jj + 1] - edges[jj] > 0.6 && edges[jj] > 4.1) wins.push([edges[jj], edges[jj + 1]]);
    }
    mat(0.65, 85);
    for (var wi = 0; wi < wins.length; wi++) {
      var w0 = wins[wi][0], w1 = wins[wi][1], gw = 1.455;
      qN(BP(w0, -gw, 1.92), BP(w1, -gw, 1.92), BP(w1, -gw, 2.80), BP(w0, -gw, 2.80), [-1, 0, 0], glass);
      qN(BP(w0, gw, 1.92), BP(w1, gw, 1.92), BP(w1, gw, 2.80), BP(w0, gw, 2.80), [1, 0, 0], glass);
      mat(0.35, 26);
      qN(BP(w0, -gw - 0.01, 2.80), BP(w1, -gw - 0.01, 2.80), BP(w1, -gw - 0.01, 2.85), BP(w0, -gw - 0.01, 2.85), [-1, 0, 0], [0.24, 0.26, 0.29]);
      qN(BP(w0, gw + 0.01, 2.80), BP(w1, gw + 0.01, 2.80), BP(w1, gw + 0.01, 2.85), BP(w0, gw + 0.01, 2.85), [1, 0, 0], [0.24, 0.26, 0.29]);
      mat(0.65, 85);
    }
    // 车门（按 doorFrac 开合）
    var f = clamp(doorFrac || 0, 0, 1);
    for (var di = 0; di < TRAIN_DOORS.length; di++) {
      var db2 = TRAIN_DOORS[di];
      if (db2 < 4.4 || db2 > TRAIN_LEN - 1.5) continue;
      for (var sd2 = -1; sd2 <= 1; sd2 += 2) {
        var gx = sd2 * 1.452;
        if (f > 0.02) {
          // 门洞内侧
          mat(0, 8);
          qN(BP(db2 - 0.70, sd2 * 1.40, 0.36), BP(db2 + 0.70, sd2 * 1.40, 0.36), BP(db2 + 0.70, sd2 * 1.40, 2.86), BP(db2 - 0.70, sd2 * 1.40, 2.86), [0, 0, 0], [0.78, 0.76, 0.68]);
          qN(BP(db2 - 0.70, sd2 * 1.44, 0.36), BP(db2 + 0.70, sd2 * 1.44, 0.36), BP(db2 + 0.70, sd2 * 1.40, 0.36), BP(db2 - 0.70, sd2 * 1.40, 0.36), [0, 1, 0], [0.45, 0.45, 0.46]);
          mat(0.5, 40);
          bar3(BP(db2, sd2 * 1.38, 0.40), BP(db2, sd2 * 1.38, 2.70), 0.022, C.yellow, 1, 1);
          mat(0.42, 34);
          qN(BP(db2 - 0.76, gx, 0.36), BP(db2 - 0.70, gx, 0.36), BP(db2 - 0.70, gx, 2.86), BP(db2 - 0.76, gx, 2.86), [sd2, 0, 0], [0.22, 0.24, 0.27]);
          qN(BP(db2 + 0.70, gx, 0.36), BP(db2 + 0.76, gx, 0.36), BP(db2 + 0.76, gx, 2.86), BP(db2 + 0.70, gx, 2.86), [sd2, 0, 0], [0.22, 0.24, 0.27]);
        }
        // 两扇门叶（滑入两侧门袋）
        var sh = 0.64 * f;
        mat(0.42, 34);
        var lL0 = db2 - 0.70 - sh, lL1 = db2 - 0.02 - sh, rL0 = db2 + 0.02 + sh, rL1 = db2 + 0.70 + sh;
        qN(BP(lL0, gx, 0.36), BP(lL1, gx, 0.36), BP(lL1, gx, 2.86), BP(lL0, gx, 2.86), [sd2, 0, 0], [0.82, 0.84, 0.86]);
        qN(BP(rL0, gx, 0.36), BP(rL1, gx, 0.36), BP(rL1, gx, 2.86), BP(rL0, gx, 2.86), [sd2, 0, 0], [0.82, 0.84, 0.86]);
        mat(0.65, 85);
        qN(BP(lL0 + 0.08, gx + sd2 * 0.004, 1.55), BP(lL1 - 0.08, gx + sd2 * 0.004, 1.55), BP(lL1 - 0.08, gx + sd2 * 0.004, 2.55), BP(lL0 + 0.08, gx + sd2 * 0.004, 2.55), [sd2, 0, 0], glass);
        qN(BP(rL0 + 0.08, gx + sd2 * 0.004, 1.55), BP(rL1 - 0.08, gx + sd2 * 0.004, 1.55), BP(rL1 - 0.08, gx + sd2 * 0.004, 2.55), BP(rL0 + 0.08, gx + sd2 * 0.004, 2.55), [sd2, 0, 0], glass);
      }
    }
    // 转向架 / 车顶空调 / 受电弓
    mat(0.3, 24);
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
    if (ctx.overhead) {
      var pb = 11.0, lpb = latAt(-pb);
      mat(0.4, 30);
      bar3([lpb - 0.32, 3.86, pb + 1.2], [lpb, 4.58, pb], 0.03, [0.24, 0.25, 0.27]);
      bar3([lpb + 0.32, 3.86, pb + 1.2], [lpb, 4.58, pb], 0.03, [0.24, 0.25, 0.27]);
      boxAt(lpb, -0.70, 0.70, 4.58, 4.64, pb - 0.10, pb + 0.10, [0.42, 0.34, 0.30], 'lrtbk');
    }
    mat(0, 8);
  }

  /* ---- 司机室内部（车内视角，车体局部系：z 为车后方向，眼位在 z=+1.58） ---- */
  function buildCabLocal(st, T, ctx) {
    var dk = [0.15, 0.16, 0.19], md = [0.20, 0.22, 0.27], lt = [0.30, 0.32, 0.37], lt2 = [0.42, 0.45, 0.50];
    var cowlY = 1.98, cowlZ = 0.10, topY = 2.96, px = 1.04, hwC = 1.34;
    var pTopY = cowlY, pTopZ = cowlZ + 0.01, pBotY = 1.70, pBotZ = 0.46;
    var i1, lcRgb = ctx.lcRgb, time = ctx.time || 0;
    mat(0.12, 14);
    qN([-hwC, topY, 0.04], [hwC, topY, 0.04], [hwC, topY, 2.2], [-hwC, topY, 2.2], [0, -1, 0], lt);
    qN([-0.24, topY - 0.012, 0.22], [0.24, topY - 0.012, 0.22], [0.24, topY - 0.012, 1.5], [-0.24, topY - 0.012, 1.5], [0, 0, 0], [1.0, 0.96, 0.88]);
    qN([-hwC, 0.95, 0.04], [-hwC, 0.95, 2.2], [-hwC, topY, 2.2], [-hwC, topY, 0.04], [1, 0, 0], lt);
    qN([hwC, 0.95, 2.2], [hwC, 0.95, 0.04], [hwC, topY, 0.04], [hwC, topY, 2.2], [-1, 0, 0], lt);
    mat(0.7, 80);
    qN([-hwC + 0.012, 1.76, 0.16], [-hwC + 0.012, 1.76, 1.02], [-hwC + 0.012, 2.60, 1.02], [-hwC + 0.012, 2.60, 0.16], [1, 0, 0], C.glass);
    qN([hwC - 0.012, 1.76, 1.02], [hwC - 0.012, 1.76, 0.16], [hwC - 0.012, 2.60, 0.16], [hwC - 0.012, 2.60, 1.02], [-1, 0, 0], C.glass);
    mat(0.3, 20);
    qN([-hwC + 0.008, 2.66, 0.08], [-hwC + 0.008, 2.66, 1.04], [-hwC + 0.008, 2.74, 1.04], [-hwC + 0.008, 2.74, 0.08], [1, 0, 0], lcRgb);
    qN([hwC - 0.008, 2.66, 1.04], [hwC - 0.008, 2.66, 0.08], [hwC - 0.008, 2.74, 0.08], [hwC - 0.008, 2.74, 1.04], [-1, 0, 0], lcRgb);
    mat(0.25, 18);
    boxAt(0, px, hwC, cowlY - 0.02, topY, 0.04, 0.24, lt2, 'rbk');
    boxAt(0, -hwC, -px, cowlY - 0.02, topY, 0.04, 0.24, lt2, 'lbk');
    boxAt(0, -hwC, hwC, cowlY - 0.03, cowlY + 0.012, cowlZ - 0.06, cowlZ + 0.05, lt2, 'rtk');
    qN([-px - 0.04, topY - 0.11, cowlZ + 0.02], [px + 0.04, topY - 0.11, cowlZ + 0.02], [px + 0.04, topY - 0.07, 0.34], [-px - 0.04, topY - 0.07, 0.34], [0, -1, 0.3], dk);
    // 雨刮：下雨时实际扫动，否则停在下沿
    var gz = function (y) { return cowlZ - 0.042; };
    var sweep = 0;
    if (ctx.rain) sweep = 0.5 - 0.5 * Math.cos(time * 2 * Math.PI / 2.1);
    var wpiv = [[-0.36, cowlY + 0.035], [0.14, cowlY + 0.035]];
    for (i1 = 0; i1 < 2; i1++) {
      var ang = 0.05 + (ctx.rain ? (sweep * 0.98) : 0) + i1 * 0.035, wl = 0.78;
      var tipx = wpiv[i1][0] + Math.cos(ang) * wl, tipy = wpiv[i1][1] + Math.sin(ang) * wl;
      bar3([wpiv[i1][0], wpiv[i1][1], gz(cowlY) + 0.012], [tipx, tipy, gz(tipy) + 0.012], 0.0055, [0.05, 0.05, 0.06]);
    }
    // 仪表台
    mat(0.22, 16);
    var pN = nrm3v([0, 0.35, 0.28]);
    qN([-hwC, pBotY, pBotZ], [hwC, pBotY, pBotZ], [hwC, pTopY, pTopZ], [-hwC, pTopY, pTopZ], pN, md);
    qN([-hwC, pBotY, pBotZ], [hwC, pBotY, pBotZ], [hwC, pBotY, 0.95], [-hwC, pBotY, 0.95], [0, 1, 0], dk);
    qN([-hwC, 0.95, 0.95], [hwC, 0.95, 0.95], [hwC, pBotY, 0.95], [-hwC, pBotY, 0.95], [0, 0, 1], md);
    var PT = function (x, t, lift) {
      return [x, pTopY + (pBotY - pTopY) * t + pN[1] * lift, pTopZ + (pBotZ - pTopZ) * t + pN[2] * lift];
    };
    qN(PT(-0.245, 0.13, 0.008), PT(0.245, 0.13, 0.008), PT(0.245, 0.85, 0.008), PT(-0.245, 0.85, 0.008), pN, [0.035, 0.04, 0.05]);
    batch(T.scr.tex, 0);
    qN(PT(-0.215, 0.16, 0.015), PT(0.215, 0.16, 0.015), PT(0.215, 0.82, 0.015), PT(-0.215, 0.82, 0.015), pN, [1, 1, 1], 1, [0, 0, 1, 0, 1, 1, 0, 1]);
    batch(null, 0);
    var btnCols = [[0.20, 0.92, 0.42], [1.00, 0.76, 0.24], [1.00, 0.30, 0.24], [0.40, 0.72, 1.00]];
    for (i1 = 0; i1 < 4; i1++) {
      var on = (i1 === 0 && ctx.control === 'power') || (i1 === 1 && ctx.control === 'idle') || (i1 === 2 && (ctx.control === 'brake' || ctx.control === 'emerg')) || (i1 === 3 && (st.doorOpen || ctx.control === 'emerg'));
      var bx0 = -0.15 + i1 * 0.08, bc = on ? btnCols[i1] : [btnCols[i1][0] * 0.22, btnCols[i1][1] * 0.22, btnCols[i1][2] * 0.22];
      qN(PT(bx0, 0.875, 0.012), PT(bx0 + 0.05, 0.875, 0.012), PT(bx0 + 0.05, 0.915, 0.012), PT(bx0, 0.915, 0.012), pN, bc);
    }
    // 牵引/制动手柄（随操纵偏转）
    var lever = function (lx, knob, tilt) {
      mat(0.3, 24);
      boxAt(0, lx - 0.085, lx + 0.085, 1.70, 1.79, 0.52, 0.70, [0.09, 0.10, 0.12], 'lrtbk');
      mat(0.5, 36);
      bar3([lx, 1.77, 0.60], [lx, 2.02, 0.50 + tilt], 0.024, [0.17, 0.18, 0.21]);
      mat(0.35, 28);
      boxAt(0, lx - 0.04, lx + 0.04, 2.00, 2.09, 0.46 + tilt, 0.56 + tilt, knob, 'lrtbk');
    };
    lever(0.58, [0.20, 0.85, 0.45], ctx.control === 'power' ? -0.07 : 0.0);
    lever(-0.58, [0.95, 0.55, 0.15], (ctx.control === 'brake' || ctx.control === 'emerg') ? -0.07 : 0.0);
    mat(0, 8);
    boxAt(0, 0.78, 0.96, 1.70, 1.725, 0.62, 0.78, [0.82, 0.84, 0.87], 'lrtbk');
    boxAt(0, -0.95, -0.77, 1.70, 1.78, 0.62, 0.80, [0.14, 0.15, 0.18], 'lrtbk');
    // 风挡玻璃 + 反光 + 雨滴
    batch(null, 1); mat(0, 8);
    qN([-1.05, 1.98, 0.075], [1.05, 1.98, 0.075], [1.05, 2.96, 0.075], [-1.05, 2.96, 0.075], [0, 0, 1], [0.60, 0.76, 0.92], 0.07);
    qN([-0.34, 2.02, 0.065], [-0.20, 2.02, 0.065], [0.10, 2.92, 0.065], [-0.04, 2.92, 0.065], [0, 0, 1], [1, 1, 1], 0.045);
    qN([0.16, 2.02, 0.065], [0.22, 2.02, 0.065], [0.44, 2.60, 0.065], [0.38, 2.60, 0.065], [0, 0, 1], [1, 1, 1], 0.035);
    if (ctx.rain) {
      for (var ri = 0; ri < 26; ri++) {
        var rs = ((ri * 0.6180339) % 1), spd = 0.22 + rs * 0.42;
        var ph = (time * spd + ri * 0.173) % 1;
        var ry = 2.93 - ph * 0.93, rx = -0.94 + rs * 1.88;
        if (rx > -0.12 && rx < 0.14 && ry > 2.0) continue;
        var rz = gz(ry) + 0.016, al = 0.20 * (1 - ph * 0.45);
        qN([rx - 0.004, ry, rz], [rx + 0.004, ry, rz], [rx + 0.004, ry + 0.06, rz], [rx - 0.004, ry + 0.06, rz], [0, 0, 1], [0.82, 0.90, 1.0], al);
      }
    }
    batch(null, 0);
  }

  /* ---- 渲染主函数 ---- */
  function renderScene(st, dt) {
    var G = st.G, gl = G.gl, L = G.loc;
    syncGlSize(st);
    var W = st.canvas.width, H = st.canvas.height;
    gl.viewport(0, 0, W, H);
    var _tStart = performance.now(), _ms2 = st._ms;
    var env = envAt(st);
    var T = prepTextures(st);
    updateCabScreen(st, T);
    var m = window.__metro, gL = st.gL, dir = st.dir, sa = gL.stopArc;
    var view = st.view || 'cab';
    var sp = getSpline(st);
    var sT = st.arcCur * 1000;
    var v = st.v || 0, i, j;
    if (!st.chunks) st.chunks = {};
    var stopM = st._stopM; if (!stopM) { stopM = st._stopM = new Float64Array(sa.length); for (i = 0; i < sa.length; i++) stopM[i] = sa[i] * 1000; }
    var tKind = TUNNEL_STYLE[st.cityId] || 'circle';
    if (st.cityId === 'bj' && /(10|14|15|16|17|19)\s*号线/.test(st.lineName || '')) tKind = 'circle';
    var overhead = st.cityId !== 'hk';

    function staAtM(s) {
      var lo = 0, hi = stopM.length - 1;
      while (lo <= hi) { var md = (lo + hi) >> 1, vv = stopM[md]; if (Math.abs(s - vv) <= PL) return md; if (s < vv) hi = md - 1; else lo = md + 1; }
      return -1;
    }
    function zoneM(s) { return staAtM(s) >= 0 ? 'st' : (elevAtArc(st, clamp(s / 1000, 0, gL.total)) ? 'elev' : tKind); }

    /* ============ 环境与光照 ============ */
    var camZone = zoneM(sT + dir * 4);
    var dayF = clamp((env.sky[1] - 0.03) / 0.62, 0, 1);
    var amb, sunCol, fill, fogCol, fogK;
    if (camZone === 'elev') {
      var nt = env.night || dayF < 0.15;
      amb = nt ? [0.20, 0.24, 0.34] : [0.50 + 0.10 * dayF, 0.53 + 0.10 * dayF, 0.60 + 0.08 * dayF];
      sunCol = nt ? [0, 0, 0] : [0.44 * dayF, 0.40 * dayF, 0.32 * dayF];
      fogCol = [env.sky[0], env.sky[1], env.sky[2]]; fogK = 0.0022;
    } else if (camZone === 'st') {
      amb = [0.50, 0.52, 0.56]; sunCol = [0, 0, 0];
      fogCol = [0.050, 0.056, 0.068]; fogK = 0.0042;
    } else {
      amb = [0.34, 0.36, 0.41]; sunCol = [0, 0, 0];
      fogCol = [0.020, 0.025, 0.036]; fogK = 0.0050;
    }
    if (view === 'cab') fill = [0.16, 0.16, 0.17]; else fill = [0.14, 0.15, 0.17];

    /* ============ 车辆坐标系 ============ */
    spRaw(sp, sT, _sr);
    var oxT = _sr[0], oyT = _sr[1], txT = _sr[2], tyT = _sr[3], kT = _sr[4], kTr = _sr[5];
    var edt = dt > 0 ? dt : 0.016;
    var ozT = -oyT, Fwx = dir * txT, Fwz = -dir * tyT, Rdx = -Fwz, Rdz = Fwx;
    // 车体姿态（加速抬头 / 制动点头 / 弯道侧倾 / 轨缝起伏）
    var pitchB = clamp(-(st.accel || 0) * 0.008, -0.012, 0.012);
    if (st.rollS == null) st.rollS = 0;
    st.rollS += (clamp(-kTr * v * v * 0.020, -0.028, 0.028) - st.rollS) * (1 - Math.exp(-edt / 0.30));
    var rollB = st.rollS;
    var cp = Math.cos(pitchB), spn = Math.sin(pitchB), cr = Math.cos(rollB), sr = Math.sin(rollB);
    var F1x = Fwx * cp, F1y = spn, F1z = Fwz * cp, U1x = -Fwx * spn, U1y = cp, U1z = -Fwz * spn;
    var R2x = Rdx * cr + U1x * sr, R2y = U1y * sr, R2z = Rdz * cr + U1z * sr;
    var U2x = U1x * cr - Rdx * sr, U2y = U1y * cr, U2z = U1z * cr - Rdz * sr;
    var bobY = 0.0018 * Math.min(1, v / 10) * Math.sin(2 * Math.PI * sT / 6.2);
    var MT = [R2x, R2y, R2z, 0, U2x, U2y, U2z, 0, -F1x, -F1y, -F1z, 0, oxT, bobY, ozT, 1];
    // 车体局部的轨道横向偏移（供车体/司机室随弯）
    function latDev(bb) {
      spRaw(sp, sT - dir * bb, _sr);
      var wx = _sr[0] - oxT, wz = -_sr[1] - ozT;
      return wx * Rdx + wz * Rdz;
    }
    function latAt(d) { return latDev(-d); }

    /* ============ 相机（样条轨道系 + 阻尼平滑 + 侧倾 + 速度 FOV） ============ */
    function camPos(sArc, dx, y) {
      spRaw(sp, sArc, _sr);
      var d = dir;
      return [_sr[0] + d * _sr[3] * dx, y, -_sr[1] + d * _sr[2] * dx];
    }
    var aspect = W / Math.max(1, H);
    var camT = st.cam || (st.cam = { init: false, tx: 0, ty: 0, tz: 0, roll: 0, expo: 1 });
    var eye, tgt, fovBase;
    spRaw(sp, sT + dir * 9, _sr);
    var kCam = _sr[5];
    var rollT = clamp(-kCam * v * v * 0.014, -0.016, 0.016) * (view === 'cab' ? 1 : 0.6);
    if (view === 'cab') {
      eye = camPos(sT - dir * 1.58, 0, CAB_EYE[1]);
      var LA = clamp(11 + v * 2.6, 11, 64);
      tgt = camPos(sT + dir * LA, 0, 1.02);
      eye[1] += bobY * 0.6;
      fovBase = 54;
    } else if (view === 'front') {
      eye = camPos(sT + dir * 8.2, -1.75, 2.25);
      tgt = camPos(sT - dir * 4.5, 0.15, 1.75);
      fovBase = 57;
    } else {
      eye = camPos(sT - dir * (TRAIN_LEN + 12), 1.05, 2.95);
      tgt = camPos(sT - dir * (TRAIN_LEN * 0.7), 0.1, 2.0);
      fovBase = 57;
    }
    if (!camT.init) { camT.tx = tgt[0]; camT.ty = tgt[1]; camT.tz = tgt[2]; camT.roll = rollT; camT.expo = 1; camT.init = true; }
    var ka = 1 - Math.exp(-edt / 0.075), kr = 1 - Math.exp(-edt / 0.22);
    camT.tx += (tgt[0] - camT.tx) * ka; camT.ty += (tgt[1] - camT.ty) * ka; camT.tz += (tgt[2] - camT.tz) * ka;
    camT.roll += (rollT - camT.roll) * kr;
    var expoT = camZone === 'st' ? 1.0 : camZone === 'elev' ? (env.night ? 1.06 : 1.0) : 0.93;
    camT.expo += (expoT - camT.expo) * (1 - Math.exp(-edt / 0.28));
    var fovDeg = fovBase + 4.5 * Math.min(1, v / 20);
    var upV = nrm3v([-Rdx * camT.roll, 1, -Rdz * camT.roll]);
    var viewM = lookAt(eye, [camT.tx, camT.ty, camT.tz], upV);
    var mvp = mat4mul(persp(fovDeg * Math.PI / 180, aspect, 0.08, 900), viewM);
    var sunW = nrm3v([0.42, 0.78, -0.46]);
    var sunView = vDir(viewM, sunW);
    var headW = camPos(sT + dir * 0.25, 0, 1.06);
    var headPosV = vPoint(viewM, headW);
    var headDirW = nrm3v([Fwx, -0.05, Fwz]);
    var headDirV = vDir(viewM, headDirW);
    var headCol = view === 'cab' ? [1.35, 1.26, 1.08] : (view === 'front' ? [0.55, 0.52, 0.45] : [0, 0, 0]), headRange = 170;

    /* ============ 分块静态场景 ============ */
    var lo = dir > 0 ? sT - 130 : sT - 640, hi = dir > 0 ? sT + 640 : sT + 130;
    var cLo = Math.floor(lo / CHUNK), cHi = Math.floor(hi / CHUNK);
    var cx = st._cx || (st._cx = {});
    cx.st = st; cx.sp = sp; cx.T = T; cx.tKind = tKind; cx.overhead = overhead; cx.dir = dir; cx.stopM = stopM; cx.nSt = sa.length;
    var lcr = hexRgb(st.lineColor || '#1f9944'); cx.lcRgb = [lcr[0] / 255, lcr[1] / 255, lcr[2] / 255];
    var visible = [], ci;
    for (ci = cLo; ci <= cHi; ci++) if (!st.chunks[ci]) st.chunks[ci] = buildChunk(cx, ci);
    for (ci = cLo; ci <= cHi; ci++) visible.push(st.chunks[ci]);
    for (var key in st.chunks) {
      var ck = +key;
      if (ck < cLo - 2 || ck > cHi + 2) { try { gl.deleteBuffer(st.chunks[key].buf); } catch (e) {} delete st.chunks[key]; }
    }

    /* ============ 动态几何：车体或司机室（局部系，dynT） ============ */
    vp = 0; batches = []; curB = null; mat(0, 8); batch(null, 0);
    var rainNow = !!env.rain;
    var dCtx = { lcRgb: cx.lcRgb, overhead: overhead, doorFrac: st.doorAnim || 0, time: st.time || 0, rain: rainNow, control: st.control };
    if (view === 'cab') buildCabLocal(st, T, dCtx); else buildTrainLocal(st, T, latAt, dCtx);
    var mvpT = mat4mul(mvp, MT), mvT = mat4mul(viewM, MT);
    function finishMesh(buf) {
      if (curB) curB.end = vp; curB = null;
      var bl = [];
      for (var bi = 0; bi < batches.length; bi++) { var bb = batches[bi], cntF = bb.end - bb.start; if (cntF <= 0) continue; bl.push({ tex: bb.tex, kind: bb.kind, s: bb.start / VF, n: cntF / VF }); }
      if (!buf) buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, VB.subarray(0, vp), gl.DYNAMIC_DRAW);
      batches = []; curB = null;
      return { n: vp / VF, batches: bl, buf: buf };
    }
    var meshT = finishMesh(st._bufT || (st._bufT = gl.createBuffer()));

    /* ============ 动态几何：世界系（屏蔽门玻璃 / 上下车乘客） dynW ============ */
    vp = 0; batches = []; mat(0, 8); batch(null, 0);
    G_SP = sp; G_OX = oxT; G_OZ = ozT; G_DIR = dir;
    var winA = dir > 0 ? sT - 100 : sT - 150, winB = dir > 0 ? sT + 150 : sT + 100;
    var openK = st.doorOpen ? st.nextStop : -1, dF = clamp(st.doorAnim || 0, 0, 1);
    // 屏蔽门玻璃（透明批）
    batch(null, 1); mat(0.5, 70);
    for (var sk = 0; sk < sa.length; sk++) {
      var sKs = stopM[sk];
      if (sKs + PL < winA || sKs - PL > winB) continue;
      var gA = Math.max(sKs - PL, winA), gB = Math.min(sKs + PL, winB);
      if (gB - gA < 2) continue;
      for (var dg = gA; dg < gB - 0.01; dg += 1.5) {
        var dg1 = Math.min(gB, dg + 1.5), mg = (dg + dg1) / 2, bay = false;
        if (sk === openK && dF > 0.02) {
          for (j = 0; j < TRAIN_DOORS.length; j++) {
            var dsD = stopM[sk] - dir * TRAIN_DOORS[j];
            if (Math.abs(mg - dsD) < 1.02 * dF) { bay = true; break; }
          }
        }
        if (bay) continue;
        qX(dg, dg1, 2.42, PLAT_Y + 0.10, 2.66, -1, C.paxGlass, 0.20);
      }
    }
    // 上下车乘客（不透明批）
    if (openK >= 0 && openK < sa.length && dF > 0.3 && (st.doorT || 0) > 0.55) {
      batch(null, 0); mat(0.15, 14);
      var sKo = stopM[openK], camS = sT;
      var walkers = 0;
      for (j = 0; j < TRAIN_DOORS.length && walkers < 8; j++) {
        var dsO = sKo - dir * TRAIN_DOORS[j];
        if (Math.abs(dsO - camS) > 46) continue;
        for (var slot = 0; slot < 2 && walkers < 8; slot++) {
          var dur = slot ? 1.25 : 1.05, stT = ((j * 0.37 + slot * 0.61) % 1) * 1.6, per = dur + 2.0;
          var tt = (st.doorT - 0.55 - stT) % per; if (tt < 0) tt += per; if (tt > dur) continue;
          var u = tt / dur, eu = u * u * (3 - 2 * u);
          var wr = rng(hashStr(st.cityId + '|wk|' + j + '|' + slot));
          var hw = 0.92 + wr() * 0.14, cw = (wr() * 9) | 0, pw = (wr() * 4) | 0, pcw = (wr() * 4) | 0, bagw = wr() < 0.3;
          var wx, ws;
          if (slot === 0) { // 下车：门 → 站台
            wx = 2.72 + eu * 1.9; ws = dsO + dir * (0.25 + eu * (1.1 + (j % 3) * 0.7));
          } else { // 上车：站台 → 门
            wx = 4.9 - eu * 2.15; ws = dsO + dir * (2.5 - eu * 2.2);
          }
          paxFig(ws, wx, PLAT_Y + 0.012 * Math.abs(Math.sin(u * Math.PI * 4)), hw, PAX_COAT[cw], PAX_PANTS[pw], PAX_SKIN[pcw], PAX_HAIR[pcw], bagw, 0.11 * Math.sin(u * Math.PI * 4));
          walkers++;
        }
      }
    }
    var meshW = finishMesh(st._bufW || (st._bufW = gl.createBuffer()));
    var mvpW = mat4mul(mvp, matT(oxT, 0, ozT)), mvW = mat4mul(viewM, matT(oxT, 0, ozT));

    /* ============ 动态几何：加性发光（壁灯/灯带/信号光晕/车灯） dynA ============ */
    vp = 0; batches = []; mat(0, 8); batch(T.glow.tex, 2);
    G_SP = sp; G_OX = oxT; G_OZ = ozT; G_DIR = dir;
    var rw = [viewM[0], viewM[4], viewM[8]], uw = [viewM[1], viewM[5], viewM[9]];
    var fwdC = [-viewM[2], -viewM[6], -viewM[10]];
    function glowQuad(wx, wy, wz, size, r, g, b, al) {
      var lx = wx - oxT, ly = wy, lz = wz - ozT;
      var ax = rw[0] * size, ay = rw[1] * size, az = rw[2] * size, bx = uw[0] * size, by = uw[1] * size, bz = uw[2] * size;
      qN([lx - ax - bx, ly - ay - by, lz - az - bz], [lx + ax - bx, ly + ay - by, lz + az - bz], [lx + ax + bx, ly + ay + by, lz + az + bz], [lx - ax + bx, ly - ay + by, lz - az + bz], [0, 0, 0], [r, g, b], al, [0, 0, 1, 0, 1, 1, 0, 1]);
    }
    var glowN = 0;
    for (var gi = 0; gi < visible.length; gi++) {
      var ch = visible[gi], lts = ch.lights;
      for (var li2 = 0; li2 < lts.length; li2++) {
        var Lt = lts[li2];
        var wx = Lt.x + ch.ox, wy = Lt.y, wz = Lt.z + ch.oz;
        var ddx = wx - eye[0], ddy = wy - eye[1], ddz = wz - eye[2], dd2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (dd2 > 175 * 175) continue;
        if (dd2 > 9 && (ddx * fwdC[0] + ddy * fwdC[1] + ddz * fwdC[2]) < -3) continue;
        var dist = Math.sqrt(dd2);
        var size = Lt.s * clamp(1.7 - dist / 210, 0.5, 1.7);
        var att = Lt.a / (1 + dist * 0.022) * Math.exp(-dist * fogK * 0.55);
        glowQuad(wx, wy, wz, size, Lt.r, Lt.g, Lt.b, att);
        glowN++;
      }
    }
    // 车头灯/尾灯光晕（车外视角）
    if (view !== 'cab') {
      for (var hl = -1; hl <= 1; hl += 2) {
        var hp = camPos(sT + dir * 0.12, hl * 0.80, 1.09);
        var gl2 = rl2(hp, eye, fwdC);
        if (gl2) glowQuad(hp[0], hp[1], hp[2], 1.15, 1.0, 0.94, 0.80, 0.62 * gl2);
      }
      var tp2 = camPos(sT - dir * (TRAIN_LEN + 0.25), 0, 1.26);
      var gl3 = rl2(tp2, eye, fwdC);
      if (gl3) glowQuad(tp2[0], tp2[1], tp2[2], 1.5, 1.0, 0.22, 0.15, 0.34 * gl3);
    }
    var meshA = finishMesh(st._bufA || (st._bufA = gl.createBuffer()));
    function rl2(p, eye2, fwd2) {
      var dx = p[0] - eye2[0], dy = p[1] - eye2[1], dz = p[2] - eye2[2], d = Math.hypot(dx, dy, dz) || 1;
      var dot = (dx * fwd2[0] + dy * fwd2[1] + dz * fwd2[2]) / d;
      return dot > 0.05 ? clamp(dot * 1.4, 0, 1) : 0;
    }
    audioTickSafe(st, edt, camZone === 'circle' || camZone === 'box');

    /* ============ 上传并绘制 ============ */
    var _tDraw0 = performance.now();
    if (_ms2) _ms2.build = _ms2.build * 0.9 + (_tDraw0 - _tStart) * 0.1;
    var totalVerts = 0, totalBatches = 0;
    for (ci = 0; ci < visible.length; ci++) { totalVerts += visible[ci].n; totalBatches += visible[ci].batches.length; }
    totalVerts += meshT.n + meshW.n + meshA.n; totalBatches += meshT.batches.length + meshW.batches.length + meshA.batches.length;

    gl.clearColor(fogCol[0] * 0.85, fogCol[1] * 0.85, fogCol[2] * 0.85, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.useProgram(G.prog);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(L.uTex, 0);
    gl.uniform3fv(L.uFog, fogCol); gl.uniform1f(L.uFogK, fogK); gl.uniform1f(L.uFogMax, 1);
    gl.uniform3fv(L.uAmb, amb); gl.uniform3fv(L.uSunDir, sunView); gl.uniform3fv(L.uSunCol, sunCol);
    gl.uniform3fv(L.uHeadPos, headPosV); gl.uniform3fv(L.uHeadDir, headDirV); gl.uniform3fv(L.uHeadCol, headCol);
    gl.uniform1f(L.uHeadRange, headRange); gl.uniform3fv(L.uFill, fill);
    gl.uniform3fv(L.uSky, fogCol); gl.uniform1f(L.uExpo, camT.expo);
    gl.uniform1f(L.uWet, env.rain ? 0.65 : 0);
    gl.uniform3f(L.uUpV, viewM[4], viewM[5], viewM[6]);
    gl.uniform1f(L.uAlphaTest, 0);

    function bindAttribs() {
      gl.enableVertexAttribArray(L.aPos); gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, VBYTES, 0);
      gl.enableVertexAttribArray(L.aNrm); gl.vertexAttribPointer(L.aNrm, 3, gl.FLOAT, false, VBYTES, 12);
      gl.enableVertexAttribArray(L.aCol); gl.vertexAttribPointer(L.aCol, 4, gl.FLOAT, false, VBYTES, 24);
      gl.enableVertexAttribArray(L.aUV); gl.vertexAttribPointer(L.aUV, 2, gl.FLOAT, false, VBYTES, 40);
      gl.enableVertexAttribArray(L.aMat); gl.vertexAttribPointer(L.aMat, 2, gl.FLOAT, false, VBYTES, 48);
    }
    function drawMesh(buf, mesh, mvpM, mvM, kind) {
      if (!mesh || !mesh.n) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); bindAttribs();
      gl.uniformMatrix4fv(L.uMVP, false, mvpM);
      gl.uniformMatrix4fv(L.uMV, false, mvM);
      for (var bi = 0; bi < mesh.batches.length; bi++) {
        var bb = mesh.batches[bi]; if (bb.kind !== kind || bb.n <= 0) continue;
        gl.uniform1f(L.uUseTex, bb.tex ? 1 : 0);
        gl.bindTexture(gl.TEXTURE_2D, bb.tex || G.white);
        gl.drawArrays(gl.TRIANGLES, bb.s, bb.n);
      }
    }
    var mvRo = null;
    function drawChunks(kind) {
      for (var cj = 0; cj < visible.length; cj++) {
        var ch2 = visible[cj], bs2 = ch2.batches, any = false;
        for (var bj = 0; bj < bs2.length; bj++) if (bs2[bj].kind === kind) { any = true; break; }
        if (!any) continue;
        if (!mvRo) { mvRo = []; }
        gl.bindBuffer(gl.ARRAY_BUFFER, ch2.buf); bindAttribs();
        gl.uniformMatrix4fv(L.uMVP, false, mvRo[cj]);
        gl.uniformMatrix4fv(L.uMV, false, mvViewRo[cj]);
        for (bj = 0; bj < bs2.length; bj++) {
          var b3 = bs2[bj]; if (b3.kind !== kind) continue;
          gl.uniform1f(L.uUseTex, b3.tex ? 1 : 0);
          gl.bindTexture(gl.TEXTURE_2D, b3.tex || G.white);
          gl.drawArrays(gl.TRIANGLES, b3.s, b3.n);
        }
      }
    }
    // 预计算每块 mvp（裁剪空间）与 mv（视图空间，用于光照/雾）
    mvRo = []; var mvViewRo = [];
    for (ci = 0; ci < visible.length; ci++) { var mT0 = matT(visible[ci].ox, 0, visible[ci].oz); mvRo.push(mat4mul(mvp, mT0)); mvViewRo.push(mat4mul(viewM, mT0)); }

    // 1) 不透明
    drawChunks(0);
    drawMesh(st._bufT, meshT, mvpT, mvT, 0);
    drawMesh(st._bufW, meshW, mvpW, mvW, 0);
    // 2) 加性发光
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.depthMask(false);
    gl.uniform3fv(L.uAmb, [0, 0, 0]); gl.uniform3fv(L.uSunCol, [0, 0, 0]); gl.uniform3fv(L.uHeadCol, [0, 0, 0]); gl.uniform3fv(L.uFill, [0, 0, 0]);
    gl.uniform1f(L.uFogMax, 0);
    drawMesh(st._bufA, meshA, mvpW, mvW, 2);
    // 3) 透明玻璃与雨滴
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform3fv(L.uAmb, amb); gl.uniform3fv(L.uSunCol, sunCol); gl.uniform3fv(L.uHeadCol, headCol); gl.uniform3fv(L.uFill, fill);
    gl.uniform1f(L.uFogMax, 1);
    drawChunks(1);
    drawMesh(st._bufT, meshT, mvpT, mvT, 1);
    drawMesh(st._bufW, meshW, mvpW, mvW, 1);
    gl.depthMask(true); gl.disable(gl.BLEND);

    st._dbg = { verts: totalVerts, batches: totalBatches, view: view, zone: camZone, tKind: tKind, chunks: visible.length, lights: glowN, glow: meshA.n, fov: Math.round(fovDeg), s: sT, v: st.v, eye: [eye[0], eye[1], eye[2]], tx: camT.tx, ty: camT.ty, tz: camT.tz, roll: camT.roll, rollT: rollT, pitch: pitchB, rollB: rollB, kT: kT, kCam: kCam, bob: bobY };
    if (_ms2) _ms2.draw = _ms2.draw * 0.9 + (performance.now() - _tDraw0) * 0.1;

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
  }
  function audioTickSafe(st, dt, tunnel) { try { audTick(st, dt, tunnel); } catch (e) {} }

  function hardStop() {
    if (!S) return;
    var st = S; S = null;
    try { if (st.onKey) window.removeEventListener('keydown', st.onKey); if (st.onKeyUp) window.removeEventListener('keyup', st.onKeyUp); } catch (e) {}
    try { cancelAnimationFrame(st.raf); } catch (e) {}
    try { if (st.root && st.root.parentNode) st.root.parentNode.removeChild(st.root); } catch (e) {}
    try {
      var gl = st.G && st.G.gl;
      if (gl) {
        for (var k in live) { try { gl.deleteTexture(live[k].tex); } catch (e2) {} }
        if (st.chunks) for (var ck in st.chunks) { try { gl.deleteBuffer(st.chunks[ck].buf); } catch (e4) {} }
        try { if (st._bufT) gl.deleteBuffer(st._bufT); if (st._bufW) gl.deleteBuffer(st._bufW); if (st._bufA) gl.deleteBuffer(st._bufA); } catch (e5) {}
      }
    } catch (e3) {}
    live = {};
    try { audStop(st); } catch (e6) {}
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
    if (st.cam) st.cam.init = false;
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
    _state: function () { return S ? { lineId: S.lineId, dir: S.dir, s: S.s, v: S.v, nextStop: S.nextStop, dRem: S.dRem, doorOpen: S.doorOpen, stops: S.stops.slice(), sessionScore: S.sessionScore, resultOpen: S.resultOpen, active: S.active, limitKmh: S.limitKmh, control: S.control, elev: elevAtArc(S, S.arcCur), arc: S.arcCur, view: S.view || 'cab', views: VIEWS.slice(), doorAnim: S.doorAnim || 0, accel: S.accel || 0, roll: S.rollS || 0, camRoll: S.cam ? S.cam.roll : 0 } : null; },
    _setView: function (v) { if (S && VIEWS.indexOf(v) >= 0) { S.view = v; if (S.cam) S.cam.init = false; if (S.els && S.els.view) { S.els.view.dataset.v = v; S.els.view.textContent = '视角·' + VIEW_LABEL[v]; } return true; } return false; },
    _dbg: function () { return S ? S._dbg : null; },
    _ms: function () { return S ? S._ms : null; },
    _warp: function (sM, vv) { if (!S) return; S.s = Math.max(0, sM); S.arcCur = clamp(S.arc0 + S.dir * S.s / 1000, 0, S.gL.total); if (vv != null) S.v = vv; S._readyMsg = false; S._overshootMsg = false; if (S.cam) S.cam.init = false; },
    _step: function (dt) { if (S) stepSim(S, dt); },
    _debug: function () { return S ? { elev: elevAtArc(S, S.arcCur), arc: S.arcCur, v: S.v, s: S.s } : null; }
  };
})();
