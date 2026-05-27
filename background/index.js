/**
 * X Article Reader — Background Service Worker 入口
 * 消息路由中心：接收来自 Content Script、Popup、Offscreen 的消息
 */

import { MSG, EDGE_VOICES } from '../constants.js';
import {
  playArticle,
  pausePlayback,
  resumePlayback,
  stopPlayback,
  nextSegment,
  prevSegment,
  setSpeed,
  getStatus,
  handleAudioEnded,
  testTTS,
  previewTTS,
  getSettings,
  saveSettings,
  addLog,
  getLogs,
  clearLogs,
} from './tts-manager.js';
import {
  addToPlaylist,
  removeFromPlaylist,
  getPlaylistSummary,
  getArticleById,
} from './playlist.js';

// ============================================================
// 消息路由
// ============================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action, data } = message;

  // Offscreen 回调消息（不需要 response）
  if (action === MSG.OFFSCREEN_AUDIO_ENDED) {
    addLog('info', 'Offscreen: 当前音频播放结束');
    handleAudioEnded();
    return false;
  }
  if (action === MSG.OFFSCREEN_AUDIO_ERROR) {
    addLog('error', `Offscreen 播放错误: ${data?.error}`);
    return false;
  }
  // Edge TTS 结果回调由 tts-manager 的临时监听器处理
  if (action === MSG.OFFSCREEN_EDGE_TTS_RESULT || action === MSG.OFFSCREEN_EDGE_TTS_ERROR) {
    return false; // 让其他监听器处理
  }

  // 忽略发往 Offscreen 的指令及心跳包
  if (action === 'OFFSCREEN_KEEPALIVE_PING' || (action && action.startsWith('OFFSCREEN_') && 
      action !== MSG.OFFSCREEN_AUDIO_ENDED && 
      action !== MSG.OFFSCREEN_AUDIO_ERROR &&
      action !== MSG.OFFSCREEN_EDGE_TTS_RESULT &&
      action !== MSG.OFFSCREEN_EDGE_TTS_ERROR)) {
    return false;
  }

  // 异步处理需要 sendResponse 的消息
  (async () => {
    try {
      let result;

      switch (action) {
        // ---- 日志系统 ----
        case MSG.GET_LOGS: {
          result = getLogs();
          break;
        }
        case MSG.CLEAR_LOGS: {
          clearLogs();
          result = { ok: true };
          break;
        }
        // ---- Content Script → Background ----
        case MSG.PLAY_ARTICLE: {
          const item = await addToPlaylist(data);
          await playArticle({ ...data, id: item.id });
          result = { ok: true };
          break;
        }
        case MSG.ADD_TO_PLAYLIST: {
          await addToPlaylist(data);
          result = { ok: true };
          break;
        }

        // ---- Popup → Background: 播放控制 ----
        case MSG.PLAY:
        case MSG.RESUME: {
          await resumePlayback();
          result = { ok: true };
          break;
        }
        case MSG.PAUSE: {
          await pausePlayback();
          result = { ok: true };
          break;
        }
        case MSG.STOP: {
          await stopPlayback();
          result = { ok: true };
          break;
        }
        case MSG.NEXT_SEGMENT: {
          await nextSegment();
          result = { ok: true };
          break;
        }
        case MSG.PREV_SEGMENT: {
          await prevSegment();
          result = { ok: true };
          break;
        }
        case MSG.SET_SPEED: {
          await setSpeed(data.speed);
          result = { ok: true };
          break;
        }

        // ---- Popup → Background: 状态查询 ----
        case MSG.GET_STATUS: {
          result = getStatus();
          break;
        }
        case MSG.GET_PLAYLIST: {
          result = await getPlaylistSummary();
          break;
        }

        // ---- Popup → Background: 播放列表操作 ----
        case MSG.PLAY_FROM_PLAYLIST: {
          const article = await getArticleById(data.id);
          if (article) {
            await playArticle(article);
            result = { ok: true };
          } else {
            result = { ok: false, message: '文章不存在' };
          }
          break;
        }
        case MSG.REMOVE_FROM_PLAYLIST: {
          await removeFromPlaylist(data.id);
          result = { ok: true };
          break;
        }

        // ---- Popup → Background: 设置管理 ----
        case MSG.GET_SETTINGS: {
          result = await getSettings();
          break;
        }
        case MSG.SAVE_SETTINGS: {
          result = await saveSettings(data);
          break;
        }
        case MSG.TEST_TTS: {
          result = await testTTS();
          break;
        }
        case MSG.PREVIEW_TTS: {
          await previewTTS();
          result = { ok: true };
          break;
        }
        case MSG.GET_VOICES: {
          const settings = await getSettings();
          if (settings.engine === 'edge-tts') {
            result = EDGE_VOICES;
          } else {
            // OpenAI 兼容 API 的 voices 由用户自行填写
            result = [{ id: settings.openaiVoice || 'alloy', name: settings.openaiVoice || 'alloy' }];
          }
          break;
        }

        default:
          result = { error: `未知消息类型: ${action}` };
      }

      sendResponse(result);
    } catch (err) {
      console.error(`[Background] Error handling ${action}:`, err);
      sendResponse({ error: err.message });
    }
  })();

  return true; // 保持消息通道开放（async 处理）
});

// ============================================================
// Service Worker 安装事件
// ============================================================
chrome.runtime.onInstalled.addListener(() => {
  console.log('[X Article Reader] Extension installed');
});

console.log('[X Article Reader] Background service worker loaded');
