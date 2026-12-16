// ================================================================
//  PICTURE CROSS — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: nonogrammi su carta millimetrata, Small 5x5 (8
//  disegni), Medium 10x10 (12), Large 15x15 mosaici infiniti,
//  nomi/colori, indizi che sfumano a linea completa, vecchie
//  chiavi picture-cross:pack/played/muted/done-<pack>/cur-<pack>/
//  t-<pack>-<idx> con stessi formati.
//  Verificato col solver: i 20 disegni hanno soluzione unica, ma
//  5 non si chiudevano con la sola logica riga/colonna (Smile,
//  Mushroom, Star, Rocket, Anchor: ritoccati di una coppia
//  simmetrica di pixel, vedi pictures.js) e i mosaici generati
//  erano risolvibili a logica solo 174/200 (ora il generatore
//  scarta i candidati non risolvibili: primi 200 semi, max 6
//  tentativi). Quindi niente indovinelli, come promette il testo.
//  Nuovi: guscio pp-start/pp-panel + ui/ comune, tema chiaro/
//  scuro, chip DOM, strumenti Fill/Cross DOM, selettore disegni
//  (nome visibile solo dopo la soluzione), Hint da solver di
//  linea (casella forzata + motivo, o linea in contraddizione),
//  Continue con autosave esatto, drag interpolato senza salti,
//  cursore tastiera visibile, pausa vera e automatica, record
//  segnalato (prima record:false sempre), aria-live.
//  Niente piu' kit.js/art.js: disegno e suoni WebAudio qui dentro.
  //  Rifacimento profondo 16/12/2026: zero barre, modalità alto
  //  sinistra, linee/tempo grandi alto centro con barra progresso,
  //  fullscreen rosso anche in menu, menu/pausa carta su legno.
// ================================================================
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), pickerEl = $('picker'),
      hudModeEl = $('hud-mode'), scoreEl = $('scoreboard'), actionsEl = $('actions'),
      keysHint = $('keys-hint'), msgEl = $('msg'), srEl = $('sr-status');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var PACKS = [
    { label: 'Small', mark: '●', key: 'small', size: 5 },
    { label: 'Medium', mark: '■', key: 'medium', size: 10 },
    { label: 'Large', mark: '▲', key: 'large', size: 15 }
  ];

  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('picture-cross:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('picture-cross:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('picture-cross:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── suoni da codice ──
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, delay, slideTo) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  var sfx = {
    fill: function () { tone(300, 0.03, 'triangle', 0.05); },
    cross: function () { tone(500, 0.03, 'triangle', 0.04); },
    erase: function () { tone(220, 0.03, 'sine', 0.035); },
    bad: function () { tone(170, 0.09, 'square', 0.04); },
    undo: function () { tone(340, 0.07, 'sine', 0.06, 0, 240); },
    hint: function () { tone(880, 0.09, 'sine', 0.06); tone(1174, 0.12, 'sine', 0.05, 0.08); },
    win: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.09, i * 0.11); }); }
  };

  // ── stato ──
  var screen = 'start'; // start | play | pause | over
  var pack = Math.min(2, Math.max(0, store.get('pack', 0) | 0));
  var puzzleIdx = 0, name = '', ink = '#e2453c', N = 5;
  var sol = [], cells = [], rowClues = [], colClues = [];
  var tool = 1, painting = null, history = [], timeSec = 0, hints = 0;
  var solvedAnim = 0, winShown = false, lastRecord = false;
  var hover = null, cursor = [0, 0], cursorOn = false;
  var hintCell = null, badLine = null, particles = [];
  var geo = { W: 0, H: 0, cell: 40, cw: 25, gx: 0, gy: 0, gw: 200, maxR: 1, maxC: 1 };
  var msgTimer = 0;

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function cluesOf(line) {
    var out = [], run = 0;
    line.forEach(function (v) { if (v) run++; else if (run) { out.push(run); run = 0; } });
    if (run) out.push(run);
    return out.length ? out : [0];
  }

  // ── solver di linea: piazzamenti di una riga/colonna ──
  var placeCache = {};
  function placements(n, clue) {
    var key = n + ':' + clue.join(',');
    if (placeCache[key]) return placeCache[key];
    var res = [];
    if (clue.length === 1 && clue[0] === 0) res = [0];
    else {
      (function rec(pos, idx, mask) {
        if (idx === clue.length) { res.push(mask); return; }
        var c = clue[idx], rem = 0, i;
        for (i = idx + 1; i < clue.length; i++) rem += clue[i] + 1;
        for (var s = pos; s + c + rem <= n; s++) {
          var m = mask;
          for (var k = s; k < s + c; k++) m |= (1 << k);
          rec(s + c + 1, idx + 1, m);
        }
      })(0, 0, 0);
    }
    placeCache[key] = res;
    return res;
  }
  // Propaga la logica di riga/colonna dalla griglia data
  // (-1 ignota, 0 vuota, 1 piena). Ritorna griglia dedotta, prima
  // casella forzata (con la linea che la forza) ed eventuale
  // linea in contraddizione con gli indizi.
  function propagate(grid, rc, cc) {
    var n = grid.length, g = grid.map(function (r) { return r.slice(); });
    var firstForced = null, changed = true, guard = 0;
    while (changed && guard++ < 60) {
      changed = false;
      var lines = [];
      for (var y = 0; y < n; y++) lines.push({ type: 'row', i: y });
      for (var x = 0; x < n; x++) lines.push({ type: 'col', i: x });
      for (var li = 0; li < lines.length; li++) {
        var L = lines[li], clue = L.type === 'row' ? rc[L.i] : cc[L.i];
        var ps = placements(n, clue).filter(function (p) {
          for (var k = 0; k < n; k++) {
            var v = L.type === 'row' ? g[L.i][k] : g[k][L.i];
            if (v !== -1 && v !== ((p >> k) & 1)) return false;
          }
          return true;
        });
        if (!ps.length) return { grid: g, forced: firstForced, bad: L };
        for (var k2 = 0; k2 < n; k2++) {
          var cx = L.type === 'row' ? k2 : L.i, cy = L.type === 'row' ? L.i : k2;
          if (g[cy][cx] !== -1) continue;
          var bit = (ps[0] >> k2) & 1, same = true;
          for (var pi = 1; pi < ps.length; pi++) if (((ps[pi] >> k2) & 1) !== bit) { same = false; break; }
          if (same) {
            g[cy][cx] = bit; changed = true;
            if (!firstForced && grid[cy][cx] === -1)
              firstForced = { x: cx, y: cy, v: bit, type: L.type, i: L.i, clue: clue.slice() };
          }
        }
      }
    }
    return { grid: g, forced: firstForced, bad: null };
  }
  function logicSolvable(rows) {
    var n = rows.length;
    var s = rows.map(function (r) { return r.split('').map(function (ch) { return ch === '#'; }); });
    var rc = s.map(cluesOf);
    var cc = s[0].map(function (_, x) { return cluesOf(s.map(function (r) { return r[x]; })); });
    var empty = s.map(function (r) { return r.map(function () { return -1; }); });
    var out = propagate(empty, rc, cc);
    return !out.bad && out.grid.every(function (r) { return r.every(function (v) { return v !== -1; }); });
  }

  // mosaici 15x15 generati (originali): simmetrici, macchie morbide;
  // scartati se >3 righe vuote o non risolvibili a logica
  function mosaicCandidate(seed) {
    var r = rng(seed * 9173 + 11), n = 15, g = [];
    var cx = r() * 2 - 1, cy = r() * 2 - 1, sym = r() < 0.5;
    for (var y = 0; y < n; y++) {
      g.push('');
      for (var x = 0; x < n; x++) {
        var xx = sym ? Math.min(x, n - 1 - x) : x;
        var v = Math.sin(xx * 0.7 + cx * 3) + Math.cos(y * 0.6 + cy * 3) + Math.sin((xx + y) * 0.35 + seed);
        g[y] += v > 0.2 ? '#' : '.';
      }
    }
    return g;
  }
  function mosaic(seed) {
    var cols = ['#2f6db5', '#7a3aa8', '#2e8b4a', '#c0392b', '#b37a00'];
    for (var k = 0; k < 60; k++) {
      var g = mosaicCandidate(seed + k * 101);
      if (g.filter(function (row) { return row.indexOf('#') < 0; }).length > 3) continue;
      if (!logicSolvable(g)) continue;
      return ['Mosaic #' + seed, cols[seed % cols.length], g];
    }
    return ['Mosaic #' + seed, cols[seed % cols.length], mosaicCandidate(seed)];
  }
  function puzzleAt(p, i) {
    if (PACKS[p].key === 'large') return mosaic(i + 1);
    var list = window.PICTURES[PACKS[p].key];
    return list[((i % list.length) + list.length) % list.length];
  }
  function packLen(p) { return PACKS[p].key === 'large' ? Infinity : window.PICTURES[PACKS[p].key].length; }
  function doneList(p) { var d = store.get('done-' + p, []); return Array.isArray(d) ? d : []; }
  function firstUnsolved(p) {
    var done = doneList(p), len = packLen(p);
    if (len === Infinity) {
      var cur = store.get('cur-' + p, null);
      return (typeof cur === 'number' && cur >= 0) ? cur : done.length;
    }
    for (var i = 0; i < len; i++) if (done.indexOf(i) < 0) return i;
    return 0;
  }
  function allDone(p) { return packLen(p) !== Infinity && doneList(p).length >= packLen(p); }

  function load(p, i) {
    pack = p; puzzleIdx = i;
    store.set('pack', p);
    var pz = puzzleAt(p, i);
    name = pz[0]; ink = pz[1];
    var rows = pz[2];
    N = rows.length;
    sol = rows.map(function (r) { return r.split('').map(function (ch) { return ch === '#'; }); });
    cells = sol.map(function (r) { return r.map(function () { return 0; }); });
    rowClues = sol.map(cluesOf);
    colClues = sol[0].map(function (_, x) { return cluesOf(sol.map(function (r) { return r[x]; })); });
    tool = 1; painting = null; history = []; timeSec = 0; hints = 0;
    solvedAnim = 0; winShown = false; hintCell = null; badLine = null;
    hover = null; cursor = [0, 0]; cursorOn = false; particles = [];
  }
  var fmt = function (t) { return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };
  var lineOk = function (line, clue) {
    var c = cluesOf(line);
    return c.length === clue.length && c.every(function (v, k) { return v === clue[k]; });
  };
  var rowDone = function (y) { return lineOk(cells[y].map(function (v) { return v === 1; }), rowClues[y]); };
  var colDone = function (x) { return lineOk(cells.map(function (r) { return r[x] === 1; }), colClues[x]); };
  function linesDone() {
    var d = 0;
    for (var y = 0; y < N; y++) if (rowDone(y)) d++;
    for (var x = 0; x < N; x++) if (colDone(x)) d++;
    return d;
  }
  function isSolved() { return linesDone() === 2 * N; }

  function saveGame() {
    if (screen !== 'play' && screen !== 'pause') return;
    var any = cells.some(function (r) { return r.some(function (v) { return v !== 0; }); });
    if (!any || solvedAnim) { if (!solvedAnim) store.del('save'); return; }
    store.set('save', { pack: pack, idx: puzzleIdx, cells: cells, time: timeSec, tool: tool, hints: hints, history: history.slice(-60) });
  }
  function validCells(c, n) {
    return Array.isArray(c) && c.length === n && c.every(function (r) {
      return Array.isArray(r) && r.length === n && r.every(function (v) { return v === 0 || v === 1 || v === 2; });
    });
  }

  function showMsg(text, cls) {
    msgEl.textContent = text;
    msgEl.className = cls || '';
    srEl.textContent = text;
    window.clearTimeout(msgTimer);
    msgTimer = window.setTimeout(function () { msgEl.className = 'hidden'; }, 3000);
  }
  function updateHud() {
    var done = linesDone();
    $('hud-mode-name').textContent = PACKS[pack].mark + ' ' + PACKS[pack].label + ' ' + N + '×' + N;
    $('hud-mode-sub').textContent = 'Puzzle ' + (puzzleIdx + 1) + (hints ? ' · ★ ' + hints + (hints === 1 ? ' hint' : ' hints') : '');
    $('sb-lines').textContent = done + '/' + (2 * N);
    $('sb-time').textContent = fmt(timeSec);
    $('sb-progress-fill').style.width = (2 * N ? Math.round(done / (2 * N) * 100) : 0) + '%';
    $('btn-fill').setAttribute('aria-pressed', tool === 1 ? 'true' : 'false');
    $('btn-cross').setAttribute('aria-pressed', tool === 2 ? 'true' : 'false');
    $('btn-undo').disabled = !history.length;
  }
  function setScreen(s) {
    screen = s;
    var inGame = s !== 'start';
    startEl.classList.toggle('hidden', inGame);
    hudModeEl.classList.toggle('hidden', !inGame);
    scoreEl.classList.toggle('hidden', !inGame);
    actionsEl.classList.toggle('hidden', !inGame);
    keysHint.classList.toggle('hidden', !inGame);
    overlayEl.classList.toggle('hidden', !(s === 'pause' || s === 'over'));
    if (s === 'start') refreshStart();
    updateHud();
  }
  function refreshStart() {
    PACKS.forEach(function (P, i) {
      var done = doneList(i).length, len = packLen(i);
      $('badge-' + i).textContent = len === Infinity
        ? (done ? done + ' mosaics solved.' : '')
        : done + ' of ' + len + ' solved' + (done >= len ? ' — all of them ✓' : '.');
    });
    var save = store.get('save', null), btn = $('btn-continue');
    if (save && PACKS[save.pack] && validCells(save.cells, PACKS[save.pack].size)) {
      btn.textContent = 'Continue ' + PACKS[save.pack].label + ' puzzle ' + (save.idx + 1) + ' · ' + fmt(save.time || 0);
      btn.classList.remove('hidden');
    } else btn.classList.add('hidden');
    var played = store.get('played', 0);
    var solved = [0, 1, 2].reduce(function (a, k) { return a + doneList(k).length; }, 0);
    $('record').textContent = (solved ? solved + ' pictures solved · ' : '') +
      (played ? played + (played === 1 ? ' game' : ' games') + ' played · ' : '') +
      'Undo and Hint are always free';
  }
  function startPuzzle(p, i, countPlayed) {
    load(p, i);
    store.del('save');
    if (countPlayed) store.set('played', store.get('played', 0) + 1);
    pickerEl.classList.add('hidden');
    setScreen('play');
    srEl.textContent = PACKS[p].label + ' puzzle ' + (i + 1) + ', ' + N + ' by ' + N +
      '. Fill squares so every row and column matches its clue numbers.';
    canvas.focus({ preventScroll: true });
  }
  function continueGame() {
    var save = store.get('save', null);
    if (!save || !PACKS[save.pack] || !validCells(save.cells, PACKS[save.pack].size)) { refreshStart(); return; }
    load(save.pack, save.idx);
    cells = save.cells.map(function (r) { return r.slice(); });
    history = (save.history || []).filter(function (h) { return validCells(h, N); });
    timeSec = save.time || 0; tool = save.tool === 2 ? 2 : 1; hints = save.hints || 0;
    setScreen('play');
    showMsg('Continued · ' + PACKS[pack].label + ' puzzle ' + (puzzleIdx + 1), 'good');
    canvas.focus({ preventScroll: true });
  }

  // ── fine partita ──
  function checkWin() {
    if (solvedAnim || !isSolved()) return false;
    solvedAnim = reduced ? 2 : 0.001;
    var done = doneList(pack);
    if (done.indexOf(puzzleIdx) < 0) done.push(puzzleIdx);
    store.set('done-' + pack, done);
    store.set('cur-' + pack, puzzleIdx + 1);
    var bestKey = 't-' + pack + '-' + puzzleIdx, prev = store.get(bestKey, null);
    lastRecord = prev === null || Math.round(timeSec) < prev;
    if (lastRecord) store.set(bestKey, Math.round(timeSec));
    store.del('save');
    sfx.win();
    if (!reduced) {
      for (var i = 0; i < 70; i++) {
        var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 260;
        particles.push({ x: geo.gx + geo.gw / 2, y: geo.gy + geo.gw / 2,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, life: 0, ttl: 0.9 + Math.random() * 0.7,
          col: [ink, '#ffd166', '#ffffff'][i % 3], r: 2 + Math.random() * 3 });
      }
    }
    srEl.textContent = 'Puzzle solved. The picture is ' + name + '. Time ' + fmt(timeSec) + '.';
    return true;
  }
  function showWinPanel() {
    winShown = true;
    var best = store.get('t-' + pack + '-' + puzzleIdx, null);
    var done = doneList(pack).length, len = packLen(pack);
    $('ov-title').textContent = PACKS[pack].mark + ' ' + PACKS[pack].label + ' · puzzle ' + (puzzleIdx + 1) + ' solved';
    $('ov-name').textContent = '“' + name + '”';
    $('ov-text').textContent = lastRecord ? 'New best time for this picture!' :
      (len !== Infinity && done >= len ? 'That completes every ' + PACKS[pack].label + ' picture ✓' : 'Every clue satisfied — picture revealed.');
    $('ov-stats').innerHTML =
      '<div class="ov-stat"><b>' + fmt(timeSec) + '</b><span>Time</span></div>' +
      '<div class="ov-stat"><b>' + (best === null ? '–' : fmt(best)) + '</b><span>Best</span></div>' +
      '<div class="ov-stat"><b>' + done + (len === Infinity ? '' : '/' + len) + '</b><span>Solved</span></div>' +
      '<div class="ov-stat"><b>' + hints + '</b><span>Hints</span></div>';
    var primary = $('ov-primary');
    if (pack < 2 && allDone(pack)) primary.textContent = 'Play ' + PACKS[pack + 1].label;
    else primary.textContent = 'Next puzzle';
    $('ov-secondary').textContent = 'Replay picture';
    $('ov-menu').textContent = 'Main menu';
    setScreen('over');
    primary.focus({ preventScroll: true });
  }
  function nextPuzzle() {
    if (pack < 2 && allDone(pack)) { startPuzzle(pack + 1, firstUnsolved(pack + 1), true); return; }
    if (packLen(pack) === Infinity) { startPuzzle(pack, puzzleIdx + 1, true); return; }
    startPuzzle(pack, firstUnsolved(pack), true);
  }
  function pauseGame() {
    if (screen !== 'play' || solvedAnim) return;
    saveGame();
    $('ov-title').textContent = PACKS[pack].mark + ' ' + PACKS[pack].label + ' · puzzle ' + (puzzleIdx + 1);
    $('ov-name').textContent = 'Paused';
    $('ov-text').textContent = 'Time ' + fmt(timeSec) + ' · ' + linesDone() + ' of ' + (2 * N) +
      ' lines complete. Clue numbers fade when their line matches.';
    $('ov-stats').innerHTML = '';
    $('ov-primary').textContent = 'Resume';
    $('ov-secondary').textContent = 'Restart puzzle';
    $('ov-menu').textContent = 'Main menu';
    setScreen('pause');
    $('ov-primary').focus({ preventScroll: true });
  }

  // ── hint da solver ──
  function doHint() {
    if (screen !== 'play' || solvedAnim) return;
    var grid = cells.map(function (r) {
      return r.map(function (v) { return v === 1 ? 1 : v === 2 ? 0 : -1; });
    });
    var out = propagate(grid, rowClues, colClues);
    if (out.bad) {
      badLine = out.bad; hintCell = null;
      sfx.bad();
      showMsg('✕ ' + (out.bad.type === 'row' ? 'Row ' : 'Column ') + (out.bad.i + 1) +
        ' cannot match its clue — check that line or Undo', 'bad');
      updateHud();
      return;
    }
    badLine = null;
    if (!out.forced) {
      showMsg(isSolved() ? '✓ Every line already matches' :
        'No square is forced from here — something earlier must be wrong, try Undo', 'bad');
      sfx.bad();
      return;
    }
    var f = out.forced;
    if (!hintCell || hintCell.x !== f.x || hintCell.y !== f.y) hints++;
    hintCell = f;
    cursor = [f.x, f.y]; cursorOn = true; hover = [f.x, f.y];
    sfx.hint();
    showMsg('★ ' + (f.type === 'row' ? 'Row ' : 'Column ') + (f.i + 1) + ' clue ' + f.clue.join(' ') +
      ' forces this square ' + (f.v ? 'filled ■' : 'empty ✕'), 'good');
    saveGame();
    updateHud();
  }
  function doUndo() {
    if (screen !== 'play' || solvedAnim || !history.length) return;
    cells = history.pop();
    hintCell = null; badLine = null;
    sfx.undo();
    saveGame();
    updateHud();
  }
  function pushHistory() {
    history.push(cells.map(function (r) { return r.slice(); }));
    if (history.length > 200) history.shift();
  }

  // ── disegno ──
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function layout() {
    var W = geo.W, H = geo.H;
    var top = H <= 520 ? 86 : (W <= 640 ? 158 : 126);
    var bottom = H <= 520 ? 68 : 104;
    var maxR = Math.max.apply(null, rowClues.map(function (c) { return c.length; }));
    var maxC = Math.max.apply(null, colClues.map(function (c) { return c.length; }));
    var availW = W - 32, availH = H - top - bottom;
    var cell = Math.floor(Math.min(availW / (N + maxR * 0.62 + 0.5), availH / (N + maxC * 0.62 + 0.5), 78));
    cell = Math.max(cell, 10);
    var cw = cell * 0.62;
    var totalW = cell * N + maxR * cw, totalH = cell * N + maxC * cw;
    var ox = W / 2 - totalW / 2, oy = top + Math.max(0, (availH - totalH) / 2);
    geo.cell = cell; geo.cw = cw; geo.maxR = maxR; geo.maxC = maxC;
    geo.gx = ox + maxR * cw; geo.gy = oy + maxC * cw; geo.gw = cell * N;
    geo.ox = ox; geo.oy = oy;
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function draw(now) {
    var W = geo.W, H = geo.H, dark = isDark();
    // scrivania di legno
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    if (dark) { grad.addColorStop(0, '#3a2a1a'); grad.addColorStop(1, '#241a12'); }
    else { grad.addColorStop(0, '#d9b98c'); grad.addColorStop(1, '#c9a274'); }
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = dark ? 'rgba(0,0,0,.25)' : 'rgba(120,80,40,.18)';
    ctx.lineWidth = 1;
    for (var i = 0; i < 14; i++) {
      var yy = (i * 67) % Math.max(H, 1);
      ctx.beginPath();
      ctx.moveTo(0, yy);
      for (var x = 0; x <= W; x += 40) ctx.lineTo(x, yy + Math.sin(x * 0.01 + i * 2.3) * 3);
      ctx.stroke();
    }
    if (!sol.length) return;
    layout();
    var gx = geo.gx, gy = geo.gy, gw = geo.gw, cell = geo.cell, cw = geo.cw;
    var px = gx - geo.maxR * cw - 14, py = gy - geo.maxC * cw - 14;
    var pw = gw + geo.maxR * cw + 28, ph = gw + geo.maxC * cw + 28;
    // foglio di carta millimetrata
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8;
    ctx.fillStyle = dark ? '#2b241c' : '#fbf8f0';
    rr(px, py, pw, ph, 8); ctx.fill();
    ctx.restore();
    ctx.save();
    rr(px, py, pw, ph, 8); ctx.clip();
    ctx.strokeStyle = dark ? 'rgba(226,180,120,.10)' : 'rgba(80,140,200,.13)';
    ctx.lineWidth = 1; ctx.beginPath();
    for (var lx = px + 6; lx < px + pw; lx += cell / 2) { ctx.moveTo(lx, py); ctx.lineTo(lx, py + ph); }
    for (var ly = py + 6; ly < py + ph; ly += cell / 2) { ctx.moveTo(px, ly); ctx.lineTo(px + pw, ly); }
    ctx.stroke();
    // fasce riga/colonna sotto il cursore
    if (hover && screen === 'play') {
      ctx.fillStyle = dark ? 'rgba(255,214,102,.10)' : 'rgba(255,214,102,.20)';
      ctx.fillRect(px, gy + hover[1] * cell, pw, cell);
      ctx.fillRect(gx + hover[0] * cell, py, cell, ph);
    }
    if (badLine) {
      ctx.fillStyle = 'rgba(220,60,40,.16)';
      if (badLine.type === 'row') ctx.fillRect(px, gy + badLine.i * cell, pw, cell);
      else ctx.fillRect(gx + badLine.i * cell, py, cell, ph);
    }
    ctx.restore();
    // nastro adesivo agli angoli del foglio
    ctx.save();
    ctx.fillStyle = dark ? 'rgba(233,184,36,.28)' : 'rgba(233,184,36,.45)';
    [[px + 6, py - 7, -0.5], [px + pw - 62, py - 7, 0.5]].forEach(function (t) {
      ctx.save(); ctx.translate(t[0] + 28, t[1] + 9); ctx.rotate(t[2]);
      ctx.fillRect(-28, -9, 56, 18); ctx.restore();
    });
    ctx.restore();
    // indizi
    var fs = Math.max(9, Math.min(cw * 0.88, 17));
    ctx.font = '800 ' + fs + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var clueCol = dark ? '#f2ead8' : '#2b2b33';
    var clueDone = dark ? 'rgba(216,196,162,.30)' : 'rgba(60,60,70,.30)';
    for (var y = 0; y < N; y++) {
      var rd = rowDone(y), rc = rowClues[y];
      ctx.fillStyle = rd ? clueDone : clueCol;
      rc.forEach(function (v, k) {
        ctx.fillText(String(v), gx - (rc.length - k - 0.5) * cw, gy + (y + 0.5) * cell + 0.5);
      });
    }
    for (var x2 = 0; x2 < N; x2++) {
      var cd = colDone(x2), cc = colClues[x2];
      ctx.fillStyle = cd ? clueDone : clueCol;
      cc.forEach(function (v, k) {
        ctx.fillText(String(v), gx + (x2 + 0.5) * cell, gy - (cc.length - k - 0.5) * cw + 0.5);
      });
    }
    // celle
    var reveal = solvedAnim > 0;
    for (var cy = 0; cy < N; cy++) for (var cx = 0; cx < N; cx++) {
      var v = cells[cy][cx], X = gx + cx * cell, Y = gy + cy * cell;
      if (v === 1) {
        var k2 = reveal ? Math.max(0, Math.min(1, solvedAnim * 2.2 - (cx + cy) * 0.05)) : 0;
        ctx.fillStyle = reveal && k2 > 0 ? ink : (dark ? '#f2ead8' : '#2b2b33');
        if (reveal && k2 > 0 && k2 < 1) ctx.globalAlpha = 0.35 + 0.65 * k2;
        ctx.fillRect(X + 1.5, Y + 1.5, cell - 3, cell - 3);
        ctx.globalAlpha = 1;
        if (cell >= 18) { // riflesso d'inchiostro, come in copertina
          ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = Math.max(1, cell * 0.045);
          ctx.beginPath();
          ctx.moveTo(X + cell * 0.18, Y + cell * 0.82);
          ctx.lineTo(X + cell * 0.82, Y + cell * 0.18);
          ctx.stroke();
        }
      } else if (v === 2 && !reveal) {
        ctx.strokeStyle = dark ? 'rgba(255,140,110,.85)' : 'rgba(200,70,50,.75)';
        ctx.lineWidth = Math.max(1.4, cell * 0.07);
        ctx.lineCap = 'round';
        var m = cell * 0.3;
        ctx.beginPath();
        ctx.moveTo(X + m, Y + m); ctx.lineTo(X + cell - m, Y + cell - m);
        ctx.moveTo(X + cell - m, Y + m); ctx.lineTo(X + m, Y + cell - m);
        ctx.stroke();
      }
    }
    // griglia, ogni 5 una linea marcata
    for (var gk = 0; gk <= N; gk++) {
      ctx.strokeStyle = gk % 5 === 0
        ? (dark ? 'rgba(242,234,216,.7)' : 'rgba(40,40,50,.75)')
        : (dark ? 'rgba(242,234,216,.20)' : 'rgba(40,40,50,.22)');
      ctx.lineWidth = gk % 5 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(gx + gk * cell, gy); ctx.lineTo(gx + gk * cell, gy + gw);
      ctx.moveTo(gx, gy + gk * cell); ctx.lineTo(gx + gw, gy + gk * cell);
      ctx.stroke();
    }
    // casella hint ★
    if (hintCell && screen === 'play') {
      var hx = gx + hintCell.x * cell, hy = gy + hintCell.y * cell;
      var pulse = reduced ? 0 : Math.sin(now / 220) * 1.5;
      ctx.strokeStyle = '#e9a13b'; ctx.lineWidth = 3;
      rr(hx + 2 - pulse, hy + 2 - pulse, cell - 4 + pulse * 2, cell - 4 + pulse * 2, 5); ctx.stroke();
      ctx.fillStyle = '#e9a13b';
      ctx.font = '900 ' + Math.max(11, cell * 0.42) + 'px system-ui, sans-serif';
      ctx.fillText('★', hx + cell - Math.max(7, cell * 0.2), hy + Math.max(7, cell * 0.2));
    }
    // cursore tastiera
    if (cursorOn && screen === 'play') {
      ctx.strokeStyle = '#e2603c'; ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      rr(gx + cursor[0] * cell + 2, gy + cursor[1] * cell + 2, cell - 4, cell - 4, 4); ctx.stroke();
      ctx.setLineDash([]);
    }
    // particelle vittoria
    particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  // ── input ──
  function cellAt(e) {
    var r = canvas.getBoundingClientRect();
    var x = Math.floor((e.clientX - r.left - geo.gx) / geo.cell);
    var y = Math.floor((e.clientY - r.top - geo.gy) / geo.cell);
    return (x >= 0 && y >= 0 && x < N && y < N) ? [x, y] : null;
  }
  function paintCell(x, y) {
    if (cells[y][x] !== painting.from) return;
    cells[y][x] = painting.to;
    if (hintCell && hintCell.x === x && hintCell.y === y) hintCell = null;
    badLine = null;
    if (painting.to === 1) sfx.fill(); else if (painting.to === 2) sfx.cross(); else sfx.erase();
  }
  function paintTo(c) {
    if (painting.axis === null && (c[0] !== painting.start[0] || c[1] !== painting.start[1]))
      painting.axis = c[0] !== painting.start[0] ? 'x' : 'y';
    var tx = painting.axis === 'y' ? painting.start[0] : c[0];
    var ty = painting.axis === 'x' ? painting.start[1] : c[1];
    // interpola: un drag veloce non salta caselle
    var dx = Math.sign(tx - painting.last[0]), dy = Math.sign(ty - painting.last[1]);
    var x = painting.last[0], y = painting.last[1], guard = 0;
    while ((x !== tx || y !== ty) && guard++ < 40) {
      x += dx; y += dy;
      paintCell(x, y);
    }
    painting.last = [tx, ty];
    hover = [tx, ty]; cursor = [tx, ty];
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (screen !== 'play' || solvedAnim) return;
    var c = cellAt(e);
    if (!c) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    pushHistory();
    var cur = cells[c[1]][c[0]];
    var t = e.button === 2 ? (tool === 1 ? 2 : 1) : tool;
    painting = { from: cur, to: cur === t ? 0 : t, start: c, last: c, axis: null };
    paintCell(c[0], c[1]);
    hover = c; cursor = c.slice();
    updateHud();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (screen !== 'play') return;
    var c = cellAt(e);
    if (painting && c) { paintTo(c); updateHud(); }
    else hover = c;
  });
  function endPaint() {
    if (!painting) return;
    painting = null;
    if (!checkWin()) saveGame();
    updateHud();
  }
  canvas.addEventListener('pointerup', endPaint);
  canvas.addEventListener('pointercancel', endPaint);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function setTool(t) {
    tool = t;
    updateHud();
    srEl.textContent = t === 1 ? 'Fill tool ■' : 'Cross tool ✕';
  }
  // dopo un'azione il focus torna al canvas: Spazio applica, non ri-clicca
  $('btn-fill').addEventListener('click', function () { setTool(1); canvas.focus({ preventScroll: true }); });
  $('btn-cross').addEventListener('click', function () { setTool(2); canvas.focus({ preventScroll: true }); });
  $('btn-undo').addEventListener('click', function () { doUndo(); canvas.focus({ preventScroll: true }); });
  $('btn-hint').addEventListener('click', function () { doHint(); canvas.focus({ preventScroll: true }); });
  $('btn-pause').addEventListener('click', pauseGame);
  function syncSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  $('btn-sound').addEventListener('click', function () {
    muted = !muted;
    store.set('muted', muted);
    syncSound();
    if (!muted) sfx.hint();
  });
  [0, 1, 2].forEach(function (i) {
    $('btn-pack-' + i).addEventListener('click', function () {
      startPuzzle(i, firstUnsolved(i), true);
    });
  });
  $('btn-continue').addEventListener('click', continueGame);
  $('ov-primary').addEventListener('click', function () {
    if (screen === 'pause') { setScreen('play'); canvas.focus({ preventScroll: true }); }
    else if (screen === 'over') nextPuzzle();
  });
  $('ov-secondary').addEventListener('click', function () {
    if (screen === 'pause' || screen === 'over') startPuzzle(pack, puzzleIdx, false);
  });
  $('ov-menu').addEventListener('click', function () {
    if (screen === 'pause') saveGame();
    setScreen('start');
  });

  // selettore disegni
  function buildPicker() {
    var html = '';
    [0, 1].forEach(function (p) {
      html += '<h2>' + PACKS[p].mark + ' ' + PACKS[p].label + ' ' + PACKS[p].size + '×' + PACKS[p].size + '</h2><div class="picker-grid">';
      window.PICTURES[PACKS[p].key].forEach(function (pz, i) {
        var done = doneList(p).indexOf(i) >= 0;
        var best = store.get('t-' + p + '-' + i, null);
        html += '<button type="button" data-pack="' + p + '" data-idx="' + i + '"' +
          (done ? ' class="done"' : '') + '>' +
          (done ? '✓ ' + pz[0] : '? Picture ' + (i + 1)) +
          '<small>' + (done ? 'Best ' + (best === null ? '–' : fmt(best)) : 'Not solved yet') + '</small></button>';
      });
      html += '</div>';
    });
    $('picker-list').innerHTML = html;
    Array.prototype.forEach.call($('picker-list').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        startPuzzle(+b.getAttribute('data-pack'), +b.getAttribute('data-idx'), true);
      });
    });
  }
  $('btn-picker').addEventListener('click', function () {
    buildPicker();
    pickerEl.classList.remove('hidden');
    $('picker-close').focus({ preventScroll: true });
  });
  $('picker-close').addEventListener('click', function () { pickerEl.classList.add('hidden'); });
  pickerEl.addEventListener('click', function (e) { if (e.target === pickerEl) pickerEl.classList.add('hidden'); });

  document.addEventListener('keydown', function (e) {
    var tag = document.activeElement && document.activeElement.tagName;
    if (e.key === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
    if (e.key === 'Escape' || e.code === 'KeyP') {
      if (!pickerEl.classList.contains('hidden')) { pickerEl.classList.add('hidden'); return; }
      if (screen === 'play') { pauseGame(); e.preventDefault(); }
      else if (screen === 'pause') { setScreen('play'); e.preventDefault(); }
      return;
    }
    if (screen !== 'play' || solvedAnim) return;
    if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
    var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
    if (d) {
      cursor = [Math.max(0, Math.min(N - 1, cursor[0] + d[0])),
                Math.max(0, Math.min(N - 1, cursor[1] + d[1]))];
      cursorOn = true; hover = cursor.slice();
      srEl.textContent = 'Row ' + (cursor[1] + 1) + ' clue ' + rowClues[cursor[1]].join(' ') +
        ', column ' + (cursor[0] + 1) + ' clue ' + colClues[cursor[0]].join(' ') +
        ', square ' + (cells[cursor[1]][cursor[0]] === 1 ? 'filled' : cells[cursor[1]][cursor[0]] === 2 ? 'crossed' : 'empty');
      e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyX') {
      pushHistory();
      var t = e.code === 'KeyX' ? 2 : tool;
      var v = cells[cursor[1]][cursor[0]];
      cells[cursor[1]][cursor[0]] = v === t ? 0 : t;
      if (hintCell && hintCell.x === cursor[0] && hintCell.y === cursor[1]) hintCell = null;
      badLine = null;
      if (cells[cursor[1]][cursor[0]] === 1) sfx.fill();
      else if (cells[cursor[1]][cursor[0]] === 2) sfx.cross(); else sfx.erase();
      if (!checkWin()) saveGame();
      updateHud();
      e.preventDefault();
    }
    else if (e.code === 'KeyT' || e.code === 'Tab') { setTool(tool === 1 ? 2 : 1); e.preventDefault(); }
    else if (e.code === 'KeyH') doHint();
    else if (e.code === 'KeyZ') doUndo();
    else if (e.code === 'KeyM') $('btn-sound').click();
  });
  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
    canvas.focus({ preventScroll: true });
  });
  btnFs.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && screen === 'play' && !solvedAnim) pauseGame();
  });

  // ── loop ──
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    geo.W = window.innerWidth; geo.H = window.innerHeight;
    canvas.width = Math.round(geo.W * dpr);
    canvas.height = Math.round(geo.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  var lastT = 0, hudSec = -1;
  function frame(now) {
    var dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0);
    lastT = now;
    if (screen === 'play') {
      if (solvedAnim) {
        solvedAnim += dt;
        if (solvedAnim > (reduced ? 0.3 : 1.5) && !winShown) showWinPanel();
      } else {
        timeSec += dt;
        if (Math.floor(timeSec) !== hudSec) { hudSec = Math.floor(timeSec); updateHud(); }
      }
    }
    particles = particles.filter(function (p) {
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 320 * dt;
      return p.life < p.ttl;
    });
    draw(now);
    requestAnimationFrame(frame);
  }

  // ── aggancio per screenshot/test ──
  function arrange(n) {
    if (n === 1) { load(0, 0); }
    else if (n === 2) { load(1, 0); }
    else { load(2, 4); }
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      if (n === 2) cells[y][x] = sol[y][x] ? 1 : 2;
      else if (n === 1) cells[y][x] = y < 3 ? (sol[y][x] ? 1 : 2) : (y === 3 && x < 3 && sol[y][x] ? 1 : 0);
      else if ((x + y * 2) % 3 !== 0) cells[y][x] = sol[y][x] ? 1 : ((x * 7 + y * 3) % 4 === 0 ? 2 : 0);
    }
    timeSec = [0, 74, 163, 241][n] || 0;
    if (n === 2) { solvedAnim = 2; winShown = true; }
    if (n === 1) { hintCell = { x: 3, y: 3, v: 1 }; cursor = [3, 3]; cursorOn = true; hover = [3, 3]; }
    setScreen('play');
    updateHud();
  }
  window.__pc = {
    arrange: arrange,
    load: function (p, i) { startPuzzle(p, i, false); },
    state: function () {
      return { screen: screen, pack: pack, idx: puzzleIdx, name: name, N: N, tool: tool,
        time: timeSec, hints: hints, lines: linesDone(), solved: isSolved(),
        cells: cells.map(function (r) { return r.slice(); }),
        sol: sol.map(function (r) { return r.slice(); }),
        rowClues: rowClues, colClues: colClues,
        hint: hintCell, bad: badLine, history: history.length, geo: geo };
    },
    hint: doHint,
    verify: function () {
      var out = { pictures: 0, picturesLogic: 0, mosaics: 0, mosaicsLogic: 0 };
      [0, 1].forEach(function (p) {
        window.PICTURES[PACKS[p].key].forEach(function (pz) {
          out.pictures++;
          if (logicSolvable(pz[2])) out.picturesLogic++;
        });
      });
      for (var s = 1; s <= 50; s++) {
        out.mosaics++;
        if (logicSolvable(mosaic(s)[2])) out.mosaicsLogic++;
      }
      return out;
    }
  };

  load(pack, firstUnsolved(pack));
  syncSound();
  resize();
  setScreen('start');
  requestAnimationFrame(frame);
})();
