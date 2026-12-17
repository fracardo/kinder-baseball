/* Draws the 2D diamond on the canvas and animates the ball, fielders and runners. */
(function () {
  const BB = (window.BB = window.BB || {});
  const E = () => BB.Engine;

  const W = 900;
  const H = 620;
  const S = 1.45; // pixels per foot
  const HOME = { x: W / 2, y: H - 70 }; // room behind home plate for foul territory

  const px = (p) => ({ x: HOME.x + p.x * S, y: HOME.y - p.y * S });

  const view = {
    fielders: [],
    runners: new Map(), // key -> { x, y, alpha, label, color }
    ball: { x: 0, y: 60, h: 0, visible: false },
    banner: null,
    fieldColor: '#888',
    batColor: '#888',
  };
  let canvas;
  let g;
  let speed = 1;
  const tweens = [];

  // ---- Tweening
  function tween(obj, to, ms, lin) {
    ms = ms / speed;
    // a new movement replaces an older one of the same thing (e.g. a fielder redirected to take a throw)
    for (let i = tweens.length - 1; i >= 0; i--) {
      const old = tweens[i];
      if (old.obj === obj && Object.keys(to).some((k) => k in old.to)) {
        tweens.splice(i, 1);
        old.resolve();
      }
    }
    return new Promise((resolve) => {
      const from = {};
      for (const k in to) from[k] = obj[k];
      tweens.push({ obj, from, to, start: performance.now(), ms: Math.max(1, ms), resolve, lin: !!lin });
    });
  }
  function wait(ms) {
    return new Promise((r) => setTimeout(r, ms / speed));
  }
  // While a decision is pending, time stands still: no tween advances
  let frozenAt = null;
  function setFrozen(on) {
    const now = performance.now();
    if (on && frozenAt === null) frozenAt = now;
    else if (!on && frozenAt !== null) {
      const delta = now - frozenAt;
      for (const tw of tweens) tw.start += delta;
      frozenAt = null;
    }
  }
  function stepTweens(now) {
    if (frozenAt !== null) return;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      let k = Math.min(1, (now - tw.start) / tw.ms);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in-out
      for (const key in tw.to) tw.obj[key] = tw.from[key] + (tw.to[key] - tw.from[key]) * (tw.lin ? k : e);
      if (k >= 1) {
        tweens.splice(i, 1);
        tw.resolve();
      }
    }
  }

  // ---- Drawing
  function drawField() {
    // stands / outside the fence
    g.fillStyle = '#2f5d34';
    g.fillRect(0, 0, W, H);

    // foul territory: a grass strip along both foul lines and behind home plate (beyond it: the stands)
    const fenceR = 330 * S;
    g.save();
    g.beginPath();
    g.arc(HOME.x, HOME.y, fenceR, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = '#549c45';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 2 * E().FOUL_W * S;
    g.beginPath();
    const fl0 = px(E().toXY(330, -45));
    const fr2 = px(E().toXY(330, 45));
    g.moveTo(fl0.x, fl0.y);
    g.lineTo(HOME.x, HOME.y);
    g.lineTo(fr2.x, fr2.y);
    g.stroke();
    g.restore();
    g.lineCap = 'butt';
    g.lineJoin = 'miter';

    // outfield grass wedge
    const a0 = -Math.PI / 2 - Math.PI / 4;
    const a1 = -Math.PI / 2 + Math.PI / 4;
    g.beginPath();
    g.moveTo(HOME.x, HOME.y);
    g.arc(HOME.x, HOME.y, fenceR, a0, a1);
    g.closePath();
    g.fillStyle = '#5fae4e';
    g.fill();
    // mowing stripes
    g.save();
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let r = 40; r < 340; r += 40) {
      g.beginPath();
      g.arc(HOME.x, HOME.y, (r + 20) * S, 0, Math.PI * 2);
      g.arc(HOME.x, HOME.y, r * S, 0, Math.PI * 2, true);
      g.fill();
    }
    g.restore();
    // fence
    g.beginPath();
    g.arc(HOME.x, HOME.y, fenceR, a0, a1);
    g.strokeStyle = '#f3d36b';
    g.lineWidth = 5;
    g.stroke();

    // infield dirt: as on a real field, the grass line is an arc around the pitcher's mound
    // (95 ft from the rubber), from foul line to foul line
    const b = E().BASE_XY.map(px);
    const rubber = px({ x: 0, y: 60.5 });
    const dirtR = 95 * S;
    const onLine = 127.6; // where that arc meets the foul lines (feet from home)
    const fr = px(E().toXY(onLine, 45));
    const fl = px(E().toXY(onLine, -45));
    g.beginPath();
    g.moveTo(HOME.x, HOME.y);
    g.lineTo(fr.x, fr.y);
    g.arc(rubber.x, rubber.y, dirtR, Math.atan2(fr.y - rubber.y, fr.x - rubber.x), Math.atan2(fl.y - rubber.y, fl.x - rubber.x), true);
    g.closePath();
    g.fillStyle = '#c99a63';
    g.fill();
    // infield grass: the square inside the base paths
    const inset = 4 * S;
    g.beginPath();
    g.moveTo(b[0].x, b[0].y - inset * 1.41);
    g.lineTo(b[1].x - inset * 1.41, b[1].y);
    g.lineTo(b[2].x, b[2].y + inset * 1.41);
    g.lineTo(b[3].x + inset * 1.41, b[3].y);
    g.closePath();
    g.fillStyle = '#5fae4e';
    g.fill();
    // dirt around first, second and third base (only in fair territory, like on a real field)
    g.save();
    g.beginPath();
    g.moveTo(HOME.x, HOME.y);
    g.arc(HOME.x, HOME.y, 400 * S, -Math.PI / 2 - Math.PI / 4, -Math.PI / 2 + Math.PI / 4);
    g.closePath();
    g.clip();
    g.fillStyle = '#c99a63';
    for (let i = 1; i <= 3; i++) {
      g.beginPath();
      g.arc(b[i].x, b[i].y, 13 * S, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    // dirt circle around home plate
    g.fillStyle = '#c99a63';
    g.beginPath();
    g.arc(HOME.x, HOME.y, 13 * S, 0, Math.PI * 2);
    g.fill();
    // mound
    const m = px({ x: 0, y: 60 });
    g.beginPath();
    g.arc(m.x, m.y, 9 * S, 0, Math.PI * 2);
    g.fillStyle = '#d4a670';
    g.fill();
    g.fillStyle = '#fff';
    g.fillRect(m.x - 5, m.y - 1.5, 10, 3);

    // foul lines
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const ang of [45, -45]) {
      const end = px(E().toXY(325, ang));
      g.beginPath();
      g.moveTo(HOME.x, HOME.y);
      g.lineTo(end.x, end.y);
      g.stroke();
    }
    // U10: white halfway marks on the base paths: across the path between the bases,
    // and only on the foul side of the line between home and first / home and third
    {
      const B = E().BASE_XY;
      g.strokeStyle = '#fff';
      g.lineWidth = 2; // same as the foul lines
      const mark = (p1, p2) => {
        const a1 = px(p1);
        const a2 = px(p2);
        g.beginPath();
        g.moveTo(a1.x, a1.y);
        g.lineTo(a2.x, a2.y);
        g.stroke();
      };
      for (const [i, j] of [[1, 2], [2, 3]]) {
        const p = B[i];
        const q = B[j];
        const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const nx = -(q.y - p.y) / len;
        const ny = (q.x - p.x) / len;
        mark({ x: m.x + nx * 4, y: m.y + ny * 4 }, { x: m.x - nx * 4, y: m.y - ny * 4 });
      }
      for (const ang of [45, -45]) {
        const m = E().toXY(45, ang); // halfway to first or third (90 ft)
        const out = E().toXY(1, ang + (ang > 0 ? 90 : -90)); // a step away from fair territory
        mark(m, { x: m.x + out.x * 8, y: m.y + out.y * 8 });
      }
    }
    // bases: first and third lie completely in fair territory (their outer corner on the base point),
    // second base is centred on its corner
    g.fillStyle = '#fff';
    const half = 6;
    for (let i = 1; i <= 3; i++) {
      // shift towards the middle of the diamond by half a diagonal
      const dx = i === 1 ? -half * 1.41 : i === 3 ? half * 1.41 : 0;
      const dy = i === 2 ? half * 1.41 : 0; // second base moved in the same amount, so the bags form a square
      g.save();
      g.translate(b[i].x + dx, b[i].y + dy);
      g.rotate(Math.PI / 4);
      g.fillRect(-half, -half, half * 2, half * 2);
      g.restore();
    }
    // home plate: its point sits where the foul lines meet, the plate faces the pitcher
    g.beginPath();
    g.moveTo(HOME.x, HOME.y);
    g.lineTo(HOME.x + 7, HOME.y - 7);
    g.lineTo(HOME.x + 7, HOME.y - 13);
    g.lineTo(HOME.x - 7, HOME.y - 13);
    g.lineTo(HOME.x - 7, HOME.y - 7);
    g.closePath();
    g.fill();
  }

  function drawPerson(p, color, label, alpha, r, accent, ink) {
    const q = px(p);
    g.globalAlpha = alpha === undefined ? 1 : alpha;
    g.beginPath();
    g.arc(q.x, q.y + 3, r, 0, Math.PI * 2);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fill();
    g.beginPath();
    g.arc(q.x, q.y, r, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = accent || '#fff';
    g.stroke();
    g.fillStyle = ink || '#fff';
    g.font = 'bold 10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, q.x, q.y + 0.5);
    g.globalAlpha = 1;
  }

  // A small ballplayer: cap (or helmet), jersey with number, glove (or bat), legs that move while running.
  // o = the object on the field (x, y in feet), the rest describes how he looks.
  function drawPlayer(o, look) {
    const q = px(o);
    const now = performance.now();
    // running? (moved since the last frame) -> legs swing, facing the way he runs
    const mdx = o._lx === undefined ? 0 : q.x - o._lx;
    const mdy = o._ly === undefined ? 0 : q.y - o._ly;
    const moving = Math.hypot(mdx, mdy) > 0.15;
    o._lx = q.x;
    o._ly = q.y;
    if (moving) o._face = mdx < -0.05 ? -1 : mdx > 0.05 ? 1 : o._face || 1;
    const face = o._face || (q.x > HOME.x ? -1 : 1);
    const k = look.big ? 1.25 : 1;
    const step = moving ? Math.sin(now / 55) * 3.2 * k : 0;
    g.save();
    g.globalAlpha = look.alpha === undefined ? 1 : look.alpha;
    g.translate(q.x, q.y);
    g.scale(k, k);
    // "you": a golden ring on the ground and a tag above the head
    if (look.me) {
      g.beginPath();
      g.ellipse(0, 3, 13, 6, 0, 0, Math.PI * 2);
      g.strokeStyle = '#ffd166';
      g.lineWidth = 2.5;
      g.stroke();
    }
    // shadow
    g.beginPath();
    g.ellipse(0, 3, 8, 3.2, 0, 0, Math.PI * 2);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fill();
    // legs (white baseball pants, dark socks)
    g.lineCap = 'round';
    g.lineWidth = 3.4;
    g.strokeStyle = '#eef0f2';
    g.beginPath();
    g.moveTo(-2.5, -7);
    g.lineTo(-2.5 + step * 0.6, 2);
    g.moveTo(2.5, -7);
    g.lineTo(2.5 - step * 0.6, 2);
    g.stroke();
    g.strokeStyle = look.accent || '#222';
    g.lineWidth = 3.4;
    g.beginPath();
    g.moveTo(-2.5 + step * 0.6, 0);
    g.lineTo(-2.5 + step * 0.6, 2.5);
    g.moveTo(2.5 - step * 0.6, 0);
    g.lineTo(2.5 - step * 0.6, 2.5);
    g.stroke();
    // arms
    const swing = moving ? -step * 0.8 : 0;
    g.strokeStyle = '#e9b58f';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(-5.5, -16);
    g.lineTo(-7.5 + swing, -9);
    g.moveTo(5.5, -16);
    g.lineTo(7.5 - swing, -9);
    g.stroke();
    // jersey
    g.fillStyle = look.color;
    g.strokeStyle = look.accent || '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    if (g.roundRect) g.roundRect(-6, -19, 12, 13, 3);
    else g.rect(-6, -19, 12, 13);
    g.fill();
    g.stroke();
    // number on the jersey
    if (look.num !== undefined && look.num !== null && look.num !== '') {
      g.fillStyle = look.ink || '#fff';
      g.font = 'bold 7.5px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(look.num), 0, -12.3);
    }
    // glove (fielders) on the side he faces, or the bat (batter, over the shoulder)
    if (look.glove) {
      g.fillStyle = '#8a5a2b';
      g.beginPath();
      g.arc(face * (8 - swing * face * 0.3), -9.5, 2.8, 0, Math.PI * 2);
      g.fill();
    }
    if (look.bat) {
      const side = look.bat; // -1: right-handed batter (stands on the third-base side), 1: lefty
      g.strokeStyle = '#c8954f';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(-side * 5, -14);
      g.lineTo(-side * 12, -27);
      g.stroke();
    }
    // head
    g.fillStyle = '#f0c29b';
    g.beginPath();
    g.arc(0, -23, 4.3, 0, Math.PI * 2);
    g.fill();
    // cap with a brim, or a batting helmet
    g.fillStyle = look.helmet ? shade(look.color, -0.25) : look.color;
    g.beginPath();
    g.arc(0, -24.2, 4.6, Math.PI, 0);
    g.fill();
    if (look.helmet) {
      g.beginPath();
      g.arc(0, -23.5, 4.9, Math.PI * 0.95, Math.PI * 1.25);
      g.lineTo(0, -23.5);
      g.fill();
    } else {
      g.fillRect(face > 0 ? 1 : -6.5, -24.6, 5.5, 1.8);
    }
    // the position under his feet (fielders), so kids learn the names
    if (look.tag) {
      g.font = 'bold 8px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 2.5;
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.strokeText(look.tag, 0, 9);
      g.fillStyle = '#fff';
      g.fillText(look.tag, 0, 9);
    }
    if (look.me) {
      g.font = '900 9px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#ffd166';
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.lineWidth = 3;
      const lbl = BB.i18n ? BB.i18n.t('meTag') : 'DU';
      g.strokeText(lbl, 0, -34);
      g.fillText(lbl, 0, -34);
    }
    g.restore();
  }
  // a colour a bit darker (amt < 0) or lighter
  function shade(hex, amt) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const f = (c) => Math.max(0, Math.min(255, Math.round(c + (amt < 0 ? c : 255 - c) * amt)));
    return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((c) => c.toString(16).padStart(2, '0')).join('');
  }

  // mode "one fielder": where the ball is going (shown while you choose your job)
  function drawHint(now) {
    const q = px(view.hint);
    const r = 10 + Math.sin(now / 160) * 2.5;
    g.save();
    g.strokeStyle = '#ffd166';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(q.x, q.y, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(q.x - 6, q.y - 6);
    g.lineTo(q.x + 6, q.y + 6);
    g.moveTo(q.x + 6, q.y - 6);
    g.lineTo(q.x - 6, q.y + 6);
    g.stroke();
    g.restore();
  }

  function drawBall() {
    const bl = view.ball;
    if (!bl.visible) return;
    const q = px(bl);
    // shadow on the ground
    g.beginPath();
    g.ellipse(q.x, q.y, 5, 3, 0, 0, Math.PI * 2);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fill();
    // ball, lifted by its height
    const lift = bl.h * S * 0.6;
    const r = 4.5 + bl.h * 0.05;
    g.beginPath();
    g.arc(q.x, q.y - lift, r, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.strokeStyle = '#d33';
    g.lineWidth = 1;
    g.stroke();
  }

  function drawBanner(now) {
    const bn = view.banner;
    if (!bn) return;
    const k = (now - bn.start) / bn.ms;
    if (k >= 1) {
      view.banner = null;
      return;
    }
    const alpha = k < 0.1 ? k / 0.1 : k > 0.8 ? (1 - k) / 0.2 : 1;
    const scale = 1 + Math.max(0, 0.15 - k) * 2;
    g.save();
    g.globalAlpha = alpha;
    g.translate(W / 2, H / 2 - 40);
    g.scale(scale, scale);
    g.font = '900 64px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // stay inside the part of the field a phone shows
    const tw = g.measureText(bn.text).width;
    if (tw > 620) g.scale(620 / tw, 620 / tw);
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.strokeText(bn.text, 0, 0);
    g.fillStyle = bn.color || '#fff';
    g.fillText(bn.text, 0, 0);
    g.restore();
  }

  function frame(now) {
    stepTweens(now);
    drawField();
    // draw from the back (outfield) to the front (home plate), so nearer players stand in front
    const all = [];
    for (const f of view.fielders) all.push({ o: f, kind: 'f' });
    for (const r of view.runners.values()) {
      if (r.base !== undefined) Object.assign(r, pathPoint(r.base, r.d));
      all.push({ o: r, kind: 'r' });
    }
    all.sort((a, b) => b.o.y - a.o.y);
    for (const it of all) {
      const o = it.o;
      if (it.kind === 'f') {
        const pl = fielderPlayer(o.pos);
        drawPlayer(o, { color: view.fieldColor, accent: view.fieldAccent, ink: view.fieldInk, num: pl ? pl.num : '', tag: o.pos, glove: true, me: isMe(view.ft, pl), big: isMe(view.ft, pl) });
      } else {
        const pl = o.idx !== undefined && view.state ? view.state.teams[view.bt].lineup[o.idx] : null;
        const batting = o.base === undefined && Math.abs(o.y - 3) < 0.01;
        drawPlayer(o, { color: o.color, accent: view.batAccent, ink: view.batInk, num: o.label, alpha: o.alpha, helmet: true, bat: batting ? (view.batSide > 0 ? 1 : -1) : 0, me: isMe(view.bt, pl), big: isMe(view.bt, pl) });
      }
    }
    if (view.hint) drawHint(now);
    drawBall();
    drawBanner(now);
    requestAnimationFrame(frame);
  }

  // which player of the fielding team stands at this position
  function fielderPlayer(pos) {
    const st = view.state;
    if (!st) return null;
    const L = st.teams[view.ft].lineup;
    return L.find((p) => p.pos === pos) || (pos === 'RC' ? L.find((p) => p.pos === 'CF') : null) || null;
  }
  // the player you play yourself (mode "one fielder")
  function isMe(team, pl) {
    const me = view.state && view.state.me;
    return !!(me && pl && team === me.team && pl.name === me.name);
  }

  // A point d feet along the base path, starting at base b
  function pathPoint(b, d) {
    const B = E().BASE_XY;
    const seg = Math.min(3 - Math.min(b, 3) + (b >= 4 ? 0 : 0), Math.floor(d / 90));
    const from = Math.min(4, b + seg);
    const to = Math.min(4, from + 1);
    const k = Math.min(1, (d - seg * 90) / 90);
    if (from >= 4) return { x: B[4].x, y: B[4].y };
    return { x: B[from].x + (B[to].x - B[from].x) * k, y: B[from].y + (B[to].y - B[from].y) * k };
  }

  // Real seconds are long; animations run faster than real time by this factor
  const TIME = 450; // milliseconds of animation per real second

  function runnerKey(team, idx, batter) {
    return team + '-' + idx + (batter ? '-bat' : '');
  }

  // The ball in the air from where it is now to a point; height rises and falls
  function flyArc(target, peak, ms) {
    const start = { x: view.ball.x, y: view.ball.y };
    const arc = { k: 0 };
    const done = tween(arc, { k: 1 }, ms, true);
    let live = true;
    const tick = () => {
      view.ball.x = start.x + (target.x - start.x) * arc.k;
      view.ball.y = start.y + (target.y - start.y) * arc.k;
      view.ball.h = peak * 4 * arc.k * (1 - arc.k) + 1;
      if (live) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return done.then(() => {
      live = false;
      Object.assign(view.ball, { x: target.x, y: target.y, h: 0 });
    });
  }
  // The ball rolling along the ground and slowing down
  // roll the ball along the engine's (curved) ground path from time t0 to t1 (seconds after contact)
  function rollAlong(path, t0, t1, ms) {
    const k = { v: 0 };
    view.ball.h = 0;
    const done = tween(k, { v: 1 }, Math.max(30, ms), true);
    let live = true;
    const tick = () => {
      const p = path(t0 + (t1 - t0) * k.v);
      view.ball.x = p.x;
      view.ball.y = p.y;
      if (live) requestAnimationFrame(tick);
    };
    tick();
    return done.then(() => {
      live = false;
      const p = path(t1);
      view.ball.x = p.x;
      view.ball.y = p.y;
    });
  }
  function rollTo(target, ms) {
    view.ball.h = 0;
    return tween(view.ball, { x: target.x, y: target.y }, Math.max(30, ms));
  }

  // ---- Public API
  const R = {
    TIME,
    init(c) {
      canvas = c;
      canvas.width = W;
      canvas.height = H;
      g = canvas.getContext('2d');
      requestAnimationFrame(frame);
    },
    setSpeed(s) {
      speed = s;
    },
    wait,
    setupHalf(state) {
      const ft = E().fieldTeam(state);
      const bt = E().batTeam(state);
      view.state = state;
      view.ft = ft;
      view.bt = bt;
      view.fieldColor = state.teams[ft].color;
      view.batColor = state.teams[bt].color;
      view.fs = E().fielderSpeed(state);
      view.react = E().fielderReact(state);
      view.fieldAccent = state.teams[ft].accent;
      view.fieldInk = state.teams[ft].ink;
      view.batAccent = state.teams[bt].accent;
      view.batInk = state.teams[bt].ink;
      view.fielders = E()
        .fielderLayout(state.settings.players)
        .map((f) => ({ pos: f.pos, x: f.x, y: f.y, hx: f.x, hy: f.y }));
      view.runners.clear();
      view.ball.visible = false;
      R.showBatter(state);
    },
    // After a play everyone jogs back to their position
    // a runner in scoring position: the catcher hurries back to protect home plate
    catcherHome() {
      const c = view.fielders.find((f) => f.pos === 'C');
      if (!c) return Promise.resolve();
      const spot = { x: 0, y: -4 };
      const d = Math.hypot(c.x - spot.x, c.y - spot.y);
      if (d < 3) return Promise.resolve();
      return tween(c, spot, Math.max(200, (d / (view.fs || 20)) * TIME));
    },
    resetFielders() {
      return Promise.all(
        view.fielders.map((f) => {
          const d = Math.hypot(f.hx - f.x, f.hy - f.y);
          if (d < 1) return Promise.resolve();
          return tween(f, { x: f.hx, y: f.hy }, Math.min(1400, 300 + (d / 30) * TIME));
        })
      );
    },
    // Place runners exactly where the state says (after a play)
    syncRunners(state) {
      const bt = E().batTeam(state);
      const keep = new Set();
      for (let b = 1; b <= 3; b++) {
        const idx = state.bases[b];
        if (idx === null) continue;
        const key = runnerKey(bt, idx);
        keep.add(key);
        const p = E().BASE_XY[b];
        const sp = view.runners.get(key) || { color: view.batColor };
        const pl = state.teams[bt].lineup[idx];
        Object.assign(sp, { x: p.x, y: p.y, alpha: 1, idx, label: String(pl.num), speed: E().runnerV(state, idx) });
        delete sp.base;
        view.runners.set(key, sp);
      }
      for (const k of [...view.runners.keys()]) if (!keep.has(k) && !k.endsWith('-bat')) view.runners.delete(k);
    },
    showBatter(state) {
      if (state.over) return;
      const bt = E().batTeam(state);
      const b = E().currentBatter(state);
      for (const k of [...view.runners.keys()]) if (k.endsWith('-bat')) view.runners.delete(k);
      const sx = E().batSide(state, b.player) === 'L' ? 9 : -9; // lefties stand in the box on the first-base side
      view.batSide = sx;
      view.runners.set(runnerKey(bt, b.idx, true), { x: sx, y: 3, alpha: 1, idx: b.idx, label: String(b.player.num), color: view.batColor, speed: E().runnerV(state, b.idx) });
    },
    // Before a play: every runner (and the batter) starts measuring from its base
    startPlay(state) {
      const bt = E().batTeam(state);
      for (let b = 1; b <= 3; b++) {
        const idx = state.bases[b];
        if (idx === null) continue;
        const sp = view.runners.get(runnerKey(bt, idx));
        if (sp) Object.assign(sp, { base: b, d: 0 });
      }
      const bat = E().currentBatter(state);
      const key = runnerKey(bt, bat.idx, true);
      const sp = view.runners.get(key);
      if (sp) {
        view.runners.delete(key);
        Object.assign(sp, { base: 0, d: 0 });
        view.runners.set(runnerKey(bt, bat.idx), sp);
      }
    },
    async pitch() {
      Object.assign(view.ball, { x: 0, y: 58, h: 4, visible: true });
      await tween(view.ball, { y: 0, h: 2 }, 420);
    },
    hideBall() {
      view.ball.visible = false;
    },
    // a pitch that hits the batter: it bounces off him and drops
    async ballToBatter() {
      const sg = view.batSide > 0 ? 1 : -1;
      await tween(view.ball, { x: 4 * sg, y: 3, h: 3 }, 120);
      await tween(view.ball, { x: 14 * sg, y: 12, h: 0 }, 300);
      view.ball.visible = false;
    },
    async ballToCatcher() {
      await tween(view.ball, { y: -5, h: 1 }, 120);
      view.ball.visible = false;
    },
    freeze(on) {
      setFrozen(on);
    },
    // The ball's flight and roll, timed like the rules engine: the fielder starts after
    // his reaction time and gets to the ball exactly when the engine says he does.
    async hit(play) {
      const T = TIME;
      const type = play.hit.type === 'bunt' ? 'ground' : play.hit.type;
      const tBall = play.tBall !== undefined ? play.tBall : play.time;
      const react = view.react;
      const f = play.fielder >= 0 ? view.fielders[play.fielder] : null;
      Object.assign(view.ball, { x: 0, y: 2, h: 3, visible: true });

      if (play.type === 'foul') {
        // a foul ball: it rolls (or flies) into foul territory, a fielder goes after it
        const end = type === 'ground' ? play.foulAt : play.landing;
        if (f) {
          const near = E().inFoulGround(end) ? end : { x: f.x + (end.x - f.x) * 0.7, y: f.y + (end.y - f.y) * 0.7 };
          wait(react * T).then(() => tween(f, E().insideWall(near, 6), Math.max(200, (type === 'ground' ? play.tFoul : play.tLand || 1.5) * T)));
        }
        if (type === 'ground') await rollAlong(play.path, 0, play.tFoul, play.tFoul * T);
        else {
          const peak = type === 'line' ? 14 : type === 'pop' ? 150 : 90;
          await flyArc(end, peak, (play.tLand || 1.5) * T);
          view.ball.h = 0;
        }
        await wait(250);
        return;
      }
      if (type === 'hr' || play.type === undefined) {
        // home run (or a foul ball): it flies away, the fielder only drifts towards the fence
        const target = play.landing;
        const peak = type === 'hr' ? 120 : 12;
        const ms = type === 'hr' ? 1.5 * T : 600;
        if (f) {
          const chase = E().insideWall({ x: f.x + (target.x - f.x) * 0.6, y: f.y + (target.y - f.y) * 0.6 }, 6);
          tween(f, chase, ms);
        }
        await flyArc(target, peak, ms);
        view.ball.visible = false;
        return;
      }

      const fieldAt = play.fieldAt || play.landing;
      const touch = play.touch; // an error: a fielder gets to the ball first, but it gets past him
      let fielderGo;
      if (f && touch && touch.i === play.fielder) {
        // misplayed: he gets there, the ball gets past him, he chases it
        fielderGo = wait(react * T)
          .then(() => tween(f, E().insideWall(touch.p), Math.max(50, (touch.t - react) * T)))
          .then(() => tween(f, E().insideWall(fieldAt), Math.max(50, (tBall - touch.t) * T)));
      } else {
        fielderGo = f ? wait(react * T).then(() => tween(f, E().insideWall(fieldAt), Math.max(50, (tBall - react) * T))) : Promise.resolve();
        if (touch && view.fielders[touch.i]) {
          const tf = view.fielders[touch.i];
          wait(react * T).then(() => tween(tf, touch.p, Math.max(50, (touch.t - react) * T)));
        }
      }
      const errorFlash = () => {
        if (touch && touch.label) R.banner(touch.label, '#ffd166', 900);
      };
      if (type === 'ground' && play.path && play.hit.type === 'ground') {
        // follow the real (maybe curving) path of the grounder
        if (touch) {
          // up to the fielder who misplays it, then it squirts away to where it is finally picked up
          await rollAlong(play.path, 0, touch.t, touch.t * T);
          errorFlash();
          await rollTo(fieldAt, (tBall - touch.t) * T);
        } else {
          await rollAlong(play.path, 0, tBall, tBall * T);
          if (Math.hypot(view.ball.x - fieldAt.x, view.ball.y - fieldAt.y) > 2) await rollTo(fieldAt, 120);
        }
        if (play.fairLabel) R.banner(play.fairLabel, '#7ee08a', 1100);
      } else if (type === 'ground') {
        if (touch) {
          await rollTo(touch.p, touch.t * T);
          errorFlash();
          await rollTo(fieldAt, (tBall - touch.t) * T);
        } else await rollTo(fieldAt, tBall * T);
      } else {
        const drop = play.type === 'hit' ? play.drop || fieldAt : fieldAt;
        const tLand = play.tLand || tBall;
        const peak = type === 'line' ? 12 : type === 'pop' ? 150 : 80;
        await flyArc(drop, peak, Math.min(tLand, tBall) * T);
        if (play.type === 'hit' && play.dropLabel) R.banner(play.dropLabel, '#ffd166', 900); // it hits the ground: no catch
        if (play.type === 'hit' && touch && touch.t > tLand) {
          await rollTo(touch.p, (touch.t - tLand) * T);
          errorFlash();
          await rollTo(fieldAt, (tBall - touch.t) * T);
        } else if (play.type === 'hit' && tBall > tLand) await rollTo(fieldAt, (tBall - tLand) * T);
      }
      await fielderGo;
      if (f) Object.assign(view.ball, { x: f.x, y: f.y, h: 3 });
      // picking it up
      await wait(Math.max(0, (play.time - tBall) * T));
    },
    // Fielders run to their jobs (cover a base, cut-off, back-up) at fielder speed.
    // Each starts after a short reaction and eases in and out, so nobody jumps.
    applyCoverage(cov, opts) {
      if (!cov) return Promise.resolve();
      opts = opts || {};
      const FIELDER_SPEED = view.fs;
      const jobs = cov.moves.map((m) => {
        const f = view.fielders[m.fielder];
        if (!f) return Promise.resolve();
        const react = opts.react === undefined ? view.react * TIME : opts.react;
        const start = m.after ? Math.max(react, m.after * TIME) : react; // after = he is busy until then (seconds)
        if (!m.after && Math.hypot(m.x - f.x, m.y - f.y) < 1) return Promise.resolve();
        return wait(start).then(() => {
          const d = Math.hypot(m.x - f.x, m.y - f.y);
          if (d < 1) return;
          return tween(f, { x: m.x, y: m.y }, Math.max(opts.min || 60, (d / FIELDER_SPEED) * TIME));
        });
      });
      return Promise.all(jobs);
    },
    // Move runners to a distance along their path (feet from the base they started on)
    runnersTo(team, list, ms) {
      return Promise.all(
        list.map((m) => {
          const sp = view.runners.get(runnerKey(team, m.runner));
          if (!sp || sp.base === undefined) return Promise.resolve();
          return tween(sp, { d: m.d }, ms);
        })
      );
    },
    // runners run on at their own real speed (no jumping ahead)
    runnersRun(team, list) {
      return Promise.all(
        list.map((m) => {
          const sp = view.runners.get(runnerKey(team, m.runner));
          if (!sp || sp.base === undefined) return Promise.resolve();
          const dd = Math.abs(m.d - sp.d);
          return tween(sp, { d: m.d }, Math.max(150, (dd / (sp.speed || E().RUN)) * TIME));
        })
      );
    },
    // Finish a play: each runner runs to its final base; out runners and scorers fade away
    async moveRunners(team, moves, slow) {
      const jobs = moves.map(async (m) => {
        const sp = view.runners.get(runnerKey(team, m.runner)) || view.runners.get(runnerKey(team, m.runner, true));
        if (!sp) return;
        if (sp.base === undefined) Object.assign(sp, { base: m.from, d: 0 });
        const target = (m.to - sp.base) * 90;
        const dd = Math.abs(target - sp.d);
        if (m.tagged) {
          // he runs into the tag on the base path
          const td = (m.from - sp.base) * 90 + (m.tagD || 45);
          await tween(sp, { d: td }, (Math.abs(td - sp.d) / (sp.speed || E().RUN)) * TIME);
          await tween(sp, { alpha: 0 }, 380);
          return;
        }
        if (dd > 0.5 && !(m.out && m.to === m.from)) await tween(sp, { d: target }, (dd / (sp.speed || E().RUN)) * TIME * (slow ? 1.6 : 1));
        if (m.out || m.to >= 4) await tween(sp, { alpha: 0 }, 380);
      });
      await Promise.all(jobs);
    },
    // Throw from where the ball is to a base (1..4) or to the cut-off man
    // Throw to a base (1..4) or to the cut-off man. receiver = the fielder who takes the throw:
    // the ball is released so that it arrives together with him, never at an empty base.
    // a loose ball (error, overthrow, dropped catch): the nearest fielder runs to it before anyone throws
    async fetchBall(exclude) {
      const b = view.ball;
      const near = (f) => Math.hypot(f.x - b.x, f.y - b.y);
      if (view.fielders.some((f) => f && near(f) <= 5)) return;
      let best = -1;
      view.fielders.forEach((f, i) => {
        if (f && i !== exclude && (best < 0 || near(f) < near(view.fielders[best]))) best = i;
      });
      if (best < 0) return;
      const f = view.fielders[best];
      const spot = { x: b.x, y: b.y };
      view.ball.visible = true;
      await tween(f, spot, Math.max(150, (near(f) / (view.fs || 20)) * TIME));
      Object.assign(view.ball, { h: 3 });
    },
    async throwTo(target, cutSpot, receiver) {
      const p = target === 'cut' ? cutSpot : E().BASE_XY[target];
      if (!p) return;
      await R.fetchBall(receiver);
      view.throwFrom = { x: view.ball.x, y: view.ball.y };
      const f = receiver !== undefined && receiver >= 0 ? view.fielders[receiver] : null;
      const flight = (q) => 150 + (Math.hypot(q.x - view.ball.x, q.y - view.ball.y) / 100) * TIME;
      if (f) {
        // where he will catch it: on the base (a little inside for first/third)
        const spot = target === 'cut' ? p : { x: p.x + (target === 1 ? -3 : target === 3 ? 3 : 0), y: p.y + (target === 2 ? -3 : 2) };
        const eta = () => (Math.hypot(spot.x - f.x, spot.y - f.y) / (view.fs || 20)) * TIME;
        let moving = Math.hypot(spot.x - f.x, spot.y - f.y) > 2;
        if (moving) {
          // run him there at his speed and release the throw so both arrive at the same moment
          const run = tween(f, { x: spot.x, y: spot.y }, eta());
          const hold = Math.max(0, eta() - flight(spot));
          if (hold > 0) await wait(hold * speed);
          view.ball.visible = true;
          await Promise.all([run, tween(view.ball, { x: spot.x, y: spot.y, h: 5 }, flight(spot))]);
          return;
        }
        view.ball.visible = true;
        await tween(view.ball, { x: spot.x, y: spot.y, h: 5 }, flight(spot));
        return;
      }
      view.ball.visible = true;
      await tween(view.ball, { x: p.x, y: p.y, h: 5 }, flight(p));
    },
    // the play is over: the pitcher steps into the circle and gets the ball
    async ballToCircle(pitcher) {
      await R.fetchBall(pitcher);
      const c = E().CIRCLE;
      const p = pitcher >= 0 ? view.fielders[pitcher] : null;
      const spot = { x: c.x + 3, y: c.y - 2 };
      if (p) {
        const ms = (Math.hypot(spot.x - p.x, spot.y - p.y) / (view.fs || 20)) * TIME;
        const run = Math.hypot(spot.x - p.x, spot.y - p.y) > 2 ? tween(p, spot, Math.max(120, ms)) : Promise.resolve();
        const flight = 150 + (Math.hypot(spot.x - view.ball.x, spot.y - view.ball.y) / 100) * TIME;
        const hold = Math.max(0, ms - flight);
        if (hold > 0) await wait(hold * speed);
        view.ball.visible = true;
        await Promise.all([run, tween(view.ball, { x: spot.x, y: spot.y, h: 4 }, flight)]);
      } else {
        view.ball.visible = true;
        await tween(view.ball, { x: spot.x, y: spot.y, h: 4 }, 400);
      }
    },
    // the fielder runs to the base himself with the ball (unassisted out)
    async carryTo(base, fielder) {
      const f = view.fielders[fielder];
      if (!f) return;
      const b = E().BASE_XY[base];
      const spot = { x: b.x - 2, y: b.y + 1 };
      const ms = Math.max(150, (Math.hypot(spot.x - f.x, spot.y - f.y) / (view.fs || 20)) * TIME);
      view.ball.visible = true;
      Object.assign(view.ball, { x: f.x, y: f.y, h: 3 });
      await Promise.all([tween(f, spot, ms), tween(view.ball, { x: spot.x, y: spot.y, h: 3 }, ms)]);
    },
    // the fielder steps to the base path with the ball and tags the runner there
    async tagAt(spot, fielder) {
      const f = view.fielders[fielder];
      if (!f || !spot) return;
      const ms = Math.max(150, (Math.hypot(spot.x - f.x, spot.y - f.y) / (view.fs || 20)) * TIME);
      view.ball.visible = true;
      Object.assign(view.ball, { x: f.x, y: f.y, h: 3 });
      await Promise.all([tween(f, { x: spot.x, y: spot.y }, ms), tween(view.ball, { x: spot.x, y: spot.y, h: 3 }, ms)]);
    },
    // a wild throw: the ball sails past the base and rolls away
    async overthrow(base) {
      const b = E().BASE_XY[base];
      const from = view.throwFrom || { x: 0, y: 60 };
      const d = Math.hypot(b.x - from.x, b.y - from.y) || 1;
      const to = E().insideWall({ x: b.x + ((b.x - from.x) / d) * 45, y: b.y + ((b.y - from.y) / d) * 45 }, 4);
      view.ball.visible = true;
      await tween(view.ball, { x: to.x, y: to.y, h: 0 }, 0.9 * TIME);
    },
    // a dropped catch: the ball pops out of the glove
    async dropBall() {
      view.ball.visible = true;
      await tween(view.ball, { x: view.ball.x + 5, y: view.ball.y - 4, h: 0 }, 300);
    },
    banner(text, color, ms) {
      view.banner = { text, color, start: performance.now(), ms: (ms || 1400) / speed };
    },
    fielderPos(i) {
      return view.fielders[i] && view.fielders[i].pos;
    },
    setHint(p) {
      view.hint = p ? { x: p.x, y: p.y } : null;
    },
  };

  BB.Render = R;
})();
