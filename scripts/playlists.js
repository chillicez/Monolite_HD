"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Theme-Drawn Sidebar Playlist Switcher
// Replaces the native CUI Playlist Switcher panel so the sidebar follows 4K UI
// Scaling, matches TracklistView's spacing/hover/active-gradient styling, and
// supports drag-to-reorder, drag-drop tracks, scrollbar & full context menu.
// ============================================================================

const PlaylistSwitcher = {
    x: 0,
    y: 0,
    w: 0,
    h: 0,

    rowH: 26,
    scrollY: 0,
    scrollW: 8,
    hoverIdx: -1,
    dropTargetIdx: -1,

    // Drag-to-reorder state
    _pressIdx: -1,
    _pressY: 0,
    _dragging: false,
    _dragInsertIdx: -1,

    // Scrollbar drag state
    _scrollHover: false,
    _scrollDrag: false,
    _scrollDragStartY: 0,
    _scrollDragInitY: 0,

    init() {
        this.rowH = S(26);
        this.scrollW = S(8);
    },

    setBounds(x, y, w, h) {
        this.x = x;
        this.y = y;
        this.w = Math.max(0, w);
        this.h = Math.max(0, h);
        this.rowH = S(26);
        this.scrollW = S(8);
        this.clampScroll();
    },

    onDpiChanged() {
        this.rowH = S(26);
        this.scrollW = S(8);
        this.clampScroll();
    },

    _totalH() {
        return plman.PlaylistCount * this.rowH;
    },

    _maxScroll() {
        return Math.max(0, this._totalH() - this.h);
    },

    clampScroll() {
        this.scrollY = Math.max(0, Math.min(this._maxScroll(), this.scrollY));
    },

    ensureVisible(idx) {
        if (idx < 0 || idx >= plman.PlaylistCount || this.h <= 0) return;
        const top = idx * this.rowH;
        const bot = top + this.rowH;
        if (top < this.scrollY) this.scrollY = top;
        else if (bot > this.scrollY + this.h) this.scrollY = bot - this.h;
        this.clampScroll();
    },

    repaint() {
        if (this.w > 0 && this.h > 0) {
            window.RepaintRect(this.x, this.y, this.w, this.h);
        }
    },

    _hitTest(x, y) {
        if (x < this.x || x >= this.x + this.w || y < this.y || y >= this.y + this.h) return -1;
        const idx = Math.floor((y - this.y + this.scrollY) / this.rowH);
        return (idx >= 0 && idx < plman.PlaylistCount) ? idx : -1;
    },

    _getScrollbarMetrics() {
        const total = this._totalH();
        if (total <= this.h || this.h <= S(20)) return null;
        const trackX = this.x + this.w - this.scrollW - S(2);
        const trackY = this.y + S(2);
        const trackH = Math.max(S(16), this.h - S(4));
        const thumbH = Math.max(S(24), Math.round(trackH * (this.h / total)));
        const maxScroll = Math.max(1, total - this.h);
        const ratio = this.scrollY / maxScroll;
        const thumbY = trackY + Math.round((trackH - thumbH) * ratio);
        return { trackX, trackY, trackH, thumbY, thumbH, maxScroll };
    },

    _inScrollbar(x, y) {
        const sb = this._getScrollbarMetrics();
        if (!sb) return false;
        return x >= sb.trackX - S(2) && x <= this.x + this.w && y >= this.y && y <= this.y + this.h;
    },

    _isAuto(idx) {
        try { return typeof plman.IsAutoPlaylist === "function" && plman.IsAutoPlaylist(idx); } catch (e) { return false; }
    },

    _isLocked(idx) {
        try { return typeof plman.IsPlaylistLocked === "function" && plman.IsPlaylistLocked(idx); } catch (e) { return false; }
    },

    paint(gr) {
        if (this.w <= 4 || this.h <= 4) return;
        const count = plman.PlaylistCount;
        const active = plman.ActivePlaylist;
        const playing = fb.IsPlaying ? plman.PlayingPlaylist : -1;
        const sb = this._getScrollbarMetrics();
        const rightReserve = sb ? (this.scrollW + S(4)) : 0;
        const rowW = Math.max(0, this.w - rightReserve);

        const fNorm = Fonts.get(12, 0);
        const fBold = Fonts.get(12, 1);
        const fSub = Fonts.get(10, 0);
        const fTag = Fonts.get(9, 1);

        gr.SetTextRenderingHint(5);

        if (count === 0) {
            gr.GdiDrawText("No Playlists", fNorm, COL.grpSub, this.x + S(10), this.y + S(10), Math.max(0, rowW - S(20)), this.rowH, DT_CV);
            return;
        }

        const first = Math.max(0, Math.floor(this.scrollY / this.rowH));
        for (let i = first; i < count; i++) {
            const ry = this.y + i * this.rowH - this.scrollY;
            if (ry >= this.y + this.h) break;
            if (ry + this.rowH <= this.y) continue;

            const isAct = i === active;
            const isPlay = i === playing;
            const isHov = i === this.hoverIdx && !this._scrollDrag;
            const isDrop = i === this.dropTargetIdx;
            const isAuto = this._isAuto(i);

            // Row background: Playing row takes precedence (matches TracklistView charcoal gradient)
            if (isPlay) {
                fillGradV(gr, this.x, ry, rowW, this.rowH, COL.playGradTop, COL.playGradBot);
            } else if (isAct) {
                fillGradV(gr, this.x, ry, rowW, this.rowH, COL.selGradTop, COL.selGradBot);
            } else if (isDrop) {
                gr.FillSolidRect(this.x, ry, rowW, this.rowH, RGBA(147, 170, 50, 55));
                gr.DrawRect(this.x + S1(1), ry, Math.max(0, rowW - S1(2)), this.rowH - S1(1), S1(1), COL.accent);
            } else if (isHov) {
                gr.FillSolidRect(this.x, ry, rowW, this.rowH, COL.rowHover);
            }

            // Right-side track count + optional Autoplaylist badge (dark text on light-gray pill)
            const itemCount = plman.PlaylistItemCount(i);
            const cntStr = String(itemCount);
            const cntW = gr.CalcTextWidth(cntStr, fSub) + S(6);
            const rightPad = S(8);
            const cntX = this.x + rowW - rightPad - cntW;
            const cntCol = isPlay ? COL.playSubText : (isAct ? COL.selSubText : COL.grpSub);
            gr.GdiDrawText(cntStr, fSub, cntCol, cntX, ry, cntW, this.rowH, DT_RV);

            let badgeReserve = rightPad + cntW + S(4);
            if (isAuto) {
                const bW = S(16);
                const bH = S(14);
                const bX = cntX - bW - S(2);
                const bY = ry + Math.round((this.rowH - bH) / 2);
                if (bX > this.x + S(32)) {
                    gr.FillRoundRect(bX, bY, bW, bH, S(3), S(3), RGB(226, 228, 232));
                    gr.GdiDrawText("A", fTag, COL.badgeNormal, bX, bY, bW, bH, DT_CV);
                    badgeReserve += bW + S(4);
                }
            }

            // Left play indicator (always olive-green COL.badgePlaying, matching TracklistView) + playlist name
            let textX = this.x + S(10);
            if (isPlay) {
                const triW = S(10);
                gr.GdiDrawText("\u25B6", fSub, COL.badgePlaying, textX, ry, triW, this.rowH, DT_LV);
                textX += triW + S(3);
            }
            const name = plman.GetPlaylistName(i);
            const textW = Math.max(S(20), this.x + rowW - textX - badgeReserve);
            const textCol = isPlay ? COL.playText : (isAct ? COL.selText : COL.rowText);
            gr.GdiDrawText(name, (isPlay || isAct) ? fBold : fNorm, textCol, textX, ry, textW, this.rowH, DT_LV);
        }

        // Drag-to-reorder insertion line
        if (this._dragging && this._dragInsertIdx >= 0) {
            const lineY = Math.max(this.y, Math.min(this.y + this.h - S(2), this.y + this._dragInsertIdx * this.rowH - this.scrollY));
            gr.FillSolidRect(this.x + S(4), lineY - S1(1), Math.max(0, rowW - S(8)), S(2), COL.accent);
        }

        // Slim theme scrollbar
        if (sb) {
            const activeSb = this._scrollHover || this._scrollDrag;
            const thumbCol = activeSb ? COL.scrollThumbHover : COL.scrollThumb;
            gr.FillRoundRect(sb.trackX, sb.thumbY, this.scrollW, sb.thumbH, S(3), S(3), thumbCol);
        }
    },

    onMouseMove(x, y) {
        if (this._scrollDrag) {
            const sb = this._getScrollbarMetrics();
            if (sb) {
                const dy = y - this._scrollDragStartY;
                const avail = Math.max(1, sb.trackH - sb.thumbH);
                this.scrollY = Math.max(0, Math.min(sb.maxScroll, this._scrollDragInitY + (dy / avail) * sb.maxScroll));
                this.repaint();
            }
            return;
        }

        if (this._pressIdx >= 0) {
            if (!this._dragging && Math.abs(y - this._pressY) >= S(6)) {
                this._dragging = true;
            }
            if (this._dragging) {
                window.SetCursor(IDC_HAND);
                const raw = Math.round((y - this.y + this.scrollY) / this.rowH);
                const clamped = Math.max(0, Math.min(plman.PlaylistCount, raw));
                if (clamped !== this._dragInsertIdx) {
                    this._dragInsertIdx = clamped;
                    this.repaint();
                }
                return;
            }
        }

        const overSb = this._inScrollbar(x, y);
        const idx = overSb ? -1 : this._hitTest(x, y);
        window.SetCursor(overSb || idx >= 0 ? IDC_HAND : IDC_ARROW);

        let changed = false;
        if (overSb !== this._scrollHover) {
            this._scrollHover = overSb;
            changed = true;
        }
        if (idx !== this.hoverIdx) {
            this.hoverIdx = idx;
            changed = true;
            if (idx >= 0 && typeof Shell !== "undefined" && Shell._setTip) {
                const nm = plman.GetPlaylistName(idx);
                const cnt = plman.PlaylistItemCount(idx);
                const autoStr = this._isAuto(idx) ? " [Auto]" : "";
                Shell._setTip(`${nm}${autoStr} (${cnt})`);
            } else if (typeof Shell !== "undefined" && Shell._setTip) {
                Shell._setTip("");
            }
        }
        if (changed) this.repaint();
    },

    onMouseLeave() {
        if (this._scrollDrag || this._dragging) return;
        let changed = false;
        if (this.hoverIdx !== -1) {
            this.hoverIdx = -1;
            changed = true;
        }
        if (this._scrollHover) {
            this._scrollHover = false;
            changed = true;
        }
        if (changed) this.repaint();
    },

    onMouseLDown(x, y) {
        const sb = this._getScrollbarMetrics();
        if (sb && this._inScrollbar(x, y)) {
            if (y >= sb.thumbY && y <= sb.thumbY + sb.thumbH) {
                this._scrollDrag = true;
                this._scrollDragStartY = y;
                this._scrollDragInitY = this.scrollY;
            } else {
                const ratio = Math.max(0, Math.min(1, (y - sb.trackY - sb.thumbH / 2) / Math.max(1, sb.trackH - sb.thumbH)));
                this.scrollY = ratio * sb.maxScroll;
                this.clampScroll();
            }
            this.repaint();
            return true;
        }

        const idx = this._hitTest(x, y);
        if (idx >= 0) {
            this._pressIdx = idx;
            this._pressY = y;
            this._dragging = false;
            this._dragInsertIdx = -1;
            return true;
        }
        return false;
    },

    onMouseLUp(x, y) {
        if (this._scrollDrag) {
            this._scrollDrag = false;
            this.repaint();
            return true;
        }
        if (this._pressIdx >= 0) {
            const from = this._pressIdx;
            const wasDrag = this._dragging;
            const insertAt = this._dragInsertIdx;
            this._pressIdx = -1;
            this._dragging = false;
            this._dragInsertIdx = -1;

            if (wasDrag && insertAt >= 0) {
                let target = insertAt > from ? insertAt - 1 : insertAt;
                target = Math.max(0, Math.min(plman.PlaylistCount - 1, target));
                if (target !== from) {
                    try {
                        plman.MovePlaylist(from, target);
                    } catch (e) {}
                }
                this.repaint();
                return true;
            }

            const idx = this._hitTest(x, y);
            if (idx >= 0 && idx < plman.PlaylistCount) {
                plman.ActivePlaylist = idx;
                if (typeof Shell !== "undefined" && Shell.activeTab !== "tracklist") {
                    Shell.switchTab("tracklist");
                }
                window.Repaint();
            }
            return true;
        }
        return false;
    },

    onMouseLDblClk(x, y) {
        const idx = this._hitTest(x, y);
        if (idx >= 0 && idx < plman.PlaylistCount) {
            plman.ActivePlaylist = idx;
            if (plman.PlaylistItemCount(idx) > 0) {
                plman.ExecutePlaylistDefaultAction(idx, 0);
            }
            if (typeof Shell !== "undefined" && Shell.activeTab !== "tracklist") {
                Shell.switchTab("tracklist");
            }
            window.Repaint();
            return true;
        }
        return false;
    },

    onMouseWheel(step) {
        this.scrollY -= step * this.rowH * 3;
        this.clampScroll();
        this.repaint();
    },

    onDragOver(x, y) {
        const idx = this._hitTest(x, y);
        if (idx !== this.dropTargetIdx) {
            this.dropTargetIdx = idx;
            this.repaint();
        }
        return idx;
    },

    onDragLeave() {
        if (this.dropTargetIdx !== -1) {
            this.dropTargetIdx = -1;
            this.repaint();
        }
    },

    onMouseRUp(x, y) {
        const idx = this._hitTest(x, y);
        const menu = window.CreatePopupMenu();

        if (idx >= 0 && idx < plman.PlaylistCount) {
            const isAuto = this._isAuto(idx);
            const isLocked = this._isLocked(idx);
            const itemCount = plman.PlaylistItemCount(idx);

            menu.AppendMenuItem(itemCount > 0 ? MF_STRING : (MF_STRING | MF_GRAYED), 1, "Play");
            menu.AppendMenuSeparator();
            menu.AppendMenuItem(MF_STRING, 2, "New Playlist...");
            menu.AppendMenuItem(MF_STRING, 3, "Rename Playlist...");
            menu.AppendMenuItem(MF_STRING, 4, "Duplicate Playlist");
            menu.AppendMenuSeparator();
            if (isAuto) {
                menu.AppendMenuItem(MF_STRING, 5, "Autoplaylist Properties...");
            }
            if (!isLocked) {
                menu.AppendMenuItem(itemCount > 0 ? MF_STRING : (MF_STRING | MF_GRAYED), 6, "Clear Playlist");
            }
            menu.AppendMenuItem(MF_STRING, 7, "Remove Playlist");
            if (plman.PlaylistCount > 1) {
                menu.AppendMenuSeparator();
                menu.AppendMenuItem(idx > 0 ? MF_STRING : (MF_STRING | MF_GRAYED), 8, "Move Up");
                menu.AppendMenuItem(idx < plman.PlaylistCount - 1 ? MF_STRING : (MF_STRING | MF_GRAYED), 9, "Move Down");
            }
        } else {
            menu.AppendMenuItem(MF_STRING, 2, "New Playlist...");
        }

        const ret = menu.TrackPopupMenu(x, y);
        if (!ret) return true;

        if (ret === 1 && idx >= 0) {
            plman.ActivePlaylist = idx;
            if (plman.PlaylistItemCount(idx) > 0) {
                plman.ExecutePlaylistDefaultAction(idx, 0);
            }
            if (typeof Shell !== "undefined" && Shell.activeTab !== "tracklist") {
                Shell.switchTab("tracklist");
            }
        } else if (ret === 2) {
            let nm = "";
            try {
                nm = utils.InputBox(window.ID, "Enter new playlist name:", "New Playlist", "New Playlist", true);
            } catch (e) {
                return true;
            }
            if (nm && nm.trim()) {
                const insertPos = idx >= 0 ? idx + 1 : plman.PlaylistCount;
                const pIdx = plman.CreatePlaylist(insertPos, nm.trim());
                plman.ActivePlaylist = pIdx;
                this.ensureVisible(pIdx);
            }
        } else if (ret === 3 && idx >= 0) {
            const cur = plman.GetPlaylistName(idx);
            let nm = "";
            try {
                nm = utils.InputBox(window.ID, "Rename playlist:", "Rename Playlist", cur, true);
            } catch (e) {
                return true;
            }
            if (nm && nm.trim() && nm.trim() !== cur) {
                plman.RenamePlaylist(idx, nm.trim());
            }
        } else if (ret === 4 && idx >= 0) {
            const cur = plman.GetPlaylistName(idx);
            const items = plman.GetPlaylistItems(idx);
            const pIdx = plman.CreatePlaylist(idx + 1, cur + " (Copy)");
            if (items && items.Count > 0) {
                plman.InsertPlaylistItems(pIdx, 0, items, false);
            }
            plman.ActivePlaylist = pIdx;
            this.ensureVisible(pIdx);
        } else if (ret === 5 && idx >= 0) {
            try { plman.ShowAutoPlaylistUI(idx); } catch (e) {}
        } else if (ret === 6 && idx >= 0) {
            plman.UndoBackup(idx);
            plman.ClearPlaylist(idx);
        } else if (ret === 7 && idx >= 0) {
            if (typeof plman.RemovePlaylistSwitch === "function") {
                plman.RemovePlaylistSwitch(idx);
            } else {
                plman.RemovePlaylist(idx);
            }
        } else if (ret === 8 && idx > 0) {
            plman.MovePlaylist(idx, idx - 1);
            this.ensureVisible(idx - 1);
        } else if (ret === 9 && idx >= 0 && idx < plman.PlaylistCount - 1) {
            plman.MovePlaylist(idx, idx + 1);
            this.ensureVisible(idx + 1);
        }
        window.Repaint();
        return true;
    }
};
