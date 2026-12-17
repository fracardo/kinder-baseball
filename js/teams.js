/*
 * Ready-made teams: Schülerliga Ost U10 2026.
 * Team names and colours come from the league page and club logos.
 * Rosters: made-up players (public version). The A-E grades for speed, contact and power are made up.
 * The first 9 (or 10) players of a roster start, in this order; the rest are on the bench.
 * Each roster has at least 10 players so the 10-player option works. pos = field position,
 * spd = base running grade from A (fastest) to E.
 * con = contact (how often the bat meets the ball), pow = power (how hard and far): A (best) to E.
 */
(function () {
  const BB = (window.BB = window.BB || {});
  const POS = ['SS', 'CF', '1B', '3B', 'C', 'LF', '2B', 'RF', 'P', 'LC'];
  // colors = [main colour, outline colour, text colour], taken from the club logos
  // Base running grades A (fastest) to E for lineup slots 1-10 (made up: edit per player)
  const SPD = ['A', 'B', 'C', 'C', 'E', 'D', 'B', 'C', 'D', 'C'];
  // Team strength from +1 (strongest) to -1 (weakest): batting, fielding, throwing and running
  const RATING = { firebirds: 1, wanderers: 0.66, hurricanes: 0.33, ducks: 0, bluebats: -0.33, metrostars: -0.66, grasshoppers: -1 };
  const CON = 'ABBCCDBCDC';
  const POW = 'CBAACDCDEC';
  // home ballparks (the three Vienna parks are assigned by guess: correct here if needed)
  const FIELD = {
    firebirds: ['Athletics Ballpark', 'Attnang-Puchheim'],
    bluebats: ['Batsfield', 'Schwechat'],
    ducks: ['Ducksfield', 'Wiener Neustadt'],
    grasshoppers: ['Hoppersfield', 'Traiskirchen'],
    metrostars: ['Ballpark Freudenau', 'Wien'],
    hurricanes: ['Baseballplatz Atzgersdorf', 'Wien'],
    wanderers: ['Ballpark Spenadlwiese', 'Wien'],
  };
  const team = (id, name, short, colors, names, nums, spd, con, pow) => ({
    id,
    field: FIELD[id] ? { name: FIELD[id][0], city: FIELD[id][1] } : null,
    rating: RATING[id] || 0,
    name,
    short,
    color: colors[0],
    accent: colors[1],
    ink: colors[2],
    lineup: names.map((n, i) => ({
      name: n,
      num: nums[i],
      pos: POS[i] || 'BN',
      spd: (spd || SPD)[i],
      con: (con || CON)[i],
      pow: (pow || POW)[i],
      fav: POS[i] || '', // favourite position (everybody can play everywhere)
      pitcher: i === 8 || i === 0 || i === 3, // can be used as pitcher
    })),
  });

  BB.presetTeams = [
    team('firebirds', 'ASAK Firebirds', 'ASK', ['#03311f', '#f29e00', '#ffffff'],
      ['Lotta A.', 'Bella H.', 'Sami O.', 'Tom B.', 'Daniel I.', 'Vicky P.', 'Edda C.', 'Dana J.', 'Rosa R.', 'Sven D.',
        'Anna K.', 'Paula S.', 'Kurt E.', 'Iris L.', 'Wanda T.'],
      [25, 19, 26, 11, 57, 15, 56, 48, 51, 20, 35, 22, 30, 49, 61],
      'BCACDBCBCCDBCCD', 'BBCACCBDCCBCDCC', 'CCBBDCACCDCBCDC'),
    team('bluebats', 'Schwechat Blue Bats', 'SBB', ['#02375b', '#ffffff', '#ffffff'],
      ['Eva F.', 'Rania M.', 'Jakob W.', 'Ben G.', 'Lio N.', 'Karl A.', 'Alma H.', 'Marie O.', 'Moritz B.', 'Olivia I.', 'Lea P.', 'Theo C.', 'Cilli J.'],
      [12, 0, 15, 27, 44, 18, 16, 6, 0, 0, 25, 99, 35], 'BACDCBDCCECBD', 'BCCDCDCCDECCD', 'DCBBCDDCCEDDC'),
    team('ducks', 'Wr. Neustadt Diving Ducks', 'WND', ['#d7141e', '#ffffff', '#ffffff'],
      ['Arne R.', 'Yara D.', 'Tilda K.', 'Vera S.', 'Simon E.', 'Clara L.', 'Wim T.', 'Vito F.', 'Lili M.', 'Hans W.', 'Klara G.', 'Sophie N.'],
      [53, 82, 0, 89, 66, 17, 3, 1, 57, 13, 93, 94], 'ACBCDBCEBDCC', 'ABCBCCDCBDCC', 'CCBACDDCBECD'),
    team('grasshoppers', 'Traiskirchen Grasshoppers', 'TRG', ['#ffe600', '#111111', '#111111'],
      ['Ilias A.', 'Jule H.', 'Ceno O.', 'Oskar B.', 'Resi I.', 'Henri P.', 'Willi C.', 'Hanna J.', 'Jana R.', 'Milan D.', 'Max K.', 'Gina S.', 'Luisa E.', 'Nele L.', 'Valentin T.', 'Juri F.', 'Janosch M.'],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'CBCDCBDCCEDCBCDCD', 'CDCDCDDECDDCDCECD', 'DDCCDDEDCDEDCDEDD'),
    team('metrostars', 'Vienna Metrostars', 'VMS', ['#0a50a1', '#f28c00', '#ffffff'],
      ['Zeno W.', 'Pit G.', 'Toni N.', 'Frida A.', 'Luca H.', 'David O.', 'Romy B.', 'Quirin I.', 'Leni P.', 'Ava C.', 'Carl J.', 'Malu R.', 'Lenz D.', 'Mira K.', 'Inga S.', 'Lina E.', 'Anton L.', 'Ronja T.', 'Kim F.', 'Noah M.', 'Zoe W.'],
      [45, 44, 10, 62, 86, 7, 53, 34, 44, 46, 73, 2, 43, 52, 67, 45, 19, 12, 70, 6, 3], 'ECCDCEDDCDDCECCCDDCCB', 'DDEDDCBCDEBCCECDDBBBE', 'DDCCDCDBECCBCDBCDDDCD'),
    team('hurricanes', 'Vienna Hurricanes', 'VHU', ['#2b3fd6', '#e0242a', '#ffffff'],
      ['Fritz G.', 'Pia N.', 'Lukas A.', 'Ute H.', 'Emma O.', 'Tara B.', 'Fine I.', 'Nora P.', 'Lara J.', 'Felix R.'],
      [0, 27, 57, 0, 0, 0, 1, 55, 99, 0], 'CACBEDBDDD', 'CCBDCCCCCE', 'DCBCCDCADC'),
    team('wanderers', 'Vienna Wanderers', 'VWA', ['#1a6b30', '#111111', '#ffffff'],
      ['Timo D.', 'Mo K.', 'Orla S.', 'Nico E.', 'Nina L.', 'Wilma T.', 'Gabi F.', 'Sina M.', 'Ylvi W.', 'Emil G.', 'Paul N.', 'Mats A.', 'Flo H.', 'Finn O.', 'Jan B.', 'Britta I.', 'Gustav P.', 'Ida C.'],
      [22, 99, 26, 8, 59, 2, 17, 10, 36, 66, 3, 7, 12, 1, 20, 6, 18, 25], 'CADBBBDBCCBCACBABB', 'ABCABCCBBCCBBACBCD', 'ABDBCDDDBBBACBDACC'),
  ];

  // ---- More made-up grades, the same every time (from the name): defense, pitch speed, precision,
  // batting side and throwing hand. Better teams get somewhat better grades. Edit them in the team editor.
  const hash = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    };
  };
  const G = 'ABCDE';
  function fillGrades(p, teamId) {
    const r = hash(teamId + '|' + p.name);
    const tr = RATING[teamId] || 0;
    const g = (bias) => G[Math.max(0, Math.min(4, Math.round(2 - 0.9 * tr + bias + (r() + r() - 1) * 1.8)))];
    const dv = g(0);
    const vv = g(p.pitcher ? -0.7 : 0.3);
    const cv = g(p.pitcher ? -0.7 : 0.3);
    const lefty = r() < 0.12;
    const bs = r();
    if (!p.def) p.def = dv;
    if (!p.velo) p.velo = vv;
    if (!p.ctl) p.ctl = cv;
    if (!p.throws) p.throws = lefty ? 'L' : 'R';
    if (!p.bats) p.bats = p.throws === 'L' ? (bs < 0.8 ? 'L' : 'R') : bs < 0.8 ? 'R' : bs < 0.92 ? 'L' : 'S';
    return p;
  }
  for (const t of BB.presetTeams) for (const p of t.lineup) fillGrades(p, t.id);
  BB.fillGrades = fillGrades;
  // every number only once per team: a repeated (or unknown 0) number gets the smallest free one
  BB.freeNum = (lineup) => {
    for (let n = 1; n <= 99; n++) if (!lineup.some((p) => p.num === n)) return n;
    return 0;
  };
  BB.uniqueNums = (lineup) => {
    const seen = new Set();
    for (const p of lineup) {
      if (seen.has(p.num)) p.num = BB.freeNum(lineup);
      seen.add(p.num);
    }
    return lineup;
  };
  for (const t of BB.presetTeams) BB.uniqueNums(t.lineup);

  // ---- Edited rosters (team editor), saved in this browser
  const KEY = 'bb.rosters';
  const clone = (x) => JSON.parse(JSON.stringify(x));
  BB.defaultRosters = {};
  for (const t of BB.presetTeams) BB.defaultRosters[t.id] = clone(t.lineup);
  const readEdits = () => {
    try {
      return JSON.parse(BB.store.get(KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  };
  BB.applyRosterEdits = function () {
    const edits = readEdits();
    for (const t of BB.presetTeams) {
      t.lineup = clone(edits[t.id] || BB.defaultRosters[t.id]);
      for (const p of t.lineup) fillGrades(p, t.id); // rosters saved before the new grades existed
      BB.uniqueNums(t.lineup);
    }
  };
  BB.saveRoster = function (teamId, lineup) {
    const edits = readEdits();
    edits[teamId] = lineup;
    BB.store.set(KEY, JSON.stringify(edits));
  };
  BB.resetRoster = function (teamId) {
    const edits = readEdits();
    delete edits[teamId];
    BB.store.set(KEY, JSON.stringify(edits));
    BB.applyRosterEdits();
  };
  BB.FIELD_POS = POS; // positions in the field, first 9 (or 10)
  BB.POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'LC'];
  BB.applyRosterEdits();

  // The first 9 (or 10) players start, in this batting order. Positions: the pitcher first
  // (favourite position P, otherwise someone marked as pitcher), then favourite positions, then the rest.
  // opts (season rotation): { pick: roster indexes who start, in batting order; pitcher: roster index }
  BB.gameLineup = function (team, players, opts) {
    const src = opts && opts.pick ? opts.pick.map((i) => team.lineup[i]) : team.lineup.slice(0, players);
    const lineup = src.map((p) => ({ ...p })); // copies: positions can change in a game
    const free = POS.slice(0, players);
    lineup.forEach((p) => (p.pos = null));
    const take = (p, pos) => {
      p.pos = pos;
      free.splice(free.indexOf(pos), 1);
    };
    const chosen = opts && opts.pitcher !== undefined ? lineup[src.indexOf(team.lineup[opts.pitcher])] : null;
    const pit = chosen || lineup.find((p) => p.fav === 'P') || lineup.find((p) => p.pitcher) || lineup[lineup.length - 1];
    take(pit, 'P');
    for (const p of lineup) if (!p.pos && p.fav && free.includes(p.fav)) take(p, p.fav);
    for (const p of lineup) if (!p.pos) take(p, free[0]);
    return { ...team, lineup, roster: team.lineup.map((p) => ({ ...p })) };
  };
})();
