/* ============================================================
   Cork7 AZ — terrain: real USGS heightfield + groomed trail corridors
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, smoothstep } = U;

  /* ---------- value noise, for sub-DEM surface detail ---------- */
  function hash2(ix, iz, seed) {
    let h = ix * 374761393 + iz * 668265263 + seed * 1442695040888963407;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, z, seed) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = smoothstep(x - ix), fz = smoothstep(z - iz);
    const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
    const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fz) * 2 - 1;
  }

  /* ============================================================
     Heightfield — wraps a DEM grid in world-metre space.
     Grid is row-major, rows south->north, cols west->east.
     World: +X east, +Z south (north is -Z), +Y up.
     ============================================================ */
  class Heightfield {
    constructor(dem, proj) {
      this.proj = proj;
      this.nx = dem.nlon;
      this.nz = dem.nlat;
      this.elev = dem.elev;                 // Float32Array, metres, row-major

      const sw = proj.toWorld(dem.bounds.lat0, dem.bounds.lon0);
      const ne = proj.toWorld(dem.bounds.lat1, dem.bounds.lon1);
      this.x0 = sw.x; this.x1 = ne.x;
      this.z0 = ne.z; this.z1 = sw.z;       // z0 = north edge (smaller), z1 = south edge
      this.dx = (this.x1 - this.x0) / (this.nx - 1);
      this.dz = (this.z1 - this.z0) / (this.nz - 1);

      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < this.elev.length; i++) {
        const e = this.elev[i];
        if (e < lo) lo = e;
        if (e > hi) hi = e;
      }
      this.minElev = lo; this.maxElev = hi;

      // surface-detail + grooming fields, filled in by the map builder
      this.trailMask = null;   // 0 = off-piste, 1 = groomed corridor centre
      this.trailId = null;     // Int16Array, -1 = none
      this.maskNx = 0; this.maskNz = 0;
      this.detailSeed = 1337;
      this.moguls = 1.0;
      this.features = [];
    }

    /** raw bilinear DEM elevation at world (x,z), clamped at the edges */
    demAt(x, z) {
      const fx = clamp((x - this.x0) / this.dx, 0, this.nx - 1.001);
      const fz = clamp((z - this.z0) / this.dz, 0, this.nz - 1.001);
      const ix = fx | 0, iz = fz | 0;
      const tx = fx - ix, tz = fz - iz;
      // row index counts north->south in our z ordering, so flip to grid rows
      const r0 = this.nz - 1 - iz, r1 = r0 - 1;
      const e = this.elev;
      const a = e[r0 * this.nx + ix],     b = e[r0 * this.nx + ix + 1];
      const c = e[r1 * this.nx + ix],     d = e[r1 * this.nx + ix + 1];
      return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
    }

    /** groom factor 0..1 at world (x,z) — 1 inside a pisted trail */
    groomAt(x, z) {
      if (!this.trailMask) return 0;
      const fx = clamp((x - this.x0) / this.mdx, 0, this.maskNx - 1.001);
      const fz = clamp((z - this.z0) / this.mdz, 0, this.maskNz - 1.001);
      const ix = fx | 0, iz = fz | 0;
      const tx = fx - ix, tz = fz - iz;
      const m = this.trailMask, w = this.maskNx;
      const a = m[iz * w + ix],       b = m[iz * w + ix + 1];
      const c = m[(iz + 1) * w + ix], d = m[(iz + 1) * w + ix + 1];
      return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
    }

    trailIdAt(x, z) {
      if (!this.trailId) return -1;
      const ix = Math.round(clamp((x - this.x0) / this.mdx, 0, this.maskNx - 1));
      const iz = Math.round(clamp((z - this.z0) / this.mdz, 0, this.maskNz - 1));
      return this.trailId[iz * this.maskNx + ix];
    }

    /** surface detail above the DEM: smooth on-piste, mogulled and rocky off it */
    detailAt(x, z, groom) {
      const s = this.detailSeed;
      // broad rolls that survive grooming (terrain character, not noise)
      let d = vnoise(x * 0.0115, z * 0.0115, s) * 1.9;
      d += vnoise(x * 0.0268, z * 0.0268, s + 7) * 0.85;
      const rough = (1 - groom) * this.moguls;
      if (rough > 0.001) {
        // off-piste: moguls and wind texture
        // the render mesh has ~12 m posts, so anything finer than about 25 m
        // cannot be drawn and only shows up as a diamond grid of aliasing
        d += vnoise(x * 0.040, z * 0.040, s + 13) * 1.30 * rough;
        d += vnoise(x * 0.050, z * 0.050, s + 29) * 0.42 * rough;
      }
      // grooming planes the corridor without erasing its roll
      return d * (1 - 0.42 * groom);
    }

    /** final skiable surface height */
    heightAt(x, z) {
      const g = this.groomAt(x, z);
      return this.demAt(x, z) + this.detailAt(x, z, g);
    }

    /** true over a built feature; overridden once park features exist */
    onFeature() { return false; }

    /** surface normal by central differences */
    normalAt(x, z, out) {
      const e = 3.0;
      const hL = this.heightAt(x - e, z), hR = this.heightAt(x + e, z);
      const hD = this.heightAt(x, z - e), hU = this.heightAt(x, z + e);
      const nx = hL - hR, ny = 2 * e, nz = hD - hU;
      const inv = 1 / Math.hypot(nx, ny, nz);
      out.set(nx * inv, ny * inv, nz * inv);
      return out;
    }

    /** downhill unit vector (x,z) and slope angle in radians, from the DEM only */
    fallLine(x, z) {
      const e = 12.0;
      const gx = (this.demAt(x + e, z) - this.demAt(x - e, z)) / (2 * e);
      const gz = (this.demAt(x, z + e) - this.demAt(x, z - e)) / (2 * e);
      const len = Math.hypot(gx, gz);
      if (len < 1e-6) return { x: 0, z: 0, slope: 0 };
      return { x: -gx / len, z: -gz / len, slope: Math.atan(len) };
    }

    inBounds(x, z, pad = 0) {
      return x > this.x0 + pad && x < this.x1 - pad && z > this.z0 + pad && z < this.z1 - pad;
    }

    /* ---------- grooming raster ---------- */
    allocMask(cell) {
      this.mdx = cell; this.mdz = cell;
      this.maskNx = Math.ceil((this.x1 - this.x0) / cell) + 1;
      this.maskNz = Math.ceil((this.z1 - this.z0) / cell) + 1;
      const n = this.maskNx * this.maskNz;
      this.trailMask = new Float32Array(n);
      this.trailId = new Int16Array(n).fill(-1);
    }

    /** stamp a trail polyline into the groom raster */
    stampTrail(points, halfWidth, id, strength = 1) {
      const cell = this.mdx, w = this.maskNx, h = this.maskNz;
      const feather = halfWidth * 0.55 + 7;
      const reach = halfWidth + feather;
      for (let k = 0; k < points.length - 1; k++) {
        const ax = points[k].x, az = points[k].z;
        const bx = points[k + 1].x, bz = points[k + 1].z;
        const minX = Math.min(ax, bx) - reach, maxX = Math.max(ax, bx) + reach;
        const minZ = Math.min(az, bz) - reach, maxZ = Math.max(az, bz) + reach;
        const i0 = clamp(Math.floor((minX - this.x0) / cell), 0, w - 1);
        const i1 = clamp(Math.ceil((maxX - this.x0) / cell), 0, w - 1);
        const j0 = clamp(Math.floor((minZ - this.z0) / cell), 0, h - 1);
        const j1 = clamp(Math.ceil((maxZ - this.z0) / cell), 0, h - 1);
        const ex = bx - ax, ez = bz - az;
        const el2 = ex * ex + ez * ez || 1;
        for (let j = j0; j <= j1; j++) {
          const pz = this.z0 + j * cell;
          for (let i = i0; i <= i1; i++) {
            const px = this.x0 + i * cell;
            let t = ((px - ax) * ex + (pz - az) * ez) / el2;
            t = clamp(t, 0, 1);
            const dxp = px - (ax + ex * t), dzp = pz - (az + ez * t);
            const d = Math.hypot(dxp, dzp);
            if (d > reach) continue;
            const v = strength * (1 - smoothstep(clamp((d - halfWidth) / feather, 0, 1)));
            const idx = j * w + i;
            if (v > this.trailMask[idx]) {
              this.trailMask[idx] = v;
              if (v > 0.45) this.trailId[idx] = id;
            }
          }
        }
      }
    }

    /* ---------- fall-line tracing: how every run on the map is routed ---------- */
    /**
     * Follow the real mountain downhill from `start` until `stopElev`.
     * `bias` pushes the line sideways (metres of drift per step) so parallel
     * runs fan out across the face the way they do on the real trail map.
     */
    traceRun(start, stopElev, opts = {}) {
      const step = opts.step || 28;
      const maxSteps = opts.maxSteps || 420;
      const momentum = opts.momentum ?? 0.80;
      const bias = opts.bias || 0;
      const biasDecay = opts.biasDecay ?? 0.985;
      const maxSlope = opts.maxSlope ?? 48 * U.DEG;

      const pts = [];
      let x = start.x, z = start.z;
      let dirX = 0, dirZ = 0, b = bias;
      let y = this.demAt(x, z);
      pts.push({ x, z, y });

      for (let s = 0; s < maxSteps; s++) {
        const fl = this.fallLine(x, z);
        if (fl.x === 0 && fl.z === 0) break;
        let tx = fl.x, tz = fl.z;
        // lateral drift, perpendicular to the fall line
        if (Math.abs(b) > 0.001) {
          const px = -tz, pz = tx;
          tx += px * b; tz += pz * b;
          const l = Math.hypot(tx, tz) || 1;
          tx /= l; tz /= l;
        }
        // steer away from anything steeper than a trail would hold
        if (fl.slope > maxSlope) {
          const probeL = this.fallLine(x - tz * 45, z + tx * 45);
          const probeR = this.fallLine(x + tz * 45, z - tx * 45);
          const pick = probeL.slope < probeR.slope ? -1 : 1;
          const ox = tx, oz = tz;
          tx = ox + (-oz * pick) * 0.5; tz = oz + (ox * pick) * 0.5;
          const l = Math.hypot(tx, tz) || 1;
          tx /= l; tz /= l;
        }
        dirX = dirX * momentum + tx * (1 - momentum);
        dirZ = dirZ * momentum + tz * (1 - momentum);
        const dl = Math.hypot(dirX, dirZ) || 1;
        dirX /= dl; dirZ /= dl;

        x += dirX * step; z += dirZ * step;
        b *= biasDecay;
        if (!this.inBounds(x, z, 40)) break;
        const ny = this.demAt(x, z);
        // a run never climbs far; if it does we've hit a bench, nudge on
        if (ny > y + 6) break;
        y = ny;
        pts.push({ x, z, y });
        if (y <= stopElev) break;
      }
      return pts;
    }
  }

  C7.Heightfield = Heightfield;
  C7.vnoise = vnoise;
})(window.C7);
