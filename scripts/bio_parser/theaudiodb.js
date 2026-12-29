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

        // Collect known languages in preferred order first.
        // Note: TheAudioDB stores the base English biography in `strBiography` (not `strBiographyEN`).
        for (let i = 0; i < this._LANG_ORDER.length; i++) {
            const code = this._LANG_ORDER[i];
            const raw = code === "EN"
                ? (artistObj.strBiographyEN || artistObj.strBiography)
                : artistObj[`strBiography${code}`];
            const val = this._cleanText(raw);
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

    _matchesGenre(artistObj, genreTokens) {
        if (!artistObj || !genreTokens || !genreTokens.length) return false;
        const text = `${artistObj.strGenre || ""} ${artistObj.strStyle || ""}`.toLowerCase();
        if (!text.trim()) return false;
        for (let i = 0; i < genreTokens.length; i++) {
            const g = genreTokens[i];
            if (g && text.indexOf(g) >= 0) return true;
        }
        return false;
    },

    _pickArtist(list, targetName, genreTokens = []) {
        if (!Array.isArray(list) || !list.length) return null;
        const low = (targetName || "").trim().toLowerCase();
        if (!low) return null;

        // 1) Exact primary artist name match (highest confidence)
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            if (a && (a.strArtist || "").trim().toLowerCase() === low) return a;
        }

        // 2) Alternate name match (guarded against short-name collisions like "Ado" -> "Adje")
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            if (!a || !a.strArtistAlternate) continue;
            const alts = String(a.strArtistAlternate).split(/[,;\/]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
            if (alts.indexOf(low) < 0) continue;

            const hasGenreInfo = !!(a.strGenre || a.strStyle);
            const hasTrackGenres = Array.isArray(genreTokens) && genreTokens.length > 0;
            if (hasTrackGenres && hasGenreInfo) {
                if (this._matchesGenre(a, genreTokens)) return a;
                continue;
            }
            if (low.length >= 5) return a;
        }

        return null;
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
                    artistObj = this._pickArtist(r.data.artists, ctx.artist, ctx.genreTokens);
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
