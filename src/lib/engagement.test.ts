import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCounterDelta,
  getDisplayEngagementCounts,
  isLikelyReelSeoSlug,
  reconcileFetchedCommentCount,
  resolveCommentAuthorName,
  resolveReelDocId,
  validateCommentText,
} from './engagement.ts';

test('resolveReelDocId always prefers docId/id/paperId and avoids -explained SEO slugs', () => {
  assert.equal(
    resolveReelDocId({
      docId: '10_1038_abc123',
      id: 'quantum-cooling-explained',
      paperId: '10_1038_abc123',
      slug: 'quantum-cooling-explained',
    }),
    '10_1038_abc123'
  );

  assert.equal(
    resolveReelDocId({
      id: 'quantum-cooling-explained',
      paperId: '10_1038_abc123',
      slug: 'quantum-cooling-explained',
    }),
    '10_1038_abc123'
  );

  // If the actual doc.id legitimately equals id with no conflicting paperId/slug
  assert.equal(resolveReelDocId({ id: '10_1017_jfm_2026', paperId: '' }), '10_1017_jfm_2026');
  assert.equal(resolveReelDocId(null), '');

  assert.equal(isLikelyReelSeoSlug('quantum-cooling-explained', 'quantum-cooling-explained'), true);
  assert.equal(isLikelyReelSeoSlug('10_1017_jfm_2026', 'fluid-dynamics-explained'), false);
});

test('getDisplayEngagementCounts combines legacy likes, Firestore counts, and global overrides clamped at >= 0', () => {
  const reel = { id: 'r1', likes: 4, saveCount: 2, commentCount: 1 };
  assert.deepEqual(getDisplayEngagementCounts(reel), {
    likeCount: 4,
    saveCount: 2,
    commentCount: 1,
  });

  const overrides = {
    r1: { likeCount: 5, saveCount: -2, commentCount: 3 },
  };
  assert.deepEqual(getDisplayEngagementCounts(reel, overrides), {
    likeCount: 5,
    saveCount: 0,
    commentCount: 3,
  });

  assert.equal(applyCounterDelta(0, -1), 0);
  assert.equal(applyCounterDelta(0, 1), 1);
  assert.equal(applyCounterDelta(5, -1), 4);
});

test('validateCommentText enforces 1-1000 trimmed chars and resolveCommentAuthorName falls back cleanly', () => {
  assert.equal(validateCommentText('   ').valid, false);
  assert.equal(validateCommentText('x'.repeat(1001)).valid, false);
  assert.deepEqual(validateCommentText('  Great paper!  '), {
    valid: true,
    text: 'Great paper!',
  });

  assert.equal(reconcileFetchedCommentCount(5, 2), 5);
  assert.equal(reconcileFetchedCommentCount(2, 5), 5);

  assert.equal(
    resolveCommentAuthorName({ displayName: 'Ada Lovelace', email: 'ada@example.com' }, null),
    'Ada Lovelace'
  );
  assert.equal(
    resolveCommentAuthorName({ displayName: '', email: 'ada@example.com' }, null),
    'ada'
  );
  assert.equal(resolveCommentAuthorName(null, null), 'Researcher');
});
