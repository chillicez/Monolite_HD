"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Artist Biography & Photo View
// Responsibilities:
// 1. Page layout, rendering, scrollbar & keyboard navigation, clickable pills
// 2. Context menu (source selection, refresh, clear image/bio, mark/reset bad, disable)
// 3. Data & infrastructure: local cache, image download/fallback, rejected-URL
//    blacklist, HTTP client, and dispatching to modular parsers in bio_parser/
// ============================================================================

const BiographyView = {
    x: 0,
    y: 0,
    w: 0,
    h: 0,

    moonRoot: "",
    localCacheDir: "",
    legacyCacheDir: "",
    disposed: false,
    _rejectedMap: null,
    _artistAggCache: null,
    _missCache: {},
    _MISS_TTL_MS: 24 * 60 * 60 * 1000,
    currentArtist: "",
    metadb: null,
    _pendingTrack: null,
    _hasPending: false,
    bioText: "",
    bioSource: "",
    bioSourceUrl: "",
    mbUrl: "",
    discogsUrl: "",
    bioLangs: {},
    activeBioLang: "",
    bioMetaHeader: "",
    _activeBioBody: "",
    _activeCacheTag: "",
    artistImg: null,
    _imgRect: null,
    _hoverImg: false,
    _imgBadgeAlpha: 0,
    _imgBadgeDelayTimer: null,
    _imgBadgeFadeTimer: null,
    _imgCandidates: [], // [{ tag, label, path, imgUrl }]
    _imgIndex: 0,
    loading: false,
    _srcBtnRect: null,
    _mbBtnRect: null,
    _discogsBtnRect: null,
    _langBtnRects: [],
    _hoverBtn: null, // "source" | "mb" | "discogs" | null
    _hoverLang: "",
    _wsh: null,
    _fso: null,

    paragraphs: [],     // { text, isHeading }
    wrappedLines: [],   // { text, isHeading }
    lastWrapW: 0,
    scrollY: 0,
    totalContentH: 0,
    _bodyTop: 0,
    _bodyH: 200,
    scrollW: 10,
    dragScroll: false,
    dragScrollStartY: 0,
    dragScrollInitY: 0,
    scrollHover: false,

    // --- Biography source configuration -----------------------------------
    SOURCE_PROP: "MonoLite.BioSource",
    LASTFM_KEY_PROP: "MonoLite.LastFmApiKey",
    DISCOGS_TOKEN_PROP: "MonoLite.DiscogsToken",
    DISABLED_PROP: "MonoLite.BioDisabled",
    // Compliant User-Agent per Wikimedia & MusicBrainz User-Agent policies
    USER_AGENT: "MonoLiteHD-foobar2000/2.0 (https://www.foobar2000.org/; foobar2000 JSplitter Biography)",
    DEFAULT_LASTFM_KEY: "",
    SOURCES: [
        { id: "auto", label: "Auto (ZH \u2192 JA \u2192 EN Wikipedia)" },
        { id: "zh", label: "Wikipedia (ZH)" },
        { id: "ja", label: "Wikipedia (JA)" },
        { id: "en", label: "Wikipedia (EN)" },
        { id: "local", label: "Local Cache Only" }
    ],
    _loadToken: 0,

    tfArtist: fb.TitleFormat("$if2($meta(artist,0),$if2(%album artist%,%artist%))"),
    tfAlbumArtist: fb.TitleFormat("$trim($meta(album artist,0))"),
    tfAlbum: fb.TitleFormat("[%album%][ (%date%)]"),
    tfGenre: fb.TitleFormat("$trim(%genre%)"),
    tfMbArtistId: fb.TitleFormat("$trim($if2(%musicbrainz_artistid%,%musicbrainz artist id%))"),
    tfMbAlbumArtistId: fb.TitleFormat("$trim($if2(%musicbrainz_albumartistid%,%musicbrainz album artist id%))"),
    tfMbAlbumId: fb.TitleFormat("$trim($if2(%musicbrainz_albumid%,%musicbrainz album id%))"),
    tfMbReleaseGroupId: fb.TitleFormat("$trim($if2(%musicbrainz_releasegroupid%,%musicbrainz release group id%))"),
    tfDiscogsArtistId: fb.TitleFormat("$trim($if2(%discogs_artist_id%,%discogs artist id%))"),
    tfDiscogsReleaseId: fb.TitleFormat("$trim($if2(%discogs_release_id%,%discogs release id%))"),

    // --- Lifecycle & geometry ----------------------------------------------
    init(moonRoot) {
        this.disposed = false;
        this.moonRoot = moonRoot;
        this.localCacheDir = fb.ProfilePath + "mono_lite_HD_cache\\biography\\";
        this.legacyCacheDir = moonRoot + "cache\\biography\\";
        this.scrollW = S(10);
        this._registerParsers();
        try {
            if (typeof utils.CreateFolder === "function") {
                utils.CreateFolder(fb.ProfilePath + "mono_lite_HD_cache");
                utils.CreateFolder(this.localCacheDir);
            }
        } catch (e) {}
    },

    _parserLabels: {},
    _PARSER_ORDER: ["theaudiodb", "bgmtv", "nicopedia", "lastfm"],

    _registerParsers() {
        if (typeof BioParsers === "undefined" || !BioParsers) return;
        const known = {};
        for (let i = 0; i < this.SOURCES.length; i++) known[this.SOURCES[i].id] = true;
        const list = [];
        const keys = Object.keys(BioParsers);
        for (let i = 0; i < keys.length; i++) {
            const p = BioParsers[keys[i]];
            if (!p || !p.id || !p.label || typeof p.fetch !== "function" || known[p.id]) continue;
            if (p.id === "musicbrainz" || p.id === "discogs" || p.isAggregator) continue;
            list.push(p);
            known[p.id] = true;
        }
        list.sort((a, b) => {
            const ia = this._PARSER_ORDER.indexOf(a.id);
            const ib = this._PARSER_ORDER.indexOf(b.id);
            if (ia >= 0 && ib >= 0) return ia - ib;
            if (ia >= 0) return -1;
            if (ib >= 0) return 1;
            return a.id.localeCompare(b.id);
        });
        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            const localIdx = this.SOURCES.findIndex((s) => s.id === "local");
            if (localIdx >= 0) this.SOURCES.splice(localIdx, 0, { id: p.id, label: p.label });
            else this.SOURCES.push({ id: p.id, label: p.label });
            if (this._PARSER_TAGS.indexOf(p.id) < 0) this._PARSER_TAGS.push(p.id);
            this._parserLabels[p.id] = p.label;
        }
    },

    dispose() {
        this.disposed = true;
        this._loadToken++;
        this._stopImgBadgeTimers();
    },

    setBounds(x, y, w, h) {
        const widthChanged = Math.abs(this.w - w) > 4;
        this.x = x;
        this.y = y;
        this.w = Math.max(0, w);
        this.h = Math.max(0, h);
        this.scrollW = S(10);
        if (widthChanged) {
            this.lastWrapW = 0;
        }
    },

    onDpiChanged() {
        this.scrollW = S(10);
        this.lastWrapW = 0;
    },

    // Called from main.js when Biography tab is hidden; auto-preloaded after 10s playback
    setPendingTrack(metadb) {
        this._pendingTrack = metadb || null;
        this._hasPending = true;
    },

    preloadPending() {
        if (!this._hasPending || this._isDisabled()) return;
        const m = this._pendingTrack || (fb.IsPlaying ? fb.GetNowPlaying() : null);
        this._hasPending = false;
        this._pendingTrack = null;
        if (m) this.onTrackChanged(m, false);
    },

    _repaintIfVisible() {
        if (this.disposed) return;
        if (typeof Shell === "undefined" || Shell.activeTab === "bio") {
            try { window.Repaint(); } catch (e) {}
        }
    },

    ensureLoaded() {
        const m = this._hasPending
            ? (this._pendingTrack || (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem()))
            : (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem());
        this._hasPending = false;
        this._pendingTrack = null;
        this.onTrackChanged(m, !this.bioText);
    },

    // --- Source & configuration helpers ------------------------------------
    _isDisabled() {
        try {
            return !!window.GetProperty(this.DISABLED_PROP, false);
        } catch (e) {
            return false;
        }
    },

    _resetResultState() {
        this.loading = false;
        this.bioText = "";
        this.bioSource = "";
        this.bioSourceUrl = "";
        this.mbUrl = "";
        this.discogsUrl = "";
        this.bioLangs = {};
        this.activeBioLang = "";
        this.bioMetaHeader = "";
        this._activeBioBody = "";
        this._activeCacheTag = "";
        this.artistImg = null;
        this._imgRect = null;
        this._hoverImg = false;
        this._stopImgBadgeTimers();
        this._imgBadgeAlpha = 0;
        this._imgCandidates = [];
        this._imgIndex = 0;
        this.scrollY = 0;
    },

    _setDisabled(disabled) {
        const flag = !!disabled;
        try {
            window.SetProperty(this.DISABLED_PROP, flag);
        } catch (e) {}
        if (flag) {
            this._loadToken++;
            this._hasPending = false;
            this._pendingTrack = null;
            this._resetResultState();
            this.bioSource = "Disabled";
            this.bioText = "Artist biography lookup is disabled.\n\nRight-click -> uncheck \"Disable Biography Lookup\" to re-enable.";
            this._setParagraphs(this.bioText);
            window.Repaint();
        } else {
            this._reloadCurrent();
        }
    },

    _getSource() {
        let v = "";
        try {
            v = String(window.GetProperty(this.SOURCE_PROP, "auto") || "auto").toLowerCase();
        } catch (e) {}
        for (let i = 0; i < this.SOURCES.length; i++) {
            if (this.SOURCES[i].id === v) return v;
        }
        return "auto";
    },

    _setSource(id) {
        try {
            window.SetProperty(this.SOURCE_PROP, id);
        } catch (e) {}
        this._reloadCurrent();
    },

    _getLastFmKey() {
        let k = "";
        try {
            k = String(window.GetProperty(this.LASTFM_KEY_PROP, "") || "").trim();
        } catch (e) {}
        return k || this.DEFAULT_LASTFM_KEY;
    },

    _promptLastFmKey() {
        let cur = "";
        try {
            cur = String(window.GetProperty(this.LASTFM_KEY_PROP, "") || "");
        } catch (e) {}
        let val = "";
        try {
            val = utils.InputBox(
                window.ID,
                "Enter your Last.fm API Key (32-char hex; leave empty to clear):\n\nApply at: https://www.last.fm/api/account/create",
                "Last.fm API Key",
                cur,
                false
            );
        } catch (e) {
            return;
        }
        if (typeof val !== "string") return;
        val = val.trim();
        try {
            window.SetProperty(this.LASTFM_KEY_PROP, val);
        } catch (e) {}
        this._clearMissCache();
        if (this._getSource() === "lastfm") this._reloadCurrent();
    },

    _getDiscogsToken() {
        try {
            return String(window.GetProperty(this.DISCOGS_TOKEN_PROP, "") || "").trim();
        } catch (e) {
            return "";
        }
    },

    _promptDiscogsToken() {
        let cur = "";
        try {
            cur = String(window.GetProperty(this.DISCOGS_TOKEN_PROP, "") || "");
        } catch (e) {}
        let val = "";
        try {
            val = utils.InputBox(
                window.ID,
                "Enter your Discogs Personal Access Token (required by Discogs API; leave empty to disable Discogs):\n\nGenerate at: https://www.discogs.com/settings/developers",
                "Discogs Personal Access Token",
                cur,
                false
            );
        } catch (e) {
            return;
        }
        if (typeof val !== "string") return;
        val = val.trim();
        try {
            window.SetProperty(this.DISCOGS_TOKEN_PROP, val);
        } catch (e) {}
        if (val !== cur.trim()) {
            this._artistAggCache = null;
            if (this.currentArtist && !this._isDisabled()) {
                this._refreshOnline();
            }
        }
    },

    _reloadCurrent() {
        this._loadToken++;
        this._resetResultState();
        this.currentArtist = "";
        this.onTrackChanged(this.metadb, true);
        window.Repaint();
    },

    // --- Metadata extraction & parser context builder ----------------------
    _extractFirstUuid(tf, metadb) {
        if (!tf || !metadb) return "";
        try {
            const raw = (tf.EvalWithMetadb(metadb) || "").trim();
            if (!raw) return "";
            const parts = raw.split(/[;,\s/]+/);
            for (let i = 0; i < parts.length; i++) {
                if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parts[i])) {
                    return parts[i];
                }
            }
        } catch (e) {}
        return "";
    },

    _extractMbIds(metadb) {
        let artistId = this._extractFirstUuid(this.tfMbArtistId, metadb);
        if (!artistId && metadb) {
            // Only fall back to MUSICBRAINZ_ALBUMARTISTID when album artist matches the track artist
            // (prevents compilation / DJ-mix album artist ID from overriding the track artist).
            let trkArtist = "";
            let albArtist = "";
            try {
                trkArtist = this._normalizeArtistName(this.tfArtist.EvalWithMetadb(metadb)).toLowerCase();
                albArtist = this._normalizeArtistName(this.tfAlbumArtist.EvalWithMetadb(metadb)).toLowerCase();
            } catch (e) {}
            if (!albArtist || !trkArtist || albArtist === trkArtist) {
                artistId = this._extractFirstUuid(this.tfMbAlbumArtistId, metadb);
            }
        }
        return {
            artistId: artistId,
            albumId: this._extractFirstUuid(this.tfMbAlbumId, metadb),
            releaseGroupId: this._extractFirstUuid(this.tfMbReleaseGroupId, metadb)
        };
    },

    _extractFirstIntId(tf, metadb) {
        if (!tf || !metadb) return "";
        try {
            const raw = (tf.EvalWithMetadb(metadb) || "").trim();
            if (!raw) return "";
            const parts = raw.split(/[;,\s/]+/);
            for (let i = 0; i < parts.length; i++) {
                if (/^\d+$/.test(parts[i])) return parts[i];
            }
        } catch (e) {}
        return "";
    },

    _extractDiscogsIds(metadb) {
        return {
            artistId: this._extractFirstIntId(this.tfDiscogsArtistId, metadb),
            releaseId: this._extractFirstIntId(this.tfDiscogsReleaseId, metadb)
        };
    },

    _extractGenreTokens(metadb) {
        if (!metadb) return [];
        let raw = "";
        try {
            raw = (this.tfGenre.EvalWithMetadb(metadb) || "").trim();
        } catch (e) {
            return [];
        }
        if (typeof BioParsers !== "undefined" && BioParsers.wikipedia && typeof BioParsers.wikipedia.expandGenreTokens === "function") {
            return BioParsers.wikipedia.expandGenreTokens(raw);
        }
        return raw ? [raw.toLowerCase()] : [];
    },

    _createParserContext(artist, token, metadb, forceMetaRefresh = false) {
        const ctx = {
            artist: artist,
            sourceId: "",
            hadTransientError: false,
            genreTokens: this._extractGenreTokens(metadb),
            mbIds: this._extractMbIds(metadb),
            discogsIds: this._extractDiscogsIds(metadb),
            apiKey: this._getLastFmKey(),
            discogsToken: this._getDiscogsToken(),
            forceMetaRefresh: !!forceMetaRefresh,
            token: token,
            isStale: () => this._isStale(artist, token),
            isRejectedUrl: (url) => this._isRejectedUrl(artist, url),
            isSafeHttpUrl: (url) => this._isSafeHttpUrl(url),
            httpRequest: async (url, extraHeaders, method, body) => {
                const res = await this._httpRequest(url, extraHeaders, method, body);
                if (res.status === 0 || res.status === 429 || res.status >= 500) {
                    ctx.hadTransientError = true;
                }
                return res;
            },
            httpRequestText: async (url, extraHeaders) => {
                const res = await this._httpRequestText(url, extraHeaders);
                if (res.status === 0 || res.status === 429 || res.status >= 500) {
                    ctx.hadTransientError = true;
                }
                return res;
            },
            delay: (ms) => this._delay(ms)
        };
        return ctx;
    },

    _missKey(artist, src) {
        return `${(artist || "").trim().toLowerCase()}|${(src || "").trim().toLowerCase()}`;
    },

    _getMissCache(artist, src) {
        if (!artist || !src) return null;
        const key = this._missKey(artist, src);
        const entry = this._missCache[key];
        if (!entry) return null;
        if (Date.now() - entry.ts >= this._MISS_TTL_MS) {
            delete this._missCache[key];
            return null;
        }
        return entry;
    },

    _setMissCache(artist, src, sourceLabel, message) {
        if (!artist || !src) return;
        this._missCache[this._missKey(artist, src)] = {
            ts: Date.now(),
            sourceLabel: sourceLabel || "",
            message: message || ""
        };
    },

    _clearMissCache(artist = "", src = "") {
        if (!artist && !src) {
            this._missCache = {};
            return;
        }
        const aLow = (artist || "").trim().toLowerCase();
        const sLow = (src || "").trim().toLowerCase();
        if (aLow && sLow) {
            delete this._missCache[`${aLow}|${sLow}`];
            if (sLow === "auto") {
                delete this._missCache[`${aLow}|zh`];
                delete this._missCache[`${aLow}|ja`];
                delete this._missCache[`${aLow}|en`];
            }
            return;
        }
        const keys = Object.keys(this._missCache);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if ((aLow && k.startsWith(`${aLow}|`)) || (sLow && k.endsWith(`|${sLow}`))) {
                delete this._missCache[k];
            }
        }
    },

    _applyMissFallback(artist, miss) {
        const agg = this._readArtistAggMeta(artist);
        const filteredAgg = agg ? this._buildFilteredAggMeta(artist, agg) : null;
        if (filteredAgg && (filteredAgg.metaHeader || filteredAgg.discogsProfile || filteredAgg.mbUrl || filteredAgg.discogsUrl)) {
            const img = this._findFallbackArtistImage(artist);
            const displayText = (filteredAgg.metaHeader && filteredAgg.discogsProfile)
                ? `${filteredAgg.metaHeader}\n\n${filteredAgg.discogsProfile}`
                : (filteredAgg.metaHeader || filteredAgg.discogsProfile || miss.message);
            this._applyResult(displayText, "", img, "", filteredAgg.mbUrl, filteredAgg.discogsUrl, {}, "", filteredAgg.metaHeader);
            return;
        }
        this._applyError("", miss.message || `No biography found for "${artist}".`);
    },

    _normalizeArtistName(raw) {
        const orig = String(raw || "").trim();
        if (!orig || orig === "?") return "";
        let s = orig.replace(/\s*[\(\[（【]?\s*\b(?:(?:feat|ft)\.(?:\s+\S[\s\S]*|\s*$)|(?:feat|featuring|ft)\s+\S[\s\S]*)$/i, "").trim();
        s = s.replace(/(?:[\s,\/&]+|\s+[-–—]+)+$/, "").trim();
        return s || orig;
    },

    // --- Track change & parser dispatch pipeline ---------------------------
    onTrackChanged(metadb, forceCheck = false) {
        const m = metadb || (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem());
        this.metadb = m;
        this._hasPending = false;
        if (this._isDisabled()) {
            this._loadToken++;
            this.currentArtist = m ? this._normalizeArtistName(this.tfArtist.EvalWithMetadb(m)) : "";
            this._resetResultState();
            this.bioSource = "Disabled";
            this.bioText = "Artist biography lookup is disabled.\n\nRight-click -> uncheck \"Disable Biography Lookup\" to re-enable.";
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }
        if (!m) {
            this._loadToken++;
            this.currentArtist = "";
            this._resetResultState();
            this.bioText = "No track selected. Play or select a track to view artist biography and photo.";
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }

        const artist = this._normalizeArtistName(this.tfArtist.EvalWithMetadb(m));
        if (!artist) {
            this._loadToken++;
            this.currentArtist = "";
            this._resetResultState();
            this.bioText = "No artist metadata available for this track.";
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }
        if (!forceCheck && artist === this.currentArtist && this.bioText) return;

        this.currentArtist = artist;
        this._resetResultState();

        const src = this._getSource();
        const token = ++this._loadToken;

        // 1. Local caches (MonoLite own per-source cache + read-only WilB cache)
        const cached = this._tryLoadFromCaches(artist, src);
        if (cached) {
            this.bioText = cached.text;
            this.bioSource = cached.source;
            this.bioSourceUrl = cached.sourceUrl || "";
            this.mbUrl = cached.mbUrl || "";
            this.discogsUrl = cached.discogsUrl || "";
            this.bioLangs = cached.bios || {};
            this.activeBioLang = cached.activeBioLang || "";
            this.bioMetaHeader = cached.metaHeader || "";
            this._activeBioBody = cached.bodyText || "";
            this._activeCacheTag = cached.cacheTag || "";
            this.artistImg = cached.image;
            this._refreshImageCandidates(artist, this._activeCacheTag);
            this.loading = false;
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }

        // 2. Local-only mode: no network
        if (src === "local") {
            this.loading = false;
            this.bioSource = "Local Cache";
            this.bioText = `No local biography cache found for "${artist}".\n\nCurrent source is set to "Local Cache Only". Right-click -> Biography Source to switch to Wikipedia or Last.fm.`;
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }

        // 2.5. In-memory session negative cache (valid up to 24h; bypassed by manual Refresh)
        const miss = this._getMissCache(artist, src);
        if (miss) {
            this._applyMissFallback(artist, miss);
            return;
        }

        // 3. Async online fetch via modular bio_parser/
        this.bioText = `Fetching biography for "${artist}"...`;
        this.bioSource = "Online";
        this.loading = true;
        this._setParagraphs(this.bioText);
        this._repaintIfVisible();
        this._dispatchFetch(src, this._createParserContext(artist, token, m));
    },

    _readArtistAggMeta(artist) {
        const key = (artist || "").trim().toLowerCase();
        if (!key) return null;
        if (this._artistAggCache && this._artistAggCache.key === key) {
            return this._artistAggCache.data;
        }
        const p = `${this._getArtistCacheDir(artist)}_meta.json`;
        if (utils.IsFile(p)) {
            try {
                const parsed = JSON.parse(utils.ReadTextFile(p, 65001));
                if (parsed && typeof parsed === "object") {
                    const rawSources = (parsed.sources && typeof parsed.sources === "object" && !Array.isArray(parsed.sources))
                        ? parsed.sources
                        : {};
                    const data = {
                        metaHeader: parsed.metaHeader || "",
                        mbText: parsed.mbText || "",
                        mbUrl: parsed.mbUrl || "",
                        discogsText: parsed.discogsText || "",
                        discogsUrl: parsed.discogsUrl || "",
                        discogsProfile: parsed.discogsProfile || "",
                        sources: rawSources
                    };
                    this._artistAggCache = { key: key, data: data };
                    return data;
                }
            } catch (e) {}
        }
        return null;
    },

    _hasAggMetaFields(data) {
        return !!(data && (data.metaHeader || data.mbText || data.mbUrl || data.discogsText || data.discogsUrl || data.discogsProfile));
    },

    _saveUnifiedArtistMeta(artist, data) {
        const key = (artist || "").trim().toLowerCase();
        if (!key || !data) return;
        const sources = (data.sources && typeof data.sources === "object" && !Array.isArray(data.sources)) ? data.sources : {};
        const hasSources = Object.keys(sources).length > 0;
        const hasAgg = this._hasAggMetaFields(data);
        if (!hasAgg && !hasSources) {
            this._deleteFileSafe(`${this._getArtistCacheDir(artist)}_meta.json`);
            if (this._artistAggCache && this._artistAggCache.key === key) {
                this._artistAggCache = null;
            }
            return;
        }
        const normalized = {
            metaHeader: data.metaHeader || "",
            mbText: data.mbText || "",
            mbUrl: data.mbUrl || "",
            discogsText: data.discogsText || "",
            discogsUrl: data.discogsUrl || "",
            discogsProfile: data.discogsProfile || "",
            sources: sources
        };
        this._artistAggCache = { key: key, data: normalized };
        const dir = this._ensureArtistCacheDir(artist);
        try {
            utils.WriteTextFile(`${dir}_meta.json`, JSON.stringify(normalized), false);
        } catch (e) {}
    },

    _writeArtistAggMeta(artist, aggData) {
        if (!artist || !aggData) return;
        const existing = this._readArtistAggMeta(artist);
        const merged = {
            metaHeader: aggData.metaHeader || "",
            mbText: aggData.mbText || "",
            mbUrl: aggData.mbUrl || "",
            discogsText: aggData.discogsText || "",
            discogsUrl: aggData.discogsUrl || "",
            discogsProfile: aggData.discogsProfile || "",
            sources: (existing && existing.sources) ? existing.sources : {}
        };
        this._saveUnifiedArtistMeta(artist, merged);
    },

    _writeSourceMeta(artist, tag, sourceMeta) {
        if (!artist || !tag || !sourceMeta) return;
        const existing = this._readArtistAggMeta(artist) || {
            metaHeader: "",
            mbText: "",
            mbUrl: "",
            discogsText: "",
            discogsUrl: "",
            discogsProfile: "",
            sources: {}
        };
        const sources = Object.assign({}, existing.sources || {});
        const entry = {
            sourceLabel: sourceMeta.sourceLabel || "",
            sourceUrl: sourceMeta.sourceUrl || ""
        };
        if (sourceMeta.imgUrl) entry.imgUrl = sourceMeta.imgUrl;
        if (sourceMeta.bios && typeof sourceMeta.bios === "object" && Object.keys(sourceMeta.bios).length > 1) {
            entry.bios = sourceMeta.bios;
            if (sourceMeta.activeBioLang) entry.activeBioLang = sourceMeta.activeBioLang;
        } else if (sourceMeta.text) {
            entry.text = sourceMeta.text;
        }
        sources[tag] = entry;
        this._saveUnifiedArtistMeta(artist, Object.assign({}, existing, { sources: sources }));
    },

    _removeSourceMeta(artist, tag) {
        if (!artist || !tag) return;
        const existing = this._readArtistAggMeta(artist);
        if (!existing || !existing.sources || !(tag in existing.sources)) return;
        const sources = Object.assign({}, existing.sources);
        delete sources[tag];
        this._saveUnifiedArtistMeta(artist, Object.assign({}, existing, { sources: sources }));
    },

    _buildFilteredAggMeta(artist, raw) {
        const mbRejected = !!(raw.mbUrl && this._isRejectedUrl(artist, raw.mbUrl));
        const dgRejected = !!(raw.discogsUrl && this._isRejectedUrl(artist, raw.discogsUrl));
        let mbText = mbRejected ? "" : (raw.mbText || "");
        let dgText = dgRejected ? "" : (raw.discogsText || "");
        let metaHeader = "";
        if (raw.mbText || raw.discogsText) {
            const parts = [];
            if (mbText) parts.push(mbText);
            if (dgText) parts.push(dgText);
            metaHeader = parts.join("\n").trim();
        } else {
            metaHeader = raw.metaHeader || "";
            if (mbRejected) metaHeader = this._stripMetaBlockFromText(metaHeader, "mb", "", "");
            if (dgRejected) metaHeader = this._stripMetaBlockFromText(metaHeader, "discogs", "", "");
        }
        return {
            metaHeader: metaHeader,
            mbText: mbText,
            mbUrl: mbRejected ? "" : (raw.mbUrl || ""),
            discogsText: dgText,
            discogsUrl: dgRejected ? "" : (raw.discogsUrl || ""),
            discogsProfile: dgRejected ? "" : (raw.discogsProfile || "")
        };
    },

    async _fetchAggregatedMeta(ctx, wikidataQid = "", shortDesc = "") {
        // Reuse cached MusicBrainz + Discogs metadata when switching parsers;
        // only re-fetch from network when explicitly refreshing (ctx.forceMetaRefresh)
        // or when no cached metadata exists yet for this artist.
        if (!ctx.forceMetaRefresh) {
            const cached = this._readArtistAggMeta(ctx.artist);
            if (cached && this._hasAggMetaFields(cached)) {
                return this._buildFilteredAggMeta(ctx.artist, cached);
            }
        }

        const mbParser = typeof BioParsers !== "undefined" ? BioParsers.musicbrainz : null;
        const dgParser = typeof BioParsers !== "undefined" ? BioParsers.discogs : null;

        let mbRes = { text: "", mbUrl: "" };
        let dgRes = { text: "", discogsUrl: "", profile: "" };
        try {
            const results = await Promise.all([
                mbParser ? mbParser.fetchMeta(ctx, wikidataQid, shortDesc) : Promise.resolve(mbRes),
                dgParser ? dgParser.fetchMeta(ctx) : Promise.resolve(dgRes)
            ]);
            mbRes = results[0] || mbRes;
            dgRes = results[1] || dgRes;
        } catch (e) {}

        const agg = this._buildFilteredAggMeta(ctx.artist, {
            mbText: mbRes.text || "",
            mbUrl: mbRes.mbUrl || "",
            discogsText: dgRes.text || "",
            discogsUrl: dgRes.discogsUrl || "",
            discogsProfile: dgRes.profile || ""
        });
        const hasAnyMeta = !!(agg.metaHeader || agg.mbUrl || agg.discogsUrl || agg.discogsProfile);
        if (!ctx.isStale() && hasAnyMeta) {
            this._writeArtistAggMeta(ctx.artist, agg);
        }
        return agg;
    },

    async _commitMetaOnlyFallback(ctx, sourceLabel, fallbackMessage) {
        if (ctx.isStale()) return;
        // Cache confirmed "not found" in memory (24h TTL) only when the primary parser
        // did NOT encounter a transient network/429/5xx error.
        if (ctx.sourceId && !ctx.hadTransientError) {
            this._setMissCache(ctx.artist, ctx.sourceId, sourceLabel, fallbackMessage);
        }
        const agg = await this._fetchAggregatedMeta(ctx);
        if (ctx.isStale()) return;

        if (agg.metaHeader || agg.discogsProfile || agg.mbUrl || agg.discogsUrl) {
            const img = this._findFallbackArtistImage(ctx.artist);
            let displayText = "";
            if (agg.metaHeader && agg.discogsProfile) {
                displayText = `${agg.metaHeader}\n\n${agg.discogsProfile}`;
            } else {
                displayText = agg.metaHeader || agg.discogsProfile || fallbackMessage;
            }
            // Hide the primary green source pill when the chosen site returned nothing,
            // leaving only the clickable Discogs / MusicBrainz buttons.
            this._applyResult(displayText, "", img, "", agg.mbUrl, agg.discogsUrl, {}, "", agg.metaHeader);
            return;
        }
        this._applyError("", fallbackMessage);
    },

    async _commitParsedResult(ctx, parsed) {
        if (!parsed || !parsed.text || ctx.isStale()) return false;

        // Unified MusicBrainz + Discogs metadata aggregation (reused across parser switches)
        if (parsed.mbArtistId && ctx.mbIds && !ctx.mbIds.artistId) {
            ctx.mbIds.artistId = parsed.mbArtistId;
        }
        const agg = await this._fetchAggregatedMeta(ctx, parsed.wikidataQid || "", parsed.shortDesc || "");
        if (ctx.isStale()) return false;

        const mbUrl = agg.mbUrl || parsed.mbUrl || "";
        const discogsUrl = agg.discogsUrl || "";
        const metaHeader = agg.metaHeader;
        const bios = (parsed.bios && typeof parsed.bios === "object") ? parsed.bios : {};
        const activeBioLang = parsed.defaultLang || (Object.keys(bios)[0] || "");
        const baseBody = (activeBioLang && bios[activeBioLang]) ? bios[activeBioLang] : parsed.text;
        const fullText = metaHeader ? `${metaHeader}\n\n${baseBody}` : baseBody;

        const tag = parsed.cacheSubDir || "";
        let img = null;
        if (tag) {
            const safe = this._sanitizeFilename(ctx.artist);
            const artistDir = this._ensureArtistCacheDir(ctx.artist);
            img = await this._downloadArtistImage(parsed.imgUrl || "", ctx.artist, tag, ctx.token);
            if (ctx.isStale()) return false;
            this._writeSourceMeta(ctx.artist, tag, {
                sourceLabel: parsed.sourceLabel,
                sourceUrl: parsed.sourceUrl || "",
                imgUrl: parsed.imgUrl || "",
                text: baseBody,
                bios: Object.keys(bios).length > 1 ? bios : undefined,
                activeBioLang: Object.keys(bios).length > 1 ? activeBioLang : undefined
            });
            // Clean up any legacy per-source .txt / .meta.json superseded by unified _meta.json
            this._deleteFileSafe(`${artistDir}${safe}.${tag}.txt`);
            this._deleteFileSafe(`${artistDir}${safe}.${tag}.meta.json`);
        } else {
            img = this._findFallbackArtistImage(ctx.artist);
        }

        if (ctx.isStale()) return false;
        this._activeBioBody = baseBody;
        this._activeCacheTag = tag;
        this._applyResult(fullText, parsed.sourceLabel, img, parsed.sourceUrl || "", mbUrl, discogsUrl, bios, activeBioLang, metaHeader);
        return true;
    },

    async _dispatchFetch(src, ctx) {
        const artist = ctx.artist;
        ctx.sourceId = src;
        const wiki = typeof BioParsers !== "undefined" ? BioParsers.wikipedia : null;

        if (src === "zh" || src === "ja" || src === "en") {
            let res = null;
            try {
                if (wiki) res = await wiki.fetchLang(ctx, src);
            } catch (e) {}
            if (ctx.isStale()) return;
            if (await this._commitParsedResult(ctx, res)) return;
            await this._commitMetaOnlyFallback(
                ctx,
                `Wikipedia (${src.toUpperCase()})`,
                `No biography article found on Wikipedia (${src.toUpperCase()}) for "${artist}".\n\nRight-click -> Biography Source to try another language, TheAudioDB, or Last.fm, or click "Refresh Biography Online" to retry.`
            );
            return;
        }

        if (src === "auto") {
            const langs = ["zh", "ja", "en"];
            for (let i = 0; i < langs.length; i++) {
                if (ctx.isStale()) return;
                let res = null;
                try {
                    if (wiki) res = await wiki.fetchLang(ctx, langs[i]);
                } catch (e) {}
                if (ctx.isStale()) return;
                if (await this._commitParsedResult(ctx, res)) return;
            }
            if (!ctx.isStale()) {
                await this._commitMetaOnlyFallback(
                    ctx,
                    "Local Metadata",
                    `No biography article found on Wikipedia (ZH/JA/EN) for "${artist}".\n\nRight-click -> "Refresh Biography Online" to retry, or switch Biography Source to TheAudioDB / Last.fm.`
                );
            }
            return;
        }

        const parser = typeof BioParsers !== "undefined" ? BioParsers[src] : null;
        if (parser && typeof parser.fetch === "function") {
            let res = null;
            try {
                res = await parser.fetch(ctx);
            } catch (e) {}
            if (ctx.isStale()) return;
            if (res && !res.error && await this._commitParsedResult(ctx, res)) return;
            const label = (res && res.sourceLabel) || parser.label || src;
            await this._commitMetaOnlyFallback(
                ctx,
                label,
                (res && res.message) || `No biography found on ${label} for "${artist}".\n\nRight-click -> Biography Source to switch to Wikipedia or another source.`
            );
        }
    },

    _applyError(sourceLabel, message) {
        if (this.disposed) return;
        this._resetResultState();
        this.bioSource = sourceLabel;
        this.bioText = message;
        this._setParagraphs(this.bioText);
        this._repaintIfVisible();
    },

    _isStale(artist, token) {
        return this.disposed || token !== this._loadToken || artist !== this.currentArtist;
    },

    _applyResult(text, sourceLabel, image, sourceUrl = "", mbUrl = "", discogsUrl = "", bios = {}, activeBioLang = "", metaHeader = "") {
        if (this.disposed) return;
        this.bioText = text;
        this.bioSource = sourceLabel;
        this.bioSourceUrl = sourceUrl || "";
        this.mbUrl = mbUrl || "";
        this.discogsUrl = discogsUrl || "";
        this.bioLangs = (bios && typeof bios === "object") ? bios : {};
        this.activeBioLang = activeBioLang || "";
        this.bioMetaHeader = metaHeader || "";
        this.artistImg = image || null;
        this._refreshImageCandidates(this.currentArtist, this._activeCacheTag);
        this.loading = false;
        this._setParagraphs(this.bioText);
        this._repaintIfVisible();
    },

    _switchBioLang(langCode) {
        if (!langCode || !this.bioLangs || !this.bioLangs[langCode] || langCode === this.activeBioLang) return;
        this.activeBioLang = langCode;
        this.scrollY = 0;
        const body = this.bioLangs[langCode];
        this._activeBioBody = body;
        this.bioText = this.bioMetaHeader ? `${this.bioMetaHeader}\n\n${body}` : body;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    // --- Local cache & image management ------------------------------------
    _PARSER_TAGS: ["wikipedia_zh", "wikipedia_ja", "wikipedia_en"],

    _sanitizeFilename(name) {
        let s = String(name || "").replace(/[\\\/:*?"<>|]/g, "_").trim();
        // Strip trailing dots/spaces (invalid on Windows)
        s = s.replace(/[. ]+$/g, "");
        if (!s) return "_";
        // Avoid Windows reserved device names
        if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(s)) {
            s = "_" + s;
        }
        if (s.length > 100) {
            s = s.slice(0, 100).replace(/[. ]+$/g, "") || "_";
        }
        return s;
    },

    _getArtistFirstFolder(safeArtist) {
        const ch = (safeArtist || "").charAt(0);
        if (!ch || ch === "." || /\s/.test(ch)) return "_";
        if (/^[a-z]$/i.test(ch)) return ch.toUpperCase();
        return ch;
    },

    _getArtistCacheDir(artist) {
        const safe = this._sanitizeFilename(artist || "");
        const first = this._getArtistFirstFolder(safe);
        return `${this.localCacheDir}${first}\\${safe}\\`;
    },

    _ensureArtistCacheDir(artist) {
        const safe = this._sanitizeFilename(artist || "");
        const first = this._getArtistFirstFolder(safe);
        const firstDir = `${this.localCacheDir}${first}`;
        const artistDir = `${firstDir}\\${safe}`;
        try {
            if (typeof utils.CreateFolder === "function") {
                utils.CreateFolder(this.localCacheDir);
                utils.CreateFolder(firstDir);
                utils.CreateFolder(artistDir);
            }
        } catch (e) {}
        return `${artistDir}\\`;
    },

    _cleanBioText(raw) {
        if (!raw) return "";
        return raw
            .replace(/\r\n/g, "\n")
            .replace(/<[^>]+>/g, "")
            .replace(/Last\.fm.{0,80}$/i, "")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    },

    // --- Local cached artist image gallery (click portrait to cycle) -------
    _tagDisplayLabel(tag, agg) {
        const t = String(tag || "").toLowerCase();
        if (agg && agg.sources && agg.sources[t] && agg.sources[t].sourceLabel) {
            return agg.sources[t].sourceLabel;
        }
        const map = {
            wikipedia_zh: "Wikipedia (ZH)",
            wikipedia_ja: "Wikipedia (JA)",
            wikipedia_en: "Wikipedia (EN)",
            theaudiodb: "TheAudioDB",
            lastfm: "Last.fm",
            netease: "NetEase",
            bgmtv: "BGM.tv",
            discogs: "Discogs",
            nicopedia: "Nicopedia",
            wilb: "Local Cache"
        };
        return map[t] || (tag || "Image");
    },

    _refreshImageCandidates(artist, preferredTag = "") {
        this._imgCandidates = [];
        this._imgIndex = 0;
        if (!artist) return;

        const safe = this._sanitizeFilename(artist);
        if (!safe) return;
        const agg = this._readArtistAggMeta(artist);
        const pref = String(preferredTag || "").toLowerCase();
        const exts = [".jpg", ".jpeg", ".png", ".webp"];
        const seenPaths = new Set();
        const found = [];

        const pushCandidate = (tag, filePath) => {
            if (!filePath) return;
            const norm = filePath.toLowerCase();
            if (seenPaths.has(norm)) return;
            if (!utils.IsFile(filePath)) return;
            seenPaths.add(norm);
            const t = String(tag || "").toLowerCase();
            const srcMeta = (agg && agg.sources && agg.sources[t]) ? agg.sources[t] : null;
            found.push({
                tag: t,
                label: this._tagDisplayLabel(t, agg),
                path: filePath,
                imgUrl: (srcMeta && srcMeta.imgUrl) || ""
            });
        };

        // 1) Scan artist cache directory (<safe>.<tag>.<ext>)
        const artistDir = this._getArtistCacheDir(artist);
        for (let i = 0; i < this._PARSER_TAGS.length; i++) {
            const tag = this._PARSER_TAGS[i];
            for (let e = 0; e < exts.length; e++) {
                const p = `${artistDir}${safe}.${tag}${exts[e]}`;
                if (utils.IsFile(p)) {
                    pushCandidate(tag, p);
                    break;
                }
            }
        }
        try {
            if (typeof utils.IsDirectory === "function" && utils.IsDirectory(artistDir) && typeof utils.Glob === "function") {
                const files = utils.Glob(artistDir + "*.*");
                const prefix = `${safe.toLowerCase()}.`;
                for (let i = 0; i < files.length; i++) {
                    const f = files[i];
                    if (!/\.(jpg|jpeg|png|webp)$/i.test(f)) continue;
                    const base = f.replace(/^.*[\\\/]/, "");
                    const lowBase = base.toLowerCase();
                    let tag = "local";
                    if (lowBase.startsWith(prefix)) {
                        const rest = base.slice(prefix.length);
                        const dot = rest.lastIndexOf(".");
                        if (dot > 0) tag = rest.slice(0, dot).toLowerCase();
                    }
                    pushCandidate(tag, f);
                }
            }
        } catch (err) {}

        // 2) Legacy per-source subfolders (read-only)
        const legacyRoots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            legacyRoots.push(this.legacyCacheDir);
        }
        for (let r = 0; r < legacyRoots.length; r++) {
            const root = legacyRoots[r];
            if (!root) continue;
            for (let t = 0; t < this._PARSER_TAGS.length; t++) {
                const tag = this._PARSER_TAGS[t];
                const dir = `${root}${tag}\\`;
                for (let e = 0; e < exts.length; e++) {
                    const p = `${dir}${safe}${exts[e]}`;
                    if (utils.IsFile(p)) {
                        pushCandidate(tag, p);
                        break;
                    }
                }
            }
        }

        // 3) Read-only WilB cache folder
        try {
            const firstChar = safe.charAt(0).toLowerCase();
            const wilbFolder = `${fb.ProfilePath}cache\\biography\\biography-cache\\art_img\\${firstChar}\\${safe}\\`;
            if (typeof utils.IsDirectory === "function" && utils.IsDirectory(wilbFolder) && typeof utils.Glob === "function") {
                const files = utils.Glob(wilbFolder + "*.*");
                for (let i = 0; i < files.length; i++) {
                    if (/\.(jpg|jpeg|png|webp)$/i.test(files[i])) {
                        pushCandidate("wilb", files[i]);
                    }
                }
            }
        } catch (err) {}

        // Keep preferred (current biography source) image at index 0
        if (pref && found.length > 1) {
            const idx = found.findIndex((c) => c.tag === pref);
            if (idx > 0) {
                const [item] = found.splice(idx, 1);
                found.unshift(item);
            }
        }

        this._imgCandidates = found;
        this._imgIndex = 0;
    },

    _getCurrentImageCandidate() {
        if (!this._imgCandidates || !this._imgCandidates.length) return null;
        const idx = Math.max(0, Math.min(this._imgCandidates.length - 1, this._imgIndex));
        return this._imgCandidates[idx] || null;
    },

    _stopImgBadgeTimers() {
        if (this._imgBadgeDelayTimer !== null) {
            clearTimeout(this._imgBadgeDelayTimer);
            this._imgBadgeDelayTimer = null;
        }
        if (this._imgBadgeFadeTimer !== null) {
            clearInterval(this._imgBadgeFadeTimer);
            this._imgBadgeFadeTimer = null;
        }
    },

    _showImgBadge() {
        this._stopImgBadgeTimers();
        this._imgBadgeAlpha = 1;
    },

    _scheduleImgBadgeFade() {
        this._stopImgBadgeTimers();
        if (this._imgBadgeAlpha <= 0) return;
        this._imgBadgeDelayTimer = setTimeout(() => {
            this._imgBadgeDelayTimer = null;
            if (this.disposed || this._hoverImg) return;
            this._imgBadgeFadeTimer = setInterval(() => {
                if (this.disposed || this._hoverImg) {
                    this._stopImgBadgeTimers();
                    return;
                }
                this._imgBadgeAlpha = Math.max(0, this._imgBadgeAlpha - 0.08);
                if (this._imgBadgeAlpha <= 0.001) {
                    this._imgBadgeAlpha = 0;
                    this._stopImgBadgeTimers();
                }
                if (this._imgRect) {
                    window.RepaintRect(this._imgRect.x, this._imgRect.y, this._imgRect.w, this._imgRect.h);
                } else {
                    this._repaintIfVisible();
                }
            }, 25);
        }, 1000);
    },

    _cycleArtistImage() {
        if (!this._imgCandidates || this._imgCandidates.length <= 1) return;
        const total = this._imgCandidates.length;
        for (let step = 1; step <= total; step++) {
            const nextIdx = (this._imgIndex + step) % total;
            const cand = this._imgCandidates[nextIdx];
            if (!cand || !utils.IsFile(cand.path)) continue;
            try {
                const im = gdi.Image(cand.path);
                if (im && im.Width > 0 && im.Height > 0) {
                    this._imgIndex = nextIdx;
                    this.artistImg = im;
                    this._showImgBadge();
                    window.RepaintRect(this.x, this.y, this.w, this.h);
                    return;
                }
            } catch (e) {}
        }
    },

    _findFallbackArtistImage(artist, excludeTag = "") {
        if (!artist) return null;
        const safe = this._sanitizeFilename(artist);
        if (!safe) return null;
        const firstChar = safe.charAt(0).toLowerCase();
        const exTag = (excludeTag || "").toLowerCase();
        const exts = [".jpg", ".jpeg", ".png", ".webp"];

        // 1) Same artist folder: check all other parser suffixed images (<safe>.<tag>.<ext>)
        const artistDir = this._getArtistCacheDir(artist);
        for (let t = 0; t < this._PARSER_TAGS.length; t++) {
            const tag = this._PARSER_TAGS[t];
            if (exTag && tag === exTag) continue;
            for (let e = 0; e < exts.length; e++) {
                const p = `${artistDir}${safe}.${tag}${exts[e]}`;
                try {
                    if (utils.IsFile(p)) {
                        const im = gdi.Image(p);
                        if (im && im.Width > 0) return im;
                    }
                } catch (err) {}
            }
        }
        // Any other image file in the artist folder (supports future parsers automatically)
        try {
            if (typeof utils.IsDirectory === "function" && utils.IsDirectory(artistDir) && typeof utils.Glob === "function") {
                const files = utils.Glob(artistDir + "*.*");
                for (let i = 0; i < files.length; i++) {
                    if (/\.(jpg|jpeg|png|webp)$/i.test(files[i])) {
                        const im = gdi.Image(files[i]);
                        if (im && im.Width > 0) return im;
                    }
                }
            }
        } catch (err) {}

        // 2) Legacy per-source subfolder fallback (read-only)
        const legacyRoots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            legacyRoots.push(this.legacyCacheDir);
        }
        for (let r = 0; r < legacyRoots.length; r++) {
            const root = legacyRoots[r];
            if (!root) continue;
            for (let t = 0; t < this._PARSER_TAGS.length; t++) {
                const dir = `${root}${this._PARSER_TAGS[t]}\\`;
                for (let e = 0; e < exts.length; e++) {
                    const p = `${dir}${safe}${exts[e]}`;
                    try {
                        if (utils.IsFile(p)) {
                            const im = gdi.Image(p);
                            if (im && im.Width > 0) return im;
                        }
                    } catch (err) {}
                }
            }
        }

        // 3) WilB read-only cache fallback
        const wilbBase = fb.ProfilePath + "cache\\biography\\biography-cache\\";
        return this._findWilbArtistImage(wilbBase, firstChar, safe);
    },

    _readArtistTaggedCache(artist, tag, label) {
        const safe = this._sanitizeFilename(artist);
        const artistDir = this._getArtistCacheDir(artist);
        const base = `${artistDir}${safe}.${tag}`;

        const agg = this._readArtistAggMeta(artist);
        let meta = (agg && agg.sources && agg.sources[tag]) ? agg.sources[tag] : null;
        let bios = (meta && meta.bios && typeof meta.bios === "object") ? meta.bios : {};
        let activeBioLang = (meta && meta.activeBioLang) || (Object.keys(bios)[0] || "");
        let bodyText = (activeBioLang && bios[activeBioLang]) ? bios[activeBioLang] : ((meta && meta.text) || "");

        // One-time transparent migration from legacy <artist>.<tag>.txt (+ optional .meta.json)
        const legacyTxtPath = `${base}.txt`;
        const legacyMetaPath = `${base}.meta.json`;
        if (!bodyText && utils.IsFile(legacyTxtPath)) {
            const raw = this._cleanBioText(utils.ReadTextFile(legacyTxtPath, 65001));
            if (raw) {
                let legacyMeta = null;
                if (utils.IsFile(legacyMetaPath)) {
                    try {
                        legacyMeta = JSON.parse(utils.ReadTextFile(legacyMetaPath, 65001));
                    } catch (e) {
                        legacyMeta = null;
                    }
                }
                if (!meta && legacyMeta && typeof legacyMeta === "object") {
                    meta = legacyMeta;
                }
                if (legacyMeta && legacyMeta.bios && typeof legacyMeta.bios === "object" && Object.keys(legacyMeta.bios).length > 1) {
                    bios = legacyMeta.bios;
                    activeBioLang = legacyMeta.activeBioLang || Object.keys(bios)[0] || "";
                    bodyText = (activeBioLang && bios[activeBioLang]) ? bios[activeBioLang] : raw;
                } else {
                    // Strip any previously baked-in MusicBrainz / Discogs header lines to store pure body
                    let pure = this._stripMetaBlockFromText(raw, "mb", (agg && agg.mbText) || "", "");
                    pure = this._stripMetaBlockFromText(pure, "discogs", (agg && agg.discogsText) || "", "");
                    bodyText = pure || raw;
                }
                this._writeSourceMeta(artist, tag, {
                    sourceLabel: (meta && meta.sourceLabel) || label,
                    sourceUrl: (meta && meta.sourceUrl) || "",
                    text: bodyText,
                    bios: Object.keys(bios).length > 1 ? bios : undefined,
                    activeBioLang: Object.keys(bios).length > 1 ? activeBioLang : undefined
                });
                this._deleteFileSafe(legacyTxtPath);
                this._deleteFileSafe(legacyMetaPath);
            }
        }

        if (!bodyText) return null;

        const imgPath = `${base}.jpg`;
        let img = utils.IsFile(imgPath) ? gdi.Image(imgPath) : null;
        if (!img) {
            img = this._findFallbackArtistImage(artist, tag);
        }

        const latestAgg = this._readArtistAggMeta(artist);
        const filteredAgg = latestAgg ? this._buildFilteredAggMeta(artist, latestAgg) : null;
        const metaHeader = (filteredAgg && filteredAgg.metaHeader) || "";
        const rawMbUrl = (filteredAgg && filteredAgg.mbUrl) || "";
        const rawDgUrl = (filteredAgg && filteredAgg.discogsUrl) || "";
        const displayText = metaHeader ? `${metaHeader}\n\n${bodyText}` : bodyText;

        return {
            text: displayText,
            bodyText: bodyText,
            source: (meta && meta.sourceLabel) || label,
            image: img,
            sourceUrl: (meta && meta.sourceUrl) || "",
            mbUrl: (rawMbUrl && !this._isRejectedUrl(artist, rawMbUrl)) ? rawMbUrl : "",
            discogsUrl: (rawDgUrl && !this._isRejectedUrl(artist, rawDgUrl)) ? rawDgUrl : "",
            bios: bios,
            activeBioLang: activeBioLang,
            metaHeader: metaHeader,
            cacheTag: tag
        };
    },

    _readOwnCache(dir, safe, label, artist) {
        const txt = `${dir}${safe}.txt`;
        if (utils.IsFile(txt)) {
            const raw = this._cleanBioText(utils.ReadTextFile(txt, 65001));
            if (raw) {
                const imgPath = `${dir}${safe}.jpg`;
                let img = utils.IsFile(imgPath) ? gdi.Image(imgPath) : null;
                if (!img) {
                    img = this._findFallbackArtistImage(artist || safe);
                }
                let meta = null;
                const metaPath = `${dir}${safe}.meta.json`;
                if (utils.IsFile(metaPath)) {
                    try {
                        meta = JSON.parse(utils.ReadTextFile(metaPath, 65001));
                    } catch (e) {
                        meta = null;
                    }
                }
                return {
                    text: raw,
                    source: (meta && meta.sourceLabel) || label,
                    image: img,
                    sourceUrl: (meta && meta.sourceUrl) || "",
                    mbUrl: (meta && meta.mbUrl) || "",
                    discogsUrl: (meta && meta.discogsUrl) || "",
                    bios: (meta && meta.bios && typeof meta.bios === "object") ? meta.bios : {},
                    activeBioLang: (meta && meta.activeBioLang) || "",
                    metaHeader: (meta && meta.metaHeader) || ""
                };
            }
        }
        return null;
    },

    _findWilbBio(wilbBase, dirName, firstChar, safe) {
        const candidates = [
            `${wilbBase}biography\\${dirName}\\${firstChar}\\${safe}.txt`,
            `${wilbBase}biography\\${dirName}\\${safe.charAt(0)}\\${safe}.txt`
        ];
        for (let c = 0; c < candidates.length; c++) {
            if (utils.IsFile(candidates[c])) {
                const txt = this._cleanBioText(utils.ReadTextFile(candidates[c], 65001));
                if (txt && txt.length > 20) {
                    const img = this._findWilbArtistImage(wilbBase, firstChar, safe);
                    return { text: txt, image: img };
                }
            }
        }
        return null;
    },

    _findWilbArtistImage(wilbBase, firstChar, safeArtist) {
        try {
            const folder = `${wilbBase}art_img\\${firstChar}\\${safeArtist}\\`;
            if (utils.IsDirectory(folder) && typeof utils.Glob === "function") {
                const files = utils.Glob(folder + "*.*");
                for (let i = 0; i < files.length; i++) {
                    if (/\.(jpg|jpeg|png|webp)$/i.test(files[i])) {
                        const im = gdi.Image(files[i]);
                        if (im) return im;
                    }
                }
            }
        } catch (e) {}
        return null;
    },

    _tryLoadFromCaches(artist, src) {
        const safe = this._sanitizeFilename(artist);
        const firstChar = safe.charAt(0).toLowerCase();
        const wilbBase = fb.ProfilePath + "cache\\biography\\biography-cache\\";
        const legacyRoots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            legacyRoots.push(this.legacyCacheDir);
        }

        const tagLabelMap = Object.assign({
            wikipedia_zh: "Wikipedia (ZH)",
            wikipedia_ja: "Wikipedia (JA)",
            wikipedia_en: "Wikipedia (EN)"
        }, this._parserLabels);

        if (src === "auto" || src === "local") {
            const tags = src === "local"
                ? this._PARSER_TAGS.slice()
                : ["wikipedia_zh", "wikipedia_ja", "wikipedia_en"];

            // 1) New per-artist directory (<first>/<artist>/<artist>.<tag>.txt)
            for (let i = 0; i < tags.length; i++) {
                const hit = this._readArtistTaggedCache(artist, tags[i], tagLabelMap[tags[i]]);
                if (hit) return hit;
            }

            // 2) Legacy per-source folder fallback (read-only)
            for (let r = 0; r < legacyRoots.length; r++) {
                const root = legacyRoots[r];
                for (let i = 0; i < tags.length; i++) {
                    const hit = this._readOwnCache(`${root}${tags[i]}\\`, safe, tagLabelMap[tags[i]], artist);
                    if (hit) return hit;
                }
                const own = this._readOwnCache(root, safe, "MonoLite Cache (Wikipedia)", artist);
                if (own) return own;
            }

            // 3) WilB read-only cache
            const order = [
                { dir: "wikipedia", label: "Wikipedia (Local Cache)" },
                { dir: "lastfm", label: "Last.fm (Local Cache)" },
                { dir: "allmusic", label: "AllMusic (Local Cache)" }
            ];
            for (let i = 0; i < order.length; i++) {
                const hit = this._findWilbBio(wilbBase, order[i].dir, firstChar, safe);
                if (hit) return { text: hit.text, source: order[i].label, image: hit.image };
            }
            return null;
        }

        const singleTag = (src === "zh" || src === "ja" || src === "en") ? `wikipedia_${src}` : src;
        if (singleTag in tagLabelMap) {
            const hitNew = this._readArtistTaggedCache(artist, singleTag, tagLabelMap[singleTag]);
            if (hitNew) return hitNew;
            for (let r = 0; r < legacyRoots.length; r++) {
                const hitOld = this._readOwnCache(`${legacyRoots[r]}${singleTag}\\`, safe, tagLabelMap[singleTag], artist);
                if (hitOld) return hitOld;
            }
            if (src === "lastfm") {
                const hit = this._findWilbBio(wilbBase, "lastfm", firstChar, safe);
                if (hit) return { text: hit.text, source: "Last.fm (Local Cache)", image: hit.image };
            }
            return null;
        }

        return null;
    },

    // --- Network, file I/O & rejected-URL blacklist ------------------------
    _delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    },

    // Returns { ok, status, data } - never throws (supports GET / POST JSON)
    async _httpRequest(url, extraHeaders = null, method = "GET", body = null) {
        if (typeof http === "undefined" || typeof http.RequestAsync !== "function") {
            return { ok: false, status: 0, data: null };
        }
        try {
            const headers = {
                "Accept": "application/json",
                "User-Agent": this.USER_AGENT
            };
            if (extraHeaders && typeof extraHeaders === "object") {
                const hk = Object.keys(extraHeaders);
                for (let i = 0; i < hk.length; i++) {
                    headers[hk[i]] = extraHeaders[hk[i]];
                }
            }
            const opts = {
                Method: method || "GET",
                Headers: headers,
                Timeout: 15000
            };
            if (body !== null && body !== undefined) {
                opts.Body = body;
            }
            const task = http.RequestAsync(url, opts);
            const resp = await task.Result;
            const status = resp ? (resp.Status || 0) : 0;
            let data = null;
            if (resp && resp.Body) {
                try {
                    data = JSON.parse(resp.Body);
                } catch (e) {
                    data = null;
                }
            }
            return { ok: status >= 200 && status < 300 && !!data, status: status, data: data };
        } catch (e) {
            return { ok: false, status: 0, data: null };
        }
    },

    // Returns { ok, status, text } for HTML/text endpoints - never throws
    async _httpRequestText(url, extraHeaders = null) {
        if (typeof http === "undefined" || typeof http.RequestAsync !== "function") {
            return { ok: false, status: 0, text: "" };
        }
        try {
            const headers = {
                "Accept": "text/html,application/xhtml+xml,text/plain",
                "User-Agent": this.USER_AGENT
            };
            if (extraHeaders && typeof extraHeaders === "object") {
                const hk = Object.keys(extraHeaders);
                for (let i = 0; i < hk.length; i++) {
                    headers[hk[i]] = extraHeaders[hk[i]];
                }
            }
            const task = http.RequestAsync(url, {
                Method: "GET",
                Headers: headers,
                Timeout: 15000
            });
            const resp = await task.Result;
            const status = resp ? (resp.Status || 0) : 0;
            const text = (resp && typeof resp.Body === "string") ? resp.Body : "";
            return { ok: status >= 200 && status < 300 && !!text, status: status, text: text };
        } catch (e) {
            return { ok: false, status: 0, text: "" };
        }
    },

    _rejectedFilePath() {
        return `${this.localCacheDir}_rejected_urls.json`;
    },

    _normalizeRejectedUrl(url) {
        if (typeof url !== "string") return "";
        const trimmed = url.trim().replace(/#.*$/, "");
        if (!trimmed) return "";
        try {
            return decodeURIComponent(trimmed).toLowerCase();
        } catch (e) {
            return trimmed.toLowerCase();
        }
    },

    _loadRejectedMap() {
        if (this._rejectedMap !== null) return this._rejectedMap;
        this._rejectedMap = {};
        try {
            const p = this._rejectedFilePath();
            if (utils.IsFile(p)) {
                const parsed = JSON.parse(utils.ReadTextFile(p, 65001));
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    this._rejectedMap = parsed;
                }
            }
        } catch (e) {
            this._rejectedMap = {};
        }
        return this._rejectedMap;
    },

    _saveRejectedMap() {
        try {
            if (this._rejectedMap === null) return;
            utils.WriteTextFile(this._rejectedFilePath(), JSON.stringify(this._rejectedMap, null, 2), false);
        } catch (e) {}
    },

    _addRejectedUrl(artist, url) {
        const key = (artist || "").trim().toLowerCase();
        const norm = this._normalizeRejectedUrl(url);
        if (!key || !norm) return false;
        const map = this._loadRejectedMap();
        if (!Array.isArray(map[key])) map[key] = [];
        if (map[key].indexOf(norm) < 0) {
            map[key].push(norm);
            this._saveRejectedMap();
        }
        return true;
    },

    _isRejectedUrl(artist, url) {
        const key = (artist || "").trim().toLowerCase();
        const norm = this._normalizeRejectedUrl(url);
        if (!key || !norm) return false;
        const map = this._loadRejectedMap();
        return Array.isArray(map[key]) && map[key].indexOf(norm) >= 0;
    },

    _hasRejectedUrls(artist) {
        const key = (artist || "").trim().toLowerCase();
        if (!key) return false;
        const map = this._loadRejectedMap();
        return Array.isArray(map[key]) && map[key].length > 0;
    },

    _resetRejectedUrls(artist) {
        const key = (artist || "").trim().toLowerCase();
        if (!key) return;
        const map = this._loadRejectedMap();
        if (key in map) {
            delete map[key];
            this._saveRejectedMap();
        }
    },

    _deleteFileSafe(path) {
        if (!path || !utils.IsFile(path)) return;
        try {
            if (typeof utils.RemovePath === "function") {
                utils.RemovePath(path);
                return;
            }
        } catch (e) {}
        try {
            if (!this._fso) this._fso = new ActiveXObject("Scripting.FileSystemObject");
            if (this._fso.FileExists(path)) this._fso.DeleteFile(path, true);
        } catch (e) {}
    },

    _moveFileSafe(src, dst) {
        try {
            if (!this._fso) this._fso = new ActiveXObject("Scripting.FileSystemObject");
            if (this._fso.FileExists(dst)) this._fso.DeleteFile(dst, true);
            if (this._fso.FileExists(src)) {
                this._fso.MoveFile(src, dst);
                return true;
            }
        } catch (e) {}
        return false;
    },

    _isSafeHttpUrl(url) {
        return typeof url === "string" && /^https?:\/\/[^\s"'<>`\x00-\x1f\x7f]+$/i.test(url);
    },

    _openUrl(url) {
        if (!this._isSafeHttpUrl(url)) return;
        try {
            if (typeof utils.Run === "function") {
                utils.Run(url);
                return;
            }
        } catch (e) {}
        try {
            if (!this._wsh) this._wsh = new ActiveXObject("WScript.Shell");
            this._wsh.Run(`"${url}"`, 1, false);
        } catch (e) {}
    },

    async _downloadArtistImage(imgUrl, artist, tag, token) {
        const safe = this._sanitizeFilename(artist);
        const artistDir = this._ensureArtistCacheDir(artist);
        const dest = `${artistDir}${safe}.${tag}.jpg`;
        const fallbackLocal = () => {
            try {
                if (utils.IsFile(dest)) {
                    const im = gdi.Image(dest);
                    if (im && im.Width > 0) return im;
                }
            } catch (e) {}
            return this._findFallbackArtistImage(artist, tag);
        };

        if (!this._isSafeHttpUrl(imgUrl) || this._isRejectedUrl(artist, imgUrl) || typeof http === "undefined" || typeof http.DownloadAsync !== "function") {
            return (imgUrl && this._isRejectedUrl(artist, imgUrl)) ? null : fallbackLocal();
        }
        try {
            let task = null;
            try {
                // JSplitter's DownloadAsync writes to a unique temp file and atomically replaces dest on commit
                task = http.DownloadAsync(imgUrl, dest, {
                    Headers: { "User-Agent": this.USER_AGENT },
                    Timeout: 15000
                });
            } catch (e) {
                task = http.DownloadAsync(imgUrl, dest);
            }
            await task.Result;
            if (this._isStale(artist, token)) {
                return null;
            }
            if (utils.IsFile(dest)) {
                const im = gdi.Image(dest);
                if (im && im.Width > 0) return im;
                this._deleteFileSafe(dest);
            }
        } catch (e) {}
        return fallbackLocal();
    },

    // --- Text layout & rendering -------------------------------------------
    _setParagraphs(text) {
        const rawList = (text || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
        this.paragraphs = rawList.map((s) => {
            if (s.startsWith("## ")) {
                return { text: s.slice(3).trim(), isHeading: true };
            }
            return { text: s, isHeading: false };
        });
        this.lastWrapW = 0;
    },

    _wrapParagraphs(gr, fBody, fHeading, maxW) {
        if (maxW <= S(40)) return;
        if (this.lastWrapW === maxW) return;
        this.lastWrapW = maxW;
        this.wrappedLines = [];

        for (let p = 0; p < this.paragraphs.length; p++) {
            const paraObj = this.paragraphs[p];
            const para = paraObj.text;
            const isHeading = paraObj.isHeading;
            const font = isHeading ? fHeading : fBody;
            let line = "";
            const tokens = para.match(/[\u4e00-\u9fff\u3040-\u30ff\uff00-\uffef]|[^\s\u4e00-\u9fff\u3040-\u30ff\uff00-\uffef]+|\s+/g) || [para];
            for (let t = 0; t < tokens.length; t++) {
                const tok = tokens[t];
                const test = line + tok;
                if (line.length > 0 && gr.CalcTextWidth(test, font) > maxW) {
                    this.wrappedLines.push({ text: line.trimEnd(), isHeading: isHeading });
                    line = tok.trimStart();
                } else {
                    line = test;
                }
            }
            if (line.trim()) this.wrappedLines.push({ text: line.trimEnd(), isHeading: isHeading });
            if (p < this.paragraphs.length - 1) {
                this.wrappedLines.push({ text: "", isHeading: false });
            }
        }
    },

    _drawVertClippedImg(gr, img, dx, dy, dw, dh, clipTop, clipBot) {
        if (!img || dw <= 0 || dh <= 0) return;
        const visTop = Math.max(dy, clipTop);
        const visBot = Math.min(dy + dh, clipBot);
        if (visBot <= visTop) return;
        const sy = Math.round(((visTop - dy) / dh) * img.Height);
        const sh = Math.max(1, Math.round(((visBot - visTop) / dh) * img.Height));
        gr.DrawImage(img, Math.round(dx), Math.round(visTop), Math.round(dw), Math.round(visBot - visTop), 0, sy, img.Width, Math.min(sh, img.Height - sy), 0, 255);
    },

    _getScrollbarGeom() {
        const bodyTop = this._bodyTop;
        const bodyH = Math.max(S(40), this._bodyH);
        const maxScroll = Math.max(0, this.totalContentH - bodyH);
        const sbX = this.x + this.w - this.scrollW - S(4);
        const thumbH = Math.max(S(28), Math.round((bodyH / Math.max(1, this.totalContentH)) * bodyH));
        const thumbY = bodyTop + Math.round((this.scrollY / Math.max(1, maxScroll)) * (bodyH - thumbH));
        return { sbX, bodyTop, bodyH, thumbY, thumbH, maxScroll };
    },

    _clampScroll() {
        const maxS = Math.max(0, this.totalContentH - this._bodyH);
        if (this.scrollY > maxS) this.scrollY = maxS;
        if (this.scrollY < 0) this.scrollY = 0;
    },

    paint(gr) {
        if (this.w <= 10 || this.h <= 10) return;
        if (this._hasPending || (!this.currentArtist && !this.bioText)) this.ensureLoaded();

        gr.FillSolidRect(this.x, this.y, this.w, this.h, COL.bg);
        gr.SetInterpolationMode(7);
        gr.SetTextRenderingHint(5);

        const pad = S(24);
        const wideMode = this.w >= S(680);
        const cardW = wideMode ? Math.min(S(280), Math.round(this.w * 0.32)) : 0;

        // 1. Left Album Card (in wide 4K layout)
        if (wideMode) {
            const imgBoxSize = cardW;
            const imgX = this.x + pad;
            const imgY = this.y + pad;

            gr.FillSolidRect(imgX + S1(2), imgY + S1(2), imgBoxSize, imgBoxSize, RGBA(0, 0, 0, 32));
            gr.FillSolidRect(imgX, imgY, imgBoxSize, imgBoxSize, COL.white);

            const dispImg = (this.metadb ? (ArtCache.get(this.metadb, AlbumArtId.front) || ArtCache.get(this.metadb, AlbumArtId.artist)) : null) || this.artistImg;
            if (dispImg) {
                drawImgContain(gr, dispImg, imgX + S(6), imgY + S(6), imgBoxSize - S(12), imgBoxSize - S(12), 255);
            } else {
                drawImgContain(gr, SkinImages.get("disc.png"), imgX + S(24), imgY + S(24), imgBoxSize - S(48), imgBoxSize - S(48), 200);
            }
            gr.DrawRect(imgX, imgY, imgBoxSize - 1, imgBoxSize - 1, 1, COL.topBorder);

            if (this.metadb) {
                const albStr = this.tfAlbum.EvalWithMetadb(this.metadb);
                gr.GdiDrawText(albStr, Fonts.get(12, 0), COL.grpSub, imgX, imgY + imgBoxSize + S(10), imgBoxSize, S(24), DT_CV);
            }
        }

        // 2. Right Scrollable Biography Article Column
        const textX = wideMode ? (this.x + pad * 2 + cardW) : (this.x + pad);
        const textW = Math.max(S(100), this.x + this.w - textX - pad);
        const contentW = Math.max(S(80), textW - this.scrollW - S(8));

        const fHeader = Fonts.get(22, 1);
        const fBadge = Fonts.get(11, 0);
        const fSection = Fonts.get(14, 1);
        const fBody = Fonts.get(13, 0);

        const headerY = this.y + pad;
        const artistTitle = this.currentArtist || "Biography";

        // Measure active pills (right-to-left order: [Source] <- [MusicBrainz] <- [Discogs])
        this._srcBtnRect = null;
        this._mbBtnRect = null;
        this._discogsBtnRect = null;
        const pillH = S(22);
        const pillGap = S(8);
        const pills = [];
        if (this.bioSource) {
            pills.push({
                kind: "source",
                label: this.bioSource,
                w: gr.CalcTextWidth(this.bioSource, fBadge) + S(18),
                clickable: !!this.bioSourceUrl
            });
        }
        if (this.mbUrl) {
            pills.push({
                kind: "mb",
                label: "MusicBrainz",
                w: gr.CalcTextWidth("MusicBrainz", fBadge) + S(18),
                clickable: true
            });
        }
        if (this.discogsUrl) {
            pills.push({
                kind: "discogs",
                label: "Discogs",
                w: gr.CalcTextWidth("Discogs", fBadge) + S(18),
                clickable: true
            });
        }

        let totalPillsW = 0;
        for (let i = 0; i < pills.length; i++) {
            totalPillsW += pills[i].w + (i > 0 ? pillGap : 0);
        }
        const titleW = gr.CalcTextWidth(artistTitle, fHeader);
        const singleLineTitleMaxW = pills.length > 0 ? (textW - totalPillsW - S(14)) : textW;
        const wrapPills = pills.length > 0 && titleW > singleLineTitleMaxW;

        const titleMaxW = wrapPills ? textW : Math.max(S(60), singleLineTitleMaxW);
        gr.GdiDrawText(artistTitle, fHeader, COL.grpTitle, textX, headerY, titleMaxW, S(34), DT_LV);

        // Draw right-aligned pills either inline with title or on a second row when title would be truncated
        const pillY = wrapPills ? (headerY + S(38)) : (headerY + S(6));
        let pillsRight = textX + textW;
        for (let i = 0; i < pills.length; i++) {
            const p = pills[i];
            const px = pillsRight - p.w;
            const hov = this._hoverBtn === p.kind && p.clickable;
            const bgCol = p.kind === "source"
                ? (hov ? RGB(164, 191, 71) : COL.badgePlaying)
                : (hov ? RGB(72, 72, 76) : COL.badgeNormal);
            gr.FillRoundRect(px, pillY, p.w, pillH, S(4), S(4), bgCol);
            gr.GdiDrawText(p.label, fBadge, COL.white, px, pillY, p.w, pillH, DT_CV);
            if (p.clickable) {
                const rect = { x: px, y: pillY, w: p.w, h: pillH };
                if (p.kind === "source") this._srcBtnRect = rect;
                else if (p.kind === "mb") this._mbBtnRect = rect;
                else if (p.kind === "discogs") this._discogsBtnRect = rect;
            }
            pillsRight = px - pillGap;
        }

        const divY = wrapPills ? (pillY + pillH + S(10)) : (headerY + S(42));
        gr.FillSolidRect(textX, divY, textW, S1(1), COL.topBorder);

        // Multi-language selector bar (shown when parser returned 2+ biography languages)
        this._langBtnRects = [];
        const langCodes = this.bioLangs ? Object.keys(this.bioLangs) : [];
        let bodyTop = divY + S(14);
        if (langCodes.length > 1) {
            let lx = textX;
            const ly = divY + S(10);
            const lh = S(21);
            for (let i = 0; i < langCodes.length; i++) {
                const code = langCodes[i];
                const lw = gr.CalcTextWidth(code, fBadge) + S(16);
                if (lx + lw > textX + contentW) break;
                const active = code === this.activeBioLang;
                const hov = this._hoverLang === code;
                const bg = active ? COL.badgePlaying : (hov ? RGB(222, 224, 228) : COL.white);
                const fg = active ? COL.white : COL.grpTitle;
                gr.FillRoundRect(lx, ly, lw, lh, S(4), S(4), bg);
                if (!active) gr.DrawRoundRect(lx, ly, lw, lh, S(4), S(4), 1, COL.topBorder);
                gr.GdiDrawText(code, fBadge, fg, lx, ly, lw, lh, DT_CV);
                this._langBtnRects.push({ code: code, x: lx, y: ly, w: lw, h: lh });
                lx += lw + S(6);
            }
            bodyTop = ly + lh + S(12);
        }
        const bodyBot = this.y + this.h - S(12);
        const bodyH = Math.max(S(40), bodyBot - bodyTop);
        this._bodyTop = bodyTop;
        this._bodyH = bodyH;
        const lineH = S(23);

        // Top Artist Portrait inside scrollable article
        let imgBlockH = 0;
        let imgLayout = null;
        if (this.artistImg && this.artistImg.Width > 0 && this.artistImg.Height > 0) {
            const maxImgW = Math.min(contentW - S(12), S(440));
            const maxImgH = S(220);
            const ratio = Math.min(maxImgW / this.artistImg.Width, maxImgH / this.artistImg.Height, 1.0);
            const dw = Math.max(S(60), Math.round(this.artistImg.Width * ratio));
            const dh = Math.max(S(60), Math.round(this.artistImg.Height * ratio));
            const dx = Math.round(textX + (contentW - dw) / 2);
            imgLayout = { dx, dw, dh };
            imgBlockH = dh + S(22);
        }

        this._wrapParagraphs(gr, fBody, fSection, contentW);
        this.totalContentH = imgBlockH + this.wrappedLines.length * lineH;
        this._clampScroll();

        this._imgRect = null;
        if (imgLayout) {
            const imgY = bodyTop - Math.round(this.scrollY);
            const framePad = S(4);
            const fTop = Math.max(bodyTop, imgY - framePad);
            const fBot = Math.min(bodyBot, imgY + imgLayout.dh + framePad);
            if (fBot > fTop) {
                const fx = imgLayout.dx - framePad;
                const fw = imgLayout.dw + framePad * 2;
                const fh = fBot - fTop;
                this._imgRect = { x: fx, y: fTop, w: fw, h: fh };
                gr.FillSolidRect(fx, fTop, fw, fh, COL.white);
                this._drawVertClippedImg(gr, this.artistImg, imgLayout.dx, imgY, imgLayout.dw, imgLayout.dh, bodyTop, bodyBot);
                gr.DrawRect(fx, fTop, fw - 1, fh - 1, 1, COL.topBorder);

                // Subtle source badge when multiple locally cached source images exist (fades out 1s after mouse leaves)
                if (this._imgCandidates.length > 1 && this._imgBadgeAlpha > 0.01) {
                    const cand = this._getCurrentImageCandidate();
                    const tagText = `${(cand && cand.label) || "Image"}  ${this._imgIndex + 1}/${this._imgCandidates.length}`;
                    const fTag = Fonts.get(10, 0);
                    const tw = gr.CalcTextWidth(tagText, fTag) + S(12);
                    const th = S(18);
                    const bx = imgLayout.dx + imgLayout.dw - tw - S(5);
                    const by = imgY + imgLayout.dh - th - S(5);
                    if (by >= bodyTop && by + th <= bodyBot) {
                        const bgAlpha = Math.round(185 * this._imgBadgeAlpha);
                        const txtAlpha = Math.round(255 * this._imgBadgeAlpha);
                        gr.FillRoundRect(bx, by, tw, th, S(3), S(3), RGBA(25, 25, 28, bgAlpha));
                        gr.GdiDrawText(tagText, fTag, RGBA(255, 255, 255, txtAlpha), bx, by, tw, th, DT_CV);
                    }
                }
            }
        }

        const textStartY = bodyTop + imgBlockH;
        const relScroll = Math.max(0, this.scrollY - imgBlockH);
        const firstLine = Math.max(0, Math.floor(relScroll / lineH));
        for (let i = firstLine; i < this.wrappedLines.length; i++) {
            const ly = textStartY + i * lineH - this.scrollY;
            if (ly + lineH > bodyBot + S(4)) break;
            if (ly < bodyTop - S(4)) continue;
            const entry = this.wrappedLines[i];
            if (entry && entry.text) {
                gr.GdiDrawText(
                    entry.text,
                    entry.isHeading ? fSection : fBody,
                    entry.isHeading ? COL.grpTitle : COL.rowText,
                    textX,
                    ly,
                    contentW,
                    lineH,
                    DT_LV
                );
            }
        }

        if (this.totalContentH > bodyH) {
            const sb = this._getScrollbarGeom();
            const col = (this.dragScroll || this.scrollHover) ? COL.scrollThumbHover : COL.scrollThumb;
            const sbPad = S1(2);
            const tw = Math.max(2, this.scrollW - sbPad * 2);
            const th = Math.max(6, sb.thumbH - sbPad * 2);
            const rx = Math.max(1, Math.min(S(3), Math.floor(tw / 2)));
            const ry = Math.max(1, Math.min(S(3), Math.floor(th / 2)));
            gr.FillSolidRect(sb.sbX, sb.bodyTop, this.scrollW, sb.bodyH, RGB(236, 236, 238));
            gr.FillRoundRect(sb.sbX + sbPad, sb.thumbY + sbPad, tw, th, rx, ry, col);
        }
    },

    // --- Mouse, keyboard & context menu ------------------------------------
    _inRect(x, y, r) {
        return !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    },

    onMouseMove(x, y, mask) {
        if (this.dragScroll) {
            if (typeof mask === "number" && (mask & MK_LBUTTON) === 0) {
                this.dragScroll = false;
            } else {
                const sb = this._getScrollbarGeom();
                const avail = Math.max(1, sb.bodyH - sb.thumbH);
                const dy = y - this.dragScrollStartY;
                this.scrollY = this.dragScrollInitY + (dy / avail) * sb.maxScroll;
                this._clampScroll();
                window.RepaintRect(this.x, this.y, this.w, this.h);
                return;
            }
        }

        let newHoverBtn = null;
        if (this._inRect(x, y, this._srcBtnRect) && this.bioSourceUrl) newHoverBtn = "source";
        else if (this._inRect(x, y, this._mbBtnRect) && this.mbUrl) newHoverBtn = "mb";
        else if (this._inRect(x, y, this._discogsBtnRect) && this.discogsUrl) newHoverBtn = "discogs";

        let newHoverLang = "";
        for (let i = 0; i < this._langBtnRects.length; i++) {
            if (this._inRect(x, y, this._langBtnRects[i])) {
                newHoverLang = this._langBtnRects[i].code;
                break;
            }
        }

        const newHoverImg = !!(this._imgCandidates.length > 1 && this._inRect(x, y, this._imgRect));

        if (newHoverBtn !== this._hoverBtn || newHoverLang !== this._hoverLang || newHoverImg !== this._hoverImg) {
            const imgChanged = (newHoverImg !== this._hoverImg);
            this._hoverBtn = newHoverBtn;
            this._hoverLang = newHoverLang;
            this._hoverImg = newHoverImg;
            if (imgChanged) {
                if (newHoverImg) this._showImgBadge();
                else this._scheduleImgBadgeFade();
            }
            window.SetCursor((newHoverBtn || newHoverLang || newHoverImg) ? IDC_HAND : IDC_ARROW);
            if (imgChanged && this._imgRect) {
                window.RepaintRect(this._imgRect.x, this._imgRect.y, this._imgRect.w, this._imgRect.h);
            } else {
                window.RepaintRect(this.x, this.y, this.w, Math.max(S(110), this._bodyTop - this.y));
            }
        } else if (newHoverBtn || newHoverLang || newHoverImg) {
            window.SetCursor(IDC_HAND);
        }

        const needScroll = this.totalContentH > this._bodyH;
        const sb = this._getScrollbarGeom();
        const over = needScroll && x >= sb.sbX - S(4) && x <= sb.sbX + this.scrollW + S(4) && y >= sb.bodyTop && y <= sb.bodyTop + sb.bodyH;
        if (over !== this.scrollHover) {
            this.scrollHover = over;
            window.RepaintRect(sb.sbX - S(2), sb.bodyTop, this.scrollW + S(4), sb.bodyH);
        }
    },

    onMouseLeave() {
        if (this._hoverBtn || this._hoverLang || this._hoverImg) {
            const hadImg = this._hoverImg;
            this._hoverBtn = null;
            this._hoverLang = "";
            this._hoverImg = false;
            if (hadImg) this._scheduleImgBadgeFade();
            window.SetCursor(IDC_ARROW);
            if (hadImg && this._imgRect) {
                window.RepaintRect(this._imgRect.x, this._imgRect.y, this._imgRect.w, this._imgRect.h);
            }
            window.RepaintRect(this.x, this.y, this.w, Math.max(S(110), this._bodyTop - this.y));
        }
        if (this.scrollHover) {
            this.scrollHover = false;
            const sb = this._getScrollbarGeom();
            window.RepaintRect(sb.sbX - S(2), sb.bodyTop, this.scrollW + S(4), sb.bodyH);
        }
    },

    onMouseLDown(x, y) {
        if (this._inRect(x, y, this._srcBtnRect) && this.bioSourceUrl) {
            this._openUrl(this.bioSourceUrl);
            return;
        }
        if (this._inRect(x, y, this._mbBtnRect) && this.mbUrl) {
            this._openUrl(this.mbUrl);
            return;
        }
        if (this._inRect(x, y, this._discogsBtnRect) && this.discogsUrl) {
            this._openUrl(this.discogsUrl);
            return;
        }
        for (let i = 0; i < this._langBtnRects.length; i++) {
            if (this._inRect(x, y, this._langBtnRects[i])) {
                this._switchBioLang(this._langBtnRects[i].code);
                return;
            }
        }
        if (this._inRect(x, y, this._imgRect)) {
            if (this._imgCandidates.length > 1) {
                this._cycleArtistImage();
            }
            return;
        }
        if (this.totalContentH <= this._bodyH) return;
        const sb = this._getScrollbarGeom();
        if (x >= sb.sbX - S(4) && x <= sb.sbX + this.scrollW + S(4) && y >= sb.bodyTop && y <= sb.bodyTop + sb.bodyH) {
            if (y >= sb.thumbY && y <= sb.thumbY + sb.thumbH) {
                this.dragScroll = true;
                this.dragScrollStartY = y;
                this.dragScrollInitY = this.scrollY;
            } else {
                const ratio = (y - sb.bodyTop - sb.thumbH / 2) / Math.max(1, sb.bodyH - sb.thumbH);
                this.scrollY = ratio * sb.maxScroll;
                this._clampScroll();
                window.RepaintRect(this.x, this.y, this.w, this.h);
            }
        }
    },

    onMouseLUp() {
        this.dragScroll = false;
    },

    onKeyDown(vkey) {
        if (this.totalContentH <= this._bodyH) return;
        const pageStep = Math.max(S(60), this._bodyH - S(46));
        const lineStep = S(46);
        let changed = true;

        if (vkey === VK_PGDN) this.scrollY += pageStep;
        else if (vkey === VK_PGUP) this.scrollY -= pageStep;
        else if (vkey === VK_HOME) this.scrollY = 0;
        else if (vkey === VK_END) this.scrollY = this.totalContentH;
        else if (vkey === VK_DOWN) this.scrollY += lineStep;
        else if (vkey === VK_UP) this.scrollY -= lineStep;
        else changed = false;

        if (changed) {
            this._clampScroll();
            window.RepaintRect(this.x, this.y, this.w, this.h);
        }
    },

    _clearArtistImageFiles(artist) {
        if (!artist) return;
        const safe = this._sanitizeFilename(artist);
        const artistDir = this._getArtistCacheDir(artist);
        const exts = [".jpg", ".jpeg", ".png", ".webp", ".jpg.tmp"];
        for (let t = 0; t < this._PARSER_TAGS.length; t++) {
            for (let e = 0; e < exts.length; e++) {
                this._deleteFileSafe(`${artistDir}${safe}.${this._PARSER_TAGS[t]}${exts[e]}`);
            }
        }
        // Also clean any legacy folder images
        const roots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            roots.push(this.legacyCacheDir);
        }
        for (let r = 0; r < roots.length; r++) {
            const root = roots[r];
            if (!root) continue;
            for (let t = 0; t < this._PARSER_TAGS.length; t++) {
                const dir = `${root}${this._PARSER_TAGS[t]}\\`;
                for (let e = 0; e < exts.length; e++) {
                    this._deleteFileSafe(`${dir}${safe}${exts[e]}`);
                }
            }
        }
    },

    _clearArtistImage() {
        const artist = this.currentArtist;
        if (!artist) return;
        this._clearArtistImageFiles(artist);
        this.artistImg = null;
        this._imgRect = null;
        this._hoverImg = false;
        this._stopImgBadgeTimers();
        this._imgBadgeAlpha = 0;
        this._imgCandidates = [];
        this._imgIndex = 0;
        this.scrollY = 0;
        window.Repaint();
    },

    _markCurrentImageIncorrect() {
        const artist = this.currentArtist;
        const cand = this._getCurrentImageCandidate();
        if (!artist || !cand) return;

        // Blacklist only this source's image URL (does not affect biography text or other sources' images)
        if (cand.imgUrl) {
            this._addRejectedUrl(artist, cand.imgUrl);
        }
        // Delete only this source's cached image file (never delete read-only WilB files)
        if (cand.tag !== "wilb" && cand.path) {
            this._deleteFileSafe(cand.path);
        }

        // Remove from current cycle list and display next available local image (or none)
        this._imgCandidates.splice(this._imgIndex, 1);
        if (this._imgCandidates.length > 0) {
            if (this._imgIndex >= this._imgCandidates.length) this._imgIndex = 0;
            const next = this._getCurrentImageCandidate();
            let nextImg = null;
            if (next && utils.IsFile(next.path)) {
                try { nextImg = gdi.Image(next.path); } catch (e) {}
            }
            this.artistImg = (nextImg && nextImg.Width > 0) ? nextImg : null;
        } else {
            this.artistImg = null;
            this._imgRect = null;
            this._hoverImg = false;
            this._imgIndex = 0;
        }
        window.Repaint();
    },

    _clearArtistBiography(extraNote = "") {
        const artist = this.currentArtist;
        if (!artist) return;
        this._loadToken++;
        const safe = this._sanitizeFilename(artist);
        const artistDir = this._getArtistCacheDir(artist);
        for (let t = 0; t < this._PARSER_TAGS.length; t++) {
            this._deleteFileSafe(`${artistDir}${safe}.${this._PARSER_TAGS[t]}.txt`);
            this._deleteFileSafe(`${artistDir}${safe}.${this._PARSER_TAGS[t]}.meta.json`);
        }
        this._deleteFileSafe(`${artistDir}_meta.json`);
        if (this._artistAggCache && this._artistAggCache.key === artist.trim().toLowerCase()) {
            this._artistAggCache = null;
        }
        this._clearMissCache(artist);
        // Also clean any legacy folder cache files
        const roots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            roots.push(this.legacyCacheDir);
        }
        for (let r = 0; r < roots.length; r++) {
            const root = roots[r];
            if (!root) continue;
            for (let t = 0; t < this._PARSER_TAGS.length; t++) {
                const dir = `${root}${this._PARSER_TAGS[t]}\\`;
                this._deleteFileSafe(`${dir}${safe}.txt`);
                this._deleteFileSafe(`${dir}${safe}.meta.json`);
            }
        }
        this._clearArtistImageFiles(artist);
        this.loading = false;
        this.artistImg = null;
        this._imgRect = null;
        this._hoverImg = false;
        this._stopImgBadgeTimers();
        this._imgBadgeAlpha = 0;
        this._imgCandidates = [];
        this._imgIndex = 0;
        this.bioSource = "";
        this.bioSourceUrl = "";
        this.mbUrl = "";
        this.discogsUrl = "";
        this.bioLangs = {};
        this.activeBioLang = "";
        this.bioMetaHeader = "";
        this.scrollY = 0;
        this.bioText = `Biography and image cleared for "${artist}".${extraNote}\n\nRight-click -> "Refresh Biography Online" to fetch again.`;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    _stripMetaBlockFromText(fullText, which, knownBlock = "", knownProfile = "") {
        let s = String(fullText || "").replace(/\r\n/g, "\n");
        if (!s.trim()) return "";

        const knownLines = knownBlock
            ? new Set(String(knownBlock).replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean))
            : null;
        const prefixRe = which === "mb"
            ? /^(?:Type|Origin|Active|Genres):\s/
            : /^(?:Real Name|Members|Aliases):\s/;
        const anyMetaRe = /^(?:Type|Origin|Active|Genres|Real Name|Members|Aliases):\s/;

        // Remove matching lines from the leading metadata header block only
        const lines = s.split("\n");
        const out = [];
        let inHeader = true;
        for (let i = 0; i < lines.length; i++) {
            const trimmed = lines[i].trim();
            if (inHeader) {
                if (!trimmed) {
                    if (out.length > 0) inHeader = false;
                    out.push(lines[i]);
                    continue;
                }
                const matchKnown = !!(knownLines && knownLines.has(trimmed));
                const matchPrefix = prefixRe.test(trimmed);
                if (matchKnown || matchPrefix) {
                    continue;
                }
                if (!anyMetaRe.test(trimmed)) {
                    inHeader = false;
                }
            }
            out.push(lines[i]);
        }
        s = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();

        // For Discogs, also remove its profile body if present (e.g. meta-only fallback view)
        if (which === "discogs" && knownProfile) {
            const prof = String(knownProfile).replace(/\r\n/g, "\n").trim();
            if (prof) {
                const idx = s.indexOf(prof);
                if (idx >= 0) {
                    s = (s.slice(0, idx) + s.slice(idx + prof.length)).replace(/\n{3,}/g, "\n\n").trim();
                }
            }
        }
        return s;
    },

    _markMetaSourceIncorrect(which) {
        const artist = this.currentArtist;
        if (!artist) return;
        const isMb = which === "mb";
        const url = isMb ? this.mbUrl : this.discogsUrl;
        if (!url) return;

        this._addRejectedUrl(artist, url);

        // Read existing unified metadata so we know exact lines/profile to remove
        const existingAgg = this._readArtistAggMeta(artist) || {
            metaHeader: this.bioMetaHeader || "",
            mbText: "",
            mbUrl: this.mbUrl || "",
            discogsText: "",
            discogsUrl: this.discogsUrl || "",
            discogsProfile: "",
            sources: {}
        };
        const knownBlock = isMb ? (existingAgg.mbText || "") : (existingAgg.discogsText || "");
        const knownProfile = isMb ? "" : (existingAgg.discogsProfile || "");

        // Update unified _meta.json (preserves all cached sources cleanly)
        const updatedAgg = {
            metaHeader: this._stripMetaBlockFromText(existingAgg.metaHeader || this.bioMetaHeader || "", which, knownBlock, ""),
            mbText: isMb ? "" : (existingAgg.mbText || ""),
            mbUrl: isMb ? "" : (existingAgg.mbUrl || ""),
            discogsText: isMb ? (existingAgg.discogsText || "") : "",
            discogsUrl: isMb ? (existingAgg.discogsUrl || "") : "",
            discogsProfile: isMb ? (existingAgg.discogsProfile || "") : "",
            sources: existingAgg.sources || {}
        };
        if (updatedAgg.mbText || updatedAgg.discogsText) {
            updatedAgg.metaHeader = [updatedAgg.mbText, updatedAgg.discogsText].filter(Boolean).join("\n").trim();
        }
        this._saveUnifiedArtistMeta(artist, updatedAgg);

        // Remove only the rejected site's pill & text from the current page
        if (isMb) this.mbUrl = "";
        else this.discogsUrl = "";
        this.bioMetaHeader = updatedAgg.metaHeader;

        let newText = "";
        if (this._activeBioBody) {
            newText = this.bioMetaHeader ? `${this.bioMetaHeader}\n\n${this._activeBioBody}` : this._activeBioBody;
        } else {
            newText = this._stripMetaBlockFromText(this.bioText, which, knownBlock, knownProfile);
        }

        if (!newText) {
            const label = isMb ? "MusicBrainz" : "Discogs";
            newText = `${label} information for "${artist}" has been marked as incorrect and removed.\n\nRight-click -> "Reset Incorrect Marks" to undo, or switch Biography Source.`;
        }
        this.bioText = newText;
        this._setParagraphs(this.bioText);
        this._clampScroll();
        window.Repaint();
    },

    _markBiographyIncorrect() {
        const artist = this.currentArtist;
        if (!artist || !this.bioSourceUrl) return;

        const sourceLabel = this.bioSource || "Biography";
        this._addRejectedUrl(artist, this.bioSourceUrl);

        // Delete only the current primary source's cached entry & image (preserve MusicBrainz/Discogs & other sources)
        const safe = this._sanitizeFilename(artist);
        const artistDir = this._getArtistCacheDir(artist);
        const tag = this._activeCacheTag;
        if (tag) {
            this._deleteFileSafe(`${artistDir}${safe}.${tag}.txt`);
            this._deleteFileSafe(`${artistDir}${safe}.${tag}.meta.json`);
            this._removeSourceMeta(artist, tag);
            const exts = [".jpg", ".jpeg", ".png", ".webp", ".jpg.tmp"];
            for (let e = 0; e < exts.length; e++) {
                this._deleteFileSafe(`${artistDir}${safe}.${tag}${exts[e]}`);
            }
        }

        // Remove primary source info while keeping valid MusicBrainz / Discogs info intact
        this._loadToken++;
        this.loading = false;
        this.bioSource = "";
        this.bioSourceUrl = "";
        this.bioLangs = {};
        this.activeBioLang = "";
        this._activeBioBody = "";
        this._activeCacheTag = "";
        this.artistImg = null;
        this._imgRect = null;
        this._hoverImg = false;
        this._stopImgBadgeTimers();
        this._imgBadgeAlpha = 0;
        this._imgCandidates = [];
        this._imgIndex = 0;
        this.scrollY = 0;

        const agg = this._readArtistAggMeta(artist);
        const filteredAgg = agg ? this._buildFilteredAggMeta(artist, agg) : null;
        const metaHeader = (filteredAgg && filteredAgg.metaHeader) || this.bioMetaHeader || "";
        const discogsProfile = (filteredAgg && filteredAgg.discogsProfile) || "";
        this.bioMetaHeader = metaHeader;
        if (filteredAgg) {
            this.mbUrl = filteredAgg.mbUrl || "";
            this.discogsUrl = filteredAgg.discogsUrl || "";
        }

        if (metaHeader || discogsProfile || this.mbUrl || this.discogsUrl) {
            this.bioText = (metaHeader && discogsProfile)
                ? `${metaHeader}\n\n${discogsProfile}`
                : (metaHeader || discogsProfile || `${sourceLabel} page marked as incorrect and removed.`);
        } else {
            this.bioText = `${sourceLabel} biography for "${artist}" has been marked as incorrect and removed.\n\nThis source page will be skipped on future lookups. Right-click -> "Refresh Biography Online" to fetch again, or switch Biography Source.`;
        }
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    onMouseRUp(x, y) {
        const menu = window.CreatePopupMenu();
        const disabled = this._isDisabled();
        const canRefresh = !disabled && !!this.currentArtist;
        menu.AppendMenuItem(canRefresh ? MF_STRING : (MF_STRING | MF_GRAYED), 1, "Refresh Biography Online");

        const sub = window.CreatePopupMenu();
        const curSrc = this._getSource();
        let curIdx = 0;
        for (let i = 0; i < this.SOURCES.length; i++) {
            sub.AppendMenuItem(MF_STRING, 11 + i, this.SOURCES[i].label);
            if (this.SOURCES[i].id === curSrc) curIdx = i;
        }
        sub.CheckMenuRadioItem(11, 11 + this.SOURCES.length - 1, 11 + curIdx);
        sub.AppendTo(menu, MF_STRING, "Biography Source");

        menu.AppendMenuSeparator();
        const hasRejected = !!(this.currentArtist && this._hasRejectedUrls(this.currentArtist));
        const overMb = !!(this._inRect(x, y, this._mbBtnRect) && this.mbUrl);
        const overDiscogs = !!(this._inRect(x, y, this._discogsBtnRect) && this.discogsUrl);
        const curImgCand = this._getCurrentImageCandidate();
        const overImg = !!(this._inRect(x, y, this._imgRect) && this.artistImg && curImgCand);
        const markTarget = overMb ? "mb" : (overDiscogs ? "discogs" : (overImg ? "image" : "source"));
        const markLabel = overMb
            ? "Mark MusicBrainz as Incorrect"
            : (overDiscogs
                ? "Mark Discogs as Incorrect"
                : (overImg
                    ? `Mark Image as Incorrect (${curImgCand.label})`
                    : "Mark Biography as Incorrect"));
        const canMark = overMb ? !!this.mbUrl : (overDiscogs ? !!this.discogsUrl : (overImg ? true : !!this.bioSourceUrl));

        if (this.currentArtist) {
            menu.AppendMenuItem(MF_STRING, 4, "Clear Artist Image");
            menu.AppendMenuItem(MF_STRING, 5, "Clear Artist Biography");
            menu.AppendMenuItem(canMark ? MF_STRING : (MF_STRING | MF_GRAYED), 7, markLabel);
            if (hasRejected) {
                menu.AppendMenuItem(MF_STRING, 8, "Reset Incorrect Marks");
            }
        }
        menu.AppendMenuItem(disabled ? (MF_STRING | MF_CHECKED) : MF_STRING, 6, "Disable Biography Lookup");

        menu.AppendMenuSeparator();
        if (this.currentArtist) {
            menu.AppendMenuItem(MF_STRING, 2, `Copy Artist Name (${this.currentArtist.replace(/&/g, "&&")})`);
        }
        menu.AppendMenuItem(MF_STRING, 3, "Set Last.fm API Key...");
        menu.AppendMenuItem(MF_STRING, 9, "Set Discogs Personal Access Token...");

        const ret = menu.TrackPopupMenu(x, y);
        if (ret === 1 && canRefresh) {
            this._refreshOnline();
        } else if (ret >= 11 && ret < 11 + this.SOURCES.length) {
            const id = this.SOURCES[ret - 11].id;
            if (id !== curSrc) this._setSource(id);
        } else if (ret === 4 && this.currentArtist) {
            this._clearArtistImage();
        } else if (ret === 5 && this.currentArtist) {
            this._clearArtistBiography();
        } else if (ret === 7 && this.currentArtist && canMark) {
            if (markTarget === "mb" || markTarget === "discogs") {
                this._markMetaSourceIncorrect(markTarget);
            } else if (markTarget === "image") {
                this._markCurrentImageIncorrect();
            } else {
                this._markBiographyIncorrect();
            }
        } else if (ret === 8 && this.currentArtist) {
            this._resetRejectedUrls(this.currentArtist);
            this._clearMissCache(this.currentArtist);
            // Clear only aggregated MB/Discogs fields while preserving cached sources
            this._writeArtistAggMeta(this.currentArtist, {
                metaHeader: "",
                mbText: "",
                mbUrl: "",
                discogsText: "",
                discogsUrl: "",
                discogsProfile: ""
            });
            if (!disabled) this._refreshOnline();
        } else if (ret === 6) {
            this._setDisabled(!disabled);
        } else if (ret === 2 && this.currentArtist) {
            try {
                if (typeof utils.SetClipboardText === "function") utils.SetClipboardText(this.currentArtist);
            } catch (e) {}
        } else if (ret === 3) {
            this._promptLastFmKey();
        } else if (ret === 9) {
            this._promptDiscogsToken();
        }
        return true;
    },

    _refreshOnline() {
        if (this._isDisabled()) return;
        const artist = this.currentArtist;
        if (!artist) return;
        const src = this._getSource();
        if (src === "local") {
            this._reloadCurrent();
            return;
        }
        this._clearMissCache(artist, src);
        const token = ++this._loadToken;
        this._resetResultState();
        this.loading = true;
        this.bioSource = "Online";
        this.bioText = `Refreshing biography for "${artist}"...`;
        this._setParagraphs(this.bioText);
        window.Repaint();
        this._dispatchFetch(src, this._createParserContext(artist, token, this.metadb, true));
    },

    onMouseWheel(step) {
        this.scrollY -= step * S(60);
        this._clampScroll();
        window.RepaintRect(this.x, this.y, this.w, this.h);
    }
};
