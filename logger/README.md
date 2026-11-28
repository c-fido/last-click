# Checkout Logger

A Chrome extension that records everything that can move affiliate credit during a checkout: cookie changes, new tabs and windows, redirects, `Set-Cookie` headers and installed coupon extensions.

## Load it

The watcher code lives in `shared/` at the repo root and is copied into `logger/shared/` (git-ignored). Copy it before loading, and again after changing anything in `shared/`:

```powershell
node scripts/sync-shared.js
```

Use `node scripts/sync-shared.js --watch` to copy on every save.

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `logger/`. After re-syncing, click the reload icon on the extension's card.

## Use it

1. Click the extension icon, type a label (e.g. `bgTab / cookie`) and click **Start recording**. The icon shows `REC`.
2. Do the checkout.
3. Click **Stop recording**.

Rule tests: open `chrome-extension://<logger id>/tests.html`.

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

## What it sees from each fake Honey variant

Tested 11/27 against the testbed (cookie mode):

| Variant | Credit cookie change | Suspicious tab | Hijack redirect + `Set-Cookie` |
|---|---|---|---|
| bgTab | CREATOR123 → HONEY | yes (`background`, `short-lived`) | yes, in the hidden tab |
| popup | CREATOR123 → HONEY | yes (`unfocused-popup`, `short-lived`) | yes, in the popup |
| iframe | CREATOR123 → HONEY | no | yes, as a `sub_frame` of the checkout tab |
| fetch | CREATOR123 → HONEY | no | **no**: Chrome hides other extensions' requests |

The cookie change is the only signal that catches all four. In server mode the credit isn't in a cookie at all, so a `fetch` hijack leaves no trace the logger can see.
