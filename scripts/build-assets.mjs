// Rebuilds clean artwork layers from the three flat card exports.
// Each export shows a different part of the same art, so they are registered
// against each other, merged, and the text and buttons are filled in.
//
//   node scripts/build-assets.mjs        (needs ffmpeg: set FFMPEG or have it on PATH)
// The layers are independent, so each one is built in its own process.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FF = process.env.FFMPEG || 'ffmpeg';
const src = (n) => path.join(root, 'source', n);
const out = (n) => path.join(root, 'assets', n);
mkdirSync(path.join(root, 'assets'), { recursive: true });
const PARTS = ['header', 'star-right', 'star-left', 'avatar'], part = process.argv[2];
if (!part) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((done) =>
    spawn(process.execPath, [fileURLToPath(import.meta.url), p], { stdio: 'inherit' }).on('exit', done))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const note = (o) => {
  const s = JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v));
  writeFileSync(out(part + '.json'), s); console.log(part, s);
};

function ff(args, input) {
  const r = spawnSync(FF, ['-loglevel', 'error', '-y', ...args], { input, maxBuffer: 1 << 30 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return r.stdout;
}
function load(name, w, h) {
  const d = ff(['-i', src(name), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  if (d.length !== w * h * 4) throw new Error(`${name}: unexpected size`);
  return { w, h, d };
}
function save(name, img) {
  ff(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${img.w}x${img.h}`, '-i', '-',
    '-frames:v', '1', '-update', '1', out(name)], Buffer.from(img.d));
}

const big = load('responsive-card-biggest.png', 400, 611);
const mid = load('responsive-card-mid.png', 400, 423);
const small = load('responsive-card-small.png', 538, 366);

// ---------- validity masks: 1 where the decorative stars are really visible ----------
function mask(img, card, blocks, lines) {
  const m = new Float32Array(img.w * img.h);
  const lum = (x, y) => { const i = (y * img.w + x) * 4; return (img.d[i] + img.d[i + 1] + img.d[i + 2]) / 3; };
  for (let y = card.y0; y < card.y1; y++) for (let x = card.x0; x < card.x1; x++) m[y * img.w + x] = 1;
  for (const [x0, y0, x1, y1] of blocks)
    for (let y = y0; y < Math.min(y1, img.h); y++) for (let x = x0; x < x1; x++) m[y * img.w + x] = 0;
  // Rounded corners: skip pixels at or next to the transparent outside and the grey border.
  for (let y = card.y0; y < card.y1; y++) for (let x = card.x0; x < card.x1; x++)
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++)
      if (img.d[((Math.min(img.h - 1, y + j)) * img.w + x + i) * 4 + 3] < 255) m[y * img.w + x] = 0;
  // Text: anything clearly darker than the palest art, grown by 2px.
  for (const [x0, y0, x1, y1] of lines)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++)
      if (lum(x, y) < 196) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) m[(y + j) * img.w + x + i] = 0;
  return m;
}
const avatar = [55, 111, 170, 226];
const M = {
  big: mask(big, { x0: 41, y0: 182, x1: 360, y1: 550 },
    [avatar, [56, 484, 346, 529], [58, 354, 345, 359], [58, 414, 345, 419]],
    [[56, 230, 250, 294], [56, 308, 326, 347], [56, 368, 342, 408], [56, 428, 124, 468]]),
  mid: mask(mid, { x0: 41, y0: 182, x1: 360, y1: 361 }, [avatar, [56, 302, 346, 349], [38, 352, 50, 366]], [[56, 230, 250, 294]]),
  small: mask(small, { x0: 41, y0: 181, x1: 497, y1: 304 }, [avatar, [267, 237, 433, 284], [437, 237, 485, 284]], [[56, 230, 250, 294]]),
};

// ---------- registration ----------
function sample(img, x, y, c) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const cub = (a, b, c_, d, t) => b + 0.5 * t * (c_ - a + t * (2 * a - 5 * b + 4 * c_ - d + t * (3 * (b - c_) + d - a)));
  const at = (i, j) => img.d[(Math.min(img.h - 1, Math.max(0, j)) * img.w + Math.min(img.w - 1, Math.max(0, i))) * 4 + c];
  const r = [];
  for (let j = -1; j <= 2; j++) r.push(cub(at(x0 - 1, y0 + j), at(x0, y0 + j), at(x0 + 1, y0 + j), at(x0 + 2, y0 + j), fx));
  return Math.min(255, Math.max(0, cub(...r, fy)));
}
function maskAt(m, img, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= img.w || y0 + 1 >= img.h) return 0;
  const i = y0 * img.w + x0;
  return Math.min(m[i], m[i + 1], m[i + img.w], m[i + img.w + 1]);
}
const apply = ([s, r, tx, ty], x, y) => [s * (Math.cos(r) * x - Math.sin(r) * y) + tx, s * (Math.sin(r) * x + Math.cos(r) * y) + ty];
const invert = ([s, r, tx, ty], X, Y) => {
  const a = (X - tx) / s, b = (Y - ty) / s;
  return [Math.cos(r) * a + Math.sin(r) * b, -Math.sin(r) * a + Math.cos(r) * b];
};
function nelderMead(f, p0, step, iters = 260) {
  let S = [p0, ...p0.map((_, i) => p0.map((v, j) => (i === j ? v + step[i] : v)))].map((p) => ({ p, v: f(p) }));
  const mix = (a, b, k) => a.map((v, i) => v + k * (b[i] - v));
  for (let n = 0; n < iters; n++) {
    S.sort((a, b) => a.v - b.v);
    const worst = S.at(-1), c = p0.map((_, i) => S.slice(0, -1).reduce((q, s) => q + s.p[i], 0) / p0.length);
    const T = (k) => { const p = mix(c, worst.p, k); return { p, v: f(p) }; };
    const R = T(-1);
    if (R.v < S[0].v) { const E = T(-2); S[S.length - 1] = E.v < R.v ? E : R; }
    else if (R.v < S.at(-2).v) S[S.length - 1] = R;
    else { const C = T(0.5); if (C.v < worst.v) S[S.length - 1] = C; else S = S.map((s, i) => (i ? { p: mix(S[0].p, s.p, 0.5), v: 0 } : s)).map((s, i) => (i ? { p: s.p, v: f(s.p) } : s)); }
  }
  return S.sort((a, b) => a.v - b.v)[0];
}
// Finds the transform taking `a` pixels to `b` pixels, comparing over a region of `b`.
function register(a, ma, b, mb, region, guess, rot = true) {
  const pts = [];
  for (let y = region[1]; y < region[3]; y += 1) for (let x = region[0]; x < region[2]; x += 1) if (mb[y * b.w + x]) pts.push([x, y]);
  const cost = (p, step = 1) => {
    const q = rot ? p : [p[0], 0, p[1], p[2]];
    let e = 0, n = 0;
    for (let k = 0; k < pts.length; k += step) {
      const [X, Y] = pts[k];
      const [x, y] = invert(q, X, Y);
      if (!maskAt(ma, a, x, y)) continue;
      const va = sample(a, x, y, 1), vb = b.d[(Y * b.w + X) * 4 + 1], d = va - vb;
      e += d * d; n++;
    }
    return n < (pts.length / step) * 0.35 ? 1e9 : e / n;
  };
  let best = null;
  const g = rot ? guess : [guess[0], guess[2], guess[3]];
  for (const k of [0.92, 1, 1.08]) {
    const start = [...g]; start[0] *= k;
    const rough = nelderMead((p) => cost(p, 7), start, rot ? [0.05, 0.06, 7, 7] : [0.03, 5, 5], 140);
    const r = nelderMead((p) => cost(p), rough.p, rot ? [0.01, 0.01, 1, 1] : [0.01, 1, 1], 70);
    if (!best || r.v < best.v) best = r;
  }
  const p = rot ? best.p : [best.p[0], 0, best.p[1], best.p[2]];
  return { p, rms: Math.sqrt(best.v) };
}

// ---------- merging ----------
function feather(m, w, h, r) { // distance to the nearest invalid pixel, clamped to r, as 0..1
  const d = Float32Array.from(m, (v) => (v ? r : 0));
  for (let k = 0; k < r; k++) {
    const p = Float32Array.from(d);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!p[i]) continue;
      const n = Math.min(x ? p[i - 1] : 0, x < w - 1 ? p[i + 1] : 0, y ? p[i - w] : 0, y < h - 1 ? p[i + w] : 0);
      d[i] = Math.min(d[i], n + 1);
    }
  }
  return d.map((v) => v / r);
}
// Pull-push hole filling: averages known pixels down a pyramid, then reads back up.
function fill(rgb, wt, w, h) {
  if (w <= 2 || h <= 2) return rgb;
  const W = Math.ceil(w / 2), H = Math.ceil(h / 2), R = new Float32Array(W * H * 3), Q = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y >> 1) * W + (x >> 1);
    Q[j] += wt[i]; for (let c = 0; c < 3; c++) R[j * 3 + c] += rgb[i * 3 + c] * wt[i];
  }
  for (let j = 0; j < W * H; j++) if (Q[j]) { for (let c = 0; c < 3; c++) R[j * 3 + c] /= Q[j]; Q[j] = Math.min(1, Q[j]); }
  const L = fill(R, Q, W, H), o = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = wt[i], u = Math.min(W - 1, Math.max(0, x / 2 - 0.25)), v = Math.min(H - 1, Math.max(0, y / 2 - 0.25));
    const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = u - x0, fy = v - y0;
    for (let c = 0; c < 3; c++) {
      const s = (L[(y0 * W + x0) * 3 + c] * (1 - fx) + L[(y0 * W + x1) * 3 + c] * fx) * (1 - fy) + (L[(y1 * W + x0) * 3 + c] * (1 - fx) + L[(y1 * W + x1) * 3 + c] * fx) * fy;
      o[i * 3 + c] = rgb[i * 3 + c] * a + s * (1 - a);
    }
  }
  return o;
}
// Draws `box` (in the first source's pixels) at `k`x, preferring earlier sources.
function merge(box, k, sources) {
  const w = Math.round(box[2] * k), h = Math.round(box[3] * k), rgb = new Float32Array(w * h * 3), wt = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = box[0] + (x + 0.5) / k - 0.5, Y = box[1] + (y + 0.5) / k - 0.5, i = y * w + x;
    let W = 0; const acc = [0, 0, 0];
    for (const { img, f, p } of sources) {
      if (W >= 0.999) break;
      const [u, v] = p ? apply(p, X, Y) : [X, Y], a = maskAt(f, img, u, v) * (1 - W);
      if (a <= 0) continue;
      for (let c = 0; c < 3; c++) acc[c] += a * sample(img, u, v, c);
      W += a;
    }
    if (W > 0) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = acc[c] / W;
    wt[i] = Math.min(1, W * 1.0001);
  }
  const f = fill(rgb, wt, w, h), d = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(Math.min(255, Math.max(0, f[i * 3 + c]))); d[i * 4 + 3] = 255; }
  return { w, h, d };
}
// Fades the outer edge of a star layer to pure white so it can be multiplied over the card.
function whiteEdge(img, px) {
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const a = Math.min(1, Math.min(x, y, img.w - 1 - x, img.h - 1 - y) / px), i = (y * img.w + x) * 4;
    for (let c = 0; c < 3; c++) img.d[i + c] = Math.round(255 - (255 - Math.min(255, img.d[i + c] * 255 / 253)) * a);
  }
  return img;
}

// ---------- header art ----------
const inAvatar = (x, y) => (x - 112) ** 2 + (y - 168) ** 2 < 57 ** 2;
const headMask = (img, x1, y1) => {
  const m = new Float32Array(img.w * img.h), r = 13;
  for (let y = 24; y < y1; y++) for (let x = 45; x < x1; x++) {
    const cx = Math.max(45 + r - x, x - (x1 - 1 - r), 0), cy = Math.max(24 + r - y, y - (y1 - 1 - r), 0);
    if (!inAvatar(x, y) && cx * cx + cy * cy < r * r) m[y * img.w + x] = 1;
  }
  return m;
};
const hb = headMask(big, 356, 179), hs = headMask(small, 493, 176);
if (part === 'header') {
const head = register(big, hb, small, hs, [45, 24, 493, 176], [1.13, 0, 45, -14], false);
// Layer lives in the small card's pixels, extended upward and downward by what the tall card shows.
const inv = [1 / head.p[0], 0, -head.p[2] / head.p[0], -head.p[3] / head.p[0]];
const HEAD_BOX = [43, Math.floor(head.p[0] * 22 + head.p[3]) - 1, 452, 0];
HEAD_BOX[3] = Math.ceil(head.p[0] * 179 + head.p[3]) + 1 - HEAD_BOX[1];
save('header.png', merge(HEAD_BOX, 2, [
  { img: small, f: feather(hs, small.w, small.h, 2) },
  { img: big, f: feather(hb, big.w, big.h, 1), p: inv },
]));
note({ box: HEAD_BOX, bigToSmall: head });
}

// ---------- stars ----------
const F = { big: feather(M.big, big.w, big.h, 3), mid: feather(M.mid, mid.w, mid.h, 3), small: feather(M.small, small.w, small.h, 3) };
if (part === 'star-right') {
  const box = [232, 176, 186, 180];
  const RM = register(big, M.big, mid, M.mid, [262, 182, 360, 310], [0.73, 0, 90, 48]);
  const RS = register(big, M.big, small, M.small, [404, 181, 494, 250], [0.44, 0, 305, 105]);
  save('star-right.png', whiteEdge(merge(box, 2, [
    { img: big, f: F.big }, { img: mid, f: F.mid, p: RM.p }, { img: small, f: F.small, p: RS.p }]), 8));
  note({ box, mid: RM, small: RS });
}
if (part === 'star-left') {
  // Keep the glossy star out of this layer.
  const cut = (img, m, [x0, y0, x1, y1]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * img.w + x] = 0; };
  cut(big, M.big, [236, 176, 364, 351]); cut(mid, M.mid, [260, 176, 364, 307]); cut(small, M.small, [404, 176, 494, 254]);
  F.big = feather(M.big, big.w, big.h, 3); F.mid = feather(M.mid, mid.w, mid.h, 3); F.small = feather(M.small, small.w, small.h, 3);
  // The button covers the top of the two lower arms in every export, so join them by hand.
  const arms = { w: 400, h: 611, d: new Uint8Array(400 * 611 * 4).fill(254) }, fa = new Float32Array(400 * 611);
  const legs = [[67, 122, 83, 112], [118, 172, 158, 196]];
  for (let y = 482; y < 533; y++) for (let x = 41; x < 236; x++) {
    const k = Math.min(1, Math.max(0, (y - 484) / 47)); let c = 0;
    for (const [a0, a1, b0, b1] of legs) c = Math.max(c, Math.min(1, Math.max(0, Math.min(x - (a0 + (b0 - a0) * k), a1 + (b1 - a1) * k - x) / 2 + 0.5)));
    fa[y * 400 + x] = 1; for (let q = 0; q < 3; q++) arms.d[(y * 400 + x) * 4 + q] = 254 - c * (28 + 3 * k);
  }
  const box = [-30, 276, 312, 278];
  const LM = register(big, M.big, mid, M.mid, [41, 226, 205, 361], [0.68, 0, 11, 37]);
  const LS = register(big, M.big, small, M.small, [41, 181, 262, 304], [0.71, 0, 39, -17]);
  save('star-left.png', whiteEdge(merge(box, 2, [
    { img: big, f: F.big }, { img: mid, f: F.mid, p: LM.p }, { img: small, f: F.small, p: LS.p }, { img: arms, f: fa }]), 8));
  note({ box, mid: LM, small: LS });
}

// ---------- avatar ----------
if (part === 'avatar') {
  ff(['-i', src('responsive-card-biggest.png'), '-vf', 'crop=110:110:57:113,scale=440:440:flags=lanczos,format=rgb24',
    '-frames:v', '1', '-update', '1', out('avatar.png')]);
}