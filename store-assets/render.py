#!/usr/bin/env python3
"""Export the editable SVG artwork to the PNG sizes used by Rebble."""

import argparse
import base64
from pathlib import Path
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET

ASSETS = Path(__file__).resolve().parent
SVG = '{http://www.w3.org/2000/svg}'


def export(chromium, source, destination, width, height):
    artwork = ET.parse(ASSETS / source).getroot()
    artwork.set('width', str(width))
    artwork.set('height', str(height))
    # Make the banner self-contained for rendering as an image.
    for image in artwork.iter(SVG + 'image'):
        path = ASSETS / image.attrib['href']
        data = base64.b64encode(path.read_bytes()).decode('ascii')
        image.set('href', 'data:image/png;base64,' + data)
    data = base64.b64encode(ET.tostring(artwork)).decode('ascii')
    with tempfile.TemporaryDirectory(prefix='lightswitch-artwork-') as temp:
        page = Path(temp) / 'artwork.html'
        page.write_text(
            '<!doctype html><meta charset="utf-8">'
            '<style>html,body{margin:0;background:#fffdf5}img{display:block}</style>'
            f'<img width="{width}" height="{height}" src="data:image/svg+xml;base64,{data}">'
        )
        subprocess.run([
            chromium, '--headless', '--no-sandbox', '--disable-dev-shm-usage',
            '--disable-gpu', '--hide-scrollbars', '--no-first-run',
            '--no-default-browser-check', '--disable-background-networking',
            '--force-device-scale-factor=1', '--virtual-time-budget=1000',
            f'--user-data-dir={temp}/profile', f'--window-size={width},{height}',
            f'--screenshot={ASSETS / destination}', page.as_uri(),
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    png = (ASSETS / destination).read_bytes()
    actual = struct.unpack('>II', png[16:24])
    if actual != (width, height):
        raise RuntimeError(f'{destination}: expected {(width, height)}, got {actual}')
    print(f'{destination}: {width} x {height}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', default='chromium')
    args = parser.parse_args()
    export(args.chromium, 'icon.svg', 'icon-large-144.png', 144, 144)
    export(args.chromium, 'icon.svg', 'icon-small-48.png', 48, 48)
    export(args.chromium, 'banner.svg', 'banner-720x320.png', 720, 320)


if __name__ == '__main__':
    main()
