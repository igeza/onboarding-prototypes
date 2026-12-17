/* Smart Agents canvas behaviour — prototype-local. */
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const stage = $('[data-ag-stage]'), svg = $('[data-ag-wires]'), val = $('[data-ag-zoomval]');
  let z = 100;
  let barEl = null;   /* the floating action bar on the selected step or node */

  /* ---- connectors: drawn from the real node positions, so collapsing a node reflows them ---- */
  const N = id => $('[data-node="' + id + '"]');
  function box(el) {
    const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect(), k = z / 100;
    return { l: (r.left - s.left) / k, r: (r.right - s.left) / k, t: (r.top - s.top) / k, b: (r.bottom - s.top) / k, cx: (r.left + r.width / 2 - s.left) / k, cy: (r.top + r.height / 2 - s.top) / k };
  }
  function link(a, b) {
    const A = box(N(a)), B = box(N(b)), y1 = A.b, y2 = B.t, d = y2 - y1;
    /* the target sits above the source (an exit that rejoins a step beside an earlier one): out of the side, then up into the bottom of the target */
    if (B.b < A.t - 4 && (B.cx < A.l - 20 || B.cx > A.r + 20)) {
      const sx = B.cx < A.l ? -1 : 1, x1 = sx < 0 ? A.l : A.r, y = A.cy, r = Math.min(12, Math.abs(x1 - B.cx) / 2, (y - B.b) / 2);
      return { mx: (x1 + B.cx) / 2, my: y, d: 'M' + x1 + ' ' + y + 'H' + (B.cx - sx * r) + 'Q' + B.cx + ' ' + y + ' ' + B.cx + ' ' + (y - r) + 'V' + B.b };
    }
    /* side by side (the "No" branch): one horizontal line across */
    const vlo = Math.max(A.t, B.t) + 8, vhi = Math.min(A.b, B.b) - 8;
    if (vlo <= vhi && (B.l >= A.r || A.l >= B.r)) { const y = Math.min(vhi, Math.max(vlo, (A.b - A.t <= B.b - B.t) ? A.cy : B.cy)), x1 = B.l >= A.r ? A.r : A.l, x2 = B.l >= A.r ? B.l : B.r; return { d: 'M' + x1 + ' ' + y + 'H' + x2, mx: (x1 + x2) / 2, my: y }; }
    /* straight where possible: if the two nodes overlap horizontally, run one vertical line through the overlap */
    { const lo = Math.max(A.l, B.l) + 16, hi = Math.min(A.r, B.r) - 16;
      const branch = Math.abs(A.cx - B.cx) > 24 && edges.some(e => e.a === a && e.b === b && e.label) && edges.filter(e => e.a === a && e.label).length > 1;   /* the paths out of a Yes/No or Condition met/Timeout step leave from its centre and bend, even when the target sits partly below it */
      if (lo <= hi && !branch) { const x = Math.abs(A.cx - B.cx) <= 6 ? (A.cx + B.cx) / 2 : Math.min(hi, Math.max(lo, A.cx)); return { d: 'M' + x + ' ' + y1 + 'V' + y2, mx: x, my: (y1 + y2) / 2 }; } }
    /* otherwise: down, across, down (two bends with rounded corners). Lines merging into one node bend just above it, so they join together. */
    const x1 = A.cx, x2 = B.cx, sx = x2 > x1 ? 1 : -1;
    const merging = edges.filter(e => e.b === b && !e.loop && !isBack(e) && !e.hidden).length > 1;
    const ym = merging ? y2 - 36 : y1 + d / 2;
    const r = Math.max(0, Math.min(12, Math.abs(x2 - x1) / 2, ym - y1, y2 - ym));
    return { mx: (x1 + x2) / 2, my: ym, d: 'M' + x1 + ' ' + y1 + 'V' + (ym - r) + 'Q' + x1 + ' ' + ym + ' ' + (x1 + sx * r) + ' ' + ym + 'H' + (x2 - sx * r) + 'Q' + x2 + ' ' + ym + ' ' + x2 + ' ' + (ym + r) + 'V' + y2 };
  }
  /* the workflow's connections: what the chart draws AND what the inspector lists */
  const edges = (JSON.parse(($('[data-ag-flow]').dataset.edges) || 'null') || [['t1', 'onb'], ['onb', 'w1'], ['w1', 'n', '', 'met'], ['w1', 'r1', '', 'timeout']])   /* a screen can set its own with data-edges on the flow */
    .map(e => ({ a: e[0], b: e[1], loop: e[2] === 'loop', hidden: e[2] === 'hidden', back: e[2] === 'back', label: e[3] || '' }));   /* hidden: a real connection that is listed but not drawn; label: Yes / No out of a condition */
  const EXITS = { met: 'Condition met', timeout: 'Timeout', limit: 'Timeout' };   /* the two exits of a Wait until */
  const labTxt = (l, n) => {
    return EXITS[l] || l.charAt(0).toUpperCase() + l.slice(1);
  };
  const chipIcon = (l, n) => labHtml(l, n).replace(/(<\/svg>)(.*)$/, '$1<span class="ag-sr">$2</span>');   /* panel chips: icon only, text kept for screen readers */
  const labHtml = (l, n) => (EXITS[l] ? '<svg class="rmx-icon" aria-hidden="true"><use href="#' + (l === 'met' ? 'check' : l === 'limit' ? 'close' : 'hourglass') + '"></use></svg>' : '') + labTxt(l, n);   /* Done: a check mark; Timed out: a clock */
  /* a connection is a loop-back when its target already leads to its source (Remind prospect -> the condition that sent it) */
  function isBack(e) {
    if (e.loop || e.hidden) return false;
    const seen = new Set(), q = [e.b], k = edges.indexOf(e);   /* only the connections made before this one count, so of two lines in a cycle the later one is the loop-back */
    while (q.length) { const x = q.pop(); if (x === e.a) return true; if (seen.has(x)) continue; seen.add(x); edges.forEach((f, i) => { if (i < k && !f.loop && !f.hidden && f.a === x) q.push(f.b); }); }
    return false;
  }
  const labels = document.createElement('div'); labels.className = 'ag-labels'; labels.setAttribute('aria-hidden', 'true'); svg.after(labels);
  function draw() {
    let lab = '';
    let d = edges.map(e => {
      if (e.hidden) return '';
      if (isBack(e)) {
        const O = box(N(e.a)), T = box(N(e.b)), r = 12, mx0 = N(e.a).dataset.max, txt = +mx0 > 0 ? (N(e.a).classList.contains('ag-node--waituntil') ? 'repeat up to ' : 'up to ') + (+mx0) + ' times' : 'repeat';
        if (O.t > T.b - 8) {   /* the source is below its target: out of its right side, up the right, into the target's right side */
          const xr = Math.max(O.r, T.r) + 32, y1 = O.cy, y2 = T.cy;
          lab += '<span class="ag-edgelabel rmx-type-label-s-regular" style="left:' + xr + 'px;top:' + (y1 + y2) / 2 + 'px">' + txt + '</span>';
          return '<path d="M' + O.r + ' ' + y1 + 'H' + (xr - r) + 'Q' + xr + ' ' + y1 + ' ' + xr + ' ' + (y1 - r) + 'V' + (y2 + r) + 'Q' + xr + ' ' + y2 + ' ' + (xr - r) + ' ' + y2 + 'H' + T.r + '"/>';
        }
        const x1 = O.cx, x2 = T.r - 28, yt = Math.min(O.t, T.t) - 26, mx = (x1 + x2) / 2;
        lab += '<span class="ag-edgelabel rmx-type-label-s-regular" style="left:' + mx + 'px;top:' + yt + 'px">' + txt + '</span>';
        return '<path d="M' + x1 + ' ' + O.t + 'V' + (yt + r) + 'Q' + x1 + ' ' + yt + ' ' + (x1 - r) + ' ' + yt + 'H' + (x2 + r) + 'Q' + x2 + ' ' + yt + ' ' + x2 + ' ' + (yt + r) + 'V' + T.t + '"/>';
      }
      if (!e.loop) { const L = link(e.a, e.b); if (e.label) lab += '<span class="ag-edgelabel' + (EXITS[e.label] ? ' ag-edgelabel--exit' : '') + ' rmx-type-label-s-regular" style="left:' + L.mx + 'px;top:' + L.my + 'px">' + labHtml(e.label, N(e.a)) + '</span>'; return '<path d="' + L.d + '"/>'; }
      const O = box(N(e.a)), T = box(N(e.b));   /* the dashed loop from the checklist round to the closing trigger */
      const y0 = O.t + Math.min(252, (O.b - O.t) / 2), r = 12;   /* out of the checklist, left, down, back in: two rounded bends */
      return '<path d="M' + O.l + ' ' + y0 + 'H' + (13 + r) + 'Q13 ' + y0 + ' 13 ' + (y0 + r) + 'V' + (T.cy - r) + 'Q13 ' + T.cy + ' ' + (13 + r) + ' ' + T.cy + 'H' + T.l + '"/>';
    }).join('');
    svg.innerHTML = '<defs><marker id="ag-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1.5L9 5L1 8.5z"/></marker></defs>' + d; labels.innerHTML = lab;
    sizeWrap(); updateBar(); placePlus();
  }

  /* ---- the round add on the selected node: connect it to another node in the flow ---- */
  const plus = document.createElement('button'); plus.type = 'button'; plus.className = 'ag-plus'; plus.setAttribute('aria-label', 'Connect to another step'); plus.setAttribute('aria-haspopup', 'menu'); plus.hidden = true;
  plus.innerHTML = '<svg class="rmx-icon"><use href="#add"></use></svg>';
  const plusMenu = document.createElement('div'); plusMenu.className = 'rmx-menu rmx-menu--list ag-plusmenu'; plusMenu.setAttribute('role', 'menu'); plusMenu.hidden = true;
  labels.after(plus); plus.after(plusMenu);
  function placePlus() {
    const sel = $('.ag-node.is-selected[data-node]');
    plusMenu.hidden = true; plus.hidden = !sel || sel.classList.contains('ag-node--notify'); if (plus.hidden) return;   /* Notify ends a path, so nothing hangs off it */
    const B = box(sel); plus.style.left = B.cx + 'px'; plus.style.top = B.b + 'px'; plus.dataset.for = sel.dataset.node; plus.setAttribute('aria-expanded', 'false');
  }
  /* drag from the plus onto another step to connect to it (a plain click still opens the list) */
  let plusDragged = false;
  plus.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const id = plus.dataset.for, sx = e.clientX, sy = e.clientY, linked = new Set(edges.filter(f => f.a === id).map(f => f.b)); linked.add(id);
    let line = null, over = null, moved = false;
    const scale = () => z / 100, st = () => stage.getBoundingClientRect();
    const nodeAt = (x, y) => { const n = document.elementFromPoint(x, y), t = n && n.closest && n.closest('.ag-node[data-node]'); return t && !linked.has(t.dataset.node) ? t : null; };
    const move = ev => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (!moved) { moved = true; plusMenu.hidden = true; document.body.classList.add('is-connecting'); line = document.createElementNS('http://www.w3.org/2000/svg', 'path'); line.setAttribute('class', 'ag-dragpath'); svg.appendChild(line); }
      const r = st(), x0 = parseFloat(plus.style.left), y0 = parseFloat(plus.style.top), x1 = (ev.clientX - r.left) / scale(), y1 = (ev.clientY - r.top) / scale();
      line.setAttribute('d', 'M' + x0 + ' ' + y0 + 'L' + x1 + ' ' + y1);
      const t = nodeAt(ev.clientX, ev.clientY); if (t !== over) { if (over) over.classList.remove('is-droptarget'); over = t; if (over) over.classList.add('is-droptarget'); }
    };
    const up = ev => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      document.body.classList.remove('is-connecting'); if (line) line.remove(); if (over) over.classList.remove('is-droptarget');
      if (!moved) return;
      plusDragged = true; setTimeout(() => { plusDragged = false; }, 0);
      const t = ev.type === 'pointerup' ? nodeAt(ev.clientX, ev.clientY) : null;
      if (t) { edges.push({ a: id, b: t.dataset.node, loop: false, hidden: false, label: '' }); draw(); N(id).click(); }
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  });
  plus.addEventListener('click', e => {
    e.stopPropagation(); if (plusDragged) return; if (!plusMenu.hidden) { plusMenu.hidden = true; plus.setAttribute('aria-expanded', 'false'); return; }
    const id = plus.dataset.for, linked = new Set(edges.filter(f => f.a === id).map(f => f.b)); linked.add(id);
    const opts = $$('.ag-node[data-node]').map(n => n.dataset.node).filter(i => !linked.has(i));
    plusMenu.innerHTML = '<div class="ag-tpl__head rmx-type-label-s-regular">Connect to</div>' + (opts.length ? opts.map(o => '<button type="button" role="menuitem" data-to="' + o + '">' + esc(nodeName(o)) + '</button>').join('') : '<div class="ag-tpl__head rmx-type-label-s-regular">Nothing left to connect to</div>');
    plusMenu.style.left = plus.style.left; plusMenu.style.top = (parseFloat(plus.style.top) + 14) + 'px'; plusMenu.hidden = false; plus.setAttribute('aria-expanded', 'true');
  });
  plusMenu.addEventListener('click', e => {
    e.stopPropagation(); const b = e.target.closest('[data-to]'); if (!b) return;
    const id = plus.dataset.for; edges.push({ a: id, b: b.dataset.to, loop: false, hidden: false, label: '' }); plusMenu.hidden = true;
    draw(); N(id).click();   /* selecting it again refreshes its Connections list */
  });
  document.addEventListener('click', e => { if (!e.target.closest('.ag-plus, .ag-plusmenu')) plusMenu.hidden = true; setTimeout(placePlus, 0); });
  /* the stage is scaled with a transform, so a wrapper carries its scaled size and the canvas scrolls (and shrinks) with the zoom */
  const canvas = $('.ag-canvas'), wrap = document.createElement('div');
  wrap.className = 'ag-zoomwrap'; stage.parentNode.insertBefore(wrap, stage); wrap.appendChild(stage);
  function sizeWrap() { wrap.style.width = stage.offsetWidth * z / 100 + 'px'; wrap.style.height = stage.offsetHeight * z / 100 + 'px'; canvas.style.setProperty('--ag-dot', 39.3 * z / 100 + 'px'); }
  draw();
  window.addEventListener('resize', draw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);

  /* ---- zoom ---- */
  const ZMIN = 25, ZMAX = 200;
  /* zoom about a point (viewport coordinates of the canvas), so what is under the cursor stays put */
  function setZoom(nz, cx, cy) {
    nz = Math.min(ZMAX, Math.max(ZMIN, nz)); if (nz === z) return;
    const r = canvas.getBoundingClientRect(); if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
    const px = (canvas.scrollLeft + cx) / (z / 100), py = (canvas.scrollTop + cy) / (z / 100);
    z = nz; stage.style.transform = 'scale(' + z / 100 + ')'; val.textContent = Math.round(z) + '%';
    sizeWrap(); draw();
    canvas.scrollLeft = px * z / 100 - cx; canvas.scrollTop = py * z / 100 - cy;
  }
  /* Fit: zoom out (never in past 100%) so the whole diagram is on screen, then scroll it to the top left of what is shown */
  function fitAll() {
    const nodes = $$('.ag-node, .ag-step', stage); if (!nodes.length) return;
    const sr = stage.getBoundingClientRect(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    nodes.forEach(n => { const r = n.getBoundingClientRect(); x0 = Math.min(x0, (r.left - sr.left) / (z / 100)); y0 = Math.min(y0, (r.top - sr.top) / (z / 100)); x1 = Math.max(x1, (r.right - sr.left) / (z / 100)); y1 = Math.max(y1, (r.bottom - sr.top) / (z / 100)); });
    const pad = 32, cr = canvas.getBoundingClientRect();
    const nz = Math.floor(Math.min(100, Math.max(ZMIN, Math.min((cr.width - 2 * pad) / (x1 - x0), (cr.height - 2 * pad) / (y1 - y0)) * 100)));
    z = nz; stage.style.transform = 'scale(' + z / 100 + ')'; val.textContent = z + '%'; sizeWrap(); draw();
    canvas.scrollLeft = x0 * z / 100 - pad - Math.max(0, (cr.width - 2 * pad - (x1 - x0) * z / 100) / 2);
    canvas.scrollTop = y0 * z / 100 - pad;
  }
  $$('[data-ag-zoom]').forEach(b => b.addEventListener('click', () => { const d = +b.dataset.agZoom; if (d === 0) fitAll(); else setZoom(z + d); }));
  /* trackpad pinch (a wheel event with ctrlKey) and Ctrl/Cmd + mouse wheel */
  canvas.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    setZoom(z * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.01)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  /* Safari trackpad pinch */
  let z0 = 100;
  canvas.addEventListener('gesturestart', e => { e.preventDefault(); z0 = z; });
  canvas.addEventListener('gesturechange', e => { e.preventDefault(); const r = canvas.getBoundingClientRect(); setZoom(z0 * e.scale, e.clientX - r.left, e.clientY - r.top); });

  /* ---- select / collapse Onboarding nodes; select a step ---- */
  const paneOnb = $('[data-ag-pane="onboarding"]'), paneStep = $('[data-ag-pane="step"]'), paneTrig = $('[data-ag-pane="trigger"]'), paneCond = $('[data-ag-pane="condition"]'), paneNote = $('[data-ag-pane="notify"]');
  const paneWait = document.createElement('div'); paneWait.className = 'ag-pane'; paneWait.dataset.agPane = 'wait'; paneWait.hidden = true; paneNote.after(paneWait);
  const paneMs = document.createElement('div'); paneMs.className = 'ag-pane'; paneMs.dataset.agPane = 'milestone'; paneMs.hidden = true; paneWait.after(paneMs);
  const paneStop = document.createElement('div'); paneStop.className = 'ag-pane'; paneStop.dataset.agPane = 'stop'; paneStop.hidden = true; paneMs.after(paneStop);
  let curOnb = N('onb');
  function showPane(which) { placePlus(); paneOnb.hidden = which !== 'onboarding'; paneStep.hidden = which !== 'step'; paneTrig.hidden = which !== 'trigger'; paneCond.hidden = which !== 'condition'; paneNote.hidden = which !== 'notify'; paneWait.hidden = which !== 'wait'; paneMs.hidden = which !== 'milestone'; paneStop.hidden = which !== 'stop'; $('.ag-work').classList.toggle('is-noinsp', which === 'none'); updateBar(); }
  function clearSel() { $$('.ag-step, .ag-node').forEach(x => x.classList.remove('is-selected')); }
  function selectOnb(n, stepEl) {
    curOnb = n; if (!stepEl) renderOnbPane(n);
    $$('.ag-step').forEach(x => x.classList.toggle('is-selected', x === stepEl));
    $$('.ag-node').forEach(o => o.classList.toggle('is-selected', !stepEl && o === n));
    if (stepEl) { renderStep(stepEl); showPane('step'); } else showPane('onboarding');
  }
  /* clicks on nodes are delegated, so nodes added from the step library work like the ones the page starts with */
  stage.addEventListener('click', e => {
    const n = e.target.closest('.ag-node[data-node]'); if (!n) return;
    e.stopPropagation();
    if (n.hasAttribute('data-ag-onb')) {
      if (e.target.closest('[data-ag-chev]')) { n.classList.toggle('is-collapsed'); draw(); return; }
      selectOnb(n, e.target.closest('.ag-step')); return;
    }
    clearSel();
    if (n.classList.contains('ag-node--trigger')) { n.classList.add('is-selected'); renderTrigger(n); showPane('trigger'); }
    else if (n.classList.contains('ag-node--condition')) { n.classList.add('is-selected'); renderCondition(n); showPane('condition'); }
    else if (n.classList.contains('ag-node--notify')) { n.classList.add('is-selected'); renderNotify(n); showPane('notify'); }
    else if (n.classList.contains('ag-node--milestone')) { n.classList.add('is-selected'); renderMilestone(n); showPane('milestone'); }
    else if (n.classList.contains('ag-node--stop')) { n.classList.add('is-selected'); renderStop(n); showPane('stop'); }
    else if (n.classList.contains('ag-node--waituntil')) { n.classList.add('is-selected'); renderCondition(n); showPane('condition'); }
    else if (n.classList.contains('ag-node--wait')) { n.classList.add('is-selected'); renderWait(n); showPane('wait'); }
    else { n.classList.add('is-selected'); showPane('none'); }
  });
  $('.ag-canvas').addEventListener('click', () => { clearSel(); showPane('none'); });

  /* ---- add a step to the bottom of an Onboarding node: click it in the palette, or drag it onto a node ---- */
  const SUBS = { 'Account Information': 'Name, phone, email, and mailing address', 'Payment Setup': 'Save a payment method and setup autopay', 'Make a Payment': 'Based on property payment policies', 'Renters Insurance': 'Allow enrollment in master policy', 'Form': 'Pet Addendum', 'File Upload': 'New File' };
  /* every step type can be added once per RMR step (and once per group of RMR steps sent together) */
  const SINGLE = new Set(['Account Information', 'Payment Setup', 'Make a Payment', 'Renters Insurance', 'Form', 'File Upload']);
  /* the once-only steps are once per onboarding group: RMR steps sent together share one Account Information, one Payment Setup, and so on */
  const groupNodes = node => { const g = groupOf.get(node.dataset.node); return g ? $$('.ag-node[data-ag-onb]').filter(n => groupOf.get(n.dataset.node) === g) : [node]; };
  const hasType = (node, t, except) => groupNodes(node).some(n => $$('.ag-step', n).some(x => x !== except && x.dataset.stype === t));
  let stepSeq = 100;
  function addStep(type, node) {
    /* clicked from the palette with a step selected: the new step goes right after it; otherwise to the bottom of the node */
    const after = !node ? $('.ag-step.is-selected') : null;
    node = node || (after && after.closest('[data-ag-onb]')) || curOnb; if (!node || !SUBS[type]) return;
    if (SINGLE.has(type) && hasType(node, type)) return;
    const el = document.createElement('div');
    el.className = 'ag-step'; el.draggable = true; el.dataset.step = 's' + (++stepSeq); el.dataset.stype = type;
    el.innerHTML = '<div class="ag-step__text"><span class="ag-step__title rmx-type-paragraph-s-semibold"></span><span class="ag-step__sub rmx-type-label-s-regular"></span></div><svg class="rmx-icon"><use href="#drag-dots"></use></svg>';
    $('.ag-step__title', el).textContent = type; $('.ag-step__sub', el).textContent = SUBS[type]; stateOf(el);
    if (after && after.parentNode === $('.ag-node__steps', node)) after.after(el); else $('.ag-node__steps', node).appendChild(el);
    node.classList.remove('is-collapsed');
    selectOnb(node, el); draw();
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /* the Onboarding Steps list lives in the inspector, so it is rendered on demand: delegate click and drag */
  document.addEventListener('click', e => { const b = e.target.closest('[data-pal]'); if (b) addStep(b.dataset.pal); });
  document.addEventListener('dragstart', e => { const b = e.target.closest && e.target.closest('[data-pal]'); if (b) { e.dataTransfer.setData('text/plain', b.dataset.pal); e.dataTransfer.effectAllowed = 'copy'; } });
  /* ---- move a step within its Onboarding node, or into another one, by dragging it ---- */
  let dragStep = null;
  const line = document.createElement('div'); line.className = 'ag-drop-line';
  function dropRef(node, y) {   /* the step the dragged one would sit above, or null for the bottom */
    return $$('.ag-step', node).filter(s => s !== dragStep).find(s => { const r = s.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
  }
  $$('.ag-step').forEach(s => { s.draggable = true; });
  stage.addEventListener('dragstart', e => {
    const s = e.target.closest && e.target.closest('.ag-step'); if (!s) return;
    dragStep = s; e.dataTransfer.setData('text/plain', '__step__'); e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => s.classList.add('is-dragging'), 0);
  });
  stage.addEventListener('dragend', () => { if (dragStep) dragStep.classList.remove('is-dragging'); dragStep = null; line.remove(); $$('.is-droptarget').forEach(n => n.classList.remove('is-droptarget')); });
  const onbOf = e => e.target.closest && e.target.closest('[data-ag-onb]');
  stage.addEventListener('dragover', e => {
    const n = onbOf(e); if (!n || libDrag) return;
    e.preventDefault(); e.dataTransfer.dropEffect = dragStep ? 'move' : 'copy'; n.classList.add('is-droptarget');
    if (dragStep && !n.classList.contains('is-collapsed')) { const box = $('.ag-node__steps', n), ref = dropRef(n, e.clientY); if (ref) box.insertBefore(line, ref); else box.appendChild(line); }
  });
  stage.addEventListener('dragleave', e => { const n = onbOf(e); if (n && !n.contains(e.relatedTarget)) { n.classList.remove('is-droptarget'); line.remove(); } });
  stage.addEventListener('drop', e => {
    const n = onbOf(e); if (!n || libDrag) return;
    e.preventDefault(); e.stopPropagation(); n.classList.remove('is-droptarget');
    if (dragStep) {
      if (SINGLE.has(dragStep.dataset.stype) && dragStep.closest('[data-ag-onb]') !== n && hasType(n, dragStep.dataset.stype, dragStep)) { line.remove(); dragStep.classList.remove('is-dragging'); dragStep = null; return; }
      const box = $('.ag-node__steps', n), ref = n.classList.contains('is-collapsed') ? null : dropRef(n, e.clientY), s = dragStep;
      line.remove(); box.insertBefore(s, ref); s.classList.remove('is-dragging'); dragStep = null;
      selectOnb(n, s); draw(); return;
    }
    addStep(e.dataTransfer.getData('text/plain'), n);
  });

  /* ---- delete a node: its connections, group membership and settings go with it ---- */
  function deleteNode(node) {
    if (!node) return;
    const id = node.dataset.node, g = groupOf.get(id);
    for (let i = edges.length - 1; i >= 0; i--) if (edges[i].a === id || edges[i].b === id) edges.splice(i, 1);
    groupOf.delete(id); if (g && membersOf(g).length < 2) membersOf(g).forEach(i => groupOf.delete(i));
    condState.delete(node); noteState.delete(node); notePeople.delete(node); noteMsg.delete(node); emailTo.delete(node); textTo.delete(node); useEmail.delete(node); useText.delete(node);
    let parent = node.parentElement; node.remove();
    while (parent && parent.matches('.ag-col, .ag-col__cond, .ag-row, .ag-ins') && !parent.hasAttribute('data-ag-extra') && !parent.children.length) { const up = parent.parentElement; parent.remove(); parent = up; }
    if (curOnb === node) curOnb = $('[data-ag-onb]');
    clearSel(); showPane('none'); refreshGroupUI(); draw();
    RMX.toast('Step deleted');
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-act="del-node"]'); if (b) deleteNode(N(b.dataset.del)); });

  /* ---- add a node from the step library: click it, or drag it onto the canvas ---- */
  let libDrag = null, nodeSeq = 0;
  const LIBNODES = {
    Trigger: { cls: 'trigger', icon: 'schedule', tag: 'Trigger', text: 'When onboarding is started' },
    Condition: { cls: 'condition', icon: 'call-split', tag: 'Conditions', text: 'Is record status Active?' },
    Action: { cls: 'notify', icon: 'campaign-outline', tag: 'Notify', text: 'Notify the PM that onboarding was completed' },
    Notify: { cls: 'notify', icon: 'campaign-outline', tag: 'Notify', text: 'Notify the PM that onboarding was completed' },
    Wait: { cls: 'wait', icon: 'pause-circle', tag: 'Wait', text: 'Wait 7 days' },
    Event: { cls: 'wait', icon: 'check-circle', tag: 'Event', text: 'Onboarding is completed' },
    Delay: { cls: 'wait', icon: 'pause-circle', tag: 'Delay', text: 'Delay 7 days' },
    Stop: { cls: 'stop', icon: 'close', tag: 'Stop', text: 'Stop' },
    Milestone: { cls: 'milestone', icon: 'flag-outline', tag: 'Milestone', text: 'Milestone' },
    RMR: { cls: 'onboarding', icon: 'onboarding-mark', tag: 'Send to RMR', text: 'Send New Onboarding' }
  };
  function insertAfterNode(S, N) {
    const sid = S.dataset.node, nid = N.dataset.node, cx = box(S).cx;
    if (S.parentElement.hasAttribute('data-ag-extra')) { S.after(N); return; }   /* in the bottom row: next to it, unconnected */
    const col = S.closest('.ag-col');
    if (col) {
      const wrap = document.createElement('div'); wrap.className = 'ag-ins'; wrap.appendChild(N); S.closest('.ag-col > *').after(wrap);
      wrap.style.marginLeft = Math.max(0, cx - box(col).l - N.offsetWidth / 2) + 'px'; wrap.style.marginBottom = '45px';
    } else {
      const r = document.createElement('div'); r.className = 'ag-row ag-row--ins'; r.appendChild(N); S.closest('.ag-row').after(r);
      r.style.paddingLeft = Math.max(0, cx - N.offsetWidth / 2) + 'px'; r.style.marginTop = '45px';
    }
    edges.forEach(e => { if (e.a === sid && !e.hidden && !e.loop && !e.label) e.a = nid; });   /* the new step takes over S's outgoing connections… */
    edges.push({ a: sid, b: nid, loop: false });                                    /* …and S connects to it */
  }
  /* a Milestone is a marker on the main path only: not inside a Yes / No branch, not straight after a condition */
  const inBranch = id => { const seen = new Set([id]), st = [id]; while (st.length) { const x = st.pop(); for (const e of edges) if (e.b === x && !e.loop && !e.back) { if (e.label) return true; if (!seen.has(e.a)) { seen.add(e.a); st.push(e.a); } } } return false; };
  const msTarget = () => { const sStep = $('.ag-step.is-selected'), sel = (sStep && sStep.closest('.ag-node')) || $('.ag-node.is-selected'); if (sel) return sel; return $$('.ag-node[data-node]').filter(n => !n.classList.contains('ag-node--condition') && !n.classList.contains('ag-node--waituntil') && !n.classList.contains('ag-node--notify') && !inBranch(n.dataset.node)).pop() || null; };   /* nothing selected: the end of the main path */
  const msBlocked = () => { const t = msTarget(); return !t || t.classList.contains('ag-node--condition') || t.classList.contains('ag-node--waituntil') || inBranch(t.dataset.node) || edges.some(e => e.a === t.dataset.node && e.label); };
  /* Event delay: an Event already has its own time limit, so it never leads straight into a Delay */
  const noDelayFor = (from, to) => false && 'eventDelay' in $('[data-ag-flow]').dataset && from.classList.contains('ag-node--waituntil') && to.classList.contains('ag-node--wait') && !to.classList.contains('ag-node--waituntil');
  const DELAY_OFF = 'An Event already has its own time limit, so a Delay can\u2019t follow it.';
  const eventSelected = () => { const q = $('.ag-node.is-selected'); return !!q && q.classList.contains('ag-node--waituntil'); };
  function syncDelayTool() { const off = false; $$('[data-lib-add="Delay"]').forEach(b => { b.disabled = off; b.draggable = !off; b.title = off ? DELAY_OFF : ''; }); }
  const MS_HELP = 'Lets records that already meet a condition start here.', MS_OFF = 'Main path only. Select a step on the main path, not one inside a branch or a condition.';
  function syncMilestoneTool() { syncDelayTool(); const off = msBlocked(); $$('[data-lib-add="Milestone"]').forEach(b => { b.disabled = off; b.draggable = !off; b.title = off ? MS_OFF : MS_HELP; }); }
  function addNode(type) {
    const d = LIBNODES[type]; if (!d || (type === 'Trigger' && hasTrigger()) || (type === 'Milestone' && msBlocked()) || false) return;
    const id = 'x' + (++nodeSeq), el = document.createElement('div');
    el.className = 'ag-node ag-node--' + d.cls; el.dataset.node = id;
    if (d.cls.indexOf('wait') === 0) { el.dataset.waitN = '7'; el.dataset.waitUnit = 'days'; }
    if (type === 'Event') { el.classList.add('ag-node--waituntil'); condState.set(el, { match: 'all', tests: [{ field: 'Onboarding Status', op: 'is equal to', val: 'Complete' }], after: { n: '', unit: 'hours' } }); }
    const tagrow = '<div class="ag-node__tagrow">' + ic(d.icon, '') + '<span class="ag-tag ag-tag--' + (d.tagcls || d.cls) + ' rmx-type-label-s-medium">' + d.tag + '</span>' + (d.cls === 'onboarding' ? '<button type="button" class="ag-chev" aria-label="Collapse or expand" data-ag-chev>' + ic('keyboard-arrow-down') + '</button>' : '') + '</div>';
    if (d.cls === 'onboarding') {
      el.setAttribute('data-ag-onb', '');
      el.innerHTML = tagrow + '<div class="ag-node__titles"><span class="ag-node__text rmx-type-paragraph-s-semibold">' + d.text + '</span><span class="ag-node__sub rmx-type-label-s-regular">To rmResident Portal</span></div><div class="ag-node__steps"></div>';
    } else if (d.cls === 'stop') el.innerHTML = ic('close', '') + '<span class="ag-node__text rmx-type-paragraph-s-semibold">' + d.text + '</span>';
    else if (d.cls === 'milestone') el.innerHTML = ic('flag-outline', '') + '<span class="ag-node__text rmx-type-paragraph-s-semibold">' + (d.text + (() => { const k = $$('.ag-node--milestone').length; return k ? ' ' + (k + 1) : ''; })()) + '</span>';
    else el.innerHTML = tagrow + '<span class="ag-node__text rmx-type-paragraph-s-semibold">' + d.text + '</span>';
    /* with something selected, the new step goes in line directly after it, taking over its outgoing connections; with nothing selected it waits at the bottom */
    const sStep = $('.ag-step.is-selected'), sel = (sStep && sStep.closest('.ag-node')) || $('.ag-node.is-selected');
    /* with nothing selected it goes to the end of the main line, in line with the bottom steps */
    const lastRow = $$('.ag-row--t1, .ag-row--onb, .ag-row--cond, .ag-row--branch, .ag-row--notify, .ag-row--ins').pop(), last = lastRow && $('.ag-node', lastRow);
    const tgt = sel || (type === 'Milestone' ? msTarget() : last); if (tgt) insertAfterNode(tgt, el); else $('[data-ag-extra]').appendChild(el);
    if (d.cls === 'condition') paintCond(el);
    if (type === 'Event') paintWU(el);
    if (d.cls.indexOf('notify') === 0) $('.ag-node__text', el).textContent = notifyLabel(notifySet(el), peopleOf(el));
    if (d.cls === 'onboarding') autoGroup(el);
    refreshGroupUI(); draw(); syncMilestoneTool();
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    el.click();
  }
  /* RMR is an Action Type: choosing it turns the Action into an RMR step in the same place, with the same connections */
  function convertToRmr(node) {
    const d = LIBNODES.RMR, el = document.createElement('div');
    el.className = 'ag-node ag-node--onboarding' + (node.classList.contains('ag-node--side') ? ' ag-node--side' : ''); el.dataset.node = node.dataset.node; el.setAttribute('data-ag-onb', ''); el.style.cssText = node.style.cssText;
    el.innerHTML = '<div class="ag-node__tagrow">' + ic(d.icon, '') + '<span class="ag-tag ag-tag--onboarding rmx-type-label-s-medium">Send to RMR</span><button type="button" class="ag-chev" aria-label="Collapse or expand" data-ag-chev>' + ic('keyboard-arrow-down') + '</button></div><div class="ag-node__titles"><span class="ag-node__text rmx-type-paragraph-s-semibold">' + d.text + '</span><span class="ag-node__sub rmx-type-label-s-regular">To rmResident Portal</span></div><div class="ag-node__steps"></div>';
    node.replaceWith(el); autoGroup(el); refreshGroupUI(); draw(); el.click();
  }
  function convertToNotify(node) {
    const id = node.dataset.node, g = groupOf.get(id); if (g) { groupOf.delete(id); if (membersOf(g).length < 2) membersOf(g).forEach(i => groupOf.delete(i)); }
    const el = document.createElement('div'); el.className = 'ag-node ag-node--notify' + (node.classList.contains('ag-node--side') ? ' ag-node--side' : ''); el.dataset.node = id; el.style.cssText = node.style.cssText;
    el.innerHTML = '<div class="ag-node__tagrow">' + ic('campaign-outline', '') + '<span class="ag-tag ag-tag--notify rmx-type-label-s-medium">Notify</span></div><span class="ag-node__text rmx-type-paragraph-s-semibold"></span>';
    node.replaceWith(el); $('.ag-node__text', el).textContent = notifyLabel(notifySet(el), peopleOf(el)); refreshGroupUI(); draw(); el.click();
  }
  /* a workflow has one trigger: the Trigger tool is disabled while there is one on the canvas */
  const hasTrigger = () => !!$('.ag-node--trigger');
  const syncTriggerTool = () => { const on = hasTrigger(); $$('[data-lib-add="Trigger"]').forEach(b => { b.hidden = on; b.disabled = on; b.draggable = !on; }); };
  new MutationObserver(syncTriggerTool).observe($('[data-ag-flow]'), { childList: true, subtree: true }); syncTriggerTool();
  document.addEventListener('click', e => { const b = e.target.closest('[data-lib-add]'); if (b && !(b.dataset.libAdd === 'Trigger' && hasTrigger())) addNode(b.dataset.libAdd); });
  document.addEventListener('dragstart', e => { const b = e.target.closest && e.target.closest('[data-lib-add]'); if (b) { libDrag = b.dataset.libAdd; e.dataTransfer.setData('text/plain', 'lib:' + libDrag); e.dataTransfer.effectAllowed = 'copy'; } });
  document.addEventListener('dragend', () => { libDrag = null; });
  canvas.addEventListener('dragover', e => { if (libDrag) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  canvas.addEventListener('drop', e => { if (libDrag) { e.preventDefault(); const t = libDrag; libDrag = null; addNode(t); } });

  /* ---- step settings: the same settings the Onboarding Template designer offers per step type ---- */
  const FORMS = ['Pet Addendum', 'Pet Information', 'Car Registration', 'Gym Access', 'Notice to Vacate'];
  const CALL = { 'Payment Setup': 'Payment Setup step displays Autopay options based on Charges & Payments settings.', 'Make a Payment': 'Make a Payment reflects payment options based on Payment Policies set for each property.' };
  const state = new Map(); let curEl = null;
  const esc = t => { const d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; };
  const ic = (n, c) => '<svg class="' + (c || 'rmx-icon') + '"><use href="#' + n + '"></use></svg>';
  /* one header for every inspector: icon, small grey type label, bold title, delete */
  function headHtml(icon, tone, kind, title, btn) {
    return '<div class="ag-insp__head ag-insp__head--two ag-insp__head--' + tone + '">' + ic(icon, 'ag-insp__ico ag-insp__ico--' + tone) + '<div class="ag-insp__titles"><span class="ag-insp__kind rmx-type-label-s-regular">' + esc(kind) + '</span><span class="ag-insp__title rmx-type-paragraph-s-semibold" data-ag-headname>' + esc(title) + '</span></div><button type="button" class="ag-trash" aria-label="Delete ' + esc(kind.toLowerCase()) + '" ' + btn + '>' + ic('delete-filled') + '</button></div>';
  }
  /* Stop: ends the flow here */
  function renderStop(node) {
    paneStop.innerHTML = headHtml('close', 'stop', 'Stop', $('.ag-node__text', node).textContent.trim(), delAttr(node)) +
      '<div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneStop));
  }
  const delAttr = n => 'data-act="del-node" data-del="' + n.dataset.node + '"';
  window.agDraw = () => draw(); window.agRenderConns = (n, sec) => renderConns(n, sec);
  document.addEventListener('click', () => setTimeout(syncMilestoneTool, 0)); new MutationObserver(syncMilestoneTool).observe($('[data-ag-flow]'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); syncMilestoneTool();
  function stateOf(el) {
    if (!state.has(el)) {
      const type = el.dataset.stype, sub = $('.ag-step__sub', el).textContent;
      state.set(el, { type, name: $('.ag-step__title', el).textContent, required: false, self: false,
        form: type === 'Form' ? sub : '',
        files: type === 'File Upload' ? [{ name: sub, help: '', req: false, multi: false }] : [] });
    }
    return state.get(el);
  }
  function dd(label, val, opts, k) {
    return '<div class="rmx-field" data-ag-dd data-k="' + k + '" data-rmx-component="Input Field">' + (label ? '<span class="rmx-field__label">' + label + '</span>' : '') +
      '<button type="button" class="rmx-field__box" data-ag-trigger><span data-ag-value>' + esc(val) + '</span>' + ic('keyboard-arrow-down') + '</button><div class="rmx-menu rmx-menu--list" data-ag-menu hidden>' +
      opts.map(o => '<button type="button" data-value="' + esc(o) + '"' + (o === val ? ' aria-selected="true"' : '') + '>' + esc(o) + '</button>').join('') + '</div></div>';
  }
  const chk = (k, label, on, extra) => '<div class="ag-check"><label class="rmx-check" data-k="' + k + '" data-checked="' + !!on + '" data-rmx-component="Checkbox"><span class="rmx-check__box">' + ic('check', 'rmx-icon rmx-icon--16') + '</span><span class="rmx-text">' + label + '</span></label>' + (extra || '') + '</div>';
  function renderStep(el) {
    curEl = el; const s = stateOf(el);
    let h = headHtml('onboarding-mark', 'onb', s.type, s.name || 'Untitled step', 'data-act="del-step"');
    /* Note (Payment Setup / Make a Payment), above Settings */
    if (CALL[s.type]) h += '<div class="ag-sec ag-sec--bare"><div class="rmx-callout rmx-callout--help" data-rmx-component="Callout">' + ic('info', 'rmx-icon ag-callout__ico') + '<span class="rmx-type-paragraph-s-regular">' + CALL[s.type] + '</span></div></div>';
    /* Settings */
    h += '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">';
    h += '<div class="rmx-field' + (s.name.trim() ? '' : ' ag-invalid') + '" data-rmx-component="Input Field"><span class="rmx-field__label">Step Name *</span><div class="rmx-field__box"><input type="text" data-k="name" value="' + esc(s.name) + '" aria-label="Step Name" aria-required="true"></div></div>';
    if (s.type === 'Form') h += dd('Select Form', s.form, FORMS.includes(s.form) ? FORMS : FORMS.concat(s.form), 'form');
    if (s.type === 'Renters Insurance') h += chk('self', 'Allow prospects to self-enroll in master policy', s.self);
    h += chk('required', 'Required', s.required);
    h += '</div></div>';
    /* File Request: one file per File Upload step */
    if (s.type === 'File Upload') {
      const f = s.files[0];
      h += '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">File Request</div><div class="ag-sec__body"><p class="ag-desc rmx-type-label-s-regular">Request a file from the resident. They\u2019ll see the file name and help text when uploading.</p>' +
        '<div class="ag-file ag-file--plain" data-i="0">' +
        '<div class="rmx-field" data-rmx-component="Input Field"><span class="rmx-field__label">File Name *</span><div class="rmx-field__box"><input type="text" data-k="file-name" value="' + esc(f.name) + '" aria-label="File Name"></div></div>' +
        '<div class="rmx-field" data-rmx-component="Text Box"><span class="rmx-field__label">Help Text ' + ic('info', 'rmx-icon rmx-icon--16') + '</span><div class="rmx-field__box ag-textarea"><textarea data-k="file-help" aria-label="Help Text">' + esc(f.help) + '</textarea></div></div>' +
        chk('file-req', 'Required', f.req) + chk('file-multi', 'Allow multiple uploads', f.multi) + '</div></div></div>';
    }
    paneStep.innerHTML = h;
  }
  function syncCard(el) {
    const s = stateOf(el); $('.ag-step__title', el).textContent = s.name || 'Untitled step';
    if (s.type === 'Form' && s.form) $('.ag-step__sub', el).textContent = s.form;
    if (s.type === 'File Upload' && s.files[0] && s.files[0].name) $('.ag-step__sub', el).textContent = s.files[0].name;
  }
  const setHead = s => { const n = $('[data-ag-headname]', paneStep); if (n) n.textContent = s.name || 'Untitled step'; };
  /* delegated handlers for the step pane */
  paneStep.addEventListener('input', e => {
    const s = stateOf(curEl), k = e.target.dataset.k, fi = e.target.closest('.ag-file');
    if (k === 'name') { s.name = e.target.value; e.target.closest('.rmx-field').classList.toggle('ag-invalid', !s.name.trim()); setHead(s); syncCard(curEl); }
    if (fi && k === 'file-name') { s.files[+fi.dataset.i].name = e.target.value; $('.ag-file__title', fi).textContent = e.target.value || 'New File'; syncCard(curEl); }
    if (fi && k === 'file-help') s.files[+fi.dataset.i].help = e.target.value;
  });
  paneStep.addEventListener('click', e => {
    const s = stateOf(curEl);
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; $$('[data-ag-menu]', paneStep).forEach(x => { x.hidden = true; x.closest('[data-ag-dd]').dataset.open = 'false'; }); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) {
      const d = o.closest('[data-ag-dd]'), v = o.dataset.value, k = d.dataset.k;
      $('[data-ag-value]', d).textContent = v; $$('[data-value]', d).forEach(x => x.removeAttribute('aria-selected')); o.setAttribute('aria-selected', 'true');
      $('[data-ag-menu]', d).hidden = true; d.dataset.open = 'false';
      if (k === 'form') { s.form = v; syncCard(curEl); }
      return;
    }
    const a = e.target.closest('[data-act]');
    if (a && a.dataset.act === 'del-step') { const node = curEl.closest('[data-ag-onb]'); state.delete(curEl); curEl.remove(); selectOnb(node); draw(); return; }
    if (a) {
      const fi = a.closest('.ag-file');
      renderStep(curEl); return;
    }
    const c = e.target.closest('label.rmx-check');
    if (c) setTimeout(() => {
      const on = c.dataset.checked === 'true', k = c.dataset.k, fi = c.closest('.ag-file');
      if (k === 'required') s.required = on; if (k === 'self') s.self = on;
      if (fi && k === 'file-req') s.files[+fi.dataset.i].req = on;
      if (fi && k === 'file-multi') s.files[+fi.dataset.i].multi = on;
    }, 0);
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', paneStep).forEach(m => { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; }); });

  /* ---- step library search ---- */
  const q = $('[data-ag-search]');
  if (q) q.addEventListener('input', () => $$('[data-lib]').forEach(i => { i.hidden = !i.dataset.lib.toLowerCase().includes(q.value.toLowerCase()); }));

  /* ---- connections ---- */
  /* The inspector's Connections list is the selected Onboarding node's real edges. */
  const labelOf = id => $('.ag-node__text', N(id)).textContent.trim();
  const isCond = id => N(id).classList.contains('ag-node--condition');
  function nodeName(id) {   /* disambiguate nodes that share a title, e.g. the three "Additional Onboarding Steps" */
    const l = labelOf(id), same = $$('.ag-node[data-node]').filter(n => labelOf(n.dataset.node) === l);
    return same.length > 1 ? l + ' (' + (same.findIndex(n => n.dataset.node === id) + 1) + ')' : l;
  }
  function renderConns(node, connSec) {
    connSec = connSec || $('[data-ag-connsec]', paneOnb);
    const id = node.dataset.node;
    const from = edges.filter(e => e.b === id).map(e => ({ e, kind: 'From', to: e.a }));
    const out = edges.filter(e => e.a === id).map(e => ({ e, kind: isBack(e) ? 'Check again' : e.label ? (e.label === 'timeout' ? 'Timeout' : labTxt(e.label, N(e.a))) : isCond(e.b) ? 'If' : 'To', to: e.b }));
    const rows = from.concat(out);
    const linked = new Set(out.map(r => r.to)); linked.add(id);   /* a step already feeding this one can be connected back to: that is a loop */
    const opts = $$('.ag-node[data-node]').filter(n => !noDelayFor(node, n)).map(n => n.dataset.node).filter(n => !linked.has(n));
    connSec.dataset.connFor = id;
    connSec.innerHTML = '<div class="ag-sec__head rmx-type-paragraph-s-semibold">Connections</div><div class="ag-sec__body"><div class="ag-conns">' +
      rows.map(r => '<div class="ag-conn rmx-type-paragraph-s-regular" data-ag-conn data-edge="' + edges.indexOf(r.e) + '"><span class="ag-conn__kind rmx-type-label-s-regular"' + (r.kind.length > 6 ? ' data-wide' : '') + '>' + r.kind + '</span><span class="ag-conn__val" title="' + esc(labelOf(r.to)) + '">' + esc(labelOf(r.to)) + '</span><button type="button" class="ag-conn__x" aria-label="Remove connection" data-ag-rmconn>' + ic('close') + '</button></div>').join('') +
      '</div><div class="ag-connect"><div class="rmx-field" data-ag-dd data-k="target" data-rmx-component="Input Field"><button type="button" class="rmx-field__box" data-ag-trigger><span class="rmx-placeholder" data-ag-value>Connect to</span>' + ic('keyboard-arrow-down') + '</button><div class="rmx-menu rmx-menu--list" data-ag-menu hidden>' +
      opts.map(o => '<button type="button" data-value="' + o + '">' + esc(nodeName(o)) + '</button>').join('') +
      '</div></div><button type="button" class="rmx-btn rmx-btn--secondary" data-ag-connect data-rmx-component="Button">Connect</button></div>' +
      (node.hasAttribute('data-ag-onb') ? groupHtml(node) : '') + '</div>';
  }
  const refreshCap = connSec => { const n = N(connSec.dataset.connFor); if (n && n === curOnb && paneOnb.contains(connSec) && n.dataset.steptype === 'Notification') renderOnbPane(n); };   /* a loop-back adds or removes the reminder cap */
  const closeConnMenus = () => $$('[data-ag-connsec] [data-ag-menu]').forEach(m => { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; });
  [paneOnb, paneTrig, paneCond, paneNote].forEach(pane => pane.addEventListener('click', e => {
    const connSec = e.target.closest('[data-ag-connsec]'), closeAll = closeConnMenus; if (!connSec) return;
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; closeAll(); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) { const d = o.closest('[data-ag-dd]'); d.dataset.target = o.dataset.value; const v = $('[data-ag-value]', d); v.textContent = o.textContent; v.classList.remove('rmx-placeholder'); closeAll(); return; }
    const x = e.target.closest('[data-ag-rmconn]');
    if (x) { edges.splice(+x.closest('[data-ag-conn]').dataset.edge, 1); renderConns(N(connSec.dataset.connFor), connSec); draw(); refreshCap(connSec); return; }
    if (e.target.closest('[data-ag-connect]')) {
      const target = $('[data-ag-dd]', connSec).dataset.target; if (!target) return;
      edges.push({ a: connSec.dataset.connFor, b: target, loop: false }); renderConns(N(connSec.dataset.connFor), connSec); draw(); refreshCap(connSec);
    }
  }));
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) closeConnMenus(); });
  /* ---- RMR groups: steps that are sent together share a letter and a colour ---- */
  const GLETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const groupOf = new Map(JSON.parse($('[data-ag-flow]').dataset.groups || '[]'));   /* data-groups on the flow starts RMR steps grouped */   /* the starting workflow has no groups; group RMR steps with "Group with" */
  const rmrIds = () => $$('[data-ag-onb]').map(n => n.dataset.node);
  const typeOf = id => (N(id).dataset.steptype || 'Onboarding');   /* steps are only grouped with steps of the same type */
  const membersOf = g => rmrIds().filter(id => groupOf.get(id) === g);
  function refreshGroupUI() {
    $$('[data-ag-onb]').forEach(n => {
      const g = groupOf.get(n.dataset.node), tag = $('.ag-tag', n); let chip = $('.ag-gchip', n);
      if (g) {
        n.dataset.group = g;
        if (!chip) { chip = document.createElement('i'); chip.className = 'ag-gchip rmx-type-label-s-semibold'; chip.setAttribute('data-ag-gchip', ''); tag.after(chip); }
        chip.textContent = g; chip.setAttribute('aria-label', 'Group ' + g + ', sent together'); chip.title = 'Group ' + g + ': sent together';
      } else { delete n.dataset.group; if (chip) chip.remove(); }
    });
  }
  const gLabel = n => n ? n + ' selected' : 'Select steps';
  function gSummary(node) {
    const id = node.dataset.node, g = groupOf.get(id);
    if (!g) return '<span class="rmx-type-label-s-regular">Not grouped. This step is sent on its own.</span>';
    const names = membersOf(g).filter(x => x !== id).map(x => labelOf(x));
    return '<div class="ag-gsum__grid" style="--grp:var(--ag-g-' + g.toLowerCase() + ')"><span class="ag-gsum__chip rmx-type-label-s-semibold">' + g + '</span><span class="ag-gsum__name rmx-type-paragraph-s-semibold">Group ' + g + '</span><span class="ag-gsum__desc rmx-type-label-s-regular">Sent together with ' + esc(names.join(', ')) + '</span></div>';
  }
  /* the menu rows: one checkbox per other RMR step */
  function gOptions(node) {
    const id = node.dataset.node, g = groupOf.get(id), same = rmrIds().filter(x => x !== id && typeOf(x) === typeOf(id));
    if (!same.length) return '<div class="ag-menu__none rmx-type-label-s-regular">No other ' + typeOf(id) + ' steps to group with.</div>';
    return same.map(x => '<label class="rmx-check" data-gid="' + x + '" data-checked="' + (!!g && groupOf.get(x) === g) + '" data-rmx-component="Checkbox"><span class="rmx-check__box">' + ic('check', 'rmx-icon rmx-icon--16') + '</span><span class="rmx-text">' + esc(labelOf(x)) + '</span></label>').join('');
  }
  function groupHtml(node) {
    const id = node.dataset.node, g = groupOf.get(id), sel = rmrIds().filter(x => x !== id && g && groupOf.get(x) === g);
    if (!rmrIds().some(x => x !== id && typeOf(x) === typeOf(id))) return '';   /* nothing to group with until a second step of the same type exists */
    return '<div class="ag-divider"></div><div class="ag-group" data-ag-groupfield><span class="rmx-field__label">Group with</span>' +
      '<div class="rmx-field" data-ag-gdd data-rmx-component="Input Field"><button type="button" class="rmx-field__box" data-ag-gtrigger><span data-ag-gval>' + gLabel(sel.length) + '</span>' + ic('keyboard-arrow-down') + '</button>' +
      '<div class="rmx-menu ag-gmenu" data-ag-gmenu hidden>' + gOptions(node) + '</div></div>' +
      '<div class="ag-gsum" data-ag-gsum>' + gSummary(node) + '</div></div>';
  }
  /* ticking a step joins it (and its group) to this step's group; unticking removes just that step; a group left with one step dissolves */
  function toggleMember(cur, other, on) {
    let g = groupOf.get(cur);
    if (on) {
      const og = groupOf.get(other);
      if (!g) g = og || GLETTERS.find(l => !rmrIds().some(i => groupOf.get(i) === l));
      if (og && og !== g) membersOf(og).forEach(i => groupOf.set(i, g));
      groupOf.set(cur, g); groupOf.set(other, g);
    } else {
      groupOf.delete(other);
      if (g && membersOf(g).length < 2) membersOf(g).forEach(i => groupOf.delete(i));
    }
  }
  /* A second Onboarding step joins the first one's group automatically (Group A, or the first group they share); when none exists yet, they form the next free group. */
  function autoGroup(node) {
    const id = node.dataset.node; if (typeOf(id) !== 'Onboarding') return;
    const others = rmrIds().filter(x => x !== id && typeOf(x) === 'Onboarding'); if (!others.length) return;
    const gs = others.map(x => groupOf.get(x)).filter(Boolean);
    if (gs.length) { groupOf.set(id, gs.includes('A') ? 'A' : gs[0]); return; }
    const g = GLETTERS.find(l => !rmrIds().some(i => groupOf.get(i) === l)); if (!g) return;
    others.forEach(x => groupOf.set(x, g)); groupOf.set(id, g);
  }
  function syncGroupField(node) {
    const id = node.dataset.node, g = groupOf.get(id), sel = rmrIds().filter(x => x !== id && g && groupOf.get(x) === g);
    const m = $('[data-ag-gmenu]', paneOnb); if (m) m.innerHTML = gOptions(node);
    const v = $('[data-ag-gval]', paneOnb), s = $('[data-ag-gsum]', paneOnb);
    if (v) v.textContent = gLabel(sel.length); if (s) s.innerHTML = gSummary(node);
  }
  const hl = (g, on) => $$('[data-ag-onb]').forEach(n => n.classList.toggle('is-grouphl', !!on && groupOf.get(n.dataset.node) === g));
  document.addEventListener('mouseover', e => { const c = e.target.closest && e.target.closest('[data-ag-gchip], [data-ag-gsum]'); if (!c) return; const g = c.matches('[data-ag-gchip]') ? c.textContent.trim() : groupOf.get(curOnb.dataset.node); if (g) hl(g, true); });
  document.addEventListener('mouseout', e => { if (e.target.closest && e.target.closest('[data-ag-gchip], [data-ag-gsum]')) hl(null, false); });

  /* ---- the RMR inspector: settings, the steps it contains, connections and grouping ---- */
  function stepsSection(node, withOrder) {
    const counts = {}; $$('.ag-step', node).forEach(s => { counts[s.dataset.stype] = (counts[s.dataset.stype] || 0) + 1; });
    return '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Onboarding Steps</div><div class="ag-sec__body"><p class="ag-desc2 rmx-type-paragraph-s-regular">Drag and drop available steps or click on them to add them to onboarding.</p><div class="ag-pal-list">' +
      Object.keys(SUBS).filter(t => !(SINGLE.has(t) && hasType(node, t))).map(t => { return '<div class="ag-pal-step"><span class="ag-pal-step__bar"></span><button type="button" class="ag-pal-step__body rmx-type-paragraph-s-semibold" draggable="true" data-pal="' + t + '"><span>' + t + '</span>' + (counts[t] ? '<span class="ag-pal-step__n rmx-type-paragraph-s-regular">' + counts[t] + '</span>' : '') + '</button></div>'; }).join('') + '</div>' +
      (withOrder ? chk('order', 'Steps must be completed in order', node.dataset.order === 'true') : '') + '</div></div>';
  }
  /* An RMR step is an Onboarding (a list of steps), a Form (one form, named after it) or a Notification (a message to the prospect). Its name follows the type unless you named it yourself. */
  const DEFMSG = 'Hi, your onboarding is not finished yet. Please complete the remaining steps in the rmResident Portal.';
  function nameForType(node) {
    const t = node.dataset.steptype || 'Onboarding';
    if (t === (node.dataset.origtype || 'Onboarding')) return node.dataset.defname || 'New Onboarding';   /* back to the type it started as: its original name */
    return t === 'Form' ? (node.dataset.form || 'Pet Addendum') : t === 'Notification' ? 'Notification' : 'New Onboarding';
  }
  function applyType(node) {
    const card = $('.ag-formcard', node); if (card) card.remove(); if (node.dataset.steptype && node.dataset.steptype !== 'Onboarding') node.classList.remove('is-collapsed');
    if (node.dataset.named !== 'true') $('.ag-node__text', node).textContent = nameForType(node);
    draw();
  }
  function renderOnbPane(node) {
    const id = node.dataset.node, name = labelOf(id), st = node.dataset.steptype || 'Onboarding', isForm = st === 'Form', isNote = st === 'Notification', form = node.dataset.form || 'Pet Addendum';
    /* Onboarding: a list of steps. Form: one form, with the same settings as the Form step (name, which form, required) */
    paneOnb.innerHTML = headHtml('onboarding-mark', 'onb', 'Send to RMR', name, delAttr(node)) +
      '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">' + dd('Action Type', 'Send to RMR', ['Notify', 'Send to RMR'], 'acttype') + dd('Step Type', st, ['Onboarding', 'Form', 'Notification'], 'steptype') +
      '<div class="rmx-field" data-rmx-component="Input Field"><span class="rmx-field__label">' + (isForm || isNote ? 'Step Name *' : 'Onboarding Name') + '</span><div class="rmx-field__box"><input type="text" data-k="onb-name" value="' + esc(name) + '" aria-label="' + (isForm || isNote ? 'Step Name' : 'Onboarding Name') + '"></div></div>' +
      (isNote ? '<div class="rmx-field" data-rmx-component="Text Box"><span class="rmx-field__label">Message</span><div class="rmx-field__box ag-textarea ag-textarea--lg"><textarea data-k="rmr-msg" aria-label="Message" placeholder="Write the message to send to the prospect">' + esc(node.dataset.msg != null ? node.dataset.msg : DEFMSG) + '</textarea></div></div>' : '') +
      (isNote && edges.some(e => e.a === id && isBack(e)) ? '<div class="rmx-field" data-rmx-component="Input Field"><span class="rmx-field__label">Repeat up to (times)</span><div class="rmx-field__box"><input type="number" min="1" data-k="rmr-max" value="' + esc(node.dataset.max || '') + '" placeholder="No limit" aria-label="Repeat up to"></div><span class="ag-after__hint rmx-type-label-s-regular">Each repeat waits, then checks again. After the last one the workflow stops.</span></div>' : '') +
      (isForm ? dd('Select Form', form, FORMS.includes(form) ? FORMS : FORMS.concat(form), 'obform') + chk('oreq', 'Required', node.dataset.required === 'true') : '') + '</div></div>' +
      (isForm || isNote ? '' : stepsSection(node, true)) + '<div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneOnb));
  }
  paneOnb.addEventListener('input', e => {
    if (e.target.dataset.k === 'rmr-max') { curOnb.dataset.max = e.target.value; draw(); return; }
    if (e.target.dataset.k === 'rmr-msg') { curOnb.dataset.msg = e.target.value; return; }   /* the Notification's message */
    if (e.target.dataset.k !== 'onb-name') return;
    curOnb.dataset.named = 'true';   /* a name you typed is kept when the step type changes */
    const v = e.target.value.trim() || 'Untitled onboarding';
    $('.ag-node__text', curOnb).textContent = v; $('.ag-insp__title', paneOnb).textContent = v; draw();
  });
  paneOnb.addEventListener('click', e => {
    if (e.target.closest('[data-ag-connsec] [data-ag-trigger], [data-ag-connsec] [data-ag-menu]')) return;
    const gt = e.target.closest('[data-ag-gtrigger]');
    if (gt) { e.stopPropagation(); const m = $('[data-ag-gmenu]', paneOnb); m.hidden = !m.hidden; gt.closest('[data-ag-gdd]').dataset.open = String(!m.hidden); return; }
    const lab = e.target.closest('[data-ag-gmenu] label.rmx-check');
    if (lab) { setTimeout(() => { toggleMember(curOnb.dataset.node, lab.dataset.gid, lab.dataset.checked === 'true'); refreshGroupUI(); syncGroupField(curOnb); }, 0); return; }
    const t = e.target.closest('[data-ag-trigger]');
    if (t && !t.closest('[data-ag-connsec]')) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o && !o.closest('[data-ag-connsec]')) {
      const d = o.closest('[data-ag-dd]'), v = o.dataset.value; $('[data-ag-value]', d).textContent = v; $('[data-ag-menu]', d).hidden = true; d.dataset.open = 'false';
      if (d.dataset.k === 'acttype' && v === 'Notify') { convertToNotify(curOnb); return; }
      if (d.dataset.k === 'steptype') {
        curOnb.dataset.steptype = v;
        /* the name follows the type (Form, or the original name) unless you have already named the step yourself */
        /* a step can only be grouped with steps of its own type, so changing the type takes it out of its group */
        const og = groupOf.get(curOnb.dataset.node); if (og) { groupOf.delete(curOnb.dataset.node); if (membersOf(og).length < 2) membersOf(og).forEach(i => groupOf.delete(i)); }
        autoGroup(curOnb);
        refreshGroupUI();
        applyType(curOnb); renderOnbPane(curOnb);
      }
      if (d.dataset.k === 'obform') { curOnb.dataset.form = v; applyType(curOnb); renderOnbPane(curOnb); }
      return;
    }
    const c = e.target.closest('label.rmx-check[data-k="order"], label.rmx-check[data-k="oreq"]');
    if (c) setTimeout(() => { if (c.dataset.k === 'order') curOnb.dataset.order = c.dataset.checked; else curOnb.dataset.required = c.dataset.checked; }, 0);
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-ag-gdd]')) { const m = $('[data-ag-gmenu]', paneOnb); if (m) { m.hidden = true; } }
    if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', paneOnb).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } });
  });
  $$('[data-ag-onb]').forEach(n => { if (!n.dataset.defname) n.dataset.defname = labelOf(n.dataset.node); });   /* the name each RMR step starts with */
  refreshGroupUI();
  renderOnbPane(curOnb);

  /* ---- trigger: pick which onboarding event this trigger waits for ---- */
  /* Type (who the workflow is about), then the Trigger: [option, text on the canvas] */
  const TRIG = {
    Prospect: [['Signable document is signed', 'When a Lease is signed'], ['Onboarding is started', 'When onboarding is started'], ['Onboarding is sent', 'When onboarding is sent'], ['Onboarding is completed', 'When onboarding is completed'], ['Step is completed', 'When a step is completed'], ['Onboarding is overdue', 'When onboarding is overdue'], ['Application is approved', 'When an application is approved'], ['Security deposit is paid', 'When a security deposit is paid'], ['Renters insurance is verified', 'When renters insurance is verified'], ['Move-in date is reached', 'When move-in date is reached'], ['Prospect becomes a tenant', 'When a prospect becomes a tenant']],
    Tenant: [['Lease is renewed', 'When a lease is renewed'], ['Move-out is scheduled', 'When a move-out is scheduled'], ['Rent is overdue', 'When rent is overdue']]
  };
  const DOCS = ['Lease', 'Lease Addendum', 'Pet Addendum', 'Move-in Checklist', 'Rental Application'];   /* invented list of signable documents */
  const SIGNED = 'Signable document is signed', trigDoc = node => node.dataset.tdoc || 'Lease';
  const trigType = node => node.dataset.ttype || 'Prospect';
  const trigOpt = (node, text) => { if (text === 'When a ' + trigDoc(node) + ' is signed' && trigType(node) === 'Prospect') return SIGNED; const f = TRIG[trigType(node)].find(x => x[1] === text); return f ? f[0] : text.replace(/^When (an? )?/, '').replace(/^./, c => c.toUpperCase()); };   /* canvas text -> option */
  const trigText = (node, opt) => { if (opt === SIGNED) return 'When a ' + trigDoc(node) + ' is signed'; const f = TRIG[trigType(node)].find(x => x[0] === opt); return f ? f[1] : 'When ' + opt.charAt(0).toLowerCase() + opt.slice(1); };   /* option -> canvas text */
  /* a trigger can wait for more than one event: the first is the Trigger dropdown, the rest are stored on the node (data-textra) and joined with AND / OR (data-tmatch) */
  const trigBase = node => { if (node.dataset.tbase == null) node.dataset.tbase = $('.ag-node__text', node).textContent.trim(); return node.dataset.tbase; };
  const trigExtra = node => { try { return JSON.parse(node.dataset.textra || '[]'); } catch (e) { return []; } };
  const saveExtra = (node, a) => { node.dataset.textra = JSON.stringify(a); };
  const extraPhrase = (node, x) => (x.opt === SIGNED ? 'a ' + (x.doc || 'Lease') + ' is signed' : trigText(node, x.opt).replace(/^When /, ''));
  const trigFull = node => trigBase(node) + trigExtra(node).map(x => (node.dataset.tmatch === 'any' ? ' or ' : ' and ') + extraPhrase(node, x)).join('');
  const syncTrig = node => { const t = trigFull(node); $('.ag-node__text', node).textContent = t; const h = $('.ag-insp__title', paneTrig); if (h) h.textContent = t; draw(); };
  let curTrig = null;
  function renderTrigger(node) {
    curTrig = node; const text = $('.ag-node__text', node).textContent.trim(), cur = trigOpt(node, trigBase(node)), opts = TRIG[trigType(node)].map(x => x[0]), extra = trigExtra(node), andor = node.dataset.tmatch === 'any' ? 'any' : 'all';
    paneTrig.innerHTML = headHtml('schedule', 'trig', 'Trigger', text, delAttr(node)) +
      '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">' + dd('Type', trigType(node), Object.keys(TRIG), 'ttype') + dd('Trigger', cur, opts.includes(cur) ? opts : opts.concat(cur), 'trigger') + (cur === SIGNED ? dd('Document', trigDoc(node), DOCS, 'tdoc') : '') +
      extra.map((x, i) => '<div class="ag-andor" role="group" aria-label="Match">' + ['all', 'any'].map(m => '<button type="button" class="ag-andor__btn rmx-type-label-s-regular" data-act="tmatch" data-m="' + m + '" aria-pressed="' + (andor === m) + '">' + (m === 'all' ? 'AND' : 'OR') + '</button>').join('') + '</div>' +
        '<div class="ag-test" data-i="' + i + '">' + dd('Trigger', x.opt, opts, 'xopt') + (x.opt === SIGNED ? dd('Document', x.doc || 'Lease', DOCS, 'xdoc') : '') + '<button type="button" class="ag-link rmx-type-label-m-regular" data-act="del-trig">' + ic('delete-filled') + 'Remove trigger</button></div>').join('') +
      '<button type="button" class="ag-link rmx-type-paragraph-s-regular" data-act="add-trig">' + ic('add') + 'Add trigger</button></div></div>' +
      '<div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneTrig));
  }
  paneTrig.addEventListener('click', e => {
    if (!curTrig || e.target.closest('[data-ag-connsec]')) return;
    const closeAll = () => $$('[data-ag-menu]', paneTrig).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } });
    const act = e.target.closest('[data-act]');
    if (act && /^(tmatch|add-trig|del-trig)$/.test(act.dataset.act)) {
      const ex = trigExtra(curTrig);
      if (act.dataset.act === 'tmatch') curTrig.dataset.tmatch = act.dataset.m;
      else if (act.dataset.act === 'add-trig') { const used = [trigOpt(curTrig, trigBase(curTrig)), ...ex.map(x => x.opt)]; ex.push({ opt: (TRIG[trigType(curTrig)].find(x => !used.includes(x[0])) || TRIG[trigType(curTrig)][0])[0], doc: 'Lease' }); }
      else ex.splice(+act.closest('.ag-test').dataset.i, 1);
      saveExtra(curTrig, ex); syncTrig(curTrig); renderTrigger(curTrig); return;
    }
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; closeAll(); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) {
      const d = o.closest('[data-ag-dd]'), v = o.dataset.value; closeAll();
      if (d.dataset.k === 'xopt' || d.dataset.k === 'xdoc') { const ex = trigExtra(curTrig), x = ex[+d.closest('.ag-test').dataset.i]; if (d.dataset.k === 'xopt') x.opt = v; else x.doc = v; saveExtra(curTrig, ex); syncTrig(curTrig); renderTrigger(curTrig); return; }
      if (d.dataset.k === 'ttype') {   /* a different type has its own triggers: the first one is picked */
        curTrig.dataset.ttype = v; curTrig.dataset.tbase = TRIG[v][0][1]; saveExtra(curTrig, []); syncTrig(curTrig); renderTrigger(curTrig); return;
      }
      $('[data-ag-value]', d).textContent = v;
      $$('[data-value]', d).forEach(x => x.removeAttribute('aria-selected')); o.setAttribute('aria-selected', 'true');
      if (d.dataset.k === 'tdoc') curTrig.dataset.tdoc = v;
      curTrig.dataset.tbase = trigText(curTrig, d.dataset.k === 'tdoc' ? SIGNED : v); syncTrig(curTrig); renderTrigger(curTrig);   /* the Document field shows only for Signable document is signed */
    }
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', paneTrig).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } }); });

  /* ---- wait: pause the workflow for a while before the next step ---- */
  const WUNITS = ['minutes', 'hours', 'days'];
  const waitText = node => { const n = +node.dataset.waitN, u = node.dataset.waitUnit || 'days'; return n > 0 ? (evd ? 'Delay ' : 'Wait ') + n + ' ' + (n === 1 ? u.replace(/s$/, '') : u) : (evd ? 'Delay' : 'Wait'); };
  let curWait = null;
  const evd = 'eventDelay' in $('[data-ag-flow]').dataset;   /* data-event-delay: the Event delay version, with Event and Delay steps */
  const simpleWait = evd || 'waitSimple' in $('[data-ag-flow]').dataset;   /* data-wait-simple: the Wait panel is just a number and a unit */
  function renderWait(node) {
    curWait = node;
    paneWait.innerHTML = headHtml('pause-circle', 'wait', evd ? 'Delay' : 'Wait', $('.ag-node__text', node).textContent.trim(), delAttr(node)) +
      '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">' + (simpleWait ? '' : dd('Wait', 'For a set time', WMODES, 'wmode')) +
      '<div class="ag-when"><span class="rmx-type-paragraph-s-semibold">' + (simpleWait ? (evd ? 'Delay' : 'Wait') : 'For') + '</span><div class="ag-after"><div class="rmx-field" data-rmx-component="Input Field"><div class="rmx-field__box"><input type="number" min="1" data-k="wait-n" value="' + esc(node.dataset.waitN || '') + '" aria-label="How long to wait"></div></div>' + dd('', node.dataset.waitUnit || 'days', WUNITS, 'wait-unit') + '</div></div>' +
      '</div></div><div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneWait));
  }
  const syncWait = () => { const t = waitText(curWait); $('.ag-node__text', curWait).textContent = t; const h = $('.ag-insp__title', paneWait); if (h) h.textContent = t; draw(); };
  paneWait.addEventListener('input', e => { if (e.target.dataset.k === 'wait-n' && curWait) { curWait.dataset.waitN = e.target.value; syncWait(); } });
  paneWait.addEventListener('click', e => {
    if (!curWait || e.target.closest('[data-ag-connsec]')) return;
    const closeAll = () => $$('[data-ag-menu]', paneWait).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } });
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; closeAll(); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) { const d = o.closest('[data-ag-dd]'), v = o.dataset.value; closeAll(); if (d.dataset.k === 'wmode') { if (v === 'Until a condition') convertWait(curWait, v); return; } $('[data-ag-value]', d).textContent = v; $$('[data-value]', d).forEach(x => x.removeAttribute('aria-selected')); o.setAttribute('aria-selected', 'true'); curWait.dataset.waitUnit = v; syncWait(); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', paneWait).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } }); });

  /* ---- wait until: a Wait can pause until a condition is met OR a maximum time passes. It uses the Condition panel (Wait up to / If / Then) and has two exits ---- */
  const WU_UNITS = ['hours', 'days', 'business days'];
  const WMODES = ['For a set time', 'Until a condition'];
  const isWU = n => !!n && n.classList.contains('ag-node--waituntil');
  const wuUnit = (n, u) => (n === 1 ? u.replace(/s$/, '') : u);
  const wuErr = node => (evd && !node.dataset.waitN ? '' : +node.dataset.waitN > 0 && Number.isInteger(+node.dataset.waitN) ? '' : 'Enter a whole number greater than 0.');
  const wuEvent = node => node.dataset.wevent || 'Onboarding is completed', WU_EVENTS = () => TRIG.Prospect.map(x => x[0]);   /* the same events as the Trigger dropdown */
  const wuCondText = node => { const f = TRIG.Prospect.find(x => x[0] === wuEvent(node)); return f ? f[1].replace(/^When /, '') : wuEvent(node).toLowerCase(); };
  const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
  const wuMax = node => (+node.dataset.waitN > 0 ? 'Within ' + node.dataset.waitN + ' ' + wuUnit(+node.dataset.waitN, node.dataset.waitUnit || 'days') : '');   /* Event delay: the time limit is secondary */
  const wuText = node => evd ? cap(wuCondText(node)) : 'Wait until ' + wuCondText(node) + ' or ' + (+node.dataset.waitN > 0 ? node.dataset.waitN : '[amount]') + ' ' + wuUnit(+node.dataset.waitN, node.dataset.waitUnit || 'days') + ' pass';
  function paintWU(node) {   /* the sentence on the card, and an inline error under it */
    $('.ag-node__text', node).textContent = wuText(node);
    if (evd) { let sub = $('.ag-node__sub', node); const m = wuMax(node); if (m && !sub) { sub = document.createElement('span'); sub.className = 'ag-node__sub rmx-type-label-s-regular'; $('.ag-node__text', node).after(sub); } if (sub) { if (m) sub.textContent = m; else sub.remove(); } }
    let er = $('.ag-node__err', node); const msg = wuErr(node);
    if (msg && !er) { er = document.createElement('span'); er.className = 'ag-node__err rmx-type-label-s-regular'; node.appendChild(er); }
    if (er) { if (msg) er.textContent = msg; else er.remove(); }
    node.classList.toggle('has-error', !!msg);
  }
  /* Wait has two modes, chosen in its settings: for a set time, or until a condition */
  function convertWait(node, mode) {
    if (mode === 'Until a condition') {
      if (!condState.has(node)) condState.set(node, { match: 'all', tests: [{ field: 'Onboarding Status', op: 'is equal to', val: 'Complete' }], after: { n: '', unit: 'hours' } });
      node.classList.add('ag-node--waituntil'); paintWU(node);
    } else {
      node.classList.remove('ag-node--waituntil', 'has-error'); const er = $('.ag-node__err', node); if (er) er.remove();
      $('.ag-node__text', node).textContent = waitText(node);
      for (let i = edges.length - 1; i >= 0; i--) { const f = edges[i]; if (f.a === node.dataset.node) { if (f.label === 'timeout') edges.splice(i, 1); else if (f.label === 'met') f.label = ''; } }   /* the two exits go back to a single line */
    }
    draw(); node.click();
  }
  /* ---- notify: who gets told ---- */
  const WHO = [['Property Manager', 'the PM'], ['Leasing Agent', 'the leasing agent'], ['Prospect', 'the prospect'], ['Maintenance Team', 'the maintenance team'], ['Accounting', 'accounting']];
  const noteState = new Map(); let curNote = null;
  const notifySet = node => { if (!noteState.has(node)) noteState.set(node, new Set([node.dataset.who || 'Property Manager'])); return noteState.get(node); };
  const PEOPLE = [['Maria Santos', 'Leasing Manager'], ['Daniel Okafor', 'Property Manager'], ['Priya Patel', 'Accounting'], ['Tom Reyes', 'Maintenance Lead'], ['Jordan Lee', 'Regional Manager'], ['Aisha Khan', 'Compliance']];
  const notePeople = new Map();
  const peopleOf = node => { if (!notePeople.has(node)) notePeople.set(node, []); return notePeople.get(node); };
  function notifyLabel(set, people) {
    const names = WHO.filter(w => set.has(w[0])).map(w => w[1]).concat(people || []);
    const who = names.length === 0 ? 'no one' : names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
    return 'Notify ' + who + ' that onboarding was completed';
  }
  /* who gets an email and who gets a text: two multi-selects, the same component as Settings */
  let curSel = {};
  const useEmail = new Map(), useText = new Map(), emailOn = n => useEmail.get(n) !== false, textOn = n => useText.get(n) === true;   /* the method boxes under Action Type: email on, text off to start */
  const noteSubj = new Map(), noteText = new Map(), noteMode = new Map(), noteTime = new Map(), emailTo = new Map(), textTo = new Map();
  const toOf = (map, node) => { if (!map.has(node)) map.set(node, map === emailTo ? new Set([...notifySet(node), ...peopleOf(node)]) : new Set()); return map.get(node); };
  const sameTo = node => { const a = toOf(emailTo, node), b = toOf(textTo, node); return a.size > 0 && a.size === b.size && [...a].every(x => b.has(x)); };
  const everyone = () => WHO.map(w => [w[0], '']).concat(PEOPLE);
  const syncRecips = node => { const all = new Set([...(emailOn(node) ? toOf(emailTo, node) : []), ...(textOn(node) ? toOf(textTo, node) : [])]); noteState.set(node, new Set(WHO.map(w => w[0]).filter(n => all.has(n)))); notePeople.set(node, PEOPLE.map(x => x[0]).filter(n => all.has(n))); };
  const SB_FIELDS = ['Prospect', 'Unit', 'Property', 'Move-in Date', 'Onboarding Status', 'Due Date'];
  const SB_DEFAULTS = { 'note-subj': 'Onboarding completed for [Prospect]', 'note-msg': '[Prospect] has completed all onboarding steps for [Unit]', 'note-text': '[Prospect] has completed onboarding for [Unit].' };
  const sbMenu = (target, label) => '<div class="ag-tpl" data-sb><button type="button" class="ag-iconbtn" aria-label="' + label + ' options" aria-haspopup="menu" data-sb-btn>' + ic('menu') + '</button>' +
    '<div class="rmx-menu rmx-menu--list ag-tpl__menu" role="menu" data-sb-menu data-sb-target="' + target + '" hidden>' +
    '<button type="button" role="menuitem" data-value="builder" data-sb-builder>Script Builder</button><button type="button" role="menuitem" data-value="restore" data-sb-restore>Restore Default</button></div></div>';
  const emailCard = node => {
    const mode = noteMode.get(node) || 'Plain Text', msg = noteMsg.get(node) != null ? noteMsg.get(node) : TPLS[0][1];
    return '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Email</div><div class="ag-sec__body">' +
      '<div data-ag-mount="email"></div>' +
      '<div class="rmx-field" data-rmx-component="Input Field"><div class="ag-fieldhead"><span class="rmx-field__label">Subject</span>' + sbMenu('note-subj', 'Subject') + '</div><div class="rmx-field__box"><input type="text" data-k="note-subj" aria-label="Subject" value="' + esc(noteSubj.get(node) != null ? noteSubj.get(node) : 'Onboarding completed for [Prospect]') + '"></div></div>' +
      '<div class="rmx-field" data-rmx-component="Text Box"><div class="ag-fieldhead"><span class="rmx-field__label">Email Body</span><div class="ag-modes" role="group" aria-label="Email body">' + ['Plain Text', 'Template'].map(m => '<button type="button" class="ag-mode' + (m === mode ? ' is-on' : '') + '" data-mode="' + m + '">' + m + '</button>').join('') + '</div>' +
      (mode === 'Template' ? '' : sbMenu('note-msg', 'Email Body')) + '</div>' + (mode === 'Template' ? '<div class="rmx-field ag-tsearch" data-ag-tsearch data-rmx-component="Input Field"><div class="rmx-field__box">' + ic('search') + '<input type="text" data-k="tpl-q" placeholder="Search templates" aria-label="Search templates" autocomplete="off" value="' + esc((TPLS.find(t => t[1] === msg) || [''])[0]) + '"></div><div class="rmx-menu" data-tpl-menu hidden></div></div>' : '') +
      (mode === 'Template' ? '' : '<div class="rmx-field__box ag-textarea ag-textarea--lg"><textarea data-k="note-msg" aria-label="Email Body" placeholder="Write the message to send">' + esc(msg) + '</textarea></div>') + '</div></div></div>';
  };
  const textCard = node => '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Text</div><div class="ag-sec__body">' + '<div data-ag-mount="text"></div>' + (emailOn(node) ? chk('text-same', 'Same recipients as email', sameTo(node)) : '') +
    '<div class="rmx-field" data-rmx-component="Text Box"><div class="ag-fieldhead"><span class="rmx-field__label">Text Message</span>' + sbMenu('note-text', 'Text Message') + '</div><div class="rmx-field__box ag-textarea"><textarea data-k="note-text" aria-label="Text Message" placeholder="Write the text to send">' + esc(noteText.get(node) != null ? noteText.get(node) : '[Prospect] has completed onboarding for [Unit].') + '</textarea></div></div>' +
'</div></div>';   /* Scheduled Time is hidden for now */
  function renderNotify(node) {
    curNote = node; const set = notifySet(node);
    paneNote.innerHTML = headHtml('campaign-outline', 'note', 'Notify', $('.ag-node__text', node).textContent.trim(), delAttr(node)) +
      '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">' + dd('Action Type', 'Notify', ['Notify', 'Send to RMR'], 'acttype') + '<div class="ag-methods"><span class="rmx-field__label">Send by</span>' + chk('use-email', 'Email', emailOn(node)) + chk('use-text', 'Text', textOn(node)) + '</div></div></div>' +
      (emailOn(node) ? emailCard(node) : '') + (textOn(node) ? textCard(node) : '') +
      (edges.some(e => e.a === node.dataset.node && isBack(e)) ? '<div class="ag-sec"><div class="ag-sec__body"><div class="rmx-field" data-rmx-component="Input Field"><span class="rmx-field__label">Repeat up to (times)</span><div class="rmx-field__box"><input type="number" min="1" data-k="note-max" value="' + esc(node.dataset.max || '') + '" placeholder="No limit" aria-label="Repeat up to"></div><span class="ag-after__hint rmx-type-label-s-regular">Each repeat waits, then checks again. After the last one the workflow stops.</span></div></div></div>' : '') +
      '<div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneNote));
    curSel = {};
    [['email', emailTo, 'Send email to'], ['text', textTo, 'Send text to']].forEach(([k, map, label]) => {
      const host = $('[data-ag-mount="' + k + '"]', paneNote); if (!host || !window.agMulti) return;
      curSel[k] = window.agMulti({ label, names: everyone(), selected: [...toOf(map, node)], noun: 'recipients', onChange: names => {
        map.set(node, new Set(names)); syncRecips(node);
        const c = $('[data-k="text-same"]', paneNote); if (c) c.dataset.checked = String(sameTo(node));   /* ticked only while the two lists match */
        if (node.hasAttribute('data-keep-title')) return;   /* a reminder keeps its own title */
        const text = whoText(node); $('.ag-node__text', node).textContent = text; $('.ag-insp__title', paneNote).textContent = text; draw();
      } });
      host.appendChild(curSel[k]);
    });
  }
  /* who to notify: one dropdown of roles and people */
  const whoCur = node => { const pp = peopleOf(node); return pp.length ? pp[0] : ([...notifySet(node)][0] || WHO[0][0]); };
  const whoText = node => notifyLabel(notifySet(node), peopleOf(node));
  paneNote.addEventListener('click', e => {
    if (!curNote || e.target.closest('[data-ag-connsec]')) return;
    const closeAll = () => $$('[data-ag-menu]', paneNote).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } });
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; closeAll(); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) {
      const d = o.closest('[data-ag-dd]'), v = o.dataset.value; $('[data-ag-value]', d).textContent = v; closeAll();
      if (d.dataset.k === 'acttype' && v === 'Send to RMR') { convertToRmr(curNote); return; }
      if (d.dataset.k === 'etpl') { const t = TPLS.find(x => x[0] === v); if (t) { noteMsg.set(curNote, t[1]); const ta = $('[data-k="note-msg"]', paneNote); if (ta) ta.value = t[1]; } return; }
    }
  });
  paneNote.addEventListener('click', e => {
    if (!curNote) return;
    const md = e.target.closest('[data-mode]');
    if (md) { noteMode.set(curNote, md.dataset.mode); renderNotify(curNote); }
  });
  /* Template mode: type to search the templates, pick one to fill the (read-only) body */
  const tplFill = (q, all) => { const m = $('[data-tpl-menu]', paneNote); if (!m) return; const rows = TPLS.filter(t => all || t[0].toLowerCase().includes(q.trim().toLowerCase())); m.innerHTML = rows.length ? rows.map(t => '<button type="button" data-value="' + esc(t[0]) + '">' + esc(t[0]) + '</button>').join('') : '<div class="ag-tpl__head rmx-type-label-s-regular">No templates match</div>'; m.hidden = false; };
  paneNote.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.k === 'tpl-q') tplFill(e.target.value, true); });
  paneNote.addEventListener('click', e => { if (e.target.dataset && e.target.dataset.k === 'tpl-q') tplFill(e.target.value, true); });
  paneNote.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.k === 'tpl-q') tplFill(e.target.value, false); });
  paneNote.addEventListener('click', e => {
    const b = e.target.closest('[data-tpl-menu] [data-value]'); if (!b || !curNote) return;
    const t = TPLS.find(x => x[0] === b.dataset.value); if (!t) return;
    noteMsg.set(curNote, t[1]); const ta = $('[data-k="note-msg"]', paneNote); if (ta) ta.value = t[1]; $('[data-k="tpl-q"]', paneNote).value = t[0]; $('[data-tpl-menu]', paneNote).hidden = true;
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-tsearch]')) { const m = $('[data-tpl-menu]', paneNote); if (m) m.hidden = true; } });
  /* the field menus: Script Builder inserts a [Field()] token at the cursor, Restore Default puts the starting text back */
  const sbEl = menu => $('[data-k="' + menu.dataset.sbTarget + '"]', paneNote);
  const sbSet = (menu, val) => { const el = sbEl(menu); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const sbClose = () => $$('[data-sb-menu]', paneNote).forEach(m => { m.hidden = true; });
  paneNote.addEventListener('click', e => {
    if (!curNote) return;
    const bt = e.target.closest('[data-sb-btn]');
    if (bt) { e.stopPropagation(); const m = $('[data-sb-menu]', bt.parentNode), open = !m.hidden; sbClose(); closeTpl(); if (!open) { m.innerHTML = '<button type="button" role="menuitem" data-value="builder" data-sb-builder>Script Builder</button><button type="button" role="menuitem" data-value="restore" data-sb-restore>Restore Default</button>'; m.hidden = false; } return; }
    const m = e.target.closest('[data-sb-menu]'); if (!m) return;
    if (e.target.closest('[data-sb-restore]')) { sbSet(m, SB_DEFAULTS[m.dataset.sbTarget]); sbClose(); return; }
    if (e.target.closest('[data-sb-builder]')) { e.stopPropagation(); m.innerHTML = '<div class="ag-tpl__head rmx-type-label-s-regular">Insert a field</div>' + SB_FIELDS.map(f => '<button type="button" role="menuitem" data-value="' + f + '" data-sb-field="' + f + '">' + f + '</button>').join(''); return; }
    const f = e.target.closest('[data-sb-field]');
    if (f) { const el = sbEl(m), tok = '[' + f.dataset.sbField.replace(/[^A-Za-z]/g, '') + '()]', a = el.selectionStart != null ? el.selectionStart : el.value.length, z = el.selectionEnd != null ? el.selectionEnd : a; sbSet(m, el.value.slice(0, a) + tok + el.value.slice(z)); sbClose(); el.focus(); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-sb]')) sbClose(); });
  paneNote.addEventListener('rmx:change', e => {
    const m = e.target.closest && e.target.closest('[data-k="use-email"], [data-k="use-text"]');
    if (m && curNote) { (m.dataset.k === 'use-email' ? useEmail : useText).set(curNote, e.detail.checked); syncRecips(curNote); const text = whoText(curNote); $('.ag-node__text', curNote).textContent = text; draw(); renderNotify(curNote); return; }
  });
  paneNote.addEventListener('rmx:change', e => {
    const c = e.target.closest && e.target.closest('[data-k="text-same"]'); if (!c || !curNote || !e.detail.checked) return;
    const names = [...toOf(emailTo, curNote)]; textTo.set(curNote, new Set(names)); if (curSel.text) curSel.text.setSelected(names);   /* prefill the text list from the email list; it stays editable */
    syncRecips(curNote); const text = whoText(curNote); $('.ag-node__text', curNote).textContent = text; $('.ag-insp__title', paneNote).textContent = text; draw();
  });
  paneNote.addEventListener('input', e => { const k = e.target.dataset.k; if (!curNote) return; if (k === 'note-subj') noteSubj.set(curNote, e.target.value); if (k === 'note-text') noteText.set(curNote, e.target.value); if (k === 'note-time') noteTime.set(curNote, e.target.value); });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', paneNote).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } }); });

  /* message templates: picking one fills the message field */
  const TPLS = [['Onboarding completed', '[Prospect] has completed all onboarding steps for [Unit]'], ['Onboarding needs attention', '[Prospect] still has onboarding steps outstanding for [Unit]. Please follow up.'], ['Onboarding overdue', 'Onboarding for [Prospect] in [Unit] is overdue.'], ['Documents received', '[Prospect] has uploaded the requested documents for [Unit].']];
  const noteMsg = new Map();
  const closeTpl = () => { const m = $('[data-ag-tpl-menu]', paneNote); if (m) { m.hidden = true; $('[data-ag-tpl-btn]', paneNote).setAttribute('aria-expanded', 'false'); } };
  paneNote.addEventListener('input', e => { if (e.target.dataset.k === 'note-msg' && curNote) noteMsg.set(curNote, e.target.value); if (e.target.dataset.k === 'note-max' && curNote) { curNote.dataset.max = e.target.value; draw(); } });
  paneNote.addEventListener('click', e => {
    const b = e.target.closest('[data-ag-tpl-btn]');
    if (b) { e.stopPropagation(); const m = $('[data-ag-tpl-menu]', paneNote), open = !m.hidden; m.hidden = open; b.setAttribute('aria-expanded', String(!open)); return; }
    const t = e.target.closest('[data-tpl]');
    if (t && curNote) { const msg = TPLS[+t.dataset.tpl][1]; $('[data-k="note-msg"]', paneNote).value = msg; noteMsg.set(curNote, msg); closeTpl(); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-tpl]')) closeTpl(); });
  /* ---- condition: the tests that decide whether the branch runs ---- */
  const CFIELDS = ['Onboarding Status', 'Pet type', 'Vehicle type', 'Unit requires move-in coordination', 'Unit', 'Record status', 'Lease type', 'Property'];
  const PRES = ['is on record'], COPS = ['is equal to', 'is not equal to'].concat(PRES), CMATCH = { any: 'Any condition is true', all: 'All conditions are true' };
  const INIT = { c1: [['Onboarding Status', 'is equal to', 'Complete']], w1: [['Onboarding Status', 'is equal to', 'Complete']], cp: [['Pet type', 'is equal to', 'Cat']], cv: [['Vehicle type', 'is equal to', 'Car']] };
  const condState = new Map(); let curCond = null;
  function condOf(node) {
    if (!condState.has(node)) {
      const id = node.dataset.node, tests = (INIT[id] || [['Record status', 'is equal to', 'Active']]).map(t => ({ field: t[0], op: t[1], val: t[2] }));
      condState.set(node, { match: id === 'c3' ? 'any' : 'all', tests, after: id === 'c1' && !simpleWait ? { n: '48', unit: 'hours' } : { n: '', unit: 'hours' } });   /* after: how long to wait after the trigger before checking */
    }
    return condState.get(node);
  }
  /* what each field can be compared with: a fixed list of choices, or free text (null) */
  const CVALUES = { 'Onboarding Status': ['Complete', 'Sent', 'In progress', 'Not started', 'Overdue'], 'Pet type': ['Cat', 'Dog', 'Bird', 'Other'], 'Vehicle type': ['Car', 'Truck', 'Motorcycle', 'Other'], 'Unit requires move-in coordination': ['Yes', 'No'], 'Record status': ['Active', 'Inactive'], 'Lease type': ['Fixed term', 'Month-to-month'], 'Unit': null, 'Property': null };
  const optsFor = t => CVALUES[t.field] ? (CVALUES[t.field].includes(t.val) ? CVALUES[t.field] : CVALUES[t.field].concat(t.val)) : null;
  const firstVal = f => CVALUES[f] ? CVALUES[f][0] : '';
  /* plain-language wording for yes/no fields, e.g. "prospect has a pet" / "prospect has no pet" */
  const YES = { 'Unit requires move-in coordination': ['unit requires move-in coordination', "unit doesn't require move-in coordination"] };
  function phrase(t) {
    if (PRES.includes(t.op)) return t.field.toLowerCase() + ' ' + t.op;
    if (YES[t.field] && (t.val === 'Yes' || t.val === 'No')) return YES[t.field][(t.val === 'Yes') === (t.op === 'is equal to') ? 0 : 1];
    return t.field.toLowerCase() + ' ' + t.op + ' ' + (t.val || '…');
  }
  const afterText = c => { const n = +c.after.n; return n > 0 ? n + ' ' + (n === 1 ? c.after.unit.replace(/s$/, '') : c.after.unit) : ''; };
  /* a condition is always worded as a question: "Is pet type Cat?", "Is onboarding complete?" */
  const lc = x => x.charAt(0).toLowerCase() + x.slice(1);
  const DOES = { 'Unit requires move-in coordination': 'unit require move-in coordination' };
  function qpart(t) {
    const f = t.field, neg = t.op === 'is not equal to';
    if (PRES.includes(t.op)) return 'Is ' + f.toLowerCase() + ' on record';
    if (DOES[f] && (t.val === 'Yes' || t.val === 'No')) return 'Does ' + DOES[f].replace(/^(unit) /, '$1 ' + (((t.val === 'Yes') === !neg) ? '' : 'not ')) ;
    if (f === 'Onboarding Status') return 'Is onboarding' + (neg ? ' not ' : ' ') + (t.val ? t.val.toLowerCase() : '…');
    return 'Is ' + f.toLowerCase() + (neg ? ' not ' : ' ') + (t.val || '…');
  }
  const condLabel = c => c.tests.map((t, i) => i ? lc(qpart(t)) : qpart(t)).join(c.match === 'any' ? ' or ' : ' and ') + '?';
  /* the question is the title; a wait before checking is a subtitle under it */
  function paintCond(node) {
    const c = condOf(node), a = afterText(c); $('.ag-node__text', node).textContent = condLabel(c);
    let sub = $('.ag-node__sub', node);
    if (a && !sub) { sub = document.createElement('span'); sub.className = 'ag-node__sub rmx-type-label-s-regular'; node.appendChild(sub); }
    if (sub) { if (a) sub.textContent = 'Checked after ' + a; else sub.remove(); }
  }
  const condSummary = c => 'Takes the Yes path when ' + c.tests.map(phrase).join(c.match === 'any' ? ' or ' : ' and ') + '. Otherwise it takes the No path.';
  /* "If yes, go to" / "If no, go to": the two lines out of a condition */
  const routeOf = (node, lab) => edges.find(e => e.a === node.dataset.node && e.label === lab);
  const routeDd = (node, lab) => {
    const e = routeOf(node, lab), opts = $$('.ag-node[data-node]').filter(n => !noDelayFor(node, n)).map(n => n.dataset.node).filter(i => i !== node.dataset.node).map(nodeName);
    const wuExit = EXITS[lab] && lab !== 'limit' && isWU(node), CONT = 'Continue to next step';
    return '<div class="ag-then"><span class="ag-edgelabel ag-then__chip' + (EXITS[lab] ? ' ag-edgelabel--exit' : '') + ' rmx-type-label-s-regular" data-exit="' + lab + '" data-tip="' + (lab === 'timeout' ? (evd && e && isBack(e) ? 'Repeat' : 'Timeout') : labTxt(lab, node)) + '">' + chipIcon(lab, node) + '</span>' + dd('', e ? nodeName(e.b) : (wuExit ? CONT : 'Choose a step'), wuExit ? [CONT].concat(opts) : opts, 'route-' + lab) + '</div>';
  };
  /* With both a Yes and a No path, the No step moves to the side of the condition (as in the out of the box flow) so the two lines do not run down together */
  function placeBeside(cond, side, main) {
    side = side || 'no'; main = main || 'yes';
    const no = routeOf(cond, side); if (!no || !routeOf(cond, main)) return;
    const T = N(no.b), row = cond.closest('.ag-row'); if (!T || !row || T.classList.contains('ag-node--side') || edges.some(f => f !== no && f.b === no.b && f.label)) return;
    for (let i = edges.length - 1; i >= 0; i--) { const f = edges[i]; if (f !== no && f.b === no.b && !f.label && !f.loop && !isBack(f)) edges.splice(i, 1); }   /* the line it hung from before is replaced by the No path */
    const old = T.closest('.ag-row');
    row.appendChild(T); T.classList.add('ag-node--side'); T.style.left = (cond.offsetLeft + cond.offsetWidth + 101) + 'px';
    if (old && old !== row && !old.querySelector('.ag-node') && old.classList.contains('ag-row--ins')) old.remove();
  }
  function renderCondition(node) {
    if (isWU(node)) return renderWaitUntil(node);
    curCond = node; const c = condOf(node), text = $('.ag-node__text', node).textContent.trim(), L = t => '<span class="rmx-field__label">' + t + '</span>', waits = +c.after.n > 0;
    paneCond.innerHTML = headHtml('call-split', 'cond', 'Condition', text, delAttr(node)) +
      '<div class="ag-sec ag-sec--wu"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Condition</div><div class="ag-sec__body"><div class="ag-fieldgrp">' + L('If') +
      c.tests.map((t, i) => (i ? '<div class="ag-andor" role="group" aria-label="Match">' + ['all', 'any'].map(m => '<button type="button" class="ag-andor__btn rmx-type-label-s-regular" data-act="match" data-m="' + m + '" aria-pressed="' + (c.match === m) + '">' + (m === 'all' ? 'AND' : 'OR') + '</button>').join('') + '</div>' : '') + '<div class="ag-test" data-i="' + i + '">' + (i ? '<button type="button" class="ag-test__x" data-act="del-test" aria-label="Remove condition">' + ic('close') + '</button>' : '') + dd('', t.field, CFIELDS.includes(t.field) ? CFIELDS : CFIELDS.concat(t.field), 'field') +
        '<div class="ag-test__row">' + dd('', t.op, COPS, 'op') + (PRES.includes(t.op) ? '' : optsFor(t) ? dd('', t.val, optsFor(t), 'val') : '<div class="rmx-field" data-rmx-component="Input Field"><div class="rmx-field__box"><input type="text" data-k="val" value="' + esc(t.val) + '" placeholder="Enter a value" aria-label="Value"></div></div>') + '</div></div>').join('') +
      '<button type="button" class="ag-link rmx-type-label-m-regular ag-addtest" data-act="add-test">' + ic('add') + 'Add condition</button></div>' +
      (simpleWait ? '' : '<div class="ag-fieldgrp">' + chk('wait-on', 'Wait before checking', waits) + (waits ? '<div class="ag-after"><div class="rmx-field" data-rmx-component="Input Field"><div class="rmx-field__box"><input type="number" min="1" data-k="after-n" value="' + esc(c.after.n) + '" aria-label="Wait before checking"></div></div>' + dd('', c.after.unit, ['minutes', 'hours', 'days'], 'after-unit') + '</div>' : '') + '</div>') +
      '<div class="ag-fieldgrp">' + L('Then') + routeDd(node, 'yes') + routeDd(node, 'no') + '</div></div></div>' +
      '<div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneCond));
  }
  /* the Wait until panel reads as one sentence: Wait / Until [conditions] / Or up to [time] / Then [exits] */
  function renderWaitUntil(node) {
    curCond = node; const c = condOf(node), L = t => '<span class="rmx-field__label">' + t + '</span>', many = c.tests.length > 1;
    node.dataset.conditionMatch = c.match === 'any' ? 'any' : 'all';
    paneCond.innerHTML = headHtml(evd ? 'check-circle' : 'pause-circle', evd ? 'event' : 'wait', evd ? 'Event' : 'Wait', $('.ag-node__text', node).textContent.trim(), delAttr(node)) +
      '<div class="ag-sec ag-sec--wu"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">' +
      (evd ? '' : dd('Wait', 'Until a condition', WMODES, 'wmode')) +
      '<div class="ag-fieldgrp">' + L('Until') + dd('', wuEvent(node), WU_EVENTS(), 'wevent') + '</div>' +
      '<div class="ag-fieldgrp">' + L(evd ? 'Within (optional)' : 'Or up to') + '<div class="ag-after"><div class="rmx-field" data-rmx-component="Input Field"><div class="rmx-field__box"><input type="number" min="1" step="1" data-k="after-n" value="' + esc(node.dataset.waitN || '') + '"' + (evd ? ' placeholder="No time limit"' : '') + ' aria-label="Maximum time to wait"></div></div>' + dd('', node.dataset.waitUnit || 'days', WU_UNITS, 'after-unit') + '</div>' +
      (wuErr(node) ? '<span class="ag-fielderr rmx-type-label-s-regular" data-err>' + wuErr(node) + '</span>' : '') + '</div>' +
      (evd && node.dataset.waitN && edges.some(f => f.b === node.dataset.node && !f.loop) ? '<div class="ag-fieldgrp">' + chk('ev-rep', 'Repeat when it times out', repeats(node)) +
        (repeats(node) ? '<div class="rmx-field" data-rmx-component="Input Field"><span class="rmx-field__label">Repeat up to (times)</span><div class="rmx-field__box"><input type="number" min="1" step="1" data-k="ev-max" value="' + esc(node.dataset.max || '') + '" placeholder="No limit" aria-label="Repeat up to"></div></div><span class="ag-after__hint rmx-type-label-s-regular">Timeout goes back to the step you choose below and waits again. If the event still hasn’t happened after the last repeat, it takes the Timeout path.</span>' : '') + '</div>' : '') +
      (evd ? '<div class="ag-fieldgrp ag-fieldgrp--tight">' + chk('ms-on', 'Mark as milestone', node.classList.contains('is-milestone')) + '<p class="ag-ms__help rmx-type-label-s-regular">Records that already reached this event start here.</p></div>' : '') +
      '<div class="ag-fieldgrp">' + L('Then') + routeDd(node, 'met') + (evd && !node.dataset.waitN ? '' : routeDd(node, 'timeout')) + (evd && routeOf(node, 'timeout') && isBack(routeOf(node, 'timeout')) ? routeDd(node, 'limit') : '') + '</div></div></div>' +
      '<div class="ag-sec" data-ag-connsec></div>';
    renderConns(node, $('[data-ag-connsec]', paneCond));
  }
  /* keep the summary, the inspector title and the label on the canvas in step with the tests */
  const setSummary = () => {
    if (isWU(curCond)) {
      paintWU(curCond); const h = $('.ag-insp__title', paneCond); if (h) h.textContent = wuText(curCond); draw();
      const chip = $('[data-exit="timeout"]', paneCond); if (chip) { chip.innerHTML = chipIcon('timeout', curCond); chip.dataset.tip = 'Timeout'; }
      const er = $('[data-err]', paneCond), msg = wuErr(curCond);
      if (er) { if (msg) er.textContent = msg; else er.remove(); } else if (msg) $('.ag-after', paneCond).insertAdjacentHTML('afterend', '<span class="ag-fielderr rmx-type-label-s-regular" data-err>' + msg + '</span>');
      return;
    }
    const c = condOf(curCond), s = $('[data-ag-summary]', paneCond), h = $('.ag-insp__title', paneCond);
    if (s) s.textContent = condSummary(c);
    paintCond(curCond); if (h) h.textContent = condLabel(c);
    draw();
  };
  $$('.ag-node--waituntil').forEach(paintWU);
  /* Event delay: Repeat turns the Timeout path into a loop back to the step before the Event; the path it had becomes its final Timeout */
  const repeats = node => { const t = routeOf(node, 'timeout'); return !!t && isBack(t); };
  function setRepeat(node, on) {
    const id = node.dataset.node, t = routeOf(node, 'timeout'), lim = routeOf(node, 'limit');
    if (on) {
      const src = edges.find(f => f.b === id && !f.loop && f.a !== id); if (!src) return;
      if (t) { const prev = t.b; if (prev !== src.a) { t.b = src.a; if (!lim) edges.push({ a: id, b: prev, loop: false, hidden: false, label: 'limit' }); } }
      else edges.push({ a: id, b: src.a, loop: false, hidden: false, label: 'timeout' });
      if (!node.dataset.max) node.dataset.max = '2';
    } else {
      if (t && lim) { t.b = lim.b; edges.splice(edges.indexOf(lim), 1); } else if (lim) edges.splice(edges.indexOf(lim), 1);
      delete node.dataset.max;
    }
    draw(); renderCondition(node);
  }
  /* an Event can be marked as a milestone: it gets a flag badge */
  function setEventMs(node, on) {
    node.classList.toggle('is-milestone', on); let b = $('.ag-msbadge', node);
    if (on && !b) { b = document.createElement('span'); b.className = 'ag-msbadge rmx-type-label-s-regular'; b.innerHTML = ic('flag-outline', '') + 'Milestone'; $('.ag-node__tagrow', node).appendChild(b); }
    if (!on && b) b.remove(); draw();
  }
  $$('.ag-node--waituntil[data-event-ms]').forEach(n => setEventMs(n, true));
  paneCond.addEventListener('input', e => {
    const k = e.target.dataset.k, row = e.target.closest('.ag-test');
    if (k === 'ev-max' && isWU(curCond)) { curCond.dataset.max = e.target.value; draw(); return; }
    if (k === 'after-n' && isWU(curCond)) {
      const was = !!curCond.dataset.waitN; curCond.dataset.waitN = e.target.value; setSummary();
      if (evd && was !== !!e.target.value) {   /* Event delay: the time limit is optional; without one there is no Timeout path */
        if (!e.target.value) { const i = edges.findIndex(f => f.a === curCond.dataset.node && f.label === 'timeout'); if (i >= 0) edges.splice(i, 1); draw(); }
        renderCondition(curCond); const inp = $('[data-k="after-n"]', paneCond); if (inp) inp.focus();
      }
      return;
    }
    if (k === 'after-n') { condOf(curCond).after.n = e.target.value; setSummary(); return; }
    if (k !== 'val' || !row) return;
    condOf(curCond).tests[+row.dataset.i].val = e.target.value; setSummary();
  });
  paneCond.addEventListener('rmx:change', e => {   /* "Wait before checking": ticking it shows the amount and unit */
    const rp = e.target.closest('[data-k="ev-rep"]'); if (rp && curCond) { setRepeat(curCond, !!e.detail.checked); return; }
    const m = e.target.closest('[data-k="ms-on"]'); if (m && curCond) { setEventMs(curCond, !!e.detail.checked); return; }
    const k = e.target.closest('[data-k="wait-on"]'); if (!k || isWU(curCond)) return;
    const c = condOf(curCond); c.after.n = e.detail.checked ? (+c.after.n > 0 ? c.after.n : '1') : ''; setSummary(); renderCondition(curCond);
  });
  paneCond.addEventListener('click', e => {
    if (e.target.closest('[data-ag-connsec]')) return;
    const c = condOf(curCond), closeAll = () => $$('[data-ag-menu]', paneCond).forEach(m => { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; });
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; closeAll(); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) {
      const d = o.closest('[data-ag-dd]'), v = o.dataset.value, k = d.dataset.k, row = d.closest('.ag-test');
      $('[data-ag-value]', d).textContent = v; $$('[data-value]', d).forEach(x => x.removeAttribute('aria-selected')); o.setAttribute('aria-selected', 'true'); closeAll();
      if (k === 'wmode') { if (v === 'For a set time') convertWait(curCond, v); return; }
      if (k === 'wevent') { curCond.dataset.wevent = v; setSummary(); return; }
      if (/^route-(yes|no|met|timeout|limit)$/.test(k)) {   /* where the Yes / No (or Done / Timed out) path goes: re-points (or adds) that line */
        const lab = k.slice(6), id = $$('.ag-node[data-node]').map(n => n.dataset.node).find(i => nodeName(i) === v), e = routeOf(curCond, lab);
        if (v === 'Continue to next step') { const k = edges.indexOf(e); if (k >= 0) edges.splice(k, 1); renderConns(curCond, $('[data-ag-connsec]', paneCond)); draw(); return; }
        if (id) { if (e) e.b = id; else edges.push({ a: curCond.dataset.node, b: id, loop: false, hidden: false, label: lab }); }
        if (isWU(curCond)) placeBeside(curCond, 'timeout', 'met'); else placeBeside(curCond);
        renderConns(curCond, $('[data-ag-connsec]', paneCond)); draw();
        if (evd && isWU(curCond) && lab === 'timeout') renderCondition(curCond);   /* pointing Timeout back at an earlier step makes it a repeat: show the repeat count */
        return;
      }
      if (k === 'after-unit') { if (isWU(curCond)) { curCond.dataset.waitUnit = v; setSummary(); return; } c.after.unit = v; }
      else if (k === 'match') c.match = v === CMATCH.all ? 'all' : 'any';
      else if (row) { const t = c.tests[+row.dataset.i], prev = t[k]; t[k] = v; if (k === 'field') { t.val = firstVal(v); setSummary(); renderCondition(curCond); return; } if (k === 'op' && (PRES.includes(v) !== PRES.includes(prev))) { if (!PRES.includes(v) && !t.val) t.val = firstVal(t.field); setSummary(); renderCondition(curCond); return; } }
      setSummary(); return;
    }
    const a = e.target.closest('[data-act]');
    if (a) {
      if (a.dataset.act === 'add-test') { const f = CFIELDS.find(x => !c.tests.some(t => t.field === x)) || CFIELDS[0]; c.tests.push({ field: f, op: 'is equal to', val: firstVal(f) }); }
      if (a.dataset.act === 'match') c.match = a.dataset.m;
      if (a.dataset.act === 'del-test') c.tests.splice(+a.closest('.ag-test').dataset.i, 1);
      setSummary(); renderCondition(curCond);
    }
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', paneCond).forEach(m => { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; }); });

  /* ---- undo and reset: snapshots of the whole workflow (nodes, steps, settings, connections, groups) ---- */
  const flow = $('[data-ag-flow]');
  const TRANSIENT = / (is-selected|is-droptarget|is-grouphl|is-dragging)(?=[ "])/g;
  const clone = v => JSON.parse(JSON.stringify(v));
  function snapshot() {
    const steps = [], conds = [], notes = [], people = [], msgs = [];
    state.forEach((v, el) => { if (el.isConnected) steps.push([el.dataset.step, clone(v)]); });
    condState.forEach((v, n) => { if (n.isConnected) conds.push([n.dataset.node, clone(v)]); });
    noteState.forEach((v, n) => { if (n.isConnected) notes.push([n.dataset.node, [...v]]); });
    notePeople.forEach((v, n) => { if (n.isConnected) people.push([n.dataset.node, v.slice()]); });
    noteMsg.forEach((v, n) => { if (n.isConnected) msgs.push([n.dataset.node, v]); });
    return JSON.stringify({ html: flow.innerHTML.replace(TRANSIENT, ''), edges, groups: [...groupOf], steps, conds, notes, people, msgs, stepSeq, nodeSeq });
  }
  function restore(str) {
    const d = JSON.parse(str);
    flow.innerHTML = d.html;
    edges.splice(0, edges.length, ...d.edges);
    groupOf.clear(); d.groups.forEach(g => groupOf.set(g[0], g[1]));
    state.clear(); d.steps.forEach(([id, v]) => { const el = $('[data-step="' + id + '"]'); if (el) state.set(el, v); });
    condState.clear(); d.conds.forEach(([id, v]) => { const n = N(id); if (n) condState.set(n, v); });
    noteState.clear(); d.notes.forEach(([id, v]) => { const n = N(id); if (n) noteState.set(n, new Set(v)); });
    notePeople.clear(); d.people.forEach(([id, v]) => { const n = N(id); if (n) notePeople.set(n, v); });
    noteMsg.clear(); d.msgs.forEach(([id, v]) => { const n = N(id); if (n) noteMsg.set(n, v); });
    stepSeq = d.stepSeq; nodeSeq = d.nodeSeq;
    curEl = curTrig = curCond = curNote = null; curOnb = $('[data-ag-onb]');
    clearSel(); showPane('none'); refreshGroupUI(); draw();
  }
  /* give every step, condition and notification its settings up front, so merely selecting one is not a change */
  $$('.ag-step').forEach(stateOf); $$('.ag-node--condition').forEach(condOf); $$('.ag-node--notify').forEach(n => { notifySet(n); peopleOf(n); if (n.dataset.msg != null) noteMsg.set(n, n.dataset.msg); });
  const hist = [snapshot()], initial = hist[0]; let hi = 0, busy = false;
  const undoBtn = $('[data-ag-undo]'), cancelBtn = $('[data-ag-cancel]'), saveBtn = $('[data-ag-save]'); let saved = initial;   /* Save marks the workflow as saved; Cancel goes back to it */
  function syncHist() {
    undoBtn.classList.toggle('is-off', hi === 0); undoBtn.setAttribute('aria-disabled', String(hi === 0));
  }
  function commit() {
    if (busy) return;
    const s = snapshot(); if (s === hist[hi]) return;
    hist.splice(hi + 1); hist.push(s); hi = hist.length - 1;
    if (hist.length > 100) { hist.shift(); hi--; }
    syncHist();
  }
  function undo() { if (hi === 0) return; busy = true; hi--; restore(hist[hi]); busy = false; syncHist(); }
  function cancel() { if (hist[hi] === saved) return; busy = true; restore(saved); hist.splice(hi + 1); hist.push(saved); hi = hist.length - 1; busy = false; syncHist(); }
  let ct; const schedule = ms => { clearTimeout(ct); ct = setTimeout(commit, ms); };
  ['click', 'drop', 'change'].forEach(t => document.addEventListener(t, e => { if (e.target.closest && e.target.closest('[data-ag-undo], [data-ag-cancel]')) return; schedule(80); }, true));
  document.addEventListener('input', () => schedule(500), true);
  undoBtn.addEventListener('click', () => { clearTimeout(ct); commit(); undo(); });
  cancelBtn.addEventListener('click', () => { clearTimeout(ct); commit(); cancel(); });
  saveBtn.addEventListener('click', () => { clearTimeout(ct); commit(); saved = hist[hi]; RMX.toast('Workflow saved'); });
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA)$/.test((e.target.tagName || ''))) { e.preventDefault(); clearTimeout(ct); commit(); undo(); }
  });
  syncHist();

  /* ---- the floating action bar above the selected step or node: move up, move down, delete ---- */
  function deleteStepEl(el) { const node = el.closest('[data-ag-onb]'); state.delete(el); el.remove(); selectOnb(node); draw(); }
  barEl = document.createElement('div'); barEl.className = 'ag-bar'; barEl.setAttribute('role', 'toolbar'); barEl.setAttribute('aria-label', 'Actions'); barEl.hidden = true;
  barEl.innerHTML = '<button type="button" data-bar="up" aria-label="Move up">' + ic('arrow-upward') + '</button><button type="button" data-bar="down" aria-label="Move down">' + ic('arrow-downward') + '</button><span class="ag-bar__sep"></span><button type="button" data-bar="del" aria-label="Delete">' + ic('delete-filled') + '</button>';
  stage.appendChild(barEl);
  /* what can this item swap with? steps: their neighbours in the RMR step; nodes on the main line (not part of a branch): their neighbours on the line; added nodes: their neighbours in the bottom row */
  function moveTargets(el) {
    if (el.classList.contains('ag-step') || (el.parentElement && el.parentElement.hasAttribute('data-ag-extra'))) return { up: el.previousElementSibling, down: el.nextElementSibling };
    const rows = $$('.ag-row--t1, .ag-row--onb, .ag-row--cond, .ag-row--notify, .ag-row--ins'), i = rows.indexOf(el.parentElement);
    if (i < 0) return { up: null, down: null };
    const at = k => (rows[k] && !rows[k].classList.contains('ag-row--cond') ? $('.ag-node', rows[k]) : null);   /* the condition and what hangs off it stay put */
    if (rows[i].classList.contains('ag-row--cond')) return { up: null, down: null };
    return { up: i > 0 ? at(i - 1) : null, down: i < rows.length - 1 ? at(i + 1) : null };
  }
  function updateBar() {
    if (!barEl) return;
    const el = $('.ag-step.is-selected') || $('.ag-node.is-selected');
    if (!el || !el.offsetParent) { barEl.hidden = true; return; }
    const t = moveTargets(el);
    $('[data-bar="up"]', barEl).setAttribute('aria-disabled', String(!t.up));
    $('[data-bar="down"]', barEl).setAttribute('aria-disabled', String(!t.down));
    barEl.hidden = false;
    const b = box(el);
    barEl.style.left = Math.max(4, b.r - barEl.offsetWidth) + 'px'; barEl.style.top = (b.t - barEl.offsetHeight - 8) + 'px';
  }
  barEl.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('[data-bar]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const step = $('.ag-step.is-selected'), node = $('.ag-node.is-selected'), el = step || node;
    if (b.dataset.bar === 'del') { if (step) deleteStepEl(step); else if (node) deleteNode(node); return; }
    if (!el) return;
    const t = moveTargets(el), to = t[b.dataset.bar]; if (!to) return;
    if (el.classList.contains('ag-step') || el.parentElement.hasAttribute('data-ag-extra')) {
      if (b.dataset.bar === 'up') el.parentNode.insertBefore(el, to); else el.parentNode.insertBefore(to, el);
    } else {
      /* a node on the main line trades places with its neighbour on the line; the branches stay where they are */
      const ra = el.parentElement, rb = to.parentElement; ra.appendChild(to); rb.appendChild(el);
      [ra, rb].forEach(r => { r.style.paddingLeft = Math.max(0, 664 - $('.ag-node', r).offsetWidth / 2) + 'px'; });
    }
    draw();
  });

  /* ---- dropdown menus float over the page and always fit on screen: they open downward, or upward when there is more room above, and scroll if they are still too tall ---- */
  const MENUS = '[data-ag-menu], [data-ag-gmenu], [data-ag-people-menu], [data-ag-tpl-menu]';
  function placeMenu(m) {
    const a = m.parentElement; if (!a) return;
    const r = a.getBoundingClientRect(), vh = window.innerHeight, gap = 4, margin = 8;
    const below = vh - r.bottom - gap - margin, above = r.top - gap - margin, want = Math.min(m.scrollHeight, 320);
    const up = below < want && above > below;
    const w = m.hasAttribute('data-ag-tpl-menu') ? Math.max(240, r.width) : r.width;
    m.style.position = 'fixed'; m.style.width = 'auto'; m.style.minWidth = w + 'px'; m.style.maxWidth = Math.min(380, window.innerWidth - 2 * margin) + 'px';
    const mw = Math.max(w, m.offsetWidth);
    m.style.left = Math.max(margin, Math.min(m.hasAttribute('data-ag-tpl-menu') ? r.right - mw : r.left, window.innerWidth - mw - margin)) + 'px'; m.style.right = 'auto';
    m.style.maxHeight = Math.max(96, up ? above : below) + 'px';
    if (up) { m.style.top = 'auto'; m.style.bottom = (vh - r.top + gap) + 'px'; } else { m.style.bottom = 'auto'; m.style.top = (r.bottom + gap) + 'px'; }
  }
  new MutationObserver(list => list.forEach(mu => { const t = mu.target; if (t.matches && t.matches(MENUS) && !t.hidden) placeMenu(t); }))
    .observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  const replaceOpen = () => $$(MENUS).forEach(m => { if (!m.hidden) placeMenu(m); });
  window.addEventListener('resize', replaceOpen);
  $('.ag-inspector').addEventListener('scroll', replaceOpen, true);

  /* ---- resizable inspector ---- */
  const rz = $('[data-ag-resizer]'), work = $('.ag-work'), MIN = 280, MAX = 720;
  const setW = w => work.style.setProperty('--ag-inspector-w', Math.min(MAX, Math.max(MIN, Math.round(w))) + 'px');
  const curW = () => $('.ag-inspector').getBoundingClientRect().width;
  rz.addEventListener('pointerdown', e => {
    e.preventDefault(); rz.setPointerCapture(e.pointerId);
    rz.classList.add('is-dragging'); document.body.classList.add('ag-resizing');
    const startX = e.clientX, startW = curW();
    const move = ev => setW(startW + (startX - ev.clientX));
    const up = () => { rz.classList.remove('is-dragging'); document.body.classList.remove('ag-resizing'); rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up); rz.removeEventListener('pointercancel', up); };
    rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up); rz.addEventListener('pointercancel', up);
  });
  rz.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); setW(curW() + 24); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setW(curW() - 24); }
  });
  rz.addEventListener('dblclick', () => setW(400));
})();

/* ---- multi-select dropdown (search, select all, count): Settings > Properties to Include, and Hand off > User ---- */
(() => {
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const box = (on, extra) => '<label class="rmx-check" data-checked="' + on + '" data-rmx-component="Checkbox"' + (extra || '') + '><span class="rmx-check__box"><svg class="rmx-icon rmx-icon--16"><use href="#check"></use></svg></span></label>';
  /* opts: label (optional), names, selected (names ticked at the start), noun ("Properties" / "users"), onChange(selectedNames, all) */
  function multi(opts) {
    const wrap = document.createElement('div'); wrap.className = 'ag-psel';
    wrap.innerHTML = '<div class="rmx-field" data-ag-psel data-rmx-component="Input Field">' + (opts.label ? '<span class="rmx-field__label">' + opts.label + '</span>' : '') +
      '<button type="button" class="rmx-field__box ag-psel__trigger" aria-haspopup="listbox" aria-expanded="false"><span data-psel-value></span><svg class="rmx-icon"><use href="#keyboard-arrow-down"></use></svg></button>' +
      '<div class="rmx-menu ag-psel__menu" hidden><div class="ag-psel__top">' + box(false, ' data-psel-all aria-label="Select all"') + '<div class="rmx-field__box ag-psel__search"><input type="text" placeholder="Search" aria-label="Search"></div></div>' +
      '<div class="ag-psel__list" role="listbox">' + (opts.allOption ? '<div class="ag-psel__row" data-name="' + esc(opts.allOption.toLowerCase()) + '">' + box(true, ' data-psel-allopt') + '<span class="rmx-type-paragraph-m-regular">' + esc(opts.allOption) + '</span></div>' : '') + opts.names.map(x => { const n = Array.isArray(x) ? x[0] : x, role = Array.isArray(x) ? x[1] : ''; return '<div class="ag-psel__row" data-name="' + esc((n + ' ' + role).toLowerCase()) + '" data-who="' + esc(n) + '">' + box(!opts.selected || opts.selected.includes(n), ' data-psel-item') + '<span class="ag-psel__txt"><span class="rmx-type-paragraph-m-regular">' + esc(n) + '</span>' + (role ? '<span class="ag-psel__role rmx-type-label-s-regular">' + esc(role) + '</span>' : '') + '</span></div>'; }).join('') + '</div>' +
      '<div class="ag-psel__foot rmx-type-paragraph-s-regular"><span data-psel-count></span><button type="button" class="ag-link" data-psel-clear>clear</button></div></div></div>';
    const root = wrap.firstElementChild, trig = root.querySelector('.ag-psel__trigger'), menu = root.querySelector('.ag-psel__menu'), all = root.querySelector('[data-psel-all]'), search = root.querySelector('input');
    const items = () => [...root.querySelectorAll('[data-psel-item]')], on = () => items().filter(i => i.dataset.checked === 'true'), nameOf = i => i.parentElement.dataset.who;
    const sync = silent => {
      const sel = on(), n = sel.length, t = items().length;
      root.querySelector('[data-psel-value]').textContent = n === t ? 'All selected' : n === 0 ? 'None selected' : n === 1 ? nameOf(sel[0]) : n + ' ' + (opts.noun || 'selected').toLowerCase();
      root.querySelector('[data-psel-count]').textContent = n + ' selected'; all.dataset.checked = String(n === t);
      const ao = root.querySelector('[data-psel-allopt]'); if (ao) ao.dataset.checked = String(n === t);   /* the all-properties option is on exactly when every property is */
      if (opts.onChange && !silent) opts.onChange(sel.map(nameOf), n === t);
    };
    const setAll = v => { items().forEach(i => { i.dataset.checked = String(v); }); sync(); };
    const open = v => {
      menu.hidden = !v; trig.setAttribute('aria-expanded', String(v));
      if (!v) return;
      /* stay on screen: open downward if it fits, else upward, and shrink the list to the room there is */
      const r = trig.getBoundingClientRect(), below = window.innerHeight - r.bottom - 12, above = r.top - 12, up = below < 220 && above > below, room = up ? above : below;
      menu.style.top = up ? 'auto' : (trig.offsetTop + trig.offsetHeight - 1) + 'px'; menu.style.bottom = up ? (root.offsetHeight - trig.offsetTop - 1) + 'px' : 'auto';   /* touches the field, borders overlapping */
      root.querySelector('.ag-psel__list').style.maxHeight = Math.max(96, Math.min(260, room - 104)) + 'px';
      search.focus({ preventScroll: true });
    };
    trig.addEventListener('click', e => { e.stopPropagation(); open(menu.hidden); });
    document.addEventListener('click', e => { if (!root.contains(e.target)) open(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') open(false); });
    root.addEventListener('rmx:change', e => { if (e.target.closest('[data-psel-all], [data-psel-allopt]')) setAll(e.detail.checked); else sync(); });   /* the shared checkbox script flips data-checked first */
    root.querySelector('[data-psel-clear]').addEventListener('click', () => setAll(false));
    search.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); root.querySelectorAll('.ag-psel__row').forEach(r => { r.hidden = !r.dataset.name.includes(q); }); });
    root.querySelectorAll('.ag-psel__row').forEach(r => r.addEventListener('click', e => { if (!e.target.closest('label.rmx-check')) r.querySelector('label.rmx-check').click(); }));
    wrap.setSelected = names => { items().forEach(i => { i.dataset.checked = String(names.includes(nameOf(i))); }); sync(true); };
    sync(); return wrap;
  }

  const host = document.querySelector('.ag-settings__props'), headLabel = document.querySelector('.ag-head__props');
  if (host) {
    const NAMES = ['1127 Blackwell', '1700 Bradford House', '410-415 Southblock', '5273 Sunrise View Circle', '720 2nd St.', 'Alaska', 'Birchwood Commons', 'Cedar Ridge Apartments', 'Dogwood Flats', 'Elm Street Lofts', 'Fairview Terrace', 'Garden Court', 'Harbor Point', 'Ironwood Villas', 'Juniper Place', 'Kingsley Manor', 'Lakeshore Towers', 'Maple Grove', 'North Park Residences', 'Oak Hollow', 'Pinecrest', 'Quarry Hill', 'Riverbend', 'Sycamore Square'];
    host.classList.add('ag-propsel'); host.innerHTML = '';
    host.appendChild(multi({ label: 'Properties to Include', allOption: '***All Properties', names: NAMES, noun: 'Properties', onChange: (sel, all) => { if (headLabel) headLabel.textContent = all ? 'All Properties' : sel.length === 1 ? sel[0] : sel.length === 0 ? 'No Properties' : sel.length + ' Properties'; } }));
  }
  window.agMulti = multi;
  document.querySelectorAll('.ag-udd').forEach(u => u.replaceWith(multi({ names: [['Jordan Lee', 'Property Manager'], ['Priya Shah', 'Regional Manager'], ['Marcus Reed', 'Leasing Agent'], ['Elena Torres', 'Maintenance Supervisor'], ['Sam Okafor', 'Accounting']], selected: ['Jordan Lee'], noun: 'users' })));
})();

/* ---- version dropdown in the header: switches between the versions of the workflow ---- */
(() => {
  const root = document.querySelector('[data-ag-ver]'); if (!root) return;
  const btn = root.querySelector('[data-ag-ver-btn]'), menu = root.querySelector('.rmx-menu');
  const open = v => { menu.hidden = !v; btn.setAttribute('aria-expanded', String(v)); root.dataset.open = String(v); };
  btn.addEventListener('click', e => { e.stopPropagation(); open(menu.hidden); });
  document.addEventListener('click', e => { if (!root.contains(e.target)) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') open(false); });
})();

/* ---- Milestone: a flag on the main path. It does nothing as the run passes it; records that already meet its condition start here.
        Its condition is built exactly like a Condition step's: If [field] [is equal to] [value], AND / OR, Add condition ---- */
(() => {
  const $ = (q, r) => (r || document).querySelector(q), $$ = (q, r) => [...(r || document).querySelectorAll(q)];
  const pane = $('[data-ag-pane="milestone"]'); if (!pane) return;
  const FIELDS = ['Onboarding Status', 'Pet type', 'Vehicle type', 'Unit requires move-in coordination', 'Unit', 'Record status', 'Lease type', 'Property'], OPS = ['is equal to', 'is not equal to', 'is on record'], PRES = ['is on record'];
  const VALS = { 'Onboarding Status': ['Not started', 'Sent', 'In progress', 'Complete', 'Overdue'], 'Pet type': ['Cat', 'Dog', 'Bird', 'Other'], 'Vehicle type': ['Car', 'Truck', 'Motorcycle', 'Other'], 'Unit requires move-in coordination': ['Yes', 'No'], 'Record status': ['Active', 'Inactive'], 'Lease type': ['Fixed term', 'Month-to-month'] };
  const st = new Map(); let cur = null;
  const esc = t => { const d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; };
  const ic = n => '<svg class="rmx-icon"><use href="#' + n + '"></use></svg>';
  const dd = (label, val, opts, k) => '<div class="rmx-field" data-ag-dd data-k="' + k + '" data-rmx-component="Input Field">' + (label ? '<span class="rmx-field__label">' + label + '</span>' : '') + '<button type="button" class="rmx-field__box" data-ag-trigger><span data-ag-value>' + esc(val) + '</span>' + ic('keyboard-arrow-down') + '</button><div class="rmx-menu rmx-menu--list" data-ag-menu hidden>' + opts.map(o => '<button type="button" data-value="' + esc(o) + '"' + (o === val ? ' aria-selected="true"' : '') + '>' + esc(o) + '</button>').join('') + '</div></div>';
  const optsFor = t => VALS[t.field] ? (VALS[t.field].includes(t.val) ? VALS[t.field] : VALS[t.field].concat(t.val)) : null;
  const S = n => { if (!st.has(n)) st.set(n, { name: $('.ag-node__text', n).textContent.trim(), match: 'all', tests: [{ field: n.dataset.msField || 'Onboarding Status', op: n.dataset.msOp || 'is equal to', val: n.dataset.msVal || 'Complete' }] }); return st.get(n); };
  window.renderMilestone = function (node) {
    cur = node; const s = S(node);
    pane.innerHTML = '<div class="ag-insp__head ag-insp__head--two ag-insp__head--milestone"><svg class="ag-insp__ico ag-insp__ico--milestone"><use href="#flag-outline"></use></svg><div class="ag-insp__titles"><span class="ag-insp__kind rmx-type-label-s-regular">Milestone</span><span class="ag-insp__title rmx-type-paragraph-s-semibold" data-ag-headname>' + esc(s.name) + '</span></div><button type="button" class="ag-trash" aria-label="Delete milestone" data-act="del-node" data-del="' + node.dataset.node + '">' + ic('delete-filled') + '</button></div>' +
      '<div class="ag-sec"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Settings</div><div class="ag-sec__body">' +
      '<div class="rmx-field" data-rmx-component="Input Field"><span class="rmx-field__label">Name</span><div class="rmx-field__box"><input type="text" data-k="ms-name" value="' + esc(s.name) + '" aria-label="Milestone name"></div></div>' +
      '<p class="ag-ms__help rmx-type-label-s-regular">A marker on the main path. It does not send, wait or check anything as the run passes it. Records that already meet the condition below start here.</p></div></div>' +
      '<div class="ag-sec ag-sec--wu"><div class="ag-sec__head rmx-type-paragraph-s-semibold">Condition</div><div class="ag-sec__body"><div class="ag-fieldgrp"><span class="rmx-field__label">Start here when</span>' +
      s.tests.map((t, i) => (i ? '<div class="ag-andor" role="group" aria-label="Match">' + ['all', 'any'].map(m => '<button type="button" class="ag-andor__btn rmx-type-label-s-regular" data-act="ms-match" data-m="' + m + '" aria-pressed="' + (s.match === m) + '">' + (m === 'all' ? 'AND' : 'OR') + '</button>').join('') + '</div>' : '') +
        '<div class="ag-test" data-i="' + i + '">' + (i ? '<button type="button" class="ag-test__x" data-act="ms-del-test" aria-label="Remove condition">' + ic('close') + '</button>' : '') + dd('', t.field, FIELDS.includes(t.field) ? FIELDS : FIELDS.concat(t.field), 'ms-field') +
        '<div class="ag-test__row">' + dd('', t.op, OPS, 'ms-op') + (PRES.includes(t.op) ? '' : optsFor(t) ? dd('', t.val, optsFor(t), 'ms-val') : '<div class="rmx-field" data-rmx-component="Input Field"><div class="rmx-field__box"><input type="text" data-k="ms-valtext" value="' + esc(t.val) + '" placeholder="Enter a value" aria-label="Value"></div></div>') + '</div></div>').join('') +
      '<button type="button" class="ag-link rmx-type-label-m-regular ag-addtest" data-act="ms-add-test">' + ic('add') + 'Add condition</button></div></div></div>' +
      '<div class="ag-sec" data-ag-connsec></div>';
    if (window.agRenderConns) window.agRenderConns(node, $('[data-ag-connsec]', pane));
  };
  pane.addEventListener('input', e => {
    if (!cur) return; const s = S(cur);
    if (e.target.dataset.k === 'ms-name') { s.name = e.target.value || 'Milestone'; $('.ag-node__text', cur).textContent = s.name; const h = $('.ag-insp__title', pane); if (h) h.textContent = s.name; window.agDraw && window.agDraw(); }
    if (e.target.dataset.k === 'ms-valtext') s.tests[+e.target.closest('.ag-test').dataset.i].val = e.target.value;
  });
  pane.addEventListener('click', e => {
    if (!cur || e.target.closest('[data-ag-connsec]')) return;
    const s = S(cur), closeAll = () => $$('[data-ag-menu]', pane).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } });
    const a = e.target.closest('[data-act]');
    if (a && /^ms-/.test(a.dataset.act)) {
      if (a.dataset.act === 'ms-add-test') { const f = FIELDS.find(x => !s.tests.some(t => t.field === x)) || FIELDS[0]; s.tests.push({ field: f, op: 'is equal to', val: VALS[f] ? VALS[f][0] : '' }); }
      if (a.dataset.act === 'ms-match') s.match = a.dataset.m;
      if (a.dataset.act === 'ms-del-test') s.tests.splice(+a.closest('.ag-test').dataset.i, 1);
      window.renderMilestone(cur); return;
    }
    const t = e.target.closest('[data-ag-trigger]');
    if (t) { e.stopPropagation(); const d = t.closest('[data-ag-dd]'), m = $('[data-ag-menu]', d), open = !m.hidden; closeAll(); m.hidden = open; d.dataset.open = String(!open); return; }
    const o = e.target.closest('[data-ag-menu] [data-value]');
    if (o) {
      const d = o.closest('[data-ag-dd]'), v = o.dataset.value, k = d.dataset.k, test = s.tests[+d.closest('.ag-test').dataset.i]; closeAll();
      if (k === 'ms-field') { test.field = v; test.val = VALS[v] ? VALS[v][0] : ''; window.renderMilestone(cur); return; }
      if (k === 'ms-op') { const was = PRES.includes(test.op); test.op = v; if (was !== PRES.includes(v)) { if (!test.val) test.val = VALS[test.field] ? VALS[test.field][0] : ''; window.renderMilestone(cur); return; } } if (k === 'ms-val') test.val = v;
      $('[data-ag-value]', d).textContent = v; $$('[data-value]', d).forEach(x => x.removeAttribute('aria-selected')); o.setAttribute('aria-selected', 'true');
    }
  });
  document.addEventListener('click', e => { if (!e.target.closest('[data-ag-dd]')) $$('[data-ag-menu]', pane).forEach(m => { if (!m.closest('[data-ag-connsec]')) { m.hidden = true; m.closest('[data-ag-dd]').dataset.open = 'false'; } }); });
})();
