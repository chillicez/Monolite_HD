# -*- coding: utf-8 -*-
"""
MoonLite HD - Top tab button renderer (Plan A)
================================================
Regenerates the five top-bar tab buttons (normal / hover / active) as crisp
RGBA PNGs with real vector typography instead of AI-upscaled pixel fonts.

Output spec (matches main.js runtime):
    canvas   : 256 x 96  (4x of the legacy 64 x 24 asset)
    drawn at : 128 x 48  (DPI.scale = 2.0 -> tabW = S(64), tabH = S(24))
    content  : x 12..244, y 6..90  (centred vertically -> button sits centred
               in the 60 px top bar when placed at tabY = S(3) .. S(6))

Usage:
    python build_tab_buttons.py [--out DIR] [--preview DIR]

No AI model / no external dependency beyond Pillow (+ numpy).
"""

import os
import sys
import argparse
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

# --------------------------------------------------------------------------
# Geometry (in final 256x96 canvas units; everything is rendered at SS x)
# --------------------------------------------------------------------------
SS = 2                      # supersampling factor
CW, CH = 256, 96            # final canvas
CONTENT = (12, 0, 244, 96)  # left, top, right, bottom of the button plate (full height -> bottom flush with top-bar separator)
RADIUS = 14                 # TOP corner radius only (-> 7 px at 128x48); bottom corners are square
TEXT_SIZE = 43              # font px in 256x96 space (-> 21.5 px at 128x48; auto-shrinks if a label would not fit)
TEXT_PAD = 12               # min horizontal padding inside plate

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\seguisb.ttf",   # Segoe UI Semibold
    r"C:\Windows\Fonts\segoeuib.ttf",  # Segoe UI Bold
    r"C:\Windows\Fonts\bahnschrift.ttf",
]

LABELS = {
    "tracklist": "tracklist",
    "library": "library",
    "bio": "biography",
    "lyrics": "lyrics",
    "cover": "cover",
}

# --------------------------------------------------------------------------
# Palette (RGB tuples, 0..255)
# --------------------------------------------------------------------------
ACCENT = (147, 170, 50)        # COL.accent  (olive / yellow-green glow)
ACCENT_HOT = (150, 182, 56)    # brighter rim line at the very bottom

STATES = {
    # name       top        bottom     border(alpha)  text       top_hi  inner_shadow noise
    "": {      # normal
        "top": (245, 245, 245), "bot": (223, 223, 223),
        "border": (0, 0, 0, 60), "text": (58, 58, 58),
        "top_hi": 0.85, "shadow": 0.06, "noise": 0.0, "glow": 0.0,
    },
    "_h": {    # hover
        "top": (252, 252, 252), "bot": (232, 232, 232),
        "border": (0, 0, 0, 74), "text": (22, 22, 22),
        "top_hi": 0.95, "shadow": 0.04, "noise": 0.0, "glow": 0.0,
    },
    "_on": {   # active (dark plate + olive bottom glow + glass feel)
        "top": (102, 103, 105), "bot": (72, 73, 76),
        "border": (0, 0, 0, 120), "text": (246, 246, 246),
        "top_hi": 0.26, "shadow": 0.30, "noise": 2.2, "glow": 1.0,
    },
}


def load_font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def rounded_mask(w, h, box, radius):
    """Plate mask: rounded TOP corners, square BOTTOM corners (browser-tab shape)."""
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    l, t, r, b = box
    d.rounded_rectangle((l, t, r, b), radius=radius, fill=255)
    # square off the bottom corners
    d.rectangle((l, t + radius, r, b), fill=255)
    return m


def render_button(label, state, font_path_size):
    s = SS
    W, H = CW * s, CH * s
    x0, y0, x1, y1 = [v * s for v in CONTENT]
    rad = RADIUS * s

    # ---- plate mask --------------------------------------------------------
    mask = np.array(rounded_mask(W, H, (x0, y0, x1 - 1, y1 - 1), rad), dtype=np.float32) / 255.0
    yy = np.arange(H, dtype=np.float32)[:, None]
    t = np.clip((yy - y0) / max(1.0, (y1 - y0 - 1)), 0.0, 1.0)  # 0 top .. 1 bottom

    top = np.array(state["top"], dtype=np.float32)
    bot = np.array(state["bot"], dtype=np.float32)
    base = top[None, :] * (1 - t) + bot[None, :] * t          # H x 3

    # ---- bottom glow (active only) -----------------------------------------
    glow = state["glow"]
    if glow > 0:
        acc = np.array(ACCENT, dtype=np.float32)
        hot = np.array(ACCENT_HOT, dtype=np.float32)
        # glow ramps from 0 at 48% height to 1 at bottom, with easing
        gt = np.clip((t - 0.48) / 0.52, 0.0, 1.0) ** 1.7
        base = base * (1 - gt) + acc[None, :] * gt
        # bright rim on the last few rows
        rim = np.clip((t - 0.93) / 0.07, 0.0, 1.0)
        base = base * (1 - rim * 0.55) + hot[None, :] * (rim * 0.55)

    rgb = np.repeat(base[:, None, :], W, axis=1)               # H x W x 3

    # ---- glass top sheen + inner shadow (active / hover) -------------------
    hi = state["top_hi"]
    if hi > 0:
        # 1 px inner top highlight + soft sheen fading over first 30% height
        sheen = np.clip(1.0 - (t - 0.0) / 0.30, 0.0, 1.0) ** 2 * (hi * 0.5)
        rgb = rgb + (255.0 - rgb) * sheen[:, None, :]
    sh = state["shadow"]
    if sh > 0:
        # soft inner shadow near the very top edge to give depth
        top_edge = np.clip(1.0 - (yy - y0) / (5.0 * s), 0.0, 1.0)
        rgb = rgb * (1.0 - (top_edge * sh)[:, :, None])

    # ---- subtle noise (active only) ----------------------------------------
    n = state["noise"]
    if n > 0:
        rng = np.random.default_rng(20261227)
        noise = rng.normal(0.0, n, size=(H, W, 1)).astype(np.float32)
        rgb = rgb + noise
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)

    plate = Image.fromarray(rgb, "RGB").convert("RGBA")
    plate.putalpha(Image.fromarray((mask * 255).astype(np.uint8), "L"))

    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(plate)

    d = ImageDraw.Draw(canvas)

    # ---- crisp top highlight line (1 px in final space) --------------------
    if hi > 0:
        hl = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        hd = ImageDraw.Draw(hl)
        hd.rounded_rectangle((x0 + 1, y0 + 1, x1 - 2, y1 - 2), radius=max(1, rad - 1),
                             outline=(255, 255, 255, int(255 * min(0.9, hi))), width=1 * s)
        # keep only the upper arc of the outline -> clip with a top band mask
        band = Image.new("L", (W, H), 0)
        ImageDraw.Draw(band).rectangle((0, 0, W, y0 + 2 * s), fill=255)
        a = np.array(hl.split()[3], dtype=np.float32) * (np.array(band, dtype=np.float32) / 255.0)
        hl.putalpha(Image.fromarray(a.astype(np.uint8), "L"))
        canvas.alpha_composite(hl)

    # ---- outer border (derived from mask so it follows rounded-top / square-bottom) ----
    bcol = state["border"]
    m_img = Image.fromarray((mask * 255).astype(np.uint8), "L")
    eroded = m_img.filter(ImageFilter.MinFilter(7))   # 3 px at SS=2 -> 1.5 px final
    border_a = np.array(m_img, dtype=np.float32) - np.array(eroded, dtype=np.float32)
    border_a = np.clip(border_a, 0, 255) * (bcol[3] / 255.0)
    bd = Image.new("RGBA", (W, H), bcol[:3] + (0,))
    bd.putalpha(Image.fromarray(border_a.astype(np.uint8), "L"))
    canvas.alpha_composite(bd)

    # ---- text --------------------------------------------------------------
    font = load_font(font_path_size)
    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0
    bbox = d.textbbox((0, 0), label, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = cx - tw / 2.0 - bbox[0]
    ty = cy - th / 2.0 - bbox[1] - 1 * s  # optical lift

    if state["glow"] > 0:
        # soft drop shadow under white text
        sh_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(sh_layer).text((tx, ty + 1.5 * s), label, font=font, fill=(0, 0, 0, 110))
        sh_layer = sh_layer.filter(ImageFilter.GaussianBlur(1.6 * s))
        canvas.alpha_composite(sh_layer)

    d.text((tx, ty), label, font=font, fill=state["text"] + (255,))

    # ---- downsample --------------------------------------------------------
    out = canvas.resize((CW, CH), Image.LANCZOS)
    return out


def build_preview(out_dir, preview_path):
    """Mock the 60 px top bar (scale 2.0) and paste rendered buttons flush on the 2px separator."""
    W, H = 1156, 60
    bg = np.zeros((H, W, 3), dtype=np.float32)
    bg[:41] = (242, 242, 242)
    grad = np.linspace(240, 209, 16)
    for i, v in enumerate(grad):
        bg[41 + i] = (v, v, v)
    bg[57] = (212, 212, 212)
    bg[58] = (180, 180, 180)
    bg[59] = (180, 180, 180)
    bar = Image.fromarray(bg.astype(np.uint8), "RGB").convert("RGBA")

    tabs = [("tracklist", "_on"), ("library", "_h"), ("bio", ""), ("lyrics", ""), ("cover", "")]
    x = 60
    for name, suffix in tabs:
        im = Image.open(os.path.join(out_dir, name + suffix + ".png")).convert("RGBA")
        im = im.resize((128, 48), Image.LANCZOS)
        bar.alpha_composite(im, (x, 10))   # bottom flush against separator line at y=58
        x += 128 + 12

    # sidebar toggle (existing asset, resized to 48x48) for reference
    ref = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "images", "list_toggle.png")
    if os.path.exists(ref):
        lt = Image.open(ref).convert("RGBA").resize((48, 48), Image.LANCZOS)
        bar.alpha_composite(lt, (8, 6))

    # bottom strip: magnified 3x crop of the tab row for inspection
    bar.save(preview_path)
    return bar


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=None, help="output directory for the 15 PNGs")
    ap.add_argument("--preview", default=None, help="write a mock top-bar preview PNG here")
    ap.add_argument("--only-preview", action="store_true")
    args = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    default_out = os.path.join(here, "..", "images")
    out_dir = os.path.abspath(args.out or default_out)
    os.makedirs(out_dir, exist_ok=True)

    # pick the largest font size that still fits every label
    fsize = TEXT_SIZE * SS
    max_w = (CONTENT[2] - CONTENT[0] - TEXT_PAD * 2) * SS
    while fsize > 12:
        f = load_font(fsize)
        tmp = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
        widest = max(tmp.textbbox((0, 0), s, font=f)[2] for s in LABELS.values())
        if widest <= max_w:
            break
        fsize -= 1

    for name, label in LABELS.items():
        for suffix, state in STATES.items():
            im = render_button(label, state, fsize)
            path = os.path.join(out_dir, name + suffix + ".png")
            im.save(path, "PNG", optimize=True)
            print("wrote", path, im.size)

    if args.preview:
        build_preview(out_dir, args.preview)
        print("preview ->", args.preview)


if __name__ == "__main__":
    main()
