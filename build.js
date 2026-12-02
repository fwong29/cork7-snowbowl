#!/usr/bin/env node
/* Concatenates the sources into a single self-contained page. */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const ORDER = [
  '00-core.js', '10-terrain.js', 'maps/snowbowl-dem.js', '20-maps.js',
  '30-physics.js', '40-tricks.js', '50-world.js', '55-scene.js',
  '60-hud.js', '65-audio.js', '70-game.js', '80-boot.js',
];

const parts = ORDER.map((f) => {
  const p = path.join(SRC, f);
  if (!fs.existsSync(p)) throw new Error('missing source: ' + f);
  return `/* ---- ${f} ---- */\n` + fs.readFileSync(p, 'utf8');
});

const tpl = fs.readFileSync(path.join(SRC, 'index.template.html'), 'utf8');
for (const marker of ['/*__GAME_SOURCE__*/', '/*__THREE_LIB__*/']) {
  if (!tpl.includes(marker)) throw new Error('template marker missing: ' + marker);
}
// Three.js is inlined rather than pulled from a CDN: the page then has no
// runtime network dependency and works offline, behind a proxy, or from file://
const three = fs.readFileSync(path.join(__dirname, 'vendor', 'three.min.js'), 'utf8');
const html = tpl
  .replace('/*__THREE_LIB__*/', () => three)
  .replace('/*__GAME_SOURCE__*/', () => parts.join('\n'));

// index.html sits at the repo root, so GitHub Pages serves it directly
const out = path.join(__dirname, 'index.html');
fs.writeFileSync(out, html);
console.log(`built ${out}  ${(html.length / 1024).toFixed(0)} KB  (${ORDER.length} modules)`);
