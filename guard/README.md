# Affiliate Guard

Remembers which creator's affiliate link you clicked, and reports when something else takes the credit. It detects only; it does not stop or restore anything yet (steps 1.7–1.9).

## Load it

```powershell
node scripts/sync-shared.js
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `guard/`. Reload any tabs that were already open so the click watcher runs in them.

## How it works

| Step | What it does |
|---|---|
| Record | Saves a credit only if a real mouse or keyboard event on a link started the navigation, the link leads through an affiliate URL, and the page it was on isn't the shop itself |
| Snapshot | Saves the affiliate cookies of the shop and the networks in the redirect chain. Login and session cookies are not saved |
| Detect A | A page or frame loads another affiliate's link for a remembered shop, without a recorded click |
| Detect B | A remembered affiliate cookie changes, or a new one from a known network appears |
| Detect C | A coupon extension is enabled. The icon shows `!` |

Signals for the same shop within 5 seconds become one incident.

| Confidence | Meaning |
|---|---|
| high | A hidden tab, a frame, or the shop's affiliate cookie changing with no visible navigation |
| possible | Only the network's cookie changed, so the affected shop is a guess |
| unverified | A visible page loaded the other link. You may have done it yourself, for example by typing it |

## Results

Run 11/28 in headless Chrome 126, with a scratch copy of the testbed. Every row gave exactly one incident and kept CREATOR123 as the remembered credit. The order was still paid to HONEY, because Guard doesn't restore yet.

| Variant | Cookie mode | Server mode |
|---|---|---|
| bgTab | high | high |
| popup | high | high |
| iframe | high | high |
| fetch | high | possible |

No incidents for: buying without fake Honey, clicking a second creator's link, a purchase with no affiliate, ctrl-click, middle-click, new-tab links, keyboard Enter, and a creator link that redirects by script.

Attempts to fool it, all caught or ignored: a scripted click, an extension navigating the shop tab, a script navigating it, a hijack link injected into the shop page and clicked, a visible hijack tab, and a background tab with a faked opener. It also detected bgTab, fetch and iframe after Chrome put its worker to sleep.

## Limits

- Links opened by a button's script instead of a real link are not recorded.
- A hijack link injected into a page other than the shop, and clicked by the user, looks like a creator's link.
- A hijack in the moment the creator's link is loading can end up in the snapshot.
- A server-mode hijack by `fetch` is invisible if the network sets no cookie.
- Networks that store click IDs, and the `Generic` cookie rule, may cause false alarms on real stores. Not tested on real stores yet.
