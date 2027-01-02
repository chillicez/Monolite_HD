"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Grouped Album Tracklist View
// Features:
// 1. Album grouping aggregating multi-disc albums under one unified header
// 2. Disc sub-headers with horizontal divider lines & %discsubtitle% metadata
// 3. Per-track %artist% suffix whenever %album artist% != %artist%
// 4. Virtualized 60fps 4K rendering, multi-select, drag scrollbar & context menu
// ============================================================================

const TracklistView = {
    x: 0,
    y: 0,
    w: 0,
    h: 0,

    headerH: 88,
    discH: 26,
    rowH: 26,
    scrollW: 10,

    groups: [],
    vrows: [], // Flattened visible virtual rows: { type: 'group'|'disc'|'track', y, h, ... }
    totalH: 0,
    scrollY: 0,
    targetScrollY: 0,
    scrollTimer: null,

    collapsedMap: {}, // groupKey -> boolean
    COLLAPSED_MAP_PROP: "MonoLite.TracklistCollapsedMap",
    COLLAPSE_DEFAULT_PROP: "MonoLite.TracklistDefaultCollapsed",
    defaultCollapsed: false,
    AUTO_COLLAPSE_PROP: "MonoLite.AutoCollapseGroups",
    autoCollapse: !!window.GetProperty("MonoLite.AutoCollapseGroups", false),
    _lastPlayingGroupKey: "",
    hoverVRow: -1,
    hoverArtistRow: -1,
    hoverGenreRow: -1,
    dragScroll: false,
    dragScrollStartY: 0,
    dragScrollInitY: 0,
    scrollHover: false,
    anchorPlIndex: -1,
    _dirty: false,

    // Playing-row horizontal marquee state (ping-pong scroll when title + artist overflows)
    _marqueeKey: "",
    _marqueeBmp: null,
    _marqueeTextW: 0,
    _marqueeOverflow: 0,
    _marqueeOffset: 0,
    _marqueeDir: 1,
    _marqueePause: 25,
    _marqueeTimer: null,
    _marqueeRect: null,

    // Batch TitleFormat evaluator (single C++ pass using printable literal delimiter '||~||')
    tfBatch: fb.TitleFormat(
        "$if2(%album artist%,)'||~||'" +
        "$if2(%album%,)'||~||'" +
        "$if2(%discnumber%,)'||~||'" +
        "$if2(%totaldiscs%,)'||~||'" +
        "$if2(%discsubtitle%,$if2(%setsubtitle%,))'||~||'" +
        "$if2(%tracknumber%,)'||~||'" +
        "$if2(%title%,%filename%)'||~||'" +
        "$if2(%artist%,)'||~||'" +
        "$directory_path(%path%)'||~||'" +
        "$if2(%length%,)'||~||'" +
        "%length_seconds_fp%'||~||'" +
        "$if2(%date%,)'||~||'" +
        "$if2(%genre%,)'||~||'" +
        "$if2(%codec%,)'||~||'" +
        "$if2(%rating%,0)'||~||'" +
        "$ifgreater(%recorded_play_count%,0,%recorded_play_count%,$ifgreater(%lastfm_play_count%,0,%lastfm_play_count%,$ifgreater(%play_count%,0,%play_count%,0)))"
    ),

    init() {
        this._loadCollapsedState();
        this.updateMetrics();
        this.rebuild(true);
    },

    _loadCollapsedState() {
        this.defaultCollapsed = !!window.GetProperty(this.COLLAPSE_DEFAULT_PROP, false);
        this.collapsedMap = {};
        try {
            const raw = window.GetProperty(this.COLLAPSED_MAP_PROP, "{}");
            if (typeof raw === "string" && raw.trim()) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    this.collapsedMap = parsed;
                }
            }
        } catch (e) {
            this.collapsedMap = {};
        }
    },

    _saveCollapsedState() {
        try {
            const compact = {};
            const keys = Object.keys(this.collapsedMap);
            let count = 0;
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                const v = !!this.collapsedMap[k];
                if (v !== this.defaultCollapsed) {
                    compact[k] = v;
                    count++;
                    if (count >= 500) break;
                }
            }
            window.SetProperty(this.COLLAPSE_DEFAULT_PROP, this.defaultCollapsed);
            window.SetProperty(this.COLLAPSED_MAP_PROP, JSON.stringify(compact));
        } catch (e) {}
    },

    updateMetrics() {
        this.headerH = S(88);
        this.discH = S(26);
        this.rowH = S(26);
        this.scrollW = S(10);
    },

    onDpiChanged() {
        this._resetMarquee();
        this._setTrackTip("");
        this.updateMetrics();
        ArtCache.clearThumbs();
        // Clear cached text width measurements across all groups (including collapsed ones)
        for (let i = 0; i < this.groups.length; i++) {
            const grp = this.groups[i];
            grp._artistW = undefined;
            grp._artistRect = null;
            grp._genrePrefixW = undefined;
            grp._genreW = undefined;
            grp._genreRect = null;
            grp._titleW = undefined;
            grp._titleRect = null;
            for (let t = 0; t < grp.tracks.length; t++) {
                grp.tracks[t]._tw = undefined;
                grp.tracks[t]._aw = undefined;
                grp.tracks[t]._isTruncated = false;
            }
        }
        this.relayoutVirtualRows();
    },

    setBounds(x, y, w, h) {
        this.x = x;
        this.y = y;
        this.w = Math.max(0, w);
        this.h = Math.max(0, h);
        this.clampScroll();
    },

    clampScroll() {
        const maxS = Math.max(0, this.totalH - this.h);
        if (this.scrollY > maxS) this.scrollY = maxS;
        if (this.scrollY < 0) this.scrollY = 0;
        if (this.targetScrollY > maxS) this.targetScrollY = maxS;
        if (this.targetScrollY < 0) this.targetScrollY = 0;
    },

    _stopScrollAnim() {
        if (this.scrollTimer !== null) {
            clearInterval(this.scrollTimer);
            this.scrollTimer = null;
        }
    },

    _startScrollAnim() {
        if (this.scrollTimer !== null) return;
        this.scrollTimer = setInterval(() => {
            const diff = this.targetScrollY - this.scrollY;
            if (Math.abs(diff) < 0.8) {
                this.scrollY = this.targetScrollY;
                this._stopScrollAnim();
            } else {
                this.scrollY += diff * 0.30;
            }
            window.RepaintRect(this.x, this.y, this.w, this.h);
        }, 16);
    },

    collapseAll(collapsed) {
        this.defaultCollapsed = !!collapsed;
        this.collapsedMap = {};
        for (let i = 0; i < this.groups.length; i++) {
            this.groups[i].collapsed = this.defaultCollapsed;
        }
        this._saveCollapsedState();
        this.relayoutVirtualRows();
        window.Repaint();
    },

    isAllCollapsed() {
        if (!this.groups || this.groups.length === 0) return false;
        for (let i = 0; i < this.groups.length; i++) {
            if (!this.groups[i].collapsed) return false;
        }
        return true;
    },

    markDirty() {
        this._dirty = true;
    },

    _stopMarquee() {
        if (this._marqueeTimer !== null) {
            clearInterval(this._marqueeTimer);
            this._marqueeTimer = null;
        }
    },

    _resetMarquee() {
        this._stopMarquee();
        this._marqueeKey = "";
        this._marqueeBmp = null;
        this._marqueeTextW = 0;
        this._marqueeOverflow = 0;
        this._marqueeOffset = 0;
        this._marqueeDir = 1;
        this._marqueePause = 25;
        this._marqueeRect = null;
    },

    _startMarquee() {
        if (this._marqueeTimer !== null || fb.IsPaused || !fb.IsPlaying) return;
        this._marqueeTimer = setInterval(() => {
            if (!fb.IsPlaying || fb.IsPaused || (typeof Shell !== "undefined" && Shell.activeTab !== "tracklist") || this._marqueeOverflow <= 0) {
                this._stopMarquee();
                return;
            }
            const plIdx = plman.ActivePlaylist;
            const loc = plman.GetPlayingItemLocation();
            if (!loc || !loc.IsValid || loc.PlaylistIndex !== plIdx) {
                this._stopMarquee();
                return;
            }
            // Verify playing row is currently visible in viewport (O(1) lookup)
            let visTop = 0, visBot = 0;
            const vr = this._plToVRow ? this._plToVRow.get(loc.PlaylistItemIndex) : null;
            if (vr) {
                const sy = Math.round(this.y + vr.y - this.scrollY);
                visTop = Math.max(this.y, sy);
                visBot = Math.min(this.y + this.h, sy + vr.h);
            }
            if (visBot <= visTop) {
                this._stopMarquee();
                return;
            }

            if (this._marqueePause > 0) {
                this._marqueePause--;
                return;
            }
            const step = Math.max(1, Math.round(DPI.scale * 0.85)); // Gentle slow scroll
            this._marqueeOffset += this._marqueeDir * step;
            if (this._marqueeOffset >= this._marqueeOverflow) {
                this._marqueeOffset = this._marqueeOverflow;
                this._marqueeDir = -1;
                this._marqueePause = 30; // ~1.5s pause at right end
            } else if (this._marqueeOffset <= 0) {
                this._marqueeOffset = 0;
                this._marqueeDir = 1;
                this._marqueePause = 30; // ~1.5s pause at left end
            }
            if (this._marqueeRect) {
                window.RepaintRect(this._marqueeRect.x, visTop, this._marqueeRect.w, visBot - visTop);
            } else {
                window.RepaintRect(this.x, visTop, this._contentW(), visBot - visTop);
            }
        }, 50);
    },

    _ensureMarqueeBmp(trk, fRow, titleW, suffix, totalW, h) {
        const key = `${trk.plIndex}|${trk.title}|${suffix}|${h}|${DPI.scale}`;
        if (this._marqueeKey === key && this._marqueeBmp) return this._marqueeBmp;
        this._marqueeKey = key;
        this._marqueeOffset = 0;
        this._marqueeDir = 1;
        this._marqueePause = 30;
        this._marqueeTextW = totalW;

        const bmpW = Math.max(1, Math.ceil(totalW + S(4)));
        const bmpH = Math.max(1, Math.round(h));
        let bmp = null;
        try {
            bmp = gdi.CreateImage(bmpW, bmpH);
            const g = bmp.GetGraphics();
            fillGradV(g, 0, 0, bmpW, bmpH, COL.playGradTop, COL.playGradBot);
            g.SetTextRenderingHint(5);
            const dtClip = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;
            g.GdiDrawText(trk.title, fRow, COL.playText, 0, 0, titleW + S(4), bmpH, dtClip);
            if (suffix) {
                g.GdiDrawText(suffix, fRow, COL.playSubText, titleW, 0, bmpW - titleW, bmpH, dtClip);
            }
            bmp.ReleaseGraphics(g);
        } catch (e) {
            bmp = null;
        }
        this._marqueeBmp = bmp;
        return bmp;
    },

    // Horizontal fade-out mask over right edge of truncated text (left -> right: alpha 0 -> 255)
    _paintRightFade(gr, x, y, w, h, rgbCol) {
        const iw = Math.round(w);
        if (iw <= 0 || h <= 0) return;
        const r = (rgbCol >>> 16) & 0xff, g = (rgbCol >>> 8) & 0xff, b = rgbCol & 0xff;
        const step = Math.max(1, S1(2));
        for (let dx = 0; dx < iw; dx += step) {
            const bw = Math.min(step, iw - dx);
            const t = (dx + bw * 0.5) / iw;
            const a = Math.min(255, Math.round(t * t * 255));
            gr.FillSolidRect(Math.round(x + dx), Math.round(y), bw, Math.round(h), (a << 24) | (r << 16) | (g << 8) | b);
        }
    },

    // Horizontal fade-in mask over left edge of scrolled marquee text (left -> right: alpha 255 -> 0)
    _paintLeftFade(gr, x, y, w, h, rgbCol) {
        const iw = Math.round(w);
        if (iw <= 0 || h <= 0) return;
        const r = (rgbCol >>> 16) & 0xff, g = (rgbCol >>> 8) & 0xff, b = rgbCol & 0xff;
        const step = Math.max(1, S1(2));
        for (let dx = 0; dx < iw; dx += step) {
            const bw = Math.min(step, iw - dx);
            const t = 1 - (dx + bw * 0.5) / iw;
            const a = Math.min(255, Math.round(t * t * 255));
            gr.FillSolidRect(Math.round(x + dx), Math.round(y), bw, Math.round(h), (a << 24) | (r << 16) | (g << 8) | b);
        }
    },

    rebuild(resetScroll = false) {
        this._dirty = false;
        this._resetMarquee();
        this.updateMetrics();
        this.groups = [];
        const plIdx = plman.ActivePlaylist;
        if (plIdx < 0 || plIdx >= plman.PlaylistCount) {
            this.vrows = [];
            this.totalH = 0;
            this.scrollY = 0;
            return;
        }

        const items = plman.GetPlaylistItems(plIdx);
        const count = items ? items.Count : 0;
        if (count === 0) {
            this.vrows = [];
            this.totalH = 0;
            this.scrollY = 0;
            return;
        }

        const evalLines = this.tfBatch.EvalWithMetadbs(items);
        let curGroup = null;

        for (let i = 0; i < count; i++) {
            const parts = (evalLines[i] || "").split("||~||");
            const rawAlbumArtist = (parts[0] || "").trim();
            const album = (parts[1] || "").trim();
            const discNum = (parts[2] || "").trim();
            const totalDiscs = (parts[3] || "").trim();
            const discSub = (parts[4] || "").trim();
            const trackNum = (parts[5] || "").trim();
            const title = (parts[6] || "").trim();
            const artist = (parts[7] || "").trim();
            const dirPath = (parts[8] || "").trim();
            const lengthStr = (parts[9] || "").trim();
            const lengthSec = parseFloat(parts[10]) || 0;
            const date = (parts[11] || "").trim();
            const genre = (parts[12] || "").trim();
            const codec = (parts[13] || "").trim();
            const rating = parseInt(parts[14], 10) || 0;
            const playCount = parseInt(parts[15], 10) || 0;

            // Normalize parent directory (strip trailing \CD1, \Disc 2, etc.) so multi-disc subfolders merge
            // while distinct releases with the same artist + album name (e.g. 2011 vs 2019) stay separated
            const normDir = dirPath.replace(/[\\\/](?:cd|disc|disk)\s*0*\d+(?:\s*[-_(\[].*)?$/i, "").toLowerCase();
            const albumKeyPart = album ? album.toLowerCase() : "__single_tracks__";
            const ownerKey = rawAlbumArtist ? rawAlbumArtist.toLowerCase() : normDir;
            const groupKey = album
                ? (rawAlbumArtist ? `${ownerKey}||${albumKeyPart}||${normDir}` : `${normDir}||${albumKeyPart}`)
                : `__ungrouped__||${(rawAlbumArtist || artist || normDir).toLowerCase()}`;

            if (!curGroup || curGroup.key !== groupKey) {
                curGroup = {
                    key: groupKey,
                    isSingleGroup: !album,
                    album: album || ((rawAlbumArtist || artist || "Unknown") + " (单曲 / 未分组)"),
                    rawAlbumArtist: rawAlbumArtist,
                    albumArtist: rawAlbumArtist || artist || "Unknown Artist",
                    artistSet: new Set(),
                    date: date,
                    genre: genre,
                    codec: codec,
                    metadb: items[i],
                    startPlIndex: i,
                    endPlIndex: i,
                    totalDuration: 0,
                    tracks: [],
                    discSet: new Set(),
                    hasDiscSub: false,
                    maxTotalDiscs: 1,
                    collapsed: (groupKey in this.collapsedMap) ? !!this.collapsedMap[groupKey] : this.defaultCollapsed
                };
                this.groups.push(curGroup);
            }

            curGroup.endPlIndex = i;
            curGroup.totalDuration += lengthSec;
            if (artist) curGroup.artistSet.add(artist.toLowerCase());
            if (!curGroup.rawAlbumArtist && curGroup.artistSet.size > 1) {
                curGroup.albumArtist = "Various Artists";
            }
            if (discNum) curGroup.discSet.add(discNum);
            if (discSub) curGroup.hasDiscSub = true;
            const tdNum = parseInt(totalDiscs, 10) || 0;
            if (tdNum > curGroup.maxTotalDiscs) curGroup.maxTotalDiscs = tdNum;

            curGroup.tracks.push({
                plIndex: i,
                metadb: items[i],
                discNum: discNum,
                totalDiscs: totalDiscs,
                discSub: discSub,
                trackNum: trackNum,
                title: title,
                artist: artist,
                showTrackArtist: false, // Finalized after group artists are collected
                lengthStr: lengthStr,
                lengthSec: lengthSec,
                rating: rating,
                playCount: playCount
            });
        }

        // Finalize per-track artist visibility across all groups (handles both tagged Album Artist & untagged Various Artists OSTs)
        for (let g = 0; g < this.groups.length; g++) {
            const grp = this.groups[g];
            const grpAA = grp.albumArtist.toLowerCase();
            for (let t = 0; t < grp.tracks.length; t++) {
                const trk = grp.tracks[t];
                trk.showTrackArtist = !!(trk.artist && trk.artist.toLowerCase() !== grpAA);
            }
        }

        if (resetScroll) {
            this._stopScrollAnim();
            this.scrollY = 0;
            this.targetScrollY = 0;
        }
        this.relayoutVirtualRows();
    },

    relayoutVirtualRows() {
        this.vrows = [];
        this._plToVRow = new Map();
        let curY = 0;

        for (let gIdx = 0; gIdx < this.groups.length; gIdx++) {
            const grp = this.groups[gIdx];
            const needDiscHeaders =
                !grp.isSingleGroup &&
                (grp.discSet.size > 1 || grp.maxTotalDiscs > 1 || grp.hasDiscSub);

            this.vrows.push({
                type: "group",
                y: curY,
                h: this.headerH,
                group: grp,
                groupIndex: gIdx
            });
            curY += this.headerH;

            if (grp.collapsed) continue;

            if (!needDiscHeaders) {
                for (let t = 0; t < grp.tracks.length; t++) {
                    const trk = grp.tracks[t];
                    const vr = {
                        type: "track",
                        y: curY,
                        h: this.rowH,
                        group: grp,
                        track: trk
                    };
                    this.vrows.push(vr);
                    this._plToVRow.set(trk.plIndex, vr);
                    curY += this.rowH;
                }
            } else {
                // Sub-aggregate contiguous tracks per Disc inside the Album Group
                let t = 0;
                while (t < grp.tracks.length) {
                    const first = grp.tracks[t];
                    const dSignature = `${first.discNum}||${first.discSub}`;
                    let dEnd = t;
                    let discDur = first.lengthSec;
                    while (dEnd + 1 < grp.tracks.length) {
                        const nxt = grp.tracks[dEnd + 1];
                        if (`${nxt.discNum}||${nxt.discSub}` !== dSignature) break;
                        dEnd++;
                        discDur += nxt.lengthSec;
                    }

                    // Format Disc Subheader title (supports %discnumber% & %discsubtitle%)
                    let discLabel = "";
                    if (first.discNum && first.discSub) {
                        discLabel = `Disc ${first.discNum}  \u2014  ${first.discSub}`;
                    } else if (first.discNum) {
                        const tot = grp.maxTotalDiscs > 1 ? ` / ${grp.maxTotalDiscs}` : "";
                        discLabel = `Disc ${first.discNum}${tot}`;
                    } else if (first.discSub) {
                        discLabel = first.discSub;
                    } else {
                        discLabel = "Disc";
                    }

                    const discTrackCount = dEnd - t + 1;
                    this.vrows.push({
                        type: "disc",
                        y: curY,
                        h: this.discH,
                        group: grp,
                        label: discLabel,
                        summary: `${discTrackCount} Tracks \u00B7 ${formatTime(discDur)}`,
                        startPlIndex: first.plIndex,
                        endPlIndex: grp.tracks[dEnd].plIndex
                    });
                    curY += this.discH;

                    for (let k = t; k <= dEnd; k++) {
                        const trk = grp.tracks[k];
                        const vr = {
                            type: "track",
                            y: curY,
                            h: this.rowH,
                            group: grp,
                            track: trk
                        };
                        this.vrows.push(vr);
                        this._plToVRow.set(trk.plIndex, vr);
                        curY += this.rowH;
                    }
                    t = dEnd + 1;
                }
            }
        }

        this.totalH = curY;
        this.clampScroll();
    },

    // Binary search first visible virtual row for O(log N) 60fps rendering
    _findFirstVisibleRow(viewTop) {
        let lo = 0;
        let hi = this.vrows.length - 1;
        let ans = this.vrows.length;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const r = this.vrows[mid];
            if (r.y + r.h > viewTop) {
                ans = mid;
                hi = mid - 1;
            } else {
                lo = mid + 1;
            }
        }
        return ans;
    },

    _findRowAtY(contentY) {
        let lo = 0;
        let hi = this.vrows.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const r = this.vrows[mid];
            if (contentY < r.y) hi = mid - 1;
            else if (contentY >= r.y + r.h) lo = mid + 1;
            else return mid;
        }
        return -1;
    },

    paint(gr) {
        if (this.w <= 0 || this.h <= 0) return;
        if (this._dirty) this.rebuild(false);

        gr.FillSolidRect(this.x, this.y, this.w, this.h, COL.white);
        // 1px top highlight below top bar
        gr.FillSolidRect(this.x, this.y, this.w, 1, COL.white);

        const plIdx = plman.ActivePlaylist;
        if (this.vrows.length === 0) {
            const msg = plIdx >= 0 ? "当前播放列表为空（可从左侧边栏切换列表、使用 Quick Search 或拖入音频文件）" : "未选择播放列表";
            gr.GdiDrawText(msg, Fonts.get(13, 0), COL.grpSub, this.x + S(20), this.y, this.w - S(40), this.h, DT_CV);
            return;
        }

        const needScroll = this.totalH > this.h;
        const innerW = this.w; // backgrounds & separators always span the full panel width

        // Query active playing item location once per frame
        let playingPlIndex = -1;
        if (fb.IsPlaying) {
            const loc = plman.GetPlayingItemLocation();
            if (loc && loc.IsValid && loc.PlaylistIndex === plIdx) {
                playingPlIndex = loc.PlaylistItemIndex;
            }
        }

        // Fast 1:1 blit mode for pre-scaled thumbnails (zero CPU bicubic resampling per frame!)
        gr.SetTextRenderingHint(5);
        gr.SetInterpolationMode(1); // LowQuality = direct fast 1:1 memory blit!

        const viewTop = Math.round(this.scrollY);
        const viewBot = viewTop + this.h;
        const startIdx = this._findFirstVisibleRow(viewTop);

        for (let i = startIdx; i < this.vrows.length; i++) {
            const vr = this.vrows[i];
            if (vr.y >= viewBot) break;
            const screenY = Math.round(this.y + vr.y - this.scrollY);

            if (screenY < this.y - vr.h || screenY > this.y + this.h) continue;

            const isHover = !this.scrollTimer && (i === this.hoverVRow);
            if (vr.type === "group") {
                const groupPlaying = playingPlIndex >= vr.group.startPlIndex && playingPlIndex <= vr.group.endPlIndex;
                const isArtistHover = isHover && (i === this.hoverArtistRow);
                const isGenreHover = isHover && (i === this.hoverGenreRow);
                this._paintGroupHeader(gr, vr.group, this.x, screenY, innerW, vr.h, groupPlaying, isHover, isArtistHover, isGenreHover);
            } else if (vr.type === "disc") {
                this._paintDiscHeader(gr, vr, this.x, screenY, innerW, vr.h, isHover);
            } else {
                const isPlaying = vr.track.plIndex === playingPlIndex;
                const isSelected = plman.IsPlaylistItemSelected(plIdx, vr.track.plIndex);
                this._paintTrackRow(gr, vr.track, this.x, screenY, innerW, vr.h, isPlaying, isSelected, isHover);
            }
        }

        if (needScroll) {
            this._paintScrollbar(gr);
        }
    },

    // Width available to right-aligned row content (excludes the scrollbar column)
    _contentW() {
        return (this.totalH > this.h) ? Math.max(0, this.w - this.scrollW) : this.w;
    },

    _isClickableArtist(name) {
        if (!name) return false;
        const low = name.trim().toLowerCase();
        return low.length > 0 && low !== "various artists" && low !== "unknown artist" && low !== "va";
    },

    _setTrackTip(text) {
        if (typeof Shell !== "undefined" && typeof Shell._setTip === "function") {
            Shell._setTip(text || "");
        }
    },

    _hitTestTruncatedTitle(vrowIdx, x) {
        if (vrowIdx < 0 || vrowIdx >= this.vrows.length) return null;
        const vr = this.vrows[vrowIdx];
        if (vr.type !== "track" || !vr.track || !vr.track._isTruncated) return null;
        const trk = vr.track;
        if (x >= trk._titleX && x <= trk._titleX + trk._availW) {
            return vr;
        }
        return null;
    },

    _formatTrackTooltip(vr) {
        if (!vr || !vr.track) return "";
        const title = vr.track.title || "";
        const artist = vr.track.artist || (vr.group && vr.group.albumArtist) || "";
        if (title && artist) return `${title}\n${artist}`;
        return title || artist;
    },

    _hitTestRatingStar(vrowIdx, x) {
        if (vrowIdx < 0 || vrowIdx >= this.vrows.length) return "";
        const vr = this.vrows[vrowIdx];
        if (vr.type !== "track" || !vr.track || !(vr.track.rating > 0)) return "";
        // Star is replaced by the playing/paused indicator on the active playing row
        if (fb.IsPlaying) {
            const loc = plman.GetPlayingItemLocation();
            if (loc && loc.IsValid && loc.PlaylistIndex === plman.ActivePlaylist && loc.PlaylistItemIndex === vr.track.plIndex) {
                return "";
            }
        }
        const starX = this.x + S(8);
        const starW = S(22);
        if (x >= starX && x <= starX + starW) {
            return `Rating ${vr.track.rating}`;
        }
        return "";
    },

    _hitTestTruncatedAlbum(vrowIdx, x, y) {
        if (vrowIdx < 0 || vrowIdx >= this.vrows.length) return "";
        const vr = this.vrows[vrowIdx];
        if (vr.type !== "group" || !vr.group || !vr.group._titleRect) return "";
        const r = vr.group._titleRect;
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
            return vr.group._titleTooltip || vr.group.album || "";
        }
        return "";
    },

    _hitTestArtist(vrowIdx, x, y) {
        if (vrowIdx < 0 || vrowIdx >= this.vrows.length) return false;
        const vr = this.vrows[vrowIdx];
        if (vr.type !== "group" || !vr.group._artistRect) return false;
        const r = vr.group._artistRect;
        return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    },

    _openArtistPlaylist(grp) {
        if (!grp || !grp.metadb || !this._isClickableArtist(grp.albumArtist)) return;

        // 1. Prefer explicit ALBUM ARTIST metadata; only fall back to group's artist when absent
        let targetArtist = "";
        try {
            targetArtist = (fb.TitleFormat("$meta(album artist)").EvalWithMetadb(grp.metadb) || "").trim();
        } catch (e) {}
        if (!targetArtist) {
            targetArtist = (grp.albumArtist || "").trim();
        }
        if (!this._isClickableArtist(targetArtist)) return;

        // 2. If a playlist for this artist already exists, switch to it directly without creating a new one
        const low = targetArtist.toLowerCase();
        for (let i = 0; i < plman.PlaylistCount; i++) {
            const pName = (plman.GetPlaylistName(i) || "").trim().toLowerCase();
            if (
                pName === low ||
                pName === `artist: ${low}` ||
                pName === `quicksearch: ${low}` ||
                pName === `quicksearch [${low}]` ||
                pName === `[${low}]`
            ) {
                plman.ActivePlaylist = i;
                return;
            }
        }

        // 3. Query Media Library, sort for clean album/disc/track grouping, create & activate playlist
        const safe = targetArtist.replace(/"/g, '\\"');
        try {
            const lib = fb.GetLibraryItems();
            let items = null;
            try {
                items = fb.GetQueryItems(lib, `%album artist% IS "${safe}" OR %artist% IS "${safe}"`);
            } catch (e) {}
            if (!items || items.Count === 0) {
                try {
                    items = fb.GetQueryItems(lib, `%album artist% HAS "${safe}" OR %artist% HAS "${safe}"`);
                } catch (e) {}
            }
            if (!items || items.Count === 0) return;

            const tfSort = fb.TitleFormat("%album artist% | %date% | %album% | $num(%discnumber%,3) | $num(%tracknumber%,3) | %title%");
            items.OrderByFormat(tfSort, 1);

            const plName = `Artist: ${targetArtist}`;
            const plIdx = plman.FindOrCreatePlaylist(plName, false);
            plman.ClearPlaylist(plIdx);
            plman.InsertPlaylistItems(plIdx, 0, items, false);
            plman.ActivePlaylist = plIdx;
        } catch (e) {}
    },

    _isClickableGenre(name) {
        const s = (name || "").trim();
        return !!s && s !== "?" && s.toLowerCase() !== "unknown genre";
    },

    _hitTestGenre(vrowIdx, x, y) {
        if (vrowIdx < 0 || vrowIdx >= this.vrows.length) return false;
        const vr = this.vrows[vrowIdx];
        if (vr.type !== "group" || !vr.group._genreRect) return false;
        const r = vr.group._genreRect;
        return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    },

    _openGenrePlaylist(grp) {
        if (!grp || !this._isClickableGenre(grp.genre)) return;
        const targetGenre = grp.genre.trim();
        const low = targetGenre.toLowerCase();

        // 1. If a playlist for this genre already exists, switch to it directly
        for (let i = 0; i < plman.PlaylistCount; i++) {
            const pName = (plman.GetPlaylistName(i) || "").trim().toLowerCase();
            if (pName === `genre: ${low}` || pName === low) {
                plman.ActivePlaylist = i;
                return;
            }
        }

        // 2. Query Media Library, sort for clean album/disc/track grouping, create & activate playlist
        const safe = targetGenre.replace(/"/g, '\\"');
        try {
            const lib = fb.GetLibraryItems();
            let items = null;
            try {
                items = fb.GetQueryItems(lib, `%genre% IS "${safe}"`);
            } catch (e) {}
            if (!items || items.Count === 0) {
                try {
                    items = fb.GetQueryItems(lib, `%genre% HAS "${safe}"`);
                } catch (e) {}
            }
            if (!items || items.Count === 0) return;

            const tfSort = fb.TitleFormat("%album artist% | %date% | %album% | $num(%discnumber%,3) | $num(%tracknumber%,3) | %title%");
            items.OrderByFormat(tfSort, 1);

            const plName = `Genre: ${targetGenre}`;
            const plIdx = plman.FindOrCreatePlaylist(plName, false);
            plman.ClearPlaylist(plIdx);
            plman.InsertPlaylistItems(plIdx, 0, items, false);
            plman.ActivePlaylist = plIdx;
        } catch (e) {}
    },

    _paintGroupHeader(gr, grp, x, y, w, h, isPlayingGroup, isHover, isArtistHover, isGenreHover) {
        // MonoLite silver album group card + bottom bevel gradient
        gr.FillSolidRect(x, y, w, h, COL.grpBgTop);
        const gradH = S(14);
        // Scanline gradient (fillGradV) instead of gr.FillGradRect: the GDI+ brush
        // used by FillGradRect wrapped the first gradient row to the bottom colour,
        // drawing a stray 1px dark line across the card just below the cover art.
        fillGradV(gr, x, y + h - gradH, w, gradH, COL.grpBgTop, COL.grpBgBot);
        if (isHover) {
            gr.FillSolidRect(x, y, w, h, RGBA(255, 255, 255, 35));
        }
        // Collapsed group that is currently selected (clicked): slightly darker tint
        if (grp.collapsed) {
            const selPl = plman.ActivePlaylist;
            if (selPl >= 0 && plman.IsPlaylistItemSelected(selPl, grp.startPlIndex) && plman.IsPlaylistItemSelected(selPl, grp.endPlIndex)) {
                gr.FillSolidRect(x, y, w, h, RGBA(0, 0, 0, 22));
            }
        }
        const lw = S1(1);
        gr.FillSolidRect(x, y, w, lw, COL.grpTopHi);
        gr.FillSolidRect(x, y + h - lw, w, lw, COL.grpBotLine);

        // Left Album Artwork Square (1:1 pre-scaled thumbnail blit for 60fps smooth scroll!)
        const artMargin = S(9);
        const artLeft = x + S(12);
        const artSize = h - artMargin * 2;

        gr.FillSolidRect(artLeft + S1(1), y + artMargin + S1(1), artSize, artSize, RGBA(30, 30, 30, 90));
        const allowFetch = (this.scrollTimer === null && !this.dragScroll);
        const coverThumb = ArtCache.getThumb(grp.metadb, artSize, AlbumArtId.front, allowFetch);
        if (coverThumb) {
            drawImg(gr, coverThumb, artLeft, y + artMargin, artSize, artSize, 255);
        } else {
            gr.FillSolidRect(artLeft, y + artMargin, artSize, artSize, RGB(42, 42, 45));
            const discThumb = SkinImages.getResized("disc.png", artSize, artSize);
            drawImg(gr, discThumb, artLeft, y + artMargin, artSize, artSize, 255);
        }
        gr.DrawRect(artLeft, y + artMargin, artSize - 1, artSize - 1, 1, COL.white);

        // Right Track Count Badge + Collapse State
        const fBadge = Fonts.get(11, 1);
        const countStr = grp.collapsed ? `\u25B8 ${grp.tracks.length}` : `${grp.tracks.length}`;
        const badgeW = Math.max(S(28), gr.CalcTextWidth(countStr, fBadge) + S(16));
        const badgeH = S(20);
        const badgeX = x + this._contentW() - badgeW - S(16);
        const badgeY = Math.round(y + (h - badgeH) / 2);
        const badgeCol = isPlayingGroup ? COL.badgePlaying : COL.badgeNormal;

        gr.FillRoundRect(badgeX, badgeY, badgeW, badgeH, S(4), S(4), badgeCol);
        gr.GdiDrawText(countStr, fBadge, COL.white, badgeX, badgeY, badgeW, badgeH, DT_CV);

        // Album Title & Subtitle with MonoLite 1px White Etch Highlight
        const textX = artLeft + artSize + S(18);
        const textMaxW = Math.max(S(40), badgeX - textX - S(16));

        const fTitle = Fonts.get(15, 1);
        const fSub = Fonts.get(12, 0);

        const discTag = grp.discSet.size > 1 ? `  [${grp.discSet.size}CD]` : "";
        const titleStr = grp.album + discTag;

        const metaTags = [];
        if (grp.genre) metaTags.push(grp.genre);
        if (grp.date) metaTags.push(grp.date);
        if (grp.totalDuration > 0) metaTags.push(formatTime(grp.totalDuration));
        if (grp.codec) metaTags.push(grp.codec);
        const metaStr = metaTags.length ? `  (${metaTags.join(" \u00B7 ")})` : "";
        const subStr = grp.albumArtist + metaStr;

        const titleY = y + S(17);
        const subY = y + S(45);

        if (grp._titleW === undefined) grp._titleW = gr.CalcTextWidth(titleStr, fTitle);
        if (grp._titleW > textMaxW) {
            grp._titleRect = { x: textX, y: titleY, w: textMaxW, h: S(26) };
            grp._titleTooltip = titleStr;
        } else {
            grp._titleRect = null;
            grp._titleTooltip = "";
        }

        if (grp._artistW === undefined) grp._artistW = gr.CalcTextWidth(grp.albumArtist, fSub);
        if (this._isClickableArtist(grp.albumArtist)) {
            grp._artistRect = { x: textX, y: subY, w: Math.min(grp._artistW, textMaxW), h: S(22) };
        } else {
            grp._artistRect = null;
        }

        const genrePrefix = `${grp.albumArtist}  (`;
        if (this._isClickableGenre(grp.genre)) {
            if (grp._genrePrefixW === undefined) grp._genrePrefixW = gr.CalcTextWidth(genrePrefix, fSub);
            if (grp._genreW === undefined) grp._genreW = gr.CalcTextWidth(grp.genre, fSub);
            if (grp._genrePrefixW < textMaxW) {
                grp._genreRect = {
                    x: textX + grp._genrePrefixW,
                    y: subY,
                    w: Math.min(grp._genreW, textMaxW - grp._genrePrefixW),
                    h: S(22)
                };
            } else {
                grp._genreRect = null;
            }
        } else {
            grp._genreRect = null;
        }

        gr.GdiDrawText(titleStr, fTitle, COL.white, textX, titleY + 1, textMaxW, S(26), DT_LV);
        gr.GdiDrawText(titleStr, fTitle, COL.grpTitle, textX, titleY, textMaxW, S(26), DT_LV);

        if (isArtistHover && grp._artistRect) {
            const fSubUl = Fonts.get(12, 4);
            const aw = Math.min(grp._artistW + S(2), textMaxW);
            gr.GdiDrawText(grp.albumArtist, fSubUl, COL.white, textX, subY + 1, aw, S(22), DT_LV);
            gr.GdiDrawText(grp.albumArtist, fSubUl, COL.grpTitle, textX, subY, aw, S(22), DT_LV);
            if (metaStr && grp._artistW < textMaxW) {
                const remW = textMaxW - grp._artistW;
                gr.GdiDrawText(metaStr, fSub, COL.white, textX + grp._artistW, subY + 1, remW, S(22), DT_LV);
                gr.GdiDrawText(metaStr, fSub, COL.grpSub, textX + grp._artistW, subY, remW, S(22), DT_LV);
            }
        } else if (isGenreHover && grp._genreRect) {
            const fSubUl = Fonts.get(12, 4);
            const preW = Math.min(grp._genrePrefixW, textMaxW);
            gr.GdiDrawText(genrePrefix, fSub, COL.white, textX, subY + 1, preW, S(22), DT_LV);
            gr.GdiDrawText(genrePrefix, fSub, COL.grpSub, textX, subY, preW, S(22), DT_LV);

            const gx = textX + grp._genrePrefixW;
            const remAfterPre = textMaxW - grp._genrePrefixW;
            if (remAfterPre > 0) {
                const gw = Math.min(grp._genreW + S(2), remAfterPre);
                gr.GdiDrawText(grp.genre, fSubUl, COL.white, gx, subY + 1, gw, S(22), DT_LV);
                gr.GdiDrawText(grp.genre, fSubUl, COL.grpTitle, gx, subY, gw, S(22), DT_LV);

                const afterGenre = subStr.slice(genrePrefix.length + grp.genre.length);
                const remAfterGenre = remAfterPre - grp._genreW;
                if (afterGenre && remAfterGenre > 0) {
                    const ax = gx + grp._genreW;
                    gr.GdiDrawText(afterGenre, fSub, COL.white, ax, subY + 1, remAfterGenre, S(22), DT_LV);
                    gr.GdiDrawText(afterGenre, fSub, COL.grpSub, ax, subY, remAfterGenre, S(22), DT_LV);
                }
            }
        } else {
            gr.GdiDrawText(subStr, fSub, COL.white, textX, subY + 1, textMaxW, S(22), DT_LV);
            gr.GdiDrawText(subStr, fSub, COL.grpSub, textX, subY, textMaxW, S(22), DT_LV);
        }
    },

    _paintDiscHeader(gr, vr, x, y, w, h, isHover) {
        gr.FillSolidRect(x, y, w, h, isHover ? RGB(234, 236, 240) : COL.discBg);

        const fDisc = Fonts.get(11, 1);
        const fSum = Fonts.get(11, 0);

        const cw = this._contentW();
        const padL = x + S(18);
        const padR = S(16);

        // Left: "Disc N — DiscSubtitle" (cached width per DPI)
        if (vr._lw === undefined) vr._lw = gr.CalcTextWidth(vr.label, fDisc);
        const labelW = vr._lw;
        gr.GdiDrawText(vr.label, fDisc, COL.discText, padL, y, Math.min(labelW + S(8), cw - S(120)), h, DT_LV);

        // Right: "N Tracks · MM:SS"
        if (vr._sw === undefined) vr._sw = gr.CalcTextWidth(vr.summary, fSum);
        const sumW = vr._sw;
        const sumX = x + cw - padR - sumW;
        if (sumX > padL + labelW + S(24)) {
            gr.GdiDrawText(vr.summary, fSum, COL.grpSub, sumX, y, sumW + S(4), h, DT_RV);
        }

        // Crisp 2px Horizontal Divider Line between Disc label and Disc summary
        const lw = S1(1);
        const lineX1 = padL + labelW + S(12);
        const lineX2 = (sumX > lineX1 + S(16)) ? (sumX - S(12)) : (x + cw - padR);
        if (lineX2 > lineX1) {
            const lineY = Math.round(y + (h - lw) / 2);
            gr.FillSolidRect(lineX1, lineY, lineX2 - lineX1, lw, COL.discLine);
        }
    },

    _paintTrackRow(gr, trk, x, y, w, h, isPlaying, isSelected, isHover) {
        let titleCol = COL.rowText;
        let subArtistCol = COL.rowTrackArtist;
        let numCol = COL.rowTrackNum;
        let divCol = COL.rowDivider;

        // MonoLite Row Background Gradients (Playing vs Selected vs Hover)
        if (isPlaying) {
            fillGradV(gr, x, y, w, h, COL.playGradTop, COL.playGradBot);
            titleCol = COL.playText;
            subArtistCol = COL.playSubText;
            numCol = COL.playText;
            divCol = RGBA(255, 255, 255, 110);
        } else if (isSelected) {
            fillGradV(gr, x, y, w, h, COL.selGradTop, COL.selGradBot);
            titleCol = COL.selText;
            subArtistCol = COL.selSubText;
            numCol = COL.selText;
            divCol = RGBA(255, 255, 255, 120);
        } else if (isHover) {
            gr.FillSolidRect(x, y, w, h, COL.rowHover);
        }

        const fRow = Fonts.get(12, 0);
        const fStar = Fonts.get(13, 1);

        // Optional Rating Star / Playing Indicator at far left (x + 8..28)
        if (isPlaying) {
            gr.GdiDrawText(fb.IsPaused ? "||" : "\u25B6", Fonts.get(10, 1), COL.accent, x + S(8), y, S(22), h, DT_CV);
        } else if (trk.rating > 0) {
            const starColors = [
                0,
                RGB(200, 200, 200),
                RGB(155, 155, 155),
                RGB(105, 105, 105),
                RGB(35, 35, 35),
                COL.accent
            ];
            const sc = isSelected ? COL.white : starColors[Math.min(5, trk.rating)];
            gr.GdiDrawText("\u2605", fStar, sc, x + S(8), y, S(22), h, DT_CV);
        }

        // Track Number + MonoLite Vertical Hairline Divider at x + S(68)
        gr.GdiDrawText(trk.trackNum, fRow, numCol, x + S(28), y, S(36), h, DT_CV);
        gr.FillSolidRect(x + S(68), y + S(5), S1(1), h - S(10), divCol);

        // Right-aligned Track Length ("elapsed | total" on the playing row)
        const rightEdge = x + this._contentW() - S(14);
        let durX = rightEdge - S(64);
        if (isPlaying) {
            const elapsedStr = formatTime(fb.PlaybackTime);
            const totalSuffix = trk.lengthStr ? ` | ${trk.lengthStr}` : "";
            const totalW = totalSuffix ? gr.CalcTextWidth(totalSuffix, fRow) : 0;
            const elapsedW = gr.CalcTextWidth(elapsedStr, fRow);
            const fullTimeW = elapsedW + totalW;
            durX = rightEdge - fullTimeW - S(6);
            if (totalSuffix) {
                gr.GdiDrawText(totalSuffix, fRow, subArtistCol, rightEdge - totalW, y, totalW + S(2), h, DT_RV);
            }
            gr.GdiDrawText(elapsedStr, fRow, titleCol, rightEdge - fullTimeW, y, elapsedW + S(2), h, DT_RV);
        } else {
            const durW = S(64);
            durX = rightEdge - durW;
            gr.GdiDrawText(trk.lengthStr, fRow, titleCol, durX, y, durW, h, DT_RV);
        }

        // Playcount rounded pill badge to the left of duration (when playCount > 0)
        let rightLimitX = durX;
        if (trk.playCount > 0) {
            const fCnt = Fonts.get(10, 0);
            const cntStr = String(trk.playCount);
            const pillW = Math.max(S(22), gr.CalcTextWidth(cntStr, fCnt) + S(12));
            const pillH = S(16);
            const pillX = durX - pillW - S(10);
            const pillY = Math.round(y + (h - pillH) / 2);
            const pillBg = isPlaying
                ? RGBA(255, 255, 255, 36)
                : (isSelected ? RGBA(255, 255, 255, 48) : (isHover ? RGBA(0, 0, 0, 22) : RGBA(0, 0, 0, 14)));
            const pillFg = isPlaying
                ? COL.playSubText
                : (isSelected ? COL.selText : COL.grpSub);
            const rx = Math.max(1, Math.min(S(3), Math.floor(pillW / 2)));
            const ry = Math.max(1, Math.min(S(3), Math.floor(pillH / 2)));
            gr.FillRoundRect(pillX, pillY, pillW, pillH, rx, ry, pillBg);
            gr.GdiDrawText(cntStr, fCnt, pillFg, pillX, pillY, pillW, pillH, DT_CV);
            rightLimitX = pillX;
        }

        // Track Title + Conditional Per-Track Artist Suffix
        const titleX = x + S(80);
        const availW = Math.max(S(30), rightLimitX - titleX - S(8));
        const dtClip = DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;

        if (trk._tw === undefined) trk._tw = gr.CalcTextWidth(trk.title, fRow);
        const titleW = trk._tw;
        const suffix = trk.showTrackArtist ? `  \u00B7  ${trk.artist}` : "";
        if (suffix && trk._aw === undefined) trk._aw = gr.CalcTextWidth(suffix, fRow);
        const suffixW = suffix ? trk._aw : 0;
        const totalTextW = titleW + suffixW;

        trk._titleX = titleX;
        trk._availW = availW;
        trk._isTruncated = totalTextW > availW;

        if (totalTextW <= availW) {
            // Fits completely: draw normally
            if (isPlaying) {
                this._marqueeOverflow = 0;
                this._stopMarquee();
            }
            gr.GdiDrawText(trk.title, fRow, titleCol, titleX, y, titleW + S(2), h, dtClip);
            if (suffix) {
                gr.GdiDrawText(suffix, fRow, subArtistCol, titleX + titleW, y, availW - titleW, h, dtClip);
            }
        } else if (isPlaying) {
            // Playing row overflow: slow left-right marquee using clipped offscreen strip
            const overflow = Math.ceil(totalTextW - availW);
            this._marqueeOverflow = overflow;
            this._marqueeRect = { x: titleX, w: availW };
            const bmp = this._ensureMarqueeBmp(trk, fRow, titleW, suffix, totalTextW, h);
            if (this._marqueeOffset > overflow) this._marqueeOffset = overflow;
            if (bmp) {
                const off = Math.max(0, Math.min(overflow, Math.round(this._marqueeOffset)));
                const srcW = Math.min(availW, bmp.Width - off);
                gr.DrawImage(bmp, titleX, y, srcW, h, off, 0, srcW, h, 0, 255);
                const fadeCol = RGB(70, 72, 74);
                const fadeW = Math.min(S(18), Math.floor(availW * 0.25));
                if (off > 0) this._paintLeftFade(gr, titleX, y, fadeW, h, fadeCol);
                if (off < overflow) this._paintRightFade(gr, titleX + availW - fadeW, y, fadeW, h, fadeCol);
            } else {
                gr.GdiDrawText(trk.title + suffix, fRow, titleCol, titleX, y, availW, h, DT_LV);
            }
            if (!fb.IsPaused) this._startMarquee();
        } else {
            // Non-playing row overflow: clip cleanly and fade out into background before duration
            gr.GdiDrawText(trk.title, fRow, titleCol, titleX, y, Math.min(titleW + S(2), availW), h, dtClip);
            if (suffix && titleW < availW) {
                gr.GdiDrawText(suffix, fRow, subArtistCol, titleX + titleW, y, availW - titleW, h, dtClip);
            }
            const fadeW = Math.min(S(24), Math.floor(availW * 0.35));
            const fadeBg = isSelected ? RGB(150, 174, 54) : (isHover ? RGB(245, 247, 236) : COL.white);
            this._paintRightFade(gr, titleX + availW - fadeW, y, fadeW, h, fadeBg);
        }
    },

    _getScrollbarThumb() {
        const sbX = this.x + this.w - this.scrollW;
        const trackH = this.h;
        const thumbH = Math.max(S(32), Math.round((this.h / Math.max(1, this.totalH)) * trackH));
        const maxScroll = Math.max(1, this.totalH - this.h);
        const thumbY = this.y + Math.round((this.scrollY / maxScroll) * (trackH - thumbH));
        return { sbX, thumbY, thumbH, trackH };
    },

    _paintScrollbar(gr) {
        const { sbX, thumbY, thumbH, trackH } = this._getScrollbarThumb();
        // Opaque track colour (matches white rows) so the column never shifts shade
        gr.FillSolidRect(sbX, this.y, this.scrollW, trackH, RGB(239, 239, 239));
        const col = (this.dragScroll || this.scrollHover) ? COL.scrollThumbHover : COL.scrollThumb;
        const pad = S1(2);
        const tw = Math.max(2, this.scrollW - pad * 2);
        const th = Math.max(6, thumbH - pad * 2);
        // GDI+ rejects arcs wider/taller than the rect (e.g. 225% / 250% zoom where rounding breaks 2*S(3) <= w)
        const rx = Math.max(1, Math.min(S(3), Math.floor(tw / 2)));
        const ry = Math.max(1, Math.min(S(3), Math.floor(th / 2)));
        gr.FillRoundRect(sbX + pad, thumbY + pad, tw, th, rx, ry, col);
    },

    // --- Scrolling & Focus Sync ---
    scrollToPlaylistIndex(plIndex, center = false) {
        const vr = this._plToVRow ? this._plToVRow.get(plIndex) : null;
        if (!vr) return;
        let target = this.targetScrollY;
        if (center) {
            target = vr.y - Math.max(0, Math.round((this.h - vr.h) / 2));
        } else if (vr.y < this.scrollY) {
            target = vr.y - this.rowH;
        } else if (vr.y + vr.h > this.scrollY + this.h) {
            target = vr.y + vr.h - this.h + this.rowH;
        }
        const maxS = Math.max(0, this.totalH - this.h);
        this.targetScrollY = Math.max(0, Math.min(maxS, target));
        this._startScrollAnim();
    },

    jumpToPlayingTrack() {
        if (!fb.IsPlaying) return;
        const loc = plman.GetPlayingItemLocation();
        if (!loc || !loc.IsValid) return;

        if (loc.PlaylistIndex !== plman.ActivePlaylist) {
            plman.ActivePlaylist = loc.PlaylistIndex;
            this.rebuild(false);
        }

        let needRelayout = false;
        for (let g = 0; g < this.groups.length; g++) {
            const grp = this.groups[g];
            if (loc.PlaylistItemIndex >= grp.startPlIndex && loc.PlaylistItemIndex <= grp.endPlIndex) {
                if (grp.collapsed) {
                    grp.collapsed = false;
                    this.collapsedMap[grp.key] = false;
                    this._saveCollapsedState();
                    needRelayout = true;
                }
                break;
            }
        }
        if (needRelayout) {
            this.relayoutVirtualRows();
        }
        this.scrollToPlaylistIndex(loc.PlaylistItemIndex, true);
        window.RepaintRect(this.x, this.y, this.w, this.h);
    },

    hasAnyCollapsed() {
        for (let i = 0; i < this.groups.length; i++) {
            if (this.groups[i].collapsed) return true;
        }
        return false;
    },

    onPlaybackNewTrack(metadb) {
        this._resetMarquee();
        const plIdx = plman.ActivePlaylist;
        const loc = plman.GetPlayingItemLocation();
        if (!loc || !loc.IsValid || loc.PlaylistIndex !== plIdx) return;

        let newGrp = null;
        for (let g = 0; g < this.groups.length; g++) {
            const grp = this.groups[g];
            if (loc.PlaylistItemIndex >= grp.startPlIndex && loc.PlaylistItemIndex <= grp.endPlIndex) {
                newGrp = grp;
                break;
            }
        }
        if (!newGrp) return;

        let changed = false;
        const prevKey = this._lastPlayingGroupKey;
        this._lastPlayingGroupKey = newGrp.key;

        if (this.autoCollapse && this.hasAnyCollapsed()) {
            if (prevKey && prevKey !== newGrp.key) {
                for (let g = 0; g < this.groups.length; g++) {
                    if (this.groups[g].key === prevKey && !this.groups[g].collapsed) {
                        this.groups[g].collapsed = true;
                        this.collapsedMap[prevKey] = true;
                        changed = true;
                        break;
                    }
                }
            }
            if (newGrp.collapsed) {
                newGrp.collapsed = false;
                this.collapsedMap[newGrp.key] = false;
                changed = true;
            }
        }

        if (fb.CursorFollowPlayback) {
            if (newGrp.collapsed) {
                newGrp.collapsed = false;
                this.collapsedMap[newGrp.key] = false;
                changed = true;
            }
            if (changed) {
                this._saveCollapsedState();
                this.relayoutVirtualRows();
            }
            this.scrollToPlaylistIndex(loc.PlaylistItemIndex);
        } else if (changed) {
            this._saveCollapsedState();
            this.relayoutVirtualRows();
            window.RepaintRect(this.x, this.y, this.w, this.h);
        }
    },

    repaintPlayingTime() {
        if (!fb.IsPlaying || this.w <= 0 || this.h <= 0 || this.vrows.length === 0) return;
        const plIdx = plman.ActivePlaylist;
        const loc = plman.GetPlayingItemLocation();
        if (!loc || !loc.IsValid || loc.PlaylistIndex !== plIdx) return;

        const vr = this._plToVRow ? this._plToVRow.get(loc.PlaylistItemIndex) : null;
        if (!vr) return;
        const sy = Math.round(this.y + vr.y - this.scrollY);
        const top = Math.max(this.y, sy);
        const bot = Math.min(this.y + this.h, sy + vr.h);
        if (bot <= top) return; // Not visible in viewport
        const cw = this._contentW();
        const repW = Math.min(cw, S(220));
        const repX = this.x + cw - repW;
        window.RepaintRect(repX, top, repW, bot - top);
    },

    onPlaybackStop() {
        this._resetMarquee();
    },

    _repaintVRow(idx) {
        if (idx < 0 || idx >= this.vrows.length) return;
        const vr = this.vrows[idx];
        const sy = Math.round(this.y + vr.y - this.scrollY);
        const top = Math.max(this.y, sy);
        const bot = Math.min(this.y + this.h, sy + vr.h);
        if (bot > top) {
            window.RepaintRect(this.x, top, this.w, bot - top);
        }
    },

    // --- Mouse & Keyboard Interaction ---
    onMouseMove(x, y, mask) {
        if (this.dragScroll) {
            this._setTrackTip("");
            if (typeof mask === "number" && (mask & MK_LBUTTON) === 0) {
                this.dragScroll = false;
            } else {
                this._stopScrollAnim();
                const { thumbH, trackH } = this._getScrollbarThumb();
                const avail = Math.max(1, trackH - thumbH);
                const dy = y - this.dragScrollStartY;
                const maxScroll = Math.max(0, this.totalH - this.h);
                this.scrollY = this.dragScrollInitY + (dy / avail) * maxScroll;
                this.targetScrollY = this.scrollY;
                this.clampScroll();
                window.RepaintRect(this.x, this.y, this.w, this.h);
                return;
            }
        }

        const needScroll = this.totalH > this.h;
        const overScroll = needScroll && x >= this.x + this.w - this.scrollW;
        if (overScroll !== this.scrollHover) {
            this.scrollHover = overScroll;
            window.RepaintRect(this.x + this.w - this.scrollW - 2, this.y, this.scrollW + 2, this.h);
        }
        if (overScroll) {
            this._setTrackTip("");
            if (this.hoverArtistRow !== -1 || this.hoverGenreRow !== -1) {
                const prevA = this.hoverArtistRow;
                const prevG = this.hoverGenreRow;
                this.hoverArtistRow = -1;
                this.hoverGenreRow = -1;
                this._repaintVRow(prevA);
                if (prevG !== prevA) this._repaintVRow(prevG);
            }
            return;
        }

        const idx = this._findRowAtY(y - this.y + this.scrollY);
        const newArtistRow = this._hitTestArtist(idx, x, y) ? idx : -1;
        const newGenreRow = (newArtistRow === -1 && this._hitTestGenre(idx, x, y)) ? idx : -1;
        if (newArtistRow !== -1 || newGenreRow !== -1) {
            window.SetCursor(IDC_HAND);
        }
        let tipText = "";
        if (!this.scrollTimer && newArtistRow === -1 && newGenreRow === -1) {
            tipText = this._hitTestRatingStar(idx, x);
            if (!tipText) {
                const truncVr = this._hitTestTruncatedTitle(idx, x);
                if (truncVr) tipText = this._formatTrackTooltip(truncVr);
                else tipText = this._hitTestTruncatedAlbum(idx, x, y);
            }
        }
        this._setTrackTip(tipText);
        if (idx !== this.hoverVRow || newArtistRow !== this.hoverArtistRow || newGenreRow !== this.hoverGenreRow) {
            const prev = this.hoverVRow;
            const prevA = this.hoverArtistRow;
            const prevG = this.hoverGenreRow;
            this.hoverVRow = idx;
            this.hoverArtistRow = newArtistRow;
            this.hoverGenreRow = newGenreRow;
            this._repaintVRow(prev);
            if (prevA !== prev) this._repaintVRow(prevA);
            if (prevG !== prev && prevG !== prevA) this._repaintVRow(prevG);
            this._repaintVRow(idx);
        }
    },

    onMouseLeave() {
        this._setTrackTip("");
        if (this.hoverVRow !== -1 || this.hoverArtistRow !== -1 || this.hoverGenreRow !== -1 || this.scrollHover) {
            const prev = this.hoverVRow;
            const prevA = this.hoverArtistRow;
            const prevG = this.hoverGenreRow;
            this.hoverVRow = -1;
            this.hoverArtistRow = -1;
            this.hoverGenreRow = -1;
            const hadScrollHover = this.scrollHover;
            this.scrollHover = false;
            this._repaintVRow(prev);
            if (prevA !== prev) this._repaintVRow(prevA);
            if (prevG !== prev && prevG !== prevA) this._repaintVRow(prevG);
            if (hadScrollHover) {
                window.RepaintRect(this.x + this.w - this.scrollW - 2, this.y, this.scrollW + 2, this.h);
            }
        }
    },

    onMouseLDown(x, y, mask) {
        this._setTrackTip("");
        const plIdx = plman.ActivePlaylist;
        if (plIdx < 0) return;

        // Scrollbar check
        if (this.totalH > this.h && x >= this.x + this.w - this.scrollW) {
            const { thumbY, thumbH } = this._getScrollbarThumb();
            if (y >= thumbY && y <= thumbY + thumbH) {
                this.dragScroll = true;
                this.dragScrollStartY = y;
                this.dragScrollInitY = this.scrollY;
            } else {
                this._stopScrollAnim();
                const ratio = (y - this.y) / Math.max(1, this.h);
                this.scrollY = ratio * Math.max(0, this.totalH - this.h);
                this.targetScrollY = this.scrollY;
                this.clampScroll();
                window.RepaintRect(this.x, this.y, this.w, this.h);
            }
            return;
        }

        const rIdx = this._findRowAtY(y - this.y + this.scrollY);
        if (rIdx < 0) {
            plman.ClearPlaylistSelection(plIdx);
            window.RepaintRect(this.x, this.y, this.w, this.h);
            return;
        }

        const vr = this.vrows[rIdx];
        const ctrl = (mask & MK_CONTROL) !== 0;
        const shift = (mask & MK_SHIFT) !== 0;

        if (vr.type === "group") {
            // Clicking artist or genre link generates/switches to the corresponding Library playlist
            if (this._hitTestArtist(rIdx, x, y)) {
                this._openArtistPlaylist(vr.group);
                return;
            }
            if (this._hitTestGenre(rIdx, x, y)) {
                this._openGenrePlaylist(vr.group);
                return;
            }
            // Clicking right badge toggles group collapse; clicking main header selects entire album
            const innerW = this.totalH > this.h ? this.w - this.scrollW : this.w;
            if (x >= this.x + innerW - S(64)) {
                vr.group.collapsed = !vr.group.collapsed;
                this.collapsedMap[vr.group.key] = vr.group.collapsed;
                this._saveCollapsedState();
                this.relayoutVirtualRows();
                window.RepaintRect(this.x, this.y, this.w, this.h);
                return;
            }
            if (!ctrl) plman.ClearPlaylistSelection(plIdx);
            const indices = [];
            for (let k = vr.group.startPlIndex; k <= vr.group.endPlIndex; k++) indices.push(k);
            plman.SetPlaylistSelection(plIdx, indices, true);
            plman.SetPlaylistFocusItem(plIdx, vr.group.startPlIndex);
            this.anchorPlIndex = vr.group.startPlIndex;
        } else if (vr.type === "disc") {
            if (!ctrl) plman.ClearPlaylistSelection(plIdx);
            const indices = [];
            for (let k = vr.startPlIndex; k <= vr.endPlIndex; k++) indices.push(k);
            plman.SetPlaylistSelection(plIdx, indices, true);
            plman.SetPlaylistFocusItem(plIdx, vr.startPlIndex);
            this.anchorPlIndex = vr.startPlIndex;
        } else if (vr.type === "track") {
            const ti = vr.track.plIndex;
            if (shift && this.anchorPlIndex >= 0) {
                if (!ctrl) plman.ClearPlaylistSelection(plIdx);
                const a = Math.min(this.anchorPlIndex, ti);
                const b = Math.max(this.anchorPlIndex, ti);
                const range = [];
                for (let k = a; k <= b; k++) range.push(k);
                plman.SetPlaylistSelection(plIdx, range, true);
                plman.SetPlaylistFocusItem(plIdx, ti);
            } else if (ctrl) {
                const sel = plman.IsPlaylistItemSelected(plIdx, ti);
                plman.SetPlaylistSelectionSingle(plIdx, ti, !sel);
                plman.SetPlaylistFocusItem(plIdx, ti);
                this.anchorPlIndex = ti;
            } else {
                plman.ClearPlaylistSelection(plIdx);
                plman.SetPlaylistSelectionSingle(plIdx, ti, true);
                plman.SetPlaylistFocusItem(plIdx, ti);
                this.anchorPlIndex = ti;
            }
        }
        window.RepaintRect(this.x, this.y, this.w, this.h);
    },

    onMouseLUp() {
        this.dragScroll = false;
    },

    onMouseLDblClk(x, y) {
        const plIdx = plman.ActivePlaylist;
        if (plIdx < 0) return;
        if (this.totalH > this.h && x >= this.x + this.w - this.scrollW) return;

        const rIdx = this._findRowAtY(y - this.y + this.scrollY);
        if (rIdx < 0) return;
        const vr = this.vrows[rIdx];

        if (vr.type === "group") {
            if (this._hitTestArtist(rIdx, x, y)) return;
            vr.group.collapsed = !vr.group.collapsed;
            this.collapsedMap[vr.group.key] = vr.group.collapsed;
            this._saveCollapsedState();
            this.relayoutVirtualRows();
            window.RepaintRect(this.x, this.y, this.w, this.h);
        } else if (vr.type === "disc") {
            plman.ExecutePlaylistDefaultAction(plIdx, vr.startPlIndex);
        } else if (vr.type === "track") {
            plman.ExecutePlaylistDefaultAction(plIdx, vr.track.plIndex);
        }
    },

    onMouseRUp(x, y) {
        this._setTrackTip("");
        const plIdx = plman.ActivePlaylist;
        if (plIdx < 0) return false;

        const rIdx = this._findRowAtY(y - this.y + this.scrollY);
        if (rIdx >= 0) {
            const vr = this.vrows[rIdx];
            if (vr.type === "track" && !plman.IsPlaylistItemSelected(plIdx, vr.track.plIndex)) {
                plman.ClearPlaylistSelection(plIdx);
                plman.SetPlaylistSelectionSingle(plIdx, vr.track.plIndex, true);
                plman.SetPlaylistFocusItem(plIdx, vr.track.plIndex);
            } else if (vr.type === "group") {
                plman.ClearPlaylistSelection(plIdx);
                const indices = [];
                for (let k = vr.group.startPlIndex; k <= vr.group.endPlIndex; k++) indices.push(k);
                plman.SetPlaylistSelection(plIdx, indices, true);
            } else if (vr.type === "disc") {
                plman.ClearPlaylistSelection(plIdx);
                const indices = [];
                for (let k = vr.startPlIndex; k <= vr.endPlIndex; k++) indices.push(k);
                plman.SetPlaylistSelection(plIdx, indices, true);
                plman.SetPlaylistFocusItem(plIdx, vr.startPlIndex);
            }
            window.RepaintRect(this.x, this.y, this.w, this.h);
        }

        const selItems = plman.GetPlaylistSelectedItems(plIdx);
        const hasSel = !!(selItems && selItems.Count > 0);

        const menu = window.CreatePopupMenu();
        const cmm = fb.CreateContextMenuManager();
        const playingLoc = fb.IsPlaying ? plman.GetPlayingItemLocation() : null;
        const canJumpPlaying = !!(playingLoc && playingLoc.IsValid);

        menu.AppendMenuItem(canJumpPlaying ? MF_STRING : (MF_STRING | MF_GRAYED), 2, "Jump to Playing Track");
        menu.AppendMenuItem(this.autoCollapse ? (MF_STRING | MF_CHECKED) : MF_STRING, 3, "Auto Expand/Collapse Playing Group");

        if (hasSel) {
            menu.AppendMenuSeparator();
            cmm.InitContext(selItems);
            cmm.BuildMenu(menu, 100, -1);
        }

        const ret = menu.TrackPopupMenu(x, y);
        if (ret === 2 && canJumpPlaying) {
            this.jumpToPlayingTrack();
        } else if (ret === 3) {
            this.autoCollapse = !this.autoCollapse;
            window.SetProperty(this.AUTO_COLLAPSE_PROP, this.autoCollapse);
            if (this.autoCollapse && fb.IsPlaying) {
                const loc = plman.GetPlayingItemLocation();
                if (loc && loc.IsValid && loc.PlaylistIndex === plIdx) {
                    for (let g = 0; g < this.groups.length; g++) {
                        const grp = this.groups[g];
                        if (loc.PlaylistItemIndex >= grp.startPlIndex && loc.PlaylistItemIndex <= grp.endPlIndex) {
                            this._lastPlayingGroupKey = grp.key;
                            break;
                        }
                    }
                }
            }
        } else if (ret >= 100 && hasSel) {
            cmm.ExecuteByID(ret - 100);
        }
        return true;
    },

    onMouseWheel(step) {
        this._setTrackTip("");
        const maxS = Math.max(0, this.totalH - this.h);
        this.targetScrollY = Math.max(0, Math.min(maxS, this.targetScrollY - step * this.rowH * 2.8));
        this._startScrollAnim();
    },

    onKeyDown(vkey) {
        const plIdx = plman.ActivePlaylist;
        if (plIdx < 0) return false;
        const count = plman.PlaylistItemCount(plIdx);
        if (count === 0) return false;

        const ctrl = utils.IsKeyPressed(VK_CONTROL);
        if (ctrl && vkey === 0x41) { // Ctrl + A
            const all = [];
            for (let i = 0; i < count; i++) all.push(i);
            plman.SetPlaylistSelection(plIdx, all, true);
            window.RepaintRect(this.x, this.y, this.w, this.h);
            return true;
        }

        if (vkey === VK_DELETE) {
            plman.UndoBackup(plIdx);
            plman.RemovePlaylistSelection(plIdx, false);
            return true;
        }

        let focus = plman.GetPlaylistFocusItemIndex(plIdx);
        if (vkey === VK_RETURN && focus >= 0) {
            plman.ExecutePlaylistDefaultAction(plIdx, focus);
            return true;
        }

        if (vkey === VK_UP || vkey === VK_DOWN || vkey === VK_HOME || vkey === VK_END || vkey === VK_PGUP || vkey === VK_PGDN) {
            const pageRows = Math.max(1, Math.floor(this.h / this.rowH) - 2);
            if (focus < 0) focus = 0;
            else if (vkey === VK_UP) focus = Math.max(0, focus - 1);
            else if (vkey === VK_DOWN) focus = Math.min(count - 1, focus + 1);
            else if (vkey === VK_HOME) focus = 0;
            else if (vkey === VK_END) focus = count - 1;
            else if (vkey === VK_PGUP) focus = Math.max(0, focus - pageRows);
            else if (vkey === VK_PGDN) focus = Math.min(count - 1, focus + pageRows);

            plman.ClearPlaylistSelection(plIdx);
            plman.SetPlaylistSelectionSingle(plIdx, focus, true);
            plman.SetPlaylistFocusItem(plIdx, focus);
            this.anchorPlIndex = focus;
            this.scrollToPlaylistIndex(focus);
            return true;
        }
        return false;
    }
};
