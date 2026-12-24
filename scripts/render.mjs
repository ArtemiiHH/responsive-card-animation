// Renders the animation to a seamless 2880x2292, 60 fps MP4.
//
//   node scripts/render.mjs              background loop (if missing) + video
//   node scripts/render.mjs background   only the background loop
//   node scripts/render.mjs stills DIR   PNGs of a few moments, for checking the design
//
// Needs Node 22+, Chrome, and ffmpeg. Override paths with CHROME, FFMPEG and ENCODER.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FF = process.env.FFMPEG || 'ffmpeg', ENC = process.env.ENCODER || 'libx264';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FPS = 60, LOOP = 7.2, PLAYS = 2, BG_LOOP = 3.6, BG_FRAMES = 120, W = 960, H = 764, SCALE = 3, WORKERS = 5;
const quality = { libx264: ['-crf', '14', '-preset', 'slow'], h264_qsv: ['-profile:v', 'high', '-preset', 'veryslow', '-global_quality', '13'] }[ENC] || ['-b:v', '60M'];
const PIX = ENC === 'h264_qsv' ? 'nv12' : 'yuv420p';
const work = mkdtempSync(path.join(tmpdir(), 'card-render-'));

const run = (args) => new Promise((ok, bad) => {
  let err = ''; const p = spawn(FF, ['-loglevel', 'error', '-y', ...args]);
  p.stderr.on('data', (d) => (err += d)); p.on('error', bad);
  p.on('exit', (c) => (c ? bad(new Error(err)) : ok()));
});

// Plays the 120-frame clip in BG_LOOP seconds, blended to 60 fps. The clip ends where it starts, so the middle of three
// repeats is a seamless loop. Blending, not motion estimation: only a soft glow moves, and estimation leaves blocky flecks in it.
async function background() {
  const dst = path.join(root, 'assets', 'background-loop.mp4');
  if (existsSync(dst)) return dst;
  // Kept close to lossless, because it is encoded again in the final video.
  const q = { libx264: ['-crf', '6'], h264_qsv: ['-profile:v', 'high', '-preset', 'veryslow', '-global_quality', '4'] }[ENC] || ['-b:v', '30M'];
  await run(['-i', path.join(root, 'source', 'background.mp4'), '-vf', `trim=end_frame=${BG_FRAMES},loop=loop=2:size=${BG_FRAMES}:start=0,` +
    `setpts=N/${BG_FRAMES / BG_LOOP}/TB,minterpolate=fps=${FPS}:mi_mode=blend,trim=start_frame=${Math.round(BG_LOOP * FPS)},setpts=PTS-STARTPTS`,
  '-frames:v', String(Math.round(BG_LOOP * FPS)), '-r', String(FPS), '-an', '-c:v', ENC, ...q, '-pix_fmt', PIX, '-movflags', '+faststart', dst]);
  return dst;
}

async function browser(n = 0) {
  const p = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(work, 'chrome' + n)}`,
    '--allow-file-access-from-files', '--hide-scrollbars', '--no-first-run', '--mute-audio', 'about:blank']);
  const url = await new Promise((ok, bad) => {
    let s = ''; p.on('error', bad); p.on('exit', () => bad(new Error('Chrome closed early: ' + s)));
    p.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
  });
  const ws = new WebSocket(url), wait = new Map(); let id = 0;
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = wait.get(m.id); if (!w) return; wait.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); };
  const send = (method, params = {}, sessionId) => new Promise((ok, bad) => { wait.set(++id, [ok, bad]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  async function tab() {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, q) => send(m, q, sessionId);
    const js = async (expression) => { const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
    await s('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await s('Page.enable'); await s('Page.navigate', { url: pathToFileURL(path.join(root, 'index.html')).href + '?render' });
    for (let i = 0; i < 100 && !(await js('!!window.renderer').catch(() => false)); i++) await new Promise((r) => setTimeout(r, 100));
    await js('window.renderer.ready.then(() => true)');
    if (!(await js('window.renderer.fontLoaded()'))) throw new Error('Inter did not load. Check the internet connection.');
    return { js, shot: async (t, file) => {
      await js(`renderer.draw(${t}); new Promise(r => requestAnimationFrame(() => r(1)))`);
      const { data } = await s('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      writeFileSync(file, Buffer.from(data, 'base64'));
    } };
  }
  return { tab, close: async () => { p.removeAllListeners('exit'); const gone = new Promise((r) => p.on('exit', r)); await send('Browser.close').catch(() => {}); await gone; } };
}

const clock = Date.now(), log = (s) => console.log(((Date.now() - clock) / 1000).toFixed(1) + 's', s);
try {
  if (process.argv[2] === 'stills') {
    const dir = process.argv[3], b = await browser(), page = await b.tab(); mkdirSync(dir, { recursive: true });
    for (const t of (process.argv[4] || '0,3.2,5.7').split(',')) await page.shot(+t, path.join(dir, `t${t}.png`));
    if (process.argv[5]) console.log(JSON.stringify(await page.js(process.argv[5])));
    await b.close();
  } else if (process.argv[2] === 'background') { await background(); log('background ready'); } else {
    const bg = await background(); log('background ready');
    const frames = path.join(work, 'frames'), total = Math.round(FPS * LOOP); mkdirSync(frames);
    const name = (n) => path.join(frames, `${String(n).padStart(4, '0')}.png`);
    let todo = null, next = 0; const same = new Map(), started = [];
    // One Chrome per worker: Chrome pauses drawing in tabs that are not in front.
    await Promise.all(Array.from({ length: WORKERS }, async (_, i) => {
      const b = await browser(i); started.push(b); const page = await b.tab();
      if (!todo) { // frames where nothing moves are drawn once and copied
        const keys = await page.js(`Array.from({ length: ${total} }, (_, n) => JSON.stringify(cardTimeline.at(n / ${FPS}), (k, v) => typeof v === 'number' ? +v.toFixed(3) : v))`);
        if (!todo) { const seen = new Map(); todo = []; keys.forEach((k, n) => { if (seen.has(k)) same.set(n, seen.get(k)); else { seen.set(k, n); todo.push(n); } }); }
      }
      while (next < todo.length) { const n = todo[next++]; await page.shot(n / FPS, name(n)); }
    })).finally(() => Promise.all(started.map((b) => b.close())));
    for (const [n, from] of same) copyFileSync(name(from), name(n));
    log(`${todo.length} frames drawn, ${same.size} reused`);
    mkdirSync(path.join(root, 'output'), { recursive: true });
    const dst = path.join(root, 'output', 'responsive-card-animation.mp4'), once = path.join(work, 'once.mp4');
    await run(['-stream_loop', '-1', '-i', bg, '-framerate', String(FPS), '-i', path.join(frames, '%04d.png'), '-filter_complex',
      `[0:v]scale=${W * SCALE}:${H * SCALE}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W * SCALE}:${H * SCALE},format=gbrp[b];` +
      `[b][1:v]overlay=format=gbrp,scale=out_color_matrix=bt709:out_range=tv,format=${PIX},setsar=1`, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-frames:v', String(total), '-r', String(FPS), '-c:v', ENC, ...quality, once]);
    // Repeat the finished loop without re-encoding it.
    await run(['-stream_loop', String(PLAYS - 1), '-i', once, '-c', 'copy', '-movflags', '+faststart', dst]);
    log('saved ' + dst);
  }
} finally { rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
