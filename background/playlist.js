/**
 * X Article Reader — 播放列表管理
 * 使用 chrome.storage.local 持久化存储
 */

import { MSG } from '../constants.js';

// ============================================================
// 数据结构
// ============================================================
// PlaylistItem: {
//   id: string,           // 唯一ID
//   title: string,        // 文章标题
//   url: string,          // 文章链接
//   segments: Array,      // 分段内容 [{ type, text }]
//   addedAt: number,      // 添加时间戳
//   playedSegmentIndex: number, // 播放进度（已播放到第几段）
// }

const STORAGE_KEY = 'xar_playlist';

/**
 * 获取播放列表
 * @returns {Promise<Array>}
 */
export async function getPlaylist() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] || [];
}

/**
 * 保存播放列表
 */
async function savePlaylist(list) {
  await chrome.storage.local.set({ [STORAGE_KEY]: list });
}

/**
 * 添加文章到播放列表
 * @param {Object} article - { title, url, segments, extractedAt }
 * @returns {Promise<Object>} 添加的 item
 */
export async function addToPlaylist(article) {
  const list = await getPlaylist();

  // 去重：同 URL 不重复添加
  const existing = list.find(item => item.url === article.url);
  if (existing) {
    // 更新内容
    existing.segments = article.segments;
    existing.addedAt = Date.now();
    await savePlaylist(list);
    return existing;
  }

  const item = {
    id: `art_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: article.title,
    url: article.url,
    segments: article.segments,
    addedAt: Date.now(),
    playedSegmentIndex: 0,
  };

  list.unshift(item); // 最新的在前面
  await savePlaylist(list);
  return item;
}

/**
 * 从播放列表移除
 */
export async function removeFromPlaylist(id) {
  const list = await getPlaylist();
  const filtered = list.filter(item => item.id !== id);
  await savePlaylist(filtered);
}

/**
 * 更新播放进度
 */
export async function updatePlayProgress(id, segmentIndex) {
  const list = await getPlaylist();
  const item = list.find(i => i.id === id);
  if (item) {
    item.playedSegmentIndex = segmentIndex;
    await savePlaylist(list);
  }
}

/**
 * 根据 ID 获取文章
 */
export async function getArticleById(id) {
  const list = await getPlaylist();
  return list.find(item => item.id === id) || null;
}

/**
 * 获取播放列表摘要（不含 segments，用于 popup 展示）
 */
export async function getPlaylistSummary() {
  const list = await getPlaylist();
  return list.map(item => ({
    id: item.id,
    title: item.title,
    url: item.url,
    addedAt: item.addedAt,
    segmentCount: item.segments.length,
    playedSegmentIndex: item.playedSegmentIndex,
  }));
}
