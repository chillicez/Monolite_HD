"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Root JSplitter Container & Chrome Controller
// Architecture 1: JSplitter v4.4.8 x64 hosting native foo_quicksearch x64,
// Columns UI Playlist Switcher, and ESLyric x64 alongside 4K JS Views.
// ============================================================================

window.DefineScript("MonoLite HD", {
    author: "MonoLite HD x64 Port (Original Skin by Fanco86 & Sparanoid)",
    version: "2.0.0",
    features: { drag_n_drop: true, grab_focus: true }
});

function resolveMonoLiteRoot() {
    const custom = window.GetProperty("MonoLite.RootPath", "");
    const candidates = [];
    if (custom) candidates.push(custom.endsWith("\\") ? custom : custom + "\\");
    candidates.push(fb.ProfilePath + "mono_lite_HD\\");
    candidates.push(fb.ProfilePath + "skin\\mono_lite_HD\\");
    candidates.push(fb.FoobarPath + "mono_lite_HD\\");
    candidates.push(fb.FoobarPath + "skin\\mono_lite_HD\\");

    for (let i = 0; i < candidates.length; i++) {
        const p = candidates[i];
        try {
            if (utils.IsFile(p + "scripts\\common.js") && utils.IsFile(p + "images\\play.png")) {
                return p;
            }
        } catch (e) {}
    }
    return fb.ProfilePath + "mono_lite_HD\\";
}

const MOON_ROOT = resolveMonoLiteRoot();

include(MOON_ROOT + "scripts\\common.js");
include(MOON_ROOT + "scripts\\window.js");
include(MOON_ROOT + "scripts\\waveform.js");
include(MOON_ROOT + "scripts\\cover.js");
include(MOON_ROOT + "scripts\\tracklist.js");
const BioParsers = {};
try {
    const parserFiles = utils.Glob(MOON_ROOT + "scripts\\bio_parser\\*.js").sort();
    for (let i = 0; i < parserFiles.length; i++) {
        include(parserFiles[i]);
    }
} catch (e) {}
include(MOON_ROOT + "scripts\\biography.js");
include(MOON_ROOT + "scripts\\library.js");
include(MOON_ROOT + "scripts\\quicksearch.js");
include(MOON_ROOT + "scripts\\playlists.js");

// --- Shell State & Child Panel Controller ---
const Shell = {
    ww: 0,
    wh: 0,
    topH: 30,
    botH: 36,
    sideW: 230,

    activeTab: window.GetProperty("MonoLite.ActiveTab", "tracklist"), // tracklist | library | bio | lyrics | cover
    sidebarOpen: window.GetProperty("MonoLite.SidebarOpen", false),

    hoverId: null,
    downId: null,
    dragSeek: false,
    dragSeekRatio: 0,
    dragVol: false,

    topButtons: [],
    botButtons: [],
    seekRect: { x: 0, y: 0, w: 0, h: 0 },
    volRect: { x: 0, y: 0, w: 0, h: 0 },
    pboRect: { x: 0, y: 0, w: 0, h: 0 },
    viewport: { x: 0, y: 0, w: 0, h: 0 },
    sidebarRect: { x: 0, y: 0, w: 0, h: 0 },
    qsRect: { x: 0, y: 0, w: 0, h: 0 },
    qsIconRect: { x: 0, y: 0, w: 0, h: 0 },
    qsTextRect: { x: 0, y: 0, w: 0, h: 0 },
    qsClearRect: { x: 0, y: 0, w: 0, h: 0 },
    qsHoverIcon: false,
    qsHoverBox: false,
    qsHoverClear: false,
    fallbackPlHover: -1,
    fallbackPlScroll: 0,

    tooltip: null,

    // Child panel discovery (matches JSplitter child panels by Name or Text)
    childAliases: {
        quicksearch: ["quick search toolbar", "quick search", "quicksearch"],
        playlists: ["playlist switcher", "playlists", "playlist manager"],
        lyrics: ["eslyric", "lyric show 3", "lyrics"],
        library: ["library tree", "album list", "sql tree"],
        bio: ["biography", "biography view"]
    },
    _childPanelCache: {},
    _metadbTimer: null,
    _warmTimer: null,
    _plRebuildTimer: null,
    _libRefreshTimer: null,

    initTooltip() {
        try {
            if (this.tooltip) {
                this.tooltip.Deactivate();
                this.tooltip.Text = "";
            }
        } catch (e) {}
        try {
            this.tooltip = window.CreateTooltip(Fonts.uiName || "Microsoft YaHei UI", Math.max(10, S(12)));
            if (this.tooltip && typeof this.tooltip.SetMaxWidth === "function") {
                this.tooltip.SetMaxWidth(Math.max(400, S(600)));
            }
        } catch (e) {
            this.tooltip = null;
        }
    },

    init() {
        DPI.detect();
        Fonts.init();
        this.initTooltip();
        SkinImages.init(MOON_ROOT);
        WindowGuard.start();
        TracklistView.init();
        BiographyView.init(MOON_ROOT);
        LibraryView.init();
        PlaylistSwitcher.init();
        CoverWaveform.init();
        CoverView.updateTrack();
        CoverWaveform.syncPlayTimer();
        this.lockAllChildPanels();
        // Warm up the Cover tab's pre-scaled layers in the background so the first
        // switch to Cover is instant (no resize hitch / black gap).
        if (typeof window.SetTimeout === "function") {
            this._warmTimer = window.SetTimeout(() => {
                this._warmTimer = null;
                try { CoverView.updateTrack(); CoverView.prepare(); } catch (e) {}
            }, 1500);
        }
    },

    schedulePlaylistRebuild() {
        if (this._plRebuildTimer !== null) clearTimeout(this._plRebuildTimer);
        this._plRebuildTimer = setTimeout(() => {
            this._plRebuildTimer = null;
            if (this.activeTab === "tracklist") {
                TracklistView.rebuild(false);
                window.Repaint();
            } else {
                TracklistView.markDirty();
            }
        }, 150);
    },

    scheduleLibraryRefresh() {
        LibraryView.invalidate();
        if (this._libRefreshTimer !== null) clearTimeout(this._libRefreshTimer);
        this._libRefreshTimer = setTimeout(() => {
            this._libRefreshTimer = null;
            if (this.activeTab === "library" && !this.findChildPanel("library")) {
                LibraryView.ensureLoaded();
                window.Repaint();
            }
        }, 250);
    },

    onWindowGuardUpdated() {
        window.Repaint();
    },

    findChildPanel(role) {
        if (role in this._childPanelCache) return this._childPanelCache[role];
        if (typeof window.GetPanelCount !== "function") return null;
        const targets = this.childAliases[role] || [];
        const count = window.GetPanelCount();
        for (let i = 0; i < count; i++) {
            try {
                const p = window.GetPanelByIndex(i);
                if (!p) continue;
                const n = (p.Name || "").trim().toLowerCase();
                const t = (p.Text || "").trim().toLowerCase();
                for (let j = 0; j < targets.length; j++) {
                    if (n === targets[j] || t === targets[j] || n.indexOf(targets[j]) >= 0) {
                        this._childPanelCache[role] = p;
                        return p;
                    }
                }
            } catch (e) {}
        }
        this._childPanelCache[role] = null;
        return null;
    },

    lockAllChildPanels() {
        if (typeof window.GetPanelCount !== "function") return;
        const count = window.GetPanelCount();
        for (let i = 0; i < count; i++) {
            try {
                const p = window.GetPanelByIndex(i);
                if (p) {
                    p.ShowCaption = false;
                    p.Locked = true;
                }
            } catch (e) {}
        }
    },

    layout() {
        this.ww = window.Width;
        this.wh = window.Height;
        if (this.ww <= 0 || this.wh <= 0) return;

        this.topH = S(30);
        this.botH = S(36);
        this.sideW = Math.min(Math.max(S(176), Math.round(this.ww * 0.30) + S(26)), S(306));

        const contentY = this.topH;
        const contentH = Math.max(0, this.wh - this.topH - this.botH);
        const sideOffset = this.sidebarOpen ? this.sideW : 0;
        const contentX = sideOffset;
        const contentW = Math.max(0, this.ww - sideOffset);

        this.viewport = { x: contentX, y: contentY, w: contentW, h: contentH };
        this.sidebarRect = { x: 0, y: contentY, w: sideOffset, h: contentH };

        // Sidebar Quick Search row (theme-drawn, replaces the native foo_quicksearch toolbar)
        const qsX = S(5);
        const qsY = contentY + S(3);
        const qsW = Math.max(0, this.sideW - S(11));
        const qsH = S(24);
        const qsIconW = qsH;
        const qsClearW = S(18);
        this.qsRect = { x: qsX, y: qsY, w: qsW, h: qsH };
        this.qsIconRect = { x: qsX, y: qsY, w: qsIconW, h: qsH };
        this.qsClearRect = { x: qsX + qsW - qsClearW - S(2), y: qsY, w: qsClearW, h: qsH };
        this.qsTextRect = { x: qsX + qsIconW + S(1), y: qsY, w: Math.max(0, qsW - qsIconW - qsClearW - S(4)), h: qsH };
        const plTop = contentY + S(31);
        PlaylistSwitcher.setBounds(0, plTop, Math.max(0, this.sideW - S1(1)), Math.max(0, contentH - S(31)));

        // Responsive Top Bar layout (fits smoothly even below 1/4 of a 4K screen!)
        const rightToolsW = S(84);
        const leftStart = S(30);
        const availTabsW = Math.max(S(100), this.ww - leftStart - rightToolsW);
        const tabGap = this.ww < S(470) ? S(2) : S(6);
        const tabW = Math.min(S(64), Math.max(S(20), Math.floor((availTabsW - tabGap * 4) / 5)));
        const tabH = Math.min(S(24), Math.max(S(16), Math.round(tabW * (24 / 64))));
        // Browser-tab geometry: top corners rounded, bottom edge flush on the 2px top-bar separator
        const tabY = this.topH - S1(1) - tabH;

        this.topButtons = [
            {
                id: "sidebar",
                x: S(4), y: this.topH - S1(1) - S(24), w: S(24), h: S(24),
                tip: "Toggle Playlist & Quick Search Sidebar",
                getImg: () => SkinImages.getResized(this.sidebarOpen ? "list_toggle_on.png" : "list_toggle.png", S(24), S(24)),
                onClick: () => this.toggleSidebar()
            },
            {
                id: "tab_tracklist",
                x: leftStart, y: tabY, w: tabW, h: tabH,
                tip: "Tracklist",
                getImg: (hov) => SkinImages.getResized(this.activeTab === "tracklist" ? "tracklist_on.png" : (hov ? "tracklist_h.png" : "tracklist.png"), tabW, tabH),
                onClick: () => this.switchTab("tracklist")
            },
            {
                id: "tab_library",
                x: leftStart + (tabW + tabGap) * 1, y: tabY, w: tabW, h: tabH,
                tip: "Media Library",
                getImg: (hov) => SkinImages.getResized(this.activeTab === "library" ? "library_on.png" : (hov ? "library_h.png" : "library.png"), tabW, tabH),
                onClick: () => this.switchTab("library")
            },
            {
                id: "tab_bio",
                x: leftStart + (tabW + tabGap) * 2, y: tabY, w: tabW, h: tabH,
                tip: "Artist Biography",
                getImg: (hov) => SkinImages.getResized(this.activeTab === "bio" ? "bio_on.png" : (hov ? "bio_h.png" : "bio.png"), tabW, tabH),
                onClick: () => this.switchTab("bio")
            },
            {
                id: "tab_lyrics",
                x: leftStart + (tabW + tabGap) * 3, y: tabY, w: tabW, h: tabH,
                tip: "Lyrics (ESLyric)",
                getImg: (hov) => SkinImages.getResized(this.activeTab === "lyrics" ? "lyrics_on.png" : (hov ? "lyrics_h.png" : "lyrics.png"), tabW, tabH),
                onClick: () => this.switchTab("lyrics")
            },
            {
                id: "tab_cover",
                x: leftStart + (tabW + tabGap) * 4, y: tabY, w: tabW, h: tabH,
                tip: "Large CD Cover",
                getImg: (hov) => SkinImages.getResized(this.activeTab === "cover" ? "cover_on.png" : (hov ? "cover_h.png" : "cover.png"), tabW, tabH),
                onClick: () => this.switchTab("cover")
            },
            {
                id: "btn_menu",
                x: this.ww - S(52), y: S(6), w: S(20), h: S(18),
                tip: "MonoLite HD Settings & foobar2000 Menu",
                getImg: () => SkinImages.getResized("menu.png", S(20), S(18)),
                onClick: (bx, by) => this.showSettingsMenu(bx, by + S(18))
            },
            {
                id: "btn_collapse",
                x: this.ww - S(26), y: S(6), w: S(20), h: S(18),
                tip: () => TracklistView.isAllCollapsed() ? "Expand All Album Groups" : "Collapse All Album Groups",
                getImg: () => SkinImages.getResized(TracklistView.isAllCollapsed() ? "expand.png" : "collapse.png", S(20), S(18)),
                onClick: () => {
                    if (this.activeTab !== "tracklist") this.switchTab("tracklist");
                    TracklistView.collapseAll(!TracklistView.isAllCollapsed());
                    window.Repaint();
                }
            }
        ];

        // Responsive Bottom Bar Buttons & Sliders
        const byTop = this.wh - this.botH;
        const compactBot = this.ww < S(360);
        const playLeft = compactBot ? S(8) : S(12);
        // Transport buttons: prev / next keep the 26x23 dp box; the centre play/pause
        // button is 38x34 dp. Horizontal positions are derived from the visible glyph
        // bounds inside the 104x92 icon canvas (prev/next glyph spans x 26.5..77.5,
        // play/pause spans x 34..77) instead of the padded bitmap boxes, and the optical
        // gaps between the three glyphs are tightened by 1/4 versus the previous 4 dp
        // box-gap layout (prev->play 23.05 -> 17.29 dp, play->next 20.49 -> 15.37 dp).
        // The freed width is absorbed by the seekbar (div1X moves left ~10.9 dp, so the
        // progress bar grows accordingly); all three buttons stay vertically centred.
        const trH = S(23);
        const trW = S(26);
        const trWBig = S(38);
        const trHBig = Math.round(trWBig * 92 / 104);
        const trY = byTop + Math.round((this.botH - trH) / 2);
        const trYBig = byTop + Math.round((this.botH - trHBig) / 2);
        const prevX = playLeft;
        const playX = prevX + S(24.25);
        const nextX = playX + S(36.875);

        this.botButtons = [
            {
                id: "btn_prev",
                x: prevX, y: trY, w: trW, h: trH,
                tip: "Previous (restarts current track after 5 s)",
                getImg: (hov) => SkinImages.getResized(hov ? "prev_h.png" : "prev.png", trW, trH),
                onClick: () => {
                    // Past 5 s of the current track (playing or paused): restart this track.
                    // Within the first 5 s (or when stopped): go to the previous track.
                    if (fb.IsPlaying && fb.PlaybackTime > 5) fb.PlaybackTime = 0;
                    else fb.Prev();
                }
            },
            {
                id: "btn_play",
                x: playX, y: trYBig, w: trWBig, h: trHBig,
                tip: "Play or Pause",
                getImg: (hov) => {
                    const showPlay = !fb.IsPlaying || fb.IsPaused;
                    const name = showPlay ? (hov ? "play_h.png" : "play.png") : (hov ? "pause_h.png" : "pause.png");
                    return SkinImages.getResized(name, trWBig, trHBig);
                },
                onClick: () => fb.PlayOrPause()
            },
            {
                id: "btn_next",
                x: nextX, y: trY, w: trW, h: trH,
                tip: "Next",
                getImg: (hov) => SkinImages.getResized(hov ? "next_h.png" : "next.png", trW, trH),
                onClick: () => fb.Next()
            },
            {
                id: "btn_pref",
                x: this.ww - S(62), y: this.wh - S(25), w: S(14), h: S(14),
                tip: "Preferences",
                getImg: () => SkinImages.getResized("pref.png", S(14), S(14)),
                onClick: () => fb.RunMainMenuCommand("File/Preferences")
            }
        ];

        this.div1X = nextX + trW + S(8);
        const volW = compactBot ? Math.max(S(38), Math.round(this.ww * 0.16)) : S(76);
        this.volRect = {
            x: this.div1X + S(10),
            y: byTop + S(8),
            w: volW,
            h: S(20)
        };
        this.div2X = this.volRect.x + this.volRect.w + S(10);
        this.div3X = this.ww - S(72);

        const seekX = this.div2X + S(10);
        const seekRight = this.div3X - S(10);
        this.seekRect = {
            x: seekX,
            y: byTop + S(8),
            w: Math.max(S(24), seekRight - seekX),
            h: S(20)
        };

        this.pboRect = {
            x: this.ww - S(38),
            y: this.wh - S(28),
            w: S(30),
            h: S(20)
        };

        // Update built-in JS Views' bounds
        TracklistView.setBounds(contentX, contentY, contentW, contentH);
        CoverView.setBounds(contentX, contentY, contentW, contentH);
        BiographyView.setBounds(contentX, contentY, contentW, contentH);
        LibraryView.setBounds(contentX, contentY, contentW, contentH);

        // Position Native C++ Child Panels inside JSplitter
        this.syncChildPanels();
    },

    syncChildPanels() {
        this._childPanelCache = {};
        this.lockAllChildPanels();
        const contentY = this.viewport.y;
        const contentH = this.viewport.h;
        const contentX = this.viewport.x;
        const contentW = this.viewport.w;

        // 1. Left Popup Sidebar: Theme-drawn Quick Search row + Playlist Switcher
        const pQS = this.findChildPanel("quicksearch");
        const pPL = this.findChildPanel("playlists");
        const qsH = S(26); // Quick Search row reserve (matches TracklistView.rowH = S(26))

        // The sidebar search row and playlist switcher are fully theme-drawn.
        // Keep native Quick Search Toolbar and CUI Playlist Switcher hidden even when mounted.
        if (pQS) pQS.Show(false);
        if (pPL) pPL.Show(false);

        // 2. Lyrics Child Panel (ESLyric x64)
        const pLyrics = this.findChildPanel("lyrics");
        if (pLyrics) {
            if (this.activeTab === "lyrics" && contentW > 0 && contentH > 0) {
                pLyrics.Move(contentX, contentY, contentW, contentH, false);
                pLyrics.Show(true);
            } else {
                pLyrics.Show(false);
            }
        }

        // 3. Optional External Library / Biography Child Panels (if user mounted CUI Album List etc.)
        const pLib = this.findChildPanel("library");
        if (pLib) {
            if (this.activeTab === "library" && contentW > 0 && contentH > 0) {
                pLib.Move(contentX, contentY, contentW, contentH, false);
                pLib.Show(true);
            } else {
                pLib.Show(false);
            }
        }

        const pBio = this.findChildPanel("bio");
        if (pBio) {
            if (this.activeTab === "bio" && contentW > 0 && contentH > 0) {
                pBio.Move(contentX, contentY, contentW, contentH, false);
                pBio.Show(true);
            } else {
                pBio.Show(false);
            }
        }
    },

    toggleSidebar() {
        this.sidebarOpen = !this.sidebarOpen;
        window.SetProperty("MonoLite.SidebarOpen", this.sidebarOpen);
        if (!this.sidebarOpen) QuickSearch.blur();
        this.qsHoverIcon = false;
        this.qsHoverBox = false;
        this.qsHoverClear = false;
        this.layout();
        window.Repaint();
    },

    repaintQuickSearch() {
        if (!this.sidebarOpen) return;
        window.RepaintRect(this.sidebarRect.x, this.sidebarRect.y, this.sidebarRect.w, S(32));
    },

    paintQuickSearchRow(gr) {
        const r = this.qsRect;
        if (r.w <= 0 || r.h <= 0) return;
        const qs = QuickSearch.load();
        const editing = QuickSearch.editing;
        const displayText = editing ? QuickSearch.editText : (qs.lastQuery || "");
        const rad = S(4);
        const hov = this.qsHoverBox || this.qsHoverIcon || this.qsHoverClear;
        const noRes = !editing && qs.lastCount === 0 && !!qs.lastQuery;
        const borderCol = noRes ? RGB(198, 96, 84) : ((editing || hov) ? COL.accent : COL.sideBorder);

        gr.FillRoundRect(r.x, r.y, r.w, r.h, rad, rad, COL.white);
        gr.DrawRoundRect(r.x, r.y, r.w, r.h, rad, rad, S1(1), borderCol);

        // Magnifier icon (HD flat glyph, DPI-scaled) with hover highlight (only when plugin installed)
        const ir = this.qsIconRect;
        const qsHasPlugin = QuickSearch.isPluginInstalled();
        const showIconHov = qsHasPlugin && this.qsHoverIcon;
        if (showIconHov) {
            const pad = S(3);
            gr.FillRoundRect(ir.x + pad, ir.y + pad, ir.w - pad * 2, ir.h - pad * 2, S(5), S(5), RGBA(147, 170, 50, 38));
        }
        const isz = S(16);
        const icon = SkinImages.getResized(showIconHov ? "qs_search_h.png" : "qs_search.png", isz, isz);
        drawImg(gr, icon, ir.x + Math.round((ir.w - isz) / 2), ir.y + Math.round((ir.h - isz) / 2), isz, isz, 255);

        // Inline editable text / placeholder
        const tr = this.qsTextRect;
        if (tr.w > 0) {
            const f = Fonts.get(11, 0);
            gr.SetTextRenderingHint(5);
            if (editing) {
                const imeOn = QuickSearch.imeActive && !!QuickSearch.imeText;
                const insPos = imeOn ? QuickSearch.imeInsertPos() : QuickSearch.caretPos;
                const shownText = imeOn
                    ? displayText.slice(0, insPos) + QuickSearch.imeText + displayText.slice(insPos)
                    : displayText;
                const caretIndex = imeOn ? insPos + QuickSearch.imeCursor : QuickSearch.caretPos;
                const caretPx = caretIndex > 0
                    ? gr.CalcTextWidth(shownText.slice(0, caretIndex), f)
                    : 0;
                const scrollX = Math.max(0, caretPx - (tr.w - S(4)));
                const drawX = tr.x - scrollX;

                // Selection highlight (hidden while an IME composition preview replaces it)
                if (!imeOn && QuickSearch._hasSelection()) {
                    const [a, b] = QuickSearch._selBounds();
                    const x1 = Math.max(tr.x, drawX + (a > 0 ? gr.CalcTextWidth(shownText.slice(0, a), f) : 0));
                    const x2 = Math.min(tr.x + tr.w, drawX + gr.CalcTextWidth(shownText.slice(0, b), f));
                    if (x2 > x1) {
                        const padY = S(4);
                        gr.FillSolidRect(x1, tr.y + padY, x2 - x1, tr.h - padY * 2, RGBA(147, 170, 50, 75));
                    }
                }

                if (shownText) {
                    // Clip text cleanly inside tr by trimming visible prefix if scrolled
                    let visStart = 0;
                    if (scrollX > 0) {
                        while (visStart < shownText.length && gr.CalcTextWidth(shownText.slice(0, visStart), f) < scrollX) {
                            visStart++;
                        }
                    }
                    const visText = shownText.slice(visStart);
                    const visOffset = visStart > 0 ? gr.CalcTextWidth(shownText.slice(0, visStart), f) - scrollX : -scrollX;
                    gr.GdiDrawText(visText, f, COL.rowText, tr.x + Math.max(0, visOffset), tr.y, tr.w - Math.max(0, visOffset), tr.h, DT_LV);

                    // IME composition preview: dark text (already drawn above) + crisp underline
                    if (imeOn) {
                        const compStart = insPos;
                        const compEnd = insPos + QuickSearch.imeText.length;
                        const cStart = Math.max(compStart, visStart);
                        if (cStart < compEnd) {
                            const pxStart = drawX + (cStart > 0 ? gr.CalcTextWidth(shownText.slice(0, cStart), f) : 0);
                            const pxEnd = drawX + gr.CalcTextWidth(shownText.slice(0, compEnd), f);
                            const x1 = Math.max(tr.x, pxStart);
                            const x2 = Math.min(tr.x + tr.w, pxEnd);
                            if (x2 > x1) {
                                const ulY = tr.y + tr.h - S(4);
                                gr.FillSolidRect(x1, ulY, x2 - x1, Math.max(1, S1(1)), COL.rowText);
                            }
                        }
                    }
                } else {
                    gr.GdiDrawText("Search\u2026", f, COL.grpSub, tr.x, tr.y, tr.w, tr.h, DT_LV);
                }

                // Blinking caret (solid while composing)
                if (QuickSearch.caretVisible || imeOn) {
                    const cx = Math.max(tr.x, Math.min(tr.x + tr.w - S1(1), drawX + caretPx));
                    const padY = S(4);
                    gr.FillSolidRect(cx, tr.y + padY, S1(1), tr.h - padY * 2, COL.rowText);
                }

                // Anchor the IME candidate / composition window to the insertion point
                const imeX = Math.max(tr.x, Math.min(tr.x + tr.w, drawX + caretPx));
                QuickSearch.syncImePosition(imeX, r.y + r.h);
            } else if (displayText) {
                gr.GdiDrawText(displayText, f, noRes ? RGB(190, 70, 60) : COL.rowText, tr.x, tr.y, tr.w, tr.h, DT_LV);
            } else {
                gr.GdiDrawText("Search\u2026", f, COL.grpSub, tr.x, tr.y, tr.w, tr.h, DT_LV);
            }
        }

        // Clear ("×") button when query text is non-empty
        if (displayText && this.qsClearRect.w > 0) {
            const cr = this.qsClearRect;
            const fc = Fonts.get(11, 1);
            gr.GdiDrawText("\u00D7", fc, this.qsHoverClear ? COL.accent : COL.grpSub, cr.x, cr.y, cr.w, cr.h, DT_CV);
        }
    },

    switchTab(tab) {
        if (this.activeTab === tab) return;
        if (this.activeTab === "library") LibraryView.blurFilter();
        if (this.activeTab === "cover") CoverView.onMouseLeave();
        this.activeTab = tab;
        window.SetProperty("MonoLite.ActiveTab", tab);
        // Pre-scale Cover layers BEFORE native child panels (ESLyric etc.) are hidden,
        // so the first Cover paint is a 1:1 blit and never exposes the black host gap.
        if (tab === "cover") {
            CoverWaveform.request(CoverView.metadb);
            CoverView.prepare();
        }
        CoverWaveform.syncPlayTimer();
        this.syncChildPanels();
        if (tab === "tracklist" && TracklistView._dirty) TracklistView.rebuild(false);
        if (tab === "bio") BiographyView.ensureLoaded();
        if (tab === "library") LibraryView.ensureLoaded();
        window.Repaint();
    },

    paint(gr, rx, ry, rw, rh) {
        if (this.ww <= 0 || this.wh <= 0) return;
        const hasDirty = typeof ry === "number" && typeof rh === "number" && rh > 0;
        const dirtyTop = hasDirty ? ry : 0;
        const dirtyBot = hasDirty ? (ry + rh) : this.wh;

        gr.SetTextRenderingHint(5);

        // 1. Main Content Viewport (only when dirty rect intersects viewport)
        if (!hasDirty || (dirtyBot > this.topH && dirtyTop < this.wh - this.botH)) {
            this.paintActiveContentView(gr);
            if (this.sidebarOpen) {
                this.paintSidebar(gr);
            }
        }

        // 2. Top Toolbar Chrome (skip during smooth Tracklist scroll frames!)
        if (!hasDirty || dirtyTop < this.topH) {
            this.paintTopBar(gr);
        }

        // 3. Bottom Transport, Volume & Seekbar Chrome (skip during smooth Tracklist scroll frames!)
        if (!hasDirty || dirtyBot > this.wh - this.botH) {
            this.paintBottomBar(gr);
        }
    },

    paintActiveContentView(gr) {
        const vp = this.viewport;
        if (vp.w <= 0 || vp.h <= 0) return;

        if (this.activeTab === "tracklist") {
            TracklistView.paint(gr);
        } else if (this.activeTab === "cover") {
            CoverView.paint(gr);
        } else if (this.activeTab === "bio") {
            if (!this.findChildPanel("bio")) {
                BiographyView.paint(gr);
            }
        } else if (this.activeTab === "library") {
            if (!this.findChildPanel("library")) {
                LibraryView.paint(gr);
            }
        } else if (this.activeTab === "lyrics") {
            if (!this.findChildPanel("lyrics")) {
                this.paintLyricsSetupHint(gr, vp);
            }
        }
    },

    paintLyricsSetupHint(gr, vp) {
        gr.FillSolidRect(vp.x, vp.y, vp.w, vp.h, COL.bg);
        const fTitle = Fonts.get(16, 1);
        const fSub = Fonts.get(12, 0);
        const cy = vp.y + Math.round(vp.h * 0.42);
        gr.GdiDrawText("ESLyric (x64) 面板待挂载", fTitle, COL.grpTitle, vp.x + S(20), cy, vp.w - S(40), S(30), DT_CV);
        gr.GdiDrawText("请在 Columns UI -> Layout 中向本 JSplitter 容器添加子面板「ESLyric」，即可在此处自动嵌入原生歌词面板。", fSub, COL.grpSub, vp.x + S(20), cy + S(34), vp.w - S(40), S(28), DT_CV);
    },

    paintSidebar(gr) {
        const sb = this.sidebarRect;
        const lw = S1(1);
        gr.FillSolidRect(sb.x, sb.y, sb.w, sb.h, COL.sideBg);
        // 2px top highlight + 2px right vertical border matching original MonoLite PSS
        gr.FillSolidRect(sb.x, sb.y, sb.w, lw, COL.white);
        gr.FillSolidRect(sb.x + sb.w - lw, sb.y, lw, sb.h, COL.sideBorder);

        // Theme-drawn Quick Search row + Playlist Switcher
        this.paintQuickSearchRow(gr);
        PlaylistSwitcher.paint(gr);
    },

    paintTopBar(gr) {
        // MonoLite Top Bar subtle silver gradient + 2px bottom border (180,180,180)
        const h = this.topH;
        const lw = S1(1);
        const splitY = Math.round(h * 0.66);
        gr.FillSolidRect(0, 0, this.ww, splitY, COL.topBgTop);
        fillGradV(gr, 0, splitY, this.ww, h - splitY, COL.topBgTop, COL.topBgBot);
        gr.FillSolidRect(0, h - lw, this.ww, lw, COL.topBorder);

        gr.SetInterpolationMode(1); // 1:1 pre-scaled bitmap blit
        for (let i = 0; i < this.topButtons.length; i++) {
            const b = this.topButtons[i];
            const img = b.getImg(this.hoverId === b.id);
            drawImg(gr, img, b.x, b.y, b.w, b.h, 255);
        }
    },

    paintBottomBar(gr) {
        const y0 = this.wh - this.botH;
        const h = this.botH;

        // MonoLite Bottom Bar charcoal background + 20px top sheen gradient
        gr.FillSolidRect(0, y0, this.ww, h, COL.botBg);
        fillGradV(gr, 0, y0, this.ww, Math.round(h * 0.56), COL.botGradTop, COL.botBg);

        gr.SetInterpolationMode(1); // 1:1 pre-scaled bitmap blit
        // Transport & Pref Buttons
        for (let i = 0; i < this.botButtons.length; i++) {
            const b = this.botButtons[i];
            const img = b.getImg(this.hoverId === b.id);
            drawImg(gr, img, b.x, b.y, b.w, b.h, 255);
        }

        // 3 Vertical Dividers (splitter.png 4x HD)
        const sw = S1(1), sh = S(24), sy = this.wh - S(30);
        const splitImg = SkinImages.getResized("splitter.png", sw, sh);
        drawImg(gr, splitImg, this.div1X, sy, sw, sh, 255);
        drawImg(gr, splitImg, this.div2X, sy, sw, sh, 255);
        drawImg(gr, splitImg, this.div3X, sy, sw, sh, 255);

        const bgImg = SkinImages.get("sb_bg.png") || SkinImages.get("sb_bg.bmp");
        const trackH = S1(4);
        const fillH = S1(2);
        const knobSz = S(10);
        const knobImg = SkinImages.getResized("sb_knob.png", knobSz, knobSz);

        // Volume Slider
        const vr = this.volRect;
        if (vr.w > S(20)) {
            const vRatio = vol2pos(fb.Volume);
            const vx = Math.round(vr.x + vRatio * (vr.w - knobSz));
            const vyTrack = Math.round(vr.y + (vr.h - trackH) / 2);
            const vyKnob = Math.round(vr.y + (vr.h - knobSz) / 2);

            drawImg(gr, bgImg, vr.x, vyTrack, vr.w, trackH, 255);
            if (vx - vr.x > 0) {
                gr.FillSolidRect(vr.x, vyTrack + Math.floor((trackH - fillH) / 2), vx - vr.x + Math.round(knobSz / 2), fillH, COL.botFillBar);
            }
            drawImg(gr, knobImg, vx, vyKnob, knobSz, knobSz, 255);
        }

        // Seekbar Slider
        const sr = this.seekRect;
        if (sr.w > S(30)) {
            const len = fb.PlaybackLength;
            let sRatio = 0;
            if (len > 0) {
                sRatio = this.dragSeek ? this.dragSeekRatio : Math.max(0, Math.min(1, fb.PlaybackTime / len));
            }
            const sx = Math.round(sr.x + sRatio * (sr.w - knobSz));
            const syTrack = Math.round(sr.y + (sr.h - trackH) / 2);
            const syKnob = Math.round(sr.y + (sr.h - knobSz) / 2);

            drawImg(gr, bgImg, sr.x, syTrack, sr.w, trackH, 255);
            if (len > 0 && sx - sr.x >= 0) {
                gr.FillSolidRect(sr.x, syTrack + Math.floor((trackH - fillH) / 2), sx - sr.x + Math.round(knobSz / 2), fillH, COL.botFillBar);
                drawImg(gr, knobImg, sx, syKnob, knobSz, knobSz, 255);
            } else {
                drawImg(gr, knobImg, sr.x, syKnob, knobSz, knobSz, 160);
            }
        }

        // Playback Order Selector (pbo_0..6.png + pbo_dropdown.png)
        const pr = this.pboRect;
        const pbo = plman.PlaybackOrder;
        const pboIcon = SkinImages.get(`pbo_${pbo}.png`) || SkinImages.get("pbo_0.png");
        const pboDrop = SkinImages.get("pbo_dropdown.png");
        drawImg(gr, pboIcon, pr.x + S(1), pr.y + S(3), S(19), S(14), 255);
        drawImg(gr, pboDrop, pr.x + pr.w - S(6), pr.y + S(8), S(5), S(5), 255);
    },

    // --- Hit Testing & Input Dispatch ---
    _inRect(x, y, r) {
        return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    },

    _findButton(x, y) {
        for (let i = 0; i < this.topButtons.length; i++) {
            if (this._inRect(x, y, this.topButtons[i])) return this.topButtons[i];
        }
        for (let i = 0; i < this.botButtons.length; i++) {
            if (this._inRect(x, y, this.botButtons[i])) return this.botButtons[i];
        }
        return null;
    },

    _setTip(text) {
        if (!this.tooltip) return;
        if (text) {
            if (this.tooltip.Text !== text) {
                this.tooltip.Text = text;
                this.tooltip.Activate();
            }
        } else if (this.tooltip.Text) {
            this.tooltip.Deactivate();
            this.tooltip.Text = "";
        }
    },

    onMouseMove(x, y, mask) {
        // Recover cleanly if left mouse button was released outside this panel
        if (typeof mask === "number" && (mask & MK_LBUTTON) === 0) {
            if (BiographyView.dragScroll) BiographyView.dragScroll = false;
            if (TracklistView.dragScroll) TracklistView.dragScroll = false;
            if (PlaylistSwitcher._scrollDrag || PlaylistSwitcher._pressIdx >= 0) {
                PlaylistSwitcher._scrollDrag = false;
                PlaylistSwitcher._pressIdx = -1;
                PlaylistSwitcher._dragging = false;
                PlaylistSwitcher._dragInsertIdx = -1;
                PlaylistSwitcher.repaint();
            }
            if (this.dragSeek) {
                this.dragSeek = false;
                this._setTip("");
                window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
            }
            if (this.dragVol) {
                this.dragVol = false;
                this._setTip("");
            }
            if (CoverWaveform._dragging) {
                CoverWaveform._dragging = false;
                this._setTip("");
                CoverWaveform.repaintNow();
            }
            if (this.downId) this.downId = null;
        }
        if (CoverWaveform._dragging) {
            CoverView.onMouseMove(x, y, mask);
            return;
        }
        if (BiographyView.dragScroll) {
            BiographyView.onMouseMove(x, y, mask);
            return;
        }
        if (PlaylistSwitcher._scrollDrag || PlaylistSwitcher._pressIdx >= 0) {
            PlaylistSwitcher.onMouseMove(x, y);
            return;
        }
        // Active slider dragging
        if (this.dragSeek) {
            this.dragSeekRatio = Math.max(0, Math.min(1, (x - this.seekRect.x) / Math.max(1, this.seekRect.w)));
            if (fb.PlaybackLength > 0) {
                this._setTip(`${formatTime(this.dragSeekRatio * fb.PlaybackLength)} / ${formatTime(fb.PlaybackLength)}`);
            }
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
            return;
        }
        if (this.dragVol) {
            const ratio = Math.max(0, Math.min(1, (x - this.volRect.x) / Math.max(1, this.volRect.w)));
            fb.Volume = pos2vol(ratio);
            this._setTip(`Volume: ${fb.Volume.toFixed(1)} dB`);
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
            return;
        }

        // Sidebar Quick Search row hover (icon highlight + I-beam over text box)
        if (this.sidebarOpen && this._inRect(x, y, this.qsRect)) {
            const qs = QuickSearch.load();
            const hasPlugin = QuickSearch.isPluginInstalled();
            const hasText = !!(QuickSearch.editing ? QuickSearch.editText : qs.lastQuery);
            const overIconRaw = this._inRect(x, y, this.qsIconRect);
            const overIcon = hasPlugin && overIconRaw;
            const overClear = hasText && this._inRect(x, y, this.qsClearRect);
            if (overIconRaw && !hasPlugin) {
                window.SetCursor(IDC_ARROW);
            } else {
                window.SetCursor((overIcon || overClear) ? IDC_HAND : 32513); // 32513 = IDC_IBEAM
            }
            if (!this.qsHoverBox || this.qsHoverIcon !== overIcon || this.qsHoverClear !== overClear) {
                if (this.hoverId) {
                    this.hoverId = null;
                    window.RepaintRect(0, 0, this.ww, this.topH);
                    window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
                }
                this.qsHoverBox = true;
                this.qsHoverIcon = overIcon;
                this.qsHoverClear = overClear;
                this._setTip(overIconRaw
                    ? (hasPlugin ? "Quick Search Options" : "")
                    : (overClear
                        ? "Clear Search"
                        : (qs.lastQuery && !QuickSearch.editing
                            ? (qs.lastCount === 0 ? "No results for \"" + qs.lastQuery + "\"" : "Quick Search — click to type, Enter to search")
                            : "Quick Search — click to type, Enter to search")));
                this.repaintQuickSearch();
            }
            return;
        }
        if (this.qsHoverBox || this.qsHoverIcon || this.qsHoverClear) {
            this.qsHoverBox = false;
            this.qsHoverIcon = false;
            this.qsHoverClear = false;
            this._setTip("");
            this.repaintQuickSearch();
        }

        // Top / Bottom Chrome Buttons
        const btn = this._findButton(x, y);
        const newHover = btn ? btn.id : (this._inRect(x, y, this.pboRect) ? "pbo" : null);

        if (newHover !== this.hoverId) {
            this.hoverId = newHover;
            window.SetCursor(newHover ? IDC_HAND : IDC_ARROW);
            this._setTip(btn ? (typeof btn.tip === "function" ? btn.tip() : btn.tip) : (newHover === "pbo" ? "Playback Order" : ""));
            window.RepaintRect(0, 0, this.ww, this.topH);
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
        }

        if (newHover) return;

        // Sliders hover tooltip
        if (this._inRect(x, y, this.seekRect)) {
            window.SetCursor(IDC_HAND);
            if (fb.PlaybackLength > 0) {
                const r = Math.max(0, Math.min(1, (x - this.seekRect.x) / Math.max(1, this.seekRect.w)));
                this._setTip(`${formatTime(r * fb.PlaybackLength)} (${formatTime(fb.PlaybackTime)} / ${formatTime(fb.PlaybackLength)})`);
            }
            return;
        }
        if (this._inRect(x, y, this.volRect)) {
            window.SetCursor(IDC_HAND);
            this._setTip(`Volume: ${fb.Volume.toFixed(1)} dB`);
            return;
        }

        if (PlaylistSwitcher._scrollDrag || PlaylistSwitcher._dragging) {
            PlaylistSwitcher.onMouseMove(x, y);
            return;
        }
        window.SetCursor(IDC_ARROW);

        // Theme-drawn Sidebar Playlist Switcher hover
        if (this.sidebarOpen && this._inRect(x, y, PlaylistSwitcher)) {
            PlaylistSwitcher.onMouseMove(x, y);
            return;
        }
        PlaylistSwitcher.onMouseLeave();

        // Delegate to active JS content view
        if (this._inRect(x, y, this.viewport)) {
            if (this.activeTab === "tracklist") {
                TracklistView.onMouseMove(x, y, mask);
                return;
            }
            if (this.activeTab === "cover") {
                if (!CoverView.onMouseMove(x, y, mask)) this._setTip("");
                return;
            }
            this._setTip("");
            if (this.activeTab === "bio" && !this.findChildPanel("bio")) BiographyView.onMouseMove(x, y, mask);
            else if (this.activeTab === "library" && !this.findChildPanel("library")) LibraryView.onMouseMove(x, y, mask);
            return;
        }

        if (this.activeTab === "cover") CoverView.onMouseLeave();
        this._setTip("");
    },

    onMouseLDown(x, y, mask) {
        const btn = this._findButton(x, y);
        if (btn) {
            this.downId = btn.id;
            return;
        }
        // Sidebar Quick Search row: icon opens the options menu (if plugin installed), clear resets, box starts inline typing
        if (this.sidebarOpen && this._inRect(x, y, this.qsRect)) {
            const qs = QuickSearch.load();
            const hasText = !!(QuickSearch.editing ? QuickSearch.editText : qs.lastQuery);
            if (this._inRect(x, y, this.qsIconRect)) {
                if (!QuickSearch.isPluginInstalled()) return;
                this.qsHoverBox = true;
                this.qsHoverIcon = true;
                this.repaintQuickSearch();
                QuickSearch.showMenu(x, y);
                this.qsHoverBox = false;
                this.qsHoverIcon = false;
                this.repaintQuickSearch();
            } else if (hasText && this._inRect(x, y, this.qsClearRect)) {
                QuickSearch.clearQuery();
            } else {
                QuickSearch.focus(!QuickSearch.editing);
            }
            return;
        }
        if (QuickSearch.editing) {
            QuickSearch.blur();
        }
        if (LibraryView.filterEditing && !this._inRect(x, y, this.viewport)) {
            LibraryView.blurFilter();
        }
        // If the native title bar could not be restored, allow dragging the window by the empty top bar
        if (y >= 0 && y < this.topH && WindowGuard.beginMove()) {
            return;
        }
        if (this._inRect(x, y, this.pboRect)) {
            this.showPlaybackOrderMenu(this.pboRect.x, this.wh - this.botH);
            return;
        }
        if (this._inRect(x, y, this.seekRect)) {
            this.dragSeek = true;
            this.dragSeekRatio = Math.max(0, Math.min(1, (x - this.seekRect.x) / Math.max(1, this.seekRect.w)));
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
            return;
        }
        if (this._inRect(x, y, this.volRect)) {
            this.dragVol = true;
            const ratio = Math.max(0, Math.min(1, (x - this.volRect.x) / Math.max(1, this.volRect.w)));
            fb.Volume = pos2vol(ratio);
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
            return;
        }

        // Sidebar Playlist Switcher click
        if (this.sidebarOpen && this._inRect(x, y, PlaylistSwitcher)) {
            PlaylistSwitcher.onMouseLDown(x, y);
            return;
        }

        // Content Views
        if (this._inRect(x, y, this.viewport)) {
            if (this.activeTab === "tracklist") TracklistView.onMouseLDown(x, y, mask);
            else if (this.activeTab === "cover") CoverView.onMouseLDown(x, y, mask);
            else if (this.activeTab === "bio" && !this.findChildPanel("bio")) BiographyView.onMouseLDown(x, y, mask);
            else if (this.activeTab === "library" && !this.findChildPanel("library")) LibraryView.onMouseLDown(x, y, mask);
        }
    },

    onMouseLUp(x, y, mask) {
        if (PlaylistSwitcher._scrollDrag || PlaylistSwitcher._pressIdx >= 0) {
            PlaylistSwitcher.onMouseLUp(x, y);
            return;
        }
        if (BiographyView.dragScroll) {
            BiographyView.onMouseLUp(x, y, mask);
            return;
        }
        if (CoverWaveform._dragging) {
            CoverView.onMouseLUp(x, y, mask);
            return;
        }
        if (this.dragSeek) {
            this.dragSeek = false;
            if (fb.PlaybackLength > 0) {
                fb.PlaybackTime = fb.PlaybackLength * this.dragSeekRatio;
            }
            this._setTip("");
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
            return;
        }
        if (this.dragVol) {
            this.dragVol = false;
            this._setTip("");
            return;
        }
        if (this.downId) {
            const btn = this._findButton(x, y);
            const pressed = this.downId;
            this.downId = null;
            if (btn && btn.id === pressed && btn.onClick) {
                btn.onClick(btn.x, btn.y);
            }
            return;
        }

        if (this._inRect(x, y, this.viewport)) {
            if (this.activeTab === "tracklist") TracklistView.onMouseLUp(x, y, mask);
            else if (this.activeTab === "cover") CoverView.onMouseLUp(x, y, mask);
            else if (this.activeTab === "bio" && !this.findChildPanel("bio")) BiographyView.onMouseLUp(x, y, mask);
            else if (this.activeTab === "library" && !this.findChildPanel("library")) LibraryView.onMouseLUp(x, y, mask);
        }
    },

    onMouseLDblClk(x, y, mask) {
        if (this.sidebarOpen && this._inRect(x, y, this.qsTextRect)) {
            QuickSearch.focus(true);
            return;
        }
        if (this.sidebarOpen && this._inRect(x, y, PlaylistSwitcher)) {
            PlaylistSwitcher.onMouseLDblClk(x, y);
            return;
        }
        if (this._inRect(x, y, this.viewport)) {
            if (this.activeTab === "tracklist") TracklistView.onMouseLDblClk(x, y, mask);
            else if (this.activeTab === "library" && !this.findChildPanel("library")) LibraryView.onMouseLDblClk(x, y, mask);
        }
    },

    onMouseRUp(x, y, mask) {
        if (this.sidebarOpen && this._inRect(x, y, this.qsRect)) {
            if (!QuickSearch.isPluginInstalled()) return true;
            QuickSearch.showMenu(x, y);
            this.qsHoverBox = false;
            this.qsHoverIcon = false;
            this.repaintQuickSearch();
            return true;
        }
        if (this.sidebarOpen && this._inRect(x, y, PlaylistSwitcher)) {
            return PlaylistSwitcher.onMouseRUp(x, y);
        }
        if (y <= this.topH || y >= this.wh - this.botH) {
            this.showThemeSettingsMenu(x, y);
            return true;
        }
        if (this._inRect(x, y, this.viewport)) {
            if (this.activeTab === "tracklist") return TracklistView.onMouseRUp(x, y, mask);
            if (this.activeTab === "cover") {
                this.showCoverMenu(x, y);
                return true;
            }
            if (this.activeTab === "bio" && !this.findChildPanel("bio")) return BiographyView.onMouseRUp(x, y, mask);
            if (this.activeTab === "library" && !this.findChildPanel("library")) return LibraryView.onMouseRUp(x, y, mask);
        }
        return false;
    },

    onMouseWheel(step, x, y) {
        // Bottom bar wheel: adjust volume or seek
        if (y >= this.wh - this.botH) {
            if (this._inRect(x, y, this.seekRect) && fb.IsPlaying && fb.PlaybackLength > 0) {
                fb.PlaybackTime = Math.max(0, Math.min(fb.PlaybackLength, fb.PlaybackTime + step * 5));
            } else {
                if (step > 0) fb.VolumeUp();
                else fb.VolumeDown();
            }
            return;
        }
        if (this.sidebarOpen && this._inRect(x, y, PlaylistSwitcher)) {
            PlaylistSwitcher.onMouseWheel(step);
            return;
        }
        if (this.activeTab === "tracklist") TracklistView.onMouseWheel(step);
        else if (this.activeTab === "bio" && !this.findChildPanel("bio")) BiographyView.onMouseWheel(step);
        else if (this.activeTab === "library" && !this.findChildPanel("library")) LibraryView.onMouseWheel(step);
    },

    runFallbackQuickSearch() {
        QuickSearch.prompt();
    },

    showPlaybackOrderMenu(x, y) {
        const menu = window.CreatePopupMenu();
        const modes = [
            "Default",
            "Repeat (Playlist)",
            "Repeat (Track)",
            "Random",
            "Shuffle (tracks)",
            "Shuffle (albums)",
            "Shuffle (folders)"
        ];
        for (let i = 0; i < modes.length; i++) {
            menu.AppendMenuItem(MF_STRING, i + 1, modes[i]);
        }
        menu.CheckMenuRadioItem(1, modes.length, plman.PlaybackOrder + 1);
        const ret = menu.TrackPopupMenu(x, y);
        if (ret >= 1 && ret <= modes.length) {
            plman.PlaybackOrder = ret - 1;
            window.RepaintRect(0, this.wh - this.botH, this.ww, this.botH);
        }
    },

    showCoverMenu(x, y) {
        const menu = window.CreatePopupMenu();
        menu.AppendMenuItem(MF_STRING, 1, "Front Cover");
        menu.AppendMenuItem(MF_STRING, 2, "Back Cover");
        menu.AppendMenuItem(MF_STRING, 3, "Disc Art");
        menu.AppendMenuItem(MF_STRING, 4, "Artist Photo");
        const map = [AlbumArtId.front, AlbumArtId.back, AlbumArtId.disc, AlbumArtId.artist];
        menu.CheckMenuRadioItem(1, 4, map.indexOf(CoverView.artId) + 1);

        menu.AppendMenuSeparator();
        const subWave = window.CreatePopupMenu();
        const modes = [
            { id: 10, key: "B", label: "Sparse Ticks" },
            { id: 11, key: "C", label: "Bottom Seam Ripple" },
            { id: 12, key: "off", label: "Off" }
        ];
        const flagWave = CoverWaveform.supported ? MF_STRING : MF_GRAYED;
        for (let i = 0; i < modes.length; i++) {
            subWave.AppendMenuItem(flagWave, modes[i].id, modes[i].label);
        }
        const curModeIdx = modes.findIndex((m) => m.key === CoverWaveform.mode);
        if (curModeIdx >= 0) {
            subWave.CheckMenuRadioItem(10, 12, modes[curModeIdx].id);
        }

        subWave.AppendMenuSeparator();
        subWave.AppendMenuItem(flagWave, 20, "Accent: Slate");
        subWave.AppendMenuItem(flagWave, 21, "Accent: Olive");
        subWave.CheckMenuRadioItem(20, 21, CoverWaveform.accent === "olive" ? 21 : 20);

        subWave.AppendMenuSeparator();
        subWave.AppendMenuItem(flagWave, 30, "Clear Waveform Cache");
        subWave.AppendTo(menu, MF_STRING, "Waveform Progress");

        const ret = menu.TrackPopupMenu(x, y);
        if (ret >= 1 && ret <= 4) {
            CoverView.artId = map[ret - 1];
            CoverView.prepare();
            window.Repaint();
        } else if (ret >= 10 && ret <= 12) {
            CoverWaveform.setMode(modes[ret - 10].key);
            CoverView.prepare();
            window.Repaint();
        } else if (ret === 20 || ret === 21) {
            CoverWaveform.setAccent(ret === 21 ? "olive" : "slate");
            CoverView.prepare();
            window.Repaint();
        } else if (ret === 30) {
            CoverWaveform.clearCache();
            CoverView.prepare();
            window.Repaint();
        }
    },

    appendFoobarMainMenus(menu) {
        // Append the original foobar2000 menu bar roots (File / Edit / View / Playback / Library / Help)
        // as submenus so they remain reachable while the native menu bar is hidden by the borderless shell.
        const roots = [
            ["file", "File", 1000, 1000],
            ["edit", "Edit", 2000, 1000],
            ["view", "View", 3000, 1000],
            ["playback", "Playback", 4000, 1000],
            ["library", "Library", 5000, 1000],
            ["help", "Help", 6000, 1000]
        ];
        const out = [];
        for (let i = 0; i < roots.length; i++) {
            const r = roots[i];
            try {
                const sub = window.CreatePopupMenu();
                const mm = fb.CreateMainMenuManager();
                mm.Init(r[0]);
                mm.BuildMenu(sub, r[2], r[3]);
                sub.AppendTo(menu, MF_STRING, r[1]);
                out.push({ mm: mm, base: r[2], count: r[3] });
            } catch (e) {}
        }
        return out;
    },

    showSettingsMenu(x, y) {
        const menu = window.CreatePopupMenu();
        const subZoom = window.CreatePopupMenu();

        const zooms = [0, 100, 125, 150, 175, 200, 225, 250];
        for (let i = 0; i < zooms.length; i++) {
            const z = zooms[i];
            const label = z === 0 ? `Auto (System DPI: ${Math.round(DPI.systemDpi / 96 * 100)}%)` : `${z}%`;
            subZoom.AppendMenuItem(MF_STRING, 100 + i, label);
            if (DPI.zoomProp === z) subZoom.CheckMenuItem(100 + i, true);
        }
        subZoom.AppendTo(menu, MF_STRING, "4K UI Scaling");
        menu.AppendMenuSeparator();
        menu.AppendMenuItem(MF_STRING, 93, "Restore Native Title Bar && Resizing");
        menu.AppendMenuItem(MF_STRING, 94, "Toggle Columns UI Toolbars");
        menu.AppendMenuItem(MF_STRING, 95, "Window Diagnostics");
        menu.AppendMenuSeparator();
        menu.AppendMenuItem(MF_STRING, 91, "Re-sync JSplitter Child Panels");
        menu.AppendMenuItem(MF_STRING, 92, "Configure JSplitter Panel...");
        menu.AppendMenuSeparator();
        const fbMenus = this.appendFoobarMainMenus(menu);

        const ret = menu.TrackPopupMenu(x, y);
        if (ret >= 100 && ret < 100 + zooms.length) {
            DPI.setZoom(zooms[ret - 100]);
            Fonts.init();
            this.initTooltip();
            SkinImages.clearResized();
            TracklistView.onDpiChanged();
            BiographyView.onDpiChanged();
            WindowGuard.apply();
            this.layout();
            if (this.activeTab === "cover") CoverView.prepare();
            window.Repaint();
        } else if (ret === 91) {
            this.layout();
            window.Repaint();
        } else if (ret === 92) {
            window.ShowConfigure();
        } else if (ret === 93) {
            if (!WindowGuard.forceRestore()) {
                fb.ShowPopupMessage(WindowGuard.describe(), "MonoLite HD - Window");
            }
        } else if (ret === 94) {
            fb.RunMainMenuCommand("View/Show toolbars");
        } else if (ret === 95) {
            fb.ShowPopupMessage(WindowGuard.describe(), "MonoLite HD - Window Diagnostics");
        } else {
            for (let i = 0; i < fbMenus.length; i++) {
                const m = fbMenus[i];
                if (ret >= m.base && ret < m.base + m.count) {
                    m.mm.ExecuteByID(ret - m.base);
                    break;
                }
            }
        }
    },

    showThemeSettingsMenu(x, y) {
        this.showSettingsMenu(x, y);
    }
};

// --- Foobar2000 / JSplitter Global Callbacks ---
let g_lastMouseX = 0;
let g_lastMouseY = 0;

function on_size() {
    Shell.layout();
    WindowGuard.onSize();
}

function on_paint(gr, x, y, width, height) {
    Shell.paint(gr, x, y, width, height);
}

function on_mouse_move(x, y, mask) {
    g_lastMouseX = x;
    g_lastMouseY = y;
    Shell.onMouseMove(x, y, mask);
}

function on_mouse_leave() {
    Shell.downId = null;
    let needRepaint = false;
    if (Shell.hoverId) {
        Shell.hoverId = null;
        window.SetCursor(IDC_ARROW);
        Shell._setTip("");
        needRepaint = true;
    }
    if (Shell.fallbackPlHover !== -1) {
        Shell.fallbackPlHover = -1;
        needRepaint = true;
    }
    if (Shell.qsHoverBox || Shell.qsHoverIcon || Shell.qsHoverClear) {
        Shell.qsHoverBox = false;
        Shell.qsHoverIcon = false;
        Shell.qsHoverClear = false;
        needRepaint = true;
    }
    if (needRepaint) window.Repaint();
    PlaylistSwitcher.onMouseLeave();
    TracklistView.onMouseLeave();
    BiographyView.onMouseLeave();
    CoverView.onMouseLeave();
}

function on_mouse_lbtn_down(x, y, mask) {
    Shell.onMouseLDown(x, y, mask);
}

function on_mouse_lbtn_up(x, y, mask) {
    Shell.onMouseLUp(x, y, mask);
}

function on_mouse_lbtn_dblclk(x, y, mask) {
    Shell.onMouseLDblClk(x, y, mask);
}

function on_mouse_rbtn_up(x, y, mask) {
    return Shell.onMouseRUp(x, y, mask);
}

function on_mouse_wheel(step) {
    Shell.onMouseWheel(step, g_lastMouseX, g_lastMouseY);
}

function on_char(code) {
    if (QuickSearch.editing) {
        QuickSearch.onChar(code);
        return;
    }
    if (Shell.activeTab === "library" && LibraryView.filterEditing) {
        LibraryView.onChar(code);
    }
}

function on_ime_start() {
    if (QuickSearch.editing) {
        QuickSearch.onImeStart();
        return;
    }
    if (Shell.activeTab === "library" && LibraryView.filterEditing) {
        LibraryView.onImeStart();
    }
}

function on_ime_update(text, cursor) {
    if (QuickSearch.editing) {
        QuickSearch.onImeUpdate(text, cursor);
        return;
    }
    if (Shell.activeTab === "library" && LibraryView.filterEditing) {
        LibraryView.onImeUpdate(text, cursor);
    }
}

function on_ime_end() {
    if (QuickSearch.editing) {
        QuickSearch.onImeEnd();
        return;
    }
    if (Shell.activeTab === "library" && LibraryView.filterEditing) {
        LibraryView.onImeEnd();
    }
}

function on_focus(is_focused) {
    if (!is_focused) {
        QuickSearch.blur();
        LibraryView.blurFilter();
    }
}

function on_key_down(vkey) {
    if (QuickSearch.editing && QuickSearch.onKeyDown(vkey)) {
        return true;
    }
    if (Shell.activeTab === "library" && LibraryView.filterEditing && LibraryView.onKeyDown(vkey)) {
        return true;
    }
    if (Shell.activeTab === "tracklist") {
        return TracklistView.onKeyDown(vkey);
    } else if (Shell.activeTab === "bio" && !Shell.findChildPanel("bio")) {
        BiographyView.onKeyDown(vkey);
    } else if (Shell.activeTab === "library" && !Shell.findChildPanel("library")) {
        LibraryView.onKeyDown(vkey);
    }
}

function on_playback_new_track(metadb) {
    ArtCache.invalidateFolder(metadb);
    CoverView.invalidateArt();
    CoverView.updateTrack(metadb);
    CoverWaveform.syncPlayTimer();
    TracklistView.onPlaybackNewTrack(metadb);
    if (Shell.activeTab === "bio" && !Shell.findChildPanel("bio")) {
        BiographyView.onTrackChanged(metadb);
    } else {
        BiographyView.setPendingTrack(metadb);
    }
    window.Repaint();
}

function on_playback_stop(reason) {
    CoverView.updateTrack(null);
    CoverWaveform.syncPlayTimer();
    TracklistView.onPlaybackStop();
    window.Repaint();
}

function on_playback_pause(state) {
    if (state) TracklistView._stopMarquee();
    CoverWaveform.syncPlayTimer();
    window.RepaintRect(0, Shell.wh - Shell.botH, Shell.ww, Shell.botH);
    if (Shell.activeTab === "tracklist") window.RepaintRect(Shell.viewport.x, Shell.viewport.y, Shell.viewport.w, Shell.viewport.h);
    if (Shell.activeTab === "cover") CoverWaveform.repaintNow();
}

function on_playback_time(time) {
    if (!Shell.dragSeek && Shell.wh > 0) {
        window.RepaintRect(Shell.seekRect.x - S(8), Shell.wh - Shell.botH, Shell.seekRect.w + S(16), Shell.botH);
    }
    if (Shell.activeTab === "tracklist") {
        TracklistView.repaintPlayingTime();
    }
    if (Shell.activeTab === "cover") {
        CoverWaveform.repaintNow();
    }
    if (time >= 10 && BiographyView._hasPending && !Shell.findChildPanel("bio")) {
        BiographyView.preloadPending();
    }
}

function on_playback_seek(time) {
    window.RepaintRect(0, Shell.wh - Shell.botH, Shell.ww, Shell.botH);
    if (Shell.activeTab === "tracklist") {
        TracklistView.repaintPlayingTime();
    }
    if (Shell.activeTab === "cover") {
        CoverWaveform.repaintNow();
    }
}

function on_volume_change(val) {
    if (Shell.wh > 0) {
        window.RepaintRect(Shell.volRect.x - S(8), Shell.wh - Shell.botH, Shell.volRect.w + S(16), Shell.botH);
    }
}

function on_playback_order_changed(new_order_index) {
    if (Shell.wh > 0) {
        window.RepaintRect(Shell.pboRect.x - S(4), Shell.wh - Shell.botH, Shell.pboRect.w + S(8), Shell.botH);
    }
}

function on_item_focus_change(playlistIndex, from, to) {
    if (!fb.IsPlaying) {
        const focusItem = fb.GetFocusItem();
        CoverView.updateTrack(focusItem);
        if (Shell.activeTab === "bio" && !Shell.findChildPanel("bio")) {
            BiographyView.onTrackChanged(focusItem);
        } else {
            BiographyView.setPendingTrack(focusItem);
        }
    }
    if (Shell.activeTab === "tracklist" || Shell.activeTab === "cover" || Shell.activeTab === "bio") {
        window.Repaint();
    }
}

function on_playlist_switch() {
    PlaylistSwitcher.ensureVisible(plman.ActivePlaylist);
    TracklistView.rebuild(true);
    CoverView.updateTrack(null);
    window.Repaint();
}

function on_playlists_changed() {
    if (Shell.sidebarOpen) window.Repaint();
}

function on_playlist_items_added(playlistIndex) {
    if (playlistIndex === plman.ActivePlaylist) {
        Shell.schedulePlaylistRebuild();
    }
}

function on_playlist_items_removed(playlistIndex, new_count) {
    if (playlistIndex === plman.ActivePlaylist) {
        Shell.schedulePlaylistRebuild();
    }
}

function on_playlist_items_reordered(playlistIndex) {
    if (playlistIndex === plman.ActivePlaylist) {
        Shell.schedulePlaylistRebuild();
    }
}

function on_playlist_items_selection_change() {
    if (Shell.activeTab === "tracklist") {
        window.RepaintRect(Shell.viewport.x, Shell.viewport.y, Shell.viewport.w, Shell.viewport.h);
    }
}

function on_playlist_item_ensure_visible(playlistIndex, playlistItemIndex) {
    if (playlistIndex === plman.ActivePlaylist) {
        TracklistView.scrollToPlaylistIndex(playlistItemIndex);
    }
}

function on_metadb_changed(handle_list, fromhook) {
    if (!fromhook) {
        ArtCache.invalidateMetadbs(handle_list);
        CoverView.invalidateArt();
    }
    if (Shell._metadbTimer !== null) {
        clearTimeout(Shell._metadbTimer);
    }
    Shell._metadbTimer = setTimeout(() => {
        Shell._metadbTimer = null;
        CoverView.updateTrack(null);
        if (Shell.activeTab === "tracklist") {
            TracklistView.rebuild(false);
            window.Repaint();
        } else {
            TracklistView.markDirty();
            if (Shell.activeTab === "cover") window.Repaint();
        }
    }, 150);
}

function on_library_items_added(handle_list) {
    Shell.scheduleLibraryRefresh();
}

function on_library_items_removed(handle_list) {
    Shell.scheduleLibraryRefresh();
}

function on_library_items_changed(handle_list) {
    Shell.scheduleLibraryRefresh();
}

function on_get_album_art_done(metadb, art_id, image, image_path) {
    ArtCache.onLegacyCallback(metadb, art_id, image);
}

function on_drag_enter(action, x, y, mask) {
    action.Effect = 1; // Copy
}

function on_drag_over(action, x, y, mask) {
    action.Effect = 1;
    if (Shell.sidebarOpen && Shell._inRect(x, y, PlaylistSwitcher)) {
        PlaylistSwitcher.onDragOver(x, y);
    } else {
        PlaylistSwitcher.onDragLeave();
    }
}

function on_drag_leave() {
    PlaylistSwitcher.onDragLeave();
}

function on_drag_drop(action, x, y, mask) {
    let targetPl = -1;
    if (Shell.sidebarOpen && Shell._inRect(x, y, PlaylistSwitcher)) {
        targetPl = PlaylistSwitcher.onDragOver(x, y);
    }
    PlaylistSwitcher.onDragLeave();
    if (plman.PlaylistCount === 0) {
        plman.CreatePlaylist(0, "Default");
    }
    action.Playlist = (targetPl >= 0 && targetPl < plman.PlaylistCount)
        ? targetPl
        : (plman.ActivePlaylist >= 0 ? plman.ActivePlaylist : 0);
    action.Base = plman.PlaylistItemCount(action.Playlist);
    action.ToSelect = true;
    action.Effect = 1;
}

function on_script_unload() {
    try { QuickSearch.blur(); } catch (e) {}
    try { LibraryView.blurFilter(); } catch (e) {}
    try { window.DlgCode = 0; } catch (e) {}
    try { if (typeof window.SetShortcutFilter === "function") window.SetShortcutFilter(false); } catch (e) {}
    if (Shell._warmTimer !== null) {
        clearTimeout(Shell._warmTimer);
        Shell._warmTimer = null;
    }
    if (Shell._metadbTimer !== null) {
        clearTimeout(Shell._metadbTimer);
        Shell._metadbTimer = null;
    }
    if (Shell._plRebuildTimer !== null) {
        clearTimeout(Shell._plRebuildTimer);
        Shell._plRebuildTimer = null;
    }
    if (Shell._libRefreshTimer !== null) {
        clearTimeout(Shell._libRefreshTimer);
        Shell._libRefreshTimer = null;
    }
    WindowGuard.stop();
    CoverView.dispose();
    CoverWaveform.dispose();
    BiographyView.dispose();
    TracklistView._saveCollapsedState();
    TracklistView._stopScrollAnim();
    TracklistView._resetMarquee();
    Fonts.dispose();
    SkinImages.dispose();
    ArtCache.dispose();
}

// Initialize Shell immediately
Shell.init();
