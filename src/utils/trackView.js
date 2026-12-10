import ViewEvent from '../models/ViewEvent.js';

/**
 * Record a timestamped view event for analytics (articles, polls, events).
 * Never throws so public page responses are never blocked by telemetry errors.
 */
export async function recordViewEvent({ entityType, entityId, categoryId = null, user = null }) {
  try {
    if (!entityType || !entityId) return;
    await ViewEvent.create({
      entityType,
      entityId,
      categoryId: categoryId || null,
      userId: user?._id || null,
      location: user?.location ? String(user.location).trim() : '',
      ageGroup: user?.ageGroup ? String(user.ageGroup).trim() : '',
      gender: user?.gender ? String(user.gender).trim() : '',
    });
  } catch {
    // Non-fatal analytics tracking failure
  }
}
