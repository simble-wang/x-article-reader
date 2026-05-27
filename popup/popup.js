/**
 * X Article Reader — Popup 控制脚本
 * 负责 UI 交互、与 Background Service Worker 通信
 */

// ============================================================
// DOM 元素引用
// ============================================================
const $ = (id) => document.getElementById(id);

// Tab
const tabBtnPlay = $('tabBtnPlay');
const tabBtnSettings = $('tabBtnSettings');
const tabBtnLogs = $('tabBtnLogs'); // 新增
const tabIndicator = $('tabIndicator');
const panelPlay = $('panelPlay');
const panelSettings = $('panelSettings');
const panelLogs = $('panelLogs'); // 新增

// 日志 DOM
const logsContainer = $('logsContainer');
const btnClearLogs = $('btnClearLogs');

// 播放状态
const emptyState = $('emptyState');
const playingState = $('playingState');
const nowTitle = $('nowTitle');
const progressFill = $('progressFill');
const progressText = $('progressText');

// 播放控制
const btnPrev = $('btnPrev');
const btnPlayPause = $('btnPlayPause');
const btnNext = $('btnNext');
const btnStop = $('btnStop');
const speedSlider = $('speedSlider');
const speedValue = $('speedValue');

// 播放列表
const playlistList = $('playlistList');
const playlistEmpty = $('playlistEmpty');

// 设置
const engineSelect = $('engineSelect');
const edgeSection = $('edgeSection');
const openaiSection = $('openaiSection');
const aliyunSection = $('aliyunSection'); // 新增

const edgeVoiceSelect = $('edgeVoiceSelect');
const openaiBaseUrl = $('openaiBaseUrl');
const openaiApiKey = $('openaiApiKey');
const openaiModel = $('openaiModel');
const openaiVoice = $('openaiVoice');
const toggleApiKey = $('toggleApiKey');

// 阿里云 DOM
const aliyunApiKey = $('aliyunApiKey');
const aliyunModel = $('aliyunModel');
const aliyunVoice = $('aliyunVoice');
const toggleAliyunApiKey = $('toggleAliyunApiKey');

const btnTestTts = $('btnTestTts');
const btnPreviewTts = $('btnPreviewTts');
const btnSaveSettings = $('btnSaveSettings');
const settingsStatus = $('settingsStatus');

// ============================================================
// 状态
// ============================================================
let statusTimer = null;       // 状态轮询定时器
let currentPlayingId = null;  // 当前播放的文章 ID

// ============================================================
// 工具函数
// ============================================================

/** 发送消息到 Background */
async function sendMsg(action, data) {
  try {
    return await chrome.runtime.sendMessage({ action, data });
  } catch (err) {
    console.warn('[Popup] sendMsg 失败:', action, err);
    return null;
  }
}

/** 显示设置状态提示 */
function showStatus(text, type) {
  settingsStatus.textContent = text;
  settingsStatus.className = 'settings-status status-' + type;
  settingsStatus.classList.remove('hidden');
  // 3 秒后自动隐藏
  setTimeout(() => {
    settingsStatus.classList.add('hidden');
  }, 3000);
}

/** 格式化日期 */
function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

/** 临时禁用按钮，防止重复点击 */
function disableBtn(btn, ms) {
  btn.disabled = true;
  setTimeout(() => { btn.disabled = false; }, ms || 800);
}

// ============================================================
// Tab 切换
// ============================================================
function switchTab(tab) {
  tabBtnPlay.classList.remove('active');
  tabBtnSettings.classList.remove('active');
  tabBtnLogs.classList.remove('active');
  panelPlay.classList.remove('active');
  panelSettings.classList.remove('active');
  panelLogs.classList.remove('active');

  if (tab === 'play') {
    tabBtnPlay.classList.add('active');
    panelPlay.classList.add('active');
    tabIndicator.setAttribute('data-pos', '0');
  } else if (tab === 'settings') {
    tabBtnSettings.classList.add('active');
    panelSettings.classList.add('active');
    tabIndicator.setAttribute('data-pos', '1');
  } else if (tab === 'logs') {
    tabBtnLogs.classList.add('active');
    panelLogs.classList.add('active');
    tabIndicator.setAttribute('data-pos', '2');
    // 切换到日志时，滚动到底部
    setTimeout(() => { logsContainer.scrollTop = logsContainer.scrollHeight; }, 50);
  }
}

tabBtnPlay.addEventListener('click', () => switchTab('play'));
tabBtnSettings.addEventListener('click', () => switchTab('settings'));
tabBtnLogs.addEventListener('click', () => switchTab('logs'));

// ============================================================
// 播放状态渲染
// ============================================================
function renderStatus(status) {
  if (!status || status.state === 'idle') {
    // 空状态
    emptyState.classList.remove('hidden');
    playingState.classList.add('hidden');
    currentPlayingId = null;
    return;
  }

  // 有内容在播放/暂停/加载
  emptyState.classList.add('hidden');
  playingState.classList.remove('hidden');

  // 标题
  nowTitle.textContent = status.title || '未知标题';
  nowTitle.title = status.title || '';

  // 进度
  const cur = status.currentSegment || 0;
  const total = status.totalSegments || 0;
  progressText.textContent = `${cur} / ${total}`;
  const pct = total > 0 ? (cur / total) * 100 : 0;
  progressFill.style.width = pct + '%';

  // 播放/暂停按钮图标
  if (status.state === 'playing') {
    btnPlayPause.textContent = '⏸';
    btnPlayPause.title = '暂停';
  } else {
    btnPlayPause.textContent = '▶';
    btnPlayPause.title = '播放';
  }

  // 加载中给按钮加脉冲动画
  if (status.state === 'loading') {
    btnPlayPause.classList.add('loading-pulse');
    btnPlayPause.textContent = '⏳';
  } else {
    btnPlayPause.classList.remove('loading-pulse');
  }

  // 同步语速滑块
  if (status.speed !== undefined) {
    speedSlider.value = status.speed;
    speedValue.textContent = status.speed.toFixed(1) + 'x';
  }

  // 记录当前播放 ID（如果有）
  if (status.id) {
    currentPlayingId = status.id;
  }
}

// ============================================================
// 播放列表渲染
// ============================================================
function renderPlaylist(list) {
  // 清除旧的列表项（保留空状态提示）
  const oldItems = playlistList.querySelectorAll('.playlist-item');
  oldItems.forEach((el) => el.remove());

  if (!list || list.length === 0) {
    playlistEmpty.classList.remove('hidden');
    return;
  }

  playlistEmpty.classList.add('hidden');

  list.forEach((item) => {
    const div = document.createElement('div');
    div.className = 'playlist-item';
    if (item.id === currentPlayingId) {
      div.classList.add('is-playing');
    }
    div.setAttribute('data-id', item.id);

    div.innerHTML = `
      <div class="playlist-item-info">
        <div class="playlist-item-title" title="${escapeHtml(item.title || '')}">${escapeHtml(item.title || '无标题')}</div>
        <div class="playlist-item-meta">${formatDate(item.addedAt)}${item.segmentCount ? ' · ' + item.segmentCount + '段' : ''}</div>
      </div>
      <button class="playlist-item-del" data-id="${item.id}" title="移除">✕</button>
    `;

    // 点击播放
    div.addEventListener('click', async (e) => {
      // 如果点的是删除按钮就跳过
      if (e.target.classList.contains('playlist-item-del')) return;
      await sendMsg('PLAY_FROM_PLAYLIST', { id: item.id });
      await refreshStatus();
    });

    // 删除按钮
    const delBtn = div.querySelector('.playlist-item-del');
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await sendMsg('REMOVE_FROM_PLAYLIST', { id: item.id });
      await refreshPlaylist();
    });

    playlistList.appendChild(div);
  });
}

/** 简单 HTML 转义 */
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ============================================================
// 播放控制事件
// ============================================================

// 播放/暂停
btnPlayPause.addEventListener('click', async () => {
  disableBtn(btnPlayPause, 600);
  const status = await sendMsg('GET_STATUS');
  if (!status) return;

  if (status.state === 'playing') {
    await sendMsg('PAUSE');
  } else if (status.state === 'paused') {
    await sendMsg('RESUME');
  } else {
    await sendMsg('PLAY');
  }
  await refreshStatus();
});

// 上一段
btnPrev.addEventListener('click', async () => {
  disableBtn(btnPrev, 500);
  await sendMsg('PREV_SEGMENT');
  await refreshStatus();
});

// 下一段
btnNext.addEventListener('click', async () => {
  disableBtn(btnNext, 500);
  await sendMsg('NEXT_SEGMENT');
  await refreshStatus();
});

// 停止
btnStop.addEventListener('click', async () => {
  disableBtn(btnStop, 500);
  await sendMsg('STOP');
  await refreshStatus();
});

// 语速调节
speedSlider.addEventListener('input', () => {
  speedValue.textContent = parseFloat(speedSlider.value).toFixed(1) + 'x';
});
speedSlider.addEventListener('change', async () => {
  const speed = parseFloat(speedSlider.value);
  await sendMsg('SET_SPEED', { speed });
});

// ============================================================
// 设置页逻辑
// ============================================================

// 引擎切换
engineSelect.addEventListener('change', () => {
  const engine = engineSelect.value;
  if (engine === 'edge-tts') {
    edgeSection.classList.remove('hidden');
    openaiSection.classList.add('hidden');
    aliyunSection.classList.add('hidden');
  } else if (engine === 'openai-compatible') {
    edgeSection.classList.add('hidden');
    openaiSection.classList.remove('hidden');
    aliyunSection.classList.add('hidden');
  } else if (engine === 'aliyun-dashscope') {
    edgeSection.classList.add('hidden');
    openaiSection.classList.add('hidden');
    aliyunSection.classList.remove('hidden');
  }
});

// API Key 显示切换 (OpenAI)
toggleApiKey.addEventListener('click', () => {
  const isPassword = openaiApiKey.type === 'password';
  openaiApiKey.type = isPassword ? 'text' : 'password';
  toggleApiKey.textContent = isPassword ? '🙈' : '👁';
});

// API Key 显示切换 (阿里云)
toggleAliyunApiKey.addEventListener('click', () => {
  const isPassword = aliyunApiKey.type === 'password';
  aliyunApiKey.type = isPassword ? 'text' : 'password';
  toggleAliyunApiKey.textContent = isPassword ? '🙈' : '👁';
});

// 保存设置
btnSaveSettings.addEventListener('click', async () => {
  disableBtn(btnSaveSettings, 1000);
  const settings = collectSettings();
  const result = await sendMsg('SAVE_SETTINGS', settings);
  if (result && result.ok) {
    showStatus('设置已保存 ✓', 'ok');
    // 保存成功后强制用后台返回的合并后数据刷新表单，防止本地界面脱节
    if (result.data) {
      fillSettings(result.data);
    }
  } else {
    showStatus('保存失败：' + (result?.message || '未知错误'), 'err');
  }
});

// 测试连接
btnTestTts.addEventListener('click', async () => {
  disableBtn(btnTestTts, 2000);
  showStatus('正在测试连接…', 'info');
  const result = await sendMsg('TEST_TTS');
  if (result && result.ok) {
    showStatus('连接成功 ✓ ' + (result.message || ''), 'ok');
  } else {
    showStatus('连接失败：' + (result?.message || '未知错误'), 'err');
  }
});

// 试听
btnPreviewTts.addEventListener('click', async () => {
  disableBtn(btnPreviewTts, 3000);
  showStatus('正在生成试听语音…', 'info');
  const result = await sendMsg('PREVIEW_TTS');
  if (result && result.ok) {
    showStatus('试听播放中 🔊', 'ok');
  } else if (result && !result.ok) {
    showStatus('试听失败：' + (result.message || ''), 'err');
  } else {
    // 没有返回也正常，可能直接播了
    settingsStatus.classList.add('hidden');
  }
});

/** 收集当前设置表单值 */
function collectSettings() {
  return {
    engine: engineSelect.value,
    edgeVoice: edgeVoiceSelect.value,
    
    openaiBaseUrl: openaiBaseUrl.value.trim(),
    openaiApiKey: openaiApiKey.value.trim(),
    openaiModel: openaiModel.value.trim(),
    openaiVoice: openaiVoice.value.trim(),
    
    aliyunApiKey: aliyunApiKey.value.trim(),
    aliyunModel: aliyunModel.value.trim(),
    aliyunVoice: aliyunVoice.value.trim(),
    
    speed: parseFloat(speedSlider.value),
  };
}

/** 填充设置表单 */
function fillSettings(settings) {
  if (!settings) return;

  if (settings.engine) {
    engineSelect.value = settings.engine;
    // 强制触发引擎切换逻辑，确保对应的设置区块显示
    const event = new Event('change');
    engineSelect.dispatchEvent(event);
  }

  if (settings.edgeVoice) {
    edgeVoiceSelect.value = settings.edgeVoice;
  }

  if (settings.openaiBaseUrl !== undefined) openaiBaseUrl.value = settings.openaiBaseUrl;
  if (settings.openaiApiKey !== undefined) openaiApiKey.value = settings.openaiApiKey;
  if (settings.openaiModel !== undefined) openaiModel.value = settings.openaiModel;
  if (settings.openaiVoice !== undefined) openaiVoice.value = settings.openaiVoice;

  if (settings.aliyunApiKey !== undefined) aliyunApiKey.value = settings.aliyunApiKey;
  if (settings.aliyunModel !== undefined) aliyunModel.value = settings.aliyunModel;
  if (settings.aliyunVoice !== undefined) {
    aliyunVoice.value = settings.aliyunVoice;
  }

  if (settings.speed !== undefined) {
    speedSlider.value = settings.speed;
    speedValue.textContent = settings.speed.toFixed(1) + 'x';
  }
}

// ============================================================
// 数据刷新
// ============================================================

async function refreshStatus() {
  const status = await sendMsg('GET_STATUS');
  renderStatus(status);
}

async function refreshPlaylist() {
  const list = await sendMsg('GET_PLAYLIST');
  renderPlaylist(list);
}

async function refreshSettings() {
  const settings = await sendMsg('GET_SETTINGS');
  fillSettings(settings);
}

// ============================================================
// 日志渲染逻辑
// ============================================================
function renderLogEntry(entry) {
  const div = document.createElement('div');
  div.className = 'log-entry';
  div.style.marginBottom = '6px';
  div.style.borderBottom = '1px solid #333';
  div.style.paddingBottom = '4px';

  const timeStr = new Date(entry.time).toLocaleTimeString('zh-CN', { hour12: false });
  const timeSpan = `<span style="color:#888; margin-right:8px;">[${timeStr}]</span>`;

  let color = '#569cd6'; // info 默认蓝色
  if (entry.level === 'error') color = '#f44747'; // 红
  else if (entry.level === 'success') color = '#4ec9b0'; // 绿
  else if (entry.level === 'warn') color = '#d7ba7d'; // 黄

  const msgSpan = `<span style="color:${color}; ${entry.level === 'error' ? 'font-weight:bold;' : ''}">${escapeHtml(entry.message)}</span>`;

  div.innerHTML = timeSpan + msgSpan;
  logsContainer.appendChild(div);
}

function renderLogs(logs) {
  logsContainer.innerHTML = '';
  if (!logs || logs.length === 0) {
    logsContainer.innerHTML = '<div style="color:#666; text-align:center; margin-top:20px;">暂无运行日志</div>';
    return;
  }
  logs.forEach(renderLogEntry);
  logsContainer.scrollTop = logsContainer.scrollHeight;
}

btnClearLogs.addEventListener('click', async () => {
  await sendMsg('CLEAR_LOGS');
  logsContainer.innerHTML = '<div style="color:#666; text-align:center; margin-top:20px;">暂无运行日志</div>';
});

// ============================================================
// 初始化
// ============================================================
async function init() {
  // 并行获取所有数据
  const [status, list, settings, logs] = await Promise.all([
    sendMsg('GET_STATUS'),
    sendMsg('GET_PLAYLIST'),
    sendMsg('GET_SETTINGS'),
    sendMsg('GET_LOGS'),
  ]);

  renderStatus(status);
  renderPlaylist(list);
  fillSettings(settings);
  renderLogs(logs);
}

/** 仅更新播放列表的播放高亮（不重新获取列表） */
function renderPlaylistHighlight() {
  const items = playlistList.querySelectorAll('.playlist-item');
  items.forEach((el) => {
    if (el.getAttribute('data-id') === currentPlayingId) {
      el.classList.add('is-playing');
    } else {
      el.classList.remove('is-playing');
    }
  });
}

// 监听来自 Background 的状态推送
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'STATUS_UPDATE') {
    renderStatus(msg.data);
    renderPlaylistHighlight();
  } else if (msg.action === 'NEW_LOG') {
    // 移除“暂无日志”提示
    if (logsContainer.innerHTML.includes('暂无运行日志')) logsContainer.innerHTML = '';
    renderLogEntry(msg.data);
    // 如果日志面板是激活的，自动滚到底部
    if (panelLogs.classList.contains('active')) {
      logsContainer.scrollTop = logsContainer.scrollHeight;
    }
  }
});

// 启动！
init();
