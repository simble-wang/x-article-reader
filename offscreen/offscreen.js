/**
 * Offscreen Document — 终极协议适配版
 */
import { MSG } from '../constants.js';

// ============================================================
// 音频播放引擎
// ============================================================
let currentAudio = null;
let currentBlobUrl = null;

// 定义事件处理函数引用，以便能够移除它们
let onEndedHandler = null;
let onErrorHandler = null;

function playAudio(base64Data) {
  stopAudio();
  try {
    // 1. 如果是 data:audio/xxx;base64,... 格式，先剥掉前缀
    let cleanBase64 = base64Data;
    if (typeof cleanBase64 === 'string' && cleanBase64.startsWith('data:')) {
      const commaIdx = cleanBase64.indexOf(',');
      if (commaIdx > 0) cleanBase64 = cleanBase64.substring(commaIdx + 1);
    }

    // 2. 调试：打印 base64 开头和数据长度
    console.log(`[Offscreen] playAudio: base64 长度=${cleanBase64.length}, 前40字符="${cleanBase64.substring(0, 40)}"`);

    const binary = atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    // 3. 调试：打印解码后前8字节的十六进制
    const hexHead = Array.from(bytes.slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join(' ');
    console.log(`[Offscreen] 解码后字节数=${bytes.length}, 头8字节=[${hexHead}]`);

    // 4. 智能格式嗅探 (MIME Sniffing)
    let mimeType = 'audio/mpeg'; // 默认 MP3
    if (bytes.length >= 4) {
      if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
        mimeType = 'audio/wav'; // RIFF header
      } else if (bytes[0] === 0x4F && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
        mimeType = 'audio/ogg'; // OggS header
      } else if (bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0) {
        mimeType = 'audio/mpeg'; // MP3 sync word (0xFFEx / 0xFFFx)
      } else if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        mimeType = 'audio/mpeg'; // ID3 tag header → MP3
      } else if (bytes.length < 100) {
        // 太短了，几乎肯定不是有效音频
        console.error(`[Offscreen] 音频数据太短 (${bytes.length} bytes)，疑似合成失败`);
        chrome.runtime.sendMessage({
          action: MSG.OFFSCREEN_AUDIO_ERROR,
          data: { error: `音频数据太短 (${bytes.length} bytes)，请检查 TTS 合成结果` }
        });
        return;
      }
    }
    console.log(`[Offscreen] 检测 MIME 类型: ${mimeType}`);

    const blob = new Blob([bytes], { type: mimeType });
    currentBlobUrl = URL.createObjectURL(blob);
    currentAudio = new Audio(currentBlobUrl);
    
    onEndedHandler = () => {
      chrome.runtime.sendMessage({ action: MSG.OFFSCREEN_AUDIO_ENDED });
      cleanupAudio();
    };
    
    onErrorHandler = (e) => {
      const mediaErr = currentAudio?.error;
      const errDetail = mediaErr ? `code=${mediaErr.code}, msg=${mediaErr.message}` : '未知';
      console.error(`[Offscreen] Audio error event: ${errDetail}`);
      chrome.runtime.sendMessage({
        action: MSG.OFFSCREEN_AUDIO_ERROR,
        data: { error: `音频播放失败 (${errDetail})` }
      });
      cleanupAudio();
    };

    currentAudio.addEventListener('ended', onEndedHandler);
    currentAudio.addEventListener('error', onErrorHandler);

    currentAudio.play().catch(err => {
      console.error(`[Offscreen] play() 启动失败: ${err.message}`);
      chrome.runtime.sendMessage({
        action: MSG.OFFSCREEN_AUDIO_ERROR,
        data: { error: `播放启动失败: ${err.message}` }
      });
      cleanupAudio();
    });
  } catch (err) {
    console.error('[Offscreen] Play failed:', err);
    chrome.runtime.sendMessage({
      action: MSG.OFFSCREEN_AUDIO_ERROR,
      data: { error: `playAudio 异常: ${err.message}` }
    });
  }
}

function stopAudio() {
  if (currentAudio) {
    currentAudio.pause();
    // 彻底解绑旧的事件监听，防止内存泄漏或幽灵事件
    if (onEndedHandler) currentAudio.removeEventListener('ended', onEndedHandler);
    if (onErrorHandler) currentAudio.removeEventListener('error', onErrorHandler);
    currentAudio.currentTime = 0;
    cleanupAudio();
    currentAudio = null; // 释放引用
  }
}

function cleanupAudio() {
  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = null;
  }
}

// ============================================================
// Edge TTS WebSocket 引擎
// ============================================================
const EDGE_TTS_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WS_TIMEOUT_MS = 15000;

function generateUUID() {
  return crypto.randomUUID().replace(/-/g, '').toUpperCase();
}

function escapeXml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function formatSpeed(speed) {
  const percent = Math.round((speed - 1) * 100);
  return percent >= 0 ? `+${percent}%` : `${percent}%`;
}

function getTimestamp() {
  return new Date().toString();
}

function _doSynthesize(text, voice, speed) {
  return new Promise((resolve, reject) => {
    const connectionId = generateUUID();
    const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TTS_TOKEN}&ConnectionId=${connectionId}`;
    
    let ws;
    try {
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
    } catch (err) {
      return reject(new Error(`WebSocket 开启失败: ${err.message}`));
    }

    const audioChunks = [];
    let isResolved = false;

    const timeoutId = setTimeout(() => {
      if (!isResolved) {
        isResolved = true;
        ws.close();
        reject(new Error('Edge TTS 请求超时'));
      }
    }, WS_TIMEOUT_MS);

    ws.onopen = () => {
      const timestamp = getTimestamp();
      
      // 1. 发送配置消息
      const configMsg = 
        `X-Timestamp:${timestamp}\r\n` +
        'Content-Type:application/json; charset=utf-8\r\n' +
        'Path:speech.config\r\n\r\n' +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
              },
            },
          },
        });
      ws.send(configMsg);

      // 2. 发送 SSML 请求
      const ssml =
        `X-Timestamp:${timestamp}\r\n` +
        'Content-Type:application/ssml+xml\r\n' +
        'Path:ssml\r\n\r\n' +
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'>` +
        `<voice name='${voice}'>` +
        `<prosody rate='${formatSpeed(speed)}'>${escapeXml(text)}</prosody>` +
        `</voice></speak>`;
      ws.send(ssml);
    };

    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        if (event.data.includes('Path:turn.end')) {
          isResolved = true;
          clearTimeout(timeoutId);
          ws.close();
          
          if (audioChunks.length === 0) {
            reject(new Error('未收到有效音频数据'));
          } else {
            const totalLength = audioChunks.reduce((sum, chunk) => sum + chunk.length, 0);
            const result = new Uint8Array(totalLength);
            let offset = 0;
            for (const chunk of audioChunks) {
              result.set(chunk, offset);
              offset += chunk.length;
            }
            resolve(result);
          }
        }
      } else if (event.data instanceof ArrayBuffer) {
        const data = new Uint8Array(event.data);
        if (data.length < 2) return;
        
        const headerLength = (data[0] << 8) | data[1];
        if (headerLength + 2 > data.length) return;
        
        const headerText = new TextDecoder().decode(data.slice(2, 2 + headerLength));
        if (headerText.includes('Path:audio')) {
          const audioPart = data.slice(2 + headerLength);
          if (audioPart.length > 0) {
            audioChunks.push(audioPart);
          }
        }
      }
    };

    ws.onerror = () => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutId);
        reject(new Error('WebSocket 发生错误'));
      }
    };

    ws.onclose = (e) => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutId);
        if (e.code !== 1000) {
          reject(new Error(`WebSocket 已关闭 (${e.code})`));
        }
      }
    };
  });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

// ============================================================
// 消息路由
// ============================================================
chrome.runtime.onMessage.addListener((message) => {
  const { action, data } = message;

  switch (action) {
    case MSG.OFFSCREEN_PLAY_AUDIO:
      playAudio(data.audioBase64);
      if (data.speed && currentAudio) currentAudio.playbackRate = data.speed;
      break;
    case MSG.OFFSCREEN_PAUSE:
      if (currentAudio) currentAudio.pause();
      break;
    case MSG.OFFSCREEN_RESUME:
      if (currentAudio) currentAudio.play().catch(() => {});
      break;
    case MSG.OFFSCREEN_STOP:
      stopAudio();
      break;
    case MSG.OFFSCREEN_SET_SPEED:
      if (currentAudio) currentAudio.playbackRate = data.speed || 1.0;
      break;
    case MSG.OFFSCREEN_EDGE_TTS_SYNTHESIZE:
      _doSynthesize(data.text, data.voice, data.speed)
        .then(audio => {
          chrome.runtime.sendMessage({
            action: MSG.OFFSCREEN_EDGE_TTS_RESULT,
            data: { requestId: data.requestId, audioBase64: arrayBufferToBase64(audio) }
          });
        })
        .catch(err => {
          chrome.runtime.sendMessage({
            action: MSG.OFFSCREEN_EDGE_TTS_ERROR,
            data: { requestId: data.requestId, error: err.message }
          });
        });
      break;
  }
  return false;
});

// ============================================================
// 心跳保活机制
// ============================================================
// 只要音频在播放，每隔 20 秒向 Service Worker 发送心跳，防止其在长段落播放时因超时被挂起
setInterval(() => {
  if (currentAudio && !currentAudio.paused) {
    chrome.runtime.sendMessage({ action: 'OFFSCREEN_KEEPALIVE_PING' }).catch(() => {});
  }
}, 20000);
