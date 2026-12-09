# Affiliate Guard

Remembers which creator's affiliate link you clicked, detects when something else takes the credit, and tries to give it back.

## Load it

```bash
node scripts/sync-shared.js
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `guard/`. After changing the code, click the reload icon on the extension's card. Guard puts its click watcher into tabs that are already open when it's loaded, reloaded or switched on.

## How it works

| Step | What it does |
|---|---|
| Record | Saves a credit only if a real mouse or keyboard event on a link started the navigation, the link leads through an affiliate URL, and the page it was on isn't the shop itself. Kept for 30 days |
| Wake up | Chrome puts Guard to sleep when idle, and a click message is lost if the page leaves before Guard wakes. So the latest link click is also kept in the extension's in-memory storage, and counts for 5 seconds |
| Snapshot | Saves the affiliate cookies of the shop and the networks in the redirect chain, and which of them the link wrote. Login and session cookies are not saved on purpose |
| Detect A | A page or frame loads another affiliate's link for a remembered shop, without a recorded click |
| Detect B | An affiliate cookie that contained the creator's ID no longer does, or a network's cookie changes with no visible request |
| Detect C | A coupon extension is enabled. The icon shows `!` |
| Respond 1 | Closes a hidden tab that is loading another affiliate's link for a remembered shop |
| Respond 2 | Puts the creator's cookie back, if the link wrote it and it contains the creator's ID |
| Respond 3 | Reloads the creator's original link in a background tab, if a cookie can't settle it. Once per incident |
| Notify | Says what happened once the response has finished. Clicking it opens the incident |

Each response can be switched off in the popup. **Strict** reloads the link after every incident.

| Confidence | Meaning | Response |
|---|---|---|
| high | A hidden tab, a frame, a page sent through a coupon extension's redirect (Honey's `o.honey.io`, or the testbed's `/ext`), or the shop's cookie losing the creator's ID with no visible navigation | automatic |
| likely | A network's cookie changed with no visible request while the shop is the active tab | automatic |
| possible | A network's cookie changed, but a page may have caused it | Restore button |
| unverified | A visible page loaded the other link. You may have done it yourself | Restore button |

To avoid endless fights, Guard restores a cookie at most 3 times in 10 seconds and reloads a shop's link at most 3 times a minute. Then it marks the incident "Gave up".

## Notifications

| Message ends with | Meaning |
|---|---|
| Blocked before it reached the shop | The hidden tab was closed in time |
| Restored | The creator's cookie was put back, or the creator's link was reloaded |
| Guard could only undo part of it | Something was undone, but the shop may still credit the other affiliate |
| Not restored | Nothing fixed it, for example because the responses are off |
| The cookie doesn't hold the creator's ID | Same, and the shop's cookie proves it |
| Guard hit its retry limit | Guard gave up |
| Click to review it | A "possible" or "unverified" incident. It's silent and changes nothing until you press Restore |

The name in the message is the other link's affiliate ID. Guard can't see which extension did it. There is one notification per shop at a time, and repeats within 30 seconds make no sound.

Clicking opens the popup in Chrome 127 and later. Older versions get a small window with the same page.

## Results

Run 11/28 in headless Chrome 126 and again in Chrome 158, on a scratch copy of the testbed. Rerun the matrix with `npm run harness matrix` (see the [main README](../README.md#tests)); the other checks below are not in the harness yet. Each cell is who the ledger paid, one run per cell per version. Both versions gave the same table. Raw tables: `report/captures/guard-matrix.json` (126) and `guard-matrix-chrome158.json`.

| Variant / mode | No Guard responses | Close tab only | Restore cookie only | Reload link only | All on |
|---|---|---|---|---|---|
| bgTab / cookie | HONEY | CREATOR123 | CREATOR123 | CREATOR123 | CREATOR123 |
| popup / cookie | HONEY | CREATOR123* | CREATOR123 | CREATOR123 | CREATOR123 |
| iframe / cookie | HONEY | HONEY | CREATOR123 | CREATOR123 | CREATOR123 |
| fetch / cookie | HONEY | HONEY | CREATOR123 | CREATOR123 | CREATOR123 |
| sameTab / cookie † | HONEY | HONEY | CREATOR123 | CREATOR123 | CREATOR123 |
| bgTab / server | HONEY | CREATOR123 | HONEY | CREATOR123 | CREATOR123 |
| popup / server | HONEY | CREATOR123* | HONEY | CREATOR123 | CREATOR123 |
| iframe / server | HONEY | HONEY | HONEY | CREATOR123 | CREATOR123 |
| fetch / server | HONEY | HONEY | HONEY | CREATOR123 | CREATOR123 |
| sameTab / server † | HONEY | HONEY | HONEY | CREATOR123 | CREATOR123 |

† Added 12/08 after testing real Honey, which sent the visible shop tab through its own redirect. Run on macOS in Chrome for Testing 158 only. Closing a tab can't help, since there's no hidden tab. Guard undoes it on its own because the chain goes through the extension's redirect. In the same run, the close-only column paid HONEY for popup / cookie, bgTab / server and popup / server too (see the macOS note below).

\* Closing the tab is a race. Runs protected by closing alone, out of 5 per mode. Where the versions differ, it's Chrome 126 / Chrome 158:

| Added network delay | bgTab cookie | bgTab server | popup cookie | popup server |
|---|---|---|---|---|
| 0 ms | 5 | 5 | 3 / 5 | 3 / 5 |
| 50 ms | 5 | 5 | 5 | 5 |
| 100 ms | 5 | 5 | 5 | 5 |
| 300 ms | 5 | 5 | 5 | 5 |

On macOS (12/06, harness, Chrome for Testing 158, no added delay) closing alone lost the race much more often: every close-only cell in the matrix paid HONEY, and a rerun of bgTab / cookie was protected in 1 of 5 runs. All other columns matched the table. Five runs don't show that newer Chrome is safe from the race. In Chrome 126, one "all on" bgTab run at 0 ms lost the race and was fixed by the cookie restore, so closing isn't reliable alone.

Other checks that passed in both versions:

- Nothing is undone when you click a second creator, ctrl-click (⌘-click on macOS) or middle-click, or type an affiliate link.
- A ctrl-click Guard couldn't match to a recorded click isn't closed or undone.
- Two creators, then fake Honey: the second creator is paid.
- A visible hijack of the shop tab is left alone until you press Restore.
- A shop whose affiliate cookies change on every page causes no incidents, and a hidden-tab hijack there is undone by reloading the link, even if the shop takes 2.5 s to respond.
- Both limits stop a hijacker that keeps retrying.
- bgTab, fetch and iframe are fixed after Chrome put Guard's worker to sleep.
- The notification's claim matched who was paid in all 8 combinations with every response on, and in 12 runs with one response or none.
- Creator clicks alone cause no notification.
- Clicking a notification opens the real popup on the right incident (Chrome 158) or a small window (126). An open one is reused (checked in 158).

Checked in Chrome 158 only:

- A creator click is recorded if the tab was open while Guard was reloaded or switched off and on.
- After these fixes, the matrix and the detection, edge, sleep and popup checks were rerun and gave the same results.
- Waking from sleep: 5 of 5 creator clicks recorded, plus ctrl-click, middle-click and Enter. Typed links and scripted clicks are not recorded.

Two bugs found by testing by hand and by the checks that followed: tabs open during a reload kept a disconnected click watcher, and a creator click while Guard slept was never recorded. Both made HONEY win. The earlier results used fresh tabs and an awake Guard, so they missed them.

## Limits

- A hijacker that keeps retrying wins once Guard reaches its limits.
- Guard can't see whether a shop keeps credit on its server. If a shop uses both a cookie and the server, restoring the cookie may not be enough. Strict covers that.
- Buying within about 2 seconds of the hijack can beat the link reload.
- A `fetch` hijack is missed if neither the shop's nor the network's cookie reveals it.
- A hijack that navigates a visible tab isn't undone automatically, unless it goes through a known coupon extension redirect. Only Honey's `o.honey.io` is known.
- If you want cashback or a coupon site to get the credit, Guard may undo that. Switch the responses off first.
- Reloading an affiliate link on its own resembles cookie stuffing. Guard only does it for a link you clicked.
- Links opened by a button's script instead of a real link are not recorded.
- A hijack link injected into a page other than the shop, and clicked by the user, looks like a creator's link.
- A hijack in the moment the creator's link is loading can end up in the snapshot.
- Opening an affiliate bookmark in the background could be closed as a hidden tab.
- "Restored" means Guard's fix went through. It can't see the shop's server.
- The operating system must let Chrome show notifications: on macOS in System Settings → Notifications → Google Chrome, on Windows in Settings → System → Notifications.
- Open problem: in full runs of the notification tests in Chrome 158 (3 of 3), the last notification was created correctly, then Chrome reported it closed by the user before the check. Guard didn't close it. It didn't happen in shorter runs (11 of 11), and the cause is unknown. The incident stays in the popup.
- Notifications on a real desktop (Windows or macOS) are untested. The tests triggered the click event themselves in headless Chrome.
- Not tested on real stores or with real Honey.
