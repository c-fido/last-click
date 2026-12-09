# Checkout Logger

A Chrome extension that records everything that can move affiliate credit during a checkout: cookie changes, new tabs and windows, redirects, `Set-Cookie` headers and installed coupon extensions.

## Load it

The watcher code lives in `shared/` at the repo root and is copied into `logger/shared/` (git-ignored). Copy it before loading, and again after changing anything in `shared/`:

```bash
node scripts/sync-shared.js
```

Use `node scripts/sync-shared.js --watch` to copy on every save.

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `logger/`. After re-syncing, click the reload icon on the extension's card.

## Use it

1. Click the extension icon, type a label (e.g. `bgTab / cookie`) and click **Start recording**. The icon shows `REC`.
2. Do the checkout.
3. Click **Stop recording**.

4. Click **Open timeline** to see the recording.

Rule tests: open `chrome-extension://<logger id>/tests.html`, or run `npm run harness logger` from the repo root, which opens it headless and checks the result.

## What it records

| Event | When |
|---|---|
| `session-start` | Recording starts. Includes installed extensions (coupon extensions flagged) and every affiliate cookie already in the browser |
| `cookie-set`, `cookie-removed` | Any cookie changes. Includes the old value and whether it looks like an affiliate cookie |
| `set-cookie-header` | A page or frame response sets cookies, or any response sets an affiliate cookie |
| `redirect` | A page or frame redirects, or any request redirects through an affiliate URL |
| `navigation` | A page commits a URL (with how it got there, e.g. `link`), or a frame loads an affiliate URL |
| `tab-created`, `tab-removed`, `window-created` | Tabs and windows open and close (with how long the tab lived) |
| `nav-target` | A page opens a new tab, e.g. the user middle-clicks a link |
| `suspicious-tab` | A tab that no page opened, which is in the background or in an unfocused popup |
| `extension-enabled`, `-disabled`, `-installed`, `-uninstalled` | Extensions change during recording |

## Timeline

- The summary lists each credit change, what caused it, and the evidence (a cookie, a link, or both).
- A holder marked **inferred from link** is a guess from an affiliate link. The shop may have stored something else, so check it against the ledger.
- A change is not always a hijack. A second creator's link shows up as a change too, via "page navigation".
- Real networks often store a click ID instead of an affiliate name, so a change there may only mean a new click.

Exports are redacted by default: values of non-affiliate cookies, query parameters other than the affiliate ID, and non-coupon extensions are removed. URL paths and affiliate cookie values are kept, so check real-store exports before committing them. **Export raw values** turns redaction off and can include login cookies.

## Results from each fake Honey variant

Run 11/28 in headless Chrome 126. Exports are in `report/captures/`, screenshots in `report/screenshots/`. `npm run harness logger` reruns all of them, including the controls.

| Variant | Mode | Shop cookie change | Network cookie change | Suspicious tab | Hijack request seen |
|---|---|---|---|---|---|
| bgTab | cookie | yes | yes | yes | yes |
| popup | cookie | yes | yes | yes | yes |
| iframe | cookie | yes | no | no | yes, in a frame |
| fetch | cookie | yes | yes | no | no |
| bgTab | server | no | yes | yes | yes |
| popup | server | no | yes | yes | yes |
| iframe | server | no | no | no | yes, in a frame |
| fetch | server | no | yes | no | no |
| sameTab | cookie | yes | yes | no | yes, in the shop tab |
| sameTab | server | no | yes | no | yes, in the shop tab |

The `sameTab` rows were added 12/08 (Chrome for Testing 158, macOS). Its hijack is a page navigation in the shop tab, through the extension's `/ext` redirect, like real Honey on Sephora.

No single signal catches all ten:

- In cookie mode, the shop cookie change catches every variant.
- In server mode, `iframe` shows up only as requests, and `fetch` only as the network's `net_click` cookie changing. A network that set no cookie would leave `fetch` with no signal here.
- For `fetch` in server mode the timeline still shows the shop's holder as CREATOR123 (inferred) while the ledger pays HONEY.
- No request from another extension's background script appeared in any run.

Controls: without clicking fake Honey there were no credit changes in either mode, and a ctrl-clicked (⌘-clicked on macOS) creator link wasn't flagged as suspicious.
