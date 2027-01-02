"use strict";

// ============================================================================
// MonoLite HD (4K x64) - MusicBrainz Biography / Metadata Parser
// Resolves artist directly from embedded MusicBrainz IDs before any search:
//   1. MUSICBRAINZ_ARTISTID
//   2. MUSICBRAINZ_ALBUMID (Release -> artist-credits)
//   3. MUSICBRAINZ_RELEASEGROUPID (Release-Group -> artist-credits)
//   4. Wikidata P434 (when provided by Wikipedia)
//   5. Artist name/alias search (final fallback)
// ============================================================================

BioParsers.musicbrainz = {
    id: "musicbrainz",
    label: "MusicBrainz",

    _UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,

    _isUuid(val) {
        return typeof val === "string" && this._UUID_RE.test(val.trim());
    },

    async _requestWithRetry(ctx, url) {
        let r = await ctx.httpRequest(url);
        if (r.status === 503 && !ctx.isStale()) {
            await ctx.delay(1200);
            if (ctx.isStale()) return { ok: false, status: 0, data: null };
            r = await ctx.httpRequest(url);
        }
        return r;
    },

    _VARIOUS_ARTISTS_MBID: "89ad4ac3-39f7-470e-963a-56509c546377",

    _pickArtistIdFromCredits(credits, artistName) {
        if (!Array.isArray(credits) || !credits.length) return "";
        const low = (artistName || "").trim().toLowerCase();
        if (!low) return "";
        for (let i = 0; i < credits.length; i++) {
            const c = credits[i];
            const a = c && c.artist;
            const id = a && a.id;
            if (!this._isUuid(id)) continue;
            if (id.toLowerCase() === this._VARIOUS_ARTISTS_MBID && low !== "various artists") continue;
            const nm = (a.name || "").trim().toLowerCase();
            const sn = (a["sort-name"] || "").trim().toLowerCase();
            const cn = (c.name || "").trim().toLowerCase();
            if (nm === low || sn === low || cn === low) return id;
        }
        // Never blindly fall back to credits[0] (album artist / Various Artists on compilations)
        return "";
    },

    async _resolveArtistIdFromRelease(ctx, releaseId) {
        if (!this._isUuid(releaseId)) return "";
        const url = `https://musicbrainz.org/ws/2/release/${encodeURIComponent(releaseId)}?inc=artist-credits&fmt=json`;
        const r = await this._requestWithRetry(ctx, url);
        if (ctx.isStale() || !r.ok || !r.data) return "";
        return this._pickArtistIdFromCredits(r.data["artist-credit"], ctx.artist);
    },

    async _resolveArtistIdFromReleaseGroup(ctx, rgId) {
        if (!this._isUuid(rgId)) return "";
        const url = `https://musicbrainz.org/ws/2/release-group/${encodeURIComponent(rgId)}?inc=artist-credits&fmt=json`;
        const r = await this._requestWithRetry(ctx, url);
        if (ctx.isStale() || !r.ok || !r.data) return "";
        return this._pickArtistIdFromCredits(r.data["artist-credit"], ctx.artist);
    },

    async _resolveArtistIdFromWikidata(ctx, qid) {
        if (!qid) return "";
        try {
            const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${encodeURIComponent(qid)}&property=P434&format=json`;
            const r = await ctx.httpRequest(url);
            if (ctx.isStale() || !r.ok || !r.data || !r.data.claims) return "";
            const p434 = r.data.claims.P434 && r.data.claims.P434[0];
            const val = p434 && p434.mainsnak && p434.mainsnak.datavalue && p434.mainsnak.datavalue.value;
            return this._isUuid(val) ? val : "";
        } catch (e) {
            return "";
        }
    },

    _formatArtist(hit) {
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

        // Use official MusicBrainz genres only (ignore noisy community folksonomy tags)
        const genres = [];
        const seen = {};
        if (Array.isArray(hit.genres) && hit.genres.length) {
            for (let i = 0; i < hit.genres.length; i++) {
                const nm = hit.genres[i] && hit.genres[i].name;
                if (!nm) continue;
                const key = nm.toLowerCase();
                if (!seen[key]) {
                    seen[key] = true;
                    genres.push({ name: nm, count: hit.genres[i].count || 0 });
                }
            }
            genres.sort((a, b) => b.count - a.count);
        }

        const lines = [];
        if (parts.length) lines.push(parts.join("  \u00B7  "));
        if (genres.length) {
            const topGenres = genres.slice(0, 6).map((g) => g.name);
            lines.push(`Genres: ${topGenres.join(", ")}`);
        }
        return lines.join("\n");
    },

    // Returns { text, mbUrl }
    async fetchMeta(ctx, wikidataQid = "", shortDesc = "") {
        try {
            const ids = ctx.mbIds || {};
            let mbid = "";
            let didMbCall = false;

            // 1) Direct MUSICBRAINZ_ARTISTID
            if (this._isUuid(ids.artistId)) {
                mbid = ids.artistId.trim();
            }

            // 2) Resolve artist via MUSICBRAINZ_ALBUMID (Release ID)
            if (!mbid && this._isUuid(ids.albumId)) {
                didMbCall = true;
                mbid = await this._resolveArtistIdFromRelease(ctx, ids.albumId.trim());
                if (ctx.isStale()) return { text: "", mbUrl: "" };
            }

            // 3) Resolve artist via MUSICBRAINZ_RELEASEGROUPID
            if (!mbid && this._isUuid(ids.releaseGroupId)) {
                if (didMbCall) {
                    await ctx.delay(1100);
                    if (ctx.isStale()) return { text: "", mbUrl: "" };
                }
                didMbCall = true;
                mbid = await this._resolveArtistIdFromReleaseGroup(ctx, ids.releaseGroupId.trim());
                if (ctx.isStale()) return { text: "", mbUrl: "" };
            }

            // 4) Resolve artist via Wikidata P434 (when provided by Wikipedia)
            if (!mbid && wikidataQid) {
                mbid = await this._resolveArtistIdFromWikidata(ctx, wikidataQid);
                if (ctx.isStale()) return { text: "", mbUrl: "" };
            }

            // Direct artist lookup (no search needed!)
            if (mbid) {
                if (didMbCall) {
                    await ctx.delay(1100);
                    if (ctx.isStale()) return { text: "", mbUrl: "" };
                }
                const lookupUrl = `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(mbid)}?inc=genres&fmt=json`;
                const r = await this._requestWithRetry(ctx, lookupUrl);
                if (!ctx.isStale() && r.ok && r.data && r.data.id) {
                    const formatted = this._formatArtist(r.data);
                    const url = `https://musicbrainz.org/artist/${encodeURIComponent(r.data.id)}`;
                    return { text: formatted, mbUrl: url };
                }
            }

            // 5) Final fallback: MusicBrainz name/alias search (only when no ID resolved)
            const safeArtist = (ctx.artist || "").replace(/"/g, '\\"');
            const q = encodeURIComponent(`artist:"${safeArtist}" OR alias:"${safeArtist}"`);
            const searchUrl = `https://musicbrainz.org/ws/2/artist/?query=${q}&limit=3&fmt=json`;
            const sr = await this._requestWithRetry(ctx, searchUrl);
            if (!ctx.isStale() && sr.ok && sr.data && sr.data.artists && sr.data.artists.length) {
                const low = (ctx.artist || "").toLowerCase();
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
                    // Search results do not include official genres; fetch full artist record with ?inc=genres
                    let artistObj = hit;
                    await ctx.delay(1100);
                    if (ctx.isStale()) return { text: "", mbUrl: "" };
                    const lookupUrl = `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(hit.id)}?inc=genres&fmt=json`;
                    const lr = await this._requestWithRetry(ctx, lookupUrl);
                    if (!ctx.isStale() && lr.ok && lr.data && lr.data.id) {
                        artistObj = lr.data;
                    }
                    const formatted = this._formatArtist(artistObj);
                    const url = `https://musicbrainz.org/artist/${encodeURIComponent(artistObj.id)}`;
                    return { text: formatted, mbUrl: url };
                }
            }
        } catch (e) {}

        return { text: shortDesc ? shortDesc.trim() : "", mbUrl: "" };
    },

    async fetch(ctx) {
        const res = await this.fetchMeta(ctx);
        if (ctx.isStale() || !res || !res.text) return null;
        if (res.mbUrl && ctx.isRejectedUrl(res.mbUrl)) return null;
        return {
            text: res.text,
            sourceLabel: this.label,
            sourceUrl: res.mbUrl || "",
            mbUrl: "",
            imgUrl: "",
            cacheSubDir: ""
        };
    }
};
