/* Drum Tuner — app logic. Depends on dsp.js (window.DrumDSP). */
(function () {
  'use strict';
  const D = window.DrumDSP;
  const $ = (id) => document.getElementById(id);
  const SVGNS = 'http://www.w3.org/2000/svg';

  // ---------- Config ----------
  const RANGES = {
    snare: [150, 1000],
    rack: [70, 600],
    floor: [45, 400],
    kick: [30, 250],
    other: [40, 1000],
  };
  const TYPE_NAMES = { snare: 'Snare', rack: 'Rack tom', floor: 'Floor tom', kick: 'Kick', other: 'Drum' };
  const STORE_KEY = 'drumTuner.v1';
  const SKIP_SEC = 0.012;    // skip the stick attack
  const WINDOW_SEC = 0.2;    // analyse this much ring
  const COOLDOWN_SEC = 0.35; // ignore re-triggers right after a tap
  const MIN_CLARITY = 0.55;

  // ---------- State ----------
  function newDrum(type, lugs) {
    type = type || 'snare';
    return {
      id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: TYPE_NAMES[type] + (type === 'snare' ? ' 14"' : ''),
      type, lugs: lugs || (type === 'snare' ? 10 : type === 'kick' ? 10 : 6),
      head: 'batter', order: 'star', targetMode: 'first', manualHz: 200,
      tolerance: 1, refLug: null, targetHz: null,
      readings: [], taps: [], step: 0, passes: 0,
    };
  }

  let store = load();
  let demo = null; // { drum, truth: [] } when demo mode is on
  let lastTap = null; // { lug, hz, diff, analysis, unclear }
  let autoTimer = null;

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.drums && s.drums.length) return Object.assign({ sens: 6, auto: true, voice: false }, s);
    } catch (e) { /* storage unavailable */ }
    const d = newDrum('snare', 10);
    return { drums: [d], current: d.id, sens: 6, auto: true, voice: false };
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ }
  }
  function drum() {
    if (demo) return demo.drum;
    return store.drums.find((d) => d.id === store.current) || store.drums[0];
  }
  function order(d) { return D.lugOrder(d.lugs, d.order); }
  function currentLug(d) { return order(d)[d.step % d.lugs]; }
  function measured(d) { return d.readings.filter(Boolean).map((r) => r.hz); }
  function target(d) {
    if (d.targetMode === 'manual') return +d.manualHz || null;
    if (d.targetMode === 'average') {
      const m = measured(d);
      return m.length ? m.reduce((a, b) => a + b, 0) / m.length : null;
    }
    return d.targetHz;
  }
  function spread(d) {
    const m = measured(d);
    return m.length >= 2 ? Math.max(...m) - Math.min(...m) : null;
  }
  function lugStatus(d, i) {
    const r = d.readings[i];
    const t = target(d);
    if (!r) return { kind: 'idle' };
    if (t == null) return { kind: 'good', diff: 0 };
    const diff = r.hz - t;
    const a = Math.abs(diff);
    if (a <= d.tolerance) return { kind: 'good', diff };
    if (a <= 3 * d.tolerance + 1) return { kind: 'warn', diff };
    return { kind: 'crit', diff };
  }
  const COLORS = { idle: 'var(--idle)', good: 'var(--good)', warn: 'var(--warn)', crit: 'var(--crit)' };
  const fmt = (x, n = 1) => (x == null || isNaN(x) ? '–' : x.toFixed(n));
  const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(1);

  // ---------- Handling a tap ----------
  function handleSamples(samples, sampleRate) {
    const d = drum();
    const lug = currentLug(d);
    const [minHz, maxHz] = RANGES[d.type] || RANGES.other;
    const t = target(d);
    const others = measured(d);
    const ref = t || (d.readings[lug] && d.readings[lug].hz) || (others.length ? others[0] : null);
    const a = D.analyzeTap(samples, sampleRate, { minHz, maxHz, refHz: ref });
    if (!a) return;
    drawSpectrum(a);

    const offTarget = ref && Math.abs(a.hz - ref) / ref > 0.3;
    if (a.clarity < MIN_CLARITY || offTarget) {
      lastTap = { lug, hz: a.hz, unclear: true, reason: offTarget ? 'far' : 'clarity' };
      render();
      say('again');
      return;
    }

    d.readings[lug] = { hz: a.hz, t: Date.now() };
    if (d.targetMode === 'first' && d.targetHz == null) {
      d.targetHz = a.hz;
      d.refLug = lug;
    }
    const tt = target(d);
    const diff = tt == null ? 0 : a.hz - tt;
    const sp = spread(d);
    const complete = d.readings.filter(Boolean).length === d.lugs;
    d.taps.push({ t: Date.now(), lug, hz: +a.hz.toFixed(2), spread: complete && sp != null ? +sp.toFixed(2) : null });
    if (d.taps.length > 300) d.taps.splice(0, d.taps.length - 300);
    lastTap = { lug, hz: a.hz, diff, unclear: false };
    persist();

    const good = Math.abs(diff) <= d.tolerance;
    say(good ? 'good' : diff < 0 ? 'tighter' : 'looser');
    render();

    clearTimeout(autoTimer);
    if (good && store.auto) autoTimer = setTimeout(() => move(1), 1100);
  }

  function move(delta) {
    clearTimeout(autoTimer);
    const d = drum();
    const next = d.step + delta;
    if (delta > 0 && next % d.lugs === 0) d.passes++;
    d.step = ((next % d.lugs) + d.lugs) % d.lugs;
    lastTap = null;
    persist();
    render();
    say('lug');
  }
  function jumpTo(lugIndex) {
    clearTimeout(autoTimer);
    const d = drum();
    d.step = order(d).indexOf(lugIndex);
    lastTap = null;
    persist();
    render();
  }
  function persist() { if (!demo) save(); }

  // ---------- Voice ----------
  let speakingUntil = 0;
  function say(kind) {
    if (!store.voice || !('speechSynthesis' in window)) return;
    const d = drum();
    const phrases = {
      good: 'good',
      tighter: 'tighter',
      looser: 'looser',
      again: 'again',
      lug: 'lug ' + (currentLug(d) + 1),
    };
    const u = new SpeechSynthesisUtterance(phrases[kind]);
    u.rate = 1.15;
    speakingUntil = Infinity; // mute detection while speaking (the mic would hear it)
    u.onend = u.onerror = () => { speakingUntil = performance.now() + 300; };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  // ---------- Microphone + onset detection ----------
  const mic = { ctx: null, stream: null, node: null, on: false, level: 0, wake: null };
  const det = { noise: 0.002, cap: null, capLen: 0, need: 0, skip: 0, cooldown: 0, pos: 0 };
  function threshold() { return 0.3 * Math.pow(0.62, store.sens - 1); }

  async function startMic() {
    try {
      mic.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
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
    det.need = det.skip + Math.round(WINDOW_SEC * sr);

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
    setStatus('Listening… tap near the highlighted lug.');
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
  async function requestWake() {
    try { if ('wakeLock' in navigator) mic.wake = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && mic.on) requestWake();
  });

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
      const rms = Math.sqrt(sq / blk);
      const armed = det.pos + s >= det.cooldown && performance.now() >= speakingUntil;
      if (armed && bp > threshold() && bp > det.noise * 8) {
        det.cap = new Float32Array(det.need);
        const rest = chunk.subarray(s);
        const take = Math.min(rest.length, det.need);
        det.cap.set(rest.subarray(0, take), 0);
        det.capLen = take;
        det.pos += chunk.length;
        return;
      }
      if (bp < threshold()) det.noise = det.noise * 0.97 + rms * 0.03;
    }
    det.pos += chunk.length;
  }

  // ---------- Demo mode ----------
  function startDemo() {
    const d = newDrum('rack', 6);
    d.name = 'Demo tom 12"';
    const truth = [];
    for (let i = 0; i < d.lugs; i++) truth.push(182 + (Math.random() * 14 - 7));
    demo = { drum: d, truth, seed: 1 };
    document.body.classList.add('demo');
    $('demoBtn').textContent = 'Exit demo mode';
    lastTap = null;
    render();
  }
  function stopDemo() {
    demo = null;
    document.body.classList.remove('demo');
    $('demoBtn').textContent = 'Try demo mode';
    lastTap = null;
    render();
  }
  function demoTap() {
    const d = drum();
    const lug = currentLug(d);
    const hz = demo.truth[lug] + (Math.random() - 0.5) * 0.2;
    const sr = 48000;
    const sig = D.synthTap(hz, sr, SKIP_SEC + WINDOW_SEC, ++demo.seed);
    handleSamples(sig.subarray(Math.round(SKIP_SEC * sr)), sr);
  }
  function demoTurn(dir) {
    const d = drum();
    const lug = currentLug(d);
    const step = 2.2 + Math.random() * 0.8; // Hz per quarter turn, roughly
    demo.truth[lug] += dir * step;
    // Neighbouring lugs move a little with it, like on a real head.
    demo.truth[(lug + 1) % d.lugs] += dir * step * 0.15;
    demo.truth[(lug - 1 + d.lugs) % d.lugs] += dir * step * 0.15;
    setStatus(dir > 0 ? 'Tightened lug ' + (lug + 1) + ' a quarter turn. Tap to check.' : 'Loosened lug ' + (lug + 1) + ' a quarter turn. Tap to check.');
  }

  // ---------- Rendering ----------
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function setStatus(t) { $('status').textContent = t; }

  function render() {
    const d = drum();
    renderSelect();
    renderDrum(d);
    renderInstruction(d);
    renderStats(d);
    renderChart(d);
    renderTable(d);
    $('micLabel').textContent = mic.on ? '■ Stop listening' : '🎙 Start listening';
    $('micBtn').classList.toggle('primary', !mic.on);
  }

  function renderSelect() {
    const sel = $('drumSelect');
    sel.innerHTML = '';
    const list = demo ? [demo.drum] : store.drums;
    list.forEach((d) => {
      const o = document.createElement('option');
      o.value = d.id;
      o.textContent = d.name + ' · ' + (d.head === 'reso' ? 'reso' : 'batter');
      sel.appendChild(o);
    });
    sel.value = drum().id;
    sel.disabled = !!demo;
    $('addDrum').disabled = !!demo;
  }

  function renderDrum(d) {
    const svg = $('drum');
    svg.innerHTML = '';
    const C = 160, R = 118, LR = 142;
    // Shell + head
    el('circle', { cx: C, cy: C, r: LR + 4, fill: '#262626', stroke: '#3a3a3a', 'stroke-width': 2 }, svg);
    el('circle', { cx: C, cy: C, r: R, fill: '#2f2d29', stroke: '#4d4a44', 'stroke-width': 2 }, svg);
    el('circle', { cx: C, cy: C, r: R - 10, fill: 'none', stroke: '#3b3934', 'stroke-width': 1 }, svg);

    const cur = currentLug(d);
    const pos = (i, rad) => {
      const ang = (-90 + (i * 360) / d.lugs) * (Math.PI / 180);
      return [C + rad * Math.cos(ang), C + rad * Math.sin(ang)];
    };
    // Tap spot marker for current lug
    const [tx, ty] = pos(cur, R - 20);
    el('circle', { cx: tx, cy: ty, r: 7, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-dasharray': '3 3' }, svg);

    for (let i = 0; i < d.lugs; i++) {
      const st = lugStatus(d, i);
      const [x, y] = pos(i, LR);
      const g = el('g', { class: 'lug', 'data-lug': i }, svg);
      if (i === cur) {
        el('circle', { cx: x, cy: y, r: 19, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3, class: 'pulse' }, g);
        el('circle', { cx: x, cy: y, r: 21, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3 }, g);
      }
      el('circle', { cx: x, cy: y, r: 16, fill: COLORS[st.kind], stroke: '#191919', 'stroke-width': 2 }, g);
      const num = el('text', { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700, fill: st.kind === 'idle' ? '#efefef' : '#111' }, g);
      num.textContent = (d.refLug === i && d.targetMode === 'first' ? '★' : '') + (i + 1);
      if (st.diff != null && st.kind !== 'idle' && !(d.refLug === i && d.targetMode === 'first')) {
        const [lx, ly] = pos(i, LR + 32);
        const lbl = el('text', { x: lx, y: ly + 4, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text)', 'font-variant-numeric': 'tabular-nums' }, g);
        lbl.textContent = st.kind === 'good' ? '✓' : signed(st.diff);
      }
      // Bigger invisible hit target
      el('circle', { cx: x, cy: y, r: 26, fill: 'transparent' }, g);
      g.addEventListener('click', () => jumpTo(i));
    }

    // Centre readout
    const t = target(d);
    const r = d.readings[cur];
    const big = el('text', { x: C, y: C - 4, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 750, fill: 'var(--text)', 'font-variant-numeric': 'tabular-nums' }, svg);
    big.textContent = r ? fmt(r.hz) + ' Hz' : '— Hz';
    const sub = el('text', { x: C, y: C + 20, 'text-anchor': 'middle', 'font-size': 13, fill: 'var(--text-2)' }, svg);
    sub.textContent = 'Lug ' + (cur + 1) + (t != null ? ' · target ' + fmt(t) : ' · no target yet');
    const sub2 = el('text', { x: C, y: C + 38, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, svg);
    sub2.textContent = 'step ' + (d.step + 1) + ' of ' + d.lugs + ' · pass ' + (d.passes + 1);
  }

  function renderInstruction(d) {
    const icon = $('verdictIcon'), text = $('verdictText'), sub = $('verdictSub'), tip = $('tip');
    const cur = currentLug(d);
    const t = target(d);
    tip.textContent = '';
    let diff = null;

    if (lastTap && lastTap.lug === cur && lastTap.unclear) {
      icon.style.background = 'var(--idle)'; icon.textContent = '?';
      text.textContent = 'Tap again';
      sub.textContent = lastTap.reason === 'far'
        ? 'Heard ' + fmt(lastTap.hz) + ' Hz, too far from the target to be this lug. Probably an overtone or noise.'
        : 'That one wasn\'t clean. Mute the other head and tap a bit softer.';
    } else if (lastTap && lastTap.lug === cur) {
      diff = lastTap.diff;
      const a = Math.abs(diff);
      if (t == null || a <= d.tolerance) {
        icon.style.background = 'var(--good)'; icon.textContent = '✓';
        text.textContent = d.refLug === cur && d.targetMode === 'first' ? 'Reference set' : 'In tune';
        sub.textContent = fmt(lastTap.hz) + ' Hz' + (t != null && !(d.refLug === cur && d.targetMode === 'first') ? ' (' + signed(diff) + ' Hz)' : '') +
          (store.auto ? ' · moving to the next lug…' : ' · go to the next lug');
      } else {
        const tighter = diff < 0;
        icon.style.background = a <= 3 * d.tolerance + 1 ? 'var(--warn)' : 'var(--crit)';
        icon.textContent = tighter ? '↑' : '↓';
        text.textContent = tighter ? 'Tighten' : 'Loosen';
        const size = a < 2 ? 'a tiny nudge' : a < 5 ? 'about a quarter turn' : a < 10 ? 'about half a turn' : 'a bigger turn';
        sub.textContent = fmt(lastTap.hz) + ' Hz is ' + fmt(a) + ' Hz ' + (tighter ? 'below' : 'above') + ' target. Try ' + size + ', then tap again.';
        if (!tighter) tip.textContent = 'Tip: loosen slightly past the target, then tighten back up to it. Tension settles better that way.';
      }
    } else {
      icon.style.background = 'var(--idle)'; icon.textContent = cur + 1;
      text.textContent = 'Tap lug ' + (cur + 1);
      const r = d.readings[cur];
      sub.textContent = !mic.on && !demo ? 'Start listening, then tap about 2–3 cm in from lug ' + (cur + 1) + '.'
        : r ? 'Last reading ' + fmt(r.hz) + ' Hz. Tap to re-check.'
        : t == null ? 'The first lug you tap becomes the reference pitch.' : 'Tap about 2–3 cm in from the lug.';
    }
    if (!tip.textContent && t == null && d.targetMode === 'first') tip.textContent = 'Get the first lug to a pitch you like by ear, then match the rest to it.';
    tip.style.display = tip.textContent ? '' : 'none';
    renderMeter(d, diff);
    $('refBtn').disabled = !d.readings[cur] || d.targetMode !== 'first';
  }

  function renderMeter(d, diff) {
    const svg = $('meter');
    svg.innerHTML = '';
    const W = 340, X0 = 20, X1 = 320, Y = 26, span = Math.max(10, d.tolerance * 6);
    const x = (v) => X0 + ((Math.max(-span, Math.min(span, v)) + span) / (2 * span)) * (X1 - X0);
    el('rect', { x: X0, y: Y - 4, width: X1 - X0, height: 8, rx: 4, fill: '#2c2c2c' }, svg);
    el('rect', { x: x(-d.tolerance), y: Y - 4, width: x(d.tolerance) - x(-d.tolerance), height: 8, fill: 'var(--good)', opacity: 0.55 }, svg);
    [-span, -span / 2, 0, span / 2, span].forEach((v) => {
      el('line', { x1: x(v), x2: x(v), y1: Y + 7, y2: Y + 11, stroke: '#666', 'stroke-width': 1 }, svg);
    });
    const l1 = el('text', { x: X0, y: Y + 26, 'font-size': 11, fill: 'var(--text-2)' }, svg); l1.textContent = '◀ too low: tighten';
    const l2 = el('text', { x: X1, y: Y + 26, 'font-size': 11, fill: 'var(--text-2)', 'text-anchor': 'end' }, svg); l2.textContent = 'too high: loosen ▶';
    const l3 = el('text', { x: W / 2, y: Y + 26, 'font-size': 11, fill: 'var(--text-2)', 'text-anchor': 'middle' }, svg); l3.textContent = 'target';
    if (diff != null) {
      const nx = x(diff);
      el('line', { x1: nx, x2: nx, y1: Y - 14, y2: Y + 8, stroke: 'var(--text)', 'stroke-width': 3, 'stroke-linecap': 'round' }, svg);
      const v = el('text', { x: Math.max(X0 + 16, Math.min(X1 - 16, nx)), y: Y - 17, 'font-size': 11, fill: 'var(--text)', 'text-anchor': 'middle', 'font-variant-numeric': 'tabular-nums' }, svg);
      v.textContent = signed(diff) + ' Hz';
    }
  }

  function renderStats(d) {
    const sp = spread(d);
    const n = d.readings.filter(Boolean).length;
    let good = 0;
    for (let i = 0; i < d.lugs; i++) if (lugStatus(d, i).kind === 'good') good++;
    $('stSpread').textContent = sp == null ? '–' : fmt(sp);
    $('stInTune').textContent = n ? good + '/' + d.lugs : '–';
    $('stTarget').textContent = fmt(target(d));
  }

  function renderChart(d) {
    const svg = $('chart');
    const tip = $('tooltip');
    svg.innerHTML = '';
    tip.style.display = 'none';
    const pts = d.taps.map((t, i) => ({ i: i + 1, ...t })).filter((t) => t.spread != null).slice(-60);
    const W = 340, H = 150, L = 34, Rm = 10, T = 10, B = 26;
    if (pts.length < 1) {
      const msg = el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, svg);
      msg.textContent = 'The chart starts once every lug has a reading.';
      return;
    }
    const goal = 2 * d.tolerance;
    const maxY = Math.max(goal * 2, ...pts.map((p) => p.spread)) * 1.1;
    const x0 = pts[0].i, x1 = Math.max(pts[pts.length - 1].i, x0 + 1);
    const sx = (i) => L + ((i - x0) / (x1 - x0)) * (W - L - Rm);
    const sy = (v) => T + (1 - v / maxY) * (H - T - B);
    // Grid + y ticks
    const ticks = niceTicks(maxY);
    ticks.forEach((v) => {
      el('line', { x1: L, x2: W - Rm, y1: sy(v), y2: sy(v), stroke: '#2a2a2a', 'stroke-width': 1 }, svg);
      const t = el('text', { x: L - 6, y: sy(v) + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--text-2)' }, svg);
      t.textContent = v;
    });
    // Goal zone
    el('rect', { x: L, y: sy(goal), width: W - L - Rm, height: sy(0) - sy(goal), fill: 'var(--good)', opacity: 0.12 }, svg);
    const gl = el('text', { x: L + 4, y: sy(goal) - 4, 'text-anchor': 'start', 'font-size': 10, fill: 'var(--text-2)' }, svg);
    gl.textContent = 'goal ≤ ' + fmt(goal) + ' Hz';
    // Pass boundaries? x-axis label
    const xl = el('text', { x: (L + W - Rm) / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text-2)' }, svg);
    xl.textContent = 'tap number →';
    // Line
    const dAttr = pts.map((p, k) => (k ? 'L' : 'M') + sx(p.i).toFixed(1) + ' ' + sy(p.spread).toFixed(1)).join(' ');
    if (pts.length > 1) el('path', { d: dAttr, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    const last = pts[pts.length - 1];
    el('circle', { cx: sx(last.i), cy: sy(last.spread), r: 4.5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2 }, svg);
    const ll = el('text', { x: Math.min(sx(last.i), W - Rm - 2), y: sy(last.spread) - 9, 'text-anchor': 'end', 'font-size': 11, fill: 'var(--text)' }, svg);
    ll.textContent = fmt(last.spread) + ' Hz';

    // Hover / touch crosshair
    const cross = el('line', { y1: T, y2: H - B, stroke: '#777', 'stroke-width': 1, visibility: 'hidden' }, svg);
    const dot = el('circle', { r: 5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, svg);
    const hit = el('rect', { x: L, y: 0, width: W - L - Rm, height: H, fill: 'transparent' }, svg);
    const show = (ev) => {
      const box = svg.getBoundingClientRect();
      const cx = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - box.left) * (W / box.width);
      let best = pts[0];
      pts.forEach((p) => { if (Math.abs(sx(p.i) - cx) < Math.abs(sx(best.i) - cx)) best = p; });
      cross.setAttribute('x1', sx(best.i)); cross.setAttribute('x2', sx(best.i)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', sx(best.i)); dot.setAttribute('cy', sy(best.spread)); dot.setAttribute('visibility', 'visible');
      tip.innerHTML = '<b>Tap ' + best.i + '</b> · lug ' + (best.lug + 1) + ' · ' + fmt(best.hz) + ' Hz<br>Spread ' + fmt(best.spread) + ' Hz';
      tip.style.display = 'block';
      const px = (sx(best.i) / W) * box.width;
      tip.style.left = Math.max(0, Math.min(box.width - tip.offsetWidth, px - tip.offsetWidth / 2)) + 'px';
      tip.style.top = Math.max(0, (sy(best.spread) / H) * box.height - tip.offsetHeight - 10) + 'px';
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; };
    hit.addEventListener('mousemove', show);
    hit.addEventListener('touchstart', show, { passive: true });
    hit.addEventListener('touchmove', show, { passive: true });
    hit.addEventListener('mouseleave', hide);
    hit.addEventListener('touchend', () => setTimeout(hide, 1500));
  }
  function niceTicks(max) {
    const raw = max / 4;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = 0; v <= max + 1e-9; v += step) out.push(+v.toFixed(2));
    return out;
  }

  function renderTable(d) {
    const tb = $('lugTable');
    const rows = ['<tr><th>Lug</th><th>Hz</th><th>vs target</th><th>Status</th></tr>'];
    for (let i = 0; i < d.lugs; i++) {
      const r = d.readings[i], st = lugStatus(d, i);
      const label = { idle: 'not measured', good: '✓ in tune', warn: (st.diff < 0 ? '↑ tighten' : '↓ loosen'), crit: (st.diff < 0 ? '↑↑ tighten' : '↓↓ loosen') }[st.kind];
      rows.push('<tr><td>' + (i + 1) + (d.refLug === i && d.targetMode === 'first' ? ' ★' : '') + '</td><td>' + (r ? fmt(r.hz) : '–') + '</td><td>' + (r && st.diff != null ? signed(st.diff) : '–') + '</td><td>' + label + '</td></tr>');
    }
    tb.innerHTML = rows.join('');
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

  function levelLoop() {
    $('levelBar').style.width = Math.min(100, (mic.on ? mic.level : 0) * 220) + '%';
    mic.level *= 0.92;
    requestAnimationFrame(levelLoop);
  }

  // ---------- Settings ----------
  function openSettings() {
    const d = drum();
    $('fName').value = d.name; $('fType').value = d.type; $('fLugs').value = d.lugs;
    $('fHead').value = d.head; $('fOrder').value = d.order; $('fTargetMode').value = d.targetMode;
    $('fManual').value = d.manualHz; $('fTol').value = String(d.tolerance);
    $('fSens').value = store.sens; $('fAuto').checked = store.auto; $('fVoice').checked = store.voice;
    $('deleteBtn').disabled = !!demo || store.drums.length < 2;
    $('settings').showModal();
  }
  $('settings').addEventListener('close', () => {
    if ($('settings').returnValue !== 'save') return;
    const d = drum();
    const lugs = +$('fLugs').value;
    if (lugs !== d.lugs) { d.readings = []; d.taps = []; d.step = 0; d.passes = 0; d.refLug = null; d.targetHz = null; }
    d.name = $('fName').value.trim() || d.name;
    d.type = $('fType').value; d.lugs = lugs; d.head = $('fHead').value; d.order = $('fOrder').value;
    d.targetMode = $('fTargetMode').value; d.manualHz = +$('fManual').value || d.manualHz;
    d.tolerance = +$('fTol').value;
    if (d.targetMode === 'first' && d.targetHz == null && d.refLug != null && d.readings[d.refLug]) d.targetHz = d.readings[d.refLug].hz;
    store.sens = +$('fSens').value; store.auto = $('fAuto').checked; store.voice = $('fVoice').checked;
    lastTap = null;
    save(); persist(); render();
  });
  $('resetBtn').addEventListener('click', () => {
    if (!confirm('Clear all readings and progress for this drum?')) return;
    const d = drum();
    d.readings = []; d.taps = []; d.step = 0; d.passes = 0; d.refLug = null; d.targetHz = null;
    lastTap = null; persist(); $('settings').close(); render();
  });
  $('deleteBtn').addEventListener('click', () => {
    const d = drum();
    if (!confirm('Delete "' + d.name + '"?')) return;
    store.drums = store.drums.filter((x) => x.id !== d.id);
    store.current = store.drums[0].id;
    save(); $('settings').close(); render();
  });

  // ---------- Wire up ----------
  $('micBtn').addEventListener('click', () => {
    if (demo) { setStatus('Exit demo mode to use the microphone.'); return; }
    mic.on ? stopMic() : startMic();
  });
  $('prevBtn').addEventListener('click', () => move(-1));
  $('nextBtn').addEventListener('click', () => move(1));
  $('refBtn').addEventListener('click', () => {
    const d = drum(), cur = currentLug(d);
    if (!d.readings[cur]) return;
    d.targetHz = d.readings[cur].hz; d.refLug = cur; d.targetMode = 'first';
    lastTap = null; persist(); render();
  });
  $('settingsBtn').addEventListener('click', openSettings);
  $('addDrum').addEventListener('click', () => {
    const d = newDrum('rack', 6);
    d.name = 'Drum ' + (store.drums.length + 1);
    store.drums.push(d); store.current = d.id; save(); render(); openSettings();
  });
  $('drumSelect').addEventListener('change', (e) => { store.current = e.target.value; lastTap = null; save(); render(); });
  $('demoBtn').addEventListener('click', () => {
    if (demo) return stopDemo();
    if (mic.on) stopMic();
    startDemo();
  });
  $('demoTap').addEventListener('click', demoTap);
  $('demoTighten').addEventListener('click', () => demoTurn(1));
  $('demoLoosen').addEventListener('click', () => demoTurn(-1));

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus('This browser can\'t use the microphone here (needs HTTPS). Demo mode still works.');
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  render();
  levelLoop();
})();
