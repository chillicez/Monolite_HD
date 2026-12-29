"use strict";

// ============================================================================
// MonoLite HD (4K x64) - TheAudioDB Biography Parser (Free Public API)
// Uses public test key "123", supports direct MBID lookup and multi-language
// biography extraction (CN / JP / EN / DE / FR / ES / IT / PT / RU / etc.).
// ============================================================================

BioParsers.theaudiodb = {
    id: "theaudiodb",
    label: "TheAudioDB",
    API_KEY: "123",

    _LANG_ORDER: ["CN", "JP", "EN", "DE", "FR", "ES", "IT", "PT", "RU", "NL", "SE", "PL", "NO", "HU", "IL"],

    _cleanText(raw) {
        if (!raw) return "";
        return String(raw)
            .replace(/\r\n/g, "\n")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    },

    _extractBios(artistObj) {
        const bios = {};
        if (!artistObj || typeof artistObj !== "object") return bios;

        // Collect known languages in preferred order first
        for (let i = 0; i < this._LANG_ORDER.length; i++) {
            const code = this._LANG_ORDER[i];
            const val = this._cleanText(artistObj[`strBiography${code}`]);
            if (val && val.length > 20) {
                bios[code] = val;
            }
        }

        // Collect any additional strBiographyXX fields returned by the API
        const keys = Object.keys(artistObj);
        for (let i = 0; i < keys.length; i++) {
            const m = keys[i].match(/^strBiography([A-Z]{2,3})$/);
            if (!m) continue;
            const code = m[1];
            if (bios[code]) continue;
            const val = this._cleanText(artistObj[keys[i]]);
            if (val && val.length > 20) {
                bios[code] = val;
            }
        }
        return bios;
    },

    _pickArtist(list, targetName) {
        if (!Array.isArray(list) || !list.length) return null;
        const low = (targetName || "").trim().toLowerCase();
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            if (!a) continue;
            if ((a.strArtist || "").trim().toLowerCase() === low) return a;
            if ((a.strArtistAlternate || "").trim().toLowerCase() === low) return a;
        }
        return list[0];
    },

    async fetch(ctx) {
        const base = `https://www.theaudiodb.com/api/v1/json/${this.API_KEY}`;
        let artistObj = null;

        // 1) Direct lookup via MUSICBRAINZ_ARTISTID when available
        const mbid = ctx.mbIds && ctx.mbIds.artistId;
        if (mbid) {
            try {
                const r = await ctx.httpRequest(`${base}/artist-mb.php?i=${encodeURIComponent(mbid)}`);
                if (ctx.isStale()) return null;
                if (r.ok && r.data && Array.isArray(r.data.artists) && r.data.artists.length) {
                    artistObj = r.data.artists[0];
                }
            } catch (e) {}
        }

        // 2) Fallback: search by artist name
        if (!artistObj) {
            try {
                const r = await ctx.httpRequest(`${base}/search.php?s=${encodeURIComponent(ctx.artist)}`);
                if (ctx.isStale()) return null;
                if (r.ok && r.data && Array.isArray(r.data.artists) && r.data.artists.length) {
                    artistObj = this._pickArtist(r.data.artists, ctx.artist);
                }
            } catch (e) {}
        }

        if (!artistObj || ctx.isStale()) return null;

        const sourceUrl = artistObj.idArtist
            ? `https://www.theaudiodb.com/artist/${encodeURIComponent(artistObj.idArtist)}`
            : "";
        if (sourceUrl && ctx.isRejectedUrl(sourceUrl)) return null;

        const bios = this._extractBios(artistObj);
        const langCodes = Object.keys(bios);
        if (!langCodes.length) return null;

        const defaultLang = langCodes[0];
        const imgUrl = (artistObj.strArtistThumb && ctx.isSafeHttpUrl(artistObj.strArtistThumb))
            ? artistObj.strArtistThumb
            : ((artistObj.strArtistFanart && ctx.isSafeHttpUrl(artistObj.strArtistFanart)) ? artistObj.strArtistFanart : "");

        return {
            text: bios[defaultLang],
            bios: bios,
            defaultLang: defaultLang,
            sourceLabel: this.label,
            sourceUrl: sourceUrl,
            mbUrl: "",
            mbArtistId: (artistObj.strMusicBrainzID || "").trim(),
            imgUrl: imgUrl,
            cacheSubDir: "theaudiodb"
        };
    }
};
