/* ============================================================
   Cork7 AZ — map definitions

   Arizona Snowbowl is built on real USGS 3DEP elevation data.
   Lift lengths and vertical rises are the resort's published
   figures; trails are laid out from the official 2025-26 trail
   map and then routed down the real fall lines of the terrain.
   ============================================================ */
(function (C7) {
  const U = C7.util;

  /* Guide lines across the face, south -> north, taken from the real
     elevation contours of the west flank of Agassiz Peak. Trail start
     points are placed along these by parameter t (0 = south, 1 = north). */
  const RIDGE = [          // ~11,500 ft — the lift-served summit ridge
    [35.3249, -111.6845], [35.3267, -111.6848], [35.3286, -111.6809],
    [35.3304, -111.6806], [35.3323, -111.6812], [35.3341, -111.6829],
    [35.3360, -111.6873], [35.3378, -111.6868],
  ];
  const MID = [            // ~10,400 ft — mid-mountain bench
    [35.3258, -111.6962], [35.3281, -111.6929], [35.3300, -111.6901],
    [35.3320, -111.6925], [35.3340, -111.6943], [35.3362, -111.6945],
    [35.3382, -111.6950],
  ];
  const LOW = [            // ~9,700 ft — above the lodges
    [35.3262, -111.7066], [35.3284, -111.7048], [35.3303, -111.7035],
    [35.3324, -111.7030], [35.3346, -111.7028], [35.3368, -111.7032],
  ];
  const BASE = [           // ~9,250 ft — the learning pods
    [35.3268, -111.7142], [35.3288, -111.7128], [35.3306, -111.7118],
    [35.3326, -111.7112],
  ];

  const G = 'green', B = 'blue', K = 'black', X = 'dblack';

  /* name, guide line, t along it, stop elevation (ft), difficulty, half-width (m), lateral bias */
  const TRAILS = [
    // ---- upper mountain, off the top of the Arizona Gondola -------------
    ['Shiprocks',        RIDGE, 0.00, 10200, X, 26, -0.16],
    ['Upper Sundance',   RIDGE, 0.05, 10600, K, 24, -0.10],
    ['Sundance',         RIDGE, 0.09, 10100, K, 26, -0.06],
    ['Big Bowl',         RIDGE, 0.14, 10500, X, 34, -0.04],
    ['Lower Bowl',       RIDGE, 0.17,  9900, K, 30,  0.00],
    ["Mo's Bowl",        RIDGE, 0.21, 10500, X, 30,  0.03],
    ['Frontier',         RIDGE, 0.25, 10000, K, 26,  0.02],
    ["Larry's Line",     RIDGE, 0.29, 10500, X, 22,  0.05],
    ['Flat Iron',        RIDGE, 0.33, 10100, K, 24,  0.04],
    ['White Lightning',  RIDGE, 0.37,  9900, K, 26,  0.02],
    ['Spur Catwalk',     RIDGE, 0.41, 10800, K, 16,  0.26],
    ['Glades',           RIDGE, 0.45, 10300, K, 30, -0.02],
    ['Upper Volcano',    RIDGE, 0.50, 10400, K, 28,  0.00],
    ['Upper Ridge',      RIDGE, 0.56, 10400, K, 26,  0.06],
    ['Bristlecone',      RIDGE, 0.61, 10500, K, 22,  0.12],
    ['Ridgeway',         RIDGE, 0.66, 10200, B, 26,  0.08],
    ['Lower Ridge',      RIDGE, 0.71,  9800, B, 28,  0.10],

    // ---- mid mountain ---------------------------------------------------
    ['Midway Catwalk',   MID, 0.06, 10100, B, 15,  0.30],
    ['Volcano',          MID, 0.13,  9700, B, 30, -0.03],
    ['Lava',             MID, 0.19,  9700, B, 28, -0.06],
    ['Casino',           MID, 0.26,  9700, K, 26,  0.00],
    ['North Rim Glades', MID, 0.32,  9900, K, 32,  0.04],
    ['Logjam',           MID, 0.38,  9500, B, 30, -0.02],
    ['Boo Boo',          MID, 0.43,  9600, B, 24, -0.08],
    ['Tiger',            MID, 0.48,  9700, K, 24,  0.03],
    ['Stump Patch',      MID, 0.54,  9800, B, 26,  0.08],
    ['Meadows',          MID, 0.59,  9700, B, 30,  0.06],
    ['Phoenix',          MID, 0.64,  9700, B, 26,  0.05],
    ['Rattlesnake',      MID, 0.69,  9600, B, 26,  0.07],
    ['Agassiz',          MID, 0.74,  9500, B, 30,  0.02],
    ['Northstar',        MID, 0.79,  9500, B, 30,  0.04],
    ['Blackjack',        MID, 0.84,  9600, K, 24,  0.00],
    ['Sunset Boulevard', MID, 0.89,  9500, B, 32,  0.05],
    ['Southern Belle',   MID, 0.94,  9500, B, 28,  0.09],
    ['Jeep Trail',       MID, 0.98,  9450, B, 22,  0.16],

    // ---- lower mountain --------------------------------------------------
    ['Yogi Catwalk',     LOW, 0.04,  9400, B, 14,  0.28],
    ['Route 66',         LOW, 0.10,  9300, B, 24, -0.04],
    ['Dutchman',         LOW, 0.17,  9300, B, 24, -0.02],
    ['Wild Turkey',      LOW, 0.26,  9300, B, 26,  0.00],
    ['Bear Alley',       LOW, 0.33,  9300, B, 24,  0.03],
    ['Red Tail',         LOW, 0.40,  9300, B, 30,  0.00],
    ['Round Up',         LOW, 0.48,  9280, G, 34,  0.02],
    ['Lower Northstar',  LOW, 0.57,  9280, G, 30,  0.03],
    ['Lower Santa Fe',   LOW, 0.65,  9250, G, 30, -0.02],
    ['Fort Valley Glades', LOW, 0.80, 9350, K, 34,  0.10],

    // ---- base area and learning terrain ----------------------------------
    ['Bambi',            BASE, 0.12,  9180, G, 26,  0.04],
    ['Tenderfoot',       BASE, 0.22,  9170, G, 28,  0.02],
    ['Lodge Run',        BASE, 0.34,  9170, G, 26,  0.00],
    ['Daydreamer',       BASE, 0.45,  9160, G, 26,  0.03],
    ['Santa Fe',         BASE, 0.56,  9160, G, 28, -0.02],
    ['Hart Prairie',     BASE, 0.67,  9150, G, 30,  0.00],
    ['Aspen Meadows',    BASE, 0.05,  9120, G, 30, -0.06],
    ['Jackrabbit',       BASE, 0.00,  9100, G, 24, -0.10],
    ['Chipmunk Chase',   BASE, 0.08,  9110, G, 22, -0.03],
    ['Giddy Up',         BASE, 0.16,  9100, G, 22,  0.06],
    ['Lupine Lane',      BASE, 0.28,  9090, G, 24,  0.08],
  ];

  /* Published lift specifications, 2025-26 trail map.
     base = real lower-terminal position; the builder walks the real
     terrain uphill from there until the published rise is reached. */
  const LIFTS = [
    { name: 'Arizona Gondola',      kind: 'gondola',  pack: '6/8', lengthFt: 6450, riseFt: 2000, base: [35.3300, -111.7061], aim: 86 },
    { name: 'Grand Canyon Express', kind: 'chair',    pack: '6',   lengthFt: 5796, riseFt: 1519, base: [35.3332, -111.7048], aim: 92 },
    { name: 'Humphreys Peak',       kind: 'chair',    pack: '4',   lengthFt: 3030, riseFt:  775, base: [35.3312, -111.7105], aim: 78 },
    { name: 'Sunset',               kind: 'chair',    pack: '3',   lengthFt: 2675, riseFt:  654, base: [35.3357, -111.7036], aim: 104 },
    { name: 'Hart Prairie',         kind: 'chair',    pack: '4',   lengthFt: 2660, riseFt:  539, base: [35.3300, -111.7112], aim: 70 },
    { name: 'Aspen',                kind: 'chair',    pack: '4',   lengthFt: 1511, riseFt:  275, base: [35.3272, -111.7140], aim: 62 },
    { name: 'Big Spruce',           kind: 'carpet',   pack: '1',   lengthFt:  450, riseFt:   45, base: [35.3294, -111.7098], aim: 70 },
    { name: 'Little Spruce',        kind: 'carpet',   pack: '1',   lengthFt:  150, riseFt:   16, base: [35.3303, -111.7104], aim: 70 },
    { name: 'Sunshine',             kind: 'carpet',   pack: '1',   lengthFt:  150, riseFt:   16, base: [35.3288, -111.7086], aim: 70 },
  ];

  /* Freestyle zones, with the feature sizes the resort signs them at. */
  const PARKS = [
    { name: 'Red Tail',       sizes: 'S/M',   on: 'Red Tail',        at: 0.42, features: ['jump', 'jump', 'rail', 'box', 'jump'] },
    { name: 'Round Up',       sizes: 'S/M/L', on: 'Round Up',        at: 0.34, features: ['jump', 'box', 'jump', 'rail', 'jump', 'jump'] },
    { name: 'Sunset',         sizes: 'M/L',   on: 'Sunset Boulevard', at: 0.46, features: ['jump', 'jump', 'rail', 'jump'] },
    { name: 'Bear Alley',     sizes: 'XS/S',  on: 'Bear Alley',      at: 0.50, features: ['box', 'rail', 'jump'] },
    { name: 'Hart Prairie',   sizes: 'XS/S',  on: 'Hart Prairie',    at: 0.45, features: ['box', 'jump', 'rail'] },
    { name: 'Big Spruce',     sizes: 'XS',    on: 'Lower Santa Fe',  at: 0.62, features: ['box', 'box'] },
  ];

  const POIS = [
    { name: 'Agassiz Lodge',          at: [35.3301, -111.7059], kind: 'lodge' },
    { name: 'Hart Prairie Lodge',     at: [35.3299, -111.7113], kind: 'lodge' },
    { name: 'Fremont Bar & Restaurant', at: [35.3338, -111.7052], kind: 'lodge' },
    { name: 'Agassiz Peak  12,356 ft', at: [35.3258, -111.6775], kind: 'summit' },
    { name: 'Humphreys Peak  12,633 ft', at: [35.3466, -111.6778], kind: 'summit' },
  ];

  C7.maps = C7.maps || {};
  C7.maps.snowbowl = {
    id: 'snowbowl',
    name: 'Arizona Snowbowl',
    region: 'Flagstaff, Arizona',
    blurb: 'The real San Francisco Peaks, from USGS survey data. 2,300 ft of lift-served vertical on the west face of Agassiz.',
    demKey: 'snowbowl',
    stats: { baseFt: 9200, summitFt: 11500, hikeFt: 12000, vertFt: 2800, acres: 777, runs: 61, snowfallIn: 260 },
    treelineFt: 11400,
    spawn: { lift: 'Arizona Gondola', heading: 255 },
    moguls: 1.0,
    guides: { RIDGE, MID, LOW, BASE },
    trails: TRAILS, lifts: LIFTS, parks: PARKS, pois: POIS,
    sky: 'bluebird',
  };

  /* ============================================================
     Procedural maps — same engine, synthetic heightfields.
     ============================================================ */
  /* ============================================================
     The Yard — one lap, every park

     Cork7 spreads its parks over eight separate maps. This is all of
     them on one pitch: you drop in at the top and every zone comes at
     you in order, so a single run touches a beginner line, two jump
     lines, a rail garden, side hits, a pipe, a quarterpipe and a big
     air. Nothing here is survey data — it is a built course, laid out
     by the metre down a straight fall line.
     ============================================================ */

  /* Each zone sits a measured distance down the lap, and each feature a
     measured distance into its zone, with `lane` offsetting it across the
     fall line. `at` is metres from the drop-in. */
  const YARD_COURSE = {
    on: 'THE LAP',
    halfW: 62,
    zones: [

      /* ---- BELLEVUE: the beginner park. Rollers to learn to pump,
         ground rails, and a jump you cannot get hurt on. ---- */
      { name: 'BELLEVUE', sizes: 'XS', at: 55, items: [
        { kind: 'roller', at: 0, len: 17, width: 36, height: 1.4 },
        { kind: 'roller', at: 36, len: 17, width: 36, height: 1.6 },
        { kind: 'roller', at: 72, len: 17, width: 36, height: 1.8 },
        { kind: 'box', at: 112, lane: -10, len: 9, width: 1.6, top: 0.3, label: 'Ground box' },
        { kind: 'rail', at: 112, lane: 10, len: 9, top: 0.36, label: 'Ground bar' },
        { kind: 'jump', at: 152, len: 9, width: 12, height: 1.7, label: 'XS' },
      ] },

      /* ---- BIRK: small jumps, close together, built to be lapped. ---- */
      { name: 'BIRK', sizes: 'S', at: 300, items: [
        { kind: 'jump', at: 0, len: 11, width: 13, height: 2.3, label: 'S' },
        { kind: 'jump', at: 46, len: 11, width: 13, height: 2.5, label: 'S' },
        { kind: 'jump', at: 94, len: 12, width: 13, height: 2.7, label: 'S' },
        { kind: 'rail', at: 136, lane: 13, len: 11, top: 0.8, label: 'Flat bar' },
        { kind: 'box', at: 136, lane: -13, len: 12, width: 1.8, top: 0.7, label: 'Flat box' },
      ] },

      /* ---- THE YARD: the rail garden. Three lanes of metal, with a
         down bar, a kinked box and a down-flat-down. ---- */
      { name: 'THE YARD', sizes: 'S–M', at: 530, items: [
        { kind: 'rail', at: 0, lane: -14, len: 13, top: 1.35, topB: 0.35, label: 'Down bar' },
        { kind: 'box', at: 0, lane: 0, len: 14, width: 2.2, top: 0.75, label: 'Wide box' },
        { kind: 'rail', at: 0, lane: 14, len: 13, top: 0.95, label: 'Flat bar' },
        { kind: 'box', at: 30, lane: -14, len: 8, width: 1.9, top: 1.15, label: 'Down-flat-down' },
        { kind: 'box', at: 38, lane: -14, len: 7, width: 1.9, top: 0.7, topB: 0.7 },
        { kind: 'box', at: 45, lane: -14, len: 8, width: 1.9, top: 0.7, topB: 1.15 },
        { kind: 'rail', at: 32, lane: 2, len: 16, top: 1.5, topB: 0.6, label: 'Long down bar' },
        { kind: 'rail', at: 34, lane: 17, len: 12, top: 1.1, topB: 1.1, label: 'Kink' },
        { kind: 'jump', at: 76, lane: -12, len: 10, width: 11, height: 2.2, label: 'Transfer' },
        { kind: 'box', at: 92, lane: 12, len: 13, width: 2.4, top: 1.0, label: 'Up box' },
      ] },

      /* ---- APEX: the main line. Medium, then large, then larger. ---- */
      { name: 'APEX', sizes: 'M–L', at: 790, items: [
        { kind: 'jump', at: 0, len: 15, width: 16, height: 3.4, label: 'M' },
        { kind: 'jump', at: 66, len: 17, width: 17, height: 4.1, label: 'L' },
        { kind: 'jump', at: 142, len: 19, width: 18, height: 4.8, label: 'L' },
      ] },

      /* ---- FOREST LINE: side hits. A spine, a hip and a pair of
         rollers you can transfer between. ---- */
      { name: 'FOREST LINE', sizes: 'M', at: 1035, items: [
        { kind: 'spine', at: 0, lane: 0, len: 17, width: 15, height: 3.0, label: 'Spine' },
        { kind: 'hip', at: 44, lane: -15, len: 13, width: 17, height: 3.4, side: 1, label: 'Hip' },
        { kind: 'hip', at: 44, lane: 15, len: 13, width: 17, height: 3.4, side: -1, label: 'Hip' },
        { kind: 'roller', at: 84, lane: 0, len: 15, width: 30, height: 2.1 },
        { kind: 'roller', at: 114, lane: 0, len: 15, width: 30, height: 2.3 },
      ] },

      /* ---- ASPEN PIPE: a superpipe. 19 m wall to wall, 5.5 m walls,
         130 m long, with decks either side. ---- */
      { name: 'ASPEN PIPE', sizes: 'PIPE', at: 1240, items: [
        { kind: 'pipe', at: 0, lane: 0, len: 130, width: 19, height: 5.5, trans: 5.0, label: 'Superpipe' },
      ] },

      /* ---- SHIRAKUMO: a quarterpipe at the bottom of a run-in, with a
         box to transfer off. ---- */
      { name: 'SHIRAKUMO', sizes: 'QP', at: 1445, items: [
        { kind: 'box', at: 0, lane: -17, len: 15, width: 2.4, top: 0.9, label: 'Transfer box' },
        { kind: 'qp', at: 36, lane: 0, len: 25, width: 24, height: 6.5, trans: 5.5, label: 'Quarterpipe' },
      ] },

      /* ---- BIG AIR: one jump, as big as it gets. ---- */
      { name: 'BIG AIR', sizes: 'XL', at: 1600, items: [
        { kind: 'jump', at: 0, len: 26, width: 21, height: 6.2, label: 'XL' },
      ] },
    ],
  };

  C7.maps.yard = {
    id: 'yard',
    name: 'The Yard',
    region: 'Built course',
    blurb: 'Every Cork7 park on one pitch: Bellevue, Birk, the rail garden, Apex, side hits, the pipe, a quarterpipe and big air. Drop in and just do tricks.',
    procedural: 'yard',
    stats: { baseFt: 7950, summitFt: 9450, vertFt: 1500 },
    treelineFt: 99999,
    dirtFt: 0,            // machine-made cover, top to bottom
    treeFloorFt: 0,       // the park runs below the resort's base elevation
    moguls: 0.1,
    groom: 1,
    sky: 'bluebird',
    // a built park is a narrow corridor with walls on it: a low raking sun
    // puts the whole thing in its own shadow, so this one gets the sun up
    // and much nearer the fall line
    rake: 62, elev: 38,
    spawn: { trailTop: true },
    course: YARD_COURSE,
  };

  C7.maps.spine = {
    id: 'spine',
    name: 'The Spine Wall',
    region: 'Backcountry',
    blurb: 'Untracked, ungroomed, unpatrolled. Natural hits and deep fall lines.',
    procedural: 'spine',
    stats: { baseFt: 9000, summitFt: 11200, vertFt: 2200 },
    treelineFt: 10900,
    moguls: 1.6,
    sky: 'storm',
    rake: 112, elev: 26,
  };

  /* ============================================================
     Arizona Snowbowl — the whole mountain

     The resort map stops at the ski-area boundary. This one is the
     entire San Francisco Peaks massif on USGS 3DEP data: Humphreys,
     Agassiz, Fremont, Aubineau and Rees, the crater rim and the Inner
     Basin inside it, and every aspect off that rim. Nothing is
     groomed and nothing is roped. Start on the 12,633 ft summit of
     Humphreys and pick a side.

     Summit positions are the local maxima of the survey grid itself,
     not pinned by hand.
     ============================================================ */

  /* Guide lines sit about 250 m off the crater rim, so a run traced from
     one falls away down the aspect it belongs to. */
  const WRIM = [          // west — down onto the resort and Hart Prairie
    [35.3232, -111.6648], [35.3259, -111.6812], [35.3322, -111.6815],
    [35.3400, -111.6824], [35.3464, -111.6812],
  ];
  const ERIM = [          // east — into the Inner Basin, the old crater
    [35.3259, -111.6744], [35.3322, -111.6747], [35.3400, -111.6756],
    [35.3464, -111.6744], [35.3524, -111.6640],
  ];
  const NRIM = [          // north — the three big canyons off Humphreys
    [35.3508, -111.6786], [35.3532, -111.6712], [35.3556, -111.6628],
    [35.3564, -111.6540],
  ];
  const SRIM = [          // south — Doyle, Weatherford, Schultz
    [35.3208, -111.6772], [35.3214, -111.6690], [35.3236, -111.6592],
  ];

  const BIG = [
    // ---- west face: the resort side and the prairie below it ----------
    ['Humphreys West Face', WRIM, 0.98,  9800, X, 40, -0.02],
    ['The Great Bowl',      WRIM, 0.86,  9700, X, 46,  0.00],
    ['Core Ridge',          WRIM, 0.74, 10000, X, 30,  0.10],
    ['Agassiz West Face',   WRIM, 0.52,  9600, X, 40, -0.02],
    ['Upper Snowbowl',      WRIM, 0.40,  9400, K, 44,  0.00],
    ['Hart Prairie',        WRIM, 0.22,  8800, B, 50,  0.04],
    ['Fort Valley',         WRIM, 0.08,  8400, B, 54, -0.04],

    // ---- the Inner Basin: inside the crater ---------------------------
    ['Inner Basin',         ERIM, 0.48,  9400, X, 48,  0.00],
    ['Agassiz East Face',   ERIM, 0.16, 10200, X, 34, -0.04],
    ['Humphreys East Face', ERIM, 0.74, 10000, X, 34,  0.03],
    ['Lockett Meadow',      ERIM, 0.34,  8800, K, 44,  0.06],
    ['Jack Smith Spring',   ERIM, 0.62,  9000, K, 38, -0.03],
    ['Flagstaff Spring',    ERIM, 0.90,  9200, K, 36,  0.05],

    // ---- north: the canyons -------------------------------------------
    ['Snowslide Canyon',    NRIM, 0.06,  8800, X, 34, -0.06],
    ['Abineau Canyon',      NRIM, 0.34,  8700, X, 34,  0.00],
    ['Bear Jaw Canyon',     NRIM, 0.62,  8600, K, 36,  0.05],
    ['Aubineau Ridge',      NRIM, 0.88,  9000, K, 30,  0.08],

    // ---- south: Doyle Saddle and the Weatherford side -----------------
    ['Doyle Saddle',        SRIM, 0.10, 10400, X, 32,  0.04],
    ['Weatherford Canyon',  SRIM, 0.44,  8800, K, 38,  0.00],
    ['Schultz Creek',       SRIM, 0.78,  8300, B, 42,  0.04],
    ['Freidlein Prairie',   SRIM, 0.96,  8800, B, 40, -0.05],
  ];

  C7.maps.massif = {
    id: 'massif',
    name: 'Snowbowl — Whole Mountain',
    region: 'San Francisco Peaks, Arizona',
    blurb: 'The entire massif on USGS data, not just the ski area. Drop in on the 12,633 ft summit of Humphreys and ride any aspect — the west face to the lodges, the crater to Lockett Meadow, the canyons off the north ridge.',
    demKey: 'massif',
    stats: { baseFt: 8220, summitFt: 12633, vertFt: 4400, acres: 13500, runs: 21, snowfallIn: 260 },
    treelineFt: 11400,
    // start on the summit, pointed down the west face toward the resort
    spawn: { at: [35.3464, -111.6778], aim: -8 },
    moguls: 1.85,
    groom: 0.16,            // skier-packed at best; nothing here is pisted
    guides: { WRIM, ERIM, NRIM, SRIM },
    trails: BIG,
    lifts: LIFTS,           // the resort lifts still run, so the west face laps
    parks: [],
    pois: [
      { name: 'Humphreys Peak  12,633 ft', at: [35.3464, -111.6778], kind: 'summit' },
      { name: 'Agassiz Peak  12,356 ft',   at: [35.3259, -111.6778], kind: 'summit' },
      { name: 'Fremont Peak  11,969 ft',   at: [35.3232, -111.6607], kind: 'summit' },
      { name: 'Aubineau Peak  11,838 ft',  at: [35.3551, -111.6597], kind: 'summit' },
      { name: 'Rees Peak  11,474 ft',      at: [35.3560, -111.6517], kind: 'summit' },
      { name: 'Doyle Peak  11,460 ft',     at: [35.3205, -111.6684], kind: 'summit' },
      { name: 'Agassiz Lodge',             at: [35.3301, -111.7059], kind: 'lodge' },
      { name: 'Hart Prairie Lodge',        at: [35.3299, -111.7113], kind: 'lodge' },
      { name: 'Lockett Meadow',            at: [35.3590, -111.6220], kind: 'lodge' },
    ],
    sky: 'bluebird',
  };

  C7.MAP_ORDER = ['snowbowl', 'massif', 'yard', 'spine'];
})(window.C7);
