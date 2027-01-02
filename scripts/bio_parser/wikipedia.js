"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Wikipedia Biography Parser (ZH / JA / EN unified)
// 1. 3-stage resolution: exact + disambiguation link -> disambiguation list -> search
// 2. Trilingual music-artist verification + %genre% cross-language scoring
// 3. Concise extract formatting (skips History/Members/Discography/References)
// 4. Optional MusicBrainz structured metadata enrichment
// ============================================================================

BioParsers.wikipedia = {
    id: "wikipedia",
    MAX_BIO_CHARS: 5000,

    // Overly detailed, table-heavy (members), or trailing non-bio Wikipedia sections to skip
    _SKIP_SECTIONS_RE: /^(history|career|biography|background|early life|timeline|chronology|members|band members|current members|former members|past members|lineup|personnel|discography|filmography|videography|works|tours|concert tours|awards|awards and nominations|references|external links|see also|notes|further reading|bibliography|footnotes|sources|citations|gallery|略歴|略历|来歴|経歴|沿革|歴史|历史|歷史|演艺经历|演藝經歷|发展历程|發展歷程|生平|经历|經歷|组合历史|团体历史|成员|成員|现成员|前成员|メンバー|現メンバー|旧メンバー|元メンバー|現在のメンバー|過去のメンバー|作品|主要作品|音乐作品|音樂作品|专辑|專輯|单曲|單曲|唱片|获奖|獲獎|奖项|獎項|荣誉|榮譽|演出|出演|演唱会|演唱會|参考文献|参考资料|參考資料|外部链接|外部連結|参见|參見|注释|註釋|注釈|脚注|腳註|関連項目|外部リンク|出典|ギャラリー|ディスコグラフィ|ディスコグラフィー|作品一覧|受賞|ライブ|公演|コンサート|ツアー|タイアップ)$/i,

    // Trilingual music-artist verification patterns (prevents matching unrelated objects/concepts)
    _MUSIC_ARTIST_EN_RE: /\b(musicians?|singers?|vocalists?|songwriters?|composers?|lyricists?|arrangers?|orchestrators?|rappers?|emcees?|beatmakers?|remixers?|turntablists?|djs?|disc jockeys?|record producers?|music producers?|sound designers?|music directors?|musical directors?|guitarists?|bassists?|drummers?|pianists?|keyboardists?|synthesists?|violinists?|cellists?|saxophonists?|trumpeters?|organists?|harpists?|flutists?|flautists?|clarinetists?|oboists?|bassoonists?|trombonists?|percussionists?|banjoists?|mandolinists?|accordionists?|harpsichordists?|lutists?|sitarists?|multi-instrumentalists?|instrumentalists?|(?:bass|guitar|piano|keyboard|drum|violin|cello|saxophone|sax|trumpet|flute|harp|banjo|mandolin|harmonica|ukulele|organ|percussion|session)\s+players?|virtuosos?|conductors?|bandleaders?|concertmasters?|frontm[ae]n|frontwom[ae]n|sopranos?|mezzo-sopranos?|contraltos?|tenors?|baritones?|divas?|chanteuses?|crooners?|balladeers?|troubadours?|voice actors?|voice actresses?|virtual singers?|vsingers?|vocaloid producers?|utaite|bands?|big bands?|brass bands?|supergroups?|boy bands?|girl groups?|idol groups?|quartets?|quintets?|sextets?|septets?|octets?|ensembles?|chamber ensembles?|orchestras?|choirs?|a cappella groups?|recording artists?|music artists?|(?:musical|music|solo|side|recording)\s+(?:projects?|groups?|duos?|trios?|acts?|collectives?|performers?)|(?:pop|j-pop|k-pop|japanese|korean|teen|virtual)\s+idols?|(?:rock|pop|metal|punk|jazz|folk|indie|electronic|synth-pop|hip[- ]hop|rap|r&b|soul|country|ambient|noise|post-rock|shoegaze|industrial|techno|house|trance|reggae|ska|blues|classical|chamber|vocal|acoustic|alternative)\s+(?:bands?|groups?|duos?|trios?|acts?|artists?|projects?|collectives?|ensembles?|outfits?))\b/gi,
    _MUSIC_ARTIST_ZH_RE: /(音乐人|音樂人|音乐家|音樂家|音乐创作者|音樂創作者|歌手|歌唱家|声乐家|聲樂家|唱作人|歌姬|歌姫|歌星|歌王|歌后|唱见|唱見|虚拟歌手|虛擬歌手|虚拟主播|虛擬主播|偶像|声优|聲優|配音员|配音員|作曲家|作曲人|作曲者|作词家|作詞家|作词人|作詞人|作词者|作詞者|词曲作者|詞曲作者|词曲作家|詞曲作家|词曲创作|詞曲創作|编曲家|編曲家|编曲人|編曲人|编曲|編曲|主唱|吉他手|贝斯手|貝斯手|鼓手|键盘手|鍵盤手|钢琴家|鋼琴家|小提琴手|小提琴家|大提琴手|大提琴家|中提琴家|演奏家|独奏家|獨奏家|指挥家|指揮家|男高音|女高音|男中音|女中音|男低音|女低音|管风琴|管風琴|竖琴|豎琴|萨克斯|薩克斯|手风琴|手風琴|古筝|古箏|古琴|二胡|琵琶|尺八|三味线|三味線|说唱|說唱|饶舌|饒舌|音乐制作人|音樂製作人|唱片制作人|唱片製作人|配乐家|配樂家|配乐师|配樂師|电影配乐|電影配樂|游戏配乐|遊戲配樂|唱片骑师|乐队|樂隊|乐团|樂團|地下乐团|地下樂團|室内乐团|室內樂團|爱乐乐团|愛樂樂團|重奏团|重奏團|四重奏|三重奏|二重唱|二重奏|音乐团体|音樂團體|女子团体|女子團體|男子团体|男子團體|偶像团体|偶像團體|说唱团体|說唱團體|嘻哈团体|嘻哈團體|嘻哈组合|嘻哈組合|男团|男團|女团|女團|唱跳组合|唱跳組合|演唱组合|演唱組合|声乐组合|聲樂組合|音乐组合|音樂組合|音乐企划|音樂企劃|音乐项目|音樂項目|个人企划|個人企劃|同人音乐|同人音樂|音乐社团|音樂社團|电子音乐|電子音樂|独立音乐|獨立音樂|视觉系|視覺系|音乐剧演员|音樂劇演員|合唱团|合唱團|交响乐团|交響樂團|管弦乐团|管弦樂團)/g,
    _MUSIC_ARTIST_JA_RE: /(ミュージシャン|音楽家|音楽クリエイター|サウンドクリエイター|歌手|シンガーソングライター|シンガー|バーチャルシンガー|バーチャルアーティスト|Vシンガー|Vsinger|ボーカリスト|ヴォーカリスト|作曲家|作曲者|作詞家|作詞者|編曲家|編曲者|コンポーザー|アレンジャー|トラックメイカー|ビートメイカー|リミキサー|ギタリスト|ベーシスト|ドラマー|ピアニスト|キーボーディスト|ヴァイオリニスト|バイオリニスト|チェリスト|ヴィオリスト|フルーティスト|サクソフォニスト|トランペッター|ハーピスト|オルガニスト|パーカッショニスト|マルチインストゥルメンタリスト|奏者|演奏者|演奏家|指揮者|声楽家|ソプラノ|メゾソプラノ|テノール|バリトン|オペラ歌手|シャンソン歌手|演歌歌手|民謡歌手|箏曲家|筝曲家|ラッパー|音楽プロデューサー|サウンドプロデューサー|ボカロP|ボーカロイドP|ボカロプロデューサー|VOCALOIDプロデューサー|歌い手|歌ってみた|演奏してみた|バンド|ガールズバンド|ヴィジュアル系|ビジュアル系|音楽ユニット|ロックユニット|ポップユニット|音楽グループ|音楽デュオ|ボーカルデュオ|フォークデュオ|アイドルグループ|アイドルユニット|アイドル歌手|アイドル|声優ユニット|声優|ボーカルグループ|ボーカルユニット|ボーイズグループ|ガールズグループ|ダンス&ボーカルグループ|ダンス&ボーカルユニット|コーラスグループ|ソロプロジェクト|音楽プロジェクト|ソロアーティスト|音楽アーティスト|ヒップホップアーティスト|音楽制作|音楽集団|音楽サークル|同人音楽|同人サークル|東方アレンジ|音楽活動|劇伴|ゲーム音楽|アニソン|アニメソング|合唱団|吹奏楽団|管弦楽団|交響楽団|室内楽団|オーケストラ|楽団|カルテット|クインテット|アンサンブル|ピアノトリオ|ジャズトリオ|音楽トリオ|DJ)/g,
    _NON_ARTIST_TITLE_RE: /[(\uff08](?:(?:[^)\uff09]*\b)?(?:album|ep|single|song|track|composition|film|movie|tv series|television|video game|game|novel|book|manga|anime|comic|magazine|newspaper|software|company|disambiguation)\b|(?:\d{4}年[的の]?)?(?:专辑|專輯|单曲|單曲|歌曲|电影|電影|电视剧|電視劇|游戏|遊戲|小说|小說|漫画|漫畫|动画|動畫|消歧义|消歧義|アルバム|シングル|曲|楽曲|映画|テレビドラマ|ゲーム|小説|漫画|アニメ|曖昧さ回避)(?=[)\uff09\s]|$))|\b(?:discography|filmography|videography)$/i,
    _NON_ARTIST_DESC_RE: /\b(an?\s+|the\s+)?(studio\s+|live\s+|compilation\s+|debut\s+)?(album|ep|single|song|track|film|movie|novel|book|video game|television series|tv series|episode)\b(?!\s+(?:composer|musician|singer|songwriter|artist|music|soundtrack|score|band|group|producer|theme|director))|\b(album|song|single|ep)\s+by\b|的(专辑|專輯|单曲|單曲|歌曲|唱片|电影|電影)|の(アルバム|シングル|楽曲|曲|映画)/i,
    _ARTIST_TITLE_HINT_RE: /\(([^)]*(band|musician|singer|vocalist|rapper|composer|dj|guitarist|bassist|drummer|pianist|group|duo|trio|orchestra)|乐队|樂隊|歌手|音乐人|音樂人|乐团|樂團|组合|組合|バンド|ミュージシャン|音楽グループ|音楽ユニット)\)$/i,

    // Wikimedia placeholder / "no image" / icon / flag thumbnails that are not real artist portraits
    _PLACEHOLDER_IMAGE_RE: /(?:^|[\/_\-])(replace[_\s-]?this[_\s-]?image|no[_\s-]?(?:free[_\s-]?)?(?:image|photo|picture|portrait|pic)|image[_\s-]?needed|photo[_\s-]?needed|portrait[_\s-]?placeholder|placeholder|default[_\s-]?(?:avatar|image|photo)|missing[_\s-]?(?:avatar|image|photo)|blank[_\s-]?(?:avatar|person|image)|silhouette|question[_\s-]?book|wiki[_\s-]?letter|ambox|disambig|oojs[_\s-]?ui[_\s-]?icon|symbol[_\s-]?question|flag[_\s-]?of|commons-logo|wikipedia-logo|speaker[_\s-]?icon|画像がありません|画像なし|画像募集中|写真なし|暂无图片|暫無圖片|无图片|無圖片)/i,

    _isPlaceholderImage(imgUrl) {
        if (!imgUrl) return true;
        let decoded = imgUrl;
        try { decoded = decodeURIComponent(imgUrl); } catch (e) {}
        return this._PLACEHOLDER_IMAGE_RE.test(decoded);
    },

    _GENRE_MAP: {
        metal: ["metal", "金属", "金屬", "メタル"],
        death: ["death metal", "死亡金属", "死亡金屬", "デスメタル"],
        black: ["black metal", "黑金属", "黑金屬", "ブラックメタル"],
        thrash: ["thrash", "激流金属", "鞭击金属", "スラッシュ"],
        doom: ["doom", "厄运金属", "ドゥーム"],
        rock: ["rock", "摇滚", "搖滾", "ロック"],
        pop: ["pop", "流行", "ポップ", "ポップス"],
        jazz: ["jazz", "爵士", "ジャズ"],
        classical: ["classical", "古典", "クラシック"],
        "hip hop": ["hip hop", "hip-hop", "嘻哈", "说唱", "說唱", "ヒップホップ"],
        rap: ["rap", "说唱", "說唱", "饶舌", "饒舌", "ラップ"],
        electronic: ["electronic", "electronica", "电子", "電子", "エレクトロニック", "エレクトロニカ"],
        punk: ["punk", "朋克", "龐克", "パンク"],
        folk: ["folk", "民谣", "民謠", "フォーク"],
        blues: ["blues", "蓝调", "藍調", "布鲁斯", "ブルース"],
        soul: ["soul", "灵魂乐", "靈魂樂", "ソウル"],
        "r&b": ["r&b", "rhythm and blues", "节奏布鲁斯", "節奏藍調"],
        country: ["country", "乡村", "鄉村", "カントリー"],
        reggae: ["reggae", "雷鬼", "レゲエ"],
        ambient: ["ambient", "氛围", "氛圍", "アンビエント"],
        soundtrack: ["soundtrack", "原声", "原聲", "サウンドトラック"],
        anime: ["anime", "动漫", "動漫", "动画", "アニメ"],
        idol: ["idol", "偶像", "アイドル"],
        indie: ["indie", "独立", "獨立", "インディー"],
        alternative: ["alternative", "另类", "另類", "オルタナティブ"],
        progressive: ["progressive", "前卫", "前衛", "プログレッシブ"],
        symphonic: ["symphonic", "交响", "交響", "シンフォニック"],
        hardcore: ["hardcore", "硬核", "ハードコア"],
        techno: ["techno", "テクノ"],
        house: ["house", "ハウス"],
        trance: ["trance", "トランス"]
    },

    expandGenreTokens(rawGenre) {
        const raw = (rawGenre || "").trim();
        if (!raw || raw === "?") return [];
        const parts = raw.split(/[;,\/|]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 2);
        const tokens = [];
        const seen = {};
        const add = (t) => {
            if (!t || t.length < 2 || seen[t]) return;
            seen[t] = true;
            tokens.push(t);
        };
        for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            add(p);
            const words = p.split(/\s+/);
            for (let w = 0; w < words.length; w++) {
                if (words[w].length >= 3) add(words[w]);
            }
            const mapKeys = Object.keys(this._GENRE_MAP);
            for (let k = 0; k < mapKeys.length; k++) {
                const mk = mapKeys[k];
                const mapped = this._GENRE_MAP[mk];
                if (p.indexOf(mk) >= 0 || mapped.some((m) => p.indexOf(m) >= 0)) {
                    for (let m = 0; m < mapped.length; m++) add(mapped[m]);
                }
            }
        }
        return tokens;
    },

    _wikiUrl(lang, title) {
        return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
    },

    _isRejectedTitle(ctx, lang, title) {
        if (!lang || !title) return false;
        return ctx.isRejectedUrl(this._wikiUrl(lang, title));
    },

    _countMusicArtistHits(text, lang) {
        if (!text) return 0;
        const found = new Set();
        const collect = (re) => {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(text)) !== null) {
                found.add(m[0].toLowerCase());
                if (found.size >= 8) break;
            }
        };
        collect(this._MUSIC_ARTIST_EN_RE);
        if (lang === "zh") collect(this._MUSIC_ARTIST_ZH_RE);
        else if (lang === "ja") collect(this._MUSIC_ARTIST_JA_RE);
        else {
            collect(this._MUSIC_ARTIST_ZH_RE);
            collect(this._MUSIC_ARTIST_JA_RE);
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
            if (/^[a-z0-9& -]+$/.test(g)) {
                const escaped = g.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                if (new RegExp(`\\b${escaped}\\b`, "i").test(low)) hits++;
            } else if (low.indexOf(g) >= 0) {
                hits++;
            }
        }
        return Math.min(hits, 4);
    },

    _normForNameMatch(s) {
        return String(s || "")
            .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
            .toLowerCase()
            .replace(/[\s\-_.'’"“”!?！？。、,，()（）・·]+/g, "");
    },

    _matchesArtistName(title, text, artist) {
        if (!artist) return true;
        const al = artist.toLowerCase().trim();
        if (!al) return true;
        const tl = (title || "").toLowerCase();
        if (tl.indexOf(al) >= 0) return true;
        const head = (text || "").slice(0, 450).toLowerCase();
        if (head.indexOf(al) >= 0) return true;
        const normA = this._normForNameMatch(al);
        if (normA.length >= 2) {
            if (this._normForNameMatch(tl).indexOf(normA) >= 0) return true;
            if (this._normForNameMatch(head).indexOf(normA) >= 0) return true;
        }
        return false;
    },

    _scoreCandidate(title, text, lang, genreTokens, artist, inMusicSection = false, allowRedirectMatch = false) {
        if (!title) return 0;
        if (this._NON_ARTIST_TITLE_RE.test(title)) return 0;
        if (artist && !allowRedirectMatch && !this._matchesArtistName(title, text, artist)) return 0;
        const combined = `${title} ${text || ""}`;
        const artistHits = this._countMusicArtistHits(combined, lang);
        const hasTitleHint = this._ARTIST_TITLE_HINT_RE.test(title);
        if (artistHits === 0 && !hasTitleHint) return 0;

        let score = Math.min(artistHits, 2) * 10 + (hasTitleHint ? 10 : 0);
        if (inMusicSection) score += 6;
        const lead = (text || "").slice(0, 260);
        if (this._NON_ARTIST_DESC_RE.test(lead) && !hasTitleHint) {
            if (/\b(is|was)\s+(an?|the)\s+[^.]{0,40}\b(album|ep|single|song|film|movie|video game|novel)\b(?!\s+(?:composer|musician|singer|songwriter|artist|music|soundtrack|score|band|group|producer|theme|director))|\b(album|ep|single|song)\s+by\b/i.test(lead)) {
                return 0;
            }
            if (artistHits < 2) score -= 8;
        }
        score += this._countGenreHits(combined, genreTokens) * 8;

        if (artist) {
            const tl = title.toLowerCase();
            const al = artist.toLowerCase();
            if (tl === al) score += 8;
            else if (/^\((band|musician|singer|rapper|composer|dj|乐队|樂隊|歌手|音乐人|音樂人|バンド|ミュージシャン)\)$/i.test(tl.slice(al.length).trim())) score += 10;
            else if (tl.startsWith(al + " (") || tl.startsWith(al + "（")) score += 6;
            else if (tl.indexOf(al) >= 0) score += 3;
        }
        return score;
    },

    _isMusicArtistPage(title, introText, shortDesc, lang, genreTokens, artist, allowRedirectMatch = false) {
        if (!title || this._NON_ARTIST_TITLE_RE.test(title)) return false;
        const sample = `${shortDesc || ""} ${(introText || "").slice(0, 1000)}`;
        return this._scoreCandidate(title, sample, lang, genreTokens, artist, false, allowRedirectMatch) > 0;
    },

    // Format concise Wikipedia plain-text extract:
    // keeps intro + concise overview/style sections, skips History/Members/Discography/Refs
    _formatExtract(raw) {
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

    async _resolveFromDisambiguation(ctx, dabTitle, lang) {
        if (!dabTitle) return null;
        try {
            const url = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=revisions&rvprop=content&rvslots=main&redirects=1&titles=${encodeURIComponent(dabTitle)}`;
            const r = await ctx.httpRequest(url);
            if (ctx.isStale()) return null;
            const pages = r.ok && r.data && r.data.query && r.data.query.pages;
            if (!pages) return null;

            let wikitext = "";
            const keys = Object.keys(pages);
            for (let i = 0; i < keys.length; i++) {
                const pg = pages[keys[i]];
                if (!pg || ("missing" in pg)) continue;
                const rev = pg.revisions && pg.revisions[0];
                const slot = rev && rev.slots && rev.slots.main;
                wikitext = (slot && (slot["*"] || slot.content)) || (rev && rev["*"]) || "";
                if (wikitext) break;
            }
            if (!wikitext) return null;

            const lines = wikitext.replace(/\r\n/g, "\n").split("\n");
            let inMusicSection = false;
            let skipSection = false;
            let bestTitle = null;
            let bestScore = 0;

            const musicSecRe = /\b(music|bands?|musicians?|artists?|performers?)\b|音乐|音樂|音楽|歌手|乐队|樂隊|バンド/i;
            const nonArtistSecRe = /\b(albums?|songs?|singles?|films?|movies?|television|books?|literature|comics?|games?|video games?|places?|geography|science|biology|medicine|anatomy|mathematics|sports?|other uses|see also)\b|专辑|專輯|歌曲|电影|電影|游戏|遊戲|地点|地點|科学|科學|医学|醫學|アルバム|映画|ゲーム|地名|医学|科学|関連項目/i;

            for (let i = 0; i < lines.length; i++) {
                const ln = lines[i].trim();
                if (!ln) continue;
                const secMatch = ln.match(/^={2,4}\s*(.+?)\s*={2,4}$/);
                if (secMatch) {
                    const secName = secMatch[1].trim();
                    inMusicSection = musicSecRe.test(secName);
                    skipSection = !inMusicSection && nonArtistSecRe.test(secName);
                    continue;
                }
                if (skipSection || !ln.startsWith("*")) continue;

                const linkMatch = ln.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/);
                if (!linkMatch) continue;
                const target = linkMatch[1].trim();
                if (!target || /^(File|Image|Category|Wikipedia|Help|Template|Portal|Special|Wiktionary|ファイル|カテゴリ|分类|文件):/i.test(target)) {
                    continue;
                }
                if (this._isRejectedTitle(ctx, lang, target)) continue;

                const cleanLine = ln
                    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1")
                    .replace(/''+/g, "")
                    .replace(/\{\{[^}]+\}\}/g, " ");

                const score = this._scoreCandidate(target, cleanLine, lang, ctx.genreTokens, ctx.artist, inMusicSection);
                if (score > bestScore) {
                    bestScore = score;
                    bestTitle = target;
                }
            }
            return bestScore > 0 ? bestTitle : null;
        } catch (e) {
            return null;
        }
    },

    async resolveTitle(ctx, lang) {
        const artist = ctx.artist;
        const genreTokens = ctx.genreTokens || [];
        const dabSuffixes = lang === "zh"
            ? [`${artist} (消歧义)`, `${artist} (消歧義)`]
            : (lang === "ja" ? [`${artist} (曖昧さ回避)`] : [`${artist} (disambiguation)`]);

        let dabCandidate = null;
        const dabTitleRe = /\((disambiguation|消歧义|消歧義|曖昧さ回避)\)$|(消歧义|消歧義|曖昧さ回避)$/i;

        // Stage 1: Single batched lookup for exact title (+ Title Case variant) + standard disambiguation page
        try {
            const titleCaseArtist = artist.replace(/\b[a-z]/g, (c) => c.toUpperCase());
            const stage1Titles = [artist];
            if (titleCaseArtist !== artist) stage1Titles.push(titleCaseArtist);
            const batchTitles = stage1Titles.concat(dabSuffixes).join("|");
            const checkUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageprops|links&exintro=1&explaintext=1&exchars=500&exlimit=max&ppprop=disambiguation|wikibase-shortdesc&pllimit=50&redirects=1&titles=${encodeURIComponent(batchTitles)}`;
            const cr = await ctx.httpRequest(checkUrl);
            if (ctx.isStale()) return null;
            const pages = cr.ok && cr.data && cr.data.query && cr.data.query.pages;
            if (pages) {
                const keys = Object.keys(pages);
                const dabSet = new Set(dabSuffixes.map((s) => s.toLowerCase()));
                let exactPage = null;

                for (let i = 0; i < keys.length; i++) {
                    const pg = pages[keys[i]];
                    if (!pg || ("missing" in pg) || !pg.title) continue;
                    const isDab = !!(pg.pageprops && "disambiguation" in pg.pageprops) || dabTitleRe.test(pg.title);
                    if (isDab) {
                        if (!dabCandidate || dabSet.has(pg.title.toLowerCase())) {
                            dabCandidate = pg.title;
                        }
                    } else if (!exactPage) {
                        exactPage = pg;
                    }
                }

                if (exactPage) {
                    const shortDesc = (exactPage.pageprops && exactPage.pageprops["wikibase-shortdesc"]) || "";
                    // Stage 1 is an exact Wikipedia title or official redirect (e.g. Traditional -> Simplified, alias -> main),
                    // so allow redirect title mismatch while still enforcing music-artist verification.
                    if (!this._isRejectedTitle(ctx, lang, exactPage.title) &&
                        this._isMusicArtistPage(exactPage.title, exactPage.extract || "", shortDesc, lang, genreTokens, artist, true)) {
                        return { title: exactPage.title, direct: true };
                    }
                    if (!dabCandidate && exactPage.links && exactPage.links.length) {
                        for (let l = 0; l < exactPage.links.length; l++) {
                            const lt = exactPage.links[l] && exactPage.links[l].title;
                            if (lt && dabTitleRe.test(lt)) {
                                dabCandidate = lt;
                                break;
                            }
                        }
                    }
                }
            }
        } catch (e) {}

        // Stage 2: Follow disambiguation page and match artist entries (verify before returning)
        if (dabCandidate) {
            const resolved = await this._resolveFromDisambiguation(ctx, dabCandidate, lang);
            if (ctx.isStale()) return null;
            if (resolved) {
                try {
                    const vUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageprops&exintro=1&explaintext=1&exchars=500&exlimit=max&ppprop=disambiguation|wikibase-shortdesc&redirects=1&titles=${encodeURIComponent(resolved)}`;
                    const vr = await ctx.httpRequest(vUrl);
                    if (ctx.isStale()) return null;
                    const pages = vr.ok && vr.data && vr.data.query && vr.data.query.pages;
                    if (pages) {
                        const keys = Object.keys(pages);
                        for (let i = 0; i < keys.length; i++) {
                            const pg = pages[keys[i]];
                            if (!pg || ("missing" in pg) || !pg.title) continue;
                            if (pg.pageprops && "disambiguation" in pg.pageprops) continue;
                            if (this._isRejectedTitle(ctx, lang, pg.title)) continue;
                            const shortDesc = (pg.pageprops && pg.pageprops["wikibase-shortdesc"]) || "";
                            if (this._isMusicArtistPage(pg.title, pg.extract || "", shortDesc, lang, genreTokens, artist)) {
                                return pg.title;
                            }
                        }
                    }
                } catch (e) {}
            }
        }

        // Stage 3: Generic search fallback + mandatory music-artist intro verification
        const genericHint = lang === "zh" ? "音乐" : (lang === "ja" ? "音楽" : "music");
        const queries = [
            `${artist} ${genericHint}`,
            artist
        ];
        if (genreTokens.length) queries.push(`${artist} ${genreTokens[0]}`);

        const candidates = [];
        const seenTitles = {};
        const maxCandidates = 6;
        for (let q = 0; q < queries.length && candidates.length < maxCandidates; q++) {
            try {
                const sUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=5&srsearch=${encodeURIComponent(queries[q])}`;
                const sr = await ctx.httpRequest(sUrl);
                if (ctx.isStale()) return null;
                const list = sr.ok && sr.data && sr.data.query && sr.data.query.search;
                if (list && list.length) {
                    for (let i = 0; i < list.length && candidates.length < maxCandidates; i++) {
                        const title = list[i].title || "";
                        if (!title || seenTitles[title] || dabTitleRe.test(title) || this._NON_ARTIST_TITLE_RE.test(title) || this._isRejectedTitle(ctx, lang, title)) {
                            continue;
                        }
                        const snippet = String(list[i].snippet || "").replace(/<[^>]+>/g, "");
                        if (!this._matchesArtistName(title, snippet, artist)) {
                            continue;
                        }
                        seenTitles[title] = true;
                        candidates.push(title);
                    }
                }
            } catch (e) {}
        }

        if (candidates.length > 0) {
            try {
                const vUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageprops&exintro=1&explaintext=1&exchars=500&exlimit=max&ppprop=disambiguation|wikibase-shortdesc&redirects=1&titles=${encodeURIComponent(candidates.join("|"))}`;
                const vr = await ctx.httpRequest(vUrl);
                if (ctx.isStale()) return null;
                const pages = vr.ok && vr.data && vr.data.query && vr.data.query.pages;
                if (pages) {
                    let bestTitle = null;
                    let bestScore = 0;
                    const keys = Object.keys(pages);
                    for (let i = 0; i < keys.length; i++) {
                        const pg = pages[keys[i]];
                        if (!pg || ("missing" in pg) || !pg.title) continue;
                        if (pg.pageprops && "disambiguation" in pg.pageprops) continue;
                        if (this._isRejectedTitle(ctx, lang, pg.title)) continue;
                        const shortDesc = (pg.pageprops && pg.pageprops["wikibase-shortdesc"]) || "";
                        const sample = `${shortDesc} ${(pg.extract || "").slice(0, 600)}`;
                        const score = this._scoreCandidate(pg.title, sample, lang, genreTokens, artist, false);
                        if (score > bestScore) {
                            bestScore = score;
                            bestTitle = pg.title;
                        }
                    }
                    if (bestScore > 0) return bestTitle;
                }
            } catch (e) {}
        }
        return null;
    },

    async fetchLang(ctx, lang) {
        const resolved = await this.resolveTitle(ctx, lang);
        if (!resolved || ctx.isStale()) return null;
        const title = (typeof resolved === "object") ? resolved.title : resolved;
        const isDirect = !!(typeof resolved === "object" && resolved.direct);
        if (!title) return null;

        try {
            const u = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageimages|pageprops&explaintext=1&exsectionformat=wiki&redirects=1&piprop=thumbnail&pithumbsize=800&titles=${encodeURIComponent(title)}`;
            const r = await ctx.httpRequest(u);
            if (ctx.isStale()) return null;
            const pages = r.ok && r.data && r.data.query && r.data.query.pages;
            if (!pages) return null;

            const keys = Object.keys(pages);
            for (let i = 0; i < keys.length; i++) {
                const pg = pages[keys[i]];
                if (pg && !("missing" in pg) && pg.extract && pg.extract.length > 30) {
                    const shortDesc = (pg.pageprops && pg.pageprops["wikibase-shortdesc"]) || "";
                    const pageTitle = pg.title || title;
                    const sourceUrl = this._wikiUrl(lang, pageTitle);
                    if (ctx.isRejectedUrl(sourceUrl)) continue;
                    if (!this._isMusicArtistPage(pageTitle, pg.extract, shortDesc, lang, ctx.genreTokens, ctx.artist, isDirect)) {
                        continue;
                    }
                    let text = this._formatExtract(pg.extract);
                    if (!text || text.length < 30) continue;

                    const qid = (pg.pageprops && pg.pageprops.wikibase_item) || "";
                    const rawImgUrl = (pg.thumbnail && pg.thumbnail.source) || "";
                    const imgUrl = this._isPlaceholderImage(rawImgUrl) ? "" : rawImgUrl;
                    return {
                        text: text,
                        sourceLabel: `Wikipedia (${lang.toUpperCase()})`,
                        sourceUrl: sourceUrl,
                        mbUrl: "",
                        wikidataQid: qid,
                        shortDesc: shortDesc,
                        imgUrl: imgUrl,
                        cacheSubDir: `wikipedia_${lang}`
                    };
                }
            }
        } catch (e) {}
        return null;
    }
};
