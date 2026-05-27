/**
 * Edge TTS 适配器
 * 
 * 微软白嫖专用通道。实际的 WebSocket 通信由 Offscreen Document 完成，
 * 这个适配器只是个"传令兵"——在 Background Service Worker 里收发消息。
 * 
 * 工作流程：
 * Background (本适配器) → sendMessage → Offscreen (执行 WebSocket) → sendMessage → Background
 */
import { BaseTTSAdapter } from './base-adapter.js';
import { EDGE_VOICES, MSG } from '../constants.js';

export class EdgeTTSAdapter extends BaseTTSAdapter {
  constructor(config = {}) {
    super(config);
  }

  get name() {
    return 'Edge TTS';
  }

  /**
   * 返回 Edge TTS 可用的中文音色列表
   */
  async getVoices() {
    return EDGE_VOICES;
  }

  /**
   * 文本 → MP3 音频 ArrayBuffer
   * 通过 Offscreen Document 代理执行 WebSocket 合成
   */
  async synthesize(text, options = {}) {
    const voice = options.voice || this.config.voice || 'zh-CN-YunxiNeural';
    const speed = options.speed || this.config.speed || 1.0;

    return new Promise((resolve, reject) => {
      // 超时保护：15 秒没回复就判定为失败
      const timeoutId = setTimeout(() => {
        chrome.runtime.onMessage.removeListener(listener);
        reject(new Error('Edge TTS 合成超时（15秒），可能网络不太行'));
      }, 15000);

      // 监听 Offscreen 的回复
      const listener = (message) => {
        if (message.action === MSG.OFFSCREEN_EDGE_TTS_RESULT) {
          clearTimeout(timeoutId);
          chrome.runtime.onMessage.removeListener(listener);

          // 收到的是 base64 字符串，需要转回 ArrayBuffer
          const binary = atob(message.data);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          resolve(bytes.buffer);

        } else if (message.action === MSG.OFFSCREEN_EDGE_TTS_ERROR) {
          clearTimeout(timeoutId);
          chrome.runtime.onMessage.removeListener(listener);
          reject(new Error(message.data || 'Edge TTS 合成失败'));
        }
      };

      chrome.runtime.onMessage.addListener(listener);

      // 发送合成请求到 Offscreen Document
      chrome.runtime.sendMessage({
        action: MSG.OFFSCREEN_EDGE_TTS_SYNTHESIZE,
        data: { text, voice, speed },
      }).catch(err => {
        clearTimeout(timeoutId);
        chrome.runtime.onMessage.removeListener(listener);
        reject(new Error(`无法连接 Offscreen Document: ${err.message}`));
      });
    });
  }

  /**
   * 测试连接：合成一小段文本看看能不能通
   */
  async testConnection() {
    try {
      const audioData = await this.synthesize('连接测试');
      if (audioData && audioData.byteLength > 0) {
        return { success: true, message: '连接成功，Edge TTS 服务正常' };
      }
      return { success: false, message: '连接成功但返回了空数据' };
    } catch (err) {
      return { success: false, message: err.message };
    }
  }
}
