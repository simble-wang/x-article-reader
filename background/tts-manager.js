/**
 * X Article Reader — TTS 调度管理器
 * 核心中枢：分段调度、预加载、播放控制
 */

import { MSG, PLAY_STATE, DEFAULT_SETTINGS, TTS_ENGINE } from '../constants.js';
import { updatePlayProgress } from './playlist.js';

// ============================================================
// 日志系统
// ============================================================
let logBuffer = [];
const MAX_LOGS = 100;

export function addLog(level, message) {
  const entry = { time: Date.now(), level, message };
  logBuffer.push(entry);
  if (logBuffer.length > MAX_LOGS) logBuffer.shift();
  
  if (level === 'error') console.error(`[XAR-LOG] ${message}`);
  else if (level === 'warn') console.warn(`[XAR-LOG] ${message}`);
  else console.log(`[XAR-LOG] ${message}`);

  chrome.runtime.sendMessage({ action: MSG.NEW_LOG, data: entry }).catch(() => {});
}

export function getLogs() {
  return logBuffer;
}

export function clearLogs() {
  logBuffer = [];
}

// ============================================================
// 状态
// ============================================================
let currentState = {
  state: PLAY_STATE.IDLE,
  articleId: null,
  title: '',
  segments: [],
  currentSegment: 0,
  totalSegments: 0,
  speed: 1.0,
};

let preloadCache = null;
let offscreenCreated = false;
let offscreenTimer = null;

// MV3 Service Worker 唤醒时异步恢复播放状态
chrome.storage.local.get('xar_playback_state').then(async (savedStateRes) => {
  if (savedStateRes.xar_playback_state) {
    Object.assign(currentState, savedStateRes.xar_playback_state);
    
    // 检查 Offscreen Document 是否存活
    const existingContexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (existingContexts.length > 0) {
      offscreenCreated = true;
    } else if (currentState.state !== PLAY_STATE.IDLE) {
      currentState.state = PLAY_STATE.IDLE; // Offscreen 死了，状态重置
    }
  }
}).catch(err => console.error('[TTS Manager] 恢复状态失败:', err));

// ============================================================
// 状态推送与 Offscreen 生命周期管理
// ============================================================
function broadcastStatus() {
  chrome.runtime.sendMessage({ action: MSG.STATUS_UPDATE, data: getStatus() }).catch(() => {});
}

function resetIdleTimer() {
  if (offscreenTimer) clearTimeout(offscreenTimer);
  if (currentState.state === PLAY_STATE.PLAYING || currentState.state === PLAY_STATE.LOADING) {
    return; // 播放中不回收
  }
  offscreenTimer = setTimeout(() => {
    if (offscreenCreated) {
      chrome.offscreen.closeDocument().catch(() => {});
      offscreenCreated = false;
      console.log('[TTS Manager] Offscreen document closed due to inactivity (5m)');
    }
  }, 5 * 60 * 1000);
}

function setState(newStateObj) {
  Object.assign(currentState, newStateObj);
  chrome.storage.local.set({ 'xar_playback_state': currentState }).catch(() => {});
  broadcastStatus();
  resetIdleTimer();
}

// ============================================================
// 设置管理
// ============================================================
const SETTINGS_KEY = 'xar_settings';

async function getSettings() {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(result[SETTINGS_KEY] || {}) };
}

export async function saveSettings(newSettings) {
  const current = await getSettings();
  const merged = { ...current, ...newSettings };
  await chrome.storage.local.set({ [SETTINGS_KEY]: merged });
  return { ok: true, data: merged };
}

export { getSettings };

// ============================================================
// Offscreen Document 管理
// ============================================================
async function ensureOffscreen() {
  if (offscreenCreated) return;

  try {
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
    });
    if (existingContexts.length > 0) {
      offscreenCreated = true;
      return;
    }

    addLog('info', '正在创建 Offscreen Document 以支持音频与 WebSocket...');
    await chrome.offscreen.createDocument({
      url: 'offscreen/offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'TTS 音频播放和 Edge TTS WebSocket 通信',
    });
    offscreenCreated = true;
    addLog('success', 'Offscreen Document 创建成功');
  } catch (err) {
    addLog('error', `创建 Offscreen Document 失败: ${err.message}`);
  }
}

// ============================================================
// TTS 合成调用
// ============================================================
async function synthesize(text, settings) {
  addLog('info', `发起合成请求，引擎: ${settings.engine}，字数: ${text.length}`);
  if (settings.engine === TTS_ENGINE.EDGE_TTS) {
    await ensureOffscreen();
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        chrome.runtime.onMessage.removeListener(listener);
        addLog('error', `Edge TTS 合成超时 [ID: ${requestId}]`);
        reject(new Error('Edge TTS 合成超时'));
      }, 30000);

      const listener = (message) => {
        if (message.data?.requestId !== requestId) return;

        if (message.action === MSG.OFFSCREEN_EDGE_TTS_RESULT) {
          clearTimeout(timeout);
          chrome.runtime.onMessage.removeListener(listener);
          addLog('success', `Edge TTS 合成成功 [ID: ${requestId}]`);
          resolve(message.data.audioBase64);
        } else if (message.action === MSG.OFFSCREEN_EDGE_TTS_ERROR) {
          clearTimeout(timeout);
          chrome.runtime.onMessage.removeListener(listener);
          addLog('error', `Edge TTS 报错: ${message.data.error}`);
          reject(new Error(message.data.error || '合成失败'));
        }
      };
      chrome.runtime.onMessage.addListener(listener);

      chrome.runtime.sendMessage({
        action: MSG.OFFSCREEN_EDGE_TTS_SYNTHESIZE,
        data: { requestId, text, voice: settings.edgeVoice || 'zh-CN-YunxiNeural', speed: settings.speed || 1.0 },
      });
    });
  } else if (settings.engine === TTS_ENGINE.OPENAI_COMPATIBLE) {
    const baseUrl = (settings.openaiBaseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) {
      addLog('warn', 'OpenAI 引擎未配置 API 地址');
      throw new Error('请先配置 TTS API 地址');
    }

    const headers = { 'Content-Type': 'application/json' };
    if (settings.openaiApiKey) headers['Authorization'] = `Bearer ${settings.openaiApiKey}`;

    const response = await fetch(`${baseUrl}/v1/audio/speech`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: settings.openaiModel || 'tts-1',
        input: text,
        voice: settings.openaiVoice || 'alloy',
        speed: settings.speed || 1.0,
        response_format: 'mp3',
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      addLog('error', `OpenAI API 错误 ${response.status}: ${errText}`);
      throw new Error(`TTS API 错误 ${response.status}: ${errText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    addLog('success', 'OpenAI 合成成功');
    return btoa(binary);
  } else if (settings.engine === TTS_ENGINE.ALIYUN_DASHSCOPE) {
    if (!settings.aliyunApiKey) {
      addLog('warn', '阿里云未配置 API Key');
      throw new Error('请先配置阿里云 API Key');
    }

    // 非流式同步调用
    const response = await fetch('https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${settings.aliyunApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: settings.aliyunModel || 'qwen3-tts-flash',
        input: { text: text },
        parameters: { voice: settings.aliyunVoice || 'Cherry', format: 'mp3' }
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      addLog('error', `阿里云 API 错误 ${response.status}: ${errText}`);
      throw new Error(`阿里云 API 错误 ${response.status}: ${errText}`);
    }

    const data = await response.json();
    addLog('info', `阿里云原始响应结构: ${JSON.stringify(Object.keys(data))}，output keys: ${data.output ? JSON.stringify(Object.keys(data.output)) : 'N/A'}`);
    
    let audioUrl = '';
    let audioBase64Direct = '';  // 有些返回格式直接给 base64 而不是 URL
    
    // ========== 路径 A: output.audio.url ==========
    if (data.output && data.output.audio && data.output.audio.url) {
      audioUrl = data.output.audio.url;
      addLog('info', `路径A: output.audio.url = ${audioUrl.substring(0, 80)}...`);
    }
    // ========== 路径 B: output.choices[].message.content[].audio ==========
    else if (data.output && data.output.choices && data.output.choices[0] && data.output.choices[0].message) {
      const content = data.output.choices[0].message.content;
      addLog('info', `路径B: choices 结构, content type=${typeof content}, isArray=${Array.isArray(content)}`);
      if (Array.isArray(content)) {
        for (let item of content) {
          if (item.audio) {
            // audio 可能是 { url: "..." } 或 { data: "base64..." } 或直接是 base64 字符串
            if (typeof item.audio === 'string') {
              // 直接是 base64 字符串
              audioBase64Direct = item.audio;
              addLog('info', `路径B: audio 是字符串, 前40字符=${item.audio.substring(0, 40)}`);
            } else if (item.audio.url) {
              audioUrl = item.audio.url;
              addLog('info', `路径B: audio.url = ${audioUrl.substring(0, 80)}`);
            } else if (item.audio.data) {
              // 嵌套的 { data: "base64..." } 格式（死胡同2的坑）
              audioBase64Direct = typeof item.audio.data === 'string' ? item.audio.data : JSON.stringify(item.audio.data);
              addLog('info', `路径B: audio.data 类型=${typeof item.audio.data}, 前40字符=${audioBase64Direct.substring(0, 40)}`);
            }
            if (audioUrl || audioBase64Direct) break;
          }
        }
      } else if (typeof content === 'string') {
        // content 直接是 base64 字符串的极端情况
        addLog('info', `路径B: content 是字符串, 前40字符=${content.substring(0, 40)}`);
      }
    }
    // ========== 路径 C: output.audio 直接是 base64 字符串 ==========
    else if (data.output && data.output.audio && typeof data.output.audio === 'string') {
      audioBase64Direct = data.output.audio;
      addLog('info', `路径C: output.audio 直接是 base64 字符串`);
    }
    // ========== 路径 D: output.audio.data ==========
    else if (data.output && data.output.audio && data.output.audio.data) {
      audioBase64Direct = typeof data.output.audio.data === 'string' ? data.output.audio.data : '';
      addLog('info', `路径D: output.audio.data, 类型=${typeof data.output.audio.data}`);
    }

    // 如果拿到了直接的 base64 数据，跳过下载步骤
    if (audioBase64Direct) {
      // 清理可能的 data:audio/xxx;base64, 前缀
      let cleanB64 = audioBase64Direct;
      if (cleanB64.startsWith('data:')) {
        const commaIdx = cleanB64.indexOf(',');
        if (commaIdx > 0) cleanB64 = cleanB64.substring(commaIdx + 1);
      }
      addLog('success', `阿里云合成完毕 (直接base64)，数据长度: ${cleanB64.length}`);
      return cleanB64;
    }

    if (!audioUrl) {
      addLog('error', `阿里云未返回音频数据，原始响应: ${JSON.stringify(data).substring(0, 500)}`);
      throw new Error('阿里云 API 未返回音频 URL 或 base64 数据');
    }

    // 阿里云 OSS 经常返回 http:// URL，MV3 Service Worker 会拒绝不安全请求
    // 强制升级为 https://（阿里云 OSS 全线支持 HTTPS）
    if (audioUrl.startsWith('http://')) {
      audioUrl = audioUrl.replace('http://', 'https://');
      addLog('info', '已将音频 URL 从 http 升级为 https');
    }
    addLog('info', `正在下载阿里云合成的 MP3 文件: ${audioUrl.substring(0, 80)}...`);
    let audioRes;
    try {
      audioRes = await fetch(audioUrl);
    } catch (fetchErr) {
      addLog('warn', `HTTPS 下载失败: ${fetchErr.message}，尝试原始 HTTP...`);
      // 回退到原始 HTTP（需要 manifest 里有 http 权限）
      const httpUrl = audioUrl.replace('https://', 'http://');
      audioRes = await fetch(httpUrl);
    }
    if (!audioRes.ok) throw new Error(`下载音频文件失败 (${audioRes.status})`);
    
    const arrayBuffer = await audioRes.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    
    // 验证下载的数据确实是音频
    if (bytes.length < 100) {
      addLog('error', `下载的音频文件太小 (${bytes.length} bytes)，可能不是有效音频`);
      throw new Error(`音频文件太小 (${bytes.length} bytes)`);
    }
    const hexHead = Array.from(bytes.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join(' ');
    addLog('info', `下载完成，大小=${bytes.length} bytes，头4字节=[${hexHead}]`);
    
    let binary = '';
    const chunkSize = 8192;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
    }
    addLog('success', `阿里云 MP3 合成完毕！大小=${bytes.length} bytes`);
    return btoa(binary);

  } else {
    throw new Error(`未知 TTS 引擎: ${settings.engine}`);
  }
}

// ============================================================
// 播放控制
// ============================================================

export async function playArticle(article) {
  addLog('info', `=== 准备播放文章: ${article.title} ===`);
  await stopPlayback();
  setState({
    state: PLAY_STATE.LOADING,
    articleId: article.id || null,
    title: article.title,
    segments: article.segments,
    currentSegment: 0,
    totalSegments: article.segments.length,
    speed: (await getSettings()).speed || 1.0,
  });
  preloadCache = null;
  await playSegment(0);
}

async function playSegment(index) {
  if (index < 0 || index >= currentState.segments.length) {
    addLog('success', '文章所有段落播放完毕');
    setState({ state: PLAY_STATE.IDLE });
    return;
  }
  setState({ currentSegment: index, state: PLAY_STATE.LOADING });
  addLog('info', `开始处理段落 [${index + 1}/${currentState.totalSegments}]`);
  
  const segment = currentState.segments[index];
  const settings = await getSettings();
  try {
    let audioBase64;
    if (preloadCache && preloadCache.segmentIndex === index) {
      addLog('info', `命中预加载缓存 [段落 ${index + 1}]`);
      audioBase64 = preloadCache.audioBase64;
      preloadCache = null;
    } else {
      audioBase64 = await synthesize(segment.text, settings);
    }
    
    await ensureOffscreen();
    chrome.runtime.sendMessage({
      action: MSG.OFFSCREEN_PLAY_AUDIO,
      data: { audioBase64, speed: currentState.speed },
    });
    
    addLog('info', `送入播放器 [段落 ${index + 1}]`);
    setState({ state: PLAY_STATE.PLAYING });
    if (currentState.articleId) {
      updatePlayProgress(currentState.articleId, index).catch(() => {});
    }
    preloadNextSegment(index + 1, settings);
  } catch (err) {
    addLog('error', `段落 ${index + 1} 处理失败: ${err.message}`);
    setTimeout(() => nextSegment(), 1000);
  }
}

async function preloadNextSegment(index, settings) {
  if (index >= currentState.segments.length) return;
  try {
    const segment = currentState.segments[index];
    const audioBase64 = await synthesize(segment.text, settings);
    preloadCache = { segmentIndex: index, audioBase64 };
  } catch (err) {
    console.warn('[TTS Manager] 预加载失败:', err);
  }
}

export async function pausePlayback() {
  if (currentState.state !== PLAY_STATE.PLAYING) return;
  await ensureOffscreen();
  chrome.runtime.sendMessage({ action: MSG.OFFSCREEN_PAUSE });
  setState({ state: PLAY_STATE.PAUSED });
}

export async function resumePlayback() {
  if (currentState.state !== PLAY_STATE.PAUSED) return;
  await ensureOffscreen();
  chrome.runtime.sendMessage({ action: MSG.OFFSCREEN_RESUME });
  setState({ state: PLAY_STATE.PLAYING });
}

export async function stopPlayback() {
  if (currentState.state === PLAY_STATE.IDLE) return;
  try {
    await ensureOffscreen();
    chrome.runtime.sendMessage({ action: MSG.OFFSCREEN_STOP });
  } catch (e) { /* ignore */ }
  setState({ state: PLAY_STATE.IDLE });
  preloadCache = null;
}

export async function nextSegment() {
  if (currentState.state === PLAY_STATE.IDLE) return;
  const next = currentState.currentSegment + 1;
  if (next < currentState.totalSegments) {
    await playSegment(next);
  } else {
    setState({ state: PLAY_STATE.IDLE });
  }
}

export async function prevSegment() {
  if (currentState.state === PLAY_STATE.IDLE) return;
  const prev = currentState.currentSegment - 1;
  if (prev >= 0) {
    await playSegment(prev);
  }
}

export async function setSpeed(speed) {
  setState({ speed });
  const settings = await getSettings();
  await saveSettings({ ...settings, speed });
  if (currentState.state === PLAY_STATE.PLAYING || currentState.state === PLAY_STATE.PAUSED) {
    await ensureOffscreen();
    chrome.runtime.sendMessage({ action: MSG.OFFSCREEN_SET_SPEED, data: { speed } });
  }
}

export function getStatus() {
  return {
    state: currentState.state,
    title: currentState.title,
    currentSegment: currentState.currentSegment,
    totalSegments: currentState.totalSegments,
    speed: currentState.speed,
    currentText: currentState.segments[currentState.currentSegment]?.text?.substring(0, 50) || '',
  };
}

export async function handleAudioEnded() {
  if (currentState.state !== PLAY_STATE.PLAYING) return;
  const next = currentState.currentSegment + 1;
  if (next < currentState.totalSegments) {
    await playSegment(next);
  } else {
    setState({ state: PLAY_STATE.IDLE });
  }
}

export async function testTTS() {
  const settings = await getSettings();
  try {
    await synthesize('测试', settings);
    return { ok: true, message: '连接成功！' };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

export async function previewTTS() {
  const settings = await getSettings();
  const testText = '你好，这是语音测试。Hello, this is a voice test.';
  try {
    const audioBase64 = await synthesize(testText, settings);
    await ensureOffscreen(); // 播放需要 Offscreen
    chrome.runtime.sendMessage({
      action: MSG.OFFSCREEN_PLAY_AUDIO,
      data: { audioBase64, speed: settings.speed },
    });
    return { ok: true };
  } catch (err) {
    console.error('[TTS Manager] 试听失败:', err);
    return { ok: false, message: err.message };
  }
}
