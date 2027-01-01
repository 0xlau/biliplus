/**
 * Bilibili content filtering shared helpers and runtime.
 *
 * The matcher deliberately relies on structural signals (card classes, link
 * destinations, scoped badges and data attributes) instead of scanning titles.
 * This avoids hiding ordinary videos whose titles merely mention "直播" or
 * "广告".
 */
(function initHomeContentFilter(globalScope) {
  const CARD_SELECTOR = [
    '.feed-card',
    '.bili-live-card',
    '.floor-single-card',
    '.video-page-card-small',
    '.video-page-card',
    '.recommend-list-v1 .video-page-card-small',
    '.bili-video-card__wrap.__scale-wrap',
    '.bili-video-card',
  ].join(',');

  const CARD_ROOT_SELECTORS = [
    '.feed-card',
    '.bili-live-card',
    '.floor-single-card',
    '.video-page-card-small',
    '.video-page-card',
    '.bili-video-card__wrap.__scale-wrap',
    '.bili-video-card',
  ];

  const HOME_GRID_SELECTOR =
    '.recommended-container_floor-aside .container';

  // 隐藏卡片时需要提升到“网格直接子元素”的布局容器，否则会留下空格子。
  // 搜索页的卡片外面包了一层 .col_3 栅格列。
  const LAYOUT_GRID_SELECTORS = [
    HOME_GRID_SELECTOR,
    '.search-page .video-list',
    '.search-content .video-list',
    '.video-list.row',
  ];

  const BADGE_SELECTOR = [
    '.bili-video-card__info--ad',
    '.bili-video-card__info--creative-ad',
    '.bili-video-card__info--badge',
    '.bili-video-card__badge',
    '.bili-video-card__info--reason',
    '.bili-video-card__stats--text',
    '.rcmd-tag',
    '.vui_tag',
    '.badge-text',
    '.ad-tag',
    '.live-tag',
  ].join(',');

  // 只有广告位才会出现的结构标记（2027-01 实测：首页信息流、搜索结果、视频页右栏）。
  const AD_MARKER_SELECTOR = [
    '.bili-video-card__info--ad',
    '.bili-video-card__info--creative-ad',
    '.bili-video-card__stats--ad',
    '.ad-report',
    '.ad-card',
    '.adcard',
    '.cm-card',
    '.is-ad',
    '[data-ad-report]',
    '[data-is-ad="true"]',
  ].join(',');

  const LIVE_MARKER_SELECTOR = [
    '.bili-live-card',
    '.live-card',
    '[data-room-id]',
    '[data-roomid]',
    '[room-id]',
  ].join(',');

  const normalizeText = value =>
    String(value || '')
      .replace(/\s+/g, ' ')
      .trim();

  const isLiveHref = href =>
    /^(?:https?:)?\/\/live\.bilibili\.com(?:[/:?#]|$)/i.test(
      String(href || '').trim()
    );

  // B 站所有商业广告点击都经过 cm.bilibili.com 计费跳转，这是最可靠的信号。
  const isAdHref = href =>
    /^(?:https?:)?\/\/(?:cm|ad)\.bilibili\.com(?:[/:?#]|$)/i.test(
      String(href || '').trim()
    );

  const isLiveBadgeText = text =>
    /^(?:正在)?直播(?:中)?$|^LIVE$/i.test(normalizeText(text));

  const isAdBadgeText = text =>
    /^(?:广告|推广|商业推广|创作推广|赞助|AD)$/i.test(normalizeText(text));

  const hasLiveClassName = classNames =>
    /(?:^|\s)(?:bili-)?live-card(?:\s|$)/i.test(String(classNames || ''));

  const hasAdClassName = classNames =>
    /(?:^|\s)(?:ad-card|adcard|cm-card|is-ad)(?:\s|$)/i.test(
      String(classNames || '')
    );

  const classifySignals = signals => {
    const safeSignals = signals || {};
    const hrefs = Array.isArray(safeSignals.hrefs) ? safeSignals.hrefs : [];
    const badgeTexts = Array.isArray(safeSignals.badgeTexts)
      ? safeSignals.badgeTexts
      : [];

    return {
      live:
        Boolean(safeSignals.hasLiveMarker) ||
        hasLiveClassName(safeSignals.classNames) ||
        hrefs.some(isLiveHref) ||
        badgeTexts.some(isLiveBadgeText),
      ad:
        Boolean(safeSignals.hasAdMarker) ||
        hasAdClassName(safeSignals.classNames) ||
        hrefs.some(isAdHref) ||
        badgeTexts.some(isAdBadgeText),
    };
  };

  const safeMatches = (element, selector) =>
    Boolean(
      element &&
        typeof element.matches === 'function' &&
        element.matches(selector)
    );

  const safeClosest = (element, selector) => {
    if (!element || typeof element.closest !== 'function') {
      return null;
    }
    return element.closest(selector);
  };

  const findCardRoot = element => {
    for (const selector of CARD_ROOT_SELECTORS) {
      const card = safeClosest(element, selector);
      if (card) {
        return card;
      }
    }
    return null;
  };

  /**
   * Bilibili occasionally wraps a feed card in an otherwise classless grid
   * item. Hiding the inner card leaves that grid item behind, so CSS Grid
   * still reserves an empty slot. Promote homepage cards to the direct grid
   * child while keeping sidebar cards scoped to their own card root.
   */
  const findLayoutCardRoot = card => {
    if (!card || typeof card.closest !== 'function') {
      return card || null;
    }
    let grid = null;
    for (const selector of LAYOUT_GRID_SELECTORS) {
      grid = card.closest(selector);
      if (grid) break;
    }
    if (!grid) {
      return card;
    }

    let layoutRoot = card;
    while (layoutRoot.parentElement && layoutRoot.parentElement !== grid) {
      layoutRoot = layoutRoot.parentElement;
    }
    return layoutRoot.parentElement === grid ? layoutRoot : card;
  };

  const extractCardSignals = card => {
    if (!card || typeof card.querySelectorAll !== 'function') {
      return {};
    }

    const linkElements = card.querySelectorAll('a[href], [data-target-url]');
    const badgeElements = card.querySelectorAll(BADGE_SELECTOR);

    return {
      classNames:
        typeof card.className === 'string'
          ? card.className
          : card.getAttribute?.('class') || '',
      hrefs: Array.from(linkElements, element =>
        element.getAttribute('href') ||
        element.getAttribute('data-target-url') ||
        ''
      ),
      badgeTexts: Array.from(
        badgeElements,
        element => element.textContent || ''
      ),
      hasAdMarker:
        safeMatches(card, AD_MARKER_SELECTOR) ||
        Boolean(card.querySelector(AD_MARKER_SELECTOR)),
      hasLiveMarker:
        safeMatches(card, LIVE_MARKER_SELECTOR) ||
        Boolean(card.querySelector(LIVE_MARKER_SELECTOR)),
    };
  };

  const classifyCard = card => classifySignals(extractCardSignals(card));

  const collectCards = root => {
    const cards = new Set();
    if (!root) {
      return cards;
    }

    const element = root.nodeType === 1 ? root : root.parentElement;
    if (!element) {
      return cards;
    }

    if (safeMatches(element, CARD_SELECTOR)) {
      cards.add(findCardRoot(element) || element);
    } else {
      const parentCard = findCardRoot(element);
      if (parentCard) {
        cards.add(parentCard);
      }
    }

    if (typeof element.querySelectorAll === 'function') {
      for (const candidate of element.querySelectorAll(CARD_SELECTOR)) {
        cards.add(findCardRoot(candidate) || candidate);
      }
    }

    return cards;
  };

  const api = {
    CARD_SELECTOR,
    normalizeText,
    isLiveHref,
    isAdHref,
    isLiveBadgeText,
    isAdBadgeText,
    classifySignals,
    classifyCard,
    collectCards,
    findCardRoot,
    findLayoutCardRoot,
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  globalScope.BiliPlusHomeContentFilter = api;

  const storage = globalScope.chrome?.storage;
  const documentObject = globalScope.document;
  if (!storage?.sync || !documentObject?.documentElement) {
    return;
  }

  const STORAGE_KEYS = [
    'biliplus-enable',
    'hide-live-content',
    'hide-ad-content',
  ];
  const state = {
    enabled: false,
    hideLive: false,
    hideAds: false,
  };
  let observer;
  let scanScheduled = false;
  const pendingRoots = new Set();

  const updateRootAttributes = () => {
    const root = documentObject.documentElement;
    root.toggleAttribute(
      'biliplus-hide-live-content',
      state.enabled && state.hideLive
    );
    root.toggleAttribute(
      'biliplus-hide-ad-content',
      state.enabled && state.hideAds
    );
  };

  const applyCardState = card => {
    const classification = classifyCard(card);
    const hideAsLive = state.enabled && state.hideLive && classification.live;
    const hideAsAd = state.enabled && state.hideAds && classification.ad;

    const layoutRoot = findLayoutCardRoot(card) || card;
    if (layoutRoot !== card) {
      if (card.classList.contains('biliplus-filtered-live-content')) {
        card.classList.remove('biliplus-filtered-live-content');
      }
      if (card.classList.contains('biliplus-filtered-ad-content')) {
        card.classList.remove('biliplus-filtered-ad-content');
      }
      if (card.hasAttribute('data-biliplus-filter-reason')) {
        card.removeAttribute('data-biliplus-filter-reason');
      }
    }

    if (
      layoutRoot.classList.contains('biliplus-filtered-live-content') !==
      hideAsLive
    ) {
      layoutRoot.classList.toggle('biliplus-filtered-live-content', hideAsLive);
    }
    if (
      layoutRoot.classList.contains('biliplus-filtered-ad-content') !== hideAsAd
    ) {
      layoutRoot.classList.toggle('biliplus-filtered-ad-content', hideAsAd);
    }

    if (hideAsLive || hideAsAd) {
      const reason = [hideAsLive ? 'live' : '', hideAsAd ? 'ad' : '']
        .filter(Boolean)
        .join(' ');
      if (layoutRoot.getAttribute('data-biliplus-filter-reason') !== reason) {
        layoutRoot.setAttribute('data-biliplus-filter-reason', reason);
      }
    } else if (layoutRoot.hasAttribute('data-biliplus-filter-reason')) {
      layoutRoot.removeAttribute('data-biliplus-filter-reason');
    }
  };

  const scanRoot = root => {
    for (const card of collectCards(root)) {
      applyCardState(card);
    }
  };

  /**
   * 首页轮播图广告：轮播靠 translate 百分比定位，删除/隐藏某一帧会错位，
   * 所以只把广告帧做成透明占位，并在它成为当前帧时按用户浏览方向自动跳过。
   */
  const carousel = {
    direction: 'next',
    lastSkipAt: 0,
    consecutiveSkips: 0,
    arrowsBound: new WeakSet(),
  };

  const isCarouselAdSlide = slide =>
    Array.from(
      slide.querySelectorAll('a[href], [data-target-url]'),
      element =>
        element.getAttribute('href') ||
        element.getAttribute('data-target-url') ||
        ''
    ).some(isAdHref) || Boolean(slide.querySelector(AD_MARKER_SELECTOR));

  const clearCarouselMarks = () => {
    for (const element of documentObject.querySelectorAll(
      '[data-biliplus-carousel-ad], [data-biliplus-carousel-on-ad]'
    )) {
      element.removeAttribute('data-biliplus-carousel-ad');
      element.removeAttribute('data-biliplus-carousel-on-ad');
    }
  };

  const syncCarousel = () => {
    const active = state.enabled && state.hideAds;
    const swipe = documentObject.querySelector('.recommended-swipe');
    if (!active || !swipe) {
      return;
    }

    const slides = Array.from(swipe.querySelectorAll('.vui_carousel__slide'));
    if (slides.length === 0) {
      return;
    }

    const adIndexes = new Set();
    let realSlides = 0;
    for (const slide of slides) {
      const isAd = isCarouselAdSlide(slide);
      if (slide.hasAttribute('data-biliplus-carousel-ad') !== isAd) {
        slide.toggleAttribute('data-biliplus-carousel-ad', isAd);
      }
      const index = slide.querySelector('.carousel-area')?.getAttribute('data-index');
      if (index !== null && index !== undefined) {
        realSlides = Math.max(realSlides, Number(index) + 1);
        if (isAd) adIndexes.add(Number(index));
      }
    }

    const dots = swipe.querySelectorAll('.carousel-dots-dot');
    dots.forEach((dot, index) => {
      const isAd = adIndexes.has(index);
      if (dot.hasAttribute('data-biliplus-carousel-ad') !== isAd) {
        dot.toggleAttribute('data-biliplus-carousel-ad', isAd);
      }
    });

    const arrows = swipe.querySelectorAll('.carousel-arrows button');
    arrows.forEach((button, index) => {
      if (carousel.arrowsBound.has(button)) return;
      carousel.arrowsBound.add(button);
      button.addEventListener('click', event => {
        if (event.isTrusted) carousel.direction = index === 0 ? 'prev' : 'next';
      });
    });

    const current = swipe.querySelector('.vui_carousel__slide--current');
    const onAd = Boolean(current?.hasAttribute('data-biliplus-carousel-ad'));
    swipe.toggleAttribute('data-biliplus-carousel-on-ad', onAd);
    if (!onAd) {
      carousel.consecutiveSkips = 0;
      return;
    }

    // 全部都是广告时不再跳转，避免死循环。
    if (adIndexes.size >= realSlides || carousel.consecutiveSkips > realSlides + 1) {
      return;
    }
    const now = Date.now();
    if (now - carousel.lastSkipAt < 250) {
      setTimeout(syncCarousel, 260);
      return;
    }
    const button = arrows[carousel.direction === 'prev' ? 0 : arrows.length - 1];
    if (!button) return;
    carousel.lastSkipAt = now;
    carousel.consecutiveSkips += 1;
    button.click();
  };

  let carouselTimer = null;
  const scheduleCarouselSync = () => {
    if (carouselTimer) return;
    carouselTimer = setTimeout(() => {
      carouselTimer = null;
      syncCarousel();
    }, 30);
  };

  const flushScans = () => {
    scanScheduled = false;
    const roots = Array.from(pendingRoots);
    pendingRoots.clear();
    for (const root of roots) {
      scanRoot(root);
    }
    scheduleCarouselSync();
  };

  const scheduleScan = root => {
    if (!root) {
      return;
    }
    pendingRoots.add(root);
    if (!scanScheduled) {
      scanScheduled = true;
      queueMicrotask(flushScans);
    }
  };

  const startObserver = () => {
    if (observer) {
      return;
    }
    observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList') {
          for (const addedNode of mutation.addedNodes) {
            scheduleScan(addedNode);
          }
          if (mutation.addedNodes.length === 0) {
            scheduleScan(mutation.target);
          }
        } else {
          scheduleScan(mutation.target);
        }
      }
    });
    observer.observe(documentObject.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'class',
        'href',
        'data-target-url',
        'data-ad-report',
        'data-is-ad',
        'data-room-id',
        'data-roomid',
        'room-id',
      ],
    });
  };

  const stopObserverAndClear = () => {
    observer?.disconnect();
    observer = undefined;
    pendingRoots.clear();
    clearCarouselMarks();

    for (const card of documentObject.querySelectorAll(
      '.biliplus-filtered-live-content, .biliplus-filtered-ad-content'
    )) {
      card.classList.remove(
        'biliplus-filtered-live-content',
        'biliplus-filtered-ad-content'
      );
      card.removeAttribute('data-biliplus-filter-reason');
    }
  };

  const applyStorageValues = values => {
    state.enabled = Boolean(values['biliplus-enable']);
    state.hideLive = Boolean(values['hide-live-content']);
    state.hideAds = Boolean(values['hide-ad-content']);
    updateRootAttributes();
    if (state.enabled && (state.hideLive || state.hideAds)) {
      scanRoot(documentObject.documentElement);
      startObserver();
      if (!state.hideAds) clearCarouselMarks();
      scheduleCarouselSync();
    } else {
      stopObserverAndClear();
    }
  };

  storage.sync.get(STORAGE_KEYS, applyStorageValues);

  storage.onChanged?.addListener((changes, areaName) => {
    if (areaName !== 'sync') {
      return;
    }

    let changed = false;
    for (const key of STORAGE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(changes, key)) {
        changed = true;
      }
    }
    if (!changed) {
      return;
    }

    storage.sync.get(STORAGE_KEYS, applyStorageValues);
  });
})(typeof globalThis === 'undefined' ? this : globalThis);
