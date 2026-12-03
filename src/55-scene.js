/* ============================================================
   Cork7 AZ — scene assembly and rendering helpers
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, smoothstep, ft, DEG } = U;

  /* Cork7's own light: high-key and overcast, the snow almost white, the
     distance washing out into the sky rather than going blue. `sunI` and
     `hemiI` are the two light intensities the scene is lit with. */
  const SKIES = {
    overcast: { top: 0xa6bbcd, hor: 0xeef2f6, sun: 0xffffff, fog: 0xe6ecf1, light: 0xffffff, amb: 0xd6e0e8,
                fogNear: 220, fogFar: 2400, sunI: 1.05, hemiI: 1.35 },
    bluebird: { top: 0x4e86c6, hor: 0xd8e8f6, sun: 0xfff8ec, fog: 0xd3e3f1, light: 0xfffaf0, amb: 0xbdd2e6,
                fogNear: 520, fogFar: 4200, sunI: 1.5, hemiI: 1.08 },
    dusk:     { top: 0x2a2f58, hor: 0xeaa07c, sun: 0xffd9a0, fog: 0xb6a2b4, light: 0xffd4ae, amb: 0x8f8fb5,
                fogNear: 700, fogFar: 3800, sunI: 1.45, hemiI: 0.95 },
    storm:    { top: 0x6b7686, hor: 0xd3dae2, sun: 0xeef3f8, fog: 0xcdd6de, light: 0xe8eff6, amb: 0xb3bfcb,
                fogNear: 300, fogFar: 2100, sunI: 0.7, hemiI: 1.45 },
  };

  /* ---------------- snow surface texture ----------------
     The terrain mesh has ~12 m posts, so nothing finer than about 25 m can
     exist in the geometry. A tiling grain texture gives the snow something
     to catch the light at close range. */
  let _snowTex = null;
  function snowTexture() {
    if (_snowTex) return _snowTex;
    const N = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(N, N);
    const d = img.data;
    const rng = U.makeRng(90210);
    // a few octaves of tiling value noise
    const oct = [4, 9, 23, 61];
    const amp = [0.42, 0.28, 0.19, 0.11];
    const grids = oct.map((o) => {
      const g = new Float32Array(o * o);
      for (let i = 0; i < g.length; i++) g[i] = rng();
      return g;
    });
    const samp = (gi, u, v) => {
      const o = oct[gi], g = grids[gi];
      const x = u * o, y = v * o;
      const i0 = Math.floor(x) % o, j0 = Math.floor(y) % o;
      const i1 = (i0 + 1) % o, j1 = (j0 + 1) % o;
      const tx = smoothstep(x - Math.floor(x)), ty = smoothstep(y - Math.floor(y));
      return lerp(lerp(g[j0 * o + i0], g[j0 * o + i1], tx),
                  lerp(g[j1 * o + i0], g[j1 * o + i1], tx), ty);
    };
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const u = i / N, v = j / N;
        let n = 0, tot = 0;
        for (let k = 0; k < oct.length; k++) { n += samp(k, u, v) * amp[k]; tot += amp[k]; }
        n /= tot;
        const val = clamp(208 + (n - 0.5) * 96, 0, 255) | 0;
        const o = (j * N + i) * 4;
        d[o] = val; d[o + 1] = val; d[o + 2] = Math.min(255, val + 6); d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    _snowTex = tex;
    return tex;
  }

  /* ---------------- terrain mesh ---------------- */
  function buildTerrain(world, sky) {
    const f = world.field;
    // posts per DEM cell. The real maps are already sampled at about 10 m,
    // which is finer than the mesh needs; the built courses are coarser and
    // want the extra subdivision.
    const UP = f.nx * f.nz > 120000 ? 1 : 2;
    const nx = (f.nx - 1) * UP + 1;
    const nz = (f.nz - 1) * UP + 1;
    const dx = (f.x1 - f.x0) / (nx - 1);
    const dz = (f.z1 - f.z0) / (nz - 1);

    const count = nx * nz;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const treeline = ft(world.def.treelineFt ?? 11400);
    // below this the cover thins out and the ground shows through; a built
    // park is machine-made top to bottom, so it sets this out of the way
    const dirtLine = ft(world.def.dirtFt ?? 8900);

    const cSnow = new THREE.Color(0xf1f5fa);     // off-piste, wind-worked
    const cGroom = new THREE.Color(0xfbfdff);   // freshly pisted corduroy
    const cShade = new THREE.Color(0xa8bccf);
    const cWarm = new THREE.Color(0xfefdf8);
    const cRock = new THREE.Color(0x7d8794);
    const cDirt = new THREE.Color(0x8d9088);
    const tmp = new THREE.Color();

    let p = 0;
    for (let j = 0; j < nz; j++) {
      const z = f.z0 + j * dz;
      for (let i = 0; i < nx; i++) {
        const x = f.x0 + i * dx;
        const g = f.groomAt(x, z);
        const y = f.demAt(x, z) + f.detailAt(x, z, g);
        pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
        uvs[(p / 3) * 2] = (x - f.x0) / 26;      // one tile per 26 m
        uvs[(p / 3) * 2 + 1] = (z - f.z0) / 26;

        // slope for shading and for exposing rock on the steeps
        const hL = f.demAt(x - 14, z), hR = f.demAt(x + 14, z);
        const hD = f.demAt(x, z - 14), hU = f.demAt(x, z + 14);
        const gx = (hR - hL) / 28, gz = (hU - hD) / 28;
        const slope = Math.atan(Math.hypot(gx, gz));

        // sun comes from the south-west, so west faces catch the light
        const lit = clamp(0.5 + (-gx * 1.45 + gz * 0.65), 0.0, 1.35);

        tmp.copy(cSnow).lerp(cGroom, g);
        // only a hint of baked shading - the directional light does the rest,
        // otherwise the two stack up and flatten the whole face to grey
        tmp.lerp(cShade, clamp(1 - lit, 0, 1) * 0.30);
        if (lit > 1.0) tmp.lerp(cWarm, Math.min((lit - 1.0) * 0.55, 0.4));
        const alpine = clamp((y - treeline) / 140, 0, 1);
        const bare = clamp((slope - 36 * DEG) / (16 * DEG), 0, 1) * (0.35 + 0.65 * alpine);
        if (bare > 0.001) tmp.lerp(cRock, bare * 0.85 * (1 - g));
        if (y < dirtLine) tmp.lerp(cDirt, clamp((dirtLine - y) / 90, 0, 1) * 0.5);

        col[p] = tmp.r; col[p + 1] = tmp.g; col[p + 2] = tmp.b;
        p += 3;
      }
    }

    const idx = new (count > 65535 ? Uint32Array : Uint16Array)((nx - 1) * (nz - 1) * 6);
    let q = 0;
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = b;
        idx[q++] = b; idx[q++] = c; idx[q++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();

    const tex = snowTexture();
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true, map: tex, bumpMap: tex, bumpScale: 0.55,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return mesh;
  }

  /* ---------------- forest ---------------- */
  function buildTrees(world) {
    const f = world.field;
    const treeline = ft(world.def.treelineFt ?? 11400);
    // below this the cover thins out and the ground shows through; a built
    // park is machine-made top to bottom, so it sets this out of the way
    const dirtLine = ft(world.def.dirtFt ?? 8900);
    const rng = U.makeRng(4242);
    // Real cover, not a scattering: the San Francisco Peaks are thick
    // ponderosa and fir below the treeline, so the count follows the area
    // of the map rather than being one number for all of them.
    const areaKm2 = Math.abs((f.x1 - f.x0) * (f.z1 - f.z0)) / 1e6;
    const MAX = world.def.trees != null
      ? world.def.trees : Math.min(48000, Math.round(areaKm2 * 2200));
    const treeFloor = ft(world.def.treeFloorFt ?? 8750);

    // One cone per tree. It needs height segments as well as radial ones:
    // with a single band the only vertices are the apex and the base ring,
    // so a snow cap painted into the vertex colours would just smear into a
    // gradient down the whole tree.
    const geo = new THREE.ConeGeometry(1.0, 1, 6, 3);
    geo.translate(0, 0.5, 0);
    // three multiplies instanceColor into vColor, but only applies vColor when
    // USE_COLOR is set - so the geometry needs a (white) colour attribute too.
    // Snow sits on the branches: the cone's own vertex colour runs from the
    // instance tint at the base to near-white at the apex, so every tree gets
    // a cap for free. Three multiplies instanceColor into vColor, and only
    // applies vColor at all when USE_COLOR is set, so this attribute is both
    // the cap and the thing that makes the instance tint show up.
    const pA = geo.attributes.position;
    const shade = new Float32Array(pA.count * 3);
    for (let i = 0; i < pA.count; i++) {
      const t = clamp(pA.getY(i), 0, 1);               // 0 base .. 1 apex
      const cap = smoothstep(clamp((t - 0.52) / 0.30, 0, 1));
      const v = lerp(1, 11.5, cap);                    // whitens the dark tint
      shade[i * 3] = v; shade[i * 3 + 1] = v * 0.94; shade[i * 3 + 2] = v * 0.98;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const inst = new THREE.InstancedMesh(geo, mat, MAX);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const m = new THREE.Matrix4();
    const qt = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const pv = new THREE.Vector3();
    const col = new THREE.Color();
    const spots = [];
    let n = 0, tries = 0;

    while (n < MAX && tries < MAX * 14) {
      tries++;
      const x = lerp(f.x0, f.x1, rng());
      const z = lerp(f.z0, f.z1, rng());
      const y = f.demAt(x, z);
      if (y > treeline - rng() * 70) continue;
      if (y < treeFloor) continue;
      if (f.groomAt(x, z) > 0.24) continue;
      const fl = f.fallLine(x, z);
      if (fl.slope > 41 * DEG) continue;

      const h = lerp(7, 19, rng() * rng() + 0.2);
      const w = h * lerp(0.30, 0.44, rng());
      scl.set(w, h, w);
      qt.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      pv.set(x, y - h * 0.08, z);
      m.compose(pv, qt, scl);
      inst.setMatrixAt(n, m);
      const tint = 0.70 + rng() * 0.38;
      col.setRGB(0.070 * tint, 0.150 * tint, 0.135 * tint);
      inst.setColorAt(n, col);
      spots.push(x, z, w * 0.55);
      n++;
    }
    inst.count = n;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    inst.userData.spots = new Float32Array(spots);
    return inst;
  }

  /** uniform grid over tree trunks, so the glades actually hurt */
  class TreeGrid {
    constructor(spots, cell = 40) {
      this.cell = cell; this.map = new Map(); this.spots = spots;
      for (let i = 0; i < spots.length; i += 3) {
        const k = this.key(spots[i], spots[i + 1]);
        let a = this.map.get(k);
        if (!a) this.map.set(k, (a = []));
        a.push(i);
      }
    }
    key(x, z) { return ((Math.floor(x / this.cell) * 73856093) ^ (Math.floor(z / this.cell) * 19349663)) | 0; }
    /** nearest trunk within `reach`, or null */
    hit(x, z, reach) {
      const s = this.spots, c = this.cell;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const a = this.map.get(this.key(x + ox * c, z + oz * c));
          if (!a) continue;
          for (let n = 0; n < a.length; n++) {
            const i = a[n];
            const dx = x - s[i], dz = z - s[i + 1];
            const r = s[i + 2] + reach;
            if (dx * dx + dz * dz < r * r) return { x: s[i], z: s[i + 1] };
          }
        }
      }
      return null;
    }
  }

  /** merge a few non-indexed geometries, assigning a colour slot per part */
  function mergeSimple(geos, slots) {
    const PALETTE = [new THREE.Color(0x4a3a2c), new THREE.Color(0xffffff)];
    let total = 0;
    const nonIndexed = geos.map((g) => {
      const ng = g.index ? g.toNonIndexed() : g;
      total += ng.attributes.position.count;
      return ng;
    });
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    let o = 0;
    nonIndexed.forEach((g, gi) => {
      const pa = g.attributes.position.array;
      const na = g.attributes.normal ? g.attributes.normal.array : null;
      const c = PALETTE[slots[gi]];
      for (let i = 0; i < g.attributes.position.count; i++) {
        pos[(o + i) * 3] = pa[i * 3]; pos[(o + i) * 3 + 1] = pa[i * 3 + 1]; pos[(o + i) * 3 + 2] = pa[i * 3 + 2];
        if (na) { nor[(o + i) * 3] = na[i * 3]; nor[(o + i) * 3 + 1] = na[i * 3 + 1]; nor[(o + i) * 3 + 2] = na[i * 3 + 2]; }
        col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b;
      }
      o += g.attributes.position.count;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
  }

  /* ---------------- lifts ---------------- */
  function buildLifts(world) {
    const g = new THREE.Group();
    const f = world.field;
    const towerMat = new THREE.MeshLambertMaterial({ color: 0x9aa3ad });
    const cableMat = new THREE.LineBasicMaterial({ color: 0x3a3f46 });
    const carMat = new THREE.MeshLambertMaterial({ color: 0xd8232a });
    const glassMat = new THREE.MeshLambertMaterial({ color: 0x2b3440 });

    world.lifts.forEach((lift) => {
      const span = lift.top.clone().sub(lift.base);
      const len = span.length();
      const dir = span.clone().normalize();
      const nTow = Math.max(2, Math.round(len / 130));
      const cablePts = [];
      const carrier = lift.kind === 'carpet' ? null : new THREE.Group();

      for (let i = 0; i <= nTow; i++) {
        const t = i / nTow;
        const px = lerp(lift.base.x, lift.top.x, t);
        const pz = lerp(lift.base.z, lift.top.z, t);
        const gy = f.demAt(px, pz);
        const hgt = lift.kind === 'carpet' ? 1.2 : lerp(7, 11, Math.sin(t * Math.PI) * 0.6 + 0.2);
        if (lift.kind !== 'carpet') {
          const tow = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, hgt, 6), towerMat);
          tow.position.set(px, gy + hgt / 2, pz);
          g.add(tow);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.3, 0.3), towerMat);
          arm.position.set(px, gy + hgt, pz);
          arm.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-dir.z, 0, dir.x).normalize());
          g.add(arm);
        }
        cablePts.push(new THREE.Vector3(px, gy + hgt - 0.2, pz));
      }

      if (lift.kind !== 'carpet') {
        for (const side of [-1, 1]) {
          const off = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(side * 1.5);
          const pts = cablePts.map((p) => p.clone().add(off));
          g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
        }
        // carriers
        const isGondola = lift.kind === 'gondola';
        const nCars = Math.max(6, Math.round(len / 90));
        const carGeo = isGondola ? new THREE.BoxGeometry(1.9, 2.3, 2.1) : new THREE.BoxGeometry(2.6, 0.22, 1.1);
        const backGeo = new THREE.BoxGeometry(2.6, 1.5, 0.18);
        for (let i = 0; i < nCars; i++) {
          const car = new THREE.Group();
          const body = new THREE.Mesh(carGeo, isGondola ? glassMat : carMat);
          car.add(body);
          if (!isGondola) {
            const back = new THREE.Mesh(backGeo, carMat);
            back.position.set(0, 0.8, -0.5);
            car.add(back);
          }
          car.userData.t = i / nCars;
          car.userData.side = i % 2 ? 1 : -1;
          carrier.add(car);
        }
        carrier.userData = { lift, cablePts, dir, len };
        g.add(carrier);
        world.carriers = world.carriers || [];
        world.carriers.push(carrier);
      } else {
        const belt = new THREE.Mesh(
          new THREE.BoxGeometry(1.8, 0.2, len),
          new THREE.MeshLambertMaterial({ color: 0x33383f })
        );
        belt.position.copy(lift.base).lerp(lift.top, 0.5);
        belt.position.y += 0.4;
        belt.lookAt(lift.top.x, belt.position.y, lift.top.z);
        g.add(belt);
      }
    });
    return g;
  }

  /* ---------------- kickers ----------------
     Each takeoff gets its own patch of mesh, sampled from the very same
     height function the physics uses, so what you see is what you ride. */
  function buildKickers(world) {
    const g = new THREE.Group();
    const f = world.field;
    const mat = new THREE.MeshLambertMaterial({ color: 0xfbfdff, map: snowTexture(), bumpMap: snowTexture(), bumpScale: 1.4 });
    (f.features || []).forEach((k) => {
      // a pipe or a quarterpipe has a deck outside its stated width, and
      // both need far more posts than a 14 m booter to read as smooth
      const margin = k.kind === 'pipe' ? 7.5 : k.kind === 'qp' ? 5.5 : 6;
      const halfW = k.width * 0.5 + margin;
      const tail = k.kind === 'jump' ? k.height * 10.5 : 0;
      const NU = clamp(Math.round((k.len + tail + margin * 1.6) / 1.1), 20, 170);
      const NV = clamp(Math.round((halfW * 2) / 1.1), 13, 120);
      const u0 = -margin, u1 = k.len + tail + margin * 0.6;
      const pos = new Float32Array(NU * NV * 3);
      const uv = new Float32Array(NU * NV * 2);
      let p = 0;
      for (let j = 0; j < NV; j++) {
        const v = lerp(-halfW, halfW, j / (NV - 1));
        for (let i = 0; i < NU; i++) {
          const u = lerp(u0, u1, i / (NU - 1));
          const x = k.x + k.dx * u - k.dz * v;
          const z = k.z + k.dz * u + k.dx * v;
          pos[p] = x;
          pos[p + 1] = f.heightAt(x, z) + 0.03;
          pos[p + 2] = z;
          uv[(p / 3) * 2] = x / 17;
          uv[(p / 3) * 2 + 1] = z / 17;
          p += 3;
        }
      }
      const idx = [];
      for (let j = 0; j < NV - 1; j++) {
        for (let i = 0; i < NU - 1; i++) {
          const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, mat));
    });
    return g;
  }

  /* ---------------- park hardware ---------------- */
  function buildParkProps(world) {
    const g = new THREE.Group();
    const railMat = new THREE.MeshLambertMaterial({ color: 0xcfd6dd });
    const boxMat = new THREE.MeshLambertMaterial({ color: 0x2f6fb5 });
    const legMat = new THREE.MeshLambertMaterial({ color: 0x4a5058 });

    world.rails.forEach((r) => {
      const isBox = r.kind === 'box';
      const topA = r.top, topB = r.topB != null ? r.topB : r.top;
      // the two deck ends, each at its own height: a down-rail slopes
      const A = new THREE.Vector3(r.a.x, r.a.y + topA, r.a.z);
      const B = new THREE.Vector3(r.b.x, r.b.y + topB, r.b.z);
      const span = A.distanceTo(B);
      const mid = A.clone().lerp(B, 0.5);

      const geo = isBox
        ? new THREE.BoxGeometry(r.width, 0.16, span)
        : new THREE.CylinderGeometry(r.width * 0.5, r.width * 0.5, span, 8);
      const mesh = new THREE.Mesh(geo, isBox ? boxMat : railMat);
      if (!isBox) mesh.rotation.x = Math.PI / 2;
      mesh.position.copy(mid);
      mesh.lookAt(B);                        // +Z of the geometry runs along the deck
      if (!isBox) mesh.rotateX(Math.PI / 2);
      g.add(mesh);

      const legs = Math.max(2, Math.round(span / 3.5));
      for (let k = 0; k <= legs; k++) {
        const t = k / legs;
        const px = lerp(r.a.x, r.b.x, t), pz = lerp(r.a.z, r.b.z, t);
        const ground = lerp(r.a.y, r.b.y, t);
        const h = lerp(topA, topB, t);
        if (h < 0.12) continue;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, h, 5), legMat);
        leg.position.set(px, ground + h / 2, pz);
        g.add(leg);
      }
    });
    return g;
  }

  /* ---------------- lodges, signs, boundary ---------------- */
  function buildPois(world) {
    const g = new THREE.Group();
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x6b5542 });
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x3a3f46 });
    const snowMat = new THREE.MeshLambertMaterial({ color: 0xf4f8fc });

    world.pois.forEach((p) => {
      if (p.kind !== 'lodge') return;
      const b = new THREE.Group();
      const w = 22, d = 14, h = 6;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      body.position.y = h / 2;
      b.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) * 0.52, 4.2, 4), roofMat);
      roof.position.y = h + 2.0;
      roof.rotation.y = Math.PI / 4;
      b.add(roof);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) * 0.53, 1.1, 4), snowMat);
      cap.position.y = h + 3.6;
      cap.rotation.y = Math.PI / 4;
      b.add(cap);
      b.position.copy(p.pos);
      g.add(b);
    });
    return g;
  }

  /** difficulty marker poles down the edge of each trail */
  function buildTrailMarkers(world) {
    const g = new THREE.Group();
    const geo = new THREE.CylinderGeometry(0.085, 0.085, 2.1, 4);
    const byDiff = {};
    Object.entries(C7.DIFF_COLOR).forEach(([k, v]) => {
      byDiff[k] = new THREE.MeshLambertMaterial({ color: v });
    });
    const f = world.field;
    world.trails.forEach((t) => {
      const every = Math.max(9, Math.round(t.pts.length / 3));
      for (let i = 2; i < t.pts.length - 1; i += every) {
        const a = t.pts[i], b = t.pts[i + 1] || t.pts[i - 1];
        let dx = b.x - a.x, dz = b.z - a.z;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const px = a.x - dz * (t.halfW + 2.5), pz = a.z + dx * (t.halfW + 2.5);
        const m = new THREE.Mesh(geo, byDiff[t.diff] || byDiff.blue);
        m.position.set(px, f.heightAt(px, pz) + 1.0, pz);
        g.add(m);
      }
    });
    return g;
  }

  /* ---------------- the rider ---------------- */
  function buildRider() {
    const g = new THREE.Group();
    const jacket = new THREE.MeshLambertMaterial({ color: 0xe8522f });
    const pants = new THREE.MeshLambertMaterial({ color: 0x24303f });
    const skin = new THREE.MeshLambertMaterial({ color: 0xe8b48c });
    const skiMat = new THREE.MeshLambertMaterial({ color: 0xf2d437 });
    const helmet = new THREE.MeshLambertMaterial({ color: 0x1b1f26 });

    const body = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.30, 0.52, 4, 8), jacket);
    torso.position.y = 1.16;
    body.add(torso);
    const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.30, 4, 8), pants);
    hips.position.y = 0.76;
    body.add(hips);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), helmet);
    head.position.y = 1.68;
    body.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.12, 0.08), new THREE.MeshLambertMaterial({ color: 0x55d6e8 }));
    visor.position.set(0, 1.70, 0.19);
    body.add(visor);

    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.52, 4, 6), pants);
      leg.position.set(s * 0.17, 0.38, 0);
      leg.name = 'leg' + s;
      body.add(leg);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.46, 4, 6), jacket);
      arm.position.set(s * 0.42, 1.20, 0);
      arm.rotation.z = s * 0.42;
      arm.name = 'arm' + s;
      body.add(arm);
      const ski = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 1.80), skiMat);
      ski.position.set(s * 0.19, 0.045, 0.12);
      ski.name = 'ski' + s;
      body.add(ski);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 4), skiMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(s * 0.19, 0.10, 1.05);
      body.add(tip);
    }
    g.add(body);
    g.userData.body = body;
    return g;
  }

  /* ---------------- sky ---------------- */
  function buildSky(key) {
    const s = SKIES[key] || SKIES.bluebird;
    const geo = new THREE.SphereGeometry(8000, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(s.top) },
        hor: { value: new THREE.Color(s.hor) },
      },
      vertexShader: `varying float vH; void main(){ vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 hor; varying float vH;
        void main(){
          // a long, soft climb out of the horizon haze, the way an overcast
          // day actually looks - no hard band where the sky meets the snow
          float t = clamp(vH * 0.92 + 0.04, 0.0, 1.0);
          gl_FragColor = vec4(mix(hor, top, pow(t, 1.45)), 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return { mesh, spec: s };
  }

  /* ---------------- snow spray ---------------- */
  class Spray {
    constructor(scene, max = 900) {
      this.max = max;
      this.pos = new Float32Array(max * 3);
      this.vel = new Float32Array(max * 3);
      this.life = new Float32Array(max);
      this.alpha = new Float32Array(max);
      this.head = 0;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
      geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { size: { value: 46 } },
        vertexShader: `attribute float alpha; varying float vA; uniform float size;
          void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = size / max(1.0, -mv.z) * 14.0; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying float vA;
          void main(){ vec2 d = gl_PointCoord - 0.5; float m = smoothstep(0.5, 0.06, length(d));
          if (m*vA < 0.01) discard; gl_FragColor = vec4(1.0,1.0,1.0, m*vA*0.85); }`,
      });
      this.points = new THREE.Points(geo, mat);
      this.points.frustumCulled = false;
      this.geo = geo;
      scene.add(this.points);
    }
    emit(x, y, z, vx, vy, vz, n) {
      for (let k = 0; k < n; k++) {
        const i = this.head = (this.head + 1) % this.max;
        this.pos[i * 3] = x; this.pos[i * 3 + 1] = y + 0.1; this.pos[i * 3 + 2] = z;
        this.vel[i * 3] = vx + (Math.random() - 0.5) * 3.2;
        this.vel[i * 3 + 1] = vy + Math.random() * 2.6;
        this.vel[i * 3 + 2] = vz + (Math.random() - 0.5) * 3.2;
        this.life[i] = 0.55 + Math.random() * 0.5;
        this.alpha[i] = 1;
      }
    }
    update(dt) {
      for (let i = 0; i < this.max; i++) {
        if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
        this.life[i] -= dt;
        this.alpha[i] = clamp(this.life[i] * 1.5, 0, 1);
        this.vel[i * 3 + 1] -= 7 * dt;
        this.pos[i * 3] += this.vel[i * 3] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.alpha.needsUpdate = true;
    }
  }

  C7.scene = { buildTerrain, buildTrees, buildLifts, buildParkProps, buildKickers, buildPois, buildTrailMarkers, buildRider, buildSky, Spray, SKIES, TreeGrid };
})(window.C7);
