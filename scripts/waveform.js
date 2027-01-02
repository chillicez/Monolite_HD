"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Cover View Low-Intrusion Waveform Progress Bar
// Uses JSplitter native utils.GetWaveformAsync (zero external dependencies)
// Modes:
//   "B"   - Sparse Ticks (centered symmetric rounded pills)
//   "C"   - Bottom Seam Ripple (flush with bottom dark bar, subtle transition)
//   "off" - Disabled / hidden
// ============================================================================

// --- User-Tunable Parameters ---
const WAVEFORM_CONFIG = {
    // Shared settings
    points: 2048,             // Native waveform decode resolution
    cacheSize: 8,             // In-memory LRU track cache count
    refreshIntervalMs: 150,   // Playback progress repaint interval (ms)
    percentileLow: 0.10,      // Lower percentile for dynamic floor
    percentileHigh: 0.98,     // Upper percentile for peak normalization
    floorSubtract: 0.65,      // Fraction of lower percentile subtracted (0..0.8)

    // Mode B: Sparse Ticks (centered symmetric rounded pills)
    sparseTicks: {
        maxHeight: 36,        // Max waveform height (dp)
        minHeight: 16,        // Min waveform height on short windows (dp)
        minBarHeight: 3,      // Minimum tick height for quiet sections (dp)
        pitch: 5.5,           // Center-to-center spacing between ticks (dp)
        barWidth: 2,          // Individual tick thickness (dp)
        sideMargin: 64,       // Minimum horizontal margin (dp, total left+right)
        smoothPasses: 1,      // Smoothing passes (0 = raw, 1-2 = gentle)
        gamma: 1.3,           // Dynamic curve (>1 accentuates peaks, <1 lifts quiet parts)
        baseColor: [20, 22, 28, 30],       // Unplayed RGBA
        slateColor: [58, 62, 70, 168],     // Played RGBA (Slate accent)
        oliveColor: [136, 158, 48, 188]    // Played RGBA (Olive accent)
    },

    // Mode C: Bottom Seam Ripple (flush with bottom transport bar)
    bottomSeam: {
        maxHeight: 18,        // Max ripple height (dp)
        minHeight: 10,        // Min ripple height on short windows (dp)
        sampleStep: 2,        // Horizontal sampling step (dp)
        smoothPasses: 3,      // Smoothing passes for soft contour
        gamma: 1.4,           // Dynamic curve
        bottomLineHeight: 2,  // Bottom progress seam line thickness (dp)
        baseRgb: [30, 32, 36],
        baseTopAlpha: 14,     // Unplayed top fade alpha (0..255)
        baseBotAlpha: 68,     // Unplayed bottom alpha (0..255)
        baseLineAlpha: 42,    // Unplayed bottom line alpha (0..255)
        slateRgb: [36, 38, 44],
        slateTopAlpha: 22,    // Played top fade alpha (Slate, 0..255)
        slateBotAlpha: 94,    // Played bottom alpha (Slate, 0..255)
        slateLineColor: [56, 60, 68, 138],
        oliveRgb: [132, 154, 44],
        oliveTopAlpha: 36,    // Played top fade alpha (Olive, 0..255)
        oliveBotAlpha: 132,   // Played bottom alpha (Olive, 0..255)
        oliveLineColor: [140, 162, 48, 220]
    }
};

const CoverWaveform = {
    // Persisted preferences
    mode: "B",       // "B" | "C" | "off"
    accent: "slate", // "slate" | "olive"

    // Supported API flag
    supported: false,

    // Data & async decoding state
    _points: WAVEFORM_CONFIG.points,
    _cache: new Map(), // key -> { raw: Float32Array, complete: bool, lo: number, hi: number }
    _maxCache: WAVEFORM_CONFIG.cacheSize,
    _token: 0,
    _activeKey: "",
    _data: null,       // Float32Array(2048) or null
    _loaded: 0,        // how many points decoded so far (0..2048)
    _complete: false,
    _failed: false,
    _lo: 0,
    _hi: 1,
    _lastProgRebuild: 0,

    // Geometry & pre-rendered bitmaps
    _rect: null,       // active waveform draw rect { x, y, w, h }
    _hitRect: null,    // mouse hit / hover rect { x, y, w, h }
    _bmpKey: "",
    _baseBmp: null,
    _progBmp: null,

    // Interaction state
    _hover: false,
    _hoverX: 0,
    _dragging: false,
    _dragRatio: 0,

    // Playback progress repaint timer (150ms, only while Cover tab active & playing)
    _playTimer: null,

    init() {
        this.supported = (typeof utils !== "undefined" && typeof utils.GetWaveformAsync === "function");
        const savedMode = window.GetProperty("MonoLite.CoverWaveformMode", "B");
        this.mode = (savedMode === "B" || savedMode === "C" || savedMode === "off") ? savedMode : "B";
        const savedAccent = window.GetProperty("MonoLite.CoverWaveformAccent", "slate");
        this.accent = (savedAccent === "olive" || savedAccent === "slate") ? savedAccent : "slate";
    },

    isEnabled() {
        return this.supported && this.mode !== "off";
    },

    setMode(m) {
        if (m !== "B" && m !== "C" && m !== "off") return;
        if (this.mode === m) return;
        this.mode = m;
        window.SetProperty("MonoLite.CoverWaveformMode", m);
        this._invalidateBitmaps();
        this._hover = false;
        this._dragging = false;
        if (m === "off") {
            this._token++;
            this._stopPlayTimer();
        } else if (typeof CoverView !== "undefined" && CoverView.metadb) {
            this.request(CoverView.metadb);
            this.syncPlayTimer();
        }
    },

    setAccent(a) {
        if (a !== "slate" && a !== "olive") return;
        if (this.accent === a) return;
        this.accent = a;
        window.SetProperty("MonoLite.CoverWaveformAccent", a);
        this._invalidateBitmaps();
    },

    clearCache() {
        this._cache.clear();
        this._invalidateBitmaps();
        if (this.isEnabled() && typeof CoverView !== "undefined" && CoverView.metadb) {
            this._activeKey = "";
            this.request(CoverView.metadb);
        }
    },

    dispose() {
        this._token++;
        this._stopPlayTimer();
        this._invalidateBitmaps();
        this._cache.clear();
        this._data = null;
    },

    _invalidateBitmaps() {
        this._bmpKey = "";
        this._baseBmp = null;
        this._progBmp = null;
    },

    // --- Track Key & Async Decoding ---
    _makeKey(metadb) {
        if (!metadb) return "";
        const p = metadb.Path || metadb.RawPath || "";
        const sub = (typeof metadb.SubSong === "number") ? metadb.SubSong : 0;
        const len = (typeof metadb.Length === "number") ? Math.round(metadb.Length * 100) : 0;
        return `${p}|${sub}|${len}`;
    },

    request(metadb) {
        if (!this.isEnabled()) {
            this._token++;
            this._activeKey = "";
            this._data = null;
            this._loaded = 0;
            this._complete = false;
            this._failed = false;
            this._invalidateBitmaps();
            return;
        }
        if (!metadb || !(metadb.Length > 0)) {
            this._token++;
            this._activeKey = "";
            this._data = null;
            this._loaded = 0;
            this._complete = false;
            this._failed = true;
            this._invalidateBitmaps();
            return;
        }

        const key = this._makeKey(metadb);
        // Gate native decoding to Cover tab only (avoid background decode on every track/focus change)
        if (typeof Shell !== "undefined" && Shell.activeTab !== "cover") {
            if (key !== this._activeKey) {
                this._token++;
                this._activeKey = "";
                this._data = null;
                this._loaded = 0;
                this._complete = false;
                this._failed = false;
                this._invalidateBitmaps();
            }
            return;
        }
        if (key === this._activeKey && (this._data || this._failed)) {
            return;
        }

        this._activeKey = key;
        this._token++;
        const myToken = this._token;

        // Check memory LRU cache
        if (this._cache.has(key)) {
            const entry = this._cache.get(key);
            this._cache.delete(key);
            this._cache.set(key, entry);
            this._data = entry.raw;
            this._loaded = this._points;
            this._complete = true;
            this._failed = false;
            this._lo = entry.lo;
            this._hi = entry.hi;
            this._invalidateBitmaps();
            this._repaint();
            return;
        }

        // Start native async decode
        const buf = new Float32Array(this._points);
        this._data = buf;
        this._loaded = 0;
        this._complete = false;
        this._failed = false;
        this._lo = 0;
        this._hi = 0.5;
        this._lastProgRebuild = 0;
        this._invalidateBitmaps();

        try {
            const promise = utils.GetWaveformAsync(metadb, this._points, 0, 0, (values, startIndex) => {
                if (myToken !== this._token || !this.isEnabled()) return false;
                if (values && values.length > 0) {
                    const end = Math.min(this._points, startIndex + values.length);
                    const count = end - startIndex;
                    if (count > 0) {
                        for (let i = 0; i < count; i++) {
                            buf[startIndex + i] = values[i];
                        }
                        if (end > this._loaded) this._loaded = end;
                    }
                    const now = Date.now();
                    if (now - this._lastProgRebuild >= 120) {
                        this._lastProgRebuild = now;
                        this._estimatePartialRange(buf, this._loaded);
                        this._invalidateBitmaps();
                        this._repaint();
                    }
                }
                return true;
            });

            if (promise && typeof promise.then === "function") {
                promise.then((result) => {
                    if (myToken !== this._token || !this.isEnabled()) return;
                    const finalArr = (result && result.length === this._points) ? result : buf;
                    const stats = this._computePercentiles(finalArr);
                    this._data = finalArr;
                    this._loaded = this._points;
                    this._complete = true;
                    this._failed = false;
                    this._lo = stats.lo;
                    this._hi = stats.hi;

                    if (this._cache.size >= this._maxCache) {
                        const oldest = this._cache.keys().next().value;
                        this._cache.delete(oldest);
                    }
                    this._cache.set(key, { raw: finalArr, complete: true, lo: stats.lo, hi: stats.hi });
                    this._invalidateBitmaps();
                    this._repaint();
                }).catch(() => {
                    if (myToken !== this._token) return;
                    this._failed = true;
                    this._complete = false;
                    this._invalidateBitmaps();
                    this._repaint();
                });
            }
        } catch (e) {
            this._failed = true;
            this._invalidateBitmaps();
        }
    },

    _estimatePartialRange(arr, loaded) {
        let peak = 0.25;
        for (let i = 0; i < loaded; i++) {
            const v = arr[i];
            if (v > peak) peak = v;
        }
        this._lo = peak * 0.08;
        this._hi = peak;
    },

    _computePercentiles(arr) {
        const vals = [];
        for (let i = 0; i < arr.length; i += 2) {
            const v = arr[i];
            if (v > 0.0005) vals.push(v);
        }
        if (vals.length < 8) return { lo: 0, hi: 1 };
        vals.sort((a, b) => a - b);
        const pLo = vals[Math.floor(vals.length * WAVEFORM_CONFIG.percentileLow)];
        const pHi = vals[Math.min(vals.length - 1, Math.floor(vals.length * WAVEFORM_CONFIG.percentileHigh))];
        const hi = Math.max(0.05, pHi);
        const lo = Math.min(hi * WAVEFORM_CONFIG.floorSubtract, pLo * WAVEFORM_CONFIG.floorSubtract);
        return { lo, hi };
    },

    // --- Resampling & Dynamic Shaping ---
    _sampleBins(numBins, smoothPasses, gamma) {
        const out = new Float32Array(numBins);
        if (!this._data || this._loaded <= 0 || numBins <= 0) return out;

        const pts = this._points;
        const loaded = this._loaded;
        const lo = this._lo;
        const span = Math.max(0.02, this._hi - lo);

        for (let i = 0; i < numBins; i++) {
            const a = Math.floor((i * pts) / numBins);
            let b = Math.floor(((i + 1) * pts) / numBins);
            if (b <= a) b = Math.min(pts, a + 1);
            if (a >= loaded) {
                out[i] = 0;
                continue;
            }
            const end = Math.min(b, loaded);
            let sum = 0;
            for (let j = a; j < end; j++) {
                sum += this._data[j];
            }
            const mean = sum / Math.max(1, end - a);
            const norm = Math.max(0, Math.min(1, (mean - lo) / span));
            out[i] = Math.pow(norm, gamma);
        }

        let src = out;
        let tmp = new Float32Array(numBins);
        for (let p = 0; p < smoothPasses; p++) {
            for (let i = 0; i < numBins; i++) {
                const l = src[i > 0 ? i - 1 : i];
                const c = src[i];
                const r = src[i < numBins - 1 ? i + 1 : i];
                tmp[i] = l * 0.25 + c * 0.5 + r * 0.25;
            }
            const swap = src;
            src = tmp;
            tmp = swap;
        }
        return src;
    },

    // --- Layout Computation ---
    computeLayout(coverX, coverY, coverW, coverH, caseSize, textTop) {
        this._rect = null;
        this._hitRect = null;
        if (!this.isEnabled()) return;

        const availTop = textTop + S(130);
        const availBot = coverY + coverH;
        const availH = availBot - availTop;
        if (availH < S(12) || coverW < S(80)) return;

        if (this.mode === "B") {
            const cfg = WAVEFORM_CONFIG.sparseTicks;
            const w = Math.min(caseSize, Math.max(S(80), coverW - S(cfg.sideMargin)));
            const h = Math.min(S(cfg.maxHeight), Math.max(S(cfg.minHeight), availH - S(10)));
            const x = Math.round(coverX + (coverW - w) / 2);
            const y = Math.round(availTop + Math.max(0, (availH - h) / 2));
            this._rect = { x, y, w, h };
            this._hitRect = { x: x - S(4), y: Math.max(availTop, y - S(6)), w: w + S(8), h: h + S(12) };
        } else if (this.mode === "C") {
            const cfg = WAVEFORM_CONFIG.bottomSeam;
            const h = Math.min(S(cfg.maxHeight), Math.max(S(cfg.minHeight), availH - S(4)));
            const x = coverX;
            const w = coverW;
            const y = availBot - h;
            this._rect = { x, y, w, h };
            this._hitRect = { x, y: Math.max(availTop, y - S(8)), w, h: h + S(8) };
        }
    },

    // --- Color Palettes ---
    _palette() {
        const isOlive = (this.accent === "olive");
        const cfgB = WAVEFORM_CONFIG.sparseTicks;
        const cfgC = WAVEFORM_CONFIG.bottomSeam;
        const bProg = isOlive ? cfgB.oliveColor : cfgB.slateColor;
        const cLineP = isOlive ? cfgC.oliveLineColor : cfgC.slateLineColor;
        return {
            // Mode B sparse ticks
            bBase: RGBA(cfgB.baseColor[0], cfgB.baseColor[1], cfgB.baseColor[2], cfgB.baseColor[3]),
            bProg: RGBA(bProg[0], bProg[1], bProg[2], bProg[3]),
            // Mode C bottom seam
            cBase: cfgC.baseRgb,
            cProg: isOlive ? cfgC.oliveRgb : cfgC.slateRgb,
            cLineProg: RGBA(cLineP[0], cLineP[1], cLineP[2], cLineP[3]),
            cLineBase: RGBA(cfgC.baseRgb[0], cfgC.baseRgb[1], cfgC.baseRgb[2], cfgC.baseLineAlpha)
        };
    },

    // --- Pre-rendered Bitmap Builders ---
    _ensureBitmaps() {
        if (!this._rect) return;
        const r = this._rect;
        const W = Math.max(1, Math.round(r.w));
        const H = Math.max(1, Math.round(r.h));
        const key = `${this.mode}|${this.accent}|${W}x${H}|${DPI.scale}|${this._activeKey}|${this._loaded}|${this._complete ? 1 : 0}`;
        if (this._bmpKey === key && this._baseBmp && this._progBmp) return;

        this._bmpKey = key;
        this._baseBmp = null;
        this._progBmp = null;

        if (this.mode === "B") {
            this._buildSparseTicks(W, H);
        } else if (this.mode === "C") {
            this._buildBottomSeam(W, H);
        }
    },

    // Mode B: Centered symmetric sparse rounded pills
    _buildSparseTicks(W, H) {
        const cfg = WAVEFORM_CONFIG.sparseTicks;
        const pal = this._palette();
        const pitch = Math.max(4, Math.round(S(cfg.pitch)));
        const barW = Math.max(1, Math.round(S(cfg.barWidth)));
        const n = Math.max(12, Math.floor(W / pitch));
        const bins = this._sampleBins(n, cfg.smoothPasses, cfg.gamma);
        const totalSpan = (n - 1) * pitch + barW;
        const offsetX = Math.max(0, Math.round((W - totalSpan) / 2));
        const midY = H / 2;
        const minH = Math.max(2, S(cfg.minBarHeight));
        const maxH = Math.max(minH + 2, H - S(2));
        const rad = Math.max(1, barW / 2);

        const makeLayer = (col) => {
            let bmp = null;
            try {
                bmp = gdi.CreateImage(W, H);
                const g = bmp.GetGraphics();
                g.SetSmoothingMode(4);
                for (let i = 0; i < n; i++) {
                    const bh = Math.round(minH + bins[i] * (maxH - minH));
                    const bx = offsetX + i * pitch;
                    const by = Math.round(midY - bh / 2);
                    g.FillRoundRect(bx, by, barW, bh, rad, rad, col);
                }
                bmp.ReleaseGraphics(g);
            } catch (e) {
                bmp = null;
            }
            return bmp;
        };

        this._baseBmp = makeLayer(pal.bBase);
        this._progBmp = makeLayer(pal.bProg);
    },

    // Mode C: Flush bottom seam ripple transitioning into the dark transport bar
    _buildBottomSeam(W, H) {
        const cfg = WAVEFORM_CONFIG.bottomSeam;
        const pal = this._palette();
        const step = Math.max(2, Math.round(S(cfg.sampleStep)));
        const numBins = Math.max(20, Math.ceil(W / step) + 1);
        const bins = this._sampleBins(numBins, cfg.smoothPasses, cfg.gamma);
        const topPad = Math.max(2, S(2));
        const maxWaveH = Math.max(3, H - topPad);
        const lineH = Math.max(1, S(cfg.bottomLineHeight));

        const makeLayer = (isProg) => {
            let bmp = null;
            try {
                bmp = gdi.CreateImage(W, H);
                const g = bmp.GetGraphics();
                const rgb = isProg ? pal.cProg : pal.cBase;
                const isOlive = (this.accent === "olive");
                const topAlpha = isProg ? (isOlive ? cfg.oliveTopAlpha : cfg.slateTopAlpha) : cfg.baseTopAlpha;
                const botAlpha = isProg ? (isOlive ? cfg.oliveBotAlpha : cfg.slateBotAlpha) : cfg.baseBotAlpha;
                const segStep = Math.max(2, Math.round(S(2)));

                for (let i = 0; i < numBins; i++) {
                    const x = Math.min(W - 1, i * step);
                    const cw = Math.min(step, W - x);
                    const colH = Math.max(2, Math.round(bins[i] * maxWaveH));
                    const yTop = H - colH;

                    // Bottom-heavy gradient: merges seamlessly into the dark bar below
                    for (let dy = 0; dy < colH; dy += segStep) {
                        const sh = Math.min(segStep, colH - dy);
                        const t = (dy + sh * 0.5) / Math.max(1, colH);
                        const a = Math.round(topAlpha + (botAlpha - topAlpha) * t * t);
                        if (a > 0) {
                            g.FillSolidRect(x, yTop + dy, cw, sh, RGBA(rgb[0], rgb[1], rgb[2], a));
                        }
                    }
                }

                // Crisp 2dp bottom progress seam line
                g.FillSolidRect(0, H - lineH, W, lineH, isProg ? pal.cLineProg : pal.cLineBase);
                bmp.ReleaseGraphics(g);
            } catch (e) {
                bmp = null;
            }
            return bmp;
        };

        this._baseBmp = makeLayer(false);
        this._progBmp = makeLayer(true);
    },

    // --- Progress Ratio ---
    _getProgress() {
        if (this._dragging) return this._dragRatio;
        if (!fb.IsPlaying) return 0;
        const len = fb.PlaybackLength;
        if (!(len > 0)) return 0;
        return Math.max(0, Math.min(1, fb.PlaybackTime / len));
    },

    // --- Paint ---
    paint(gr) {
        if (!this.isEnabled() || !this._rect) return;
        this._ensureBitmaps();
        if (!this._baseBmp || !this._progBmp) return;

        const r = this._rect;
        const W = Math.round(r.w);
        const H = Math.round(r.h);
        const progress = this._getProgress();

        gr.SetInterpolationMode(1);
        this._blitWavePair(gr, r.x, r.y, W, H, progress, 255);
        this._paintHoverIndicator(gr, r);
    },

    _blitWavePair(gr, x, y, W, H, progress, alpha) {
        const px = Math.max(0, Math.min(W, Math.round(progress * W)));
        if (px <= 0) {
            drawImg(gr, this._baseBmp, x, y, W, H, alpha);
        } else if (px >= W) {
            drawImg(gr, this._progBmp, x, y, W, H, alpha);
        } else {
            if (px >= 2) {
                gr.DrawImage(this._progBmp, x, y, px, H, 0, 0, px, H, 0, alpha);
            }
            const rem = W - px;
            if (rem >= 2) {
                gr.DrawImage(this._baseBmp, x + px, y, rem, H, px, 0, rem, H, 0, alpha);
            }
        }
    },

    _paintHoverIndicator(gr, r) {
        if (!this._hover && !this._dragging) return;
        const hx = Math.max(r.x, Math.min(r.x + r.w - 1, Math.round(this._hoverX)));
        const a = this._dragging ? 120 : 65;
        gr.FillSolidRect(hx, r.y + S(2), 1, Math.max(1, r.h - S(4)), RGBA(40, 44, 52, a));
    },

    // --- Timers ---
    syncPlayTimer() {
        const shouldRun = this.isEnabled()
            && typeof Shell !== "undefined"
            && Shell.activeTab === "cover"
            && fb.IsPlaying
            && !fb.IsPaused;

        if (shouldRun) {
            if (this._playTimer === null) {
                this._playTimer = setInterval(() => {
                    if (!this.isEnabled() || typeof Shell === "undefined" || Shell.activeTab !== "cover" || !fb.IsPlaying || fb.IsPaused) {
                        this._stopPlayTimer();
                        return;
                    }
                    this._repaint();
                }, WAVEFORM_CONFIG.refreshIntervalMs);
            }
        } else {
            this._stopPlayTimer();
        }
    },

    _stopPlayTimer() {
        if (this._playTimer !== null) {
            clearInterval(this._playTimer);
            this._playTimer = null;
        }
    },

    _repaint() {
        if (typeof Shell !== "undefined" && Shell.activeTab !== "cover") return;
        const r = this._hitRect || this._rect;
        if (!r) return;
        window.RepaintRect(r.x - S(6), r.y - S(6), r.w + S(12), r.h + S(12));
    },

    repaintNow() {
        this._repaint();
    },

    // --- Mouse Interaction (Seek) ---
    hitTest(x, y) {
        if (!this.isEnabled() || !this._hitRect) return false;
        const r = this._hitRect;
        return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    },

    _xToRatio(x) {
        const r = this._rect || this._hitRect;
        if (!r || r.w <= 0) return 0;
        return Math.max(0, Math.min(1, (x - r.x) / r.w));
    },

    onMouseMove(x, y, mask) {
        if (!this.isEnabled()) return false;
        if (this._dragging) {
            if (typeof mask === "number" && (mask & MK_LBUTTON) === 0) {
                this._dragging = false;
                this._repaint();
                return false;
            }
            this._hoverX = x;
            this._dragRatio = this._xToRatio(x);
            window.SetCursor(IDC_HAND);
            if (fb.IsPlaying && fb.PlaybackLength > 0 && typeof Shell !== "undefined") {
                Shell._setTip(`${formatTime(this._dragRatio * fb.PlaybackLength)} / ${formatTime(fb.PlaybackLength)}`);
            }
            this._repaint();
            return true;
        }

        const hit = this.hitTest(x, y);
        if (hit) {
            this._hover = true;
            this._hoverX = x;
            window.SetCursor(fb.IsPlaying && fb.PlaybackLength > 0 ? IDC_HAND : IDC_ARROW);
            if (fb.IsPlaying && fb.PlaybackLength > 0 && typeof Shell !== "undefined") {
                const ratio = this._xToRatio(x);
                Shell._setTip(`${formatTime(ratio * fb.PlaybackLength)} / ${formatTime(fb.PlaybackLength)}`);
            }
            this._repaint();
            return true;
        }

        if (this._hover) {
            this.onMouseLeave();
        }
        return false;
    },

    onMouseLDown(x, y) {
        if (!this.isEnabled() || !this.hitTest(x, y)) return false;
        if (fb.IsPlaying && fb.PlaybackLength > 0) {
            this._dragging = true;
            this._hover = true;
            this._hoverX = x;
            this._dragRatio = this._xToRatio(x);
            this._repaint();
        }
        return true;
    },

    onMouseLUp(x, y) {
        if (this._dragging) {
            this._dragging = false;
            const ratio = this._xToRatio(x);
            if (fb.IsPlaying && fb.PlaybackLength > 0) {
                fb.PlaybackTime = fb.PlaybackLength * ratio;
            }
            if (typeof Shell !== "undefined") Shell._setTip("");
            this._repaint();
            return true;
        }
        return this.hitTest(x, y);
    },

    onMouseLeave() {
        if (!this._hover && !this._dragging) return;
        this._hover = false;
        this._dragging = false;
        this._repaint();
    }
};
