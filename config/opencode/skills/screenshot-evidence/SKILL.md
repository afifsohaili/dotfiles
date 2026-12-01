---
name: screenshot-evidence
description: Capture verification screenshots in the user's real browser with browse, annotate them, compile a static HTML evidence report, and serve it on the tailnet (bind 0.0.0.0, report the MagicDNS URL). Use when the user asks to screenshot a flow, record visual evidence, compile screenshots "the same way as before", build a screen tour, or serve a report over Tailscale.
---

# Screenshot evidence

Live screenshots, annotated, in one HTML page, reachable from the phone on the tailnet.

Never fake a screenshot, a click, or a response. If a login, 2FA or captcha blocks the run, call `browse.handoff` and wait.

## Output

```
<evidence-dir>/
  index.html          result, proof table, figures, residuals
  screen.html         every screen, optional for full app tours
  screens/01-login.png
  raw/submit-response.json
```

- Default deliverable when the user just says "screenshot it": every step captured, `index.html` built, and the tailnet URL returned. No gaps in the flow.
- Default location: `<repo>/plans/<plan>/evidence/`, else `<repo>/.verification/<slug>/`, else `<repo>/<slug>-report/`.
- Keep raw and annotated PNGs out of git unless the user asks.
- Use `screens/` with zero-padded names (`01-login.png`). Relative paths only; the page must work over plain HTTP.
- For a long flow, spawn a subagent to capture and return paths; the main thread builds and checks the report.

## 1. Capture with browse

1. `browse.status`. If no browser is connected, stop and give the user the `nextStep`.
2. Open a tab: `navigate({ url })` → keep `tab`.
3. Fix the frame: `emulate({ tab, viewport: { width: 1440, height: 900 } })`.
4. `snapshot({ tab })` before choosing a control. Refs go stale after every page change.
5. Act with `click` / `fill` (`value`, not `text`) / `select` / `press`.
6. `wait_for({ tab, text })` or `wait_for({ tab, url })`. There is no `setTimeout`.
7. `screenshot({ tab, path })` for each step. Add `fullPage: true` for long pages, `ref`/`selector` for one component.
8. Screenshot the state that proves the claim: before the action, after the action, and the result.
9. Close the tabs you opened with `tabs({ action: "close" })`.

Do not use Playwright, Selenium, or a raw HTTP client for UI evidence.

## 2. Annotate

Keep raw PNGs clean. Overlay notes in HTML so they can be fixed without re-shooting.

- Each figure is a `position: relative` wrapper around the image.
- A note is one absolutely positioned `.hotspot` box plus one short `.hotspot b` label.
- Coordinates are percentages of the image, so the note survives resizing.
- Point at the control or result the step is about. One note per thing, no decoration.
- If the user asks for a video or "how it was done" deck, use the 1472x900 slide format: raw PNG at `left:0;top:0;width:1472px;height:900px`, amber `#f2c200` boxes and labels, caption band at the bottom; then screenshot the deck back to `how-NN-*.png`.

Start from `templates/report.html`.

## 3. Report

`index.html` answers four questions in order:

1. Result: one paragraph and the final URL.
2. Proof table: `Claim | Path | Observable | Result`.
3. Figures: numbered screenshots with captions that state what changed and what it proves.
4. Residuals: what was skipped, what failed, what is unconfirmed.

Add the live response body in a `<pre>` when the flow produces JSON. `screen.html` is a tabbed tour with a lightbox when the job is "every screen", not one flow.

Plain HTML and CSS, no framework, no CDN. Must be readable on a phone.

## 4. Serve on the tailnet

Use the bundled script:

```sh
bash ~/.config/opencode/skills/screenshot-evidence/scripts/serve-tailnet.sh <evidence-dir> [port]
```

It binds `0.0.0.0`, prints the local, MagicDNS and Tailscale IP URLs, and curls all three.

Manual equivalent:

```sh
cd <evidence-dir>
nohup python3 -m http.server 8080 --bind 0.0.0.0 > /tmp/evidence-server.log 2>&1 &
tailscale status --json | jq -r '.Self.DNSName, .Self.TailscaleIPs[0]'
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/
```

- Strip the trailing dot from `.Self.DNSName`.
- Report the final line as `http://<magicdns>:<port>/`.
- A 200 from `127.0.0.1` is not enough; check the MagicDNS URL too.
- Do not use `tailscale funnel` unless the user asks for public access.
- Leave the server running and give the user the log path.
