"use strict";

// ============================================================================
// MonoLite HD (4K x64) - Last.fm Biography Parser
// Fetches artist bio, listener/scrobble stats, top tags & similar artists.
// ============================================================================

BioParsers.lastfm = {
    id: "lastfm",
    label: "Last.fm",

    _cleanHtml(raw) {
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

    async fetch(ctx) {
        const artist = ctx.artist;
        const key = (ctx.apiKey || "").trim();
        if (!key) {
            ctx.hadTransientError = true;
            return {
                error: true,
                sourceLabel: this.label,
                message: `No Last.fm API Key configured.\n\nSuggestions:\n\u2022 Right-click -> "Set Last.fm API Key..." to enter your own key (https://www.last.fm/api/account/create)\n\u2022 Or right-click -> "Biography Source" to switch to Wikipedia (ZH/JA/EN).`
            };
        }

        const url = `https://ws.audioscrobbler.com/2.0/?method=artist.getInfo&artist=${encodeURIComponent(artist)}&api_key=${encodeURIComponent(key)}&format=json&autocorrect=1`;
        let r = null;
        try {
            r = await ctx.httpRequest(url);
        } catch (e) {}
        if (ctx.isStale()) return null;

        if (r && r.ok && r.data && r.data.artist) {
            const a = r.data.artist;
            const bio = a.bio || {};
            const body = this._cleanHtml(bio.content || bio.summary || "");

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
                const sourceUrl = ctx.isSafeHttpUrl(a.url)
                    ? a.url
                    : `https://www.last.fm/music/${encodeURIComponent(artist)}`;
                if (ctx.isRejectedUrl(sourceUrl)) {
                    return {
                        error: true,
                        sourceLabel: this.label,
                        message: `The Last.fm biography page for "${artist}" was previously marked as incorrect and skipped.\n\nRight-click -> "Reset Incorrect Marks" to allow fetching it again, or switch Biography Source.`
                    };
                }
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
                return {
                    text: text,
                    sourceLabel: this.label,
                    sourceUrl: sourceUrl,
                    mbUrl: mbUrl,
                    imgUrl: imgUrl,
                    cacheSubDir: "lastfm"
                };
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

        let msg = `Failed to fetch biography from Last.fm for "${artist}": ${reason}.`;
        if (proRequired) {
            msg += "\n\nLast.fm currently requires a Pro subscription on the API key owner's account for this endpoint.";
        }
        msg += "\n\nSuggestions:\n\u2022 Right-click -> \"Set Last.fm API Key...\" to enter your own key (https://www.last.fm/api/account/create)\n\u2022 Or right-click -> \"Biography Source\" to switch to Wikipedia (ZH/JA/EN).";

        return {
            error: true,
            sourceLabel: this.label,
            message: msg
        };
    }
};
