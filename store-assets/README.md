# Rebble Store submission

![Lightswitch banner](banner-720x320.png)

Submit through the [Rebble Developer Portal](https://dev-portal.rebble.io/).
The older email/ZIP submission guide describes a previous workflow. The current
portal accepts the listing fields and individual files, then publishes the app.
The ZIP generated below is a convenient handoff bundle; extract it before upload.

## Listing fields

| Field | Value |
| --- | --- |
| Name | Lightswitch |
| Type | Watch App |
| Category | Remotes |
| Author | Sondre Engebråten |
| Version | 0.1.0 (initial release) |
| Supported platform | Emery / Pebble Time 2 |
| Description | Paste [description.txt](description.txt) |
| Release notes | Paste [release-notes.txt](release-notes.txt) |
| Website / source URL | https://github.com/falense/pebble-lightswitch |

Report issues at [GitHub Issues](https://github.com/falense/pebble-lightswitch/issues).
Keep the app UUID
`47f39240-8bcb-4cf9-ac1c-f1d3aca8c4bd` for future releases.

## Upload files

| Portal field | File | Dimensions |
| --- | --- | --- |
| App binary | `build/Lightswitch.pbw` | Emery only |
| Large icon | [icon-large-144.png](icon-large-144.png) | 144 × 144 |
| Small icon | [icon-small-48.png](icon-small-48.png) | 48 × 48 |
| Banner | [banner-720x320.png](banner-720x320.png) | 720 × 320 |
| Emery screenshot 1 | [01-brightness.png](emery/01-brightness.png) | 200 × 228 |
| Emery screenshot 2 | [02-switch.png](emery/02-switch.png) | 200 × 228 |
| Emery screenshot 3 | [03-scene.png](emery/03-scene.png) | 200 × 228 |
| Emery screenshot 4 | [04-adjustment.png](emery/04-adjustment.png) | 200 × 228 |

The [portal](https://dev-portal.rebble.io/) requires icons, a banner, a binary,
release notes and screenshots. Its [platform definitions](https://dev-portal.rebble.io/res/js/devPortal.js)
specify 200 × 228 for Emery. The description is below the documented
[1,600-character limit](https://developer.rebble.io/guides/appstore-publishing/preparing-a-submission/).
Screenshots are unframed emulator captures. The banner uses a stylized frame.

## Reproduce the assets

From the repository root, with the Pebble SDK and Chromium installed:

```sh
pebble build
python3 store-assets/capture.py
python3 store-assets/render.py
python3 store-assets/package.py
```

Both capture and render support explicit executable paths with `--pebble` and
`--chromium`. These tools use only the Python standard library. The SDK and
Chromium may need permission to run outside a restricted workspace sandbox.

`capture.py` copies the release into `build/store-preview.pbw` and substitutes
`screenshot-fixture.js` as the phone companion. It retains the exact compiled
watch executable and resources. The fixture supplies fictional entities without
reading phone settings or making network requests. Capture installs that preview
in the Emery emulator and exits the app after taking four screenshots. The
preview remains installed in that emulator; reinstall `build/Lightswitch.pbw`
when returning to normal development.

**Only upload `build/Lightswitch.pbw`.** The preview companion cannot control
Home Assistant. The normal build excludes everything in `store-assets/`.

`render.py` exports the editable [icon](icon.svg) and [banner](banner.svg) as PNGs.
`package.py` checks metadata, dimensions and the release companion, then creates
`build/Lightswitch-0.1.0-rebble.zip` with the binary, upload images, listing copy,
instructions and SHA-256 checksums. The preview build and development scripts are
excluded from that bundle.

After changes to `package.json`, run `pebble clean` before building. Regenerate
screenshots whenever the watch UI changes, and update the listing for new releases.

## Verification before publishing

Prepared with Pebble Tool 5.0.39 / SDK 4.33.1. The SDK build succeeded; the JavaScript
syntax, release archive, metadata, artwork dimensions and description length were
checked. The four screens were captured and inspected, and the preview's watch
binary/resources match the release byte for byte.

The emulator does not validate the touch sensor or a real Home Assistant
connection. Before publishing this binary, check on a physical Pebble Time 2:

- Save connection settings, reopen them, and select/reorder entities.
- Toggle a light and switch, run a scene/script, and adjust brightness/fan speed.
- Check vertical swipes, horizontal drags, and button adjustment/cancellation.
- Confirm useful feedback when the phone or Home Assistant is unreachable.
- Leave the app untouched and confirm it exits after 60 seconds.

No store listing has been created or published by these tools. Sign in to the
portal, enter the fields above, upload the files under Emery, review visibility,
and use **Publish App to Store** when ready.
