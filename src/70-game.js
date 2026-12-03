/* ============================================================
   Cork7 AZ — game orchestration
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, damp, ft, toFt, DEG, TAU } = U;
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const AXIS_Y = new THREE.Vector3(0, 1, 0);
  const AXIS_Z = new THREE.Vector3(0, 0, 1);

  class Game {
    constructor(canvas, ui) {
      this.canvas = canvas;
      this.ui = ui;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      this.renderer.setClearColor(0xdbe4ec);
      // Everything standing on the snow throws a shadow onto it. The terrain
      // does not cast: its own long shadows are baked into the mesh, and
      // pushing 300,000 posts through a shadow pass every frame would buy
      // nothing but a lower frame rate.
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      /* No filmic curve. ACES is built to roll highlights off gently, and
         on a snowfield that is precisely the wrong thing: the whole scene
         lives in the top third of the range, so the shoulder crushes a
         three-to-one lighting ratio down to about five percent of output
         and the mountain renders as poured plaster. Measured on the same
         frame, dropping it more than doubles the large-scale contrast. */
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1;
      this.camera = new THREE.PerspectiveCamera(64, 1, 0.5, 9000);
      this.input = new C7.Input(canvas);
      this.audio = new C7.Audio();
      this.book = new C7.tricks.Scorebook();
      this.hud = new C7.Hud(ui.hud);
      this.state = 'menu';
      this.paused = false;
      this.camPos = new THREE.Vector3();
      this.camAim = new THREE.Vector3();
      this.riding = null;
      this.clock = 0;
      this.runTime = 0;
      this.distanceLeft = 0;
      this.stillTime = 0;
      this._tmpV = new THREE.Vector3();
      this._q1 = new THREE.Quaternion();
      this._q2 = new THREE.Quaternion();
      this._q3 = new THREE.Quaternion();
      this._m = new THREE.Matrix4();
      this.bestByMap = {};
      addEventListener('resize', () => this.resize());
    }

    resize() {
      const w = this.canvas.clientWidth || innerWidth;
      const h = this.canvas.clientHeight || innerHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    }

    /* ---------------- map loading ---------------- */
    loadMap(id) {
      const def = C7.maps[id];
      this.mapId = id;
      if (this.scene) this.disposeScene();

      const world = (this.world = C7.buildWorld(def));
      const scene = (this.scene = new THREE.Scene());

      const sky = C7.scene.buildSky(def.sky || 'bluebird');
      scene.add(sky.mesh);
      let S = sky.spec;
      scene.fog = new THREE.Fog(S.fog, S.fogNear, S.fogFar);
      this.renderer.setClearColor(S.fog);
      this.renderer.setClearColor(S.fog);

      this.renderer.toneMappingExposure = S.exp != null ? S.exp : 1;

      /* Point the sun off the mountain's own aspect rather than hard-coding
         a bearing. A sun straight down the fall line lights every rib and
         gully to the same value and the whole face reads as one flat sheet;
         swung across the slope it gives each one a lit side and a dark side.
         Measured on the same frame that is worth five times the large-scale
         contrast — far more than any amount of tone-curve tuning. */
      // a map may ask for its own sun: a built park wants even light, a
      // big face wants the sun across it
      if (def.rake != null || def.elev != null) {
        S = Object.assign({}, S, { rake: def.rake ?? S.rake, elev: def.elev ?? S.elev });
      }
      const d = S.dir || this.rakingSun(world.field, S);
      this.sunDir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
      S = Object.assign({}, S, { dir: [this.sunDir.x, this.sunDir.y, this.sunDir.z] });
      const sun = new THREE.DirectionalLight(S.light, S.sunI != null ? S.sunI : 1.5);
      sun.castShadow = true;
      // a box that travels with the rider: tight enough that 2048 texels
      // land about 18 cm apart, which is what keeps a tree's shadow crisp
      const R = 190;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -R; sun.shadow.camera.right = R;
      sun.shadow.camera.top = R; sun.shadow.camera.bottom = -R;
      sun.shadow.camera.near = 10; sun.shadow.camera.far = 1400;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.05;
      // three never recomputes this for you: without it the shadow camera
      // keeps its default 10 m box and nothing casts anything
      sun.shadow.camera.updateProjectionMatrix();
      scene.add(sun);
      scene.add(sun.target);
      this.sun = sun;
      scene.add(new THREE.HemisphereLight(S.hor, S.amb, S.hemiI != null ? S.hemiI : 1.0));

      // trees first: the terrain mesh bakes their shadows into its colours
      const forest = C7.scene.forestMask(world.field, def);
      const trees = C7.scene.buildTrees(world, forest);
      scene.add(C7.scene.buildTerrain(world, S, trees.userData.crowns, forest));
      scene.add(trees);
      this.treeGrid = new C7.scene.TreeGrid(trees.userData.spots);

      // everything built on the snow throws a shadow and catches one
      const solid = (g) => {
        if (!g) return;
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g);
      };
      if (world.lifts.length) solid(C7.scene.buildLifts(world));
      if (world.field.features.length) solid(C7.scene.buildKickers(world));
      if (world.rails.length) solid(C7.scene.buildParkProps(world));
      if (world.pois.length) solid(C7.scene.buildPois(world));
      if (world.trails.length) solid(C7.scene.buildTrailMarkers(world));
      if (world.trails.length) solid(C7.scene.buildLamps(world));
      scene.add(C7.scene.buildRocks(world));

      this.rider = C7.scene.buildRider();
      this.rider.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      scene.add(this.rider);
      this.spray = new C7.scene.Spray(scene);

      // the longest run on the map, until the rider is actually on one
      this._routeId = -1;
      if (world.trails.length) {
        let best = world.trails[0];
        world.trails.forEach((t) => { if (t.pts.length > best.pts.length) best = t; });
        this.hud.setRoute(best.pts);
      } else this.hud.setRoute(null);

      this.skier = new C7.Skier(world.field);
      this.book.reset();
      this.spawn();
      this.resize();
      this.ui.onMapLoaded(this, def, world);
    }

    disposeScene() {
      this.scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      });
      this.scene = null;
    }

    /** the lift whose top we drop in at */
    homeLift() {
      const w = this.world;
      if (!w.lifts.length) return null;
      const want = this.world.def.spawn && this.world.def.spawn.lift;
      return w.lifts.find((l) => l.name === want) || w.lifts[0];
    }

    spawn(lift) {
      const w = this.world, f = w.field;
      const sp = w.def.spawn || {};
      // a map can start you on a summit instead of at a lift top; point the
      // skis down the real fall line there, nudged by `aim` if the map says so
      if (!lift && sp.at) {
        const p = w.proj.toWorld(sp.at[0], sp.at[1]);
        const fl = f.fallLine(p.x, p.z);
        const h = (fl.x || fl.z ? Math.atan2(fl.x, fl.z) : 0) + (sp.aim || 0) * DEG;
        this.skier.reset(p.x, p.z, h);
        this.lastLift = null;
        this.book.close(null);
        this.runStart = this.clock;
        this.runTop = this.skier.pos.y;
        this.camPos.set(p.x, this.skier.pos.y + 10, p.z + 14);
        return;
      }
      // a built park starts at the top of its own centreline
      if (!lift && sp.trailTop && w.trails.length) {
        const pts = w.trails[0].pts;
        const a = pts[0], b = pts[1] || pts[0];
        const h = Math.atan2(b.x - a.x, b.z - a.z);
        this.skier.reset(a.x, a.z, h);
        this.lastLift = null;
        this.book.close(null);
        this.runStart = this.clock;
        this.runTop = this.skier.pos.y;
        this.camPos.set(a.x, this.skier.pos.y + 10, a.z + 14);
        return;
      }
      const L = lift || this.homeLift();
      let x, z, heading;
      if (L) {
        // step a little downhill of the top terminal
        const fl = f.fallLine(L.top.x, L.top.z);
        x = L.top.x + fl.x * 22;
        z = L.top.z + fl.z * 22;
        heading = Math.atan2(fl.x, fl.z);
      } else {
        x = lerp(f.x0, f.x1, 0.5);
        z = f.z0 + (f.z1 - f.z0) * 0.08;
        const fl = f.fallLine(x, z);
        heading = Math.atan2(fl.x, fl.z);
      }
      this.skier.reset(x, z, heading);
      this.lastLift = L;
      this.book.close(null);
      this.runStart = this.clock;
      this.runTop = this.skier.pos.y;
      this.camPos.set(x, this.skier.pos.y + 10, z + 14);
    }

    /* ---------------- lift rides ---------------- */
    nearestLiftBase(maxDist = 70) {
      const p = this.skier.pos;
      let best = null, bd = maxDist * maxDist;
      this.world.lifts.forEach((l) => {
        if (l.kind === 'carpet') return;
        const dx = p.x - l.base.x, dz = p.z - l.base.z;
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = l; }
      });
      return best;
    }

    startRide(lift) {
      if (!lift) return;
      this.riding = { lift, t: 0, dur: Math.max(5, lift.base.distanceTo(lift.top) / 48) };
      this.book.close(null);
      this.rider.visible = false;
      this.hud.toast(`${lift.name} — hold F to skip`, 2200);
    }

    endRide() {
      const L = this.riding.lift;
      this.riding = null;
      this.rider.visible = true;
      this.spawn(L);
    }

    /* ---------------- per-frame ---------------- */
    step(dt) {
      this.clock += dt;
      const inp = this.input.poll();
      const sk = this.skier;

      if (this.input.tapped('KeyM')) this.ui.toggleMap();
      if (this.input.tapped('Escape')) this.ui.togglePause();
      if (this.input.tapped('KeyH')) this.ui.toggleHelp();

      if (this.riding) {
        this.riding.t += dt / this.riding.dur;
        if (inp.jump || this.input.tapped('KeyF') || this.keyHeld('KeyF')) this.riding.t += dt * 6;
        if (this.riding.t >= 1) this.endRide();
        else this.rideCamera(dt);
        this.spray.update(dt);
        this.animateCarriers(dt);
        return;
      }

      if (this.input.tapped('KeyR')) { this.book.bail(); this.spawn(this.lastLift); }
      if (this.input.tapped('KeyF')) {
        const L = this.nearestLiftBase(90) || this.lastLift;
        this.startRide(L);
        return;
      }

      sk.update(dt, inp, this.callbacks());
      this.checkRails();
      this.checkTrees();

      // --- run clock and the vertical still to come ------------------
      this.runTime = this.clock - this.runStart;
      this.distanceLeft = Math.max(0, (sk.pos.y - this.world.field.minElev) * 2.4);

      // --- trail name ---------------------------------------------
      const tid = this.world.field.trailIdAt(sk.pos.x, sk.pos.z);
      const tr = tid >= 0 ? this.world.trails[tid] : null;
      this.hud.setTrail(tr ? tr.name : '', tr ? tr.diff : '');
      // the corner trace follows whichever run you are actually on; off
      // the trails it keeps the last one rather than blinking out
      if (tr && this._routeId !== tid) { this._routeId = tid; this.hud.setRoute(tr.pts); }

      // --- spray ---------------------------------------------------
      if (sk.grounded && !sk.crashed && sk.sprayRate > 1.2 && sk.speed > 2) {
        const n = clamp(Math.round(sk.sprayRate * 0.25), 1, 6);
        const back = -0.5;
        this.spray.emit(
          sk.pos.x + sk.vel.x * back * 0.05, sk.pos.y, sk.pos.z + sk.vel.z * back * 0.05,
          -sk.vel.x * 0.18, 1.4, -sk.vel.z * 0.18, n
        );
      }
      this.spray.update(dt);
      this.animateCarriers(dt);
      this.updateRider(dt);
      this.updateCamera(dt);
      this.audio.update(dt, sk, !sk.grounded);

      // --- stuck? offer the lift ------------------------------------
      if (sk.speed < 1.4 && sk.grounded) this.stillTime += dt; else this.stillTime = 0;
      if (this.ui.el.liftHint) this.ui.el.liftHint.hidden = this.stillTime < 1.6;

      this.hud.update(dt, this);
      this.input.endFrame();
    }

    keyHeld(code) { return this.input.keys.has(code); }

    callbacks() {
      if (this._cb) return this._cb;
      const self = this;
      const T = C7.tricks;

      /** Pay out an open line and say what it was worth. */
      function bank(report) {
        const out = self.book.close(report);
        if (!out) return;
        // a butter on its own is a flat bonus, not a landed line
        if (out.gained > 0 && out.tricks.length) {
          const bits = [];
          if (out.links > 1) bits.push(`${out.links} LINKS x${out.mult.toFixed(2).replace(/0$/, '')}`);
          bits.push(out.call);
          self.hud.toast(`${bits.join(' · ')}  +${out.gained.toLocaleString()}`);
          self.audio.blip('score', 1);
        }
      }

      this._cb = {
        onTakeoff() {},

        onPop(pos, charge) {
          self.spray.emit(pos.x, pos.y, pos.z, 0, 2.5, 0, Math.round(4 + charge * 8));
        },

        onPressStart() { self.audio.blip('edge', 0.4); },

        /** A butter is a flat bonus, and only the first four of a run score. */
        onButter(info, sk) {
          const b = self.book.butter(info.halfTurns);
          self.spray.emit(sk.pos.x, sk.pos.y, sk.pos.z, 0, 1.2, 0, 6);
          if (b.pts > 0) {
            self.hud.showTrick(b.name, b.pts, { sub: b.factor < 1 ? `BUTTER ${self.book.butters} · ${Math.round(b.factor * 100)}%` : null });
            self.audio.blip('score', 0.5);
            if (!self.book.links) bank(null);
          } else {
            self.hud.toast('BUTTER — no more scoring this run', 1600);
          }
        },

        /** Back on the snow: the air is judged and the line is paid. */
        onLand(report, sk) {
          self.spray.emit(sk.pos.x, sk.pos.y, sk.pos.z, 0, 2.2, 0, clamp(Math.round(report.impact), 2, 14));
          if (report.crashed) return;
          self.audio.blip('land', clamp(report.impact / 14, 0.25, 1));
          const t = self.book.air(report);
          if (t) {
            self.hud.showTrick(t.name, t.pts, {
              repeat: t.factor < 1, sub: t.label,
              call: T.landingCall(report).call,
            });
          }
          bank(report);
        },

        onCrash(sk) {
          const lost = self.book.bail();
          self.audio.blip('crash', 1);
          self.hud.showTrick('CRASH', null, { call: 'CRASH', sub: lost > 0 ? `LINE LOST · ${lost.toLocaleString()}` : null });
          self.spray.emit(sk.pos.x, sk.pos.y, sk.pos.z, 0, 3, 0, 22);
        },

        /** Onto a bar: the air that put you there is a link of its own. */
        onRailOn(rail, sk, report) {
          if (report && (Math.abs(report.spin) > 0.5 || report.airTime > 0.3)) {
            const t = self.book.air(report);
            if (t) self.hud.showTrick('ON ' + t.name.replace(/^SWITCH /, 'SWITCH '), t.pts, { repeat: t.factor < 1, sub: t.label });
          }
          self.audio.blip('rail', 0.8);
        },

        onRailSwap(quarters) { self.audio.blip('edge', 0.5); },

        /** Off the bar: time on it, and every quarter turn swapped. */
        onRailOff(rail, stats, sk) {
          const t = self.book.rail(stats.seconds, stats.quarters);
          if (t) {
            const name = stats.quarters >= 1 ? `RAIL ${stats.quarters * 90}` : 'RAIL SLIDE';
            self.hud.showTrick(name, t.pts, { sub: `${stats.seconds.toFixed(1)}s ON THE BAR` });
          }
        },
      };
      return this._cb;
    }

    checkRails() {
      const sk = this.skier;
      if (sk.onRail || sk.crashed) return;
      const p = sk.pos;
      for (const r of this.world.rails) {
        const dx = p.x - r.a.x, dz = p.z - r.a.z;
        const t = dx * r.dir.x + dz * r.dir.z;
        if (t < -0.5 || t > r.length + 0.5) continue;
        const lat = Math.abs(dx * -r.dir.z + dz * r.dir.x);
        if (lat > r.width * 0.5 + 0.55) continue;
        const ft2 = clamp(t / r.length, 0, 1);
        const railY = lerp(r.a.y, r.b.y, ft2) +
          (r.topB != null ? lerp(r.top, r.topB, ft2) : r.top);
        if (p.y > railY - 0.35 && p.y < railY + 1.1 && sk.vel.y <= 1.0) {
          sk.pos.y = railY;
          sk.enterRail(r, this.callbacks());
          return;
        }
      }
    }

    checkTrees() {
      const sk = this.skier;
      if (sk.crashed || !this.treeGrid) return;
      if (sk.speed < 6) return;
      // only trunks you could actually hit: you clear them in the air
      const f = this.world.field;
      if (sk.pos.y - f.demAt(sk.pos.x, sk.pos.z) > 4.5) return;
      const h = this.treeGrid.hit(sk.pos.x, sk.pos.z, 0.75);
      if (h) {
        sk.crash(this.callbacks());
        this.hud.toast('Tree.');
      }
    }

    animateCarriers(dt) {
      (this.world.carriers || []).forEach((c) => {
        const { cablePts, dir, len } = c.userData;
        c.children.forEach((car) => {
          car.userData.t = (car.userData.t + dt * 4.2 / Math.max(len, 1)) % 1;
          const t = car.userData.t;
          const fi = t * (cablePts.length - 1);
          const i = Math.min(cablePts.length - 2, Math.floor(fi));
          const k = fi - i;
          const a = cablePts[i], b = cablePts[i + 1];
          const off = car.userData.side * 1.5;
          car.position.set(
            lerp(a.x, b.x, k) - dir.z * off,
            lerp(a.y, b.y, k) - (car.userData.hang || 0),
            lerp(a.z, b.z, k) + dir.x * off
          );
          car.rotation.y = Math.atan2(dir.x, dir.z);
        });
      });
    }

    /* ---------------- visuals ---------------- */
    updateRider(dt) {
      const sk = this.skier, r = this.rider;
      r.position.copy(sk.pos);
      const body = r.userData.body;

      if (sk.crashed) {
        this.tumble = (this.tumble || 0) + dt * 7;
        r.rotation.set(this.tumble, sk.heading, this.tumble * 0.7);
        body.position.y = 0;
        return;
      }
      this.tumble = 0;
      r.rotation.set(0, 0, 0);

      if (sk.grounded || sk.onRail) {
        const n = sk.lastGroundNormal;
        const fwd = this._tmpV.set(Math.sin(sk.heading), 0, Math.cos(sk.heading));
        fwd.addScaledVector(n, -fwd.dot(n)).normalize();
        const right = new THREE.Vector3().crossVectors(n, fwd).normalize();
        this._m.makeBasis(right, n, fwd);
        r.quaternion.setFromRotationMatrix(this._m);
        // lean into the turn, compress through the charge, and tip onto the
        // ski end through a butter
        body.rotation.z = damp(body.rotation.z, -sk.edge * 0.42, 9, dt);
        body.position.y = -sk.crouch * 0.34;
        const press = sk.pressing ? sk.pressLean : 0;
        body.rotation.x = damp(
          body.rotation.x,
          sk.crouch * 0.4 + clamp(sk.speed / 60, 0, 0.45) - press * 0.62,
          8, dt
        );
      } else {
        // yaw, then roll about the ski line, then pitch over the toes:
        // spin x roll x flip is what makes a cork read as a cork
        const qy = this._q1.setFromAxisAngle(AXIS_Y, sk.heading);
        const qr = this._q2.setFromAxisAngle(AXIS_Z, sk.roll);
        const qf = this._q3.setFromAxisAngle(AXIS_X, sk.flip);
        r.quaternion.copy(qy).multiply(qr).multiply(qf);
        body.position.y = 0;
        // tuck in for a grab; arms out and open on a chill air
        const g = sk.grabNames.length ? 1 : 0;
        const chill = sk.chilling ? 1 : 0;
        body.rotation.x = damp(body.rotation.x, 0.55 * g - 0.25 * chill, 10, dt);
        body.rotation.z = damp(body.rotation.z, 0, 6, dt);
      }
    }

    updateCamera(dt) {
      const sk = this.skier;
      const air = !sk.grounded && !sk.onRail;
      const spd = sk.speed;
      const dist = lerp(6.4, 11.8, clamp(spd / 38, 0, 1)) + (air ? 3.0 : 0);
      const high = lerp(2.3, 3.4, clamp(spd / 38, 0, 1)) + (air ? 1.9 : 0);

      // look along travel, not along the skis, so spins don't whip the view
      let dirX = sk.vel.x, dirZ = sk.vel.z;
      const l = Math.hypot(dirX, dirZ);
      if (l < 2) { dirX = Math.sin(sk.heading); dirZ = Math.cos(sk.heading); }
      else { dirX /= l; dirZ /= l; }

      const want = this._tmpV.set(
        sk.pos.x - dirX * dist,
        sk.pos.y + high,
        sk.pos.z - dirZ * dist
      );
      const lambda = air ? 3.4 : 6.0;
      this.camPos.x = damp(this.camPos.x, want.x, lambda, dt);
      this.camPos.y = damp(this.camPos.y, want.y, lambda, dt);
      this.camPos.z = damp(this.camPos.z, want.z, lambda, dt);

      // never let the camera sink into the hill
      const floor = this.world.field.demAt(this.camPos.x, this.camPos.z) + 2.2;
      if (this.camPos.y < floor) this.camPos.y = floor;

      this.camera.position.copy(this.camPos);
      this.camAim.x = damp(this.camAim.x, sk.pos.x + dirX * 6, 7, dt);
      this.camAim.y = damp(this.camAim.y, sk.pos.y + 1.7, 7, dt);
      this.camAim.z = damp(this.camAim.z, sk.pos.z + dirZ * 6, 7, dt);
      this.camera.lookAt(this.camAim);

      const fov = lerp(62, 84, clamp(spd / 46, 0, 1));
      if (Math.abs(this.camera.fov - fov) > 0.15) {
        this.camera.fov = damp(this.camera.fov, fov, 4, dt);
        this.camera.updateProjectionMatrix();
      }
    }

    rideCamera(dt) {
      const { lift, t } = this.riding;
      const p = new THREE.Vector3().copy(lift.base).lerp(lift.top, t);
      const f = this.world.field;
      p.y = Math.max(p.y, f.demAt(p.x, p.z)) + 9;
      this.camera.position.copy(p).add(new THREE.Vector3(-8, 2.5, -8));
      this.camera.lookAt(lift.top.x, lift.top.y + 6, lift.top.z);
    }

    /** keep the shadow box over the rider, or it shadows empty mountain */
    /** a sun bearing taken off the terrain's mean aspect, swung across it */
    rakingSun(f, S) {
      let gx = 0, gz = 0;
      const N = 22;
      for (let j = 1; j < N; j++) {
        for (let i = 1; i < N; i++) {
          const x = f.x0 + (f.x1 - f.x0) * (i / N);
          const z = f.z0 + (f.z1 - f.z0) * (j / N);
          gx += f.demAt(x + 40, z) - f.demAt(x - 40, z);
          gz += f.demAt(x, z + 40) - f.demAt(x, z - 40);
        }
      }
      // the gradient points uphill, so downhill is its negative
      let ux = -gx, uz = -gz;
      const l = Math.hypot(ux, uz);
      if (l < 1e-6) { ux = 1; uz = 0; } else { ux /= l; uz /= l; }
      const rake = -(S.rake != null ? S.rake : 115) * Math.PI / 180;
      const el = (S.elev != null ? S.elev : 17) * Math.PI / 180;
      const ca = Math.cos(rake), sa = Math.sin(rake);
      const hx = ux * ca - uz * sa, hz = ux * sa + uz * ca;
      const ce = Math.cos(el);
      return [hx * ce, Math.sin(el), hz * ce];
    }

    followSun() {
      if (!this.sun) return;
      const p = this.skier ? this.skier.pos : this.camPos;
      this.sun.target.position.set(p.x, p.y, p.z);
      this.sun.target.updateMatrixWorld();
      this.sun.position.set(
        p.x + this.sunDir.x * 600,
        p.y + this.sunDir.y * 600,
        p.z + this.sunDir.z * 600
      );
      this.sun.updateMatrixWorld();
    }

    render() {
      this.followSun();
      this.renderer.render(this.scene, this.camera);
    }
  }

  C7.Game = Game;
})(window.C7);
