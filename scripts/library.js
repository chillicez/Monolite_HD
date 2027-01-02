"use strict";

// Cached collator for fast Chinese/numeric sorting across large libraries
const _libCollator = (typeof Intl !== "undefined" && typeof Intl.Collator === "function")
    ? new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" })
    : null;
function _libCompare(a, b) {
    return _libCollator
        ? _libCollator.compare(a, b)
        : a.localeCompare(b, "zh-CN", { numeric: true, sensitivity: "base" });
}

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

    // Inline filter editor state (supports CJK/Japanese IME + Spacebar capture)
    filterEditing: false,
    filterEditText: "",
    filterCaretPos: 0,
    filterSelStart: 0,
    filterSelEnd: 0,
    filterCaretVisible: true,
    _filterCaretTimer: null,
    filterImeActive: false,
    filterImeText: "",
    filterImeCursor: 0,
    _filterLastImeTime: 0,
    _filterLastCharTime: 0,
    _filterEnterTimer: null,
    _filterImePosKey: "",
    _filterRect: { x: 0, y: 0, w: 0, h: 0 },
    _filterTextRect: { x: 0, y: 0, w: 0, h: 0 },
    _filterClearRect: { x: 0, y: 0, w: 0, h: 0 },
    _filterHover: false,
    _filterClearHover: false,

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
        this._loadExpanded();
    },

    _EXPANDED_PROP: "MonoLite.LibraryExpanded",

    _loadExpanded() {
        try {
            const raw = window.GetProperty(this._EXPANDED_PROP, "");
            if (!raw) return;
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
                this.expandedSet = new Set(arr.filter((k) => typeof k === "string"));
            }
        } catch (e) {}
    },

    _saveExpanded() {
        try {
            const arr = Array.from(this.expandedSet);
            const trimmed = arr.length > 500 ? arr.slice(arr.length - 500) : arr;
            window.SetProperty(this._EXPANDED_PROP, trimmed.length ? JSON.stringify(trimmed) : "");
        } catch (e) {}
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
        this._libSnapshot = null;
        this._trackSortKeys = null;
        this.rootNodes = [];
        this.flatRows = [];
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
                    : `%artist% HAS "${this.filterText.replace(/"/g, "")}" OR %album% HAS "${this.filterText.replace(/"/g, "")}" OR %title% HAS "${this.filterText.replace(/"/g, "")}" OR %album artist% HAS "${this.filterText.replace(/"/g, "")}" OR %path% HAS "${this.filterText.replace(/"/g, "")}"`;
                libItems = fb.GetQueryItems(libItems, q);
            } catch (e) {
                const safeTerm = this.filterText.replace(/"/g, "").trim();
                let fallbackOk = false;
                if (safeTerm) {
                    try {
                        libItems = fb.GetQueryItems(libItems, `%artist% HAS "${safeTerm}" OR %album% HAS "${safeTerm}" OR %title% HAS "${safeTerm}" OR %album artist% HAS "${safeTerm}" OR %path% HAS "${safeTerm}"`);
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

        const getChild = (map, parentKey, label, isLeaf) => {
            const mapKey = (isLeaf ? "F:" : "D:") + label;
            const key = parentKey + "/" + mapKey;
            let node = map.get(mapKey);
            if (!node) {
                node = {
                    key: key,
                    label: label,
                    childrenMap: new Map(),
                    children: [],
                    indices: []
                };
                map.set(mapKey, node);
            }
            return node;
        };

        // For Folder mode (viewMode === 3): discover foobar2000 Media Library root directories
        // lazily via fb.GetLibraryRelativePath() (called at most once per root folder).
        const knownRoots = []; // { label, rootLower, prefixLower }
        const failedDirs = new Set();
        const hasRelPathApi = typeof fb.GetLibraryRelativePath === "function";

        const normalizeDir = (d) => {
            const s = String(d || "").replace(/\//g, "\\").trim();
            if (!s) return "";
            return /^[a-zA-Z]:\\$/.test(s) ? s : s.replace(/\\+$/, "");
        };

        const addRoot = (rootRaw) => {
            const label = normalizeDir(rootRaw);
            if (!label) return null;
            const rootLower = label.toLowerCase();
            for (let r = 0; r < knownRoots.length; r++) {
                if (knownRoots[r].rootLower === rootLower) return knownRoots[r];
            }
            const entry = {
                label: label,
                rootLower: rootLower,
                prefixLower: (label.endsWith("\\") ? label : label + "\\").toLowerCase()
            };
            knownRoots.push(entry);
            knownRoots.sort((a, b) => b.prefixLower.length - a.prefixLower.length);
            return entry;
        };

        const matchRoot = (dirClean, dirLower) => {
            for (let r = 0; r < knownRoots.length; r++) {
                const rt = knownRoots[r];
                if (dirLower === rt.rootLower) {
                    return [rt.label];
                }
                if (dirLower.startsWith(rt.prefixLower)) {
                    const rel = dirClean.slice(rt.prefixLower.length);
                    const sub = rel ? rel.split("\\").filter(Boolean) : [];
                    return [rt.label].concat(sub);
                }
            }
            return null;
        };

        const resolveFolderLevels = (dir, itemIdx) => {
            const dirClean = normalizeDir(dir);
            if (!dirClean) return ["Root"];
            const dirLower = dirClean.toLowerCase();

            let matched = matchRoot(dirClean, dirLower);
            if (matched) return matched;

            if (hasRelPathApi && !failedDirs.has(dirLower)) {
                try {
                    const handle = libItems[itemIdx];
                    const rel = handle ? String(fb.GetLibraryRelativePath(handle) || "").replace(/\//g, "\\").replace(/^\\+/, "") : "";
                    const full = handle ? String(handle.Path || "").replace(/\//g, "\\") : "";
                    if (rel && full && full.length > rel.length && full.toLowerCase().endsWith(rel.toLowerCase())) {
                        const rootPart = full.slice(0, full.length - rel.length);
                        if (addRoot(rootPart)) {
                            matched = matchRoot(dirClean, dirLower);
                            if (matched) return matched;
                        }
                    }
                } catch (e) {}
                failedDirs.add(dirLower);
            }

            // Fallback (e.g. archive/virtual path or non-library handle): split full path into segments
            if (dirClean.startsWith("\\\\")) {
                const parts = dirClean.slice(2).split("\\").filter(Boolean);
                if (parts.length >= 2) {
                    return [`\\\\${parts[0]}\\${parts[1]}`].concat(parts.slice(2));
                }
                return [dirClean];
            }
            const segs = dirClean.split("\\").filter(Boolean);
            if (segs.length && /^[a-zA-Z]:$/.test(segs[0])) {
                segs[0] = segs[0] + "\\";
            }
            return segs.length ? segs : [dirClean];
        };

        this._trackSortKeys = new Array(count);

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
            const normDir = dir.replace(/[\\\/](?:cd|disc|disk)\s*0*\d+(?:\s*[-_(\[].*)?$/i, "").toLowerCase();
            const albLabel = date ? `[${date}] ${album}` : album;
            this._trackSortKeys[i] = {
                album: album,
                normDir: normDir,
                disc: parseInt(p[4], 10) || 0,
                track: parseInt(p[5], 10) || 0,
                title: p[6] || ""
            };

            let levels = [];
            if (this.viewMode === 0) {
                levels = [artist, albLabel, title];
            } else if (this.viewMode === 1) {
                levels = [`${album} \u2014 ${artist}`, title];
            } else if (this.viewMode === 2) {
                levels = [genre, artist, albLabel, title];
            } else {
                levels = resolveFolderLevels(dir, i).concat([title]);
            }

            let curMap = rootMap;
            let pathKey = "M" + this.viewMode;
            for (let d = 0; d < levels.length; d++) {
                const isLeaf = d === levels.length - 1;
                const node = getChild(curMap, pathKey, levels[d], isLeaf);
                node.indices.push(i);
                pathKey = node.key;
                curMap = node.childrenMap;
            }
        }

        const finalize = (map) => {
            const arr = Array.from(map.values());
            arr.sort((a, b) => {
                const aDir = a.childrenMap.size > 0 ? 0 : 1;
                const bDir = b.childrenMap.size > 0 ? 0 : 1;
                if (aDir !== bDir) return aDir - bDir;
                return _libCompare(a.label, b.label);
            });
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
        const walk = (nodes, depth, parent) => {
            for (let i = 0; i < nodes.length; i++) {
                const n = nodes[i];
                this.flatRows.push({ node: n, depth: depth, parent: parent });
                if (n.children.length > 0 && this.expandedSet.has(n.key)) {
                    walk(n.children, depth + 1, n);
                }
            }
        };
        walk(this.rootNodes, 0, null);
        this.clampScroll();
    },

    clampScroll() {
        const listH = Math.max(0, this.h - this.barH);
        const maxS = Math.max(0, this.flatRows.length * this.rowH - listH);
        this.scrollY = Math.max(0, Math.min(maxS, this.scrollY));
    },

    _getSortedIndices(node) {
        if (!node || !node.indices) return [];
        const indices = node.indices.slice();
        const keys = this._trackSortKeys;
        if (!keys || indices.length <= 1) return indices;
        indices.sort((ia, ib) => {
            const a = keys[ia];
            const b = keys[ib];
            if (!a || !b) return ia - ib;
            if (a.album !== b.album) {
                const cmpAlb = _libCompare(a.album, b.album);
                if (cmpAlb !== 0) return cmpAlb;
            }
            if (a.normDir !== b.normDir) {
                const cmpDir = _libCompare(a.normDir, b.normDir);
                if (cmpDir !== 0) return cmpDir;
            }
            if (a.disc !== b.disc) return a.disc - b.disc;
            if (a.track !== b.track) return a.track - b.track;
            return _libCompare(a.title, b.title);
        });
        return indices;
    },

    _getNodeHandleList(node) {
        if (!this._libSnapshot) return null;
        const sorted = this._getSortedIndices(node);
        const list = fb.CreateHandleList();
        for (let i = 0; i < sorted.length; i++) {
            const idx = sorted[i];
            if (idx >= 0 && idx < this._libSnapshot.Count) {
                list.Add(this._libSnapshot[idx]);
            }
        }
        return list;
    },

    sendNodeToPlaylist(node, autoPlay = false, startTrackIdx = 0) {
        const handles = this._getNodeHandleList(node);
        if (!handles || handles.Count === 0) return;
        const plIdx = plman.FindOrCreatePlaylist("Library", false);
        plman.UndoBackup(plIdx);
        plman.ClearPlaylist(plIdx);
        plman.InsertPlaylistItems(plIdx, 0, handles, false);
        plman.ActivePlaylist = plIdx;
        if (autoPlay) {
            const playIdx = Math.max(0, Math.min(handles.Count - 1, startTrackIdx || 0));
            plman.ExecutePlaylistDefaultAction(plIdx, playIdx);
        }
    },

    _isExcludedTargetPlaylist(plIdx) {
        try {
            if (typeof plman.IsAutoPlaylist === "function" && plman.IsAutoPlaylist(plIdx)) return true;
            if (typeof plman.IsPlaylistLocked === "function" && plman.IsPlaylistLocked(plIdx)) return true;
            const name = String(plman.GetPlaylistName(plIdx) || "").trim();
            const low = name.toLowerCase();
            if (!low) return true;
            if (low === "library" || low === "library viewer selection") return true;
            if (/^#quicksearch(\s*\[.*\])?$/i.test(name) || low === "quick search" || low === "search results" || low === "filter results") return true;
            if (/^(search(\s*[:\[\(]|$)|quicksearch:\s*)/i.test(name)) return true;
            if (/^(artist|genre):\s*/i.test(name)) return true;
        } catch (e) {
            return true;
        }
        return false;
    },

    _expandSubtree(node) {
        if (!node || !node.children || node.children.length === 0) return;
        this.expandedSet.add(node.key);
        for (let i = 0; i < node.children.length; i++) {
            this._expandSubtree(node.children[i]);
        }
    },

    // --- Inline Filter Editor (with full IME support) ----------------------
    _repaintToolbar() {
        if (this.w > 0 && this.barH > 0) {
            window.RepaintRect(this.x, this.y, this.w, this.barH);
        }
    },

    _startFilterCaretBlink() {
        this._stopFilterCaretBlink();
        this.filterCaretVisible = true;
        this._filterCaretTimer = setInterval(() => {
            if (!this.filterEditing) {
                this._stopFilterCaretBlink();
                return;
            }
            this.filterCaretVisible = !this.filterCaretVisible;
            this._repaintToolbar();
        }, 530);
    },

    _stopFilterCaretBlink() {
        if (this._filterCaretTimer !== null) {
            clearInterval(this._filterCaretTimer);
            this._filterCaretTimer = null;
        }
    },

    _resetFilterCaretBlink() {
        this.filterCaretVisible = true;
        if (this.filterEditing) this._startFilterCaretBlink();
    },

    focusFilter(selectAll = true) {
        if (typeof QuickSearch !== "undefined" && QuickSearch.editing) {
            QuickSearch.blur();
        }
        if (!this.filterEditing) {
            this.filterEditing = true;
            this.filterEditText = this.filterText || "";
            this.filterImeActive = false;
            this.filterImeText = "";
            this.filterImeCursor = 0;
            this._filterImePosKey = "";
            try { window.DlgCode = 0x0087; } catch (e) {} // DLGC_WANTARROWS | DLGC_WANTTAB | DLGC_WANTALLKEYS | DLGC_WANTCHARS
            try { if (typeof window.SetShortcutFilter === "function") window.SetShortcutFilter(true, false, false); } catch (e) {}
        }
        if (selectAll) {
            this.filterSelStart = 0;
            this.filterSelEnd = this.filterEditText.length;
            this.filterCaretPos = this.filterEditText.length;
        } else {
            this.filterCaretPos = this.filterEditText.length;
            this.filterSelStart = this.filterCaretPos;
            this.filterSelEnd = this.filterCaretPos;
        }
        this._startFilterCaretBlink();
        this._repaintToolbar();
    },

    blurFilter() {
        if (!this.filterEditing) return;
        this.filterEditing = false;
        this._stopFilterCaretBlink();
        if (this._filterEnterTimer !== null) {
            clearTimeout(this._filterEnterTimer);
            this._filterEnterTimer = null;
        }
        this.filterImeActive = false;
        this.filterImeText = "";
        this.filterImeCursor = 0;
        this._filterImePosKey = "";
        this.filterSelStart = 0;
        this.filterSelEnd = 0;
        try {
            if (typeof QuickSearch === "undefined" || !QuickSearch.editing) {
                window.DlgCode = 0;
                if (typeof window.SetShortcutFilter === "function") window.SetShortcutFilter(false);
            }
        } catch (e) {}
        this._repaintToolbar();
    },

    clearFilter() {
        this.filterEditText = "";
        this.filterText = "";
        this.filterError = "";
        this.filterImeActive = false;
        this.filterImeText = "";
        this.filterImeCursor = 0;
        this.filterCaretPos = 0;
        this.filterSelStart = 0;
        this.filterSelEnd = 0;
        this.scrollY = 0;
        this.buildTree();
        if (this.filterEditing) this._resetFilterCaretBlink();
        window.RepaintRect(this.x, this.y, this.w, this.h);
    },

    _applyFilter(q) {
        this.filterText = String(q || "").trim();
        this.scrollY = 0;
        this.buildTree();
        window.RepaintRect(this.x, this.y, this.w, this.h);
    },

    _filterHasSelection() {
        return this.filterSelStart !== this.filterSelEnd;
    },

    _filterSelBounds() {
        return this.filterSelStart <= this.filterSelEnd
            ? [this.filterSelStart, this.filterSelEnd]
            : [this.filterSelEnd, this.filterSelStart];
    },

    _filterReplaceSelection(insertStr) {
        const [a, b] = this._filterSelBounds();
        this.filterEditText = this.filterEditText.slice(0, a) + insertStr + this.filterEditText.slice(b);
        this.filterCaretPos = a + insertStr.length;
        this.filterSelStart = this.filterCaretPos;
        this.filterSelEnd = this.filterCaretPos;
    },

    _filterImeInsertPos() {
        if (this._filterHasSelection()) return this._filterSelBounds()[0];
        return this.filterCaretPos;
    },

    _syncFilterImePosition(x, y) {
        const key = (this.filterEditing ? "1" : "0") + "," + Math.round(x) + "," + Math.round(y);
        if (key === this._filterImePosKey) return;
        this._filterImePosKey = key;
        try {
            if (typeof window.SetImePosition === "function") {
                window.SetImePosition(Math.round(x), Math.round(y));
            }
        } catch (e) {}
    },

    onChar(code) {
        if (!this.filterEditing) return false;
        if (code < 32 || code === 127) return true;
        if (utils.IsKeyPressed(VK_CONTROL)) return true;
        this._filterLastCharTime = Date.now();
        if (this.filterImeActive || this.filterImeText) {
            this.filterImeActive = false;
            this.filterImeText = "";
            this.filterImeCursor = 0;
        }
        if (this._filterEnterTimer !== null) {
            clearTimeout(this._filterEnterTimer);
            this._filterEnterTimer = null;
        }
        this._filterReplaceSelection(String.fromCharCode(code));
        this._resetFilterCaretBlink();
        this._repaintToolbar();
        return true;
    },

    onImeStart() {
        if (!this.filterEditing) return;
        this.filterImeActive = true;
        this.filterImeText = "";
        this.filterImeCursor = 0;
        this._filterLastImeTime = Date.now();
        this._resetFilterCaretBlink();
        this._repaintToolbar();
    },

    onImeUpdate(text, cursor) {
        if (!this.filterEditing) return;
        const t = text == null ? "" : String(text);
        this.filterImeActive = true;
        this.filterImeText = t;
        const c = (typeof cursor === "number" && cursor >= 0) ? cursor : t.length;
        this.filterImeCursor = Math.max(0, Math.min(t.length, c));
        this._filterLastImeTime = Date.now();
        this._resetFilterCaretBlink();
        this._repaintToolbar();
    },

    onImeEnd() {
        if (!this.filterImeActive && !this.filterImeText) return;
        this.filterImeActive = false;
        this.filterImeText = "";
        this.filterImeCursor = 0;
        this._filterLastImeTime = Date.now();
        this._repaintToolbar();
    },

    _onFilterKeyDown(vkey) {
        if (vkey === 229 || this.filterImeActive) {
            this._filterLastImeTime = Date.now();
            return true;
        }
        const ctrl = utils.IsKeyPressed(VK_CONTROL);
        const shift = utils.IsKeyPressed(VK_SHIFT);

        if (vkey === VK_RETURN) {
            const commit = () => {
                this._filterEnterTimer = null;
                if (!this.filterEditing) return;
                const q = this.filterEditText.trim();
                this.blurFilter();
                this._applyFilter(q);
            };
            if (Date.now() - this._filterLastImeTime < 500) {
                if (this._filterEnterTimer !== null) clearTimeout(this._filterEnterTimer);
                const tBefore = this._filterLastCharTime;
                this._filterEnterTimer = setTimeout(() => {
                    this._filterEnterTimer = null;
                    if (this._filterLastCharTime > tBefore) return;
                    commit();
                }, 40);
                return true;
            }
            commit();
            return true;
        }
        if (vkey === VK_ESCAPE) {
            this.blurFilter();
            return true;
        }
        if (ctrl && vkey === 0x41) { // Ctrl+A
            this.filterSelStart = 0;
            this.filterSelEnd = this.filterEditText.length;
            this.filterCaretPos = this.filterEditText.length;
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        if (ctrl && (vkey === 0x43 || vkey === 0x58)) { // Ctrl+C / Ctrl+X
            const [a, b] = this._filterSelBounds();
            const txt = a !== b ? this.filterEditText.slice(a, b) : this.filterEditText;
            try {
                if (txt && typeof utils.SetClipboardText === "function") utils.SetClipboardText(txt);
            } catch (e) {}
            if (vkey === 0x58 && a !== b) {
                this._filterReplaceSelection("");
                this._resetFilterCaretBlink();
                this._repaintToolbar();
            }
            return true;
        }
        if (ctrl && vkey === 0x56) { // Ctrl+V
            let clip = "";
            try {
                if (typeof utils.GetClipboardText === "function") {
                    clip = String(utils.GetClipboardText(window.ID) || "").replace(/[\r\n\t]+/g, " ");
                }
            } catch (e) {}
            if (clip) {
                this._filterReplaceSelection(clip);
                this._resetFilterCaretBlink();
                this._repaintToolbar();
            }
            return true;
        }
        if (vkey === 0x08) { // Backspace
            if (this._filterHasSelection()) {
                this._filterReplaceSelection("");
            } else if (this.filterCaretPos > 0) {
                this.filterEditText = this.filterEditText.slice(0, this.filterCaretPos - 1) + this.filterEditText.slice(this.filterCaretPos);
                this.filterCaretPos--;
                this.filterSelStart = this.filterCaretPos;
                this.filterSelEnd = this.filterCaretPos;
            }
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        if (vkey === VK_DELETE) {
            if (this._filterHasSelection()) {
                this._filterReplaceSelection("");
            } else if (this.filterCaretPos < this.filterEditText.length) {
                this.filterEditText = this.filterEditText.slice(0, this.filterCaretPos) + this.filterEditText.slice(this.filterCaretPos + 1);
                this.filterSelStart = this.filterCaretPos;
                this.filterSelEnd = this.filterCaretPos;
            }
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        if (vkey === 0x25) { // Left
            if (!shift && this._filterHasSelection()) {
                const [a] = this._filterSelBounds();
                this.filterCaretPos = a;
                this.filterSelStart = a;
                this.filterSelEnd = a;
            } else {
                const next = Math.max(0, this.filterCaretPos - 1);
                this.filterCaretPos = next;
                if (shift) this.filterSelEnd = next;
                else { this.filterSelStart = next; this.filterSelEnd = next; }
            }
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        if (vkey === 0x27) { // Right
            if (!shift && this._filterHasSelection()) {
                const [, b] = this._filterSelBounds();
                this.filterCaretPos = b;
                this.filterSelStart = b;
                this.filterSelEnd = b;
            } else {
                const next = Math.min(this.filterEditText.length, this.filterCaretPos + 1);
                this.filterCaretPos = next;
                if (shift) this.filterSelEnd = next;
                else { this.filterSelStart = next; this.filterSelEnd = next; }
            }
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        if (vkey === VK_HOME) {
            this.filterCaretPos = 0;
            if (shift) this.filterSelEnd = 0;
            else { this.filterSelStart = 0; this.filterSelEnd = 0; }
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        if (vkey === VK_END) {
            this.filterCaretPos = this.filterEditText.length;
            if (shift) this.filterSelEnd = this.filterEditText.length;
            else { this.filterSelStart = this.filterEditText.length; this.filterSelEnd = this.filterEditText.length; }
            this._resetFilterCaretBlink();
            this._repaintToolbar();
            return true;
        }
        return true;
    },

    paint(gr) {
        if (this.w <= 10 || this.h <= 10) return;
        if (typeof Shell === "undefined" || Shell._libRefreshTimer === null) {
            this.ensureLoaded();
        }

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

        // Right inline filter input box (supports CJK/Japanese IME)
        const maxAvailW = this.x + this.w - bx - S(20);
        const fw = Math.min(S(240), maxAvailW);
        const fh = S(22);
        const fx = this.x + this.w - fw - S(12);
        const fy = by + Math.round((this.barH - fh) / 2);
        const clearW = S(18);
        if (fw >= S(90)) {
            this._filterRect = { x: fx, y: fy, w: fw, h: fh };
            this._filterClearRect = { x: fx + fw - clearW - S(2), y: fy, w: clearW, h: fh };
            this._filterTextRect = { x: fx + S(7), y: fy, w: Math.max(S(20), fw - clearW - S(10)), h: fh };

            const editing = this.filterEditing;
            const displayText = editing ? this.filterEditText : (this.filterText || "");
            const hasErr = !editing && !!this.filterError;
            const filterBorder = hasErr
                ? RGB(200, 50, 50)
                : ((editing || this._filterHover || this.filterText) ? COL.accent : COL.topBorder);

            gr.FillRoundRect(fx, fy, fw, fh, S(4), S(4), COL.white);
            gr.DrawRoundRect(fx, fy, fw, fh, S(4), S(4), S1(1), filterBorder);

            const tr = this._filterTextRect;
            const fInput = Fonts.get(11, 0);
            if (editing) {
                const imeOn = this.filterImeActive && !!this.filterImeText;
                const insPos = imeOn ? this._filterImeInsertPos() : this.filterCaretPos;
                const shownText = imeOn
                    ? displayText.slice(0, insPos) + this.filterImeText + displayText.slice(insPos)
                    : displayText;
                const caretIndex = imeOn ? insPos + this.filterImeCursor : this.filterCaretPos;
                const caretPx = caretIndex > 0 ? gr.CalcTextWidth(shownText.slice(0, caretIndex), fInput) : 0;
                const scrollX = Math.max(0, caretPx - (tr.w - S(4)));
                const drawX = tr.x - scrollX;

                if (!imeOn && this._filterHasSelection()) {
                    const [a, b] = this._filterSelBounds();
                    const x1 = Math.max(tr.x, drawX + (a > 0 ? gr.CalcTextWidth(shownText.slice(0, a), fInput) : 0));
                    const x2 = Math.min(tr.x + tr.w, drawX + gr.CalcTextWidth(shownText.slice(0, b), fInput));
                    if (x2 > x1) {
                        const padY = S(3);
                        gr.FillSolidRect(x1, tr.y + padY, x2 - x1, tr.h - padY * 2, RGBA(147, 170, 50, 75));
                    }
                }

                if (shownText) {
                    let visStart = 0;
                    if (scrollX > 0) {
                        while (visStart < shownText.length && gr.CalcTextWidth(shownText.slice(0, visStart), fInput) < scrollX) {
                            visStart++;
                        }
                    }
                    const visText = shownText.slice(visStart);
                    const visOffset = visStart > 0 ? gr.CalcTextWidth(shownText.slice(0, visStart), fInput) - scrollX : -scrollX;
                    gr.GdiDrawText(visText, fInput, COL.rowText, tr.x + Math.max(0, visOffset), tr.y, tr.w - Math.max(0, visOffset), tr.h, DT_LV);

                    if (imeOn) {
                        const compStart = insPos;
                        const compEnd = insPos + this.filterImeText.length;
                        const cStart = Math.max(compStart, visStart);
                        if (cStart < compEnd) {
                            const pxStart = drawX + (cStart > 0 ? gr.CalcTextWidth(shownText.slice(0, cStart), fInput) : 0);
                            const pxEnd = drawX + gr.CalcTextWidth(shownText.slice(0, compEnd), fInput);
                            const x1 = Math.max(tr.x, pxStart);
                            const x2 = Math.min(tr.x + tr.w, pxEnd);
                            if (x2 > x1) {
                                const ulY = tr.y + tr.h - S(3);
                                gr.FillSolidRect(x1, ulY, x2 - x1, Math.max(1, S1(1)), COL.rowText);
                            }
                        }
                    }
                } else {
                    gr.GdiDrawText("筛选媒体库...", fInput, COL.grpSub, tr.x, tr.y, tr.w, tr.h, DT_LV);
                }

                if (this.filterCaretVisible || imeOn) {
                    const cx = Math.max(tr.x, Math.min(tr.x + tr.w - S1(1), drawX + caretPx));
                    const padY = S(3);
                    gr.FillSolidRect(cx, tr.y + padY, S1(1), tr.h - padY * 2, COL.rowText);
                }

                const imeX = Math.max(tr.x, Math.min(tr.x + tr.w, drawX + caretPx));
                this._syncFilterImePosition(imeX, fy + fh);
            } else if (displayText) {
                gr.GdiDrawText(displayText, fInput, hasErr ? RGB(200, 50, 50) : COL.rowText, tr.x, tr.y, tr.w, tr.h, DT_LV);
            } else {
                gr.GdiDrawText("筛选媒体库...", fInput, COL.grpSub, tr.x, tr.y, tr.w, tr.h, DT_LV);
            }

            if (displayText) {
                const cr = this._filterClearRect;
                const fc = Fonts.get(11, 1);
                gr.GdiDrawText("\u00D7", fc, this._filterClearHover ? COL.accent : COL.grpSub, cr.x, cr.y, cr.w, cr.h, DT_CV);
            }
        } else {
            this._filterRect = { x: 0, y: 0, w: 0, h: 0 };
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

    _inRect(x, y, r) {
        return r && r.w > 0 && r.h > 0 && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    },

    onMouseMove(x, y) {
        if (y < this.y + this.barH) {
            const hasText = !!(this.filterEditing ? this.filterEditText : this.filterText);
            const overFilter = this._inRect(x, y, this._filterRect);
            const overClear = hasText && this._inRect(x, y, this._filterClearRect);
            if (overClear) window.SetCursor(IDC_HAND);
            else if (overFilter) window.SetCursor(32513); // IDC_IBEAM
            else {
                let overBtn = false;
                for (let i = 0; i < this._modeBtnRects.length; i++) {
                    if (x >= this._modeBtnRects[i].x1 && x <= this._modeBtnRects[i].x2) { overBtn = true; break; }
                }
                window.SetCursor(overBtn ? IDC_HAND : IDC_ARROW);
            }
            let barDirty = false;
            if (overFilter !== this._filterHover || overClear !== this._filterClearHover) {
                this._filterHover = overFilter;
                this._filterClearHover = overClear;
                barDirty = true;
            }
            if (this.hoverRow !== -1) {
                this.hoverRow = -1;
                window.RepaintRect(this.x, this.y, this.w, this.h);
            } else if (barDirty) {
                this._repaintToolbar();
            }
            return;
        }
        if (this._filterHover || this._filterClearHover) {
            this._filterHover = false;
            this._filterClearHover = false;
            this._repaintToolbar();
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
            const hasText = !!(this.filterEditing ? this.filterEditText : this.filterText);
            if (hasText && this._inRect(x, y, this._filterClearRect)) {
                this.clearFilter();
                return;
            }
            if (this._inRect(x, y, this._filterRect)) {
                this.focusFilter(!this.filterEditing);
                return;
            }
            if (this.filterEditing) this.blurFilter();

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
            return;
        }

        if (this.filterEditing) this.blurFilter();

        // Tree row click: select row; clicking chevron toggles folder expand (double-click sends & plays)
        const idx = Math.floor((y - (this.y + this.barH) + this.scrollY) / this.rowH);
        if (idx >= 0 && idx < this.flatRows.length) {
            this.selectedRow = idx;
            const item = this.flatRows[idx];
            const indent = this.x + S(14) + item.depth * S(20);
            if (item.node.children.length > 0 && x <= indent + S(24)) {
                if (this.expandedSet.has(item.node.key)) this.expandedSet.delete(item.node.key);
                else this.expandedSet.add(item.node.key);
                this._saveExpanded();
                this.flattenVisible();
            }
            window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
        }
    },

    onMouseLUp() {},

    onMouseLDblClk(x, y) {
        if (y < this.y + this.barH) {
            if (this._inRect(x, y, this._filterRect)) {
                this.focusFilter(true);
            }
            return;
        }
        const idx = Math.floor((y - (this.y + this.barH) + this.scrollY) / this.rowH);
        if (idx >= 0 && idx < this.flatRows.length) {
            const item = this.flatRows[idx];
            if (item.node.children.length > 0) {
                if (this.expandedSet.has(item.node.key)) this.expandedSet.delete(item.node.key);
                else this.expandedSet.add(item.node.key);
                this._saveExpanded();
                this.flattenVisible();
                window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
            } else if (item.parent && item.parent.indices.length > 0) {
                const targetIdx = item.node.indices.length ? item.node.indices[0] : -1;
                const sorted = this._getSortedIndices(item.parent);
                const pos = targetIdx >= 0 ? sorted.indexOf(targetIdx) : 0;
                this.sendNodeToPlaylist(item.parent, true, pos >= 0 ? pos : 0);
                Shell.switchTab("tracklist");
            } else {
                this.sendNodeToPlaylist(item.node, true, 0);
                Shell.switchTab("tracklist");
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
        const plMenuMap = {};

        if (item) {
            handles = this._getNodeHandleList(item.node);
            menu.AppendMenuItem(MF_STRING, 1, "Send to Library Playlist && Play");

            const subPl = window.CreatePopupMenu();
            subPl.AppendMenuItem(MF_STRING, 2, "New Playlist");
            const eligible = [];
            for (let p = 0; p < plman.PlaylistCount; p++) {
                if (!this._isExcludedTargetPlaylist(p)) {
                    eligible.push({ idx: p, name: plman.GetPlaylistName(p) });
                }
            }
            if (eligible.length > 0) {
                subPl.AppendMenuSeparator();
                for (let e = 0; e < eligible.length; e++) {
                    const id = 1000 + e;
                    plMenuMap[id] = eligible[e].idx;
                    subPl.AppendMenuItem(MF_STRING, id, eligible[e].name.replace(/&/g, "&&"));
                }
            }
            subPl.AppendTo(menu, MF_STRING, "Send to Playlist");

            if (handles && handles.Count > 0) {
                menu.AppendMenuSeparator();
                cmm.InitContext(handles);
                cmm.BuildMenu(menu, 100, 800);
            }
            menu.AppendMenuSeparator();
            if (item.node.children.length > 0) {
                menu.AppendMenuItem(MF_STRING, 12, "Expand Subtree");
            }
        }
        menu.AppendMenuItem(MF_STRING, 10, "Collapse All Nodes");
        menu.AppendMenuItem(MF_STRING, 11, "Reload Media Library");

        const ret = menu.TrackPopupMenu(x, y);
        if (ret === 1 && item) {
            this.sendNodeToPlaylist(item.node, true, 0);
            Shell.switchTab("tracklist");
        } else if (ret === 2 && item && handles) {
            const pIdx = plman.CreatePlaylist(plman.PlaylistCount, item.node.label);
            plman.InsertPlaylistItems(pIdx, 0, handles, false);
            plman.ActivePlaylist = pIdx;
            Shell.switchTab("tracklist");
        } else if (ret >= 1000 && (ret in plMenuMap) && handles) {
            const pIdx = plMenuMap[ret];
            if (pIdx >= 0 && pIdx < plman.PlaylistCount) {
                plman.UndoBackup(pIdx);
                plman.InsertPlaylistItems(pIdx, plman.PlaylistItemCount(pIdx), handles, false);
            }
        } else if (ret === 12 && item) {
            this._expandSubtree(item.node);
            this._saveExpanded();
            this.flattenVisible();
            window.Repaint();
        } else if (ret === 10) {
            this.expandedSet.clear();
            this._saveExpanded();
            this.scrollY = 0;
            this.flattenVisible();
            window.Repaint();
        } else if (ret === 11) {
            this.buildTree();
            window.Repaint();
        } else if (ret >= 100 && ret < 900) {
            cmm.ExecuteByID(ret - 100);
        }
        return true;
    },

    onMouseWheel(step) {
        this.scrollY -= step * this.rowH * 3;
        this.clampScroll();
        window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
    },

    _ensureRowVisible(idx) {
        const listH = Math.max(0, this.h - this.barH);
        const top = idx * this.rowH;
        const bot = top + this.rowH;
        if (top < this.scrollY) this.scrollY = top;
        else if (bot > this.scrollY + listH) this.scrollY = bot - listH;
        this.clampScroll();
    },

    onKeyDown(vkey) {
        if (this.filterEditing) {
            return this._onFilterKeyDown(vkey);
        }
        if (this.flatRows.length === 0) return;
        if (vkey === VK_UP) {
            this.selectedRow = this.selectedRow <= 0 ? 0 : this.selectedRow - 1;
            this._ensureRowVisible(this.selectedRow);
            window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
            return;
        }
        if (vkey === VK_DOWN) {
            this.selectedRow = this.selectedRow < 0 ? 0 : Math.min(this.flatRows.length - 1, this.selectedRow + 1);
            this._ensureRowVisible(this.selectedRow);
            window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
            return;
        }
        if (this.selectedRow < 0 || this.selectedRow >= this.flatRows.length) return;
        const item = this.flatRows[this.selectedRow];
        if (vkey === 0x27 && item.node.children.length > 0) { // VK_RIGHT: expand
            if (!this.expandedSet.has(item.node.key)) {
                this.expandedSet.add(item.node.key);
                this._saveExpanded();
                this.flattenVisible();
                window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
            }
            return;
        }
        if (vkey === 0x25) { // VK_LEFT: collapse or jump to parent
            if (item.node.children.length > 0 && this.expandedSet.has(item.node.key)) {
                this.expandedSet.delete(item.node.key);
                this._saveExpanded();
                this.flattenVisible();
            } else if (item.parent) {
                for (let i = this.selectedRow - 1; i >= 0; i--) {
                    if (this.flatRows[i].node === item.parent) {
                        this.selectedRow = i;
                        this._ensureRowVisible(i);
                        break;
                    }
                }
            }
            window.RepaintRect(this.x, this.y + this.barH, this.w, this.h - this.barH);
            return;
        }
        if (vkey === VK_RETURN) {
            if (item.node.children.length > 0) {
                this.sendNodeToPlaylist(item.node, true, 0);
            } else if (item.parent && item.parent.indices.length > 0) {
                const targetIdx = item.node.indices.length ? item.node.indices[0] : -1;
                const sorted = this._getSortedIndices(item.parent);
                const pos = targetIdx >= 0 ? sorted.indexOf(targetIdx) : 0;
                this.sendNodeToPlaylist(item.parent, true, pos >= 0 ? pos : 0);
            } else {
                this.sendNodeToPlaylist(item.node, true, 0);
            }
            Shell.switchTab("tracklist");
        }
    }
};
