/**
 * OpenAI 兼容 TTS 适配器
 * 
 * 支持所有 OpenAI API 格式的 TTS 服务（OpenAI、Azure、本地部署等）。
 * 只要你的 API 长得像 OpenAI，这个适配器就能伺候。
 * 
 * config 结构: { baseUrl, apiKey, model, voice, speed }
 */
import { BaseTTSAdapter } from './base-adapter.js';

// 请求超时时间（毫秒），TTS 合成可能比较慢，给 30 秒
const REQUEST_TIMEOUT_MS = 30000;

export class OpenAICompatibleAdapter extends BaseTTSAdapter {
  constructor(config) {
    super(config);
  }

  get name() {
    return 'OpenAI Compatible TTS';
  }

  /**
   * 获取可用音色列表
   * 先尝试从 API 拉取，拉不到就返回配置中的默认音色
   */
  async getVoices() {
    const { baseUrl, apiKey } = this.config;

    // 尝试调用 /v1/voices（不是所有服务都支持这个接口）
    try {
      const url = `${this._normalizeBaseUrl(baseUrl)}/v1/voices`;
      const resp = await this._fetchWithTimeout(url, {
        method: 'GET',
        headers: this._buildHeaders(apiKey),
      });

      if (resp.ok) {
        const data = await resp.json();
        // 不同服务返回的格式可能不同，尽量兼容
        const voices = data.voices || data.data || data;
        if (Array.isArray(voices)) {
          return voices.map(v => ({
            id: v.id || v.voice_id || v.name,
            name: v.name || v.id || v.voice_id,
          }));
        }
      }
    } catch {
      // /v1/voices 不可用，不慌，返回默认的
    }

    // 兜底：返回配置中指定的 voice
    const voice = this.config.voice || 'alloy';
    return [{ id: voice, name: voice }];
  }

  /**
   * 文本 → MP3 音频 ArrayBuffer
   */
  async synthesize(text, options = {}) {
    const baseUrl = this._normalizeBaseUrl(this.config.baseUrl);
    const apiKey = this.config.apiKey;
    const model = options.model || this.config.model || 'tts-1';
    const voice = options.voice || this.config.voice || 'alloy';
    const speed = options.speed || this.config.speed || 1.0;

    if (!baseUrl) {
      throw new Error('未配置 TTS 服务地址（baseUrl）');
    }

    const url = `${baseUrl}/v1/audio/speech`;
    const body = {
      model,
      input: text,
      voice,
      speed,
      response_format: 'mp3',
    };

    let resp;
    try {
      resp = await this._fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          ...this._buildHeaders(apiKey),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error(`TTS 请求超时（${REQUEST_TIMEOUT_MS / 1000}秒），服务可能挂了或者网络不通`);
      }
      throw new Error(`TTS 请求失败: ${err.message}`);
    }

    // HTTP 状态码检查
    if (!resp.ok) {
      const errorText = await this._safeReadErrorBody(resp);
      const statusMessages = {
        401: 'API Key 无效或过期，检查一下你的密钥',
        403: '没有权限访问该 API',
        404: 'API 地址不对，检查 baseUrl 配置',
        429: '请求太频繁，被限流了，歇一会儿再试',
        500: '服务端内部错误，不是你的锅',
        502: '网关错误，服务可能正在重启',
        503: '服务暂时不可用，稍后再试',
      };
      const hint = statusMessages[resp.status] || '未知错误';
      throw new Error(`TTS 合成失败 [${resp.status}]: ${hint}\n${errorText}`);
    }

    return await resp.arrayBuffer();
  }

  /**
   * 测试连接：用一个短文本验证 API 是否正常
   */
  async testConnection() {
    try {
      const audioData = await this.synthesize('测试连接');
      if (audioData && audioData.byteLength > 0) {
        return { success: true, message: '连接成功，TTS 服务正常' };
      }
      return { success: false, message: '连接成功但返回了空数据' };
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  // ============================================================
  // 内部工具方法
  // ============================================================

  /** 去掉 baseUrl 末尾的斜杠 */
  _normalizeBaseUrl(url) {
    return (url || '').replace(/\/+$/, '');
  }

  /** 构建认证请求头 */
  _buildHeaders(apiKey) {
    const headers = {};
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
    return headers;
  }

  /** 带超时的 fetch */
  async _fetchWithTimeout(url, options) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** 安全地读取错误响应体，避免二次异常 */
  async _safeReadErrorBody(resp) {
    try {
      const text = await resp.text();
      // 尝试解析 JSON 拿更有用的错误信息
      try {
        const json = JSON.parse(text);
        return json.error?.message || json.message || text;
      } catch {
        return text;
      }
    } catch {
      return '无法读取错误详情';
    }
  }
}
