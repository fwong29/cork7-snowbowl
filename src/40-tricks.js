/* ============================================================
   Cork7 AZ — trick naming and scoring
   Reads a landing report from the physics step and turns it into
   a named trick, points, and a running combo.
   ============================================================ */
(function (C7) {
  const U = C7.util;
  const { clamp, RAD } = U;

  /* Grab table. Q and E pick the hand; the flip/spin stick picks the variant,
     the way a real grab is named by where the hand goes on the ski. */
  const GRABS = {
    q: { base: 'Mute',  up: 'Japan',     down: 'Stalefish', left: 'Mute',  right: 'Safety' },
    e: { base: 'Tail',  up: 'Nose',      down: 'Method',    left: 'Blunt', right: 'Tail' },
    qe: { base: 'Truck Driver', up: 'Truck Driver', down: 'Double Japan', left: 'Truck Driver', right: 'Truck Driver' },
  };

  function grabName(held, turn, flip) {
    const set = held === 3 ? GRABS.qe : held === 1 ? GRABS.q : held === 2 ? GRABS.e : null;
    if (!set) return null;
    if (flip < -0.4) return set.up;
    if (flip > 0.4) return set.down;
    if (turn < -0.4) return set.left;
    if (turn > 0.4) return set.right;
    return set.base;
  }

  /** Round a rotation to the nearest half-turn the way a trick is called. */
  function callSpin(rad) {
    const deg = Math.abs(rad) * RAD;
    return Math.round(deg / 180) * 180;
  }

  const FLIP_WORDS = ['', 'Flip', 'Double Flip', 'Triple Flip', 'Quad Flip'];
  const CORK_WORDS = ['', 'Cork', 'Double Cork', 'Triple Cork', 'Quad Cork'];

  /**
   * Name a trick from a landing report.
   * Vocabulary follows how freeskiers actually call them:
   *   spin only                -> "540"
   *   inverted, no spin        -> "Backflip" / "Frontflip"
   *   inverted + spin, on-axis -> "Flatspin 540"
   *   inverted + spin, off-axis-> "Cork 720", "Double Cork 1260"
   *   frontside off-axis       -> "Misty 540"
   *   backflip-led off-axis    -> "Rodeo 540"
   */
  function nameTrick(r) {
    const spinDeg = callSpin(r.spin);
    const flips = Math.round(Math.abs(r.flip) / (Math.PI * 2));
    const invertedDeg = Math.abs(r.flip) * RAD;
    const backflip = r.flip < 0;
    const offAxis = r.maxTilt * RAD > 22;

    let core;
    if (flips === 0 && invertedDeg < 100) {
      core = spinDeg === 0 ? 'Straight Air' : String(spinDeg);
    } else if (spinDeg < 180) {
      const w = FLIP_WORDS[Math.min(flips, 4)] || 'Flip';
      core = flips <= 1
        ? (backflip ? 'Backflip' : 'Frontflip')
        : `${w === 'Flip' ? '' : w.replace(' Flip', '')} ${backflip ? 'Backflip' : 'Frontflip'}`.trim();
    } else if (!offAxis) {
      core = `Flatspin ${spinDeg}`;
    } else if (flips >= 2) {
      core = `${CORK_WORDS[Math.min(flips, 4)]} ${spinDeg}`;
    } else if (!backflip) {
      core = `Misty ${spinDeg}`;
    } else if (spinDeg <= 540 && invertedDeg > 150) {
      core = `Rodeo ${spinDeg}`;
    } else {
      core = `Cork ${spinDeg}`;
    }

    const parts = [];
    if (r.switchTakeoff) parts.push('Switch');
    parts.push(core);
    if (r.grab) parts.push(r.grabTweaked ? `Tweaked ${r.grab}` : r.grab);
    return { name: parts.join(' '), spinDeg, flips, offAxis };
  }

  function scoreTrick(r, named) {
    if (named.name === 'Straight Air' && r.airTime < 0.55) return 0;
    let pts = 0;
    pts += named.spinDeg * 1.15;
    pts += named.flips * 240;
    if (named.offAxis) pts += 120 * named.flips + 60;
    pts += Math.min(r.airTime, 4.5) * 90;
    pts += Math.min(r.airHeight, 14) * 16;
    if (r.grab) pts += 70 + Math.min(r.grabTime, 1.6) * 110 + (r.grabTweaked ? 90 : 0);
    if (r.switchTakeoff) pts *= 1.15;
    if (r.switchLanding) pts *= 1.22;
    // landing quality scales the whole thing
    pts *= 0.45 + 0.75 * r.quality;
    return Math.max(0, Math.round(pts));
  }

  /* ============================================================
     Scorebook — tracks the run: combo chain and repeat decay.
     ============================================================ */
  class Scorebook {
    constructor() { this.reset(); }

    reset() {
      this.total = 0;
      this.runScore = 0;
      this.combo = [];
      this.comboValue = 0;
      this.comboTimer = 0;
      this.counts = new Map();     // trick name -> times landed this session
      this.best = 0;
      this.lastTrick = null;
      this.landed = 0;
      this.crashes = 0;
    }

    /** Repeating yourself pays less, the way it does in Cork7. */
    repeatFactor(name) {
      const n = this.counts.get(name) || 0;
      return Math.pow(0.55, n);
    }

    land(report) {
      const named = nameTrick(report);
      const raw = scoreTrick(report, named);
      if (raw <= 0) return null;

      const decay = this.repeatFactor(named.name);
      const pts = Math.round(raw * decay);
      this.counts.set(named.name, (this.counts.get(named.name) || 0) + 1);

      this.combo.push({ name: named.name, pts });
      this.comboValue += pts;
      this.comboTimer = 3.0;
      this.landed++;
      this.lastTrick = { ...named, pts, raw, decay, quality: report.quality };
      return this.lastTrick;
    }

    /** chained tricks multiply when the chain finally closes */
    closeCombo() {
      if (!this.combo.length) return null;
      const mult = 1 + (this.combo.length - 1) * 0.5;
      const gained = Math.round(this.comboValue * mult);
      this.total += gained;
      this.runScore += gained;
      this.best = Math.max(this.best, gained);
      const out = { tricks: this.combo.slice(), mult, gained };
      this.combo = []; this.comboValue = 0; this.comboTimer = 0;
      return out;
    }

    bail() {
      this.crashes++;
      const lost = this.comboValue;
      this.combo = []; this.comboValue = 0; this.comboTimer = 0;
      return lost;
    }

    update(dt) {
      if (this.combo.length) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) return this.closeCombo();
      }
      return null;
    }
  }

  C7.tricks = { nameTrick, scoreTrick, grabName, callSpin, Scorebook };
})(window.C7);
