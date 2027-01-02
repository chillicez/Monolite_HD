"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Cover Art View (Responsive CD Jewel Case + Metadata)
// Upgrades MonoLite's Cover Art PSS panel to fluid 4K centering & 1600px HD case
// ============================================================================

const CoverView = {
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    artId: AlbumArtId.front,
    metadb: null,
    meta: {
        line1: "",
        line2: "",
        line3: "",
        line4: ""
    },

    // Pre-scaled layer cache (1:1 blit per frame instead of 5x HighQualityBicubic resamples).
    // Without this, paint() took ~250 ms per frame, which showed up as a black flash when
    // switching to the Cover tab from the native ESLyric (Lyrics) child panel.
    _geoKey: "",
    _geo: null,
    _layers: null,
    _marqueeTimer: null,
    _marquee: {
        line1: { key: "", overflow: 0, offset: 0, dir: 1, pause: 30, rect: null },
        line3: { key: "", overflow: 0, offset: 0, dir: 1, pause: 30, rect: null }
    },

    tfLine1: fb.TitleFormat("$if($stricmp(%album artist%,%artist%),%title%,[%artist% - ]%title%)"),
    tfLine2: fb.TitleFormat("[%genre%  \u00B7  ][%date%  \u00B7  ]%codec%[ %codec_profile%][ \u00B7 %bitrate% kbps]"),
    tfLine3: fb.TitleFormat("[%album%][  [DISC%discnumber%]#%tracknumber%]"),
    tfLine4: fb.TitleFormat("$if2(%album artist%,%artist%)"),

    _stopMarquee() {
        if (this._marqueeTimer !== null) {
            clearInterval(this._marqueeTimer);
            this._marqueeTimer = null;
        }
    },

    _resetMarquee() {
        this._stopMarquee();
        for (const k of ["line1", "line3"]) {
            const st = this._marquee[k];
            st.key = "";
            st.overflow = 0;
            st.offset = 0;
            st.dir = 1;
            st.pause = 30;
            st.rect = null;
        }
    },

    _startMarquee() {
        if (this._marqueeTimer !== null) return;
        this._marqueeTimer = setInterval(() => {
            if (typeof Shell !== "undefined" && Shell.activeTab !== "cover") {
                this._stopMarquee();
                return;
            }
            const step = Math.max(1, Math.round(DPI.scale * 0.85));
            let anyActive = false;
            for (const k of ["line1", "line3"]) {
                const st = this._marquee[k];
                if (st.overflow <= 0 || !st.rect) continue;
                anyActive = true;
                if (st.pause > 0) {
                    st.pause--;
                    continue;
                }
                st.offset += st.dir * step;
                if (st.offset >= st.overflow) {
                    st.offset = st.overflow;
                    st.dir = -1;
                    st.pause = 30;
                } else if (st.offset <= 0) {
                    st.offset = 0;
                    st.dir = 1;
                    st.pause = 30;
                }
                window.RepaintRect(this.x, st.rect.y, this.w, st.rect.h);
            }
            if (!anyActive) this._stopMarquee();
        }, 50);
    },

    _maskMarqueeEdges(gr, x, y, w, h, L) {
        const leftW = Math.max(0, Math.round(x - this.x));
        const rightX = Math.round(x + w);
        const rightW = Math.max(0, Math.round(this.x + this.w - rightX));
        const iy = Math.round(y);
        const ih = Math.max(1, Math.round(h));
        if (L && L.bg && L.bg.Width > 0 && L.bg.Height > 0) {
            const sy = Math.max(0, Math.min(L.bg.Height - 1, Math.round(iy - this.y)));
            const sh = Math.max(1, Math.min(ih, L.bg.Height - sy));
            if (leftW > 0) {
                const sw = Math.min(leftW, L.bg.Width);
                gr.DrawImage(L.bg, this.x, iy, leftW, ih, 0, sy, sw, sh, 0, 255);
            }
            if (rightW > 0) {
                const sx = Math.max(0, Math.min(L.bg.Width - 1, Math.round(rightX - this.x)));
                const sw = Math.max(1, Math.min(rightW, L.bg.Width - sx));
                gr.DrawImage(L.bg, rightX, iy, rightW, ih, sx, sy, sw, sh, 0, 255);
            }
        } else {
            if (leftW > 0) gr.FillSolidRect(this.x, iy, leftW, ih, RGB(230, 232, 236));
            if (rightW > 0) gr.FillSolidRect(rightX, iy, rightW, ih, RGB(230, 232, 236));
        }
    },

    setBounds(x, y, w, h) {
        const changed = (this.w !== Math.max(0, w) || this.h !== Math.max(0, h));
        this.x = x;
        this.y = y;
        this.w = Math.max(0, w);
        this.h = Math.max(0, h);
        if (changed) this._resetMarquee();
    },

    updateTrack(metadb) {
        this._resetMarquee();
        this.metadb = metadb || (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem());
        if (!this.metadb) {
            this.meta = { line1: "MonoLite HD", line2: "No track selected", line3: "", line4: "" };
            if (typeof CoverWaveform !== "undefined") CoverWaveform.request(null);
            return;
        }
        this.meta = {
            line1: this.tfLine1.EvalWithMetadb(this.metadb) || "",
            line2: this.tfLine2.EvalWithMetadb(this.metadb) || "",
            line3: this.tfLine3.EvalWithMetadb(this.metadb) || "",
            line4: this.tfLine4.EvalWithMetadb(this.metadb) || ""
        };
        if (typeof CoverWaveform !== "undefined") CoverWaveform.request(this.metadb);
    },

    invalidateArt() {
        if (this._layers) {
            this._layers.artKey = "";
            this._layers.art = null;
        }
    },

    cycleArtType() {
        const order = [AlbumArtId.front, AlbumArtId.back, AlbumArtId.disc, AlbumArtId.artist];
        const idx = order.indexOf(this.artId);
        this.artId = order[(idx + 1) % order.length];
        this.prepare();
        window.RepaintRect(this.x, this.y, this.w, this.h);
    },

    _geometry() {
        const textBlockH = S(148);
        const topPad = S(18);
        const availW = this.w - S(60);
        const availH = this.h - textBlockH - topPad - S(16);
        const caseSize = Math.max(S(140), Math.min(availW, availH, S(680)));

        const caseX = Math.round(this.x + (this.w - caseSize) / 2);
        const caseY = Math.round(this.y + topPad + Math.max(0, (availH - caseSize) / 2));

        // Proportional mapping from original MonoLite CD case geometry:
        // Original case: (50, 0, 550, 550); inner art: (125, 60, 438, 431); shadow: (10, 484, 625, 40)
        const ratio = caseSize / 550.0;
        const artX = Math.round(caseX + 75 * ratio);
        const artY = Math.round(caseY + 60 * ratio);
        const artW = Math.round(438 * ratio);
        const artH = Math.round(431 * ratio);

        const shX = Math.round(caseX - 40 * ratio);
        const shY = Math.round(caseY + 484 * ratio);
        const shW = Math.round(625 * ratio);
        const shH = Math.round(40 * ratio);

        return { caseSize, caseX, caseY, ratio, artX, artY, artW, artH, shX, shY, shW, shH };
    },

    _resize(img, w, h) {
        if (!img) return null;
        const iw = Math.max(1, Math.round(w));
        const ih = Math.max(1, Math.round(h));
        try {
            if (typeof img.Resize === "function" && (img.Width !== iw || img.Height !== ih)) {
                return img.Resize(iw, ih, 7); // HighQualityBicubic once, then 1:1 blit
            }
        } catch (e) { }
        return img;
    },

    _ensureArt(g) {
        let coverBmp = this.metadb ? ArtCache.get(this.metadb, this.artId) : null;
        if (!coverBmp && this.artId !== AlbumArtId.front && this.metadb) {
            coverBmp = ArtCache.get(this.metadb, AlbumArtId.front);
        }
        if (!coverBmp) {
            this._layers.artKey = "";
            this._layers.art = null;
            return;
        }
        const key = `${ArtCache.makeKey(this.metadb, this.artId)}|${g.artW}x${g.artH}`;
        if (this._layers.artKey === key && this._layers.art) return;
        this._layers.art = this._resize(coverBmp, g.artW, g.artH);
        this._layers.artKey = key;
    },

    // Builds / refreshes all pre-scaled layers. Cheap no-op when geometry & art are unchanged.
    // Called from Shell.switchTab() BEFORE native child panels are hidden, so the first
    // paint of the Cover tab is a pure 1:1 blit (no black gap while resampling).
    prepare() {
        if (this.w <= 10 || this.h <= 10) return;
        if (!this.metadb) this.updateTrack();

        const g = this._geometry();
        this._geo = g;
        const geoKey = `${this.x},${this.y},${this.w},${this.h}|${DPI.scale}`;
        if (this._geoKey !== geoKey || !this._layers) {
            this._geoKey = geoKey;
            this._layers = {
                bg: this._resize(SkinImages.get("cd_cover\\secondbar_bg2.png"), this.w, this.h),
                shadow: this._resize(SkinImages.get("cd_cover\\art_shadow.png"), g.shW, g.shH),
                caseBg: this._resize(SkinImages.get("cd_cover\\case-bg.png"), g.caseSize, g.caseSize),
                caseOv: this._resize(SkinImages.get("cd_cover\\case-ov.png"), g.caseSize, g.caseSize),
                nocov: this._resize(SkinImages.get("cd_cover\\case-nocov.png"), g.artW, g.artH),
                artKey: "",
                art: null
            };
        }
        this._ensureArt(g);
        if (typeof CoverWaveform !== "undefined") {
            CoverWaveform.computeLayout(this.x, this.y, this.w, this.h, g.caseSize, g.caseY + g.caseSize + S(6));
        }
    },

    paint(gr) {
        if (this.w <= 10 || this.h <= 10) return;
        if (!this.metadb) this.updateTrack();
        this.prepare();

        const g = this._geo;
        const L = this._layers;
        if (!L) return;

        // 1. Subtle studio vertical background (pre-scaled layer, 1:1 blit)
        if (L.bg) {
            drawImg(gr, L.bg, this.x, this.y, this.w, this.h, 255);
        } else {
            gr.FillGradRect(this.x, this.y, this.w, this.h, 90, RGB(255, 255, 255), RGB(224, 226, 230), 1.0);
        }

        gr.SetInterpolationMode(1); // LowQuality = direct fast 1:1 memory blit of pre-scaled layers

        // 2. Layer 1: Drop shadow + Jewel Case Back Tray
        drawImg(gr, L.shadow, g.shX, g.shY, g.shW, g.shH, 235);
        drawImg(gr, L.caseBg, g.caseX, g.caseY, g.caseSize, g.caseSize, 255);

        // 3. Layer 2: Album Artwork (or AI-upscaled case-nocov chameleon fallback)
        if (L.art) {
            drawImg(gr, L.art, g.artX, g.artY, g.artW, g.artH, 255);
        } else {
            drawImg(gr, L.nocov, g.artX, g.artY, g.artW, g.artH, 255);
        }

        // 4. Layer 3: Glossy Jewel Case Glass Reflection Overlay
        drawImg(gr, L.caseOv, g.caseX, g.caseY, g.caseSize, g.caseSize, 255);

        // Art type indicator badge (when viewing Back / Disc / Artist art)
        if (this.artId !== AlbumArtId.front) {
            const labels = { 1: "Back Cover", 2: "Disc Art", 4: "Artist Photo" };
            const tag = labels[this.artId] || "Cover";
            const fTag = Fonts.get(11, 1);
            const tw = gr.CalcTextWidth(tag, fTag) + S(18);
            const th = S(22);
            gr.FillRoundRect(g.artX + g.artW - tw - S(8), g.artY + S(8), tw, th, S(4), S(4), RGBA(25, 25, 28, 190));
            gr.GdiDrawText(tag, fTag, COL.white, g.artX + g.artW - tw - S(8), g.artY + S(8), tw, th, DT_CV);
        }

        // 5. Metadata Typography Block below Jewel Case (with subtle MonoLite light etch shadow)
        const textTop = g.caseY + g.caseSize + S(6);
        const textX = this.x + S(24);
        const textW = this.w - S(48);

        const fTitle = Fonts.get(21, 1);
        const fMeta = Fonts.get(12, 1);
        const fAlbum = Fonts.get(18, 1);
        const fArtist = Fonts.get(16, 1);

        this._drawMarqueeOrCentered(gr, "line1", this.meta.line1, fTitle, textX, textTop, textW, S(34), RGB(18, 18, 22), RGBA(175, 178, 195, 180), L);
        this._drawEtchedCentered(gr, this.meta.line2, fMeta, textX, textTop + S(36), textW, S(24), RGB(88, 90, 98), RGBA(255, 255, 255, 210));
        this._drawMarqueeOrCentered(gr, "line3", this.meta.line3, fAlbum, textX, textTop + S(64), textW, S(30), RGB(25, 25, 30), RGBA(175, 178, 195, 170), L);
        this._drawEtchedCentered(gr, this.meta.line4, fArtist, textX, textTop + S(96), textW, S(28), RGB(55, 55, 65), RGBA(185, 188, 205, 160));

        // 6. Low-intrusion Waveform Progress Bar (optional, right-click to switch styles or disable)
        if (typeof CoverWaveform !== "undefined") {
            CoverWaveform.paint(gr);
        }
    },

    _drawMarqueeOrCentered(gr, slotKey, text, font, x, y, w, h, mainCol, shadowCol, L) {
        const st = this._marquee[slotKey];
        if (!text || y + h > this.y + this.h + S(8)) {
            if (st) { st.overflow = 0; st.rect = null; }
            return;
        }
        const tw = gr.CalcTextWidth(text, font);
        if (tw <= w) {
            st.overflow = 0;
            st.rect = null;
            this._drawEtchedCentered(gr, text, font, x, y, w, h, mainCol, shadowCol);
            return;
        }
        const overflow = Math.ceil(tw - w);
        const key = `${text}|${w}|${h}|${DPI.scale}`;
        if (st.key !== key) {
            st.key = key;
            st.offset = 0;
            st.dir = 1;
            st.pause = 30;
        }
        st.overflow = overflow;
        st.rect = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
        if (st.offset > overflow) st.offset = overflow;
        const off = Math.max(0, Math.min(overflow, Math.round(st.offset)));
        const drawX = Math.round(x - off);
        const drawW = Math.ceil(tw + S(4));
        const dtClip = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;
        gr.GdiDrawText(text, font, shadowCol, drawX, Math.round(y + S1(1)), drawW, Math.round(h), dtClip);
        gr.GdiDrawText(text, font, mainCol, drawX, Math.round(y), drawW, Math.round(h), dtClip);
        this._maskMarqueeEdges(gr, x, y, w, h, L);
        this._startMarquee();
    },

    _drawEtchedCentered(gr, text, font, x, y, w, h, mainCol, shadowCol) {
        if (!text || y + h > this.y + this.h + S(8)) return;
        gr.GdiDrawText(text, font, shadowCol, x, y + S1(1), w, h, DT_CV);
        gr.GdiDrawText(text, font, mainCol, x, y, w, h, DT_CV);
    },

    onMouseMove(x, y, mask) {
        if (typeof CoverWaveform !== "undefined") {
            return CoverWaveform.onMouseMove(x, y, mask);
        }
        return false;
    },

    onMouseLDown(x, y, mask) {
        if (typeof CoverWaveform !== "undefined") {
            return CoverWaveform.onMouseLDown(x, y);
        }
        return false;
    },

    onMouseLUp(x, y, mask) {
        if (typeof CoverWaveform !== "undefined" && CoverWaveform.onMouseLUp(x, y)) {
            return;
        }
        // Clicking the CD case cycles Front -> Back -> Disc -> Artist art
        this.cycleArtType();
    },

    onMouseLeave() {
        if (typeof CoverWaveform !== "undefined") {
            CoverWaveform.onMouseLeave();
        }
    },

    dispose() {
        this._stopMarquee();
        this._layers = null;
        this._geoKey = "";
        this._geo = null;
    }
};
