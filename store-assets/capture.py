#!/usr/bin/env python3
"""Capture the release's watch binary with an isolated, synthetic companion."""

import argparse
from pathlib import Path
import subprocess
import time
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'store-assets'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pebble', default='pebble', help='Pebble CLI executable')
    args = parser.parse_args()
    release = ROOT / 'build' / 'Lightswitch.pbw'
    preview = ROOT / 'build' / 'store-preview.pbw'
    screenshots = ASSETS / 'emery'
    screenshots.mkdir(exist_ok=True)

    # Only replace the companion. Watch executable/resources remain identical.
    with ZipFile(release) as source, ZipFile(preview, 'w') as target:
        for entry in source.infolist():
            if entry.filename == 'pebble-js-app.js.map':
                continue
            data = source.read(entry)
            if entry.filename == 'pebble-js-app.js':
                data = (ASSETS / 'screenshot-fixture.js').read_bytes()
            target.writestr(entry, data)

    def pebble(command, *options):
        subprocess.run([args.pebble, command, '--emulator', 'emery', *options],
                       cwd=ROOT, check=True)

    def capture(name):
        time.sleep(0.5)
        pebble('screenshot', '--no-open', '--no-correction', str(screenshots / name))

    pebble('install', str(preview))
    time.sleep(2)
    capture('01-brightness.png')
    pebble('emu-button', 'click', 'down')
    capture('02-switch.png')
    pebble('emu-button', 'click', 'down')
    capture('03-scene.png')
    pebble('emu-button', 'click', 'down')
    pebble('emu-button', 'click', 'select', '--duration', '800')
    capture('04-adjustment.png')
    pebble('emu-button', 'click', 'back')  # Cancel adjustment.
    pebble('emu-button', 'click', 'back')  # Exit the sample app.
    print('Captured emulator screens. Upload build/Lightswitch.pbw, never store-preview.pbw.')


if __name__ == '__main__':
    main()
