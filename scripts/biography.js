"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Built-in Artist Biography & Photo View
// 1. Reads existing local WilB / Georgia-ReBORN Biography cache (read-only!)
// 2. Fetches concise artist biography & portrait from Wikipedia (ZH/JA/EN) +
//    MusicBrainz structured metadata (via MBID/Wikidata P434 with 503 retry),
//    or Last.fm (bio + stats + tags + similar artists), using compliant UA.
// 3. Full scrollbar drag/click, PageUp/PageDown/Home/End keyboard navigation,
//    and top-of-article artist portrait display.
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
    currentArtist: "",
    metadb: null,
    _pendingTrack: null,
    _hasPending: false,
    bioText: "",
    bioSource: "",
    bioSourceUrl: "",
    mbUrl: "",
    artistImg: null,
    loading: false,
    _srcBtnRect: null,
    _mbBtnRect: null,
    _hoverBtn: null, // "source" | "mb" | null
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
    // Compliant User-Agent per Wikimedia & MusicBrainz User-Agent policies
    USER_AGENT: "MonoLiteHD-foobar2000/2.0 (https://www.foobar2000.org/; foobar2000 JSplitter Biography)",
    // User-supplied Last.fm API key (can be set via right-click -> "Set Last.fm API Key...").
    DEFAULT_LASTFM_KEY: "",
    MAX_BIO_CHARS: 5000,
    SOURCES: [
        { id: "auto", label: "Auto (ZH \u2192 JA \u2192 EN Wikipedia)" },
        { id: "zh", label: "Wikipedia (ZH)" },
        { id: "ja", label: "Wikipedia (JA)" },
        { id: "en", label: "Wikipedia (EN)" },
        { id: "lastfm", label: "Last.fm" },
        { id: "local", label: "Local Cache Only" }
    ],
    _loadToken: 0,

    // Overly detailed, table-heavy (members), or trailing non-bio Wikipedia sections to skip
    _SKIP_SECTIONS_RE: /^(history|career|biography|background|early life|timeline|chronology|members|band members|current members|former members|past members|lineup|personnel|discography|filmography|videography|works|tours|concert tours|awards|awards and nominations|references|external links|see also|notes|further reading|bibliography|footnotes|sources|citations|gallery|略歴|略历|来歴|経歴|沿革|歴史|历史|歷史|演艺经历|演藝經歷|发展历程|發展歷程|生平|经历|經歷|组合历史|团体历史|成员|成員|现成员|前成员|メンバー|現メンバー|旧メンバー|元メンバー|現在のメンバー|過去のメンバー|作品|主要作品|音乐作品|音樂作品|专辑|專輯|单曲|單曲|唱片|获奖|獲獎|奖项|獎項|荣誉|榮譽|演出|出演|演唱会|演唱會|参考文献|参考资料|參考資料|外部链接|外部連結|参见|參見|注释|註釋|注釈|脚注|腳註|関連項目|外部リンク|出典|ギャラリー|ディスコグラフィ|ディスコグラフィー|作品一覧|受賞|ライブ|公演|コンサート|ツアー|タイアップ)$/i,

    tfArtist: fb.TitleFormat("$if2($meta(artist,0),$if2(%album artist%,%artist%))"),
    tfAlbum: fb.TitleFormat("[%album%][ (%date%)]"),
    tfMbid: fb.TitleFormat("$trim($if3(%musicbrainz_artistid%,%musicbrainz artist id%,))"),

    init(moonRoot) {
        this.disposed = false;
        this.moonRoot = moonRoot;
        this.localCacheDir = fb.ProfilePath + "mono_lite_HD_cache\\biography\\";
        this.legacyCacheDir = moonRoot + "cache\\biography\\";
        this.scrollW = S(10);
        try {
            if (typeof utils.CreateFolder === "function") {
                utils.CreateFolder(fb.ProfilePath + "mono_lite_HD_cache");
                utils.CreateFolder(this.localCacheDir);
                utils.CreateFolder(this.localCacheDir + "wikipedia_zh");
                utils.CreateFolder(this.localCacheDir + "wikipedia_ja");
                utils.CreateFolder(this.localCacheDir + "wikipedia_en");
                utils.CreateFolder(this.localCacheDir + "lastfm");
            }
        } catch (e) {}
    },

    dispose() {
        this.disposed = true;
        this._loadToken++;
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
        if (!this._hasPending) return;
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
        if (this._getSource() === "lastfm") this._reloadCurrent();
    },

    _reloadCurrent() {
        this._loadToken++;
        this.scrollY = 0;
        this.bioText = "";
        this.bioSource = "";
        this.bioSourceUrl = "";
        this.mbUrl = "";
        this.artistImg = null;
        this.loading = false;
        this.currentArtist = "";
        this.onTrackChanged(this.metadb, true);
        window.Repaint();
    },

    _extractTagMbid(metadb) {
        if (!metadb) return "";
        try {
            const tagMbid = (this.tfMbid.EvalWithMetadb(metadb) || "").trim();
            return tagMbid.length === 36 ? tagMbid : "";
        } catch (e) {
            return "";
        }
    },

    // --- Track change / load pipeline --------------------------------------
    onTrackChanged(metadb, forceCheck = false) {
        const m = metadb || (fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem());
        this.metadb = m;
        this._hasPending = false;
        if (!m) {
            this._loadToken++;
            this.currentArtist = "";
            this.bioText = "No track selected. Play or select a track to view artist biography and photo.";
            this.bioSource = "";
            this.bioSourceUrl = "";
            this.mbUrl = "";
            this.artistImg = null;
            this.loading = false;
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }

        const artist = (this.tfArtist.EvalWithMetadb(m) || "").trim();
        if (!artist || artist === "?") {
            this._loadToken++;
            this.currentArtist = "";
            this.bioText = "No artist metadata available for this track.";
            this.bioSource = "";
            this.bioSourceUrl = "";
            this.mbUrl = "";
            this.artistImg = null;
            this.loading = false;
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }
        if (!forceCheck && artist === this.currentArtist && this.bioText) return;

        this.currentArtist = artist;
        this.scrollY = 0;
        this.artistImg = null;
        this.bioSourceUrl = "";
        this.mbUrl = "";

        const src = this._getSource();
        const token = ++this._loadToken;
        const tagMbid = this._extractTagMbid(m);

        // 1. Local caches (MonoLite own per-source cache + read-only WilB cache)
        const cached = this._tryLoadFromCaches(artist, src);
        if (cached) {
            this.bioText = cached.text;
            this.bioSource = cached.source;
            this.bioSourceUrl = cached.sourceUrl || "";
            this.mbUrl = cached.mbUrl || "";
            this.artistImg = cached.image;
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

        // 3. Async online fetch according to the selected source
        this.bioText = `Fetching biography for "${artist}"...`;
        this.bioSource = "Online";
        this.loading = true;
        this._setParagraphs(this.bioText);
        this._repaintIfVisible();
        this._fetchBySource(artist, src, token, tagMbid);
    },

    _sanitizeFilename(name) {
        return name.replace(/[\\\/:*?"<>|]/g, "_").trim();
    },

    _findFallbackArtistImage(artist, excludeDir = "") {
        if (!artist) return null;
        const safe = this._sanitizeFilename(artist);
        if (!safe) return null;
        const firstChar = safe.charAt(0).toLowerCase();
        const normExclude = (excludeDir || "").toLowerCase();

        const roots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            roots.push(this.legacyCacheDir);
        }
        const subDirs = ["wikipedia_zh", "wikipedia_ja", "wikipedia_en", "lastfm", ""];
        const exts = [".jpg", ".jpeg", ".png", ".webp"];

        for (let r = 0; r < roots.length; r++) {
            const root = roots[r];
            if (!root) continue;
            for (let s = 0; s < subDirs.length; s++) {
                const dir = subDirs[s] ? `${root}${subDirs[s]}\\` : root;
                if (normExclude && dir.toLowerCase() === normExclude) continue;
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

        const wilbBase = fb.ProfilePath + "cache\\biography\\biography-cache\\";
        return this._findWilbArtistImage(wilbBase, firstChar, safe);
    },

    _readOwnCache(dir, safe, label) {
        const txt = `${dir}${safe}.txt`;
        if (utils.IsFile(txt)) {
            const raw = this._cleanBioText(utils.ReadTextFile(txt, 65001));
            if (raw) {
                const imgPath = `${dir}${safe}.jpg`;
                let img = utils.IsFile(imgPath) ? gdi.Image(imgPath) : null;
                if (!img) {
                    img = this._findFallbackArtistImage(safe, dir);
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
                    mbUrl: (meta && meta.mbUrl) || ""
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

    _tryLoadFromCaches(artist, src) {
        const safe = this._sanitizeFilename(artist);
        const firstChar = safe.charAt(0).toLowerCase();
        const wilbBase = fb.ProfilePath + "cache\\biography\\biography-cache\\";
        const ownRoots = [this.localCacheDir];
        if (this.legacyCacheDir && this.legacyCacheDir !== this.localCacheDir) {
            ownRoots.push(this.legacyCacheDir);
        }

        if (src === "auto" || src === "local") {
            const perLang = [
                { dir: "wikipedia_zh", label: "Wikipedia (ZH)" },
                { dir: "wikipedia_ja", label: "Wikipedia (JA)" },
                { dir: "wikipedia_en", label: "Wikipedia (EN)" }
            ];
            for (let r = 0; r < ownRoots.length; r++) {
                const root = ownRoots[r];
                for (let e = 0; e < perLang.length; e++) {
                    const hitOwn = this._readOwnCache(`${root}${perLang[e].dir}\\`, safe, perLang[e].label);
                    if (hitOwn) return hitOwn;
                }
                if (src === "local") {
                    const hitLfm = this._readOwnCache(`${root}lastfm\\`, safe, "Last.fm (Local Cache)");
                    if (hitLfm) return hitLfm;
                }
                const own = this._readOwnCache(root, safe, "MonoLite Cache (Wikipedia)");
                if (own) return own;
            }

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

        if (src === "zh" || src === "ja" || src === "en") {
            for (let r = 0; r < ownRoots.length; r++) {
                const hit = this._readOwnCache(`${ownRoots[r]}wikipedia_${src}\\`, safe, `Wikipedia (${src.toUpperCase()})`);
                if (hit) return hit;
            }
            return null;
        }

        if (src === "lastfm") {
            for (let r = 0; r < ownRoots.length; r++) {
                const own = this._readOwnCache(`${ownRoots[r]}lastfm\\`, safe, "Last.fm (Local Cache)");
                if (own) return own;
            }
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

    // Format concise Wikipedia plain-text extract:
    // keeps intro + concise overview/style sections, skips History/Members/Discography/Refs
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
                if (skipSection && level <= skipLevel) {
                    skipSection = false;
                }
                if (this._SKIP_SECTIONS_RE.test(heading)) {
                    skipSection = true;
                    skipLevel = level;
                    continue;
                }
                if (!skipSection) {
                    out.push("## " + heading);
                    totalLen += heading.length + 4;
                }
                continue;
            }

            if (skipSection) continue;
            // Enforce MAX_BIO_CHARS even on the very first paragraph
            if (totalLen + ln.length > this.MAX_BIO_CHARS) {
                if (out.length > 0) break;
                const remain = Math.max(1, this.MAX_BIO_CHARS - totalLen);
                const clipped = ln.slice(0, remain).trim() + "\u2026";
                out.push(clipped);
                totalLen += clipped.length + 2;
                break;
            }
            out.push(ln);
            totalLen += ln.length + 2;
        }

        // Remove any empty section headings (heading followed immediately by another heading or EOF)
        const cleaned = [];
        for (let i = 0; i < out.length; i++) {
            if (out[i].startsWith("## ")) {
                const next = out[i + 1];
                if (!next || next.startsWith("## ")) continue;
            }
            cleaned.push(out[i]);
        }
        return cleaned.join("\n\n").trim();
    },

    _delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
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

    _writeCacheMeta(dir, safe, meta) {
        try {
            utils.WriteTextFile(`${dir}${safe}.meta.json`, JSON.stringify(meta), false);
        } catch (e) {}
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

    async _downloadArtistImage(imgUrl, dir, artist, token) {
        const safe = this._sanitizeFilename(artist);
        const dest = `${dir}${safe}.jpg`;
        const fallbackLocal = () => {
            try {
                if (utils.IsFile(dest)) {
                    const im = gdi.Image(dest);
                    if (im && im.Width > 0) return im;
                }
            } catch (e) {}
            return this._findFallbackArtistImage(artist, dir);
        };

        if (!this._isSafeHttpUrl(imgUrl) || typeof http === "undefined" || typeof http.DownloadAsync !== "function") {
            return fallbackLocal();
        }
        const tmpDest = `${dir}${safe}.jpg.tmp`;
        this._deleteFileSafe(tmpDest);
        try {
            let task = null;
            try {
                task = http.DownloadAsync(imgUrl, tmpDest, {
                    Headers: { "User-Agent": this.USER_AGENT },
                    Timeout: 15000
                });
            } catch (e) {
                task = http.DownloadAsync(imgUrl, tmpDest);
            }
            await task.Result;
            if (this._isStale(artist, token)) {
                this._deleteFileSafe(tmpDest);
                return null;
            }
            if (utils.IsFile(tmpDest)) {
                let sizeOk = true;
                try {
                    if (!this._fso) this._fso = new ActiveXObject("Scripting.FileSystemObject");
                    sizeOk = this._fso.GetFile(tmpDest).Size > 256;
                } catch (e) {}
                if (sizeOk && this._moveFileSafe(tmpDest, dest)) {
                    const im = gdi.Image(dest);
                    if (im && im.Width > 0) return im;
                } else {
                    this._deleteFileSafe(tmpDest);
                }
            }
        } catch (e) {
            this._deleteFileSafe(tmpDest);
        }
        return fallbackLocal();
    },

    _isStale(artist, token) {
        return this.disposed || token !== this._loadToken || artist !== this.currentArtist;
    },

    _applyResult(text, sourceLabel, image, sourceUrl = "", mbUrl = "") {
        if (this.disposed) return;
        this.bioText = text;
        this.bioSource = sourceLabel;
        this.bioSourceUrl = sourceUrl || "";
        this.mbUrl = mbUrl || "";
        this.artistImg = image || null;
        this.loading = false;
        this._setParagraphs(this.bioText);
        this._repaintIfVisible();
    },

    _fetchBySource(artist, src, token, tagMbid = "") {
        if (src === "auto") return this._fetchWikipediaChain(artist, ["zh", "ja", "en"], token, tagMbid);
        if (src === "zh" || src === "ja" || src === "en") return this._fetchWikipediaLangFlow(artist, src, token, tagMbid);
        if (src === "lastfm") return this._fetchLastFm(artist, token);
    },

    // --- MusicBrainz structured artist metadata (MBID lookup + 503 retry) ---
    async _resolveMbidFromWikidata(qid, artist, token) {
        if (!qid) return "";
        try {
            const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qid)}&props=claims&format=json`;
            const r = await this._httpRequest(url);
            if (this._isStale(artist, token) || !r.ok || !r.data || !r.data.entities) return "";
            const ent = r.data.entities[qid];
            const p434 = ent && ent.claims && ent.claims.P434 && ent.claims.P434[0];
            const val = p434 && p434.mainsnak && p434.mainsnak.datavalue && p434.mainsnak.datavalue.value;
            return typeof val === "string" && val.length === 36 ? val : "";
        } catch (e) {
            return "";
        }
    },

    _formatMusicBrainzArtist(hit) {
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

        // Combine official genres + community tags sorted by vote count
        const combined = [];
        const seen = {};
        const addList = (arr) => {
            if (!arr || !arr.length) return;
            for (let i = 0; i < arr.length; i++) {
                const nm = arr[i] && arr[i].name;
                if (!nm) continue;
                const key = nm.toLowerCase();
                if (!seen[key]) {
                    seen[key] = true;
                    combined.push({ name: nm, count: arr[i].count || 0 });
                }
            }
        };
        addList(hit.genres);
        addList(hit.tags);
        combined.sort((a, b) => b.count - a.count);

        const lines = [];
        if (parts.length) lines.push(parts.join("  \u00B7  "));
        if (combined.length) {
            const topTags = combined.slice(0, 6).map((t) => t.name);
            lines.push(`Genres: ${topTags.join(", ")}`);
        }
        return lines.join("\n");
    },

    // Returns { text, mbUrl }
    async _fetchMusicBrainzMeta(artist, token, wikidataQid = "", shortDesc = "", tagMbid = "") {
        try {
            // 1) Try direct MBID lookup first (bypasses MusicBrainz search-shed 503s)
            let mbid = (tagMbid && tagMbid.length === 36) ? tagMbid : "";
            if (!mbid && wikidataQid) {
                mbid = await this._resolveMbidFromWikidata(wikidataQid, artist, token);
                if (this._isStale(artist, token)) return { text: "", mbUrl: "" };
            }

            if (mbid) {
                const lookupUrl = `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(mbid)}?inc=tags+genres&fmt=json`;
                let r = await this._httpRequest(lookupUrl);
                if (r.status === 503 && !this._isStale(artist, token)) {
                    await this._delay(1200);
                    if (this._isStale(artist, token)) return { text: "", mbUrl: "" };
                    r = await this._httpRequest(lookupUrl);
                }
                if (r.ok && r.data && r.data.id) {
                    const formatted = this._formatMusicBrainzArtist(r.data);
                    const url = `https://musicbrainz.org/artist/${encodeURIComponent(r.data.id)}`;
                    return { text: formatted, mbUrl: url };
                }
            }

            // 2) Fallback: MusicBrainz search (matches both primary name & aliases, with 503 retry)
            const q = encodeURIComponent(`artist:"${artist}" OR alias:"${artist}"`);
            const searchUrl = `https://musicbrainz.org/ws/2/artist/?query=${q}&limit=3&fmt=json`;
            let sr = await this._httpRequest(searchUrl);
            if (sr.status === 503 && !this._isStale(artist, token)) {
                await this._delay(1200);
                if (this._isStale(artist, token)) return { text: "", mbUrl: "" };
                sr = await this._httpRequest(searchUrl);
            }
            if (!this._isStale(artist, token) && sr.ok && sr.data && sr.data.artists && sr.data.artists.length) {
                const low = artist.toLowerCase();
                let hit = null;
                for (let i = 0; i < sr.data.artists.length; i++) {
                    const a = sr.data.artists[i];
                    if ((a.name || "").toLowerCase() === low || (a["sort-name"] || "").toLowerCase() === low) {
                        hit = a;
                        break;
                    }
                    if (a.aliases && a.aliases.some((al) => (al.name || "").toLowerCase() === low)) {
                        hit = a;
                        break;
                    }
                }
                if (!hit && (sr.data.artists[0].score || 0) >= 90) {
                    hit = sr.data.artists[0];
                }
                if (hit && hit.id) {
                    const formatted = this._formatMusicBrainzArtist(hit);
                    const url = `https://musicbrainz.org/artist/${encodeURIComponent(hit.id)}`;
                    return { text: formatted, mbUrl: url };
                }
            }
        } catch (e) {}

        // 3) Graceful fallback: Wikipedia short description (no MusicBrainz button since MB didn't match)
        return { text: shortDesc ? shortDesc.trim() : "", mbUrl: "" };
    },

    // --- Wikipedia (concise article + portrait + Wikidata QID) -------------
    async _resolveWikiTitle(artist, lang, token) {
        try {
            const checkUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=pageprops&ppprop=disambiguation&redirects=1&titles=${encodeURIComponent(artist)}`;
            const cr = await this._httpRequest(checkUrl);
            if (this._isStale(artist, token)) return null;
            const pages = cr.ok && cr.data && cr.data.query && cr.data.query.pages;
            if (pages) {
                const keys = Object.keys(pages);
                for (let i = 0; i < keys.length; i++) {
                    const pg = pages[keys[i]];
                    if (pg && !("missing" in pg) && pg.title && !(pg.pageprops && "disambiguation" in pg.pageprops)) {
                        return pg.title;
                    }
                }
            }
        } catch (e) {}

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

    async _fetchWikipediaLang(artist, lang, token, tagMbid = "") {
        const title = await this._resolveWikiTitle(artist, lang, token);
        if (!title || this._isStale(artist, token)) return null;

        try {
            // Fetch plain-text article + raster thumbnail (pithumbsize=800) + wikibase_item QID
            const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageimages|pageprops&explaintext=1&exsectionformat=wiki&redirects=1&piprop=thumbnail&pithumbsize=800&titles=${encodeURIComponent(title)}`;
            const r = await this._httpRequest(u);
            if (this._isStale(artist, token)) return null;
            const pages = r.ok && r.data && r.data.query && r.data.query.pages;
            if (!pages) return null;

            const keys = Object.keys(pages);
            for (let i = 0; i < keys.length; i++) {
                const pg = pages[keys[i]];
                if (pg && !("missing" in pg) && pg.extract && pg.extract.length > 30) {
                    let text = this._formatWikiExtract(pg.extract);
                    if (!text || text.length < 30) continue;

                    const qid = (pg.pageprops && pg.pageprops.wikibase_item) || "";
                    const shortDesc = (pg.pageprops && pg.pageprops["wikibase-shortdesc"]) || "";
                    const mbRes = await this._fetchMusicBrainzMeta(artist, token, qid, shortDesc, tagMbid);
                    if (this._isStale(artist, token)) return null;

                    if (mbRes.text) {
                        text = `${mbRes.text}\n\n${text}`;
                    }
                    const pageTitle = pg.title || title;
                    const sourceUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, "_"))}`;
                    const label = `Wikipedia (${lang.toUpperCase()})`;
                    const safe = this._sanitizeFilename(artist);
                    const dir = `${this.localCacheDir}wikipedia_${lang}\\`;
                    const imgUrl = (pg.thumbnail && pg.thumbnail.source) || "";
                    const img = await this._downloadArtistImage(imgUrl, dir, artist, token);
                    if (this._isStale(artist, token)) return null;
                    this._writeCacheText(dir, safe, text);
                    this._writeCacheMeta(dir, safe, { sourceLabel: label, sourceUrl: sourceUrl, mbUrl: mbRes.mbUrl });
                    // Remove stale flat legacy cache if present so it won't shadow fresh cache
                    this._deleteFileSafe(`${this.localCacheDir}${safe}.txt`);
                    return { text: text, image: img, sourceUrl: sourceUrl, mbUrl: mbRes.mbUrl };
                }
            }
        } catch (e) {}
        return null;
    },

    async _fetchWikipediaLangFlow(artist, lang, token, tagMbid = "") {
        let res = null;
        try {
            res = await this._fetchWikipediaLang(artist, lang, token, tagMbid);
        } catch (e) {}
        if (this._isStale(artist, token)) return;
        const label = `Wikipedia (${lang.toUpperCase()})`;
        if (res && res.text) {
            this._applyResult(res.text, label, res.image, res.sourceUrl, res.mbUrl);
            return;
        }
        this.loading = false;
        this.bioSource = label;
        this.bioSourceUrl = "";
        this.mbUrl = "";
        this.bioText = `No biography article found on Wikipedia (${lang.toUpperCase()}) for "${artist}".\n\nRight-click -> Biography Source to try another language or Last.fm, or click "Refresh Biography Online" to retry.`;
        this._setParagraphs(this.bioText);
        this._repaintIfVisible();
    },

    async _fetchWikipediaChain(artist, langs, token, tagMbid = "") {
        for (let i = 0; i < langs.length; i++) {
            if (this._isStale(artist, token)) return;
            const lang = langs[i];
            let res = null;
            try {
                res = await this._fetchWikipediaLang(artist, lang, token, tagMbid);
            } catch (e) {}
            if (this._isStale(artist, token)) return;
            if (res && res.text) {
                this._applyResult(res.text, `Wikipedia (${lang.toUpperCase()})`, res.image, res.sourceUrl, res.mbUrl);
                return;
            }
        }

        if (!this._isStale(artist, token)) {
            const mbRes = await this._fetchMusicBrainzMeta(artist, token, "", "", tagMbid);
            if (!this._isStale(artist, token) && mbRes.text) {
                this._applyResult(mbRes.text, "MusicBrainz", this._findFallbackArtistImage(artist), mbRes.mbUrl, "");
                return;
            }
            this.loading = false;
            this.bioSource = "Local Metadata";
            this.bioSourceUrl = "";
            this.mbUrl = "";
            this.bioText = `No biography article found on Wikipedia (ZH/JA/EN) for "${artist}".\n\nRight-click -> "Refresh Biography Online" to retry, or switch Biography Source to Last.fm.`;
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
        }
    },

    // --- Last.fm (full bio + stats + tags + similar artists) ----------------
    async _fetchLastFm(artist, token) {
        const key = this._getLastFmKey();
        if (!key) {
            this.loading = false;
            this.bioSource = "Last.fm";
            this.bioText = `No Last.fm API Key configured.\n\nSuggestions:\n• Right-click -> "Set Last.fm API Key..." to enter your own key (https://www.last.fm/api/account/create)\n• Or right-click -> "Biography Source" to switch to Wikipedia (ZH/JA/EN).`;
            this._setParagraphs(this.bioText);
            this._repaintIfVisible();
            return;
        }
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
                const safe = this._sanitizeFilename(artist);
                const dir = `${this.localCacheDir}lastfm\\`;
                const sourceUrl = this._isSafeHttpUrl(a.url)
                    ? a.url
                    : `https://www.last.fm/music/${encodeURIComponent(artist)}`;
                const mbUrl = (a.mbid && a.mbid.length === 36)
                    ? `https://musicbrainz.org/artist/${encodeURIComponent(a.mbid)}`
                    : "";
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
                this._writeCacheText(dir, safe, text);
                this._writeCacheMeta(dir, safe, { sourceLabel: "Last.fm", sourceUrl: sourceUrl, mbUrl: mbUrl });
                this._applyResult(text, "Last.fm", img, sourceUrl, mbUrl);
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
        this._repaintIfVisible();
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

    // Draw an image clipped vertically within [clipTop, clipBot] so it scrolls cleanly under the header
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

        // Header: Artist Name + Source Pill
        const fHeader = Fonts.get(22, 1);
        const fBadge = Fonts.get(11, 0);
        const fSection = Fonts.get(14, 1);
        const fBody = Fonts.get(13, 0);

        const headerY = this.y + pad;
        const artistTitle = this.currentArtist || "Biography";

        // Right-aligned pills: [MusicBrainz] [Source]
        this._srcBtnRect = null;
        this._mbBtnRect = null;
        let pillsLeft = textX + textW;

        if (this.bioSource) {
            const bw = gr.CalcTextWidth(this.bioSource, fBadge) + S(18);
            const bh = S(22);
            const bx = pillsLeft - bw;
            const by = headerY + S(6);
            const hov = this._hoverBtn === "source" && !!this.bioSourceUrl;
            const bgCol = hov ? RGB(164, 191, 71) : COL.badgePlaying;
            gr.FillRoundRect(bx, by, bw, bh, S(4), S(4), bgCol);
            gr.GdiDrawText(this.bioSource, fBadge, COL.white, bx, by, bw, bh, DT_CV);
            if (this.bioSourceUrl) {
                this._srcBtnRect = { x: bx, y: by, w: bw, h: bh };
            }
            pillsLeft = bx - S(8);
        }

        if (this.mbUrl) {
            const mbLabel = "MusicBrainz";
            const mw = gr.CalcTextWidth(mbLabel, fBadge) + S(18);
            const mh = S(22);
            const mx = pillsLeft - mw;
            const my = headerY + S(6);
            const hov = this._hoverBtn === "mb";
            const bgCol = hov ? RGB(72, 72, 76) : COL.badgeNormal;
            gr.FillRoundRect(mx, my, mw, mh, S(4), S(4), bgCol);
            gr.GdiDrawText(mbLabel, fBadge, COL.white, mx, my, mw, mh, DT_CV);
            this._mbBtnRect = { x: mx, y: my, w: mw, h: mh };
            pillsLeft = mx - S(8);
        }

        const titleMaxW = Math.max(S(60), pillsLeft - textX - S(6));
        gr.GdiDrawText(artistTitle, fHeader, COL.grpTitle, textX, headerY, titleMaxW, S(34), DT_LV);

        const divY = headerY + S(42);
        gr.FillSolidRect(textX, divY, textW, S1(1), COL.topBorder);

        const bodyTop = divY + S(14);
        const bodyBot = this.y + this.h - S(12);
        const bodyH = Math.max(S(40), bodyBot - bodyTop);
        this._bodyTop = bodyTop;
        this._bodyH = bodyH;
        const lineH = S(23);

        // Top Artist Portrait inside scrollable article (when fetched from Wikipedia / Last.fm / cache)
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

        // Draw top artist image (vertically clipped to [bodyTop, bodyBot])
        if (imgLayout) {
            const imgY = bodyTop - Math.round(this.scrollY);
            const framePad = S(4);
            const fTop = Math.max(bodyTop, imgY - framePad);
            const fBot = Math.min(bodyBot, imgY + imgLayout.dh + framePad);
            if (fBot > fTop) {
                gr.FillSolidRect(imgLayout.dx - framePad, fTop, imgLayout.dw + framePad * 2, fBot - fTop, COL.white);
                this._drawVertClippedImg(gr, this.artistImg, imgLayout.dx, imgY, imgLayout.dw, imgLayout.dh, bodyTop, bodyBot);
                gr.DrawRect(imgLayout.dx - framePad, fTop, imgLayout.dw + framePad * 2 - 1, fBot - fTop - 1, 1, COL.topBorder);
            }
        }

        // Draw wrapped body lines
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

        // Interactive right-edge scrollbar when content overflows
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

        // Header pill hover detection (clickable only when URL is valid)
        let newHoverBtn = null;
        if (this._inRect(x, y, this._srcBtnRect) && this.bioSourceUrl) newHoverBtn = "source";
        else if (this._inRect(x, y, this._mbBtnRect) && this.mbUrl) newHoverBtn = "mb";

        if (newHoverBtn !== this._hoverBtn) {
            this._hoverBtn = newHoverBtn;
            window.SetCursor(newHoverBtn ? IDC_HAND : IDC_ARROW);
            window.RepaintRect(this.x, this.y, this.w, S(76));
        } else if (newHoverBtn) {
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
        if (this._hoverBtn) {
            this._hoverBtn = null;
            window.SetCursor(IDC_ARROW);
            window.RepaintRect(this.x, this.y, this.w, S(76));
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

        if (vkey === VK_PGDN) {
            this.scrollY += pageStep;
        } else if (vkey === VK_PGUP) {
            this.scrollY -= pageStep;
        } else if (vkey === VK_HOME) {
            this.scrollY = 0;
        } else if (vkey === VK_END) {
            this.scrollY = this.totalContentH;
        } else if (vkey === VK_DOWN) {
            this.scrollY += lineStep;
        } else if (vkey === VK_UP) {
            this.scrollY -= lineStep;
        } else {
            changed = false;
        }

        if (changed) {
            this._clampScroll();
            window.RepaintRect(this.x, this.y, this.w, this.h);
        }
    },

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
        const tagMbid = this._extractTagMbid(this.metadb);
        this.loading = true;
        this.bioSource = "Online";
        this.bioSourceUrl = "";
        this.mbUrl = "";
        this.bioText = `Refreshing biography for "${artist}"...`;
        this._setParagraphs(this.bioText);
        window.Repaint();
        this._fetchBySource(artist, src, token, tagMbid);
    },

    onMouseWheel(step) {
        this.scrollY -= step * S(60);
        this._clampScroll();
        window.RepaintRect(this.x, this.y, this.w, this.h);
    }
};
