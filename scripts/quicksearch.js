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
    RESULTS_PLAYLIST: "Quick Search",
    MAX_HISTORY: 16,
    MAX_FAVORITES: 16,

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
            const skipName = this.RESULTS_PLAYLIST;
            for (let i = 0; i < plman.PlaylistCount; i++) {
                if (plman.GetPlaylistName(i) === skipName) continue;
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
                    if (p && seen.has(p)) continue;
                    if (p) seen.add(p);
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

    _resultPlaylistName(text) {
        return "Quick Search - " + this._shortName(text, 40);
    },

    _ensureResultsPlaylist() {
        let idx = -1;
        for (let i = 0; i < plman.PlaylistCount; i++) {
            if (plman.GetPlaylistName(i) === this.RESULTS_PLAYLIST) {
                idx = i;
                break;
            }
        }
        if (idx < 0) return plman.CreatePlaylist(plman.PlaylistCount, this.RESULTS_PLAYLIST);
        // A previous "New AutoPlaylist" run may have claimed the name; never
        // try to clear an autoplaylist, create a plain one next to it instead.
        let isAuto = false;
        try { isAuto = plman.IsAutoPlaylist(idx); } catch (e) {}
        if (isAuto) {
            let alt = this.RESULTS_PLAYLIST + " Results";
            for (let i = 0; i < plman.PlaylistCount; i++) {
                if (plman.GetPlaylistName(i) === alt) {
                    if (!plman.IsAutoPlaylist(i)) return i;
                    alt = this.RESULTS_PLAYLIST + " Results " + (i + 1);
                }
            }
            return plman.CreatePlaylist(plman.PlaylistCount, alt);
        }
        return idx;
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
        const query = this.buildQuery(queryText);
        if (!query) return;

        let items = null;
        try {
            items = this.queryItems(query);
        } catch (e) {
            this._reportError("Invalid query:\n" + query + "\n\n" + (e && e.message ? e.message : e));
            return;
        }
        const count = items ? items.Count : 0;

        let target = -1;
        try {
            if (st.newAutoPlaylist && st.scope === "db") {
                target = plman.CreateAutoPlaylist(plman.PlaylistCount, this._resultPlaylistName(queryText), query, "", 0);
            } else if (st.newPlaylist || st.newAutoPlaylist) {
                target = plman.CreatePlaylist(plman.PlaylistCount, this._resultPlaylistName(queryText));
                if (count > 0) plman.InsertPlaylistItems(target, 0, items, false);
            } else {
                target = this._ensureResultsPlaylist();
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

    prompt() {
        const st = this.load();
        let q = "";
        try {
            q = utils.InputBox(
                window.ID,
                "Search query:",
                "Quick Search",
                st.lastQuery || "",
                true,
                "Tip: click the magnifier icon for search scope, tags, match mode, new playlist/autoplaylist, history and favorites."
            );
        } catch (e) {
            return; // cancelled
        }
        if (q && q.trim()) this.run(q.trim());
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
