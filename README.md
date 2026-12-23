# Drawdown

Two small, silly 3D browser games about crypto candles. No build step: plain JavaScript and [three.js](https://threejs.org).

## You Are the Whale (`whale/`)

![Start screen: a crowd of tiny people on a giant green candle](pictures/whale-start.jpg)

You look through a whale's eye and hold a giant candle on a thread. Pull it up and tiny people climb on. Let go to shut your eyes when they look up. Dip to lure more. Flick down to drop them all, then buy something silly with the money.

- Mouse or finger: hold and pull up, let go to hide, flick down to drop
- Keys: arrow up to pull, `S` to drop, `1` to `3` to pick a trick

| | |
|---|---|
| ![Grandmas on the candle, about to look up](pictures/whale-grandmas.jpg) | ![A rival whale with a top hat and monocle reaches for the candle](pictures/whale-rival.jpg) |
| Shut your eyes before the grandmas look up | A rival whale wants the same candle |
| ![The candle drops and the whole crowd hangs in the air](pictures/whale-drop.jpg) | ![A giant dog balloon floats past the candle](pictures/whale-dog.jpg) |
| Drop them while they stare for double the money | Nobody looks at you when there is a dog |

![The end: the moon with a Sold sign, next to a rocket, an island and a yacht](pictures/whale-moon.jpg)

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
