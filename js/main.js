/* Screens, keyboard, and the game loop that ties rules, drawing and sound together. */
(function () {
  const BB = window.BB;
  const E = BB.Engine;
  const R = BB.Render;
  const Snd = BB.Sound;
  const t = (k, p) => BB.i18n.t(k, p);
  const $ = (id) => document.getElementById(id);
  const rng = Math.random;

  // ---------- Screens
  let screen = 'menu';
  function show(name) {
    screen = name;
    for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== 'screen-' + name;
    renderTexts();
  }

  // ---------- Settings (saved between visits)
  const defaults = { team: 0, opp: 1, innings: 3, batFirst: 'you', players: 9, mercy: 5, difficulty: 'easy', coachPitch: 0, gameMercy: 10, showChance: true };
  let setup = { ...defaults, ...JSON.parse(BB.store.get('bb.setup') || '{}') };
  const saveSetup = () => BB.store.set('bb.setup', JSON.stringify(setup));
  const teams = BB.presetTeams;
  if (setup.team >= teams.length) setup.team = 0;
  if (setup.opp >= teams.length || setup.opp === setup.team) setup.opp = (setup.team + 1) % teams.length;

  // strength as 1-5 stars
  const stars = (tm) => '\u2605'.repeat(Math.round(((tm.rating || 0) + 1) * 2) + 1);
  const SETUP_ROWS = [
    {
      key: 'yourTeam',
      value: () => teams[setup.team].name + ' ' + stars(teams[setup.team]),
      change: (d) => {
        setup.team = (setup.team + d + teams.length) % teams.length;
        if (setup.opp === setup.team) setup.opp = (setup.opp + 1) % teams.length;
      },
    },
    {
      key: 'opponent',
      value: () => teams[setup.opp].name + ' ' + stars(teams[setup.opp]),
      change: (d) => {
        do setup.opp = (setup.opp + d + teams.length) % teams.length;
        while (setup.opp === setup.team);
      },
    },
    { key: 'innings', value: () => String(setup.innings), change: (d) => (setup.innings = Math.min(9, Math.max(1, setup.innings + d))) },
    {
      key: 'batFirst',
      value: () => (setup.batFirst === 'you' ? t('youBatFirst') : t('cpuBatFirst')),
      change: () => (setup.batFirst = setup.batFirst === 'you' ? 'cpu' : 'you'),
    },
    { key: 'players', value: () => String(setup.players), change: () => (setup.players = setup.players === 9 ? 10 : 9) },
    {
      key: 'mercy',
      value: () => (setup.mercy ? String(setup.mercy) : t('noLimit')),
      change: (d) => {
        const opts = [0, 3, 5, 7, 10];
        const i = Math.max(0, opts.indexOf(setup.mercy));
        setup.mercy = opts[(i + d + opts.length) % opts.length];
      },
    },
    {
      key: 'gameMercy',
      value: () => (setup.gameMercy ? t('gmOn', { n: setup.gameMercy }) : t('off')),
      change: () => (setup.gameMercy = setup.gameMercy ? 0 : 10),
    },
    { key: 'showChance', value: () => (setup.showChance === false ? t('hidden') : t('shown')), change: () => (setup.showChance = setup.showChance === false) },
    {
      key: 'coachPitch',
      value: () => (setup.coachPitch === 0 ? t('off') : setup.coachPitch === 1 ? t('cpAlways') : t('cpFrom', { n: setup.coachPitch })),
      change: (d) => {
        const opts = [0, 3, 1];
        const i = Math.max(0, opts.indexOf(setup.coachPitch));
        setup.coachPitch = opts[(i + d + opts.length) % opts.length];
      },
    },
    {
      key: 'difficulty',
      value: () => t(setup.difficulty),
      change: (d) => {
        const opts = ['easy', 'normal', 'hard'];
        setup.difficulty = opts[(opts.indexOf(setup.difficulty) + d + 3) % 3];
      },
    },
    // defense: you decide for the whole team, or you play one fielder (and the computer the others)
    { key: 'defMode', value: () => (setup.defMode === 'one' ? t('defOne') : t('defTeam')), change: () => (setup.defMode = setup.defMode === 'one' ? 'team' : 'one') },
  ];
  let setupRow = 0;

  // ---------- Text on all screens
  function renderTexts() {
    document.documentElement.lang = BB.i18n.getLang();
    document.title = t('title');
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    $('btn-lang').querySelector('.label').textContent = t('language');
    $('btn-sound').querySelector('.label').textContent = t('sound') + ': ' + (Snd.isMuted() ? t('off') : t('on'));
    if (screen === 'setup') renderSetup();
    if (screen === 'game' && game) updateBoard();
    if (screen === 'season') BB.SeasonUI.render();
    if (screen === 'lineup') BB.Lineup.render();
  }

  function renderSetup() {
    const box = $('setup-rows');
    box.innerHTML = '';
    SETUP_ROWS.forEach((row, i) => {
      const div = document.createElement('div');
      div.className = 'setup-row' + (i === setupRow ? ' active' : '');
      div.innerHTML =
        '<span class="setup-label"></span><button class="arrow" data-d="-1">◀</button><span class="setup-value"></span><button class="arrow" data-d="1">▶</button>';
      div.querySelector('.setup-label').textContent = t(row.key);
      div.querySelector('.setup-value').textContent = row.value();
      div.addEventListener('click', (ev) => {
        setupRow = i;
        const d = ev.target.dataset && ev.target.dataset.d;
        if (d) {
          row.change(Number(d));
          saveSetup();
          Snd.click();
        }
        renderSetup();
      });
      box.appendChild(div);
    });
  }

  // ---------- Choices (numbered buttons, keys 1-4)
  let pendingChoice = null;
  function askChoice(options) {
    const bar = $('choices');
    bar.innerHTML = '';
    return new Promise((resolve) => {
      pendingChoice = { options, resolve };
      options.forEach((o, i) => {
        const b = document.createElement('button');
        b.className = 'choice' + (o.hint ? ' hint' : '');
        b.innerHTML = '<span class="key">' + (i + 1) + '</span><span class="label"></span>';
        b.querySelector('.label').textContent = o.label;
        b.addEventListener('click', () => pick(i));
        bar.appendChild(b);
      });
    });
  }
  // A choice during a play: everything on the field freezes until you decide
  async function decide(options) {
    R.freeze(true);
    try {
      return await askChoice(options);
    } finally {
      R.freeze(false);
    }
  }
  function pick(i) {
    if (!pendingChoice || i >= pendingChoice.options.length) return;
    const { options, resolve } = pendingChoice;
    pendingChoice = null;
    $('choices').innerHTML = '';
    Snd.click();
    resolve(options[i].value);
  }
  function cancelChoice() {
    if (pendingChoice) {
      const { resolve } = pendingChoice;
      pendingChoice = null;
      $('choices').innerHTML = '';
      resolve(null);
    }
  }
  function message(text, tip) {
    $('message').textContent = text || '';
    $('tip').textContent = tip || '';
  }

  // ---------- Scoreboard
  function updateBoard() {
    const s = game;
    const cols = Math.max(s.settings.innings, s.inning);
    let html = '<tr><th></th>';
    for (let i = 1; i <= cols; i++) html += '<th>' + i + '</th>';
    html += '<th>' + t('runsLabel') + '</th><th>' + t('hitsLabel') + '</th><th>' + t('errorsLabel') + '</th></tr>';
    for (let tm = 0; tm < 2; tm++) {
      html += '<tr><td class="team" style="--c:' + s.teams[tm].color + ';--a:' + s.teams[tm].accent + '">' + esc(s.teams[tm].short) + (s.human === tm ? '&nbsp;★' : '') + '</td>';
      for (let i = 1; i <= cols; i++) {
        const v = s.lineScore[tm][i - 1];
        const cur = !s.over && i === s.inning && tm === s.half;
        html += '<td' + (cur ? ' class="cur"' : '') + '>' + (v === undefined ? (cur ? '0' : '') : v) + '</td>';
      }
      html += '<td class="tot">' + E.totalRuns(s, tm) + '</td><td>' + E.totalHits(s, tm) + '</td><td>' + s.errors[tm] + '</td></tr>';
    }
    $('linescore').innerHTML = html;
    const dots = (n, max, cls) => Array.from({ length: max }, (_, i) => '<i class="' + cls + (i < n ? ' on' : '') + '"></i>').join('');
    $('count').innerHTML =
      '<span>' + t('balls') + ' ' + dots(s.balls, 3, 'b') + '</span><span>' + t('strikes') + ' ' + dots(s.strikes, 2, 's') + '</span><span>' + t('outs') + ' ' + dots(s.outs, 2, 'o') + '</span>';
    renderBox(s);
    $('inning').textContent = (s.half === 0 ? t('top') : t('bottom')) + ' ' + s.inning + (E.isCoachPitch(s) ? ' · ' + t('coachPitchShort') : '');
    if (!s.over) {
      const b = E.currentBatter(s);
      const lineup = s.teams[E.batTeam(s)].lineup;
      const n = lineup[E.batterAt(s, E.batTeam(s), 1)];
      const ft = E.fieldTeam(s);
      const pi = E.pitcherIdx(s);
      const pp = pi >= 0 ? s.teams[ft].lineup[pi] : null;
      const pc = pi >= 0 && s.pstats[ft][pi] ? s.pstats[ft][pi].pc : 0;
      const pitcherTxt = pp ? ' · ' + t('pitcherLabel') + ': #' + pp.num + ' ' + esc(pp.name) + ' <span class="dim">(' + t('pitchGrades', { hand: E.side(pp, 'throws'), velo: E.grade(pp, 'velo'), ctl: E.grade(pp, 'ctl') }) + ')</span> (<span class="' + (pc >= s.pitchLimit - 10 ? 'pcwarn' : '') + '">' + pc + '/' + s.pitchLimit + '</span>)' : '';
      $('batter').innerHTML = t('atBat') + ': <b>#' + b.player.num + ' ' + esc(b.player.name) + '</b> · ' + t('next') + ': #' + n.num + ' ' + esc(n.name) + pitcherTxt;
    }
  }
  // Lineups with box score (AB, R, H, RBI) beside the field
  function renderBox(s) {
    const bt = E.batTeam(s);
    const cur = s.over ? -1 : E.currentBatter(s).idx;
    const onBase = new Set(s.bases.slice(1).filter((x) => x !== null));
    let html = '';
    for (const tm of [0, 1]) {
      const team = s.teams[tm];
      const box = s.box[tm];
      html += '<table class="box"><caption style="--c:' + team.color + ';--a:' + team.accent + '">' + esc(team.name) + (s.human === tm ? ' \u2605' : '') + '</caption>';
      html += '<tr><th></th><th class="nm">' + t('lineup') + '</th><th></th><th title="' + t('speedTitle') + '">' + t('boxSpd') + '</th><th>' + t('boxAB') + '</th><th>' + t('boxR') + '</th><th>' + t('boxH') + '</th><th>' + t('boxRBI') + '</th></tr>';
      const tot = { ab: 0, r: 0, h: 0, rbi: 0 };
      team.lineup.forEach((p, i) => {
        const b = box[i];
        for (const k in tot) tot[k] += b[k];
        const cls = tm === bt && i === cur ? ' class="up"' : tm === bt && onBase.has(i) ? ' class="on"' : '';
        html += '<tr' + cls + '><td class="n"' + (p.noBat ? ' title="' + t('noBatMark') + '"' : '') + '>' + (p.noBat ? '–' : i + 1) + '</td><td class="nm">#' + p.num + ' ' + esc(p.name) + '</td><td class="ps">' + esc(p.pos) + '</td><td class="sp" title="' + t('speedTitle') + '">' + esc((p.spd || 'C') + ' ' + E.grade(p, 'con') + ' ' + E.grade(p, 'pow') + ' ' + E.grade(p, 'def')) + '</td><td>' + b.ab + '</td><td>' + b.r + '</td><td>' + b.h + '</td><td>' + b.rbi + '</td></tr>';
      });
      const outs = s.subbed ? s.subbed[tm] : [];
      for (const x of outs) {
        html += '<tr class="subout"><td class="n">\u21b3</td><td class="nm">#' + x.player.num + ' ' + esc(x.player.name) + '</td><td class="ps">' + esc(x.player.pos || '') + '</td><td></td><td>' + x.box.ab + '</td><td>' + x.box.r + '</td><td>' + x.box.h + '</td><td>' + x.box.rbi + '</td></tr>';
        for (const k in tot) tot[k] += x.box[k];
      }
      html += '<tr class="tot"><td></td><td class="nm">' + t('total') + '</td><td></td><td></td><td>' + tot.ab + '</td><td>' + tot.r + '</td><td>' + tot.h + '</td><td>' + tot.rbi + '</td></tr></table>';
      // pitching lines of this team
      // everyone who played: players already taken out first, then the current lineup
      const all = (s.subbed ? s.subbed[tm] : []).map((x) => ({ p: x.player, st: x.p, f: x.f, out: true })).concat(team.lineup.map((p, i) => ({ p, st: s.pstats[tm][i], f: s.fstats ? s.fstats[tm][i] : null, out: false })));
      const pit = all.filter((x) => x.st);
      if (pit.length) {
        html += '<table class="box pitching"><tr><th class="nm">' + t('pitchingLabel') + '</th><th>IP</th><th>H</th><th>R</th><th>BB</th><th>K</th><th title="' + t('pcTitle') + '">PC</th><th title="' + t('sbTitle') + '">S-B</th></tr>';
        for (const x of pit) {
          const st = x.st;
          const p = x.p;
          const ip = Math.floor(st.outs / 3) + '.' + (st.outs % 3);
          const now = !x.out && p.pos === 'P' ? ' class="up"' : x.out ? ' class="subout"' : '';
          html += '<tr' + now + '><td class="nm">#' + p.num + ' ' + esc(p.name) + '</td><td>' + ip + '</td><td>' + st.h + '</td><td>' + st.r + '</td><td>' + (st.bb + st.hbp) + '</td><td>' + st.k + '</td><td class="' + (st.pc >= s.pitchLimit - 10 ? 'pcwarn' : '') + '">' + st.pc + '</td><td class="sb">' + st.st + '-' + st.bl + '</td></tr>';
        }
        html += '</table>';
      }
      // fielding: putouts, assists, errors (only players who had a play)
      const fl = all.filter((x) => x.f && (x.f.po || x.f.a || x.f.e));
      if (fl.length) {
        html += '<table class="box pitching"><tr><th class="nm">' + t('fieldingLabel') + '</th><th></th><th title="' + t('poTitle') + '">PO</th><th title="' + t('aTitle') + '">A</th><th title="' + t('errorsTitle') + '">' + t('errorsLabel') + '</th></tr>';
        for (const x of fl) {
          const f = x.f;
          const p = x.p;
          html += '<tr' + (x.out ? ' class="subout"' : '') + '><td class="nm">#' + p.num + ' ' + esc(p.name) + '</td><td class="ps">' + esc(p.pos || '') + '</td><td>' + f.po + '</td><td>' + f.a + '</td><td' + (f.e ? ' class="pcwarn"' : '') + '>' + f.e + '</td></tr>';
        }
        html += '</table>';
      }
    }
    $('sidebar').innerHTML = html;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  // ---------- Game
  let game = null;
  let token = 0;
  let paused = false;
  // ---------- Explain the last play (key X): every play writes down what happened and why
  let curEx = [];
  let lastEx = null;
  let exOpen = false;
  const exAdd = (...lines) => {
    for (const l of lines) if (l && !curEx.includes(l)) curEx.push(l);
  };
  function openExplain() {
    exOpen = true;
    const box = $('explain');
    const lines = lastEx && lastEx.length ? lastEx : [t('exNone')];
    box.innerHTML = '<h2>' + esc(t('exTitle')) + '</h2><ul>' + lines.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
      '<button id="btn-exclose"><span class="key">X</span>' + esc(t('exClose')) + '</button>';
    box.hidden = false;
    $('btn-exclose').addEventListener('click', closeExplain);
  }
  function closeExplain() {
    exOpen = false;
    $('explain').hidden = true;
  }
  function explainPitch(res, pitchTip) {
    const k = res.kind;
    if (k === 'ball') exAdd(t('exBall'));
    else if (k === 'strike') exAdd(t(res.swung ? 'exStrikeSwing' : 'exStrikeCalled'));
    else if (k === 'foul') exAdd(t('exFoul'));
    else if (k === 'walk') exAdd(t('exWalk'));
    else if (k === 'strikeout') exAdd(t(res.foulBunt ? 'exKBunt' : 'exK'), res.foulBunt ? '' : t(res.swung ? 'exStrikeSwing' : 'exStrikeCalled'));
    else if (k === 'hbp') exAdd(t('exHbp'));
    else if (k === 'nocall') exAdd(t('exNoCall'));
    if (pitchTip) exAdd(t('exPitchTip', { tip: pitchTip }));
  }

  let seasonGame = null; // index of the season game being played, or null
  // ---------- Lineup screen: pick starters, batting order, positions and the starting pitcher
  const lastMe = {}; // the player you chose last time, per team
  // mode "one fielder": remember who you are in this game
  function setMe(g, mine) {
    g.me = setup.defMode === 'one' && mine.me ? { team: g.human, name: mine.me } : null;
    if (g.me) lastMe[mine.id] = mine.me;
    g.meStats = { ok: 0, total: 0 };
  }
  let lastPick = null; // the last lineup chosen for a quick game (same team and size: start from it)
  function chooseLineup(team, def, players, opts) {
    show('lineup');
    BB.Lineup.open($('lineup'), { team, lineup: def, players, mePick: setup.defMode === 'one', meName: lastMe[team.id], ...opts });
  }
  function startGame() {
    seasonGame = null;
    const team = teams[setup.team];
    const players = setup.players;
    let def = BB.gameLineup(team, players);
    const names = new Set(team.lineup.map((p) => p.name));
    if (lastPick && lastPick.id === team.id && lastPick.lineup.length === players && lastPick.lineup.every((p) => names.has(p.name))) {
      // the same players again, with today's grades from the roster
      def = { ...team, lineup: lastPick.lineup.map((p) => ({ ...team.lineup.find((x) => x.name === p.name), pos: p.pos })) };
    }
    chooseLineup(team, def, players, {
      onBack: () => show('setup'),
      onDone: (mine) => {
        lastPick = { id: team.id, lineup: mine.lineup };
        startQuickGame(mine);
      },
    });
  }
  function startQuickGame(mine) {
    const players = setup.players;
    const cpu = BB.gameLineup(teams[setup.opp], players);
    const youAway = setup.batFirst === 'you';
    game = E.newGame({
      away: youAway ? mine : cpu,
      home: youAway ? cpu : mine,
      human: youAway ? 0 : 1,
      innings: setup.innings,
      mercy: setup.mercy,
      players,
      difficulty: setup.difficulty,
      coachPitch: setup.coachPitch,
      gameMercy: setup.gameMercy,
    });
    setMe(game, mine);
    runGame();
  }
  function runGame() {
    show('game');
    paused = false;
    $('pause').hidden = true;
    $('subpanel').hidden = true;
    const my = ++token;
    loop(game, my).catch((e) => console.error(e));
  }
  // ---------- Season
  function openSeason() {
    seasonGame = null;
    show('season');
    BB.SeasonUI.open($('season'));
  }
  BB.SeasonUI.onBack = () => show('menu');
  BB.SeasonUI.onPlay = (gi) => {
    const se = BB.SeasonUI.season;
    const g = se.games[gi];
    const myId = se.cfg.myTeam;
    const team = BB.Season.teamById(myId);
    const home = g.h === myId;
    const st = (p) => (se.stats[myId] || {})[p.name];
    const info = (p, kind) => {
      const x = st(p);
      if (kind === 'p') return x && x.p ? t('luPitches', { n: x.p.pc }) : '';
      return x ? t('luInfo', { g: x.gs, avg: BB.Season.avg(x).toFixed(3).replace(/^0/, '') }) : t('luInfo', { g: 0, avg: '.000' });
    };
    chooseLineup(team, BB.Season.lineupFor(se, myId), Math.min(se.cfg.players, team.lineup.length), {
      subtitle: (g.ph === 'rs' ? t('seDay', { n: g.d }) : t(g.ph === 'final' ? 'seFinal' : 'seSemi')) + ': ' + t('sePlay', { opp: BB.Season.teamById(home ? g.a : g.h).name, where: t(home ? 'seHome' : 'seAway') }).replace(/^[^:]*: /, ''),
      info,
      onBack: openSeason,
      onDone: (mine) => {
        game = BB.Season.newGameFor(se, g, home ? 1 : 0, mine);
        setMe(game, mine);
        seasonGame = gi;
        runGame();
      },
    });
  };

  async function guard(my) {
    while ((paused || exOpen) && my === token) await new Promise((r) => setTimeout(r, 100));
    return my === token;
  }

  // mode "one fielder": your position while your team is in the field (null otherwise)
  function mePos(s) {
    if (!s.me || s.me.team !== E.fieldTeam(s)) return null;
    const p = s.teams[s.me.team].lineup.find((x) => x.name === s.me.name);
    return p && !['DH', 'BN'].includes(p.pos) ? p.pos : null;
  }
  function meCount(ok) {
    if (!game || !game.meStats) return;
    game.meStats.total++;
    if (ok) game.meStats.ok++;
  }
  function playerAt(s, pos) {
    const lineup = s.teams[E.fieldTeam(s)].lineup;
    let p = lineup.find((x) => x.pos === pos);
    if (!p && pos === 'RC') p = lineup.find((x) => x.pos === 'CF');
    return p ? pos + ' ' + p.name : pos;
  }

  async function loop(s, my) {
    R.setupHalf(s);
    updateBoard();
    message('');
    // welcome to the home team's ballpark; the organ plays before the first pitch
    const park = s.teams[1].field;
    const welcome = park ? t('welcome', { park: park.name, city: park.city }) : '';
    if (park) R.banner(park.name, '#fff', 2500);
    const intro = Snd.organIntro();
    if (!intro && park) {
      message(welcome);
      await R.wait(1800);
    }
    if (intro) {
      message((welcome ? welcome + '  ' : '') + '\u266b Take me out to the ball game \u266b');
      await new Promise((r) => setTimeout(r, intro + 300)); // real time, like the music
      if (my !== token) return;
      R.banner(t('playBall'), '#ffd166', 1300);
      Snd.say(t('playBall').replace('!', ''));
      message('');
    }
    await R.wait(400);

    while (!s.over) {
      if (!(await guard(my))) return;
      // U10 pitch limit: a new pitcher between batters
      let pick;
      const pOpts = s.human === E.fieldTeam(s) ? E.pitchLimitOptions(s) : null;
      if (pOpts && pOpts.length) {
        // your pitcher has reached the limit: you choose who pitches now
        const L = s.teams[s.human].lineup;
        const cur = L.find((p) => p.pos === 'P');
        R.banner(t('pitchChange'), '#ffd166', 1600);
        message(t('pitchPickPrompt', { old: cur ? cur.name : '', n: s.pitchLimit }));
        const sorted = pOpts.slice().sort((a, b) => (L[b].pitcher ? 1 : 0) - (L[a].pitcher ? 1 : 0));
        pick = await decide(
          sorted.slice(0, 9).map((k) => ({
            label: (L[k].pitcher ? '★ ' : '') + '#' + L[k].num + ' ' + L[k].name + ' (' + L[k].pos + ') · ' + t('pitchGrades', { hand: E.side(L[k], 'throws'), velo: E.grade(L[k], 'velo'), ctl: E.grade(L[k], 'ctl') }),
            value: k,
          }))
        );
        if (pick === null || !(await guard(my))) return;
      }
      const change = E.checkPitchLimit(s, pick);
      if (change) {
        updateBoard();
        R.banner(t('pitchChange'), '#ffd166', 1600);
        message(t('pitchChangeText', { old: change.old.name, n: change.pc, neu: change.neu.name, pos: change.pos }));
        await R.wait(2400);
        if (!(await guard(my))) return;
      }
      R.syncRunners(s);
      R.showBatter(s);
      updateBoard();
      const bt = E.batTeam(s);
      const humanBats = s.human === bt;
      const humanFields = s.human === E.fieldTeam(s);
      const iPitch = humanFields && (!s.me || mePos(s) === 'P');
      curEx = [];

      let approach;
      if (humanBats) {
        const hp = E.currentBatter(s).player;
        message(t('youBat', { name: hp.name, con: E.grade(hp, 'con'), pow: E.grade(hp, 'pow'), spd: E.grade(hp, 'spd'), bats: E.batSide(s, hp) }));
        approach = await askChoice([
          { label: t('swingAway'), value: 'away' },
          { label: t('waitPitch'), value: 'wait' },
          { label: t('buntHit'), value: 'bunt' },
        ]);
        if (approach === null) return;
      } else if (!iPitch || E.isCoachPitch(s)) {
        message(humanFields ? (iPitch ? t('youField') + ' ' : '') + t('cpuThinks') : t('cpuThinks'));
        await R.wait(750);
        approach = E.computerApproach(s, rng);
      } else approach = E.computerApproach(s, rng);
      // the pitcher's choice: you choose when you are in the field (not during coach pitch)
      let plan;
      let pitchTip = '';
      if (iPitch && !E.isCoachPitch(s)) {
        const hp = E.currentBatter(s).player;
        message(t('youPitch', { name: hp.name, con: E.grade(hp, 'con'), pow: E.grade(hp, 'pow'), b: s.balls, st: s.strikes }));
        plan = await askChoice([
          { label: t('pitchStrike'), value: 'strike' },
          { label: t('pitchChase'), value: 'chase' },
        ]);
        if (plan === null) return;
        if (plan === 'chase' && s.balls === 3) pitchTip = t('tipChase3');
        else if (plan === 'strike' && s.strikes === 2 && s.balls < 2) pitchTip = t('tipChase2');
      } else plan = E.computerPitch(s, rng);
      if (!(await guard(my))) return;

      await R.pitch();
      const res = E.pitch(s, approach, rng, plan);

      if (res.kind === 'nocall') {
        Snd.mitt();
        await R.ballToCatcher();
        message(t('noCall'));
        updateBoard();
        await R.wait(600);
      } else if (res.kind === 'ball' || res.kind === 'strike') {
        Snd.mitt();
        await R.ballToCatcher();
        const word = t(res.kind);
        Snd.say(word.replace('!', ''));
        // a strike: did he swing and miss, or let it go by (called strike)?
        const how = res.kind === 'strike' ? ' ' + t(res.swung ? 'swingTag' : 'calledTag') : '';
        R.banner(word + how, res.kind === 'ball' ? '#9fe0ff' : '#ffd166', 900);
        message(res.kind === 'strike' ? t(res.swung ? 'swingStrike' : 'calledStrike') : word, pitchTip);
        updateBoard();
        await R.wait(800);
      } else if (res.kind === 'foul') {
        Snd.crack();
        await R.hit({ hit: { type: 'line' }, landing: E.toXY(140, rng() < 0.5 ? 60 : -60) });
        R.hideBall();
        Snd.say(t('foul').replace('!', ''));
        R.banner(t('foul'), '#fff', 900);
        message(t('foul'));
        updateBoard();
        await R.wait(600);
      } else if (res.kind === 'hbp') {
        await R.ballToBatter();
        Snd.groan();
        Snd.say(t('hbp').replace('!', ''));
        R.banner(t('hbp'), '#9fe0ff', 1300);
        message(t('hbpText'));
        await R.moveRunners(bt, res.moves);
      } else if (res.kind === 'walk' || res.kind === 'strikeout') {
        if (res.kind === 'strikeout') Snd.mitt();
        await R.ballToCatcher();
        const word = t(res.kind);
        Snd.say(word.replace('!', ''));
        const how = res.kind === 'strikeout' ? ' ' + t(res.swung ? 'swingTag' : 'calledTag') : '';
        R.banner(word + how, res.kind === 'walk' ? '#9fe0ff' : '#ff6b6b', 1300);
        message(res.kind === 'strikeout' ? t(res.foulBunt ? 'foulBuntK' : res.swung ? 'swingK' : 'calledK') : word);
        await R.moveRunners(bt, res.moves);
        if (res.kind === 'strikeout' && humanFields) Snd.cheer();
      } else {
        await ballInPlay(s, res, bt, humanFields, my);
        if (my !== token) return;
      }
      if (res.kind !== 'inplay') explainPitch(res, pitchTip);
      lastEx = curEx;

      R.syncRunners(s);
      updateBoard();
      if (res.coachTakesOver && !s.over) {
        // U10 rule: 3 walks / hit batters in a half-inning (innings 1-2): the coach pitches the rest of it
        exAdd(t('exCoachRescue'));
        R.banner(t('coachRescue'), '#ffd166', 1800);
        message(t('coachRescueText'));
        await R.wait(2200);
      }
      const chk = E.checkState(s, rng);
      updateBoard();
      if (chk && chk.halfOver) {
        exAdd(chk.reason === 'mercyGame' ? t('exGameMercy', { n: s.settings.gameMercy, after: s.settings.mercyAfter }) : chk.reason === 'mercy' ? t('exMercy', { n: s.settings.mercy }) : t('exThreeOuts'));
        if (s.over) {
          if (chk.reason === 'mercyGame') {
            R.banner(t('gmBanner'), '#ffd166', 2000);
            message(t('gmText', { n: s.settings.gameMercy }));
            await R.wait(2400);
          }
          break;
        }
        await R.wait(700);
        R.banner(chk.reason === 'mercy' ? t('mercyOver') : t('halfOver'), '#fff', 1500);
        message(chk.reason === 'mercy' ? t('mercyOver') : t('halfOver'));
        await R.wait(1600);
        R.setupHalf(s);
        R.syncRunners(s);
        updateBoard();
        if (chk.subs && chk.subs.length) {
          // the computer brings in bench players for the last innings
          R.banner(t('subsBanner'), '#9fe0ff', 1600);
          message(chk.subs.map((x) => t('subText', { inn: '#' + x.inn.num + ' ' + x.inn.name, out: '#' + x.out.num + ' ' + x.out.name, pos: x.inn.pos })).join(' · '));
          await R.wait(2600);
        }
        if (chk.newExtra) {
          R.banner(t('extraInnings'), '#ffd166', 1800);
          message(t('extraText'));
          await R.wait(2200);
        } else if (chk.extra) {
          message(t('tiebreakRunners'));
          await R.wait(900);
        }
        if (s.settings.coachPitch > 1 && s.inning === s.settings.coachPitch && s.half === 0) {
          R.banner(t('coachPitch') + '!', '#ffd166', 1800);
          message(t('cpStart'));
          await R.wait(2000);
        }
      } else {
        await R.resetFielders();
      }
    }
    if (my !== token) return;
    await R.wait(900);
    gameOver(s);
  }

  const baseName = (b) => t('base' + b);
  // setting "hide chance": the prompts leave out the "Chance: ..." part
  function noChance(text) {
    return setup.showChance === false ? text.replace(/ Chance: [^.]*\./, '') : text;
  }
  function chanceWord(pOut) {
    const safe = 1 - pOut;
    return safe >= 0.65 ? t('chanceGood') : safe >= 0.4 ? t('chance5050') : t('chanceRisky');
  }

  // Mode "one fielder": what is your job on this ball? Returns your pick, where you run and the explanation.
  function roleLabel(v) {
    if (v.startsWith('cover')) return t('roleCover', { base: baseName(Number(v.slice(5))) });
    return t({ field: 'roleField', cut: 'roleCut', backup: 'roleBackup', stay: 'roleStay' }[v]);
  }
  async function askRole(s, play, res, mi, myPos) {
    const cov = play.coverage || { bases: {}, moves: [] };
    const f = play.layout[mi];
    let correct = 'stay';
    if (play.fielder === mi || (play.touch && play.touch.i === mi)) correct = 'field';
    else {
      for (let b = 1; b <= 4; b++) if (cov.bases[b] === mi) correct = 'cover' + b;
      if (correct === 'stay' && cov.cut === mi) correct = 'cut';
      if (correct === 'stay' && cov.moves.some((m) => m.fielder === mi && Math.hypot(m.x - f.x, m.y - f.y) > 15)) correct = 'backup';
    }
    const ball = play.fieldAt || play.landing;
    const ang = res.hit.angle || 0;
    const dir = ang < -15 ? 'L' : ang > 15 ? 'R' : 'C';
    const me = s.teams[s.me.team].lineup.find((x) => x.name === s.me.name);
    R.setHint(ball);
    message(t('meJob', { pos: myPos, num: me.num, name: me.name, type: t('exType_' + res.hit.type), dir: t('exDir_' + dir) }), t('meJobHint'));
    const opts = ['field', 'cover1', 'cover2', 'cover3', 'cover4', 'cut', 'backup', 'stay'].map((v) => ({ label: roleLabel(v), value: v }));
    const pick = await decide(opts);
    R.setHint(null);
    if (pick === null) return null;
    const ok = pick === correct;
    meCount(ok);
    const kind = correct.startsWith('cover') ? 'cover' : correct;
    const base = correct.startsWith('cover') ? baseName(Number(correct.slice(5))) : '';
    const ex = [];
    const spotOf = (v) => {
      if (v === 'field') return { x: ball.x, y: ball.y };
      if (v.startsWith('cover')) return { ...E.BASE_XY[Number(v.slice(5))] };
      if (v === 'cut') return cov.cutSpot ? { ...cov.cutSpot } : { x: (ball.x + E.BASE_XY[2].x) / 2, y: (ball.y + E.BASE_XY[2].y) / 2 };
      if (v === 'backup') {
        const m = cov.moves.filter((x) => x.fielder === mi).pop();
        if (m) return { x: m.x, y: m.y };
        const d = Math.hypot(ball.x - f.x, ball.y - f.y) || 1;
        return { x: f.x + ((ball.x - f.x) * 15) / d, y: f.y + ((ball.y - f.y) * 15) / d };
      }
      return { x: f.x, y: f.y };
    };
    if (ok) ex.push(t('exRoleGood', { role: roleLabel(correct) }), t('exRoleWhy_' + kind, { base }));
    else {
      ex.push(t('exRoleBad', { pick: roleLabel(pick), role: roleLabel(correct) }), t('exRoleWhy_' + kind, { base }));
      if (kind === 'cover') ex.push(t('exRoleMissCover', { base }));
      if (kind === 'cut') ex.push(t('exRoleMissCut'));
    }
    if (game && game.meStats) {
      if (!game.meStats.log) game.meStats.log = [];
      game.meStats.log.push({
        kind: 'role', inn: s.inning, half: s.half, outs: s.outs, on: [1, 2, 3].filter((b) => s.bases[b] !== null),
        pos: myPos, type: t('exType_' + res.hit.type), dir: t('exDir_' + dir), ok, pick: roleLabel(pick), role: roleLabel(correct),
        why: t('exRoleWhy_' + kind, { base }), miss: kind === 'cover' ? t('exRoleMissCover', { base }) : kind === 'cut' ? t('exRoleMissCut') : kind === 'field' ? t('exRoleMissField') : '',
        ball: { x: ball.x, y: ball.y }, from: { x: f.x, y: f.y }, went: spotOf(pick), should: spotOf(correct),
      });
    }
    if (ok) return { pick, ex, move: null, redo: false };
    // where you run instead
    let to = { x: f.x, y: f.y };
    const toward = (p, keep) => {
      const d = Math.hypot(p.x - f.x, p.y - f.y);
      const k = d > keep ? (d - keep) / d : 0;
      return { x: f.x + (p.x - f.x) * k, y: f.y + (p.y - f.y) * k };
    };
    if (pick === 'field') to = toward(ball, 6);
    else if (pick.startsWith('cover')) to = { ...E.BASE_XY[Number(pick.slice(5))] };
    else if (pick === 'cut') to = cov.cutSpot ? { ...cov.cutSpot } : { x: (ball.x + E.BASE_XY[2].x) / 2, y: (ball.y + E.BASE_XY[2].y) / 2 };
    else if (pick === 'backup') {
      const d = Math.hypot(ball.x - f.x, ball.y - f.y);
      to = toward(ball, Math.max(0, d - 15));
    }
    return { pick, ex, move: to, redo: correct === 'field' };
  }
  // your wrong job: your real job stays empty, and you run where you chose
  function applyMe(play, mi) {
    const cov = play.coverage;
    if (!cov || !play.meOverride) return;
    const pick = play.mePick;
    for (let b = 1; b <= 4; b++) if (cov.bases[b] === mi && pick !== 'cover' + b) E.leaveJob(play, b);
    if (cov.cut === mi && pick !== 'cut') E.leaveJob(play, 'cut');
    cov.moves = cov.moves.filter((m) => m.fielder !== mi);
    cov.moves.push({ fielder: mi, x: play.meOverride.x, y: play.meOverride.y });
  }
  // a throw comes to the base you cover: step on it or tag the runner?
  async function askReceive(base, forced) {
    message(t('receiveAsk', { base: baseName(base) }));
    const v = await decide([
      { label: t('recvBase'), value: 'base' },
      { label: t('recvTag'), value: 'tag' },
    ]);
    if (v === null) return null;
    const best = forced ? 'base' : 'tag';
    meCount(v === best);
    if (game && game.meStats) {
      if (!game.meStats.log) game.meStats.log = [];
      const s = game;
      game.meStats.log.push({ kind: 'recv', inn: s.inning, half: s.half, outs: s.outs, on: [1, 2, 3].filter((b) => s.bases[b] !== null), base, ok: v === best, pick: t(v === 'base' ? 'recvBase' : 'recvTag'), role: t(best === 'base' ? 'recvBase' : 'recvTag'), why: t(forced ? 'exRecvBad_force' : 'exRecvBad_tag') });
    }
    exAdd(t('exRecvYou', { pick: t(v === 'base' ? 'recvBase' : 'recvTag') }), v === best ? t('exGood') : t(forced ? 'exRecvBad_force' : 'exRecvBad_tag'));
    return v;
  }

  async function ballInPlay(s, res, bt, humanFields, my) {
    if (res.hit.type === 'bunt') Snd.mitt();
    else Snd.crack();
    const forcedBefore = E.forcedBases(s);
    const basesBefore = s.bases.slice();
    const myPos = humanFields ? mePos(s) : null;
    let play = E.ballInPlay(s, res.hit, rng, myPos ? { protect: myPos } : undefined);
    const humanBats = s.human === bt;
    const lineup = s.teams[bt].lineup;
    // Mode "one fielder": first you choose your own job on this ball (the game waits)
    let mi = -1;
    const roleEx = [];
    if (myPos && ['grounder', 'hit', 'caught'].includes(play.type)) {
      mi = play.layout.findIndex((f) => f.pos === myPos);
      if (mi >= 0) {
        const r = await askRole(s, play, res, mi, myPos);
        if (r === null || my !== token) return;
        if (r.redo) {
          // you did not go for the ball: a teammate has to get it (farther away, more time)
          const home = play.layout[mi];
          play = E.ballInPlay(s, res.hit, rng, { absent: myPos, protect: myPos });
          play.layout[mi] = home;
        }
        play.meOverride = r.move;
        play.mePick = r.pick;
        applyMe(play, mi);
        roleEx.push(...r.ex);
        if (r.redo) roleEx.push(t('exRoleMissField'));
      }
    }
    const humanBall = humanFields && (!myPos || (mi >= 0 && play.fielder === mi));
    {
      const dir = (res.hit.angle || 0) < -15 ? 'L' : (res.hit.angle || 0) > 15 ? 'R' : 'C';
      const who = play.fielder >= 0 && play.type !== 'hr' ? playerAt(s, play.layout[play.fielder].pos) : '';
      if (play.type === 'foul') {
        // explained after the animation
      } else if (play.type === 'hr') exAdd(t('exHrText'));
      else {
        const first = play.touch && play.touch.i !== play.fielder ? playerAt(s, play.layout[play.touch.i].pos) : '';
        exAdd(t('exHit', { type: t('exType_' + res.hit.type), dir: t('exDir_' + dir), who: first || who }));
        if (first) exAdd(t('exTouchThen', { first, who }));
      }
      if (play.type === 'caught') {
        exAdd(play.dropped ? t('exDropped') : play.foul ? t('exFoulCaught') : t('exCaught'));
        if (play.infieldFly) exAdd(t('exIFF'));
        if (!play.dropped && s.outs < 2 && (s.bases[1] !== null || s.bases[2] !== null || s.bases[3] !== null)) exAdd(t('exTagUp'));
      } else if (play.type === 'hit' && ['fly', 'line', 'pop'].includes(res.hit.type)) exAdd(t('exNotCaught'));
      else if (play.type === 'grounder') {
        const names = forcedBefore.filter((b) => b >= 2 && basesBefore[b - 1] !== null).map((b) => lineup[basesBefore[b - 1]].name);
        exAdd(names.length ? t(names.length === 1 ? 'exForced1' : 'exForced', { names: joinNames(names) }) : t('exForcedBatterOnly'));
      }
    }
    for (const x of roleEx) exAdd(x);
    message(res.hit.type === 'bunt' ? t('bunted') : t('inPlay'));

    // Everyone moves at once: ball to the fielder, infielders to their bases, runners start running
    R.startPlay(s);
    const ms = play.time * R.TIME;
    const running = [];
    if (play.type === 'hit') {
      const holdable = humanBats && play.holdOpts ? new Set(play.holdOpts.map((o) => o.runner)) : new Set();
      for (const m of play.plan) {
        const planFeet = (m.to - m.from) * 90;
        const isCand = play.send && play.send.runner === m.runner;
        // your runners who may stop are shown where they really are when you decide (at least rounding the base they must take)
        const cap = holdable.has(m.runner) ? Math.max((m.min - m.from) * 90 + 12, planFeet) : isCand ? planFeet + 12 : planFeet; // the lead runner rounds the base
        running.push({ runner: m.runner, d: E.runnerProgress(play, m.from, cap, E.runnerV(s, m.runner)) });
      }
    } else if (play.type === 'grounder') {
      const forced = play.decision.forced;
      running.push({ runner: play.batter, d: E.runnerProgress(play, 0, 78, E.runnerV(s, play.batter)) });
      for (let b = 1; b <= 3; b++) {
        if (s.bases[b] !== null && forced.includes(b + 1)) running.push({ runner: s.bases[b], d: E.runnerProgress(play, b, 78, E.runnerV(s, s.bases[b])) });
      }
    } else if (play.type === 'caught') {
      running.push({ runner: play.batter, d: E.runnerProgress(play, 0, 60, E.runnerV(s, play.batter)) });
      // the runners take a few steps off the base while the ball is in the air
      for (let b = 1; b <= 3; b++) if (s.bases[b] !== null) running.push({ runner: s.bases[b], d: play.leadOff || 0 });
    }
    if (play.touch) play.touch.label = t('errorWord');
    if (play.fairKind) {
      play.fairLabel = t('fairWord');
      play.fairText = t(play.fairKind === 'pastBase' ? 'fairPastBase' : 'fairCameBack', { base: baseName(play.fairBase) });
      exAdd(play.fairText, t('exFoulRuleGround'));
    }
    // a fly ball or line drive that drops in: make it clear that nobody caught it
    if (play.type === 'hit' && ['fly', 'line', 'pop'].includes(res.hit.type)) play.dropLabel = t('noCatch');
    if (play.infieldFly) {
      // the umpire calls it while the ball is still in the air
      R.banner(t('infieldFly'), '#ffd166', 1400);
      Snd.say(t('infieldFly').replace(/!/g, ''));
    }
    R.applyCoverage(play.coverage); // fielders head to their jobs (may still be on the way at a decision)
    const runP = R.runnersTo(bt, running, ms);
    await R.hit(play);
    await runP;
    if (my !== token) return;

    // a runner will stand on second or third: the catcher goes back to home plate
    if (play.type === 'hit' && play.plan && play.plan.some((m) => m.to >= 2 && m.to < 4)) R.catcherHome();

    if (play.type === 'foul') {
      E.resolvePlay(s, play, {}, rng);
      R.hideBall();
      Snd.say(t('foul').replace('!', ''));
      R.banner(t('foul'), '#fff', 1100);
      const who = play.fielder >= 0 ? playerAt(s, play.layout[play.fielder].pos) : '';
      const txt = t('foulText_' + play.foulKind, { pos: who, base: baseName(play.foulBase) });
      message(txt);
      exAdd(txt, t('exFoulStrike'), t(play.hit.type === 'ground' ? 'exFoulRuleGround' : 'exFoulRuleAir'));
      if (play.foulError) exAdd(t('exError'));
      updateBoard();
      await R.wait(1100);
      return;
    }

    // Caught: every runner has to go back and touch the base (tag up); a slow one is doubled off
    if (play.type === 'caught' && !play.dropped && s.outs < 2) {
      const back = [];
      for (let b = 1; b <= 3; b++) if (s.bases[b] !== null) back.push(b);
      if (back.length) {
        message(play.infieldFly ? t('infieldFlyText') : t('tagBack'));
        const cov = play.coverage || { bases: {} };
        const jobs = back.map((b) => R.runnersTo(bt, [{ runner: s.bases[b], d: 0 }], b === play.doubledOff ? 750 : 420));
        if (play.doubledOff) jobs.push(R.throwTo(play.doubledOff, null, cov.bases[play.doubledOff]).then(() => Snd.mitt()));
        await Promise.all(jobs);
        if (my !== token) return;
      }
    }

    const choices = {};
    let tip = '';

    // Infield grounder: where to throw
    if (play.type === 'grounder') {
      const d = play.decision;
      const baseOf = (o) => (typeof o === 'string' && o[0] === 's' ? Number(o.slice(1)) : typeof o === 'string' && o[0] === 't' ? Number(o.slice(1)) + 1 : o);
      const tagLabel = (b) => {
        const p = lineup[s.bases[b]];
        return t('tagRunner', { num: p ? p.num : '', name: p ? p.name : '' });
      };
      message(t('fieldBall', { pos: playerAt(s, R.fielderPos(play.fielder)) }));
      const opts = d.options.map((o) => ({
        label: o === 'hold' ? t('holdBall') : typeof o === 'string' && o[0] === 't' ? tagLabel(Number(o.slice(1))) : typeof o === 'string' && o[0] === 's' ? t('stepOn', { base: baseName(Number(o.slice(1))) }) : t('throwTo', { base: baseName(o) }),
        value: o,
      }));
      if (humanBall) {
        choices.throwTo = await decide(opts);
        if (choices.throwTo === null || my !== token) return;
        if (choices.throwTo !== d.best && choices.throwTo !== play.forgot) {
          if (choices.throwTo === 'hold') tip = t('tipHoldBad');
          else if (baseOf(choices.throwTo) === baseOf(d.best)) tip = t(play.selfFaster ? 'tipSelfFaster' : 'tipThrowFaster');
          else tip = infieldTip(d, baseOf(choices.throwTo));
        }
      } else {
        await R.wait(600);
        choices.throwTo = E.computerPick(s, d, rng);
        // the throw comes to you at your base
        if (mi >= 0 && typeof choices.throwTo === 'number' && play.coverage && play.coverage.bases[choices.throwTo] === mi) {
          const v = await askReceive(choices.throwTo, d.forced.includes(choices.throwTo));
          if (v === null || my !== token) return;
          choices.receive = v;
        }
      }
      // a lead out at another base with fewer than 2 outs: ask about the relay to first for the double play
      const dpPossible = choices.throwTo !== 'hold' && baseOf(choices.throwTo) !== 1 && s.outs < 2 && play.hit.type !== 'bunt' && !play.forgot;
      if (dpPossible && (humanBall || choices.receive !== undefined)) {
        message(t('dpAsk'));
        const goDp = await decide([
          { label: t('dpYes'), value: true },
          { label: t('dpNo'), value: false },
        ]);
        if (goDp === null || my !== token) return;
        choices.dp = goDp;
        if (!goDp && !tip) tip = t('tipDp');
      }
      const lab = (o) => (opts.find((x) => x.value === o) || { label: String(o) }).label;
      exAdd(t(humanBall ? 'exChoiceYou' : 'exChoiceCpu', { choice: lab(choices.throwTo) }));
      if (choices.throwTo === d.best || choices.throwTo === play.forgot) exAdd(t('exGood'));
      else {
        const why = tip || (choices.throwTo === 'hold' ? t('tipHoldBad') : baseOf(choices.throwTo) === baseOf(d.best) ? t(play.selfFaster ? 'tipSelfFaster' : 'tipThrowFaster') : infieldTip(d, baseOf(choices.throwTo)));
        exAdd(t('exBest', { best: lab(d.best) }), why ? t('exWhy', { tip: tipText(why) }) : '');
      }
    }

    const relayLabel = (o) => (o === 'cut' ? t('cutoff') : t('throwTo', { base: baseName(o) }));
    const relayOpts = () => play.relay.options.map((o) => ({ label: relayLabel(o), value: o }));
    // A hit: you decide how far each of your runners goes (lead runner first)
    if (play.type === 'hit' && humanBats && play.holdOpts && play.holdOpts.length) {
      const holds = {};
      let aheadTo = 5;
      for (const m of play.plan) {
        const o = play.holdOpts.find((x) => x.runner === m.runner);
        if (!o) {
          aheadTo = holds[m.runner] !== undefined ? holds[m.runner] : m.to;
          continue;
        }
        const maxTo = Math.min(o.to, aheadTo >= 4 ? 4 : aheadTo - 1);
        if (maxTo <= o.min) {
          holds[m.runner] = o.min;
          aheadTo = o.min;
          continue;
        }
        const runner = lineup[m.runner];
        message(t(m.from === 0 ? 'howFarBatter' : 'howFar', { num: runner.num, name: runner.name, from: baseName(m.from) }), t('howFarHint', { base: baseName(maxTo) }));
        const opts = [];
        for (let b = o.min; b <= maxTo; b++) opts.push({ label: b === 4 ? t('goHome') : b === o.min ? t('stopAt', { base: baseName(b) }) : t('goTo', { base: baseName(b) }), value: b });
        const pick = await decide(opts);
        if (pick === null || my !== token) return;
        holds[m.runner] = pick;
        aheadTo = pick;
      }
      E.applyHolds(s, play, holds, rng);
      for (const o of play.holdOpts) {
        const got = holds[o.runner];
        if (got === undefined) continue;
        const name = lineup[o.runner].name;
        exAdd(got < o.to ? t('exHold', { name, base: baseName(got), auto: baseName(o.to) }) : t('exHoldGood', { name, base: baseName(got) }));
      }
      // the runners go on to where you sent them
      const go = play.plan.filter((m) => holds[m.runner] !== undefined && m.to > m.min).map((m) => ({ runner: m.runner, d: (m.to - m.from) * 90 }));
      if (go.length) await R.runnersRun(bt, go);
      if (my !== token) return;
    }
    const sd = play.send;
    const sendPrompt = () => {
      const runner = lineup[sd.runner];
      return noChance(t(sd.kind === 'tag' ? 'tagPrompt' : 'sendPrompt', { num: runner.num, name: runner.name, base: baseName(sd.to), chance: chanceWord(sd.pOut) }));
    };
    const runnerTakesOff = () => R.runnersRun(bt, [{ runner: sd.runner, d: (sd.at - sd.from) * 90 + 25 }]);

    if (play.type === 'caught' && play.tags) {
      // Caught in the outfield: each runner may tag up and run to the next base (lead runner first)
      const picks = [];
      for (const g of play.tags) {
        if (E.validTags(s, play, picks.concat(g.from)).length !== picks.length + 1) continue; // the base ahead stays taken
        let go;
        if (humanBats) {
          const runner = lineup[g.runner];
          message(noChance(t('tagPrompt', { num: runner.num, name: runner.name, from: baseName(g.from), base: baseName(g.to), chance: chanceWord(g.pOut) })));
          go = await decide([
            { label: t('go'), value: true },
            { label: t('stay'), value: false },
          ]);
          if (go === null || my !== token) return;
        } else go = E.computerSend(s, g, rng);
        if (go) picks.push(g.from);
      }
      choices.tags = picks;
      const going = E.validTags(s, play, picks);
      if (going.length) {
        message(going.length === 1 ? t('runnerRuns', { base: baseName(going[0].to) }) : t('runnersTag'));
        await R.runnersTo(bt, going.map((g) => ({ runner: g.runner, d: 20 })), 300);
        const opts = play.relay.options.filter((o) => o === 'cut' || going.some((g) => g.to === o));
        const best = going[0].pOut >= 0.4 || !opts.includes('cut') ? going[0].to : 'cut';
        if (humanBall) {
          message(t('tagThrow'));
          choices.relay = await decide(opts.map((o) => ({ label: relayLabel(o), value: o })));
          if (choices.relay === null || my !== token) return;
          if (choices.relay !== best) tip = best === 'cut' ? t('tipCutoff') : t('tipThrowAhead');
        } else {
          await R.wait(500);
          choices.relay = E.computerPick(s, { options: opts, best }, rng);
        }
      } else if (humanBats || humanFields) message(t('runnerStays'));
    } else if (play.type === 'hit' && humanBall) {
      // You have the ball: choose where it goes. The computer runner reads your throw.
      message(t('hitField', { pos: playerAt(s, R.fielderPos(play.fielder)) }));
      choices.relay = await decide(relayOpts());
      if (choices.relay === null || my !== token) return;
      if (choices.relay !== play.relay.best) tip = sd && play.relay.best === 'cut' ? t('tipCutoff') : sd ? t('tipThrowAhead') : t('tipLead');
      if (sd) {
        choices.send = E.computerSend(s, sd, rng, choices.relay);
        if (choices.send) await runnerTakesOff();
      }
    } else if (sd) {
      // A runner could try for one more base: the batting side decides, then the fielding side throws
      if (humanBats) {
        message(sendPrompt());
        choices.send = await decide([
          { label: t('go'), value: true },
          { label: t('stay'), value: false },
        ]);
        if (choices.send === null || my !== token) return;
      } else {
        choices.send = E.computerSend(s, sd, rng);
      }
      if (choices.send) {
        message(t(humanBall ? 'runnerGoing' : 'runnerRuns', { base: baseName(sd.to) }));
        await runnerTakesOff();
        if (humanBall) {
          choices.relay = await decide(relayOpts());
          if (choices.relay === null || my !== token) return;
          if (choices.relay !== play.relay.best) tip = play.relay.best === 'cut' ? t('tipCutoff') : t('tipThrowAhead');
        } else {
          await R.wait(500);
          choices.relay = E.computerPick(s, play.relay, rng);
        }
      } else {
        if (humanBats || humanFields) message(t('runnerStays'));
        if (play.type === 'hit') choices.relay = play.relay.options.includes('cut') ? 'cut' : play.target;
      }
    } else if (play.type === 'hit') {
      choices.relay = play.relay.best;
    }

    // if the throw goes somewhere else than expected, the infielders shift (new cut-off line)
    if ((play.type === 'hit' || play.type === 'caught') && choices.relay !== undefined && choices.relay !== 'cut' && choices.relay !== play.target) {
      play.coverage = E.coverage(s, play, choices.relay);
      E.applyForgot(play);
      if (mi >= 0) applyMe(play, mi);
      R.applyCoverage(play.coverage, { react: 0, min: 200 });
    }
    // the throw comes to you at your base
    if (mi >= 0 && !humanBall && typeof choices.relay === 'number' && play.coverage && play.coverage.bases[choices.relay] === mi) {
      const coming = (sd && choices.send && sd.to === choices.relay) || (play.type === 'caught' && choices.tags && E.validTags(s, play, choices.tags).some((g) => g.to === choices.relay));
      if (coming) {
        const v = await askReceive(choices.relay, false);
        if (v === null || my !== token) return;
        choices.receive = v;
      }
    }

    if (sd && choices.send !== undefined) {
      const name = lineup[sd.runner].name;
      exAdd(t(choices.send ? 'exSend' : 'exSendNo', { name, base: baseName(sd.to), pct: Math.round(sd.pOut * 100) }));
    }
    if (play.type === 'caught' && play.tags && choices.tags) {
      for (const g of E.validTags(s, play, choices.tags)) exAdd(t('exTagGo', { name: lineup[g.runner].name, base: baseName(g.to), pct: Math.round(g.pOut * 100) }));
    }
    if (choices.relay !== undefined && (humanBall || choices.send) && play.relay) {
      const best = play.type === 'caught' && choices.tags && choices.tags.length ? null : play.relay.best;
      exAdd(t(humanBall ? 'exChoiceYou' : 'exChoiceCpu', { choice: relayLabel(choices.relay) }));
      if (best !== null && best !== undefined) {
        if (choices.relay === best) exAdd(t('exGood'));
        else exAdd(t('exBest', { best: relayLabel(best) }), tip ? t('exWhy', { tip: tipText(tip) }) : '');
      } else if (tip) exAdd(t('exWhy', { tip: tipText(tip) }));
    }
    const out = E.resolvePlay(s, play, choices, rng);
    if (choices.dp === false && out.outBase) exAdd(t('exDpNo'));
    else if (choices.dp && out.dp) exAdd(t('exDpYes'));
    else if (choices.dp && out.outBase) exAdd(t('exDpLate'));

    let called = false;
    const callOut = () => {
      called = true;
      R.banner(t('out'), '#ff6b6b', 1100);
      Snd.say(t('out').replace(/!/g, ''));
    };
    // Animate the throw(s) together with the runners finishing their run
    const cutSpot = play.coverage && play.coverage.cutSpot;
    let throws;
    if (play.type === 'grounder') {
      throws = (async () => {
        const cov = play.coverage || { bases: {} };
        if (choices.throwTo === 'hold') return;
        if (out.safeWhy === 'beatThrow' || out.safeWhy === 'close') await R.wait(out.safeWhy === 'close' ? 150 : 450); // the runner is there first
        if (out.tagRun) {
          await R.tagAt(play.tagSpot[out.tagRun], play.fielder);
          Snd.mitt();
          if (out.safeWhy !== 'missedTag') callOut();
          if (out.dp) {
            await R.throwTo(1, null, cov.bases[1]);
            Snd.mitt();
            callOut();
          }
          return;
        }
        if (out.selfRun) await R.carryTo(out.throwTo, play.fielder);
        else await R.throwTo(out.throwTo, null, cov.bases[out.throwTo]);
        if (out.overthrow) {
          await R.overthrow(out.overthrow);
          return;
        }
        Snd.mitt();
        // force out: the umpire calls it the moment the ball is in the glove, not when the runner arrives
        if (out.outBase && out.outBase === out.throwTo) callOut();
        if (out.dp) {
          await R.throwTo(1, null, cov.bases[1]);
          Snd.mitt();
          callOut();
        } else if (choices.dp && out.outBase && out.outBase === out.throwTo) {
          await R.throwTo(1, null, cov.bases[1]); // the relay is too late
          Snd.mitt();
        }
      })();
    } else if (play.type === 'hr') {
      throws = Promise.resolve();
    } else if (play.type === 'caught' && out.error === 'drop') {
      throws = R.dropBall();
    } else if (out.throwTo !== null && out.throwTo !== undefined) {
      const attemptTo = play.send && choices.send ? play.send.to : null;
      throws = (async () => {
        if (out.throwTo === 'cut') {
          const cov = play.coverage || { bases: {} };
          await R.throwTo('cut', cutSpot, cov.cut);
          Snd.mitt();
          if (attemptTo && !out.cutHeld) await R.throwTo(attemptTo, null, cov.bases[attemptTo]); // relay on to the base
        } else await R.throwTo(out.throwTo, null, (play.coverage || { bases: {} }).bases[out.throwTo]);
        if (out.overthrow) await R.overthrow(out.overthrow);
        else Snd.mitt();
      })();
    } else {
      throws = Promise.resolve();
    }
    if (play.type === 'grounder' && out.outBase) {
      // a force/tag out: the ball gets there first, then the runner arrives
      await throws;
      await R.moveRunners(bt, out.moves);
    } else await Promise.all([throws, R.moveRunners(bt, out.moves, play.type === 'hr')]);
    R.hideBall();
    if (s.bases[2] !== null || s.bases[3] !== null) R.catcherHome();

    const RESULT = {
      hr: ['homeRun', '#ffd166'],
      caught: ['caught', '#ff6b6b'],
      out: ['out', '#ff6b6b'],
      dp: ['doublePlay', '#ff6b6b'],
      safe: ['safe', '#7ee08a'],
      wrongBase: ['safe', '#7ee08a'],
      single: ['single', '#7ee08a'],
      double: ['double', '#7ee08a'],
      triple: ['triple', '#7ee08a'],
      thrownOut: ['thrownOut', '#ff6b6b'],
      safeExtra: ['safe', '#7ee08a'],
      sacFly: ['sacFly', '#7ee08a'],
      buntHit: ['buntHitResult', '#7ee08a'],
      sacBunt: ['sacBunt', '#ffd166'],
      tagOut: ['doublePlay', '#ff6b6b'],
      infieldFly: ['infieldFly', '#ff6b6b'],
      tagAdvance: ['caught', '#ff6b6b'],
      doubledOff: ['doublePlay', '#ff6b6b'],
      errThrow: ['errorWord', '#7ee08a'],
      errDrop: ['errorWord', '#7ee08a'],
      errFumble: ['errorWord', '#7ee08a'],
      uncovered: ['safe', '#7ee08a'],
      held: ['safe', '#7ee08a'],
    };
    let [key, color] = RESULT[out.result];
    const batMove = (out.moves || []).find((m) => m.from === 0);
    const cleanIP = play.type === 'hit' && batMove && !batMove.out && batMove.to >= 4 && !out.error && !out.uncovered && !out.overthrow;
    if (cleanIP) [key, color] = ['insideHR', '#ffd166'];
    const word = t(key);
    if (!(called && out.result === 'out')) {
      R.banner(word, color, 1500);
      Snd.say(word.replace(/!/g, ''));
    }
    const LONG = { wrongBase: 'wrongBase', safeExtra: 'safeExtra', tagOut: 'tagOut', infieldFly: 'infieldFlyText', errThrow: 'errThrowText', errDrop: 'errDropText', errFumble: 'errFumbleText' };
    let text = LONG[out.result] ? t(LONG[out.result]) : word;
    if (play.foul && out.result === 'caught') text = t('foulCaught');
    if (play.type === 'grounder' && out.result === 'safe' && out.safeWhy && out.safeWhy !== 'bunt') {
      const b = out.throwTo;
      const rm = (out.moves || []).find((m) => (b === 1 ? m.from === 0 : m.from === b - 1));
      const recv = play.coverage && play.coverage.bases[b] >= 0 && !out.selfRun ? play.coverage.bases[b] : play.fielder;
      const sp = { name: rm ? lineup[rm.runner].name : '', base: baseName(b), pos: playerAt(s, play.layout[recv].pos) };
      text = word + ' ' + t('safeWhy_' + out.safeWhy, sp);
      exAdd(t('exSafe_' + out.safeWhy));
    }
    const tagged = play.type === 'grounder' && (out.moves || []).find((m) => m.tagged);
    if (tagged) {
      const nm = lineup[tagged.runner].name;
      text = word + ' ' + t('tagRunnerOut', { name: nm, pos: playerAt(s, play.layout[play.fielder].pos) });
      exAdd(t('exTagRunner', { name: nm, base: baseName(tagged.from + 1) }));
    }
    if (out.result === 'tagOut') text = t('tagOut', { base: baseName(out.outAt) });
    else if (out.result === 'doubledOff') text = t('doubledOffText', { base: baseName(out.outAt) });
    else if (out.result === 'tagAdvance') text = t('tagAdvanceText');
    if (out.result === 'infieldFly' && out.error) text += ' ' + t('errDropIF');
    else if (out.error === 'misplay') text += ' ' + t('errMisplayText');
    // only worth saying when somebody was on base
    if (play.type === 'hit' && play.dropLabel && !out.error && basesBefore.slice(1).some((r) => r !== null)) text += ' ' + t('noCatchText');
    if (out.result === 'held') text = t('heldText', { base: baseName(play.forgot || 1) });
    if (out.uncovered) {
      text = (out.result === 'uncovered' ? '' : text + ' ') + t('uncoveredText', { base: baseName(out.uncovered) });
      if (humanBall) tip = t('tipUncovered');
    } else if (out.overthrow && play.type === 'hit') text += ' ' + t('errOverthrowText');
    if (out.cutHeld) {
      text += ' ' + t('cutHeldText', { base: baseName(out.cutHeld) });
      if (humanBall && !tip) tip = t('tipUncovered');
    }
    // a hit: say what really happened to every runner (extra bases, outs, inside-the-park home run)
    if (play.type === 'hit' && out.result !== 'errFumble') {
      let extra = text;
      for (const pre of [t('safeExtra'), word]) {
        if (extra.startsWith(pre)) {
          extra = extra.slice(pre.length).trim();
          break;
        }
      }
      text = describeHit(play, out, lineup, cleanIP) + (extra ? ' ' + extra : '');
    }
    if (play.fairText) text = play.fairText + ' ' + text;
    if (out.runs) {
      const names = (out.moves || []).filter((m) => !m.out && m.to >= 4).map((m) => lineup[m.runner].name);
      if (names.length && !(cleanIP && names.length === 1)) text += ' ' + t(names.length === 1 ? 'scored1' : 'scoredN', { names: joinNames(names) });
      text += ' ' + (out.runs === 1 ? t('runs1') : t('runsN', { n: out.runs }));
    }
    if ((out.moves || []).some((m) => m.capped)) text += ' ' + t('mercyCapText', { n: s.settings.mercy });
    message(text.replace(/\.\.(?!\.)/g, '.'), tip);
    explainResult(play, out, lineup, forcedBefore, text.replace(/\.\.(?!\.)/g, '.'), tip);
    updateBoard();

    const goodForBatter = out.runs > 0 || ['hr', 'single', 'double', 'triple', 'safe', 'wrongBase', 'safeExtra', 'sacFly', 'buntHit', 'sacBunt', 'errThrow', 'errDrop', 'errFumble', 'uncovered', 'held'].includes(out.result);
    if ((humanBats && goodForBatter) || (humanFields && !goodForBatter)) Snd.cheer();
    else if (s.human !== null) Snd.groan();
    await R.wait(out.result === 'hr' ? 1800 : 1300);
    if (my !== token) return;
    await circlePhase(s, play, out, bt, humanBall, humanBats, lineup, my);
  }

  const tipText = (x) => String(x).replace(/^(Tipp|Tip):\s*/, '');
  // why each runner is out, why runs count or not
  function explainResult(play, out, lineup, forcedBefore, text, tip) {
    exAdd(t('exWhat', { text }));
    for (const m of out.moves || []) {
      if (!m.out) continue;
      const name = lineup[m.runner].name;
      if (play.type === 'caught' && m.from === 0) continue; // the catch, explained above
      if (out.result === 'doubledOff' || out.result === 'infieldFly') {
        if (m.from > 0) exAdd(t('exDoubledOff', { name, base: baseName(m.from) }));
      } else if (play.type === 'grounder') {
        if (m.from === 0) exAdd(t('exBatterOut1'));
        else if (forcedBefore.includes(m.to)) exAdd(t('exForceOut', { name, base: baseName(m.to) }));
        else exAdd(t('exTagOut', { name, base: baseName(m.to) }));
      } else exAdd(t('exThrownOut', { name, base: baseName(m.to) }));
    }
    const crossed = (out.moves || []).filter((m) => !m.out && m.to >= 4);
    const capped = (out.moves || []).filter((m) => m.capped);
    if (play.type !== 'hr' && out.runs > 0) exAdd(t(out.runs === 1 ? 'exRunCounts' : 'exRunCountsN', { name: joinNames(crossed.slice(0, out.runs).map((m) => lineup[m.runner].name)) }));
    if (crossed.length > out.runs && !capped.length) exAdd(t(play.type === 'grounder' ? 'exRunNoForce' : 'exRunNoTag'));
    for (const m of capped) exAdd(t('exRunCap', { name: lineup[m.runner].name, n: game.settings.mercy }));
    if (out.uncovered) exAdd(t('exUncovered', { base: baseName(out.uncovered) }));
    else if (out.result === 'infieldFly') exAdd(t('exScoreIFF'));
    else if (out.error) exAdd(t('exError'));
    // how the scorer writes it down
    if (play.type === 'grounder' && out.result === 'safe' && out.hitCredit) exAdd(t('exScoreInfieldHit'));
    else if (play.type === 'grounder' && ['safe', 'wrongBase', 'held'].includes(out.result) && !out.error) exAdd(t('exScoreFC'));
    if ((out.result === 'sacFly' || (play.type === 'caught' && out.runs > 0)) && !out.error) exAdd(t('exScoreSacFly'));
    if (tip) exAdd(t('exWhy', { tip: tipText(tip) }));
  }

  function joinNames(names) {
    return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' ' + t('andWord') + ' ' + names[names.length - 1];
  }
  // the end-of-play text for a hit, from where every runner really ended up
  function describeHit(play, out, lineup, cleanIP) {
    const hb = out.hitBases || play.bases || 1;
    const hitWord = t(hb === 1 ? 'single' : hb === 2 ? 'double' : 'triple').replace(/!/g, '');
    const parts = [t('hitBy', { hit: hitWord, name: lineup[play.batter].name })];
    const moves = (out.moves || []).slice().sort((a, b) => b.from - a.from);
    for (const m of moves) {
      const name = lineup[m.runner].name;
      if (m.out) parts.push(t('runnerOutAt', { name, base: baseName(Math.min(4, Math.max(m.to, m.from + 1))) }));
      else if (m.from === 0) {
        if (m.to >= 4) parts.push(t(cleanIP ? 'batterHomeIP' : 'batterHome', { name }));
        else if (m.to > hb) parts.push(t('batterExtra', { name, base: baseName(m.to) }));
      } else if (m.to < 4 && m.to > m.from + hb) parts.push(t('runnerExtra', { name, from: baseName(m.from), base: baseName(m.to) }));
    }
    return parts.join(' ').replace(/\.\./g, '.');
  }

  // U10 rule: the play ends when the ball is back in the pitcher's circle
  async function circlePhase(s, play, out, bt, humanFields, humanBats, lineup, my) {
    const info = E.circleInfo(s, play, out);
    if (!info) return;
    // runners now measure from the base they stand on
    R.syncRunners(s);
    R.startPlay(s);
    const c = info.cand;
    let go = false;
    let throwChoice = 'circle';
    let tip = '';
    if (c) {
      const runner = lineup[c.runner];
      if (humanBats) {
        message(noChance(t('circlePrompt', { num: runner.num, name: runner.name, base: baseName(c.to), chance: chanceWord(c.pOut) })), setup.showChance === false ? '' : c.viaCircle ? t('circleHintGo') : t('circleHintBack'));
        go = await decide([
          { label: t('go'), value: true },
          { label: t('stay'), value: false },
        ]);
        if (go === null || my !== token) return;
      } else go = E.computerCircleGo(s, c, rng);
      if (go) {
        message(t('circleRuns', { num: runner.num, name: runner.name, base: baseName(c.to) }));
        await R.runnersTo(bt, [{ runner: c.runner, d: 30 }], 400);
        const best = c.pOut >= 0.5 ? c.to : 'circle';
        const opts = [
          { label: t('toCircle'), value: 'circle' },
          { label: t('throwTo', { base: baseName(c.to) }), value: c.to },
        ];
        if (humanFields) {
          throwChoice = await decide(opts);
          if (throwChoice === null || my !== token) return;
          if (throwChoice !== best) tip = best === 'circle' ? t('tipCircle') : t('tipThrowRunner');
        } else {
          await R.wait(400);
          throwChoice = E.computerPick(s, { options: ['circle', c.to], best }, rng);
        }
      }
    }
    const res = E.resolveCircle(s, info, go, throwChoice, rng);
    const cov = play.coverage || { bases: {} };
    // the throw at the runner, then (if needed) the ball goes back to the circle
    const jobs = [R.moveRunners(bt, res.moves)];
    jobs.push(
      (async () => {
        if (go && throwChoice !== 'circle') {
          await R.throwTo(throwChoice, null, cov.bases[throwChoice]);
          Snd.mitt();
        }
        await R.ballToCircle(info.pitcher);
      })()
    );
    await Promise.all(jobs);
    if (my !== token) return;
    Snd.mitt();
    updateBoard();
    const TEXT = { circleSafe: 'circleSafeText', circleBack: 'circleBackText', circleOut: 'circleOutText', throwSafe: 'throwSafeText' };
    if (c) {
      exAdd(t('exCircle'));
      if (go) exAdd(t(humanFields ? 'exChoiceYou' : 'exChoiceCpu', { choice: throwChoice === 'circle' ? t('toCircle') : t('throwTo', { base: baseName(c.to) }) }));
      if (go && throwChoice !== 'circle') exAdd(t('exCircleThrow'));
    }
    if (res.result !== 'none') {
      const runner = lineup[c.runner];
      let text = t(res.result === 'throwSafe' ? (res.safeWhy === 'tag' ? 'throwSafeTag' : 'throwSafeLate') : TEXT[res.result], { name: runner.name, base: baseName(res.result === 'circleBack' ? c.from : c.to) });
      if (res.runs) text += ' ' + ((out.runs || 0) > 0 ? t('runNth', { n: out.runs + 1 }) : t('runs1'));
      R.banner(res.result === 'circleOut' ? t('out') : res.result === 'throwSafe' ? t('safe') : t('ballInCircle'), res.result === 'circleOut' ? '#ff6b6b' : res.result === 'throwSafe' ? '#7ee08a' : '#fff', 1300);
      message(text, tip);
      exAdd(text, tip ? t('exWhy', { tip: tipText(tip) }) : '');
      if (res.result === 'circleOut' ? humanFields : humanBats && (res.result === 'circleSafe' || res.result === 'throwSafe')) Snd.cheer();
      await R.wait(1500);
    } else {
      R.banner(t('ballInCircle'), '#fff', 900);
      await R.wait(700);
    }
  }

  function infieldTip(d, choice) {
    if (!d.forced.includes(choice)) return t('tipNoForce');
    if (d.best === 1 && d.forced.length === 1) return t('tipForceFirst');
    if (d.best === 1) return t('tipForce1');
    if (d.best === 4) return t('tipForceHome');
    return t('tipForce2');
  }

  function gameOver(s) {
    let title;
    if (s.winner === null) title = t('tie');
    else if (s.human === null) title = t('wins', { team: s.teams[s.winner].name });
    else title = s.winner === s.human ? t('youWin') : t('youLose');
    $('over-title').textContent = title;
    $('over-score').textContent = s.teams[0].name + ' ' + E.totalRuns(s, 0) + ' : ' + E.totalRuns(s, 1) + ' ' + s.teams[1].name;
    $('over-linescore').innerHTML = $('linescore').innerHTML;
    $('over-extra').textContent = s.endReason === 'mercyGame' ? t('gmText', { n: s.settings.gameMercy }) + '  ' : '';
    if (s.me && s.meStats) {
      const L = s.teams[s.me.team].lineup;
      let k = L.findIndex((p) => p.name === s.me.name);
      let f = k >= 0 ? s.fstats[s.me.team][k] : null;
      if (!f) {
        const sub = (s.subbed[s.me.team] || []).find((x) => x.player.name === s.me.name);
        f = sub ? sub.f : null;
      }
      const bad = (s.meStats.log || []).filter((x) => !x.ok);
      $('btn-review').hidden = !bad.length;
      $('review-label').textContent = t('reviewBtn', { n: bad.length });
      $('over-review').hidden = true;
      $('over-review').innerHTML = '';
      reviewData = bad;
      $('over-extra').textContent += t('meSummary', { name: s.me.name, ok: s.meStats.ok, total: s.meStats.total, po: f ? f.po : 0, a: f ? f.a : 0, e: f ? f.e : 0 }) + '  ';
    }
    if (!s.me || !s.meStats) $('btn-review').hidden = true;
    $('again-label').dataset.t = seasonGame === null ? 'playAgain' : 'toSeason';
    if (seasonGame !== null) {
      BB.SeasonUI.recordPlayed(seasonGame, s);
      const g = BB.SeasonUI.season.games[seasonGame];
      if (g.potg) $('over-extra').textContent += '\u2b50 ' + t('potg', { num: g.potg.num, name: g.potg.n });
      if (BB.SeasonUI.season.champion) $('over-extra').textContent += '  \ud83c\udfc6 ' + t('seChampion', { team: BB.Season.teamById(BB.SeasonUI.season.champion).name });
    }
    if (s.winner !== null && s.winner === s.human) Snd.cheer();
    Snd.say(title);
    show('over');
  }

  // Mode "one fielder": look at your wrong decisions again, each with a small field drawing
  let reviewData = [];
  function reviewSvg(x) {
    const P = (p) => (p.x * 1.1).toFixed(1) + ',' + (-p.y * 1.1).toFixed(1);
    const B = E.BASE_XY;
    // zoom in on what matters: the diamond, the ball and the runs
    const pts = [B[0], B[1], B[2], B[3]].concat(x.ball ? [x.ball, x.from, x.went, x.should] : []);
    let x0 = Math.min(...pts.map((p) => p.x * 1.1)) - 25, x1 = Math.max(...pts.map((p) => p.x * 1.1)) + 25;
    let y0 = Math.min(...pts.map((p) => -p.y * 1.1)) - 25, y1 = Math.max(...pts.map((p) => -p.y * 1.1)) + 25;
    let w = x1 - x0, hh = y1 - y0;
    if (w < hh * 1.25) { x0 -= (hh * 1.25 - w) / 2; w = hh * 1.25; } else { y0 -= (w / 1.25 - hh) / 2; hh = w / 1.25; }
    const k = Math.max(1, w / 260); // markers grow when the drawing shows more of the field
    let h = '<svg viewBox="' + [x0, y0, w, hh].map((v) => v.toFixed(1)).join(' ') + '" class="rv-field">';
    h += '<path d="M0,0 L' + P({ x: -200, y: 200 }) + ' A' + 300 + ' ' + 300 + ' 0 0 1 ' + P({ x: 200, y: 200 }) + ' Z" fill="#3f8a3a"/>';
    h += '<path d="M' + P(B[0]) + ' L' + P(B[1]) + ' L' + P(B[2]) + ' L' + P(B[3]) + ' Z" fill="#c9965a" stroke="#fff" stroke-width="1.5"/>';
    for (const b of [1, 2, 3]) h += '<rect x="' + (B[b].x * 1.1 - 4) + '" y="' + (-B[b].y * 1.1 - 4) + '" width="8" height="8" fill="#fff"/>';
    for (const b of x.on || []) h += '<circle cx="' + B[b].x * 1.1 + '" cy="' + (-B[b].y * 1.1 - 10 * k) + '" r="' + 5 * k + '" fill="#e63946" stroke="#fff"/>';
    const arrow = (a, b, col) => '<line x1="' + a.x * 1.1 + '" y1="' + -a.y * 1.1 + '" x2="' + b.x * 1.1 + '" y2="' + -b.y * 1.1 + '" stroke="' + col + '" stroke-width="' + 3 * k + '" marker-end="url(#ah' + col.slice(1) + ')"/>';
    h += '<defs>' + ['#ff6b6b', '#7ee08a'].map((c) => '<marker id="ah' + c.slice(1) + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="' + c + '"/></marker>').join('') + '</defs>';
    if (x.ball) {
      const bx = x.ball.x * 1.1, by = -x.ball.y * 1.1, r = 7 * k;
      h += '<g stroke="#ffd166" stroke-width="' + 3 * k + '"><line x1="' + (bx - r) + '" y1="' + (by - r) + '" x2="' + (bx + r) + '" y2="' + (by + r) + '"/><line x1="' + (bx + r) + '" y1="' + (by - r) + '" x2="' + (bx - r) + '" y2="' + (by + r) + '"/></g>';
      if (Math.hypot(x.went.x - x.from.x, x.went.y - x.from.y) > 3) h += arrow(x.from, x.went, '#ff6b6b');
      if (Math.hypot(x.should.x - x.from.x, x.should.y - x.from.y) > 3) h += arrow(x.from, x.should, '#7ee08a');
      h += '<circle cx="' + x.should.x * 1.1 + '" cy="' + -x.should.y * 1.1 + '" r="' + 9 * k + '" fill="none" stroke="#7ee08a" stroke-width="' + 2.5 * k + '"/>';
      h += '<circle cx="' + x.from.x * 1.1 + '" cy="' + -x.from.y * 1.1 + '" r="' + 6 * k + '" fill="#ffd166" stroke="#1d3a1f" stroke-width="' + 2 * k + '"/>';
    }
    return h + '</svg>';
  }
  function toggleReview() {
    const box = $('over-review');
    if (!box.hidden) {
      box.hidden = true;
      return;
    }
    let h = '<h3>' + t('reviewTitle') + '</h3><p class="dim small">' + t('reviewLegend') + '</p>';
    reviewData.forEach((x, i) => {
      const when = (x.half === 0 ? t('top') : t('bottom')) + ' ' + x.inn + ' · ' + t('reviewOuts', { n: x.outs }) + ' · ' + (x.on.length ? t('reviewOn', { bases: x.on.map((b) => baseName(b)).join(', ') }) : t('reviewEmpty'));
      const what = x.kind === 'role' ? t('reviewRole', { pos: x.pos, type: x.type, dir: x.dir }) : t('receiveAsk', { base: baseName(x.base) });
      h += '<div class="rv-item">' + (x.kind === 'role' ? reviewSvg(x) : '') + '<div class="rv-text"><b>' + (i + 1) + '. ' + esc(what) + '</b><br><span class="dim">' + esc(when) + '</span><br>' +
        '<span class="rv-bad">✗ ' + esc(t('reviewYou', { pick: x.pick })) + '</span><br><span class="rv-good">✓ ' + esc(t('reviewRight', { role: x.role })) + '</span><br>' + esc(x.why) + (x.miss ? ' ' + esc(x.miss) : '') + '</div></div>';
    });
    box.innerHTML = h;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function quitToMenu() {
    token++;
    paused = false;
    cancelChoice();
    $('pause').hidden = true;
    game = null;
    if (seasonGame !== null) openSeason(); // an unfinished season game is not counted
    else show('menu');
  }
  function again() {
    if (seasonGame !== null) openSeason();
    else startGame();
  }

  function togglePause() {
    paused = !paused;
    $('pause').hidden = !paused;
    $('btn-subs').hidden = !game || game.human === null;
    $('subpanel').hidden = true;
  }

  // ---------- Substitutions (from the pause menu): bench player in, or two players swap positions
  let subsLog = [];
  function openSubs() {
    if (!game || game.human === null) return;
    $('pause').hidden = true;
    $('subpanel').hidden = false;
    subsLog = [];
    renderSubs();
  }
  function closeSubs() {
    $('subpanel').hidden = true;
    $('pause').hidden = false;
    updateBoard();
  }
  function renderSubs() {
    const s = game;
    const tm = s.human;
    const L = s.teams[tm].lineup;
    const B = s.bench[tm];
    const opt = (p, v, why) => '<option value="' + v + '"' + (why ? ' disabled' : '') + '>' + (p.pos ? p.pos + ' ' : '') + '#' + p.num + ' ' + esc(p.name) + ' (' + E.grade(p, 'spd') + E.grade(p, 'con') + E.grade(p, 'pow') + E.grade(p, 'def') + ')' + (why ? ' – ' + why : '') + '</option>';
    const whyNot = (i) => {
      const c = E.canEnter(s, tm, i);
      if (c.ok) return '';
      return c.why === 'notStarter' ? t('reNoStarter') : t('reTooEarly', { sub: c.sub, inn: c.inn, pa: c.pa });
    };
    const onBase = (i) => s.bases.includes(i);
    let html = '<h2>' + t('subsTitle') + '</h2>';
    if (B.length) {
      html += '<div class="subrow"><select id="sub-out">' + L.map((p, i) => opt(p, i) + (onBase(i) ? '' : '')).join('') + '</select> ⇄ <select id="sub-in">' + B.map((p, i) => opt(p, i, whyNot(i))).join('') + '</select><button id="sub-do" class="primary">' + t('subsIn') + '</button></div>';
    } else html += '<p class="dim">' + t('subsNoBench') + '</p>';
    const fielders = L.map((p, i) => (p.pos === 'DH' ? '' : opt(p, i))).join('');
    html += '<div class="subrow"><select id="sw-a">' + fielders + '</select> ⇄ <select id="sw-b">' + fielders + '</select><button id="sw-do">' + t('subsSwap') + '</button></div>';
    if (subsLog.length) html += '<p class="sublog">' + subsLog.map(esc).join('<br>') + '</p>';
    html += '<p class="dim small">' + t('subsHelp') + '</p><button id="sub-close"><span class="key">Esc</span>' + t('subsDone') + '</button>';
    $('subpanel').innerHTML = html;
    const si = $('sub-in');
    if (si) {
      const k = [...si.options].findIndex((o) => !o.disabled);
      if (k >= 0) si.selectedIndex = k;
    }
    const sel = $('sw-b');
    if (sel && sel.options.length > 1) sel.selectedIndex = 1;
  }
  $('subpanel').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !game) return;
    const s = game;
    const tm = s.human;
    if (b.id === 'sub-do') {
      if (!$('sub-in').value || $('sub-in').selectedOptions[0].disabled) return;
      const r = E.substitute(s, tm, Number($('sub-out').value), Number($('sub-in').value));
      if (r) subsLog.push(t('subText', { inn: '#' + r.inn.num + ' ' + r.inn.name, out: '#' + r.out.num + ' ' + r.out.name, pos: r.inn.pos }));
      renderSubs();
    } else if (b.id === 'sw-do') {
      const i = Number($('sw-a').value);
      const j = Number($('sw-b').value);
      if (i !== j) {
        E.swapPositions(s, tm, i, j);
        const L = s.teams[tm].lineup;
        subsLog.push(t('swapText', { a: L[i].name, pa: L[i].pos, b: L[j].name, pb: L[j].pos }));
      }
      renderSubs();
    } else if (b.id === 'sub-close') closeSubs();
  });

  // ---------- Team editor
  function openEditor() {
    show('editor');
    BB.Editor.onBack = closeEditor;
    BB.Editor.open($('editor'), setup.team);
  }
  function closeEditor() {
    if (document.activeElement) document.activeElement.blur();
    show('menu');
  }

  // ---------- Keyboard
  document.addEventListener('keydown', (ev) => {
    Snd.unlock();
    const k = ev.key;
    // typing in the team editor: only Escape leaves it
    if (screen === 'editor') {
      if (k === 'Escape') closeEditor();
      return;
    }
    if (screen === 'lineup') {
      if (BB.Lineup.key(k)) ev.preventDefault();
      return;
    }
    if (screen === 'season') {
      if (BB.SeasonUI.key(k)) ev.preventDefault();
      return;
    }
    if (k === 'm' || k === 'M') {
      Snd.toggleMute();
      renderTexts();
      return;
    }
    if (screen === 'menu') {
      if (k === '1' || k === 'Enter') show('setup');
      else if (k === '2') openSeason();
      else if (k === '3') {
        BB.i18n.toggleLang();
        renderTexts();
      } else if (k === '4') {
        Snd.toggleMute();
        renderTexts();
      } else if (k === '5') openEditor();
    } else if (screen === 'setup') {
      if (k === 'ArrowUp') setupRow = (setupRow + SETUP_ROWS.length - 1) % SETUP_ROWS.length;
      else if (k === 'ArrowDown') setupRow = (setupRow + 1) % SETUP_ROWS.length;
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        SETUP_ROWS[setupRow].change(k === 'ArrowLeft' ? -1 : 1);
        saveSetup();
        Snd.click();
      } else if (k === 'Enter') return startGame();
      else if (k === 'Escape') return show('menu');
      else return;
      ev.preventDefault();
      renderSetup();
    } else if (screen === 'game') {
      if (!$('subpanel').hidden) {
        if (k === 'Escape') closeSubs();
        return;
      }
      if (exOpen) {
        if (k === 'Escape' || k === 'x' || k === 'X' || k === 'Enter') closeExplain();
        return;
      }
      if ((k === 'x' || k === 'X') && !paused) return openExplain();
      if (k === 'Escape') return togglePause();
      if (paused) {
        if (k === '1') togglePause();
        else if (k === '2') quitToMenu();
        else if (k === '3') openSubs();
        return;
      }
      if (/^[1-9]$/.test(k)) pick(Number(k) - 1);
    } else if (screen === 'over') {
      if (k === '1' || k === 'Enter') again();
      else if (k === '2' || k === 'Escape') show('menu');
      else if (k === '3' && !$('btn-review').hidden) toggleReview();
    }
  });

  // ---------- Buttons
  $('btn-play').addEventListener('click', () => show('setup'));
  $('btn-lang').addEventListener('click', () => {
    BB.i18n.toggleLang();
    renderTexts();
  });
  $('btn-sound').addEventListener('click', () => {
    Snd.toggleMute();
    renderTexts();
  });
  $('btn-start').addEventListener('click', startGame);
  $('btn-pause').addEventListener('click', () => {
    if (exOpen) closeExplain();
    else if (!$('subpanel').hidden) closeSubs();
    else togglePause();
  });
  $('btn-explain').addEventListener('click', () => (exOpen ? closeExplain() : openExplain()));
  $('btn-editor').addEventListener('click', openEditor);
  $('btn-back').addEventListener('click', () => show('menu'));
  $('btn-resume').addEventListener('click', togglePause);
  $('btn-quit').addEventListener('click', quitToMenu);
  $('btn-subs').addEventListener('click', openSubs);
  $('btn-again').addEventListener('click', again);
  $('btn-review').addEventListener('click', toggleReview);
  $('btn-season').addEventListener('click', openSeason);
  $('btn-menu').addEventListener('click', () => show('menu'));
  document.addEventListener('pointerdown', () => Snd.unlock(), { once: true });

  // installed as an app (GitHub Pages and similar): work offline
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude\.(ai|site)|claudeusercontent/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  R.init($('field'));
  show('menu');
})();
