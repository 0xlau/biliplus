const test = require('node:test');
const assert = require('node:assert/strict');

const feedHistory = require('../scripts/feed-roll-history-btn.js');
const refreshAll = require('../scripts/feed-roll-refresh-all.js');

const makeCard = (classes = [], hrefs = []) => ({
  nodeType: 1,
  classList: { contains: name => classes.includes(name) },
  querySelector: sel => (hrefs.length > 0 && sel.includes('video') ? {} : null),
  querySelectorAll: () => hrefs.map(href => ({ getAttribute: () => href })),
});

test('identifies below-fold feed cards without matching structural elements', () => {
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['bili-feed-card'])), true);
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['bili-video-card'])), true);
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['floor-single-card'])), true);
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['bili-live-card'])), true);

  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['recommended-swipe'])), false);
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['feed-card'])), false);
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['load-more-anchor'])), false);
  assert.equal(refreshAll.isBelowFoldFeedCard(makeCard(['feed-roll-btn'])), false);
});

test('deduplicates below-fold cards against visible top feed cards and self', () => {
  const top = [makeCard(['feed-card'], ['//www.bilibili.com/video/BV1AAA/?spm=1'])];
  const dupTop = makeCard(['bili-feed-card'], ['https://www.bilibili.com/video/BV1AAA']);
  const unique = makeCard(['bili-feed-card'], ['https://www.bilibili.com/video/BV1BBB']);
  const dupSelf = makeCard(['bili-feed-card'], ['//www.bilibili.com/video/BV1BBB']);

  assert.deepEqual(
    refreshAll.collectDuplicateBelowCards(top, [dupTop, unique, dupSelf]),
    [dupTop, dupSelf]
  );
});

test('below-fold history stays in lockstep across roll, back, next, branching and trimming', () => {
  const top = feedHistory.createFeedHistory(20);
  const below = refreshAll.createBelowFeedHistory();

  below.recordBeforeRoll(['B0'], top.saveBeforeRoll(['T0']));
  below.recordBeforeRoll(['B1'], top.saveBeforeRoll(['T1']));

  assert.deepEqual(top.back(['T2']), ['T1']);
  const back1 = below.resolveRestore(['B2'], top.getLastTransition());
  assert.deepEqual(back1.cards, ['B1']);
  assert.equal(back1.isHistoryView, true);

  assert.deepEqual(top.back(['T1']), ['T0']);
  const back0 = below.resolveRestore(['B1'], top.getLastTransition());
  assert.deepEqual(back0.cards, ['B0']);
  assert.equal(back0.isHistoryView, true);

  assert.deepEqual(top.next(), ['T1']);
  const next1 = below.resolveRestore(['B0'], top.getLastTransition());
  assert.deepEqual(next1.cards, ['B1']);
  assert.equal(next1.isHistoryView, true);

  // Branching from historical page P1 drops obsolete P2.
  below.recordBeforeRoll(['B1'], top.saveBeforeRoll(['T1']));
  assert.deepEqual(top.back(['T3']), ['T1']);
  assert.deepEqual(below.resolveRestore(['B3'], top.getLastTransition()).cards, ['B1']);
  assert.deepEqual(top.next(), ['T3']);
  const next3 = below.resolveRestore(['B1'], top.getLastTransition());
  assert.deepEqual(next3.cards, ['B3']);
  assert.equal(next3.isHistoryView, false);

  // Trimming when exceeding maxEntries stays aligned.
  const cappedTop = feedHistory.createFeedHistory(3);
  const cappedBelow = refreshAll.createBelowFeedHistory();
  for (let i = 0; i < 5; i += 1) {
    cappedBelow.recordBeforeRoll([`B${i}`], cappedTop.saveBeforeRoll([`T${i}`]));
  }
  assert.deepEqual(cappedTop.back(['T5']), ['T4']);
  assert.deepEqual(cappedBelow.resolveRestore(['B5'], cappedTop.getLastTransition()).cards, ['B4']);
  assert.deepEqual(cappedTop.back(['T4']), ['T3']);
  assert.deepEqual(cappedBelow.resolveRestore(['B4'], cappedTop.getLastTransition()).cards, ['B3']);
});
