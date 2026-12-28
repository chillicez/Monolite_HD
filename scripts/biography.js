"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Built-in Artist Biography & Photo View
// 1. Reads existing local WilB / Georgia-ReBORN Biography cache (read-only!)
// 2. Fetches detailed artist biography & high-res portraits from Wikipedia
//    (full plain-text article, ZH/JA/EN) + MusicBrainz structured metadata,
//    or Last.fm (bio + stats + tags + similar artists), via JSplitter's native
//    async http.RequestAsync with compliant User-Agent.
// 3. Source is configurable (right-click menu or panel property
//    "MonoLite.BioSource"): auto | zh | ja | en | lastfm | local
// ============================================================================

const BiographyView = {
    x: 0,
    y: 0,
    w: 0,
    h: 0,

    moonRoot: "",
    localCacheDir: "",
    currentArtist: "",
    metadb: null,
    _pendingTrack: null,
    _hasPending: false,
    bioText: "",
    bioSource: "",
    artistImg: null,
    loading: false,

    paragraphs: [],     // { text, isHeading }
    wrappedLines: [],   // { text, isHeading }
    lastWrapW: 0,
    scrollY: 0,
    totalTextH: 0,
    _bodyH: 200,
    scrollW: 10,

    // --- Biography source configuration -----------------------------------
    SOURCE_PROP: "MonoLite.BioSource",
    LASTFM_KEY_PROP: "MonoLite.LastFmApiKey",
    // Compliant User-Agent per Wikimedia & MusicBrainz User-Agent policies
    USER_AGENT: "MonoLiteHD-foobar2000/2.0 (https://www.foobar2000.org/; foobar2000 JSplitter Biography)",
    // Public Last.fm API key (from the open-source foo_enhanced_playcount component).
    // Can be overridden per panel via the right-click menu ("Set Last.fm API Key...").
    DEFAULT_LASTFM_KEY: "a1685abe5265b93cf2be4a70d181bf6b",
    MAX_BIO_CHARS: 12000,
    SOURCES: [
        { id: "auto", label: "Auto (ZH \u2192 JA \u2192 EN Wikipedia)" },
        { id: "zh", label: "Wikipedia (ZH)" },
        { id: "ja", label: "Wikipedia (JA)" },
        { id: "en", label: "Wikipedia (EN)" },
        { id: "lastfm", label: "Last.fm" },
        { id: "local", label: "Local Cache Only" }
    ],
    _loadToken: 0,

    // Trailing non-biographical Wikipedia sections to omit
    _STOP_SECTIONS_RE: /^(references|external links|see also|notes|further reading|bibliography|footnotes|sources|citations|gallery|discography|filmography|videography|tours|concert tours|awards and nominations|参考文献|参考资料|參考資料|外部链接|外部連結|参见|參見|注释|註釋|注釈|脚注|腳註|関連項目|外部リンク|出典|ギャラリー|ディスコグラフィ|ディスコグラフィー|作品一覧)$/i,

    tfArtist: fb.TitleFormat("$if2($meta(artist,0),$if2(%album artist%,%artist%))"),
    tfAlbum: fb.TitleFormat("[%album%][ (%date%)]"),

    init(moonRoot) {
        this.moonRoot = moonRoot;
        this.localCacheDir = moonRoot + "cache\\biography\\";
        this.scrollW = S(10);
        try {
            if (typeof utils.CreateFolder === "function") {
                utils.CreateFolder(moonRoot + "cache");
                utils.CreateFolder(this.localCacheDir);
                utils.CreateFolder(this.localCacheDir + "wikipedia_zh");
                utils.CreateFolder(this.localCacheDir + "wikipedia_ja");
                utils.CreateFolder(this.localCacheDir + "wikipedia_en");
                utils.CreateFolder(this.localCacheDir + "lastfm");
            }
        } catch (e) {}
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

    // Called from main.js when Biography tab is hidden, avoiding background network I/O
    setPendingTrack(metadb) {
        this._pendingTrack = metadb || null;
        this._hasPending = true;
    },

    ensureLoaded() {
        const m = this._hasPending
            ? (this._pendingTrack || (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem()))
            : (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem());
        this._hasPending = false;
        this._pendingTrack = null;
        this.onTrackChanged(m, !this.bioText);
    },

    // --- Source configuration helpers --------------------------------------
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
                "Enter Last.fm API Key (32-char hex; leave empty to use built-in key):\n\nApply at: https://www.last.fm/api/account/create",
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
        if (this._getSource() === "lastfm") this._reloadCurrent();
    },

    _reloadCurrent() {
        this._loadToken++;
        this.scrollY = 0;
        this.bioText = "";
        this.bioSource = "";
        this.artistImg = null;
        this.loading = false;
        this.currentArtist = "";
        this.onTrackChanged(this.metadb, true);
        window.Repaint();
    },

    // --- Track change / load pipeline --------------------------------------
    onTrackChanged(metadb, forceCheck = false) {
        const m = metadb || (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem());
        this.metadb = m;
        this._hasPending = false;
        if (!m) {
            this.currentArtist = "";
            this.bioText = "No track selected. Play or select a track to view artist biography and photo.";
            this.bioSource = "";
            this.artistImg = null;
            this._setParagraphs(this.bioText);
            return;
        }

        const artist = (this.tfArtist.EvalWithMetadb(m) || "").trim();
        if (!artist || artist === "?") return;
        if (!forceCheck && artist === this.currentArtist && this.bioText) return;

        this.currentArtist = artist;
        this.scrollY = 0;
        this.artistImg = null;

        const src = this._getSource();
        const token = ++this._loadToken;

        // 1. Local caches (MonoLite own per-source cache + read-only WilB cache)
        const cached = this._tryLoadFromCaches(artist, src);
        if (cached) {
            this.bioText = cached.text;
            this.bioSource = cached.source;
            this.artistImg = cached.image;
            this.loading = false;
            this._setParagraphs(this.bioText);
            window.Repaint();
            return;
        }

        // 2. Local-only mode: no network
        if (src === "local") {
            this.loading = false;
            this.bioSource = "Local Cache";
            this.bioText = `No local biography cache found for "${artist}".\n\nCurrent source is set to "Local Cache Only". Right-click -> Biography Source to switch to Wikipedia or Last.fm.`;
            this._setParagraphs(this.bioText);
            window.Repaint();
            return;
        }

        // 3. Async online fetch according to the selected source
        this.bioText = `Fetching detailed biography for "${artist}"...`;
        this.bioSource = "Online";
        this.loading = true;
        this._setParagraphs(this.bioText);
        window.Repaint();
        this._fetchBySource(artist, src, token);
    },

    _sanitizeFilename(name) {
        return name.replace(/[\\\/:*?"<>|]/g, "_").trim();
    },

    _readOwnCache(dir, safe, label) {
        const txt = `${dir}${safe}.txt`;
        if (utils.IsFile(txt)) {
            const raw = this._cleanBioText(utils.ReadTextFile(txt, 65001));
            if (raw) {
                const imgPath = `${dir}${safe}.jpg`;
                const img = utils.IsFile(imgPath) ? gdi.Image(imgPath) : null;
                return { text: raw, source: label, image: img };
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

    _tryLoadFromCaches(artist, src) {
        const safe = this._sanitizeFilename(artist);
        const firstChar = safe.charAt(0).toLowerCase();
        const wilbBase = fb.ProfilePath + "cache\\biography\\biography-cache\\";

        // A. "auto" / "local": check own per-language caches first (fixes auto-mode cache miss),
        //    then flat own cache, then read-only WilB caches.
        if (src === "auto" || src === "local") {
            const perLang = [
                { dir: "wikipedia_zh", label: "Wikipedia (ZH)" },
                { dir: "wikipedia_ja", label: "Wikipedia (JA)" },
                { dir: "wikipedia_en", label: "Wikipedia (EN)" }
            ];
            for (let e = 0; e < perLang.length; e++) {
                const hitOwn = this._readOwnCache(`${this.localCacheDir}${perLang[e].dir}\\`, safe, perLang[e].label);
                if (hitOwn) return hitOwn;
            }
            if (src === "local") {
                const hitLfm = this._readOwnCache(`${this.localCacheDir}lastfm\\`, safe, "Last.fm (Local Cache)");
                if (hitLfm) return hitLfm;
            }
            const own = this._readOwnCache(this.localCacheDir, safe, "MonoLite Cache (Wikipedia)");
            if (own) return own;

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

        // B. Explicit Wikipedia language: own per-language cache only
        if (src === "zh" || src === "ja" || src === "en") {
            const dir = `${this.localCacheDir}wikipedia_${src}\\`;
            return this._readOwnCache(dir, safe, `Wikipedia (${src.toUpperCase()})`);
        }

        // C. Last.fm: own cache -> read-only WilB lastfm cache
        if (src === "lastfm") {
            const own = this._readOwnCache(`${this.localCacheDir}lastfm\\`, safe, "Last.fm (Local Cache)");
            if (own) return own;
            const hit = this._findWilbBio(wilbBase, "lastfm", firstChar, safe);
            if (hit) return { text: hit.text, source: "Last.fm (Local Cache)", image: hit.image };
            return null;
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

    _cleanBioText(raw) {
        if (!raw) return "";
        return raw
            .replace(/\r\n/g, "\n")
            .replace(/<[^>]+>/g, "")
            .replace(/Last\.fm.{0,80}$/i, "")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    },

    _cleanLastFmText(raw) {
        if (!raw) return "";
        let s = String(raw);
        s = s.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, "");
        s = s.replace(/<br\s*\/?>/gi, "\n");
        s = s.replace(/<\/p\s*>/gi, "\n\n");
        s = s.replace(/<[^>]+>/g, "");
        s = s
            .replace(/&nbsp;/gi, " ")
            .replace(/&quot;/gi, '"')
            .replace(/&#0?39;|&apos;/gi, "'")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(parseInt(d, 10)))
            .replace(/&amp;/gi, "&");
        s = s.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
        s = s.replace(/\n?\s*Read more on Last\.fm[\s\S]*$/i, "").trim();
        return s;
    },

    // Format full Wikipedia plain-text extract (exsectionformat=wiki), dropping trailing ref sections
    _formatWikiExtract(raw) {
        if (!raw) return "";
        const lines = raw.replace(/\r\n/g, "\n").split("\n");
        const out = [];
        let skipSection = false;
        let skipLevel = 0;
        let totalLen = 0;

        for (let i = 0; i < lines.length; i++) {
            const ln = lines[i].trim();
            if (!ln) continue;

            const m = ln.match(/^(={2,4})\s*(.+?)\s*\1$/);
            if (m) {
                const level = m[1].length;
                const heading = m[2].trim();
                if (this._STOP_SECTIONS_RE.test(heading)) {
                    skipSection = true;
                    skipLevel = level;
                    continue;
                }
                if (skipSection && level <= skipLevel) {
                    skipSection = false;
                }
                if (!skipSection) {
                    // Only include top-level (==) and sub-level (===) headings cleanly
                    out.push("## " + heading);
                    totalLen += heading.length + 4;
                }
                continue;
            }

            if (skipSection) continue;
            if (totalLen + ln.length > this.MAX_BIO_CHARS) {
                if (out.length > 0) break;
            }
            out.push(ln);
            totalLen += ln.length + 2;
        }

        // Remove trailing empty section headings (headings with no body text after them)
        while (out.length > 0 && out[out.length - 1].startsWith("## ")) {
            out.pop();
        }
        return out.join("\n\n").trim();
    },

    // Returns { ok, status, data } - never throws
    async _httpRequest(url) {
        if (typeof http === "undefined" || typeof http.RequestAsync !== "function") {
            return { ok: false, status: 0, data: null };
        }
        try {
            const task = http.RequestAsync(url, {
                Method: "GET",
                Headers: {
                    "Accept": "application/json",
                    "User-Agent": this.USER_AGENT
                },
                Timeout: 15000
            });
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

    _writeCacheText(dir, safe, text) {
        try {
            utils.WriteTextFile(`${dir}${safe}.txt`, text, false);
        } catch (e) {}
    },

    async _downloadArtistImage(imgUrl, dir, artist, token) {
        if (!imgUrl || typeof http === "undefined" || typeof http.DownloadAsync !== "function") return null;
        const dest = `${dir}${this._sanitizeFilename(artist)}.jpg`;
        try {
            // Pass compliant User-Agent header (Wikimedia requires it to avoid 403)
            let task = null;
            try {
                task = http.DownloadAsync(imgUrl, dest, {
                    Headers: { "User-Agent": this.USER_AGENT },
                    Timeout: 15000
                });
            } catch (e) {
                task = http.DownloadAsync(imgUrl, dest);
            }
            await task.Result;
            if (token !== this._loadToken || artist !== this.currentArtist) return null;
            if (utils.IsFile(dest)) return gdi.Image(dest);
        } catch (e) {}
        return null;
    },

    _isStale(artist, token) {
        return token !== this._loadToken || artist !== this.currentArtist;
    },

    _applyResult(text, sourceLabel, image) {
        this.bioText = text;
        this.bioSource = sourceLabel;
        this.artistImg = image || null;
        this.loading = false;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    _fetchBySource(artist, src, token) {
        if (src === "auto") return this._fetchWikipediaChain(artist, ["zh", "ja", "en"], token);
        if (src === "zh" || src === "ja" || src === "en") return this._fetchWikipediaLangFlow(artist, src, token);
        if (src === "lastfm") return this._fetchLastFm(artist, token);
    },

    // --- MusicBrainz structured artist metadata (free API, no key needed) ---
    async _fetchMusicBrainzMeta(artist, token) {
        try {
            const q = encodeURIComponent(`artist:"${artist}"`);
            const url = `https://musicbrainz.org/ws/2/artist/?query=${q}&limit=3&fmt=json`;
            const r = await this._httpRequest(url);
            if (this._isStale(artist, token) || !r.ok || !r.data || !r.data.artists || !r.data.artists.length) {
                return "";
            }
            const low = artist.toLowerCase();
            let hit = null;
            for (let i = 0; i < r.data.artists.length; i++) {
                const a = r.data.artists[i];
                if ((a.name || "").toLowerCase() === low || (a["sort-name"] || "").toLowerCase() === low) {
                    hit = a;
                    break;
                }
            }
            if (!hit && (r.data.artists[0].score || 0) >= 95) {
                hit = r.data.artists[0];
            }
            if (!hit) return "";

            const parts = [];
            if (hit.type) parts.push(`Type: ${hit.type}`);
            const origin = (hit["begin-area"] && hit["begin-area"].name) || (hit.area && hit.area.name) || hit.country || "";
            if (origin) parts.push(`Origin: ${origin}`);
            if (hit["life-span"] && hit["life-span"].begin) {
                const b = hit["life-span"].begin;
                const e = hit["life-span"].end || (hit["life-span"].ended ? "?" : "present");
                parts.push(`Active: ${b} \u2013 ${e}`);
            }

            let tagsLine = "";
            if (hit.tags && hit.tags.length) {
                const sorted = hit.tags.slice().sort((a, b) => (b.count || 0) - (a.count || 0));
                const topTags = [];
                for (let i = 0; i < Math.min(6, sorted.length); i++) {
                    if (sorted[i].name) topTags.push(sorted[i].name);
                }
                if (topTags.length) tagsLine = `Genres: ${topTags.join(", ")}`;
            }

            const lines = [];
            if (parts.length) lines.push(parts.join("  \u00B7  "));
            if (tagsLine) lines.push(tagsLine);
            return lines.join("\n");
        } catch (e) {
            return "";
        }
    },

    // --- Wikipedia (full plain-text article + disambiguation-aware search) --
    async _resolveWikiTitle(artist, lang, token) {
        // 1) Check exact title first (including disambiguation detection)
        try {
            const checkUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=pageprops&ppprop=disambiguation&redirects=1&titles=${encodeURIComponent(artist)}`;
            const cr = await this._httpRequest(checkUrl);
            if (this._isStale(artist, token)) return null;
            const pages = cr.ok && cr.data && cr.data.query && cr.data.query.pages;
            if (pages) {
                const keys = Object.keys(pages);
                for (let i = 0; i < keys.length; i++) {
                    const pg = pages[keys[i]];
                    if (pg && !pg.missing && pg.title && !(pg.pageprops && "disambiguation" in pg.pageprops)) {
                        return pg.title;
                    }
                }
            }
        } catch (e) {}

        // 2) Music-biased search fallback (resolves localized titles & disambiguation pages)
        const hints = {
            zh: ["音乐", "歌手", "乐队"],
            ja: ["音楽", "歌手", "バンド"],
            en: ["musician", "band", "singer"]
        };
        const queries = [
            `${artist} ${(hints[lang] || hints.en)[0]}`,
            artist
        ];
        for (let q = 0; q < queries.length; q++) {
            try {
                const sUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=3&srsearch=${encodeURIComponent(queries[q])}`;
                const sr = await this._httpRequest(sUrl);
                if (this._isStale(artist, token)) return null;
                const list = sr.ok && sr.data && sr.data.query && sr.data.query.search;
                if (list && list.length) {
                    for (let i = 0; i < list.length; i++) {
                        const title = list[i].title || "";
                        if (title && !/\(disambiguation\)|消歧义|曖昧さ回避/i.test(title)) {
                            return title;
                        }
                    }
                }
            } catch (e) {}
        }
        return null;
    },

    async _fetchWikipediaLang(artist, lang, token, mbMeta) {
        const title = await this._resolveWikiTitle(artist, lang, token);
        if (!title || this._isStale(artist, token)) return null;

        try {
            // Fetch FULL plain-text article (no exintro=1) + high-res portrait
            const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageimages&explaintext=1&exsectionformat=wiki&redirects=1&piprop=original|thumbnail&pithumbsize=1000&titles=${encodeURIComponent(title)}`;
            const r = await this._httpRequest(u);
            if (this._isStale(artist, token)) return null;
            const pages = r.ok && r.data && r.data.query && r.data.query.pages;
            if (!pages) return null;

            const keys = Object.keys(pages);
            for (let i = 0; i < keys.length; i++) {
                const pg = pages[keys[i]];
                if (pg && !pg.missing && pg.extract && pg.extract.length > 30) {
                    let text = this._formatWikiExtract(pg.extract);
                    if (!text || text.length < 30) continue;
                    if (mbMeta) {
                        text = `${mbMeta}\n\n${text}`;
                    }
                    const dir = `${this.localCacheDir}wikipedia_${lang}\\`;
                    this._writeCacheText(dir, this._sanitizeFilename(artist), text);
                    const imgUrl = (pg.original && pg.original.source) || (pg.thumbnail && pg.thumbnail.source) || "";
                    const img = await this._downloadArtistImage(imgUrl, dir, artist, token);
                    return { text: text, image: img };
                }
            }
        } catch (e) {}
        return null;
    },

    async _fetchWikipediaLangFlow(artist, lang, token) {
        let mbMeta = "";
        let res = null;
        try {
            mbMeta = await this._fetchMusicBrainzMeta(artist, token);
            if (this._isStale(artist, token)) return;
            res = await this._fetchWikipediaLang(artist, lang, token, mbMeta);
        } catch (e) {}
        if (this._isStale(artist, token)) return;
        const label = `Wikipedia (${lang.toUpperCase()})`;
        if (res && res.text) {
            this._applyResult(res.text, label, res.image);
            return;
        }
        this.loading = false;
        this.bioSource = label;
        this.bioText = `No biography article found on Wikipedia (${lang.toUpperCase()}) for "${artist}".\n\nRight-click -> Biography Source to try another language or Last.fm, or click "Refresh Biography Online" to retry.`;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    async _fetchWikipediaChain(artist, langs, token) {
        let mbMeta = "";
        try {
            mbMeta = await this._fetchMusicBrainzMeta(artist, token);
        } catch (e) {}
        if (this._isStale(artist, token)) return;

        for (let i = 0; i < langs.length; i++) {
            if (this._isStale(artist, token)) return;
            const lang = langs[i];
            let res = null;
            try {
                res = await this._fetchWikipediaLang(artist, lang, token, mbMeta);
            } catch (e) {}
            if (this._isStale(artist, token)) return;
            if (res && res.text) {
                this._applyResult(res.text, `Wikipedia (${lang.toUpperCase()})`, res.image);
                return;
            }
        }

        if (!this._isStale(artist, token)) {
            if (mbMeta) {
                this._applyResult(mbMeta, "MusicBrainz", null);
                return;
            }
            this.loading = false;
            this.bioSource = "Local Metadata";
            this.bioText = `No biography article found on Wikipedia (ZH/JA/EN) for "${artist}".\n\nRight-click -> "Refresh Biography Online" to retry, or switch Biography Source to Last.fm.`;
            this._setParagraphs(this.bioText);
            window.Repaint();
        }
    },

    // --- Last.fm (full bio + stats + tags + similar artists) ----------------
    async _fetchLastFm(artist, token) {
        const key = this._getLastFmKey();
        const url = `https://ws.audioscrobbler.com/2.0/?method=artist.getInfo&artist=${encodeURIComponent(artist)}&api_key=${encodeURIComponent(key)}&format=json&autocorrect=1`;
        let r = null;
        try {
            r = await this._httpRequest(url);
        } catch (e) {}
        if (this._isStale(artist, token)) return;

        if (r && r.ok && r.data && r.data.artist) {
            const a = r.data.artist;
            const bio = a.bio || {};
            const body = this._cleanLastFmText(bio.content || bio.summary || "");

            const sections = [];
            const metaLines = [];
            if (a.stats && (a.stats.listeners || a.stats.playcount)) {
                const lNum = parseInt(a.stats.listeners, 10);
                const pNum = parseInt(a.stats.playcount, 10);
                const statParts = [];
                if (!isNaN(lNum)) statParts.push(`Listeners: ${lNum.toLocaleString()}`);
                if (!isNaN(pNum)) statParts.push(`Scrobbles: ${pNum.toLocaleString()}`);
                if (statParts.length) metaLines.push(statParts.join("  \u00B7  "));
            }
            if (a.tags && a.tags.tag && a.tags.tag.length) {
                const tagNames = a.tags.tag.map((t) => t && t.name).filter(Boolean).slice(0, 8);
                if (tagNames.length) metaLines.push(`Top Tags: ${tagNames.join(", ")}`);
            }
            if (metaLines.length) sections.push(metaLines.join("\n"));
            if (body && body.length > 20) sections.push(body);
            if (a.similar && a.similar.artist && a.similar.artist.length) {
                const simNames = a.similar.artist.map((s) => s && s.name).filter(Boolean).slice(0, 8);
                if (simNames.length) {
                    sections.push("## Similar Artists\n\n" + simNames.join("  \u00B7  "));
                }
            }

            const text = sections.join("\n\n").trim();
            if (text && text.length > 20) {
                const dir = `${this.localCacheDir}lastfm\\`;
                this._writeCacheText(dir, this._sanitizeFilename(artist), text);
                let imgUrl = "";
                const imgs = a.image || [];
                for (let i = 0; i < imgs.length; i++) {
                    const im = imgs[i];
                    const u = im && im["#text"];
                    if (!u) continue;
                    if (im.size === "mega") { imgUrl = u; break; }
                    if (im.size === "extralarge" && !imgUrl) imgUrl = u;
                }
                const img = await this._downloadArtistImage(imgUrl, dir, artist, token);
                if (this._isStale(artist, token)) return;
                this._applyResult(text, "Last.fm", img);
                return;
            }
        }

        let reason = "";
        let proRequired = false;
        if (!r || r.status === 0) {
            reason = "Network request failed or timed out";
        } else if (!r.ok) {
            const d = r.data || {};
            const err = d.error;
            reason = (d.message || `HTTP ${r.status}`) + (err !== undefined ? ` (error ${err})` : "");
            if (err === 33) proRequired = true;
            else if (err === 10) reason += " - Invalid API Key";
        } else {
            reason = "Last.fm returned no biography for this artist";
        }

        this.loading = false;
        this.bioSource = "Last.fm";
        let msg = `Failed to fetch biography from Last.fm for "${artist}": ${reason}.`;
        if (proRequired) {
            msg += "\n\nLast.fm currently requires a Pro subscription on the API key owner's account for this endpoint.";
        }
        msg += "\n\nSuggestions:\n• Right-click -> \"Set Last.fm API Key...\" to enter your own key (https://www.last.fm/api/account/create)\n• Or right-click -> \"Biography Source\" to switch to Wikipedia (ZH/JA/EN).";
        this.bioText = msg;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    // --- Text layout --------------------------------------------------------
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
            // Tokenize preserving CJK character-level wrapping & Latin word boundaries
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
                this.wrappedLines.push({ text: "", isHeading: false }); // Paragraph spacing blank line
            }
        }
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

        // 1. Left Artist Portrait / Album Art Card (in wide 4K layout)
        if (wideMode) {
            const imgBoxSize = cardW;
            const imgX = this.x + pad;
            const imgY = this.y + pad;

            gr.FillSolidRect(imgX + S1(2), imgY + S1(2), imgBoxSize, imgBoxSize, RGBA(0, 0, 0, 32));
            gr.FillSolidRect(imgX, imgY, imgBoxSize, imgBoxSize, COL.white);

            const dispImg = this.artistImg || (this.metadb ? (ArtCache.get(this.metadb, AlbumArtId.artist) || ArtCache.get(this.metadb, AlbumArtId.front)) : null);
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

        // Header: Artist Name + Source Pill
        const fHeader = Fonts.get(22, 1);
        const fBadge = Fonts.get(11, 0);
        const fSection = Fonts.get(14, 1);
        const fBody = Fonts.get(13, 0);

        const headerY = this.y + pad;
        const artistTitle = this.currentArtist || "Biography";
        gr.GdiDrawText(artistTitle, fHeader, COL.grpTitle, textX, headerY, textW - S(150), S(34), DT_LV);

        if (this.bioSource) {
            const bw = gr.CalcTextWidth(this.bioSource, fBadge) + S(18);
            const bh = S(22);
            const bx = textX + textW - bw;
            const by = headerY + S(6);
            gr.FillRoundRect(bx, by, bw, bh, S(4), S(4), COL.badgePlaying);
            gr.GdiDrawText(this.bioSource, fBadge, COL.white, bx, by, bw, bh, DT_CV);
        }

        const divY = headerY + S(42);
        gr.FillSolidRect(textX, divY, textW, S1(1), COL.topBorder);

        // Body wrapped lines
        const bodyTop = divY + S(14);
        const bodyH = Math.max(S(40), this.y + this.h - bodyTop - S(16));
        this._bodyH = bodyH;
        const lineH = S(23);

        this._wrapParagraphs(gr, fBody, fSection, textW - this.scrollW - S(8));
        this.totalTextH = this.wrappedLines.length * lineH;
        const maxScroll = Math.max(0, this.totalTextH - bodyH);
        if (this.scrollY > maxScroll) this.scrollY = maxScroll;
        if (this.scrollY < 0) this.scrollY = 0;

        const firstLine = Math.max(0, Math.floor(this.scrollY / lineH));
        for (let i = firstLine; i < this.wrappedLines.length; i++) {
            const ly = bodyTop + i * lineH - this.scrollY;
            if (ly + lineH > this.y + this.h - S(8)) break;
            if (ly < bodyTop - S(4)) continue;
            const entry = this.wrappedLines[i];
            if (entry && entry.text) {
                gr.GdiDrawText(
                    entry.text,
                    entry.isHeading ? fSection : fBody,
                    entry.isHeading ? COL.grpTitle : COL.rowText,
                    textX,
                    ly,
                    textW - this.scrollW - S(6),
                    lineH,
                    DT_LV
                );
            }
        }

        // Clean right-edge scrollbar when article overflows
        if (this.totalTextH > bodyH) {
            const sbX = this.x + this.w - this.scrollW - S(4);
            const thumbH = Math.max(S(28), Math.round((bodyH / this.totalTextH) * bodyH));
            const thumbY = bodyTop + Math.round((this.scrollY / Math.max(1, maxScroll)) * (bodyH - thumbH));
            const sbPad = S1(2);
            const tw = Math.max(2, this.scrollW - sbPad * 2);
            const th = Math.max(6, thumbH - sbPad * 2);
            const rx = Math.max(1, Math.min(S(3), Math.floor(tw / 2)));
            const ry = Math.max(1, Math.min(S(3), Math.floor(th / 2)));
            gr.FillSolidRect(sbX, bodyTop, this.scrollW, bodyH, COL.scrollTrack);
            gr.FillRoundRect(sbX + sbPad, thumbY + sbPad, tw, th, rx, ry, COL.scrollThumb);
        }
    },

    onMouseMove() {},
    onMouseLDown() {},
    onMouseLUp() {},

    onMouseRUp(x, y) {
        const menu = window.CreatePopupMenu();
        menu.AppendMenuItem(MF_STRING, 1, "Refresh Biography Online");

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
        if (this.currentArtist) {
            menu.AppendMenuItem(MF_STRING, 2, `Copy Artist Name (${this.currentArtist})`);
        }
        menu.AppendMenuItem(MF_STRING, 3, "Set Last.fm API Key...");

        const ret = menu.TrackPopupMenu(x, y);
        if (ret === 1 && this.currentArtist) {
            this._refreshOnline();
        } else if (ret >= 11 && ret < 11 + this.SOURCES.length) {
            const id = this.SOURCES[ret - 11].id;
            if (id !== curSrc) this._setSource(id);
        } else if (ret === 2 && this.currentArtist) {
            try {
                if (typeof utils.SetClipboardText === "function") utils.SetClipboardText(this.currentArtist);
            } catch (e) {}
        } else if (ret === 3) {
            this._promptLastFmKey();
        }
        return true;
    },

    _refreshOnline() {
        const artist = this.currentArtist;
        if (!artist) return;
        const src = this._getSource();
        if (src === "local") {
            this._reloadCurrent();
            return;
        }
        const token = ++this._loadToken;
        this.loading = true;
        this.bioSource = "Online";
        this.bioText = `Refreshing detailed biography for "${artist}"...`;
        this._setParagraphs(this.bioText);
        window.Repaint();
        this._fetchBySource(artist, src, token);
    },

    onMouseWheel(step) {
        this.scrollY -= step * S(60);
        const maxS = Math.max(0, this.totalTextH - this._bodyH);
        this.scrollY = Math.max(0, Math.min(maxS, this.scrollY));
        window.RepaintRect(this.x, this.y, this.w, this.h);
    }
};
