#!/usr/bin/env python3
"""Side views for the manuals, cut from the game-model renders of the TSW Route Guides project.

  python tools/side_view.py <manual name> [...]     e.g. tsw-class-333-dtg-thejag
  python tools/side_view.py --all                   every entry of tools/manual/side_views.json
  python tools/side_view.py --scrim                 rewrite tools/assets/masthead-scrim.png

Reads tools/manual/side_views.json (manual name -> picture under the renders' final/png folder, or
{"render": ..., "mode": "whole" | "front"}) and writes tools/assets/renders/<manual name>.jpg, flattened on the manual's
paper colour, plus its entry in tools/assets/renders/renders.json, which render_manual.js reads.

A picture up to seven times as wide as it is high (a locomotive, a locomotive with its tender, a single coach) is kept
whole and fitted into 722 x 166 page px. Anything longer is a unit: only its front is kept, as much as fits between
the left margin and the right page edge, so it runs off the page. Every picture is stored at twice the page size.

The renders are not in this repo. Their folder: --src, or the environment variable TSW_RENDERS, or the default below.
Needs Pillow (pip install pillow).
"""
import argparse, json, math, os, sys
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.environ.get('TSW_RENDERS', r'C:\Projects\tsw-route-guides\data\vehicle_renders\final\png')
MAP = os.path.join(ROOT, 'tools', 'manual', 'side_views.json')
OUT = os.path.join(ROOT, 'tools', 'assets', 'renders')
INDEX = os.path.join(OUT, 'renders.json')
BAND_H, PAGE_W, BLEED_W, K = 166, 722, 794 - 36, 2      # page px: band height, content width, left margin to page edge; K = stored scale
WHOLE_UP_TO = 7                                          # width / height


def paper_of(name):
    try:
        d = json.load(open(os.path.join(ROOT, 'tools', 'manual', 'trains', name + '.json'), encoding='utf-8'))
        c = (d.get('colors') or {}).get('paper') or '#f3f5f9'
    except FileNotFoundError:
        c = '#f3f5f9'
    c = c.lstrip('#')
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def make(name, entry, src):
    e = {'render': entry} if isinstance(entry, str) else dict(entry)
    im = Image.open(os.path.join(src, e['render'])).convert('RGBA')
    mode = e.get('mode') or ('whole' if im.width <= im.height * WHOLE_UP_TO else 'front')
    if mode == 'whole':
        k = min(PAGE_W * K / im.width, BAND_H * K / im.height)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    else:
        im = im.crop((0, 0, min(im.width, math.ceil(im.height * BLEED_W / BAND_H) + 8), im.height))
        im = im.resize((round(im.width * BAND_H * K / im.height), BAND_H * K), Image.LANCZOS)
    flat = Image.new('RGB', im.size, paper_of(name))
    flat.paste(im, (0, 0), im)
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, name + '.jpg')
    flat.save(out, quality=88, subsampling=0, optimize=True)
    return {'mode': mode, 'w': flat.width, 'h': flat.height, 'render': e['render']}


def scrim():
    """The dark behind the title: radiates from the top-left corner of the 794 x 190 px masthead and is gone before the logos."""
    w, h, rx, ry, core, peak = 794, 190, 640, 150, .55, .92
    im = Image.new('RGBA', (w, h), (14, 16, 22, 0))
    px = im.load()
    for y in range(h):
        for x in range(w):
            t = min(1, max(0, (math.hypot(x / rx, y / ry) - core) / (1 - core)))
            px[x, y] = (14, 16, 22, round(255 * peak * (1 - t * t * (3 - 2 * t))))
    out = os.path.join(ROOT, 'tools', 'assets', 'masthead-scrim.png')
    im.save(out, optimize=True)
    print('wrote', os.path.relpath(out, ROOT), os.path.getsize(out), 'bytes')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('names', nargs='*')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--scrim', action='store_true')
    ap.add_argument('--src', default=SRC)
    a = ap.parse_args()
    if a.scrim:
        scrim()
    table = json.load(open(MAP, encoding='utf-8'))
    names = sorted(table) if a.all else a.names
    if not names and not a.scrim:
        ap.error('give a manual name, --all or --scrim')
    index = json.load(open(INDEX, encoding='utf-8')) if os.path.exists(INDEX) else {}
    failed = 0
    for n in names:
        if n not in table:
            print('NOT IN', os.path.relpath(MAP, ROOT) + ':', n); failed += 1; continue
        try:
            index[n] = make(n, table[n], a.src)
            print(n, index[n]['mode'], f"{index[n]['w']}x{index[n]['h']}", os.path.getsize(os.path.join(OUT, n + '.jpg')) // 1024, 'KB')
        except Exception as ex:                      # a missing or unreadable render: report it and go on with the rest
            print('FAILED', n, type(ex).__name__, ex); failed += 1
    if names:
        json.dump(dict(sorted(index.items())), open(INDEX, 'w', encoding='utf-8'), indent=1)
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
