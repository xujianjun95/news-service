const AIHOT_API_URL = process.env.AIHOT_API_URL || 'https://aihot.news/api/v1/items';
const AIHOT_USER_AGENT = process.env.AIHOT_USER_AGENT || 'aihot-api/2.0.0';

function clampMaxItems(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 10;
  return Math.min(parsed, 100);
}

const MAX_NEWS_ITEMS = clampMaxItems(process.env.MAX_NEWS_ITEMS);

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function toPreviewSummary(value, maxLength = 90) {
  const summary = cleanText(value);
  return summary.length > maxLength ? `${summary.slice(0, maxLength)}…` : summary;
}

function buildAIHotUrl(apiUrl = AIHOT_API_URL, maxItems = MAX_NEWS_ITEMS) {
  const url = new URL(apiUrl);
  if (!url.searchParams.has('mode')) {
    url.searchParams.set('mode', 'selected');
  }
  if (!url.searchParams.has('limit')) {
    url.searchParams.set('limit', String(clampMaxItems(maxItems)));
  }
  return url.toString();
}

function normalizeAIHotItem(item) {
  const title = cleanText(item?.title);
  const summary = toPreviewSummary(item?.summary);
  const url = cleanText(item?.links?.aihot || item?.links?.original);

  return {
    id: cleanText(item?.id) || url || title,
    title,
    summary,
    source: cleanText(item?.source?.name) || 'AIHOT',
    category: 'AI',
    publishedAt: item?.publishedAt || item?.discoveredAt || new Date().toISOString(),
    url,
  };
}

function dedup(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = cleanText(item.url || item.id || item.title);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fetchNews() {
  const res = await fetch(buildAIHotUrl(), {
    headers: {
      'User-Agent': AIHOT_USER_AGENT,
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip, br',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`AIHOT API HTTP ${res.status}`);
  }

  const data = await res.json();
  if (!Array.isArray(data?.items)) {
    throw new Error('AIHOT API 响应格式异常：缺少 items 数组');
  }

  return dedup(data.items.map(normalizeAIHotItem))
    .filter((item) => item.title && item.url)
    .slice(0, MAX_NEWS_ITEMS);
}

module.exports = { fetchNews, normalizeAIHotItem, buildAIHotUrl };
