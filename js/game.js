(() => {
  const $ = id => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const SAVE_KEY = 'flipp_save_v1';

  // --- Save System ---
  const save = (() => {
    const def = { unlocked: 1, tutorialDone: false, gems: {}, times: {}, music: 0.4, sfx: 0.7 };
    try { return Object.assign(def, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); }
    catch { return def; }
  })();
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} };

  AudioFX.setVolume('music', save.music);
  AudioFX.setVolume('sfx', save.sfx);

  // --- Parallax Stars & Particles ---
  const stars = Array.from({ length: 65 }, () => ({
    x: Math.random() * W * 2, y: Math.random() * H,
    r: 0.8 + Math.random() * 1.8, depth: 0.15 + Math.random() * 0.45,
    hue: Math.random() < 0.5 ? '#00f0ff' : '#b84dff',
  }));
  const parts = [];

  const fx = {
    burst(x, y, color, n = 12, spd = 160, target = null) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = spd * (0.35 + Math.random() * 0.85);
        parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: 2 + Math.random() * 3, color, life: 0.45, max: 0.45, target, t: 0 });
      }
    },
    splat(x, y, grav, n = 12) {
      for (let i = 0; i < n; i++) {
        const vx = (Math.random() - 0.5) * 240, vy = -grav * (50 + Math.random() * 130);
        parts.push({ x: x + (Math.random() - 0.5) * 14, y, vx, vy, r: 2 + Math.random() * 2.8, color: '#39ff7a', life: 0.4, max: 0.4, g: grav * 420 });
      }
    },
    drip(x, y, grav) {
      parts.push({ x, y, vx: (Math.random() - 0.5) * 20, vy: -grav * 25, r: 2.2, color: '#39ff7a', life: 0.35, max: 0.35, g: grav * 180 });
    },
  };

  // --- Game State ---
  let state = 'title'; // title | levels | settings | playing | paused | win
  let level = null, player = null, cp = null;
  let camX = 0, runTime = 0, shakeT = 0, fadeA = 0, clock = 0;
  const keys = {};

  // Title-screen demo slime bouncing between floor and ceiling
  const demoSlime = new Slime(W * 0.22, H - 70);
  demoSlime.silent = true;
  const demoFloor = [{ x: 0, y: 0, w: W, h: 40 }, { x: 0, y: H - 40, w: W, h: 40 }];
  let demoFlipT = 1.2, demoDir = 1;

  // --- Screen & UI Helpers ---
  const screens = ['title', 'levels', 'settings', 'pause', 'win'];
  function showScreen(name) {
    state = name;
    screens.forEach(s => $('screen-' + s).classList.toggle('hidden', s !== name));
    $('hud').classList.toggle('hidden', name !== 'playing' && name !== 'paused');
    if (name === 'levels') buildLevelGrid();
    fadeA = 0.65;
  }

  function buildLevelGrid() {
    const grid = $('level-grid');
    grid.innerHTML = '';
    for (let i = 1; i <= Levels.count; i++) {
      const locked = i > save.unlocked;
      const totalG = Levels.gemCount(i);
      const gotG = (save.gems[i] || []).length;
      const best = save.times[i];
      const card = document.createElement('button');
      card.className = 'lvl-card' + (locked ? ' locked' : '');
      card.innerHTML = `<span class="lvl-num">${locked ? '🔒' : i}</span>` +
        `<span class="lvl-meta">${totalG ? `✦ ${gotG}/${totalG}` : (best ? '✓' : '—')}</span>` +
        `<span class="lvl-time">${best ? best.toFixed(1) + 's' : ''}</span>`;
      if (!locked) card.onclick = () => { AudioFX.play('click'); startLevel(i); };
      grid.appendChild(card);
    }
  }

  function startLevel(idx) {
    level = Levels.parse(idx);
    cp = { x: level.spawn.x, y: level.spawn.y, grav: 1 };
    player = new Slime(cp.x, cp.y);
    camX = 0; runTime = 0; shakeT = 0; parts.length = 0;
    $('hud-level').textContent = level.name;
    updateHud();
    showScreen('playing');
  }

  function updateHud() {
    const tot = level.gems.length;
    const got = level.gems.filter(g => g.got).length;
    $('hud-gems').textContent = tot ? `✦ ${got}/${tot}` : '';
    $('hud-time').textContent = runTime.toFixed(1) + 's';
  }

  function killPlayer() {
    if (player.deadT > 0) return;
    AudioFX.play('death');
    shakeT = 0.24;
    player.deadT = 0.36;
    fx.burst(player.cx, player.cy, '#39ff7a', 20, 210, { x: cp.x + 14, y: cp.y + 14 });
    // Restore crumbling blocks & enemies so respawn is fair
    for (const c of level.crumbles) { c.state = 'solid'; c.t = 0; }
    for (const e of level.enemies) { e.x = e.homeX; e.y = e.homeY; e.grav = e.homeGrav; e.vy = 0; }
  }

  function finishLevel() {
    AudioFX.play('win');
    fx.burst(level.exit.x, level.exit.y, '#39ff7a', 24, 240);
    const idx = level.idx;
    if (idx === 0) {
      save.tutorialDone = true;
    } else {
      if (idx >= save.unlocked && idx < Levels.count) save.unlocked = idx + 1;
      const gotIds = level.gems.filter(g => g.got).map(g => g.id);
      const prev = new Set(save.gems[idx] || []);
      gotIds.forEach(id => prev.add(id));
      save.gems[idx] = [...prev];
      if (!save.times[idx] || runTime < save.times[idx]) save.times[idx] = runTime;
    }
    persist();
    const got = level.gems.filter(g => g.got).length, tot = level.gems.length;
    $('win-title').textContent = idx === 0 ? 'Tutorial Complete!' : (idx === Levels.count ? 'All Levels Complete!' : 'Level Complete!');
    $('win-stats').textContent = `Time: ${runTime.toFixed(1)}s` + (tot ? `  ·  Gems: ✦ ${got}/${tot}` : '');
    $('btn-next').classList.toggle('hidden', idx >= Levels.count);
    $('btn-next').textContent = idx === 0 ? 'Start Level 1' : 'Next Level';
    showScreen('win');
  }

  // --- Wire UI Buttons ---
  const clickPlay = fn => () => { AudioFX.play('click'); fn(); };
  [
    ['btn-play', () => startLevel(save.tutorialDone ? save.unlocked : 0)],
    ['btn-levels', () => showScreen('levels')],
    ['btn-tutorial', () => startLevel(0)],
    ['btn-settings', () => showScreen('settings')],
    ['btn-pause', () => state === 'playing' && showScreen('pause')],
    ['btn-resume', () => showScreen('playing')],
    ['btn-restart', () => startLevel(level.idx)],
    ['btn-pause-levels', () => showScreen('levels')],
    ['btn-win-levels', () => showScreen('levels')],
    ['btn-replay', () => startLevel(level.idx)],
    ['btn-next', () => startLevel(level.idx + 1)],
  ].forEach(([id, fn]) => { $(id).onclick = clickPlay(fn); });
  document.querySelectorAll('.back-title').forEach(b => b.onclick = clickPlay(() => showScreen('title')));

  $('vol-music').value = save.music;
  $('vol-sfx').value = save.sfx;
  $('vol-music').oninput = e => { save.music = +e.target.value; AudioFX.setVolume('music', save.music); persist(); };
  $('vol-sfx').oninput = e => { save.sfx = +e.target.value; AudioFX.setVolume('sfx', save.sfx); persist(); };

  // --- Input (A/D or ←/→ move; Space / ↑ / Left Click flip — NO W; Esc pause; R restart) ---
  window.addEventListener('keydown', e => {
    AudioFX.unlock();
    if (['Space', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (state === 'playing') {
      if ((e.code === 'Space' || e.code === 'ArrowUp') && !e.repeat) player.requestFlip();
      if (e.code === 'KeyR' && !e.repeat) startLevel(level.idx);
      if (e.code === 'Escape' && !e.repeat) showScreen('pause');
    } else if (state === 'paused' && e.code === 'Escape' && !e.repeat) {
      showScreen('playing');
    }
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; });
  canvas.addEventListener('mousedown', e => {
    AudioFX.unlock();
    if (e.button === 0 && state === 'playing') player.requestFlip();
  });

  // --- Simulation Update ---
  function updateLevel(dt) {
    runTime += dt;

    // 1. Moving platforms (compute per-frame delta mx, my so riding is rock-solid)
    for (const m of level.movers) {
      const px = m.x, py = m.y;
      m.phase += dt * m.speed;
      const t = (1 - Math.cos(m.phase)) * 0.5;
      m.x = m.sx + m.dx * t;
      m.y = m.sy + m.dy * t;
      m.mx = m.x - px; m.my = m.y - py;
    }

    // 2. Crumbling blocks
    for (const c of level.crumbles) {
      if (c.state === 'shaking') {
        c.t -= dt;
        if (c.t <= 0) {
          c.state = 'gone'; c.t = 3.0;
          AudioFX.play('crumble');
          fx.burst(c.x + 20, c.y + 20, '#ff8a2a', 10, 140);
        }
      } else if (c.state === 'gone') {
        c.t -= dt;
        if (c.t <= 0) c.state = 'solid';
      }
      c.onStep = () => { if (c.state === 'solid') { c.state = 'shaking'; c.t = 0.55; } };
    }

    // Build active solid colliders list
    const colliders = [...level.solids, ...level.movers];
    for (const c of level.crumbles) if (c.state !== 'gone') colliders.push(c);
    for (const d of level.doors) if (!d.open) colliders.push(d);

    // 3. Player update / respawn reform
    const wasDead = player.deadT > 0;
    const moveDir = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    const flipEnemies = () => {
      for (const e of level.enemies) { e.grav = -e.grav; e.vy = e.grav * 70; }
    };
    player.update(dt, moveDir, colliders, fx, flipEnemies);

    if (wasDead && player.deadT <= 0) {
      player.reset(cp.x, cp.y, cp.grav);
      player.rings.push({ x: player.cx, y: player.cy, r: 6, a: 0.9 });
    }
    if (player.deadT > 0) return;

    // Out-of-bounds death (open pits)
    if (player.y > level.h + 30 || player.y + player.h < -30) return killPlayer();

    // 4. Gravity zones (force flip mid-air on entry)
    for (const z of level.zones) {
      if (rectOverlap(player, z) && player.grav !== z.grav) {
        player.doFlip(z.grav, fx, flipEnemies);
      }
    }

    // 5. Flipping enemies
    for (const e of level.enemies) {
      e.vy = Math.max(-480, Math.min(480, e.vy + e.grav * 1200 * dt));
      e.y += e.vy * dt;
      let onSurf = false;
      for (const b of colliders) {
        if (!rectOverlap(e, b)) continue;
        e.y = e.vy > 0 ? b.y - e.h : b.y + b.h;
        if (Math.sign(e.vy) === e.grav) onSurf = true;
        e.vy = 0;
      }
      if (onSurf) {
        e.x += e.vx * dt;
        const aheadX = e.vx > 0 ? e.x + e.w + 2 : e.x - 2;
        const footY = e.grav > 0 ? e.y + e.h + 4 : e.y - 4;
        let hitWall = false, hasFloor = false, hitSpike = false;
        for (const b of colliders) {
          if (rectOverlap(e, b)) { e.x = e.vx > 0 ? b.x - e.w : b.x + b.w; hitWall = true; }
          if (aheadX >= b.x && aheadX <= b.x + b.w && footY >= b.y && footY <= b.y + b.h) hasFloor = true;
        }
        for (const s of level.spikes) {
          if (aheadX >= s.x && aheadX <= s.x + 40 && e.y + 14 >= s.y && e.y + 14 <= s.y + 40) hitSpike = true;
        }
        if (hitWall || !hasFloor || hitSpike) e.vx = -e.vx;
      }
      if (e.y > level.h + 40 || e.y < -40) { e.x = e.homeX; e.y = e.homeY; e.grav = e.homeGrav; e.vy = 0; }
      if (rectOverlap(player, { x: e.x + 4, y: e.y + 4, w: e.w - 8, h: e.h - 8 })) return killPlayer();
    }

    // 6. Spikes (forgiving inset hitbox)
    for (const s of level.spikes) {
      const box = s.dir < 0
        ? { x: s.x + 8, y: s.y + 14, w: 24, h: 26 }
        : { x: s.x + 8, y: s.y, w: 24, h: 26 };
      if (rectOverlap(player, box)) return killPlayer();
    }

    // 7. Gems, Key, Checkpoints, Exit Portal
    for (const g of level.gems) {
      if (!g.got && Math.hypot(player.cx - g.x, player.cy - g.y) < 24) {
        g.got = true;
        AudioFX.play('gem');
        fx.burst(g.x, g.y, '#ffe94d', 14, 150);
      }
    }
    if (level.key && !level.key.got && Math.hypot(player.cx - level.key.x, player.cy - level.key.y) < 26) {
      level.key.got = true;
      AudioFX.play('key');
      fx.burst(level.key.x, level.key.y, '#ffd700', 18, 170);
      for (const d of level.doors) { d.open = true; fx.burst(d.x + 20, d.y + 20, '#ffd700', 8, 120); }
    }
    for (const p of level.checkpoints) {
      if (!p.on && Math.hypot(player.cx - p.x, player.cy - p.y) < 28) {
        p.on = true;
        cp = { x: p.x - 14, y: p.y - 14, grav: p.grav };
        AudioFX.play('checkpoint');
        fx.burst(p.x, p.y, '#39ff7a', 14, 140);
      }
    }
    if (Math.hypot(player.cx - level.exit.x, player.cy - level.exit.y) < 28) finishLevel();

    // Smooth horizontal camera tracking
    const targetCam = Math.max(0, Math.min(level.w - W, player.cx - W * 0.42));
    camX += (targetCam - camX) * Math.min(1, dt * 8);
    updateHud();
  }

  function updateParticles(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t = (p.t || 0) + dt;
      p.life -= dt;
      if (p.target && p.t > 0.14) {
        p.x += (p.target.x - p.x) * Math.min(1, dt * 14);
        p.y += (p.target.y - p.y) * Math.min(1, dt * 14);
      } else {
        if (p.g) p.vy += p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      if (p.life <= 0) parts.splice(i, 1);
    }
  }

  // --- Rendering ---
  function drawBackground(scrollX) {
    ctx.fillStyle = '#080a1c';
    ctx.fillRect(0, 0, W, H);
    // Faint parallax grid
    ctx.strokeStyle = 'rgba(0,240,255,0.05)';
    ctx.lineWidth = 1;
    const gx = -(scrollX * 0.25) % 40;
    ctx.beginPath();
    for (let x = gx; x < W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y < H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    // Drifting neon stars
    for (const s of stars) {
      const sx = ((s.x - scrollX * s.depth - clock * 8 * s.depth) % W + W) % W;
      ctx.fillStyle = s.hue;
      ctx.globalAlpha = 0.25 + 0.3 * Math.sin(clock * 2 + s.x);
      ctx.beginPath(); ctx.arc(sx, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function neonBox(x, y, w, h, fill, stroke, blur = 10) {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.shadowColor = stroke;
    ctx.shadowBlur = blur;
    ctx.lineWidth = 1.8;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.restore();
  }

  function drawLevel() {
    ctx.save();
    const sx = shakeT > 0 ? (Math.random() - 0.5) * 10 : 0;
    const sy = shakeT > 0 ? (Math.random() - 0.5) * 10 : 0;
    ctx.translate(-Math.round(camX) + sx, sy);

    // Gravity zones (translucent with drifting direction chevrons)
    for (const z of level.zones) {
      const col = z.grav < 0 ? '0,240,255' : '255,42,180';
      ctx.fillStyle = `rgba(${col},0.13)`;
      ctx.fillRect(z.x, z.y, z.w, z.h);
      ctx.strokeStyle = `rgba(${col},0.55)`;
      ctx.lineWidth = 2;
      const off = ((clock * 40 * z.grav) % 20 + 20) % 20;
      const ay = z.y + off + 10;
      ctx.beginPath();
      ctx.moveTo(z.x + 12, ay - 4 * z.grav);
      ctx.lineTo(z.x + 20, ay + 4 * z.grav);
      ctx.lineTo(z.x + 28, ay - 4 * z.grav);
      ctx.stroke();
    }

    // Moving platform travel paths
    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = 'rgba(184,77,255,0.35)';
    ctx.lineWidth = 2;
    for (const m of level.movers) {
      ctx.beginPath();
      ctx.moveTo(m.sx + m.w / 2, m.sy + m.h / 2);
      ctx.lineTo(m.sx + m.dx + m.w / 2, m.sy + m.dy + m.h / 2);
      ctx.stroke();
    }
    ctx.restore();

    // Solid neon tiles (batched + culled to viewport for crisp 60fps)
    ctx.save();
    ctx.fillStyle = '#0e1532'; ctx.strokeStyle = '#00f0ff'; ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 7; ctx.lineWidth = 1.8;
    for (const b of level.solids) {
      if (b.x + b.w < camX || b.x > camX + W) continue;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
    }
    ctx.restore();

    // Moving platforms (purple neon)
    for (const m of level.movers) neonBox(m.x, m.y, m.w, m.h, '#211038', '#b84dff', 12);

    // Crumbling blocks (orange neon, shake & crack)
    for (const c of level.crumbles) {
      if (c.state === 'gone') continue;
      const jx = c.state === 'shaking' ? (Math.random() - 0.5) * 4 : 0;
      const jy = c.state === 'shaking' ? (Math.random() - 0.5) * 4 : 0;
      neonBox(c.x + jx, c.y + jy, c.w, c.h, '#2e1608', '#ff8a2a', 10);
      if (c.state === 'shaking') {
        ctx.strokeStyle = '#ffd1a3'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(c.x + 8 + jx, c.y + 6 + jy); ctx.lineTo(c.x + 22 + jx, c.y + 20 + jy); ctx.lineTo(c.x + 14 + jx, c.y + 34 + jy);
        ctx.stroke();
      }
    }

    // Locked doors (gold neon + lock glyph)
    for (const d of level.doors) {
      if (d.open) continue;
      neonBox(d.x, d.y, d.w, d.h, '#2c2208', '#ffd700', 12);
      ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 2;
      ctx.strokeRect(d.x + 14, d.y + 18, 12, 10);
      ctx.beginPath(); ctx.arc(d.x + 20, d.y + 18, 4.5, Math.PI, 0); ctx.stroke();
    }

    // Spikes (pulsing magenta-red glowing triangles)
    const pulse = 8 + Math.sin(clock * 6) * 4;
    ctx.save();
    ctx.fillStyle = '#ff2a6d'; ctx.strokeStyle = '#ff9bb8'; ctx.shadowColor = '#ff2a6d'; ctx.shadowBlur = pulse; ctx.lineWidth = 1.4;
    for (const s of level.spikes) {
      ctx.beginPath();
      if (s.dir < 0) { ctx.moveTo(s.x + 4, s.y + 40); ctx.lineTo(s.x + 20, s.y + 6); ctx.lineTo(s.x + 36, s.y + 40); }
      else { ctx.moveTo(s.x + 4, s.y); ctx.lineTo(s.x + 20, s.y + 34); ctx.lineTo(s.x + 36, s.y); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();

    // Checkpoints (floor or ceiling flag)
    for (const p of level.checkpoints) {
      const col = p.on ? '#39ff7a' : '#6b7899';
      const base = p.y + p.grav * 20, tip = p.y - p.grav * 16;
      ctx.save();
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = p.on ? 14 : 0; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(p.x, base); ctx.lineTo(p.x, tip); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x, tip); ctx.lineTo(p.x + 16, tip + p.grav * 6); ctx.lineTo(p.x, tip + p.grav * 12); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // Gems (spinning yellow diamonds)
    for (const g of level.gems) {
      if (g.got) continue;
      const bob = Math.sin(clock * 4 + g.x) * 4, rx = 4 + Math.abs(Math.cos(clock * 3 + g.x)) * 7;
      ctx.save();
      ctx.fillStyle = '#ffe94d'; ctx.strokeStyle = '#fff9c4'; ctx.shadowColor = '#ffe94d'; ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y + bob - 11); ctx.lineTo(g.x + rx, g.y + bob);
      ctx.lineTo(g.x, g.y + bob + 11); ctx.lineTo(g.x - rx, g.y + bob);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // Gold Key
    if (level.key && !level.key.got) {
      const k = level.key, bob = Math.sin(clock * 4) * 4;
      ctx.save();
      ctx.strokeStyle = '#ffd700'; ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 14; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(k.x - 5, k.y + bob, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(k.x + 1, k.y + bob); ctx.lineTo(k.x + 14, k.y + bob);
      ctx.moveTo(k.x + 9, k.y + bob); ctx.lineTo(k.x + 9, k.y + bob + 5);
      ctx.moveTo(k.x + 14, k.y + bob); ctx.lineTo(k.x + 14, k.y + bob + 5);
      ctx.stroke();
      ctx.restore();
    }

    // Flipping Enemies (angry spiky red neon blobs)
    for (const e of level.enemies) {
      const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
      ctx.save();
      ctx.fillStyle = '#ff2547'; ctx.strokeStyle = '#ff99aa'; ctx.shadowColor = '#ff2547'; ctx.shadowBlur = 14; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + clock * 2;
        const r = i % 2 === 0 ? 17 : 11;
        ctx[i === 0 ? 'moveTo' : 'lineTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Angry eyes
      ctx.shadowBlur = 0; ctx.fillStyle = '#fff';
      ctx.fillRect(cx - 6, cy - 3 * e.grav - 2, 4, 4);
      ctx.fillRect(cx + 2, cy - 3 * e.grav - 2, 4, 4);
      ctx.restore();
    }

    // Exit Portal (swirling rainbow-neon ring)
    const ex = level.exit.x, ey = level.exit.y;
    ctx.save();
    for (let i = 0; i < 10; i++) {
      const a = clock * 3 + (i / 10) * Math.PI * 2;
      const hue = (clock * 120 + i * 36) % 360;
      ctx.fillStyle = `hsl(${hue},100%,65%)`;
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(ex + Math.cos(a) * 16, ey + Math.sin(a) * 18, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(ex, ey, 11, 14, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // Tutorial floating hints
    if (level.hints.length) {
      ctx.save();
      ctx.font = '700 15px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#b6f8ff'; ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 10;
      for (const h of level.hints) ctx.fillText(h.text, h.x, h.y);
      ctx.restore();
    }

    // Player & Particles
    player.draw(ctx);
    drawParticles();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of parts) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // --- Main Loop ---
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now; clock += dt;
    if (shakeT > 0) shakeT -= dt;
    if (fadeA > 0) fadeA = Math.max(0, fadeA - dt * 2.4);

    if (state === 'playing') {
      updateLevel(dt);
      updateParticles(dt);
      drawBackground(camX);
      drawLevel();
    } else if (state === 'paused' || state === 'win') {
      updateParticles(dt);
      drawBackground(camX);
      drawLevel();
    } else {
      // Animated title-screen slime bouncing between floor and ceiling
      demoFlipT -= dt;
      if (demoFlipT <= 0 && demoSlime.grounded) { demoSlime.requestFlip(); demoFlipT = 1.4; }
      if (demoSlime.x < 70) demoDir = 1;
      if (demoSlime.x > W - 100) demoDir = -1;
      demoSlime.update(dt, demoDir, demoFloor, fx);
      updateParticles(dt);
      drawBackground(clock * 25);
      neonBox(0, 0, W, 40, '#0e1532', '#00f0ff', 10);
      neonBox(0, H - 40, W, 40, '#0e1532', '#00f0ff', 10);
      demoSlime.draw(ctx);
      drawParticles();
    }

    if (fadeA > 0) {
      ctx.fillStyle = `rgba(5,7,20,${fadeA})`;
      ctx.fillRect(0, 0, W, H);
    }
    requestAnimationFrame(frame);
  }

  showScreen('title');
  requestAnimationFrame(frame);
})();
