# Cork7 Snowbowl

A browser freeski trick game in the vein of [cork7.com](https://cork7.com) — charge the
lip, spin something off-axis, land it clean. The headline map is **Arizona Snowbowl**
in Flagstaff, built on real survey data rather than an artist's impression.

**Play: https://fwong29.github.io/cork7-snowbowl/**

Or open `index.html` locally — the whole game is one self-contained file.
No build step needed to run it, no assets to download, no network required.

## Controls

Cork7's own control scheme, on the key set `Q W E A S D J K L` + `Shift`.

| Key | On snow | In the air |
|---|---|---|
| `A` / `D` | Carve left / right | Spin left / right |
| `W` | Pole, tuck | Frontflip |
| `S` | Brake | Backflip |
| `J` / `L` | — | Air roll (sideflip) |
| `K` | Nose butter — `K`+`S` for tail | — |
| `Space` | Load, release to pop | Pop off a rail |
| `Shift` | — | Mute grab |
| `Q` | — | Tail grab |
| `E` | — | Japan grab |
| `↓` | — | Chill: the whole air at half speed |
| `F` | Ride the lift (hold to skip) | — |
| `R` | Restart | — |
| `M` / `Esc` | Trail map / menu | |

**The axis is set at the lip.** A spin with `S` held is a **cork** (thrown
backward), with `W` a **bio** (thrown forward), with `J`/`L` a **flatspin** (flat
over a shoulder). A spin added after the lip only tilts the flip. `J`/`L` on
their own is a sideflip. A charged pop spins and flips faster; a chill air turns
at half speed with the arms out.

**The butter.** `K` bites the ski tip (`K`+`S` the tail), `A`/`D` drives the
pivot, and the press is live for up to 1.5 s — let go early to rebound off the
flex. There is a one-second cooldown and you cannot butter on a rail. Coming
straight out of the air the ski end has to actually bite: too little impact and
nothing loads, too much and the flex blows through. Whatever spin you carried
into the contact drifts the pivot a little further.

**Holding a grab pulls you in**, so the rotation speeds up — unless you set a
chill air at the lip, where the arms stay out and a grab does not help. On a
rail `A`/`D` swivels and `Space` pops off, and the rotation carries on off the
end. Arrow keys mirror `W`, `J` and `L`; gamepad and touch both work.

## How accurate is the mountain?

**The terrain is real.** It is USGS 3DEP elevation pulled as a raster from the
national map, on a 638 × 484 grid at 8.3 m × 10.1 m spacing across
35.312–35.356 N, 111.668–111.726 W, with no gaps — 309,000 survey posts, true
10 m detail rather than a resample of it. Spot checks, with the game's figure
read straight off the grid:

| Point | Game | Actual |
|---|---|---|
| Humphreys Peak | 12,630 ft | 12,633 ft |
| Agassiz Peak | 12,353 ft | 12,356 ft |
| Lowest post in the grid | 8,528 ft | 8,532 ft (resort base) |

The grid's high point falls within about 10 m of Humphreys' published
coordinates, and Agassiz's within about the same, so the peaks are where they
are rather than where they looked right.

### The whole mountain

`Snowbowl — Whole Mountain` is a second map on a separate, wider survey:
560 × 504 posts at 13.0 m × 15.9 m spacing across 35.300–35.372 N,
111.645–111.725 W, again with no gaps. That is the entire San Francisco Peaks
massif rather than the ski area — 8,209 ft to 12,631 ft, about 4,400 ft of
vertical, roughly 8 × 7 km. You
start on the summit of Humphreys and can ride any aspect off the crater rim: the
west face down to the lodges, the Inner Basin inside the crater toward Lockett
Meadow, Snowslide and Abineau and Bear Jaw off the north ridge, Weatherford and
Schultz to the south. Nothing on it is groomed and nothing is roped. The resort's
lifts still run, so the west face laps.

The summits are the local maxima of the survey grid itself, not placed by hand:

| Point | Game | Actual |
|---|---|---|
| Humphreys Peak | 12,631 ft | 12,633 ft |
| Agassiz Peak | 12,352 ft | 12,356 ft |
| Fremont Peak | 11,959 ft | 11,969 ft |
| Aubineau Peak | 11,845 ft | ~11,838 ft |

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

**The forest follows the map, not a budget.** Tree count scales with the area
of the map — about 2,200 a square kilometre, 48,000 across the ski area — placed
only below the treeline, off the groomed corridors and off anything steeper than
41 degrees.

What this is not: a GPS trace of each piste. OpenStreetMap has surveyed geometry
for Snowbowl's lifts and pistes, which would upgrade run placement from
"faithful to the trail map" to "exact"; it was unreachable from the build
environment. That is the one remaining gap.

### The Yard

Cork7 spreads its parks over eight maps. `The Yard` puts all of them on one
pitch, so a single run touches every kind of feature in order. It is not survey
data — it is a built course, laid out by the metre down a straight fall line:
1.85 km long, 1,500 ft of vertical, a consistent 13–18 deg, walled in by trees.

| Zone | What is in it |
|---|---|
| **Bellevue** | Three rollers to learn to pump, two ground rails, one XS jump |
| **Birk** | Three small booters back to back, a flat bar and a flat box |
| **The Yard** | The rail garden: a down bar, a down-flat-down, a kink, a long down bar, wide and up boxes, a transfer jump |
| **Apex** | The main line — M, L, L |
| **Forest Line** | A spine, two hips facing out, and a pair of rollers to transfer between |
| **Aspen Pipe** | A superpipe: 19 m wall to wall, 5.5 m walls, 130 m long, decks either side |
| **Shirakumo** | A 6.5 m quarterpipe with a transfer box on the run-in |
| **Big Air** | One XL booter: a 6.2 m lip, a 20 m table, a 37 deg landing |

Every jump is a real tabletop — a take-off ramp, a level deck you fly over, a
knuckle, and a landing that drops away about 17 deg steeper than the hill and
eases back into it. Come up short and you land on the table, same as anywhere
else.

## Layout

```
src/
  00-core.js        maths, RNG, unit conversion, local map projection
  10-terrain.js     heightfield, bilinear sampling, grooming raster, fall-line routing
  20-maps.js        the two Snowbowl maps (trails, lifts, parks, POIs), The Yard's course, procedural maps
  30-physics.js     carve/skid ground model, air rotation, landing judgement, rails
  40-tricks.js      trick naming and the Cork7 judging sheet (D/A/E/V/F)
  50-world.js       world assembly: routes runs, solves lifts, places kickers
  55-scene.js       terrain mesh, forest, lifts, snow texture, rider, particles
  60-hud.js         input (keyboard/gamepad/touch) and HUD
  65-audio.js       synthesised wind, carve and impact — no audio files
  70-game.js        camera, lift rides, grabs, tree collision, main step
  80-boot.js        DOM wiring, map select, trail map sheet
  maps/snowbowl-dem.js   the ski area's elevation grid (uint16, base64)
  maps/massif-dem.js     the whole massif's elevation grid
  index.template.html    page shell, styles, menus
vendor/             Three.js r160 (MIT)
build.js            concatenates the above into index.html
```

`node build.js` regenerates `index.html`. Three.js r160 (`vendor/three.min.js`,
MIT) is inlined along with everything else, so the page has no runtime
network dependency at all — it runs offline and from `file://`.

## Scoring

This is the [Cork7 Official Judging Sheet](https://cork7.com/judging) (Season 03,
Edition 5), implemented criterion by criterion in `src/40-tricks.js`:

| | Criterion | |
|---|---|---|
| **D** | Difficulty | `2,000 × turns²`, **+15%** each time upside down, **×1.25** switch |
| **A** | Amplitude | **+180** a second off the snow, **+48** a metre above it |
| **E** | Execution | grab up to **×1.35** on the rotation, plus 1,120/s held and 400 a style; a stomp adds **600** and **15%** of the line |
| **V** | Variety | the last 3 landed tricks pay **100% / 70% / 45% / 30%** |
| **F** | Flow | every link after the first adds a quarter: **×1.25, ×1.5, ×1.75…** |

So a 360 is 2,000 and a 720 is 8,000 — four times as much, not twice. On a spin
with plain flips the judge takes the larger of the two counts, never their sum.
Rails pay 1,000 a second on the bar and 600 a quarter turn swapped or hopped.
Butters are a flat bonus (200 / 400 / 800 for a press, a 180 and a 360), only the
first four of a run score, and they are never multiplied. A crash loses the whole
line.

`C7.tricks.selfTest()` reproduces the sheet's own worked example — a switch
double cork 1440 with a mute grab held 1.5 s, 3.2 s in the air, 8 m high,
stomped — and gets its published **78,846**.

## Credit

Cork7 is by its own authors at [cork7.com](https://cork7.com); this is an
independent tribute built on real Arizona terrain, not affiliated with them.
