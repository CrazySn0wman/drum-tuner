/*
 * Drum Tuner — signal processing.
 * Finds the dominant pitch of a single drum tap (a lug tap or a centre hit).
 * Pure functions, no browser APIs, so it can be tested in Node.
 */
(function (root) {
  'use strict';

  function nextPow2(n) {
    let p = 1;
    while (p < n) p <<= 1;
    return p;
  }

  // In-place iterative radix-2 FFT. re/im are Float64Arrays of equal power-of-2 length.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const ang = -2 * Math.PI / len;
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
        for (let i = k; i < n; i += len) {
          const b = i + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[i] - tr; im[b] = im[i] - ti;
          re[i] += tr; im[i] += ti;
        }
      }
    }
  }

  /**
   * Analyse one tap.
   * @param {Float32Array|number[]} samples  audio starting just after the attack
   * @param {number} sampleRate
   * @param {{minHz?:number,maxHz?:number,refHz?:number|null,refWindow?:number}} opts
   *   refHz: expected pitch (e.g. the target). If a reasonably strong peak lies within
   *   ±refWindow of it, that peak wins over a louder overtone further away.
   * @returns {{hz:number, clarity:number, peaks:{hz:number,mag:number}[], spectrum:{hz:number[],db:number[]}}|null}
   */
  function analyzeTap(samples, sampleRate, opts) {
    opts = opts || {};
    const minHz = opts.minHz || 40;
    const maxHz = opts.maxHz || 1000;
    const refHz = opts.refHz || null;
    const refWindow = opts.refWindow || 0.2;
    const len = samples.length;
    if (len < 256) return null;

    // Remove DC, apply Hann window, zero-pad (≈4x) for finer bin spacing.
    let mean = 0;
    for (let i = 0; i < len; i++) mean += samples[i];
    mean /= len;
    const N = Math.min(nextPow2(len * 4), 1 << 16);
    const re = new Float64Array(N), im = new Float64Array(N);
    const use = Math.min(len, N);
    for (let i = 0; i < use; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (use - 1));
      re[i] = (samples[i] - mean) * w;
    }
    fft(re, im);

    const binHz = sampleRate / N;
    const lo = Math.max(2, Math.floor(minHz / binHz));
    const hi = Math.min(N / 2 - 2, Math.ceil(maxHz / binHz));
    const mag = new Float64Array(hi + 2);
    for (let k = lo - 1; k <= hi + 1; k++) mag[k] = Math.hypot(re[k], im[k]);

    // Local maxima within range.
    const peaks = [];
    let maxMag = 0;
    for (let k = lo; k <= hi; k++) {
      if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
        peaks.push({ k, mag: mag[k] });
        if (mag[k] > maxMag) maxMag = mag[k];
      }
    }
    if (!peaks.length || maxMag <= 0) return null;
    peaks.sort((a, b) => b.mag - a.mag);

    // Choose: strongest peak, unless a reasonably strong one sits near the expected pitch.
    let chosen = peaks[0];
    if (refHz) {
      const near = peaks.filter(
        (p) => p.mag >= 0.3 * maxMag && Math.abs(p.k * binHz - refHz) / refHz <= refWindow
      );
      if (near.length) chosen = near[0]; // already sorted by magnitude
    }

    // Parabolic interpolation on log magnitude for sub-bin precision.
    const k = chosen.k;
    const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(mag[k] + 1e-12), c = Math.log(mag[k + 1] + 1e-12);
    const denom = a - 2 * b + c;
    const delta = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
    const hz = (k + delta) * binHz;

    // Clarity: chosen peak vs the strongest *other* peak that isn't on the same lobe.
    const lobe = Math.max(3, Math.round((4 * sampleRate) / use / binHz));
    const rival = peaks.find((p) => p !== chosen && Math.abs(p.k - k) > lobe);
    const clarity = rival ? chosen.mag / (chosen.mag + rival.mag) : 1; // 0.5 = tie, 1 = clean

    // Downsampled dB spectrum for display (~300 points).
    const step = Math.max(1, Math.floor((hi - lo) / 300));
    const sHz = [], sDb = [];
    for (let i = lo; i <= hi; i += step) {
      let m = 0;
      for (let j = i; j < Math.min(i + step, hi + 1); j++) if (mag[j] > m) m = mag[j];
      sHz.push(i * binHz);
      sDb.push(20 * Math.log10(m / maxMag + 1e-9));
    }

    return {
      hz,
      clarity,
      peaks: peaks.slice(0, 5).map((p) => ({ hz: p.k * binHz, mag: p.mag / maxMag })),
      spectrum: { hz: sHz, db: sDb },
    };
  }

  // Lug visiting order. 'star' crosses the drum (opposite pairs on even counts).
  function lugOrder(n, mode) {
    const idx = [...Array(n).keys()];
    if (mode !== 'star' || n < 4) return idx;
    if (n % 2 === 1) return idx.map((i) => (i * 2) % n);
    const half = n / 2, s = [];
    for (let i = 0; i < half; i += 2) s.push(i);
    for (let i = 1; i < half; i += 2) s.push(i);
    const out = [];
    s.forEach((i) => out.push(i, i + half));
    return out;
  }

  // Synthesised lug tap (used by demo mode and tests): a decaying fundamental plus
  // inharmonic membrane overtones and a little noise.
  function synthTap(hz, sampleRate, seconds, seed) {
    let s = seed || 1;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const n = Math.round(sampleRate * (seconds || 0.25));
    const out = new Float32Array(n);
    const partials = [
      [1.0, 1.0, 9],
      [1.59, 0.45, 14],
      [2.14, 0.3, 18],
      [2.3, 0.2, 20],
    ];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let v = 0;
      for (const [r, amp, decay] of partials) v += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * hz * r * t);
      out[i] = 0.5 * v + 0.01 * rand();
    }
    return out;
  }

  const api = { fft, analyzeTap, lugOrder, synthTap, nextPow2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DrumDSP = api;
})(typeof self !== 'undefined' ? self : this);
