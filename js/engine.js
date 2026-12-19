/*
 * Game rules engine. No drawing, no keyboard: only rules, odds, timing and score.
 * Bases are numbered 0 = home plate (batter), 1 = first, 2 = second, 3 = third, 4 = scored.
 * Distances are in feet, times in seconds.
 */
(function () {
  const BB = (window.BB = window.BB || {});

  // ---- Field geometry. Angle 0 = straight to centre field, + = right field.
  const FIELDERS_9 = [
    { pos: 'P', d: 60, a: 0 },
    { pos: 'C', d: -6, a: 0 },
    { pos: '1B', d: 110, a: 36 },
    { pos: '2B', d: 150, a: 14 },
    { pos: 'SS', d: 150, a: -14 },
    { pos: '3B', d: 110, a: -36 },
    { pos: 'LF', d: 270, a: -28 },
    { pos: 'CF', d: 300, a: 0 },
    { pos: 'RF', d: 270, a: 28 },
  ];
  const FIELDERS_10 = FIELDERS_9.slice(0, 6).concat([
    { pos: 'LF', d: 255, a: -33 },
    { pos: 'LC', d: 290, a: -11 },
    { pos: 'RC', d: 290, a: 11 },
    { pos: 'RF', d: 255, a: 33 },
  ]);
  const INFIELD = ['P', '1B', '2B', 'SS', '3B'];

  // Timing: how fast people and the ball move
  const RUN = 28; // average runner speed, feet per second
  // Base running grade A (fastest) to E: feet per second, and how it shifts close plays
  const SPEED = { A: 31, B: 29.5, C: 28, D: 26.5, E: 25 };
  const SPEED_ADJ = { A: -0.12, B: -0.06, C: 0, D: 0.05, E: 0.1 };
  const gradeOf = (p) => (p && SPEED[p.spd] ? p.spd : 'C');
  const runSpeed = (p) => SPEED[gradeOf(p)];
  // batting grades: contact (meeting the ball) and power (how far it goes), A best to E
  const grade = (p, key) => (p && 'ABCDE'.includes(p[key]) && p[key] ? p[key] : 'C');
  const CON_ADJ = { A: 0.1, B: 0.05, C: 0, D: -0.05, E: -0.1 };
  // power: home run chance, extra distance, how often the ball stays on the ground (gb) and how much it is pulled
  const POWER = {
    A: { hr: 2.2, d: 30, gb: -0.12, pull: 13 },
    B: { hr: 1.3, d: 15, gb: -0.06, pull: 9 },
    C: { hr: 0.7, d: 0, gb: 0, pull: 5 },
    D: { hr: 0.3, d: -15, gb: 0.08, pull: 1 },
    E: { hr: 0.1, d: -30, gb: 0.15, pull: -3 },
  };
  // defense: errors (times the normal rate) and catching
  const DEF_ERR = { A: 0.55, B: 0.78, C: 1, D: 1.25, E: 1.55 };
  const DEF_CATCH = { A: 0.04, B: 0.02, C: 0, D: -0.03, E: -0.06 };
  // pitching: speed makes the ball harder to hit, precision puts it where the pitcher wants it
  const VELO_ADJ = { A: -0.08, B: -0.04, C: 0, D: 0.03, E: 0.06 };
  const CTL_ADJ = { A: 0.08, B: 0.04, C: 0, D: -0.07, E: -0.14 };
  const CTL_HBP = { A: 0.5, B: 0.75, C: 1, D: 1.35, E: 1.8 };
  const side = (p, key) => (p && (p[key] === 'L' || p[key] === 'S') ? p[key] : 'R');
  const BAT_DELAY = 0.8; // the batter needs a moment to drop the bat
  const FIELDER_SPEED = 20; // feet per second (young players)
  const REACT = 0.45; // fielders need a moment to react to the ball
  const PICKUP = 0.4; // picking up the ball and getting ready to throw
  const COMFORT = 0.3; // runners only take a base without a decision if they beat the throw by this much

  function toXY(d, aDeg) {
    const a = (aDeg * Math.PI) / 180;
    return { x: d * Math.sin(a), y: d * Math.cos(a) };
  }
  function dist(p, q) {
    return Math.hypot(p.x - q.x, p.y - q.y);
  }
  const BASE_XY = [toXY(0, 0), toXY(90, 45), toXY(127.3, 0), toXY(90, -45), toXY(0, 0)];

  function fielderLayout(players) {
    return (players === 10 ? FIELDERS_10 : FIELDERS_9).map((f) => ({ ...f, ...toXY(f.d, f.a) }));
  }
  // Nobody can go past the outfield wall (330 ft): keep a few feet inside it
  const WALL = 330;
  function insideWall(p, margin) {
    const d = Math.hypot(p.x, p.y);
    const max = WALL - (margin === undefined ? 8 : margin);
    if (d <= max) return { x: p.x, y: p.y };
    return { x: (p.x / d) * max, y: (p.y / d) * max };
  }
  // Foul territory: the grass strip outside the foul lines (FOUL_W feet wide) and behind home plate.
  // Beyond it are the stands: nobody can catch a ball there.
  const FOUL_W = 45;
  const angleOf = (p) => (Math.atan2(p.x, p.y) * 180) / Math.PI; // 0 = straight to second base, + = right field
  const isFoulPoint = (p) => Math.abs(angleOf(p)) > 45 && Math.hypot(p.x, p.y) > 0.5;
  function inFoulGround(p) {
    const r = Math.hypot(p.x, p.y);
    const a = Math.abs(angleOf(p));
    if (a <= 45 || r > WALL) return false;
    const off = a >= 135 ? r : r * Math.sin(((a - 45) * Math.PI) / 180); // distance from the foul line (or home)
    return off <= FOUL_W;
  }
  const logistic = (x) => 1 / (1 + Math.exp(-x));
  const clampP = (p) => Math.max(0.05, Math.min(0.95, p));
  function throwTime(from, base, arm) {
    const d = dist(from, BASE_XY[base]);
    return d / ((d > 150 ? 70 : 85) * (arm || 1)) + 0.2; // young arms: long throws are slower (or need a relay)
  }

  // ---- Game state
  function newGame(opts) {
    // opts: { away, home, human: 0|1|null, innings, mercy, players, difficulty }
    // with 10 fielders there is no CF: left-centre (LC) and right-centre (RC)
    const ten = opts.players === 10;
    const fixPos = (team) => ({
      ...team,
      lineup: team.lineup.map((p) => (ten && p.pos === 'CF' ? { ...p, pos: 'RC' } : !ten && p.pos === 'RC' ? { ...p, pos: 'CF' } : p)),
    });
    opts = { ...opts, away: fixPos(opts.away), home: fixPos(opts.home) };
    const box = (team) => team.lineup.map(() => ({ ab: 0, r: 0, h: 0, rbi: 0, bb: 0, k: 0, hbp: 0, d2: 0, d3: 0, hr: 0 }));
    return {
      settings: {
        innings: opts.innings || 3,
        mercy: opts.mercy || 0,
        players: opts.players || 9,
        difficulty: opts.difficulty || 'easy',
        coachPitch: opts.coachPitch || 0, // 0 = off, otherwise the inning the coach starts pitching
        gameMercy: opts.gameMercy || 0, // game over when a team leads by this many runs after mercyAfter innings
        mercyAfter: opts.mercyAfter || 4,
        autoSubs: opts.autoSubs !== false, // the computer brings in bench players late in the game
        coachRescue: opts.coachRescue !== false, // innings 1-2: after 3 walks/HBP in a half-inning the coach pitches
        tiebreakFrom: opts.tiebreakFrom || 7, // runners on 1st and 2nd from this inning (or in extra innings)
      },
      // players not in the lineup (can come in), and the lines of players who were taken out
      bench: [benchOf(opts.away), benchOf(opts.home)],
      subbed: [[], []],
      autoSubbed: [false, false],
      endReason: null,
      halfCount: 0, // half-innings finished (for re-entry: complete innings in the field)
      halfFresh: true, // no pitch yet in this half-inning
      halfFree: 0, // walks + hit by pitch in this half-inning
      coachHalf: false, // the coach took over pitching for the rest of this half-inning
      starters: [opts.away.lineup.map((p) => p.name), opts.home.lineup.map((p) => p.name)],
      teams: [opts.away, opts.home],
      human: opts.human,
      inning: 1,
      half: 0, // 0 = top (away bats), 1 = bottom (home bats)
      outs: 0,
      balls: 0,
      strikes: 0,
      bases: [null, null, null, null], // index 1..3: lineup index of the runner
      lineScore: [[], []],
      battingIdx: [0, 0],
      halfRuns: 0,
      over: false,
      winner: null,
      box: [box(opts.away), box(opts.home)],
      errors: [0, 0], // errors made by each team (in the field)
      pstats: [opts.away.lineup.map(() => null), opts.home.lineup.map(() => null)], // pitching lines
      fstats: [opts.away.lineup.map(() => ({ po: 0, a: 0, e: 0 })), opts.home.lineup.map(() => ({ po: 0, a: 0, e: 0 }))], // fielding
      pitchLimit: opts.pitchLimit || 65,
    };
  }

  function benchOf(team) {
    const inLineup = new Set(team.lineup.map((p) => p.name));
    return (team.roster || []).filter((p) => !inLineup.has(p.name)).map((p) => ({ ...p, pos: null }));
  }
  const emptyBox = () => ({ ab: 0, r: 0, h: 0, rbi: 0, bb: 0, k: 0, hbp: 0, d2: 0, d3: 0, hr: 0 });

  // ---- Substitutions: a bench player takes the place (batting slot and position) of a player in the lineup.
  // The player who comes out keeps his stats (in s.subbed) and goes to the bench (he may come back in).
  // Re-entry (U10): only a starter may come back in (in any lineup spot), and only after the player who
  // replaced him has played two complete innings on defense and had a plate appearance.
  function canEnter(s, t, benchIdx) {
    const b = s.bench[t][benchIdx];
    if (!b) return { ok: false, why: 'none' };
    if (!b.left) return { ok: true }; // has not played yet
    if (!s.starters[t].includes(b.name)) return { ok: false, why: 'notStarter' };
    const r = b.replacedBy;
    if (r && ((r.defInn || 0) < 2 || (r.pa || 0) < 1)) return { ok: false, why: 'tooEarly', inn: r.defInn || 0, pa: r.pa || 0, sub: r.name };
    return { ok: true };
  }
  function substitute(s, t, slot, benchIdx, force) {
    const L = s.teams[t].lineup;
    const out = L[slot];
    const inn = s.bench[t][benchIdx];
    if (!out || !inn) return null;
    if (!force && !canEnter(s, t, benchIdx).ok) return null;
    s.subbed[t].push({ player: { ...out }, box: s.box[t][slot], p: s.pstats[t][slot], f: s.fstats[t][slot], slot });
    inn.pos = out.pos;
    inn.noBat = !!out.noBat; // a sub for a fielder who doesn't bat doesn't bat either
    inn.joinHalf = s.halfFresh ? s.halfCount : s.halfCount + 1; // innings in the field count from the next full one
    inn.defInn = 0;
    inn.pa = 0;
    L[slot] = inn;
    s.bench[t].splice(benchIdx, 1);
    s.bench[t].push({ ...out, pos: null, noBat: false, left: true, replacedBy: inn });
    s.box[t][slot] = emptyBox();
    s.pstats[t][slot] = null;
    s.fstats[t][slot] = { po: 0, a: 0, e: 0 };
    return { out, inn };
  }
  // two players in the lineup swap positions (for example a new pitcher)
  function swapPositions(s, t, i, j) {
    const L = s.teams[t].lineup;
    const pi = L[i].pos;
    L[i].pos = L[j].pos;
    L[j].pos = pi;
  }
  // the computer: late in the game a few bench players come in (never the pitcher or the catcher)
  function autoSubs(s, t, rng) {
    if (s.autoSubbed[t] || s.human === t || !s.settings.autoSubs) return [];
    s.autoSubbed[t] = true;
    const L = s.teams[t].lineup;
    const n = Math.min(s.bench[t].length, Math.max(1, Math.round(s.bench[t].length * 0.6)), 3);
    const slots = L.map((p, i) => i).filter((i) => L[i].pos !== 'P' && L[i].pos !== 'C');
    const done = [];
    for (let k = 0; k < n && slots.length; k++) {
      const si = slots.splice(Math.floor(rng() * slots.length), 1)[0];
      if (s.bases.includes(si)) continue; // not a runner on base
      const bi = s.bench[t].findIndex((p, i) => canEnter(s, t, i).ok && !p.left);
      if (bi < 0) break;
      const r = substitute(s, t, si, bi);
      if (r) done.push({ team: t, ...r });
    }
    return done;
  }
  const batTeam = (s) => s.half;
  const fieldTeam = (s) => 1 - s.half;
  function totalRuns(s, t) {
    return s.lineScore[t].reduce((a, b) => a + (b || 0), 0);
  }
  function totalHits(s, t) {
    return s.box[t].reduce((a, b) => a + b.h, 0);
  }
  function playerOf(s, idx) {
    return s.teams[batTeam(s)].lineup[idx];
  }
  // Team strength from -1 (weakest) to +1 (strongest)
  const rating = (s, t) => Math.max(-1, Math.min(1, s.teams[t].rating || 0));
  const batR = (s) => rating(s, batTeam(s));
  const fieldR = (s) => rating(s, fieldTeam(s));
  // fielders of stronger teams react faster, run faster and throw harder
  const fielderSpeed = (s) => FIELDER_SPEED * (1 + 0.12 * fieldR(s));
  const fielderReact = (s) => REACT - 0.1 * fieldR(s);
  const armOf = (s) => 1 + 0.12 * fieldR(s);
  // Errors: a strong team makes about one per inning, the weakest about twice as many
  const ERR_BASE = 0.22;
  // f = the fielder (index in the layout) who handles the ball: his defense grade counts too
  const errP = (s, f, layout) => ERR_BASE * (1.25 - 0.25 * fieldR(s)) * DEF_ERR[defGrade(s, f, layout)];
  function fielderPlayer(s, f, layout) {
    if (f === undefined || f === null) return null;
    const L = layout || fielderLayout(s.settings.players);
    const pos = L[f] && L[f].pos;
    const lineup = s.teams[fieldTeam(s)].lineup;
    return lineup.find((p) => p.pos === pos) || (pos === 'RC' ? lineup.find((p) => p.pos === 'CF') : null);
  }
  const defGrade = (s, f, layout) => grade(fielderPlayer(s, f, layout), 'def');
  // long throws go wrong more often than short ones
  const throwErrP = (s, f, layout, from, base) => errP(s, f, layout) * 0.45 * (0.3 + dist(from, BASE_XY[base]) / 110);
  function pitcherNow(s) {
    const i = pitcherIdx(s);
    return i < 0 ? null : s.teams[fieldTeam(s)].lineup[i];
  }
  // which side the batter stands on: a switch hitter bats against the pitcher's hand (the coach throws right)
  function batSide(s, batter) {
    const b = side(batter, 'bats');
    if (b !== 'S') return b;
    return side(pitcherNow(s), 'throws') === 'L' ? 'R' : 'L';
  }
  function addError(s) {
    s.errors[fieldTeam(s)]++;
  }
  // a runner's speed: his grade, a little faster on stronger teams
  function runnerV(s, idx, team) {
    const t = team === undefined ? batTeam(s) : team;
    return runSpeed(s.teams[t].lineup[idx]) * (1 + 0.04 * rating(s, t));
  }
  // the batting order skips a player who only plays defense (when a DH bats for him)
  function currentBatter(s) {
    const t = batTeam(s);
    const lineup = s.teams[t].lineup;
    let guard = 0;
    while (lineup[s.battingIdx[t] % lineup.length].noBat && guard++ < lineup.length) s.battingIdx[t]++;
    const idx = s.battingIdx[t] % lineup.length;
    return { idx, player: lineup[idx] };
  }
  // the batter k places after (k > 0) or before (k < 0) the current one, skipping fielders who don't bat
  function batterAt(s, t, k) {
    const L = s.teams[t].lineup;
    const n = L.length;
    let i = s.battingIdx[t] % n;
    const step = k > 0 ? 1 : -1;
    let left = Math.abs(k);
    let guard = 0;
    while (left > 0 && guard++ < 4 * n) {
      i = (i + step + n) % n;
      if (!L[i].noBat) left--;
    }
    return i;
  }
  // inning run limit: the half-inning ends the moment the limit is reached, later runners on the
  // same play do not score (only a home run counts in full)
  function capMercy(s, moves, runs) {
    const lim = s.settings.mercy;
    if (!(lim > 0) || s.halfRuns + runs <= lim) return runs;
    const keep = Math.max(0, lim - s.halfRuns);
    const scorers = moves.filter((m) => m.to >= 4 && !m.out).sort((a, b) => b.from - a.from);
    for (const m of scorers.slice(keep)) {
      m.to = Math.min(3, Math.max(m.from, 1));
      m.capped = true;
    }
    return keep;
  }
  function addRuns(s, n) {
    if (!n) return;
    const t = batTeam(s);
    const i = s.inning - 1;
    s.lineScore[t][i] = (s.lineScore[t][i] || 0) + n;
    s.halfRuns += n;
  }
  // Box score: AB, H, RBI for the batter, R for everyone who scored
  function credit(s, batter, moves, runsCount, opt) {
    const box = s.box[batTeam(s)];
    if (opt.ab) box[batter].ab++;
    if (opt.h) box[batter].h++;
    if (opt.stat) box[batter][opt.stat]++;
    if (runsCount > 0) {
      for (const m of moves) if (m.to >= 4 && !m.out) box[m.runner].r++;
      if (typeof opt.rbi === 'number') box[batter].rbi += Math.max(0, Math.min(opt.rbi, runsCount));
      else if (opt.rbi) box[batter].rbi += runsCount;
    }
  }

  // ---- Computer choices
  function computerApproach(s, rng) {
    const g = gradeOf(currentBatter(s).player);
    if ((g === 'A' || g === 'B') && s.strikes < 2 && s.outs < 2 && rng() < 0.12) return 'bunt';
    if (s.balls === 3 && s.strikes < 2) return 'wait';
    if (s.strikes === 2) return rng() < 0.7 ? 'away' : 'wait';
    return rng() < 0.5 ? 'away' : 'wait';
  }
  function skill(s) {
    return s.settings.difficulty === 'hard' ? 0.95 : s.settings.difficulty === 'normal' ? 0.85 : 0.7;
  }
  function computerPick(s, decision, rng) {
    if (decision.forced) {
      // an infield grounder: a mistake is a throw to another base where a force is on (or holding the ball),
      // never a throw to a base nobody has to run to; with only the batter running mistakes are rare
      const baseOf = (o) => (typeof o === 'string' ? (o[0] === 's' ? Number(o.slice(1)) : o[0] === 't' ? Number(o.slice(1)) + 1 : null) : o);
      const sensible = decision.options.filter((o) => o !== decision.best && baseOf(o) !== baseOf(decision.best) && (o === 'hold' || decision.forced.includes(baseOf(o))));
      const missP = (1 - skill(s)) * (decision.forced.length === 1 ? 0.25 : 0.8);
      if (!sensible.length || rng() >= missP) return decision.best;
      return sensible[Math.floor(rng() * sensible.length)];
    }
    if (rng() < skill(s)) return decision.best;
    const others = decision.options.filter((o) => o !== decision.best);
    return others[Math.floor(rng() * others.length)];
  }
  // relay (optional) = where the throw already went: a throw elsewhere means a free base
  function computerSend(s, send, rng, relay) {
    let p = send.pOut;
    if (relay === 'cut') p *= 0.6;
    else if (relay !== undefined && relay !== send.to) p = 0;
    const noise = (rng() - 0.5) * (1 - skill(s)) * 1.2;
    const threshold = s.outs === 2 ? 0.45 : 0.6;
    return 1 - p + noise > threshold;
  }

  // ---- One pitch
  // Returns { kind: 'ball'|'strike'|'foul'|'inplay'|'walk'|'strikeout', swung, inZone, hit?, moves? }
  // plan = the pitcher's choice: 'strike' (throw it over the plate) or 'chase' (just off the plate,
  // to make the batter swing at a bad pitch). Without a plan the pitcher mixes.
  // ---- Pitching lines: pitches, outs, hits, runs, walks, strikeouts, hit by pitch
  function pitcherIdx(s) {
    if (isCoachPitch(s)) return -1; // the coach pitches: no pitching line
    return s.teams[fieldTeam(s)].lineup.findIndex((p) => p.pos === 'P');
  }
  function pline(s, t, i) {
    if (!s.pstats[t][i]) s.pstats[t][i] = { pc: 0, st: 0, bl: 0, outs: 0, h: 0, r: 0, bb: 0, k: 0, hbp: 0 };
    return s.pstats[t][i];
  }
  // run fn and charge what happened to the pitcher on the mound
  function charged(s, fn, isPitch) {
    const t = fieldTeam(s);
    const i = pitcherIdx(s);
    const o0 = s.outs;
    const r0 = totalRuns(s, batTeam(s));
    const h0 = totalHits(s, batTeam(s));
    const res = fn();
    if (i >= 0) {
      const st = pline(s, t, i);
      st.outs += Math.min(3, s.outs) - Math.min(3, o0);
      st.r += totalRuns(s, 1 - t) - r0;
      st.h += totalHits(s, 1 - t) - h0;
      if (isPitch) {
        st.pc++;
        // balls: ball, ball four, hit by pitch; everything else (called, swinging, foul, in play) is a strike
        if (res.kind === 'ball' || res.kind === 'walk' || res.kind === 'hbp') st.bl++;
        else st.st++;
        if (res.kind === 'walk') st.bb++;
        if (res.kind === 'strikeout') st.k++;
        if (res.kind === 'hbp') st.hbp++;
      }
    }
    return res;
  }
  // U10: at most 65 pitches. When the limit is reached the pitcher swaps positions with a teammate
  // who has not pitched yet (between batters).
  // who may take over: fielders who have not pitched in this game (pass a lineup index as pick to choose)
  function pitchLimitOptions(s) {
    const t = fieldTeam(s);
    const i = pitcherIdx(s);
    if (i < 0 || !s.pstats[t][i] || s.pstats[t][i].pc < s.pitchLimit) return null;
    return s.teams[t].lineup.map((p, k) => k).filter((k) => k !== i && !s.pstats[t][k] && !['P', 'DH', 'BN'].includes(s.teams[t].lineup[k].pos));
  }
  function checkPitchLimit(s, pick) {
    const t = fieldTeam(s);
    const i = pitcherIdx(s);
    if (i < 0 || !s.pstats[t][i] || s.pstats[t][i].pc < s.pitchLimit) return null;
    const L = s.teams[t].lineup;
    if (pick !== undefined && pick >= 0 && L[pick] && !s.pstats[t][pick]) {
      const old = L[i];
      const neu = L[pick];
      const pos = neu.pos;
      neu.pos = 'P';
      old.pos = pos;
      return { old, neu, pos, pc: s.pstats[t][i].pc };
    }
    const order = ['SS', '2B', '3B', '1B', 'CF', 'LF', 'RF', 'LC', 'RC', 'C'];
    let best = -1;
    // first choice: a teammate marked as pitcher who has not pitched yet
    for (const pass of [true, false]) {
      for (const pos of order) {
        const j = L.findIndex((p, k) => p.pos === pos && !s.pstats[t][k] && (!pass || p.pitcher));
        if (j >= 0) {
          best = j;
          break;
        }
      }
      if (best >= 0) break;
    }
    if (best < 0) return null;
    const old = L[i];
    const neu = L[best];
    const pos = neu.pos;
    neu.pos = 'P';
    old.pos = pos;
    return { old, neu, pos, pc: s.pstats[t][i].pc };
  }

  function pitch(s, approach, rng, plan) {
    s.halfFresh = false;
    const res = charged(s, () => pitchInner(s, approach, rng, plan), true);
    // U10, innings 1-2: after 3 walks or hit batters in a half-inning the coach pitches the rest of it
    if (res.kind === 'walk' || res.kind === 'hbp') {
      s.halfFree++;
      if (s.settings.coachRescue && s.inning <= 2 && s.halfFree >= 3 && !isCoachPitch(s)) {
        s.coachHalf = true;
        res.coachTakesOver = true;
      }
    }
    return res;
  }
  function pitchInner(s, approach, rng, plan) {
    const away = approach === 'away';
    const bunt = approach === 'bunt';
    const coach = isCoachPitch(s);
    if (coach) plan = 'strike';
    const pit = coach ? null : pitcherNow(s);
    const ctl = CTL_ADJ[grade(pit, 'ctl')];
    const zoneP = coach ? 0.9 : (plan === 'strike' ? (s.balls === 3 ? 0.72 : 0.66) - 0.06 * (1 - fieldR(s)) / 2 : plan === 'chase' ? 0.22 : s.balls === 3 ? 0.56 : 0.5) + (plan === 'chase' ? ctl / 2 : ctl);
    const inZone = rng() < zoneP;
    const chaseBall = plan === 'chase' && !inZone; // looks like a strike, but it isn't
    let swingP;
    if (bunt) swingP = inZone ? 0.95 : 0.3; // pull the bat back on a bad pitch
    else if (away) swingP = inZone ? 0.9 : chaseBall ? 0.55 : 0.45;
    else swingP = inZone ? (s.strikes === 2 ? 0.9 : 0.6) : chaseBall ? (s.strikes === 2 ? 0.35 : 0.18) : 0.12;
    // hit by pitch: the batter goes to first like a walk (never in coach pitch)
    if (!coach && rng() < (0.008 - 0.003 * fieldR(s)) * CTL_HBP[grade(pit, 'ctl')] * (plan === 'chase' ? 1.5 : plan === 'strike' ? 0.5 : 1)) {
      const batter = currentBatter(s).idx;
      const before = totalRuns(s, batTeam(s));
      const moves = walk(s);
      const runs = totalRuns(s, batTeam(s)) - before;
      credit(s, batter, moves, runs, { rbi: true, stat: 'hbp' });
      endAtBat(s);
      return { kind: 'hbp', swung: false, inZone: false, moves, runs };
    }
    const swung = rng() < swingP;
    const res = { swung, inZone, bunt };

    if (bunt && swung) {
      if (rng() < (inZone ? 0.75 : 0.45) + 0.5 * CON_ADJ[grade(currentBatter(s).player, 'con')]) {
        if (rng() < 0.3) {
          s.strikes++; // a foul bunt with two strikes is strike three
          res.kind = 'foul';
          res.foulBunt = true;
        } else {
          res.kind = 'inplay';
          const side = rng() < 0.5 ? -1 : 1;
          res.hit = { type: 'bunt', angle: side * (12 + rng() * 26), d: 25 + rng() * 30 };
        }
      } else {
        s.strikes++;
        res.kind = 'strike';
      }
    } else if (!swung) {
      if (inZone) {
        s.strikes++;
        res.kind = 'strike';
      } else if (coach) {
        res.kind = 'nocall'; // coach pitch: no balls, no walks
      } else {
        s.balls++;
        res.kind = 'ball';
      }
    } else {
      // a coach throws easy pitches: more contact, more balls in play
      const hitter = currentBatter(s).player;
      // same side (righty vs righty, lefty vs lefty) is a little harder to hit
      const pHand = coach ? 'R' : side(pit, 'throws');
      const bSide = batSide(s, hitter);
      const platoon = coach ? 0 : bSide === pHand ? -0.03 : 0.01;
      const contactP = (inZone ? (away ? 0.72 : 0.8) : away ? 0.4 : 0.5) + 0.07 * batR(s) + (coach ? 0.1 : 0) + CON_ADJ[grade(hitter, 'con')] - (chaseBall ? 0.05 : 0) + (coach ? 0 : VELO_ADJ[grade(pit, 'velo')]) + platoon;
      if (rng() < contactP) {
        if (rng() < 0.13) { // a foul tip straight back (other fouls are batted balls that land foul)
          if (s.strikes < 2) s.strikes++;
          res.kind = 'foul';
        } else {
          res.kind = 'inplay';
          res.hit = makeHit(away, inZone, rng, batR(s), POWER[grade(hitter, 'pow')], bSide);
        }
      } else {
        s.strikes++;
        res.kind = 'strike';
      }
    }

    const batter = currentBatter(s).idx;
    if (s.balls >= 4) {
      res.kind = 'walk';
      const before = totalRuns(s, batTeam(s));
      res.moves = walk(s);
      const runs = totalRuns(s, batTeam(s)) - before;
      credit(s, batter, res.moves, runs, { rbi: true, stat: 'bb' });
      res.runs = runs;
      endAtBat(s);
    } else if (s.strikes >= 3) {
      res.kind = 'strikeout';
      s.outs++;
      res.moves = [{ runner: batter, from: 0, to: 0, out: true }];
      credit(s, batter, res.moves, 0, { ab: true, stat: 'k' });
      // a strikeout: the putout goes to the catcher
      if (s.fstats) {
        const ci = s.teams[fieldTeam(s)].lineup.findIndex((p) => p.pos === 'C');
        if (ci >= 0) s.fstats[fieldTeam(s)][ci].po++;
      }
      endAtBat(s);
    }
    return res;
  }

  // the computer pitcher: strikes when behind in the count, chase pitches when ahead
  function computerPitch(s, rng) {
    if (s.balls === 3) return 'strike';
    if (s.strikes === 2) return rng() < 0.6 ? 'chase' : 'strike';
    if (s.balls === 2) return rng() < 0.8 ? 'strike' : 'chase';
    return rng() < 0.7 ? 'strike' : 'chase';
  }

  function isCoachPitch(s) {
    return s.coachHalf || (s.settings.coachPitch > 0 && s.inning >= s.settings.coachPitch);
  }

  function endAtBat(s) {
    const b = currentBatter(s).player;
    b.pa = (b.pa || 0) + 1; // plate appearances (for re-entry)
    s.balls = 0;
    s.strikes = 0;
    s.battingIdx[batTeam(s)]++;
  }

  // pw = the batter's power: more home runs, harder grounders, longer drives
  // bats = 'R' or 'L': a right-handed batter pulls the ball to left field (negative angle), a lefty to right.
  // Strong hitters pull more and hit it in the air; weak hitters hit more grounders and to the opposite side.
  function makeHit(away, inZone, rng, rb, pw, bats) {
    pw = pw || POWER.C;
    const pullDir = bats === 'L' ? 1 : -1;
    // up to about 15% of the batted balls go foul (outside the 45-degree lines): a little more spread than fair
    const raw = pullDir * pw.pull + (rng() + rng() - 1) * 64;
    const angle = Math.max(-70, Math.min(70, raw));
    let hrP = away ? 0.014 : 0.007;
    if (!inZone) hrP /= 2;
    hrP *= (1 + 0.5 * (rb || 0)) * pw.hr;
    const r = rng();
    if (r < hrP) return { type: 'hr', angle: Math.max(-44, Math.min(44, angle)), d: 340 + rng() * 60 };
    const r2 = (r - hrP) / (1 - hrP);
    // U10: about 55% ground balls, then line drives, pop-ups and fly balls
    const gb = 0.55 + pw.gb;
    const ln = gb + 0.19 - pw.gb / 2;
    const pp = ln + 0.09 + Math.max(0, pw.gb / 2);
    // a grounder can curve a little (spin): degrees per 100 ft, so it may roll foul (or back fair) near the lines
    if (r2 < gb) return { type: 'ground', angle: Math.max(-58, Math.min(58, angle)), curve: (rng() - 0.5) * 12, v: rng() < 0.12 ? 36 + rng() * 16 : Math.max(55, 70 + rng() * 60 + pw.d / 3) }; // some are slow dribblers // feet per second off the bat
    if (r2 < ln) return { type: 'line', angle, d: Math.max(100, 120 + rng() * 140 + pw.d / 2) };
    if (r2 < pp) return { type: 'pop', angle: Math.max(-85, Math.min(85, angle * 1.4)), d: 45 + rng() * 90 }; // high pop-up in or near the infield (often foul, near the lines or behind home)
    return { type: 'fly', angle, d: Math.min(322, Math.max(130, 150 + rng() * 175 + pw.d)) };
  }

  function walk(s) {
    const b = currentBatter(s).idx;
    const moves = [];
    if (s.bases[1] !== null) {
      if (s.bases[2] !== null) {
        if (s.bases[3] !== null) {
          moves.push({ runner: s.bases[3], from: 3, to: 4 });
          addRuns(s, 1);
        }
        moves.push({ runner: s.bases[2], from: 2, to: 3 });
        s.bases[3] = s.bases[2];
      }
      moves.push({ runner: s.bases[1], from: 1, to: 2 });
      s.bases[2] = s.bases[1];
    }
    moves.push({ runner: b, from: 0, to: 1 });
    s.bases[1] = b;
    return moves;
  }

  // ---- Ball in play
  // A play holds: type, landing, fielder, time (seconds until the fielder can throw),
  // plan (where runners get to safely), coverage (who covers which base),
  // decision (infield throw), send (a runner who may try for one more base) + relay (throw choices).
  // opts (mode "one fielder"): absent = a position that does not go for the ball (you chose another job),
  // protect = a position that never forgets its base (you decide that yourself)
  function ballInPlay(s, hit, rng, opts) {
    const o = opts || {};
    const layout = fielderLayout(s.settings.players).map((f) => (o.absent && f.pos === o.absent ? { ...f, x: 0, y: -900 } : f));
    MODE = o;
    const landing = toXY(hit.d, hit.angle);
    const play = { hit, landing, batter: currentBatter(s).idx, layout };

    if (hit.type === 'hr') {
      play.type = 'hr';
      play.fielder = nearest(layout, landing, null);
      play.time = 1.5;
      play.coverage = null; // everyone watches it fly
      return play;
    }

    if (hit.type === 'bunt') {
      play.fielder = nearest(layout, landing, ['P', '1B', '3B']);
      play.type = 'grounder';
      play.fieldAt = { x: landing.x, y: landing.y };
      play.time = hit.d / 40 + 0.9; // the fielder has to charge in
      // a well placed bunt by a fast runner is hard to throw out at first
      const BUNT_SAFE = { A: 0.55, B: 0.45, C: 0.35, D: 0.25, E: 0.15 };
      play.buntOut = 1 - BUNT_SAFE[gradeOf(playerOf(s, play.batter))] - (Math.abs(hit.angle) > 28 ? 0.08 : 0);
      play.decision = infieldDecision(s);
      play.decision.best = s.outs === 2 || play.decision.forced.length === 1 ? 1 : play.decision.best === 4 ? 4 : 1;
      runOnContact(s, play); // on a bunt every runner goes right away (squeeze)
      play.coverage = coverage(s, play, null);
      return play;
    }

    if (hit.type === 'ground') {
      // the ball rolls out; the first infielder who can get to its path fields it
      const path = ballPath(hit);
      const inf = intercept(layout, path, 0, (f) => INFIELD.includes(f.pos), 165, fielderSpeed(s), fielderReact(s));
      // Fair or foul? A grounder is judged where it passes first/third base (90 ft). Before the base it
      // counts where it is touched or where it stops; after the base it stays fair even if it rolls foul.
      {
        const c = hit.curve || 0;
        const angAt = (d) => hit.angle + (c * d) / 100;
        const stop = (hit.v * hit.v) / (2 * 14);
        const dTouch = inf ? Math.hypot(inf.p.x, inf.p.y) : null;
        let judgeD;
        let why;
        if (dTouch !== null && dTouch < 90) {
          judgeD = dTouch;
          why = 'touched';
        } else if (stop >= 90) {
          judgeD = 90;
          why = 'atBase';
        } else {
          judgeD = stop;
          why = 'stopped';
        }
        const side = hit.angle < 0 ? 3 : 1;
        if (Math.abs(angAt(judgeD)) > 45) {
          play.type = 'foul';
          play.foulKind = 'g_' + why;
          play.foulBase = side;
          play.path = path;
          // the ball rolls a little further into foul territory, then someone picks it up
          const endD = why === 'touched' ? judgeD : Math.min(stop, judgeD + 25);
          play.foulAt = insideWall(toXY(endD, angAt(endD)), 4);
          play.tFoul = Math.max(0.3, (hit.v - Math.sqrt(Math.max(0, hit.v * hit.v - 2 * 14 * endD))) / 14);
          play.fielder = inf && why === 'touched' ? inf.i : nearest(layout, play.foulAt, null);
          return play;
        }
        if (Math.abs(hit.angle) > 45 && judgeD > 10) play.fairKind = 'cameBack';
        else if (why === 'atBase' && (dTouch === null || dTouch >= 90) && Math.abs(angAt(Math.min(stop, 160))) > 45) play.fairKind = 'pastBase';
        play.fairBase = side;
      }
      play.path = path;
      const fumble = inf && rng() < errP(s, inf.i, layout) * 0.6; // a grounder that gets through an infielder
      if (inf && !fumble) {
        play.type = 'grounder';
        play.fielder = inf.i;
        play.fieldAt = inf.p;
        play.tBall = inf.t;
        play.time = inf.t + PICKUP;
        play.decision = infieldDecision(s);
        if (s.outs === 2) runOnContact(s, play); // with 2 outs everybody runs on contact
        play.coverage = coverage(s, play, null);
        // unassisted: 1B at first, 2B/SS at second, 3B at third take the base themselves
        // when they get there before the teammate covering it
        play.self = {};
        const own = { '1B': 1, '2B': 2, SS: 2, '3B': 3 }[layout[inf.i].pos];
        if (own && play.decision.forced.includes(own)) {
          const mine = play.time + dist(inf.p, BASE_XY[own]) / fielderSpeed(s);
          const ci = play.coverage.bases[own];
          const theirs = ci >= 0 ? fielderReact(s) + dist(layout[ci], BASE_XY[own]) / fielderSpeed(s) : Infinity;
          // he can run there himself (offered next to the throw when it is close or he is quicker)
          if (dist(inf.p, BASE_XY[own]) < 45 || mine < theirs) {
            play.self[own] = true;
            const throwArr = Math.max(theirs, play.time + throwTime(inf.p, own, armOf(s)));
            play.selfTime = { mine, throwArr };
            play.selfFaster = mine <= throwArr;
            const d = play.decision;
            d.options.splice(d.options.indexOf(own) + 1, 0, 's' + own);
            if (d.best === own && play.selfFaster) d.best = 's' + own;
          }
        }
        play.unassisted = !!play.self[1];
        // a forced runner who has to run right past the fielder: he can tag him himself
        play.tagSpot = {};
        for (let b = 1; b <= 3; b++) {
          const r = s.bases[b];
          if (r === null || !play.decision.forced.includes(b + 1)) continue;
          const A = BASE_XY[b];
          const Bq = BASE_XY[b + 1];
          const L2 = (Bq.x - A.x) ** 2 + (Bq.y - A.y) ** 2;
          const u = Math.max(0, Math.min(1, ((inf.p.x - A.x) * (Bq.x - A.x) + (inf.p.y - A.y) * (Bq.y - A.y)) / L2));
          const C = { x: A.x + (Bq.x - A.x) * u, y: A.y + (Bq.y - A.y) * u };
          const ran = runnerProgress(play, b, 90, runnerV(s, r));
          if (dist(inf.p, C) <= 12 && u * 90 >= 12 && u * 90 <= 84 && ran <= u * 90 + 3) {
            play.tagSpot[b] = { x: C.x, y: C.y, d: u * 90 };
            const d = play.decision;
            d.options.splice(d.options.indexOf(b + 1) + 1, 0, 't' + b);
            if (d.best === b + 1 || d.best === 's' + (b + 1)) d.best = 't' + b;
          }
        }
        maybeForget(s, play, rng, play.decision.forced.filter((b) => b <= 3)); // only a base a throw should go to
        grounderForgot(play);
        return play;
      }
      // through the infield (or through his legs: an error): an outfielder runs it down
      if (fumble) {
        play.error = 'fumble';
        play.touch = { i: inf.i, p: inf.p, t: inf.t };
      }
      const of = intercept(layout, path, fumble ? inf.t + 0.3 : 0, (f) => !INFIELD.includes(f.pos) && f.pos !== 'C', WALL, fielderSpeed(s), fielderReact(s)) ||
        intercept(layout, path, fumble ? inf.t + 0.3 : 0, (f) => mayChase(f, hit) && (!fumble || f !== layout[inf.i]), WALL, fielderSpeed(s), fielderReact(s));
      return setupHit(s, play, of, path, rng);
    }

    // Line drive or fly ball: can anyone get there before it lands?
    const tLand = hit.type === 'line' ? 0.25 + hit.d / 120 : hit.type === 'pop' ? 2.4 + hit.d / 200 : 1.2 + hit.d / 110;
    play.tLand = tLand;
    if (isFoulPoint(landing)) {
      // A foul ball in the air: caught (in foul territory, not in the stands) it is an out, like any fly ball
      play.foulBase = hit.angle < 0 ? 3 : 1;
      play.fielder = nearest(layout, landing, null);
      if (!inFoulGround(landing)) {
        play.type = 'foul';
        play.foulKind = 'a_stands';
        return play;
      }
      let fc = null;
      layout.forEach((f, i) => {
        const need = fielderReact(s) + dist(f, landing) / fielderSpeed(s);
        if (need <= tLand && (!fc || need < fc.need)) fc = { i, need };
      });
      if (fc) play.fielder = fc.i;
      const pCatch = fc ? (fc.need <= tLand - 0.4 ? 0.9 : 0.65) + DEF_CATCH[defGrade(s, fc.i, layout)] : 0;
      if (!fc || rng() >= pCatch) {
        play.type = 'foul';
        play.foulKind = fc ? 'a_missed' : 'a_noReach';
        return play;
      }
      if (rng() < errP(s, fc.i, layout) * 0.5) {
        play.type = 'foul';
        play.foulKind = 'a_dropped';
        play.foulError = true;
        return play;
      }
      // caught: the batter is out, the runners must tag up (they may run after the catch)
      play.type = 'caught';
      play.foul = true;
      play.fieldAt = landing;
      play.time = tLand;
      play.tBall = tLand;
      play.dropped = false;
      play.leadOff = s.outs === 2 ? 45 : 6;
      play.doubledOff = null;
      const tags = [];
      if (s.outs < 2 && hit.type === 'fly' && !INFIELD.includes(layout[fc.i].pos) && layout[fc.i].pos !== 'C') {
        for (let b = 3; b >= 1; b--) {
          if (s.bases[b] === null) continue;
          const to = b + 1;
          if (to < 4 && s.bases[to] !== null) continue;
          const arr = 0.2 + 90 / runnerV(s, s.bases[b]);
          const margin = arr - (PICKUP + throwTime(landing, to, armOf(s)));
          if (margin > 1.0) continue;
          tags.push({ kind: 'tag', runner: s.bases[b], from: b, at: b, to, pOut: clampP(logistic(2.2 * margin)) });
        }
      }
      play.tags = tags.length ? tags : null;
      play.target = tags.length ? tags[0].to : 2;
      play.coverage = coverage(s, play, play.target);
      if (tags.length) {
        const hasCut = play.coverage.cut >= 0;
        const opts = tags.map((g) => g.to).sort((x, y) => x - y);
        play.relay = { options: hasCut ? opts.concat('cut') : opts, best: tags[0].pOut >= 0.4 || !hasCut ? tags[0].to : 'cut' };
      }
      return play;
    }
    // Infield fly rule: runners on first and second (or bases loaded), fewer than 2 outs,
    // a pop-up an infielder can catch easily: the batter is out, caught or not.
    play.infieldFly = hit.type === 'pop' && hit.d <= 135 && s.outs < 2 && s.bases[1] !== null && s.bases[2] !== null;
    let catcher = null;
    layout.forEach((f, i) => {
      if (f.pos === 'C') return;
      const need = fielderReact(s) + dist(f, landing) / fielderSpeed(s);
      if (need <= tLand && (!catcher || need < catcher.need)) catcher = { i, need };
    });
    // an infielder can also snag a line drive hit right at him
    if (!catcher && hit.type === 'line') {
      layout.forEach((f, i) => {
        if (!INFIELD.includes(f.pos)) return;
        const depth = Math.hypot(f.x, f.y);
        if (depth >= hit.d) return;
        const onLine = toXY(depth, hit.angle);
        if (dist(f, onLine) < 9 && !catcher) catcher = { i, need: 0, snag: onLine };
      });
    }
    const catchP = catcher ? (catcher.snag ? 0.8 : catcher.need <= tLand - 0.4 ? 0.93 + 0.05 * fieldR(s) : 0.7 + 0.12 * fieldR(s)) + DEF_CATCH[defGrade(s, catcher.i, layout)] : 0;
    if (play.infieldFly && !catcher) catcher = { i: nearest(layout, landing, INFIELD), need: 0 };
    if (catcher && (play.infieldFly || rng() < catchP)) {
      play.type = 'caught';
      play.fielder = catcher.i;
      if (catcher.snag) play.landing = catcher.snag;
      play.fieldAt = play.landing;
      play.time = catcher.snag ? 0.4 : tLand;
      play.tBall = play.time;
      play.dropped = rng() < errP(s, catcher.i, layout) * 0.5; // an error: the ball pops out of the glove
      // While the ball is in the air the runners take a few steps off their base (with 2 outs they run).
      // After a catch every runner has to go back and touch the base (tag up) before running on.
      // On a line drive there is no time to react: a runner can be doubled off.
      play.leadOff = s.outs === 2 ? 45 : hit.type === 'line' ? 10 : play.infieldFly || hit.type === 'pop' ? 6 : 22;
      play.doubledOff = null;
      if (!play.dropped && !play.infieldFly && s.outs < 2) {
        for (let b = 3; b >= 1; b--) {
          if (s.bases[b] === null) continue;
          const p = (hit.type === 'line' ? 0.16 : hit.type === 'fly' ? 0.03 : 0.01) + SPEED_ADJ[gradeOf(playerOf(s, s.bases[b]))] * 0.3 - 0.03 * batR(s);
          if (rng() < p) {
            play.doubledOff = b;
            break;
          }
        }
      }
      // Tag up: on a fly ball caught in the outfield with fewer than 2 outs, every runner
      // may run to the next base after the catch (lead runner first)
      const tags = [];
      if (!play.dropped && !play.infieldFly && play.doubledOff === null && s.outs < 2 && hit.type === 'fly' && !INFIELD.includes(layout[catcher.i].pos)) {
        for (let b = 3; b >= 1; b--) {
          if (s.bases[b] === null) continue;
          const to = b + 1;
          const arr = 0.2 + 90 / runnerV(s, s.bases[b]);
          const thr = PICKUP + throwTime(play.landing, to, armOf(s));
          const margin = arr - thr;
          if (margin > 1.0) continue; // hopeless: no question
          tags.push({ kind: 'tag', runner: s.bases[b], from: b, at: b, to, pOut: clampP(logistic(2.2 * margin)) });
        }
      }
      play.tags = tags.length ? tags : null;
      play.target = tags.length ? tags[0].to : 2;
      play.coverage = coverage(s, play, play.target);
      if (tags.length) {
        const hasCut = play.coverage.cut >= 0;
        const opts = tags.map((g) => g.to).sort((x, y) => x - y);
        play.relay = { options: hasCut ? opts.concat('cut') : opts, best: tags[0].pOut >= 0.4 || !hasCut ? tags[0].to : 'cut' };
      }
      return play;
    }
    // It drops in: the ball bounces and rolls on until someone picks it up.
    // A fielder who got there but could not hold on (no error, just missed) is a close call.
    if (catcher && !catcher.snag) play.missedCatch = catcher.i;
    const path = ballPath(hit, tLand);
    const got = intercept(layout, path, tLand, (f) => mayChase(f, hit), WALL, fielderSpeed(s), fielderReact(s)) ||
      intercept(layout, path, tLand, (f) => f.pos !== 'C', WALL, fielderSpeed(s), fielderReact(s));
    return setupHit(s, play, got, path, rng);
  }

  // Corner infielders and the pitcher do not chase balls into the outfield on the other side
  function mayChase(f, hit) {
    if (f.pos === 'C') return false;
    const deep = (hit.d || 0) > 150 || hit.type === 'ground';
    if (f.pos === '1B') return !deep && hit.angle > -10;
    if (f.pos === '3B') return !deep && hit.angle < 10;
    if (f.pos === 'P') return !deep;
    return true;
  }

  // Where the ball is t seconds after contact (feet), as a point on the field
  function ballPath(hit, tLand) {
    const a = hit.angle;
    if (hit.type === 'ground') {
      const v0 = hit.v;
      const decel = 14;
      const stop = (v0 * v0) / (2 * decel);
      const c = hit.curve || 0;
      return (t) => {
        const d = Math.min(WALL - 2, Math.min(v0 * t - 0.5 * decel * t * t, stop));
        return toXY(d, a + (c * d) / 100);
      };
    }
    // in the air until it lands, then it bounces and rolls on
    const roll0 = hit.type === 'line' ? 70 : hit.type === 'pop' ? 15 : 45;
    const decel = 25;
    const stop = (roll0 * roll0) / (2 * decel);
    return (t) => {
      if (t <= tLand) return toXY((hit.d * t) / tLand, a);
      const u = t - tLand;
      return toXY(Math.min(WALL - 2, hit.d + Math.min(roll0 * u - 0.5 * decel * u * u, stop)), a);
    };
  }

  // The first moment a fielder can reach the ball's path. maxFeet = ignore the ball beyond this distance.
  function intercept(layout, path, tStart, allowed, maxFeet, speed, react) {
    speed = speed || FIELDER_SPEED;
    react = react === undefined ? REACT : react;
    for (let t = tStart; t < 15; t += 0.05) {
      const p = path(t);
      if (Math.hypot(p.x, p.y) > maxFeet) return null;
      let best = null;
      layout.forEach((f, i) => {
        if (!allowed(f)) return;
        const need = react + dist(f, p) / speed;
        if (need <= t && (!best || need < best.need)) best = { i, need };
      });
      if (best) return { i: best.i, t, p };
    }
    return null;
  }

  function nearest(layout, p, onlyPos, exceptPos) {
    let best = -1;
    let bd = Infinity;
    layout.forEach((f, i) => {
      if (f.pos === 'C') return;
      if (onlyPos && !onlyPos.includes(f.pos)) return;
      if (exceptPos && exceptPos.includes(f.pos)) return;
      const d = dist(f, p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  // Where the cut-off man stands on a single: on the line from the ball to the target base.
  // Throw from the right side to third: where that line crosses the line from second base to the mound.
  // the relay man on a deep ball: on the line from the target base out to the ball, at the edge of the infield
  const RUBBER = { x: 0, y: 60.5 };
  const EDGE_R = 100; // the grass line is 95 ft from the rubber, the relay man stands just outside it
  function edgeSpot(tb, from) {
    if (dist(from, RUBBER) <= EDGE_R) return null;
    for (let k = 1; k >= 0; k -= 0.01) {
      const q = { x: tb.x + (from.x - tb.x) * k, y: tb.y + (from.y - tb.y) * k };
      if (dist(q, RUBBER) <= EDGE_R) return q;
    }
    return null;
  }
  function cutOffSpot(t, from) {
    const tb = BASE_XY[t];
    const len = dist(from, tb) || 1;
    const along = (feet) => ({ x: tb.x + ((from.x - tb.x) * feet) / len, y: tb.y + ((from.y - tb.y) * feet) / len });
    if (t === 3 && from.x > 0) {
      const k = -tb.x / (from.x - tb.x); // the point where x = 0 (second base - mound line)
      const y = tb.y + (from.y - tb.y) * k;
      if (y >= 60 && y <= BASE_XY[2].y) return { x: 0, y };
    }
    if (t === 4) return along(Math.min(len * 0.45, 80));
    return along(Math.max(50, Math.min(len * 0.45, 110)));
  }

  // Defensive responsibilities: who covers which base, who is the cut-off man, who backs up.
  // target = the base the throw will most likely go to (outfield balls only).
  // Returns { bases: {1..4: fielder}, cut, cutSpot, moves: [{ fielder, x, y }] }
  function coverage(s, play, target) {
    const L = play.layout;
    const idx = (pos) => L.findIndex((f) => f.pos === pos);
    const used = new Set([play.fielder]);
    const pickFree = (...posList) => {
      for (const p of posList) {
        const i = idx(p);
        if (i >= 0 && !used.has(i)) {
          used.add(i);
          return i;
        }
      }
      return -1;
    };
    const a = play.hit.angle;
    const leftSide = a <= 0;
    const B = BASE_XY;
    const out = { bases: {}, moves: [] };
    const go = (i, p) => {
      if (i >= 0) {
        const q = insideWall(p);
        out.moves.push({ fielder: i, x: q.x, y: q.y });
      }
    };
    // a spot behind a base, seen from the ball (for back-ups)
    const behind = (base, from, feet) => {
      const p = B[base];
      const dx = p.x - from.x;
      const dy = p.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: p.x + (dx / len) * feet, y: p.y + (dy / len) * feet };
    };
    const ballAt = play.fieldAt || play.landing;
    const outfieldBall = !INFIELD.includes(L[play.fielder].pos);
    out.bases[4] = idx('C');
    used.add(out.bases[4]);

    if (!outfieldBall) {
      // Infield ball: 1B covers first (pitcher if 1B fields it), middle infielder away from the ball covers second
      if (play.hit.type === 'bunt') {
        // on a bunt the second baseman covers first if the first baseman charges, the shortstop covers second
        out.bases[1] = pickFree('1B', '2B');
        out.bases[2] = pickFree('SS', '2B');
        out.bases[3] = pickFree('3B', 'P');
      } else {
        // a pop-up or shallow fly (#28-#30): the infielders go after it, the pitcher covers the base they leave
        const air = play.hit.type === 'pop' || play.hit.type === 'fly' || play.hit.type === 'line';
        // ball to the pitcher or catcher: the shortstop covers second, the second baseman backs him up
        const mid = ['P', 'C'].includes(L[play.fielder].pos);
        out.bases[1] = pickFree('1B', 'P');
        out.bases[2] = mid ? pickFree('SS', '2B') : leftSide ? pickFree('2B', 'SS') : pickFree('SS', '2B');
        out.bases[3] = air ? pickFree('3B', 'P', 'SS') : pickFree('3B', 'SS', 'P');
      }
      // "Ball, Base, Back-up": who has no ball and no base backs up a base, beyond it in line with the throw
      const fPos = L[play.fielder].pos;
      const rightBall = ['1B', '2B'].includes(fPos) || (fPos === 'P' && !leftSide);
      const sb = idx('2B');
      if (sb >= 0 && !used.has(sb)) {
        used.add(sb);
        go(sb, rightBall ? behind(1, ballAt, 20) : behind(2, ballAt, 28)); // ball to 1B or P: behind first (3-1 / 1-3); else behind second
      }
      const pi = idx('P');
      if (pi >= 0 && !used.has(pi) && play.hit.type !== 'bunt') {
        used.add(pi);
        go(pi, behind(leftSide ? 3 : 1, ballAt, 22)); // the pitcher breaks to the side of the ball and backs up that base
      }
      // outfielders back up the bases: RF behind first, CF behind second, LF behind third
      const of = L.map((f, i) => i).filter((i) => !INFIELD.includes(L[i].pos) && L[i].pos !== 'C');
      const rf = of.find((i) => L[i].pos === 'RF');
      const lf = of.find((i) => L[i].pos === 'LF');
      const cf = of.find((i) => ['CF', 'LC', 'RC'].includes(L[i].pos) && (L[i].pos !== 'RC' || !leftSide));
      // the outfielder behind the infielder who plays the ball first goes for the ball too (in behind him);
      // the others back up a base
      const far = Math.hypot(ballAt.x, ballAt.y) || 1;
      const behindFielder = { x: ballAt.x * (1 + 35 / far), y: ballAt.y * (1 + 35 / far) };
      const charge = play.hit.type === 'bunt' ? null : ['3B', 'SS'].includes(fPos) ? 'LF' : ['1B', '2B'].includes(fPos) ? 'RF' : null;
      if (rf !== undefined) go(rf, charge === 'RF' ? behindFielder : behind(1, ballAt, 45));
      if (s.bases[1] === null && s.bases[2] === null && s.bases[3] === null && play.hit.type !== 'bunt') go(idx('C'), behind(1, { x: -60, y: 60 }, 30));
      if (cf !== undefined) go(cf, behind(2, ballAt, 40)); // behind second, in line with the throw
      if (lf !== undefined) go(lf, charge === 'LF' ? behindFielder : behind(3, ballAt, 45));
    } else {
      // Outfield ball, following the "30 fundamental situations" sheet
      const t = target || 2;
      const P = idx('P');
      const C = idx('C');
      const deep = play.type === 'hit' && play.bases >= 2;
      const OF = L.map((f, i) => i).filter((i) => !INFIELD.includes(L[i].pos) && L[i].pos !== 'C');
      const zone = a < -15 ? 'L' : a > 15 ? 'R' : 'C';
      if (deep) {
        // Extra-base hit (sheet #13-#20):
        // left side (#13, #14, #17, #18): SS is the relay man, 2B covers second;
        // right field line (#16, #20) and right-center with nobody on (#15): 2B is the relay man, SS covers second;
        // right-center with a runner on (#19): SS is the relay man in line with third/home, 2B stays at second.
        const right = a > 0;
        const line = Math.abs(a) > 30;
        const anyOn = s.bases[1] !== null || s.bases[2] !== null || s.bases[3] !== null;
        const ssRelay = !right || (!line && anyOn);
        out.cut = ssRelay ? pickFree('SS', '2B') : pickFree('2B', 'SS');
        out.bases[2] = ssRelay ? pickFree('2B', 'SS') : pickFree('SS', '2B');
        out.bases[3] = pickFree('3B');
        const tb = B[t];
        out.cutSpot = { x: tb.x + (play.landing.x - tb.x) * 0.6, y: tb.y + (play.landing.y - tb.y) * 0.6 };
        const edge = edgeSpot(tb, play.landing);
        if (edge && dist(edge, tb) > dist(out.cutSpot, tb)) out.cutSpot = edge; // never inside the infield dirt
        go(out.cut, out.cutSpot);
        const fb = pickFree('1B');
        const cs = out.cutSpot;
        if (t === 4 && !right) go(fb, { x: B[3].x * 0.45, y: B[3].y * 0.45 + 8 }); // #17, #18: cut-off between third and home
        else if (t === 4 && !line) go(fb, cutOffSpot(4, cs)); // #19: third cut-off man for the play at the plate
        else if (!line || !right) go(fb, { x: 12, y: B[2].y - 25 }); // #13, #14, #15: trails the runner to second, inside the diamond
        else {
          // #16, #20: trailer 20-30 ft behind the relay man, on the line to the target base
          const len = dist(cs, tb) || 1;
          go(fb, { x: cs.x + ((tb.x - cs.x) * 25) / len, y: cs.y + ((tb.y - cs.y) * 25) / len });
        }
      } else {
        // Single (or tag-up throw): cut-off man depends on where the throw goes
        // Deep ball: kids can't throw that far, so a middle infielder goes out to the edge of the
        // outfield as the relay man (SS on the left and in the middle, 2B on the right).
        const tb = B[t];
        const from = ballAt;
        const relaySpot = dist(from, RUBBER) > 125 ? edgeSpot(tb, from) : null;
        const relay = relaySpot ? (zone === 'R' ? pickFree('2B', 'SS') : pickFree('SS', '2B')) : -1;
        let homeCut = -1;
        if (relay >= 0) {
          out.cut = relay;
          // a throw home still gets the sheet's cut-off man in front of the plate (#7-#12, #25-#27)
          // with the relay man out, 1B is the cut-off man in front of the plate (like #17-#19), 3B stays at third
          if (t === 4) homeCut = pickFree('1B');
        } else if (t === 2) out.cut = zone === 'R' ? pickFree('2B', 'SS') : pickFree('SS', '2B'); // ball to CF: the shortstop goes out
        else if (t === 3) out.cut = pickFree('SS', '2B');
        else out.cut = zone === 'L' ? pickFree('3B', 'SS') : pickFree('1B', 'SS');
        out.bases[3] = pickFree('3B', 'SS');
        const fbCut = out.cut === idx('1B') || homeCut === idx('1B');
        if (fbCut && t === 4 && play.type === 'hit' && s.bases[1] !== null) {
          // #11, #12: runners on first and second, throw home through the first baseman:
          // 2B covers second, SS lines up as the second cut-off man for a throw to third
          out.bases[2] = pickFree('2B', 'SS');
          const ss = pickFree('SS');
          if (ss >= 0) go(ss, cutOffSpot(3, play.landing));
          out.bases[1] = -1; // nobody at first: the batter-runner stays there anyway
          out.skip1 = true;
        } else if (relay >= 0) {
          // with a middle infielder out as relay man, the other one covers second, 1B stays at first
          out.bases[2] = pickFree('2B', 'SS');
          out.bases[1] = pickFree('1B');
          if (out.bases[1] < 0) {
            out.bases[1] = -1;
            out.skip1 = true;
          }
        } else {
          // when the first baseman is the cut-off man, the second baseman covers first (#8, #9, #26, #27)
          out.bases[1] = fbCut ? pickFree('2B', 'P') : pickFree('1B', '2B');
          out.bases[2] = pickFree('2B', 'SS');
        }
        out.cutSpot = relaySpot || cutOffSpot(t, play.landing);
        go(out.cut, out.cutSpot);
        if (homeCut >= 0) go(homeCut, zone === 'L' ? { x: B[3].x * 0.45, y: B[3].y * 0.45 + 8 } : cutOffSpot(4, from));
      }
      // Pitcher: backs up the base the throw goes to (behind third or home), or between mound and second
      if (P >= 0 && !used.has(P)) {
        used.add(P);
        go(P, t >= 3 ? behind(t, play.landing, 30) : { x: 0, y: 92 });
      }
      // Catcher: with nobody in scoring position he follows the runner to back up first
      const scoring = s.bases[2] !== null || s.bases[3] !== null;
      if (C >= 0 && t === 2 && !scoring) go(C, behind(1, { x: -60, y: 60 }, 30));
      else if (C >= 0) go(C, { x: 0, y: -4 }); // protect home plate
      // Outfielders: the nearest backs up the fielder, the far corner backs up a base
      const others = OF.filter((i) => i !== play.fielder);
      others.sort((i, j) => dist(L[i], play.landing) - dist(L[j], play.landing));
      const len = Math.hypot(play.landing.x, play.landing.y) || 1;
      const backSpot = (side) => ({
        x: play.landing.x * (1 + 30 / len) + side * 22,
        y: play.landing.y * (1 + 30 / len),
      });
      if (others.length) {
        used.add(others[0]);
        go(others[0], backSpot(L[others[0]].x < play.landing.x ? -1 : 1));
      }
      if (others.length > 1) {
        const far = others[others.length - 1];
        used.add(far);
        if (zone === 'C') go(far, backSpot(L[far].x < play.landing.x ? -1 : 1)); // both corners back up CF
        else if (L[far].x < 0) go(far, t >= 3 ? behind(3, play.landing, 45) : { x: -55, y: 175 }); // LF: behind third or the SS spot
        else go(far, { x: 30, y: 175 }); // RF: towards the infield behind second
        for (const mid of others.slice(1, -1)) {
          used.add(mid);
          go(mid, backSpot(L[mid].x < play.landing.x ? -1 : 1));
        }
      }
    }
    // Safety net: every base a throw can go to must have someone covering it
    const deepHit = outfieldBall && play.type === 'hit' && play.bases >= 2;
    for (const b of deepHit || out.skip1 ? [2, 3] : [1, 2, 3]) {
      if (out.bases[b] !== undefined && out.bases[b] >= 0) continue;
      const near = (i) => dist(L[i], B[b]);
      let pool = L.map((f, i) => i).filter((i) => !used.has(i) && L[i].pos !== 'C');
      if (!pool.length) {
        // take the nearest fielder who only had a back-up job
        const jobs = new Set([out.cut, ...Object.values(out.bases), play.fielder]);
        pool = L.map((f, i) => i).filter((i) => !jobs.has(i) && L[i].pos !== 'C');
      }
      if (!pool.length) continue;
      pool.sort((i, j) => near(i) - near(j));
      const i = pool[0];
      out.moves = out.moves.filter((m) => m.fielder !== i);
      used.add(i);
      out.bases[b] = i;
    }
    for (const b of [1, 2, 3]) {
      const i = out.bases[b];
      if (i >= 0) {
        const inward = b === 2 ? { x: 0, y: -3 } : b === 1 ? { x: -3, y: 2 } : { x: 3, y: 2 };
        go(i, { x: B[b].x + inward.x, y: B[b].y + inward.y });
      }
    }
    // the infielder who just let the ball through gets up first, then goes to his job
    if (play.touch && play.touch.i !== play.fielder) for (const m of out.moves) if (m.fielder === play.touch.i) m.after = play.touch.t + 0.3;
    return out;
  }

  function forcedBases(s) {
    const forced = [1];
    if (s.bases[1] !== null) {
      forced.push(2);
      if (s.bases[2] !== null) {
        forced.push(3);
        if (s.bases[3] !== null) forced.push(4);
      }
    }
    return forced;
  }

  // Runners who are not forced still run on contact (bunt, 2 outs): a throw to their base is a tag play
  function runOnContact(s, play) {
    const d = play.decision;
    d.tag = [];
    for (let b = 1; b <= 3; b++) {
      if (s.bases[b] !== null && !d.forced.includes(b + 1)) {
        d.forced.push(b + 1);
        d.tag.push(b + 1);
      }
    }
    d.forced.sort((a, b) => a - b);
  }

  function infieldDecision(s) {
    const forced = forcedBases(s);
    let best;
    if (s.outs === 2) best = 1;
    else if (forced.includes(4)) best = 4;
    else if (forced.includes(2)) best = 2;
    else best = 1;
    return { kind: 'infield', options: [1, 2, 3, 4], best, forced };
  }

  // A hit: where the fielder gets the ball decides how far everyone can run.
  // Each runner takes every base he beats the throw to comfortably; the lead runner may try one more.
  function setupHit(s, play, got, path, rng) {
    play.type = 'hit';
    if (!got) got = { i: nearest(play.layout, path(6), null), t: 6, p: path(6) };
    play.fielder = got.i;
    play.drop = play.landing; // where the ball first came down (for the animation)
    const outfieldPick = !INFIELD.includes(play.layout[got.i].pos);
    // an outfielder can misplay the ball: it gets past him and he has to chase it (an error)
    if (outfieldPick && !play.error && rng && rng() < errP(s, got.i, play.layout) * 0.6) {
      play.error = 'misplay';
      play.touch = { i: got.i, p: got.p, t: got.t };
      const d = Math.hypot(got.p.x, got.p.y) || 1;
      got = { i: got.i, p: insideWall({ x: (got.p.x * (d + 28)) / d, y: (got.p.y * (d + 28)) / d }, 6), t: got.t + 1.3 };
    }
    play.fieldAt = got.p;
    play.landing = got.p; // where the throw comes from
    play.tBall = got.t;
    // a bouncing ball in the outfield takes longer to pick up and set for the throw
    play.time = got.t + (outfieldPick ? PICKUP + 0.4 : PICKUP);
    // runners on base wait on a fly ball to see if it is caught
    // Runners on base must not get caught off base: with fewer than 2 outs they go only part way
    // until they see the ball drop; on a close call they wait almost until it lands. With 2 outs they run.
    const air = play.hit.type === 'fly' || play.hit.type === 'pop' || play.hit.type === 'line';
    if (!air || s.outs === 2) play.runDelay = 0;
    else if (play.missedCatch !== undefined) play.runDelay = (play.tLand || 0) * 0.85;
    else play.runDelay = play.hit.type === 'line' ? Math.min(play.tLand || 0, 3) * 0.3 : Math.min(play.tLand || 0, 3) * 0.5;
    // a grounder an infielder lets through: a runner who is not forced holds until the ball is past him
    play.runDelays = {};
    if (play.error === 'fumble' && play.touch && s.outs < 2) {
      for (let b = 1; b <= 3; b++) {
        let forced = true;
        for (let k = 1; k < b; k++) if (s.bases[k] === null) forced = false;
        if (s.bases[b] !== null && !forced) play.runDelays[b] = play.touch.t + 0.3;
      }
    }
    const throwArr = (b) => play.time + throwTime(play.fieldAt, b, armOf(s));
    const arrive = (m, b) => {
      const v = runnerV(s, m.runner);
      const delay = m.from === 0 ? BAT_DELAY : play.runDelays[m.from] !== undefined ? play.runDelays[m.from] : play.runDelay;
      return delay + ((b - m.from) * 90) / v + 0.15 * Math.max(0, b - m.from - 1); // turning a base costs time
    };

    const plan = [];
    for (let base = 3; base >= 1; base--) if (s.bases[base] !== null) plan.push({ runner: s.bases[base], from: base, to: base });
    plan.push({ runner: play.batter, from: 0, to: 1 });
    // lead runner first: go as far as is comfortably safe, never past the runner ahead
    let aheadTo = 5;
    for (const m of plan) {
      let best = m.from === 0 ? 1 : m.from;
      for (let b = m.from + 1; b <= 4; b++) if (arrive(m, b) < throwArr(b) - COMFORT) best = b;
      const cap = aheadTo >= 4 ? 4 : aheadTo - 1;
      m.to = Math.max(m.from === 0 ? 1 : m.from, Math.min(best, cap));
      aheadTo = m.to;
    }
    // forced runners must make room
    for (let k = plan.length - 2; k >= 0; k--) {
      const behind = plan[k + 1];
      if (plan[k].to <= behind.to && behind.to < 4) plan[k].to = Math.min(4, behind.to + 1);
    }
    const bat = plan[plan.length - 1];
    if (bat.to > 3) bat.to = 3; // keep it to a triple
    // the least each runner must take: the batter goes to first, a forced runner one base
    let forced = true;
    for (let k = plan.length - 1; k >= 0; k--) {
      const m = plan[k];
      if (m.from === 0) m.min = 1;
      else {
        forced = forced && plan.some((x) => x.from === m.from - 1 || (m.from === 1 && x.from === 0));
        m.min = forced ? m.from + 1 : m.from;
      }
      m.auto = m.to; // how far he would run by himself
    }
    // runners who could stop earlier (the batting side may hold them)
    play.holdOpts = plan.filter((m) => m.to > m.min && m.to <= 4).map((m) => ({ runner: m.runner, from: m.from, min: m.min, to: m.to }));
    play.arriveFn = arrive;
    play.throwArrFn = throwArr;
    play.plan = plan;
    finishHit(s, play, rng);
    return play;
  }

  // The batting side holds runners: holds = { runner (lineup index): base }. The runners behind can't pass them.
  function applyHolds(s, play, holds, rng) {
    if (!holds || play.type !== 'hit') return;
    let aheadTo = 5;
    for (const m of play.plan) {
      let to = holds[m.runner] !== undefined ? Math.max(m.min, Math.min(m.to, holds[m.runner])) : m.to;
      const cap = aheadTo >= 4 ? 4 : aheadTo - 1;
      to = Math.max(m.min, Math.min(to, cap));
      m.to = to;
      aheadTo = to;
    }
    play.send = null;
    finishHit(s, play, rng);
  }

  // after the runners' plan is set: who may try for one more base, where the throw goes
  function finishHit(s, play, rng) {
    const plan = play.plan;
    const bat = plan[plan.length - 1];
    const arrive = play.arriveFn;
    const throwArr = play.throwArrFn;
    play.bases = bat.to;
    const outfieldBall = !INFIELD.includes(play.layout[play.fielder].pos);

    // the lead runner who can still try for one more base
    const onBase = plan.filter((m) => m.to < 4);
    for (const cand of onBase) {
      const target = cand.to + 1;
      if (cand === bat && target > 3) continue;
      const blocked = plan.some((m) => m !== cand && m.to === target && target < 4);
      if (blocked) continue;
      const margin = arrive(cand, target) - throwArr(target);
      if (margin > 1.0) continue; // hopeless: nobody would try, so no question
      play.send = { kind: 'extra', runner: cand.runner, from: cand.from, at: cand.to, to: target, pOut: clampP(logistic(2.2 * margin)) };
      break;
    }
    // the throw normally goes one base ahead of the lead runner
    const lead = Math.max(...onBase.map((m) => m.to));
    play.target = play.send ? play.send.to : Math.min(4, Math.max(2, lead + 1));
    play.coverage = coverage(s, play, play.target);
    const hasCut = outfieldBall && play.coverage.cut >= 0;
    let best;
    if (play.send) best = play.send.pOut >= 0.4 || !hasCut ? play.send.to : 'cut';
    else best = hasCut ? 'cut' : play.target;
    play.relay = { options: hasCut ? [2, 3, 4, 'cut'] : [2, 3, 4], best };
    if (!play.forgetRolled) {
      play.forgetRolled = true;
      maybeForget(s, play, rng, [2, 3]);
    } else applyForgot(play);
    if (play.forgot && play.relay.best === play.forgot) play.relay.best = hasCut ? 'cut' : play.forgot === 2 ? 3 : 2;
  }

  // How far a runner has run (feet along the bases) when the fielder gets the ball
  function runnerProgress(play, runnerFrom, maxFeet, speed) {
    const delay = runnerFrom === 0 ? BAT_DELAY : play.runDelays && play.runDelays[runnerFrom] !== undefined ? play.runDelays[runnerFrom] : play.runDelay || 0;
    return Math.max(0, Math.min((speed || RUN) * (play.time - delay), maxFeet));
  }
  // ---- Applying a play
  // choices: { throwTo: base (infield), send: bool, relay: base | 'cut' }
  function resolvePlay(s, play, choices, rng) {
    const ft = fieldTeam(s);
    const e0 = s.errors[ft];
    const out = charged(s, () => resolvePlayInner(s, play, choices, rng));
    fielding(s, ft, play, out, choices || {}, e0);
    return out;
  }

  // ---- Fielding stats: putouts (PO), assists (A), errors (E) for each player
  function fline(s, t, f, layout) {
    if (f === undefined || f === null || f < 0) return null;
    const pos = layout[f] && layout[f].pos;
    const L = s.teams[t].lineup;
    let i = L.findIndex((p) => p.pos === pos);
    if (i < 0 && pos === 'RC') i = L.findIndex((p) => p.pos === 'CF');
    return i < 0 || !s.fstats ? null : s.fstats[t][i];
  }
  const COVER_POS = { 1: ['1B', 'P', '2B'], 2: ['SS', '2B'], 3: ['3B', 'SS'], 4: ['C', 'P'] };
  function coverer(play, base) {
    const L = play.layout;
    const c = play.coverage && play.coverage.bases && play.coverage.bases[base];
    if (c !== undefined && c !== null && c >= 0 && c !== play.fielder) return c;
    for (const pos of COVER_POS[base] || []) {
      const i = L.findIndex((f) => f.pos === pos);
      if (i >= 0 && i !== play.fielder) return i;
    }
    return -1;
  }
  function fielding(s, t, play, out, c, e0) {
    if (!s.fstats || !out) return;
    const L = play.layout;
    const add = (f, k) => {
      const x = fline(s, t, f, L);
      if (x) x[k]++;
    };
    // errors: the first one by whoever touched the ball first, a second one (a bad throw) by the fielder
    const errs = s.errors[t] - e0;
    for (let k = 0; k < errs; k++) add(k === 0 && out.errBy !== undefined ? out.errBy : k === 0 && play.touch ? play.touch.i : play.fielder, 'e');
    const outs = (out.moves || []).filter((m) => m.out);
    if (!outs.length) return;
    const F = play.fielder;
    if (play.type === 'caught') {
      for (const m of outs) {
        if (m.from === 0) add(F, 'po'); // the catch
        else {
          // doubled off (back at his base) or thrown out tagging up (at the next base)
          const base = out.result === 'doubledOff' ? m.from : m.to;
          add(F, 'a');
          add(coverer(play, base), 'po');
        }
      }
    } else if (play.type === 'grounder') {
      for (const m of outs) {
        const base = m.from === 0 ? 1 : m.to;
        if (out.dp && base === 1 && out.outBase !== 1) {
          // the second out of a double play: the pivot man throws to first
          add(coverer(play, out.outBase), 'a');
          add(F, 'a');
          add(coverer(play, 1), 'po');
        } else if (m.tagged || (out.selfRun && base === out.throwTo)) add(F, 'po'); // unassisted (or a tag)
        else {
          add(F, 'a');
          add(coverer(play, base), 'po');
        }
      }
    } else {
      // a hit: a runner thrown out trying for one more base
      for (const m of outs) {
        add(F, 'a');
        add(coverer(play, m.to), 'po');
      }
    }
  }
  function resolvePlayInner(s, play, choices, rng) {
    choices = choices || {};
    let out;
    if (play.type === 'foul') {
      // a foul ball: a strike, but never the third one; the at-bat goes on
      if (play.foulError) addError(s);
      if (s.strikes < 2) s.strikes++;
      return { moves: [], runs: 0, result: 'foul', outsMade: 0 };
    }
    if (play.type === 'hr') out = resolveHR(s, play);
    else if (play.type === 'caught') out = resolveCaught(s, play, choices, rng);
    else if (play.type === 'grounder') out = resolveGrounder(s, play, choices.throwTo, rng, choices.dp, choices);
    else out = resolveHit(s, play, choices, rng);
    endAtBat(s);
    return out;
  }

  function resolveHR(s, play) {
    const moves = [];
    let runs = 0;
    for (let base = 3; base >= 1; base--) {
      if (s.bases[base] !== null) {
        moves.push({ runner: s.bases[base], from: base, to: 4 });
        runs++;
      }
    }
    moves.push({ runner: play.batter, from: 0, to: 4 });
    runs++;
    s.bases = [null, null, null, null];
    addRuns(s, runs);
    credit(s, play.batter, moves, runs, { ab: true, h: true, rbi: true, stat: 'hr' });
    return { moves, runs, result: 'hr', outsMade: 0 };
  }

  // c.tags = the bases (1-3) of runners who tag up, c.relay = where the throw goes
  function resolveCaught(s, play, c, rng) {
    const dropped = !!play.dropped;
    if (play.infieldFly) {
      // the batter is out no matter what; the runners stay
      s.outs++; // a dropped infield fly: the batter is out by rule; nobody moves up, so no error
      const moves = [{ runner: play.batter, from: 0, to: 0, out: true }];
      credit(s, play.batter, moves, 0, { ab: true });
      return { moves, runs: 0, result: 'infieldFly', outsMade: 1, throwTo: null, error: dropped ? 'drop' : null };
    }
    if (dropped) {
      // he drops it: the batter is safe at first, forced runners move up one base
      addError(s);
      const forced = forcedBases(s);
      const moves = [];
      const nb = [null, null, null, null];
      let runs = 0;
      // runners who are not forced take the next base too when it is easy: they were already
      // a few steps off the base and the fielder still has to pick the ball up
      const pickUp = 1.0;
      for (let b = 3; b >= 1; b--) {
        const r = s.bases[b];
        if (r === null) continue;
        let to = b;
        if (forced.includes(b + 1)) to = b + 1;
        else if (b === 3 || nb[b + 1] === null) {
          const arrive = (90 - (play.leadOff || 0)) / runnerV(s, r);
          const thr = pickUp + throwTime(play.fieldAt || play.landing, b + 1, armOf(s));
          if (arrive < thr - COMFORT) to = b + 1;
        }
        moves.push({ runner: r, from: b, to });
        if (to === 4) runs++;
        else nb[to] = r;
      }
      moves.push({ runner: play.batter, from: 0, to: 1 });
      nb[1] = play.batter;
      s.bases = nb;
      runs = capMercy(s, moves, runs);
      addRuns(s, runs);
      const fromThird = s.outs < 2 && moves.some((m) => m.from === 3 && m.to >= 4) ? 1 : 0;
      const ofDrop = fromThird && !INFIELD.includes(play.layout[play.fielder].pos) && play.layout[play.fielder].pos !== 'C';
      credit(s, play.batter, moves, runs, { ab: !ofDrop, rbi: fromThird });
      return { moves, runs, result: 'errDrop', outsMade: 0, throwTo: null, error: 'drop' };
    }
    const outsBeforeCatch = s.outs;
    s.outs++;
    const moves = [{ runner: play.batter, from: 0, to: 0, out: true }];
    let runs = 0;
    let result = 'caught';
    let outsMade = 1;
    if (play.doubledOff) {
      // a runner did not get back to the base in time: double play
      const b = play.doubledOff;
      moves.push({ runner: s.bases[b], from: b, to: b, out: true });
      s.bases[b] = null;
      s.outs++;
      credit(s, play.batter, moves, 0, { ab: true });
      return { moves, runs: 0, result: 'doubledOff', outsMade: 2, throwTo: null, outAt: b };
    }
    const chosen = validTags(s, play, c.tags || []);
    const tagging = chosen.length > 0 && s.outs < 3;
    let outAt = null;
    if (tagging) {
      const nb = s.bases.slice();
      for (const g of chosen) {
        // the throw goes to one base; via the cut-off man it is slower
        const p = c.receive === 'base' && c.relay === g.to ? 0 : c.relay === g.to ? (coverReady(s, play, g.to) ? g.pOut : 0) : c.relay === 'cut' && g.to === play.target ? g.pOut * 0.6 : 0;
        const isOut = s.outs < 3 && rng() < p;
        moves.push({ runner: g.runner, from: g.from, to: g.to, out: isOut });
        nb[g.from] = null;
        if (isOut) {
          s.outs++;
          outsMade++;
          outAt = g.to;
        } else if (g.to === 4) runs++;
        else nb[g.to] = g.runner;
      }
      s.bases = nb;
      // a run scored before a third out at another base only counts if it is a time play: keep it simple
      if (s.outs >= 3 && outAt !== null) runs = 0;
      runs = capMercy(s, moves, runs);
      addRuns(s, runs);
      result = outAt !== null ? 'tagOut' : runs > 0 ? 'sacFly' : 'tagAdvance';
    }
    // a sacrifice fly is not an at-bat
    credit(s, play.batter, moves, runs, { ab: !(runs > 0 && outsBeforeCatch < 2), rbi: true });
    return { moves, runs, result, outsMade, throwTo: tagging ? c.relay : null, outAt };
  }

  // base: 1-4 = throw there, 's1'..'s3' = the fielder runs there himself, 'hold' = keep the ball
  // goDp = false: the fielder does not try the relay to first after the lead out
  function resolveGrounder(s, play, base, rng, goDp, c) {
    let selfRun = false;
    let tagRun = 0;
    if (typeof base === 'string' && base[0] === 's') {
      selfRun = true;
      base = Number(base.slice(1));
    } else if (typeof base === 'string' && base[0] === 't') {
      // he tags the runner coming by himself
      tagRun = Number(base.slice(1));
      selfRun = true;
      base = tagRun + 1;
    }
    const forced = play.decision.forced;
    const moves = [];
    const outsBefore = s.outs;
    const bunt = play.hit.type === 'bunt';
    // who is running to that base: the batter to first, otherwise the forced runner
    const runnerTo = (b) => (b === 1 ? play.batter : s.bases[b - 1]);
    const OUT_P = bunt ? { 1: play.buntOut, 2: 0.45, 3: 0.35, 4: 0.4 } : { 1: 0.88, 2: 0.78, 3: 0.65, 4: 0.7 };
    let result;
    let outBase = null;
    let dp = false;
    let safeWhy = null;
    const out = {};

    const uncovered = !selfRun && !coverReady(s, play, base);
    if (!forced.includes(base) && !uncovered) {
      result = base === 'hold' ? 'held' : 'wrongBase';
    } else if (uncovered || (!selfRun && rng() < throwErrP(s, play.fielder, play.layout, play.fieldAt || play.landing, base))) {
      // the throw gets away: nobody is out and every runner takes one more base
      addError(s);
      const moves2 = [];
      const nb = [null, null, null, null];
      let runs2 = 0;
      for (let b = 3; b >= 1; b--) {
        const r = s.bases[b];
        if (r === null) continue;
        const to = Math.min(4, (forced.includes(b + 1) ? b + 1 : b) + 1);
        moves2.push({ runner: r, from: b, to });
        if (to === 4) runs2++;
        else nb[to] = r;
      }
      moves2.push({ runner: play.batter, from: 0, to: 2 });
      nb[2] = play.batter;
      s.bases = nb;
      runs2 = capMercy(s, moves2, runs2);
      addRuns(s, runs2);
      const forcedHome = runs2 > 0 && outsBefore < 2 && forced.includes(4) ? 1 : 0;
      credit(s, play.batter, moves2, runs2, { ab: true, rbi: forcedHome });
      if (uncovered) {
        s.errors[fieldTeam(s)]--; // nobody dropped anything: it was the wrong choice, not an error
        return { moves: moves2, runs: runs2, result: 'uncovered', outsMade: 0, outBase: null, throwTo: base, dp: false, error: null, overthrow: base, uncovered: base };
      }
      return { moves: moves2, runs: runs2, result: 'errThrow', outsMade: 0, outBase: null, throwTo: base, dp: false, error: 'throw', overthrow: base };
    } else {
      const tagPlay = play.decision.tag && play.decision.tag.includes(base); // not forced: he must be tagged
      // Who gets there first? The runner (from his base, or the batter out of the box) or the ball
      // (fielder ready + throw, or he runs it himself; plus waiting for the teammate covering the base).
      const rIdx = runnerTo(base);
      const tRunner = (base === 1 ? BAT_DELAY : play.runDelay || 0) + 90 / runnerV(s, rIdx);
      const tBall = selfRun && play.selfTime ? play.selfTime.mine : play.time + throwTime(play.fieldAt || play.landing, base, armOf(s)) + coverWait(s, play, base);
      // mode "one fielder": you take the throw: on a force play the tag is slower; without a force you must tag
      const extraTag = c && c.receive === 'tag' && !tagPlay ? -0.4 : 0;
      const margin = tRunner - tBall + (tagPlay ? -0.4 : 0) + extraTag; // a tag takes a moment longer
      // the fielder at the base: the one covering it (or the fielder himself when he runs it)
      const recv = selfRun ? play.fielder : play.coverage && play.coverage.bases[base] >= 0 ? play.coverage.bases[base] : play.fielder;
      const dg = defGrade(s, recv, play.layout);
      let pOut;
      if (c && c.receive === 'base' && tagPlay) pOut = 0; // he only stepped on the base: not enough without a force
      else if (tagRun) pOut = 1; // the runner has to go right past him
      else if (bunt && base === 1) pOut = OUT_P[1]; // a bunt: its own chance (speed and placement)
      else if (margin > 0.25) pOut = 1;
      else if (margin < -0.25) pOut = 0;
      else pOut = 0.5 + margin * 2; // bang-bang play: the umpire's call
      out.margin = margin;
      // even when the ball is there first, a young fielder can drop the throw or be pulled off the base
      const mishapP = tagRun ? 0.06 * DEF_ERR[dg] : selfRun ? 0.02 * DEF_ERR[dg] : 0.06 * DEF_ERR[dg] * (1 + Math.max(0, 0.4 - margin));
      const ballFirst = tagRun ? true : margin > 0;
      if (rng() < pOut && !(ballFirst && rng() < mishapP)) {
        outBase = base;
        result = 'out';
        const dpP = 0.35 + SPEED_ADJ[gradeOf(playerOf(s, play.batter))];
        if (!bunt && base !== 1 && outsBefore < 2 && goDp !== false && rng() < dpP) dp = true; // relay to first
      } else {
        result = 'safe';
        if (c && c.receive === 'base' && tagPlay) safeWhy = 'noTag';
        else if (bunt && base === 1) safeWhy = 'bunt';
        else if (!ballFirst) safeWhy = margin < -0.25 ? 'beatThrow' : 'close';
        else safeWhy = tagRun ? 'missedTag' : selfRun ? 'missedBag' : rng() < 0.55 ? 'dropped' : 'offBase';
        if (ballFirst && !(bunt && base === 1) && safeWhy !== 'noTag') {
          addError(s);
          out.errBy = recv;
        }
        // G1/G2: the runner simply beat a clean throw: is it a hit? (9.05)
        if (!ballFirst && !bunt) {
          if (base === 1) out.hit = true; // infield hit
          else {
            // a lead runner beat the throw: a hit only if the batter would have been safe at first too
            const tBat = BAT_DELAY + 90 / runnerV(s, play.batter);
            const tBall1 = play.time + throwTime(play.fieldAt || play.landing, 1, armOf(s)) + coverWait(s, play, 1);
            out.hit = tBat < tBall1;
          }
        }
      }
    }

    const newBases = [null, null, null, null];
    let runs = 0;
    let outsMade = 0;
    for (let b = 3; b >= 1; b--) {
      const r = s.bases[b];
      if (r === null) continue;
      if (forced.includes(b + 1)) {
        const isOut = outBase === b + 1;
        moves.push({ runner: r, from: b, to: b + 1, out: isOut });
        if (isOut) outsMade++;
        else if (b + 1 === 4) runs++;
        else newBases[b + 1] = r;
      } else {
        moves.push({ runner: r, from: b, to: b });
        newBases[b] = r;
      }
    }
    if (tagRun) {
      // tagged on the way: he stays where he was caught
      const m = moves.find((x) => x.from === tagRun && x.out);
      if (m) {
        m.to = m.from;
        m.tagged = true;
        m.tagD = play.tagSpot && play.tagSpot[tagRun] ? play.tagSpot[tagRun].d : 45;
      }
    }
    const batterOut = outBase === 1 || dp;
    moves.push({ runner: play.batter, from: 0, to: 1, out: batterOut });
    if (batterOut) outsMade++;
    else newBases[1] = play.batter;
    if (dp) result = 'dp';

    s.outs += outsMade;
    s.bases = newBases;
    if (s.outs >= 3) runs = 0; // no run scores when the third out is a force out
    runs = capMercy(s, moves, runs);
    addRuns(s, runs);
    let ab = true;
    let hitCredit = !!out.hit;
    if (bunt) {
      const advanced = moves.some((m) => m.from > 0 && m.to > m.from && !m.out);
      if (result === 'safe' && base === 1) {
        result = 'buntHit';
        hitCredit = true;
      } else if (outBase === 1 && advanced && s.outs < 3) {
        result = 'sacBunt'; // runners moved up: a sacrifice is not an at-bat
        ab = false;
      }
    }
    credit(s, play.batter, moves, runs, { ab, h: hitCredit, rbi: !dp });
    return { moves, runs, result, outsMade, outBase, throwTo: base, dp, selfRun, tagRun, safeWhy, margin: out.margin, errBy: out.errBy, hitCredit, error: out.errBy !== undefined ? 'mishap' : null };
  }

  // Young players sometimes forget to cover their base (more often on weaker teams)
  let MODE = {};
  function maybeForget(s, play, rng, bases) {
    if (!rng || !play.coverage || rng() >= 0.05 * (1.5 - 0.5 * fieldR(s))) return;
    const cands = bases.filter((b) => play.coverage.bases[b] >= 0 && play.coverage.bases[b] !== play.fielder && !(MODE.protect && play.layout[play.coverage.bases[b]].pos === MODE.protect));
    if (!cands.length) return;
    play.forgot = cands[Math.floor(rng() * cands.length)];
    applyForgot(play);
  }
  // nobody at that base: holding the ball is an option, and the best play avoids that base
  function grounderForgot(play) {
    if (!play.forgot || play.type !== 'grounder' || !play.decision || play.decision.options.includes('hold')) return;
    const d = play.decision;
    d.options = d.options.concat('hold');
    if (d.best === play.forgot && play.self && play.self[play.forgot]) d.best = 's' + play.forgot;
    else if (d.best === play.forgot || d.best === 't' + (play.forgot - 1)) {
      const alt = d.forced.filter((b) => b !== play.forgot).sort((a, b) => b - a)[0];
      d.best = alt || 'hold';
    }
  }
  // mode "one fielder": you did not go to your base (b), or you were not the cut-off man (b = 'cut')
  function leaveJob(play, b) {
    const cov = play.coverage;
    if (!cov) return;
    if (b === 'cut') {
      cov.cutMissing = true;
      if (play.relay && play.relay.options.includes('cut')) {
        play.relay.options = play.relay.options.filter((x) => x !== 'cut');
        if (play.relay.best === 'cut') play.relay.best = play.relay.options.find((x) => x === play.target) || play.relay.options[0];
      }
      return;
    }
    if (!play.forgot) {
      play.forgot = b;
      applyForgot(play);
      grounderForgot(play);
    } else cov.bases[b] = -1;
  }
  function applyForgot(play) {
    if (!play.forgot || !play.coverage) return;
    const cov = play.coverage;
    const i = cov.bases[play.forgot];
    if (i >= 0) cov.moves = cov.moves.filter((m) => m.fielder !== i); // he just stands there
    cov.bases[play.forgot] = -1;
  }

  // Is somebody at that base when the throw gets there? The covering fielder starts after his
  // reaction (or after getting up, if he just missed the ball) and runs at fielder speed.
  // How long the throw has to wait for the teammate covering the base (seconds; Infinity = nobody)
  function coverWait(s, play, base) {
    const cov = play.coverage;
    if (!cov || base === 'cut' || typeof base !== 'number') return 0;
    const i = cov.bases[base];
    if (i === undefined || i < 0) return Infinity;
    if (i === play.fielder) return 0; // he takes it himself
    const f = play.layout[i];
    const start = play.touch && play.touch.i === i ? play.touch.t + 0.3 : fielderReact(s);
    const from = play.touch && play.touch.i === i ? play.touch.p : f;
    const there = start + dist(from, BASE_XY[base]) / fielderSpeed(s);
    const ball = play.time + throwTime(play.fieldAt || play.landing, base, armOf(s));
    return Math.max(0, there - ball);
  }
  function coverReady(s, play, base) {
    return coverWait(s, play, base) <= 3; // a little late is fine: the thrower waits for him
  }
  // Nobody there: the ball rolls on and every runner takes one more base
  function everyoneUp(s, plan, newBases) {
    let runs = 0;
    for (let b = 3; b >= 1; b--) {
      const r = newBases[b];
      if (r === null || (b < 3 && newBases[b + 1] !== null)) continue;
      const m = plan.find((x) => x.runner === r && !x.out);
      newBases[b] = null;
      if (m) m.to = b + 1;
      if (b + 1 === 4) runs++;
      else newBases[b + 1] = r;
    }
    return runs;
  }

  // Runners who tag up: a runner can only go if the base ahead is free or its runner goes too
  function validTags(s, play, bases) {
    if (!play.tags) return [];
    const going = new Set();
    const out = [];
    for (const g of play.tags) {
      if (!bases.includes(g.from)) continue;
      if (g.to < 4 && s.bases[g.to] !== null && !going.has(g.to)) continue;
      going.add(g.from);
      out.push(g);
    }
    return out;
  }

  function resolveHit(s, play, c, rng) {
    const newBases = [null, null, null, null];
    let runs = 0;
    let outsMade = 0;
    const moves = [];
    let result = play.bases === 1 ? 'single' : play.bases === 2 ? 'double' : 'triple';
    const attempt = play.send && c.send ? play.send : null;
    let attemptOut = false;
    let trailersExtra = false;

    if (attempt) {
      if (c.relay === attempt.to && c.receive === 'base') trailersExtra = false;
      else if (c.relay === attempt.to) {
        if (rng() < attempt.pOut) attemptOut = true;
        else trailersExtra = true; // the throw went through, the others move up
      } else if (c.relay === 'cut') {
        if (rng() < attempt.pOut * 0.6) attemptOut = true;
      }
      // a throw to another base: the runner is safe, nobody else moves
    }
    // via the cut-off man to a base nobody covers: he has nobody to throw to and keeps the ball
    let cutHeld = null;
    if (attempt && c.relay === 'cut' && coverWait(s, play, attempt.to) > 4) {
      cutHeld = attempt.to;
      attemptOut = false;
    }

    const taken = new Set();
    for (const m of play.plan) {
      let to = m.to;
      let isOut = false;
      if (attempt && m.runner === attempt.runner) {
        to = attempt.to;
        isOut = attemptOut;
      } else if (trailersExtra && to < 4 && !taken.has(to + 1)) {
        to = to + 1;
      }
      while (to < 4 && taken.has(to)) to--;
      moves.push({ runner: m.runner, from: m.from, to, out: isOut });
      if (isOut) outsMade++;
      else if (to >= 4) runs++;
      else {
        newBases[to] = m.runner;
        taken.add(to);
      }
    }
    if (attempt && attemptOut) result = 'thrownOut';
    else if (attempt) result = 'safeExtra';

    // a throw to a base nobody covers in time rolls on: the runners take one more base
    let uncovered = null;
    if (typeof c.relay === 'number' && !coverReady(s, play, c.relay)) {
      uncovered = c.relay;
      if (attemptOut) {
        const m = moves.find((x) => x.out);
        m.out = false;
        outsMade--;
        if (m.to >= 4) runs++;
        else newBases[m.to] = m.runner;
        result = 'safeExtra';
      }
      runs += everyoneUp(s, moves, newBases);
    }
    // a throw to a base can sail past: the runners still on base take one more
    let error = play.error || null;
    let overthrow = uncovered;
    const runsBeforeThrowErr = runs;
    if (!uncovered && typeof c.relay === 'number' && rng() < throwErrP(s, play.fielder, play.layout, play.fieldAt || play.landing, c.relay)) {
      error = error || 'throw';
      if (play.error) addError(s); // a second error on the same play
      overthrow = c.relay;
      if (attemptOut) {
        // he would have been out, but the ball got away
        const m = moves.find((x) => x.out);
        m.out = false;
        outsMade--;
        if (m.to >= 4) runs++;
        else newBases[m.to] = m.runner;
      }
      for (let b = 3; b >= 1; b--) {
        const r = newBases[b];
        if (r === null || (b < 3 && newBases[b + 1] !== null)) continue;
        const m = moves.find((x) => x.runner === r && !x.out);
        newBases[b] = null;
        m.to = b + 1;
        if (b + 1 === 4) runs++;
        else newBases[b + 1] = r;
      }
      if (result === 'thrownOut') result = 'safeExtra';
    }
    if (error) addError(s);
    if (play.error === 'fumble') result = 'errFumble';

    s.outs += outsMade;
    s.bases = newBases;
    runs = capMercy(s, moves, runs);
    addRuns(s, runs);
    credit(s, play.batter, moves, runs, { ab: true, h: play.error !== 'fumble', rbi: play.error === 'fumble' ? 0 : overthrow && !uncovered ? runsBeforeThrowErr : true, stat: play.error === 'fumble' ? null : play.bases === 2 ? 'd2' : play.bases === 3 ? 'd3' : null });
    return { moves, runs, result, outsMade, hitBases: play.bases, throwTo: c.relay === undefined ? null : c.relay, attempt: !!attempt, error, overthrow, uncovered, cutHeld };
  }

  // ---- U10 rule: the play is over when the ball is back in the pitcher's circle.
  // Until then a runner may try for the next base. When the ball gets to the circle, a runner past
  // halfway goes on to the next base, a runner short of halfway has to go back.
  // The fielders can instead throw at the runner (a tag play at the next base).
  const CIRCLE = { x: 0, y: 60.5 };
  function circleInfo(s, play, out) {
    const drop = play.type === 'caught' && out && out.result === 'errDrop';
    if (s.outs >= 3 || !out || !(['hit', 'grounder'].includes(play.type) || drop)) return null;
    if (s.half === 1 && s.inning >= s.settings.innings && totalRuns(s, 1) > totalRuns(s, 0)) return null; // walk-off: game over
    if (s.settings.mercy > 0 && s.halfRuns >= s.settings.mercy) return null; // run limit reached
    // where the ball is now
    let ball = play.fieldAt || play.landing;
    let extra = 0;
    const tb = out.throwTo;
    if (out.dp) ball = BASE_XY[1];
    else if (tb === 'cut') ball = out.attempt && play.send ? BASE_XY[play.send.to] : (play.coverage && play.coverage.cutSpot) || ball;
    else if (typeof tb === 'number') ball = BASE_XY[tb];
    if (out.overthrow) extra = 1.5; // somebody has to chase it first
    if (drop) extra = 1.0; // he has to pick up the dropped ball first
    // the pitcher heads back to the circle as the play ends
    const P = play.layout.findIndex((f) => f.pos === 'P');
    let pp = P >= 0 ? play.layout[P] : CIRCLE;
    const mv = play.coverage && play.coverage.moves.find((m) => m.fielder === P);
    if (mv) pp = mv;
    if (P === play.fielder && play.type === 'grounder' && tb === 'hold') pp = play.fieldAt;
    const pitcherBack = Math.max(0, dist(pp, CIRCLE) / fielderSpeed(s) - 1.0);
    const flight = 0.3 + dist(ball, CIRCLE) / 70;
    const tReturn = Math.max(pitcherBack, flight) + extra;
    // a run on the same play (the ball is still live) is an RBI for the batter, unless an error or a double play made it possible
    const info = { ball, tReturn, pitcher: P, cand: null, batter: play.batter, rbiOk: !out.error && !out.dp && !out.overthrow && play.error !== 'fumble' };
    // the lead runner whose next base is free may try for it
    for (let b = 3; b >= 1; b--) {
      const r = s.bases[b];
      if (r === null) continue;
      if (b < 3 && s.bases[b + 1] !== null) continue;
      const v = runnerV(s, r);
      const tHalf = 0.2 + 45 / v;
      const tFull = 0.2 + 90 / v;
      const thr = 0.3 + extra + throwTime(ball, b + 1, armOf(s));
      // a throw straight at him: the ball there clearly first means a tag out (only a bad throw or a missed tag saves him)
      let pOut = Math.max(0.05, Math.min(0.97, logistic(3.5 * (tFull - thr))));
      // he already passed on that base during the play: now the ball is closer and he starts from a standstill,
      // so it can only be harder than it was then
      if (play.send && play.send.runner === r && play.send.to === b + 1) pOut = Math.max(pOut, Math.min(0.97, play.send.pOut + 0.1));
      const viaCircle = tHalf < tReturn;
      if (!viaCircle || pOut > 0.75) break; // ball in the circle first, or an easy out: nobody would try
      info.cand = { runner: r, from: b, to: b + 1, pOut, viaCircle };
      break;
    }
    return info;
  }
  // go = the runner tries; throw = 'circle' (ball back to the pitcher) or the base number (throw at him)
  function resolveCircle(s, info, go, throwChoice, rng) {
    const ft = fieldTeam(s);
    const out = charged(s, () => resolveCircleInner(s, info, go, throwChoice, rng));
    // thrown out at the base: the pitcher (who has the ball) gets the assist, the base man the putout
    if (out.result === 'circleOut' && s.fstats) {
      const L = fielderLayout(s.settings.players);
      const P = L.findIndex((f) => f.pos === 'P');
      const x = fline(s, ft, P, L);
      if (x) x.a++;
      const pos = COVER_POS[throwChoice] ? COVER_POS[throwChoice][0] : null;
      const y = fline(s, ft, L.findIndex((f) => f.pos === pos), L);
      if (y) y.po++;
    }
    return out;
  }
  function resolveCircleInner(s, info, go, throwChoice, rng) {
    const c = info && info.cand;
    if (!c || !go) return { result: 'none', moves: [] };
    let result;
    let isOut = false;
    let to = c.to;
    if (throwChoice === 'circle') {
      if (c.viaCircle) result = 'circleSafe';
      else {
        result = 'circleBack';
        to = c.from;
      }
    } else {
      isOut = rng() < c.pOut;
      result = isOut ? 'circleOut' : 'throwSafe'; // a play at the base: the halfway rule does not apply
    }
    // one clear reason when he is safe: a ball that was usually in time means the tag missed
    const safeWhy = result === 'throwSafe' ? (c.pOut >= 0.5 && rng() < c.pOut ? 'tag' : 'late') : undefined;
    const moves = [{ runner: c.runner, from: c.from, to, out: isOut }];
    s.bases[c.from] = null;
    let runs = 0;
    if (isOut) s.outs++;
    else if (to >= 4) runs = 1;
    else s.bases[to] = c.runner;
    if (runs) {
      addRuns(s, runs);
      credit(s, c.runner, moves, runs, {});
      if (info.rbiOk && info.batter !== undefined) s.box[batTeam(s)][info.batter].rbi += runs;
    }
    return { result, moves, runs, safeWhy };
  }
  function computerCircleGo(s, c, rng) {
    const noise = (rng() - 0.5) * (1 - skill(s)) * 0.6;
    return c.viaCircle ? c.pOut + noise < 0.65 : c.pOut + noise < 0.35;
  }

  // ---- After each play: end of half, end of game
  function checkState(s, rng) {
    const inn = s.settings.innings;
    const away = totalRuns(s, 0);
    const home = totalRuns(s, 1);
    if (s.half === 1 && s.inning >= inn && home > away) {
      finish(s);
      return { halfOver: true, reason: 'walkoff' };
    }
    // mercy rule for the whole game: far enough ahead after enough innings
    const gm = s.settings.gameMercy;
    const late = gm > 0 && s.inning >= s.settings.mercyAfter && s.inning < inn;
    if (late && s.half === 1 && home - away >= gm) {
      finish(s);
      s.endReason = 'mercyGame';
      return { halfOver: true, reason: 'mercyGame' };
    }
    const mercyHit = s.settings.mercy > 0 && s.halfRuns >= s.settings.mercy;
    if (s.outs >= 3 || mercyHit) {
      const reason = s.outs >= 3 ? 'outs' : 'mercy';
      const t = batTeam(s);
      // every player who was in the field for this whole half-inning has one more complete inning on defense
      // (a half-inning ended by the run limit counts as complete)
      for (const p of s.teams[1 - t].lineup) if ((p.joinHalf === undefined ? -1 : p.joinHalf) <= s.halfCount) p.defInn = (p.defInn || 0) + 1;
      s.halfCount++;
      s.halfFresh = true;
      s.halfFree = 0;
      s.coachHalf = false;
      if (s.lineScore[t][s.inning - 1] === undefined) s.lineScore[t][s.inning - 1] = 0;
      if (s.half === 0) {
        if (s.inning >= inn && home > away) {
          finish(s);
          return { halfOver: true, reason };
        }
        if (late && home - away >= gm) {
          finish(s);
          s.endReason = 'mercyGame';
          return { halfOver: true, reason: 'mercyGame' };
        }
        s.half = 1;
      } else {
        if (late && Math.abs(home - away) >= gm) {
          finish(s);
          s.endReason = 'mercyGame';
          return { halfOver: true, reason: 'mercyGame' };
        }
        // tied after the last inning: extra innings (with a safety stop after 10)
        if (s.inning >= inn && (home !== away || s.inning >= inn + 10)) {
          finish(s);
          return { halfOver: true, reason };
        }
        s.half = 0;
        s.inning++;
      }
      s.outs = 0;
      s.balls = 0;
      s.strikes = 0;
      s.halfRuns = 0;
      s.bases = [null, null, null, null];
      // U10: from the 7th inning (and in every extra inning) each half starts with runners on 1st and 2nd
      const extra = s.inning > inn || s.inning >= s.settings.tiebreakFrom;
      if (extra) {
        const bt = batTeam(s);
        currentBatter(s);
        s.bases[1] = batterAt(s, bt, -1); // the last batter of the previous inning
        s.bases[2] = batterAt(s, bt, -2); // the second-to-last
      }
      // late in the game (from the second-to-last inning) the computer brings in bench players
      let subs = [];
      if (s.half === 0 && s.inning === Math.max(2, inn - 1) && s.inning <= inn) {
        for (const t of [0, 1]) subs = subs.concat(autoSubs(s, t, rng || Math.random));
      }
      return { halfOver: true, reason, extra, newExtra: extra && s.half === 0 && s.inning === Math.min(inn + 1, s.settings.tiebreakFrom), subs };
    }
    return null;
  }

  function finish(s) {
    s.over = true;
    const away = totalRuns(s, 0);
    const home = totalRuns(s, 1);
    s.winner = away > home ? 0 : home > away ? 1 : null;
  }

  BB.Engine = {
    newGame,
    pitch,
    ballInPlay,
    resolvePlay,
    checkState,
    computerApproach,
    computerPick,
    computerSend,
    currentBatter,
    totalRuns,
    totalHits,
    isCoachPitch,
    computerPitch,
    validTags,
    pitcherIdx,
    checkPitchLimit,
    leaveJob,
    pitchLimitOptions,
    circleInfo,
    resolveCircle,
    computerCircleGo,
    CIRCLE,
    applyForgot,
    coverReady,
    batTeam,
    fieldTeam,
    fielderLayout,
    coverage,
    inFoulGround,
    FOUL_W,
    forcedBases,
    runnerProgress,
    toXY,
    insideWall,
    BASE_XY,
    REACT,
    PICKUP,
    FIELDER_SPEED,
    RUN,
    runSpeed,
    grade,
    runnerV,
    fielderSpeed,
    fielderReact,
    gradeOf,
    batterAt,
    applyHolds,
    canEnter,
    substitute,
    swapPositions,
    autoSubs,
    batSide,
    side,
    pitcherNow,
  };
})();
