# Overlay UX tests

Run `npm run test:overlay-ux` from the project root with a desktop session available.
It builds Scalpel and launches the Electron renderer with a fresh profile for each test.
Open `playwright-report/overlay-ux/index.html` for the contact sheet, failures, contrast
measurements, drag layout cost and Impeccable findings. Click a capture or focus it
and press Enter to see the original size. Each run replaces this report.

## Coverage

- Exercise Waystones and price filters in English, Turkish, German and Spanish across
  six layouts from 1280×720 to 3840×2160. Two 440×350 panels stress enlarged type
  and combined text scaling and zoom.
- Check modifier text at 14px for Waystones and 13px for prices before the user's
  text multiplier. Enforce a minimum label width of 6em and check for horizontal
  overflow and overlapping controls. Check that the sampled labels are reachable
  and show at least two lines together, or the whole label if shorter.
- Check primary modifier contrast against the standard theme's composited CSS
  fills and opacity at a minimum of 4.5 to 1. This approximation excludes background
  images, font rasterization and the game behind the window.
- Hit-test the same row after Ctrl+wheel, keyboard zoom, reset and height changes
  across compact mode. Exercise keyboard focus, filter toggles, edge and corner
  drags, cancellation, docking, saved sizes and restoring a price check.
- Zoom to 300%, shrink the frame to 440×300 and enlarge it again. Check that the
  title and zoom status leave space for content, Waystone tabs stay readable,
  the resize label remains visible and price filters fit without horizontal scrolling.
  Verify zoom reset at both 150% and 200% starting scale.

The tests simulate game bounds in CSS pixels and inject fixture items. Use a live
game for native click-through, monitor DPI changes and perceived readability over
moving scenery. Layout timing is diagnostic and varies by machine.

## Impeccable

The runner looks for `IMPECCABLE_BIN`, then the Impeccable Codex hooks executable
under `IMPECCABLE_HOME` (default `~/.impeccable`), then `impeccable` on PATH.
It uses `detect --cdp` against each test's Electron overlay. Functional text below
11px fails the test. Other findings appear in the report for review. These size
and layout thresholds are project choices.

Without a detected executable the report marks the scan as skipped and Playwright
still runs. Set `IMPECCABLE_BIN` to the executable's absolute path to require scans.
A broken configured executable or scan error fails the test.

## Optional screenshot comparisons

Review the contact sheet first. To accept reference images on this machine, run
the following in PowerShell.

```powershell
$env:OVERLAY_UX_SNAPSHOTS = '1'
npm run test:overlay-ux -- --update-snapshots=all
```

With the same variable set, run `npm run test:overlay-ux` to compare. A missing
reference, a size change or more than 0.5% differing pixels fails the check.
The references under `playwright-report/overlay-baselines/` stay local because
fonts and rendering differ between machines. Use `Remove-Item Env:OVERLAY_UX_SNAPSHOTS`
to turn comparison off.
