// Visionneuse produit : clic / toucher sur une photo de la page -> plein écran, zoom (+/-, molette, pincement,
// double-clic), déplacement, précédent/suivant, Échap. Zones des photos : ZOOM (zoom.js, généré par zoom.py).
(function(){
  if (typeof ZOOM === 'undefined') return;
  const HD = typeof ZOOM_HD === 'undefined' ? true : ZOOM_HD;   // false dans le fichier HTML unique (pas de dossier z/)
  let MAXS = 4;                                    // ajusté à la résolution réelle de chaque photo
  const ico = {
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'
  };
  const zv = document.createElement('div');
  zv.id = 'zv'; zv.hidden = true; zv.setAttribute('role', 'dialog'); zv.setAttribute('aria-modal', 'true'); zv.setAttribute('aria-label', 'Photo produit agrandie');
  zv.innerHTML = `
    <div class="zv-top">
      <div class="zv-info"><span class="zv-cat"></span><span class="zv-count"></span></div>
      <div class="zv-tools">
        <button class="zv-b" data-a="out" aria-label="Dézoomer">${ico.minus}</button>
        <span class="zv-pct" aria-live="polite">100 %</span>
        <button class="zv-b" data-a="in" aria-label="Zoomer">${ico.plus}</button>
        <button class="zv-b" data-a="fit" aria-label="Taille initiale">${ico.fit}</button>
        <button class="zv-b zv-close" data-a="close" aria-label="Fermer">${ico.x}</button>
      </div>
    </div>
    <div class="zv-stage"><div class="zv-frame"><canvas class="zv-low"></canvas><img class="zv-hd" alt="" draggable="false"></div></div>
    <div class="zv-fiche" hidden><p class="zv-fl">Caractéristiques</p><div class="zv-fbox"><canvas class="zv-flow"></canvas><img class="zv-fimg" alt="Caractéristiques du produit, telles qu'imprimées dans le catalogue" draggable="false"></div></div>
    <button class="zv-nav zv-prev" data-a="prev" aria-label="Photo précédente">${ico.prev}</button>
    <button class="zv-nav zv-next" data-a="next" aria-label="Photo suivante">${ico.next}</button>
    <div class="zv-hint">Molette ou + / − pour zoomer · glisser pour déplacer</div>`;
  document.body.appendChild(zv);
  const hot = document.createElement('div'); hot.className = 'zv-hot'; hot.hidden = true; document.body.appendChild(hot);
  const tip = document.createElement('div'); tip.className = 'zv-tip'; tip.hidden = true; document.body.appendChild(tip);
  const q = s => zv.querySelector(s);
  const stage = q('.zv-stage'), frame = q('.zv-frame'), low = q('.zv-low'), hd = q('.zv-hd');
  const fiche = q('.zv-fiche'), fbox = q('.zv-fbox'), flow = q('.zv-flow'), fimg = q('.zv-fimg');
  const HAS_F = typeof FICHES !== 'undefined';

  // ---------- catalogue courant : clés de pages et liste des photos
  const keysOf = c => (c.pages || Array.from({length: c.n}, (_, i) => i + 1)).map(k => c.prefix.replace(/^p\//, '') + String(k).padStart(c.digits || 2, '0'));
  let items = [], cat = null;
  function listFor(c){
    if (cat === c) return items;
    cat = c; items = [];
    keysOf(c).forEach((key, page) => (ZOOM[key] || []).forEach((box, j) => items.push({page, key, n: j + 1, box})));
    return items;
  }

  // ---------- position d'une page à l'écran et photo sous le pointeur
  function pagesOnScreen(){
    const out = [];
    if (!pf || !curCat) return out;
    const mv = book.querySelector('.mview');
    if (mv){ out.push({page: idx, r: mv.getBoundingClientRect()}); return out; }
    const el = book.querySelector('.flip'); if (!el || !pf.getBoundsRect) return out;
    const b = pf.getBoundsRect(), er = el.getBoundingClientRect(), cur = pf.getCurrentPageIndex(), cnt = pf.getPageCount();
    const L = cur === 0 ? null : (cur % 2 ? cur : cur - 1), Rp = cur === 0 ? 0 : (L + 1 < cnt ? L + 1 : null);
    const x0 = er.left + b.left, y0 = er.top + b.top, w = b.pageWidth, h = b.height;
    if (L !== null) out.push({page: L, r: {left: x0, top: y0, width: w, height: h}});
    if (Rp !== null) out.push({page: Rp, r: {left: x0 + w, top: y0, width: w, height: h}});
    return out;
  }
  function hit(x, y){
    if (!curCat) return null;
    const list = listFor(curCat);
    for (const p of pagesOnScreen()){
      const r = p.r; if (x < r.left || x > r.left + r.width || y < r.top || y > r.top + r.height) continue;
      const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
      for (let i = 0; i < list.length; i++){
        const it = list[i]; if (it.page !== p.page) continue;
        const [bx, by, bw, bh] = it.box;
        if (fx >= bx && fx <= bx + bw && fy >= by && fy <= by + bh)
          return {i, rect: {left: r.left + bx * r.width, top: r.top + by * r.height, width: bw * r.width, height: bh * r.height}};
      }
    }
    return null;
  }
  const busyFlip = () => pf && pf.getState && pf.getState() !== 'read';

  // ---------- état de la visionneuse
  let openedAt = 0, cur = -1, s = 1, tx = 0, ty = 0, W = 0, H = 0, fw = 0, fh = 0, opened = false, loadId = 0;
  const pct = q('.zv-pct');
  function apply(anim){
    frame.style.transition = anim ? 'transform .28s cubic-bezier(.2,.7,.2,1)' : 'none';
    frame.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    pct.textContent = Math.round(s * 100) + ' %';
    zv.classList.toggle('zoomed', s > 1.01);
    q('[data-a=out]').disabled = s <= 1.001; q('[data-a=in]').disabled = s >= MAXS - .001;
  }
  function clamp(){
    const mx = Math.max(0, (fw * s - W) / 2), my = Math.max(0, (fh * s - H) / 2);
    tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
  }
  function zoomAt(ns, px, py, anim){            // px, py : point fixe, relatif au centre de la scène
    ns = Math.max(1, Math.min(MAXS, ns));
    tx = px - (px - tx) * ns / s; ty = py - (py - ty) * ns / s; s = ns;
    if (s === 1){ tx = 0; ty = 0; }
    clamp(); apply(anim);
  }
  function layout(){
    const sr = stage.getBoundingClientRect(); W = sr.width; H = sr.height;
    const it = items[cur], pr = pageRatio();
    const ar = (it.box[2] * 1) / (it.box[3] * pr);   // largeur / hauteur de la photo
    fw = Math.min(W * .94, H * .94 * ar); fh = fw / ar;
    frame.style.width = fw + 'px'; frame.style.height = fh + 'px';
  }
  // la photo n'est jamais agrandie bien au-delà de sa vraie résolution (sinon elle devient floue)
  let natW = 0;
  function fitNative(anim){
    if (!natW) return;
    const cap = natW * 1.25;
    if (fw > cap){ const k = cap / fw; fw *= k; fh *= k;
      frame.style.transition = anim ? 'width .25s ease, height .25s ease, transform .25s ease' : 'none';
      frame.style.width = fw + 'px'; frame.style.height = fh + 'px'; }
    MAXS = Math.max(2, Math.min(6, natW * 2 / fw));
    if (s > MAXS) s = MAXS;
    clamp(); apply(anim);
  }
  function pageRatio(){ return RATIO_PAGE[cat && cat.prefix] || (1287 / 910); }   // hauteur / largeur d'une page
  const RATIO_PAGE = {};

  // photos HD : fichiers z/<page>-<n>.jpg, ou paquets zp/<préfixe>-<n>.json (8 pages par paquet) quand ZOOM_HD = 'pack'
  const packs = {};
  function hdUrl(it, isFiche){
    const name = it.key + '-' + it.n + (isFiche && HD === 'pack' ? '#f' : '');
    if (HD !== 'pack') return Promise.resolve((isFiche ? 'zi/' : 'z/') + name + '.jpg');
    const m = it.key.match(/^(.*)-(\d+)$/), pk = m[1] + '-' + Math.floor((parseInt(m[2], 10) - 1) / 8);
    packs[pk] = packs[pk] || fetch('zp/' + pk + '.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    return packs[pk].then(d => d[name] || null);
  }
  // ---------- fiche : bloc de caractéristiques découpé dans la page (image HD zi/, sinon zone de la page)
  let fNat = 0, fRatio = 0;
  function loadFiche(it, my){
    const name = it.key + '-' + it.n, regs = HAS_F ? FICHES[name] : null;
    fimg.classList.remove('ok'); fimg.removeAttribute('src'); fiche.classList.remove('big'); fNat = 0;
    if (!regs){ fiche.hidden = true; zv.classList.add('nofiche'); return; }
    fiche.hidden = false; zv.classList.remove('nofiche');
    // aperçu immédiat découpé dans l'image de la page
    const pim = new Image();
    pim.onload = () => {
      if (my !== loadId) return;
      const W0 = pim.naturalWidth, H0 = pim.naturalHeight, parts = regs.map(([x, y, w, h]) => [x * W0, y * H0, w * W0, h * H0]);
      const cw = Math.max(...parts.map(p => p[2])), ch = parts.reduce((a, p) => a + p[3], 0) + 8 * (parts.length - 1);
      flow.width = Math.round(cw); flow.height = Math.round(ch); const g = flow.getContext('2d'); let y = 0;
      g.fillStyle = '#fff'; g.fillRect(0, 0, flow.width, flow.height);
      parts.forEach(p => { g.drawImage(pim, p[0], p[1], p[2], p[3], 0, y, p[2], p[3]); y += p[3] + 8; });
      if (!fRatio || !fNat){ fRatio = ch / cw; fNat = cw / W0 * 595 * 3; sizeFiche(); }
    };
    pim.src = pageUrl(it);
    fRatio = 0;
    if (HD){
      fimg.onload = () => { if (my !== loadId) return; fRatio = fimg.naturalHeight / fimg.naturalWidth; fNat = fimg.naturalWidth; fimg.classList.add('ok'); sizeFiche(); };
      hdUrl(it, true).then(u => { if (u && my === loadId) fimg.src = u; });
    }
  }
  function sizeFiche(){
    if (!fRatio || fiche.hidden) return;
    const cs = getComputedStyle(fiche), avail = fiche.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2, ptw = fNat / 3;                   // largeur imprimée (points)
    const big = fiche.classList.contains('big'), maxH = window.innerHeight * (big ? .62 : (innerWidth < 700 ? .3 : .34));
    let w = Math.min(ptw * 2.3, maxH / fRatio);
    if (!big) w = Math.min(w, avail);
    w = Math.max(Math.min(avail, 160), w);
    fbox.style.width = w + 'px'; fbox.style.height = w * fRatio + 'px';
    fiche.classList.toggle('scrollx', w > avail + 1);
    fiche.classList.toggle('canbig', !big && ptw * 2.3 > avail * 1.15);
    if (opened && cur >= 0 && s <= 1.01){ layout(); s = 1; tx = 0; ty = 0; apply(false); fitNative(false); }
  }
  // toucher la fiche (écran étroit) : l'agrandir pour la lire, toucher à nouveau pour revenir
  fbox.addEventListener('click', () => {
    if (!fiche.classList.contains('canbig') && !fiche.classList.contains('big')) return;
    fiche.classList.toggle('big'); sizeFiche();
  });
  function pageUrl(it){ return urls(cat)[it.page]; }
  function show(i, fromRect){
    cur = (i + items.length) % items.length; const it = items[cur], my = ++loadId;
    q('.zv-cat').textContent = (curBrand ? curBrand.name + ' · ' : '') + cat.name;
    q('.zv-count').textContent = 'Photo ' + (cur + 1) + ' / ' + items.length + ' · page ' + String(it.page + 1).padStart(2, '0');
    zv.classList.toggle('single', items.length < 2);
    hd.classList.remove('ok'); hd.removeAttribute('src'); natW = 0; MAXS = HD ? 4 : 3;
    loadFiche(it, my);
    // aperçu immédiat : la zone découpée dans l'image de la page (déjà chargée)
    const pim = new Image();
    pim.onload = () => {
      if (my !== loadId) return;
      RATIO_PAGE[cat.prefix] = pim.naturalHeight / pim.naturalWidth;
      const [bx, by, bw, bh] = it.box, sx = bx * pim.naturalWidth, sy = by * pim.naturalHeight, sw = bw * pim.naturalWidth, sh = bh * pim.naturalHeight;
      low.width = Math.max(1, Math.round(sw)); low.height = Math.max(1, Math.round(sh));
      low.getContext('2d').drawImage(pim, sx, sy, sw, sh, 0, 0, low.width, low.height);
      layout(); s = 1; tx = 0; ty = 0;
      if (fromRect){                                            // ouverture : la photo part de sa place dans la page
        const sr = stage.getBoundingClientRect();
        const cx = fromRect.left + fromRect.width / 2 - (sr.left + W / 2), cy = fromRect.top + fromRect.height / 2 - (sr.top + H / 2);
        frame.style.transition = 'none'; frame.style.transform = `translate(${cx}px, ${cy}px) scale(${fromRect.width / fw})`;
        frame.getBoundingClientRect();
      }
      apply(!!fromRect);
    };
    pim.src = pageUrl(it);
    if (HD){
      hd.onload = () => { if (my !== loadId) return; natW = hd.naturalWidth; hd.classList.add('ok'); fitNative(true); };
      hd.onerror = () => {};
      hdUrl(it).then(u => { if (u && my === loadId) hd.src = u; });
    }
    // précharger la photo suivante
    if (HD && items.length > 1){ const nx = items[(cur + 1) % items.length]; hdUrl(nx).then(u => { if (u) { const im = new Image(); im.src = u; } }); }
  }
  function open(i, rect){
    hot.hidden = true; tip.hidden = true;
    zv.hidden = false; opened = true; openedAt = Date.now(); zv.classList.remove('closing');
    requestAnimationFrame(() => zv.classList.add('on'));
    show(i, rect);
    q('.zv-close').focus({preventScroll: true});
  }
  function close(){
    if (!opened) return; opened = false; loadId++;
    const it = items[cur];
    zv.classList.remove('on'); zv.classList.add('closing');
    setTimeout(() => { if (!opened){ zv.hidden = true; zv.classList.remove('closing'); } }, 260);
    // revenir sur la page de la dernière photo vue
    if (it && pf){
      const shown = pagesOnScreen().some(p => p.page === it.page);
      if (!shown) jump(it.page);
    }
  }
  window.zvClose = close;
  window.zvTap = (x, y) => { const h = hit(x, y); if (!h) return false; open(h.i, h.rect); return true; };

  // ---------- boutons
  zv.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') close();
    else if (a === 'in') zoomAt(s * 1.5, 0, 0, true);
    else if (a === 'out') zoomAt(s / 1.5, 0, 0, true);
    else if (a === 'fit') zoomAt(1, 0, 0, true);
    else if (a === 'prev') show(cur - 1);
    else if (a === 'next') show(cur + 1);
  });
  // clic en dehors de la photo : fermer
  let moved = false;
  stage.addEventListener('click', e => { if (Date.now() - openedAt < 450) return; if (moved) { moved = false; return; } if (!frame.contains(e.target)) close(); });
  // molette : zoom vers le pointeur
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    const sr = stage.getBoundingClientRect();
    zoomAt(s * Math.exp(-e.deltaY * (e.deltaMode === 1 ? .05 : .0018)), e.clientX - sr.left - W / 2, e.clientY - sr.top - H / 2, false);
  }, {passive: false});
  // double-clic : zoom x2,5 / retour
  stage.addEventListener('dblclick', e => {
    if (!frame.contains(e.target)) return;
    const sr = stage.getBoundingClientRect();
    zoomAt(s > 1.01 ? 1 : 2.5, e.clientX - sr.left - W / 2, e.clientY - sr.top - H / 2, true);
  });
  // glisser (souris / doigt), pincement, balayage gauche/droite pour changer de photo
  const pts = new Map(); let start = null, pinch = null, lastTap = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    try { stage.setPointerCapture(e.pointerId); } catch (_) {} pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
    moved = false;
    if (pts.size === 1) start = {x: e.clientX, y: e.clientY, tx, ty, t: Date.now()};
    if (pts.size === 2){ const [a, b] = [...pts.values()]; pinch = {d: Math.hypot(a.x - b.x, a.y - b.y), s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2}; }
  });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pts.size === 2 && pinch){
      const [a, b] = [...pts.values()], sr = stage.getBoundingClientRect();
      zoomAt(pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, pinch.cx - sr.left - W / 2, pinch.cy - sr.top - H / 2, false);
      moved = true; return;
    }
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
    if (s > 1.01){ tx = start.tx + dx; ty = start.ty + dy; clamp(); apply(false); zv.classList.add('grabbing'); }
    else if (e.pointerType !== 'mouse'){ frame.style.transition = 'none'; frame.style.transform = `translate(${dx}px, 0)`; }
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); zv.classList.remove('grabbing');
    if (pts.size < 2) pinch = null;
    if (!start || pts.size) { if (!pts.size) start = null; return; }
    const dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Date.now() - start.t; start = null;
    if (s <= 1.01 && e.pointerType !== 'mouse'){
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) && items.length > 1){ show(cur + (dx < 0 ? 1 : -1)); return; }
      apply(true);
      if (!moved && dt < 300 && frame.contains(e.target)){            // double tap = zoom
        if (Date.now() - lastTap < 320){ const sr = stage.getBoundingClientRect(); zoomAt(2.5, e.clientX - sr.left - W / 2, e.clientY - sr.top - H / 2, true); lastTap = 0; }
        else lastTap = Date.now();
      }
    } else if (s > 1.01 && e.pointerType !== 'mouse' && !moved && dt < 300){
      if (Date.now() - lastTap < 320){ zoomAt(1, 0, 0, true); lastTap = 0; } else lastTap = Date.now();
    }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  // clavier (avant les raccourcis de la liseuse)
  document.addEventListener('keydown', e => {
    if (!opened) return;
    const k = e.key, handled = ['Escape', 'ArrowLeft', 'ArrowRight', '+', '=', '-', '_', '0'].includes(k);
    if (!handled) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === 'Escape') close();
    else if (k === 'ArrowLeft') show(cur - 1);
    else if (k === 'ArrowRight') show(cur + 1);
    else if (k === '+' || k === '=') zoomAt(s * 1.5, 0, 0, true);
    else if (k === '-' || k === '_') zoomAt(s / 1.5, 0, 0, true);
    else if (k === '0') zoomAt(1, 0, 0, true);
  }, true);
  window.addEventListener('resize', () => { if (opened && cur >= 0){ layout(); s = 1; tx = 0; ty = 0; apply(false); fitNative(false); sizeFiche(); } });

  // ---------- liseuse : survol (curseur loupe + contour) et clic sur une photo
  book.addEventListener('mousedown', e => {
    if (e.button !== 0 || busyFlip() || book.querySelector('.mview')) return;
    const h = hit(e.clientX, e.clientY); if (!h) return;
    e.stopPropagation(); e.preventDefault(); open(h.i, h.rect);
  }, true);
  book.addEventListener('mousemove', e => {
    if (busyFlip()) { hot.hidden = true; book.style.cursor = ''; return; }
    const h = hit(e.clientX, e.clientY);
    book.style.cursor = h ? 'zoom-in' : '';
    if (h){ Object.assign(hot.style, {left: h.rect.left + 'px', top: h.rect.top + 'px', width: h.rect.width + 'px', height: h.rect.height + 'px'}); hot.hidden = false; }
    else hot.hidden = true;
  });
  book.addEventListener('mouseleave', () => { hot.hidden = true; });
  ['wheel', 'scroll'].forEach(ev => window.addEventListener(ev, () => { hot.hidden = true; }, {passive: true}));
  document.getElementById('prev').addEventListener('click', () => { hot.hidden = true; });
  document.getElementById('next').addEventListener('click', () => { hot.hidden = true; });

  // ---------- indication à l'ouverture d'un catalogue qui contient des photos
  let tipped = false, tipT;
  new MutationObserver(() => {
    if (tipped || views.viewer.hidden || !curCat || !listFor(curCat).length) return;
    tipped = true;
    tip.textContent = (isTouch ? 'Touchez' : 'Cliquez sur') + ' une photo pour l’agrandir';
    tip.hidden = false; requestAnimationFrame(() => tip.classList.add('on'));
    clearTimeout(tipT); tipT = setTimeout(() => { tip.classList.remove('on'); setTimeout(() => { tip.hidden = true; }, 400); }, 3800);
  }).observe(views.viewer, {attributes: true, attributeFilter: ['hidden']});
})();
