import Article from '../models/Article.js';
import Comment from '../models/Comment.js';
import Vote from '../models/Vote.js';
import { computeChartsVisible, computeResultsVisible } from './pollVisibility.js';

/**
 * Enrich populated article documents with active comment counts,
 * poll option vote statistics, and the authenticated user's vote choice.
 */
export async function enrichArticlesWithPollStats(articles, userId = null) {
  if (!articles || articles.length === 0) return [];

  const articleIds = articles.map((a) => a._id);
  const pollIds = [...new Set(articles.map((a) => a.pollId?._id).filter(Boolean))];

  const [commentAgg, voteAgg, userVotes, pollArticleAgg] = await Promise.all([
    articleIds.length > 0
      ? Comment.aggregate([
          { $match: { articleId: { $in: articleIds }, moderationStatus: 'active' } },
          { $group: { _id: '$articleId', count: { $sum: 1 } } },
        ])
      : Promise.resolve([]),
    pollIds.length > 0
      ? Vote.aggregate([
          { $match: { pollId: { $in: pollIds } } },
          { $group: { _id: { pollId: '$pollId', optionId: '$optionId' }, count: { $sum: 1 } } },
        ])
      : Promise.resolve([]),
    userId && pollIds.length > 0
      ? Vote.find({ pollId: { $in: pollIds }, userId })
          .select('pollId optionId')
          .lean()
      : Promise.resolve([]),
    pollIds.length > 0
      ? Article.aggregate([
          { $match: { pollId: { $in: pollIds }, status: 'Published' } },
          { $group: { _id: '$pollId', count: { $sum: 1 } } },
        ])
      : Promise.resolve([]),
  ]);

  const commentCountMap = new Map(commentAgg.map((c) => [String(c._id), c.count]));
  const pollArticleCountMap = new Map(pollArticleAgg.map((p) => [String(p._id), p.count]));
  const pollVotesMap = new Map();
  for (const v of voteAgg) {
    const pid = String(v._id.pollId);
    if (!pollVotesMap.has(pid)) pollVotesMap.set(pid, new Map());
    pollVotesMap.get(pid).set(String(v._id.optionId), v.count);
  }
  const userVoteMap = new Map(userVotes.map((v) => [String(v.pollId), String(v.optionId)]));

  return articles.map((art) => {
    const commentCount = commentCountMap.get(String(art._id)) || 0;
    if (!art.pollId) return { ...art, commentCount };

    const pid = String(art.pollId._id);
    const optCounts = pollVotesMap.get(pid) || new Map();
    let totalVotes = 0;
    for (const c of optCounts.values()) totalVotes += c;

    const resultsVisible = computeResultsVisible(art.pollId, false);
    const chartsVisible = computeChartsVisible(art.pollId, totalVotes, false);
    const userVoteOptionId = userVoteMap.get(pid) || null;
    const revealMode = art.pollId.correctAnswerConfig?.revealMode || 'none';
    const isPredictionPoll =
      revealMode !== 'none' || Boolean(art.pollId.correctAnswerConfig?.correctOptionId);
    const revealAt = art.pollId.correctAnswerConfig?.revealAt
      ? new Date(art.pollId.correctAnswerConfig.revealAt)
      : null;
    const isAnswerRevealed =
      (revealMode === 'immediate' && Boolean(userVoteOptionId)) ||
      (revealMode === 'scheduled' && Boolean(revealAt && new Date() >= revealAt));

    const correctAnswerConfig = isAnswerRevealed
      ? art.pollId.correctAnswerConfig
      : {
          revealMode,
          revealAt: art.pollId.correctAnswerConfig?.revealAt || null,
          correctOptionId: null,
        };

    const optionsWithStats = (art.pollId.options || []).map((opt) => {
      const count = optCounts.get(String(opt._id)) || 0;
      const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
      return chartsVisible ? { ...opt, votes: count, percentage: pct } : opt;
    });

    return {
      ...art,
      commentCount,
      pollArticleCount: pollArticleCountMap.get(pid) || 1,
      pollId: {
        ...art.pollId,
        options: optionsWithStats,
        correctAnswerConfig,
        isPredictionPoll,
        isAnswerRevealed,
        totalVotes: chartsVisible ? totalVotes : null,
        resultsVisible,
        resultsHidden: !resultsVisible,
        chartsVisible,
        chartsHidden: !chartsVisible,
        userVoteOptionId,
        linkedArticleCount: pollArticleCountMap.get(pid) || 1,
      },
    };
  });
}
