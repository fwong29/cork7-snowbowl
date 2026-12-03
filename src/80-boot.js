/* ============================================================
   Cork7 AZ — boot: wires the DOM shell to the game
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const DIFF_LABEL = { green: 'Easier', blue: 'More difficult', black: 'Most difficult', dblack: 'Expert', park: 'Terrain park' };

  function el(id) { return document.getElementById(id); }

  function boot() {
    const canvas = el('stage');
    const hudEl = el('hud');
    const menu = el('menu');
    const trailmap = el('trailmap');
    const pause = el('pause');

    const ui = {
      hud: hudEl,
      el: { liftHint: el('hud-liftHint') },
      onMapLoaded(game, def, world) { fillTrailMap(def, world); },
      toggleMap() { toggleSheet(trailmap); },
      togglePause() { toggleSheet(pause, true); },
      toggleHelp() { toggleSheet(menu); },
    };

    const game = new C7.Game(canvas, ui);
    window.__cork7 = game;

    /* ---------- sheets ---------- */
    function anySheetOpen() {
      return [menu, trailmap, pause].some((s) => !s.hidden);
    }
    function toggleSheet(sheet, isPause) {
      const open = sheet.hidden;
      [menu, trailmap, pause].forEach((s) => { if (s !== sheet) s.hidden = true; });
      sheet.hidden = !open;
      if (isPause) game.paused = !sheet.hidden;
      hudEl.hidden = anySheetOpen() || game.state === 'menu';
    }
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.addEventListener('click', () => {
        el(b.dataset.close).hidden = true;
        game.paused = false;
        hudEl.hidden = anySheetOpen() || game.state === 'menu';
      });
    });
    const menuBtn = document.getElementById('hud-menu');
    if (menuBtn) menuBtn.addEventListener('click', () => ui.togglePause());
    el('pause-map').addEventListener('click', () => toggleSheet(trailmap));
    el('pause-quit').addEventListener('click', () => {
      game.state = 'menu'; game.paused = true;
      pause.hidden = true; menu.hidden = false; hudEl.hidden = true;
    });
    const soundBtn = el('pause-sound');
    soundBtn.addEventListener('click', () => {
      const on = !game.audio.enabled;
      game.audio.setEnabled(on);
      soundBtn.textContent = 'Sound: ' + (on ? 'on' : 'off');
    });

    /* ---------- map select ---------- */
    const list = el('map-list');
    C7.MAP_ORDER.forEach((id) => {
      const d = C7.maps[id];
      const card = document.createElement('button');
      card.className = 'mapcard';
      card.type = 'button';
      if (!d.procedural) card.dataset.real = 'true';
      const s = d.stats;
      card.innerHTML = `
        ${!d.procedural ? '<span class="tag">Real terrain &middot; USGS survey data</span>' : '<span class="tag" style="color:var(--ink-dim)">Built course</span>'}
        <h3>${d.name}</h3>
        <p>${d.blurb}</p>
        <dl>
          <div><dt>Vertical</dt><dd class="num">${s.vertFt.toLocaleString()} ft</dd></div>
          <div><dt>Summit</dt><dd class="num">${s.summitFt.toLocaleString()} ft</dd></div>
          ${s.runs ? `<div><dt>Runs</dt><dd class="num">${s.runs}</dd></div>` : ''}
        </dl>`;
      card.addEventListener('click', () => startMap(id));
      list.appendChild(card);
    });

    function startMap(id) {
      game.audio.start();
      menu.hidden = true; pause.hidden = true; trailmap.hidden = true;
      hudEl.hidden = false;
      game.state = 'play';
      game.paused = false;
      game.loadMap(id);
    }

    /* ---------- trail map sheet ---------- */
    function fillTrailMap(def, world) {
      el('tm-name').textContent = def.name;
      el('tm-region').textContent = def.region;
      const s = def.stats;
      const stats = [
        ['Base', s.baseFt ? s.baseFt.toLocaleString() + "'" : '—'],
        ['Summit', s.summitFt ? s.summitFt.toLocaleString() + "'" : '—'],
        ['Vertical', s.vertFt ? s.vertFt.toLocaleString() + "'" : '—'],
      ];
      if (s.acres) stats.push(['Acres', s.acres.toLocaleString()]);
      // report what this build actually contains, not the brochure number
      if (world.trails.length) stats.push(['Runs', world.trails.length]);
      if (s.snowfallIn) stats.push(['Snowfall', s.snowfallIn + '"']);
      el('tm-stats').innerHTML = stats.map(([k, v]) =>
        `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('');

      const runs = el('tm-runs');
      const order = { green: 0, blue: 1, black: 2, dblack: 3, park: 4 };
      const sorted = world.trails.slice().sort((a, b) =>
        (order[a.diff] - order[b.diff]) || a.name.localeCompare(b.name));
      runs.innerHTML = sorted.length
        ? sorted.map((t) =>
            `<li><i class="d ${t.diff}" title="${DIFF_LABEL[t.diff]}"></i>${t.name}</li>`).join('')
        : '<li style="color:var(--ink-dim)">Open terrain — no marked runs.</li>';

      el('tm-lifts').innerHTML = world.lifts.length
        ? world.lifts.map((l) =>
            `<li><b>${l.name}</b><span>${l.lengthFt.toLocaleString()}' &middot; ${l.riseFt.toLocaleString()}' rise</span></li>`).join('')
        : '<li style="color:var(--ink-dim)">No lifts — hike or press R.</li>';

      el('tm-parks').innerHTML = world.parks.length
        ? world.parks.map((p) =>
            `<li><b>${p.name}</b><span>${p.sizes}</span></li>`).join('')
        : '<li style="color:var(--ink-dim)">None on this map.</li>';

      el('tm-src').innerHTML = def.procedural
        ? 'Procedurally generated course.'
        : 'Terrain: USGS 3DEP / NED 10&nbsp;m elevation, sampled across 35.312&ndash;35.356&nbsp;N, 111.668&ndash;111.726&nbsp;W. '
          + 'Lift lengths and vertical rises are the resort’s published figures. Runs and freestyle zones '
          + 'follow the official 2025&ndash;26 trail map — ' + world.trails.length + ' of Arizona Snowbowl’s 61 '
          + 'are built here — and each is routed down the real fall line of the surveyed terrain.';
    }

    /* ---------- pause stats ---------- */
    function fillPause() {
      const b = game.book;
      el('pause-stats').innerHTML = [
        ['Score', Math.round(b.total).toLocaleString()],
        ['Tricks', b.landed],
        ['Best combo', Math.round(b.best).toLocaleString()],
        ['Bails', b.crashes],
      ].map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('');
    }
    const origToggle = ui.togglePause;
    ui.togglePause = function () { fillPause(); origToggle(); };

    /* ---------- touch ---------- */
    if (matchMedia('(pointer: coarse)').matches) {
      document.body.classList.add('touch');
      document.querySelectorAll('#touch button').forEach((b) => {
        const t = b.dataset.t, v = Number(b.dataset.v || 1);
        const set = (on) => {
          const T = game.input.touch;
          if (t === 'turn' || t === 'flip' || t === 'roll') T[t] = on ? v : 0;
          else T[t] = on;
        };
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
          b.addEventListener(ev, () => set(false)));
      });
    }

    /* ---------- loop ---------- */
    let last = performance.now();
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (game.state === 'play' && !game.paused && game.scene) {
        game.step(dt);
        game.render();
      } else if (game.scene) {
        game.render();
      }
    }
    game.resize();
    requestAnimationFrame(frame);
  }

  C7.boot = boot;
})(window.C7);
