'use strict';
// In-memory sliding-window limiter keyed by IP hash. Fine for a single pm2 process.
function limiter({ limit, windowMs }) {
    const hits = new Map();
    return {
        take(key, now = Date.now()) {
            const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
            if (arr.length >= limit) { hits.set(key, arr); return false; }
            arr.push(now);
            hits.set(key, arr);
            if (hits.size > 10000) for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k);
            return true;
        },
    };
}

module.exports = { limiter };
