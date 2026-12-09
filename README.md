# last-click

Coupon extensions like Honey can take a creator's affiliate commission at checkout. Shops pay the **last** affiliate link clicked, so when the extension quietly loads its own affiliate link while it "looks for coupons", it becomes the last click and the creator who sent you to the shop gets nothing.

This repo reproduces that hijack locally, measures it, and stops it:

| Folder | What it is |
|---|---|
| [`guard/`](guard/README.md) | **Affiliate Guard**, the Chrome extension. Remembers which creator's link you clicked, detects when something else takes the credit, and puts it back |
| [`logger/`](logger/README.md) | **Checkout Logger**, a Chrome extension that records every cookie, tab, redirect and extension change during a checkout and shows who held the credit at each step. Used to study the hijack |
| [`testbed/`](testbed/README.md) | A local creator blog, affiliate network and shop (Node + Express) with a commission ledger |
| `fake-honey/` | **Coupon Buddy**, a stand-in for Honey that steals the credit four different ways. Only runs on the testbed |
| `shared/` | Watcher and affiliate-rule code used by both extensions. Copied into `guard/shared/` and `logger/shared/` by `scripts/sync-shared.js` |
| `report/` | Logger exports, screenshots and Guard's result matrices from the test runs |

## Requirements

- Node.js 18 or later (22.12 or later for `npm test` and the harness)
- Chrome 116 or later (desktop). Clicking a notification opens the popup in Chrome 127+, older versions get a small window

## Run it

```bash
node scripts/sync-shared.js
```

```bash
cd testbed && npm install && npm start
```

This copies `shared/` into both extensions (re-run it after any change in `shared/`, or use `--watch`) and starts three sites:

- http://creator.localhost:3001 (creator blog)
- http://network.localhost:3002 (affiliate network)
- http://shop.localhost:3003 (shop, ledger at `/ledger`, hijack settings at `/settings`)

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and load whichever you need:

- `fake-honey/` to show the hijack
- `guard/` to stop it
- `logger/` to record what happened

The extensions won't load until `sync-shared.js` has run: without `guard/shared/` and `logger/shared/` the service worker fails to register.

## Demo

1. Open http://shop.localhost:3003/ledger and click **Reset ledger**.
2. With only fake Honey loaded, open http://creator.localhost:3001 and click **Buy the UltraBook 14 (my link)**. The bar at the bottom of the shop says `CREATOR123`.
3. **Add to cart**, **Checkout**, then **Find coupons** in the orange Coupon Buddy panel. Two seconds later it says no coupon was found.
4. **Place order**. The commission went to **HONEY**, and the ledger row is red.
5. Load `guard/` and repeat. Guard's icon shows `!` (a coupon extension is enabled). After **Find coupons**, a notification says what Guard did (for example "Blocked before it reached the shop" or "Restored"), and the order goes to **CREATOR123**.

Switch the hijack method (`bgTab`, `popup`, `iframe`, `fetch`, `sameTab`) and where the shop keeps the credit (`cookie`, `server`) on http://shop.localhost:3003/settings. Use **Clear credit** there between runs.

## Results

With fake Honey and no Guard, HONEY was paid in all 8 combinations of method and attribution mode. With every Guard response on, CREATOR123 was paid in all 8, in Chrome 126 and Chrome 158. The same holds for `sameTab`, the method real Honey used on Sephora (checked in Chrome 158 only). Details, the per-response matrix and the race measurements are in [`guard/README.md`](guard/README.md#results). What each hijack looks like from the browser is in [`logger/README.md`](logger/README.md#results-from-each-fake-honey-variant).

## Tests

```bash
npm test
```

Unit tests for Guard's detection, responses, retry limit and notification text. They run in Node with a fake `chrome` API, so nothing needs installing.

```bash
npm install
```

```bash
npm run harness
```

The harness reruns the end-to-end proof in headless Chrome. It runs the affiliate rule tests in `logger/tests.html`. It makes the Logger exports and screenshots for every fake Honey variant and the controls. It builds Guard's result matrix (5 response settings × 10 variant/mode combinations, a fresh browser for each run). It starts its own scratch copy of the testbed, so stop yours first (ports 3001–3003). It fails if HONEY isn't paid without Guard, or CREATOR123 isn't paid with every Guard response on. It takes about 13 minutes. `npm run harness logger` or `npm run harness matrix` runs one half.

Results go into `report/` and replace the committed ones, so `git diff` shows what changed. Pass `--out <dir>` to write somewhere else. The matrix file is named after the Chrome version, e.g. `guard-matrix-chrome158.json`.

`npm install` downloads Chrome for Testing. Branded Chrome 137+ ignores `--load-extension`, so the harness loads the extensions with CDP's `Extensions.loadUnpacked`. To use another Chrome build, set `CHROME=/path/to/chrome`.

## Status

Works end to end on the testbed. Not finished:

- **Not tested on real stores or with real Honey.** The affiliate rules cover Amazon, CJ, Impact, Awin, Rakuten, ShareASale and generic `aff`/`ref` parameters, but only the testbed has been run.
- **Open problem:** in long notification test runs Chrome reported Guard's last notification closed by the user. Cause unknown. See [`guard/README.md`](guard/README.md#limits) for this and the other known limits.
- The harness covers the matrix and the Logger exports. Guard's other checks (races with added network delay, sleep, edge cases, notifications) were run by scripts that aren't in this repo.
- On macOS, allow Chrome to show notifications in System Settings → Notifications.

## Disclaimer
AI Assistance was used in the making of this project.
