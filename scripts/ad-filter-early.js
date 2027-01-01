/**
 * 在 document_start 尽早给 <html> 打上过滤标记，避免广告位在页面加载时闪现。
 * 真正的卡片识别与动态观察仍由 home-content-filter.js 负责。
 */
(function initEarlyContentFilterFlags() {
  const storage = globalThis.chrome?.storage?.sync;
  if (!storage) return;

  storage.get(['biliplus-enable', 'hide-live-content', 'hide-ad-content'], values => {
    const root = document.documentElement;
    if (!root) return;
    const enabled = Boolean(values['biliplus-enable']);
    root.toggleAttribute('biliplus-hide-ad-content', enabled && Boolean(values['hide-ad-content']));
    root.toggleAttribute('biliplus-hide-live-content', enabled && Boolean(values['hide-live-content']));
  });
})();
