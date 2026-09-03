# Lightswitch

Pebble Time 2 (emery) app controlling Home Assistant entities. See README.md
for controls and setup.

## Layout

- `src/c/main.c` — watch app (C, Pebble SDK 4.33). Touch via
  `touch_service_*` and `*_recognizer_create` + `window_attach_recognizer`;
  buttons as fallback. Protocol enums at the top must match `src/pkjs/index.js`.
- `src/pkjs/index.js` — PebbleKit JS: HA REST calls, serial AppMessage queue,
  10 s poll. Reads Clay settings from `localStorage['clay-settings']`.
- `src/pkjs/config.js`, `src/pkjs/textarea.js` — Clay config page and custom
  textarea component.
- `package.json` `messageKeys` are the only keys sent to the watch; Clay
  messageKeys (`HA_URL`, `HA_TOKEN`, `HA_ENTITIES`) are localStorage names only.

## Build / test

```bash
pebble build && pebble install --emulator emery && pebble logs --emulator emery
```

- `pebble clean` after editing `package.json` metadata.
- Emulator has no touch injection; test gestures on the real watch.
- Emulator buttons: W=Up, S=Select, X=Down, Q=Back.
- Never read or log the user's HA token.
