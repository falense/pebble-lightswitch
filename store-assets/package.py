#!/usr/bin/env python3
"""Validate and assemble a local handoff bundle for the Rebble Developer Portal."""

import hashlib
import json
from pathlib import Path
import struct
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'store-assets'


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def main():
    package = json.loads((ROOT / 'package.json').read_text())
    release = ROOT / 'build' / 'Lightswitch.pbw'
    version = package['version']
    with ZipFile(release) as pbw:
        require(pbw.testzip() is None, 'Release archive failed its CRC check.')
        metadata = json.loads(pbw.read('appinfo.json'))
        require(metadata['uuid'] == package['pebble']['uuid'], 'Rebuild: UUID differs.')
        require(metadata['versionLabel'] == version, 'Rebuild: version differs.')
        require(metadata['targetPlatforms'] == package['pebble']['targetPlatforms'] == ['emery'],
                'Update the submission assets for the configured platforms.')
        # Reject the screenshot companion if someone supplies the preview by mistake.
        js = pbw.read('pebble-js-app.js')
        require(b'Emulator-only companion' not in js and b'XMLHttpRequest' in js,
                'Use the Home Assistant release, not the screenshot preview.')

    images = {
        'icon-large-144.png': (144, 144),
        'icon-small-48.png': (48, 48),
        'banner-720x320.png': (720, 320),
        'emery/01-brightness.png': (200, 228),
        'emery/02-switch.png': (200, 228),
        'emery/03-scene.png': (200, 228),
        'emery/04-adjustment.png': (200, 228),
    }
    files = {'Lightswitch.pbw': release.read_bytes()}
    for name, dimensions in images.items():
        data = (ASSETS / name).read_bytes()
        require(data[:8] == b'\x89PNG\r\n\x1a\n', f'{name} is not a PNG.')
        require(struct.unpack('>II', data[16:24]) == dimensions,
                f'{name} must be {dimensions[0]} x {dimensions[1]}.')
        files[name] = data
    description = (ASSETS / 'description.txt').read_text().strip()
    require(0 < len(description) <= 1600, 'Description must be 1–1600 characters.')
    for name in ['description.txt', 'release-notes.txt']:
        files[name] = (ASSETS / name).read_bytes()
    instructions = f'''Lightswitch {version} — Rebble Store submission

Extract this ZIP, then sign in to https://dev-portal.rebble.io/.
The portal takes individual files, not this ZIP.

Name: Lightswitch
Type: Watch App
Category: Remotes
Author: {package['author']}
Platform: Emery / Pebble Time 2 only
Description: paste description.txt
Release notes: paste release-notes.txt
Website / source URL: https://github.com/falense/pebble-lightswitch
Issue reports: https://github.com/falense/pebble-lightswitch/issues

App binary: Lightswitch.pbw
Large icon: icon-large-144.png (144 x 144)
Small icon: icon-small-48.png (48 x 48)
Banner: banner-720x320.png (720 x 320)
Emery screenshots: all four PNGs in emery/ (200 x 228 each)

Screenshots show the actual watch app with fictional sample entities.
The binary in this bundle uses the real Home Assistant integration.
SHA256SUMS.txt contains checksums of every other bundled file.

Build, metadata, image dimensions and emulator screens have been checked.
Before publishing, verify setup, toggles, scene/script execution, level controls,
touch gestures, error feedback and 60-second idle exit on a physical Time 2.

No listing has been published. Review visibility and all fields before selecting
Publish App to Store in the portal.
'''
    files['README.txt'] = instructions.encode('utf-8')
    checksums = ''.join(f'{hashlib.sha256(data).hexdigest()}  {name}\n'
                        for name, data in sorted(files.items()))
    files['SHA256SUMS.txt'] = checksums.encode('utf-8')
    output = ROOT / 'build' / f'Lightswitch-{version}-rebble.zip'
    with ZipFile(output, 'w', compression=ZIP_DEFLATED) as bundle:
        for name, data in files.items():
            bundle.writestr(name, data)
    print(f'Validated {len(images)} images and version {version}; description {len(description)} characters.')
    print(output)


if __name__ == '__main__':
    main()
