// The whole animation as a pure function of time: cardTimeline.at(seconds) -> positions.
// Distances are in stage pixels (960 x 764). Edit LAYOUT to move things, MOVES to retime them.
(function (root) {
  const STAGE = { w: 960, h: 764 };
  const CYCLE = 9;     // length of the timeline below, in its own seconds
  const SPEED = 1.25;  // plays it faster; keep BG_LOOP in scripts/render.mjs at half of LOOP
  const MOVE_SPEED = 1.35; // speeds up only the resizes, not the pauses between them
  const LOOP = CYCLE / SPEED;

  // Three card sizes, measured from the supplied designs. Child x/y are relative to the card.
  // Star and header-art numbers come from scripts/build-assets.mjs.
  const star = (s, tx, ty, box) => ({ x: s * box[0] + tx - 38, y: s * box[1] + ty - 18, s });
  const L = [-30, 276], R = [232, 176];
  const tallHeader = { x: 5, y: 4, w: 314, h: 157 }, tallArt = { x: -42.05, y: -1.69, s: 0.8804 };
  const LAYOUT = {
    biggest: {
      card: { w: 324, h: 535 }, header: tallHeader, art: tallArt,
      write: { x: 21, y: 469.5, w: 233 }, more: { x: 264, y: 469.5 },
      starLeft: star(1, 0, 0, L), starRight: star(1, 0, 0, R), rows: 1,
    },
    mid: {
      card: { w: 324, h: 347 }, header: tallHeader, art: tallArt,
      write: { x: 21, y: 287.3, w: 233 }, more: { x: 264, y: 287.3 },
      starLeft: star(0.6798, 10.92, 36.95, L), starRight: star(0.7299, 91.56, 48.17, R), rows: 0,
    },
    small: {
      card: { w: 462, h: 290 }, header: { x: 5, y: 4, w: 452, h: 156 }, art: { x: 0, y: -13, s: 1 },
      write: { x: 232, y: 222.3, w: 160 }, more: { x: 402, y: 222.3 },
      starLeft: star(0.71, 38.36, -16.26, L), starRight: star(0.4644, 298.2, 99.72, R), rows: 0,
    },
  };
  // Same offset from the card's corner in every size.
  const FIXED = {
    avatar: { x: 19, y: 95 }, name: { x: 21, y: 240 }, role: { x: 21, y: 263 },
    about: { x: 21, y: 304 }, skills: { x: 21, y: 364 }, location: { x: 21, y: 424 },
  };

  // Each move starts at `at`. Every value then has its own [delay, duration], which is what gives
  // the loose, one-after-another feel. Anything not listed uses `base`.
  const MOVES = [
    { at: 1.3, from: 'biggest', to: 'mid', base: [0.04, 0.95], t: {
      'card.h': [0.1, 0.95], 'write.y': [0, 0.9], 'more.y': [0.05, 0.92],
      'avatar.y': [0.17, 0.95], 'name.y': [0.15, 0.95], 'role.y': [0.12, 0.95],
      'starLeft.*': [0.02, 1.1], 'starRight.*': [0.06, 1.15],
      'location.o': [0, 0.2], 'skills.o': [0.05, 0.22], 'about.o': [0.1, 0.24] } },
    { at: 4.25, from: 'mid', to: 'small', base: [0, 0.95], t: {
      'card.h': [0.3, 0.9], 'write.x': [0.05, 0.85], 'write.w': [0.02, 0.8], 'write.y': [0.34, 0.8],
      'more.x': [0.02, 0.85], 'more.y': [0.28, 0.82],
      'avatar.x': [0.05, 0.95], 'avatar.y': [0.34, 0.9], 'name.x': [0.08, 0.93], 'name.y': [0.32, 0.9],
      'role.x': [0.1, 0.92], 'role.y': [0.29, 0.9],
      'starLeft.*': [0.08, 1.1], 'starRight.*': [0.05, 1.1] } },
    { at: 7.2, from: 'small', to: 'biggest', base: [0.26, 0.95], t: {
      'card.h': [0, 0.95], 'write.y': [0.05, 0.95], 'more.y': [0.09, 0.95],
      'write.x': [0.22, 0.9], 'write.w': [0.23, 0.9], 'more.x': [0.24, 0.9],
      'avatar.x': [0.23, 0.9], 'avatar.y': [0.03, 0.95], 'name.x': [0.21, 0.9], 'name.y': [0.05, 0.95],
      'role.x': [0.19, 0.9], 'role.y': [0.07, 0.95],
      'starLeft.*': [0.06, 1.15], 'starRight.*': [0.16, 1.1],
      'about.o': [0.5, 0.4], 'skills.o': [0.59, 0.4], 'location.o': [0.68, 0.4] } },
  ];

  // cubic-bezier(.55, 0, .1, 1): quick launch, long soft landing, like the reference.
  function ease(p) {
    if (p <= 0) return 0; if (p >= 1) return 1;
    const X = (u) => 3 * (1 - u) * (1 - u) * u * 0.55 + 3 * (1 - u) * u * u * 0.1 + u * u * u;
    let a = 0, b = 1;
    for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (X(m) < p) a = m; else b = m; }
    const u = (a + b) / 2; return 3 * (1 - u) * u * u + u * u * u;
  }

  // Absolute positions, so a child can lag behind a card that is itself moving.
  function pose(name) {
    const d = LAYOUT[name], cx = (STAGE.w - d.card.w) / 2, cy = (STAGE.h - d.card.h) / 2, out = {};
    const put = (k, o, abs) => { for (const p in o) out[k + '.' + p] = o[p] + (abs && p === 'x' ? cx : abs && p === 'y' ? cy : 0); };
    put('card', { x: 0, y: 0, w: d.card.w, h: d.card.h }, true);
    put('header', d.header); put('art', d.art);
    for (const k of ['write', 'more', 'starLeft', 'starRight']) put(k, d[k], true);
    for (const k in FIXED) put(k, FIXED[k], true);
    for (const k of ['about', 'skills', 'location']) out[k + '.o'] = d.rows;
    return out;
  }
  const POSES = Object.fromEntries(Object.keys(LAYOUT).map((k) => [k, pose(k)]));

  function timing(m, key) {
    const el = key.split('.')[0];
    // Card position and header follow the card's own size.
    if (key === 'card.y') key = 'card.h';
    if (key === 'card.x' || el === 'header' || el === 'art') key = 'card.w';
    return m.t[key] || m.t[el + '.*'] || m.base;
  }
  function value(key, t) {
    t = (((t * SPEED) % CYCLE) + CYCLE) % CYCLE;
    let v = POSES.biggest[key];
    for (const m of MOVES) {
      if (t < m.at) break;
      const [delay, dur] = timing(m, key), a = POSES[m.from][key], b = POSES[m.to][key];
      v = a + (b - a) * ease(((t - m.at) * MOVE_SPEED - delay) / dur);
    }
    return v;
  }
  function at(t) {
    const o = {};
    for (const key in POSES.biggest) { const [el, p] = key.split('.'); (o[el] = o[el] || {})[p] = value(key, t); }
    o.size = { w: Math.round(o.card.w), h: Math.round(o.card.h) }; // the numbers on the dimension lines
    return o;
  }
  root.cardTimeline = { STAGE, LOOP, at };
})(window);
