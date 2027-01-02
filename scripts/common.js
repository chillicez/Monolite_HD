"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Shared Constants, DPI Engine, Asset & Art Cache
// Target Host: foo_uie_jsplitter v4.x (64-bit) / Spider Monkey Panel x64
// ============================================================================

// --- Win32 GDI DrawText Flags ---
const DT_TOP = 0x00000000;
const DT_LEFT = 0x00000000;
const DT_CENTER = 0x00000001;
const DT_RIGHT = 0x00000002;
const DT_VCENTER = 0x00000004;
const DT_BOTTOM = 0x00000008;
const DT_WORDBREAK = 0x00000010;
const DT_SINGLELINE = 0x00000020;
const DT_CALCRECT = 0x00000400;
const DT_NOPREFIX = 0x00000800;
const DT_END_ELLIPSIS = 0x00008000;
const DT_WORD_ELLIPSIS = 0x00040000;

const DT_LV = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
const DT_CV = DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
const DT_RV = DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;

// --- Menu & Input Flags ---
const MF_STRING = 0x00000000;
const MF_GRAYED = 0x00000001;
const MF_DISABLED = 0x00000002;
const MF_CHECKED = 0x00000008;
const MF_SEPARATOR = 0x00000800;

const MK_LBUTTON = 0x0001;
const MK_SHIFT = 0x0004;
const MK_CONTROL = 0x0008;

const VK_RETURN = 0x0D;
const VK_SHIFT = 0x10;
const VK_CONTROL = 0x11;
const VK_ESCAPE = 0x1B;
const VK_SPACE = 0x20;
const VK_PGUP = 0x21;
const VK_PGDN = 0x22;
const VK_END = 0x23;
const VK_HOME = 0x24;
const VK_UP = 0x26;
const VK_DOWN = 0x28;
const VK_DELETE = 0x2E;

const IDC_ARROW = 32512;
const IDC_HAND = 32649;

const AlbumArtId = {
    front: 0,
    back: 1,
    disc: 2,
    icon: 3,
    artist: 4
};

// --- Color Helpers ---
function RGB(r, g, b) {
    return (0xff000000 | (r << 16) | (g << 8) | b);
}

function RGBA(r, g, b, a) {
    return ((a << 24) | (r << 16) | (g << 8) | b);
}

function StringFormat(h_align, v_align, trimming, flags) {
    return (((h_align || 0) << 28) | ((v_align || 0) << 24) | ((trimming || 0) << 20) | (flags || 0));
}

// Human hearing logarithmic volume curve (-100 dB .. 0 dB <-> 0.0 .. 1.0)
function pos2vol(pos) {
    const p = Math.max(0.0, Math.min(1.0, pos));
    if (p <= 0.001) return -100;
    return 50 * Math.log(0.99 * p + 0.01) / Math.LN10;
}

function vol2pos(v) {
    if (v <= -100) return 0.0;
    return Math.max(0.0, Math.min(1.0, (Math.pow(10, v / 50) - 0.01) / 0.99));
}

function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = s < 10 ? "0" + s : "" + s;
    if (h > 0) {
        const mm = m < 10 ? "0" + m : "" + m;
        return h + ":" + mm + ":" + ss;
    }
    return m + ":" + ss;
}

// --- MonoLite Classic Palette ---
const COL = {
    bg: RGB(246, 246, 246),
    bgAlt: RGB(240, 240, 242),
    white: RGB(255, 255, 255),

    // Top Toolbar
    topBgTop: RGB(242, 242, 242),
    topBgMid: RGB(226, 226, 226),
    topBgBot: RGB(205, 205, 205),
    topBorder: RGB(180, 180, 180),

    // Bottom Transport Bar
    botBg: RGB(30, 30, 30),
    botGradTop: RGB(62, 62, 62),
    botFillBar: RGB(165, 165, 165),
    botText: RGB(185, 185, 185),

    // Album Group Header
    grpBgTop: RGB(234, 234, 234),
    grpBgBot: RGB(212, 212, 212),
    grpTopHi: RGB(255, 255, 255),
    grpBotLine: RGB(180, 180, 180),
    grpTitle: RGB(20, 20, 20),
    grpSub: RGB(112, 112, 124),
    badgeNormal: RGB(40, 40, 42),
    badgePlaying: RGB(147, 170, 50),

    // Disc Subheader & Divider
    discBg: RGB(242, 242, 244),
    discText: RGB(72, 76, 84),
    discLine: RGB(196, 198, 204),

    // Track Rows
    rowText: RGB(15, 15, 15),
    rowTrackArtist: RGB(115, 118, 128),
    rowTrackNum: RGB(95, 95, 100),
    rowDivider: RGBA(95, 95, 100, 95),
    rowHover: RGBA(147, 170, 50, 26),

    // Playing Row (MonoLite Charcoal Slate Gradient)
    playGradTop: RGB(83, 85, 88),
    playGradBot: RGB(58, 59, 61),
    playText: RGB(255, 255, 255),
    playSubText: RGB(205, 212, 220),

    // Selected Row (MonoLite Signature Olive-Green Gradient)
    selGradTop: RGB(164, 191, 71),
    selGradBot: RGB(137, 157, 37),
    selText: RGB(255, 255, 255),
    selSubText: RGB(238, 246, 212),

    // Sidebar & Scrollbar
    sideBg: RGB(238, 238, 240),
    sideBorder: RGB(180, 180, 180),
    scrollTrack: RGBA(0, 0, 0, 16),
    scrollThumb: RGBA(120, 120, 125, 140),
    scrollThumbHover: RGBA(90, 90, 95, 200),

    accent: RGB(147, 170, 50)
};

// --- DPI & Scaling Engine ---
const DPI = {
    systemDpi: 96,
    scale: 1.0,
    zoomProp: 0, // 0 = Auto (System DPI)

    detect() {
        let detected = 96;
        try {
            if (typeof window.DPI === "number" && window.DPI >= 72) {
                detected = window.DPI;
            } else if (utils && typeof utils.CheckComponent === "function" && utils.CheckComponent("foo_ui_wizard")) {
                const uiw = new ActiveXObject("UIWizard");
                if (uiw && uiw.DisplayDPI >= 72) detected = uiw.DisplayDPI;
            }
        } catch (e) {
            detected = 96;
        }
        this.systemDpi = detected;
        this.zoomProp = window.GetProperty("MonoLite.ZoomPercent", 0);
        if (this.zoomProp >= 100 && this.zoomProp <= 400) {
            this.scale = this.zoomProp / 100.0;
        } else {
            this.scale = detected / 96.0;
        }
    },

    setZoom(percent) {
        this.zoomProp = percent;
        window.SetProperty("MonoLite.ZoomPercent", percent);
        this.detect();
    }
};

function S(px) {
    return Math.round(px * DPI.scale);
}

function S1(px) {
    return Math.max(1, Math.round(px * DPI.scale));
}

// --- Typography Cache ---
const Fonts = {
    cache: {},
    uiName: "Microsoft YaHei UI",

    init() {
        this.dispose();
        if (utils && typeof utils.CheckFont === "function") {
            if (utils.CheckFont("Microsoft YaHei UI")) this.uiName = "Microsoft YaHei UI";
            else if (utils.CheckFont("Microsoft YaHei")) this.uiName = "Microsoft YaHei";
            else this.uiName = "Segoe UI";
        }
    },

    get(pxBase, style = 0, family = null) {
        const fam = family || this.uiName;
        const px = Math.max(9, S(pxBase));
        const key = `${fam}|${px}|${style}`;
        if (!this.cache[key]) {
            this.cache[key] = gdi.Font(fam, px, style);
        }
        return this.cache[key];
    },

    dispose() {
        this.cache = {};
    }
};

// --- 4x AI-Upscaled Skin Image Manager (with DPI-exact LRU resized cache) ---
const SkinImages = {
    root: "",
    map: {},
    resizedMap: new Map(),
    maxResized: 120,

    init(moonRoot) {
        this.dispose();
        this.root = moonRoot + "images\\";
    },

    get(relName) {
        if (relName in this.map) {
            return this.map[relName];
        }
        const full = this.root + relName;
        let img = null;
        try {
            if (utils.IsFile(full)) {
                img = gdi.Image(full);
            }
        } catch (e) {
            img = null;
        }
        this.map[relName] = img;
        return img;
    },

    getResized(relName, w, h) {
        const iw = Math.max(1, Math.round(w));
        const ih = Math.max(1, Math.round(h));
        const key = `${relName}|${iw}x${ih}`;
        if (this.resizedMap.has(key)) {
            const cached = this.resizedMap.get(key);
            this.resizedMap.delete(key);
            this.resizedMap.set(key, cached);
            return cached;
        }
        const orig = this.get(relName);
        if (!orig) return null;
        let out = orig;
        try {
            if ((orig.Width !== iw || orig.Height !== ih) && typeof orig.Resize === "function") {
                out = orig.Resize(iw, ih, 2); // HighQualityBicubic once, then 1:1 fast blit forever
            }
        } catch (e) {
            out = orig;
        }
        if (this.resizedMap.size >= this.maxResized) {
            const oldestKey = this.resizedMap.keys().next().value;
            this.resizedMap.delete(oldestKey);
        }
        this.resizedMap.set(key, out);
        return out;
    },

    clearResized() {
        this.resizedMap.clear();
    },

    dispose() {
        this.map = {};
        this.resizedMap.clear();
    }
};

// --- Deterministic Vertical Gradient (top -> bottom) ---
// JSplitter's gr.FillGradRect (GDI+ LinearGradientBrush, WrapModeTileFlipXY) has a
// tiling-seam bug on wide/short strips, and GDI+ DrawImage on 1px-wide bitmaps
// clips/fades the right half. Drawing each scanline with FillSolidRect is exact.
function fillGradV(gr, x, y, w, h, colTop, colBot) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
    if (iw <= 0 || ih <= 0) return;
    const a1 = (colTop >>> 24) & 0xff, r1 = (colTop >>> 16) & 0xff, g1 = (colTop >>> 8) & 0xff, b1 = colTop & 0xff;
    if (ih === 1 || colTop === colBot) {
        gr.FillSolidRect(ix, iy, iw, ih, colTop);
        return;
    }
    const a2 = (colBot >>> 24) & 0xff, r2 = (colBot >>> 16) & 0xff, g2 = (colBot >>> 8) & 0xff, b2 = colBot & 0xff;
    const span = ih - 1;
    for (let i = 0; i < ih; i++) {
        const t = i / span;
        const a = Math.round(a1 + (a2 - a1) * t);
        const r = Math.round(r1 + (r2 - r1) * t);
        const g = Math.round(g1 + (g2 - g1) * t);
        const b = Math.round(b1 + (b2 - b1) * t);
        gr.FillSolidRect(ix, iy + i, iw, 1, (a << 24) | (r << 16) | (g << 8) | b);
    }
}

function drawImg(gr, img, dstX, dstY, dstW, dstH, alpha = 255) {
    if (!img || dstW <= 0 || dstH <= 0) return;
    gr.DrawImage(img, Math.round(dstX), Math.round(dstY), Math.round(dstW), Math.round(dstH), 0, 0, img.Width, img.Height, 0, alpha);
}

function drawImgContain(gr, img, boxX, boxY, boxW, boxH, alpha = 255) {
    if (!img || boxW <= 0 || boxH <= 0) return null;
    const ratio = Math.min(boxW / img.Width, boxH / img.Height);
    const dw = Math.round(img.Width * ratio);
    const dh = Math.round(img.Height * ratio);
    const dx = Math.round(boxX + (boxW - dw) / 2);
    const dy = Math.round(boxY + (boxH - dh) / 2);
    gr.DrawImage(img, dx, dy, dw, dh, 0, 0, img.Width, img.Height, 0, alpha);
    return { x: dx, y: dy, w: dw, h: dh };
}

// --- Async Album Art Cache (LRU + Concurrency Cap + Pre-scaled 1:1 Thumbnail Cache) ---
const ArtCache = {
    entries: new Map(),
    thumbs: new Map(),
    pending: new Set(),
    queue: [],
    queuedKeys: new Set(),
    inFlight: 0,
    maxConcurrent: 6,
    maxQueue: 64,
    maxItems: 40,
    maxThumbs: 180,
    disposed: false,

    makeKey(metadb, artId) {
        if (!metadb) return "";
        const id = metadb.Path || metadb.RawPath || "";
        return `${artId}|${id}`;
    },

    get(metadb, artId = AlbumArtId.front, onLoaded = null, allowFetch = true) {
        if (!metadb) return null;
        const key = this.makeKey(metadb, artId);
        if (this.entries.has(key)) {
            const val = this.entries.get(key);
            this.entries.delete(key);
            this.entries.set(key, val);
            return val;
        }
        if (allowFetch && !this.disposed && !this.pending.has(key) && !this.queuedKeys.has(key)) {
            this._enqueue(key, metadb, artId, onLoaded);
        }
        return undefined;
    },

    getThumb(metadb, size, artId = AlbumArtId.front, allowFetch = true) {
        if (!metadb || size <= 0) return null;
        const sz = Math.round(size);
        const tKey = `${this.makeKey(metadb, artId)}@${sz}`;
        if (this.thumbs.has(tKey)) {
            const val = this.thumbs.get(tKey);
            this.thumbs.delete(tKey);
            this.thumbs.set(tKey, val);
            return val;
        }
        const full = this.get(metadb, artId, null, allowFetch);
        if (!full) return full; // null or undefined (still loading)
        let thumb = full;
        try {
            if ((full.Width !== sz || full.Height !== sz) && typeof full.Resize === "function") {
                thumb = full.Resize(sz, sz, 2); // Resize ONCE off the hot scroll loop!
            }
        } catch (e) {
            thumb = full;
        }
        if (this.thumbs.size >= this.maxThumbs) {
            const oldest = this.thumbs.keys().next().value;
            this.thumbs.delete(oldest);
        }
        this.thumbs.set(tKey, thumb);
        return thumb;
    },

    _enqueue(key, metadb, artId, onLoaded) {
        if (this.queue.length >= this.maxQueue) {
            const dropped = this.queue.shift();
            if (dropped) this.queuedKeys.delete(dropped.key);
        }
        this.queuedKeys.add(key);
        this.queue.push({ key, metadb, artId, onLoaded });
        this._pumpQueue();
    },

    _pumpQueue() {
        if (this.disposed) return;
        while (this.inFlight < this.maxConcurrent && this.queue.length > 0) {
            // LIFO: prioritize most recently visible items after fast scroll
            const job = this.queue.pop();
            if (!job) break;
            this.queuedKeys.delete(job.key);
            if (this.entries.has(job.key) || this.pending.has(job.key)) continue;
            this.pending.add(job.key);
            this.inFlight++;
            this._fetchAsync(job.key, job.metadb, job.artId, job.onLoaded);
        }
    },

    _store(key, img) {
        if (this.entries.size >= this.maxItems) {
            const oldestKey = this.entries.keys().next().value;
            this.entries.delete(oldestKey);
        }
        this.entries.set(key, img || null);
    },

    _finishJob(key) {
        this.pending.delete(key);
        if (this.inFlight > 0) this.inFlight--;
        this._pumpQueue();
    },

    _fetchAsync(key, metadb, artId, onLoaded) {
        if (this.disposed) {
            this._finishJob(key);
            return;
        }
        try {
            if (typeof utils.GetAlbumArtAsyncV2 === "function") {
                const p = utils.GetAlbumArtAsyncV2(window.ID, metadb, artId, true, false, false);
                if (p && typeof p.then === "function") {
                    p.then((res) => {
                        if (this.disposed) return;
                        this._store(key, res && res.image ? res.image : null);
                        this._finishJob(key);
                        try {
                            if (onLoaded) onLoaded();
                            else window.Repaint();
                        } catch (e) {}
                    }).catch(() => {
                        if (this.disposed) return;
                        this._store(key, null);
                        this._finishJob(key);
                    });
                    return;
                }
                this._finishJob(key);
                return;
            }
            if (typeof utils.GetAlbumArtAsync === "function") {
                utils.GetAlbumArtAsync(window.ID, metadb, artId, true, false, false);
                return;
            }
            this._finishJob(key);
        } catch (e) {
            this._store(key, null);
            this._finishJob(key);
        }
    },

    onLegacyCallback(metadb, artId, image) {
        if (this.disposed || !metadb) return;
        const key = this.makeKey(metadb, artId);
        this._store(key, image || null);
        this._finishJob(key);
        try { window.Repaint(); } catch (e) {}
    },

    invalidateMetadbs(handleList) {
        if (!handleList || !handleList.Count) {
            this.clear();
            return;
        }
        if (handleList.Count > 100) {
            this.clear();
            return;
        }
        const ids = new Set();
        for (let i = 0; i < handleList.Count; i++) {
            const m = handleList[i];
            if (!m) continue;
            const id = m.Path || m.RawPath || "";
            if (id) ids.add(id);
        }
        if (ids.size === 0) return;
        for (const key of Array.from(this.entries.keys())) {
            const sep = key.indexOf("|");
            const id = sep >= 0 ? key.slice(sep + 1) : "";
            if (ids.has(id)) this.entries.delete(key);
        }
        for (const tKey of Array.from(this.thumbs.keys())) {
            const sep = tKey.indexOf("|");
            const at = tKey.lastIndexOf("@");
            const id = (sep >= 0 && at > sep) ? tKey.slice(sep + 1, at) : "";
            if (ids.has(id)) this.thumbs.delete(tKey);
        }
    },

    invalidateFolder(metadb) {
        if (!metadb) return;
        const path = metadb.Path || metadb.RawPath || "";
        if (!path) return;
        const dir = metadb.Path ? metadb.Path.replace(/[^\\\/]+$/, "").toLowerCase() : "";
        const exactLow = path.toLowerCase();
        const matches = (id) => {
            if (!id) return false;
            const low = id.toLowerCase();
            if (low === exactLow) return true;
            if (dir && low.replace(/[^\\\/]+$/, "") === dir) return true;
            return false;
        };
        for (const key of Array.from(this.entries.keys())) {
            const sep = key.indexOf("|");
            const id = sep >= 0 ? key.slice(sep + 1) : "";
            if (matches(id)) this.entries.delete(key);
        }
        for (const tKey of Array.from(this.thumbs.keys())) {
            const sep = tKey.indexOf("|");
            const at = tKey.lastIndexOf("@");
            const id = (sep >= 0 && at > sep) ? tKey.slice(sep + 1, at) : "";
            if (matches(id)) this.thumbs.delete(tKey);
        }
    },

    clearThumbs() {
        this.thumbs.clear();
    },

    clear() {
        this.entries.clear();
        this.thumbs.clear();
        this.pending.clear();
        this.queue = [];
        this.queuedKeys.clear();
        this.inFlight = 0;
    },

    dispose() {
        this.disposed = true;
        this.clear();
    }
};
