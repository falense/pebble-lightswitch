# Lightswitch

Control [Home Assistant](https://www.home-assistant.io/) entities from a
Pebble Time 2. One entity per page, driven by touch or buttons.

![Lightswitch](store-assets/banner-720x320.png)

Store listing copy, icons, screenshots and submission instructions are in
[store-assets/README.md](store-assets/README.md).

Source code and issue reports: [falense/pebble-lightswitch](https://github.com/falense/pebble-lightswitch).

## Controls

| Gesture / button | Action |
|---|---|
| Tap | Toggle the entity (scenes and scripts run) |
| Drag left / right | Adjust brightness live, sent on release |
| Swipe up / down | Next / previous entity |
| Up / Down | Previous / next entity |
| Select | Toggle |
| Long-press Select | Brightness mode: Up/Down step 10%, Select sets, Back cancels |
| Back | Quit |

Vertical always means "move through the list", whether by button or by
swipe; horizontal always means "set the level". The page fills from the left
in yellow according to brightness, so a drag looks like sliding a dimmer.
Dots down the right edge show which entity you are on. Long names wrap over
two lines.

## Battery

The app is built to be opened, used for a few seconds, and left:

- It quits by itself after 60 seconds without any button press or touch, so
  it can't sit in the foreground keeping the touch sensor powered and the
  phone pushing updates. Incoming updates do not reset that timer.
- Haptic feedback is a 30 ms tick rather than a full pulse.
- The phone packs several entities into each Bluetooth message, so a launch
  with 20 entities costs a few radio round trips rather than 20. Polls only
  send entities whose state actually changed, so a quiet poll costs the
  watch nothing.
- Nothing runs in the background: there is no worker, and the phone-side
  polling stops when the app closes.

## Setup

1. Install the app and open its settings in the Pebble phone app.
2. Enter your Home Assistant base URL (e.g. `https://ha.example.lan:8123`)
   and a long-lived access token (Profile → Security → Long-lived access
   tokens).
3. Press Save, then reopen the settings. The phone has now fetched your
   entity list from Home Assistant, and typing in the "Add entity" field
   shows matching entities by id and friendly name. Tap one to add it, or
   type a full id and press Add.
4. Each chosen entity appears as a row with its friendly name, an optional
   label field (what the watch shows instead of the friendly name), and
   move up / move down / remove buttons. The watch shows entities in this
   order.

The entity list used for autocomplete is refreshed every time the watch app
starts and every time you press Save. The settings page shows how many
entities it knows and when it last refreshed.

Supported domains: `light`, `switch`, `input_boolean`, `fan`, `scene`,
`script`. Anything else is toggled through `homeassistant.toggle`. Lights and
fans that report a level get the brightness controls. Max 20 entities.

The URL and token live only on the phone. The watch receives entity names and
states over AppMessage and sends back "toggle index N" / "set N to X%".

### HTTPS on a LAN

The phone's JavaScript runtime must trust your certificate. A publicly
trusted certificate (Let's Encrypt via DNS challenge, Nabu Casa) works out of
the box. A self-signed certificate will fail with "Cannot reach HA" unless the
phone OS trusts it.

## Implementation

- `src/c/main.c` — watch app. Single window, custom-drawn layer. Subscribes
  to the SDK 4.33 raw touch service and classifies tap / vertical drag /
  horizontal swipe itself, with the system touch bridge disabled for the
  window. Button handlers remain as a fallback for the emulator. Raw touch
  logging is disabled in release builds; temporarily enable `TOUCH_DEBUG`
  when diagnosing touch events with `pebble logs --phone`.
- `src/pkjs/index.js` — phone side. Talks to the HA REST API
  (`/api/states/<id>`, `/api/services/<domain>/<service>`), pushes one entity
  batch per AppMessage (packed binary records) through a serial queue,
  re-reads state after every action, and polls every 10 seconds while the app
  is open, sending only changes.
- `src/pkjs/config.js`, `custom.js` — Clay settings page.
  The config is built when the page opens so it can show discovery status;
  `custom.js` runs inside the page and implements the entity editor: a
  tappable suggestion list under the "Add entity" field (the Pebble app's
  webview does not show `<datalist>` suggestions) and the managed row list
  with label, reorder and remove. The list is stored as JSON in a hidden
  Clay input; the phone side also still reads the old `id | label` text
  format.
  Discovery (`/api/states`, filtered to supported domains) runs on the phone
  side, since the config page itself cannot call Home Assistant without
  CORS changes.

## Building

Requires the [Pebble tool](https://developer.repebble.com/) and SDK 4.33+.

```bash
npm install          # fetches pebble-clay
pebble build
pebble install --emulator emery
```

The emulator has no touch input; use the buttons (`W`=Up, `S`=Select,
`X`=Down, `Q`=Back). The config page can be opened with
`pebble emu-app-config`.

Install on a watch via the developer connection in the Pebble mobile app:

```bash
pebble install --phone <phone-ip>
```

> After changing app metadata in `package.json`, run `pebble clean` first;
> the generated `appinfo.json` is cached.
