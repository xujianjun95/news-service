const fs = require('fs');
const path = require('path');
const { fetchNews } = require('./fetcher');

const CACHE_FILE = process.env.NEWS_CACHE_FILE || path.join(__dirname, '..', '.cache', 'news.json');
const UPDATE_INTERVAL = 2 * 60 * 60 * 1000; // 2 小时

let cachedNews = null;
let lastUpdated = null;

function loadDiskCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
      cachedNews = parsed.items;
      lastUpdated = parsed.updatedAt || null;
      console.log(`[news] 已从磁盘缓存恢复 ${cachedNews.length} 条资讯`);
    }
  } catch (err) {
    console.warn('[news] 读取磁盘缓存失败，忽略:', err.message);
  }
}

function saveDiskCache(items, updatedAt) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    const tmpFile = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify({ updatedAt, items }, null, 2), 'utf8');
    fs.renameSync(tmpFile, CACHE_FILE);
  } catch (err) {
    console.warn('[news] 写入磁盘缓存失败:', err.message);
  }
}

loadDiskCache();

function isQuietHours(now = new Date()) {
  const hour = now.getHours();
  return hour >= 0 && hour < 8;
}

async function refreshNews({ fetcher = fetchNews, now = new Date() } = {}) {
  const hasCache = Array.isArray(cachedNews) && cachedNews.length > 0;
  if (isQuietHours(now) && hasCache) {
    console.log('[news] 静默时段（0:00-8:00），跳过更新');
    return;
  }

  console.log('[news] 开始刷新资讯...');
  try {
    const items = await fetcher();
    if (!Array.isArray(items) || items.length === 0) {
      console.warn('[news] 未获取到有效资讯，保留现有缓存');
      return;
    }

    console.log(`[news] 获取到 ${items.length} 条资讯`);
    cachedNews = items;
    lastUpdated = now.toISOString();
    saveDiskCache(cachedNews, lastUpdated);
    console.log('[news] 资讯刷新完成');
  } catch (err) {
    console.error('[news] 刷新失败，保留现有缓存:', err.message);
  }
}

function getCachedNews() {
  return {
    updatedAt: lastUpdated,
    items: cachedNews || [],
  };
}

function startAutoRefresh() {
  refreshNews();
  setInterval(() => refreshNews(), UPDATE_INTERVAL);
}

module.exports = { getCachedNews, startAutoRefresh, refreshNews };
