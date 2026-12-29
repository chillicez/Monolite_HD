"use strict";

// ============================================================================
// MonoLite HD (4K x64) - NicoNico Pedia (dic.nicovideo.jp) Biography Parser
// 1. Fetches https://dic.nicovideo.jp/a/<artist> and parses #article HTML
// 2. Detects disambiguation (曖昧さ回避) pages and follows the best music-artist link
// 3. Strictly verifies music-artist identity (JA + EN + Nico creator terms) to
//    avoid matching unrelated anime/game/meme/song/album articles
// ============================================================================

BioParsers.nicopedia = {
    id: "nicopedia",
    label: "NicoNico Pedia",
    MAX_BIO_CHARS: 5000,

    _MUSIC_ARTIST_RE: /(ミュージシャン|音楽家|音楽クリエイター|サウンドクリエイター|歌手|シンガーソングライター|シンガー|バーチャルシンガー|バーチャルアーティスト|Vシンガー|Vsinger|ボーカリスト|ヴォーカリスト|作曲家|作曲者|作詞家|作詞者|編曲家|編曲者|コンポーザー|アレンジャー|トラックメイカー|ビートメイカー|リミキサー|ギタリスト|ベーシスト|ドラマー|ピアニスト|キーボーディスト|ヴァイオリニスト|バイオリニスト|チェリスト|ヴィオリスト|フルーティスト|サクソフォニスト|トランペッター|ハーピスト|オルガニスト|パーカッショニスト|マルチインストゥルメンタリスト|奏者|演奏者|演奏家|指揮者|声楽家|ソプラノ|メゾソプラノ|テノール|バリトン|オペラ歌手|シャンソン歌手|演歌歌手|民謡歌手|箏曲家|筝曲家|ラッパー|音楽プロデューサー|サウンドプロデューサー|ボカロP|ボーカロイドP|ボカロプロデューサー|VOCALOIDプロデューサー|歌い手|歌ってみた|演奏してみた|弾いてみた|同人音楽|同人サークル|東方アレンジ|音楽サークル|バンド|ロックバンド|メタルバンド|ガールズバンド|ヴィジュアル系|ビジュアル系|音楽ユニット|ロックユニット|ポップユニット|音楽グループ|音楽デュオ|ボーカルデュオ|フォークデュオ|アイドルグループ|アイドルユニット|アイドル歌手|アイドル|声優ユニット|声優|ボーカルグループ|ボーカルユニット|ボーイズグループ|ガールズグループ|ダンス&ボーカルグループ|ダンス&ボーカルユニット|コーラスグループ|ソロプロジェクト|音楽プロジェクト|ソロアーティスト|音楽アーティスト|ヒップホップアーティスト|音楽制作|音楽集団|音楽活動|劇伴|ゲーム音楽|アニソン|アニメソング|合唱団|吹奏楽団|管弦楽団|交響楽団|室内楽団|オーケストラ|楽団|カルテット|クインテット|アンサンブル|DJ|(?:オリジナル曲|楽曲)(?:を|の)(?:発表|投稿|制作|作成|作曲)|(?:VOCALOID|ボカロ|ボーカロイド|UTAU|CeVIO|Synthesizer\s*V)[^。\n]{0,25}(?:動画投稿者|投稿者|プロデューサー|P)|\b(?:musicians?|singers?|vocalists?|songwriters?|composers?|lyricists?|arrangers?|rappers?|beatmakers?|remixers?|djs?|guitarists?|bassists?|drummers?|pianists?|bands?|musical groups?|record producers?|music producers?|voice actors?|voice actresses?|virtual singers?|vsingers?)\b)/gi,

    _NON_ARTIST_TITLE_RE: /(\(|（)(曲|楽曲|シングル|アルバム|映画|アニメ|ゲーム|漫画|小説|キャラクター|登場人物|地名|用語|曖昧さ回避|album|song|single|film|anime|game)(\)|）)/i,

    _NON_ARTIST_INTRO_RE: /とは[、,].{0,45}(の楽曲|の曲|のシングル|のアルバム|のアニメ|のテレビアニメ|の漫画|のゲーム|の登場人物|のキャラクター|の映画|の小説|の用語|の通称|である。.*(曲|アルバム|アニメ|ゲーム))/,

    _DAB_HINT_RE: /(曖昧さ回避|複数の意味を持つ|以下の意味がある|複数の記事が存在|以下のいずれかを指す)/,

    _SKIP_SECTIONS_RE: /(関連|投稿動画一覧)|^(外部リンク|脚注|出典|掲示板|この記事の掲示板.*|ニコニ広告で宣伝された記事|急上昇ワード改|おすすめトレンド|ニコニコニューストピックス|ディスコグラフィ|ディスコグラフィー|作品一覧|主な作品|主な楽曲|主な音楽担当作品|参加作品|提供楽曲|ライブ|ツアー|受賞|タイアップ|この記事をもとに新規記事を作成)$/i,

    _decodeEntities(s) {
        if (!s) return "";
        return String(s)
            .replace(/&nbsp;/gi, " ")
            .replace(/&quot;/gi, '"')
            .replace(/&#0?39;|&apos;/gi, "'")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&#x([0-9a-f]+);/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16)))
            .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(parseInt(d, 10)))
            .replace(/&amp;/gi, "&");
    },

    _stripTags(html) {
        return this._decodeEntities(String(html || "").replace(/<[^>]+>/g, ""))
            .replace(/[ \t]+/g, " ")
            .trim();
    },

    _extractArticleHtml(fullHtml) {
        if (!fullHtml) return "";
        const startIdx = fullHtml.search(/<div[^>]+id=["']article["'][^>]*>/i);
        if (startIdx < 0) return "";
        let chunk = fullHtml.slice(startIdx);

        // Trim strictly to the matching closing </div> of #article
        const divRe = /<(\/?)div\b[^>]*>/gi;
        let depth = 0;
        let endPos = -1;
        let dm;
        while ((dm = divRe.exec(chunk)) !== null) {
            if (dm[1] === "/") depth--;
            else depth++;
            if (depth === 0) {
                endPos = dm.index + dm[0].length;
                break;
            }
        }
        if (endPos > 0) {
            chunk = chunk.slice(0, endPos);
        }

        // Additional safety cutoff markers in case of unbalanced HTML inside article
        const endPatterns = [
            /<!--\s*\/\.a-contents\s*-->/i,
            /<!--\s*\/#article\s*-->/i,
            /<div[^>]+id=["']nicoad_article_pc["']/i,
            /<div[^>]+class=["'][^"']*a-recommend_article/i,
            /<div[^>]+class=["'][^"']*st-bbs\b/i,
            /<div[^>]+id=["']bbs["']/i,
            /<div[^>]+class=["'][^"']*a-article-footer/i,
            /<div[^>]+id=["']article-footer/i,
            /<section[^>]+class=["'][^"']*a-article-bottom/i,
            /<div[^>]+class=["'][^"']*a-bbs/i
        ];
        for (let i = 0; i < endPatterns.length; i++) {
            const m = chunk.search(endPatterns[i]);
            if (m > 0) chunk = chunk.slice(0, m);
        }
        return chunk
            .replace(/<!--[\s\S]*?-->/g, "")
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
            .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
            .replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, "")
            .replace(/<ul\b[^>]*class=["'][^"']*kyujin-box[^"']*["'][^>]*>[\s\S]*?<\/ul>/gi, "")
            .replace(/<div\b[^>]*class=["'][^"']*kyujin-box-pc-header[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, "");
    },

    _countMusicHits(text) {
        if (!text) return 0;
        const found = new Set();
        this._MUSIC_ARTIST_RE.lastIndex = 0;
        let m;
        while ((m = this._MUSIC_ARTIST_RE.exec(text)) !== null) {
            found.add(m[0].toLowerCase());
            if (found.size >= 6) break;
        }
        return found.size;
    },

    _countGenreHits(text, genreTokens) {
        if (!text || !genreTokens || !genreTokens.length) return 0;
        const low = text.toLowerCase();
        let hits = 0;
        for (let i = 0; i < genreTokens.length; i++) {
            const g = genreTokens[i];
            if (!g) continue;
            if (low.indexOf(g) >= 0) hits++;
        }
        return Math.min(hits, 4);
    },

    _parseDisambiguationTarget(articleHtml, ctx) {
        const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
        let bestUrl = "";
        let bestScore = 0;
        let m;
        while ((m = liRe.exec(articleHtml)) !== null) {
            const liHtml = m[1];
            // Only consider the first /a/... link inside each list item
            const aMatch = liHtml.match(/<a\b[^>]+href=["'](\/a\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/i);
            if (!aMatch) continue;
            const hrefPath = aMatch[1];
            const linkLabel = this._stripTags(aMatch[2]);
            const fullUrl = `https://dic.nicovideo.jp${hrefPath}`;
            if (ctx.isRejectedUrl(fullUrl)) continue;
            if (this._NON_ARTIST_TITLE_RE.test(linkLabel)) continue;

            const liText = this._stripTags(liHtml);
            const hits = this._countMusicHits(liText);
            if (hits === 0) continue;

            let score = Math.min(hits, 2) * 10 + this._countGenreHits(liText, ctx.genreTokens) * 8;
            if (this._NON_ARTIST_INTRO_RE.test(liText)) score -= 12;
            const lowA = (ctx.artist || "").toLowerCase();
            if (lowA && linkLabel.toLowerCase().indexOf(lowA) >= 0) score += 6;

            if (score > bestScore) {
                bestScore = score;
                bestUrl = fullUrl;
            }
        }
        return bestScore > 0 ? bestUrl : "";
    },

    _formatArticle(articleHtml) {
        const out = [];
        let skipLevel = 0;
        let totalLen = 0;

        // Walk block elements (h2, h3, p, li) in document order
        const blockRe = /<(h2|h3|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
        let m;
        while ((m = blockRe.exec(articleHtml)) !== null) {
            const tag = m[1].toLowerCase();
            const rawInner = m[2].replace(/<br\s*\/?>/gi, "\n");
            const text = this._stripTags(rawInner);
            if (!text) continue;

            if (tag === "h2" || tag === "h3") {
                const level = tag === "h2" ? 2 : 3;
                if (skipLevel > 0 && level <= skipLevel) {
                    skipLevel = 0;
                }
                if (this._SKIP_SECTIONS_RE.test(text)) {
                    if (skipLevel === 0 || level < skipLevel) skipLevel = level;
                    continue;
                }
                if (skipLevel === 0) {
                    out.push("## " + text);
                    totalLen += text.length + 4;
                }
                continue;
            }

            if (skipLevel > 0) continue;
            // Skip table-of-contents anchor list items (<a href="#...">)
            if (tag === "li" && /^\s*<a\b[^>]+href=["']#/i.test(rawInner)) continue;
            if (text.length < 2) continue;

            if (totalLen + text.length > this.MAX_BIO_CHARS) {
                if (out.length > 0) break;
                const remain = Math.max(1, this.MAX_BIO_CHARS - totalLen);
                out.push(text.slice(0, remain).trim() + "\u2026");
                break;
            }
            out.push(tag === "li" ? `\u2022 ${text}` : text);
            totalLen += text.length + 2;
        }

        // Drop trailing/orphan headings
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

    _isVerifiedMusicArtist(title, text) {
        if (!text || text.length < 30) return false;
        if (this._NON_ARTIST_TITLE_RE.test(title || "")) return false;
        const head = text.slice(0, 1200);
        const hits = this._countMusicHits(head);
        if (hits === 0) return false;
        if (this._NON_ARTIST_INTRO_RE.test(head.slice(0, 260)) && hits < 2) return false;
        return true;
    },

    _extractRedirectUrl(html) {
        if (!html) return "";
        let target = "";
        const metaMatch = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"'>\s]+)/i);
        if (metaMatch && metaMatch[1]) {
            target = metaMatch[1].trim();
        } else {
            const jsMatch = html.match(/location\.replace\(\s*['"]([^'"]+)['"]\s*\)/i);
            if (jsMatch && jsMatch[1]) target = jsMatch[1].trim();
        }
        if (!target) return "";
        if (target.startsWith("/a/")) {
            target = `https://dic.nicovideo.jp${target}`;
        }
        return /^https:\/\/dic\.nicovideo\.jp\/a\/[^\s"'<>]+$/i.test(target) ? target : "";
    },

    async _fetchPage(ctx, url, depth = 0) {
        const r = await ctx.httpRequestText(url, { "Accept": "text/html,application/xhtml+xml" });
        if (ctx.isStale() || !r.ok || !r.text) return null;
        const articleHtml = this._extractArticleHtml(r.text);
        if (!articleHtml) {
            if (depth < 2) {
                const redirUrl = this._extractRedirectUrl(r.text);
                if (redirUrl && redirUrl !== url) {
                    return await this._fetchPage(ctx, redirUrl, depth + 1);
                }
            }
            return null;
        }
        const titleMatch = r.text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const pageTitle = titleMatch ? this._stripTags(titleMatch[1]) : ctx.artist;
        return { url: url, title: pageTitle, articleHtml: articleHtml };
    },

    async fetch(ctx) {
        const initUrl = `https://dic.nicovideo.jp/a/${encodeURIComponent(ctx.artist)}`;
        let page = await this._fetchPage(ctx, initUrl);
        if (!page || ctx.isStale()) return null;

        let formatted = this._formatArticle(page.articleHtml);

        // If the page is a disambiguation page (曖昧さ回避) or rejected, follow the best music-artist link
        const looksLikeDab = this._DAB_HINT_RE.test(formatted.slice(0, 500)) || /曖昧さ回避/.test(page.articleHtml.slice(0, 1500));
        if (looksLikeDab || ctx.isRejectedUrl(page.url) || !this._isVerifiedMusicArtist(page.title, formatted)) {
            const dabTarget = this._parseDisambiguationTarget(page.articleHtml, ctx);
            if (dabTarget && dabTarget !== page.url) {
                const subPage = await this._fetchPage(ctx, dabTarget);
                if (!subPage || ctx.isStale()) return null;
                page = subPage;
                formatted = this._formatArticle(page.articleHtml);
            }
        }

        if (ctx.isStale() || ctx.isRejectedUrl(page.url)) return null;
        if (!this._isVerifiedMusicArtist(page.title, formatted)) return null;

        return {
            text: formatted,
            sourceLabel: this.label,
            sourceUrl: page.url,
            mbUrl: "",
            imgUrl: "",
            cacheSubDir: "nicopedia"
        };
    }
};
