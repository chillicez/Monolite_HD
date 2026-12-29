"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Discogs Metadata Aggregator Parser
// Aggregates structured artist metadata (Real Name, Active Members, Aliases)
// and provides a clickable Discogs artist page link.
// Requires a Personal Access Token (Discogs API returns 401 for anonymous
// requests); skips cleanly when no token is configured.
// ============================================================================

BioParsers.discogs = {
    id: "discogs",
    label: "Discogs",

    _stripDisambigNum(name) {
        return String(name || "").replace(/\s*\(\d+\)\s*$/, "").trim().toLowerCase();
    },

    _pickSearchResult(results, artistName) {
        if (!Array.isArray(results) || !results.length) return null;
        const low = (artistName || "").trim().toLowerCase();
        // 1) Exact title match without Discogs "(N)" suffix
        for (let i = 0; i < results.length; i++) {
            const r = results[i];
            if (r && r.id && (r.title || "").trim().toLowerCase() === low) return r;
        }
        // 2) Exact match ignoring Discogs "(N)" disambiguation number
        for (let i = 0; i < results.length; i++) {
            const r = results[i];
            if (r && r.id && this._stripDisambigNum(r.title) === low) return r;
        }
        return null;
    },

    _formatArtist(a) {
        if (!a) return "";
        const lines = [];
        const nameLow = this._stripDisambigNum(a.name);
        const real = (a.realname || "").trim();
        if (real && real.toLowerCase() !== nameLow) {
            lines.push(`Real Name: ${real}`);
        }
        if (Array.isArray(a.members) && a.members.length) {
            const active = a.members.filter((m) => m && m.name && m.active !== false).map((m) => m.name.replace(/\s*\(\d+\)\s*$/, ""));
            const list = active.length ? active : a.members.filter((m) => m && m.name).map((m) => m.name.replace(/\s*\(\d+\)\s*$/, ""));
            if (list.length) {
                const shown = list.slice(0, 5).join(", ") + (list.length > 5 ? ` (+${list.length - 5})` : "");
                lines.push(`Members: ${shown}`);
            }
        }
        if (Array.isArray(a.aliases) && a.aliases.length) {
            const aliases = [];
            const seen = {};
            for (let i = 0; i < a.aliases.length && aliases.length < 4; i++) {
                const nm = a.aliases[i] && a.aliases[i].name ? a.aliases[i].name.replace(/\s*\(\d+\)\s*$/, "").trim() : "";
                if (!nm || nm.toLowerCase() === nameLow || seen[nm.toLowerCase()]) continue;
                seen[nm.toLowerCase()] = true;
                aliases.push(nm);
            }
            if (aliases.length) {
                lines.push(`Aliases: ${aliases.join(", ")}`);
            }
        }
        return lines.join("\n");
    },

    _isNumericId(val) {
        return typeof val === "string" && /^\d+$/.test(val.trim());
    },

    _pickArtistIdFromList(artists, artistName) {
        if (!Array.isArray(artists) || !artists.length) return "";
        const low = (artistName || "").trim().toLowerCase();
        if (!low) return "";
        for (let i = 0; i < artists.length; i++) {
            const a = artists[i];
            const id = a && a.id !== undefined ? String(a.id).trim() : "";
            if (!this._isNumericId(id)) continue;
            if (this._stripDisambigNum(a.name) === low) return id;
            if (a.anv && this._stripDisambigNum(a.anv) === low) return id;
        }
        return "";
    },

    _pickArtistIdFromRelease(releaseData, artistName) {
        if (!releaseData || typeof releaseData !== "object") return "";
        // 1) Match release-level artists strictly by name (never blindly return album artist on compilations)
        const direct = this._pickArtistIdFromList(releaseData.artists, artistName);
        if (direct) return direct;

        // 2) For compilations / DJ mixes (e.g. Album Artist != Track Artist), match track-level artists
        if (Array.isArray(releaseData.tracklist)) {
            for (let i = 0; i < releaseData.tracklist.length; i++) {
                const tr = releaseData.tracklist[i];
                if (!tr) continue;
                const hit = this._pickArtistIdFromList(tr.artists, artistName)
                    || this._pickArtistIdFromList(tr.extraartists, artistName);
                if (hit) return hit;
            }
        }

        // 3) Check release-level extraartists as last resort before falling back to search
        return this._pickArtistIdFromList(releaseData.extraartists, artistName);
    },

    async _resolveArtistIdFromRelease(ctx, releaseId, headers) {
        if (!this._isNumericId(releaseId)) return "";
        const url = `https://api.discogs.com/releases/${encodeURIComponent(releaseId)}`;
        const r = await ctx.httpRequest(url, headers);
        if (ctx.isStale() || !r.ok || !r.data) return "";
        return this._pickArtistIdFromRelease(r.data, ctx.artist);
    },

    _cleanProfile(raw, maxChars = 1000) {
        if (!raw) return "";
        let s = String(raw)
            .replace(/\r\n/g, "\n")
            .replace(/\[url=[^\]]+\]([^\[]*)\[\/url\]/gi, "$1")
            .replace(/\[(?:a|l|r|m)=([^\]]+)\]/gi, "$1")
            .replace(/\[(?:a|l|r|m)\d+\]/gi, "")
            .replace(/\[\/?(?:b|i|u|url|quote|code|list|\*)\]/gi, "")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        if (!s) return "";
        // Keep concise paragraphs within maxChars
        const paras = s.split(/\n{2,}/);
        const out = [];
        let len = 0;
        for (let i = 0; i < paras.length; i++) {
            const p = paras[i].trim();
            if (!p) continue;
            if (len + p.length > maxChars) {
                if (out.length > 0) break;
                out.push(p.slice(0, maxChars).trim() + "\u2026");
                break;
            }
            out.push(p);
            len += p.length + 2;
        }
        return out.join("\n\n").trim();
    },

    // Returns { text, discogsUrl, profile }
    async fetchMeta(ctx) {
        try {
            const token = (ctx.discogsToken || "").trim();
            if (!token) {
                return { text: "", discogsUrl: "", profile: "" };
            }
            const headers = { "Authorization": `Discogs token=${token}` };
            const ids = ctx.discogsIds || {};
            let artistId = "";

            // 1) Direct DISCOGS_ARTIST_ID (no search)
            if (this._isNumericId(ids.artistId)) {
                artistId = ids.artistId.trim();
            }

            // 2) Resolve artist via DISCOGS_RELEASE_ID (no search)
            if (!artistId && this._isNumericId(ids.releaseId)) {
                artistId = await this._resolveArtistIdFromRelease(ctx, ids.releaseId.trim(), headers);
                if (ctx.isStale()) return { text: "", discogsUrl: "", profile: "" };
            }

            // 3) Final fallback: search by artist name (only when no ID resolved)
            if (!artistId) {
                const searchUrl = `https://api.discogs.com/database/search?q=${encodeURIComponent(ctx.artist)}&type=artist&per_page=5`;
                const sr = await ctx.httpRequest(searchUrl, headers);
                if (ctx.isStale() || !sr.ok || !sr.data || !Array.isArray(sr.data.results)) {
                    return { text: "", discogsUrl: "", profile: "" };
                }
                const hit = this._pickSearchResult(sr.data.results, ctx.artist);
                if (!hit || !hit.id) {
                    return { text: "", discogsUrl: "", profile: "" };
                }
                artistId = String(hit.id).trim();
            }

            const detailUrl = `https://api.discogs.com/artists/${encodeURIComponent(artistId)}`;
            const dr = await ctx.httpRequest(detailUrl, headers);
            if (ctx.isStale() || !dr.ok || !dr.data) {
                return { text: "", discogsUrl: "", profile: "" };
            }

            const a = dr.data;
            const discogsUrl = (a.uri && ctx.isSafeHttpUrl(a.uri))
                ? a.uri
                : `https://www.discogs.com/artist/${encodeURIComponent(artistId)}`;
            if (ctx.isRejectedUrl(discogsUrl)) {
                return { text: "", discogsUrl: "", profile: "" };
            }

            return {
                text: this._formatArtist(a),
                discogsUrl: discogsUrl,
                profile: this._cleanProfile(a.profile)
            };
        } catch (e) {
            return { text: "", discogsUrl: "", profile: "" };
        }
    }
};
