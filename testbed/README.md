# Testbed: fake shop, affiliate network and fake Honey

A local copy of the affiliate-link chain, plus a stand-in Honey extension that steals the credit every time. Use it to show the hijack and to test Affiliate Guard against it.

| Site | URL | What it is |
|---|---|---|
| Creator | http://creator.localhost:3001 | A blog post with the creator's affiliate link (`CREATOR123`) and a second creator (`CREATOR456`) |
| Network | http://network.localhost:3002 | The affiliate network. `/click?aff=X&dest=...` logs the click and redirects to the shop. `/` shows the click log, `/clicks` the same as JSON |
| Shop | http://shop.localhost:3003 | The store. Credits each order to the last affiliate clicked |

Shop pages:

| Page | Purpose |
|---|---|
| `/landing?ref=X` | Records the affiliate (cookie or server session) and goes to the product |
| `/product`, `/cart`, `/checkout` | The purchase flow |
| `/ledger` | Every order and who got the commission. Orders credited to HONEY are red |
| `/ledger.json` | The ledger as JSON |
| `/settings` | Pick the hijack variant and attribution mode; clear the current credit |
| `/config` | The current settings as JSON (fake Honey reads this) |

The green bar at the bottom of every shop page shows who holds the credit right now.

## Start it

```bash
cd testbed
npm install
npm start
```

Chrome sends every `*.localhost` name to your own machine, so no hosts-file changes are needed. Each hostname gets its own cookies.

## Load fake Honey

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `fake-honey/` folder.

It shows up as **Coupon Buddy (fake Honey)**. It only runs on `shop.localhost`.

## Demo script

1. Open http://shop.localhost:3003/ledger and click **Reset ledger**.
2. Open http://creator.localhost:3001 and click **Buy the UltraBook 14 (my link)**. The bar at the bottom now says `CREATOR123`.
3. Click **Add to cart**, then **Checkout**.
4. The orange Coupon Buddy panel appears. Click **Find coupons**. After about two seconds it says no coupon was found.
5. Click **Place order**. The confirmation says the commission went to **HONEY**, and the ledger shows the order in red.

To show the honest case, turn fake Honey off in `chrome://extensions` and run the same steps: the order goes to CREATOR123.

## Hijack variants

Set these on http://shop.localhost:3003/settings. They're saved to `config.json` and take effect on the next click, with no restart.

| Variant | What fake Honey does when you click "Find coupons" |
|---|---|
| `bgTab` | Opens the network link with `aff=HONEY` in a background tab, closes it once the shop loads |
| `popup` | Same, in a tiny unfocused popup window |
| `iframe` | Loads the link in a hidden, zero-size iframe on the checkout page |
| `fetch` | Requests the link from the extension's background script. No tab or frame at all |
| `sameTab` | Sends the checkout tab itself through the extension's redirect (`network.localhost:3002/ext`, standing in for Honey's `o.honey.io`), then the network link, then back to checkout. What real Honey did on Sephora |

| Attribution mode | Where the shop keeps the credit |
|---|---|
| `cookie` | The `aff_id` cookie on `shop.localhost` (30 days) |
| `server` | The server-side session. The browser only holds the `shop_sid` session cookie, so putting an old cookie value back can't undo the swap |

Each order in the ledger records the variant and mode that were active.

## Results so far

Every variant steals the credit in both modes (checked 11/27 with Chrome 126):

| Variant | cookie mode | server mode | New tab or window? |
|---|---|---|---|
| bgTab | HONEY | HONEY | yes |
| popup | HONEY | HONEY | yes |
| iframe | HONEY | HONEY | no |
| fetch | HONEY | HONEY | no |
| sameTab | HONEY | HONEY | no, the checkout tab itself is sent away (added 12/08, Chrome 158) |

Without fake Honey, the order goes to CREATOR123.

`iframe` and `fetch` open no tab, so a tab-based detector alone won't catch them. In cookie mode the shop cookie check does. In server mode, `iframe` shows up only as requests and `fetch` only as a change to the network's cookie. See `logger/README.md`.

## Things to know

- Chrome treats `network.localhost` and `shop.localhost` as different sites (checked with `Sec-Fetch-Site`). In the iframe variant Chrome doesn't store the network's `SameSite=Lax` cookie, but the frame ends up on the shop's own site, so the shop's cookie or session still changes. A real shop that forbids framing could behave differently.
- Use **Clear credit** on the settings page between runs so an old affiliate doesn't carry over.
- `data/orders.json` and `config.json` are created and changed while you use the testbed. Both are git-ignored.
