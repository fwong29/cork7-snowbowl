/* ============================================================
   Cork7 AZ — input and heads-up display

   Controls follow Cork7's own scheme, on the key set asked for:
   Q W E A S D J K L + SHIFT.

     A / D     carve · spin left / right      (hold at the lip)
                 with S  -> cork      (axis thrown backward)
                 with W  -> bio       (axis thrown forward)
                 with J/L-> flatspin  (flat over a shoulder)
     W         pole / tuck · frontflip        (also UP)
     S         brake · backflip
     J / L     air roll left / right          (also LEFT / RIGHT)
                 alone -> sideflip, with a spin -> flatspin
     K         nose butter      (K + S = tail butter)
     SPACE     load / pop       (a charged pop spins and flips faster)
     SHIFT     mute grab
     Q         tail grab
     E         japan grab
     DOWN      chill — the whole air at half speed
     F         skip the lift      R  restart      ESC / P  menu
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp } = U;

  const BINDINGS = [
    ['A D', 'carve · spin'],
    ['W', 'pole · frontflip'],
    ['S', 'brake · backflip'],
    ['J L', 'air roll'],
    ['K', 'nose butter'],
    ['SPACE', 'load · pop'],
    ['SHIFT', 'mute'],
    ['Q', 'tail'],
    ['E', 'japan'],
    ['DOWN', 'chill'],
  ];

  /* ---------------- input ---------------- */
  class Input {
    constructor(el) {
      this.keys = new Set();
      this.pressed = new Set();
      this.released = new Set();

      this.turn = 0;      // A / D
      this.flip = 0;      // W (-1) / S (+1)
      this.roll = 0;      // J (-1) / L (+1)
      this.tuck = 0;
      this.brake = 0;
      this.jump = false;  // SPACE
      this.butter = false;// K
      this.chill = false; // DOWN
      this.grabShift = false;
      this.grabQ = false;
      this.grabE = false;

      this.touch = {
        turn: 0, flip: 0, roll: 0, jump: false, butter: false,
        chill: false, grabShift: false, grabQ: false, grabE: false,
      };
      this._bind(el);
    }

    _bind() {
      const EAT = new Set([
        'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
        'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
        'KeyJ', 'KeyK', 'KeyL', 'ShiftLeft', 'ShiftRight',
      ]);
      const down = (e) => {
        if (e.repeat) return;
        this.keys.add(e.code);
        this.pressed.add(e.code);
        if (EAT.has(e.code)) e.preventDefault();
      };
      const up = (e) => { this.keys.delete(e.code); this.released.add(e.code); };
      window.addEventListener('keydown', down);
      window.addEventListener('keyup', up);
      window.addEventListener('blur', () => this.keys.clear());
    }

    held(code) { return this.keys.has(code); }
    /** true once, on the frame the key went down */
    tapped(code) {
      if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
      return false;
    }
    letGo(code) {
      if (this.released.has(code)) { this.released.delete(code); return true; }
      return false;
    }
    endFrame() { this.pressed.clear(); this.released.clear(); }

    poll() {
      const k = this.keys;
      let turn = 0, flip = 0, roll = 0;
      if (k.has('KeyA')) turn -= 1;
      if (k.has('KeyD')) turn += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) flip -= 1;
      if (k.has('KeyS')) flip += 1;
      if (k.has('KeyJ') || k.has('ArrowLeft')) roll -= 1;
      if (k.has('KeyL') || k.has('ArrowRight')) roll += 1;

      let chill = k.has('ArrowDown');
      let butter = k.has('KeyK');
      let jump = k.has('Space');
      let gS = k.has('ShiftLeft') || k.has('ShiftRight');
      let gQ = k.has('KeyQ');
      let gE = k.has('KeyE');

      // gamepad: left stick carves and spins, right stick rolls,
      // A pops, bumpers and triggers grab, B butters.
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) {
        if (!p) continue;
        const ax = p.axes[0] || 0, ay = p.axes[1] || 0, rx = p.axes[2] || 0;
        if (Math.abs(ax) > 0.18) turn = clamp(turn + ax, -1, 1);
        if (Math.abs(ay) > 0.18) flip = clamp(flip + ay, -1, 1);
        if (Math.abs(rx) > 0.22) roll = clamp(roll + rx, -1, 1);
        const B = p.buttons;
        jump = jump || !!(B[0] && B[0].pressed);
        butter = butter || !!(B[1] && B[1].pressed);
        gS = gS || !!(B[2] && B[2].pressed);
        gQ = gQ || !!(B[4] && B[4].pressed) || !!(B[6] && B[6].value > 0.4);
        gE = gE || !!(B[5] && B[5].pressed) || !!(B[7] && B[7].value > 0.4);
        chill = chill || !!(B[3] && B[3].pressed);
        break;
      }

      const t = this.touch;
      // Carve sign. Every source above reports +1 for "right" — D, the right
      // half of the stick, the right touch pad. The heading convention runs
      // the other way, so the axis is flipped once, here, rather than at each
      // of the places that spin the rider; that keeps the carve, the air
      // spin, the butter pivot and the body lean all turning together.
      this.turn = -clamp(turn + t.turn, -1, 1);
      this.flip = clamp(flip + t.flip, -1, 1);
      this.roll = clamp(roll + t.roll, -1, 1);
      this.tuck = this.flip < -0.3 ? 1 : 0;
      this.brake = this.flip > 0.3 ? 1 : 0;
      this.jump = jump || t.jump;
      this.butter = butter || t.butter;
      this.chill = chill || t.chill;
      this.grabShift = gS || t.grabShift;
      this.grabQ = gQ || t.grabQ;
      this.grabE = gE || t.grabE;
      this.anyGrab = this.grabShift || this.grabQ || this.grabE;
      return this;
    }
  }

  /* ---------------- HUD ---------------- */
  class Hud {
    constructor(root) {
      this.root = root;
      this.el = {};
      ['speed', 'alt', 'left', 'score', 'trail', 'trick', 'tricksub', 'live',
       'charge', 'chargeFill', 'toast', 'liftHint', 'chain', 'timer',
       'speedbar', 'butter', 'chill', 'map'].forEach((id) => {
        this.el[id] = root.querySelector('#hud-' + id);
      });
      this.route = null;
      this.toastTimer = 0;
      this.trickTimer = 0;
      this.chainTimer = 0;
    }

    /* ---------------- the route trace ----------------
       Cork7 draws the run itself in the bottom corner - no panel and no
       border, just the line, with where you are on it. It is the one bit
       of the HUD that tells you something the numbers cannot: whether the
       pitch below you bends away, and how much of it is behind you. */
    setRoute(pts) {
      const c = this.el.map;
      if (!c) return;
      if (!pts || pts.length < 2) { this.route = null; c.hidden = true; return; }
      c.hidden = false;
      // fit the run into the canvas, rotated so the fall line runs downward
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      pts.forEach((p) => {
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z;
      });
      // the long axis of the run becomes the canvas's long axis
      const swap = (x1 - x0) > (z1 - z0);
      const u0 = swap ? x0 : z0, u1 = swap ? x1 : z1;
      const v0 = swap ? z0 : x0, v1 = swap ? z1 : x1;
      // downhill should point down the canvas
      const flip = (swap ? pts[pts.length - 1].x - pts[0].x : pts[pts.length - 1].z - pts[0].z) < 0;
      const PAD = 14, W = c.width, H = c.height;
      const su = (H - PAD * 2) / Math.max(1, u1 - u0);
      const sv = (W - PAD * 2) / Math.max(1, v1 - v0);
      const sc = Math.min(su, sv);
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      this.route = {
        pts, swap, flip, sc, cu, cv, W, H,
        at: (x, z) => {
          const u = this.route.swap ? x : z, v = this.route.swap ? z : x;
          const du = (u - this.route.cu) * this.route.sc * (this.route.flip ? -1 : 1);
          return [this.route.W / 2 + (v - this.route.cv) * this.route.sc, this.route.H / 2 + du];
        },
      };
      this._drawRoute(null);
    }

    _drawRoute(here) {
      const c = this.el.map, R = this.route;
      if (!c || !R) return;
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);

      // the run as a dotted trace: a solid line at this size turns into a
      // grey worm, and the dots read as a route the way a trail map does
      g.fillStyle = 'rgba(255,255,255,.82)';
      let acc = 1e9, prev = null;
      for (let i = 0; i < R.pts.length; i++) {
        const [px, py] = R.at(R.pts[i].x, R.pts[i].z);
        if (prev) acc += Math.hypot(px - prev[0], py - prev[1]);
        prev = [px, py];
        if (acc < 7) continue;
        acc = 0;
        g.beginPath();
        g.arc(px, py, 2.1, 0, 6.2832);
        g.fill();
      }
      // the ends: open circle at the top, filled at the bottom
      const ends = [R.pts[0], R.pts[R.pts.length - 1]];
      ends.forEach((p, k) => {
        const [px, py] = R.at(p.x, p.z);
        g.beginPath();
        g.arc(px, py, 4.4, 0, 6.2832);
        g.lineWidth = 2.2;
        g.strokeStyle = 'rgba(255,255,255,.9)';
        if (k) { g.fillStyle = 'rgba(255,255,255,.95)'; g.fill(); } else g.stroke();
      });

      if (here) {
        const [px, py] = R.at(here.x, here.z);
        g.beginPath();
        g.arc(px, py, 7.5, 0, 6.2832);
        g.fillStyle = 'rgba(40,120,220,.30)';
        g.fill();
        g.beginPath();
        g.arc(px, py, 4.2, 0, 6.2832);
        g.fillStyle = '#5ab0ff';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = 'rgba(255,255,255,.95)';
        g.stroke();
      }
    }

    setTrail(name, diff) {
      if (this._trail === name) return;
      this._trail = name;
      const e = this.el.trail;
      if (!e) return;
      e.textContent = name || '';
      e.dataset.diff = diff || '';
      e.hidden = !name;
    }

    /** The big readout: trick name, then the points it was paid. */
    showTrick(text, pts, opts) {
      const e = this.el.trick;
      if (!e) return;
      const o = opts || {};
      e.innerHTML =
        `<span class="tk-name">${text}</span>` +
        (pts != null ? `<span class="tk-pts">+${Math.round(pts).toLocaleString()}</span>` : '');
      e.dataset.tone = o.repeat ? 'repeat' : o.call === 'CRASH' ? 'bad' : o.call === 'STOMPED' ? 'good' : '';
      e.hidden = false;
      e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
      const sub = this.el.tricksub;
      if (sub) {
        sub.textContent = o.sub || '';
        sub.hidden = !o.sub;
      }
      this.trickTimer = 2.4;
    }

    /** The open line: every link so far, and what it is worth multiplied. */
    showChain(book) {
      const e = this.el.chain;
      if (!e) return;
      if (!book.links) { e.hidden = true; return; }
      const mult = book.flowMult;
      e.hidden = false;
      e.innerHTML =
        book.line.map((c) => `<span>${c.name}</span>`).join('<i>+</i>') +
        `<b>x${mult.toFixed(2).replace(/0$/, '')}</b>`;
    }

    toast(msg, ms = 2600) {
      const e = this.el.toast;
      if (!e) return;
      e.textContent = msg;
      e.hidden = false;
      e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
      this.toastTimer = ms / 1000;
    }

    update(dt, g) {
      const sk = g.skier;
      const E = this.el;
      if (E.speed) E.speed.textContent = Math.round(sk.speed * 3.6);
      if (E.speedbar) E.speedbar.style.width = clamp(sk.speed * 3.6 / 130, 0, 1) * 100 + '%';
      if (E.alt) E.alt.textContent = Math.round(sk.pos.y).toLocaleString();
      if (E.left && g.distanceLeft != null) E.left.textContent = (g.distanceLeft / 1000).toFixed(1);
      if (E.score) E.score.textContent = Math.round(g.book.total).toLocaleString();
      // the dot only needs to move a few times a second
      this._mapT = (this._mapT || 0) + dt;
      if (this.route && this._mapT > 0.12) { this._mapT = 0; this._drawRoute(sk.pos); }
      if (E.timer) {
        const t = Math.max(0, g.runTime || 0);
        E.timer.textContent = String(Math.floor(t / 60)).padStart(2, '0') + ':' +
          String(Math.floor(t % 60)).padStart(2, '0');
      }

      // live rotation readout while airborne
      if (E.live) {
        if (!sk.grounded && !sk.crashed && !sk.onRail) {
          const bits = [];
          const spin = Math.abs(sk.spin) * U.RAD;
          if (sk.axis) bits.push(sk.axis.toUpperCase());
          if (spin > 60) bits.push(`${Math.round(spin / 90) * 90}&deg;`);
          const over = Math.max(Math.abs(sk.flip), Math.abs(sk.roll)) * U.RAD;
          if (over > 200 && !sk.axis) bits.push(`${(over / 360).toFixed(1)} over`);
          if (sk.grabNames.length) bits.push(sk.grabNames.join('+'));
          E.live.innerHTML = bits.join(' &middot; ');
          E.live.hidden = !bits.length;
        } else E.live.hidden = true;
      }

      if (E.chargeFill) {
        E.charge.hidden = sk.charge < 0.02;
        E.chargeFill.style.width = (sk.charge * 100).toFixed(0) + '%';
      }
      if (E.butter) E.butter.hidden = !sk.pressing;
      if (E.chill) E.chill.hidden = !sk.chilling;

      if (this.trickTimer > 0) {
        this.trickTimer -= dt;
        if (this.trickTimer <= 0) {
          E.trick.hidden = true;
          if (E.tricksub) E.tricksub.hidden = true;
        }
      }
      if (this.toastTimer > 0) { this.toastTimer -= dt; if (this.toastTimer <= 0) E.toast.hidden = true; }
      this.showChain(g.book);
    }
  }

  C7.Input = Input;
  C7.Hud = Hud;
  C7.BINDINGS = BINDINGS;
})(window.C7);
