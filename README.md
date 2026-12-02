# Drum Tuner

A free, private drum tuning app that runs in the phone browser. It takes you lug by lug: you tap near the lug, it listens, and it tells you whether to **tighten** or **loosen** until every lug matches.

**Live:** https://crazysn0wman.github.io/drum-tuner/ (once GitHub Pages is on)

## Features
- **Kit plan** (based on the Tune-Bot drum tuning guide): a target note for every drum, and lug targets for the top and bottom heads
  - Toms are tuned to musical intervals. 10/12/16 defaults to perfect fourths (C3, G2, D2) and can be shifted up or down
  - Tom sound options: max sustain (heads equal), or the bottom head higher for a shorter sound or a pitch drop
  - Snare and kick notes come from the guide's tables
- **Style presets:** Rock (default), Pop/funk, Jazz, Heavy. Each shifts the toms, sets the top/bottom balance and picks snare and kick notes. Any manual change switches to Custom
- **Kick drum** (22", 8 lugs): batter and front head lug matching. The pitch check is only a rough guide near 40 Hz
- **Heads per drum:** note which heads are fitted, shown in the kit view
- **Three steps per drum:** top head, bottom head, then a pitch check from a centre hit with the drum on its stand
- **Kit view:** a pitch map of all drums (plan vs measured, with the intervals between toms) and each drum's status
- Comes set up for a Pearl Decade Maple kit: 14" snare (8 lugs), 10" and 12" toms, 16" floor tom (6 lugs each), 22" kick (8 lugs)
- Lug-by-lug guidance in star or clockwise order, for 4–12 lugs
- Target modes: reference lug (the first one you tap), average of all lugs, or a fixed Hz value
- Drum diagram with each lug coloured by status, a needle meter, and a progress chart of the spread across lugs
- Separate settings per drum (snare, toms, kick; batter and reso heads), saved on the phone
- Spoken instructions if you want them, and the screen stays on while listening
- Demo mode with a simulated drum, so you can try it without one
- Works offline and can be added to the home screen. No account and no server. Audio never leaves the phone

## Using it
- **Tune screen:** pick a drum from the chips at the top, then Top head / Bottom head / Pitch check. The drum head shows a big ↑ / ↓ / ✓ you can read from about a metre away. Prev, Start/Stop and Next stay pinned to the bottom of the screen.
- **🎯 Test the mic:** tap the same spot 5 times. If the readings agree within about 10 cents, the mic is reliable for that drum.
- **Add to Home Screen** in Safari. Saved tuning is kept on the phone, and Safari may clear site data that hasn't been used for a while unless the app is on the home screen.

## How it works
`dsp.js` catches the tap, skips the stick attack, Hann-windows about 200 ms of the ring, runs a zero-padded FFT and refines the strongest peak in the drum's range with parabolic interpolation. If a strong enough peak sits close to the expected pitch, it's preferred over a louder overtone. `app.js` handles the mic, the UI and the tuning flow.

## Run locally
```
python3 -m http.server 8000
```
Then open http://localhost:8000. To use the mic, the page has to be served over HTTPS, or opened on localhost.
