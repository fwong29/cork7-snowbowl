/* ============================================================
   Cork7 AZ — world construction
   Builds the heightfield, routes the trails down it, solves the
   lift lines, places park features, and assembles the scene.
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, smoothstep, ft, toFt, DEG } = U;

  const DIFF_COLOR = { green: 0x3fae5a, blue: 0x3f86d6, black: 0x1b1b22, dblack: 0x1b1b22, park: 0xf3932d };

  /* ---------- terrain features live inside the heightfield ----------
     Everything shaped out of snow - kickers, hips, spines, quarterpipes
     and the halfpipe - is a function added on top of the DEM. The physics
     and the render mesh both read it through heightAt, so a shape only has
     to be written once and it is solid to ride and visible to look at.

     Local frame per feature: u runs along it from 0 to len, v runs across,
     zero on the centreline.
     ============================================================ */
  function applyFeatures(field) {
    const feats = field.features || [];
    if (!feats.length) return;
    const baseHeightAt = field.heightAt.bind(field);

    /**
     * Across a built feature: a flat deck through the middle that tapers at
     * the edges. A plain cosine makes every jump a cone; a park kicker has a
     * take-off you can land across.
     */
    function across(v, hw) {
      const a = Math.abs(v) / hw;
      return 1 - smoothstep(clamp((a - 0.58) / 0.42, 0, 1));
    }

    /** a kicker: mellow at the base, steepest at the lip, then a kick */
    function kicker(f, t, v, hw) {
      // normalised so the lip stands exactly f.height above the snow
      const profile = Math.pow(t, 1.7) *
        (1 + 0.26 * smoothstep(clamp((t - 0.74) / 0.26, 0, 1))) / 1.26;
      return f.height * profile * across(v, hw);
    }

    /** how far past the coping the deck runs before it melts into the hill */
    const DECK = 6;
    /** a jump's table: the gap you fly over, from lip to knuckle */
    const table = (f) => (f.table != null ? f.table : f.height * 3.2);
    /** how high the knuckle stands above the natural snow */
    const knuckleH = (f) => f.height + (f.slope || 0) * table(f);
    /** the landing ramp, long enough to sit about 17 deg steeper than the hill */
    const landing = (f) => (f.land != null ? f.land : knuckleH(f) / 0.30);

    /** a transition wall: flat floor, circular transition, coping, deck */
    function wall(dist, flat, trans, height) {
      if (dist <= flat) return 0;
      const t = clamp((dist - flat) / trans, 0, 1);
      // quarter circle, so the wall gets steeper the higher you ride it
      if (t < 1) return height * (1 - Math.sqrt(Math.max(0, 1 - t * t)));
      // a short vert above the transition, then the deck falls away
      const past = dist - flat - trans;
      return height * (1 + 0.09 * smoothstep(clamp(past / 0.7, 0, 1))) *
        (1 - smoothstep(clamp((past - 1.6) / (DECK - 1.6), 0, 1)));
    }

    field.featureHeight = function (x, z) {
      let add = 0;
      for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        const dx = x - f.x, dz = z - f.z;
        if (dx * dx + dz * dz > f.r2) continue;
        const u = dx * f.dx + dz * f.dz;
        const v = dx * -f.dz + dz * f.dx;
        // a jump keeps going past its lip: the landing is built too
        const tail = f.kind === 'jump' || f.kind === undefined
          ? table(f) + landing(f) : 0;
        if (u < 0 || u > f.len + tail) continue;
        const hw = f.width * 0.5;
        const t = clamp(u / f.len, 0, 1);

        switch (f.kind) {
          case 'pipe': {
            // A halfpipe: a flat floor, a wall up each side, and a deck on
            // top of each wall that tapers back into the hill. The walls
            // ease in over the first few metres so you can drop in.
            const av = Math.abs(v);
            if (av > hw + DECK) break;
            const ramp = smoothstep(clamp(u / 16, 0, 1)) * smoothstep(clamp((f.len - u) / 14, 0, 1));
            add += wall(av, hw - f.trans, f.trans, f.height) * ramp;
            break;
          }
          case 'qp': {
            // A quarterpipe: one wall across the end of the run-in, with a
            // deck behind it. Ride at it and go up.
            const av = Math.abs(v);
            if (av > hw + 4) break;
            const lat = 1 - smoothstep(clamp((av - hw) / 4, 0, 1));
            add += wall(u, f.len - f.trans - DECK, f.trans, f.height) * lat;
            break;
          }
          case 'hip': {
            // A hip: a kicker whose landing falls away to one side, so the
            // natural trick is a spin out over the corner.
            if (Math.abs(v) > hw) break;
            const side = clamp((v * f.side) / hw, -1, 1);
            // the landing falls away on the open side, and the take-off edge
            // is cut back to match
            const lat = Math.cos(side * Math.PI * 0.5);
            const cut = clamp(0.55 + 0.45 * side, 0, 1);
            add += kicker(f, clamp(t / cut, 0, 1), 0, 1) * lat * lat;
            break;
          }
          case 'spine': {
            // A spine: two kickers back to back with a ridge between them.
            if (Math.abs(v) > hw) break;
            const ridge = 1 - Math.abs(2 * t - 1);
            add += f.height * Math.pow(ridge, 0.75) * across(v, hw);
            break;
          }
          case 'roller': {
            // A roller: a smooth bump to pump or pop off.
            if (Math.abs(v) > hw) break;
            add += f.height * Math.sin(t * Math.PI) * across(v, hw);
            break;
          }
          default: {              // 'jump'
            if (Math.abs(v) > hw) break;
            if (u <= f.len) { add += kicker(f, t, v, hw); break; }
            // A tabletop. Past the lip the deck runs level, so the snow
            // holds its height while the hill falls away under it — that is
            // the gap. At the far edge, the knuckle, the landing drops away
            // steeper than the hill and eases back into it.
            const lat = across(v, hw);
            const d = u - f.len, tab = table(f);
            if (d <= tab) { add += (f.height + (f.slope || 0) * d) * lat; break; }
            const q = clamp((d - tab) / landing(f), 0, 1);
            add += knuckleH(f) * Math.pow(1 - q, 1.4) * lat;
          }
        }
      }
      return add;
    };
    field.heightAt = function (x, z) {
      return baseHeightAt(x, z) + field.featureHeight(x, z);
    };
    // standing on a built feature? the judge pays amplitude on those airs
    field.onFeature = function (x, z) { return field.featureHeight(x, z) > 0.3; };
  }

  /* ---------- guide-line helpers ---------- */
  function sampleGuide(guide, t, proj) {
    const n = guide.length - 1;
    const f = clamp(t, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(f));
    const k = f - i;
    const lat = lerp(guide[i][0], guide[i + 1][0], k);
    const lon = lerp(guide[i][1], guide[i + 1][1], k);
    return proj.toWorld(lat, lon);
  }

  /* ---------- lifts: walk the real terrain uphill to the published rise ---------- */
  function solveLift(field, spec, proj) {
    const targetRise = ft(spec.riseFt);
    const targetLen = ft(spec.lengthFt);
    let base = proj.toWorld(spec.base[0], spec.base[1]);

    /** walk uphill from p, returning the path with cumulative slope length */
    function climb(from, aimDeg) {
      const pts = [];
      let x = from.x, z = from.z;
      let y = field.demAt(x, z);
      let dirX = Math.cos(aimDeg * DEG), dirZ = -Math.sin(aimDeg * DEG);
      let run = 0;
      pts.push({ x, z, y, run });
      const step = 14;
      for (let i = 0; i < 900; i++) {
        const fl = field.fallLine(x, z);
        let ux = -fl.x, uz = -fl.z;
        if (ux === 0 && uz === 0) { ux = dirX; uz = dirZ; }
        dirX = dirX * 0.88 + ux * 0.12;
        dirZ = dirZ * 0.88 + uz * 0.12;
        const l = Math.hypot(dirX, dirZ) || 1;
        dirX /= l; dirZ /= l;
        const nx = x + dirX * step, nz = z + dirZ * step;
        if (!field.inBounds(nx, nz, 30)) break;
        const ny = field.demAt(nx, nz);
        run += Math.hypot(step, ny - y);
        x = nx; z = nz; y = ny;
        pts.push({ x, z, y, run });
        if (y - pts[0].y > targetRise * 1.6 && run > targetLen * 1.4) break;
      }
      return pts;
    }

    /** first point on the path whose <field> reaches <target> */
    function findBy(path, key, target) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        const va = key === 'rise' ? a.y - path[0].y : a.run;
        const vb = key === 'rise' ? b.y - path[0].y : b.run;
        if (vb >= target) {
          const k = vb === va ? 0 : (target - va) / (vb - va);
          return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), y: lerp(a.y, b.y, k) };
        }
      }
      const e = path[path.length - 1];
      return { x: e.x, z: e.z, y: e.y };
    }

    // Anchor the TOP on the published vertical rise, then slide the base
    // back down the same line until the published slope length matches.
    let top = null;
    for (let pass = 0; pass < 4; pass++) {
      const up = climb(base, spec.aim);
      top = findBy(up, 'rise', targetRise);
      // straight line from base to top, then set its length
      let ex = top.x - base.x, ez = top.z - base.z;
      const horiz = Math.hypot(ex, ez) || 1;
      const rise = top.y - field.demAt(base.x, base.z);
      const wantHoriz = Math.sqrt(Math.max(1, targetLen * targetLen - rise * rise));
      const k = wantHoriz / horiz;
      const nb = { x: top.x - ex * k, z: top.z - ez * k };
      if (!field.inBounds(nb.x, nb.z, 25)) break;
      const moved = Math.hypot(nb.x - base.x, nb.z - base.z);
      base = nb;
      if (moved < 4) break;
    }

    const baseY = field.demAt(base.x, base.z);
    return {
      name: spec.name, kind: spec.kind, pack: spec.pack,
      lengthFt: spec.lengthFt, riseFt: spec.riseFt,
      base: new THREE.Vector3(base.x, baseY, base.z),
      top: new THREE.Vector3(top.x, Math.max(top.y, baseY + targetRise * 0.9), top.z),
    };
  }


  /* ============================================================
     buildWorld — returns everything the game needs for one map
     ============================================================ */
  function buildWorld(mapDef, THREE_) {
    const out = { def: mapDef, trails: [], lifts: [], rails: [], parks: [], pois: [], group: new THREE.Group() };

    /* ---- 1. heightfield ---- */
    let field, proj;
    if (mapDef.procedural) {
      ({ field, proj } = buildProcedural(mapDef));
    } else {
      const packed = C7.dem[mapDef.demKey];
      const n = packed.nlat * packed.nlon;
      const q = U.b64ToUint16(packed.data);
      const elev = new Float32Array(n);
      for (let i = 0; i < n; i++) elev[i] = packed.base + q[i] * packed.scale;
      proj = U.makeProjection(
        (packed.bounds.lat0 + packed.bounds.lat1) / 2,
        (packed.bounds.lon0 + packed.bounds.lon1) / 2
      );
      field = new C7.Heightfield({ ...packed, elev }, proj);
    }
    field.moguls = mapDef.moguls ?? 1;
    out.field = field; out.proj = proj;
    field.allocMask(12);

    /* ---- 2. trails: route each one down the real fall line ---- */
    if (mapDef.trails) {
      mapDef.trails.forEach((t, idx) => {
        const [name, guide, tt, stopFt, diff, halfW, bias] = t;
        const start = sampleGuide(guide, tt, proj);
        const pts = field.traceRun(start, ft(stopFt), {
          step: 26, bias, momentum: 0.82,
          maxSlope: diff === 'green' ? 20 * DEG : diff === 'blue' ? 30 * DEG : 44 * DEG,
        });
        if (pts.length < 3) return;
        out.trails.push({ id: idx, name, diff, pts, halfW });
        const groom = (diff === 'green' ? 1 : diff === 'blue' ? 0.95 : 0.78) *
          (mapDef.groom != null ? mapDef.groom : 1);
        field.stampTrail(pts, halfW, idx, groom);
      });
    }

    /* ---- 3. lifts ---- */
    if (mapDef.lifts) {
      mapDef.lifts.forEach((spec) => out.lifts.push(solveLift(field, spec, proj)));
    }

    /* ---- 4. park features ---- */
    field.features = [];
    if (mapDef.parks) {
      mapDef.parks.forEach((p) => {
        const trail = out.trails.find((t) => t.name === p.on);
        if (!trail) return;
        const park = { name: p.name, sizes: p.sizes, features: [] };
        const n = trail.pts.length;
        let cursor = Math.floor(n * p.at);
        p.features.forEach((kind, i) => {
          const i0 = clamp(cursor, 1, n - 3);
          const a = trail.pts[i0], b = trail.pts[i0 + 1];
          let dx = b.x - a.x, dz = b.z - a.z;
          const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const big = p.sizes.includes('L') ? 1.0 : p.sizes.includes('M') ? 0.75 : 0.5;
          if (kind === 'jump') {
            const len = lerp(11, 19, big), h = lerp(2.2, 4.4, big);
            const f = {
              x: a.x, z: a.z, dx, dz, len, width: lerp(9, 15, big), height: h,
              r2: (len + h * 10.5 + 18) * (len + h * 10.5 + 18), kind: 'jump',
            };
            const bx = a.x + dx * len, bz = a.z + dz * len;
            f.slope = (field.demAt(bx, bz) - field.demAt(bx + dx * 24, bz + dz * 24)) / 24;
            field.features.push(f);
            park.features.push(f);
            cursor += Math.round(lerp(5, 8, big));
          } else {
            const len = lerp(7, 13, big);
            const rail = {
              kind, a: new THREE.Vector3(a.x, field.demAt(a.x, a.z), a.z),
              b: new THREE.Vector3(a.x + dx * len, field.demAt(a.x + dx * len, a.z + dz * len), a.z + dz * len),
              dir: { x: dx, z: dz }, length: len,
              top: kind === 'box' ? 0.62 : 0.86,
              width: kind === 'box' ? 1.1 : 0.22,
            };
            out.rails.push(rail);
            park.features.push(rail);
            cursor += 4;
          }
        });
        out.parks.push(park);
      });
    }

    /* ---- 4b. a built course: zones of features laid out by metre ----
       A park map hands us a list of zones, each a run of items placed at a
       distance down the trail and an offset across it. Unlike the resort
       parks, which drop a few features onto a piste, this positions every
       obstacle exactly, so a jump line actually lines up and a pipe runs
       straight. ---------------------------------------------------- */
    if (mapDef.course && !out.trails.some((t) => t.name === mapDef.course.on)) {
      // A built park has no surveyed piste. Lay a straight centreline down
      // the pitch, from the high edge of the grid to the low one, so a jump
      // line placed by the metre actually runs dead straight.
      const xMid = (field.x0 + field.x1) / 2;
      const inset = (field.z1 - field.z0) * 0.02;
      const A = { x: xMid, z: field.z0 + inset };
      const B = { x: xMid, z: field.z1 - inset };
      const top = field.demAt(A.x, A.z) >= field.demAt(B.x, B.z) ? A : B;
      const bot = top === A ? B : A;
      const pts = [];
      const N = 72;
      for (let i = 0; i <= N; i++) {
        const x = lerp(top.x, bot.x, i / N), z = lerp(top.z, bot.z, i / N);
        pts.push(new THREE.Vector3(x, field.demAt(x, z), z));
      }
      const halfW = mapDef.course.halfW || 52;
      out.trails.push({ id: out.trails.length, name: mapDef.course.on, diff: 'park', pts, halfW });
      field.stampTrail(pts, halfW, out.trails.length - 1, 1);
    }

    if (mapDef.course) {
      const trail = out.trails.find((t) => t.name === mapDef.course.on) || out.trails[0];
      if (trail) {
        // arc length along the trail polyline, so distances are real metres
        const pts = trail.pts;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) {
          cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
        }
        const total = cum[cum.length - 1];
        const walk = (m) => {
          const d = clamp(m, 0, total);
          let i = 1;
          while (i < cum.length - 1 && cum[i] < d) i++;
          const t = (d - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
          const a = pts[i - 1], b = pts[i];
          let dx = b.x - a.x, dz = b.z - a.z;
          const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), dx, dz };
        };

        mapDef.course.zones.forEach((zone) => {
          const items = [];
          zone.items.forEach((it) => {
            const at = walk(zone.at + (it.at || 0));
            // lane offsets sit across the fall line
            const lane = it.lane || 0;
            const x = at.x - at.dz * lane, z = at.z + at.dx * lane;
            const dx = at.dx, dz = at.dz;

            if (it.kind === 'rail' || it.kind === 'box') {
              const len = it.len || 10;
              const ay = field.demAt(x, z);
              const bx = x + dx * len, bz = z + dz * len;
              const rail = {
                kind: it.kind,
                a: new THREE.Vector3(x, ay, z),
                b: new THREE.Vector3(bx, field.demAt(bx, bz), bz),
                dir: { x: dx, z: dz }, length: len,
                top: it.top != null ? it.top : (it.kind === 'box' ? 0.62 : 0.86),
                topB: it.topB,
                width: it.width != null ? it.width : (it.kind === 'box' ? 1.2 : 0.22),
                label: it.label || null,
              };
              out.rails.push(rail);
              items.push(rail);
              return;
            }

            const len = it.len || 14;
            const f = {
              kind: it.kind, x, z, dx, dz, len,
              width: it.width || 12,
              height: it.height || 3,
              trans: it.trans || 3.4,
              side: it.side || 1,
              label: it.label || null,
              r2: 0,
            };
            // the cull radius has to cover the whole footprint, walls included
            if (f.kind === 'jump') {
              // the downhill gradient at the lip, so the table runs level
              const bx = x + dx * f.len, bz = z + dz * f.len;
              f.slope = (field.demAt(bx, bz) - field.demAt(bx + dx * 24, bz + dz * 24)) / 24;
            }
            const tail = f.kind === 'jump' ? f.height * 10.5 : 0;
            const reach = Math.max(f.len + tail, f.width * 0.5 + f.trans + 10) + 18;
            f.r2 = reach * reach;
            field.features.push(f);
            items.push(f);
          });
          out.parks.push({ name: zone.name, sizes: zone.sizes || '', features: items });
        });
      }
    }

    applyFeatures(field);

    /* ---- 5. points of interest ---- */
    if (mapDef.pois) {
      mapDef.pois.forEach((p) => {
        const w = proj.toWorld(p.at[0], p.at[1]);
        out.pois.push({ name: p.name, kind: p.kind, pos: new THREE.Vector3(w.x, field.demAt(w.x, w.z), w.z) });
      });
    }

    return out;
  }

  /* ---------- procedural heightfields for the non-real maps ---------- */
  function buildProcedural(mapDef) {
    const yard = mapDef.procedural === 'yard';
    // the park is long and narrow, and its posts are close enough together
    // to hold a halfpipe wall
    const NX = yard ? 70 : 170, NZ = yard ? 215 : 170, CELL = yard ? 9 : 26;
    const proj = U.makeProjection(35.33, -111.70);
    const elev = new Float32Array(NX * NZ);
    const baseM = ft(mapDef.stats.baseFt);
    const topM = ft(mapDef.stats.summitFt);
    const rng = U.makeRng(mapDef.procedural === 'park' ? 20260 : yard ? 31405 : 77311);
    const sx = rng() * 1000, sz = rng() * 1000;

    // The yard's fall line is built, not found: integrate a pitch profile
    // down the hill — a flat drop-in pad, a long consistent park pitch with
    // a little undulation, then a flat runout — and scale it to the stats.
    let yardRow = null;
    if (yard) {
      yardRow = new Float32Array(NZ);
      const drop = new Float32Array(NZ);
      let acc = 0;
      for (let r = 0; r < NZ; r++) {
        drop[r] = acc;
        const v = r / (NZ - 1);
        const deg = v > 0.93 ? 3.5 : 15.5 - 2.2 * Math.sin(v * Math.PI * 2);
        acc += Math.tan(deg * DEG);
      }
      for (let r = 0; r < NZ; r++) yardRow[r] = lerp(topM, baseM, drop[r] / acc);
    }

    for (let r = 0; r < NZ; r++) {
      for (let c = 0; c < NX; c++) {
        const u = c / (NX - 1), v = r / (NZ - 1);
        let h;
        if (yard) {
          h = yardRow[r];
          // A corridor: 60-odd metres of flat park either side of the
          // centreline, then treed valley walls that close it in.
          const m = Math.abs(u - 0.5) * (NX - 1) * CELL;
          const g = Math.max(0, m - 62) / 120;
          h += 140 * (1 - Math.exp(-g * g * 0.9));
          h += C7.vnoise(c * 0.05 + sx, r * 0.05 + sz, 11) * 0.5;
        } else if (mapDef.procedural === 'park') {
          // a long, consistent pitch with gentle side walls
          h = lerp(topM, baseM, smoothstep(clamp(v * 1.04, 0, 1)));
          const across = (u - 0.5) * 2;
          h += across * across * 58;
          h += C7.vnoise(c * 0.09 + sx, r * 0.09 + sz, 11) * 1.6;
        } else {
          // a broad basin with ribs and spines
          const ridge = Math.abs(C7.vnoise(c * 0.035 + sx, r * 0.035 + sz, 5));
          h = lerp(baseM, topM, smoothstep(clamp(v * 1.08, 0, 1)));
          h += (1 - ridge) * 95 * smoothstep(v);
          h += C7.vnoise(c * 0.075, r * 0.075, 9) * 22;
          h += C7.vnoise(c * 0.17, r * 0.17, 23) * 7;
          const across = (u - 0.5) * 2;
          h += across * across * 120;
        }
        elev[r * NX + c] = h;
      }
    }
    const spanX = (NX - 1) * CELL, spanZ = (NZ - 1) * CELL;
    const dLat = spanZ / proj.mPerLat, dLon = spanX / proj.mPerLon;
    const field = new C7.Heightfield({
      nlat: NZ, nlon: NX, elev,
      bounds: { lat0: 35.33 - dLat / 2, lat1: 35.33 + dLat / 2, lon0: -111.70 - dLon / 2, lon1: -111.70 + dLon / 2 },
    }, proj);
    return { field, proj };
  }

  C7.buildWorld = buildWorld;
  C7.DIFF_COLOR = DIFF_COLOR;
})(window.C7);
