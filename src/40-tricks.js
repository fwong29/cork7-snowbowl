/* ============================================================
   Cork7 AZ — trick naming and scoring

   This is the Cork7 Official Judging Sheet, Season 03 Edition 5,
   implemented criterion by criterion:

     D  Difficulty   2,000 x turns^2, +15% per inversion, x1.25 switch
     A  Amplitude    +180 a second, +48 a metre
     E  Execution    grab up to x1.35 on rotation, stomp +600 and +15%
     V  Variety      100% / 70% / 45% / 30% over the last 3 tricks
     F  Flow         +0.25 on the line for every link after the first

   Worked example from the sheet (switch double cork 1440 + mute,
   1.5 s held, 3.2 s of air, 8 m high, stomped) scores 78,846.
   `C7.tricks.selfTest()` reproduces it.
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, RAD } = U;

  /* ---- the three grabs a rider carries ---- */
  const GRABS = { shift: 'MUTE', q: 'TAIL', e: 'JAPAN' };

  /* ---- 1. Difficulty ------------------------------------------------ */
  const PER_TURN = 2000;        // x turns^2
  const INVERSION = 0.15;       // each time upside down
  const SWITCH = 0.25;          // taken off backwards
  const OFFAXIS_PER = 450;      // degrees of spin per counted inversion

  /* ---- 2. Amplitude ------------------------------------------------- */
  const PER_SECOND = 180;
  const PER_METRE = 48;
  const FLAT_MIN_TIME = 1.05;   // an air off flat snow has to clear one
  const FLAT_MIN_HEIGHT = 1.3;  // of these two to count at all

  /* ---- 3. Execution ------------------------------------------------- */
  const GRAB_MIN = 0.25;        // held less than this and it never happened
  const GRAB_FULL = 1.0;        // held this long and the bonus is all of it
  const GRAB_ROT = 0.25;        // +25% of the rotation points
  const GRAB_EXTRA = 0.05;      // +5% for a second grab, and for a third
  const GRAB_PER_SECOND = 1120;
  const GRAB_PER_STYLE = 400;
  const STOMP_FLAT = 600;
  const STOMP_SHARE = 0.15;
  const STOMP_ANGLE = 17 * U.DEG;
  const STOMP_MIN_AIR = 0.65;
  const SAVED_FLOOR = 0.50;     // fully sideways still banks half

  /* ---- 4. Variety --------------------------------------------------- */
  const MEMORY = 3;
  const VARIETY = [1.0, 0.70, 0.45, 0.30];
  const BUTTER_DECAY = [1.0, 0.75, 0.55, 0.40];
  const HOP_DECAY = [1.0, 0.75, 0.55, 0.40];

  /* ---- 5. Flow ------------------------------------------------------ */
  const LINK_STEP = 0.25;
  const RAIL_PER_SECOND = 1000;
  const RAIL_PER_QUARTER = 600;
  const BUTTER_PRESS = 200;
  const BUTTER_180 = 400;
  const BUTTER_360 = 800;
  const BUTTER_PER_RUN = 4;
  const RUN_CEILING = 10000000;

  /* ============================================================
     Naming
     ============================================================ */
  const MULT_WORD = ['', '', 'DOUBLE ', 'TRIPLE ', 'QUAD '];

  /** Degrees, called the way a rider calls them: to the nearest half turn. */
  function callSpin(rad) {
    return Math.round(Math.abs(rad) * RAD / 180) * 180;
  }

  /**
   * The variety category. The judge remembers these, not the full name:
   * extra degrees, a double or a grab are the same trick.
   */
  function category(r) {
    const spinDeg = callSpin(r.spin);
    const dir = r.spin < 0 ? ' LEFT' : ' RIGHT';
    if (r.axis === 'flatspin') return 'FLATSPIN' + dir;
    if (r.axis === 'cork') return 'CORK' + dir;
    if (r.axis === 'bio') return 'BIO' + dir;
    const flips = Math.round(Math.abs(r.flip) * RAD / 360);
    if (Math.abs(r.roll) * RAD > 200) return 'SIDEFLIP';
    if (flips >= 1) return r.flip < 0 ? 'FRONTFLIP' : 'BACKFLIP';
    if (spinDeg >= 180) return 'SPIN' + dir;
    return 'STRAIGHT AIR';
  }

  /** The key the judge files it under: context and stance make a new trick. */
  function varietyKey(r) {
    const ctx = r.context === 'onto' ? 'ON ' : r.context === 'off' ? 'OFF ' : '';
    return (r.switchTakeoff ? 'SWITCH ' : '') + ctx + category(r);
  }

  /** The full name shown on screen. */
  function nameTrick(r) {
    const spinDeg = callSpin(r.spin);
    const flips = Math.round(Math.abs(r.flip) * RAD / 360);
    const rolls = Math.round(Math.abs(r.roll) * RAD / 360);
    const parts = [];
    if (r.switchTakeoff) parts.push('SWITCH');

    let core;
    if (r.axis === 'cork' || r.axis === 'bio' || r.axis === 'flatspin') {
      const n = inversions(r);
      core = (MULT_WORD[Math.min(n, 4)] || '') + r.axis.toUpperCase() + ' ' + spinDeg;
    } else if (rolls >= 1) {
      core = (MULT_WORD[Math.min(rolls, 4)] || '') + 'SIDEFLIP' + (spinDeg >= 180 ? ' ' + spinDeg : '');
    } else if (flips >= 1) {
      core = (MULT_WORD[Math.min(flips, 4)] || '') + (r.flip < 0 ? 'FRONTFLIP' : 'BACKFLIP') +
        (spinDeg >= 180 ? ' ' + spinDeg : '');
    } else if (spinDeg >= 180) {
      core = String(spinDeg);
    } else {
      core = 'STRAIGHT AIR';
    }
    parts.push(core);

    let name = parts.join(' ');
    if (r.grabs && r.grabs.length) {
      name += ' + ' + r.grabs.join(' ') + ' GRAB';
    }
    return name;
  }

  /* ============================================================
     The five criteria
     ============================================================ */

  /**
   * How many times the body went over. On an off-axis trick the sheet caps
   * it: at most one counts for every 450 degrees it spins, and a shorter
   * one still counts one.
   */
  function inversions(r) {
    const off = r.axis === 'cork' || r.axis === 'bio' || r.axis === 'flatspin';
    if (off) {
      const driven = r.axis === 'flatspin' ? r.roll : r.flip;
      const over = Math.max(1, Math.round(Math.abs(driven) * RAD / 360));
      const cap = Math.max(1, Math.floor(callSpin(r.spin) / OFFAXIS_PER));
      return Math.min(over, cap);
    }
    const flips = Math.floor(Math.abs(r.flip) * RAD / 360 + 0.25);
    const rolls = Math.floor(Math.abs(r.roll) * RAD / 360 + 0.25);
    return Math.max(flips, rolls);
  }

  /** Turns, for the difficulty budget. One budget an air. */
  function turnsOf(r) {
    const spinTurns = callSpin(r.spin) / 360;
    if (r.axis === 'cork' || r.axis === 'bio' || r.axis === 'flatspin') return spinTurns;
    const flipTurns = Math.round(Math.abs(r.flip) * RAD / 360);
    const rollTurns = Math.round(Math.abs(r.roll) * RAD / 360);
    return Math.max(spinTurns, flipTurns, rollTurns);
  }

  /** Does this air pay amplitude at all? */
  function countsAsAir(r) {
    if (r.offFeature) return true;
    return r.airTime >= FLAT_MIN_TIME || r.airHeight >= FLAT_MIN_HEIGHT;
  }

  /** The landing call and what it does to the line. */
  function landingCall(r) {
    if (r.crashed) return { call: 'CRASH', keep: 0, bonus: 0 };
    const off = r.landAngle == null ? 0 : Math.abs(r.landAngle);
    if (off <= STOMP_ANGLE && r.upright > 0.55 && r.airTime > STOMP_MIN_AIR) {
      return { call: 'STOMPED', keep: 1, bonus: STOMP_SHARE, flat: STOMP_FLAT };
    }
    // Landed across the line: all of it landed straight, 85% at 17 degrees,
    // 50% fully sideways.
    const wide = 90 * U.DEG;
    const keep = off <= STOMP_ANGLE
      ? U.lerp(1, 0.85, off / STOMP_ANGLE)
      : U.lerp(0.85, SAVED_FLOOR, clamp((off - STOMP_ANGLE) / (wide - STOMP_ANGLE), 0, 1));
    return { call: 'SAVED IT', keep: clamp(keep, SAVED_FLOOR, 1), bonus: 0, flat: 0 };
  }

  /**
   * Score one trick, before variety and before the line multiplier.
   * Returns the breakdown the judge reads out.
   */
  function scoreTrick(r) {
    const turns = turnsOf(r);
    const inv = inversions(r);

    // D
    let D = PER_TURN * turns * turns;
    const dBase = D;
    const dInv = dBase * INVERSION * inv;
    D += dInv;
    const dSwitch = r.switchTakeoff ? D * SWITCH : 0;
    D += dSwitch;

    // A
    const air = countsAsAir(r);
    const A = air ? PER_SECOND * r.airTime + PER_METRE * r.airHeight : 0;

    // E (grabs)
    const held = r.grabHold || 0;        // best single hold, seconds
    const styles = (r.grabs || []).length;
    let E = 0;
    if (styles > 0 && held >= GRAB_MIN) {
      let mult = GRAB_ROT * clamp(held / GRAB_FULL, 0, 1);
      if (styles >= 2) mult += GRAB_EXTRA;
      if (styles >= 3) mult += GRAB_EXTRA;
      E = D * mult + GRAB_PER_SECOND * (r.grabTotal || held) + GRAB_PER_STYLE * styles;
    }

    const raw = Math.max(0, D + A + E);
    return { raw, D, A, E, turns, inv, dBase, dInv, dSwitch, air };
  }

  /* ============================================================
     Scorebook — the judge's sheet for one run
     ============================================================ */
  class Scorebook {
    constructor() { this.reset(); }

    reset() {
      this.total = 0;
      this.runScore = 0;
      this.line = [];            // links in the current line
      this.lineValue = 0;        // the part that the flow multiplier touches
      this.lineFlat = 0;         // butters: a flat bonus, never multiplied
      this.memory = [];          // last 3 landed trick keys, newest first
      this.butters = 0;          // butters landed this run
      this.hops = new Map();     // hop key -> times
      this.best = 0;
      this.last = null;
      this.landed = 0;
      this.crashes = 0;
    }

    /** Variety: how the last three tricks price this one. */
    varietyFactor(key) {
      let n = 0;
      for (const k of this.memory) if (k === key) n++;
      return VARIETY[Math.min(n, VARIETY.length - 1)];
    }

    varietyLabel(key, factor) {
      if (factor >= 1) return null;
      let n = 0;
      for (const k of this.memory) if (k === key) n++;
      const ord = ['', '2ND', '3RD', '4TH'][Math.min(n + 1, 3)] || '4TH';
      return `${ord} ${key} · ${Math.round(factor * 100)}%`;
    }

    remember(key) {
      this.memory.unshift(key);
      while (this.memory.length > MEMORY) this.memory.pop();
    }

    /** An air, landed. Adds a link to the open line. */
    air(report) {
      const named = nameTrick(report);
      const key = varietyKey(report);
      const s = scoreTrick(report);
      if (s.raw <= 0) return null;

      const factor = this.varietyFactor(key);
      const paid = Math.round(s.raw * factor);
      const label = this.varietyLabel(key, factor);
      this.remember(key);

      this.line.push({ name: named, pts: paid, kind: 'air' });
      this.lineValue += paid;
      this.landed++;
      this.last = {
        name: named, key, pts: paid, raw: s.raw, factor, label,
        D: s.D, A: s.A, E: s.E, turns: s.turns, inv: s.inv,
      };
      return this.last;
    }

    /** Time on a bar, plus every quarter turn swapped or hopped. */
    rail(seconds, quarters, hops) {
      const pts = Math.round(RAIL_PER_SECOND * seconds + RAIL_PER_QUARTER * quarters);
      if (pts <= 0) return null;
      this.line.push({ name: 'RAIL SLIDE', pts, kind: 'rail' });
      this.lineValue += pts;
      this.last = { name: 'RAIL SLIDE', pts, raw: pts, factor: 1, label: null };
      if (hops) for (const h of hops) this.hop(h);
      return this.last;
    }

    /** A hop on the bar. The same hop again pays less. */
    hop(key) {
      const n = this.hops.get(key) || 0;
      const factor = HOP_DECAY[Math.min(n, HOP_DECAY.length - 1)];
      this.hops.set(key, n + 1);
      const pts = Math.round(RAIL_PER_QUARTER * factor);
      this.lineValue += pts;
      return pts;
    }

    /**
     * A butter. Flat points, never multiplied, and only the first four
     * of a run score at all.
     */
    butter(halfTurns) {
      if (this.butters >= BUTTER_PER_RUN) return { pts: 0, name: 'BUTTER', spent: true };
      const factor = BUTTER_DECAY[Math.min(this.butters, BUTTER_DECAY.length - 1)];
      this.butters++;
      const base = halfTurns >= 2 ? BUTTER_360 : halfTurns >= 1 ? BUTTER_180 : BUTTER_PRESS;
      const name = halfTurns >= 2 ? 'BUTTER 360' : halfTurns >= 1 ? 'BUTTER 180' : 'PRESS';
      const pts = Math.round(base * factor);
      this.lineFlat += pts;
      this.last = { name, pts, raw: base, factor, label: null };
      return { pts, name, factor };
    }

    get links() { return this.line.length; }
    get flowMult() { return 1 + LINK_STEP * Math.max(0, this.links - 1); }

    /**
     * Land on the snow: the line is paid, or cut, or lost.
     * `report` is the landing of the last air in the line.
     */
    close(report) {
      if (!this.line.length && !this.lineFlat) return null;
      const call = landingCall(report || { crashed: false, landAngle: 0, upright: 1, airTime: 1 });
      const mult = this.flowMult;
      let gained = 0;
      if (call.keep > 0) {
        const line = this.lineValue * mult * call.keep;
        // the stomp bonus pays on a line; a butter on its own is flat
        const stomp = this.line.length ? line * call.bonus + (call.flat || 0) : 0;
        gained = Math.round(line + stomp + this.lineFlat);
      } else {
        gained = 0;
        this.crashes++;
      }
      const out = {
        call: call.call, links: this.links, mult,
        tricks: this.line.slice(), gained,
        lineValue: this.lineValue, flat: this.lineFlat,
      };
      this.total = Math.min(RUN_CEILING, this.total + gained);
      this.runScore = this.total;
      this.best = Math.max(this.best, gained);
      this.line = []; this.lineValue = 0; this.lineFlat = 0;
      return out;
    }

    /** A crash loses the whole line. */
    bail() {
      const lost = Math.round(this.lineValue * this.flowMult + this.lineFlat);
      this.crashes++;
      this.line = []; this.lineValue = 0; this.lineFlat = 0;
      return lost;
    }
  }

  /* ============================================================
     The sheet's own worked example, as a check.
     ============================================================ */
  function selfTest() {
    const book = new Scorebook();
    const r = {
      spin: 1440 * U.DEG, flip: 720 * U.DEG, roll: 0, axis: 'cork',
      airTime: 3.2, airHeight: 8, offFeature: true,
      switchTakeoff: true, grabs: ['MUTE'], grabHold: 1.5, grabTotal: 1.5,
      upright: 1, landAngle: 0, crashed: false, context: 'air',
    };
    book.air(r);
    const res = book.close(r);
    return { expected: 78846, got: res.gained, ok: res.gained === 78846, detail: book.last };
  }

  C7.tricks = {
    nameTrick, scoreTrick, category, varietyKey, callSpin,
    inversions, turnsOf, landingCall, Scorebook, GRABS, selfTest,
    K: {
      PER_TURN, INVERSION, SWITCH, PER_SECOND, PER_METRE,
      GRAB_MIN, GRAB_FULL, STOMP_FLAT, STOMP_SHARE, STOMP_ANGLE,
      LINK_STEP, RAIL_PER_SECOND, RAIL_PER_QUARTER,
      BUTTER_PRESS, BUTTER_180, BUTTER_360, BUTTER_PER_RUN,
    },
  };
})(window.C7);
