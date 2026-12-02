/* ============================================================
   Cork7 AZ — core utilities
   ============================================================ */
const C7 = (window.C7 = window.C7 || {});

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => t * t * (3 - 2 * t);
const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

/** shortest signed angle from a to b */
function angDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/** deterministic PRNG (mulberry32) so maps look identical every load */
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---- metric conversions (the mountain is authored in feet, simulated in metres) ---- */
const FT = 0.3048;
const ft = (f) => f * FT;
const toFt = (m) => m / FT;
const mph = (ms) => ms * 2.236936;

/* ---- base64 <-> typed array (DEM payload travels as base64 uint16) ---- */
function b64ToUint16(b64) {
  const bin = atob(b64);
  const n = bin.length;
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = bin.charCodeAt(i);
  return new Uint16Array(bytes.buffer, bytes.byteOffset, n >> 1);
}

/* ---- geodesy: local equirectangular projection, accurate at ski-area scale ---- */
function makeProjection(lat0, lon0) {
  const latRad = lat0 * DEG;
  // WGS84 metres per degree at this latitude
  const mPerLat =
    111132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad) -
    0.0023 * Math.cos(6 * latRad);
  const mPerLon =
    111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad) + 0.118 * Math.cos(5 * latRad);
  return {
    lat0, lon0, mPerLat, mPerLon,
    /** world X = east metres, world Z = south metres (so north is -Z) */
    toWorld(lat, lon) {
      return { x: (lon - lon0) * mPerLon, z: -(lat - lat0) * mPerLat };
    },
    toLatLon(x, z) {
      return { lat: lat0 - z / mPerLat, lon: lon0 + x / mPerLon };
    },
  };
}

C7.util = {
  TAU, DEG, RAD, FT,
  clamp, lerp, smoothstep, invLerp, damp, angDelta,
  makeRng, ft, toFt, mph, b64ToUint16, makeProjection,
};
