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
      '.dv-exit{border:none;border-radius:11px;padding:8px 11px;background:rgba(10,18,28,.72);color:#fff;font-size:12px;font-weight:700}',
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
  function ensureTex(gl, key, w, h, drawFn) {
    if (live[key]) return live[key];
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    drawFn(cv.getContext('2d'), w, h);
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var o = { tex: tex, alphaTest: 0 }; live[key] = o; return o;
  }

  var VS = 'attribute vec3 aPos; attribute vec4 aCol; attribute vec2 aUV; uniform mat4 uMVP; varying vec4 vCol; varying vec2 vUV; varying float vDist;' +
    'void main(){ vCol=aCol; vUV=aUV; vDist=-aPos.z; gl_Position=uMVP*vec4(aPos,1.0); }';
  var FS = 'precision mediump float; varying vec4 vCol; varying vec2 vUV; varying float vDist; uniform sampler2D uTex; uniform float uUseTex; uniform float uAlphaTest; uniform vec3 uFog; uniform float uFogK; uniform float uFogMax;' +
    'void main(){ vec4 c; if(uUseTex>0.5){ c=texture2D(uTex,vUV)*vCol; if(uAlphaTest>0.5 && c.a<0.42) discard; } else { c=vCol; } float f=clamp(1.0-exp(-vDist*uFogK),0.0,1.0)*uFogMax; gl_FragColor=vec4(mix(c.rgb,uFog,f),c.a); }';
  function compile(gl, type, src) { var sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(sh)); return sh; }

  function createGL(canvas) {
    var gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' }) || canvas.getContext('experimental-webgl');
    if (!gl) return null;
    var prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(prog));
    var loc = { aPos: gl.getAttribLocation(prog, 'aPos'), aCol: gl.getAttribLocation(prog, 'aCol'), aUV: gl.getAttribLocation(prog, 'aUV'), uMVP: gl.getUniformLocation(prog, 'uMVP'), uTex: gl.getUniformLocation(prog, 'uTex'), uUseTex: gl.getUniformLocation(prog, 'uUseTex'), uAlphaTest: gl.getUniformLocation(prog, 'uAlphaTest'), uFog: gl.getUniformLocation(prog, 'uFog'), uFogK: gl.getUniformLocation(prog, 'uFogK'), uFogMax: gl.getUniformLocation(prog, 'uFogMax') };
    var buf = gl.createBuffer();
    var white = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, white); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return { gl: gl, prog: prog, loc: loc, buf: buf, white: white };
  }
  function persp(fov, aspect, near, far) {
    var f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function drawVerts(G, mvp, verts, texObj, fog, fogK) {
    if (!verts.length) return;
    var gl = G.gl, L = G.loc;
    gl.useProgram(G.prog);
    gl.uniformMatrix4fv(L.uMVP, false, mvp);
    gl.uniform3fv(L.uFog, fog); gl.uniform1f(L.uFogK, fogK); gl.uniform1f(L.uFogMax, 1);
    var useTex = texObj ? 1 : 0;
    gl.uniform1f(L.uUseTex, useTex);
    gl.uniform1f(L.uAlphaTest, texObj && texObj.alphaTest ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texObj ? texObj.tex : G.white);
    gl.uniform1i(L.uTex, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, G.buf);
    gl.bufferData(gl.ARRAY_BUFFER, verts instanceof Float32Array ? verts : new Float32Array(verts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(L.aPos); gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(L.aCol); gl.vertexAttribPointer(L.aCol, 4, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(L.aUV); gl.vertexAttribPointer(L.aUV, 2, gl.FLOAT, false, 36, 28);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 9);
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
      startRoom: darken(o)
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
      power: root.querySelector('#dvPower'), brake: root.querySelector('#dvBrake'), emerg: root.querySelector('#dvEmer'), result: root.querySelector('#dvResult')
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
    st.onKey = function (e) {
      if (!S || S !== st || !st.active) return;
      var k = e.code;
      if (k === 'KeyW' || k === 'ArrowUp') { e.preventDefault(); if (!st.doorOpen) { st.control = 'power'; st.els.power.classList.add('on'); } else setMsg(st, '车门未关闭，禁止牵引', 'warn', 1200); }
      else if (k === 'KeyS' || k === 'ArrowDown') { e.preventDefault(); st.control = 'brake'; st.els.brake.classList.add('on'); }
      else if (k === 'KeyE') { e.preventDefault(); if (st.control !== 'emerg') { st.emergUse++; } st.control = 'emerg'; st.els.emerg.classList.add('on'); }
      else if (k === 'Space') { e.preventDefault(); toggleDoor(st); }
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

  /* ===================== 八、WebGL 场景渲染 ===================== */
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
  function bldTex(st, i) {
    return ensureTex(st.G.gl, 'bld' + i, 128, 256, function (c, w, h) { var src = buildingCanvas(i); c.drawImage(src, 0, 0, w, h); });
  }
  function passTex(st, i) {
    var o = ensureTex(st.G.gl, 'pas' + i, 72, 180, function (c, w, h) { var src = passengerCanvas(i); c.drawImage(src, 0, 0, w, h); });
    o.alphaTest = 1; return o;
  }

  function renderScene(st, dt) {
    var gl = st.G.gl, L = st.G.loc;
    syncGlSize(st);
    var W = st.canvas.width, H = st.canvas.height;
    gl.viewport(0, 0, W, H);
    var env = envAt(st);
    var arc = st.arcCur, gL = st.gL, dir = st.dir, sa = gL.stopArc;
    var m = window.__metro;
    var p0 = m.geoPoint(gL, arc);
    var Fx = p0.tx * dir, Fy = p0.ty * dir;       // 前进方向（地图坐标：x 东，y 南）
    var Rx = -Fy, Ry = Fx;                        // 右侧
    var curElev = elevAtArc(st, arc);
    var fogCol = curElev ? env.sky : [0.032, 0.038, 0.052];
    var fogK = curElev ? 0.0024 : 0.0092;
    gl.clearColor(fogCol[0] * 0.75, fogCol[1] * 0.75, fogCol[2] * 0.75, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);

    // 采样中心线
    var smp = [];
    for (var i = 0; i <= SAMPLE_N; i++) {
      var d = i * STEP; var arcD = clamp(arc + dir * d / 1000, 0, gL.total);
      var gp = m.geoPoint(gL, arcD);
      var dx = (gp.x - p0.x) * 1000, dy = (gp.y - p0.y) * 1000;
      smp.push({ d: d, lat: dx * Rx + dy * Ry, fwd: d, elev: elevAtArc(st, arcD) });
    }
    st._smp = smp;
    function frameAt(sM) {
      if (sM >= (SAMPLE_N * STEP)) return null;
      if (sM <= 0) return { lat: 0, fwd: sM };
      var fi = sM / STEP, i0 = Math.floor(fi), t = fi - i0;
      var a = smp[i0], b = smp[Math.min(SAMPLE_N, i0 + 1)] || a;
      return { lat: a.lat + (b.lat - a.lat) * t, fwd: sM };
    }
    var solid = [];
    function pushV(arr, x, y, z, r, g, b, a, u, v) { arr.push(x, y, z, r, g, b, a, u, v); }
    function tri(arr, p1, p2, p3, col) { pushV(arr, p1[0], p1[1], p1[2], col[0], col[1], col[2], col[3] || 1, 0, 0); pushV(arr, p2[0], p2[1], p2[2], col[0], col[1], col[2], col[3] || 1, 0, 0); pushV(arr, p3[0], p3[1], p3[2], col[0], col[1], col[2], col[3] || 1, 0, 0); }
    function quad(arr, p1, p2, p3, p4, col) { tri(arr, p1, p2, p3, col); tri(arr, p1, p3, p4, col); }
    // 本地坐标：x 横向（右正），y 高度（轨面 0，减去眼高），z = -前进距离
    function lp(lat, d, alt) { return [lat, alt - EYE, -d]; }

    // —— 轨道、隧道、高架 ——
    for (var i = 0; i < SAMPLE_N; i++) {
      var A = smp[i], B = smp[i + 1], e = B.elev;
      var z0 = -A.fwd, z1 = -B.fwd;
      // 道床
      var bedC = e ? [0.33, 0.35, 0.38, 1] : [0.17, 0.185, 0.21, 1];
      quad(solid, [A.lat - 2.35, 0 - EYE, z0], [A.lat + 2.35, 0 - EYE, z0], [B.lat + 2.35, 0 - EYE, z1], [B.lat - 2.35, 0 - EYE, z1], bedC);
      // 钢轨
      var railC = e ? [0.62, 0.66, 0.70, 1] : [0.5, 0.54, 0.59, 1];
      var rw = 0.075, ry = 0.12 - EYE;
      quad(solid, [A.lat - 0.7175 - rw, ry, z0], [A.lat - 0.7175 + rw, ry, z0], [B.lat - 0.7175 + rw, ry, z1], [B.lat - 0.7175 - rw, ry, z1], railC);
      quad(solid, [A.lat + 0.7175 - rw, ry, z0], [A.lat + 0.7175 + rw, ry, z0], [B.lat + 0.7175 + rw, ry, z1], [B.lat + 0.7175 - rw, ry, z1], railC);
      if (!e) {
        // 隧道侧墙 / 顶棚 / 检修道 / 灯带
        var wallC = [0.145, 0.16, 0.19, 1], ceilC = [0.11, 0.125, 0.15, 1], walkC = [0.21, 0.23, 0.26, 1];
        var WX = 5.6, CH = 5.4 - EYE, WH = 0 - EYE;
        quad(solid, [A.lat - WX, WH, z0], [A.lat - WX, CH, z0], [B.lat - WX, CH, z1], [B.lat - WX, WH, z1], wallC);
        quad(solid, [A.lat + WX, WH, z0], [A.lat + WX, CH, z0], [B.lat + WX, CH, z1], [B.lat + WX, WH, z1], wallC);
        quad(solid, [A.lat - WX, CH, z0], [A.lat + WX, CH, z0], [B.lat + WX, CH, z1], [B.lat - WX, CH, z1], ceilC);
        quad(solid, [A.lat - WX, 0.22 - EYE, z0], [A.lat - 4.3, 0.22 - EYE, z0], [B.lat - 4.3, 0.22 - EYE, z1], [B.lat - WX, 0.22 - EYE, z1], walkC);
        quad(solid, [A.lat + 4.3, 0.22 - EYE, z0], [A.lat + WX, 0.22 - EYE, z0], [B.lat + WX, 0.22 - EYE, z1], [B.lat + 4.3, 0.22 - EYE, z1], walkC);
        if (i % 2 === 0) {
          var lc = [1.0, 0.95, 0.78, 1];
          quad(solid, [A.lat - 1.85, 5.32 - EYE, z0], [A.lat - 1.3, 5.32 - EYE, z0], [B.lat - 1.3, 5.32 - EYE, z1], [B.lat - 1.85, 5.32 - EYE, z1], lc);
          quad(solid, [A.lat + 1.3, 5.32 - EYE, z0], [A.lat + 1.85, 5.32 - EYE, z0], [B.lat + 1.85, 5.32 - EYE, z1], [B.lat + 1.3, 5.32 - EYE, z1], lc);
        }
      } else {
        // 高架护栏 / 声屏障
        var barC = [0.58, 0.62, 0.66, 1], topC = [0.42, 0.46, 0.51, 1];
        var BX = 4.9, BH = 1.15 - EYE, BT = 1.24 - EYE;
        quad(solid, [A.lat - BX, BH, z0], [A.lat - BX, BT, z0], [B.lat - BX, BT, z1], [B.lat - BX, BH, z1], barC);
        quad(solid, [A.lat + BX, BH, z0], [A.lat + BX, BT, z0], [B.lat + BX, BT, z1], [B.lat + BX, BH, z1], barC);
        quad(solid, [A.lat - BX - 0.06, BT, z0], [A.lat - BX + 0.06, BT, z0], [B.lat - BX + 0.06, BT, z1], [B.lat - BX - 0.06, BT, z1], topC);
        quad(solid, [A.lat + BX - 0.06, BT, z0], [A.lat + BX + 0.06, BT, z0], [B.lat + BX + 0.06, BT, z1], [B.lat + BX - 0.06, BT, z1], topC);
      }
    }

    // —— 车站（站台、屏蔽门框、立柱、雨棚、站名牌/条带、乘客）——
    var texBatches = []; // {tex, verts, name}
    function tquad(tex, p1, p2, p3, p4, u1, v1, u2, v2, u3, v3, u4, v4) {
      var a = []; pushV(a, p1[0], p1[1], p1[2], 1, 1, 1, 1, u1, v1); pushV(a, p2[0], p2[1], p2[2], 1, 1, 1, 1, u2, v2); pushV(a, p3[0], p3[1], p3[2], 1, 1, 1, 1, u3, v3);
      pushV(a, p1[0], p1[1], p1[2], 1, 1, 1, 1, u1, v1); pushV(a, p3[0], p3[1], p3[2], 1, 1, 1, 1, u3, v3); pushV(a, p4[0], p4[1], p4[2], 1, 1, 1, 1, u4, v4);
      texBatches.push({ tex: tex, verts: a });
    }
    var nSt = st.nSt, PL = 60, line = st.line, cityId = st.cityId;
    st._stations = st._stations || {};
    for (var k = 0; k < nSt; k++) {
      var sK = dir * (sa[k] - st.arc0) * 1000 - st.s;
      if (sK + PL < -4 || sK - PL > MAXD) continue;
      var elevS = elevAtArc(st, sa[k]);
      var floorC = elevS ? [0.67, 0.70, 0.74, 1] : [0.72, 0.74, 0.78, 1];
      var faceC = [0.42, 0.45, 0.49, 1];
      var pwFar = elevS ? 8.9 : 5.25;
      var sub = 12;
      for (var q = 0; q < sub; q++) {
        var da = Math.max(-6, sK - PL) + (Math.min(MAXD, sK + PL) - Math.max(-6, sK - PL)) * (q / sub);
        var db = Math.max(-6, sK - PL) + (Math.min(MAXD, sK + PL) - Math.max(-6, sK - PL)) * ((q + 1) / sub);
        if (db - da < 0.2) continue;
        var fa = frameAt(Math.max(0, da)), fb = frameAt(Math.max(0, db));
        if (!fa || !fb) continue;
        var za = -da, zb = -db, la = fa.lat, lb = fb.lat, py = 1.02 - EYE;
        // 站台面
        quad(solid, [la + 2.35, py, za], [la + pwFar, py, za], [lb + pwFar, py, zb], [lb + 2.35, py, zb], floorC);
        // 站台前缘立面
        quad(solid, [la + 2.35, 0 - EYE, za], [la + 2.35, py, za], [lb + 2.35, py, zb], [lb + 2.35, 0 - EYE, zb], faceC);
        // 黄色警示带
        quad(solid, [la + 2.42, py + 0.008, za], [la + 2.82, py + 0.008, za], [lb + 2.82, py + 0.008, zb], [lb + 2.42, py + 0.008, zb], [0.93, 0.76, 0.24, 1]);
        // 屏蔽门顶梁与站台基线（线路色）
        quad(solid, [la + 2.43, 2.78 - EYE, za], [la + 2.43, 3.10 - EYE, za], [lb + 2.43, 3.10 - EYE, zb], [lb + 2.43, 2.78 - EYE, zb], [0.30, 0.35, 0.42, 1]);
        quad(solid, [la + 2.43, 1.02 - EYE, za], [la + 2.43, 1.42 - EYE, za], [lb + 2.43, 1.42 - EYE, zb], [lb + 2.43, 1.02 - EYE, zb], [0.52, 0.58, 0.64, 1]);
        if (elevS) {
          // 雨棚顶、后墙
          quad(solid, [la + 2.0, 5.05 - EYE, za], [la + 9.4, 5.05 - EYE, za], [lb + 9.4, 5.05 - EYE, zb], [lb + 2.0, 5.05 - EYE, zb], [0.80, 0.83, 0.86, 1]);
          quad(solid, [la + 8.95, 1.02 - EYE, za], [la + 8.95, 5.05 - EYE, za], [lb + 8.95, 5.05 - EYE, zb], [lb + 8.95, 1.02 - EYE, zb], [0.66, 0.70, 0.75, 1]);
        }
      }
      // 屏蔽门立柱（每 8m）与雨棚柱（每 18m）
      for (var dq = Math.ceil((Math.max(-6, sK - PL)) / 8) * 8; dq <= Math.min(MAXD, sK + PL); dq += 8) {
        var fd = frameAt(Math.max(0, dq)); if (!fd) continue; var zq = -dq, lq = fd.lat;
        quad(solid, [lq + 2.40, 1.02 - EYE, zq], [lq + 2.56, 1.02 - EYE, zq], [lq + 2.56, 3.10 - EYE, zq], [lq + 2.40, 3.10 - EYE, zq], [0.24, 0.28, 0.34, 1]);
        if (elevS && ((dq % 18) + 18) % 18 < 8) {
          quad(solid, [lq + 8.2, 1.02 - EYE, zq], [lq + 8.6, 1.02 - EYE, zq], [lq + 8.6, 5.05 - EYE, zq], [lq + 8.2, 5.05 - EYE, zq], [0.40, 0.44, 0.50, 1]);
        }
      }
      // —— 站名贴图 ——
      var signInfo = { cityId: cityId, line: line, dir: dir };
      var opt = stationSignOpts(signInfo, k);
      var btex = ensureTex(gl, 'b' + k, 640, 320, function (c, w, h) { drawBoard(c, w, h, cityId, opt); });
      var stex = ensureTex(gl, 's' + k, 1024, 96, function (c, w, h) { drawStrip(c, w, h, cityId, opt); });
      // 悬挂式大站名牌（停车点前方 18m，横跨轨道上方，正对来车）
      var dB = sK + 18;
      if (dB > 3 && dB < MAXD - 4) {
        var fb2 = frameAt(dB); if (fb2) {
          var zB = -dB, lB = fb2.lat;
          var bx0 = -2.0, bx1 = 2.4, by1 = 4.9, by0 = 2.7;
          tquad(btex, [lB + bx0, by1 - EYE, zB], [lB + bx1, by1 - EYE, zB], [lB + bx1, by0 - EYE, zB], [lB + bx0, by0 - EYE, zB], 0, 0, 1, 0, 1, 1, 0, 1);
          // 边框与吊杆
          quad(solid, [lB + bx0 - 0.1, by1, zB], [lB + bx1 + 0.1, by1, zB], [lB + bx1 + 0.1, by1 + 0.1 - EYE, zB], [lB + bx0 - 0.1, by1 + 0.1 - EYE, zB], [0.08, 0.10, 0.13, 1]);
          quad(solid, [lB + bx0 - 0.1, by0 - 0.1 - EYE, zB], [lB + bx1 + 0.1, by0 - 0.1 - EYE, zB], [lB + bx1 + 0.1, by0, zB], [lB + bx0 - 0.1, by0 - EYE, zB], [0.08, 0.10, 0.13, 1]);
          var rodC = [0.20, 0.22, 0.26, 1];
          quad(solid, [lB + bx0 + 0.4, by1, zB], [lB + bx0 + 0.52, by1, zB], [lB + bx0 + 0.52, 5.35 - EYE, zB], [lB + bx0 + 0.4, 5.35 - EYE, zB], rodC);
          quad(solid, [lB + bx1 - 0.52, by1, zB], [lB + bx1 - 0.4, by1, zB], [lB + bx1 - 0.4, 5.35 - EYE, zB], [lB + bx1 - 0.52, 5.35 - EYE, zB], rodC);
        }
      }
      // 屏蔽门上方站名条带（沿站台每 10m 重复，行车与停靠时均可见）
      for (var sA0 = sK - 50; sA0 < sK + 58; sA0 += 10) {
        var sA = sA0, sB = sA0 + 8;
        if (sB < 1 || sA > MAXD - 4) continue;
        var a0 = Math.max(0, sA), b0 = Math.min(MAXD - 2, sB);
        if (b0 - a0 < 2) continue;
        var f1 = frameAt(a0), f2 = frameAt(b0);
        if (f1 && f2) {
          var xS = 2.45, y0s = 3.14, y1s = 3.90, dz1 = -a0, dz2 = -b0;
          tquad(stex, [f1.lat + xS, y1s - EYE, dz1], [f2.lat + xS, y1s - EYE, dz2], [f2.lat + xS, y0s - EYE, dz2], [f1.lat + xS, y0s - EYE, dz1], 1, 0, 0, 0, 0, 1, 1, 1);
        }
      }
      // 乘客（按该站等候人数）
      var nm = line.stations[k]; var wcount = st.waitCount(nm) || 0;
      var rnd = rng(hashStr(cityId + '|' + nm));
      var count = clamp(5 + Math.floor(wcount / 110) + (rnd() * 4 | 0), 5, 26);
      for (var pc = 0; pc < count; pc++) {
        var pd = sK + (rnd() * 2 - 1) * (PL - 9);
        if (pd < 2 || pd > MAXD - 6) continue;
        var fp = frameAt(pd); if (!fp) continue;
        var pxo = 3.35 + rnd() * (elevS ? 4.9 : 1.55);
        var pv = (rnd() * 4) | 0, ptex = passTex(st, pv);
        var pw = 0.62, ph = 1.62, zP = -pd, xP = fp.lat + pxo, yB = 1.03;
        var flip = rnd() < 0.5;
        if (flip) tquad(ptex, [xP + pw / 2, yB + ph - EYE, zP], [xP - pw / 2, yB + ph - EYE, zP], [xP - pw / 2, yB - EYE, zP], [xP + pw / 2, yB - EYE, zP], 0, 0, 1, 0, 1, 1, 0, 1);
        else tquad(ptex, [xP - pw / 2, yB + ph - EYE, zP], [xP + pw / 2, yB + ph - EYE, zP], [xP + pw / 2, yB - EYE, zP], [xP - pw / 2, yB - EYE, zP], 0, 0, 1, 0, 1, 1, 0, 1);
      }
    }

    // —— 高架远景楼群（只在高架段；按沿线绝对里程布置，随车流动）——
    for (var bdAbs = Math.ceil((st.s + 48) / 46) * 46; bdAbs < st.s + MAXD; bdAbs += 46) {
      var dRel = bdAbs - st.s;
      var arcB = arc + dir * dRel / 1000;
      if (!elevAtArc(st, clamp(arcB, 0, gL.total))) continue;
      var rb = rng(hashStr(st.lineId + '|b|' + bdAbs));
      for (var side = 0; side < 2; side++) {
        var latB = (side ? 1 : -1) * (26 + rb() * 38);
        var bw = 11 + rb() * 14, bh = 15 + rb() * 38;
        var texB = bldTex(st, (rb() * 4) | 0);
        var zB2 = -(dRel + rb() * 22);
        tquad(texB, [latB - bw / 2, bh - EYE - 5, zB2], [latB + bw / 2, bh - EYE - 5, zB2], [latB + bw / 2, 0 - EYE - 5, zB2], [latB - bw / 2, 0 - EYE - 5, zB2], 0, 0, 1, 0, 1, 1, 0, 1);
      }
    }

    var mvp = persp(66 * Math.PI / 180, W / Math.max(1, H), 0.15, 720);
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
    drawVerts(st.G, mvp, solid, null, fogCol, fogK);
    for (var bi = 0; bi < texBatches.length; bi++) {
      var tb = texBatches[bi]; if (tb.tex.alphaTest) continue;
      drawVerts(st.G, mvp, tb.verts, tb.tex, fogCol, fogK);
    }
    for (var bj = 0; bj < texBatches.length; bj++) {
      var tb2 = texBatches[bj]; if (!tb2.tex.alphaTest) continue;
      drawVerts(st.G, mvp, tb2.verts, tb2.tex, fogCol, fogK * 0.9);
    }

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
    _state: function () { return S ? { lineId: S.lineId, dir: S.dir, s: S.s, v: S.v, nextStop: S.nextStop, dRem: S.dRem, doorOpen: S.doorOpen, stops: S.stops.slice(), sessionScore: S.sessionScore, resultOpen: S.resultOpen, active: S.active, limitKmh: S.limitKmh, control: S.control, elev: elevAtArc(S, S.arcCur), arc: S.arcCur } : null; },
    _warp: function (sM, vv) { if (!S) return; S.s = Math.max(0, sM); S.arcCur = clamp(S.arc0 + S.dir * S.s / 1000, 0, S.gL.total); if (vv != null) S.v = vv; S._readyMsg = false; S._overshootMsg = false; },
    _step: function (dt) { if (S) stepSim(S, dt); },
    _debug: function () { return S ? { elev: elevAtArc(S, S.arcCur), arc: S.arcCur, v: S.v, s: S.s } : null; }
  };
})();
