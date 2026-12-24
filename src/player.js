// Draws the timeline. Plays live by default; `?render` hands control to scripts/render.mjs.
(function () {
  const { STAGE, LOOP, at } = window.cardTimeline;
  const stage = document.getElementById('stage'), card = document.getElementById('card');
  const el = Object.fromEntries([...document.querySelectorAll('[data-el]')].map((n) => [n.dataset.el, n]));
  const dimW = document.getElementById('dim-width'), dimH = document.getElementById('dim-height'), GAP = 14;
  const video = document.querySelector('.background');
  const move = (n, x, y, s) => { n.style.transform = `translate(${x}px, ${y}px)` + (s === undefined ? '' : ` scale(${s})`); };

  function draw(t) {
    const o = at(t), c = o.card;
    move(card, c.x, c.y); card.style.width = c.w + 'px'; card.style.height = c.h + 'px';
    const rel = (k, s) => move(el[k], o[k].x - c.x, o[k].y - c.y, s);
    move(el.header, o.header.x, o.header.y);
    // The header always spans the card, whatever width it is at.
    el.header.style.width = c.w - 10 + 'px'; el.header.style.height = o.header.h + 'px';
    move(el.art, o.art.x, o.art.y, o.art.s);
    rel('starLeft', o.starLeft.s); rel('starRight', o.starRight.s);
    for (const k of ['avatar', 'name', 'role', 'write', 'more']) rel(k);
    el.write.style.width = o.write.w + 'px';
    for (const k of ['about', 'skills', 'location']) {
      move(el[k], o[k].x - c.x, o[k].y - c.y + (1 - o[k].o) * 10);
      el[k].style.opacity = o[k].o; el[k].style.visibility = o[k].o > 0.001 ? 'visible' : 'hidden';
    }
    move(dimW, c.x, c.y - GAP - 13); dimW.style.width = c.w + 'px'; dimW.firstChild.textContent = o.size.w + ' px';
    move(dimH, c.x + c.w + GAP, c.y); dimH.style.height = c.h + 'px'; dimH.firstChild.textContent = o.size.h + ' px';
  }

  const ready = Promise.all([
    document.fonts.load('500 24px Inter').then(() => document.fonts.ready),
    ...[...document.images].map((i) => i.decode()),
  ]);

  if (new URLSearchParams(location.search).has('render')) {
    document.documentElement.classList.add('render');
    window.renderer = { ready, draw, fontLoaded: () => [...document.fonts].some((f) => f.family.includes('Inter') && f.status === 'loaded') };
    draw(0);
    return;
  }

  function fit() {
    const k = Math.max(innerWidth / STAGE.w, innerHeight / STAGE.h) > 0 ? Math.min(innerWidth / STAGE.w, innerHeight / STAGE.h) : 1;
    stage.style.transform = `translate(-50%, -50%) scale(${k})`;
  }
  addEventListener('resize', fit); fit(); draw(0);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ready.finally(() => {
    video.play().catch(() => {});
    const t0 = performance.now();
    const tick = (now) => { draw(((now - t0) / 1000) % LOOP); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
})();
