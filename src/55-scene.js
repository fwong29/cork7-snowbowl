/* ============================================================
   Cork7 AZ — scene assembly and rendering helpers
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, lerp, smoothstep, ft, DEG } = U;

  /* Cork7's own light: high-key and overcast, the snow almost white, the
     distance washing out into the sky rather than going blue. `sunI` and
     `hemiI` are the two light intensities the scene is lit with. */
  /* `dir` points from the ground toward the sun. A winter sun at 35 N sits
     low — around 30 degrees at midday in January — and a low sun is what
     throws the long ridge shadows the snow needs to have any shape at all.
     `shade` is the colour snow goes where the sun does not reach: snow in
     shadow is lit by the sky, so it is blue, not grey. */
  const SKIES = {
    overcast: { top: 0x9db4c9, hor: 0xe4ecf4, sun: 0xffffff, fog: 0xdbe5ee, light: 0xfdfaf4, amb: 0xa8c0d6,
                fogNear: 3200, fogFar: 15000, sunI: 3.35, hemiI: 2.65, rake: 106, elev: 24, shade: 0x33558f, warm: 0xfff2dc },
    bluebird: { top: 0x2f6fb8, hor: 0xc6def2, sun: 0xfff8ec, fog: 0xc2d9ee, light: 0xfff7e8, amb: 0x8fb4da,
                fogNear: 3800, fogFar: 17000, sunI: 5.60, hemiI: 2.15, rake: 115, elev: 17, shade: 0x204a8c, warm: 0xffeec6 },
    dusk:     { top: 0x141a42, hor: 0xd9906c, sun: 0xffd9a0, fog: 0x7d7390, light: 0xffc9a0, amb: 0x5a6494,
                fogNear: 2600, fogFar: 12000, sunI: 4.95, hemiI: 1.85, rake: 136, elev: 11, shade: 0x19255c, warm: 0xffcb9a },
    storm:    { top: 0x5c6773, hor: 0xc2ccd6, sun: 0xeef3f8, fog: 0xbcc7d2, light: 0xe8eff6, amb: 0xa6b4c2,
                fogNear: 700, fogFar: 4200, sunI: 1.30, hemiI: 4.30, rake: 100, elev: 30, shade: 0x4a5f75, warm: 0xe4ebf2 },
  };

  /* ------------- baked terrain light -------------
     A real-time shadow map can only cover a box around the player, so the
     long shadow a ridge throws half a kilometre down the bowl has to be
     worked out once, up front, and baked into the mesh. Two fields, both on
     a half-resolution grid because both are smooth and the softness helps:

       sun  0 in the shadow of the terrain itself, 1 in full sun
       ao   how much of the sky a point can see, so gullies and the insides
            of bowls sit darker than open faces

     The sun pass marches toward the sun with a step that grows as it goes,
     which is what keeps 80,000 posts under a tenth of a second. */
  function bakeTerrainLight(f, dir) {
    const nx = Math.max(16, Math.floor(f.nx / 2));
    const nz = Math.max(16, Math.floor(f.nz / 2));
    const dx = (f.x1 - f.x0) / (nx - 1);
    const dz = (f.z1 - f.z0) / (nz - 1);
    const cell = Math.min(Math.abs(dx), Math.abs(dz));
    const sun = new Float32Array(nx * nz);
    const ao = new Float32Array(nx * nz);

    const hyp = Math.hypot(dir[0], dir[2]) || 1e-6;
    const sx = dir[0] / hyp, sz = dir[2] / hyp;      // horizontal, unit
    const tanE = dir[1] / hyp;                       // rise per metre toward the sun
    const REACH = 1400;

    // eight directions for the sky-occlusion sweep
    const DIRS = 8, RINGS = 6;
    const dvx = new Float32Array(DIRS), dvz = new Float32Array(DIRS);
    for (let k = 0; k < DIRS; k++) {
      const a = (k / DIRS) * Math.PI * 2;
      dvx[k] = Math.sin(a); dvz[k] = Math.cos(a);
    }

    for (let j = 0; j < nz; j++) {
      const z = f.z0 + j * dz;
      for (let i = 0; i < nx; i++) {
        const x = f.x0 + i * dx;
        const y = f.demAt(x, z);

        // --- cast shadow: is anything between here and the sun? ---
        let lit = 1;
        let t = cell * 1.2, step = cell * 1.2;
        while (t < REACH) {
          const h = f.demAt(x + sx * t, z + sz * t) - (y + tanE * t);
          if (h > 0.6) {
            // soften the edge: a blocker only just in the way half-shades
            lit = Math.min(lit, clamp(1 - h / 7, 0, 1));
            if (lit <= 0) break;
          }
          step *= 1.26;
          t += step;
        }
        sun[j * nx + i] = lit;

        // --- sky occlusion: how high is the horizon all around? ---
        let open = 0;
        for (let k = 0; k < DIRS; k++) {
          let hi = 0, r = cell * 1.5;
          for (let g = 0; g < RINGS; g++) {
            const dh = f.demAt(x + dvx[k] * r, z + dvz[k] * r) - y;
            if (dh > 0) hi = Math.max(hi, dh / r);
            r *= 2.1;
          }
          open += 1 - Math.min(1, hi * 0.85);
        }
        ao[j * nx + i] = open / DIRS;
      }
    }

    const x0 = f.x0, z0 = f.z0;
    const sample = (buf, x, z) => {
      const u = clamp((x - x0) / dx, 0, nx - 1.001);
      const v = clamp((z - z0) / dz, 0, nz - 1.001);
      const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv;
      const a = buf[iv * nx + iu], b = buf[iv * nx + iu + 1];
      const c = buf[(iv + 1) * nx + iu], d = buf[(iv + 1) * nx + iu + 1];
      return lerp(lerp(a, b, fu), lerp(c, d, fu), fv);
    };
    return {
      sunAt: (x, z) => sample(sun, x, z),
      aoAt: (x, z) => sample(ao, x, z),
    };
  }

  /* ---------------- snow surface texture ----------------
     The terrain mesh has ~12 m posts, so nothing finer than about 25 m can
     exist in the geometry. A tiling grain texture gives the snow something
     to catch the light at close range. */
  let _snowTex = null;
  /* Cheap tiling-free value noise, for things that need to vary over
     hundreds of metres. The texture map cannot do this: it tiles, and at
     that scale a repeat is instantly visible as wallpaper. */
  function vn2(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z);
    const fx = smoothstep(x - xi), fz = smoothstep(z - zi);
    const h = (a, b) => {
      let n = (a * 374761393 + b * 668265263) | 0;
      n = (n ^ (n >> 13)) * 1274126177 | 0;
      return ((n ^ (n >> 16)) >>> 0) / 4294967295;
    };
    return lerp(lerp(h(xi, zi), h(xi + 1, zi), fx),
                lerp(h(xi, zi + 1), h(xi + 1, zi + 1), fx), fz);
  }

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
    // Spread across two and a half decades of scale on purpose. The tile is
    // laid down every 96 m (see the uv below), so octave 4 is a 24 m drift
    // that still reads from across the bowl, and octave 64 is a 1.5 m ripple
    // that reads under your skis. A texture whose octaves are all sub-metre
    // mip-maps to one flat grey past about 80 m, which is exactly how you
    // end up with a mountain that looks like poured plaster.
    const oct = [4, 8, 16, 32, 64];
    const amp = [0.13, 0.22, 0.26, 0.22, 0.17];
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
        const val = clamp(226 + (n - 0.5) * 42, 0, 255) | 0;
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

  /* ------------- where the forest is -------------
     Real montane fir runs thirty to a hundred thousand stems per square
     kilometre. Instancing that is out of the question, and instancing a
     fiftieth of it is what makes a mountain look like it has a rash
     instead of a forest - and, worse, leaves nothing for a trail to cut a
     corridor THROUGH, which is the single thing that makes a ski area
     read as a ski area from across the valley.

     So the canopy is a field, not a list. The terrain mesh is coloured by
     it, which gives solid forest at any distance for nothing, and the
     instanced trees are scattered by the same field so the two agree.
     The corridors fall out of it: grooming sets the density to zero. */
  function forestMask(f, def) {
    const treeline = ft(def.treelineFt ?? 11400);
    const floor = ft(def.treeFloorFt ?? 8750);
    if (floor > treeline) return null;
    const CELL = 11;
    const nx = Math.max(8, Math.ceil((f.x1 - f.x0) / CELL) + 1);
    const nz = Math.max(8, Math.ceil((f.z1 - f.z0) / CELL) + 1);
    const buf = new Float32Array(nx * nz);

    for (let j = 0; j < nz; j++) {
      const z = f.z0 + j * CELL;
      for (let i = 0; i < nx; i++) {
        const x = f.x0 + i * CELL;
        const y = f.demAt(x, z);
        // the upper edge is not a line: trees give out over a few hundred
        // feet, going from closed canopy to krummholz to bare rock
        let d = clamp((treeline - y) / 190, 0, 1) * clamp((y - floor) / 120, 0, 1);
        if (d <= 0) { buf[j * nx + i] = 0; continue; }
        const gx = (f.demAt(x + 14, z) - f.demAt(x - 14, z)) / 28;
        const gz = (f.demAt(x, z + 14) - f.demAt(x, z - 14)) / 28;
        const slope = Math.atan(Math.hypot(gx, gz));
        d *= clamp((44 * DEG - slope) / (9 * DEG), 0, 1);   // nothing holds on the steeps
        // Openings and edges, not blotches. Fir below the treeline is
        // closed canopy with meadows punched in it, so the floor is high
        // and only the clearings come down - the other way round and the
        // mountain looks like it has mould on it.
        const n = vn2(x * 0.0034, z * 0.0034) * 0.62 + vn2(x * 0.0115, z * 0.0115) * 0.38;
        d *= 0.60 + 0.40 * clamp((n - 0.30) / 0.30, 0, 1);
        if (n < 0.24) d *= clamp(n / 0.24, 0, 1);      // the meadows
        // and the runs: a groomed corridor is cut, not thinned
        d *= clamp(1 - f.groomAt(x, z) * 3.4, 0, 1);
        buf[j * nx + i] = d;
      }
    }

    // one box blur, so the corridor edges are cut lines rather than stairs
    const tmp = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = Math.max(0, i - 1), b = Math.min(nx - 1, i + 1);
      tmp[j * nx + i] = (buf[j * nx + a] + buf[j * nx + i] + buf[j * nx + b]) / 3;
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = Math.max(0, j - 1), b = Math.min(nz - 1, j + 1);
      buf[j * nx + i] = (tmp[a * nx + i] + tmp[j * nx + i] + tmp[b * nx + i]) / 3;
    }

    return function at(x, z) {
      const u = (x - f.x0) / CELL, v = (z - f.z0) / CELL;
      const i = clamp(Math.floor(u), 0, nx - 2), j = clamp(Math.floor(v), 0, nz - 2);
      const tx = clamp(u - i, 0, 1), tz = clamp(v - j, 0, 1);
      return lerp(lerp(buf[j * nx + i], buf[j * nx + i + 1], tx),
                  lerp(buf[(j + 1) * nx + i], buf[(j + 1) * nx + i + 1], tx), tz);
    };
  }

  /* ---------------- terrain mesh ---------------- */
  function buildTerrain(world, sky, crowns, forest) {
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

    // Not paper white. An albedo at the top of the range leaves the shading
    // nowhere to go: the sun blows it out and every slope reads the same.
    const cSnow = new THREE.Color(0xeef3f9);    // off-piste, wind-worked
    const cGroom = new THREE.Color(0xfdfeff);   // freshly pisted corduroy
    const cShade = new THREE.Color(sky.shade || 0x7d97b8);
    const cWarm = new THREE.Color(sky.warm || 0xfff3e2);
    const cRock = new THREE.Color(0x6f7782);
    // Not a green: a stand of fir seen across a bowl is nearly black, and
    // picking an actual foliage green here is what makes rendered forest
    // read as felt. The blue in it is the sky bouncing off the snow under
    // the canopy, which is most of what you are looking at from above.
    const cTree = new THREE.Color(0x1b2621);
    const cTreeLit = new THREE.Color(0x2c3e35);
    const cDirt = new THREE.Color(0x8d9088);
    const tmp = new THREE.Color();
    const shaded = new THREE.Color();

    // the long shadows and the sky occlusion, worked out once
    const sdir = sky.dir || [-0.62, 0.44, 0.65];
    const baked = bakeTerrainLight(f, sdir);
    const canopy = crowns && crowns.length ? canopyShade(f, crowns, sdir) : null;

    let p = 0;
    for (let j = 0; j < nz; j++) {
      const z = f.z0 + j * dz;
      for (let i = 0; i < nx; i++) {
        const x = f.x0 + i * dx;
        const g = f.groomAt(x, z);
        const y = f.demAt(x, z) + f.detailAt(x, z, g);
        pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
        uvs[(p / 3) * 2] = (x - f.x0) / 96;      // one tile per 96 m
        uvs[(p / 3) * 2 + 1] = (z - f.z0) / 96;

        // slope for shading and for exposing rock on the steeps
        const hL = f.demAt(x - 14, z), hR = f.demAt(x + 14, z);
        const hD = f.demAt(x, z - 14), hU = f.demAt(x, z + 14);
        const gx = (hR - hL) / 28, gz = (hU - hD) / 28;
        const slope = Math.atan(Math.hypot(gx, gz));

        // The material lights this mesh for real, from its own normals, so
        // the vertex colour must NOT carry a second N-dot-L term: baking one
        // in squares the diffuse and flattens every slope to the same grey.
        // It carries only the two things a real-time light cannot do here —
        // the shadow a ridge throws half a kilometre downhill, and how much
        // sky a point can actually see.
        const cast = baked.sunAt(x, z);
        const sky2 = baked.aoAt(x, z);

        // the forest's own shadow, for every tree the shadow map cannot reach
        const shade = Math.max(1 - cast, canopy ? canopy(x, z) * 0.85 : 0);

        /* Wind does most of the work on a snowfield: it scours the ribs
           and loads the hollows, and the resulting patchwork is tens to
           hundreds of metres across. It has to live in the vertex colour,
           because anything in the texture at this scale would tile. */
        const drift = vn2(x * 0.0041, z * 0.0041) * 0.58
                    + vn2(x * 0.0123, z * 0.0123) * 0.42;

        tmp.copy(cSnow).lerp(cGroom, g);
        // scoured snow is brighter and harder; loaded snow sits duller
        tmp.multiplyScalar(0.962 + 0.055 * drift * (1 - g));
        // and the piste itself sits a touch proud of the snow around it
        if (g > 0.05) tmp.multiplyScalar(1 + 0.055 * g);
        // out of the sun, snow is lit by the sky alone, so it goes blue
        /* Snow out of the sun is far darker than it feels like it should
           be. Measured off a real slope the ratio is three or four to one,
           and anything softer than that is what makes a rendered mountain
           read as a white blob: the shading has nowhere to go. */
        if (shade > 0.001) tmp.lerp(cShade, shade * 0.88);
        else tmp.lerp(cWarm, 0.06);
        // a gully sees a fraction of the sky an open face does
        tmp.multiplyScalar(0.70 + 0.30 * sky2);

        /* the canopy, as colour. This is the forest; the instanced trees
           on top of it are only the texture of its surface. */
        if (forest) {
          const fd = forest(x, z);
          if (fd > 0.004) {
            tmp.lerp(shade > 0.4 ? cTree : cTreeLit, clamp(fd * 1.2, 0, 0.94));
          }
        }

        const alpine = clamp((y - treeline) / 140, 0, 1);
        const bare = clamp((slope - 34 * DEG) / (14 * DEG), 0, 1) * (0.45 + 0.55 * alpine);
        if (bare > 0.001) tmp.lerp(cRock, bare * 0.9 * (1 - g));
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
        // Alternate the split. Cutting every quad along the same diagonal
        // gives the whole mesh one shared normal bias, and under a raking
        // sun that shows up as a diamond quilt across the open faces.
        if (((i ^ j) & 1) === 0) {
          idx[q++] = a; idx[q++] = c; idx[q++] = b;
          idx[q++] = b; idx[q++] = c; idx[q++] = d;
        } else {
          idx[q++] = a; idx[q++] = c; idx[q++] = d;
          idx[q++] = a; idx[q++] = d; idx[q++] = b;
        }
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
      vertexColors: true, map: tex, bumpMap: tex, bumpScale: 0.16,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    // the terrain's own shadows are baked in above; it only needs to catch
    // the ones the trees and the lift towers throw
    mesh.receiveShadow = true;
    return mesh;
  }

  /* ---------------- forest ---------------- */
  function buildTrees(world, forest) {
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
    // A fir is not one cone. It is a stack of tiers that taper toward the
    // top, and snow sits on the upper side of each tier — which is what
    // gives a conifer its spiky, banded silhouette instead of reading as a
    // paper cutout. Three tiers, merged into one geometry so the whole
    // forest is still a single instanced draw.
    //
    // three multiplies instanceColor into vColor, but only applies vColor
    // when USE_COLOR is set, so the geometry needs its own colour attribute:
    // here it is both the snow and the thing that makes the tint show up.
    const TIERS = [
      { y: 0.04, r: 1.00, h: 0.46 },
      { y: 0.34, r: 0.74, h: 0.40 },
      { y: 0.62, r: 0.46, h: 0.38 },
    ];
    const parts = [];
    TIERS.forEach((t) => {
      const c = new THREE.ConeGeometry(t.r, t.h, 7, 2, true);
      c.translate(0, t.y + t.h / 2, 0);
      const pos = c.attributes.position;
      const shade = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        // where in its own tier is this vertex? the top of a tier catches
        // the snow, the skirt at the bottom stays dark
        const local = clamp((pos.getY(i) - t.y) / t.h, 0, 1);
        const snow = smoothstep(clamp((local - 0.45) / 0.5, 0, 1));
        const v = lerp(1, 7.0, snow * snow);
        shade[i * 3] = v; shade[i * 3 + 1] = v * 0.95; shade[i * 3 + 2] = v * 0.99;
      }
      c.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      parts.push(c);
    });
    // a bare trunk below the lowest tier
    const trunk = new THREE.CylinderGeometry(0.055, 0.085, 0.16, 5);
    trunk.translate(0, 0.08, 0);
    const tp = trunk.attributes.position;
    const tshade = new Float32Array(tp.count * 3).fill(0.9);
    trunk.setAttribute('color', new THREE.BufferAttribute(tshade, 3));
    parts.push(trunk);

    const geo = THREE.BufferGeometryUtils && THREE.BufferGeometryUtils.mergeGeometries
      ? THREE.BufferGeometryUtils.mergeGeometries(parts, false)
      : mergeAttributes(parts);

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const inst = new THREE.InstancedMesh(geo, mat, MAX);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.castShadow = true;

    const m = new THREE.Matrix4();
    const qt = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const pv = new THREE.Vector3();
    const col = new THREE.Color();
    const spots = [];
    const crowns = [];          // x, z, crown radius, height - for the shade map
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
      // follow the same canopy field the terrain is coloured by, so the
      // trees stand where the forest is rather than beside it
      if (forest && rng() > forest(x, z) * 1.25) continue;

      const h = lerp(5, 14, rng() * rng() + 0.2);
      const w = h * lerp(0.26, 0.38, rng());
      scl.set(w, h, w);
      qt.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      pv.set(x, y - h * 0.08, z);
      m.compose(pv, qt, scl);
      inst.setMatrixAt(n, m);
      const tint = 0.70 + rng() * 0.38;
      col.setRGB(0.052 * tint, 0.098 * tint, 0.072 * tint);
      inst.setColorAt(n, col);
      spots.push(x, z, w * 0.55);
      crowns.push(x, z, w * 0.62, h);
      n++;
    }
    inst.count = n;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    inst.userData.spots = new Float32Array(spots);
    inst.userData.crowns = new Float32Array(crowns);
    return inst;
  }

  /* ------------- canopy shade -------------
     The real-time shadow map only covers a box around the rider, so every
     tree past a couple of hundred metres would stand on unmarked snow and
     the forest would read as stickers on a bedsheet. This splats each
     crown onto a coarse raster, offset down-sun by the length of the
     shadow that tree actually throws, and the terrain mesh reads it. */
  function canopyShade(f, crowns, dir) {
    const CELL = 7;
    const nx = Math.max(8, Math.ceil((f.x1 - f.x0) / CELL) + 1);
    const nz = Math.max(8, Math.ceil((f.z1 - f.z0) / CELL) + 1);
    const buf = new Float32Array(nx * nz);
    const hyp = Math.hypot(dir[0], dir[2]) || 1e-6;
    // the shadow falls away from the sun, and its length is the tree's
    // height over the tangent of the sun's elevation
    const ox = -dir[0] / hyp, oz = -dir[2] / hyp;
    const run = hyp / Math.max(0.12, dir[1]);

    for (let i = 0; i < crowns.length; i += 4) {
      const r = crowns[i + 2], reach = crowns[i + 3] * run;
      // smear the crown along the shadow it throws, so it reads as a shadow
      const steps = Math.max(1, Math.round(reach / (CELL * 0.8)));
      for (let k = 0; k <= steps; k++) {
        const t = (k / steps) * reach;
        const cx = crowns[i] + ox * t, cz = crowns[i + 1] + oz * t;
        const fade = (1 - 0.45 * (k / steps)) / (steps + 1) * 2.2;
        const gi = Math.round((cx - f.x0) / CELL), gj = Math.round((cz - f.z0) / CELL);
        const rad = Math.max(1, Math.round(r / CELL));
        for (let b = -rad; b <= rad; b++) {
          const jj = gj + b;
          if (jj < 0 || jj >= nz) continue;
          for (let a = -rad; a <= rad; a++) {
            const ii = gi + a;
            if (ii < 0 || ii >= nx) continue;
            const d = Math.hypot(a, b) / (rad + 0.5);
            if (d > 1) continue;
            buf[jj * nx + ii] += fade * (1 - d * d);
          }
        }
      }
    }
    // one box blur, so the edges are soft rather than pixelly
    const tmp = new Float32Array(buf.length);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        let sum = 0, cnt = 0;
        for (let b = -1; b <= 1; b++) {
          const jj = j + b; if (jj < 0 || jj >= nz) continue;
          for (let a = -1; a <= 1; a++) {
            const ii = i + a; if (ii < 0 || ii >= nx) continue;
            sum += buf[jj * nx + ii]; cnt++;
          }
        }
        tmp[j * nx + i] = sum / cnt;
      }
    }
    return (x, z) => {
      const u = clamp((x - f.x0) / CELL, 0, nx - 1.001);
      const v = clamp((z - f.z0) / CELL, 0, nz - 1.001);
      const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv;
      const a = tmp[iv * nx + iu], b2 = tmp[iv * nx + iu + 1];
      const c = tmp[(iv + 1) * nx + iu], d = tmp[(iv + 1) * nx + iu + 1];
      return Math.min(1, lerp(lerp(a, b2, fu), lerp(c, d, fu), fv));
    };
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

  /** concatenate geometries that share the same attribute set */
  function mergeAttributes(geos) {
    const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const keys = ['position', 'normal', 'uv', 'color'];
    const out = new THREE.BufferGeometry();
    keys.forEach((k) => {
      if (!flat[0].attributes[k]) return;
      const size = flat[0].attributes[k].itemSize;
      let total = 0;
      flat.forEach((g) => { total += g.attributes[k].count * size; });
      const arr = new Float32Array(total);
      let at = 0;
      flat.forEach((g) => { arr.set(g.attributes[k].array, at); at += g.attributes[k].count * size; });
      out.setAttribute(k, new THREE.BufferAttribute(arr, size));
    });
    return out;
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

  /* ---------------- lifts ----------------
     What sells a lift from across a bowl is not the tower, it is the sag in
     the rope and the fact that the cabins hang off it rather than float
     beside it. Both are here: the haul rope is a real catenary sampled
     across every span, each carrier is built with its origin AT the grip,
     and the grip rides the rope, so the cabin swings down the sag with it. */
  function buildLifts(world) {
    const g = new THREE.Group();
    const f = world.field;
    const steel = new THREE.MeshLambertMaterial({ color: 0xd7dce2 });  // galvanised tower
    const dark = new THREE.MeshLambertMaterial({ color: 0x39404a });   // crossarms, sheaves, hangers
    const ropeM = new THREE.LineBasicMaterial({ color: 0x5a616b });
    const orange = new THREE.MeshLambertMaterial({ color: 0xe8781f }); // Cork7's cabin
    const glass = new THREE.MeshLambertMaterial({ color: 0x24405f, emissive: 0x16283d, emissiveIntensity: 0.55 });
    const roofM = new THREE.MeshLambertMaterial({ color: 0x1d232b });
    const seatM = new THREE.MeshLambertMaterial({ color: 0xc23b2c });

    /* a tower head reads as: collar, crossarm, and a train of sheaves under
       each end of it. That silhouette is most of what you see uphill. */
    function tower(hgt) {
      const t = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.58, hgt, 8), steel);
      shaft.position.y = hgt / 2;
      t.add(shaft);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.55, 8), steel);
      collar.position.y = hgt - 0.12;
      t.add(collar);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.26, 0.34), dark);
      arm.position.y = hgt + 0.22;
      t.add(arm);
      for (const side of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 0.22), dark);
        beam.position.set(side * 1.5, hgt - 0.06, 0);
        t.add(beam);
        for (let s = -2; s <= 2; s++) {
          const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.11, 8), dark);
          sh.rotation.x = Math.PI / 2;
          sh.position.set(side * 1.5 + s * 0.46, hgt - 0.26, 0);
          t.add(sh);
        }
      }
      return t;
    }

    /* Both carriers are built hanging from y = 0, which is where the grip
       clamps onto the rope — so placing one is just "put it on the cable". */
    function cabin() {
      const c = new THREE.Group();
      const W = 2.0, D = 2.2;
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.26, 0.66), dark);
      c.add(grip);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.15, 6), dark);
      bar.position.y = -0.56;
      c.add(bar);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.22, 0.24, D + 0.22), roofM);
      roof.position.y = -1.22;
      c.add(roof);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(W, 0.22, D), orange);
      lintel.position.y = -1.45;
      c.add(lintel);
      const win = new THREE.Mesh(new THREE.BoxGeometry(W * 0.99, 1.12, D * 0.99), glass);
      win.position.y = -2.12;
      c.add(win);
      // the corner posts, which is what stops the glass reading as a slab
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.12, 0.14), orange);
        post.position.set(sx * W * 0.47, -2.12, sz * D * 0.47);
        c.add(post);
      }
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(W, 0.66, D), orange);
      skirt.position.y = -3.01;
      c.add(skirt);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, 0.12, D + 0.1), roofM);
      floor.position.y = -3.38;
      c.add(floor);
      return c;
    }

    function chair() {
      const c = new THREE.Group();
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.6), dark);
      c.add(grip);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6), dark);
      bar.position.y = -0.74;
      c.add(bar);
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 0.12), dark);
      yoke.position.y = -1.48;
      c.add(yoke);
      for (const s of [-1, 1]) {
        const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.95, 5), dark);
        drop.position.set(s * 1.16, -1.95, 0);
        c.add(drop);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.0, 0.13), seatM);
      back.position.set(0, -2.0, -0.48);
      c.add(back);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 1.0), seatM);
      seat.position.set(0, -2.48, 0.02);
      c.add(seat);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 5), dark);
      foot.rotation.z = Math.PI / 2;
      foot.position.set(0, -2.86, 0.6);
      c.add(foot);
      return c;
    }

    world.lifts.forEach((lift) => {
      const span = lift.top.clone().sub(lift.base);
      const len = span.length();
      const dir = span.clone().normalize();
      const yaw = Math.atan2(dir.x, dir.z);
      const nTow = Math.max(2, Math.round(len / 130));
      const carrier = lift.kind === 'carpet' ? null : new THREE.Group();
      const sheave = [];   // one point per tower, where the rope crosses it

      for (let i = 0; i <= nTow; i++) {
        const t = i / nTow;
        const px = lerp(lift.base.x, lift.top.x, t);
        const pz = lerp(lift.base.z, lift.top.z, t);
        const gy = f.demAt(px, pz);
        const hgt = lift.kind === 'carpet' ? 1.2 : lerp(7, 12, Math.sin(t * Math.PI) * 0.6 + 0.2);
        if (lift.kind !== 'carpet') {
          const tw = tower(hgt);
          tw.position.set(px, gy, pz);
          tw.rotation.y = yaw;
          g.add(tw);
        }
        sheave.push(new THREE.Vector3(px, gy + hgt - 0.3, pz));
      }

      if (lift.kind !== 'carpet') {
        /* The rope between two towers is a catenary, and the sag is the one
           detail that makes a lift line look like steel under load instead
           of a wire-frame. Eight samples a span is plenty at these spans. */
        const SEG = 8;
        const cablePts = [];
        for (let i = 0; i < sheave.length - 1; i++) {
          const a = sheave[i], b = sheave[i + 1];
          const sag = a.distanceTo(b) * 0.042;
          const last = i === sheave.length - 2 ? SEG : SEG - 1;
          for (let s = 0; s <= last; s++) {
            const u = s / SEG;
            const p = a.clone().lerp(b, u);
            p.y -= sag * 4 * u * (1 - u);
            cablePts.push(p);
          }
        }

        for (const side of [-1, 1]) {
          const off = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(side * 1.5);
          const pts = cablePts.map((p) => p.clone().add(off));
          g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeM));
        }

        const isGondola = lift.kind === 'gondola';
        const nCars = Math.max(6, Math.round(len / (isGondola ? 110 : 80)));
        const proto = isGondola ? cabin() : chair();
        for (let i = 0; i < nCars; i++) {
          const car = i === 0 ? proto : proto.clone();
          car.userData.t = i / nCars;
          car.userData.side = i % 2 ? 1 : -1;
          car.userData.hang = 0;     // built hanging from the grip already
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

  /* ---------------- lamp posts ----------------
     Cork7 lights its parks, and the poles are half of why its night maps
     read as a resort rather than a snowfield. One side of the run only:
     lamps down both edges look like a runway, not a piste. */
  function buildLamps(world) {
    const g = new THREE.Group();
    const f = world.field;
    const poleM = new THREE.MeshLambertMaterial({ color: 0xe3e8ed });
    const headM = new THREE.MeshLambertMaterial({ color: 0xfaf6ea, emissive: 0xffe6ab, emissiveIntensity: 0.5 });
    const boxM = new THREE.MeshLambertMaterial({ color: 0xc8402a });
    const H = 7.4;

    // one shared post, cloned, so the whole set is a handful of draw calls
    const proto = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, H, 6), poleM);
    pole.position.y = H / 2;
    proto.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.62), poleM);
    arm.position.set(0, H - 0.05, 0.3);
    proto.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.56), headM);
    head.position.set(0, H - 0.16, 0.6);
    proto.add(head);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.72, 0.3), boxM);
    box.position.set(0, 0.52, 0.22);
    proto.add(box);

    let placed = 0;
    const MAX = 70;
    const parkTrails = new Set((world.def.parks || []).map((p) => p.on));
    world.trails.forEach((t) => {
      // the parks first, then whatever else is left of the budget
      const lit = parkTrails.has(t.name) ? 52 : 150;
      let acc = 1e9;
      for (let i = 1; i < t.pts.length - 1 && placed < MAX; i++) {
        const a = t.pts[i], b = t.pts[i + 1];
        acc += Math.hypot(b.x - a.x, b.z - a.z);
        if (acc < lit) continue;
        acc = 0;
        let dx = b.x - a.x, dz = b.z - a.z;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const px = a.x + dz * (t.halfW + 3.5), pz = a.z - dx * (t.halfW + 3.5);
        const m = proto.clone();
        m.position.set(px, f.heightAt(px, pz), pz);
        // the head points in across the piste, which is where the light goes
        m.rotation.y = Math.atan2(-dz, dx) + Math.PI;
        g.add(m);
        placed++;
      }
    });
    return g;
  }

  /* ---------------- rock ----------------
     Above the treeline Agassiz is more andesite than snow, and an all-white
     upper mountain is the single biggest reason a rendered peak looks fake.
     Outcrops go where the real slope is too steep to hold snow. */
  function buildRocks(world) {
    const f = world.field;
    const treeline = ft(world.def.treelineFt ?? 11400);
    if (world.def.rocks === 0) return new THREE.Group();
    const rng = U.makeRng(91731);
    const spots = [];
    const TRY = 26000, MAX = world.def.rocks != null ? world.def.rocks : 2600;
    for (let k = 0; k < TRY && spots.length < MAX; k++) {
      const x = lerp(f.x0, f.x1, rng());
      const z = lerp(f.z0, f.z1, rng());
      const y = f.demAt(x, z);
      if (y < treeline - 120) continue;
      const gx = (f.demAt(x + 12, z) - f.demAt(x - 12, z)) / 24;
      const gz = (f.demAt(x, z + 12) - f.demAt(x, z - 12)) / 24;
      const slope = Math.atan(Math.hypot(gx, gz));
      // the steeper it is and the higher it is, the barer it is
      const p = clamp((slope - 26 * DEG) / (16 * DEG), 0, 1) *
        clamp((y - treeline + 120) / 260, 0, 1) * (1 - f.groomAt(x, z));
      if (rng() > p * 0.85) continue;
      spots.push([x, y, z, lerp(0.9, 3.4, rng() * rng() + 0.15), rng()]);
    }
    if (!spots.length) return new THREE.Group();

    const geo = new THREE.IcosahedronGeometry(1, 0);
    // knock the sphere out of it: a rock is lumpy, and a regular solid at
    // this count reads as a field of dice
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const s = 0.62 + rng() * 0.6;
      pa.setXYZ(i, pa.getX(i) * s, pa.getY(i) * s * 0.66, pa.getZ(i) * s);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: false });
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const col = new THREE.Color();
    for (let i = 0; i < spots.length; i++) {
      const [x, y, z, s, r] = spots[i];
      e.set(r * 1.1 - 0.2, r * 9.3, r * 0.9 - 0.3);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, y - s * 0.3, z), q, new THREE.Vector3(s, s * 0.8, s * 1.15));
      inst.setMatrixAt(i, m);
      // volcanic rock, but weathered and snow-dusted, so never near black
      const v = 0.30 + r * 0.17;
      col.setRGB(v * 1.02, v * 1.0, v * 1.04);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return inst;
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

  C7.scene = { _bakeTerrainLight: bakeTerrainLight, buildTerrain, buildTrees, forestMask, buildLifts, buildLamps, buildRocks, buildParkProps, buildKickers, buildPois, buildTrailMarkers, buildRider, buildSky, Spray, SKIES, TreeGrid };
})(window.C7);
