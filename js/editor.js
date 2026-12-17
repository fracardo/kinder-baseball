/* Team editor: change numbers, names, grades, favourite position, pitcher and batting order.
 * Changes are saved in this browser right away (localStorage). */
(function () {
  const BB = (window.BB = window.BB || {});
  const t = (k, p) => BB.i18n.t(k, p);
  const GRADES = ['A', 'B', 'C', 'D', 'E'];
  let teamIdx = 0;
  let root = null;
  const MIN = 9; // enough players for a game

  // In-page "are you sure?" box (the browser's own confirm() popup is blocked in some viewers)
  BB.ask = function (text, onYes) {
    const old = document.getElementById('ask');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'ask';
    box.className = 'ask';
    box.innerHTML = '<div class="ask-box"><p></p><div class="ask-btns"><button class="no"><span class="key">Esc</span>' + t('no') + '</button><button class="yes primary"><span class="key">Enter</span>' + t('yes') + '</button></div></div>';
    box.querySelector('p').textContent = text;
    const close = (yes) => {
      document.removeEventListener('keydown', onKey, true);
      box.remove();
      if (yes) onYes();
    };
    const onKey = (ev) => {
      ev.stopPropagation(); // the screen behind does not get the key
      ev.preventDefault();
      if (ev.key === 'Enter') close(true);
      else if (ev.key === 'Escape') close(false);
    };
    box.querySelector('.yes').addEventListener('click', (ev) => {
      ev.stopPropagation();
      close(true);
    });
    box.querySelector('.no').addEventListener('click', (ev) => {
      ev.stopPropagation();
      close(false);
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(box);
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const team = () => BB.presetTeams[teamIdx];
  const save = () => BB.saveRoster(team().id, team().lineup);

  function select(field, i, value, options, labelOf) {
    return (
      '<select data-f="' + field + '" data-i="' + i + '">' +
      options.map((o) => '<option value="' + o + '"' + (o === value ? ' selected' : '') + '>' + esc(labelOf ? labelOf(o) : o) + '</option>').join('') +
      '</select>'
    );
  }

  function render() {
    if (!root) return;
    const tm = team();
    let html = '<div class="ed-top"><label>' + t('edTeam') + ' <select id="ed-team">';
    BB.presetTeams.forEach((x, i) => (html += '<option value="' + i + '"' + (i === teamIdx ? ' selected' : '') + '>' + esc(x.name) + '</option>'));
    html += '</select></label><span class="ed-note">' + t('edNote') + '</span></div>';
    html += '<table class="ed"><tr><th></th><th>' + t('edOrder') + '</th><th>#</th><th>' + t('edName') + '</th><th title="' + t('edSpdT') + '">' + t('edSpd') + '</th><th title="' + t('edConT') + '">' + t('edCon') + '</th><th title="' + t('edPowT') + '">' + t('edPow') + '</th><th title="' + t('edDefT') + '">' + t('edDef') + '</th><th title="' + t('edVeloT') + '">' + t('edVelo') + '</th><th title="' + t('edCtlT') + '">' + t('edCtl') + '</th><th title="' + t('edBatsT') + '">' + t('edBats') + '</th><th title="' + t('edThrowsT') + '">' + t('edThrows') + '</th><th>' + t('edFav') + '</th><th title="' + t('edPitT') + '">' + t('edPit') + '</th><th></th></tr>';
    tm.lineup.forEach((p, i) => {
      const role = i < 9 ? 'start' : i === 9 ? 'tenth' : 'bench';
      if (i === 9) html += '<tr class="ed-sep"><td colspan="15">' + t('edTenth') + '</td></tr>';
      if (i === 10) html += '<tr class="ed-sep"><td colspan="15">' + t('edBench') + '</td></tr>';
      html +=
        '<tr class="' + role + '"><td class="n">' + (i + 1) + '</td>' +
        '<td class="mv"><button data-up="' + i + '" title="' + t('edUp') + '"' + (i === 0 ? ' disabled' : '') + '>▲</button><button data-down="' + i + '" title="' + t('edDown') + '"' + (i === tm.lineup.length - 1 ? ' disabled' : '') + '>▼</button></td>' +
        '<td><input type="number" min="0" max="99" data-f="num" data-i="' + i + '" value="' + esc(p.num) + '"></td>' +
        '<td><input type="text" maxlength="24" data-f="name" data-i="' + i + '" value="' + esc(p.name) + '"></td>' +
        '<td>' + select('spd', i, p.spd || 'C', GRADES) + '</td>' +
        '<td>' + select('con', i, p.con || 'C', GRADES) + '</td>' +
        '<td>' + select('pow', i, p.pow || 'C', GRADES) + '</td>' +
        '<td>' + select('def', i, p.def || 'C', GRADES) + '</td>' +
        '<td>' + select('velo', i, p.velo || 'C', GRADES) + '</td>' +
        '<td>' + select('ctl', i, p.ctl || 'C', GRADES) + '</td>' +
        '<td>' + select('bats', i, p.bats || 'R', ['R', 'L', 'S']) + '</td>' +
        '<td>' + select('throws', i, p.throws || 'R', ['R', 'L']) + '</td>' +
        '<td>' + select('fav', i, p.fav || '', [''].concat(BB.POSITIONS), (o) => o || '–') + '</td>' +
        '<td class="pit"><input type="checkbox" data-f="pitcher" data-i="' + i + '"' + (p.pitcher ? ' checked' : '') + '></td>' +
        '<td class="del"><button data-del="' + i + '" title="' + t('edDelete') + '"' + (tm.lineup.length <= MIN ? ' disabled' : '') + '>\u2716</button></td></tr>';
    });
    html += '</table>';
    html += '<div class="ed-actions"><button id="ed-add">+ ' + t('edAdd') + '</button><span class="ed-count">' + t('edCount', { n: tm.lineup.length }) + '</span><span style="flex:1"></span><button id="ed-reset">' + t('edReset') + '</button><button id="ed-back" class="primary"><span class="key">Esc</span>' + t('back') + '</button></div>';
    html += '<p class="help">' + t('edHelp') + '</p>';
    root.innerHTML = html;
  }

  function onChange(ev) {
    const el = ev.target;
    if (el.id === 'ed-team') {
      teamIdx = Number(el.value);
      return render();
    }
    const f = el.dataset.f;
    if (!f) return;
    const p = team().lineup[Number(el.dataset.i)];
    if (f === 'num') {
      // numbers must stay different within a team
      const v = Math.max(0, Math.min(99, parseInt(el.value, 10) || 0));
      const other = team().lineup.find((x) => x !== p && x.num === v);
      if (other) {
        el.value = p.num;
        el.setCustomValidity(t('edNumTaken', { num: v, name: other.name }));
        el.reportValidity();
        setTimeout(() => el.setCustomValidity(''), 2500);
        return;
      }
      el.setCustomValidity('');
      p.num = v;
    }
    else if (f === 'name') {
      // names must stay different within a team (the season stats are kept by name)
      const v = el.value.trim();
      if (v && !team().lineup.some((x) => x !== p && x.name === v)) p.name = v;
      else el.value = p.name;
    }
    else if (f === 'pitcher') p.pitcher = el.checked;
    else p[f] = el.value;
    save();
  }

  function onClick(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    const L = team().lineup;
    if (b.dataset.up !== undefined || b.dataset.down !== undefined) {
      const i = Number(b.dataset.up !== undefined ? b.dataset.up : b.dataset.down);
      const j = b.dataset.up !== undefined ? i - 1 : i + 1;
      if (j < 0 || j >= L.length) return;
      [L[i], L[j]] = [L[j], L[i]];
      save();
      render();
    } else if (b.dataset.del !== undefined) {
      const i = Number(b.dataset.del);
      if (L.length <= MIN) return;
      const who = L[i];
      BB.ask(t('edDeleteQ', { name: who.name }), () => {
        const k = L.indexOf(who);
        if (k < 0 || L.length <= MIN) return;
        L.splice(k, 1);
        save();
        render();
      });
    } else if (b.id === 'ed-add') {
      // a new player at the end of the bench, with a name nobody else has
      let n = 1;
      while (L.some((p) => p.name === t('edNewName', { n }))) n++;
      L.push({ name: t('edNewName', { n }), num: BB.freeNum(L), spd: 'C', con: 'C', pow: 'C', def: 'C', velo: 'C', ctl: 'C', bats: 'R', throws: 'R', fav: '', pitcher: false, pos: 'BN' });
      save();
      render();
      const inp = root.querySelector('input[data-f=name][data-i="' + (L.length - 1) + '"]');
      if (inp) {
        inp.focus();
        inp.select();
      }
    } else if (b.id === 'ed-reset') {
      const id = team().id;
      BB.ask(t('edResetQ', { team: team().name }), () => {
        BB.resetRoster(id);
        render();
      });
    } else if (b.id === 'ed-back') {
      BB.Editor.onBack && BB.Editor.onBack();
    }
  }

  BB.Editor = {
    open(container, idx) {
      root = container;
      if (idx !== undefined) teamIdx = idx;
      if (!root.dataset.bound) {
        root.addEventListener('change', onChange);
        root.addEventListener('click', onClick);
        root.dataset.bound = '1';
      }
      render();
    },
    render,
    onBack: null,
  };
})();
