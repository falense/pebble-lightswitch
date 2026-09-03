# Lightswitch

Control [Home Assistant](https://www.home-assistant.io/) entities from a
Pebble Time 2. One entity per page, driven by touch or buttons.

## Controls

| Gesture / button | Action |
|---|---|
| Tap | Toggle the entity (scenes and scripts run) |
| Drag up / down | Adjust brightness live, sent on release |
| Swipe left / right | Next / previous entity |
| Up / Down | Previous / next entity |
| Select | Toggle |
| Long-press Select | Brightness mode: Up/Down step 10%, Select sets, Back cancels |
| Back | Quit |

The page fills from the bottom in yellow according to brightness, so a drag
looks like sliding a dimmer. Dots along the bottom show which entity you are
on.

## Setup

1. Install the app and open its settings in the Pebble phone app.
2. Enter your Home Assistant base URL (e.g. `https://ha.example.lan:8123`)
   and a long-lived access token (Profile → Security → Long-lived access
   tokens).
3. Press Save, then reopen the settings. The phone has now fetched your
   entity list from Home Assistant, and typing in the "Add entity" field
   shows matching entities by id and friendly name. Tap one to append it to
   the list, or type a full id and press Add.
4. The list is plain text, one entity per line, so you can reorder, delete,
   or rename freely. Add an optional short label after a pipe:

   ```
   light.kitchen
   light.bedroom | Bedroom
   switch.fan
   scene.movie_night | Movie
   ```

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
  window. Button handlers remain as a fallback for non-touch hardware and the
  emulator. Touch events are logged at debug level, so `pebble logs --phone`
  shows whether the watch is delivering them.
- `src/pkjs/index.js` — phone side. Talks to the HA REST API
  (`/api/states/<id>`, `/api/services/<domain>/<service>`), pushes one entity
  per AppMessage through a serial queue, re-reads state after every action,
  and polls every 10 seconds while the app is open.
- `src/pkjs/config.js`, `custom.js`, `textarea.js` — Clay settings page.
  The config is built when the page opens so it can show discovery status;
  `custom.js` runs inside the page and renders its own tappable suggestion
  list under the "Add entity" field (the Pebble app's webview does not show
  `<datalist>` suggestions); `textarea.js` is a custom multi-line Clay
  component.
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
