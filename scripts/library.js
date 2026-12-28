"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Built-in Media Library Tree View
// Fast hierarchical browser over fb.GetLibraryItems() with 4 view modes,
// instant keyword filtering, double-click send-to-tracklist & context menu.
// ============================================================================

const LibraryView = {
    x: 0,
    y: 0,
    w: 0,
    h: 0,

    loaded: false,
    viewMode: window.GetProperty("MonoLite.LibraryMode", 0), // 0: Artist/Album, 1: Album, 2: Genre, 3: Folder
    filterText: "",
    filterError: "",

    rootNodes: [],
    flatRows: [], // { node, depth }
    expandedSet: new Set(),
    selectedRow: -1,
    hoverRow: -1,
    scrollY: 0,
    barH: 34,
    rowH: 26,
    _modeBtnRects: [],

    modeNames: ["按艺人 / 专辑", "按专辑", "按流派 / 艺人", "按文件夹目录"],

    tfLib: fb.TitleFormat(
        "$if2(%album artist%,$if2(%artist%,Unknown Artist))'||~||'" +
        "$if2(%album%,Unknown Album)'||~||'" +
        "$if2(%date%,)'||~||'" +
        "$if2(%genre%,Unknown Genre)'||~||'" +
        "$if2(%discnumber%,)'||~||'" +
        "$if2(%tracknumber%,)'||~||'" +
        "$if2(%title%,%filename%)'||~||'" +
        "$directory_path(%path%)"
    ),

    init() {
        this.barH = S(34);
        this.rowH = S(26);
    },

    setBounds(x, y, w, h) {
        this.x = x;
        this.y = y;
        this.w = Math.max(0, w);
        this.h = Math.max(0, h);
        this.barH = S(34);
        this.rowH = S(26);
        this.clampScroll();
    },

    invalidate() {
        this.loaded = false;
    },

    ensureLoaded() {
        if (!this.loaded) {
            this.buildTree();
        }
    },

    buildTree() {
        this.loaded = true;
        this.rootNodes = [];
        this.filterError = "";

        let libItems = fb.GetLibraryItems();
        if (!libItems || libItems.Count === 0) {
            this.flatRows = [];
            return;
        }

        if (this.filterText) {
            try {
                const q = this.filterText.indexOf(" HAS ") >= 0 || this.filterText.indexOf("%") >= 0
                    ? this.filterText
                    : `%artist% HAS "${this.filterText.replace(/"/g, "")}" OR %album% HAS "${this.filterText.replace(/"/g, "")}" OR %title% HAS "${this.filterText.replace(/"/g, "")}" OR %album artist% HAS "${this.filterText.replace(/"/g, "")}"`;
                libItems = fb.GetQueryItems(libItems, q);
            } catch (e) {
                const safeTerm = this.filterText.replace(/"/g, "").trim();
                let fallbackOk = false;
                if (safeTerm) {
                    try {
                        libItems = fb.GetQueryItems(libItems, `%artist% HAS "${safeTerm}" OR %album% HAS "${safeTerm}" OR %title% HAS "${safeTerm}" OR %album artist% HAS "${safeTerm}"`);
                        fallbackOk = true;
                    } catch (e2) {}
                }
                if (!fallbackOk) {
                    this.filterError = "筛选查询语法无效";
                    this.flatRows = [];
                    return;
                }
            }
        }

        const count = libItems ? libItems.Count : 0;
        if (count === 0) {
            this.flatRows = [];
            return;
        }

        const lines = this.tfLib.EvalWithMetadbs(libItems);
        const rootMap = new Map();

        const getChild = (map, parentKey, label) => {
            const key = parentKey + "/" + label;
            let node = map.get(label);
            if (!node) {
                node = {
                    key: key,
                    label: label,
                    childrenMap: new Map(),
                    children: [],
                    indices: []
                };
                map.set(label, node);
            }
            return node;
        };

        for (let i = 0; i < count; i++) {
            const p = (lines[i] || "").split("||~||");
            const artist = p[0] || "Unknown Artist";
            const album = p[1] || "Unknown Album";
            const date = p[2] || "";
            const genre = p[3] || "Unknown Genre";
            const disc = p[4] ? `${p[4]}.` : "";
            const trkNum = p[5] ? `${disc}${p[5]}. ` : "";
            const title = `${trkNum}${p[6] || ""}`;
            const dir = p[7] || "";
            const albLabel = date ? `[${date}] ${album}` : album;

            let levels = [];
            if (this.viewMode === 0) {
                levels = [artist, albLabel, title];
            } else if (this.viewMode === 1) {
                levels = [`${album} \u2014 ${artist}`, title];
            } else if (this.viewMode === 2) {
                levels = [genre, artist, albLabel, title];
            } else {
                const segs = dir.split("\\").filter(Boolean);
                const folderTail = segs.length >= 2 ? `${segs[segs.length - 2]}\\${segs[segs.length - 1]}` : dir;
                levels = [folderTail || "Root", title];
            }

            let curMap = rootMap;
            let pathKey = "M" + this.viewMode;
            for (let d = 0; d < levels.length; d++) {
                const node = getChild(curMap, pathKey, levels[d]);
                node.indices.push(i);
                pathKey = node.key;
                curMap = node.childrenMap;
            }
        }

        const finalize = (map) => {
            const arr = Array.from(map.values());
            arr.sort((a, b) => a.label.localeCompare(b.label, "zh-CN", { numeric: true, sensitivity: "base" }));
            for (let i = 0; i < arr.length; i++) {
                if (arr[i].childrenMap.size > 0) {
                    arr[i].children = finalize(arr[i].childrenMap);
                }
                delete arr[i].childrenMap;
            }
            return arr;
        };

        this._libSnapshot = libItems;
        this.rootNodes = finalize(rootMap);
        this.flattenVisible();
    },

    flattenVisible() {
        this.flatRows = [];
        const walk = (nodes, depth) => {
            for (let i = 0; i < nodes.length; i++) {
                const n = nodes[i];
                this.flatRows.push({ node: n, depth: depth });
                if (n.children.length > 0 && this.expandedSet.has(n.key)) {
                    walk(n.children, depth + 1);
                }
            }
        };
        walk(this.rootNodes, 0);
        this.clampScroll();
    },

    clampScroll() {
        const listH = Math.max(0, this.h - this.barH);
        const maxS = Math.max(0, this.flatRows.length * this.rowH - listH);
        this.scrollY = Math.max(0, Math.min(maxS, this.scrollY));
    },

    _getNodeHandleList(node) {
        if (!this._libSnapshot) return null;
        const list = fb.CreateHandleList();
        for (let i = 0; i < node.indices.length; i++) {
            const idx = node.indices[i];
            if (idx >= 0 && idx < this._libSnapshot.Count) {
                list.Add(this._libSnapshot[idx]);
            }
        }
        return list;
    },

    sendNodeToPlaylist(node, autoPlay = false) {
        const handles = this._getNodeHandleList(node);
        if (!handles || handles.Count === 0) return;
        const plIdx = plman.FindOrCreatePlaylist("Library Viewer Selection", false);
        plman.UndoBackup(plIdx);
        plman.ClearPlaylist(plIdx);
        plman.InsertPlaylistItems(plIdx, 0, handles, false);
        plman.ActivePlaylist = plIdx;
        if (autoPlay) {
            plman.ExecutePlaylistDefaultAction(plIdx, 0);
        }
    },

    paint(gr) {
        if (this.w <= 10 || this.h <= 10) return;
        this.ensureLoaded();

        gr.FillSolidRect(this.x, this.y, this.w, this.h, COL.white);
        gr.SetTextRenderingHint(5);

        // 1. Sub-Toolbar: View Mode Switcher + Filter Button + Expand/Collapse All
        const by = this.y;
        gr.FillSolidRect(this.x, by, this.w, this.barH, COL.bgAlt);
        const lw = S1(1);
        gr.FillSolidRect(this.x, by + this.barH - lw, this.w, lw, COL.topBorder);

        const fBtn = Fonts.get(11, 1);
        const fNorm = Fonts.get(12, 0);

        let bx = this.x + S(10);
        this._modeBtnRects = [];
        for (let m = 0; m < this.modeNames.length; m++) {
            const label = this.modeNames[m];
            const bw = gr.CalcTextWidth(label, fBtn) + S(20);
            const bh = S(22);
            const bt = by + Math.round((this.barH - bh) / 2);
            const act = this.viewMode === m;
            this._modeBtnRects.push({ x1: bx, x2: bx + bw, mode: m });
            gr.FillRoundRect(bx, bt, bw, bh, S(4), S(4), act ? COL.badgePlaying : COL.white);
            if (!act) gr.DrawRoundRect(bx, bt, bw, bh, S(4), S(4), 1, COL.topBorder);
            gr.GdiDrawText(label, fBtn, act ? COL.white : COL.grpTitle, bx, bt, bw, bh, DT_CV);
            bx += bw + S(8);
        }

        // Right filter badge
        const filterLabel = this.filterError
            ? `筛选出错: ${this.filterText}`
            : (this.filterText ? `筛选: ${this.filterText} (点击清除/修改)` : "筛选媒体库...");
        const filterCol = this.filterError ? RGB(200, 50, 50) : (this.filterText ? COL.badgePlaying : COL.grpSub);
        const filterBorder = this.filterError ? RGB(200, 50, 50) : (this.filterText ? COL.badgePlaying : COL.topBorder);
        const fw = Math.min(S(240), gr.CalcTextWidth(filterLabel, fNorm) + S(22));
        const fx = this.x + this.w - fw - S(12);
        const fy = by + Math.round((this.barH - S(22)) / 2);
        if (fx > bx + S(8)) {
            gr.FillRoundRect(fx, fy, fw, S(22), S(4), S(4), COL.white);
            gr.DrawRoundRect(fx, fy, fw, S(22), S(4), S(4), 1, filterBorder);
            gr.GdiDrawText(filterLabel, fNorm, filterCol, fx + S(8), fy, fw - S(14), S(22), DT_LV);
        }

        // 2. Tree Rows
        const listTop = this.y + this.barH;
        const listH = this.h - this.barH;
        if (this.flatRows.length === 0) {
            const emptyMsg = this.filterError
                ? `${this.filterError}：「${this.filterText}」（点击右上角筛选框修改或清空）`
                : "媒体库为空或无匹配项（可在 File -> Preferences -> Media Library 中配置音乐目录）";
            gr.GdiDrawText(emptyMsg, fNorm, this.filterError ? RGB(190, 50, 50) : COL.grpSub, this.x + S(20), listTop, this.w - S(40), listH, DT_CV);
            return;
        }

        const first = Math.max(0, Math.floor(this.scrollY / this.rowH));
        for (let i = first; i < this.flatRows.length; i++) {
            const ry = listTop + i * this.rowH - this.scrollY;
            if (ry >= this.y + this.h) break;
            if (ry + this.rowH <= listTop) continue;

            const item = this.flatRows[i];
            const isSel = i === this.selectedRow;
            const isHov = i === this.hoverRow;

            if (isSel) {
                fillGradV(gr, this.x, ry, this.w, this.rowH, COL.selGradTop, COL.selGradBot);
            } else if (isHov) {
                gr.FillSolidRect(this.x, ry, this.w, this.rowH, COL.rowHover);
            }

            const indent = this.x + S(14) + item.depth * S(20);
            const hasChildren = item.node.children.length > 0;
            const exp = hasChildren && this.expandedSet.has(item.node.key);
            const chevron = hasChildren ? (exp ? "\u25BE " : "\u25B8 ") : "\u2022 ";
            const tc = isSel ? COL.white : COL.rowText;
            const cc = isSel ? COL.selSubText : COL.grpSub;

            const cntStr = hasChildren ? `(${item.node.indices.length})` : "";
            const cntW = cntStr ? gr.CalcTextWidth(cntStr, fNorm) + S(16) : 0;

            gr.GdiDrawText(chevron + item.node.label, fNorm, tc, indent, ry, Math.max(S(40), this.x + this.w - indent - cntW - S(16)), this.rowH, DT_LV);
            if (cntStr) {
                gr.GdiDrawText(cntStr, fNorm, cc, this.x + this.w - cntW - S(14), ry, cntW, this.rowH, DT_RV);
            }
        }
    },

    onMouseMove(x, y) {
        if (y < this.y + this.barH) {
            if (this.hoverRow !== -1) {
                this.hoverRow = -1;
                window.RepaintRect(this.x, this.y, this.w, this.h);
            }
            return;
        }
        const idx = Math.floor((y - (this.y + this.barH) + this.scrollY) / this.rowH);
        const valid = (idx >= 0 && idx < this.flatRows.length) ? idx : -1;
        if (valid !== this.hoverRow) {
            this.hoverRow = valid;
            window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
        }
    },

    onMouseLDown(x, y) {
        // Sub-toolbar click
        if (y < this.y + this.barH) {
            for (let i = 0; i < this._modeBtnRects.length; i++) {
                const r = this._modeBtnRects[i];
                if (x >= r.x1 && x <= r.x2) {
                    if (this.viewMode !== r.mode) {
                        this.viewMode = r.mode;
                        window.SetProperty("MonoLite.LibraryMode", r.mode);
                        this.scrollY = 0;
                        this.buildTree();
                        window.RepaintRect(this.x, this.y, this.w, this.h);
                    }
                    return;
                }
            }

            if (x >= this.x + this.w - S(255)) {
                try {
                    const q = utils.InputBox(window.ID, "输入艺人/专辑/歌名关键词或 foobar2000 查询语法（留空点击确定则清除筛选）：", "筛选媒体库", this.filterText, false);
                    if (q !== undefined && q !== null) {
                        this.filterText = q.trim();
                        this.scrollY = 0;
                        this.buildTree();
                        window.RepaintRect(this.x, this.y, this.w, this.h);
                    }
                } catch (e) {}
            }
            return;
        }

        // Tree row click: select row; clicking chevron toggles folder expand (double-click sends & plays)
        const idx = Math.floor((y - (this.y + this.barH) + this.scrollY) / this.rowH);
        if (idx >= 0 && idx < this.flatRows.length) {
            this.selectedRow = idx;
            const item = this.flatRows[idx];
            const indent = this.x + S(14) + item.depth * S(20);
            if (item.node.children.length > 0 && x <= indent + S(24)) {
                if (this.expandedSet.has(item.node.key)) this.expandedSet.delete(item.node.key);
                else this.expandedSet.add(item.node.key);
                this.flattenVisible();
            }
            window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
        }
    },

    onMouseLUp() {},

    onMouseLDblClk(x, y) {
        if (y < this.y + this.barH) return;
        const idx = Math.floor((y - (this.y + this.barH) + this.scrollY) / this.rowH);
        if (idx >= 0 && idx < this.flatRows.length) {
            const item = this.flatRows[idx];
            if (item.node.children.length > 0) {
                if (this.expandedSet.has(item.node.key)) this.expandedSet.delete(item.node.key);
                else this.expandedSet.add(item.node.key);
                this.flattenVisible();
                window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
            } else {
                this.sendNodeToPlaylist(item.node, true);
            }
        }
    },

    onMouseRUp(x, y) {
        const idx = y >= this.y + this.barH ? Math.floor((y - (this.y + this.barH) + this.scrollY) / this.rowH) : -1;
        const item = (idx >= 0 && idx < this.flatRows.length) ? this.flatRows[idx] : null;
        if (item) this.selectedRow = idx;

        const menu = window.CreatePopupMenu();
        const cmm = fb.CreateContextMenuManager();
        let handles = null;

        if (item) {
            handles = this._getNodeHandleList(item.node);
            menu.AppendMenuItem(MF_STRING, 1, "Send to Tracklist && Play");
            menu.AppendMenuItem(MF_STRING, 2, "Send to New Playlist");
            menu.AppendMenuItem(MF_STRING, 3, "Add to Active Playlist");
            menu.AppendMenuSeparator();
            if (handles && handles.Count > 0) {
                cmm.InitContext(handles);
                cmm.BuildMenu(menu, 100, -1);
                menu.AppendMenuSeparator();
            }
        }
        menu.AppendMenuItem(MF_STRING, 10, "Collapse All Nodes");
        menu.AppendMenuItem(MF_STRING, 11, "Reload Media Library");

        const ret = menu.TrackPopupMenu(x, y);
        if (ret === 1 && item) {
            this.sendNodeToPlaylist(item.node, true);
            Shell.switchTab("tracklist");
        } else if (ret === 2 && item && handles) {
            const pIdx = plman.CreatePlaylist(plman.PlaylistCount, item.node.label);
            plman.InsertPlaylistItems(pIdx, 0, handles, false);
            plman.ActivePlaylist = pIdx;
            Shell.switchTab("tracklist");
        } else if (ret === 3 && handles && plman.ActivePlaylist >= 0) {
            const pIdx = plman.ActivePlaylist;
            plman.UndoBackup(pIdx);
            plman.InsertPlaylistItems(pIdx, plman.PlaylistItemCount(pIdx), handles, false);
        } else if (ret === 10) {
            this.expandedSet.clear();
            this.scrollY = 0;
            this.flattenVisible();
            window.Repaint();
        } else if (ret === 11) {
            this.buildTree();
            window.Repaint();
        } else if (ret >= 100) {
            cmm.ExecuteByID(ret - 100);
        }
        return true;
    },

    onMouseWheel(step) {
        this.scrollY -= step * this.rowH * 3;
        this.clampScroll();
        window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
    },

    onKeyDown(vkey) {
        if (vkey === VK_RETURN && this.selectedRow >= 0 && this.selectedRow < this.flatRows.length) {
            this.sendNodeToPlaylist(this.flatRows[this.selectedRow].node, true);
            Shell.switchTab("tracklist");
        }
    }
};
