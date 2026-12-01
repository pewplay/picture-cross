// ================================================================
//  PICTURE CROSS — PewPlay
//  @bg #efe6d2
//  @accent #e2603c
//  @light
//  @files art.js pictures.js
//  Nonogrammi su carta millimetrata: i numeri dicono quanti blocchi
//  pieni ci sono in ogni riga e colonna. Risolvi e scopri il disegno.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store } = PP;
  const A = PP.art;

  const GAME_ID = 'picture-cross';
  const PACKS = [
    { label: 'Small', desc: '5×5 pictures, quick to solve', key: 'small' },
    { label: 'Medium', desc: '10×10 pictures', key: 'medium' },
    { label: 'Large', desc: '15×15 mosaics, endless', key: 'large' },
  ];

  let pack = 0;
  let sol, N, name, ink, cells, rowClues, colClues, tool, painting, solvedAnim, puzzleIdx, mistakes, time, history;
  let geo = {}, btns = {};

  // mosaici 15×15 generati: simmetrici, con macchie morbide
  function mosaic(seed) {
    const r = A.rng(seed * 9173 + 11), n = 15, g = [];
    const cx = r() * 2 - 1, cy = r() * 2 - 1, sym = r() < 0.5;
    for (let y = 0; y < n; y++) {
      g.push('');
      for (let x = 0; x < n; x++) {
        const xx = sym ? Math.min(x, n - 1 - x) : x;
        const v = Math.sin(xx * 0.7 + cx * 3) + Math.cos(y * 0.6 + cy * 3) + Math.sin((xx + y) * 0.35 + seed);
        g[y] += v > 0.2 ? '#' : '.';
      }
    }
    // scarta righe completamente vuote o piene ripetute: rimescola
    if (g.filter(row => !row.includes('#')).length > 3) return mosaic(seed + 101);
    const cols = ['#2f6db5', '#7a3aa8', '#2e8b4a', '#c0392b', '#b37a00'];
    return [`Mosaic #${seed}`, cols[seed % cols.length], g];
  }
  function puzzleAt(i) {
    const key = PACKS[pack].key;
    if (key === 'large') return mosaic(i + 1);
    const list = window.PICTURES[key];
    return list[i % list.length];
  }
  const clues = line => { const out = []; let run = 0; for (const v of line) { if (v) run++; else if (run) { out.push(run); run = 0; } } if (run) out.push(run); return out.length ? out : [0]; };

  function load(i) {
    puzzleIdx = i;
    const [nm, col, rows] = puzzleAt(i);
    name = nm; ink = col; N = rows.length;
    sol = rows.map(r => [...r].map(ch => ch === '#'));
    cells = sol.map(r => r.map(() => 0));          // 0 vuota, 1 piena, 2 croce
    rowClues = sol.map(clues);
    colClues = sol[0].map((_, x) => clues(sol.map(r => r[x])));
    tool = 1; painting = null; solvedAnim = 0; mistakes = 0; time = 0; history = [];
  }
  function start() {
    const done = store.get(`done-${pack}`, []);
    let i = 0;
    const max = PACKS[pack].key === 'large' ? 9999 : window.PICTURES[PACKS[pack].key].length;
    while (done.includes(i) && i < max - 1) i++;
    load(store.get(`cur-${pack}`, null) ?? i);
    store.set('played', store.get('played', 0) + 1);
  }

  const lineOk = (line, clue) => { const c = clues(line); return c.length === clue.length && c.every((v, k) => v === clue[k]); };
  const rowDone = y => lineOk(cells[y].map(v => v === 1), rowClues[y]);
  const colDone = x => lineOk(cells.map(r => r[x] === 1), colClues[x]);
  function checkWin() {
    for (let y = 0; y < N; y++) if (!rowDone(y)) return;
    for (let x = 0; x < N; x++) if (!colDone(x)) return;
    solvedAnim = 0.001;
    const done = store.get(`done-${pack}`, []);
    if (!done.includes(puzzleIdx)) done.push(puzzleIdx);
    store.set(`done-${pack}`, done); store.set(`cur-${pack}`, puzzleIdx + 1);
    const bestKey = `t-${pack}-${puzzleIdx}`, prev = store.get(bestKey, null), rec = prev === null || time < prev;
    if (rec) store.set(bestKey, Math.round(time));
    sfx.win();
    PP.burst(geo.gx + geo.gw / 2, geo.gy + geo.gw / 2, [ink, '#fff', '#ffd166'], 60, 400, 4, 1.4, 200);
    PP.game.overDelay = 1700;
    PP.result({ title: `“${name}”`, text: 'Puzzle solved!', score: fmt(time), label: 'time', record: false,
      stats: [{ label: 'Solved', value: done.length }, { label: 'Best', value: fmt(Math.min(prev ?? 1e9, time)) }],
      buttons: [{ label: 'Next puzzle', onClick: () => { PP.hideMenu(); PP.state = 'playing'; load(puzzleIdx + 1); } }] });
  }
  const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 56;
    const maxR = Math.max(...rowClues.map(c => c.length)), maxC = Math.max(...colClues.map(c => c.length));
    const side = W / H > 1.25;
    const availW = side ? W - 190 : W - 16, availH = H - top - (side ? 14 : 84);
    const cell = Math.floor(Math.min(availW / (N + maxR * 0.62 + 0.4), availH / (N + maxC * 0.62 + 0.4), 56));
    const cw = cell * 0.62;
    const totalW = cell * N + maxR * cw, totalH = cell * N + maxC * cw;
    const ox = (side ? (W - 170) : W) / 2 - totalW / 2, oy = top + (availH - totalH) / 2;
    geo = { W, H, cell, cw, gx: ox + maxR * cw, gy: oy + maxC * cw, gw: cell * N, side, maxR, maxC, ox, oy };
  }

  function draw(ctx, W, H) {
    // scrivania di legno chiaro con foglio di carta millimetrata
    A.fillTex(ctx, 'wood', { color: '#c9a274', dark: '#9c7648', rings: 12, seed: 71, warp: 0.8 }, 0, 0, W, H);
    A.vignette(ctx, W, H, 0.35);
    if (!sol) return;
    layout();
    const { gx, gy, gw, cell, cw, maxR, maxC } = geo;
    const px = gx - maxR * cw - 14, py = gy - maxC * cw - 14, pw = gw + maxR * cw + 28, ph = gw + maxC * cw + 28;
    A.drop(ctx, 22, 8, 0.35, () => { ctx.fillStyle = '#fbf8f0'; ctx.fillRect(px, py, pw, ph); });
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#fcf9f1', scale: 0.6 }); ctx.fillRect(px, py, pw, ph);
    // righe azzurre della carta
    ctx.strokeStyle = 'rgba(80,140,200,.12)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = px + 6; x < px + pw; x += cell / 2) { ctx.moveTo(x, py); ctx.lineTo(x, py + ph); }
    for (let y = py + 6; y < py + ph; y += cell / 2) { ctx.moveTo(px, y); ctx.lineTo(px + pw, y); }
    ctx.stroke();
    // fasce di aiuto per riga/colonna sotto il cursore
    if (hover) { ctx.fillStyle = 'rgba(255,214,102,.18)'; ctx.fillRect(px, gy + hover[1] * cell, pw, cell); ctx.fillRect(gx + hover[0] * cell, py, cell, ph); }
    // indizi
    const fs = Math.max(9, Math.min(cw * 0.85, 16));
    for (let y = 0; y < N; y++) {
      const done = rowDone(y), cl = rowClues[y];
      cl.forEach((v, k) => PP.text(`${v}`, gx - (cl.length - k - 0.5) * cw, gy + (y + 0.5) * cell, fs, done ? 'rgba(60,60,70,.3)' : '#2b2b33', 'center', 800));
    }
    for (let x = 0; x < N; x++) {
      const done = colDone(x), cl = colClues[x];
      cl.forEach((v, k) => PP.text(`${v}`, gx + (x + 0.5) * cell, gy - (cl.length - k - 0.5) * cw, fs, done ? 'rgba(60,60,70,.3)' : '#2b2b33', 'center', 800));
    }
    // celle
    const reveal = solvedAnim > 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = cells[y][x], X = gx + x * cell, Y = gy + y * cell;
      if (v === 1) {
        const k = reveal ? clamp(solvedAnim * 3 - (x + y) * 0.04, 0, 1) : 0;
        ctx.fillStyle = reveal ? A.mix('#2b2b33', ink, k) : '#2b2b33';
        ctx.fillRect(X + 1.5, Y + 1.5, cell - 3, cell - 3);
        // tratto di matita: leggera texture
        ctx.globalAlpha = 0.18; ctx.fillStyle = A.pat(ctx, 'grain', { scale: 0.4 }); ctx.fillRect(X + 1.5, Y + 1.5, cell - 3, cell - 3); ctx.globalAlpha = 1;
      } else if (v === 2 && !reveal) {
        ctx.strokeStyle = 'rgba(200,70,50,.7)'; ctx.lineWidth = Math.max(1.2, cell * 0.06);
        const m = cell * 0.3; ctx.beginPath(); ctx.moveTo(X + m, Y + m); ctx.lineTo(X + cell - m, Y + cell - m); ctx.moveTo(X + cell - m, Y + m); ctx.lineTo(X + m, Y + cell - m); ctx.stroke();
      }
    }
    // griglia (ogni 5 una linea più marcata)
    for (let k = 0; k <= N; k++) {
      ctx.strokeStyle = k % 5 === 0 ? 'rgba(40,40,50,.75)' : 'rgba(40,40,50,.22)'; ctx.lineWidth = k % 5 === 0 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(gx + k * cell, gy); ctx.lineTo(gx + k * cell, gy + gw); ctx.moveTo(gx, gy + k * cell); ctx.lineTo(gx + gw, gy + k * cell); ctx.stroke();
    }
    // strumenti
    const bw = 104, bh = 44;
    const tx = geo.side ? W - 150 : W / 2 - bw - 6 - 30, ty = geo.side ? H / 2 - 70 : H - bh - 18;
    const step = geo.side ? [0, bh + 10] : [bw + 10, 0];
    btns.fill = toolBtn(ctx, tx, ty, bw, bh, 'Fill', tool === 1, 1);
    btns.cross = toolBtn(ctx, tx + step[0], ty + step[1], bw, bh, 'Cross', tool === 2, 2);
    btns.undo = A.button(ctx, tx + step[0] * 2 + (geo.side ? 0 : 0), ty + step[1] * 2, geo.side ? bw : 60, bh, 'Undo', { disabled: !history.length });
    PP.drawFx();
    PP.text(solvedAnim ? `“${name}”` : `${PACKS[pack].label} · puzzle ${puzzleIdx + 1}`, 14, 24, 16, '#3a2a18', 'left', 850);
    PP.text(`${fmt(time)} · ${store.get(`done-${pack}`, []).length} solved`, 14, 44, 11.5, 'rgba(58,42,24,.7)', 'left', 650);
  }
  function toolBtn(ctx, x, y, w, h, label, on, kind) {
    A.drop(ctx, on ? 10 : 4, on ? 4 : 2, 0.3, () => { ctx.fillStyle = on ? '#2b2b33' : '#fbf8f0'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill(); });
    ctx.strokeStyle = 'rgba(40,40,50,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 12); ctx.stroke();
    const ix = x + 22, iy = y + h / 2;
    if (kind === 1) { ctx.fillStyle = on ? '#fff' : '#2b2b33'; ctx.fillRect(ix - 8, iy - 8, 16, 16); }
    else { ctx.strokeStyle = on ? '#ff9b80' : '#c84632'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(ix - 7, iy - 7); ctx.lineTo(ix + 7, iy + 7); ctx.moveTo(ix + 7, iy - 7); ctx.lineTo(ix - 7, iy + 7); ctx.stroke(); }
    PP.text(label, x + w / 2 + 12, y + h / 2 + 1, 15, on ? '#fff' : '#2b2b33', 'center', 800);
    return { x, y, w, h };
  }

  // ── INPUT ───────────────────────────────────────
  let hover = null;
  const cellAt = p => { const x = Math.floor((p.x - geo.gx) / geo.cell), y = Math.floor((p.y - geo.gy) / geo.cell); return x >= 0 && y >= 0 && x < N && y < N ? [x, y] : null; };
  function paint(c) {
    const [x, y] = c;
    if (painting.axis === null && painting.start && (x !== painting.start[0] || y !== painting.start[1])) painting.axis = x !== painting.start[0] ? 'x' : 'y';
    // trascinando si resta su una riga o colonna
    const X = painting.axis === 'y' ? painting.start[0] : x, Y = painting.axis === 'x' ? painting.start[1] : y;
    if (cells[Y][X] === painting.from) { cells[Y][X] = painting.to; sfx.tone(painting.to === 1 ? 300 : 500, 0.025, 'triangle', 0.05); }
  }
  function pointerDown(p) {
    if (!sol || solvedAnim) return;
    if (A.hit(p, btns.fill)) { tool = 1; return; }
    if (A.hit(p, btns.cross)) { tool = 2; return; }
    if (A.hit(p, btns.undo)) { const h = history.pop(); if (h) cells = h; return; }
    const c = cellAt(p); if (!c) return;
    history.push(cells.map(r => r.slice())); if (history.length > 200) history.shift();
    const cur = cells[c[1]][c[0]], t = p.button === 2 ? (tool === 1 ? 2 : 1) : tool;
    painting = { from: cur, to: cur === t ? 0 : t, start: c, axis: null };
    paint(c);
  }
  function pointerMove(p) { if (!sol) return; hover = cellAt(p); if (painting && hover) paint(hover); }
  function pointerUp() { if (painting) { painting = null; checkWin(); } }
  let cursor = [0, 0];
  function keyDown(code) {
    if (!sol || solvedAnim) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[code];
    if (d) { cursor = [clamp(cursor[0] + d[0], 0, N - 1), clamp(cursor[1] + d[1], 0, N - 1)]; hover = cursor.slice(); return; }
    if (code === 'KeyX' || code === 'Space' || code === 'Enter') {
      history.push(cells.map(r => r.slice()));
      const t = code === 'KeyX' ? 2 : tool, v = cells[cursor[1]][cursor[0]];
      cells[cursor[1]][cursor[0]] = v === t ? 0 : t; hover = cursor.slice(); checkWin();
    }
    if (code === 'KeyZ') { const h = history.pop(); if (h) cells = h; }
    if (code === 'Tab' || code === 'KeyT') tool = 3 - tool;
  }
  function update(dt) { if (!sol) return; if (solvedAnim) solvedAnim += dt; else time += dt; }

  function demo(n) {
    pack = n === 2 ? 1 : n === 3 ? 2 : 1;
    load(n === 1 ? 0 : n === 2 ? 2 : 4);
    if (n >= 1) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((y < N * 0.6 || n === 3) && Math.random() < 0.8) cells[y][x] = sol[y][x] ? 1 : (Math.random() < 0.4 ? 2 : 0);
    time = [0, 74, 163, 45][n];
    if (n === 2) { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) cells[y][x] = sol[y][x] ? 1 : 0; solvedAnim = 2; }
  }

  function icon(c, S) {
    c.fillStyle = '#fbf8f0'; c.fillRect(0, 0, S, S);
    c.fillStyle = A.pat(c, 'paper', { color: '#fcf9f1' }); c.fillRect(0, 0, S, S);
    const pic = window.PICTURES.small[0][2], n = 5, cell = S * 0.13, gx = S * 0.3, gy = S * 0.3;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (pic[y][x] === '#') { c.fillStyle = '#e2453c'; c.fillRect(gx + x * cell + 2, gy + y * cell + 2, cell - 4, cell - 4); }
    c.strokeStyle = 'rgba(40,40,50,.6)'; c.lineWidth = S * 0.006;
    for (let k = 0; k <= n; k++) { c.beginPath(); c.moveTo(gx + k * cell, gy); c.lineTo(gx + k * cell, gy + n * cell); c.moveTo(gx, gy + k * cell); c.lineTo(gx + n * cell, gy + k * cell); c.stroke(); }
    c.fillStyle = '#2b2b33'; c.font = `800 ${S * 0.07}px ${PP.FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    ['1 1', '5', '5', '3', '1'].forEach((t, y) => c.fillText(t, gx - S * 0.12, gy + (y + 0.5) * cell));
    ['2', '4', '4', '4', '2'].forEach((t, x) => c.fillText(t, gx + (x + 0.5) * cell, gy - S * 0.08));
  }

  PP.run({
    id: GAME_ID,
    title: 'Picture Cross',
    intro: 'Use the number clues to find which squares to fill, and a hidden picture appears.\n“3 1” means a block of three, a gap, then a single square.',
    stats: () => [{ label: 'Solved', value: [0, 1, 2].reduce((a, k) => a + store.get(`done-${k}`, []).length, 0), hi: true }, { label: 'This size', value: store.get(`done-${pack}`, []).length }],
    choices: () => [{ label: 'Size', style: 'cards', value: pack, options: PACKS, onChange: i => { pack = i; store.set('pack', i); PP.showMain(); } }],
    pauseText: () => `${PACKS[pack].label} · puzzle ${puzzleIdx + 1} · ${fmt(time)}`,
    init() { pack = store.get('pack', 0); },
    start, update, draw, pointerDown, pointerMove, pointerUp, keyDown, demo, icon,
  });
})();
