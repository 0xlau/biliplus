/**
 * 首页「换一换」同步刷新下方推荐瀑布流，并与「换一换」历史回退/前进完全同步。
 *
 * B 站原生 `.roll-btn` 只替换顶部约 10 个 `.feed-card`，不会刷新下方
 * 瀑布流（`.bili-feed-card` / `.bili-video-card` / `.floor-single-card`）。
 * 为避免直接 remove() 导致 Vue 3 虚拟 DOM 补丁报错，这里用 CSS 类隐藏旧的
 * 下方卡片，并按需触发 B 站原生的 `.load-more-anchor` 加载全新一批推荐，
 * 同时记录每一页的下方卡片集合，使回退/前进按钮能完整还原整屏推荐。
 */
(function initFeedRollRefreshAll(globalScope) {
  'use strict';

  const STORAGE_KEYS = ['biliplus-enable', 'feed-roll-refresh-all'];
  const HOME_GRID_SELECTOR = '.recommended-container_floor-aside .container';
  const ROLL_BUTTON_SELECTOR = '.roll-btn, .feed-roll-btn button';
  const ROLLED_OUT_CLASS = 'biliplus-rolled-out';
  const ANCHOR_PULSE_CLASS = 'biliplus-roll-anchor-pulse';
  const ANCHOR_OFFSET_VAR = '--biliplus-roll-anchor-offset';
  const MAX_PULSE_ATTEMPTS = 16;
  const INITIAL_STAGGER_MS = 180;
  const PULSE_INTERVAL_MS = 320;
  const DEDUPE_DELAY_MS = 220;

  const isHomePageLocation = locationObject =>
    Boolean(
      locationObject &&
        locationObject.hostname === 'www.bilibili.com' &&
        (locationObject.pathname === '/' ||
          locationObject.pathname === '/index.html')
    );

  const hasClass = (element, className) =>
    Boolean(element && element.classList && element.classList.contains(className));

  /**
   * 仅针对首页网格中位于顶部 `.feed-card` 下方的已加载推荐卡片。
   * 跳过轮播图、顶部换一换卡片、加载锚点以及非元素节点。
   */
  const isBelowFoldFeedCard = element => {
    if (!element || element.nodeType !== 1) return false;
    if (
      hasClass(element, 'recommended-swipe') ||
      hasClass(element, 'feed-card') ||
      hasClass(element, 'load-more-anchor') ||
      hasClass(element, 'feed-roll-btn')
    ) {
      return false;
    }
    if (
      hasClass(element, 'bili-feed-card') ||
      hasClass(element, 'bili-video-card') ||
      hasClass(element, 'floor-single-card') ||
      hasClass(element, 'bili-live-card')
    ) {
      return true;
    }
    return Boolean(
      typeof element.querySelector === 'function' &&
        element.querySelector('.bili-video-card, .bili-live-card, .floor-card, a[href*="/video/"]')
    );
  };

  const extractVideoKey = element => {
    if (!element || typeof element.querySelectorAll !== 'function') return '';
    for (const link of element.querySelectorAll('a[href]')) {
      const href = String(link.getAttribute('href') || '').trim();
      const bvMatch = href.match(/\/video\/(BV[0-9A-Za-z]+)/i);
      if (bvMatch) return bvMatch[1].toLowerCase();
      const epMatch = href.match(/\/bangumi\/play\/((?:ep|ss)\d+)/i);
      if (epMatch) return epMatch[1].toLowerCase();
    }
    return '';
  };

  const collectDuplicateBelowCards = (topCards, belowCards) => {
    const seen = new Set();
    for (const card of topCards || []) {
      const key = extractVideoKey(card);
      if (key) seen.add(key);
    }

    const duplicates = [];
    for (const card of belowCards || []) {
      const key = extractVideoKey(card);
      if (!key) continue;
      if (seen.has(key)) {
        duplicates.push(card);
      } else {
        seen.add(key);
      }
    }
    return duplicates;
  };

  /**
   * 与 feed-roll-history-btn.js 锁步的下方瀑布流快照历史栈。
   * 每个槽位保存该页展示过的下方卡片引用数组（节点始终留在 DOM 中，靠 class 切换显隐）。
   */
  const createBelowFeedHistory = () => {
    const entries = [];
    let viewingIndex = -1;

    const alignLength = targetLength => {
      if (!Number.isInteger(targetLength) || targetLength < 0) return;
      while (entries.length > targetLength) {
        entries.shift();
      }
      while (entries.length < targetLength) {
        entries.unshift([]);
      }
    };

    const recordBeforeRoll = (currentCards, meta) => {
      const snapshot = Array.isArray(currentCards) ? [...currentCards] : [];
      if (!meta || !meta.saved) {
        viewingIndex = -1;
        return;
      }

      if (meta.prevIndex < entries.length) {
        entries[meta.prevIndex] = snapshot;
        entries.splice(meta.prevIndex + 1);
      } else {
        entries.push(snapshot);
        if (meta.trimmed > 0) {
          entries.splice(0, meta.trimmed);
        }
      }
      alignLength(meta.length);
      viewingIndex = -1;
    };

    const resolveRestore = (currentCards, detail) => {
      if (!detail || !Number.isInteger(detail.index)) return null;
      if (detail.savedCurrent) {
        entries.push(Array.isArray(currentCards) ? [...currentCards] : []);
        if (detail.trimmed > 0) {
          entries.splice(0, detail.trimmed);
        }
      }
      alignLength(detail.length);
      const safeIndex = Math.max(0, Math.min(detail.index, entries.length - 1));
      viewingIndex = safeIndex;
      return {
        cards: entries[safeIndex] || [],
        isHistoryView: safeIndex < entries.length - 1,
        index: safeIndex,
        length: entries.length,
      };
    };

    const appendToLatest = card => {
      if (entries.length === 0) return;
      const latest = entries[entries.length - 1];
      if (!latest.includes(card)) latest.push(card);
    };

    const getLatest = () => (entries.length > 0 ? entries[entries.length - 1] : null);
    const isViewingHistory = () => viewingIndex >= 0 && viewingIndex < entries.length - 1;
    const reset = () => {
      entries.splice(0);
      viewingIndex = -1;
    };

    return {
      recordBeforeRoll,
      resolveRestore,
      appendToLatest,
      getLatest,
      isViewingHistory,
      reset,
      _entries: entries,
    };
  };

  const api = {
    ROLLED_OUT_CLASS,
    isHomePageLocation,
    isBelowFoldFeedCard,
    extractVideoKey,
    collectDuplicateBelowCards,
    createBelowFeedHistory,
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  globalScope.BiliPlusFeedRollRefreshAll = api;

  const documentObject = globalScope.document;
  const storage = globalScope.chrome?.storage;
  if (!documentObject?.documentElement || !storage?.sync) {
    return;
  }

  const belowHistory = createBelowFeedHistory();
  let configured = false;
  let enabled = false;
  let routeMonitor = null;
  let rollGeneration = 0;
  let pulseTimer = null;
  let dedupeTimer = null;
  let gridObserver = null;
  let historyGuardObserver = null;
  let activeRefresh = null;

  const getHomeGrid = () => documentObject.querySelector(HOME_GRID_SELECTOR);

  const getVisibleBelowCards = grid => {
    if (!grid) return [];
    const cards = [];
    for (const child of grid.children) {
      if (!isBelowFoldFeedCard(child)) continue;
      if (child.classList.contains(ROLLED_OUT_CLASS)) continue;
      cards.push(child);
    }
    return cards;
  };

  const clearAnchorPulse = () => {
    for (const anchor of documentObject.querySelectorAll('.load-more-anchor')) {
      anchor.classList.remove(ANCHOR_PULSE_CLASS);
      anchor.style.removeProperty(ANCHOR_OFFSET_VAR);
    }
  };

  const stopHistoryGuard = () => {
    historyGuardObserver?.disconnect();
    historyGuardObserver = null;
  };

  const startHistoryGuard = grid => {
    stopHistoryGuard();
    if (!grid) return;
    historyGuardObserver = new MutationObserver(mutations => {
      if (!enabled || !belowHistory.isViewingHistory()) {
        stopHistoryGuard();
        return;
      }
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!isBelowFoldFeedCard(node)) continue;
          node.classList.add(ROLLED_OUT_CLASS);
          belowHistory.appendToLatest(node);
        }
      }
    });
    historyGuardObserver.observe(grid, { childList: true });
  };

  const stopRefreshLoop = () => {
    clearTimeout(pulseTimer);
    pulseTimer = null;
    clearTimeout(dedupeTimer);
    dedupeTimer = null;
    gridObserver?.disconnect();
    gridObserver = null;
    activeRefresh = null;
    clearAnchorPulse();
  };

  const showBelowCardsSnapshot = (grid, targetCards) => {
    if (!grid) return;
    const targetSet = new Set(targetCards || []);
    for (const child of grid.children) {
      if (!isBelowFoldFeedCard(child)) continue;
      const shouldHide = !targetSet.has(child);
      if (child.classList.contains(ROLLED_OUT_CLASS) !== shouldHide) {
        child.classList.toggle(ROLLED_OUT_CLASS, shouldHide);
      }
    }
  };

  const restoreRolledCards = () => {
    stopRefreshLoop();
    stopHistoryGuard();
    belowHistory.reset();
    for (const element of documentObject.querySelectorAll(`.${ROLLED_OUT_CLASS}`)) {
      element.classList.remove(ROLLED_OUT_CLASS);
    }
  };

  const countVisibleBelowCards = grid => {
    if (!grid) return 0;
    let count = 0;
    for (const child of grid.children) {
      if (!isBelowFoldFeedCard(child)) continue;
      if (child.classList.contains(ROLLED_OUT_CLASS)) continue;
      if (
        child.classList.contains('biliplus-filtered-ad-content') ||
        child.classList.contains('biliplus-filtered-live-content')
      ) {
        continue;
      }
      count += 1;
    }
    return count;
  };

  const dedupeNewBelowCards = () => {
    const grid = getHomeGrid();
    if (!grid || !enabled || belowHistory.isViewingHistory()) return;

    const topCards = [];
    const belowCards = [];
    for (const child of grid.children) {
      if (child.classList.contains(ROLLED_OUT_CLASS)) continue;
      if (child.classList.contains('feed-card')) {
        topCards.push(child);
      } else if (isBelowFoldFeedCard(child)) {
        belowCards.push(child);
      }
    }

    for (const dup of collectDuplicateBelowCards(topCards, belowCards)) {
      dup.classList.add(ROLLED_OUT_CLASS);
    }
  };

  const scheduleDedupe = generation => {
    clearTimeout(dedupeTimer);
    dedupeTimer = setTimeout(() => {
      dedupeTimer = null;
      if (generation !== rollGeneration || !enabled) return;
      dedupeNewBelowCards();
    }, DEDUPE_DELAY_MS);
  };

  const finishRefresh = generation => {
    if (generation !== rollGeneration) return;
    clearTimeout(pulseTimer);
    pulseTimer = null;
    gridObserver?.disconnect();
    gridObserver = null;
    activeRefresh = null;
    clearAnchorPulse();
    scheduleDedupe(generation);
  };

  const pulseLoadMoreAnchor = generation => {
    if (!enabled || generation !== rollGeneration || !activeRefresh) return;

    const grid = getHomeGrid();
    const anchor = documentObject.querySelector('.load-more-anchor');
    if (!grid || !anchor) {
      finishRefresh(generation);
      return;
    }

    const addedNodes = grid.children.length - activeRefresh.baselineCount;
    const visibleBelow = countVisibleBelowCards(grid);
    if (addedNodes > 0 && visibleBelow >= 6) {
      finishRefresh(generation);
      return;
    }

    if (activeRefresh.attempts >= MAX_PULSE_ATTEMPTS) {
      finishRefresh(generation);
      return;
    }

    activeRefresh.attempts += 1;

    const pullIntoViewport = () => {
      if (!enabled || generation !== rollGeneration || !anchor.isConnected) return;
      const rect = anchor.getBoundingClientRect();
      const safeBottom = Math.max(120, globalScope.innerHeight - 120);
      const offset = Math.min(0, safeBottom - rect.bottom);
      anchor.style.setProperty(ANCHOR_OFFSET_VAR, `${offset}px`);
      anchor.classList.add(ANCHOR_PULSE_CLASS);
      globalScope.dispatchEvent(new Event('scroll'));

      clearTimeout(pulseTimer);
      pulseTimer = setTimeout(() => {
        pulseTimer = null;
        pulseLoadMoreAnchor(generation);
      }, PULSE_INTERVAL_MS);
    };

    // 若锚点已在视口内，先短暂移出视口再拉回，确保 IntersectionObserver 触发进入事件。
    if (anchor.classList.contains(ANCHOR_PULSE_CLASS)) {
      anchor.classList.remove(ANCHOR_PULSE_CLASS);
      anchor.style.removeProperty(ANCHOR_OFFSET_VAR);
      globalScope.requestAnimationFrame(() => {
        globalScope.requestAnimationFrame(pullIntoViewport);
      });
    } else if (activeRefresh.attempts > 1) {
      const rect = anchor.getBoundingClientRect();
      const pushOutOffset = Math.max(240, globalScope.innerHeight - rect.top + 120);
      anchor.style.setProperty(ANCHOR_OFFSET_VAR, `${pushOutOffset}px`);
      anchor.classList.add(ANCHOR_PULSE_CLASS);
      globalScope.requestAnimationFrame(() => {
        globalScope.requestAnimationFrame(() => {
          anchor.classList.remove(ANCHOR_PULSE_CLASS);
          anchor.style.removeProperty(ANCHOR_OFFSET_VAR);
          globalScope.requestAnimationFrame(pullIntoViewport);
        });
      });
    } else {
      pullIntoViewport();
    }
  };

  const refreshBelowFoldFeed = () => {
    const grid = getHomeGrid();
    if (!grid) return;

    const belowCards = getVisibleBelowCards(grid);
    const hasPreviousRolled = Boolean(grid.querySelector(`.${ROLLED_OUT_CLASS}`));
    if (belowCards.length === 0 && !hasPreviousRolled) return;

    stopRefreshLoop();
    stopHistoryGuard();
    const generation = ++rollGeneration;

    for (const card of belowCards) {
      card.classList.add(ROLLED_OUT_CLASS);
    }

    activeRefresh = {
      baselineCount: grid.children.length,
      attempts: 0,
    };

    gridObserver = new MutationObserver(() => {
      if (generation !== rollGeneration || !activeRefresh) return;
      if (
        grid.children.length > activeRefresh.baselineCount &&
        countVisibleBelowCards(grid) >= 6
      ) {
        finishRefresh(generation);
      }
    });
    gridObserver.observe(grid, { childList: true });

    // 错开 180ms 再拉取下方瀑布流，避免与原生换一换接口并发撞车返回重复视频。
    pulseTimer = setTimeout(() => {
      pulseTimer = null;
      pulseLoadMoreAnchor(generation);
    }, INITIAL_STAGGER_MS);
  };

  const syncRouteState = () => {
    const nextEnabled =
      configured &&
      (globalScope.__BILIPLUS_BROWSER_TEST__ === true ||
        isHomePageLocation(globalScope.location));
    const changed = nextEnabled !== enabled;
    enabled = nextEnabled;

    if (!enabled && changed) {
      restoreRolledCards();
    }
  };

  const updateRouteMonitor = () => {
    if (configured && !routeMonitor) {
      routeMonitor = setInterval(syncRouteState, 1000);
    } else if (!configured && routeMonitor) {
      clearInterval(routeMonitor);
      routeMonitor = null;
    }
  };

  const applyStorage = values => {
    configured = Boolean(
      values['biliplus-enable'] && values['feed-roll-refresh-all']
    );
    updateRouteMonitor();
    syncRouteState();
  };

  storage.sync.get(STORAGE_KEYS, applyStorage);

  storage.onChanged?.addListener((changes, areaName) => {
    if (
      areaName === 'sync' &&
      STORAGE_KEYS.some(key => Object.prototype.hasOwnProperty.call(changes, key))
    ) {
      storage.sync.get(STORAGE_KEYS, applyStorage);
    }
  });

  // 与 feed-roll-history-btn.js 同步：在点击换一换隐藏卡片前先记录当前页下方卡片
  documentObject.addEventListener('biliplus:feed-before-roll', event => {
    if (!enabled) return;
    const grid = getHomeGrid();
    stopHistoryGuard();
    belowHistory.recordBeforeRoll(getVisibleBelowCards(grid), event.detail);
  });

  // 与 feed-roll-history-btn.js 同步：点击回退/前进时一并还原该页的下方瀑布流卡片
  documentObject.addEventListener('biliplus:feed-history-restored', event => {
    if (!enabled) return;
    const detail = event.detail;
    if (!detail || detail.action === 'restore-native') return;

    const grid = getHomeGrid();
    if (!grid) return;

    stopRefreshLoop();
    rollGeneration += 1;

    const resolved = belowHistory.resolveRestore(getVisibleBelowCards(grid), detail);
    if (!resolved) return;

    showBelowCardsSnapshot(grid, resolved.cards);
    if (resolved.isHistoryView) {
      startHistoryGuard(grid);
    } else {
      stopHistoryGuard();
    }
  });

  documentObject.addEventListener('biliplus:feed-history-reset', () => {
    stopHistoryGuard();
    const latest = belowHistory.getLatest();
    if (enabled && latest && belowHistory.isViewingHistory()) {
      showBelowCardsSnapshot(getHomeGrid(), latest);
    }
    belowHistory.reset();
  });

  documentObject.addEventListener(
    'click',
    event => {
      if (!enabled || !(event.target instanceof Element)) return;
      const rollBtn = event.target.closest(ROLL_BUTTON_SELECTOR);
      if (!rollBtn) return;
      // 忽略插件自带的历史后退/前进按钮
      if (
        rollBtn.id === 'feed-roll-back-btn' ||
        rollBtn.id === 'feed-roll-next-btn'
      ) {
        return;
      }
      refreshBelowFoldFeed();
    },
    true
  );

  globalScope.addEventListener('popstate', syncRouteState);
  globalScope.addEventListener('pageshow', syncRouteState);
})(typeof globalThis === 'undefined' ? this : globalThis);
