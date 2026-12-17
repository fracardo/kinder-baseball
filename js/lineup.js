/* Lineup before a game: choose who starts, the batting order, positions and the starting pitcher.
 * Kid friendly: drag cards with the mouse (or click one, then click where it should go).
 * - Batting order (left): drop a player on another card to move him there.
 * - Field (right): drop a player on a position to swap positions.
 * - Bench (below): drop a bench player on a starter (card or field) to bring him in for that player.
 * BB.Lineup.open(container, { team, lineup, players, info, subtitle, onDone(lineup), onBack }) */
(function () {
  const BB = (window.BB = window.BB || {});
  const t = (k, p) => BB.i18n.t(k, p);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let root = null;
  let o = null; // options
  let starters = []; // player copies with .pos, in batting order
  let initial = [];
  let busy = false;
  let dh = null; // { for: name of the fielder the DH bats for, name: the DH (a bench player) }
  let picked = null; // click mode: { kind: 'order'|'field'|'bench', name }
  let note = ''; // what just happened (shown under the field)
  let meName = null; // mode "one fielder": the player you play
  const meOk = () => {
    if (!o || !o.mePick) return null;
    if (!starters.some((p) => p.name === meName)) meName = (starters.find((p) => p.pos === 'SS') || starters[0]).name;
    return meName;
  };

  const grades = (p) => (p.spd || 'C') + ' ' + (p.con || 'C') + ' ' + (p.pow || 'C') + ' ' + (p.def || 'C');
  const bench = () => o.team.lineup.filter((p) => !starters.some((s) => s.name === p.name) && !(dh && dh.name === p.name));
  const short = (name) => String(name).split(' ')[0];

  // where each position stands on the little field (distance in feet, angle: negative = left field)
  const SPOTS9 = { P: [60, 0], C: [-14, 0], '1B': [110, 36], '2B': [150, 14], SS: [150, -14], '3B': [110, -36], LF: [255, -28], CF: [290, 0], RF: [255, 28] };
  const SPOTS10 = { ...SPOTS9, LF: [245, -33], LC: [282, -11], RC: [282, 11], RF: [245, 33] };
  const spotXY = (pos) => {
    const s = (o.players === 10 ? SPOTS10 : SPOTS9)[pos];
    if (!s) return null;
    const a = (s[1] * Math.PI) / 180;
    return { x: s[0] * Math.sin(a), y: s[0] * Math.cos(a) };
  };
  // feet -> percent of the field box (x -250..250, y -40..330)
  const left = (x) => ((x + 250) / 500) * 100;
  const top = (y) => ((330 - y) / 370) * 100;

  function fieldSvg() {
    const X = (x) => (left(x) * 5).toFixed(1);
    const Y = (y) => (top(y) * 3.7).toFixed(1);
    const P = (x, y) => X(x) + ',' + Y(y);
    const arc = [];
    for (let a = -45; a <= 45; a += 5) {
      const r = (a * Math.PI) / 180;
      arc.push(P(310 * Math.sin(r), 310 * Math.cos(r)));
    }
    const dirt = [];
    for (let a = -50; a <= 50; a += 5) {
      const r = (a * Math.PI) / 180;
      dirt.push(P(95 * Math.sin(r), 60.5 + 95 * Math.cos(r)));
    }
    const bases = [
      [63.6, 63.6],
      [0, 127.3],
      [-63.6, 63.6],
    ];
    const h = P(0, 0);
    return (
      '<svg viewBox="0 0 500 370" preserveAspectRatio="none" class="lu-svg">' +
      '<polygon points="' + h + ' ' + arc.join(' ') + '" fill="#3f8f4a"/>' +
      '<polyline points="' + arc.join(' ') + '" fill="none" stroke="#ffd166" stroke-width="4"/>' +
      '<polygon points="' + P(-67, 67) + ' ' + dirt.join(' ') + ' ' + P(67, 67) + ' ' + h + '" fill="#c99a62"/>' +
      '<polygon points="' + h + ' ' + P(63.6, 63.6) + ' ' + P(0, 127.3) + ' ' + P(-63.6, 63.6) + '" fill="#4fa05a"/>' +
      '<circle cx="' + X(0) + '" cy="' + Y(60.5) + '" r="12" fill="#c99a62"/>' +
      bases.map(([x, y]) => '<rect x="' + (X(x) - 5) + '" y="' + (Y(y) - 5) + '" width="10" height="10" fill="#fff" transform="rotate(45 ' + X(x) + ' ' + Y(y) + ')"/>').join('') +
      '<polygon points="' + h + ' ' + P(-5, 5) + ' ' + P(5, 5) + '" fill="#fff"/>' +
      '</svg>'
    );
  }

  function card(p, kind, i) {
    const sel = picked && picked.name === p.name ? ' picked' : '';
    const info = o.info && o.info(p) ? '<span class="lu-info">' + esc(o.info(p)) + '</span>' : '';
    return (
      '<div class="lu-card ' + kind + sel + (p.pos === 'P' && kind === 'order' ? ' is-p' : '') + '" draggable="true" data-kind="' + kind + '" data-name="' + esc(p.name) + '">' +
      (kind === 'order' ? '<span class="lu-n">' + (i + 1) + '</span>' : '') +
      '<span class="lu-name">#' + p.num + ' ' + esc(p.name) + (o.mePick && kind === 'order' && p.name === meName ? ' <span class="lu-me">' + t('meTag') + '</span>' : '') + (p.pitcher || p.fav === 'P' ? ' <span class="lu-pmark" title="' + t('edPitT') + '">P</span>' : '') + '</span>' +
      '<span class="lu-gr" title="' + t('speedTitle') + '">' + grades(p) + '</span>' +
      (p.fav ? '<span class="lu-fav" title="' + t('edFav') + '">♥ ' + esc(p.fav) + '</span>' : '') +
      info +
      (kind === 'order' ? '<span class="lu-pos">' + esc(p.pos) + '</span>' : '') +
      '</div>'
    );
  }

  function render() {
    meOk();
    if (!root) return;
    const tm = o.team;
    const pit = starters.find((p) => p.pos === 'P');
    let html = '<h2>' + t('luTitle') + ' <small>' + esc(tm.name) + '</small></h2>';
    if (o.subtitle) html += '<p class="lu-sub">' + esc(o.subtitle) + '</p>';
    html += '<p class="lu-how">' + t('luHow') + '</p>';
    html += '<div class="lu-grid"><div><h3>' + t('luOrder') + '</h3><div class="lu-order">' + starters.map((p, i) => card(p, 'order', i)).join('') + '</div></div>';
    // the field with everyone on his position
    html += '<div><h3>' + t('luField') + '</h3><div class="lu-field">' + fieldSvg();
    for (const p of starters) {
      const xy = spotXY(p.pos);
      if (!xy) continue;
      const sel = picked && picked.name === p.name ? ' picked' : '';
      const favHere = p.fav === p.pos || (p.fav === 'CF' && p.pos === 'RC');
      const fav = p.fav && !favHere ? ' title="' + esc(t('edFav') + ': ' + p.fav) + '"' : '';
      html += '<div class="lu-spot' + sel + (favHere ? ' fav' : '') + '" draggable="true" data-kind="field" data-name="' + esc(p.name) + '" style="left:' + left(xy.x) + '%;top:' + top(xy.y) + '%"' + fav + '><b>' + esc(p.pos) + (o.mePick && p.name === meName ? ' · ' + t('meTag') : '') + '</b><span>#' + p.num + ' ' + esc(short(p.name)) + '</span></div>';
    }
    html += '</div>';
    if (pit) html += '<p class="lu-pinfo">' + t('luPitcher') + ': <b>#' + pit.num + ' ' + esc(pit.name) + '</b> · ' + t('pitchGrades', { hand: pit.throws || 'R', velo: pit.velo || 'C', ctl: pit.ctl || 'C' }) + (o.info && o.info(pit, 'p') ? ' · ' + esc(o.info(pit, 'p')) : '') + '</p>';
    if (o.mePick) html += '<p class="lu-mepick">' + t('luMe') + ' <select id="lu-me">' + starters.map((p) => '<option value="' + esc(p.name) + '"' + (p.name === meName ? ' selected' : '') + '>' + esc(p.pos) + ' #' + p.num + ' ' + esc(p.name) + '</option>').join('') + '</select></p>';
    if (note) html += '<p class="lu-note">' + esc(note) + '</p>';
    html += '<p class="dim small">' + t('luFavNote') + '</p></div></div>';
    // bench
    const bn = bench();
    html += '<h3>' + t('edBench') + '</h3><div class="lu-bench-cards">' + (bn.length ? bn.map((p) => card(p, 'bench')).join('') : '<span class="dim">–</span>') + '</div>';
    // designated hitter: a bench player bats in place of one fielder (usually the pitcher)
    const allBench = o.team.lineup.filter((p) => !starters.some((s) => s.name === p.name));
    if (allBench.length) {
      html += '<div class="lu-dh"><label><input type="checkbox" id="lu-dh"' + (dh ? ' checked' : '') + '> ' + t('dhUse') + '</label>';
      if (dh) {
        html += ' · ' + t('dhPlayer') + ' <select id="lu-dh-name">' + allBench.map((b) => '<option value="' + esc(b.name) + '"' + (b.name === dh.name ? ' selected' : '') + '>#' + b.num + ' ' + esc(b.name) + ' (' + grades(b) + ')</option>').join('') + '</select>';
        html += ' ' + t('dhFor') + ' <select id="lu-dh-for">' + starters.map((p) => '<option value="' + esc(p.name) + '"' + (p.name === dh.for ? ' selected' : '') + '>' + p.pos + ' #' + p.num + ' ' + esc(p.name) + '</option>').join('') + '</select>';
        html += '<div class="dim small">' + t('dhNote') + '</div>';
      }
      html += '</div>';
    }
    html += '<div class="ed-actions"><button id="lu-reset">' + t('luReset') + '</button><button id="lu-back"><span class="key">Esc</span>' + t('back') + '</button><button id="lu-go" class="primary"><span class="key">Enter</span>' + t('playBall') + '</button></div>';
    root.innerHTML = html;
  }

  // ---- Moves
  const idxOf = (name) => starters.findIndex((p) => p.name === name);
  function moveInOrder(from, to) {
    const [p] = starters.splice(from, 1);
    starters.splice(to, 0, p);
    note = t('luMoved', { name: p.name, n: to + 1 });
  }
  function swapPos(a, b) {
    const pa = starters[a].pos;
    starters[a].pos = starters[b].pos;
    starters[b].pos = pa;
    note = t('luSwapped', { a: starters[a].name, pa: starters[a].pos, b: starters[b].name, pb: starters[b].pos });
  }
  function bringIn(benchName, starterIdx) {
    const b = o.team.lineup.find((p) => p.name === benchName);
    const out = starters[starterIdx];
    if (!b || !out) return;
    if (dh && dh.for === out.name) dh.for = b.name;
    if (dh && dh.name === b.name) dh = null;
    starters[starterIdx] = { ...b, pos: out.pos }; // takes his spot in the order and his position
    note = t('luIn', { inn: b.name, out: out.name, pos: out.pos });
  }
  // what happens when "src" is dropped on "dst" (or clicked one after the other)
  function act(src, dst) {
    if (!src || !dst || src.name === dst.name) return;
    const si = idxOf(src.name);
    const di = idxOf(dst.name);
    if (src.kind === 'bench') {
      if (di >= 0) bringIn(src.name, di);
    } else if (dst.kind === 'bench') {
      if (si >= 0) bringIn(dst.name, si);
    } else if (dst.kind === 'order' && si >= 0 && di >= 0) moveInOrder(si, di);
    else if (dst.kind === 'field' && si >= 0 && di >= 0) swapPos(si, di);
    picked = null;
    render();
  }

  // ---- Mouse: drag and drop, or click + click
  let dragSrc = null;
  const targetOf = (el) => {
    const c = el && el.closest && el.closest('[data-kind]');
    if (!c || !root.contains(c)) return null;
    return { kind: c.dataset.kind, name: c.dataset.name, el: c };
  };
  function onDragStart(ev) {
    const s = targetOf(ev.target);
    if (!s) return;
    dragSrc = s;
    picked = null;
    s.el.classList.add('dragging');
    try {
      ev.dataTransfer.setData('text/plain', s.name);
      ev.dataTransfer.effectAllowed = 'move';
    } catch (e) {
      /* old browsers */
    }
  }
  function onDragOver(ev) {
    const d = targetOf(ev.target);
    if (!dragSrc || !d) return;
    ev.preventDefault();
    for (const x of root.querySelectorAll('.drop-here')) if (x !== d.el) x.classList.remove('drop-here');
    d.el.classList.add('drop-here');
  }
  function onDrop(ev) {
    const d = targetOf(ev.target);
    if (!dragSrc || !d) return;
    ev.preventDefault();
    const s = dragSrc;
    dragSrc = null;
    act(s, d);
  }
  function onDragEnd() {
    dragSrc = null;
    if (root) for (const x of root.querySelectorAll('.drop-here, .dragging')) x.classList.remove('drop-here', 'dragging');
  }

  function onChange(ev) {
    const el = ev.target;
    if (el.id === 'lu-dh') {
      if (el.checked) {
        const b = o.team.lineup.find((p) => !starters.some((s) => s.name === p.name));
        const pit = starters.find((p) => p.pos === 'P') || starters[starters.length - 1];
        dh = b ? { name: b.name, for: pit.name } : null;
      } else dh = null;
    } else if (el.id === 'lu-dh-name') dh.name = el.value;
    else if (el.id === 'lu-dh-for') dh.for = el.value;
    else if (el.id === 'lu-me') meName = el.value;
    else return;
    render();
  }
  function onClick(ev) {
    const b = ev.target.closest('button');
    if (b && root.contains(b)) {
      if (b.id === 'lu-reset') {
        starters = initial.map((p) => ({ ...p }));
        dh = null;
        picked = null;
        note = '';
        render();
      } else if (b.id === 'lu-back') back();
      else if (b.id === 'lu-go') done();
      return;
    }
    if (ev.target.closest('input, select, label')) return;
    // click mode: the first click picks a player, the second click says where he goes
    const d = targetOf(ev.target);
    if (!d) {
      if (picked) {
        picked = null;
        note = '';
        render();
      }
      return;
    }
    if (!picked) {
      picked = { kind: d.kind, name: d.name };
      note = t('luPicked', { name: d.name });
      render();
    } else if (picked.name === d.name) {
      picked = null;
      note = '';
      render();
    } else act(picked, d);
  }
  function done() {
    if (busy) return;
    busy = true;
    const lineup = starters.map((p) => ({ ...p }));
    if (dh) {
      // the DH bats in the fielder's spot; the fielder plays defense only (listed last, does not bat)
      const i = lineup.findIndex((p) => p.name === dh.for);
      const b = o.team.lineup.find((p) => p.name === dh.name);
      if (i >= 0 && b) {
        const fielder = lineup[i];
        lineup[i] = { ...b, pos: 'DH' };
        lineup.push({ ...fielder, noBat: true });
      }
    }
    o.onDone({ ...o.team, lineup, roster: o.team.lineup.map((p) => ({ ...p })), me: meOk() });
  }
  function back() {
    if (o.onBack) o.onBack();
  }
  function key(k) {
    const el = document.activeElement;
    if (k === 'Enter' && el && (el.tagName === 'SELECT' || el.tagName === 'BUTTON')) return false;
    if (k === 'Enter') done();
    else if (k === 'Escape') {
      if (picked) {
        picked = null;
        note = '';
        render();
      } else back();
    } else return false;
    return true;
  }

  BB.Lineup = {
    open(container, opts) {
      root = container;
      o = opts;
      busy = false;
      dh = null;
      picked = null;
      note = '';
      meName = opts.meName || null;
      // 10 fielders: no CF, but left-centre (LC) and right-centre (RC)
      const ten = opts.players === 10;
      initial = opts.lineup.lineup.map((p) => (ten && p.pos === 'CF' ? { ...p, pos: 'RC' } : !ten && p.pos === 'RC' ? { ...p, pos: 'CF' } : { ...p }));
      starters = initial.map((p) => ({ ...p }));
      if (!root.dataset.bound) {
        root.addEventListener('change', onChange);
        root.addEventListener('click', onClick);
        root.addEventListener('dragstart', onDragStart);
        root.addEventListener('dragover', onDragOver);
        root.addEventListener('drop', onDrop);
        root.addEventListener('dragend', onDragEnd);
        root.dataset.bound = '1';
      }
      render();
    },
    render,
    key,
  };
})();
