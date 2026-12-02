/* ============================================================
   Cork7 AZ — skier physics
   Ground: carve/skid model on the heightfield. Air: free body with
   spin / flip / cork-tilt integrated from input.
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, damp, DEG, TAU, angDelta } = U;

  const G = 9.81;

  class Skier {
    constructor(field) {
      this.field = field;
      this.pos = new THREE.Vector3();
      this.vel = new THREE.Vector3();
      this.heading = 0;             // yaw of the skis, radians
      this.grounded = true;
      this.crashed = false;
      this.crashTimer = 0;

      // body orientation while airborne
      this.spin = 0;                // accumulated yaw, radians (signed)
      this.flip = 0;                // accumulated pitch, radians (signed)
      this.tilt = 0;                // cork axis tilt, radians
      this.maxTilt = 0;
      this.spinRate = 0;
      this.flipRate = 0;

      this.airTime = 0;
      this.airHeight = 0;
      this.takeoffY = 0;
      this.switchTakeoff = false;
      this.lastGroundNormal = new THREE.Vector3(0, 1, 0);

      // ride stance: +1 regular, -1 switch (skiing backwards)
      this.stance = 1;

      this.charge = 0;              // jump pre-load, 0..1
      this.crouch = 0;              // visual compression
      this.edge = 0;                // -1..1 current edge angle
      this.carveQuality = 0;        // 0 skid .. 1 clean carve
      this.speed = 0;
      this.onRail = null;
      this.railT = 0;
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
      this.spin = this.flip = this.tilt = this.maxTilt = 0;
      this.spinRate = this.flipRate = 0;
      this.airTime = 0; this.airHeight = 0;
      this.stance = 1; this.charge = 0; this.crouch = 0;
      this.onRail = null;
    }

    /** direction the skis point, flattened to the slope plane */
    skiFrame(n) {
      const f = this._f.set(Math.sin(this.heading), 0, Math.cos(this.heading));
      f.addScaledVector(n, -f.dot(n)).normalize();
      const r = this._r.crossVectors(n, f).normalize();
      return { f, r };
    }

    update(dt, input, world) {
      if (this.crashed) {
        this.crashTimer -= dt;
        this.vel.multiplyScalar(Math.exp(-2.6 * dt));
        this.vel.y -= G * dt;
        this.pos.addScaledVector(this.vel, dt);
        const hg = this.field.heightAt(this.pos.x, this.pos.z);
        if (this.pos.y < hg) { this.pos.y = hg; this.vel.y = 0; this.vel.multiplyScalar(0.7); }
        this.speed = this.vel.length();
        // get up, point downhill, push off again
        if (this.crashTimer <= 0) {
          this.crashed = false;
          this.grounded = true;
          this.onRail = null;
          this.stance = 1;
          this.charge = 0; this.crouch = 0; this.edge = 0;
          this.spin = this.flip = this.tilt = this.maxTilt = 0;
          this.spinRate = this.flipRate = 0;
          this.pos.y = this.field.heightAt(this.pos.x, this.pos.z);
          const fl = this.field.fallLine(this.pos.x, this.pos.z);
          if (fl.x || fl.z) {
            this.heading = Math.atan2(fl.x, fl.z);
            this.vel.set(fl.x * 2.2, 0, fl.z * 2.2);
          } else {
            this.vel.set(0, 0, 0);
          }
          this.field.normalAt(this.pos.x, this.pos.z, this.lastGroundNormal);
          if (world && world.onRecover) world.onRecover(this);
        }
        return;
      }

      if (this.onRail) { this.updateRail(dt, input, world); return; }

      const f = this.field;
      const groundY = f.heightAt(this.pos.x, this.pos.z);
      const n = f.normalAt(this.pos.x, this.pos.z, this._n);

      if (this.grounded) this.groundStep(dt, input, groundY, n, world);
      else this.airStep(dt, input, groundY, n, world);

      this.speed = this.vel.length();
    }

    /* ---------------- on snow ---------------- */
    groundStep(dt, input, groundY, n, world) {
      const { f, r } = this.skiFrame(n);
      const v = this.vel;

      // --- steering -------------------------------------------------
      const spd = Math.hypot(v.x, v.z);
      // agility falls off with speed: long arcs at mach, quick pivots when slow
      const agility = lerp(3.4, 1.15, clamp(spd / 26, 0, 1));
      const steer = input.turn * agility * this.stance;
      this.heading += steer * dt;
      this.edge = damp(this.edge, input.turn, 11, dt);

      // --- forces along the slope ----------------------------------
      // gravity projected onto the surface
      const gDotN = -G * n.y;
      const ax = -n.x * gDotN, ay = -G - n.y * gDotN, az = -n.z * gDotN;
      v.x += ax * dt; v.y += ay * dt; v.z += az * dt;

      // decompose into ski-aligned components
      let vF = v.dot(f), vR = v.dot(r);

      // edge grip: how hard the ski resists sliding sideways.
      // braking (S) deliberately breaks the edge free into a skid.
      const braking = input.brake;
      const gripBase = lerp(9.5, 2.6, braking) * this.groundGrip;
      const edgeLoad = Math.abs(this.edge);
      const grip = gripBase * lerp(0.72, 1.3, edgeLoad);
      const vRafter = vR * Math.exp(-grip * dt);
      const scrub = Math.abs(vR - vRafter);
      this.carveQuality = clamp(1 - Math.abs(vR) / 7, 0, 1);
      this.sprayRate = clamp(scrub * 2.3 + braking * spd * 0.22, 0, 40);
      vR = vRafter;

      // forward resistance: snow drag + aero. tuck (W) cheats the wind.
      const tuck = input.tuck;
      const aero = lerp(0.0036, 0.0016, tuck);
      const snow = lerp(0.95, 0.55, tuck) + braking * 7.5 + (1 - this.field.groomAt(this.pos.x, this.pos.z)) * 0.85;
      const resist = (snow * 0.35 + aero * vF * vF) * dt;
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), resist);
      if (vF < 0 && !braking) vF = Math.max(vF, -4);

      v.copy(f).multiplyScalar(vF).addScaledVector(r, vR);
      // keep a little normal velocity so rollovers launch naturally
      v.addScaledVector(n, Math.min(0, this.vel.dot(n)));

      // --- charge & pop --------------------------------------------
      if (input.jump) this.charge = clamp(this.charge + dt * 1.9, 0, 1);
      this.crouch = damp(this.crouch, this.charge, 14, dt);

      // --- integrate -----------------------------------------------
      this.pos.addScaledVector(v, dt);
      const newGround = this.field.heightAt(this.pos.x, this.pos.z);

      // terrain falling away faster than the skier = natural takeoff
      const drop = this.pos.y - newGround;
      if (drop > 0.42) {
        this.launch(input, n, world);
      } else {
        this.pos.y = newGround;
        const nn = this.field.normalAt(this.pos.x, this.pos.z, this._n);
        // project velocity back onto the new surface
        const into = v.dot(nn);
        if (into < 0) v.addScaledVector(nn, -into);
        this.lastGroundNormal.copy(nn);

        // released pop while still on snow = ollie
        if (!input.jump && this.charge > 0.04) this.launch(input, nn, world, true);
      }
      if (!input.jump) this.charge = 0;
    }

    launch(input, n, world, ollie = false) {
      this.grounded = false;
      this.airTime = 0;
      this.takeoffY = this.pos.y;
      this.airHeight = 0;
      this.switchTakeoff = this.stance < 0;
      this.spin = 0; this.flip = 0; this.tilt = 0; this.maxTilt = 0;
      this.spinRate = 0; this.flipRate = 0;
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

      // spin: A/D. flip: W/S. holding both tilts the axis -> cork.
      const spinTarget = input.turn * 10.5;
      const flipTarget = input.flip * 7.6;
      this.spinRate = damp(this.spinRate, spinTarget, input.turn ? 6.5 : 10.5, dt);
      this.flipRate = damp(this.flipRate, flipTarget, input.flip ? 6.0 : 9.5, dt);

      this.spin += this.spinRate * dt;
      this.flip += this.flipRate * dt;

      // cork tilt grows while spin and flip are driven together
      const combo = Math.min(Math.abs(this.spinRate) / 8, 1) * Math.min(Math.abs(this.flipRate) / 5.5, 1);
      const tiltTarget = combo * 58 * DEG * Math.sign(this.spinRate || 1);
      this.tilt = damp(this.tilt, tiltTarget, 4.2, dt);
      this.maxTilt = Math.max(this.maxTilt, Math.abs(this.tilt));

      // the skis follow the spin so the landing check means something
      this.heading += this.spinRate * dt;

      v.y -= G * dt;
      const drag = 0.0021;
      const sp = v.length();
      v.multiplyScalar(1 - Math.min(0.6, drag * sp * dt * 60) * dt);
      this.pos.addScaledVector(v, dt);

      const gy = this.field.heightAt(this.pos.x, this.pos.z);

      // Landing assist: once the rider stops driving the spin and the snow is
      // close, ease the skis toward the nearest clean angle. Keeps a slightly
      // long rotation from turning into an unfair bail.
      if (Math.abs(this.spinRate) < 1.6 && Math.hypot(v.x, v.z) > 1.2) {
        const toGround = this.pos.y - gy;
        if (toGround < 7) {
          const travel = Math.atan2(v.x, v.z);
          const dF = angDelta(this.heading, travel);
          const dS = angDelta(this.heading, travel + Math.PI);
          const best = Math.abs(dF) < Math.abs(dS) ? dF : dS;
          this.heading += best * clamp(1 - toGround / 7, 0, 1) * 5.5 * dt;
        }
      }
      if (this.pos.y <= gy) {
        this.pos.y = gy;
        this.land(world, input);
      }
    }

    /** returns a landing report; the trick system turns it into a score */
    land(world, input) {
      const f = this.field;
      const n = f.normalAt(this.pos.x, this.pos.z, this._n);
      this.lastGroundNormal.copy(n);

      const impact = Math.max(0, -this.vel.dot(n));
      this.lastImpact = impact;

      // how level is the body relative to the slope it is meeting?
      const flipErr = Math.abs(angDelta(this.flip, Math.round(this.flip / TAU) * TAU));
      const tiltErr = Math.abs(this.tilt);
      const upright = clamp(1 - (flipErr / (62 * DEG)) - (tiltErr / (74 * DEG)), 0, 1);

      // is the body pointing along the direction of travel (or exactly backwards)?
      const vh = Math.hypot(this.vel.x, this.vel.z);
      let align = 1, nowSwitch = false;
      if (vh > 1.2) {
        const travel = Math.atan2(this.vel.x, this.vel.z);
        const d = Math.abs(angDelta(this.heading, travel));
        const dSwitch = Math.abs(angDelta(this.heading + Math.PI, travel));
        nowSwitch = dSwitch < d;
        const err = Math.min(d, dSwitch);
        align = clamp(1 - err / (80 * DEG), 0, 1);
      }

      const report = {
        spin: this.spin, flip: this.flip, maxTilt: this.maxTilt,
        airTime: this.airTime, airHeight: this.airHeight,
        switchTakeoff: this.switchTakeoff, switchLanding: nowSwitch,
        upright, align, impact,
        quality: Math.min(upright, align),
      };

      const survivable = upright > 0.26 && align > 0.2 && impact < 26;
      this.grounded = true;
      this.spinRate = this.flipRate = 0;
      this.flip = 0; this.tilt = 0; this.spin = 0;
      this.stance = nowSwitch ? -1 : 1;
      if (nowSwitch) this.heading = Math.atan2(this.vel.x, this.vel.z) + Math.PI;

      if (!survivable) {
        report.crashed = true;
        this.crash(world);
      } else {
        // absorb the landing: scrub some speed, more for a sloppy one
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
      this.vel.multiplyScalar(0.42);
      this.vel.y += 2.2;
      if (world && world.onCrash) world.onCrash(this);
    }

    /* ---------------- rails ---------------- */
    enterRail(rail, world) {
      this.onRail = rail;
      this.grounded = false;
      const d = rail.dir;
      const along = this.vel.x * d.x + this.vel.z * d.z;
      this.railDir = along >= 0 ? 1 : -1;
      this.railSpeed = Math.abs(along);
      const rel = (this.pos.x - rail.a.x) * d.x + (this.pos.z - rail.a.z) * d.z;
      this.railT = clamp(rel, 0, rail.length);
      this.railSpin = 0;
      this.railStart = this.spin;
      if (world && world.onRailOn) world.onRailOn(rail, this);
    }

    updateRail(dt, input, world) {
      const rail = this.onRail;
      const d = rail.dir;
      this.railSpeed = Math.max(2, this.railSpeed - 2.6 * dt);
      this.railT += this.railSpeed * this.railDir * dt;
      // let the rider swivel on the rail
      this.railSpin += input.turn * 5.2 * dt;
      this.heading += input.turn * 5.2 * dt;

      const t = clamp(this.railT, 0, rail.length);
      this.pos.x = rail.a.x + d.x * t;
      this.pos.z = rail.a.z + d.z * t;
      this.pos.y = lerp(rail.a.y, rail.b.y, t / rail.length) + rail.top;
      this.vel.set(d.x * this.railSpeed * this.railDir, 0, d.z * this.railSpeed * this.railDir);
      this.speed = this.railSpeed;

      if (this.railT <= 0 || this.railT >= rail.length || input.jump) {
        const spun = this.railSpin;
        this.onRail = null;
        this.grounded = false;
        this.airTime = 0;
        this.takeoffY = this.pos.y;
        this.spin = 0; this.flip = 0; this.tilt = 0; this.maxTilt = 0;
        this.vel.y = 2.6;
        if (world && world.onRailOff) world.onRailOff(rail, spun, this);
      }
    }
  }

  C7.Skier = Skier;
})(window.C7);
