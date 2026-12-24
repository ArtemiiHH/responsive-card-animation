// Checks every frame: text and buttons never collide, and stay inside the card.
//   node scripts/check-motion.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const w = {}; new Function('window', readFileSync(path.join(root, 'src', 'timeline.js'), 'utf8'))(w);
const { at, LOOP } = w.cardTimeline, FPS = 60, bad = {};
const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const flag = (k, n) => (bad[k] ??= []).push(n);

for (let n = 0; n < LOOP * FPS; n++) {
  const o = at(n / FPS), c = o.card, box = {
    name: [o.name.x, o.name.y - 18, o.name.x + 121, o.name.y + 1],
    role: [o.role.x, o.role.y - 12, o.role.x + 181, o.role.y + 4],
    write: [o.write.x, o.write.y, o.write.x + o.write.w, o.write.y + 40],
    more: [o.more.x, o.more.y, o.more.x + 41, o.more.y + 41],
    avatar: [o.avatar.x, o.avatar.y, o.avatar.x + 109, o.avatar.y + 109],
  };
  // Rows count once they are visible enough to read.
  for (const k of ['about', 'skills', 'location']) {
    if (o[k].o > 0.15) box[k] = [o[k].x, o[k].y - 9, o[k].x + (k === 'location' ? 57 : 284), o[k].y + 22];
  }
  const names = Object.keys(box);
  for (const a of names) {
    const r = box[a];
    if (r[0] < c.x + 4 || r[1] < c.y || r[2] > c.x + c.w - 4 || r[3] > c.y + c.h - 4) flag(a + ' leaves the card', n);
    for (const b of names) if (a < b && hit(r, box[b])) flag(`${a} touches ${b}`, n);
  }
}
// The dimension numbers rest on the real sizes, and only ever count towards the next one.
const sizes = Array.from({ length: LOOP * FPS }, (_, n) => at(n / FPS).size);
for (const [t, w, h] of [[0, 324, 535], [2.8, 324, 347], [5.2, 462, 290], [7.1, 324, 535]]) {
  const s = at(t).size; if (s.w !== w || s.h !== h) flag(`size at ${t}s is ${s.w}x${s.h}, not ${w}x${h}`, t * FPS);
}
const turns = (k, from, to, dir) => { for (let n = from; n < to; n++) if ((sizes[n + 1][k] - sizes[n][k]) * dir < 0) flag(k + ' counts the wrong way', n); };
turns('w', 0, 345, 1); turns('w', 346, 431, -1); turns('h', 0, 345, -1); turns('h', 346, 431, 1);
for (const k in bad) console.log(k, `frames ${bad[k][0]}-${bad[k].at(-1)} (${bad[k].length})`);
console.log(Object.keys(bad).length ? 'FAILED' : `OK: ${LOOP * FPS} frames checked`);
process.exitCode = Object.keys(bad).length ? 1 : 0;
