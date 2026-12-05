/* CAD playground for the background of the page.
 *  - Left-click empty background  -> Sketch wheel (Line, Centerline, Circle, 3-Point Arc, Rectangle, Point, Undo, Clear)
 *  - Middle-click empty background -> Assembly wheel (Rotate, Spin, Explode, Isometric, Front, Top, Right, Zoom to Fit)
 *    Hold the button and flick toward a tool to pick it (like SolidWorks mouse gestures), or just click a tool.
 *  - The sketch lives on a canvas behind the page; the cube floats behind the page and lifts above
 *    everything while you control it.
 */
(function(){
  'use strict';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(/[?&]motion=1\b/.test(location.search)) reduce = false;
  var BLUE = '#1565ff', ORANGE = '#ff8a00', INK = '#141b26';
  function clamp(v, a, b){ return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t){ return a + (b - a) * t; }
  function dist(a, b){ return Math.hypot(a.x - b.x, a.y - b.y); }
  function el(tag, cls, html){ var e = document.createElement(tag); if(cls) e.className = cls; if(html != null) e.innerHTML = html; return e; }

  // ------------------------------------------------------------------ icons
  function svg(p){ return '<svg viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; }
  var IC = {
    line:   svg('<path d="M4 19 L20 5"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>'),
    center: svg('<path d="M3 12h5M10 12h1.5M13.5 12h1.5M17 12h4"/>'),
    circle: svg('<circle cx="12" cy="12" r="8"/><path d="M12 11v2M11 12h2"/>'),
    arc:    svg('<path d="M4 17 A9 9 0 0 1 20 17"/><circle cx="4" cy="17" r="1.6"/><circle cx="20" cy="17" r="1.6"/><circle cx="12" cy="8" r="1.2"/>'),
    rect:   svg('<rect x="4" y="6" width="16" height="12"/>'),
    point:  svg('<circle cx="12" cy="12" r="2.2"/><path d="M12 4v4M12 16v4M4 12h4M16 12h4"/>'),
    undo:   svg('<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -6)"/>'),
    clear:  svg('<path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/>'),
    rotate: svg('<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>'),
    spin:   svg('<ellipse cx="12" cy="12" rx="9" ry="4"/><path d="M12 3v18"/><path d="M18 9.5l2.6-.3-.9 2.4"/>'),
    explode:svg('<rect x="9" y="9" width="6" height="6"/><path d="M4 4l3 3M20 4l-3 3M4 20l3-3M20 20l-3-3"/>'),
    iso:    svg('<path d="M12 3 20 7.5v9L12 21 4 16.5v-9z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/>'),
    front:  svg('<rect x="5" y="5" width="14" height="14"/><path d="M10 9h4M10 9v6M10 12h3"/>'),
    top:    svg('<path d="M4 9 12 5l8 4-8 4z"/><path d="M4 9v6l8 4 8-4V9"/>'),
    right:  svg('<path d="M8 4l10 4v12L8 16z"/><path d="M8 4v12"/>'),
    zoom:   svg('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5"/>')
  };
  var WHEELS = {
    sketch: [
      ['line','Line'], ['arc','3-Point Arc'], ['circle','Circle'], ['rect','Corner Rectangle'],
      ['center','Centerline'], ['point','Point'], ['clear','Clear Sketch'], ['undo','Undo']
    ],
    assembly: [
      ['rotate','Rotate View'], ['iso','Isometric'], ['spin','Spin'], ['top','Top'],
      ['explode','Exploded View'], ['front','Front'], ['zoom','Zoom to Fit'], ['right','Right']
    ]
  };

  // ------------------------------------------------------------------ what counts as "empty background"
  var EMPTY_CLS = ['wrap','xh-layer','hero-grid','xh-front','xhero','xh-pin','xh-spacer','sec-head','sec-rule'];
  function isEmpty(t){
    if(!t || t.nodeType !== 1) return false;
    if(t.closest('a,button,input,textarea,select,label,summary,[role=button],[contenteditable],.modal,.topbar,.cad-wheel,.cad-status,.cad-cube-wrap,.titleblock,.band')) return false;
    var tag = t.tagName;
    if(tag === 'HTML' || tag === 'BODY' || tag === 'MAIN' || tag === 'SECTION' || tag === 'FOOTER') return true;
    for(var i = 0; i < EMPTY_CLS.length; i++) if(t.classList.contains(EMPTY_CLS[i])) return true;
    return false;
  }

  // ------------------------------------------------------------------ canvas
  var cv = el('canvas'); cv.id = 'sketch-layer'; cv.setAttribute('aria-hidden', 'true');
  document.body.insertBefore(cv, document.body.firstChild);
  var ctx = cv.getContext('2d'), DPR = 1, W = 0, H = 0, dirty = true;
  function resize(){
    DPR = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); dirty = true;
  }
  resize(); addEventListener('resize', resize);
  addEventListener('scroll', function(){ dirty = true; }, {passive:true});

  // shapes are stored in page coordinates so they scroll with the page
  var shapes = [], tool = null, pts = [], hover = null, snapPt = null, inference = '';
  function pagePt(e){ return {x: e.clientX + scrollX, y: e.clientY + scrollY}; }

  function snap(p){
    snapPt = null; var best = 11;
    shapes.forEach(function(s){
      var cand = [];
      if(s.t === 'line' || s.t === 'center'){ cand.push(s.a, s.b); }
      else if(s.t === 'circle'){ cand.push(s.c); }
      else if(s.t === 'arc'){ cand.push(s.a, s.b); }
      else if(s.t === 'rect'){ cand.push(s.a, s.b, {x:s.a.x, y:s.b.y}, {x:s.b.x, y:s.a.y}); }
      else if(s.t === 'point'){ cand.push(s.p); }
      cand.forEach(function(c){ var d = dist(c, p); if(d < best){ best = d; snapPt = c; } });
    });
    if(pts.length && !snapPt && (tool === 'line' || tool === 'center')){        // horizontal / vertical inference
      var a = pts[pts.length - 1], dx = p.x - a.x, dy = p.y - a.y;
      inference = '';
      if(Math.abs(dy) < 6 && Math.abs(dx) > 12){ p = {x:p.x, y:a.y}; inference = 'H'; }
      else if(Math.abs(dx) < 6 && Math.abs(dy) > 12){ p = {x:a.x, y:p.y}; inference = 'V'; }
      return p;
    }
    inference = '';
    return snapPt ? {x:snapPt.x, y:snapPt.y} : p;
  }

  function circleFrom3(a, b, c){
    var d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if(Math.abs(d) < 1e-6) return null;
    var ux = ((a.x*a.x + a.y*a.y) * (b.y - c.y) + (b.x*b.x + b.y*b.y) * (c.y - a.y) + (c.x*c.x + c.y*c.y) * (a.y - b.y)) / d;
    var uy = ((a.x*a.x + a.y*a.y) * (c.x - b.x) + (b.x*b.x + b.y*b.y) * (a.x - c.x) + (c.x*c.x + c.y*c.y) * (b.x - a.x)) / d;
    return {x:ux, y:uy, r:Math.hypot(a.x - ux, a.y - uy)};
  }
  function arcPath(c, a, b, m){
    var a1 = Math.atan2(a.y - c.y, a.x - c.x), a2 = Math.atan2(b.y - c.y, b.x - c.x), am = Math.atan2(m.y - c.y, m.x - c.x);
    function norm(x){ while(x < 0) x += Math.PI * 2; while(x >= Math.PI * 2) x -= Math.PI * 2; return x; }
    var ccw = !(norm(am - a1) < norm(a2 - a1));     // does the arc a1->a2 (clockwise in screen space) pass through m?
    ctx.arc(c.x, c.y, c.r, a1, a2, ccw);
  }
  function mm(px){ return (px / 4).toFixed(1); }
  function label(txt, x, y){
    ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
    var w = ctx.measureText(txt).width + 10;
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(x - w / 2, y - 9, w, 18);
    ctx.strokeStyle = BLUE; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2 + .5, y - 8.5, w - 1, 17);
    ctx.fillStyle = BLUE; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x, y + .5);
  }
  function dot(p, col, r){ ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p.x, p.y, r || 2.6, 0, Math.PI * 2); ctx.fill(); }

  function drawShape(s, preview){
    ctx.strokeStyle = preview ? ORANGE : BLUE; ctx.lineWidth = preview ? 1.6 : 1.8;
    ctx.setLineDash(s.t === 'center' ? [14, 5, 3, 5] : []);
    ctx.beginPath();
    if(s.t === 'line' || s.t === 'center'){ ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); ctx.stroke(); dot(s.a, ctx.strokeStyle); dot(s.b, ctx.strokeStyle); }
    else if(s.t === 'circle'){ ctx.arc(s.c.x, s.c.y, s.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); dot(s.c, ctx.strokeStyle, 2); }
    else if(s.t === 'arc'){ var c = circleFrom3(s.a, s.m, s.b);
      if(c){ arcPath(c, s.a, s.b, s.m); } else { ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); }
      ctx.stroke(); dot(s.a, ctx.strokeStyle); dot(s.b, ctx.strokeStyle); }
    else if(s.t === 'rect'){ ctx.rect(s.a.x, s.a.y, s.b.x - s.a.x, s.b.y - s.a.y); ctx.stroke(); }
    else if(s.t === 'point'){ ctx.setLineDash([]); dot(s.p, ctx.strokeStyle, 3.2); }
    ctx.setLineDash([]);
  }

  function render(){
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.translate(-scrollX, -scrollY);
    shapes.forEach(function(s){ drawShape(s, false); });
    if(tool && hover && pts.length){
      var a = pts[0], b = hover;
      if(tool === 'line' || tool === 'center'){
        var L = pts[pts.length - 1];
        drawShape({t:tool, a:L, b:b}, true);
        label(mm(dist(L, b)) + ' mm', (L.x + b.x) / 2, (L.y + b.y) / 2 - 16);
        if(inference){ label(inference === 'H' ? '— H' : '| V', b.x + 26, b.y + 18); }
      } else if(tool === 'circle'){
        drawShape({t:'circle', c:a, r:dist(a, b)}, true);
        ctx.strokeStyle = ORANGE; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
        label('R ' + mm(dist(a, b)), (a.x + b.x) / 2, (a.y + b.y) / 2 - 14);
      } else if(tool === 'rect'){
        drawShape({t:'rect', a:a, b:b}, true);
        label(mm(Math.abs(b.x - a.x)) + ' × ' + mm(Math.abs(b.y - a.y)), (a.x + b.x) / 2, Math.min(a.y, b.y) - 14);
      } else if(tool === 'arc'){
        if(pts.length === 1){ drawShape({t:'line', a:a, b:b}, true); }
        else { drawShape({t:'arc', a:pts[0], b:pts[1], m:b}, true);
          var c3 = circleFrom3(pts[0], b, pts[1]); if(c3) label('R ' + mm(c3.r), b.x, b.y - 20); }
      }
    }
    if(tool && hover){
      if(snapPt){ ctx.strokeStyle = ORANGE; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(snapPt.x, snapPt.y, 6, 0, Math.PI * 2); ctx.stroke(); }
      dot(hover, tool === 'point' ? BLUE : ORANGE, 2);
    }
  }
  function loop(){
    requestAnimationFrame(loop);
    if(dirty){ dirty = false; render(); }
    tickCube();
  }

  // ------------------------------------------------------------------ status pill
  var status = el('div', 'cad-status');
  document.body.appendChild(status);
  var NAMES = {line:'Line', center:'Centerline', circle:'Circle', arc:'3-Point Arc', rect:'Corner Rectangle', point:'Point', rotate:'Rotate View'};
  var used = false;
  function setStatus(){
    if(tool){
      status.innerHTML = '<span>' + (tool === 'rotate' ? 'Assembly' : 'Sketch') + ' › <b>' + NAMES[tool] + '</b></span>' +
        '<span class="k">' + (tool === 'rotate' ? 'Drag empty space · ' : 'Right-click ends · ') + 'Esc exits</span><button type="button">Exit</button>';
      status.querySelector('button').onclick = function(){ setTool(null); };
      status.classList.remove('hide');
    } else if(!used){
      status.innerHTML = '<span><b>CAD</b> Click empty space: Sketch</span><span class="k">Middle-click: Assembly</span>';
      status.classList.remove('hide');
    } else {
      status.classList.add('hide');
    }
  }
  setStatus();
  if(!used) setTimeout(function(){ if(!tool){ used = true; setStatus(); } }, 12000);

  function setTool(t){
    tool = t; pts = []; hover = null; snapPt = null; dirty = true;
    document.body.classList.toggle('cad-drawing', !!t && t !== 'rotate');
    document.body.classList.toggle('cad-rotating', t === 'rotate');
    if(t === 'rotate') lift(true); else if(!zoomed) scheduleDrop();
    setStatus();
  }

  // ------------------------------------------------------------------ gesture wheel
  var wheel = el('div', 'cad-wheel'), ring = el('div', 'ring'), hub = el('button', 'hub'), tip = el('div', 'tip');
  hub.type = 'button';
  wheel.appendChild(ring); wheel.appendChild(hub); wheel.appendChild(tip);
  document.body.appendChild(wheel);
  var wheelKind = null, secs = [], hot = -1, origin = null, gesture = false;

  function buildWheel(kind){
    wheelKind = kind;
    secs.forEach(function(b){ b.remove(); }); secs = [];
    WHEELS[kind].forEach(function(it, i){
      var a = -Math.PI / 2 + i * Math.PI * 2 / 8, b = el('button', 'sec', IC[it[0]]);
      b.type = 'button'; b.setAttribute('aria-label', it[1]); b.dataset.id = it[0];
      b.style.transform = 'translate(' + (Math.cos(a) * 92).toFixed(1) + 'px,' + (Math.sin(a) * 92).toFixed(1) + 'px)';
      b.style.left = '50%'; b.style.top = '50%';
      b.addEventListener('mouseenter', function(){ setHot(i); });
      b.addEventListener('mouseleave', function(){ setHot(-1); });
      b.addEventListener('click', function(ev){ ev.stopPropagation(); pick(i); });
      if(tool === it[0]) b.classList.add('act');
      wheel.appendChild(b); secs.push(b);
    });
    hub.innerHTML = '<b>' + (kind === 'sketch' ? 'Sketch' : 'Assembly') + '</b><i>⇄ ' + (kind === 'sketch' ? 'Assembly' : 'Sketch') + '</i>';
    hub.setAttribute('aria-label', 'Switch to ' + (kind === 'sketch' ? 'assembly' : 'sketch') + ' tools');
  }
  function setHot(i){
    hot = i;
    secs.forEach(function(b, j){ b.classList.toggle('hot', j === i); });
    if(i >= 0){ tip.textContent = WHEELS[wheelKind][i][1]; tip.classList.add('on'); } else tip.classList.remove('on');
  }
  function openWheel(kind, x, y){
    used = true;
    buildWheel(kind); setHot(-1);
    x = clamp(x, 130, innerWidth - 130); y = clamp(y, 130, innerHeight - 150);
    wheel.style.left = x + 'px'; wheel.style.top = y + 'px';
    origin = {x:x, y:y};
    wheel.classList.add('on');
    setStatus();
  }
  function closeWheel(){ wheel.classList.remove('on'); setHot(-1); gesture = false; }
  hub.addEventListener('click', function(ev){ ev.stopPropagation(); buildWheel(wheelKind === 'sketch' ? 'assembly' : 'sketch'); setHot(-1); });

  function pick(i){
    var id = WHEELS[wheelKind][i][0];
    closeWheel();
    if(wheelKind === 'sketch'){
      if(id === 'undo'){ shapes.pop(); dirty = true; return; }
      if(id === 'clear'){ shapes = []; pts = []; dirty = true; return; }
      setTool(id);
    } else {
      assembly(id);
    }
  }

  // ------------------------------------------------------------------ pointer handling
  var drag = null;
  document.addEventListener('pointerdown', function(e){
    if(wheel.classList.contains('on') && !wheel.contains(e.target)){ closeWheel(); if(e.button !== 1) { e.preventDefault(); return; } }
    if(wheel.contains(e.target)) return;
    if(cubeWrap.contains(e.target) && cubeWrap.classList.contains('lift')){      // drag the lifted cube directly
      e.preventDefault(); drag = {x:e.clientX, y:e.clientY}; lift(true); return;
    }
    var empty = isEmpty(e.target);
    if(e.button === 1 && empty){ e.preventDefault(); openWheel('assembly', e.clientX, e.clientY); gesture = true; return; }
    if(e.button === 2) return;
    if(e.button !== 0 || !empty) return;
    if(tool === 'rotate'){ e.preventDefault(); drag = {x:e.clientX, y:e.clientY}; lift(true); return; }
    if(tool){ e.preventDefault(); sketchClick(e); return; }
    e.preventDefault(); openWheel('sketch', e.clientX, e.clientY); gesture = true;
  });
  document.addEventListener('mousedown', function(e){ if(e.button === 1 && isEmpty(e.target)) e.preventDefault(); });   // no autoscroll
  document.addEventListener('auxclick', function(e){ if(e.button === 1 && isEmpty(e.target)) e.preventDefault(); });

  document.addEventListener('pointermove', function(e){
    if(gesture && origin){                          // flick toward a tool while holding the button
      var dx = e.clientX - origin.x, dy = e.clientY - origin.y;
      if(Math.hypot(dx, dy) > 34){
        var a = Math.atan2(dy, dx) + Math.PI / 2; if(a < 0) a += Math.PI * 2;
        setHot(Math.round(a / (Math.PI / 4)) % 8);
      }
    }
    if(drag){
      var ddx = e.clientX - drag.x, ddy = e.clientY - drag.y; drag = {x:e.clientX, y:e.clientY};
      cube.ry += ddx * 0.5; cube.rx -= ddy * 0.5; cube.vy = ddx * 0.5; cube.vx = -ddy * 0.5; cube.target = null;
      lift(true);
    }
    if(tool && tool !== 'rotate'){ hover = snap(pagePt(e)); dirty = true; }
  });
  document.addEventListener('pointerup', function(e){
    if(gesture){
      gesture = false;
      if(hot >= 0 && origin && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 34){ pick(hot); }
    }
    if(drag){ drag = null; scheduleDrop(); }
  });
  document.addEventListener('contextmenu', function(e){
    if(tool && tool !== 'rotate' && pts.length){ e.preventDefault(); pts = []; dirty = true; }
  });
  document.addEventListener('dblclick', function(e){ if(tool === 'line' || tool === 'center'){ pts = []; dirty = true; } });
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){
      if(wheel.classList.contains('on')) closeWheel();
      else if(pts.length){ pts = []; dirty = true; }
      else if(tool) setTool(null);
      else if(zoomed) assembly('zoom');
    }
    if((e.ctrlKey || e.metaKey) && e.key === 'z' && shapes.length && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)){ shapes.pop(); dirty = true; }
  });

  function sketchClick(e){
    var p = snap(pagePt(e));
    if(tool === 'point'){ shapes.push({t:'point', p:p}); dirty = true; return; }
    if(tool === 'line' || tool === 'center'){
      if(pts.length){
        var a = pts[pts.length - 1];
        if(dist(a, p) > 2){ shapes.push({t:tool, a:a, b:p}); }
        if(pts.length > 1 && dist(p, pts[0]) < 3){ pts = []; dirty = true; return; }   // closed the loop
        pts.push(p);
      } else pts.push(p);
      dirty = true; return;
    }
    if(tool === 'circle'){
      if(!pts.length){ pts.push(p); } else { var r = dist(pts[0], p); if(r > 2) shapes.push({t:'circle', c:pts[0], r:r}); pts = []; }
      dirty = true; return;
    }
    if(tool === 'rect'){
      if(!pts.length){ pts.push(p); } else { if(dist(pts[0], p) > 2) shapes.push({t:'rect', a:pts[0], b:p}); pts = []; }
      dirty = true; return;
    }
    if(tool === 'arc'){
      if(pts.length < 2){ pts.push(p); } else { shapes.push({t:'arc', a:pts[0], b:pts[1], m:p}); pts = []; }
      dirty = true;
    }
  }

  // ------------------------------------------------------------------ cube
  var FACES = [
    ['front', 'Front', 'MAKAPAKA', '55286A · 55288A', true],
    ['back',  'Back',  '2024',     'VEX Robotics World Champions', true],
    ['right', 'Right', 'CODE',     'C / C++ · USACO'],
    ['left',  'Left',  'X. JIN',   'Pittsburgh · Shanghai'],
    ['top',   'Top',   'CAD',      'SolidWorks · Fusion'],
    ['bottom','Bottom','CIRCUITS', 'KiCad · Fritzing · ESP32']
  ];
  var BASE = {front:'', back:'rotateY(180deg)', right:'rotateY(90deg)', left:'rotateY(-90deg)', top:'rotateX(90deg)', bottom:'rotateX(-90deg)'};
  var cubeWrap = el('div', 'cad-cube-wrap'), cubeEl = el('div', 'cad-cube'), faceEls = [];
  cubeWrap.setAttribute('aria-hidden', 'true');
  FACES.forEach(function(f){
    var d = el('div', 'face' + (f[4] ? ' accent' : ''), '<span class="vn">' + f[1].toUpperCase() + '</span><span class="big">' + f[2] + '</span><span class="sm">' + f[3] + '</span>');
    d.dataset.f = f[0]; cubeEl.appendChild(d); faceEls.push(d);
  });
  cubeWrap.appendChild(cubeEl); document.body.appendChild(cubeWrap);

  var cube = {rx:-24, ry:35, vx:0, vy:reduce ? 0 : 0.18, spin:false, explode:0, exTarget:0, target:null};
  var lifted = false, zoomed = false, dropT = null;

  function lift(on){
    if(dropT){ clearTimeout(dropT); dropT = null; }
    lifted = on; cubeWrap.classList.toggle('lift', on);
    if(on && !zoomed) cubeWrap.style.transform = 'scale(1.3)';
    if(!on){ cubeWrap.style.transform = ''; }
  }
  function scheduleDrop(){
    if(dropT) clearTimeout(dropT);
    dropT = setTimeout(function(){ if(tool !== 'rotate' && !zoomed && !drag && !cube.spin) lift(false); }, 3500);
  }
  function viewTo(rx, ry){
    // go the short way round
    var cy = ((cube.ry % 360) + 360) % 360, d = ((ry - cy + 540) % 360) - 180;
    cube.target = {rx:rx, ry:cube.ry + d}; cube.vx = cube.vy = 0; cube.spin = false;
  }
  function assembly(id){
    lift(true);
    if(id === 'rotate'){ setTool(tool === 'rotate' ? null : 'rotate'); return; }
    if(id === 'spin'){ cube.spin = !cube.spin; cube.target = null; if(!cube.spin){ cube.vy = 0.18; scheduleDrop(); } return; }
    if(id === 'explode'){ cube.exTarget = cube.exTarget ? 0 : 1; }
    if(id === 'iso')   viewTo(-35.26, 45);
    if(id === 'front') viewTo(0, 0);
    if(id === 'top')   viewTo(-90, 0);
    if(id === 'right') viewTo(0, -90);
    if(id === 'zoom'){
      zoomed = !zoomed;
      if(zoomed){
        cubeWrap.style.transform = '';
        var r = cubeWrap.getBoundingClientRect();
        var s = clamp(Math.min(innerWidth, innerHeight) * 0.42 / r.width, 1.6, 3.2);
        cubeWrap.style.transform = 'translate(' + (innerWidth / 2 - (r.left + r.width / 2)).toFixed(0) + 'px,' +
          (innerHeight / 2 - (r.top + r.height / 2)).toFixed(0) + 'px) scale(' + s.toFixed(2) + ')';
      } else { cubeWrap.style.transform = 'scale(1.3)'; }
    }
    scheduleDrop();
  }

  var lastT = performance.now();
  function tickCube(){
    var now = performance.now(), dt = Math.min(50, now - lastT) / 16.67; lastT = now;
    if(cube.target){
      var k = reduce ? 1 : 1 - Math.pow(0.86, dt);
      cube.rx = lerp(cube.rx, cube.target.rx, k); cube.ry = lerp(cube.ry, cube.target.ry, k);
      if(Math.abs(cube.rx - cube.target.rx) < 0.05 && Math.abs(cube.ry - cube.target.ry) < 0.05) cube.target = null;
    } else if(!drag){
      if(cube.spin){ cube.vy = lerp(cube.vy, 6, 0.05 * dt); }
      else if(lifted){ cube.vx *= Math.pow(0.94, dt); cube.vy *= Math.pow(0.94, dt); }    // inertia after a drag
      else if(!reduce){ cube.vy = lerp(cube.vy, 0.18, 0.02 * dt); cube.vx = lerp(cube.vx, 0, 0.05 * dt); }
      cube.rx += cube.vx * dt; cube.ry += cube.vy * dt;
    }
    cube.explode = lerp(cube.explode, cube.exTarget, reduce ? 1 : 1 - Math.pow(0.88, dt));
    var half = cubeWrap.offsetWidth / 2, push = half + cube.explode * half * 0.9;
    cubeEl.style.transform = 'translateZ(-' + half + 'px) rotateX(' + cube.rx.toFixed(2) + 'deg) rotateY(' + cube.ry.toFixed(2) + 'deg)';
    for(var i = 0; i < faceEls.length; i++){
      faceEls[i].style.transform = BASE[faceEls[i].dataset.f] + ' translateZ(' + push.toFixed(1) + 'px)';
    }
  }
  requestAnimationFrame(loop);
})();
