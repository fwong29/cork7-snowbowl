/* ============================================================
   Cork7 AZ — input and heads-up display
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp } = U;

  /* ---------------- input ---------------- */
  class Input {
    constructor(el) {
      this.keys = new Set();
      this.turn = 0; this.flip = 0; this.tuck = 0; this.brake = 0;
      this.jump = false; this.grabQ = false; this.grabE = false;
      this.pressed = new Set();
      this.touch = { turn: 0, flip: 0, jump: false, grabQ: false, grabE: false };
      this._bind(el);
    }
    _bind(el) {
      const down = (e) => {
        if (e.repeat) return;
        const k = e.code;
        this.keys.add(k);
        this.pressed.add(k);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(k)) e.preventDefault();
      };
      const up = (e) => this.keys.delete(e.code);
      window.addEventListener('keydown', down);
      window.addEventListener('keyup', up);
      window.addEventListener('blur', () => this.keys.clear());
    }
    /** true once, on the frame the key went down */
    tapped(code) {
      if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
      return false;
    }
    endFrame() { this.pressed.clear(); }

    poll() {
      const k = this.keys;
      let turn = 0, flip = 0;
      if (k.has('KeyA') || k.has('ArrowLeft')) turn -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) turn += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) flip -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) flip += 1;

      // gamepad: left stick steers, A jumps, bumpers grab
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let padJump = false, padQ = false, padE = false;
      for (const p of pads) {
        if (!p) continue;
        const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
        if (Math.abs(ax) > 0.18) turn = clamp(turn + ax, -1, 1);
        if (Math.abs(ay) > 0.18) flip = clamp(flip + ay, -1, 1);
        padJump = padJump || !!(p.buttons[0] && p.buttons[0].pressed);
        padQ = padQ || !!(p.buttons[4] && p.buttons[4].pressed) || !!(p.buttons[6] && p.buttons[6].value > 0.4);
        padE = padE || !!(p.buttons[5] && p.buttons[5].pressed) || !!(p.buttons[7] && p.buttons[7].value > 0.4);
        break;
      }

      turn = clamp(turn + this.touch.turn, -1, 1);
      flip = clamp(flip + this.touch.flip, -1, 1);

      this.turn = turn;
      this.flip = flip;
      // W doubles as tuck on the ground and front-flip in the air
      this.tuck = flip < -0.3 ? 1 : 0;
      this.brake = flip > 0.3 ? 1 : 0;
      this.jump = k.has('Space') || padJump || this.touch.jump;
      this.grabQ = k.has('KeyQ') || padQ || this.touch.grabQ;
      this.grabE = k.has('KeyE') || padE || this.touch.grabE;
      return this;
    }
  }

  /* ---------------- HUD ---------------- */
  class Hud {
    constructor(root) {
      this.root = root;
      this.el = {};
      ['speed', 'alt', 'score', 'combo', 'trail', 'trick', 'live', 'charge', 'chargeFill',
       'toast', 'runline', 'liftHint'].forEach((id) => {
        this.el[id] = root.querySelector('#hud-' + id);
      });
      this.toastTimer = 0;
      this.trickTimer = 0;
      this.comboTimer = 0;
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

    showTrick(text, pts, quality) {
      const e = this.el.trick;
      if (!e) return;
      e.innerHTML = `<span class="tk-name">${text}</span><span class="tk-pts">+${pts.toLocaleString()}</span>`;
      e.dataset.quality = quality > 0.82 ? 'perfect' : quality > 0.5 ? 'clean' : 'sketchy';
      e.hidden = false;
      e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
      this.trickTimer = 2.2;
    }

    showCombo(chain) {
      const e = this.el.combo;
      if (!e) return;
      if (!chain || !chain.length) { e.hidden = true; return; }
      e.hidden = false;
      e.innerHTML = chain.map((c) => `<span>${c.name}</span>`).join('<i>+</i>');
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
      if (this.el.speed) this.el.speed.textContent = Math.round(U.mph(sk.speed));
      if (this.el.alt) this.el.alt.textContent = Math.round(U.toFt(sk.pos.y)).toLocaleString();
      if (this.el.score) this.el.score.textContent = Math.round(g.book.total).toLocaleString();

      // live rotation readout while airborne
      if (this.el.live) {
        if (!sk.grounded && !sk.crashed && !sk.onRail) {
          const spin = Math.abs(sk.spin) * U.RAD;
          const flip = Math.abs(sk.flip) * U.RAD;
          const bits = [];
          if (spin > 60) bits.push(`${Math.round(spin / 90) * 90}&deg;`);
          if (flip > 70) bits.push(`${(flip / 360).toFixed(1)} flip`);
          if (sk.maxTilt * U.RAD > 22) bits.unshift('CORK');
          this.el.live.innerHTML = bits.join(' &middot; ');
          this.el.live.hidden = !bits.length;
        } else this.el.live.hidden = true;
      }

      if (this.el.chargeFill) {
        this.el.charge.hidden = sk.charge < 0.02;
        this.el.chargeFill.style.width = (sk.charge * 100).toFixed(0) + '%';
      }

      if (this.trickTimer > 0) { this.trickTimer -= dt; if (this.trickTimer <= 0) this.el.trick.hidden = true; }
      if (this.toastTimer > 0) { this.toastTimer -= dt; if (this.toastTimer <= 0) this.el.toast.hidden = true; }
      this.showCombo(g.book.combo);
    }
  }

  C7.Input = Input;
  C7.Hud = Hud;
})(window.C7);
