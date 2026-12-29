"use strict";

// ============================================================================
// MonoLite HD (4K x64) - bgm.tv (Bangumi) Biography Parser
// Uses official public REST API v0 (no API key required).
// Filters by music-related career ("artist" / "producer") to avoid mismatches.
// ============================================================================

BioParsers.bgmtv = {
    id: "bgmtv",
    label: "bgm.tv",
    MAX_BIO_CHARS: 5000,

    _normalizeName(s) {
        return String(s || "").toLowerCase().replace(/[\s\-_.'’"“”!?()（）・·]+/g, "");
    },

    _extractAliases(personObj) {
        const out = [];
        const box = personObj && personObj.infobox;
        if (!Array.isArray(box)) return out;
        for (let i = 0; i < box.length; i++) {
            const item = box[i];
            if (!item || !item.key) continue;
            if (item.key === "简体中文名" || item.key === "别名") {
                if (typeof item.value === "string") {
                    out.push(item.value.trim());
                } else if (Array.isArray(item.value)) {
                    for (let j = 0; j < item.value.length; j++) {
                        const v = item.value[j] && item.value[j].v;
                        if (typeof v === "string" && v.trim()) out.push(v.trim());
                    }
                }
            }
        }
        return out;
    },

    _pickCandidate(list, artistName, ctx) {
        if (!Array.isArray(list) || !list.length) return null;
        const low = (artistName || "").trim().toLowerCase();
        const norm = this._normalizeName(artistName);

        let fallback = null;
        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            if (!p || !p.id) continue;
            const url = `https://bgm.tv/person/${encodeURIComponent(p.id)}`;
            if (ctx.isRejectedUrl(url)) continue;

            const nameLow = (p.name || "").trim().toLowerCase();
            if (nameLow === low || this._normalizeName(p.name) === norm) {
                return p;
            }
            const aliases = this._extractAliases(p);
            for (let a = 0; a < aliases.length; a++) {
                if (aliases[a].toLowerCase() === low || this._normalizeName(aliases[a]) === norm) {
                    return p;
                }
            }
            if (!fallback && nameLow && low.length >= 2) {
                const lenRatio = Math.min(nameLow.length, low.length) / Math.max(nameLow.length, low.length);
                if (lenRatio >= 0.5 && (nameLow.indexOf(low) >= 0 || low.indexOf(nameLow) >= 0)) {
                    fallback = p;
                }
            }
        }
        return fallback;
    },

    _cleanSummary(raw) {
        if (!raw) return "";
        let s = String(raw)
            .replace(/\r\n/g, "\n")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        if (s.length > this.MAX_BIO_CHARS) {
            s = s.slice(0, this.MAX_BIO_CHARS).trim() + "\u2026";
        }
        return s;
    },

    _formatInfoboxHeader(personObj) {
        const box = personObj && personObj.infobox;
        if (!Array.isArray(box)) return "";
        const want = ["简体中文名", "生日", "出生地", "出身地"];
        const parts = [];
        for (let w = 0; w < want.length; w++) {
            for (let i = 0; i < box.length; i++) {
                const it = box[i];
                if (it && it.key === want[w] && typeof it.value === "string" && it.value.trim()) {
                    parts.push(`${it.key}: ${it.value.trim()}`);
                    break;
                }
            }
        }
        return parts.join("  \u00B7  ");
    },

    async fetch(ctx) {
        const careers = [["artist"], ["producer"]];
        let matched = null;

        for (let c = 0; c < careers.length && !matched; c++) {
            try {
                const body = JSON.stringify({
                    keyword: ctx.artist,
                    filter: { career: careers[c] }
                });
                const r = await ctx.httpRequest(
                    "https://api.bgm.tv/v0/search/persons?limit=5",
                    { "Content-Type": "application/json; charset=utf-8" },
                    "POST",
                    body
                );
                if (ctx.isStale()) return null;
                if (r.ok && r.data && Array.isArray(r.data.data) && r.data.data.length) {
                    matched = this._pickCandidate(r.data.data, ctx.artist, ctx);
                }
            } catch (e) {}
        }

        if (!matched || !matched.id || ctx.isStale()) return null;

        const sourceUrl = `https://bgm.tv/person/${encodeURIComponent(matched.id)}`;
        if (ctx.isRejectedUrl(sourceUrl)) return null;

        let detail = matched;
        try {
            const dr = await ctx.httpRequest(`https://api.bgm.tv/v0/persons/${encodeURIComponent(matched.id)}`);
            if (ctx.isStale()) return null;
            if (dr.ok && dr.data && dr.data.id) {
                detail = dr.data;
            }
        } catch (e) {}

        const summary = this._cleanSummary(detail.summary || detail.short_summary || "");
        const infoLine = this._formatInfoboxHeader(detail);
        const sections = [];
        if (infoLine) sections.push(infoLine);
        if (summary) sections.push(summary);
        const text = sections.join("\n\n").trim();
        if (!text || text.length < 10) return null;

        const imgs = detail.images || {};
        const rawImg = imgs.large || imgs.medium || imgs.common || "";
        const imgUrl = (rawImg && ctx.isSafeHttpUrl(rawImg)) ? rawImg : "";

        return {
            text: text,
            sourceLabel: this.label,
            sourceUrl: sourceUrl,
            mbUrl: "",
            imgUrl: imgUrl,
            cacheSubDir: "bgmtv"
        };
    }
};
