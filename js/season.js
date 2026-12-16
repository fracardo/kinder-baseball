/* Season mode: schedule, computer-simulated games, playing time rotation, standings and stats.
 * Pure logic (no drawing). The season is saved in this browser (localStorage 'bb.season'). */
(function () {
  const BB = (window.BB = window.BB || {});
  const E = BB.Engine;
  const KEY = 'bb.season';

  // How often each team plays every other team
  const FORMATS = { normal: 3, double: 2, single: 1 };
  const PLAYOFFS = ['none', 'final', 'semis'];

  const teamById = (id) => BB.presetTeams.find((t) => t.id === id);

  // ---- Schedule: circle method (with an odd number of teams one team has a bye each game day)
  function roundRobin(ids) {
    const list = ids.slice();
    if (list.length % 2) list.push(null);
    const n = list.length;
    const rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const games = [];
      for (let i = 0; i < n / 2; i++) {
        const a = list[i];
        const b = list[n - 1 - i];
        if (a === null || b === null) continue;
        // alternate home and away so nobody is always the visitor
        games.push((r + i) % 2 ? [a, b] : [b, a]);
      }
      rounds.push(games);
      list.splice(1, 0, list.pop()); // rotate everyone but the first
    }
    return rounds;
  }

  function create(cfg) {
    const ids = BB.presetTeams.map((t) => t.id);
    const passes = FORMATS[cfg.format] || 3;
    const rnd = cfg.rng || Math.random;
    // a new random schedule every season: teams drawn in random order, game days shuffled in each round
    const shuffle = (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
    const base = roundRobin(shuffle(ids.slice()));
    // balance home and away games: in one round robin every team should be home about half the time
    const homeCount = () => {
      const c = {};
      for (const id of ids) c[id] = 0;
      for (const r of base) for (const g of r) c[g[1]]++;
      return c;
    };
    for (let it = 0; it < 500; it++) {
      const c = homeCount();
      let best = null;
      for (const r of base) {
        for (const g of r) {
          const gain = c[g[1]] - c[g[0]] - 1; // flipping moves one home game from g[1] to g[0]
          if (gain > 0 && (!best || gain > best.gain)) best = { g, gain };
        }
      }
      if (!best) break;
      best.g.reverse();
    }
    const games = [];
    let day = 0;
    let prev = null;
    for (let p = 0; p < passes; p++) {
      let order = shuffle(base.slice());
      // not the same game day twice in a row where two rounds meet
      if (prev && order[0] === prev && order.length > 1) [order[0], order[1]] = [order[1], order[0]];
      prev = order[order.length - 1];
      for (const round of order) {
        day++;
        // every second pass swaps home and away
        for (const [a, h] of round) games.push({ d: day, a: p % 2 ? h : a, h: p % 2 ? a : h, ph: 'rs' });
      }
    }
    const season = {
      v: 1,
      cfg: { ...cfg },
      teams: ids,
      games,
      stats: {}, // stats[teamId][playerName] = { g, gs, ab, ... , p: pitching }
      team: {}, // team[teamId] = { e } extras not in the player stats
      champion: null,
      created: Date.now(),
    };
    for (const id of ids) {
      season.stats[id] = {};
      season.team[id] = { e: 0 };
    }
    return season;
  }

  // ---- Saving
  function load() {
    try {
      const s = JSON.parse(BB.store.get(KEY) || 'null');
      return s && s.v === 1 ? s : null;
    } catch (e) {
      return null;
    }
  }
  function save(season) {
    if (season) BB.store.set(KEY, JSON.stringify(season));
    else BB.store.set(KEY, '');
  }

  // ---- Player stats
  const BAT = ['ab', 'r', 'h', 'rbi', 'bb', 'k', 'hbp', 'd2', 'd3', 'hr'];
  const PIT = ['pc', 'outs', 'h', 'r', 'bb', 'k', 'hbp'];
  function pstat(season, teamId, name) {
    const st = season.stats[teamId] || (season.stats[teamId] = {});
    if (!st[name]) {
      st[name] = { g: 0, gs: 0 };
      for (const k of BAT) st[name][k] = 0;
    }
    return st[name];
  }
  function pitchLine(st) {
    if (!st.p) {
      st.p = { g: 0, w: 0, l: 0 };
      for (const k of PIT) st.p[k] = 0;
    }
    return st.p;
  }

  // ---- Playing time: the players with the fewest starts play; the batting order follows the roster.
  // The pitcher is a player marked as pitcher who has thrown the fewest pitches this season.
  function lineupFor(season, teamId) {
    const team = teamById(teamId);
    const n = Math.min(season.cfg.players, team.lineup.length);
    if (!season.cfg.rotation || team.lineup.length <= n) return BB.gameLineup(team, n);
    const st = (p) => (season.stats[teamId] || {})[p.name] || { gs: 0 };
    const idx = team.lineup.map((p, i) => i);
    const byStarts = idx.slice().sort((a, b) => st(team.lineup[a]).gs - st(team.lineup[b]).gs || a - b);
    const pick = byStarts.slice(0, n);
    const isPitcher = (i) => team.lineup[i].pitcher || team.lineup[i].fav === 'P';
    const pitches = (i) => (st(team.lineup[i]).p || { pc: 0 }).pc;
    // nobody who can pitch? bring in the pitcher with the fewest starts for the player with the most
    if (!pick.some(isPitcher)) {
      const sub = byStarts.slice(n).find(isPitcher);
      if (sub !== undefined) pick[pick.length - 1] = sub;
    }
    pick.sort((a, b) => a - b); // batting order = roster order
    const pitchers = pick.filter(isPitcher).sort((a, b) => pitches(a) - pitches(b) || a - b);
    return BB.gameLineup(team, n, { pick, pitcher: pitchers.length ? pitchers[0] : undefined });
  }
  // who sits out the next game (for the season screen)
  function benchFor(season, teamId) {
    const team = teamById(teamId);
    const lu = lineupFor(season, teamId);
    const playing = new Set(lu.lineup.map((p) => p.name));
    return team.lineup.filter((p) => !playing.has(p.name));
  }

  // mine: a lineup the player picked for their own team (optional)
  function newGameFor(season, g, human, mine) {
    const c = season.cfg;
    return E.newGame({
      away: mine && human === 0 ? mine : lineupFor(season, g.a),
      home: mine && human === 1 ? mine : lineupFor(season, g.h),
      human: human === undefined ? null : human,
      innings: c.innings,
      mercy: c.mercy,
      players: c.players,
      difficulty: c.difficulty || 'easy',
      coachPitch: c.coachPitch || 0,
      gameMercy: c.gameMercy === undefined ? 10 : c.gameMercy,
    });
  }

  // ---- A whole game played by the computer for both teams (no drawing)
  function autoPlay(s, rng) {
    let guard = 0;
    while (!s.over && guard++ < 5000) {
      E.checkPitchLimit(s);
      const r = E.pitch(s, E.computerApproach(s, rng), rng, E.computerPitch(s, rng));
      if (r.kind === 'inplay') {
        const play = E.ballInPlay(s, r.hit, rng);
        const c = {};
        if (play.type === 'grounder') c.throwTo = E.computerPick(s, play.decision, rng);
        else if (play.type === 'caught' && play.tags) {
          const picks = [];
          for (const g of play.tags) {
            if (E.validTags(s, play, picks.concat(g.from)).length !== picks.length + 1) continue;
            if (E.computerSend(s, g, rng)) picks.push(g.from);
          }
          c.tags = picks;
          const going = E.validTags(s, play, picks);
          if (going.length) {
            const opts = play.relay.options.filter((o) => o === 'cut' || going.some((g) => g.to === o));
            const best = going[0].pOut >= 0.4 || !opts.includes('cut') ? going[0].to : 'cut';
            c.relay = E.computerPick(s, { options: opts, best }, rng);
          }
        } else if (play.send) {
          c.send = E.computerSend(s, play.send, rng);
          if (c.send) c.relay = E.computerPick(s, play.relay, rng);
          else if (play.type === 'hit') c.relay = play.relay.options.includes('cut') ? 'cut' : play.target;
        } else if (play.type === 'hit') c.relay = play.relay.best;
        if ((play.type === 'hit' || play.type === 'caught') && c.relay !== undefined && c.relay !== 'cut' && c.relay !== play.target) {
          play.coverage = E.coverage(s, play, c.relay);
          E.applyForgot(play);
        }
        const out = E.resolvePlay(s, play, c, rng);
        const info = E.circleInfo(s, play, out);
        if (info && info.cand) {
          const go = E.computerCircleGo(s, info.cand, rng);
          const best = info.cand.pOut >= 0.5 ? info.cand.to : 'circle';
          const tc = go ? E.computerPick(s, { options: ['circle', info.cand.to], best }, rng) : 'circle';
          E.resolveCircle(s, info, go, tc, rng);
        }
      }
      E.checkState(s, rng);
    }
    return s;
  }

  // ---- Put a finished game into the season
  function gameScore(b, p) {
    // player of the game: hits, extra bases, runs, RBI, walks; pitchers for outs and strikeouts
    let v = 0;
    if (b) v += b.h * 2 + b.d2 + b.d3 * 2 + b.hr * 3 + b.r + b.rbi + b.bb * 0.7 + b.hbp * 0.5 - b.k * 0.3;
    if (p) v += p.outs * 0.5 + p.k * 0.5 - p.r * 0.6 - p.h * 0.2 - p.bb * 0.2;
    return v;
  }
  // everyone who played for team t: the lineup at the end plus the players who were taken out
  function entries(s, t) {
    const L = s.teams[t].lineup.map((pl, i) => ({ player: pl, box: s.box[t][i], p: s.pstats[t][i], f: s.fstats ? s.fstats[t][i] : null, slot: i }));
    return (s.subbed ? s.subbed[t] : []).concat(L);
  }
  // a compact box score to keep with the game (per player: batting, fielding; pitching lines)
  const BOXK = ['ab', 'r', 'h', 'rbi', 'bb', 'k', 'hbp', 'd2', 'd3', 'hr'];
  const PITK = ['outs', 'pc', 'st', 'bl', 'h', 'r', 'bb', 'k', 'hbp'];
  function boxScore(s) {
    return {
      ls: s.lineScore.map((r) => r.slice()),
      e: s.errors.slice(),
      end: s.endReason || null,
      t: [0, 1].map((t) => {
        const order = [];
        const seen = {};
        // batting order: by slot, the starter first and then who came in for him
        const slots = s.teams[t].lineup.map(() => []);
        const starters = s.starters ? s.starters[t] : [];
        for (const e of entries(s, t)) {
          const key = e.player.name;
          const row = seen[key] || (seen[key] = { n: key, num: e.player.num, pos: [], b: BOXK.map(() => 0), f: [0, 0, 0], p: null, sub: !starters.includes(key), slot: 99 });
          row.slot = Math.min(row.slot, e.slot);
          if (!row.pos.includes(e.player.pos)) row.pos.push(e.player.pos);
          BOXK.forEach((k, i) => (row.b[i] += (e.box && e.box[k]) || 0));
          if (e.f) {
            row.f[0] += e.f.po;
            row.f[1] += e.f.a;
            row.f[2] += e.f.e;
          }
          if (e.p) {
            row.p = row.p || PITK.map(() => 0);
            PITK.forEach((k, i) => (row.p[i] += e.p[k] || 0));
          }
        }
        // order: starters in batting order, each followed by subs
        const rows = Object.values(seen);
        rows.sort((a, b) => a.slot - b.slot || a.sub - b.sub);
        order.push(...rows.map((r) => ({ n: r.n, num: r.num, pos: r.pos.filter(Boolean).join('-'), b: r.b, f: r.f, p: r.p, sub: r.sub })));
        return order;
      }),
    };
  }
  function record(season, gi, s) {
    const g = season.games[gi];
    if (g.sc) return;
    const ids = [g.a, g.h];
    let potg = null;
    for (const t of [0, 1]) {
      const id = ids[t];
      season.team[id].e += s.errors[t];
      const counted = new Set();
      const starters = s.starters ? s.starters[t] : s.teams[t].lineup.map((p) => p.name);
      for (const e of entries(s, t)) {
        const pl = e.player;
        const st = pstat(season, id, pl.name);
        if (!counted.has(pl.name)) {
          counted.add(pl.name);
          st.g++;
          if (starters.includes(pl.name)) st.gs++;
        }
        const b = e.box;
        for (const k of BAT) st[k] += b[k] || 0;
        const f = e.f;
        if (f) {
          if (!st.f) st.f = { po: 0, a: 0, e: 0 };
          st.f.po += f.po;
          st.f.a += f.a;
          st.f.e += f.e;
        }
        const p = e.p;
        if (p) {
          const pl2 = pitchLine(st);
          pl2.g++;
          for (const k of PIT) pl2[k] += p[k] || 0;
        }
        // the player of the game comes from the winning team (or anyone in a tie)
        if (s.winner === null || s.winner === t) {
          const v = gameScore(b, p);
          if (!potg || v > potg.v) potg = { v, t: id, n: pl.name, num: pl.num };
        }
      }
    }
    // win and loss go to the pitcher with the most outs on each side
    if (s.winner !== null) {
      for (const t of [0, 1]) {
        let best = null;
        for (const e of entries(s, t)) if (e.p && (!best || e.p.outs > best.p.outs)) best = e;
        if (best) {
          const st = pitchLine(pstat(season, ids[t], best.player.name));
          if (t === s.winner) st.w++;
          else st.l++;
        }
      }
    }
    g.sc = [E.totalRuns(s, 0), E.totalRuns(s, 1)];
    g.hits = [E.totalHits(s, 0), E.totalHits(s, 1)];
    g.err = s.errors.slice();
    g.inn = s.inning;
    g.w = s.winner === null ? null : ids[s.winner];
    if (potg) g.potg = { t: potg.t, n: potg.n, num: potg.num };
    g.bs = boxScore(s);
    if (g.ph !== 'rs') afterPlayoffGame(season);
  }

  function simGame(season, gi, rng) {
    const s = newGameFor(season, season.games[gi]);
    autoPlay(s, rng || Math.random);
    record(season, gi, s);
    return s;
  }

  // ---- Standings
  function standings(season) {
    const rows = {};
    for (const id of season.teams) rows[id] = { id, g: 0, w: 0, l: 0, t: 0, rs: 0, ra: 0, form: [] };
    for (const g of season.games) {
      if (!g.sc || g.ph !== 'rs') continue;
      const A = rows[g.a];
      const H = rows[g.h];
      A.g++;
      H.g++;
      A.rs += g.sc[0];
      A.ra += g.sc[1];
      H.rs += g.sc[1];
      H.ra += g.sc[0];
      if (g.w === null) {
        A.t++;
        H.t++;
        A.form.push('T');
        H.form.push('T');
      } else {
        const W = rows[g.w];
        const L = g.w === g.a ? H : A;
        W.w++;
        L.l++;
        W.form.push('W');
        L.form.push('L');
      }
    }
    const list = Object.values(rows);
    for (const r of list) {
      r.pct = r.g ? (r.w + r.t / 2) / r.g : 0;
      r.diff = r.rs - r.ra;
      // streak: W3, L1 ...
      const last = r.form[r.form.length - 1];
      let n = 0;
      for (let i = r.form.length - 1; i >= 0 && r.form[i] === last; i--) n++;
      r.streak = last ? last + n : '';
      r.last5 = r.form.slice(-5);
    }
    // head to head decides between two teams with the same record, then run difference
    const h2h = (a, b) => {
      let v = 0;
      for (const g of season.games) {
        if (!g.sc || g.ph !== 'rs' || g.w === null) continue;
        if ((g.a === a.id && g.h === b.id) || (g.a === b.id && g.h === a.id)) v += g.w === a.id ? -1 : 1;
      }
      return v;
    };
    list.sort((a, b) => b.pct - a.pct || h2h(a, b) || b.diff - a.diff || b.rs - a.rs);
    const top = list[0];
    for (const r of list) r.gb = (top.w - r.w + (r.l - top.l)) / 2;
    return list;
  }

  // ---- Playoffs: the final (1 v 2), or semi-finals (1 v 4, 2 v 3) and a final
  function regularDone(season) {
    return season.games.every((g) => g.ph !== 'rs' || g.sc);
  }
  function lastDay(season) {
    return season.games.reduce((m, g) => Math.max(m, g.d), 0);
  }
  function startPlayoffs(season) {
    if (season.games.some((g) => g.ph !== 'rs')) return;
    const table = standings(season);
    const day = lastDay(season) + 1;
    if (season.cfg.playoffs === 'final') {
      season.games.push({ d: day, a: table[1].id, h: table[0].id, ph: 'final' });
    } else if (season.cfg.playoffs === 'semis') {
      season.games.push({ d: day, a: table[3].id, h: table[0].id, ph: 'semi' });
      season.games.push({ d: day, a: table[2].id, h: table[1].id, ph: 'semi' });
    } else {
      season.champion = table[0].id;
    }
  }
  // a playoff game cannot end tied: whoever has more hits wins it (a rare safety rule for the computer)
  function playoffWinner(g) {
    if (g.w !== null) return g.w;
    if (g.hits[0] !== g.hits[1]) return g.hits[0] > g.hits[1] ? g.a : g.h;
    return g.h;
  }
  function afterPlayoffGame(season) {
    const semis = season.games.filter((g) => g.ph === 'semi');
    const fin = season.games.find((g) => g.ph === 'final');
    if (fin && fin.sc) {
      season.champion = playoffWinner(fin);
      return;
    }
    if (!fin && semis.length && semis.every((g) => g.sc)) {
      // the better-placed winner is the home team
      const w = semis.map(playoffWinner);
      season.games.push({ d: lastDay(season) + 1, a: w[1], h: w[0], ph: 'final' });
    }
  }
  // call after every game: moves the season on to the playoffs when the regular season is over
  function advance(season) {
    if (!season.champion && regularDone(season)) startPlayoffs(season);
  }

  // ---- What's next
  function nextGames(season) {
    const open = season.games.map((g, i) => ({ g, i })).filter((x) => !x.g.sc);
    if (!open.length) return [];
    const day = Math.min(...open.map((x) => x.g.d));
    return open.filter((x) => x.g.d === day);
  }
  function myNext(season) {
    const id = season.cfg.myTeam;
    if (!id) return null;
    const i = season.games.findIndex((g) => !g.sc && (g.a === id || g.h === id));
    return i < 0 ? null : i;
  }
  // simulate everything before a game (other games on that day too)
  function simUntil(season, gi, rng) {
    const day = season.games[gi].d;
    season.games.forEach((g, i) => {
      if (!g.sc && i !== gi && g.d <= day) simGame(season, i, rng);
    });
  }
  function simDay(season, rng) {
    const list = nextGames(season);
    for (const x of list) simGame(season, x.i, rng);
    advance(season);
    return list.length;
  }
  function simAll(season, rng) {
    let n = 0;
    while (!season.champion && nextGames(season).length && n < 1000) n += simDay(season, rng);
    advance(season);
    return n;
  }

  // ---- League leaders
  const avg = (s) => (s.ab ? s.h / s.ab : 0);
  const obp = (s) => {
    const pa = s.ab + s.bb + s.hbp;
    return pa ? (s.h + s.bb + s.hbp) / pa : 0;
  };
  const slg = (s) => (s.ab ? (s.h + s.d2 + 2 * s.d3 + 3 * s.hr) / s.ab : 0);
  // fielding percentage: plays made / chances
  const fpct = (s) => {
    const f = s.f || s;
    const ch = f.po + f.a + f.e;
    return ch ? (f.po + f.a) / ch : 0;
  };
  const ra6 = (p) => (p.outs ? (p.r * 18) / p.outs : 99); // runs allowed per 6 innings
  function players(season) {
    const out = [];
    for (const id of season.teams) {
      const st = season.stats[id] || {};
      for (const name in st) out.push({ t: id, n: name, s: st[name] });
    }
    return out;
  }
  function teamGames(season, id) {
    return season.games.filter((g) => g.sc && (g.a === id || g.h === id)).length;
  }
  function leaders(season, top) {
    top = top || 5;
    const all = players(season);
    const tg = {};
    for (const id of season.teams) tg[id] = teamGames(season, id);
    const qualBat = (x) => x.s.ab + x.s.bb + x.s.hbp >= Math.max(1, Math.round(tg[x.t] * 1.2));
    const qualPit = (x) => x.s.p && x.s.p.outs >= Math.max(1, tg[x.t] * 2);
    const cat = (key, fn, opt) => {
      opt = opt || {};
      let list = all.filter((x) => (opt.q ? opt.q(x) : true) && (opt.need ? opt.need(x) : true));
      list = list.map((x) => ({ ...x, v: fn(x.s) })).filter((x) => opt.low || x.v > 0);
      list.sort((a, b) => (opt.low ? a.v - b.v : b.v - a.v) || (opt.tie ? opt.tie(b.s) - opt.tie(a.s) : 0));
      return { key, fmt: opt.fmt || 'int', list: list.slice(0, top) };
    };
    const hasP = (x) => !!x.s.p;
    return {
      bat: [
        cat('AVG', avg, { q: qualBat, fmt: 'avg' }),
        cat('OBP', obp, { q: qualBat, fmt: 'avg' }),
        cat('H', (s) => s.h),
        cat('HR', (s) => s.hr),
        cat('RBI', (s) => s.rbi),
        cat('R', (s) => s.r),
        cat('XBH', (s) => s.d2 + s.d3 + s.hr),
        cat('BB', (s) => s.bb),
      ],
      fld: [
        cat('PO', (s) => (s.f ? s.f.po : 0)),
        cat('A', (s) => (s.f ? s.f.a : 0)),
        cat('FPCT', fpct, { q: (x) => x.s.f && x.s.f.po + x.s.f.a + x.s.f.e >= Math.max(1, tg[x.t] * 1.5), fmt: 'avg', tie: (s) => s.f.po + s.f.a }),
      ],
      pit: [
        cat('W', (s) => s.p.w, { need: hasP }),
        cat('SO', (s) => s.p.k, { need: hasP }),
        cat('IP', (s) => s.p.outs, { need: hasP, fmt: 'ip' }),
        cat('RA6', (s) => ra6(s.p), { q: qualPit, low: true, fmt: 'dec' }),
      ],
    };
  }
  // team totals from the player stats
  function teamTotals(season, id) {
    const tot = { g: teamGames(season, id), e: season.team[id].e, outs: 0, pr: 0, pk: 0, pbb: 0, fpo: 0, fa: 0 };
    for (const k of BAT) tot[k] = 0;
    const st = season.stats[id] || {};
    for (const n in st) {
      for (const k of BAT) tot[k] += st[n][k];
      if (st[n].f) {
        tot.fpo += st[n].f.po;
        tot.fa += st[n].f.a;
      }
      if (st[n].p) {
        tot.outs += st[n].p.outs;
        tot.pr += st[n].p.r;
        tot.pk += st[n].p.k;
        tot.pbb += st[n].p.bb;
      }
    }
    // runs allowed come from the scores (coach-pitch innings have no pitching line)
    tot.ra = 0;
    for (const g of season.games) {
      if (!g.sc) continue;
      if (g.a === id) tot.ra += g.sc[1];
      if (g.h === id) tot.ra += g.sc[0];
    }
    return tot;
  }

  BB.Season = {
    FORMATS,
    PLAYOFFS,
    create,
    load,
    save,
    lineupFor,
    benchFor,
    newGameFor,
    autoPlay,
    record,
    simGame,
    simUntil,
    simDay,
    simAll,
    advance,
    standings,
    nextGames,
    myNext,
    leaders,
    teamTotals,
    teamGames,
    teamById,
    avg,
    obp,
    slg,
    fpct,
    ra6,
    roundRobin,
    BOXK,
    PITK,
  };
})();
