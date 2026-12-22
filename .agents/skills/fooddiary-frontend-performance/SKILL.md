---
name: fooddiary-frontend-performance
description: Profile idle CPU, animation compositing, background activity and retained memory in the local FoodDiary client or admin. Use for sluggish pages, suspected render loops and regressions involving persistent motion, timers, subscriptions or SPA navigation.
---

# FoodDiary frontend performance

Use [browser QA](../fooddiary-browser-qa/SKILL.md) to prepare a task-owned, headed Chrome session on the intended local route. Preserve any browser or tab the user explicitly requested. This probe uses Chromium CDP. If that browser lacks CDP, label any separate Chrome measurements accordingly.

## Measure

From the repository root, use the same Playwright CLI session name as the open tab. The [probe](scripts/profile.mjs) uses the cached `@playwright/cli` through offline npx. It never signs in. Check the route, loaded data and WebMCP context first. Use a clean tab without unsaved edits. Pick representative states such as an empty day and a populated day. Keep the viewport, theme, build, data and motion preference comparable before and after a fix.

```powershell
$probe = '.agents/skills/fooddiary-frontend-performance/scripts/profile.mjs'
node $probe --session $taskSession
```

Leave the test window alone during sampling. The probe focuses it and opens and closes two temporary blank targets in sequence. It measures the page at rest, visible in an unfocused window, behind another tab and after focus returns. Use only samples with `matched: true`. Some automated sessions keep the original tab visible. Report any missing state and test the visibility handler separately. Check `reducedMotion` before drawing conclusions about animation cost.

Options can be combined. Start with the default run to avoid trace overhead.

- `--ms 5000` changes each sampling interval. Use longer windows to cover a suspected polling period.
- `--timers` counts top-frame timer and animation-frame callbacks during the four main samples. Use an isolated session without an active trace. Chrome briefly traces the whole browser. The report retains counts only.
- `--isolate` pauses up to six groups of infinite CSS animations one at a time after focus returns. This temporarily changes inline play state and restores it. Check the paused counts. Several animations sharing a target may pause together. The comparison uses an untraced baseline even with `--timers`.
- `--via /products` follows a visible same-tab link and goes back, then measures heap, nodes and listeners after forced GC. Use only a known read-only SPA route with a direct link and a clean editor. This changes browser history. The first round warms caches. Three more rounds test retained growth. For other journeys, compare the same screen after each actual interaction. A full reload invalidates this comparison.

The JSON report goes to stdout. Keep optional reports under a task-owned `.artifacts/` folder. Record the sanitized route, session, browser and scenario separately. Exclude user data, credentials and request details. For a controlled fixture, the script also exports `profilePage(page, options)` for an existing Playwright page. Run `node --test .agents/skills/fooddiary-frontend-performance/scripts/profile.test.mjs` with the frontend dependencies and Chrome installed to exercise the probe.

## Interpret and verify

- `msPerSecond.main` is busy time on the renderer main thread. A value near 1000 means this thread was nearly saturated. Script, style and layout can overlap. They do not measure whole-machine CPU or GPU utilization.
- High layout or style work with little script suggests recurring visual updates. Check the animation groups, compositor layer count and paints during the focused sample. A layer snapshot is aggregate evidence. Confirm suspect targets in DevTools and compare with `--isolate`. Positive savings are clues to repeat under the same conditions.
- High script time, recurring timer IDs, frame callbacks or requests warrant checking component teardown, polling and subscription ownership. Allow intentional work such as a visible one-second timer. Check that the same work resumes just once after focus returns.
- Treat warnings as triage hints. Reproduce persistent growth after warm-up without tracing, then inspect retainers in a separate controlled session before diagnosing a leak. Listener counts cannot see every RxJS subscription.

After a fix repeat the original measurements and normal UI interaction. Verify motion reduction, focus recovery, stable visuals and live data. Report comparable before/after numbers, untested cases and any unresolved growth. Close only the browser session owned by the task once done.
