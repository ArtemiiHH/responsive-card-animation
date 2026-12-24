# Responsive card animation

One card resizing through three layouts (tall, compact, horizontal) and back, in a seamless 7.2 second loop. The video plays it twice (`PLAYS` in `scripts/render.mjs`).
Blueprint-style dimension lines show the live width and height as it changes, and each element moves on its own timing.

- **Watch it:** `output/responsive-card-animation.mp4` (2880 x 2292, 60 fps)
- **Play it live:** open `index.html` in a browser (it loads the Inter font from Google Fonts)

## Change it

Everything about the motion is in `src/timeline.js`:

- `LAYOUT` holds the position and size of each element in the three layouts.
- `MOVES` holds when each resize starts, and the `[delay, duration]` of every element.
- `MOVE_SPEED` makes only the resizes faster or slower, `SPEED` the whole thing. If the loop length changes, update `LOOP` and `BG_LOOP` in `scripts/render.mjs`.

Text is in `index.html`; colours and type are in `src/card.css`.

## Render it

Needs Node 22 or newer, Chrome and ffmpeg. Set `FFMPEG`, `CHROME` or `ENCODER` if the defaults don't fit.

```
node scripts/check-motion.mjs    # no text or button collides in any frame
node scripts/render.mjs          # writes output/responsive-card-animation.mp4
node scripts/build-assets.mjs    # only after changing the images in source/
```

The background is `source/background.mp4`, a 5 second loop sped up to 3.6 seconds, so it plays twice per loop. After changing it, delete `assets/background-loop.mp4` so it is rebuilt.
