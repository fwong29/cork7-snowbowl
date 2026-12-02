/* ============================================================
   Cork7 AZ — world construction
   Builds the heightfield, routes the trails down it, solves the
   lift lines, places park features, and assembles the scene.
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, smoothstep, ft, toFt, DEG } = U;

  const DIFF_COLOR = { green: 0x3fae5a, blue: 0x3f86d6, black: 0x1b1b22, dblack: 0x1b1b22 };

  /* ---------- terrain features (kickers) live inside the heightfield ---------- */
  function applyFeatures(field) {
    const feats = field.features || [];
    if (!feats.length) return;
    const baseHeightAt = field.heightAt.bind(field);
    field.featureHeight = function (x, z) {
      let add = 0;
      for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        const dx = x - f.x, dz = z - f.z;
        if (dx * dx + dz * dz > f.r2) continue;
        const u = dx * f.dx + dz * f.dz;
        const v = dx * -f.dz + dz * f.dx;
        if (u < 0 || u > f.len) continue;
        const hw = f.width * 0.5;
        if (Math.abs(v) > hw) continue;
        const t = u / f.len;
        // ramp rises to the lip, then the lip kicks up a touch
        // a real kicker is concave: mellow at the base, steepest at the lip
        const tc = clamp(t, 0, 1);
        const profile = Math.pow(tc, 1.7) * (1 + 0.26 * smoothstep(clamp((tc - 0.74) / 0.26, 0, 1)));
        const lat = Math.cos((v / hw) * Math.PI * 0.5);
        add += f.height * profile * lat * lat;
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
              r2: (len + 16) * (len + 16), kind: 'jump',
            };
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
    const NX = 170, NZ = 170, CELL = 26;
    const proj = U.makeProjection(35.33, -111.70);
    const elev = new Float32Array(NX * NZ);
    const baseM = ft(mapDef.stats.baseFt);
    const topM = ft(mapDef.stats.summitFt);
    const rng = U.makeRng(mapDef.id === 'park' ? 20260 : 77311);
    const sx = rng() * 1000, sz = rng() * 1000;

    for (let r = 0; r < NZ; r++) {
      for (let c = 0; c < NX; c++) {
        const u = c / (NX - 1), v = r / (NZ - 1);
        let h;
        if (mapDef.id === 'park') {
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
