/**
 * X Article Reader — Content Script
 * 职责：检测 X Article 页面，注入朗读按钮，提取文章内容
 */

(function () {
  'use strict';

  // 防止重复注入
  if (window.__xArticleReaderInjected) return;
  window.__xArticleReaderInjected = true;

  // ============================================================
  // DOM 选择器常量
  // ============================================================
  const SELECTORS = {
    ARTICLE_CONTAINER: '[data-testid="twitterArticleRichTextView"]',
    ARTICLE_TITLE: '[data-testid="twitter-article-title"]',
  };

  let buttonInjected = false;

  // ============================================================
  // 文章内容提取器
  // ============================================================
  function extractArticle() {
    const titleEl = document.querySelector(SELECTORS.ARTICLE_TITLE);
    const bodyEl = document.querySelector(SELECTORS.ARTICLE_CONTAINER);

    if (!titleEl || !bodyEl) return null;

    const title = titleEl.innerText.trim();
    const rawText = bodyEl.innerText;
    if (!rawText) return null;

    const lines = rawText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const validLines = [];

    for (const line of lines) {
      if (line === '分享' || line === 'Share') continue;
      validLines.push(line);
    }

    const MAX_CHARS = 800; // 合并阈值：800字约2分钟语音，兼顾合成速度和播放连贯性
    const flatSegments = [];

    // 1. 先把超过限制的超长单行切碎
    for (const line of validLines) {
      if (line.length <= MAX_CHARS) {
        flatSegments.push(line);
      } else {
        const sentences = line.split(/(?<=[。！？\.\!\?])/);
        let buffer = '';
        for (const sentence of sentences) {
          if ((buffer + sentence).length > MAX_CHARS && buffer.length > 0) {
            flatSegments.push(buffer.trim());
            buffer = sentence;
          } else {
            buffer += sentence;
          }
        }
        if (buffer.trim()) flatSegments.push(buffer.trim());
      }
    }

    // 2. 将零碎的短句合并成大段落，消除播放时的“结巴”感
    const processedSegments = [];
    let currentChunk = '';

    for (const text of flatSegments) {
      // 加上换行符拼接，给 TTS 引擎留出自然的段落停顿
      const separator = currentChunk ? '\n' : '';
      if ((currentChunk + separator + text).length > MAX_CHARS && currentChunk.length > 0) {
        processedSegments.push({ type: 'text', text: currentChunk.trim() });
        currentChunk = text;
      } else {
        currentChunk += separator + text;
      }
    }
    if (currentChunk.trim()) {
      processedSegments.push({ type: 'text', text: currentChunk.trim() });
    }

    return {
      title,
      url: window.location.href,
      segments: processedSegments,
      totalChars: processedSegments.reduce((sum, s) => sum + s.text.length, 0),
      extractedAt: Date.now(),
    };
  }

  // ============================================================
  // 注入朗读按钮
  // ============================================================
  function injectReadButton() {
    if (buttonInjected) return;

    const titleEl = document.querySelector(SELECTORS.ARTICLE_TITLE);
    if (!titleEl) return;

    const bodyEl = document.querySelector(SELECTORS.ARTICLE_CONTAINER);
    if (!bodyEl) return;

    buttonInjected = true;

    const btnContainer = document.createElement('div');
    btnContainer.id = 'x-article-reader-btn-container';
    btnContainer.style.cssText = 'display:flex; gap:12px; margin:12px 0; font-family:sans-serif;';

    const primaryColor = 'rgb(29, 155, 240)';

    const playBtn = createButton('🎧 朗读文章', primaryColor, 'white', async () => {
      const article = extractArticle();
      if (!article || article.segments.length === 0) {
        showToast('提取文章内容失败', 'error');
        return;
      }
      playBtn.disabled = true;
      playBtn.textContent = '⏳ 缓冲中...';
      try {
        await chrome.runtime.sendMessage({ action: 'PLAY_ARTICLE', data: article });
        showToast(`开始朗读：${article.title}`, 'success');
      } catch (err) {
        showToast('发送失败：' + err.message, 'error');
      } finally {
        playBtn.disabled = false;
        playBtn.textContent = '🎧 朗读文章';
      }
    });

    const addBtn = createButton('➕ 稍后听', 'transparent', primaryColor, async () => {
      const article = extractArticle();
      if (!article || article.segments.length === 0) {
        showToast('提取文章内容失败', 'error');
        return;
      }
      addBtn.disabled = true;
      try {
        await chrome.runtime.sendMessage({ action: 'ADD_TO_PLAYLIST', data: article });
        showToast(`已加入播放列表：${article.title}`, 'success');
      } catch (err) {
        showToast('添加失败：' + err.message, 'error');
      } finally {
        addBtn.disabled = false;
      }
    });
    addBtn.style.border = `1px solid ${primaryColor}`;

    btnContainer.appendChild(playBtn);
    btnContainer.appendChild(addBtn);

    const parent = titleEl.parentElement;
    if (parent && parent.parentElement) {
      parent.parentElement.insertBefore(btnContainer, parent.nextSibling);
    }
  }

  function createButton(text, bg, color, onClick) {
    const btn = document.createElement('button');
    btn.textContent = text;
    btn.style.cssText = `padding:8px 18px; border-radius:9999px; background-color:${bg}; color:${color}; font-size:14px; font-weight:700; cursor:pointer; border:none; outline:none;`;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.style.cssText = `position:fixed; bottom:24px; right:24px; padding:12px 20px; border-radius:12px; background:${type==='success'?'#10b981':'#ef4444'}; color:white; z-index:999999;`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  }

  function startObserving() {
    injectReadButton();
    const observer = new MutationObserver(() => {
      const hasArticle = document.querySelector(SELECTORS.ARTICLE_CONTAINER);
      if (hasArticle && !buttonInjected) injectReadButton();
      if (!hasArticle && buttonInjected) {
        buttonInjected = false;
        const btn = document.getElementById('x-article-reader-btn-container');
        if (btn) btn.remove();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  startObserving();
})();
