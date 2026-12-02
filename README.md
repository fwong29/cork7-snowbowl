# Cork7 Snowbowl

A browser freeski trick game in the vein of [cork7.com](https://cork7.com) — charge the
lip, spin something off-axis, land it clean. The headline map is **Arizona Snowbowl**
in Flagstaff, built on real survey data rather than an artist's impression.

**Play: https://fwong29.github.io/cork7-snowbowl/**

Or open `index.html` locally — the whole game is one self-contained file.
No build step needed to run it, no assets to download, no network required.

## Controls

| Key | On snow | In the air |
|---|---|---|
| `A` / `D` | Turn | Spin |
| `W` / `S` | Tuck / brake | Flip |
| `Space` | Hold to charge, release to pop | — |
| `Q` / `E` | — | Grab (steer for variants) |
| `F` | Ride the lift (hold to skip) | — |
| `R` | Reset to the top | — |
| `M` / `Esc` | Trail map / pause | |

Spin and flip together and the rotation axis tilts — that's the cork. Gamepad and
touch both work.

## How accurate is the mountain?

**The terrain is real.** It is USGS 3DEP / NED 1/3 arc-second (10 m) elevation,
sampled on a 208 × 192 grid at roughly 25 m spacing across
35.312–35.356 N, 111.668–111.726 W, with no gaps. Spot checks against known
summits:

| Point | Game | Actual |
|---|---|---|
| Humphreys Peak | 12,620 ft | 12,633 ft |
| Agassiz Peak | 12,334 ft | 12,356 ft |
| Hart Prairie base | ~9,210 ft | ~9,200 ft |

**The lifts match the published specs.** Each lift is anchored at its lower
terminal, walked up the real terrain until it gains the resort's published
vertical rise, then the base is slid back down that line until the published
slope length matches. All nine come out within ~3%:

| Lift | Published | Built |
|---|---|---|
| Arizona Gondola | 6,450' / 2,000' | 6,450' / 2,000' |
| Grand Canyon Express | 5,796' / 1,519' | 5,800' / 1,533' |
| Humphreys Peak | 3,030' / 775' | 3,024' / 749' |
| Sunset | 2,675' / 654' | 2,677' / 662' |
| Hart Prairie | 2,660' / 539' | 2,659' / 532' |
| Aspen | 1,511' / 275' | 1,511' / 273' |

**The runs are placed, not surveyed.** 55 of the resort's 61 named trails are
here, with their real names, difficulty ratings and south-to-north ordering taken
from the official 2025–26 trail map. Their start points are positioned along the
real elevation contours; from there each run is *routed by following the actual
fall line of the surveyed terrain*, so a trail goes where water would go. The six
freestyle zones carry their real names and signed feature sizes
(Red Tail S/M, Round Up S/M/L, Sunset M/L, and so on).

What this is not: a GPS trace of each piste. OpenStreetMap has surveyed geometry
for Snowbowl's lifts and pistes, which would upgrade run placement from
"faithful to the trail map" to "exact"; it was unreachable from the build
environment. That is the one remaining gap.

## Layout

```
src/
  00-core.js        maths, RNG, unit conversion, local map projection
  10-terrain.js     heightfield, bilinear sampling, grooming raster, fall-line routing
  20-maps.js        Snowbowl definition (trails, lifts, parks, POIs) + procedural maps
  30-physics.js     carve/skid ground model, air rotation, landing judgement, rails
  40-tricks.js      trick naming vocabulary, scoring, combo and repeat decay
  50-world.js       world assembly: routes runs, solves lifts, places kickers
  55-scene.js       terrain mesh, forest, lifts, snow texture, rider, particles
  60-hud.js         input (keyboard/gamepad/touch) and HUD
  65-audio.js       synthesised wind, carve and impact — no audio files
  70-game.js        camera, lift rides, grabs, tree collision, main step
  80-boot.js        DOM wiring, map select, trail map sheet
  maps/snowbowl-dem.js   the packed elevation grid (uint16, base64)
  index.template.html    page shell, styles, menus
vendor/             Three.js r160 (MIT)
build.js            concatenates the above into index.html
```

`node build.js` regenerates `index.html`. Three.js r160 (`vendor/three.min.js`,
MIT) is inlined along with everything else, so the page has no runtime
network dependency at all — it runs offline and from `file://`.

## Scoring

Points come from rotation, inversions, air time, height and grab duration, scaled
by how clean the landing is. Switch take-offs and landings pay more. Chaining
tricks before the combo timer expires multiplies the lot. Repeating a trick you
have already landed pays 55% of the last one, so a run of eight different tricks
beats eight of the same.
