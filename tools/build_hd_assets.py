"""
MoonLite HD (4K) - RGBA-Safe Local AI Super-Resolution Asset Builder
Uses waifu2x-ncnn-vulkan (CUnet 4x) with RGB foreground color extrapolation
and dual-pass (RGB + Alpha) neural upscaling to prevent alpha-fringe halos.
"""
import os
import shutil
import subprocess
import tempfile
import numpy as np
from PIL import Image, ImageFilter

SRC_ROOT = r"d:\Media\foobar2000_2\skin\mono_lite"
DST_ROOT = r"e:\AI\gemini\fubar_moon-lite\moon_lite_HD\images"
WAIFU2X_DIR = r"C:\Users\chillicez\.gemini\antigravity\brain\13f99db2-4238-459d-9561-fff692a2f7b9\scratch\upscaler\extracted\waifu2x-ncnn-vulkan-20220728-windows"
WAIFU2X_EXE = os.path.join(WAIFU2X_DIR, "waifu2x-ncnn-vulkan.exe")
MODELS_CUNET = os.path.join(WAIFU2X_DIR, "models-cunet")

# Complete active asset manifest for MoonLite HD (excluding deprecated Last.fm & dead BMPs)
ACTIVE_ASSETS = [
    # Top bar navigation tabs (3 states each)
    "tracklist.png", "tracklist_h.png", "tracklist_on.png",
    "library.png", "library_h.png", "library_on.png",
    "bio.png", "bio_h.png", "bio_on.png",
    "lyrics.png", "lyrics_h.png", "lyrics_on.png",
    "cover.png", "cover_h.png", "cover_on.png",
    # Top bar sidebar & group controls
    "list_toggle.png", "list_toggle_on.png",
    "menu.png", "collapse.png", "expand.png",
    # Bottom bar playback transport & volume/seekbar/utility
    "play.png", "play_h.png",
    "pause.png", "pause_h.png",
    "prev.png", "prev_h.png",
    "next.png", "next_h.png",
    "sb_bg.bmp", "sb_knob.png",
    "splitter.png",
    "pref.png", "album_list.png",
    "pbo_0.png", "pbo_1.png", "pbo_2.png", "pbo_3.png",
    "pbo_4.png", "pbo_5.png", "pbo_6.png", "pbo_dropdown.png",
    # Playlist fallback disc & Cover Art jewel case
    "disc.png",
    r"cd_cover\art_shadow.png",
    r"cd_cover\case-bg.png",
    r"cd_cover\case-nocov.png",
    r"cd_cover\case-ov.png",
    r"cd_cover\secondbar_bg2.png",
]


def extrapolate_rgb_into_transparent(arr_rgba: np.ndarray, iterations: int = 12) -> np.ndarray:
    """Flood-fills RGB colors of opaque/translucent pixels outward into A==0 regions
    so neural 3x3 convolutions never bleed black (0,0,0) into antialiased edges."""
    rgb = arr_rgba[:, :, :3].astype(np.float32)
    alpha = arr_rgba[:, :, 3].astype(np.float32)
    known = alpha > 4.0

    if not np.any(known) or np.all(known):
        return rgb.astype(np.uint8)

    for _ in range(iterations):
        if np.all(known):
            break
        acc_rgb = np.zeros_like(rgb)
        acc_w = np.zeros(alpha.shape, dtype=np.float32)
        for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]:
            shifted_known = np.zeros_like(known)
            shifted_rgb = np.zeros_like(rgb)
            sy_src = slice(max(0, -dy), rgb.shape[0] - max(0, dy))
            sx_src = slice(max(0, -dx), rgb.shape[1] - max(0, dx))
            sy_dst = slice(max(0, dy), rgb.shape[0] - max(0, -dy))
            sx_dst = slice(max(0, dx), rgb.shape[1] - max(0, -dx))
            shifted_known[sy_dst, sx_dst] = known[sy_src, sx_src]
            shifted_rgb[sy_dst, sx_dst] = rgb[sy_src, sx_src]
            w = 1.0 if (dy == 0 or dx == 0) else 0.707
            mask = shifted_known & (~known)
            acc_rgb[mask] += shifted_rgb[mask] * w
            acc_w[mask] += w

        newly = (~known) & (acc_w > 0)
        if not np.any(newly):
            break
        rgb[newly] = acc_rgb[newly] / acc_w[newly, None]
        known[newly] = True

    return np.clip(np.round(rgb), 0, 255).astype(np.uint8)


def run_waifu2x_batch(in_dir: str, out_dir: str, scale: int = 4, noise: int = 0):
    cmd = [
        WAIFU2X_EXE,
        "-i", in_dir,
        "-o", out_dir,
        "-s", str(scale),
        "-n", str(noise),
        "-m", MODELS_CUNET,
        "-f", "png",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"waifu2x failed ({res.returncode}): {res.stderr}\n{res.stdout}")


def upscale_strip_or_tiny(rel_path: str, im: Image.Image, scale: int = 4) -> Image.Image:
    """Precision 4x profile reconstruction for 1D strips (splitter, sb_bg, art_shadow, secondbar_bg2)."""
    w, h = im.size
    rgba = im.convert("RGBA")
    if "splitter" in rel_path:
        # Preserve exact vertical alpha/luminance gradient, crisp 4px width
        return rgba.resize((w * scale, h * scale), Image.BICUBIC)
    if "sb_bg" in rel_path:
        # Preserve crisp horizontal groove rows with smooth vertical interpolation
        return rgba.resize((w, h * scale), Image.BICUBIC)
    if "secondbar_bg2" in rel_path:
        # 2x smooth gradient (2000x1000) is plenty and saves memory
        return rgba.convert("RGB").resize((w * 2, h * 2), Image.BICUBIC)
    if "art_shadow" in rel_path:
        up = rgba.resize((w * scale, h * scale), Image.BICUBIC)
        return up.filter(ImageFilter.GaussianBlur(radius=1.2))
    return rgba.resize((w * scale, h * scale), Image.LANCZOS)


def main():
    os.makedirs(os.path.join(DST_ROOT, "cd_cover"), exist_ok=True)
    tmp_root = tempfile.mkdtemp(prefix="moonlite_ai_")
    in_dir = os.path.join(tmp_root, "in")
    out_dir = os.path.join(tmp_root, "out")
    os.makedirs(in_dir, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)

    ai_jobs = []
    try:
        for idx, rel in enumerate(ACTIVE_ASSETS):
            src = os.path.join(SRC_ROOT, rel)
            im = Image.open(src)
            w, h = im.size

            # 1D gradient strips / huge gradient bg -> analytical precision reconstruction
            if rel in ("splitter.png", "sb_bg.bmp", r"cd_cover\art_shadow.png", r"cd_cover\secondbar_bg2.png"):
                out_im = upscale_strip_or_tiny(rel, im, scale=4)
                dst = os.path.join(DST_ROOT, rel)
                if rel == "sb_bg.bmp":
                    # Save both PNG (for modern alpha/quality) and BMP (for strict filename parity)
                    out_im.convert("RGB").save(dst)
                    out_im.save(os.path.join(DST_ROOT, "sb_bg.png"))
                else:
                    out_im.save(dst)
                print(f"[STRIP] {rel:30s}: {w}x{h} -> {out_im.size[0]}x{out_im.size[1]}")
                continue

            # Pad tiny icons (< 16px) with symmetric edge padding before AI 4x so CUnet tile borders stay clean!
            rgba = np.array(im.convert("RGBA"))
            pad = 8 if min(w, h) < 24 else 4
            has_alpha = np.any(rgba[:, :, 3] < 255)

            rgb_clean = extrapolate_rgb_into_transparent(rgba, iterations=16) if has_alpha else rgba[:, :, :3]
            rgb_pad = np.pad(rgb_clean, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
            rgb_file = f"job_{idx:03d}_rgb.png"
            Image.fromarray(rgb_pad, mode="RGB").save(os.path.join(in_dir, rgb_file))

            alpha_file = None
            if has_alpha:
                a_ch = rgba[:, :, 3]
                a_pad = np.pad(a_ch, ((pad, pad), (pad, pad)), mode="edge")
                a_rgb = np.stack([a_pad, a_pad, a_pad], axis=-1)
                alpha_file = f"job_{idx:03d}_a.png"
                Image.fromarray(a_rgb, mode="RGB").save(os.path.join(in_dir, alpha_file))

            # For already large 600x600 case-bg / case-ov, 4x = 2400x2400 -> downsample cleanly to 1600x1600 (crisp & fast GPU upload)
            target_scale = 4
            ai_jobs.append((idx, rel, w, h, pad, rgb_file, alpha_file, target_scale))

        print(f"Running GPU waifu2x-ncnn-vulkan (CUnet 4x) on {len(os.listdir(in_dir))} channel planes...")
        run_waifu2x_batch(in_dir, out_dir, scale=4, noise=0)

        for idx, rel, w, h, pad, rgb_file, alpha_file, _ in ai_jobs:
            p4 = pad * 4
            w4, h4 = w * 4, h * 4
            rgb_up = np.array(Image.open(os.path.join(out_dir, rgb_file)).convert("RGB"))
            rgb_crop = rgb_up[p4:p4 + h4, p4:p4 + w4, :]

            if alpha_file:
                a_up = np.array(Image.open(os.path.join(out_dir, alpha_file)).convert("L"))
                a_crop = a_up[p4:p4 + h4, p4:p4 + w4]
                rgba_out = np.dstack([rgb_crop, a_crop])
                # Zero out RGB where completely transparent to keep PNG compression tight
                rgba_out[a_crop == 0, :3] = 0
                final_im = Image.fromarray(rgba_out, mode="RGBA")
            else:
                final_im = Image.fromarray(rgb_crop, mode="RGB")

            # Cap huge 2400x2400 jewel case textures to 1600x1600 Lanczos for optimal VRAM & extra supersampled sharpness
            if max(final_im.size) > 1600:
                ratio = 1600.0 / max(final_im.size)
                nw, nh = round(final_im.size[0] * ratio), round(final_im.size[1] * ratio)
                final_im = final_im.resize((nw, nh), Image.LANCZOS)

            dst = os.path.join(DST_ROOT, rel)
            final_im.save(dst, optimize=True)
            print(f"[AI-4X] {rel:30s}: {w}x{h} -> {final_im.size[0]}x{final_im.size[1]}")

    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)


if __name__ == "__main__":
    main()
