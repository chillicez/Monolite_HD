"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Built-in Artist Biography & Photo View
// 1. Reads existing local WilB / Georgia-ReBORN Biography cache (read-only!)
// 2. Fetches live artist biography & high-res portraits from Wikipedia (ZH/JA/EN)
//    or Last.fm, via JSplitter's native async http.RequestAsync, caching inside
//    mono_lite_HD\cache\biography\ (never modifies existing foobar2000 configs)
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
    bioText: "",
    bioSource: "",
    artistImg: null,
    loading: false,

    paragraphs: [],
    wrappedLines: [],
    lastWrapW: 0,
    scrollY: 0,
    totalTextH: 0,

    // --- Biography source configuration -----------------------------------
    SOURCE_PROP: "MonoLite.BioSource",
    LASTFM_KEY_PROP: "MonoLite.LastFmApiKey",
    // Public Last.fm API key (from the open-source foo_enhanced_playcount component).
    // Can be overridden per panel via the right-click menu ("设置 Last.fm API Key...").
    DEFAULT_LASTFM_KEY: "a1685abe5265b93cf2be4a70d181bf6b",
    SOURCES: [
        { id: "auto", label: "自动 (Auto: 中文 → 日文 → 英文 Wikipedia)" },
        { id: "zh", label: "Wikipedia 中文 (ZH)" },
        { id: "ja", label: "Wikipedia 日本語 (JA)" },
        { id: "en", label: "Wikipedia English (EN)" },
        { id: "lastfm", label: "Last.fm" },
        { id: "local", label: "仅本地缓存 (Local Cache Only)" }
    ],
    _loadToken: 0,

    tfArtist: fb.TitleFormat("$if2($meta(artist,0),$if2(%album artist%,%artist%))"),
    tfAlbum: fb.TitleFormat("[%album%][ (%date%)]"),

    init(moonRoot) {
        this.moonRoot = moonRoot;
        this.localCacheDir = moonRoot + "cache\\biography\\";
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
        if (widthChanged) {
            this.lastWrapW = 0;
        }
    },

    ensureLoaded() {
        const m = fb.IsPlaying ? fb.GetNowPlaying() : fb.GetFocusItem();
        this.onTrackChanged(m, true);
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

    _sourceLabel(id) {
        for (let i = 0; i < this.SOURCES.length; i++) {
            if (this.SOURCES[i].id === id) return this.SOURCES[i].label;
        }
        return id;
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
                "输入 Last.fm API Key（32 位十六进制；留空 = 使用内置公共 Key）：\n\n申请地址: https://www.last.fm/api/account/create",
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
        if (!m) {
            this.currentArtist = "";
            this.bioText = "未选择曲目。播放或选中任意歌曲即可查看歌手传记与照片。";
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

        // 1. Local caches (MonoLite own cache for the selected source + read-only WilB cache)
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
            this.bioText = `未在本地缓存中找到「${artist}」的简介。\n\n当前信息来源为「仅本地缓存」。可在右键菜单 →「信息来源」中切换为 Wikipedia (中文/日文/英文) 或 Last.fm。`;
            this._setParagraphs(this.bioText);
            window.Repaint();
            return;
        }

        // 3. Async online fetch according to the selected source
        this.bioText = `正在获取「${artist}」的艺人简介...`;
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

        // A. "auto" / "local": own flat cache -> (local only) per-source caches -> WilB read-only caches
        if (src === "auto" || src === "local") {
            const own = this._readOwnCache(this.localCacheDir, safe, "MonoLite Cache (Wikipedia)");
            if (own) return own;
            if (src === "local") {
                const extra = [
                    { dir: "wikipedia_zh", label: "Wikipedia (ZH)" },
                    { dir: "wikipedia_ja", label: "Wikipedia (JA)" },
                    { dir: "wikipedia_en", label: "Wikipedia (EN)" },
                    { dir: "lastfm", label: "Last.fm (Local Cache)" }
                ];
                for (let e = 0; e < extra.length; e++) {
                    const hitOwn = this._readOwnCache(`${this.localCacheDir}${extra[e].dir}\\`, safe, extra[e].label);
                    if (hitOwn) return hitOwn;
                }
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
        // Drop HTML anchors (e.g. the trailing "Read more on Last.fm" link) and tags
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
                    "User-Agent": "MonoLiteHD-foobar2000/2.0"
                },
                Timeout: 12000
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
        try {
            const dest = `${dir}${this._sanitizeFilename(artist)}.jpg`;
            await http.DownloadAsync(imgUrl, dest).Result;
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

    // --- Wikipedia ----------------------------------------------------------
    async _fetchWikipediaLang(artist, lang, token) {
        // 1) REST summary (exact title, gives extract + original image)
        try {
            const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(artist)}`;
            const r = await this._httpRequest(url);
            if (this._isStale(artist, token)) return null;
            const d = r.ok ? r.data : null;
            if (d && d.type !== "disambiguation" && d.extract && d.extract.length > 30) {
                const text = this._cleanBioText(d.extract);
                const dir = `${this.localCacheDir}wikipedia_${lang}\\`;
                this._writeCacheText(dir, this._sanitizeFilename(artist), text);
                const imgUrl = (d.originalimage && d.originalimage.source) || (d.thumbnail && d.thumbnail.source) || "";
                const img = await this._downloadArtistImage(imgUrl, dir, artist, token);
                return { text: text, image: img };
            }
        } catch (e) {}

        // 2) action API: resolve localized title via search, then fetch plain-text intro
        let titles = [];
        try {
            const sUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=1&srsearch=${encodeURIComponent(artist)}`;
            const sr = await this._httpRequest(sUrl);
            if (this._isStale(artist, token)) return null;
            const hit = sr.ok && sr.data && sr.data.query && sr.data.query.search && sr.data.query.search[0];
            if (hit && hit.title && hit.title !== artist) titles.push(hit.title);
        } catch (e) {}
        titles.push(artist);

        for (let t = 0; t < titles.length; t++) {
            try {
                const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageimages&explaintext=1&exintro=1&redirects=1&piprop=thumbnail&pithumbsize=800&titles=${encodeURIComponent(titles[t])}`;
                const r = await this._httpRequest(u);
                if (this._isStale(artist, token)) return null;
                const pages = r.ok && r.data && r.data.query && r.data.query.pages;
                if (!pages) continue;
                const keys = Object.keys(pages);
                for (let i = 0; i < keys.length; i++) {
                    const pg = pages[keys[i]];
                    if (pg && !pg.missing && pg.extract && pg.extract.length > 30) {
                        const text = this._cleanBioText(pg.extract);
                        const dir = `${this.localCacheDir}wikipedia_${lang}\\`;
                        this._writeCacheText(dir, this._sanitizeFilename(artist), text);
                        const imgUrl = (pg.thumbnail && pg.thumbnail.source) || "";
                        const img = await this._downloadArtistImage(imgUrl, dir, artist, token);
                        return { text: text, image: img };
                    }
                }
            } catch (e) {}
        }
        return null;
    },

    async _fetchWikipediaLangFlow(artist, lang, token) {
        let res = null;
        try {
            res = await this._fetchWikipediaLang(artist, lang, token);
        } catch (e) {}
        if (this._isStale(artist, token)) return;
        const label = `Wikipedia (${lang.toUpperCase()})`;
        if (res && res.text) {
            this._applyResult(res.text, label, res.image);
            return;
        }
        this.loading = false;
        this.bioSource = label;
        this.bioText = `未在 Wikipedia (${lang.toUpperCase()}) 检索到「${artist}」的词条简介。\n\n您可以在右键菜单 →「信息来源」中切换为其他语言 Wikipedia 或 Last.fm，或点击「Refresh Biography Online」重试。`;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    async _fetchWikipediaChain(artist, langs, token) {
        for (let i = 0; i < langs.length; i++) {
            if (this._isStale(artist, token)) return;
            const lang = langs[i];
            let res = null;
            try {
                res = await this._fetchWikipediaLang(artist, lang, token);
            } catch (e) {}
            if (this._isStale(artist, token)) return;
            if (res && res.text) {
                this._applyResult(res.text, `Wikipedia (${lang.toUpperCase()})`, res.image);
                return;
            }
        }

        if (!this._isStale(artist, token)) {
            this.loading = false;
            this.bioSource = "Local Metadata";
            this.bioText = `暂未在 Wikipedia (ZH/JA/EN) 检索到「${artist}」的词条简介。\n\n您可以通过右键菜单点击「Refresh Biography Online」重试，或在「信息来源」中切换为 Last.fm。`;
            this._setParagraphs(this.bioText);
            window.Repaint();
        }
    },

    // --- Last.fm ------------------------------------------------------------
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
            const text = this._cleanLastFmText(bio.content || bio.summary || "");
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

        // Failure: explain clearly why, and how to fix it
        let reason = "";
        let proRequired = false;
        if (!r || r.status === 0) {
            reason = "网络请求失败或超时";
        } else if (!r.ok) {
            const d = r.data || {};
            const err = d.error;
            reason = (d.message || `HTTP ${r.status}`) + (err !== undefined ? ` (error ${err})` : "");
            if (err === 33) proRequired = true;
            else if (err === 10) reason += " — API Key 无效";
        } else {
            reason = "Last.fm 未返回该艺人的简介";
        }

        this.loading = false;
        this.bioSource = "Last.fm";
        let msg = `未能从 Last.fm 在线获取「${artist}」的简介：${reason}。`;
        if (proRequired) {
            msg += "\n\nLast.fm 当前要求 API Key 的持有者拥有 Pro 订阅才能调用该接口。";
        }
        msg += "\n\n解决办法：\n• 右键菜单 →「设置 Last.fm API Key...」填入您自己的 Last.fm API Key（https://www.last.fm/api/account/create）；\n• 或右键菜单 →「信息来源」切换为 Wikipedia (中文/日文/英文)。";
        this.bioText = msg;
        this._setParagraphs(this.bioText);
        window.Repaint();
    },

    // --- Text layout --------------------------------------------------------
    _setParagraphs(text) {
        this.paragraphs = (text || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
        this.lastWrapW = 0;
    },

    _wrapParagraphs(gr, font, maxW) {
        if (maxW <= S(40)) return;
        if (this.lastWrapW === maxW) return;
        this.lastWrapW = maxW;
        this.wrappedLines = [];

        for (let p = 0; p < this.paragraphs.length; p++) {
            const para = this.paragraphs[p];
            let line = "";
            // Tokenize preserving CJK character-level wrapping & Latin word boundaries
            const tokens = para.match(/[\u4e00-\u9fff\u3040-\u30ff\uff00-\uffef]|[^\s\u4e00-\u9fff\u3040-\u30ff\uff00-\uffef]+|\s+/g) || [para];
            for (let t = 0; t < tokens.length; t++) {
                const tok = tokens[t];
                const test = line + tok;
                if (line.length > 0 && gr.CalcTextWidth(test, font) > maxW) {
                    this.wrappedLines.push(line.trimEnd());
                    line = tok.trimStart();
                } else {
                    line = test;
                }
            }
            if (line.trim()) this.wrappedLines.push(line.trimEnd());
            if (p < this.paragraphs.length - 1) {
                this.wrappedLines.push(""); // Paragraph spacing blank line
            }
        }
    },

    paint(gr) {
        if (this.w <= 10 || this.h <= 10) return;
        if (!this.currentArtist && !this.bioText) this.ensureLoaded();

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
        const lineH = S(23);

        this._wrapParagraphs(gr, fBody, textW - S(12));
        this.totalTextH = this.wrappedLines.length * lineH;
        const maxScroll = Math.max(0, this.totalTextH - bodyH);
        if (this.scrollY > maxScroll) this.scrollY = maxScroll;
        if (this.scrollY < 0) this.scrollY = 0;

        const firstLine = Math.max(0, Math.floor(this.scrollY / lineH));
        for (let i = firstLine; i < this.wrappedLines.length; i++) {
            const ly = bodyTop + i * lineH - this.scrollY;
            if (ly + lineH > this.y + this.h - S(8)) break;
            if (ly < bodyTop - S(4)) continue;
            const str = this.wrappedLines[i];
            if (str) {
                gr.GdiDrawText(str, fBody, COL.rowText, textX, ly, textW - S(8), lineH, DT_LV);
            }
        }
    },

    onMouseMove() {},
    onMouseLDown() {},
    onMouseLUp() {},

    onMouseRUp(x, y) {
        const menu = window.CreatePopupMenu();
        menu.AppendMenuItem(MF_STRING, 1, "Refresh Biography Online (重新在线抓取歌手简介)");

        const sub = window.CreatePopupMenu();
        const curSrc = this._getSource();
        let curIdx = 0;
        for (let i = 0; i < this.SOURCES.length; i++) {
            sub.AppendMenuItem(MF_STRING, 11 + i, this.SOURCES[i].label);
            if (this.SOURCES[i].id === curSrc) curIdx = i;
        }
        sub.CheckMenuRadioItem(11, 11 + this.SOURCES.length - 1, 11 + curIdx);
        sub.AppendTo(menu, MF_STRING, "信息来源 (Biography Source)");

        menu.AppendMenuSeparator();
        if (this.currentArtist) {
            menu.AppendMenuItem(MF_STRING, 2, `Copy Artist Name (${this.currentArtist})`);
        }
        menu.AppendMenuItem(MF_STRING, 3, "设置 Last.fm API Key...");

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
        this.bioText = `正在重新获取「${artist}」的艺人简介...`;
        this._setParagraphs(this.bioText);
        window.Repaint();
        this._fetchBySource(artist, src, token);
    },

    onMouseWheel(step) {
        this.scrollY -= step * S(60);
        const maxS = Math.max(0, this.totalTextH - S(160));
        this.scrollY = Math.max(0, Math.min(maxS, this.scrollY));
        window.RepaintRect(this.x, this.y, this.w, this.h);
    }
};
