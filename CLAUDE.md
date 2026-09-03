# Lightswitch

Pebble Time 2 (emery) app controlling Home Assistant entities. See README.md
for controls and setup.

## Layout

- `src/c/main.c` — watch app (C, Pebble SDK 4.33). Touch via
  `touch_service_subscribe` with hand-rolled tap/pan/swipe classification
  (the SDK recognizers did not fire on hardware; subscribing is also what
  powers the sensor). `app_touch_navigation_enable(true)` +
  `window_set_touch_bridge_disabled` keep the system swipe-to-button bridge
  out. Buttons as fallback. Protocol enums must match `src/pkjs/index.js`.
- `src/pkjs/index.js` — PebbleKit JS: HA REST calls, serial AppMessage queue,
  10 s poll (changes only). Reads Clay settings from
  `localStorage['clay-settings']`. Entities go to the watch as packed binary
  records in one `ENTITIES` blob per message (`packEntity` <->
  `prv_apply_entities`); keep the two layouts in sync.
- Battery rules: idle exit after `IDLE_EXIT_MS`, haptics via `prv_tick()`
  only, `TOUCH_DEBUG` off in commits, no timers that run without user
  interaction besides the pending/retry ones.
- `src/pkjs/config.js` (exports a builder fn), `src/pkjs/custom.js` (runs
  inside the Clay page, must stay self-contained; implements the suggestion
  list and the managed entity list, persisted as JSON `[{id,label?}]` in the
  hidden `HA_ENTITIES` input). Entity discovery is cached in
  `localStorage['lightswitch-discovery']` and passed as `clay.meta.userData`;
  with `autoHandleEvents:false` Clay does not fill `meta`, so `makeClay` does.
- `package.json` `messageKeys` are the only keys sent to the watch; Clay
  messageKeys (`HA_URL`, `HA_TOKEN`, `HA_ENTITIES`) are localStorage names only.

## Build / test

```bash
pebble build && pebble install --emulator emery && pebble logs --emulator emery
```

- `pebble clean` after editing `package.json` metadata.
- Emulator has no touch injection; test gestures on the real watch and read
  the `touch type=` debug lines via `pebble logs --phone <ip>`.
- `<datalist>` does not work in the Pebble app webview; suggestions are a
  custom DOM list in `custom.js`.
- Gesture axes: vertical = navigate (swipe up = next, like the Down button),
  horizontal = brightness. Keep buttons and swipes agreeing on this.
- Config page test harness lives in the session scratchpad
  (`render_config.js`): stub Pebble/localStorage, run the bundle, decode the
  data URI, append a test script, `chromium --headless --dump-dom`.
- Emulator buttons: W=Up, S=Select, X=Down, Q=Back.
- `pebble emu-app-config` crashes on Python 3.11 without `--file`; with it,
  the tool serves a callback on a random port that can be hit with curl.
- The config page can be rendered offline: run `build/pebble-js-app.js` in
  Node with stubbed `Pebble`/`localStorage`, capture `openURL`, decode the
  data URI, open in headless Chromium.
- Never read or log the user's HA token.
