/* ============================================================
   Cork7 AZ — skier physics

   Ground: a carve/skid model on the heightfield, plus the butter
   press. Air: a free body with three driven axes — spin (yaw),
   flip (pitch) and roll — and the off-axis character latched at
   the lip the way Cork7 does it:

     spin + S   -> CORK      (axis thrown backward)
     spin + W   -> BIO       (axis thrown forward)
     spin + J/L -> FLATSPIN  (flat over a shoulder)
     J/L alone  -> SIDEFLIP
     DOWN held off the lip -> chill: the whole air at half speed
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, damp, DEG, TAU, angDelta } = U;

  const G = 9.81;

  /* --- the window after take-off in which the axis is still settable --- */
  const LIP = 0.26;
  /* --- how far the body goes over per turn of an off-axis spin --- */
  const OVER_PER_TURN = 0.5;
  /* --- butter press --- */
  const PRESS_MAX = 1.5;
  const PRESS_MIN = 0.25;
  const PRESS_COOLDOWN = 1.0;
  const PRESS_TURN_RATE = 3.4;    // rad/s, so about a half turn a second
  /* carving: how far a hard edge can be laid over, and the tightest arc a
     ski will actually hold before the edge washes out */
  const MAX_LEAN = 56 * (Math.PI / 180);
  /* What an edge will actually hold before it washes out, in g. A ski on
     hard snow tops out around 1.3; asking for more does not give a tighter
     arc, it gives a skid - which is the whole reason a skier can bleed
     speed on demand. Without this cap a full-lean input asks for a 7 m
     radius at 50 km/h, which is 2.8 g, and the model pays for the
     impossible arc by deleting three quarters of your speed. */
  const A_HOLD = 1.3 * 9.81;
  const PIVOT_RATE = 2.2;         // rad/s, at a standstill only
  const MAX_YAW = 2.6;            // rad/s, all a person can swing skis round
  const EDGE_RATE = 3.6;          // how fast the edge rolls in, 1/s
  const BRAKE_BASE = 5.2;         // m/s2 of plough at a crawl
  const BRAKE_V = 0.23;           // and how much more per m/s of speed

  /* Rodrigues: turn a vector about an axis. Used to curve the velocity
     round the arc the edge is cutting, which is the one operation that
     keeps a carve from eating the rider's momentum. */
  function rotateAbout(v, k, ang) {
    const c = Math.cos(ang), s2 = Math.sin(ang);
    const kx = k.x, ky = k.y, kz = k.z;
    const d = (kx * v.x + ky * v.y + kz * v.z) * (1 - c);
    const cx = ky * v.z - kz * v.y;
    const cy = kz * v.x - kx * v.z;
    const cz = kx * v.y - ky * v.x;
    v.set(v.x * c + cx * s2 + kx * d,
          v.y * c + cy * s2 + ky * d,
          v.z * c + cz * s2 + kz * d);
  }

  class Skier {
    constructor(field) {
      this.field = field;
      this.pos = new THREE.Vector3();
      this.vel = new THREE.Vector3();
      this.heading = 0;             // yaw of the skis, radians
      this.grounded = true;
      this.crashed = false;
      this.crashTimer = 0;
      this.pressDrift = 0;
      this.sinceLand = 9;     // seconds since the skis last touched down
      this.driftSeed = 0;    // the spin rate carried into a contact

      // body orientation while airborne
      this.spin = 0;                // accumulated yaw, radians (signed)
      this.flip = 0;                // accumulated pitch, radians (signed)
      this.roll = 0;                // accumulated roll, radians (signed)
      this.spinRate = 0;
      this.flipRate = 0;
      this.rollRate = 0;
      this.axis = null;             // null | 'cork' | 'bio' | 'flatspin'
      this.chilling = false;
      this.popBoost = 1;

      // grabs
      this.grabNames = [];          // distinct grabs, in the order taken
      this.grabHold = 0;            // best single hold, seconds
      this.grabTotal = 0;           // every grab added up
      this._grabTimers = { MUTE: 0, TAIL: 0, JAPAN: 0 };

      // butter press
      this.pressing = false;
      this.pressSide = 1;           // +1 nose, -1 tail
      this.pressTime = 0;
      this.pressTurn = 0;
      this.pressCooldown = 0;
      this.pressLean = 0;           // visual, -1..1

      this.airTime = 0;
      this.airHeight = 0;
      this.takeoffY = 0;
      this.offFeature = false;
      this.switchTakeoff = false;
      this.lastGroundNormal = new THREE.Vector3(0, 1, 0);

      this.stance = 1;              // +1 regular, -1 switch
      this.charge = 0;              // pop pre-load, 0..1
      this.crouch = 0;
      this.edge = 0;
      this.carveQuality = 0;
      this.speed = 0;

      this.onRail = null;
      this.railT = 0;
      this.railTime = 0;
      this.railQuarters = 0;
      this.railHops = [];
      this.groundGrip = 1;

      this._n = new THREE.Vector3();
      this._f = new THREE.Vector3();
      this._r = new THREE.Vector3();
      this.sprayRate = 0;
      this.lastImpact = 0;
    }

    reset(x, z, heading) {
      const f = this.field;
      this.pos.set(x, f.heightAt(x, z) + 0.05, z);
      this.vel.set(0, 0, 0);
      this.heading = heading;
      this.grounded = true; this.crashed = false; this.crashTimer = 0;
      this.clearAir();
      this.airTime = 0; this.airHeight = 0;
      this.stance = 1; this.charge = 0; this.crouch = 0;
      this.onRail = null;
      this.pressing = false; this.pressTime = 0; this.pressTurn = 0; this.pressCooldown = 0;
      this.pressLean = 0;
    }

    clearAir() {
      this.spin = this.flip = this.roll = 0;
      this.spinRate = this.flipRate = this.rollRate = 0;
      this.axis = null;
      this.chilling = false;
      this.popBoost = 1;
      this.grabNames = [];
      this.grabHold = 0;
      this.grabTotal = 0;
      this._grabTimers.MUTE = this._grabTimers.TAIL = this._grabTimers.JAPAN = 0;
    }

    /**
     * The direction the skis travel, flattened to the slope plane. Twin-tips
     * are symmetric, so riding switch this is the heading reversed — without
     * the stance factor, switch riding reads as sliding backwards and gets
     * clamped to a crawl.
     */
    skiFrame(n) {
      const f = this._f.set(Math.sin(this.heading) * this.stance, 0,
        Math.cos(this.heading) * this.stance);
      f.addScaledVector(n, -f.dot(n)).normalize();
      const r = this._r.crossVectors(n, f).normalize();
      return { f, r };
    }

    update(dt, input, world) {
      if (this.pressCooldown > 0) this.pressCooldown -= dt;

      if (this.crashed) { this.crashStep(dt, world); return; }
      if (this.onRail) { this.updateRail(dt, input, world); return; }

      const f = this.field;
      const groundY = f.heightAt(this.pos.x, this.pos.z);
      const n = f.normalAt(this.pos.x, this.pos.z, this._n);

      if (this.grounded) this.groundStep(dt, input, groundY, n, world);
      else this.airStep(dt, input, groundY, n, world);

      this.speed = this.vel.length();
    }

    crashStep(dt, world) {
      this.crashTimer -= dt;
      this.vel.multiplyScalar(Math.exp(-2.6 * dt));
      this.vel.y -= G * dt;
      this.pos.addScaledVector(this.vel, dt);
      const hg = this.field.heightAt(this.pos.x, this.pos.z);
      if (this.pos.y < hg) { this.pos.y = hg; this.vel.y = 0; this.vel.multiplyScalar(0.7); }
      this.speed = this.vel.length();
      if (this.crashTimer <= 0) {
        this.crashed = false;
        this.grounded = true;
        this.onRail = null;
        this.stance = 1;
        this.charge = 0; this.crouch = 0; this.edge = 0;
        this.pressing = false; this.pressTime = 0; this.pressTurn = 0; this.pressLean = 0;
        this.clearAir();
        this.pos.y = this.field.heightAt(this.pos.x, this.pos.z);
        const fl = this.field.fallLine(this.pos.x, this.pos.z);
        if (fl.x || fl.z) {
          this.heading = Math.atan2(fl.x, fl.z);
          this.vel.set(fl.x * 2.2, 0, fl.z * 2.2);
        } else this.vel.set(0, 0, 0);
        this.field.normalAt(this.pos.x, this.pos.z, this.lastGroundNormal);
        if (world && world.onRecover) world.onRecover(this);
      }
    }

    /* ---------------- on snow ---------------- */
    groundStep(dt, input, groundY, n, world) {
      const { f, r } = this.skiFrame(n);
      const v = this.vel;
      const spd = Math.hypot(v.x, v.z);
      this.onFeature = this.field.onFeature(this.pos.x, this.pos.z);
      this.sinceLand += dt;

      // --- the butter press -----------------------------------------
      this.butterStep(dt, input, spd, world);

      // --- steering -------------------------------------------------
      /* A carved turn is a circle the edge cuts into the hill, and its
         radius is v^2 / (g tan lean) - so the rate you can swing the skis
         round FALLS as you speed up. A flat turn rate does the opposite of
         what skiing does, and it feeds back on itself: turning scrubs
         speed, slowing lets you turn harder, which scrubs more, until you
         are pirouetting on the spot. Measured, the old curve swung 191
         deg/s on a 0 m radius and took 31 km/h down to 4 in three seconds,
         which is most of what made this feel like driving a shopping
         trolley rather than skiing.

         Below a walking pace there is no carve at all - the skis just
         pivot underfoot - so that gets its own term. */
      /* On a keyboard the input is only ever fully on or fully off, so
         without this every turn would be a full-lean turn and there would
         be no such thing as a long easy arc. The edge rolls in over about
         a third of a second instead, the way a real one does, which is
         what gives a key press its range: tap for a drift, hold for the
         full bite. A stick just drives it straight. */
      this.edge = damp(this.edge, this.pressing ? 0 : input.turn, EDGE_RATE, dt);
      const lean = clamp(Math.abs(this.edge), 0, 1);
      const tanLean = Math.tan(lean * MAX_LEAN);
      const aLat = Math.min(G * tanLean, A_HOLD);
      const carveW = lean > 0.01 && spd > 0.5 ? Math.min(aLat / spd, MAX_YAW) : 0;
      // at a walking pace there is no arc to cut; the skis just pivot, and
      // a pivot is a skid, which is how you shed speed when it is slow
      const pivotW = lerp(PIVOT_RATE, 0, clamp(spd / 7.5, 0, 1)) * lean;
      const sgn = Math.sign(this.edge) * this.stance;
      const steer = this.pressing ? 0 : sgn * (carveW + pivotW);
      this.heading += steer * dt;

      /* And the velocity turns WITH the carve. This is the whole thing:
         a centripetal force does no work, so an edge redirects momentum
         rather than consuming it. The old model rotated the heading and
         then let the grip term annihilate whatever sideways velocity that
         produced, which is a momentum sink - measured, a hard carve cost
         96% of your speed in two and a half seconds and the model fell
         into a spiral, because going slower let you turn harder, which
         cost more again. Only the carve rotates the velocity; the pivot
         deliberately does not, so pivoting the skis across your line
         still skids and still scrubs, which is what it should do. */
      if (!this.pressing && carveW > 1e-4 && spd > 0.5) {
        rotateAbout(v, n, sgn * carveW * dt);
      }

      // --- forces along the slope ----------------------------------
      const gDotN = -G * n.y;
      const ax = -n.x * gDotN, ay = -G - n.y * gDotN, az = -n.z * gDotN;
      v.x += ax * dt; v.y += ay * dt; v.z += az * dt;

      let vF = v.dot(f), vR = v.dot(r);

      const braking = this.pressing ? 0 : input.brake;
      const gripBase = lerp(7.4, 2.4, braking) * this.groundGrip;
      const grip = gripBase * lerp(0.72, 1.3, Math.abs(this.edge));
      const vRafter = vR * Math.exp(-grip * dt);
      const scrub = Math.abs(vR - vRafter);
      this.carveQuality = clamp(1 - Math.abs(vR) / 7, 0, 1);
      this.sprayRate = clamp(scrub * 2.3 + braking * spd * 0.22, 0, 40);
      vR = vRafter;

      const tuck = this.pressing ? 0 : input.tuck;
      const aero = lerp(0.0105, 0.0047, tuck);
      const snow = lerp(0.95, 0.55, tuck) +
        (1 - this.field.groomAt(this.pos.x, this.pos.z)) * 0.85 +
        (this.pressing ? 0.9 : 0);
      /* A hockey stop throws the skis across the hill and the edges plough
         snow, which is a far bigger force than any of the rolling drag
         above - and it has to beat gravity outright or the brake does
         nothing on a pitch. The old number gave 2.6 m/s2 against the 3.4
         that a 20 degree slope pulls with, so holding the brake still
         accelerated you: measured, 50 km/h down to 10 took thirty
         seconds. It scales with speed because a faster skid moves more
         snow. */
      const brakeA = braking * (BRAKE_BASE + BRAKE_V * spd);
      /* Turning costs speed - the edge has to push snow sideways to bend
         the line - but it is a bite, not a brake. Most of what the old
         model lost was not this at all: rotating the heading that fast
         threw the velocity sideways where the grip term deleted it. */
      const carveDrag = carveW * spd * 0.16 + scrub * 1.15;
      const resist = (snow * 0.35 + aero * vF * vF + carveDrag + brakeA) * dt;
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), resist);
      if (vF < 0 && !braking) vF = Math.max(vF, -4);

      v.copy(f).multiplyScalar(vF).addScaledVector(r, vR);
      v.addScaledVector(n, Math.min(0, this.vel.dot(n)));

      // --- charge & pop --------------------------------------------
      if (input.jump) this.charge = clamp(this.charge + dt * 1.9, 0, 1);
      this.crouch = damp(this.crouch, this.charge, 14, dt);

      // --- integrate -----------------------------------------------
      this.pos.addScaledVector(v, dt);
      const newGround = this.field.heightAt(this.pos.x, this.pos.z);
      const drop = this.pos.y - newGround;
      if (drop > 0.42) {
        this.launch(input, n, world);
      } else {
        this.pos.y = newGround;
        const nn = this.field.normalAt(this.pos.x, this.pos.z, this._n);
        const into = v.dot(nn);
        if (into < 0) v.addScaledVector(nn, -into);
        this.lastGroundNormal.copy(nn);
        if (!input.jump && this.charge > 0.04) this.launch(input, nn, world, true);
      }
      if (!input.jump) this.charge = 0;
    }

    /**
     * Nose and tail butters. K arms the press (K + S takes the tail);
     * the ski end bites, A/D drives the pivot, and the press is live for
     * up to a second and a half. Let go early to rebound off the flex.
     */
    butterStep(dt, input, spd, world) {
      if (this.pressing) {
        this.pressTime += dt;
        // the pivot is driven by the carve input, plus a little drift left
        // over from whatever spin you carried into the contact
        this.pressDrift = damp(this.pressDrift, 0, 2.4, dt);
        const pivot = input.turn * PRESS_TURN_RATE * this.pressSide + this.pressDrift;
        this.pressTurn += pivot * dt;
        this.heading += pivot * dt;
        this.pressLean = damp(this.pressLean, this.pressSide, 9, dt);
        if (!input.butter || this.pressTime >= PRESS_MAX || spd < 1.4) {
          this.releasePress(world);
        }
        return;
      }
      this.pressLean = damp(this.pressLean, 0, 8, dt);
      if (input.butter && this.pressCooldown <= 0 && spd > 2.2 && !this.onRail) {
        // Coming straight out of the air, the press only loads if the ski end
        // actually bit: too little impact and nothing happens, too much and
        // the flex blows through and the press is gone.
        if (this.sinceLand < 0.3) {
          if (this.lastImpact < 0.6) return;
          if (this.lastImpact > 14) { this.pressCooldown = PRESS_COOLDOWN; return; }
        }
        this.pressing = true;
        this.pressSide = input.flip > 0.3 ? -1 : 1;   // K + S = tail
        this.pressTime = 0;
        this.pressTurn = 0;
        this.pressDrift = this.sinceLand < 0.6
          ? clamp(this.driftSeed * 0.22, -1.6, 1.6) : 0;
        if (world && world.onPressStart) world.onPressStart(this);
      }
    }

    releasePress(world) {
      const t = this.pressTime;
      const halfTurns = Math.round(Math.abs(this.pressTurn) / Math.PI);
      this.pressing = false;
      this.pressTime = 0;
      this.pressCooldown = PRESS_COOLDOWN;
      const turned = this.pressTurn;
      this.pressTurn = 0;
      if (t >= PRESS_MIN && world && world.onButter) {
        world.onButter({ seconds: t, halfTurns, side: this.pressSide, turned }, this);
      }
      // rebound off the flex
      if (t < PRESS_MAX) this.vel.y += lerp(0.4, 1.9, clamp(t / PRESS_MAX, 0, 1));
    }

    launch(input, n, world, ollie = false) {
      if (this.pressing) this.releasePress(world);
      this.grounded = false;
      this.airTime = 0;
      this.takeoffY = this.pos.y;
      this.airHeight = 0;
      this.switchTakeoff = this.stance < 0;
      this.offFeature = !!this.onFeature;
      this.clearAir();
      this.popBoost = 1 + this.charge * 0.5;          // a charged pop spins faster
      if (ollie || this.charge > 0.02) {
        const pop = 2.2 + this.charge * 6.4;
        this.vel.addScaledVector(n, pop);
        if (world && world.onPop) world.onPop(this.pos, this.charge);
      }
      this.charge = 0;
      if (world && world.onTakeoff) world.onTakeoff(this);
    }

    /* ---------------- in the air ---------------- */
    airStep(dt, input, groundY, n, world) {
      const v = this.vel;
      this.airTime += dt;
      this.airHeight = Math.max(this.airHeight, this.pos.y - groundY);

      this.grabStep(dt, input);

      // --- the axis is set at the lip -------------------------------
      if (this.airTime <= LIP) {
        if (input.chill) this.chilling = true;
        if (Math.abs(input.turn) > 0.4) {
          if (Math.abs(input.roll) > 0.4) this.axis = 'flatspin';
          else if (input.flip > 0.4) this.axis = 'cork';
          else if (input.flip < -0.4) this.axis = 'bio';
        }
      }

      // arms out on a chill air: everything turns at half speed
      const style = this.chilling ? 0.5 : 1;
      // a grab pulls you in, so you come round faster. A chill air set at the
      // lip keeps the arms out, and a grab does not speed that up.
      const held = (input.grabShift ? 1 : 0) + (input.grabQ ? 1 : 0) + (input.grabE ? 1 : 0);
      const tucked = this.chilling ? 1 : 1 + 0.16 * Math.min(2, held);
      const boost = this.popBoost * style * tucked;

      const spinTarget = input.turn * 10.5 * boost;
      this.spinRate = damp(this.spinRate, spinTarget, input.turn ? 6.5 : 10.5, dt);
      this.spin += this.spinRate * dt;
      this.heading += this.spinRate * dt;

      if (this.axis === 'cork' || this.axis === 'bio') {
        // the axis is tilted: the body goes over as it comes round
        const sign = this.axis === 'cork' ? 1 : -1;
        this.flipRate = Math.abs(this.spinRate) * OVER_PER_TURN * sign;
        this.flip += this.flipRate * dt;
        // a spin added later only tilts the flip further
        this.rollRate = damp(this.rollRate, input.roll * 3.0 * boost, 6, dt);
        this.roll += this.rollRate * dt;
      } else if (this.axis === 'flatspin') {
        const sign = Math.sign(input.roll || this.rollRate || 1);
        this.rollRate = Math.abs(this.spinRate) * OVER_PER_TURN * sign;
        this.roll += this.rollRate * dt;
        this.flipRate = damp(this.flipRate, input.flip * 3.0 * boost, 6, dt);
        this.flip += this.flipRate * dt;
      } else {
        this.flipRate = damp(this.flipRate, input.flip * 7.6 * boost, input.flip ? 6.0 : 9.5, dt);
        this.flip += this.flipRate * dt;
        this.rollRate = damp(this.rollRate, input.roll * 7.0 * boost, input.roll ? 6.0 : 9.5, dt);
        this.roll += this.rollRate * dt;
      }

      v.y -= G * dt;
      const drag = 0.0021;
      const sp = v.length();
      v.multiplyScalar(1 - Math.min(0.6, drag * sp * dt * 60) * dt);
      this.pos.addScaledVector(v, dt);

      const gy = this.field.heightAt(this.pos.x, this.pos.z);

      // --- spotting the landing -------------------------------------
      // A rider picks the snow up out of the corner of their eye and pulls
      // out of the rotation. Once the sticks are released and the snow is
      // close, the body comes back over the skis and the skis come back to
      // the line of travel. Without this an off-axis trick could only ever
      // be landed by nailing the flip to the degree.
      const toGround = this.pos.y - gy;
      if (toGround < 8) {
        const near = clamp(1 - toGround / 8, 0, 1);

        // body back upright: pull the flip and roll to the nearest full turn
        if (Math.abs(input.flip) < 0.4 && Math.abs(input.turn) < 0.4) {
          const want = Math.round(this.flip / TAU) * TAU;
          this.flip += (want - this.flip) * clamp(near * 4.2 * dt, 0, 1);
        }
        if (Math.abs(input.roll) < 0.4 && Math.abs(input.turn) < 0.4) {
          const wantR = Math.round(this.roll / TAU) * TAU;
          this.roll += (wantR - this.roll) * clamp(near * 4.2 * dt, 0, 1);
        }

        // skis back to the line of travel, forwards or switch
        if (Math.abs(this.spinRate) < 1.6 && Math.hypot(v.x, v.z) > 1.2) {
          const travel = Math.atan2(v.x, v.z);
          const dF = angDelta(this.heading, travel);
          const dS = angDelta(this.heading, travel + Math.PI);
          const best = Math.abs(dF) < Math.abs(dS) ? dF : dS;
          this.heading += best * near * 5.5 * dt;
        }
      }
      if (this.pos.y <= gy) {
        this.pos.y = gy;
        this.land(world, input);
      }
    }

    /** A grab counts once it is held a quarter second. Three to carry. */
    grabStep(dt, input) {
      const t = this._grabTimers;
      const on = { MUTE: input.grabShift, TAIL: input.grabQ, JAPAN: input.grabE };
      for (const name of ['MUTE', 'TAIL', 'JAPAN']) {
        if (!on[name]) { t[name] = 0; continue; }
        t[name] += dt;
        this.grabTotal += dt;
        if (t[name] > this.grabHold) this.grabHold = t[name];
        if (t[name] >= 0.25 && this.grabNames.indexOf(name) < 0 && this.grabNames.length < 3) {
          this.grabNames.push(name);
        }
      }
    }

    /** returns a landing report; the judge turns it into a score */
    land(world, input, context) {
      const f = this.field;
      const n = f.normalAt(this.pos.x, this.pos.z, this._n);
      this.lastGroundNormal.copy(n);

      const impact = Math.max(0, -this.vel.dot(n));
      this.lastImpact = impact;

      // how level is the body relative to the slope it is meeting?
      const flipErr = Math.abs(angDelta(this.flip, Math.round(this.flip / TAU) * TAU));
      const rollErr = Math.abs(angDelta(this.roll, Math.round(this.roll / TAU) * TAU));
      const upright = clamp(1 - (flipErr / (62 * DEG)) - (rollErr / (74 * DEG)), 0, 1);

      // is the body pointing along the line of travel (or exactly backwards)?
      const vh = Math.hypot(this.vel.x, this.vel.z);
      let landAngle = 0, align = 1, nowSwitch = false;
      if (vh > 1.2) {
        const travel = Math.atan2(this.vel.x, this.vel.z);
        const d = Math.abs(angDelta(this.heading, travel));
        const dSwitch = Math.abs(angDelta(this.heading + Math.PI, travel));
        nowSwitch = dSwitch < d;
        landAngle = Math.min(d, dSwitch);
        align = clamp(1 - landAngle / (80 * DEG), 0, 1);
      }

      const report = {
        spin: this.spin, flip: this.flip, roll: this.roll, axis: this.axis,
        airTime: this.airTime, airHeight: this.airHeight, offFeature: this.offFeature,
        switchTakeoff: this.switchTakeoff, switchLanding: nowSwitch,
        grabs: this.grabNames.slice(), grabHold: this.grabHold, grabTotal: this.grabTotal,
        chill: this.chilling, context: context || 'air',
        upright, align, landAngle, impact,
        quality: Math.min(upright, align),
      };

      const survivable = upright > 0.26 && align > 0.2 && impact < 26;
      this.grounded = true;
      this.stance = nowSwitch ? -1 : 1;
      if (nowSwitch) this.heading = Math.atan2(this.vel.x, this.vel.z) + Math.PI;
      this.sinceLand = 0;
      this.driftSeed = this.spinRate;
      this.clearAir();

      if (!survivable) {
        report.crashed = true;
        this.crash(world);
      } else {
        const keep = lerp(0.72, 0.985, report.quality);
        this.vel.multiplyScalar(keep);
        const into = this.vel.dot(n);
        if (into < 0) this.vel.addScaledVector(n, -into);
      }
      if (world && world.onLand) world.onLand(report, this);
      return report;
    }

    crash(world) {
      this.crashed = true;
      this.crashTimer = 1.5;
      this.pressing = false;
      this.vel.multiplyScalar(0.42);
      this.vel.y += 2.2;
      if (world && world.onCrash) world.onCrash(this);
    }

    /* ---------------- rails ---------------- */
    enterRail(rail, world) {
      const report = this.grounded ? null : this.railLanding('onto');
      this.onRail = rail;
      this.grounded = false;
      this.pressing = false;
      const d = rail.dir;
      const along = this.vel.x * d.x + this.vel.z * d.z;
      this.railDir = along >= 0 ? 1 : -1;
      this.railSpeed = Math.abs(along);
      const rel = (this.pos.x - rail.a.x) * d.x + (this.pos.z - rail.a.z) * d.z;
      this.railT = clamp(rel, 0, rail.length);
      this.railTime = 0;
      this.railQuarters = 0;
      this.railSwivel = 0;
      this.railHops = [];
      this.clearAir();
      if (world && world.onRailOn) world.onRailOn(rail, this, report);
    }

    /** the air that put the rider onto the bar is a trick of its own */
    railLanding(context) {
      return {
        spin: this.spin, flip: this.flip, roll: this.roll, axis: this.axis,
        airTime: this.airTime, airHeight: this.airHeight, offFeature: true,
        switchTakeoff: this.switchTakeoff, switchLanding: false,
        grabs: this.grabNames.slice(), grabHold: this.grabHold, grabTotal: this.grabTotal,
        context, upright: 1, align: 1, landAngle: 0, impact: 0, quality: 1,
      };
    }

    updateRail(dt, input, world) {
      const rail = this.onRail;
      const d = rail.dir;
      this.railTime += dt;
      this.railSpeed = Math.max(2, this.railSpeed - 2.6 * dt);
      this.railT += this.railSpeed * this.railDir * dt;

      // swivel on the bar: every quarter turn is worth something
      const sw = input.turn * 5.2 * dt;
      this.railSwivel += sw;
      this.heading += sw;
      const q = Math.floor(Math.abs(this.railSwivel) / (Math.PI / 2));
      if (q > this.railQuarters) {
        const gained = q - this.railQuarters;
        this.railQuarters = q;
        if (world && world.onRailSwap) world.onRailSwap(gained, this);
      }

      const t = clamp(this.railT, 0, rail.length);
      const ft2 = t / rail.length;
      this.pos.x = rail.a.x + d.x * t;
      this.pos.z = rail.a.z + d.z * t;
      // a down-rail or a kink has a different deck height at each end
      this.pos.y = lerp(rail.a.y, rail.b.y, ft2) +
        (rail.topB != null ? lerp(rail.top, rail.topB, ft2) : rail.top);
      this.vel.set(d.x * this.railSpeed * this.railDir, 0, d.z * this.railSpeed * this.railDir);
      this.speed = this.railSpeed;

      const ended = this.railT <= 0 || this.railT >= rail.length;
      if (ended || input.jump) {
        const swivelRate = input.turn * 5.2;    // rotation continues off the end
        this.onRail = null;
        this.grounded = false;
        this.airTime = 0;
        this.takeoffY = this.pos.y;
        this.offFeature = true;
        this.switchTakeoff = this.stance < 0;
        this.clearAir();
        this.spinRate = swivelRate;
        this.vel.y = input.jump ? 4.4 : 2.6;
        if (world && world.onRailOff) {
          world.onRailOff(rail, { seconds: this.railTime, quarters: this.railQuarters }, this);
        }
      }
    }
  }

  C7.Skier = Skier;
  C7.PHYS = { LIP, OVER_PER_TURN, PRESS_MAX, PRESS_MIN, PRESS_COOLDOWN };
})(window.C7);
