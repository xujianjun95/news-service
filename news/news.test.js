const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { normalizeAIHotItem, buildAIHotUrl } = require('./fetcher');

function loadFreshCache(cacheFile) {
  process.env.NEWS_CACHE_FILE = cacheFile;
  const cachePath = require.resolve('./cache');
  delete require.cache[cachePath];
  return require('./cache');
}

function makeTempCacheFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-cache-test-'));
  return { dir, file: path.join(dir, 'news.json') };
}

test('buildAIHotUrl applies default mode and limit and preserves custom params', () => {
  assert.equal(
    buildAIHotUrl('https://aihot.news/api/v1/items', 10),
    'https://aihot.news/api/v1/items?mode=selected&limit=10'
  );
  assert.equal(
    buildAIHotUrl('https://aihot.news/api/v1/items?mode=all&limit=5&category=ai-models', 20),
    'https://aihot.news/api/v1/items?mode=all&limit=5&category=ai-models'
  );
  assert.equal(
    buildAIHotUrl('https://aihot.news/api/v1/items', 999),
    'https://aihot.news/api/v1/items?mode=selected&limit=100'
  );
});

test('normalizeAIHotItem prefers links.aihot, truncates summary, and falls back source', () => {
  const longSummary = '测'.repeat(100);
  const item = normalizeAIHotItem({
    id: 'abc123',
    title: '  标题   测试  ',
    summary: longSummary,
    source: { name: '  IT之家·人工智能  ' },
    links: {
      aihot: 'https://aihot.news/items/abc123',
      original: 'https://example.com/article',
    },
    publishedAt: '2026-12-28T02:34:46.313Z',
  });

  assert.equal(item.id, 'abc123');
  assert.equal(item.title, '标题 测试');
  assert.equal(item.summary.length, 91);
  assert.ok(item.summary.endsWith('…'));
  assert.equal(item.source, 'IT之家·人工智能');
  assert.equal(item.category, 'AI');
  assert.equal(item.url, 'https://aihot.news/items/abc123');
  assert.equal(item.publishedAt, '2026-12-28T02:34:46.313Z');

  const fallback = normalizeAIHotItem({
    title: '无来源文章',
    summary: '短摘要',
    links: { original: 'https://example.com/orig' },
    discoveredAt: '2026-12-28T03:00:00.000Z',
  });
  assert.equal(fallback.url, 'https://example.com/orig');
  assert.equal(fallback.id, 'https://example.com/orig');
  assert.equal(fallback.source, 'AIHOT');
  assert.equal(fallback.publishedAt, '2026-12-28T03:00:00.000Z');
});

test('cache preserves previous items on empty or failing fetch and reloads from disk', async () => {
  const { dir, file } = makeTempCacheFile();
  try {
    const cache = loadFreshCache(file);
    const t1 = new Date('2026-12-28T10:00:00');
    const sample = [{ id: '1', title: 'News 1', url: 'https://aihot.news/items/1' }];

    await cache.refreshNews({ fetcher: async () => sample, now: t1 });
    assert.deepEqual(cache.getCachedNews(), {
      updatedAt: t1.toISOString(),
      items: sample,
    });

    // Empty array should NOT overwrite existing cache
    await cache.refreshNews({ fetcher: async () => [], now: new Date('2026-12-28T12:00:00') });
    assert.deepEqual(cache.getCachedNews(), {
      updatedAt: t1.toISOString(),
      items: sample,
    });

    // Error should NOT overwrite existing cache
    await cache.refreshNews({
      fetcher: async () => { throw new Error('network error'); },
      now: new Date('2026-12-28T14:00:00'),
    });
    assert.deepEqual(cache.getCachedNews(), {
      updatedAt: t1.toISOString(),
      items: sample,
    });

    // Fresh require should hydrate from disk cache
    const reloaded = loadFreshCache(file);
    assert.deepEqual(reloaded.getCachedNews(), {
      updatedAt: t1.toISOString(),
      items: sample,
    });
  } finally {
    delete process.env.NEWS_CACHE_FILE;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cache fetches on cold start during quiet hours, skips when already populated', async () => {
  const { dir, file } = makeTempCacheFile();
  try {
    const cache = loadFreshCache(file);
    const quietTime = new Date(2026, 11, 28, 3, 0, 0); // local 03:00
    let calls = 0;

    await cache.refreshNews({
      now: quietTime,
      fetcher: async () => {
        calls += 1;
        return [{ id: '1', title: 'Quiet start news', url: 'https://aihot.news/items/1' }];
      },
    });
    assert.equal(calls, 1);
    assert.equal(cache.getCachedNews().items.length, 1);

    await cache.refreshNews({
      now: quietTime,
      fetcher: async () => {
        calls += 1;
        return [{ id: '2', title: 'Should skip', url: 'https://aihot.news/items/2' }];
      },
    });
    assert.equal(calls, 1);
    assert.equal(cache.getCachedNews().items[0].id, '1');
  } finally {
    delete process.env.NEWS_CACHE_FILE;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
