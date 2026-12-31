# -*- coding: utf-8 -*-
"""
MoonLite HD - Vector icon renderer for chrome buttons
=====================================================
Regenerates the remaining upscaled/bitmap chrome icons as crisp RGBA PNGs:

  Top bar (light rounded plates + dark glyphs, consistent with tab buttons)
    list_toggle.png / list_toggle_on.png   96x96   (drawn 48x48)
    menu.png                                80x72   (drawn 40x36)
    collapse.png / expand.png               80x72   (drawn 40x36)

  Bottom transport bar (light glyphs on charcoal, soft hover glow)
    prev.png / prev_h.png                   104x92  (drawn 52x46)  standard previous-track: bar + left triangle
    play.png / play_h.png                   104x92
    pause.png / pause_h.png                 104x92
    next.png / next_h.png                   104x92                 standard next-track: right triangle + bar
    prev_rew.png / prev_rew_h.png           104x92  (legacy double-triangle rewind glyph, kept on disk)
    next_ff.png / next_ff_h.png             104x92  (legacy double-triangle fast-forward glyph, kept on disk)
    pref.png                                96x96   (drawn 24x24)
    pbo_0..6.png                            76x56   (drawn 38x28)
    pbo_dropdown.png                        40x40   (drawn 10x10)

Usage:
    python build_control_icons.py [--out DIR] [--preview DIR]
"""

import os
import sys
import math
import argparse
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

SS = 4  # supersampling factor

ACCENT = (147, 170, 50)
ACCENT_HOT = (150, 182, 56)
FONT_SB = r"C:\Windows\Fonts\seguisb.ttf"


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def new_canvas(w, h):
    return Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))


def downsample(img, w, h):
    return img.resize((w, h), Image.LANCZOS)


def round_mask(mask, radius):
    """Round the corners of a binary mask (radius in SS px)."""
    if radius <= 0:
        return mask
    blurred = mask.filter(ImageFilter.GaussianBlur(radius))
    arr = np.array(blurred, dtype=np.float32)
    # smooth threshold keeps anti-aliasing
    out = np.clip((arr - 118.0) * (255.0 / 20.0), 0, 255).astype(np.uint8)
    return Image.fromarray(out, "L")


def plate(w, h, box, radius, top, bot, border=(0, 0, 0, 64), glow=0.0, top_hi=0.6):
    """Rounded plate with vertical gradient, bottom accent glow and mask-derived border."""
    W, H = w * SS, h * SS
    l, t, r, b = [v * SS for v in box]
    rad = radius * SS

    m = Image.new("L", (W, H), 0)
    ImageDraw.Draw(m).rounded_rectangle((l, t, r, b), radius=rad, fill=255)
    mask = np.array(m, dtype=np.float32) / 255.0

    yy = np.arange(H, dtype=np.float32)[:, None]
    tt = np.clip((yy - t) / max(1.0, (b - t)), 0.0, 1.0)
    base = np.array(top, dtype=np.float32)[None, :] * (1 - tt) + np.array(bot, dtype=np.float32)[None, :] * tt

    if glow > 0:
        acc = np.array(ACCENT, dtype=np.float32)
        hot = np.array(ACCENT_HOT, dtype=np.float32)
        gt = np.clip((tt - 0.46) / 0.54, 0.0, 1.0) ** 1.7
        base = base * (1 - gt) + acc[None, :] * gt
        rim = np.clip((tt - 0.92) / 0.08, 0.0, 1.0)
        base = base * (1 - rim * 0.55) + hot[None, :] * (rim * 0.55)

    rgb = np.repeat(base[:, None, :], W, axis=1)
    if top_hi > 0:
        sheen = np.clip(1.0 - (tt - 0.0) / 0.26, 0.0, 1.0) ** 2 * (top_hi * 0.5)
        rgb = rgb + (255.0 - rgb) * sheen[:, None, :]
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)

    out = Image.fromarray(rgb, "RGB").convert("RGBA")
    out.putalpha(Image.fromarray((mask * 255).astype(np.uint8), "L"))

    # border from eroded mask
    m_img = Image.fromarray((mask * 255).astype(np.uint8), "L")
    eroded = m_img.filter(ImageFilter.MinFilter(2 * int(1.5 * SS) + 1))
    ba = np.clip(np.array(m_img, dtype=np.float32) - np.array(eroded, dtype=np.float32), 0, 255)
    ba = ba * (border[3] / 255.0)
    bd = Image.new("RGBA", (W, H), border[:3] + (0,))
    bd.putalpha(Image.fromarray(ba.astype(np.uint8), "L"))
    out.alpha_composite(bd)
    return out


def glyph_layer(w, h, mask, top, bot, glow=0.0, glow_col=(255, 255, 255)):
    """Colour a glyph mask with a vertical gradient and optional outer glow."""
    W, H = w * SS, h * SS
    m = np.array(mask, dtype=np.float32) / 255.0
    ys = np.where(m.any(axis=1))[0]
    y0, y1 = (ys[0], ys[-1]) if len(ys) else (0, H - 1)
    yy = np.arange(H, dtype=np.float32)[:, None]
    tt = np.clip((yy - y0) / max(1.0, (y1 - y0)), 0.0, 1.0)
    base = np.array(top, dtype=np.float32)[None, :] * (1 - tt) + np.array(bot, dtype=np.float32)[None, :] * tt
    rgb = np.repeat(base[:, None, :], W, axis=1)
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    layer = Image.fromarray(rgb, "RGB").convert("RGBA")
    layer.putalpha(mask)

    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if glow > 0:
        gm = mask.filter(ImageFilter.GaussianBlur(SS * 2.2))
        ga = np.clip(np.array(gm, dtype=np.float32) * glow, 0, 255).astype(np.uint8)
        gl = Image.new("RGBA", (W, H), glow_col + (0,))
        gl.putalpha(Image.fromarray(ga, "L"))
        out.alpha_composite(gl)
    out.alpha_composite(layer)
    return out


def poly_mask(w, h, pts_list, round_r=0.0):
    """Rasterise one or more polygons (coords in final px) into an L mask."""
    m = Image.new("L", (w * SS, h * SS), 0)
    d = ImageDraw.Draw(m)
    for pts in pts_list:
        d.polygon([(x * SS, y * SS) for x, y in pts], fill=255)
    return round_mask(m, round_r * SS)


def rrect_mask(w, h, boxes, radius):
    m = Image.new("L", (w * SS, h * SS), 0)
    d = ImageDraw.Draw(m)
    for (l, t, r, b) in boxes:
        d.rounded_rectangle((l * SS, t * SS, r * SS, b * SS), radius=radius * SS, fill=255)
    return m


def stroke_mask(w, h, paths, width, closed=False, round_caps=True):
    """Stroke polylines (coords in final px) with round caps/joins."""
    m = Image.new("L", (w * SS, h * SS), 0)
    d = ImageDraw.Draw(m)
    sw = max(1, int(round(width * SS)))
    for pts in paths:
        sp = [(x * SS, y * SS) for x, y in pts]
        if closed:
            sp = sp + [sp[0]]
        d.line(sp, fill=255, width=sw, joint="curve")
        if round_caps:
            r = sw / 2.0
            for (x, y) in sp:
                d.ellipse((x - r, y - r, x + r, y + r), fill=255)
    return m


def arc_pts(cx, cy, r, a0, a1, n=14):
    """Sample arc from angle a0 to a1 (degrees, screen coords: 0=right, 90=down)."""
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


def bezier_pts(p0, p1, p2, p3, n=24):
    out = []
    for i in range(n + 1):
        t = i / n
        mt = 1 - t
        x = mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0]
        y = mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1]
        out.append((x, y))
    return out


# ---------------------------------------------------------------------------
# Top bar small buttons
# ---------------------------------------------------------------------------
def top_plate_icon(w, h, glyph_fn, active=False):
    box = (3, 3, w - 3, h - 3)
    if active:
        p = plate(w, h, box, 15, (102, 103, 105), (72, 73, 76), border=(0, 0, 0, 130), glow=1.0, top_hi=0.26)
    else:
        p = plate(w, h, box, 15, (246, 246, 246), (222, 222, 222), border=(0, 0, 0, 72), glow=0.0, top_hi=0.85)
    gm = glyph_fn(w, h)
    col = (246, 246, 246) if active else (52, 52, 52)
    g = glyph_layer(w, h, gm, col, col)
    p.alpha_composite(g)
    return downsample(p, w, h)


def glyph_sidebar(w, h):
    bars = [(w * 0.27, cy - 4, w * 0.73, cy + 4) for cy in (h * 0.34, h * 0.50, h * 0.66)]
    return rrect_mask(w, h, bars, 4)


def glyph_menu(w, h):
    bars = [(w * 0.27, cy - 3.2, w * 0.73, cy + 3.2) for cy in (h * 0.34, h * 0.50, h * 0.66)]
    return rrect_mask(w, h, bars, 3.2)


def glyph_chevron_up(w, h):
    return stroke_mask(w, h, [[(w * 0.30, h * 0.60), (w * 0.50, h * 0.40), (w * 0.70, h * 0.60)]], 6.5)


def glyph_chevron_down(w, h):
    return stroke_mask(w, h, [[(w * 0.30, h * 0.40), (w * 0.50, h * 0.60), (w * 0.70, h * 0.40)]], 6.5)


# ---------------------------------------------------------------------------
# Bottom transport icons
# ---------------------------------------------------------------------------
TR_TOP = (232, 232, 232)
TR_BOT = (198, 198, 198)
TR_TOP_H = (255, 255, 255)
TR_BOT_H = (242, 242, 242)


def transport_icon(kind, hover):
    w, h = 104, 92
    cx, cy = 52.0, 46.0
    # All glyphs are centred on the canvas centre (52, 46) so prev / play-pause / next
    # line up when the three buttons are drawn in a row. (Play keeps a small optical
    # shift to the right, as is standard for a right-pointing triangle.)
    if kind == "play":
        mask = poly_mask(w, h, [[(34, 23), (34, 69), (77, 46)]], round_r=2.4)
    elif kind == "pause":
        mask = rrect_mask(w, h, [(33, 24, 45, 68), (59, 24, 71, 68)], 3.4)
    elif kind == "prev":
        # Standard previous-track glyph: vertical bar + single left-pointing triangle.
        # Total glyph box x 26.5..77.5 (51 wide), y 23..69 (46 tall) -> centred on (52, 46).
        tri = poly_mask(w, h, [[(39.5, 46), (77.5, 23), (77.5, 69)]], round_r=2.4)
        bar = rrect_mask(w, h, [(26.5, 23, 34.5, 69)], 2.4)
        mask = Image.fromarray(np.maximum(np.array(tri), np.array(bar)), "L")
    elif kind == "next":
        # Standard next-track glyph: single right-pointing triangle + vertical bar (mirror of prev).
        tri = poly_mask(w, h, [[(64.5, 46), (26.5, 23), (26.5, 69)]], round_r=2.4)
        bar = rrect_mask(w, h, [(69.5, 23, 77.5, 69)], 2.4)
        mask = Image.fromarray(np.maximum(np.array(tri), np.array(bar)), "L")
    elif kind == "prev_rew":
        # Legacy rewind glyph (double left triangle), kept for reference on disk.
        mask = poly_mask(w, h, [[(29.5, 46), (50.5, 25), (50.5, 67)], [(53.5, 46), (74.5, 25), (74.5, 67)]], round_r=2.4)
    elif kind == "next_ff":
        # Legacy fast-forward glyph (double right triangle), kept for reference on disk.
        mask = poly_mask(w, h, [[(74.5, 46), (53.5, 25), (53.5, 67)], [(50.5, 46), (29.5, 25), (29.5, 67)]], round_r=2.4)
    else:
        raise ValueError(kind)

    if hover:
        img = glyph_layer(w, h, mask, TR_TOP_H, TR_BOT_H, glow=0.85, glow_col=(255, 255, 255))
    else:
        img = glyph_layer(w, h, mask, TR_TOP, TR_BOT, glow=0.0)
    return downsample(img, w, h)


def pref_icon():
    w = h = 96
    W = w * SS
    cx = cy = w / 2.0
    m = Image.new("L", (W, W), 0)
    d = ImageDraw.Draw(m)
    # body ring
    r_body = 31.0
    d.ellipse(((cx - r_body) * SS, (cy - r_body) * SS, (cx + r_body) * SS, (cy + r_body) * SS), fill=255)
    # 8 teeth (rotated rounded bars)
    teeth = Image.new("L", (W, W), 0)
    td = ImageDraw.Draw(teeth)
    tw = 11.0
    for i in range(8):
        ang = i * 45.0
        tooth = Image.new("L", (W, W), 0)
        ImageDraw.Draw(tooth).rounded_rectangle(
            ((cx - tw / 2) * SS, (cy - 44.5) * SS, (cx + tw / 2) * SS, (cy - 24.0) * SS), radius=3.0 * SS, fill=255)
        tooth = tooth.rotate(ang, center=(cx * SS, cy * SS), resample=Image.BICUBIC)
        teeth = Image.fromarray(np.maximum(np.array(teeth), np.array(tooth)), "L")
    m = Image.fromarray(np.maximum(np.array(m), np.array(teeth)), "L")
    # inner hole
    r_hole = 14.0
    hole = Image.new("L", (W, W), 0)
    ImageDraw.Draw(hole).ellipse(((cx - r_hole) * SS, (cy - r_hole) * SS, (cx + r_hole) * SS, (cy + r_hole) * SS), fill=255)
    m = Image.fromarray(np.clip(np.array(m, dtype=np.int16) - np.array(hole, dtype=np.int16), 0, 255).astype(np.uint8), "L")
    img = glyph_layer(w, h, m, (222, 222, 222), (188, 188, 188), glow=0.0)
    return downsample(img, w, h)


def pbo_icon(kind):
    w, h = 76, 56
    top, bot = (228, 228, 228), (196, 196, 196)
    masks = []

    def add(m):
        masks.append(m)

    if kind == 0:  # default: arrow + bar
        add(poly_mask(w, h, [[(18, 28), (46, 13), (46, 43)]], round_r=1.6))
        add(rrect_mask(w, h, [(49, 12, 57, 44)], 2.2))
    elif kind in (1, 2):  # repeat playlist / repeat one
        r = 9.0
        xl, xr, yt, yb = 14.0, 62.0, 16.0, 40.0
        loop = [(xl + r, yt)]
        loop += arc_pts(xr - r, yt + r, r, -90, 0)
        loop += arc_pts(xr - r, yb - r, r, 0, 90)
        loop += arc_pts(xl + r, yb - r, r, 90, 180)
        loop += arc_pts(xl + r, yt + r, r, 180, 270)
        add(stroke_mask(w, h, [loop], 6.0, closed=True))
        # arrow heads: top line -> right, bottom line -> left
        add(poly_mask(w, h, [[(44, 5), (44, 22), (58, 13.5)]], round_r=1.2))
        add(poly_mask(w, h, [[(32, 51), (32, 34), (18, 42.5)]], round_r=1.2))
        if kind == 2:
            fm = Image.new("L", (w * SS, h * SS), 0)
            f = ImageFont.truetype(FONT_SB, int(21 * SS)) if os.path.exists(FONT_SB) else ImageFont.load_default()
            ImageDraw.Draw(fm).text((w * SS / 2, h * SS / 2 - 1 * SS), "1", font=f, fill=255, anchor="mm")
            add(fm)
    else:  # 3..6 shuffle family
        # two crossing arrows
        p_a = bezier_pts((12, 15), (28, 15), (40, 41), (56, 41))
        p_b = bezier_pts((12, 41), (28, 41), (40, 15), (56, 15))
        add(stroke_mask(w, h, [p_a, p_b], 6.0))
        add(poly_mask(w, h, [[(54, 34), (54, 48), (67, 41)]], round_r=1.2))
        add(poly_mask(w, h, [[(54, 8), (54, 22), (67, 15)]], round_r=1.2))
        if kind == 4:  # shuffle tracks: small list badge
            add(rrect_mask(w, h, [(46, 40, 70, 43.5), (46, 46, 62, 49.5)], 1.5))
        elif kind == 5:  # shuffle albums: small album square badge
            add(rrect_mask(w, h, [(47, 38, 69, 51)], 2.5))
            add(rrect_mask(w, h, [(51, 42, 65, 47)], 1.0))
        elif kind == 6:  # shuffle folders: small folder badge
            add(rrect_mask(w, h, [(46, 39, 58, 44), (46, 41, 70, 52)], 2.0))

    out = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    for m in masks:
        if kind in (2, 4, 5, 6) and len(masks) and m is masks[-1]:
            # badge / numeral drawn solid (no gradient row dependency issues)
            g = glyph_layer(w, h, m, top, bot)
        else:
            g = glyph_layer(w, h, m, top, bot)
        out.alpha_composite(g)
    return downsample(out, w, h)


def pbo_dropdown():
    w = h = 40
    m = poly_mask(w, h, [[(9, 13), (31, 13), (20, 27)]], round_r=1.5)
    img = glyph_layer(w, h, m, (188, 188, 188), (150, 150, 150))
    return downsample(img, w, h)


def search_icon(hover=False):
    """Modern flat magnifier glyph for the sidebar Quick Search row (128x128 master)."""
    w = h = 128
    col = ACCENT if hover else (92, 96, 104)
    W = w * SS
    m = Image.new("L", (W, W), 0)
    d = ImageDraw.Draw(m)
    cx, cy, r, sw = 53.0, 53.0, 27.0, 10.0
    # ring: outer disc minus inner hole
    d.ellipse(((cx - r - sw / 2) * SS, (cy - r - sw / 2) * SS,
               (cx + r + sw / 2) * SS, (cy + r + sw / 2) * SS), fill=255)
    d.ellipse(((cx - r + sw / 2) * SS, (cy - r + sw / 2) * SS,
               (cx + r - sw / 2) * SS, (cy + r - sw / 2) * SS), fill=0)
    # handle (45 degrees, round caps)
    hw = 11.0
    p0, p1 = (72.0, 72.0), (101.0, 101.0)
    d.line([(p0[0] * SS, p0[1] * SS), (p1[0] * SS, p1[1] * SS)], fill=255, width=int(round(hw * SS)))
    rr = hw * SS / 2.0
    for (px, py) in (p0, p1):
        d.ellipse((px * SS - rr, py * SS - rr, px * SS + rr, py * SS + rr), fill=255)
    img = glyph_layer(w, h, m, col, col)
    return downsample(img, w, h)


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=None)
    ap.add_argument("--preview", default=None)
    args = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    out_dir = os.path.abspath(args.out or os.path.join(here, "..", "images"))
    os.makedirs(out_dir, exist_ok=True)

    def save(name, img):
        p = os.path.join(out_dir, name)
        img.save(p, "PNG", optimize=True)
        print("wrote", p, img.size)

    # top bar small icons
    save("list_toggle.png", top_plate_icon(96, 96, glyph_sidebar, active=False))
    save("list_toggle_on.png", top_plate_icon(96, 96, glyph_sidebar, active=True))
    save("menu.png", top_plate_icon(80, 72, glyph_menu, active=False))
    save("collapse.png", top_plate_icon(80, 72, glyph_chevron_up, active=False))
    save("expand.png", top_plate_icon(80, 72, glyph_chevron_down, active=False))

    # bottom transport icons
    for kind in ("prev", "play", "pause", "next"):
        save(kind + ".png", transport_icon(kind, False))
        save(kind + "_h.png", transport_icon(kind, True))
    # legacy double-triangle rewind / fast-forward glyphs, preserved on disk
    for kind in ("prev_rew", "next_ff"):
        save(kind + ".png", transport_icon(kind, False))
        save(kind + "_h.png", transport_icon(kind, True))
    save("pref.png", pref_icon())
    for k in range(7):
        save("pbo_%d.png" % k, pbo_icon(k))
    save("pbo_dropdown.png", pbo_dropdown())
    save("qs_search.png", search_icon(False))
    save("qs_search_h.png", search_icon(True))

    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
        # mock bottom bar 2x
        bar = Image.new("RGBA", (1180, 144), (30, 30, 30, 255))
        x = 24
        for kind in ("prev", "play", "pause", "next"):
            for suf in ("", "_h"):
                im = Image.open(os.path.join(out_dir, kind + suf + ".png")).convert("RGBA").resize((104, 92), Image.LANCZOS)
                bar.alpha_composite(im, (x, 26))
                x += 118
        x += 10
        for k in range(7):
            im = Image.open(os.path.join(out_dir, "pbo_%d.png" % k)).convert("RGBA").resize((114, 84), Image.LANCZOS)
            bar.alpha_composite(im, (x, 30))
            x += 120
        pf = Image.open(os.path.join(out_dir, "pref.png")).convert("RGBA").resize((72, 72), Image.LANCZOS)
        bar.alpha_composite(pf, (x, 36))
        bar.save(os.path.join(args.preview, "bottom_mock.png"))
        # mock top icons 2x
        tb = Image.new("RGBA", (760, 144), (242, 242, 242, 255))
        x = 20
        for n, sz in (("list_toggle.png", (96, 96)), ("list_toggle_on.png", (96, 96)), ("menu.png", (80, 72)),
                      ("collapse.png", (80, 72)), ("expand.png", (80, 72))):
            im = Image.open(os.path.join(out_dir, n)).convert("RGBA")
            tb.alpha_composite(im, (x, 24))
            x += sz[0] + 24
        tb.save(os.path.join(args.preview, "top_mock.png"))
        print("preview ->", args.preview)


if __name__ == "__main__":
    main()
