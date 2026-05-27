/**
 * TTS 适配器基类
 * 
 * 所有 TTS 引擎都得继承这个类，实现标准接口。
 * 就像插座面板的标准——不管你是国标还是美标，孔位得对得上。
 */
export class BaseTTSAdapter {
  constructor(config = {}) {
    this.config = config;
  }

  /** 适配器名称，子类必须覆盖 */
  get name() {
    throw new Error('子类必须实现 name getter');
  }

  /**
   * 获取可用音色列表
   * @returns {Promise<Array<{id: string, name: string}>>}
   */
  async getVoices() {
    throw new Error('子类必须实现 getVoices()');
  }

  /**
   * 核心方法：文本 → 音频 ArrayBuffer (mp3)
   * @param {string} text - 要合成的文本
   * @param {object} options - 额外选项（voice, speed 等）
   * @returns {Promise<ArrayBuffer>} MP3 音频数据
   */
  async synthesize(text, options = {}) {
    throw new Error('子类必须实现 synthesize()');
  }

  /**
   * 测试连接是否正常
   * @returns {Promise<{success: boolean, message: string}>}
   */
  async testConnection() {
    throw new Error('子类必须实现 testConnection()');
  }
}
