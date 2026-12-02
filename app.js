/* Drum Tuner — app logic. Depends on dsp.js (window.DrumDSP). */
(function () {
  'use strict';
  const D = window.DrumDSP;
  const $ = (id) => document.getElementById(id);
  const SVGNS = 'http://www.w3.org/2000/svg';

  // =====================================================================
  // Music helpers
  // =====================================================================
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  function noteHz(name) {
    const m = /^([A-G]#?)(-?\d)$/.exec(name);
    const midi = (+m[2] + 1) * 12 + NOTE_NAMES.indexOf(m[1]);
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
  function hzNote(hz) {
    const m = 69 + 12 * Math.log2(hz / 440);
    const r = Math.round(m);
    return { name: NOTE_NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1), cents: (m - r) * 100 };
  }
  const centsOf = (a, b) => 1200 * Math.log2(a / b);
  const INTERVALS = ['unison', 'minor 2nd', 'major 2nd', 'minor 3rd', 'major 3rd', 'perfect 4th', 'tritone',
    'perfect 5th', 'minor 6th', 'major 6th', 'minor 7th', 'major 7th', 'octave'];
  const intervalName = (st) => (st >= 0 && st <= 12 ? INTERVALS[st] : st + ' semitones');

  // =====================================================================
  // Tuning knowledge (from the Tune-Bot drum-set tuning guide)
  // =====================================================================
  // Table 1: recommended tom fundamentals by configuration.
  const TOM_SETS = [
    { id: 'tb-5th-a', label: 'Perfect fifth', sizes: { 10: 'C3', 14: 'F2' } },
    { id: 'tb-5th-b', label: 'Perfect fifth', sizes: { 12: 'A2', 16: 'D2' } },
    { id: 'tb-chord', label: 'Major chord', sizes: { 10: 'C3', 12: 'A2', 14: 'F2' } },
    { id: 'tb-4ths-3a', label: 'Perfect fourths', sizes: { 10: 'C3', 12: 'G2', 16: 'D2' } },
    { id: 'tb-3rds-3', label: 'Major thirds', sizes: { 12: 'A2', 13: 'F2', 16: 'C#2' } },
    { id: 'tb-4ths-3b', label: 'Perfect fourths', sizes: { 12: 'A2', 14: 'F2', 16: 'C2' } },
    { id: 'tb-post', label: 'Call to post', sizes: { 10: 'D3', 12: 'B2', 14: 'G2', 16: 'D2' } },
    { id: 'tb-4ths-4', label: 'Perfect fourths', sizes: { 10: 'E3', 12: 'B2', 14: 'F#2', 16: 'C#2' } },
    { id: 'tb-3rds-5', label: 'Major thirds', sizes: { 8: 'E3', 10: 'C3', 12: 'G#2', 14: 'E2', 16: 'C2' } },
    { id: 'tb-3rds-6', label: 'Major thirds', sizes: { 8: 'G#3', 10: 'E3', 12: 'C3', 13: 'G#2', 14: 'E2', 16: 'C2' } },
  ];
  const TOM_START = { 6: 'A3', 8: 'E3', 10: 'C3', 12: 'A2', 13: 'G2', 14: 'F2', 15: 'E2', 16: 'D2', 18: 'C2' };
  // Lug pitch = fundamental × factor, [top, bottom]. "Bottom higher" variants.
  const RES = { max: [1.75, 1.75], high: [1.5, 1.85], medium: [1.4, 2.0], low: [1.2, 2.3] };
  const RES_TEXT = {
    max: 'both heads at 1.75× the fundamental (most sustain)',
    high: 'top lugs at 1.5× and bottom lugs at 1.85× the fundamental (long sustain, slight pitch drop)',
    medium: 'top lugs at 1.4× and bottom lugs at 2.0× the fundamental',
    low: 'top lugs at 1.2× and bottom lugs at 2.3× the fundamental (short and punchy)',
  };
  // 14" snare: fundamental → [top lug, bottom lug]
  const SNARE = { E3: [229, 343], F3: [240, 359], 'F#3': [252, 378], G3: [266, 398], 'G#3': [299, 398], A3: [318, 400], 'A#3': [356, 400] };
  // Kick: fundamental → [batter lug, resonant lug]
  const KICK = { C1: [49, 74], 'C#1': [52, 78], D1: [55, 82], 'D#1': [58, 87], E1: [61, 91], F1: [64, 96], 'F#1': [68, 101], G1: [71, 107] };

  // Style presets: a starting point per genre. Tom intervals stay as chosen; this shifts the set,
  // picks the top/bottom balance and the snare/kick notes (all within the Tune-Bot ranges).
  const STYLES = {
    rock: { label: 'Rock', transpose: -1, res: 'high', snare: 'F3', kick: 'D1', text: 'toms a bit lower than the table, bottom heads higher for attack and a slight pitch drop, a full-bodied snare and a low kick' },
    pop: { label: 'Pop / funk', transpose: 1, res: 'high', snare: 'G#3', kick: 'E1', text: 'toms a little higher, a crisp, cracking snare and a tighter kick' },
    jazz: { label: 'Jazz', transpose: 3, res: 'max', snare: 'A3', kick: 'F#1', text: 'high, open, singing toms with both heads equal, a high snare and a short, tonal kick' },
    heavy: { label: 'Heavy / metal', transpose: -2, res: 'medium', snare: 'E3', kick: 'D1', text: 'low, punchy toms with a shorter decay, a fat low snare and a low kick' },
  };
  const RANGES = { snare: [120, 700], tom: [60, 500], floor: [40, 350], kick: [30, 220], other: [40, 1000] };
  const TYPE_NAMES = { snare: 'Snare', tom: 'Tom', floor: 'Floor tom', kick: 'Kick', other: 'Drum' };
  const HEAD_NAMES = { batter: 'Top head', reso: 'Bottom head', fund: 'Pitch check' };
  const STORE_KEY = 'drumTuner.v2';
  const SKIP_SEC = 0.012, LUG_SEC = 0.2, FUND_SEC = 0.35, COOLDOWN_SEC = 0.35, MIN_CLARITY = 0.55;
  const FUND_TOL = 25; // cents

  // =====================================================================
  // State
  // =====================================================================
  const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function newHead() { return { targetMode: 'plan', manualHz: 200, targetHz: null, refLug: null, readings: [], taps: [], step: 0, passes: 0 }; }
  function newDrum(type, size, lugs, name) {
    return {
      id: uid(), name: name || TYPE_NAMES[type] + ' ' + size + '"', type, size, lugs, order: 'star',
      tolerance: type === 'snare' ? 1.5 : 1, mode: 'batter',
      heads: { batter: newHead(), reso: newHead() }, fund: null, fundChecks: [],
      headInfo: { batter: '', reso: '' },
    };
  }
  // Heads currently fitted (as Dmitry described them). Editable in drum settings.
  const KNOWN_HEADS = {
    tom: { batter: 'Remo Emperor Coated', reso: 'Remo Ambassador Clear' },
    floor: { batter: 'Remo Emperor Coated', reso: 'Remo Ambassador Clear' },
    snare: { batter: 'Remo CS Ambassador Coated (black dot)', reso: 'Remo Encore Ambassador Hazy' },
    kick: { batter: '', reso: '' },
  };
  // Earlier defaults that turned out to be wrong: replace them if the user hasn't edited them.
  const OLD_HEADS = ['Remo Ambassador Coated', 'Evans EC2 SST Clear', 'Remo CS Ambassador Coated (black dot) + E-Ring', 'Remo Powerstroke 3 white, 5" port'];
  function withHeads(d) {
    if (!d.headInfo) d.headInfo = Object.assign({ batter: '', reso: '' }, KNOWN_HEADS[d.type] || {});
    const k = KNOWN_HEADS[d.type] || {};
    ['batter', 'reso'].forEach((hk) => { if (OLD_HEADS.includes(d.headInfo[hk])) d.headInfo[hk] = k[hk] || ''; });
    return d;
  }
  function defaultDrums() {
    // Pearl Decade Maple: 14x5.5 snare (8 lugs), 10x7 + 12x8 toms and 16x16 floor tom (6 lugs per head).
    // 22x18 kick: 8 lugs per head.
    return [newDrum('snare', 14, 8, 'Snare 14"'), newDrum('tom', 10, 6, 'Tom 10"'), newDrum('tom', 12, 6, 'Tom 12"'),
      newDrum('floor', 16, 6, 'Floor tom 16"'), newDrum('kick', 22, 8, 'Kick 22"')].map((d) => { d.headInfo = null; return withHeads(d); });
  }
  function styleKit(id, toms) {
    const st = STYLES[id];
    return { style: id, toms: toms || 'auto', transpose: st.transpose, res: st.res, snare: st.snare, kick: st.kick };
  }
  function migrate(s) {
    if (!s.kickAdded) {
      if (!s.drums.some((d) => d.type === 'kick')) s.drums.push(newDrum('kick', 22, 8, 'Kick 22"'));
      s.kickAdded = true;
    }
    if (!s.kit.style) s.kit = styleKit('rock', s.kit.toms);
    s.drums.forEach(withHeads);
    return s;
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.drums && s.drums.length) return migrate(s);
    } catch (e) { /* storage unavailable */ }
    const drums = defaultDrums();
    return {
      v: 2, drums, current: drums[1].id, sens: 6, auto: true, voice: false, view: 'tune', kickAdded: true,
      kit: styleKit('rock'),
    };
  }
  let store = load();
  let demo = null;      // { drums, current, truth }
  let lastTap = null;   // last analysed hit for the current drum/mode
  let autoTimer = null;

  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ } }
  // Kit plan and preferences live in `store`; demo drums are never saved.
  const persist = save;
  const ctx = () => (demo ? demo : store);
  const drums = () => ctx().drums;
  function drum() { return drums().find((d) => d.id === ctx().current) || drums()[0]; }

  // =====================================================================
  // Kit plan
  // =====================================================================
  const isTom = (d) => d.type === 'tom' || d.type === 'floor';
  function tomOptions(sizes) {
    const key = sizes.slice().sort((a, b) => a - b).join(',');
    const opts = TOM_SETS.filter((s) => Object.keys(s.sizes).map(Number).sort((a, b) => a - b).join(',') === key)
      .map((s) => ({ id: s.id, label: s.label + ' (Tune-Bot table)', sizes: s.sizes }));
    opts.push({ id: 'gen4', label: 'Perfect fourths', step: 5 });
    opts.push({ id: 'gen3', label: 'Major thirds (closer together)', step: 4 });
    opts.push({ id: 'gen5', label: 'Perfect fifths (wider apart)', step: 7 });
    return opts;
  }
  function tomPlan() {
    const toms = drums().filter(isTom);
    if (!toms.length) return { opt: null, funds: {} };
    const opts = tomOptions(toms.map((d) => d.size));
    const opt = opts.find((o) => o.id === store.kit.toms) || opts[0];
    const shift = Math.pow(2, (+store.kit.transpose || 0) / 12);
    const funds = {};
    if (opt.sizes) {
      toms.forEach((d) => { if (opt.sizes[d.size]) funds[d.id] = noteHz(opt.sizes[d.size]) * shift; });
    } else {
      const sorted = toms.slice().sort((a, b) => a.size - b.size);
      const start = noteHz(TOM_START[sorted[0].size] || 'C3');
      sorted.forEach((d, i) => { funds[d.id] = start * Math.pow(2, (-opt.step * i) / 12) * shift; });
    }
    return { opt, funds };
  }
  function planFor(d) {
    if (isTom(d)) {
      const f = tomPlan().funds[d.id];
      if (!f) return null;
      const [t, b] = RES[store.kit.res] || RES.high;
      return { fund: f, batter: f * t, reso: f * b };
    }
    if (d.type === 'snare') { const [t, b] = SNARE[store.kit.snare]; return { fund: noteHz(store.kit.snare), batter: t, reso: b }; }
    if (d.type === 'kick') { const [t, b] = KICK[store.kit.kick]; return { fund: noteHz(store.kit.kick), batter: t, reso: b }; }
    return null;
  }

  // =====================================================================
  // Head helpers
  // =====================================================================
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const order = (d) => D.lugOrder(d.lugs, d.order);
  const head = (d, hk) => d.heads[hk || d.mode];
  const currentLug = (d, hk) => order(d)[head(d, hk).step % d.lugs];
  const measured = (h) => h.readings.filter(Boolean).map((r) => r.hz);
  function effMode(d, hk) {
    const h = head(d, hk);
    if (h.targetMode === 'plan' && !planFor(d)) return 'first';
    return h.targetMode;
  }
  function target(d, hk) {
    hk = hk || d.mode;
    const h = d.heads[hk];
    switch (effMode(d, hk)) {
      case 'plan': return planFor(d)[hk];
      case 'manual': return +h.manualHz || null;
      case 'average': { const m = measured(h); return m.length ? avg(m) : null; }
      default: return h.targetHz;
    }
  }
  function spreadOf(h) { const m = measured(h); return m.length >= 2 ? Math.max(...m) - Math.min(...m) : null; }
  function lugStatus(d, i, hk) {
    const r = head(d, hk).readings[i];
    const t = target(d, hk);
    if (!r) return { kind: 'idle' };
    if (t == null) return { kind: 'good', diff: 0 };
    const diff = r.hz - t, a = Math.abs(diff);
    if (a <= d.tolerance) return { kind: 'good', diff };
    if (a <= 3 * d.tolerance + 1) return { kind: 'warn', diff };
    return { kind: 'crit', diff };
  }
  function headSummary(d, hk) {
    const h = d.heads[hk], m = measured(h), n = m.length;
    const t = target(d, hk), sp = spreadOf(h), mean = n ? avg(m) : null;
    const even = n === d.lugs && sp != null && sp <= 2 * d.tolerance;
    const onTarget = t == null || (mean != null && Math.abs(mean - t) <= Math.max(2 * d.tolerance, 0.015 * t));
    let kind = 'warn', text;
    if (!n) { kind = 'idle'; text = 'not started'; }
    else if (n < d.lugs) text = n + '/' + d.lugs + ' lugs';
    else if (!even) text = 'uneven, ' + fmt(sp) + ' Hz spread';
    else if (!onTarget) text = 'even, ' + signed(mean - t) + ' Hz vs plan';
    else { kind = 'good'; text = '✓ even and on target'; }
    return { n, t, sp, mean, even, onTarget, kind, text };
  }
  function fundSummary(d) {
    const p = planFor(d);
    if (!d.fund) return { kind: 'idle', text: 'not checked' };
    const note = hzNote(d.fund.hz).name;
    if (!p) return { kind: 'good', text: note + ' · ' + fmt(d.fund.hz) + ' Hz' };
    const c = centsOf(d.fund.hz, p.fund);
    const kind = Math.abs(c) <= FUND_TOL ? 'good' : Math.abs(c) <= 100 ? 'warn' : 'crit';
    return { kind, cents: c, text: (kind === 'good' ? '✓ ' : '') + note + ' (' + signedInt(c) + '¢)' };
  }
  const COLORS = { idle: 'var(--idle)', good: 'var(--good)', warn: 'var(--warn)', crit: 'var(--crit)' };
  const fmt = (x, n = 1) => (x == null || isNaN(x) ? '–' : x.toFixed(n));
  const signed = (x) => (x > 0.05 ? '+' : x < -0.05 ? '−' : '±') + Math.abs(x).toFixed(1);
  const signedInt = (x) => (Math.round(x) > 0 ? '+' : Math.round(x) < 0 ? '−' : '±') + Math.abs(Math.round(x));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // =====================================================================
  // Handling a hit
  // =====================================================================
  function analyzeFor(d, samples, sr, ref) {
    if (d.mode === 'fund') {
      const p = planFor(d), f = p ? p.fund : null;
      const [lo, hi] = f ? [f * 0.6, f * 1.6] : [RANGES[d.type][0], RANGES[d.type][1] * 0.6];
      return D.analyzeTap(samples, sr, { minHz: lo, maxHz: hi, refHz: ref || f });
    }
    const [minHz, maxHz] = RANGES[d.type] || RANGES.other;
    return D.analyzeTap(samples, sr, { minHz, maxHz, refHz: ref });
  }

  // ---------- Mic test: 5 hits on the same spot, how consistent are the readings? ----------
  let testing = null; // { vals: [], unclear: 0 }
  const TEST_N = 5;
  function handleTest(d, samples, sr) {
    if (testing.vals.length >= TEST_N) return;
    const r = d.mode === 'fund' ? null : head(d).readings[currentLug(d)];
    const ref = testing.vals.length ? testing.vals[0] : (r ? r.hz : d.mode === 'fund' ? null : target(d));
    const a = analyzeFor(d, samples, sr, ref);
    if (!a) return;
    drawSpectrum(a);
    if (a.clarity < MIN_CLARITY) testing.unclear++;
    else testing.vals.push(a.hz);
    renderTest();
  }
  function renderTest() {
    if (!testing) return;
    const d = drum();
    $('mtIntro').textContent = d.mode === 'fund'
      ? 'Hit the centre of the ' + d.name + ' ' + TEST_N + ' times, same strength each time, with the drum on its stand.'
      : 'Tap lug ' + (currentLug(d) + 1) + ' of the ' + d.name + ' (' + HEAD_NAMES[d.mode].toLowerCase() + ') ' + TEST_N +
        ' times: same spot, same strength. Mute the other head as usual. Don\'t touch the key in between.';
    const v = testing.vals;
    let boxes = '';
    for (let i = 0; i < TEST_N; i++) boxes += '<div class="mtBox' + (v[i] != null ? ' done' : '') + '">' + (v[i] != null ? fmt(v[i]) : i + 1) + '</div>';
    $('mtTaps').innerHTML = boxes;
    let res = '';
    if (v.length < TEST_N) {
      res = v.length ? 'Keep going… ' + (TEST_N - v.length) + ' more.' : (mic.on || demo ? 'Listening. Go ahead and tap.' : 'Starting the mic…');
      if (testing.unclear >= 3) res += ' Several taps weren\'t clean: mute the other head, tap softer, or raise the mic sensitivity in ⚙︎.';
    } else {
      const spread = Math.max(...v) - Math.min(...v);
      const cents = 1200 * Math.log2(Math.max(...v) / Math.min(...v));
      const mean = avg(v);
      const sd = Math.sqrt(avg(v.map((x) => (x - mean) * (x - mean))));
      let kind, head;
      if (cents <= 10) { kind = 'good'; head = '✓ Reliable. The mic works for this drum.'; }
      else if (cents <= 25) { kind = 'warn'; head = 'Usable, but a bit noisy.'; }
      else { kind = 'crit'; head = '✗ Not reliable yet.'; }
      res = '<div class="mtVerdict" style="border-color:' + COLORS[kind] + '"><b>' + head + '</b><br>' +
        'Spread ' + fmt(spread) + ' Hz (' + Math.round(cents) + '¢) · average ' + fmt(mean) + ' Hz · ±' + fmt(sd, 2) + ' Hz' +
        (testing.unclear ? ' · ' + testing.unclear + ' unclear tap' + (testing.unclear > 1 ? 's' : '') + ' ignored' : '') + '</div>';
      if (kind !== 'good') {
        res += '<div class="muted small" style="margin-top:8px">Things to try: tap the exact same spot with the same strength; make sure the other head is muted and a finger rests lightly in the middle; ' +
          'hold the phone 20–40 cm away, pointing at the head; quieter room; adjust mic sensitivity in ⚙︎. Then run the test again. ' +
          'If one reading is far off from the others, it was probably an overtone: during tuning the app rejects those.</div>';
      }
    }
    $('mtResult').innerHTML = res;
    $('mtDemoTap').style.display = demo ? '' : 'none';
  }
  async function openTest() {
    clearTimeout(autoTimer);
    testing = { vals: [], unclear: 0 };
    renderTest();
    $('micTest').showModal();
    if (!mic.on && !demo) { await startMic(); renderTest(); }
  }

  function handleSamples(samples, sampleRate) {
    const d = drum();
    if (testing) return handleTest(d, samples, sampleRate);
    if (d.mode === 'fund') return handleFund(d, samples, sampleRate);
    const h = head(d), lug = currentLug(d);
    const [minHz, maxHz] = RANGES[d.type] || RANGES.other;
    const others = h.readings.map((r, i) => (r && i !== lug ? r.hz : null)).filter((x) => x != null);
    const t = target(d);
    const ref = others.length ? avg(others) : (h.readings[lug] && h.readings[lug].hz) || t;
    const a = D.analyzeTap(samples, sampleRate, { minHz, maxHz, refHz: ref });
    if (!a) return;
    drawSpectrum(a);

    const offRef = others.length && Math.abs(a.hz - avg(others)) / avg(others) > 0.3;
    if (a.clarity < MIN_CLARITY || offRef) {
      lastTap = { mode: d.mode, lug, hz: a.hz, unclear: true, reason: offRef ? 'far' : 'clarity' };
      render(); say('again');
      return;
    }
    h.readings[lug] = { hz: a.hz, t: Date.now() };
    if (effMode(d) === 'first' && h.targetHz == null) { h.targetHz = a.hz; h.refLug = lug; }
    const tt = target(d);
    const diff = tt == null ? 0 : a.hz - tt;
    const complete = h.readings.filter(Boolean).length === d.lugs;
    const sp = spreadOf(h);
    h.taps.push({ t: Date.now(), lug, hz: +a.hz.toFixed(2), spread: complete && sp != null ? +sp.toFixed(2) : null });
    if (h.taps.length > 300) h.taps.splice(0, h.taps.length - 300);
    lastTap = { mode: d.mode, lug, hz: a.hz, diff };
    persist();
    const good = Math.abs(diff) <= d.tolerance;
    say(good ? 'good' : diff < 0 ? 'tighter' : 'looser');
    render();
    clearTimeout(autoTimer);
    if (good && store.auto) autoTimer = setTimeout(() => move(1), 1100);
  }

  function handleFund(d, samples, sampleRate) {
    const p = planFor(d);
    const f = p ? p.fund : null;
    const [lo, hi] = f ? [f * 0.6, f * 1.6] : [RANGES[d.type][0], RANGES[d.type][1] * 0.6];
    const a = D.analyzeTap(samples, sampleRate, { minHz: lo, maxHz: hi, refHz: f || (d.fund && d.fund.hz) });
    if (!a) return;
    drawSpectrum(a);
    if (a.clarity < MIN_CLARITY) {
      lastTap = { mode: 'fund', hz: a.hz, unclear: true, reason: 'clarity' };
      render(); say('again');
      return;
    }
    const c = f ? centsOf(a.hz, f) : null;
    d.fund = { hz: a.hz, t: Date.now() };
    d.fundChecks.push({ t: Date.now(), hz: +a.hz.toFixed(2), cents: c == null ? null : Math.round(c) });
    if (d.fundChecks.length > 100) d.fundChecks.splice(0, d.fundChecks.length - 100);
    lastTap = { mode: 'fund', hz: a.hz, cents: c };
    persist();
    say(c == null || Math.abs(c) <= FUND_TOL ? 'good' : c < 0 ? 'tighter' : 'looser');
    render();
  }

  function move(delta) {
    clearTimeout(autoTimer);
    const d = drum();
    if (d.mode === 'fund') return;
    const h = head(d);
    const next = h.step + delta;
    if (delta > 0 && next % d.lugs === 0) h.passes++;
    h.step = ((next % d.lugs) + d.lugs) % d.lugs;
    lastTap = null;
    persist(); render(); say('lug');
  }
  function jumpTo(lugIndex) {
    clearTimeout(autoTimer);
    const d = drum();
    head(d).step = order(d).indexOf(lugIndex);
    lastTap = null;
    persist(); render();
  }
  function goTo(drumId, mode) {
    clearTimeout(autoTimer);
    ctx().current = drumId;
    const d = drum();
    if (mode) d.mode = mode;
    lastTap = null;
    store.view = 'tune';
    persist(); render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // =====================================================================
  // Voice
  // =====================================================================
  let speakingUntil = 0;
  function say(kind) {
    if (!store.voice || !('speechSynthesis' in window)) return;
    const d = drum();
    const phrases = { good: 'good', tighter: 'tighter', looser: 'looser', again: 'again', lug: d.mode === 'fund' ? '' : 'lug ' + (currentLug(d) + 1) };
    if (!phrases[kind]) return;
    const u = new SpeechSynthesisUtterance(phrases[kind]);
    u.rate = 1.15;
    speakingUntil = Infinity; // the mic would hear the voice: pause detection while speaking
    u.onend = u.onerror = () => { speakingUntil = performance.now() + 300; };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  // =====================================================================
  // Microphone + onset detection
  // =====================================================================
  const mic = { ctx: null, stream: null, node: null, on: false, level: 0, wake: null };
  const det = { noise: 0.002, cap: null, capLen: 0, need: 0, skip: 0, cooldown: 0, pos: 0 };
  const threshold = () => 0.3 * Math.pow(0.62, store.sens - 1);

  async function startMic() {
    try {
      mic.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      setStatus('Microphone blocked. Allow mic access for this site in your browser settings.');
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    mic.ctx = new AC();
    await mic.ctx.resume();
    const src = mic.ctx.createMediaStreamSource(mic.stream);
    const sink = mic.ctx.createGain();
    sink.gain.value = 0;
    sink.connect(mic.ctx.destination);
    const sr = mic.ctx.sampleRate;
    det.skip = Math.round(SKIP_SEC * sr);
    if (mic.ctx.audioWorklet) {
      const code = `class Cap extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.i=0}
        process(inp){const c=inp[0]&&inp[0][0];if(c){for(let j=0;j<c.length;j++){this.b[this.i++]=c[j];if(this.i===1024){this.port.postMessage(this.b.slice(0));this.i=0}}}return true}}
        registerProcessor('cap',Cap);`;
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      await mic.ctx.audioWorklet.addModule(url);
      mic.node = new AudioWorkletNode(mic.ctx, 'cap');
      mic.node.port.onmessage = (e) => onChunk(e.data, sr);
    } else {
      mic.node = mic.ctx.createScriptProcessor(1024, 1, 1);
      mic.node.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)), sr);
    }
    src.connect(mic.node);
    mic.node.connect(sink);
    mic.on = true;
    requestWake();
    setStatus('Listening…');
    render();
  }
  function stopMic() {
    mic.on = false;
    try { mic.stream && mic.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    try { mic.ctx && mic.ctx.close(); } catch (e) {}
    mic.ctx = mic.stream = mic.node = null;
    det.cap = null;
    if (mic.wake) { mic.wake.release().catch(() => {}); mic.wake = null; }
    setStatus('');
    render();
  }
  async function requestWake() { try { if ('wakeLock' in navigator) mic.wake = await navigator.wakeLock.request('screen'); } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && mic.on) requestWake(); });

  function onChunk(chunk, sr) {
    let pk = 0;
    for (let i = 0; i < chunk.length; i++) { const v = Math.abs(chunk[i]); if (v > pk) pk = v; }
    mic.level = Math.max(pk, mic.level * 0.85);
    if (det.cap) {
      const take = Math.min(chunk.length, det.need - det.capLen);
      det.cap.set(chunk.subarray(0, take), det.capLen);
      det.capLen += take;
      det.pos += chunk.length;
      if (det.capLen >= det.need) {
        const samples = det.cap.subarray(det.skip, det.need);
        det.cap = null;
        det.cooldown = det.pos + Math.round(COOLDOWN_SEC * sr);
        handleSamples(samples, sr);
      }
      return;
    }
    const blk = 128;
    for (let s = 0; s < chunk.length; s += blk) {
      let bp = 0, sq = 0;
      for (let i = s; i < s + blk; i++) { const v = chunk[i]; sq += v * v; const a = Math.abs(v); if (a > bp) bp = a; }
      const armed = det.pos + s >= det.cooldown && performance.now() >= speakingUntil;
      if (armed && bp > threshold() && bp > det.noise * 8) {
        det.need = det.skip + Math.round((drum().mode === 'fund' ? FUND_SEC : LUG_SEC) * sr);
        det.cap = new Float32Array(det.need);
        const rest = chunk.subarray(s);
        const take = Math.min(rest.length, det.need);
        det.cap.set(rest.subarray(0, take), 0);
        det.capLen = take;
        det.pos += chunk.length;
        return;
      }
      if (bp < threshold()) det.noise = det.noise * 0.97 + Math.sqrt(sq / blk) * 0.03;
    }
    det.pos += chunk.length;
  }

  // =====================================================================
  // Demo mode: a simulated kit
  // =====================================================================
  function startDemo() {
    const cur = drum();
    const ds = store.drums.map((d) => Object.assign(JSON.parse(JSON.stringify(d)), {
      heads: { batter: newHead(), reso: newHead() }, fund: null, fundChecks: [], mode: 'batter',
    }));
    demo = { drums: ds, current: cur ? cur.id : ds[0].id, truth: {}, seed: 1 };
    ds.forEach((d) => {
      const p = planFor(d);
      const tr = {};
      ['batter', 'reso'].forEach((hk) => {
        const t = p ? p[hk] : 200;
        const base = t * (0.86 + Math.random() * 0.08);
        tr[hk] = Array.from({ length: d.lugs }, () => base + (Math.random() * 10 - 5));
      });
      demo.truth[d.id] = tr;
    });
    document.body.classList.add('demo');
    $('demoBtn').textContent = 'Exit demo mode';
    lastTap = null;
    if (mic.on) stopMic();
    render();
  }
  function stopDemo() {
    demo = null;
    document.body.classList.remove('demo');
    $('demoBtn').textContent = 'Try demo mode';
    lastTap = null;
    render();
  }
  function demoFund(d) {
    const tr = demo.truth[d.id], p = planFor(d);
    const ratio = p ? Math.sqrt(p.batter * p.reso) / p.fund : 1.67;
    return Math.sqrt(avg(tr.batter) * avg(tr.reso)) / ratio;
  }
  function demoTap() {
    const d = drum(), sr = 48000;
    const hz = d.mode === 'fund' ? demoFund(d) : demo.truth[d.id][d.mode][currentLug(d)];
    const sec = d.mode === 'fund' ? FUND_SEC : LUG_SEC;
    const sig = D.synthTap(hz + (Math.random() - 0.5) * 0.2, sr, SKIP_SEC + sec, ++demo.seed);
    handleSamples(sig.subarray(Math.round(SKIP_SEC * sr)), sr);
  }
  function demoTurn(dir) {
    const d = drum(), tr = demo.truth[d.id];
    if (d.mode === 'fund') {
      tr.batter = tr.batter.map((v) => v + dir * 0.9);
      setStatus((dir > 0 ? 'Tightened' : 'Loosened') + ' every top lug a little. Hit the centre to check.');
      return;
    }
    const lug = currentLug(d), arr = tr[d.mode];
    const step = (2.2 + Math.random() * 0.8) * (d.type === 'snare' ? 1.6 : d.type === 'kick' ? 0.6 : 1);
    arr[lug] += dir * step;
    arr[(lug + 1) % d.lugs] += dir * step * 0.15;
    arr[(lug - 1 + d.lugs) % d.lugs] += dir * step * 0.15;
    setStatus((dir > 0 ? 'Tightened' : 'Loosened') + ' lug ' + (lug + 1) + ' a quarter turn. Tap to check.');
  }

  // =====================================================================
  // Rendering helpers
  // =====================================================================
  function el(tag, attrs, parent, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function setStatus(t) { $('status').textContent = t; }

  function render() {
    document.querySelectorAll('#viewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.view === store.view));
    $('tuneView').classList.toggle('on', store.view === 'tune');
    $('kitView').classList.toggle('on', store.view === 'kit');
    renderTune();
    renderKit();
  }

  // ---------------- Tune view ----------------
  function drumKind(x) {
    const ks = [headSummary(x, 'batter').kind, headSummary(x, 'reso').kind, fundSummary(x).kind];
    if (ks.every((k) => k === 'good')) return 'good';
    if (ks.every((k) => k === 'idle')) return 'idle';
    return 'warn';
  }

  function renderTune() {
    const d = drum();
    const chips = $('drumChips');
    chips.innerHTML = '';
    drums().forEach((x) => {
      const b = document.createElement('button');
      b.className = 'drumChip' + (x.id === d.id ? ' on' : '');
      b.innerHTML = '<i class="dot" style="background:' + COLORS[drumKind(x)] + '"></i>' + esc(x.name);
      b.addEventListener('click', () => { clearTimeout(autoTimer); ctx().current = x.id; lastTap = null; persist(); render(); });
      chips.appendChild(b);
    });
    const on = chips.querySelector('.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    document.querySelectorAll('#modeSeg button').forEach((b) => {
      const m = b.dataset.mode;
      const st = m === 'fund' ? fundSummary(d) : headSummary(d, m);
      b.classList.toggle('on', m === d.mode);
      b.innerHTML = (d.type === 'kick' ? { batter: 'Batter', reso: 'Front head', fund: 'Pitch check' }[m] : HEAD_NAMES[m]) +
        (st.kind === 'good' ? ' <span style="color:var(--good)">✓</span>' : '');
    });
    renderInstruction(d);
    renderDrum(d);
    renderStats(d);
    renderProgress(d);
    renderTable(d);
    renderHowTo(d);
    $('micLabel').textContent = mic.on ? '● Listening' : '🎙 Start';
    $('micBtn').classList.toggle('primary', !mic.on);
    $('micBtn').classList.toggle('live', mic.on);
    const fund = d.mode === 'fund';
    $('prevBtn').style.display = fund ? 'none' : '';
    $('nextBtn').style.display = fund ? 'none' : '';
    $('refBtn').style.display = fund ? 'none' : '';
    $('lugLegend').style.display = fund ? 'none' : '';
    $('demoTighten').textContent = fund ? 'Tighten top' : 'Tighten ¼';
    $('demoLoosen').textContent = fund ? 'Loosen top' : 'Loosen ¼';
    $('demoTap').textContent = fund ? 'Hit centre' : 'Tap';
  }

  // The verdict shown big in the middle of the drum.
  let V = { bg: 'var(--idle)', icon: '•', title: '', sub: '', big: '' };
  function setVerdict(bg, icon, title, sub, big) {
    V = { bg, icon: String(icon), title, sub, big: big || '' };
    $('verdictSub').textContent = sub;
    $('stage').dataset.verdict = title;
  }
  function setTip(id, text) { $(id).textContent = text || ''; $(id).style.display = text ? '' : 'none'; }

  function renderDrum(d) {
    const svg = $('drum');
    svg.innerHTML = '';
    const C = 160, R = 118, LR = 142, fundMode = d.mode === 'fund';
    el('circle', { cx: C, cy: C, r: LR + 4, fill: '#262626', stroke: '#3a3a3a', 'stroke-width': 2 }, svg);
    el('circle', { cx: C, cy: C, r: R, fill: d.mode === 'reso' ? '#2b2d31' : '#2f2d29', stroke: '#4d4a44', 'stroke-width': 2 }, svg);
    if (V.bg !== 'var(--idle)') el('circle', { cx: C, cy: C, r: R, fill: V.bg, opacity: 0.22 }, svg);
    const pos = (i, rad) => {
      const ang = (-90 + (i * 360) / d.lugs) * (Math.PI / 180);
      return [C + rad * Math.cos(ang), C + rad * Math.sin(ang)];
    };

    if (fundMode) {
      for (let i = 0; i < d.lugs; i++) {
        const [x, y] = pos(i, LR);
        el('circle', { cx: x, cy: y, r: 9, fill: '#3a3a3a', stroke: '#191919', 'stroke-width': 2 }, svg);
      }
    } else {
      const h = head(d), cur = currentLug(d), mode = effMode(d);
      const [tx, ty] = pos(cur, R - 16);
      el('circle', { cx: tx, cy: ty, r: 7, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-dasharray': '3 3' }, svg);
      for (let i = 0; i < d.lugs; i++) {
        const st = lugStatus(d, i);
        const [x, y] = pos(i, LR);
        const g = el('g', { class: 'lug' }, svg);
        if (i === cur) {
          el('circle', { cx: x, cy: y, r: 21, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3, class: 'pulse' }, g);
          el('circle', { cx: x, cy: y, r: 23, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 4 }, g);
        }
        el('circle', { cx: x, cy: y, r: 18, fill: COLORS[st.kind], stroke: '#191919', 'stroke-width': 2 }, g);
        const isRef = mode === 'first' && h.refLug === i;
        el('text', { x, y: y + 6, 'text-anchor': 'middle', 'font-size': 16, 'font-weight': 700, fill: st.kind === 'idle' ? '#efefef' : '#111' }, g, (isRef ? '★' : '') + (i + 1));
        if (st.kind !== 'idle' && !isRef) {
          const [lx, ly] = pos(i, LR + (i === cur ? 46 : 38));
          el('text', { x: lx, y: ly + 5, 'text-anchor': 'middle', 'font-size': 13, fill: 'var(--text)' }, g, st.kind === 'good' ? '✓' : signed(st.diff));
        }
        el('circle', { cx: x, cy: y, r: 28, fill: 'transparent' }, g);
        g.addEventListener('click', () => jumpTo(i));
      }
    }

    // Big, glanceable centre: readable from about a metre away.
    const glyphFill = V.bg === 'var(--idle)' ? 'var(--text)' : V.bg;
    el('text', { x: C, y: C - 14, 'text-anchor': 'middle', 'font-size': 92, 'font-weight': 800, fill: glyphFill }, svg, V.icon);
    el('text', { x: C, y: C + 30, 'text-anchor': 'middle', 'font-size': 28, 'font-weight': 800, fill: 'var(--text)', 'letter-spacing': 0.5 }, svg, V.title.toUpperCase());
    if (V.big) el('text', { x: C, y: C + 62, 'text-anchor': 'middle', 'font-size': 26, 'font-weight': 700, fill: 'var(--text)' }, svg, V.big);
    let small;
    if (fundMode) { const p = planFor(d); small = p ? 'target ' + hzNote(p.fund).name + ' · ' + fmt(p.fund) + ' Hz' : 'hit the centre'; }
    else { const h = head(d), t = target(d); small = 'lug ' + (currentLug(d) + 1) + (t != null ? ' · target ' + fmt(t) + ' Hz' : '') + ' · round ' + (h.passes + 1); }
    el('text', { x: C, y: C + 86, 'text-anchor': 'middle', 'font-size': 13, fill: 'var(--text-2)' }, svg, small);
  }

  function renderInstruction(d) {
    setTip('tip', ''); setTip('coarse', '');
    if (d.mode === 'fund') return renderFundInstruction(d);
    const h = head(d), cur = currentLug(d), t = target(d), mode = effMode(d);
    let diff = null;
    const fresh = lastTap && lastTap.mode === d.mode && lastTap.lug === cur;
    if (fresh && lastTap.unclear) {
      setVerdict('var(--idle)', '?', 'Tap again', lastTap.reason === 'far'
        ? 'Heard ' + fmt(lastTap.hz) + ' Hz, too far from the other lugs to be this one. Probably an overtone or noise.'
        : 'That tap wasn\'t clean. Mute the other head and tap a bit softer.');
    } else if (fresh) {
      diff = lastTap.diff;
      const a = Math.abs(diff);
      const isRef = mode === 'first' && h.refLug === cur;
      if (t == null || a <= d.tolerance) {
        setVerdict('var(--good)', '✓', isRef ? 'Reference set' : 'On target',
          fmt(lastTap.hz) + ' Hz' + (store.auto ? '. Moving to the next lug…' : '. Go to the next lug.'), isRef ? fmt(lastTap.hz) + ' Hz' : signed(diff) + ' Hz');
      } else {
        const up = diff < 0;
        const size = a < 2 ? 'a tiny nudge' : a < 5 ? 'about a quarter turn' : a < 10 ? 'about half a turn' : 'a bigger turn';
        setVerdict(a <= 3 * d.tolerance + 1 ? 'var(--warn)' : 'var(--crit)', up ? '↑' : '↓', up ? 'Tighten' : 'Loosen',
          fmt(lastTap.hz) + ' Hz is ' + fmt(a) + ' Hz ' + (up ? 'below' : 'above') + ' target. Try ' + size + ', then tap again.', signed(diff) + ' Hz');
        if (!up) setTip('tip', 'Loosen slightly past the target, then tighten back up to it. The tension settles better that way.');
      }
    } else {
      const r = h.readings[cur];
      setVerdict('var(--idle)', cur + 1, 'Tap lug ' + (cur + 1),
        !mic.on && !demo ? 'Start listening, then tap about 2–3 cm in from lug ' + (cur + 1) + '.'
          : r ? 'Last reading ' + fmt(r.hz) + ' Hz. Tap to re-check.'
            : t == null ? 'The first lug you tap becomes the reference pitch.' : 'Tap about 2–3 cm in from the lug.',
        r ? fmt(r.hz) + ' Hz' : '');
    }
    // Coarse phase: the whole head is far from the plan, so bring all lugs up/down evenly first.
    const m = measured(h);
    if (t != null && m.length && mode !== 'first' && mode !== 'average') {
      const mean = avg(m), pct = (mean - t) / t;
      if (Math.abs(pct) > 0.06) {
        setTip('coarse', 'This head is about ' + Math.round(Math.abs(pct) * 100) + '% ' + (pct < 0 ? 'below' : 'above') +
          ' the plan (' + fmt(mean, 0) + ' vs ' + fmt(t, 0) + ' Hz). First turn every lug by the same amount, in star order, ' +
          'until it\'s close. Then fine-tune lug by lug.');
      }
    }
    if (!$('tip').textContent && t == null && mode === 'first') setTip('tip', 'Get the first lug to a pitch you like by ear, then match the rest to it.');
    renderMeter(diff, Math.max(10, d.tolerance * 6), d.tolerance, ' Hz', '◀ too low: tighten', 'too high: loosen ▶');
    $('refBtn').disabled = !h.readings[cur];
  }

  function renderFundInstruction(d) {
    const p = planFor(d);
    const fresh = lastTap && lastTap.mode === 'fund';
    let c = null;
    if (fresh && lastTap.unclear) {
      setVerdict('var(--idle)', '?', 'Hit again', 'That hit wasn\'t clean. Hit the centre at medium strength with both heads free.');
    } else if (fresh && lastTap.cents != null) {
      c = lastTap.cents;
      const a = Math.abs(c);
      const note = hzNote(lastTap.hz).name;
      if (a <= FUND_TOL) {
        setVerdict('var(--good)', '✓', 'On pitch', note + ' · ' + fmt(lastTap.hz) + ' Hz. This drum is done.', note + ' ' + signedInt(c) + '¢');
      } else {
        const up = c < 0;
        const size = a < 50 ? 'a very small amount (⅛ turn or less)' : a < 150 ? 'about ⅛ to ¼ turn' : 'about ¼ turn or more';
        setVerdict(a <= 100 ? 'var(--warn)' : 'var(--crit)', up ? '↑' : '↓', up ? 'Raise pitch' : 'Lower pitch',
          note + ' · ' + fmt(lastTap.hz) + ' Hz is ' + Math.round(a) + '¢ ' + (up ? 'below' : 'above') + ' ' + hzNote(p.fund).name +
          '. ' + (up ? 'Tighten' : 'Loosen') + ' every top lug by ' + size + ', the same at each, then hit the centre again.', note + ' ' + signedInt(c) + '¢');
        if (a > 200) setTip('coarse', 'That\'s more than a whole tone off. Check that both heads are close to their lug targets before chasing the pitch.');
      }
    } else if (fresh) {
      setVerdict('var(--good)', '✓', hzNote(lastTap.hz).name, fmt(lastTap.hz) + ' Hz. There\'s no plan for this drum type, so this is just a reading.', fmt(lastTap.hz) + ' Hz');
    } else {
      setVerdict('var(--idle)', '◎', 'Hit the centre', p
        ? 'Target ' + hzNote(p.fund).name + ' (' + fmt(p.fund) + ' Hz). Drum on its stand, both heads free.'
        : 'Shows the note this drum plays.', d.fund ? 'last ' + hzNote(d.fund.hz).name : '');
    }
    setTip('tip', 'The fundamental is what you actually hear in the mix, so it matters more than hitting the exact lug numbers. ' +
      'The usual fix is to adjust the top head evenly until the fundamental is right.');
    renderMeter(c, 100, FUND_TOL, '¢', '◀ too low: tighten top', 'too high: loosen top ▶');
  }

  function renderMeter(diff, span, tol, unit, leftLbl, rightLbl) {
    const svg = $('meter');
    svg.innerHTML = '';
    const W = 340, X0 = 20, X1 = 320, Y = 26;
    const x = (v) => X0 + ((Math.max(-span, Math.min(span, v)) + span) / (2 * span)) * (X1 - X0);
    el('rect', { x: X0, y: Y - 4, width: X1 - X0, height: 8, rx: 4, fill: '#2c2c2c' }, svg);
    el('rect', { x: x(-tol), y: Y - 4, width: x(tol) - x(-tol), height: 8, fill: 'var(--good)', opacity: 0.55 }, svg);
    [-span, -span / 2, 0, span / 2, span].forEach((v) => el('line', { x1: x(v), x2: x(v), y1: Y + 7, y2: Y + 11, stroke: '#666', 'stroke-width': 1 }, svg));
    el('text', { x: X0, y: Y + 26, 'font-size': 11, fill: 'var(--text-2)' }, svg, leftLbl);
    el('text', { x: X1, y: Y + 26, 'font-size': 11, fill: 'var(--text-2)', 'text-anchor': 'end' }, svg, rightLbl);
    el('text', { x: W / 2, y: Y + 26, 'font-size': 11, fill: 'var(--text-2)', 'text-anchor': 'middle' }, svg, 'target');
    if (diff != null) {
      const nx = x(diff);
      el('line', { x1: nx, x2: nx, y1: Y - 14, y2: Y + 8, stroke: 'var(--text)', 'stroke-width': 3, 'stroke-linecap': 'round' }, svg);
      el('text', { x: Math.max(X0 + 18, Math.min(X1 - 18, nx)), y: Y - 17, 'font-size': 11, fill: 'var(--text)', 'text-anchor': 'middle' }, svg,
        (unit === '¢' ? signedInt(diff) : signed(diff)) + unit);
    }
  }

  function renderStats(d) {
    if (d.mode === 'fund') {
      const p = planFor(d), f = d.fund;
      $('st1').textContent = f ? hzNote(f.hz).name : '–'; $('st1l').textContent = 'Last pitch check';
      $('st2').textContent = f && p ? signedInt(centsOf(f.hz, p.fund)) + '¢' : '–'; $('st2l').textContent = 'Off target (cents)';
      $('st3').textContent = p ? hzNote(p.fund).name : '–'; $('st3l').textContent = p ? 'Target · ' + fmt(p.fund) + ' Hz' : 'Target';
      return;
    }
    const s = headSummary(d, d.mode);
    let good = 0;
    for (let i = 0; i < d.lugs; i++) if (lugStatus(d, i).kind === 'good') good++;
    $('st1').textContent = s.sp == null ? '–' : fmt(s.sp); $('st1l').textContent = 'Spread (Hz)';
    $('st2').textContent = s.n ? good + '/' + d.lugs : '–'; $('st2l').textContent = 'Lugs on target';
    $('st3').textContent = fmt(s.t); $('st3l').textContent = 'Target (Hz)' + (effMode(d) === 'plan' ? ' · plan' : '');
  }

  function renderProgress(d) {
    if (d.mode === 'fund') {
      $('chartTitle').textContent = 'Pitch checks: distance from the target note (cents)';
      const pts = d.fundChecks.map((c, i) => ({ x: i + 1, y: c.cents, c })).filter((p) => p.y != null).slice(-40);
      lineChart($('chart'), $('tooltip'), pts, {
        empty: 'Hit the centre to start checking the pitch.',
        lo: (ps) => -Math.max(60, ...ps.map((p) => Math.abs(p.y))) * 1.1,
        hi: (ps) => Math.max(60, ...ps.map((p) => Math.abs(p.y))) * 1.1,
        goalLo: -FUND_TOL, goalHi: FUND_TOL, goalLabel: 'on pitch (±' + FUND_TOL + '¢)',
        fmtY: (v) => signedInt(v) + '¢', xLabel: 'check number →',
        tip: (p) => '<b>Check ' + p.x + '</b> · ' + hzNote(p.c.hz).name + ' · ' + fmt(p.c.hz) + ' Hz<br>' + signedInt(p.y) + '¢ from target',
      });
      return;
    }
    $('chartTitle').textContent = 'Evenness: spread across lugs after each tap (max − min, Hz)';
    const h = head(d);
    const pts = h.taps.map((t, i) => ({ x: i + 1, y: t.spread, t })).filter((p) => p.y != null).slice(-60);
    const goal = 2 * d.tolerance;
    lineChart($('chart'), $('tooltip'), pts, {
      empty: 'The chart starts once every lug has a reading.',
      lo: () => 0, hi: (ps) => Math.max(goal * 2, ...ps.map((p) => p.y)) * 1.1,
      goalLo: 0, goalHi: goal, goalLabel: 'even (≤ ' + fmt(goal) + ' Hz)',
      fmtY: (v) => fmt(v) + ' Hz', xLabel: 'tap number →',
      tip: (p) => '<b>Tap ' + p.x + '</b> · lug ' + (p.t.lug + 1) + ' · ' + fmt(p.t.hz) + ' Hz<br>Spread ' + fmt(p.y) + ' Hz',
    });
  }

  function niceTicks(lo, hi) {
    const raw = (hi - lo) / 4 || 1;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(2));
    return out;
  }

  function lineChart(svg, tip, pts, o) {
    svg.innerHTML = '';
    tip.style.display = 'none';
    const W = 340, H = 150, L = 38, Rm = 10, T = 12, B = 26;
    if (!pts.length) {
      el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, svg, o.empty);
      return;
    }
    const lo = o.lo(pts), hi = o.hi(pts);
    const x0 = pts[0].x, x1 = Math.max(pts[pts.length - 1].x, x0 + 1);
    const sx = (i) => L + ((i - x0) / (x1 - x0)) * (W - L - Rm);
    const sy = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    niceTicks(lo, hi).forEach((v) => {
      el('line', { x1: L, x2: W - Rm, y1: sy(v), y2: sy(v), stroke: v === 0 ? '#444' : '#2a2a2a', 'stroke-width': 1 }, svg);
      el('text', { x: L - 6, y: sy(v) + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--text-2)' }, svg, v);
    });
    el('rect', { x: L, y: sy(o.goalHi), width: W - L - Rm, height: sy(o.goalLo) - sy(o.goalHi), fill: 'var(--good)', opacity: 0.12 }, svg);
    el('text', { x: L + 4, y: sy(o.goalHi) - 4, 'font-size': 10, fill: 'var(--text-2)' }, svg, o.goalLabel);
    el('text', { x: (L + W - Rm) / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text-2)' }, svg, o.xLabel);
    if (pts.length > 1) {
      el('path', {
        d: pts.map((p, k) => (k ? 'L' : 'M') + sx(p.x).toFixed(1) + ' ' + sy(p.y).toFixed(1)).join(' '),
        fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
      }, svg);
    }
    const last = pts[pts.length - 1];
    el('circle', { cx: sx(last.x), cy: sy(last.y), r: 4.5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2 }, svg);
    el('text', { x: Math.min(sx(last.x), W - Rm - 2), y: sy(last.y) - 9, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--text)' }, svg, o.fmtY(last.y));

    const cross = el('line', { y1: T, y2: H - B, stroke: '#777', 'stroke-width': 1, visibility: 'hidden' }, svg);
    const dot = el('circle', { r: 5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, svg);
    const hit = el('rect', { x: L, y: 0, width: W - L - Rm, height: H, fill: 'transparent' }, svg);
    const show = (ev) => {
      const box = svg.getBoundingClientRect();
      const cx = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - box.left) * (W / box.width);
      let best = pts[0];
      pts.forEach((p) => { if (Math.abs(sx(p.x) - cx) < Math.abs(sx(best.x) - cx)) best = p; });
      cross.setAttribute('x1', sx(best.x)); cross.setAttribute('x2', sx(best.x)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', sx(best.x)); dot.setAttribute('cy', sy(best.y)); dot.setAttribute('visibility', 'visible');
      tip.innerHTML = o.tip(best);
      tip.style.display = 'block';
      const px = (sx(best.x) / W) * box.width;
      tip.style.left = Math.max(0, Math.min(box.width - tip.offsetWidth, px - tip.offsetWidth / 2)) + 'px';
      tip.style.top = Math.max(0, (sy(best.y) / H) * box.height - tip.offsetHeight - 10) + 'px';
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; };
    hit.addEventListener('mousemove', show);
    hit.addEventListener('touchstart', show, { passive: true });
    hit.addEventListener('touchmove', show, { passive: true });
    hit.addEventListener('mouseleave', hide);
    hit.addEventListener('touchend', () => setTimeout(hide, 1500));
  }

  function renderTable(d) {
    const tb = $('lugTable');
    if (d.mode === 'fund') {
      const rows = ['<tr><th>#</th><th>Note</th><th>Hz</th><th>vs target</th></tr>'];
      d.fundChecks.slice(-15).forEach((c, i, a) => rows.push('<tr><td>' + (d.fundChecks.length - a.length + i + 1) + '</td><td>' + hzNote(c.hz).name +
        '</td><td>' + fmt(c.hz) + '</td><td>' + (c.cents == null ? '–' : signedInt(c.cents) + '¢') + '</td></tr>'));
      tb.innerHTML = rows.join('');
      return;
    }
    const h = head(d), mode = effMode(d);
    const rows = ['<tr><th>Lug</th><th>Hz</th><th>vs target</th><th>Status</th></tr>'];
    for (let i = 0; i < d.lugs; i++) {
      const r = h.readings[i], st = lugStatus(d, i);
      const label = { idle: 'not measured', good: '✓ on target', warn: st.diff < 0 ? '↑ tighten' : '↓ loosen', crit: st.diff < 0 ? '↑↑ tighten' : '↓↓ loosen' }[st.kind];
      rows.push('<tr><td>' + (i + 1) + (mode === 'first' && h.refLug === i ? ' ★' : '') + '</td><td>' + (r ? fmt(r.hz) : '–') + '</td><td>' +
        (r && st.diff != null ? signed(st.diff) : '–') + '</td><td>' + label + '</td></tr>');
    }
    tb.innerHTML = rows.join('');
  }

  function renderHowTo(d) {
    const snare = d.type === 'snare', kick = d.type === 'kick';
    let html;
    if (d.mode === 'batter') {
      html = '<b style="color:var(--text)">Top head:</b> mute the bottom head ' + (kick ? '(a pillow inside the kick helps)' : '(lay the drum top-up on a towel or cushion)') +
        ', rest a finger lightly in the middle of the top head, and tap gently with a stick about 2–3 cm in from each lug. Hold the phone 20–40 cm away. Always finish a lug by <b>tightening up</b> to the pitch.';
    } else if (d.mode === 'reso') {
      if (kick) html = '<b style="color:var(--text)">Front head (kick):</b> lay the kick on its side or make sure the batter is muted (pillow touching it), then tap about 3 cm in from each lug. The port hole makes this head ring less, which is normal.';
      else html = '<b style="color:var(--text)">Bottom head:</b> ' + (snare ? '<b>turn the snares off</b> with the throw-off lever, then ' : '') +
        'flip the drum (or lay it top-down on a towel) so the top head is muted, and tap the bottom head the same way: finger lightly in the middle, about 2–3 cm in from each lug.';
    } else {
      html = '<b style="color:var(--text)">Pitch check:</b> put the drum back on its stand (floor tom on its legs) with both heads free, nothing touching them' +
        (snare ? ' and the snares off' : '') + '. Hit the centre at medium strength. This is the drum\'s real note, the one that has to fit with the rest of the kit.' +
        (kick ? ' <b>Kick:</b> its note sits near the bottom of what a phone mic hears, and the port hole and any pillow inside change it, so treat this as a rough guide and trust the lug steps more.' : '');
    }
    $('howTo').innerHTML = html;
  }

  function drawSpectrum(a) {
    const cv = $('spec');
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 300, h = cv.clientHeight || 140;
    cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    const hz = a.spectrum.hz, db = a.spectrum.db;
    const f0 = hz[0], f1 = hz[hz.length - 1];
    const X = (f) => ((f - f0) / (f1 - f0)) * w;
    const Y = (v) => (Math.max(-60, v) / -60) * (h - 16);
    g.strokeStyle = '#338ced'; g.lineWidth = 1.5; g.beginPath();
    hz.forEach((f, i) => (i ? g.lineTo(X(f), Y(db[i])) : g.moveTo(X(f), Y(db[i]))));
    g.stroke();
    g.strokeStyle = '#efefef'; g.setLineDash([3, 3]); g.beginPath();
    g.moveTo(X(a.hz), 0); g.lineTo(X(a.hz), h - 16); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#9c9c9c'; g.font = '10px system-ui';
    g.fillText(Math.round(f0) + ' Hz', 2, h - 3);
    g.textAlign = 'right'; g.fillText(Math.round(f1) + ' Hz', w - 2, h - 3);
    $('specInfo').textContent = 'Picked ' + fmt(a.hz) + ' Hz · clarity ' + Math.round(a.clarity * 100) + '% · other peaks: ' +
      a.peaks.slice(1, 4).map((p) => Math.round(p.hz)).join(', ') + ' Hz';
  }

  // ---------------- Kit view ----------------
  function renderKit() {
    renderPlanForm();
    renderKitChart();
    renderKitList();
    renderKitTable();
  }

  function renderPlanForm() {
    const toms = drums().filter(isTom);
    const opts = tomOptions(toms.map((d) => d.size));
    const pi = $('pInterval');
    pi.innerHTML = opts.map((o) => '<option value="' + o.id + '">' + esc(o.label) + '</option>').join('');
    pi.value = (opts.find((o) => o.id === store.kit.toms) || opts[0]).id;
    $('pTranspose').value = String(store.kit.transpose || 0);
    $('pRes').value = store.kit.res;
    $('pSnare').innerHTML = Object.keys(SNARE).map((n) => '<option value="' + n + '">' + n + ' (' + fmt(noteHz(n), 0) + ' Hz)' + (n === 'F#3' ? ', middle' : '') + '</option>').join('');
    $('pSnare').value = store.kit.snare;
    $('pKick').innerHTML = Object.keys(KICK).map((n) => '<option value="' + n + '">' + n + ' (' + fmt(noteHz(n), 0) + ' Hz)</option>').join('');
    $('pKick').value = store.kit.kick;
    $('pKickWrap').style.display = drums().some((d) => d.type === 'kick') ? '' : 'none';

    $('pStyle').innerHTML = Object.keys(STYLES).map((k) => '<option value="' + k + '">' + STYLES[k].label + '</option>').join('') +
      '<option value="custom">Custom</option>';
    $('pStyle').value = store.kit.style || 'custom';
    const tp = tomPlan();
    const sorted = toms.slice().sort((a, b) => a.size - b.size).filter((d) => tp.funds[d.id]);
    let txt = '';
    const sty = STYLES[store.kit.style];
    if (sty) txt += '<b style="color:var(--text)">' + sty.label + ':</b> ' + sty.text + '. These are starting points, not rules. Fine-tune by ear and pick <i>Custom</i>.<br><br>';
    if (sorted.length) {
      txt += '<b style="color:var(--text)">Toms:</b> ' + sorted.map((d) => d.size + '" ' + hzNote(tp.funds[d.id]).name).join(' → ') + '. ';
      if (sorted.length > 1) {
        const st = Math.round(centsOf(tp.funds[sorted[0].id], tp.funds[sorted[1].id]) / 100);
        txt += 'Neighbouring toms are a ' + intervalName(st) + ' apart, so they sound like one family stepping down. ';
      }
      txt += 'Lug targets: ' + RES_TEXT[store.kit.res] + '. ';
    }
    txt += '<b style="color:var(--text)">Snare:</b> bottom head about a fifth above the top and kept at or below 400 Hz. Higher snare notes sound crisper, lower ones fatter. ';
    txt += 'Use <i>Shift all toms</i> to move the whole set up or down without changing the intervals.';
    $('planExplain').innerHTML = txt;
  }

  function kitRows() {
    return drums().map((d) => ({ d, p: planFor(d), f: d.fund ? d.fund.hz : null }))
      .filter((r) => r.p || r.f)
      .sort((a, b) => (b.p ? b.p.fund : b.f) - (a.p ? a.p.fund : a.f));
  }

  function renderKitChart() {
    const svg = $('kitChart'), tip = $('kitTip');
    svg.innerHTML = '';
    tip.style.display = 'none';
    const rows = kitRows();
    const W = 340, L = 86, Rm = 14, T = 16, rowH = 50, B = 30;
    const H = T + rows.length * rowH + B;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    if (!rows.length) { el('text', { x: W / 2, y: 40, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, svg, 'Add drums to see the kit.'); return; }
    const vals = [];
    rows.forEach((r) => { if (r.p) vals.push(r.p.fund); if (r.f) vals.push(r.f); });
    const fmin = Math.min(...vals) / 1.15, fmax = Math.max(...vals) * 1.15;
    const sx = (f) => L + (Math.log(f / fmin) / Math.log(fmax / fmin)) * (W - L - Rm);
    // Note grid: every C and G in range.
    for (let midi = 24; midi < 84; midi++) {
      const f = 440 * Math.pow(2, (midi - 69) / 12);
      if (f < fmin || f > fmax) continue;
      const nm = NOTE_NAMES[midi % 12];
      if (nm !== 'C' && nm !== 'G') continue;
      el('line', { x1: sx(f), x2: sx(f), y1: T - 4, y2: H - B + 4, stroke: nm === 'C' ? '#333' : '#272727', 'stroke-width': 1 }, svg);
      el('text', { x: sx(f), y: H - B + 18, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text-2)' }, svg, nm + (Math.floor(midi / 12) - 1));
    }
    el('text', { x: W - Rm, y: H - 2, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--text-2)' }, svg, 'higher pitch →');

    let prevTom = null;
    rows.forEach((r, i) => {
      const y = T + i * rowH + rowH / 2;
      const fs = fundSummary(r.d);
      el('text', { x: 0, y: y + 4, 'font-size': 12.5, 'font-weight': 600, fill: 'var(--text)' }, svg, r.d.name.length > 13 ? r.d.name.slice(0, 12) + '…' : r.d.name);
      el('line', { x1: L, x2: W - Rm, y1: y, y2: y, stroke: '#2e2e2e', 'stroke-width': 1 }, svg);
      if (r.p) {
        el('circle', { cx: sx(r.p.fund), cy: y, r: 8, fill: 'none', stroke: 'var(--text-2)', 'stroke-width': 2 }, svg);
        el('text', { x: sx(r.p.fund), y: y - 13, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--text-2)' }, svg, hzNote(r.p.fund).name);
      }
      if (r.f) {
        el('circle', { cx: sx(r.f), cy: y, r: 6, fill: COLORS[fs.kind], stroke: 'var(--surface)', 'stroke-width': 2 }, svg);
        if (fs.cents != null) el('text', { x: sx(r.f), y: y + 19, 'text-anchor': 'middle', 'font-size': 10.5, fill: 'var(--text)' }, svg, signedInt(fs.cents) + '¢');
      }
      // Interval to the previous (higher) tom.
      if (isTom(r.d) && prevTom) {
        const planSt = r.p && prevTom.p ? Math.round(centsOf(prevTom.p.fund, r.p.fund) / 100) : null;
        const measSt = r.f && prevTom.f ? centsOf(prevTom.f, r.f) / 100 : null;
        let lbl = '↕ ' + (planSt != null ? intervalName(planSt) : '');
        if (measSt != null) lbl += ' · now ' + fmt(measSt) + ' st' + (planSt != null && Math.abs(measSt - planSt) <= 0.5 ? ' ✓' : '');
        el('text', { x: 0, y: y - rowH / 2 + 4, 'font-size': 10.5, fill: 'var(--text-2)' }, svg, lbl);
      }
      if (isTom(r.d)) prevTom = r;
      const hit = el('rect', { x: 0, y: y - rowH / 2, width: W, height: rowH, fill: 'transparent', style: 'cursor:pointer' }, svg);
      const show = () => {
        const bs = headSummary(r.d, 'batter'), rs = headSummary(r.d, 'reso');
        tip.innerHTML = '<b>' + esc(r.d.name) + '</b><br>' +
          (r.p ? 'Plan: ' + hzNote(r.p.fund).name + ' · ' + fmt(r.p.fund) + ' Hz<br>' : '') +
          'Pitch check: ' + fs.text + '<br>Top: ' + bs.text + '<br>Bottom: ' + rs.text;
        tip.style.display = 'block';
        const box = svg.getBoundingClientRect();
        tip.style.left = Math.max(0, Math.min(box.width - tip.offsetWidth, box.width * 0.35)) + 'px';
        tip.style.top = Math.max(0, ((y + rowH / 2) / H) * box.height + 4) + 'px';
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      hit.addEventListener('click', () => goTo(r.d.id, 'fund'));
    });
  }

  function renderKitTable() {
    const rows = ['<tr><th>Drum</th><th>Plan</th><th>Top lugs</th><th>Bottom lugs</th><th>Now</th></tr>'];
    kitRows().forEach((r) => {
      const bs = headSummary(r.d, 'batter'), rs = headSummary(r.d, 'reso');
      rows.push('<tr><td>' + esc(r.d.name) + '</td><td>' + (r.p ? hzNote(r.p.fund).name + ' ' + fmt(r.p.fund, 0) : '–') + '</td><td>' +
        fmt(bs.t, 0) + (bs.mean != null ? ' (' + fmt(bs.mean, 0) + ')' : '') + '</td><td>' + fmt(rs.t, 0) + (rs.mean != null ? ' (' + fmt(rs.mean, 0) + ')' : '') +
        '</td><td>' + (r.f ? hzNote(r.f).name + ' ' + fmt(r.f, 0) : '–') + '</td></tr>');
    });
    $('kitTable').innerHTML = rows.join('') + '<tr><td colspan="5" class="muted">All values in Hz. Brackets show your current lug averages.</td></tr>';
  }

  function renderKitList() {
    const box = $('kitList');
    box.innerHTML = '';
    const list = drums().slice().sort((a, b) => {
      const pa = planFor(a), pb = planFor(b);
      return (pb ? pb.fund : 0) - (pa ? pa.fund : 0);
    });
    list.forEach((d) => {
      const p = planFor(d);
      const wrap = document.createElement('div');
      wrap.className = 'kitDrum';
      const sums = { batter: headSummary(d, 'batter'), reso: headSummary(d, 'reso'), fund: fundSummary(d) };
      wrap.innerHTML = '<div><div class="name">' + esc(d.name) + '</div><div class="plan">' +
        (p ? 'Note ' + hzNote(p.fund).name + ' (' + fmt(p.fund, 0) + ' Hz) · top lugs ' + fmt(target(d, 'batter'), 0) + ' Hz · bottom lugs ' + fmt(target(d, 'reso'), 0) + ' Hz'
          : 'No plan for this drum type: match lugs to a reference') + '</div>' +
        ((d.headInfo && (d.headInfo.batter || d.headInfo.reso)) ? '<div class="plan">Heads: ' + esc(d.headInfo.batter || '?') + ' / ' + esc(d.headInfo.reso || '?') + '</div>' : '') +
        '</div>';
      const chips = document.createElement('div');
      chips.className = 'chips';
      ['batter', 'reso', 'fund'].forEach((m) => {
        const b = document.createElement('button');
        b.className = 'chipBtn';
        b.innerHTML = '<i class="dot" style="background:' + COLORS[sums[m].kind] + '"></i>' +
          (d.type === 'kick' ? { batter: 'Batter', reso: 'Front', fund: 'Pitch' } : { batter: 'Top', reso: 'Bottom', fund: 'Pitch' })[m] + ': ' + esc(sums[m].text);
        b.addEventListener('click', () => goTo(d.id, m));
        chips.appendChild(b);
      });
      wrap.appendChild(chips);
      box.appendChild(wrap);
    });
  }

  function levelLoop() {
    const lv = Math.min(100, (mic.on ? mic.level : 0) * 220) + '%';
    $('levelBar').style.width = lv;
    $('mtLevelBar').style.width = lv;
    mic.level *= 0.92;
    requestAnimationFrame(levelLoop);
  }

  // =====================================================================
  // Settings dialog
  // =====================================================================
  const SIZES = [6, 8, 10, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26];
  $('fSize').innerHTML = SIZES.map((s) => '<option value="' + s + '">' + s + '"</option>').join('');
  function openSettings() {
    const d = drum(), hk = d.mode === 'fund' ? 'batter' : d.mode, h = d.heads[hk];
    $('fHeadTop').value = (d.headInfo && d.headInfo.batter) || ''; $('fHeadBottom').value = (d.headInfo && d.headInfo.reso) || '';
    $('fName').value = d.name; $('fType').value = d.type; $('fSize').value = String(d.size);
    $('fLugs').value = d.lugs; $('fOrder').value = d.order;
    $('fTargetLbl').textContent = 'Target for the ' + (hk === 'batter' ? 'top' : 'bottom') + ' head';
    $('fTargetMode').value = h.targetMode; $('fManual').value = h.manualHz;
    $('fTol').value = String(d.tolerance);
    $('fSens').value = store.sens; $('fAuto').checked = store.auto; $('fVoice').checked = store.voice;
    $('deleteBtn').disabled = !!demo || store.drums.length < 2;
    $('settings').showModal();
  }
  $('settings').addEventListener('close', () => {
    if ($('settings').returnValue !== 'save') return;
    const d = drum(), hk = d.mode === 'fund' ? 'batter' : d.mode, h = d.heads[hk];
    const lugs = +$('fLugs').value;
    if (lugs !== d.lugs) { d.heads = { batter: newHead(), reso: newHead() }; }
    d.name = $('fName').value.trim() || d.name;
    d.headInfo = { batter: $('fHeadTop').value.trim(), reso: $('fHeadBottom').value.trim() };
    d.type = $('fType').value; d.size = +$('fSize').value; d.lugs = lugs; d.order = $('fOrder').value;
    const hh = d.heads[hk];
    hh.targetMode = $('fTargetMode').value; hh.manualHz = +$('fManual').value || h.manualHz;
    d.tolerance = +$('fTol').value;
    store.sens = +$('fSens').value; store.auto = $('fAuto').checked; store.voice = $('fVoice').checked;
    lastTap = null;
    persist(); render();
  });
  $('resetBtn').addEventListener('click', () => {
    const d = drum();
    if (!confirm('Clear the readings for this ' + (d.mode === 'fund' ? 'drum\'s pitch checks' : 'head') + '?')) return;
    if (d.mode === 'fund') { d.fund = null; d.fundChecks = []; } else d.heads[d.mode] = Object.assign(newHead(), { targetMode: d.heads[d.mode].targetMode, manualHz: d.heads[d.mode].manualHz });
    lastTap = null; persist(); $('settings').close(); render();
  });
  $('deleteBtn').addEventListener('click', () => {
    const d = drum();
    if (!confirm('Delete "' + d.name + '"?')) return;
    store.drums = store.drums.filter((x) => x.id !== d.id);
    store.current = store.drums[0].id;
    save(); $('settings').close(); render();
  });

  // =====================================================================
  // Wiring
  // =====================================================================
  document.querySelectorAll('#viewSeg button').forEach((b) => b.addEventListener('click', () => { store.view = b.dataset.view; save(); render(); }));
  document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
    clearTimeout(autoTimer);
    drum().mode = b.dataset.mode; lastTap = null; persist(); render();
  }));
  $('micBtn').addEventListener('click', () => { if (!demo) (mic.on ? stopMic() : startMic()); });
  $('prevBtn').addEventListener('click', () => move(-1));
  $('nextBtn').addEventListener('click', () => move(1));
  $('refBtn').addEventListener('click', () => {
    const d = drum(), h = head(d), cur = currentLug(d);
    if (!h.readings[cur]) return;
    h.targetHz = h.readings[cur].hz; h.refLug = cur; h.targetMode = 'first';
    lastTap = null; persist(); render();
    setStatus('Lug ' + (cur + 1) + ' is now the reference for this head. Switch back to the kit plan in ⚙︎.');
  });
  $('settingsBtn').addEventListener('click', openSettings);
  $('addDrum').addEventListener('click', () => {
    if (demo) return;
    const d = newDrum('tom', 13, 6, 'Drum ' + (store.drums.length + 1));
    store.drums.push(d); store.current = d.id; store.view = 'tune'; save(); render(); openSettings();
  });
  $('testBtn').addEventListener('click', openTest);
  $('mtRestart').addEventListener('click', () => { testing = { vals: [], unclear: 0 }; renderTest(); });
  $('mtDemoTap').addEventListener('click', () => demoTap());
  $('micTest').addEventListener('close', () => { testing = null; render(); });
  const planChange = () => {
    store.kit = { style: 'custom', toms: $('pInterval').value, transpose: +$('pTranspose').value, res: $('pRes').value, snare: $('pSnare').value, kick: $('pKick').value };
    save(); render();
  };
  ['pInterval', 'pTranspose', 'pRes', 'pSnare', 'pKick'].forEach((id) => $(id).addEventListener('change', planChange));
  $('pStyle').addEventListener('change', () => {
    const v = $('pStyle').value;
    if (STYLES[v]) store.kit = styleKit(v, store.kit.toms);
    else store.kit.style = 'custom';
    save(); render();
  });
  $('demoBtn').addEventListener('click', () => (demo ? stopDemo() : startDemo()));
  $('demoTap').addEventListener('click', demoTap);
  $('demoTighten').addEventListener('click', () => demoTurn(1));
  $('demoLoosen').addEventListener('click', () => demoTurn(-1));

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus('This browser can\'t use the microphone here (it needs HTTPS). Demo mode still works.');
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
  levelLoop();
})();
