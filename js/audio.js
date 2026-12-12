(() => {
  let ctx, sfxGain, musicGain, noiseBuf, musicTimer, step = 0;
  let vols = { music: 0.4, sfx: 0.7 };

  function init() {
    if (ctx) return ctx.state === 'suspended' && ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    sfxGain = ctx.createGain();
    musicGain = ctx.createGain();
    sfxGain.gain.value = vols.sfx;
    musicGain.gain.value = vols.music;
    sfxGain.connect(ctx.destination);
    musicGain.connect(ctx.destination);

    // Reusable short noise buffer for whoosh, slime squish, and death pop
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startMusic();
  }

  function tone(type, freqs, dur, vol, dest = sfxGain, delay = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    if (Array.isArray(freqs)) {
      osc.frequency.setValueAtTime(freqs[0], t);
      freqs.slice(1).forEach((f, i) =>
        osc.frequency.exponentialRampToValueAtTime(f, t + (dur * (i + 1)) / (freqs.length - 1))
      );
    } else osc.frequency.setValueAtTime(freqs, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  function noise(dur, freq, q, vol, dest = sfxGain) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = noiseBuf;
    flt.type = 'bandpass'; flt.frequency.value = freq; flt.Q.value = q;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(dest);
    src.start(t); src.stop(t + dur);
  }

  // Chill looping neon synth/chiptune progression (Am - F - C - G)
  const BASS = [110, 110, 87.3, 87.3, 130.8, 130.8, 98, 98];
  const ARP = [
    440, 523, 659, 523, 440, 659, 523, 392,
    349, 440, 523, 440, 349, 523, 440, 330,
    523, 659, 784, 659, 523, 784, 659, 523,
    392, 494, 587, 494, 392, 587, 659, 494,
  ];

  function startMusic() {
    if (musicTimer) return;
    musicTimer = setInterval(() => {
      if (!ctx || ctx.state !== 'running' || vols.music <= 0.01) return;
      const i = step++ % 32;
      tone('sine', ARP[i], 0.24, 0.14, musicGain);
      if (i % 4 === 0) tone('triangle', BASS[(i / 4) | 0], 0.48, 0.22, musicGain);
    }, 240);
  }

  const sfx = {
    flip() { tone('triangle', [220, 480], 0.12, 0.22); noise(0.09, 1200, 1.5, 0.08); },
    // Squishy slime "splat / boing" when landing after a flip
    land() {
      tone('sine', [150, 360, 190, 270], 0.19, 0.34);
      tone('triangle', [120, 240, 140], 0.14, 0.16);
      noise(0.07, 900, 3.5, 0.14);
    },
    gem() { tone('sine', 880, 0.12, 0.24); tone('triangle', 1320, 0.18, 0.22, sfxGain, 0.07); },
    death() { tone('sawtooth', [260, 55], 0.24, 0.26); noise(0.14, 500, 1, 0.2); },
    checkpoint() { [440, 587, 880].forEach((f, i) => tone('sine', f, 0.14, 0.2, sfxGain, i * 0.06)); },
    key() { [659, 880, 1175, 1318].forEach((f, i) => tone('triangle', f, 0.15, 0.22, sfxGain, i * 0.05)); },
    crumble() { noise(0.12, 320, 2, 0.18); tone('square', [140, 70], 0.11, 0.12); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, 0.22, 0.25, sfxGain, i * 0.08)); },
    click() { tone('sine', [520, 680], 0.05, 0.15); },
  };

  window.AudioFX = {
    unlock: init,
    play(name) { init(); sfx[name]?.(); },
    setVolume(kind, v) {
      vols[kind] = v;
      if (kind === 'sfx' && sfxGain) sfxGain.gain.value = v;
      if (kind === 'music' && musicGain) musicGain.gain.value = v;
    },
    getVolumes: () => ({ ...vols }),
  };
})();
