"use strict";

// ============================================================================
// MonoLite HD - Sidebar Quick Search
// Theme-drawn replacement for the native foo_quicksearch toolbar:
//   - HD flat magnifier icon (images/qs_search.png / qs_search_h.png), DPI-scaled
//   - Popup menu on the icon replicating the Quicksearch toolbar menu
//     (Search in / Tags / Match / New Playlist / New AutoPlaylist / History /
//      Favorites / Preferences)
//   - Search engine built on fb.GetQueryItems() + plman
// The native Quick Search Toolbar child panel (if mounted) is kept hidden by
// main.js so the sidebar row is fully owned by the theme.
// ============================================================================

const QuickSearch = {
    SCOPES: [
        ["db", "Media Library"],
        ["playlist", "Current Playlist"],
        ["all", "All Playlists"],
        ["query", "Extended (query syntax)"]
    ],
    TAGS: [
        ["all", "All Tags"],
        ["artist", "Artist"],
        ["album", "Album"],
        ["title", "Title"],
        ["albumartist", "Album Artist"]
    ],
    MATCHES: [
        ["all", "All Keywords"],
        ["any", "Any Keyword"],
        ["exact", "Exact Phrase"],
        ["prefix", "Prefix"]
    ],
    TAG_FIELDS: {
        all: ["%artist%", "%album%", "%title%", "%album artist%"],
        artist: ["%artist%"],
        album: ["%album%"],
        title: ["%title%"],
        albumartist: ["%album artist%"]
    },
    RESULTS_PLAYLIST: "#QuickSearch",
    _REUSE_PLAYLIST_RE: /^#quicksearch(\s*\[.*\])?$/i,
    SORT_FORMAT: "%album artist% | %date% | %album% | $num(%discnumber%,4) | $num(%tracknumber%,4) | %path_sort%",
    MAX_HISTORY: 16,
    MAX_FAVORITES: 16,
    _pluginInstalled: null,

    // Inline editor state (direct typing inside the sidebar search box)
    editing: false,
    editText: "",
    caretPos: 0,
    selStart: 0,
    selEnd: 0,
    caretVisible: true,
    _caretTimer: null,
    _lastImeTime: 0,
    _lastCharTime: 0,
    _enterTimer: null,
    // IME composition preview (on_ime_start / on_ime_update / on_ime_end)
    imeActive: false,
    imeText: "",
    imeCursor: 0,
    _imePosKey: "",

    // Menu command IDs (radio groups must stay contiguous)
    ID_SEARCH: 1,
    ID_SCOPE_BASE: 100,
    ID_TAG_BASE: 110,
    ID_MATCH_BASE: 120,
    ID_NEW_PLAYLIST: 200,
    ID_NEW_AUTOPLAYLIST: 201,
    ID_HIST_BASE: 300,
    ID_HIST_CLEAR: 350,
    ID_FAV_BASE: 400,
    ID_FAV_ADD: 450,
    ID_FAV_CLEAR: 451,
    ID_PREFS: 500,

    state: null,

    // --- Plugin detection --------------------------------------------------
    isPluginInstalled() {
        if (this._pluginInstalled !== null) return this._pluginInstalled;
        let found = false;
        try {
            if (typeof Shell !== "undefined" && Shell.findChildPanel && Shell.findChildPanel("quicksearch")) {
                found = true;
            }
            if (!found && typeof utils !== "undefined" && typeof utils.IsFile === "function") {
                const bases = [];
                if (typeof fb !== "undefined") {
                    if (fb.ProfilePath) bases.push(fb.ProfilePath);
                    if (fb.FoobarPath) bases.push(fb.FoobarPath);
                    if (fb.ComponentPath) bases.push(fb.ComponentPath);
                }
                const rels = [
                    "user-components-x64\\foo_quicksearch\\foo_quicksearch.dll",
                    "user-components\\foo_quicksearch\\foo_quicksearch.dll",
                    "components\\foo_quicksearch.dll",
                    "foo_quicksearch.dll"
                ];
                for (let b = 0; b < bases.length && !found; b++) {
                    const base = bases[b].endsWith("\\") ? bases[b] : bases[b] + "\\";
                    for (let r = 0; r < rels.length; r++) {
                        if (utils.IsFile(base + rels[r])) {
                            found = true;
                            break;
                        }
                    }
                }
            }
        } catch (e) {}
        this._pluginInstalled = found;
        return found;
    },

    // --- State -------------------------------------------------------------
    _parseList(raw) {
        if (!raw) return [];
        try {
            const arr = JSON.parse(String(raw));
            if (!Array.isArray(arr)) return [];
            const out = [];
            for (let i = 0; i < arr.length; i++) {
                const s = String(arr[i] || "").trim();
                if (s) out.push(s);
            }
            return out;
        } catch (e) {
            return [];
        }
    },

    _validKey(pairs, key) {
        for (let i = 0; i < pairs.length; i++) {
            if (pairs[i][0] === key) return true;
        }
        return false;
    },

    _boolProp(name, def) {
        try {
            const v = window.GetProperty(name, def ? 1 : 0);
            return v === true || v === 1 || v === "1";
        } catch (e) {
            return !!def;
        }
    },

    load() {
        if (this.state) return this.state;
        const st = {
            scope: String(window.GetProperty("MonoLite.QS.Scope", "db") || "db"),
            tag: String(window.GetProperty("MonoLite.QS.Tag", "all") || "all"),
            match: String(window.GetProperty("MonoLite.QS.Match", "all") || "all"),
            newPlaylist: this._boolProp("MonoLite.QS.NewPlaylist", false),
            newAutoPlaylist: this._boolProp("MonoLite.QS.NewAutoPlaylist", false),
            lastQuery: String(window.GetProperty("MonoLite.QS.LastQuery", "") || ""),
            lastCount: Number(window.GetProperty("MonoLite.QS.LastCount", -1)),
            history: this._parseList(window.GetProperty("MonoLite.QS.History", "")),
            favorites: this._parseList(window.GetProperty("MonoLite.QS.Favorites", ""))
        };
        if (!this._validKey(this.SCOPES, st.scope)) st.scope = "db";
        if (!this._validKey(this.TAGS, st.tag)) st.tag = "all";
        if (!this._validKey(this.MATCHES, st.match)) st.match = "all";
        if (!isFinite(st.lastCount)) st.lastCount = -1;
        if (st.history.length > this.MAX_HISTORY) st.history.length = this.MAX_HISTORY;
        if (st.favorites.length > this.MAX_FAVORITES) st.favorites.length = this.MAX_FAVORITES;
        this.state = st;
        return st;
    },

    save() {
        const st = this.state;
        if (!st) return;
        try {
            window.SetProperty("MonoLite.QS.Scope", st.scope);
            window.SetProperty("MonoLite.QS.Tag", st.tag);
            window.SetProperty("MonoLite.QS.Match", st.match);
            window.SetProperty("MonoLite.QS.NewPlaylist", st.newPlaylist ? 1 : 0);
            window.SetProperty("MonoLite.QS.NewAutoPlaylist", st.newAutoPlaylist ? 1 : 0);
            window.SetProperty("MonoLite.QS.LastQuery", st.lastQuery);
            window.SetProperty("MonoLite.QS.LastCount", st.lastCount);
            window.SetProperty("MonoLite.QS.History", JSON.stringify(st.history));
            window.SetProperty("MonoLite.QS.Favorites", JSON.stringify(st.favorites));
        } catch (e) {}
    },

    // --- Query builder -----------------------------------------------------
    _cleanToken(s) {
        // Strip characters that would break the foobar2000 query parser and
        // collapse whitespace so every token can be quoted safely.
        return String(s || "").replace(/["\\]/g, " ").replace(/\s+/g, " ").trim();
    },

    buildQuery(text) {
        const st = this.load();
        const raw = String(text || "").trim();
        if (!raw) return "";
        if (st.scope === "query") return raw; // user typed foobar2000 query syntax

        const fields = this.TAG_FIELDS[st.tag] || this.TAG_FIELDS.all;
        const clean = this._cleanToken(raw);
        if (!clean) return "";

        if (st.match === "exact") {
            const parts = [];
            for (let i = 0; i < fields.length; i++) {
                parts.push(`${fields[i]} HAS "${clean}"`);
            }
            return "(" + parts.join(" OR ") + ")";
        }

        const tokens = clean.split(" ");
        const conds = [];
        for (let i = 0; i < tokens.length; i++) {
            const t = tokens[i];
            if (!t) continue;
            const parts = [];
            for (let j = 0; j < fields.length; j++) {
                if (st.match === "prefix") parts.push(`${fields[j]} IS "${t}*"`);
                else parts.push(`${fields[j]} HAS "${t}"`);
            }
            conds.push("(" + parts.join(" OR ") + ")");
        }
        if (!conds.length) return "";
        return st.match === "any" ? conds.join(" OR ") : conds.join(" AND ");
    },

    // --- Item collection ---------------------------------------------------
    _collectSourceItems(scope) {
        if (scope === "playlist") {
            const ap = plman.ActivePlaylist;
            if (ap < 0) return new FbMetadbHandleList();
            return plman.GetPlaylistItems(ap);
        }
        if (scope === "all") {
            const seen = new Set();
            const list = new FbMetadbHandleList();
            for (let i = 0; i < plman.PlaylistCount; i++) {
                const pName = String(plman.GetPlaylistName(i) || "").trim();
                const pLow = pName.toLowerCase();
                if (this._REUSE_PLAYLIST_RE.test(pName) || pLow === "quick search") continue;
                let items = null;
                try {
                    items = plman.GetPlaylistItems(i);
                } catch (e) {
                    continue;
                }
                for (let j = 0; j < items.Count; j++) {
                    const h = items[j];
                    if (!h) continue;
                    const p = h.Path || h.RawPath || "";
                    const sub = (typeof h.SubSong === "number") ? h.SubSong : 0;
                    const dedupKey = p ? `${p}|${sub}` : "";
                    if (dedupKey && seen.has(dedupKey)) continue;
                    if (dedupKey) seen.add(dedupKey);
                    list.Add(h);
                }
            }
            return list;
        }
        return fb.GetLibraryItems();
    },

    queryItems(query) {
        const st = this.load();
        const source = this._collectSourceItems(st.scope);
        return fb.GetQueryItems(source, query);
    },

    // --- Execution ---------------------------------------------------------
    _shortName(text, maxLen) {
        const t = String(text || "").replace(/\s+/g, " ").trim();
        const lim = maxLen || 48;
        return t.length > lim ? t.slice(0, lim - 1) + "\u2026" : t;
    },

    _reusePlaylistName(text) {
        return this.RESULTS_PLAYLIST + " [" + this._shortName(text, 40) + "]";
    },

    _newPlaylistName(text) {
        return "QuickSearch: " + this._shortName(text, 40);
    },

    _autoPlaylistName(text) {
        return "Auto: " + this._shortName(text, 40);
    },

    _isAutoOrLocked(idx) {
        try {
            if (typeof plman.IsAutoPlaylist === "function" && plman.IsAutoPlaylist(idx)) return true;
            if (typeof plman.IsPlaylistLocked === "function" && plman.IsPlaylistLocked(idx)) return true;
        } catch (e) {}
        return false;
    },

    _ensureResultsPlaylist(queryText) {
        const targetName = this._reusePlaylistName(queryText);
        let fallbackIdx = -1;
        for (let i = 0; i < plman.PlaylistCount; i++) {
            const name = String(plman.GetPlaylistName(i) || "").trim();
            if (this._REUSE_PLAYLIST_RE.test(name) && !this._isAutoOrLocked(i)) {
                if (name !== targetName) {
                    try { plman.RenamePlaylist(i, targetName); } catch (e) {}
                }
                return i;
            }
            if (fallbackIdx < 0 && name.toLowerCase() === "quick search" && !this._isAutoOrLocked(i)) {
                fallbackIdx = i;
            }
        }
        if (fallbackIdx >= 0) {
            try { plman.RenamePlaylist(fallbackIdx, targetName); } catch (e) {}
            return fallbackIdx;
        }
        return plman.CreatePlaylist(plman.PlaylistCount, targetName);
    },

    _pushHistory(text) {
        const st = this.load();
        const low = text.toLowerCase();
        for (let i = st.history.length - 1; i >= 0; i--) {
            if (st.history[i].toLowerCase() === low) st.history.splice(i, 1);
        }
        st.history.unshift(text);
        if (st.history.length > this.MAX_HISTORY) st.history.length = this.MAX_HISTORY;
    },

    _addFavorite(text) {
        const st = this.load();
        const low = text.toLowerCase();
        for (let i = 0; i < st.favorites.length; i++) {
            if (st.favorites[i].toLowerCase() === low) return false;
        }
        st.favorites.unshift(text);
        if (st.favorites.length > this.MAX_FAVORITES) st.favorites.length = this.MAX_FAVORITES;
        return true;
    },

    _refreshRow() {
        try {
            if (typeof Shell !== "undefined" && Shell.repaintQuickSearch) Shell.repaintQuickSearch();
        } catch (e) {}
    },

    _reportError(msg) {
        try {
            fb.ShowPopupMessage(msg, "MonoLite HD - Quick Search");
        } catch (e) {}
    },

    run(text) {
        let queryText = String(text || "").trim();
        if (!queryText) return;
        const st = this.load();
        const hasPlugin = this.isPluginInstalled();
        const effScope = hasPlugin ? st.scope : "db";

        let query = "";
        if (hasPlugin) {
            query = this.buildQuery(queryText);
        } else {
            // Direct Media Library search when foo_quicksearch is not installed
            const savedScope = st.scope;
            const savedTag = st.tag;
            const savedMatch = st.match;
            st.scope = "db";
            st.tag = "all";
            st.match = "all";
            query = this.buildQuery(queryText);
            st.scope = savedScope;
            st.tag = savedTag;
            st.match = savedMatch;
        }
        if (!query) return;

        let items = null;
        try {
            const source = this._collectSourceItems(effScope);
            items = fb.GetQueryItems(source, query);
        } catch (e) {
            this._reportError("Invalid query:\n" + query + "\n\n" + (e && e.message ? e.message : e));
            return;
        }
        const count = items ? items.Count : 0;
        if (count > 1 && typeof items.OrderByFormat === "function") {
            try {
                if (!this._tfSort) this._tfSort = fb.TitleFormat(this.SORT_FORMAT);
                items.OrderByFormat(this._tfSort, 1);
            } catch (e) {}
        }

        let target = -1;
        try {
            if (hasPlugin && st.newAutoPlaylist && effScope === "db") {
                target = plman.CreateAutoPlaylist(plman.PlaylistCount, this._autoPlaylistName(queryText), query, "", 0);
            } else if (hasPlugin && st.newAutoPlaylist) {
                target = plman.CreatePlaylist(plman.PlaylistCount, this._autoPlaylistName(queryText));
                if (count > 0) plman.InsertPlaylistItems(target, 0, items, false);
            } else if (hasPlugin && st.newPlaylist) {
                target = plman.CreatePlaylist(plman.PlaylistCount, this._newPlaylistName(queryText));
                if (count > 0) plman.InsertPlaylistItems(target, 0, items, false);
            } else {
                target = this._ensureResultsPlaylist(queryText);
                plman.ClearPlaylist(target);
                if (count > 0) plman.InsertPlaylistItems(target, 0, items, false);
            }
            if (target >= 0) {
                plman.ActivePlaylist = target;
                if (typeof Shell !== "undefined" && Shell.activeTab !== "tracklist") {
                    Shell.switchTab("tracklist");
                }
            }
        } catch (e) {
            this._reportError("Quick Search failed:\n" + (e && e.message ? e.message : e));
            return;
        }

        st.lastQuery = queryText;
        st.lastCount = count;
        this._pushHistory(queryText);
        this.save();
        this._refreshRow();
    },

    // --- Inline input editing ----------------------------------------------
    _startCaretBlink() {
        this._stopCaretBlink();
        this.caretVisible = true;
        this._caretTimer = setInterval(() => {
            if (!this.editing) {
                this._stopCaretBlink();
                return;
            }
            this.caretVisible = !this.caretVisible;
            this._refreshRow();
        }, 530);
    },

    _stopCaretBlink() {
        if (this._caretTimer !== null) {
            clearInterval(this._caretTimer);
            this._caretTimer = null;
        }
    },

    _resetCaretBlink() {
        this.caretVisible = true;
        if (this.editing) this._startCaretBlink();
    },

    focus(selectAll = true) {
        if (typeof LibraryView !== "undefined" && LibraryView.filterEditing) {
            LibraryView.blurFilter();
        }
        const st = this.load();
        if (!this.editing) {
            this.editing = true;
            this.editText = st.lastQuery || "";
            this.imeActive = false;
            this.imeText = "";
            this.imeCursor = 0;
            this._imePosKey = "";
            try { window.DlgCode = 0x0087; } catch (e) {} // DLGC_WANTARROWS | DLGC_WANTTAB | DLGC_WANTALLKEYS | DLGC_WANTCHARS
            try { if (typeof window.SetShortcutFilter === "function") window.SetShortcutFilter(true, false, false); } catch (e) {}
        }
        if (selectAll) {
            this.selStart = 0;
            this.selEnd = this.editText.length;
            this.caretPos = this.editText.length;
        } else {
            this.caretPos = this.editText.length;
            this.selStart = this.caretPos;
            this.selEnd = this.caretPos;
        }
        this._startCaretBlink();
        this._refreshRow();
    },

    blur() {
        if (!this.editing) return;
        this.editing = false;
        this.imeActive = false;
        this.imeText = "";
        this.imeCursor = 0;
        this._imePosKey = "";
        this._stopCaretBlink();
        if (this._enterTimer !== null) {
            clearTimeout(this._enterTimer);
            this._enterTimer = null;
        }
        try {
            if (typeof LibraryView === "undefined" || !LibraryView.filterEditing) {
                window.DlgCode = 0;
                if (typeof window.SetShortcutFilter === "function") window.SetShortcutFilter(false);
            }
        } catch (e) {}
        this.selStart = 0;
        this.selEnd = 0;
        this._refreshRow();
    },

    clearQuery() {
        const st = this.load();
        this.editText = "";
        this.imeActive = false;
        this.imeText = "";
        this.imeCursor = 0;
        this.caretPos = 0;
        this.selStart = 0;
        this.selEnd = 0;
        st.lastQuery = "";
        st.lastCount = -1;
        this.save();
        if (this.editing) this._resetCaretBlink();
        this._refreshRow();
    },

    _hasSelection() {
        return this.selStart !== this.selEnd;
    },

    _selBounds() {
        return this.selStart <= this.selEnd
            ? [this.selStart, this.selEnd]
            : [this.selEnd, this.selStart];
    },

    _replaceSelection(insertStr) {
        const [a, b] = this._selBounds();
        this.editText = this.editText.slice(0, a) + insertStr + this.editText.slice(b);
        this.caretPos = a + insertStr.length;
        this.selStart = this.caretPos;
        this.selEnd = this.caretPos;
    },

    onChar(code) {
        if (!this.editing) return false;
        if (code < 32 || code === 127) return true;
        if (utils.IsKeyPressed(VK_CONTROL)) return true;
        this._lastCharTime = Date.now();
        // Committed characters mean the IME composition has produced output
        if (this.imeActive || this.imeText) {
            this.imeActive = false;
            this.imeText = "";
            this.imeCursor = 0;
        }
        if (this._enterTimer !== null) {
            clearTimeout(this._enterTimer);
            this._enterTimer = null;
        }
        const ch = String.fromCharCode(code);
        this._replaceSelection(ch);
        this._resetCaretBlink();
        this._refreshRow();
        return true;
    },

    // --- IME composition (Google Japanese Input, Microsoft IME, Sogou, ...) ---
    onImeStart() {
        if (!this.editing) return;
        this.imeActive = true;
        this.imeText = "";
        this.imeCursor = 0;
        this._lastImeTime = Date.now();
        this._resetCaretBlink();
        this._refreshRow();
    },

    onImeUpdate(text, cursor) {
        if (!this.editing) return;
        const t = text == null ? "" : String(text);
        this.imeActive = true;
        this.imeText = t;
        const c = (typeof cursor === "number" && cursor >= 0) ? cursor : t.length;
        this.imeCursor = Math.max(0, Math.min(t.length, c));
        this._lastImeTime = Date.now();
        this._resetCaretBlink();
        this._refreshRow();
    },

    onImeEnd() {
        if (!this.imeActive && !this.imeText) return;
        this.imeActive = false;
        this.imeText = "";
        this.imeCursor = 0;
        this._lastImeTime = Date.now();
        this._refreshRow();
    },

    // Where the composition preview is inserted (start of selection, else caret)
    imeInsertPos() {
        if (this._hasSelection()) return this._selBounds()[0];
        return this.caretPos;
    },

    // Tell the IME where the insertion point is so candidate/composition UI
    // appears next to the search box (panel client pixels).
    syncImePosition(x, y) {
        const key = (this.editing ? "1" : "0") + "," + Math.round(x) + "," + Math.round(y);
        if (key === this._imePosKey) return;
        this._imePosKey = key;
        try {
            if (typeof window.SetImePosition === "function") {
                window.SetImePosition(Math.round(x), Math.round(y));
            }
        } catch (e) {}
    },

    onKeyDown(vkey) {
        if (!this.editing) return false;
        if (vkey === 229) { // VK_PROCESSKEY: IME is composing/committing
            this._lastImeTime = Date.now();
            return true;
        }
        if (this.imeActive) { // composition in progress: IME owns all keys (Enter, Backspace, arrows...)
            this._lastImeTime = Date.now();
            return true;
        }
        const ctrl = utils.IsKeyPressed(VK_CONTROL);
        const shift = utils.IsKeyPressed(VK_SHIFT);

        if (vkey === VK_RETURN) {
            const commitSearch = () => {
                this._enterTimer = null;
                if (!this.editing) return;
                const q = this.editText.trim();
                this.blur();
                if (q) {
                    this.run(q);
                } else {
                    this.clearQuery();
                }
            };
            // If IME was recently active, defer Enter briefly so WM_CHAR commit is not dropped by blur()
            if (Date.now() - this._lastImeTime < 500) {
                if (this._enterTimer !== null) clearTimeout(this._enterTimer);
                const tBefore = this._lastCharTime;
                this._enterTimer = setTimeout(() => {
                    this._enterTimer = null;
                    if (this._lastCharTime > tBefore) return; // Enter committed IME text; keep editing
                    commitSearch();
                }, 40);
                return true;
            }
            commitSearch();
            return true;
        }
        if (vkey === VK_ESCAPE) {
            this.blur();
            return true;
        }
        if (ctrl && vkey === 0x41) { // Ctrl+A
            this.selStart = 0;
            this.selEnd = this.editText.length;
            this.caretPos = this.editText.length;
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        if (ctrl && (vkey === 0x43 || vkey === 0x58)) { // Ctrl+C / Ctrl+X
            const [a, b] = this._selBounds();
            const txt = a !== b ? this.editText.slice(a, b) : this.editText;
            try {
                if (txt && typeof utils.SetClipboardText === "function") utils.SetClipboardText(txt);
            } catch (e) {}
            if (vkey === 0x58 && a !== b) {
                this._replaceSelection("");
                this._resetCaretBlink();
                this._refreshRow();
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
                this._replaceSelection(clip);
                this._resetCaretBlink();
                this._refreshRow();
            }
            return true;
        }
        if (vkey === 0x08) { // Backspace
            if (this._hasSelection()) {
                this._replaceSelection("");
            } else if (this.caretPos > 0) {
                this.editText = this.editText.slice(0, this.caretPos - 1) + this.editText.slice(this.caretPos);
                this.caretPos--;
                this.selStart = this.caretPos;
                this.selEnd = this.caretPos;
            }
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        if (vkey === VK_DELETE) {
            if (this._hasSelection()) {
                this._replaceSelection("");
            } else if (this.caretPos < this.editText.length) {
                this.editText = this.editText.slice(0, this.caretPos) + this.editText.slice(this.caretPos + 1);
                this.selStart = this.caretPos;
                this.selEnd = this.caretPos;
            }
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        if (vkey === 0x25) { // Left
            if (!shift && this._hasSelection()) {
                const [a] = this._selBounds();
                this.caretPos = a;
                this.selStart = a;
                this.selEnd = a;
            } else {
                const next = Math.max(0, this.caretPos - 1);
                this.caretPos = next;
                if (shift) this.selEnd = next;
                else { this.selStart = next; this.selEnd = next; }
            }
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        if (vkey === 0x27) { // Right
            if (!shift && this._hasSelection()) {
                const [, b] = this._selBounds();
                this.caretPos = b;
                this.selStart = b;
                this.selEnd = b;
            } else {
                const next = Math.min(this.editText.length, this.caretPos + 1);
                this.caretPos = next;
                if (shift) this.selEnd = next;
                else { this.selStart = next; this.selEnd = next; }
            }
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        if (vkey === VK_HOME) {
            this.caretPos = 0;
            if (shift) this.selEnd = 0;
            else { this.selStart = 0; this.selEnd = 0; }
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        if (vkey === VK_END) {
            this.caretPos = this.editText.length;
            if (shift) this.selEnd = this.editText.length;
            else { this.selStart = this.editText.length; this.selEnd = this.editText.length; }
            this._resetCaretBlink();
            this._refreshRow();
            return true;
        }
        return true;
    },

    prompt() {
        this.focus(true);
    },

    // --- Popup menu (replaces the native Quicksearch toolbar menu) ---------
    _labelFor(pairs, key) {
        for (let i = 0; i < pairs.length; i++) {
            if (pairs[i][0] === key) return pairs[i][1];
        }
        return "";
    },

    _radioIndex(pairs, key) {
        for (let i = 0; i < pairs.length; i++) {
            if (pairs[i][0] === key) return i;
        }
        return 0;
    },

    showMenu(x, y) {
        if (!this.isPluginInstalled()) return;
        const st = this.load();
        const menu = window.CreatePopupMenu();

        menu.AppendMenuItem(MF_STRING, this.ID_SEARCH, "Search...");
        menu.AppendMenuSeparator();

        // Search in
        const subScope = window.CreatePopupMenu();
        for (let i = 0; i < this.SCOPES.length; i++) {
            subScope.AppendMenuItem(MF_STRING, this.ID_SCOPE_BASE + i, this.SCOPES[i][1]);
        }
        subScope.CheckMenuRadioItem(
            this.ID_SCOPE_BASE,
            this.ID_SCOPE_BASE + this.SCOPES.length - 1,
            this.ID_SCOPE_BASE + this._radioIndex(this.SCOPES, st.scope)
        );
        subScope.AppendTo(menu, MF_STRING, "Search in");

        // Tags
        const subTag = window.CreatePopupMenu();
        for (let i = 0; i < this.TAGS.length; i++) {
            subTag.AppendMenuItem(MF_STRING, this.ID_TAG_BASE + i, this.TAGS[i][1]);
        }
        subTag.CheckMenuRadioItem(
            this.ID_TAG_BASE,
            this.ID_TAG_BASE + this.TAGS.length - 1,
            this.ID_TAG_BASE + this._radioIndex(this.TAGS, st.tag)
        );
        subTag.AppendTo(menu, MF_STRING, "Tags");

        // Match
        const subMatch = window.CreatePopupMenu();
        for (let i = 0; i < this.MATCHES.length; i++) {
            subMatch.AppendMenuItem(MF_STRING, this.ID_MATCH_BASE + i, this.MATCHES[i][1]);
        }
        subMatch.CheckMenuRadioItem(
            this.ID_MATCH_BASE,
            this.ID_MATCH_BASE + this.MATCHES.length - 1,
            this.ID_MATCH_BASE + this._radioIndex(this.MATCHES, st.match)
        );
        subMatch.AppendTo(menu, MF_STRING, "Match");

        menu.AppendMenuSeparator();
        menu.AppendMenuItem(MF_STRING, this.ID_NEW_PLAYLIST, "New Playlist");
        menu.CheckMenuItem(this.ID_NEW_PLAYLIST, st.newPlaylist);
        menu.AppendMenuItem(MF_STRING, this.ID_NEW_AUTOPLAYLIST, "New AutoPlaylist");
        menu.CheckMenuItem(this.ID_NEW_AUTOPLAYLIST, st.newAutoPlaylist);

        menu.AppendMenuSeparator();

        // History
        const subHist = window.CreatePopupMenu();
        if (st.history.length === 0) {
            subHist.AppendMenuItem(MF_STRING | MF_GRAYED, this.ID_HIST_BASE, "(empty)");
        } else {
            for (let i = 0; i < st.history.length; i++) {
                subHist.AppendMenuItem(MF_STRING, this.ID_HIST_BASE + i, this._shortName(st.history[i], 48));
            }
        }
        subHist.AppendMenuSeparator();
        subHist.AppendMenuItem(
            st.history.length ? MF_STRING : (MF_STRING | MF_GRAYED),
            this.ID_HIST_CLEAR,
            "Clear History"
        );
        subHist.AppendTo(menu, MF_STRING, "History");

        // Favorites
        const subFav = window.CreatePopupMenu();
        if (st.favorites.length === 0) {
            subFav.AppendMenuItem(MF_STRING | MF_GRAYED, this.ID_FAV_BASE, "(empty)");
        } else {
            for (let i = 0; i < st.favorites.length; i++) {
                subFav.AppendMenuItem(MF_STRING, this.ID_FAV_BASE + i, this._shortName(st.favorites[i], 48));
            }
        }
        subFav.AppendMenuSeparator();
        subFav.AppendMenuItem(
            st.lastQuery ? MF_STRING : (MF_STRING | MF_GRAYED),
            this.ID_FAV_ADD,
            "Add Last Query"
        );
        subFav.AppendMenuItem(
            st.favorites.length ? MF_STRING : (MF_STRING | MF_GRAYED),
            this.ID_FAV_CLEAR,
            "Clear Favorites"
        );
        subFav.AppendTo(menu, MF_STRING, "Favorites");

        menu.AppendMenuSeparator();
        menu.AppendMenuItem(MF_STRING, this.ID_PREFS, "Preferences...");

        const ret = menu.TrackPopupMenu(x, y);
        if (!ret) return;

        if (ret === this.ID_SEARCH) {
            this.prompt();
            return;
        }
        if (ret >= this.ID_SCOPE_BASE && ret < this.ID_SCOPE_BASE + this.SCOPES.length) {
            st.scope = this.SCOPES[ret - this.ID_SCOPE_BASE][0];
        } else if (ret >= this.ID_TAG_BASE && ret < this.ID_TAG_BASE + this.TAGS.length) {
            st.tag = this.TAGS[ret - this.ID_TAG_BASE][0];
        } else if (ret >= this.ID_MATCH_BASE && ret < this.ID_MATCH_BASE + this.MATCHES.length) {
            st.match = this.MATCHES[ret - this.ID_MATCH_BASE][0];
        } else if (ret === this.ID_NEW_PLAYLIST) {
            st.newPlaylist = !st.newPlaylist;
            if (st.newPlaylist) st.newAutoPlaylist = false;
        } else if (ret === this.ID_NEW_AUTOPLAYLIST) {
            st.newAutoPlaylist = !st.newAutoPlaylist;
            if (st.newAutoPlaylist) st.newPlaylist = false;
        } else if (ret === this.ID_HIST_CLEAR) {
            st.history = [];
        } else if (ret === this.ID_FAV_ADD) {
            if (st.lastQuery) this._addFavorite(st.lastQuery);
        } else if (ret === this.ID_FAV_CLEAR) {
            st.favorites = [];
        } else if (ret === this.ID_PREFS) {
            try { fb.ShowPreferences(); } catch (e) {}
            return;
        } else if (ret >= this.ID_HIST_BASE && ret < this.ID_HIST_BASE + st.history.length) {
            const q = st.history[ret - this.ID_HIST_BASE];
            this.save();
            this._refreshRow();
            if (q) this.run(q);
            return;
        } else if (ret >= this.ID_FAV_BASE && ret < this.ID_FAV_BASE + st.favorites.length) {
            const q = st.favorites[ret - this.ID_FAV_BASE];
            this.save();
            this._refreshRow();
            if (q) this.run(q);
            return;
        }
        this.save();
        this._refreshRow();
    }
};
