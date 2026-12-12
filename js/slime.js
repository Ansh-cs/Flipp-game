(() => {
  const N = 16, R = 16;
  const SPEED = 250, ACCEL = 2200, GRAV = 1400, MAX_VY = 560;

  class Slime {
    constructor(x, y) {
      this.w = 28; this.h = 28;
      this.r = new Array(N).fill(R);
      this.vr = new Array(N).fill(0);
      this.trail = [];
      this.rings = [];
      this.reset(x, y, 1);
    }

    reset(x, y, grav = 1) {
      this.x = x; this.y = y; this.vx = 0; this.vy = 0;
      this.grav = grav; this.grounded = false; this.flippedInAir = false; this.ride = null;
      this.coyote = 0; this.buf = 0; this.facing = 1;
      this.time = 0; this.blink = 2.5; this.dripT = 0; this.deadT = 0;
      this.trail.length = 0; this.rings.length = 0;
      this.r.fill(R); this.vr.fill(0);
    }

    requestFlip() { this.buf = 0.08; }

    doFlip(forceGrav, fx, onFlip) {
      const next = forceGrav ?? -this.grav;
      if (next === this.grav) return false;
      this.grav = next;
      this.vy = this.grav * 90;
      this.grounded = false; this.ride = null;
      this.flippedInAir = true;
      this.coyote = 0; this.buf = 0;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        this.vr[i] += (Math.sin(a) ** 2 - Math.cos(a) ** 2) * 140;
      }
      if (!this.silent) AudioFX.play('flip');
      fx.burst(this.cx, this.cy, '#39ff7a', 6, 90);
      if (onFlip) onFlip(this.grav);
      return true;
    }

    get cx() { return this.x + this.w / 2; }
    get cy() { return this.y + this.h / 2; }

    update(dt, moveDir, colliders, fx, onFlip) {
      this.time += dt;
      if (this.deadT > 0) { this.deadT -= dt; return; }

      // Carry with moving platform from previous frame
      const rideX = this.ride?.mx || 0;
      if (this.ride?.my) this.y += this.ride.my;

      // Horizontal acceleration & friction
      if (moveDir) {
        this.facing = moveDir;
        this.vx += moveDir * ACCEL * dt;
        if (Math.abs(this.vx) > SPEED) this.vx = moveDir * SPEED;
      } else {
        const dec = ACCEL * dt;
        this.vx = Math.abs(this.vx) <= dec ? 0 : this.vx - Math.sign(this.vx) * dec;
      }

      // Flip check: only when grounded (or tiny coyote window)
      if (this.buf > 0) this.buf -= dt;
      if (this.coyote > 0) this.coyote -= dt;
      if (this.buf > 0 && (this.grounded || this.coyote > 0)) this.doFlip(null, fx, onFlip);

      // Gravity
      this.vy = Math.max(-MAX_VY, Math.min(MAX_VY, this.vy + this.grav * GRAV * dt));

      // Move X & resolve
      const stepX = this.vx * dt + rideX;
      this.x += stepX;
      for (const b of colliders) {
        if (!overlap(this, b)) continue;
        this.x = stepX > 0 ? b.x - this.w : b.x + b.w;
        this.vx = 0;
      }

      // Move Y & resolve
      const wasGrounded = this.grounded;
      const impactVy = Math.abs(this.vy);
      this.grounded = false;
      this.y += this.vy * dt;
      let landedBlock = null;
      for (const b of colliders) {
        if (!overlap(this, b)) continue;
        if (this.vy > 0) {
          this.y = b.y - this.h;
          if (this.grav > 0) { this.grounded = true; landedBlock = b; }
        } else if (this.vy < 0) {
          this.y = b.y + b.h;
          if (this.grav < 0) { this.grounded = true; landedBlock = b; }
        }
        this.vy = 0;
      }

      this.ride = landedBlock;
      if (this.grounded) {
        this.coyote = 0.06;
        if (landedBlock?.onStep) landedBlock.onStep();

        if (!wasGrounded && impactVy > 110) {
          // Big splat squash + droplet splash + glow ring + squishy slime sound
          for (let i = 0; i < N; i++) {
            const a = (i / N) * Math.PI * 2;
            this.vr[i] += (Math.cos(a) ** 2 - Math.sin(a) ** 2) * (this.flippedInAir ? 260 : 160);
          }
          const footY = this.grav > 0 ? this.y + this.h : this.y;
          this.rings.push({ x: this.cx, y: footY, r: 8, a: 0.9 });
          fx.splat(this.cx, footY, this.grav, this.flippedInAir ? 13 : 7);
          if (this.flippedInAir && !this.silent) AudioFX.play('land');
          this.flippedInAir = false;
        }
      }

      // Moving slime trail & drips / flipping motion trail
      this.dripT -= dt;
      if (!this.grounded) {
        this.trail.push({ x: this.cx, y: this.cy, r: 10, a: 0.45 });
      } else if (Math.abs(this.vx) > 40 && this.dripT <= 0) {
        this.dripT = 0.045;
        const footY = this.grav > 0 ? this.y + this.h - 2 : this.y + 2;
        this.trail.push({ x: this.cx - this.facing * 6, y: footY, r: 4.5, a: 0.55 });
        if (Math.random() < 0.45) fx.drip(this.cx - this.facing * 4, footY, this.grav);
      }

      // Fade trails & landing rings
      for (let i = this.trail.length - 1; i >= 0; i--) {
        this.trail[i].a -= dt * 1.9;
        this.trail[i].r *= 1 - dt * 1.5;
        if (this.trail[i].a <= 0) this.trail.splice(i, 1);
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        this.rings[i].r += dt * 130;
        this.rings[i].a -= dt * 2.8;
        if (this.rings[i].a <= 0) this.rings.splice(i, 1);
      }

      // Spring-physics jelly wobble
      const stretchY = this.grounded ? 0 : Math.min(5, Math.abs(this.vy) / 110);
      const breath = Math.sin(this.time * 4.5) * 0.9;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const target = R + breath * Math.sin(a * 2 + this.time * 3) + stretchY * (Math.sin(a) ** 2 - Math.cos(a) ** 2);
        const nb = (this.r[(i + N - 1) % N] + this.r[(i + 1) % N] - 2 * this.r[i]) * 55;
        this.vr[i] += ((target - this.r[i]) * 180 + nb) * dt;
        this.vr[i] *= Math.pow(0.015, dt);
        this.r[i] = Math.max(9, Math.min(25, this.r[i] + this.vr[i] * dt));
      }

      this.blink -= dt;
      if (this.blink < -0.11) this.blink = 2 + Math.random() * 3;
    }

    draw(ctx) {
      // Landing glow rings
      for (const rg of this.rings) {
        ctx.save();
        ctx.strokeStyle = `rgba(57,255,122,${rg.a})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(rg.x, rg.y, rg.r, rg.r * 0.32, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // Slime motion & floor trail
      for (const tr of this.trail) {
        ctx.fillStyle = `rgba(57,255,122,${tr.a * 0.55})`;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, Math.max(1, tr.r), 0, Math.PI * 2);
        ctx.fill();
      }
      if (this.deadT > 0) return;

      const cx = this.cx, cy = this.cy;
      const lean = (this.vx / SPEED) * 4.5;
      const pts = [];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const rad = this.r[i];
        const py = Math.sin(a) * rad;
        // Lean upper half toward movement direction & flatten contact side slightly
        const topFactor = -py * this.grav > 0 ? 1 : 0.15;
        const flat = py * this.grav > 10 && this.grounded ? 0.72 : 1;
        pts.push([cx + Math.cos(a) * rad + lean * topFactor, cy + py * flat]);
      }

      ctx.save();
      ctx.shadowColor = '#39ff7a';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.moveTo((pts[N - 1][0] + pts[0][0]) / 2, (pts[N - 1][1] + pts[0][1]) / 2);
      for (let i = 0; i < N; i++) {
        const p = pts[i], n = pts[(i + 1) % N];
        ctx.quadraticCurveTo(p[0], p[1], (p[0] + n[0]) / 2, (p[1] + n[1]) / 2);
      }
      ctx.closePath();
      const grad = ctx.createRadialGradient(cx - 4, cy - 4 * this.grav, 2, cx, cy, R + 4);
      grad.addColorStop(0, '#c8ffd6');
      grad.addColorStop(0.55, '#39ff7a');
      grad.addColorStop(1, '#08b84e');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#a8ffc4';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Glossy highlight + cute blinking eyes
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.ellipse(cx - 5, cy - 6 * this.grav, 4.5, 2.2, -0.4 * this.grav, 0, Math.PI * 2);
      ctx.fill();

      const lookX = this.facing * 2.2 + lean * 0.45;
      const eyeY = cy - 2 * this.grav;
      const open = this.blink > 0;
      for (const side of [-5, 5]) {
        const ex = cx + side + lookX * 0.6;
        if (open) {
          ctx.fillStyle = '#071c12';
          ctx.beginPath(); ctx.ellipse(ex, eyeY, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.arc(ex + this.facing * 0.8, eyeY - 1.3 * this.grav, 1.2, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.strokeStyle = '#071c12'; ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(ex - 3, eyeY); ctx.lineTo(ex + 3, eyeY); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  window.Slime = Slime;
  window.rectOverlap = overlap;
})();
