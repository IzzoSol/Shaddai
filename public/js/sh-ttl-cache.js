'use strict';
/* Shaddai TTL cache with stale-while-revalidate — harvest slice 1 (2026-12-07).
 *
 * Source: IzzoSol/shaddai-mcp, lib/ttl-cache.js (uncommitted local work in
 * that checkout; source checkout HEAD 3bd027a, 2026-12-02). The source file
 * is original Shaddai code under that repo's MIT licence for software code
 * (Copyright (c) 2026 SHADDAI Empire) — copied with the notice preserved
 * below, per the MIT terms. Only the export footer is adapted to the
 * Shaddai dashboard dual-export pattern (CommonJS + window global);
 * the cache logic is verbatim from the source.
 *
 * MIT License (for the software code):
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * For tool code that reads slow or rate-limited upstreams: a fresh hit
 * returns immediately; a stale hit returns the last good value at once
 * and refreshes in the background; a miss waits for the loader. Loads
 * for the same key are deduplicated while in flight, and a failed
 * refresh never evicts the last good value. The clock is injectable so
 * behaviour is testable without real waiting.
 *
 * Status: LIVE code (real module + tests). Not yet wired into a live fetch
 * path — wiring into the workflow-engine skill runner / market fetch
 * paths is the follow-on slice, not claimed here.
 */

function createTtlCache(options) {
  const opts = options || {};
  const ttlMs = Number.isFinite(opts.ttlMs) && opts.ttlMs > 0 ? opts.ttlMs : 60000;
  const maxEntries = Number.isFinite(opts.maxEntries) && opts.maxEntries > 0 ? Math.floor(opts.maxEntries) : 500;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const entries = new Map(); // key -> { value, storedAt }
  const inflight = new Map(); // key -> Promise
  const stats = { hits: 0, staleHits: 0, misses: 0, loads: 0, loadFailures: 0 };

  function evictOverflow() {
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      entries.delete(oldest);
    }
  }

  function load(key, loader) {
    if (inflight.has(key)) return inflight.get(key);
    stats.loads++;
    const promise = Promise.resolve()
      .then(loader)
      .then((value) => {
        entries.delete(key);
        entries.set(key, { value, storedAt: now() });
        evictOverflow();
        return value;
      })
      .catch((error) => {
        stats.loadFailures++;
        throw error;
      })
      .finally(() => {
        inflight.delete(key);
      });
    inflight.set(key, promise);
    return promise;
  }

  async function get(key, loader) {
    const entry = entries.get(key);
    if (entry) {
      const age = now() - entry.storedAt;
      if (age < ttlMs) {
        stats.hits++;
        return entry.value;
      }
      stats.staleHits++;
      load(key, loader).catch(() => {}); // background refresh; stale value stands
      return entry.value;
    }
    stats.misses++;
    return load(key, loader);
  }

  function peek(key) {
    const entry = entries.get(key);
    if (!entry) return { present: false };
    return { present: true, value: entry.value, ageMs: now() - entry.storedAt, fresh: now() - entry.storedAt < ttlMs };
  }

  function set(key, value) {
    entries.delete(key);
    entries.set(key, { value, storedAt: now() });
    evictOverflow();
  }

  function invalidate(key) {
    return entries.delete(key);
  }

  function clear() {
    entries.clear();
  }

  return { get, peek, set, invalidate, clear, stats: () => ({ ...stats, size: entries.size }) };
}

const api = { createTtlCache };

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.ShadadaiTtlCache = api;
