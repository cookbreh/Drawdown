# Drawdown

Two small, silly 3D browser games about crypto candles. No build step: plain JavaScript and [three.js](https://threejs.org).

## You Are the Whale (`whale/`)

[![Preview: tiny people crowd onto a giant green candle, then the whale crashes it](media/you-are-the-whale-preview.gif)](media/you-are-the-whale-trailer.mp4?raw=true)

**[Download the trailer with sound](media/you-are-the-whale-trailer.mp4?raw=true)** (MP4, 30 seconds, 9 MB). It shows a newer version than the code here.

You look through a whale's eye and hold a giant candle on a thread. Pull it up and tiny people climb on. Let go to shut your eyes when they look up. Dip to lure more. Flick down to drop them all, then buy something silly with the money.

- Mouse or finger: hold and pull up, let go to hide, flick down to drop
- Keys: arrow up to pull, `S` to drop, `1` to `3` to pick a trick

`versions/whale-01/` is the first rough test, kept for comparison.

## One More Candle (`game/`)

The first game: a gambling addict jumps from green candle to green candle.

![Start screen of One More Candle](pictures/one-more-candle-start.jpg)

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:5188/game/ for One More Candle or http://localhost:5188/whale/ for You Are the Whale.

`npm test` checks the rules. The scripts in `tools/` play the real page and take pictures. They need Microsoft Edge or Chrome.

## Credits

- [three.js](https://github.com/mrdoob/three.js) (MIT), loaded from jsDelivr
- Moon picture (`moon.jpg`): from the three.js examples, based on NASA images
- Fonts: Bagel Fat One and Figtree, loaded from Google Fonts
