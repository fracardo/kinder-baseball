/* Season screen: setup, standings, schedule, league leaders and stats.
 * main.js sets BB.SeasonUI.onPlay(gameIndex) and onBack(). */
(function () {
  const BB = (window.BB = window.BB || {});
  const S = BB.Season;
  const t = (k, p) => BB.i18n.t(k, p);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const UI = { onPlay: null, onBack: null, season: null };
  let root = null;
  let tab = 0; // 0 table, 1 schedule, 2 leaders, 3 stats
  const TABS = ['seTabTable', 'seTabSchedule', 'seTabLeaders', 'seTabStats'];
  let statTeam = null;
  let setupRow = 0;
  let flash = '';
  let boxGame = null; // index of the game whose box score is open

  // ---- Box score of a played game
  function boxHtml(se, g) {
    const bs = g.bs;
    const ids = [g.a, g.h];
    const n = Math.max(bs.ls[0].length, bs.ls[1].length, se.cfg.innings);
    let html = '<div class="se-box-wrap"><div class="se-box">';
    html += '<h2>' + chip(g.a) + esc(teamName(g.a)) + ' ' + g.sc[0] + ' : ' + g.sc[1] + ' ' + esc(teamName(g.h)) + chip(g.h) + '</h2>';
    html += '<p class="dim">' + phaseName(g) + (bs.end === 'mercyGame' ? ' · ' + t('gmBanner') : '') + (g.potg ? ' · \u2b50 #' + g.potg.num + ' ' + esc(g.potg.n) : '') + '</p>';
    html += '<table class="se-table ls"><tr><th class="l"></th>';
    for (let i = 1; i <= n; i++) html += '<th>' + i + '</th>';
    html += '<th>R</th><th>H</th><th>' + t('errorsLabel') + '</th></tr>';
    for (const t2 of [0, 1]) {
      html += '<tr><td class="l">' + chip(ids[t2]) + esc(teamShort(ids[t2])) + '</td>';
      for (let i = 0; i < n; i++) html += '<td>' + (bs.ls[t2][i] === undefined ? (i < Math.max(bs.ls[0].length, bs.ls[1].length) ? 'x' : '') : bs.ls[t2][i]) + '</td>';
      html += '<td><b>' + g.sc[t2] + '</b></td><td>' + g.hits[t2] + '</td><td>' + bs.e[t2] + '</td></tr>';
    }
    html += '</table><div class="se-box-teams">';
    const K = S.BOXK;
    const ix = (k) => K.indexOf(k);
    for (const t2 of [0, 1]) {
      const rows = bs.t[t2];
      html += '<div><h3>' + chip(ids[t2]) + esc(teamName(ids[t2])) + '</h3><table class="se-table"><tr><th class="l">' + t('seName') + '</th><th class="l">Pos</th><th>AB</th><th>R</th><th>H</th><th>RBI</th><th>BB</th><th>SO</th><th title="' + t('poTitle') + '">PO</th><th title="' + t('aTitle') + '">A</th><th title="' + t('errorsTitle') + '">' + t('errorsLabel') + '</th></tr>';
      const tot = K.map(() => 0);
      const ft = [0, 0, 0];
      const xbh = [];
      for (const r of rows) {
        r.b.forEach((v, i) => (tot[i] += v));
        r.f.forEach((v, i) => (ft[i] += v));
        const ex = [];
        if (r.b[ix('d2')]) ex.push((r.b[ix('d2')] > 1 ? r.b[ix('d2')] + '× ' : '') + '2B');
        if (r.b[ix('d3')]) ex.push((r.b[ix('d3')] > 1 ? r.b[ix('d3')] + '× ' : '') + '3B');
        if (r.b[ix('hr')]) ex.push((r.b[ix('hr')] > 1 ? r.b[ix('hr')] + '× ' : '') + 'HR');
        if (ex.length) xbh.push(esc(r.n) + ' (' + ex.join(', ') + ')');
        html += '<tr' + (r.sub ? ' class="subrow-in"' : '') + '><td class="l">' + (r.sub ? '\u21b3 ' : '') + '#' + r.num + ' ' + esc(r.n) + (r.sub ? '*' : '') + '</td><td class="l">' + esc(r.pos) + '</td>' + ['ab', 'r', 'h', 'rbi', 'bb', 'k'].map((k) => '<td>' + r.b[ix(k)] + '</td>').join('') + '<td>' + r.f[0] + '</td><td>' + r.f[1] + '</td><td>' + r.f[2] + '</td></tr>';
      }
      html += '<tr class="tot"><td class="l">' + t('total') + '</td><td></td>' + ['ab', 'r', 'h', 'rbi', 'bb', 'k'].map((k) => '<td>' + tot[ix(k)] + '</td>').join('') + '<td>' + ft[0] + '</td><td>' + ft[1] + '</td><td>' + ft[2] + '</td></tr></table>';
      if (xbh.length) html += '<p class="small">' + t('seExtraBase') + ': ' + xbh.join(' · ') + '</p>';
      const pit = rows.filter((r) => r.p);
      if (pit.length) {
        const P = S.PITK;
        const pv = (r, k) => r.p[P.indexOf(k)];
        html += '<table class="se-table"><tr><th class="l">' + t('pitchingLabel') + '</th><th>IP</th><th>PC</th><th title="' + t('sbTitle') + '">S-B</th><th>H</th><th>R</th><th>BB</th><th>HBP</th><th>SO</th></tr>';
        for (const r of pit) html += '<tr><td class="l">#' + r.num + ' ' + esc(r.n) + '</td><td>' + ip(pv(r, 'outs')) + '</td><td>' + pv(r, 'pc') + '</td><td>' + pv(r, 'st') + '-' + pv(r, 'bl') + '</td><td>' + pv(r, 'h') + '</td><td>' + pv(r, 'r') + '</td><td>' + pv(r, 'bb') + '</td><td>' + pv(r, 'hbp') + '</td><td>' + pv(r, 'k') + '</td></tr>';
        html += '</table>';
      }
      html += '</div>';
    }
    html += '</div><p class="dim small">' + t('seSubNote') + '</p><button id="se-box-close" class="primary"><span class="key">Esc</span>' + t('seClose') + '</button></div></div>';
    return html;
  }

  // ---- Season settings (saved, used for the next new season)
  const quick = JSON.parse(BB.store.get('bb.setup') || '{}');
  const DEF = { format: 'normal', innings: 6, players: quick.players === 9 ? 9 : 10, mercy: 5, coachPitch: 0, myTeam: 'firebirds', rotation: true, playoffs: 'final', difficulty: 'easy', gameMercy: 10 };
  let cfg = { ...DEF, ...JSON.parse(BB.store.get('bb.seasonSetup') || '{}') };
  const saveCfg = () => BB.store.set('bb.seasonSetup', JSON.stringify(cfg));
  const cycle = (opts, cur, d) => opts[(Math.max(0, opts.indexOf(cur)) + d + opts.length) % opts.length];
  const teamName = (id) => (S.teamById(id) || { name: id }).name;
  const teamShort = (id) => (S.teamById(id) || { short: id }).short;
  const ROWS = [
    { key: 'seFormat', value: () => t('seFmt_' + cfg.format), change: (d) => (cfg.format = cycle(['normal', 'double', 'single'], cfg.format, d)) },
    { key: 'seMyTeam', value: () => (cfg.myTeam ? teamName(cfg.myTeam) : t('seNoTeam')), change: (d) => (cfg.myTeam = cycle(BB.presetTeams.map((x) => x.id).concat(['']), cfg.myTeam, d)) },
    { key: 'innings', value: () => String(cfg.innings), change: (d) => (cfg.innings = Math.min(9, Math.max(1, cfg.innings + d))) },
    { key: 'players', value: () => String(cfg.players), change: () => (cfg.players = cfg.players === 9 ? 10 : 9) },
    { key: 'seRotation', value: () => t(cfg.rotation ? 'on' : 'off'), change: () => (cfg.rotation = !cfg.rotation) },
    { key: 'sePlayoffs', value: () => t('sePo_' + cfg.playoffs), change: (d) => (cfg.playoffs = cycle(S.PLAYOFFS, cfg.playoffs, d)) },
    { key: 'gameMercy', value: () => (cfg.gameMercy ? t('gmOn', { n: cfg.gameMercy }) : t('off')), change: () => (cfg.gameMercy = cfg.gameMercy ? 0 : 10) },
    { key: 'mercy', value: () => (cfg.mercy ? String(cfg.mercy) : t('noLimit')), change: (d) => (cfg.mercy = cycle([0, 3, 5, 7, 10], cfg.mercy, d)) },
    {
      key: 'coachPitch',
      value: () => (cfg.coachPitch === 0 ? t('off') : cfg.coachPitch === 1 ? t('cpAlways') : t('cpFrom', { n: cfg.coachPitch })),
      change: (d) => (cfg.coachPitch = cycle([0, 3, 1], cfg.coachPitch, d)),
    },
    { key: 'difficulty', value: () => t(cfg.difficulty), change: (d) => (cfg.difficulty = cycle(['easy', 'normal', 'hard'], cfg.difficulty, d)) },
  ];

  function open(container) {
    root = container;
    boxGame = null;
    UI.season = S.load();
    if (UI.season) S.advance(UI.season);
    flash = '';
    render();
  }
  function persist() {
    S.advance(UI.season);
    S.save(UI.season);
  }

  // ---- Formatting
  const f3 = (v) => v.toFixed(3).replace(/^0/, '');
  const ip = (outs) => Math.floor(outs / 3) + '.' + (outs % 3);
  const fmt = (c, v) => (c === 'avg' ? f3(v) : c === 'dec' ? v.toFixed(2) : c === 'ip' ? ip(v) : String(v));
  const chip = (id) => {
    const tm = S.teamById(id);
    return '<span class="chip" style="--c:' + tm.color + ';--a:' + tm.accent + '"></span>';
  };
  const mine = (id) => UI.season && UI.season.cfg.myTeam === id;
  const phaseName = (g) => (g.ph === 'final' ? t('seFinal') : g.ph === 'semi' ? t('seSemi') : t('seDay', { n: g.d }));

  function gameLine(g, withPotg) {
    const gi = UI.season.games.indexOf(g);
    const cls = ' class="' + (mine(g.a) || mine(g.h) ? 'mine' : '') + (g.bs ? ' has-box' : '') + '"' + (g.bs ? ' data-gi="' + gi + '" title="' + t('seBoxTitle') + '"' : '');
    let score = g.sc ? '<b>' + g.sc[0] + ' : ' + g.sc[1] + '</b>' + (g.inn > UI.season.cfg.innings ? ' <small>(' + g.inn + ')</small>' : '') : '<span class="dim">–:–</span>';
    let html = '<tr' + cls + '><td class="tm">' + chip(g.a) + esc(teamShort(g.a)) + '</td><td class="sc">' + score + '</td><td class="tm">' + chip(g.h) + esc(teamShort(g.h)) + '</td>';
    if (withPotg) html += '<td class="potg">' + (g.potg ? '⭐ #' + g.potg.num + ' ' + esc(g.potg.n) : '') + '</td>';
    return html + '</tr>';
  }

  // ---- Screens
  function render() {
    if (!root) return;
    const se = UI.season;
    if (!se) return renderSetup();
    let html = '<div class="se-head">';
    html += '<h2>' + t('seTitle') + ' <small>' + esc(t('seFmt_' + se.cfg.format)) + ' · ' + se.cfg.innings + ' Inn. · ' + t('sePlayersN', { n: se.cfg.players }) + '</small></h2>';
    html += '<div class="se-status">' + status(se) + '</div></div>';
    html += '<div class="se-tabs">' + TABS.map((k, i) => '<button data-tab="' + i + '" class="' + (i === tab ? 'on' : '') + '">' + t(k) + '</button>').join('') + '<span class="dim">← →</span></div>';
    html += '<div class="se-body">' + [tableTab, scheduleTab, leadersTab, statsTab][tab](se) + '</div>';
    html += actions(se);
    if (boxGame !== null && se.games[boxGame] && se.games[boxGame].bs) html += boxHtml(se, se.games[boxGame]);
    if (flash) html += '<p class="se-flash">' + esc(flash) + '</p>';
    html += '<p class="help">' + t('seHelp') + '</p>';
    root.innerHTML = html;
    applySorts();
  }

  function status(se) {
    if (se.champion) return '🏆 ' + t('seChampion', { team: teamName(se.champion) });
    const next = S.nextGames(se);
    if (!next.length) return '';
    const g = next[0].g;
    const days = se.games.filter((x) => x.ph === 'rs').reduce((m, x) => Math.max(m, x.d), 0);
    return g.ph === 'rs' ? t('seDayOf', { n: g.d, m: days }) : phaseName(g);
  }

  function actions(se) {
    const btn = (id, key, label, cls) => '<button id="' + id + '" class="' + (cls || '') + '"><span class="key">' + key + '</span>' + esc(label) + '</button>';
    let html = '<div class="se-actions">';
    if (!se.champion) {
      const gi = S.myNext(se);
      if (gi !== null) {
        const g = se.games[gi];
        const home = g.h === se.cfg.myTeam;
        html += btn('se-play', '1', t('sePlay', { opp: teamName(home ? g.a : g.h), where: t(home ? 'seHome' : 'seAway') }), 'primary');
      }
      html += btn('se-day', '2', t('seSimDay'));
      html += btn('se-all', '3', t('seSimAll'));
    }
    html += btn('se-new', '4', t('seNew'));
    html += btn('se-back', 'Esc', t('menu'));
    return html + '</div>';
  }

  function tableTab(se) {
    const rows = S.standings(se);
    let html = '<div class="se-cols"><div><table class="se-table"><tr><th></th><th class="l">' + t('seTeam') + '</th><th>' + t('seG') + '</th><th>' + t('seW') + '</th><th>' + t('seL') + '</th><th>' + t('seT') + '</th><th>%</th><th title="' + t('seGBT') + '">' + t('seGB') + '</th><th>' + t('seRuns') + '</th><th>+/-</th><th>' + t('seLast5') + '</th><th>' + t('seStreak') + '</th></tr>';
    rows.forEach((r, i) => {
      const cls = (mine(r.id) ? 'mine ' : '') + (se.cfg.playoffs === 'final' && i === 1 ? 'cut' : se.cfg.playoffs === 'semis' && i === 3 ? 'cut' : '');
      html += '<tr class="' + cls + '"><td>' + (i + 1) + '.</td><td class="l">' + chip(r.id) + esc(teamName(r.id)) + (se.champion === r.id ? ' 🏆' : '') + '</td><td>' + r.g + '</td><td>' + r.w + '</td><td>' + r.l + '</td><td>' + r.t + '</td><td>' + f3(r.pct) + '</td><td>' + (r.gb ? r.gb : '–') + '</td><td>' + r.rs + ':' + r.ra + '</td><td>' + (r.diff > 0 ? '+' : '') + r.diff + '</td><td class="form">' + r.last5.map((x) => '<i class="' + x + '">' + t('seF' + x) + '</i>').join('') + '</td><td>' + esc(r.streak ? t('seF' + r.streak[0]) + r.streak.slice(1) : '') + '</td></tr>';
    });
    html += '</table>';
    if (se.cfg.playoffs !== 'none') html += '<p class="dim small">' + t(se.cfg.playoffs === 'final' ? 'sePoNoteFinal' : 'sePoNoteSemis') + '</p>';
    html += '</div><div>';
    // my next game, with who sits out
    const gi = S.myNext(se);
    if (gi !== null && !se.champion) {
      const g = se.games[gi];
      html += '<h3>' + t('seMyNext') + '</h3><table class="se-games">' + gameLine(g) + '</table>';
      if (se.cfg.rotation) {
        const bench = S.benchFor(se, se.cfg.myTeam);
        html += '<p class="small">' + t('seBench') + ': ' + (bench.length ? bench.map((p) => esc(p.name)).join(', ') : '–') + '</p>';
      }
    }
    const next = S.nextGames(se);
    if (next.length) html += '<h3>' + t('seNextGames') + ' <small>(' + phaseName(next[0].g) + ')</small></h3><table class="se-games">' + next.map((x) => gameLine(x.g)).join('') + '</table>';
    const played = se.games.filter((g) => g.sc);
    if (played.length) {
      const d = played[played.length - 1].d;
      const last = played.filter((g) => g.d === d);
      html += '<h3>' + t('seLastResults') + ' <small>(' + phaseName(last[0]) + ')</small></h3><table class="se-games">' + last.map((g) => gameLine(g, true)).join('') + '</table>';
      html += '<p class="dim small">' + t('seBoxHint') + '</p>';
    }
    return html + '</div></div>';
  }

  function scheduleTab(se) {
    const days = {};
    for (const g of se.games) (days[g.d] = days[g.d] || []).push(g);
    let html = '<p class="dim small">' + t('seBoxHint') + '</p><div class="se-sched">';
    for (const d of Object.keys(days).sort((a, b) => a - b)) {
      html += '<div class="se-day"><h4>' + phaseName(days[d][0]) + '</h4><table class="se-games">' + days[d].map((g) => gameLine(g, true)).join('') + '</table></div>';
    }
    return html + '</div>';
  }

  function leadersTab(se) {
    if (!se.games.some((g) => g.sc)) return '<p class="dim">' + t('seNoGames') + '</p>';
    const L = S.leaders(se, 5);
    const card = (c) => {
      let h = '<div class="se-card"><h4>' + t('seCat_' + c.key) + '</h4><ol>';
      for (const x of c.list) h += '<li class="' + (mine(x.t) ? 'mine' : '') + '">' + chip(x.t) + '<span class="nm">' + esc(x.n) + '</span><b>' + fmt(c.fmt, x.v) + '</b></li>';
      if (!c.list.length) h += '<li class="dim">–</li>';
      return h + '</ol></div>';
    };
    let html = '<h3>' + t('seBatting') + '</h3><div class="se-cards">' + L.bat.map(card).join('') + '</div>';
    html += '<h3>' + t('sePitching') + '</h3><div class="se-cards">' + L.pit.map(card).join('') + '</div>';
    html += '<h3>' + t('fieldingLabel') + '</h3><div class="se-cards">' + L.fld.map(card).join('') + '</div>';
    return html + '<p class="dim small">' + t('seQualNote') + '</p>';
  }

  function statsTab(se) {
    // all teams side by side
    let html = '<h3>' + t('seTeamStats') + '</h3><table class="se-table sortable" data-sk="teams"><tr><th class="l">' + t('seTeam') + '</th><th>' + t('seG') + '</th><th>AVG</th><th>OBP</th><th>R</th><th>H</th><th>2B</th><th>3B</th><th>HR</th><th>BB</th><th>SO</th><th>RA</th><th>K (P)</th><th title="' + t('errorsTitle') + '">' + t('errorsLabel') + '</th><th title="' + t('fpctTitle') + '">FPCT</th></tr>';
    for (const id of se.teams) {
      const x = S.teamTotals(se, id);
      html += '<tr class="' + (mine(id) ? 'mine' : '') + '"><td class="l">' + chip(id) + esc(teamName(id)) + '</td><td>' + x.g + '</td><td>' + f3(S.avg(x)) + '</td><td>' + f3(S.obp(x)) + '</td><td>' + x.r + '</td><td>' + x.h + '</td><td>' + x.d2 + '</td><td>' + x.d3 + '</td><td>' + x.hr + '</td><td>' + x.bb + '</td><td>' + x.k + '</td><td>' + x.ra + '</td><td>' + x.pk + '</td><td>' + x.e + '</td><td>' + (x.fpo + x.fa + x.e ? f3((x.fpo + x.fa) / (x.fpo + x.fa + x.e)) : '–') + '</td></tr>';
    }
    html += '</table>';
    // one team's players (↑ ↓ to change team)
    if (!statTeam || !se.teams.includes(statTeam)) statTeam = se.cfg.myTeam || se.teams[0];
    const tm = S.teamById(statTeam);
    const st = se.stats[statTeam] || {};
    html += '<h3 class="se-pick"><button data-st="-1">▲</button>' + chip(statTeam) + esc(tm.name) + '<button data-st="1">▼</button></h3>';
    html += '<table class="se-table sortable" data-sk="bat"><tr><th>#</th><th class="l">' + t('seName') + '</th><th>' + t('seG') + '</th><th>AB</th><th>R</th><th>H</th><th>2B</th><th>3B</th><th>HR</th><th>RBI</th><th>BB</th><th>HBP</th><th>SO</th><th>AVG</th><th>OBP</th><th>SLG</th></tr>';
    const names = tm.lineup.map((p) => p.name);
    for (const n in st) if (!names.includes(n)) names.push(n); // players who left the roster
    for (const n of names) {
      const p = tm.lineup.find((x) => x.name === n);
      const s = st[n] || { g: 0, ab: 0, r: 0, h: 0, d2: 0, d3: 0, hr: 0, rbi: 0, bb: 0, hbp: 0, k: 0 };
      html += '<tr><td>' + (p ? p.num : '') + '</td><td class="l">' + esc(n) + '</td><td>' + s.g + '</td><td>' + s.ab + '</td><td>' + s.r + '</td><td>' + s.h + '</td><td>' + s.d2 + '</td><td>' + s.d3 + '</td><td>' + s.hr + '</td><td>' + s.rbi + '</td><td>' + s.bb + '</td><td>' + s.hbp + '</td><td>' + s.k + '</td><td>' + f3(S.avg(s)) + '</td><td>' + f3(S.obp(s)) + '</td><td>' + f3(S.slg(s)) + '</td></tr>';
    }
    html += '</table>';
    const fld = names.filter((n) => st[n] && st[n].f && st[n].f.po + st[n].f.a + st[n].f.e > 0);
    if (fld.length) {
      html += '<table class="se-table sortable" data-sk="fld"><tr><th class="l">' + t('fieldingLabel') + '</th><th>' + t('seG') + '</th><th title="' + t('poTitle') + '">PO</th><th title="' + t('aTitle') + '">A</th><th title="' + t('errorsTitle') + '">' + t('errorsLabel') + '</th><th title="' + t('fpctTitle') + '">FPCT</th></tr>';
      for (const n of fld) {
        const f = st[n].f;
        html += '<tr><td class="l">' + esc(n) + '</td><td>' + st[n].g + '</td><td>' + f.po + '</td><td>' + f.a + '</td><td>' + f.e + '</td><td>' + f3(S.fpct(f)) + '</td></tr>';
      }
      html += '</table>';
    }
    const pit = names.filter((n) => st[n] && st[n].p);
    if (pit.length) {
      html += '<table class="se-table sortable" data-sk="pit"><tr><th class="l">' + t('pitchingLabel') + '</th><th>' + t('seG') + '</th><th>' + t('seW') + '-' + t('seL') + '</th><th>IP</th><th title="' + t('pcTitle') + '">PC</th><th>H</th><th>R</th><th>BB</th><th>HBP</th><th>SO</th><th title="' + t('seRA6T') + '">RA/6</th></tr>';
      for (const n of pit) {
        const p = st[n].p;
        html += '<tr><td class="l">' + esc(n) + '</td><td>' + p.g + '</td><td>' + p.w + '-' + p.l + '</td><td>' + ip(p.outs) + '</td><td>' + p.pc + '</td><td>' + p.h + '</td><td>' + p.r + '</td><td>' + p.bb + '</td><td>' + p.hbp + '</td><td>' + p.k + '</td><td>' + (p.outs ? S.ra6(p).toFixed(2) : '–') + '</td></tr>';
      }
      html += '</table>';
    }
    return html;
  }

  // ---- Sortable stats tables: click a column header (again to reverse)
  const sorts = {}; // table key -> { col, dir }
  function cellValue(td) {
    const txt = td.textContent.trim();
    if (txt === '' || txt === '–') return { num: true, v: -Infinity };
    const m = /^-?\d*\.?\d+/.exec(txt);
    if (m && /^[-\d.]+$/.test(txt.replace(/-\d+$/, ''))) return { num: true, v: parseFloat(m[0]) };
    return { num: false, v: txt.toLowerCase() };
  }
  function applySort(table) {
    const st = sorts[table.dataset.sk];
    const head = table.rows[0];
    [...head.cells].forEach((th, i) => {
      th.classList.add('sorth');
      th.dataset.col = i;
      th.classList.toggle('sorted', !!st && st.col === i);
      th.dataset.arrow = st && st.col === i ? (st.dir > 0 ? ' ▲' : ' ▼') : '';
    });
    if (!st) return;
    const body = head.parentNode;
    const rows = [...table.rows].slice(1).filter((r) => !r.classList.contains('tot'));
    const tot = [...table.rows].filter((r) => r.classList.contains('tot'));
    rows.sort((a, b) => {
      const x = cellValue(a.cells[st.col]);
      const y = cellValue(b.cells[st.col]);
      if (x.num && y.num) return (x.v - y.v) * st.dir;
      return String(x.v).localeCompare(String(y.v)) * st.dir;
    });
    for (const r of rows.concat(tot)) body.appendChild(r);
  }
  function applySorts() {
    if (root) for (const tb of root.querySelectorAll('table.sortable')) applySort(tb);
  }
  function onSortClick(th) {
    const table = th.closest('table.sortable');
    const key = table.dataset.sk;
    const col = Number(th.dataset.col);
    const cur = sorts[key];
    if (cur && cur.col === col) cur.dir = -cur.dir;
    else {
      // numbers: biggest first; names: A to Z
      const sample = table.rows[1] ? cellValue(table.rows[1].cells[col]) : { num: true };
      sorts[key] = { col, dir: sample.num ? -1 : 1 };
    }
    applySort(table);
  }

  function renderSetup() {
    let html = '<h2>' + t('seNewTitle') + '</h2><div class="se-setup">';
    ROWS.forEach((row, i) => {
      html += '<div class="setup-row' + (i === setupRow ? ' active' : '') + '" data-row="' + i + '"><span class="setup-label">' + esc(t(row.key)) + '</span><button class="arrow" data-d="-1">◀</button><span class="setup-value">' + esc(row.value()) + '</span><button class="arrow" data-d="1">▶</button></div>';
    });
    html += '</div><p class="small se-explain">' + esc(t('seFmtInfo_' + cfg.format, { n: BB.presetTeams.length })) + '</p>';
    html += '<div class="setup-actions"><button id="se-back"><span class="key">Esc</span>' + t('back') + '</button><button id="se-start" class="primary"><span class="key">Enter</span>' + t('seStart') + '</button></div>';
    html += '<p class="help">' + t('setupHelp') + '</p>';
    root.innerHTML = html;
  }

  // ---- Actions
  function newSeason() {
    const go = () => {
      UI.season = null;
      S.save(null);
      render();
    };
    if (UI.season && !UI.season.champion && UI.season.games.some((g) => g.sc)) BB.ask(t('seConfirmNew'), go);
    else go();
  }
  function start() {
    saveCfg();
    UI.season = S.create(cfg);
    tab = 0;
    persist();
    render();
  }
  function play() {
    const se = UI.season;
    const gi = S.myNext(se);
    if (gi === null) return;
    S.simUntil(se, gi); // the other games before yours are played by the computer
    persist();
    if (UI.onPlay) UI.onPlay(gi);
  }
  function simDay() {
    const n = S.simDay(UI.season);
    persist();
    flash = n ? t('seSimmed', { n }) : '';
    render();
  }
  function simAll() {
    const se = UI.season;
    const go = () => {
      const n = S.simAll(se);
      persist();
      flash = n ? t('seSimmed', { n }) : '';
      render();
    };
    if (se.cfg.myTeam && S.myNext(se) !== null) BB.ask(t('seConfirmAll'), go);
    else go();
  }
  // a game the player finished on the field
  function recordPlayed(gi, s) {
    S.record(UI.season, gi, s);
    persist();
    flash = '';
  }

  function onClick(ev) {
    const sth = boxGame === null && ev.target.closest('table.sortable th');
    if (sth && root.contains(sth)) return onSortClick(sth);
    if (boxGame !== null) {
      // click outside the box or on Close
      if (ev.target.closest('#se-box-close') || !ev.target.closest('.se-box')) {
        boxGame = null;
        render();
      }
      return;
    }
    const gameRow = ev.target.closest('tr[data-gi]');
    if (gameRow && root.contains(gameRow)) {
      boxGame = Number(gameRow.dataset.gi);
      return render();
    }
    const el = ev.target.closest('button, .setup-row');
    if (!el || !root.contains(el)) return;
    if (el.dataset.tab !== undefined) {
      tab = Number(el.dataset.tab);
      return render();
    }
    if (el.dataset.st !== undefined) return changeStatTeam(Number(el.dataset.st));
    const row = el.closest('.setup-row');
    if (row) {
      setupRow = Number(row.dataset.row);
      if (el.dataset.d) ROWS[setupRow].change(Number(el.dataset.d));
      saveCfg();
      return render();
    }
    const id = el.id;
    if (id === 'se-back') return UI.onBack && UI.onBack();
    if (id === 'se-start') return start();
    if (id === 'se-new') return newSeason();
    if (id === 'se-play') return play();
    if (id === 'se-day') return simDay();
    if (id === 'se-all') return simAll();
  }
  function changeStatTeam(d) {
    const ids = UI.season.teams;
    statTeam = ids[(ids.indexOf(statTeam) + d + ids.length) % ids.length];
    render();
  }

  function key(k) {
    if (!UI.season) {
      if (k === 'ArrowUp') setupRow = (setupRow + ROWS.length - 1) % ROWS.length;
      else if (k === 'ArrowDown') setupRow = (setupRow + 1) % ROWS.length;
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        ROWS[setupRow].change(k === 'ArrowLeft' ? -1 : 1);
        saveCfg();
      } else if (k === 'Enter') return start();
      else if (k === 'Escape') return UI.onBack && UI.onBack();
      else return false;
      render();
      return true;
    }
    if (boxGame !== null) {
      if (k === 'Escape' || k === 'Enter') {
        boxGame = null;
        render();
        return true;
      }
      return false;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      tab = (tab + (k === 'ArrowLeft' ? 3 : 1)) % 4;
      render();
    } else if ((k === 'ArrowUp' || k === 'ArrowDown') && tab === 3) changeStatTeam(k === 'ArrowUp' ? -1 : 1);
    else if (k === '1' || k === 'Enter') play();
    else if (k === '2' && !UI.season.champion) simDay();
    else if (k === '3' && !UI.season.champion) simAll();
    else if (k === '4') newSeason();
    else if (k === 'Escape') UI.onBack && UI.onBack();
    else return false;
    return true;
  }

  document.addEventListener('click', (ev) => {
    if (root && !root.closest('.screen').hidden) onClick(ev);
  });

  Object.assign(UI, { open, render, key, recordPlayed });
  BB.SeasonUI = UI;
})();
