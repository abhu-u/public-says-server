/**
 * Shared helpers for poll results timing & chart visibility rules.
 */

export function getResultsVisibilityMode(poll) {
  const mode = poll?.votingSettings?.resultsVisibility;
  if (
    mode === 'immediate' ||
    mode === 'after_close' ||
    mode === 'scheduled' ||
    mode === 'never'
  ) {
    return mode;
  }
  return poll?.votingSettings?.showResultsImmediately === false
    ? 'after_close'
    : 'immediate';
}

export function isPollClosedNow(poll) {
  if (!poll) return false;
  if (poll.status && poll.status !== 'Active') return true;
  if (poll.votingSettings?.closesAt) {
    return new Date() >= new Date(poll.votingSettings.closesAt);
  }
  return false;
}

export function computeResultsVisible(poll, isAdmin = false) {
  if (isAdmin) return true;
  const mode = getResultsVisibilityMode(poll);
  if (mode === 'never') return false;
  if (mode === 'immediate') return true;
  if (mode === 'after_close') return isPollClosedNow(poll);
  if (mode === 'scheduled') {
    const visibleAt = poll?.votingSettings?.resultsVisibleAt;
    return Boolean(visibleAt && new Date() >= new Date(visibleAt));
  }
  return true;
}

export function computeChartsVisible(poll, totalVotes, isAdmin = false) {
  if (isAdmin) return true;
  if (!computeResultsVisible(poll, false)) return false;
  if (poll?.votingSettings?.chartsDisabled) return false;
  const min = poll?.votingSettings?.minVotesToShowCharts;
  if (min === null || min === undefined || min === 0) return true;
  return totalVotes >= min;
}

export function computeAnswerRevealed(poll, hasVoted = false, isAdmin = false) {
  if (!poll) return false;
  const mode = poll.correctAnswerConfig?.revealMode || 'none';
  const hasCorrect = Boolean(poll.correctAnswerConfig?.correctOptionId);
  if (!hasCorrect || mode === 'none') return false;
  if (isAdmin) return true;

  const closed = isPollClosedNow(poll);
  const resultsVisible = computeResultsVisible(poll, false);
  if (!resultsVisible) return false;

  if (mode === 'immediate') {
    return Boolean(hasVoted) || closed;
  }
  if (mode === 'scheduled') {
    const revealAt = poll.correctAnswerConfig?.revealAt
      ? new Date(poll.correctAnswerConfig.revealAt)
      : null;
    return Boolean(revealAt && new Date() >= revealAt);
  }
  return false;
}
