/**
 * X Article Reader — 全局常量和消息协议
 * 所有组件（content / background / popup / offscreen）共享
 */

// ============================================================
// 消息 Action 类型
// ============================================================
export const MSG = {
  // Content Script → Background
  PLAY_ARTICLE: 'PLAY_ARTICLE',
  ADD_TO_PLAYLIST: 'ADD_TO_PLAYLIST',

  // Popup → Background
  PLAY: 'PLAY',
  PAUSE: 'PAUSE',
  RESUME: 'RESUME',
  STOP: 'STOP',
  NEXT_SEGMENT: 'NEXT_SEGMENT',
  PREV_SEGMENT: 'PREV_SEGMENT',
  SET_SPEED: 'SET_SPEED',
  GET_STATUS: 'GET_STATUS',
  GET_PLAYLIST: 'GET_PLAYLIST',
  REMOVE_FROM_PLAYLIST: 'REMOVE_FROM_PLAYLIST',
  PLAY_FROM_PLAYLIST: 'PLAY_FROM_PLAYLIST',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  GET_SETTINGS: 'GET_SETTINGS',
  TEST_TTS: 'TEST_TTS',
  PREVIEW_TTS: 'PREVIEW_TTS',
  GET_VOICES: 'GET_VOICES',

  // Background → Offscreen
  OFFSCREEN_PLAY_AUDIO: 'OFFSCREEN_PLAY_AUDIO',
  OFFSCREEN_PAUSE: 'OFFSCREEN_PAUSE',
  OFFSCREEN_RESUME: 'OFFSCREEN_RESUME',
  OFFSCREEN_STOP: 'OFFSCREEN_STOP',
  OFFSCREEN_SET_SPEED: 'OFFSCREEN_SET_SPEED',
  OFFSCREEN_EDGE_TTS_SYNTHESIZE: 'OFFSCREEN_EDGE_TTS_SYNTHESIZE',

  // Offscreen → Background
  OFFSCREEN_AUDIO_ENDED: 'OFFSCREEN_AUDIO_ENDED',
  OFFSCREEN_AUDIO_ERROR: 'OFFSCREEN_AUDIO_ERROR',
  OFFSCREEN_EDGE_TTS_RESULT: 'OFFSCREEN_EDGE_TTS_RESULT',
  OFFSCREEN_EDGE_TTS_ERROR: 'OFFSCREEN_EDGE_TTS_ERROR',

  // Background → Popup (状态推送)
  STATUS_UPDATE: 'STATUS_UPDATE',

  // 日志系统
  NEW_LOG: 'NEW_LOG',
  GET_LOGS: 'GET_LOGS',
  CLEAR_LOGS: 'CLEAR_LOGS',
};

// ============================================================
// TTS 引擎类型
// ============================================================
export const TTS_ENGINE = {
  EDGE_TTS: 'edge-tts',
  OPENAI_COMPATIBLE: 'openai-compatible',
  ALIYUN_DASHSCOPE: 'aliyun-dashscope', // 新增：阿里云百炼
};

// ============================================================
// Edge TTS 中文优质音色
// ============================================================
export const EDGE_VOICES = [
  // 中文
  { id: 'zh-CN-XiaoxiaoNeural', name: '🇨🇳 晓晓（女，温柔）' },
  { id: 'zh-CN-YunxiNeural', name: '🇨🇳 云希（男，阳光）' },
  { id: 'zh-CN-YunjianNeural', name: '🇨🇳 云健（男，沉稳）' },
  { id: 'zh-CN-XiaoyiNeural', name: '🇨🇳 晓伊（女，活泼）' },
  { id: 'zh-CN-YunyangNeural', name: '🇨🇳 云扬（男，播报）' },
  { id: 'zh-CN-XiaochenNeural', name: '🇨🇳 晓辰（女，知性）' },
  { id: 'zh-CN-XiaohanNeural', name: '🇨🇳 晓涵（女，优雅）' },
  { id: 'zh-CN-XiaomengNeural', name: '🇨🇳 晓萌（女，可爱）' },
  { id: 'zh-CN-XiaomoNeural', name: '🇨🇳 晓墨（女，故事）' },
  { id: 'zh-CN-XiaoxuanNeural', name: '🇨🇳 晓萱（女，温暖）' },
  { id: 'zh-CN-XiaozhenNeural', name: '🇨🇳 晓甄（女，成熟）' },
  { id: 'zh-CN-YunfengNeural', name: '🇨🇳 云枫（男，磁性）' },
  { id: 'zh-CN-YunhaoNeural', name: '🇨🇳 云皓（男，广告）' },
  { id: 'zh-CN-YunxiaNeural', name: '🇨🇳 云夏（男，少年）' },
  { id: 'zh-CN-YunzeNeural', name: '🇨🇳 云泽（男，纪录片）' },
  // 英文
  { id: 'en-US-JennyNeural', name: '🇺🇸 Jenny (女，美音)' },
  { id: 'en-US-GuyNeural', name: '🇺🇸 Guy (男，美音)' },
  { id: 'en-GB-SoniaNeural', name: '🇬🇧 Sonia (女，英音)' },
  { id: 'en-GB-RyanNeural', name: '🇬🇧 Ryan (男，英音)' },
  // 日语
  { id: 'ja-JP-NanamiNeural', name: '🇯🇵 Nanami (女)' },
  { id: 'ja-JP-KeitaNeural', name: '🇯🇵 Keita (男)' }
];

// ============================================================
// 默认设置
// ============================================================
export const DEFAULT_SETTINGS = {
  engine: TTS_ENGINE.EDGE_TTS,
  speed: 1.0,

  // Edge TTS 设置
  edgeVoice: 'zh-CN-YunxiNeural',

  // OpenAI 兼容设置
  openaiBaseUrl: '',
  openaiApiKey: '',
  openaiModel: 'tts-1',
  openaiVoice: 'alloy',

  // 阿里云 DashScope 设置
  aliyunApiKey: '',
  aliyunModel: 'qwen3-tts-flash', // 用户要求的模型
  aliyunVoice: 'Cherry',          // 用户要求的音色
};

// ============================================================
// 播放状态
// ============================================================
export const PLAY_STATE = {
  IDLE: 'idle',
  PLAYING: 'playing',
  PAUSED: 'paused',
  LOADING: 'loading',
};

// ============================================================
// 分段参数
// ============================================================
export const SEGMENT_MAX_CHARS = 2000;
