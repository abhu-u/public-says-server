import express from 'express';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Article from '../models/Article.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';
import VoteEvent from '../models/VoteEvent.js';
import Event from '../models/Event.js';
import EventMarker from '../models/EventMarker.js';
import Comment from '../models/Comment.js';
import User from '../models/User.js';
import ViewEvent from '../models/ViewEvent.js';
import AbuseReport from '../models/AbuseReport.js';
import { requireAdmin } from '../utils/adminAuth.js';

const router = express.Router();

const AGE_GROUP_ORDER = ['18-24', '25-34', '35-44', '45+'];
const GENDER_ORDER = ['Female', 'Male', 'Other'];

function toDateKey(dt) {
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function parseDateBound(str, endOfDay = false) {
  if (!str) return null;
  const trimmed = String(str).trim();
  if (!trimmed) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : trimmed;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidId(val) {
  return Boolean(val && mongoose.isValidObjectId(val));
}

function extractPollEventIds(poll) {
  const set = new Set();
  for (const eid of poll.eventIds || []) {
    if (eid) set.add(String(eid._id || eid));
  }
  if (poll.eventId) set.add(String(poll.eventId._id || poll.eventId));
  return [...set];
}

function extractEventPollIds(ev) {
  const set = new Set();
  for (const pid of ev.pollIds || []) {
    if (pid) set.add(String(pid._id || pid));
  }
  if (ev.pollId) set.add(String(ev.pollId._id || ev.pollId));
  return [...set];
}

function buildDemographicSummary(records, getLabel, orderList = null) {
  const buckets = new Map();
  let knownCount = 0;

  for (const rec of records) {
    const raw = getLabel(rec);
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) continue;

    const key = orderList ? trimmed : trimmed.toLowerCase();
    if (!buckets.has(key)) {
      buckets.set(key, { label: trimmed, count: 0 });
    }
    buckets.get(key).count += 1;
    knownCount += 1;
  }

  const orderIdx = orderList ? new Map(orderList.map((v, i) => [v, i])) : null;
  const items = [...buckets.values()].map((b) => ({
    label: b.label,
    count: b.count,
    pct: knownCount > 0 ? Math.round((b.count / knownCount) * 100) : 0,
  }));

  items.sort((a, b) => {
    if (orderIdx) {
      const ia = orderIdx.has(a.label) ? orderIdx.get(a.label) : 999;
      const ib = orderIdx.has(b.label) ? orderIdx.get(b.label) : 999;
      if (ia !== ib) return ia - ib;
    }
    return b.count - a.count;
  });

  return { knownCount, totalRecords: records.length, items };
}

function buildAudienceSnapshot(userDocs) {
  return {
    total: userDocs.length,
    locations: buildDemographicSummary(userDocs, (u) => u.location),
    cities: buildDemographicSummary(userDocs, (u) => u.city),
    ageGroups: buildDemographicSummary(userDocs, (u) => u.ageGroup, AGE_GROUP_ORDER),
    genders: buildDemographicSummary(userDocs, (u) => u.gender, GENDER_ORDER),
  };
}

function computePercentDelta(current, previous) {
  if (previous === 0 && current === 0) return 0;
  if (previous === 0) return 100;
  return Math.round(((current - previous) / previous) * 100);
}

function buildDateRangeKeys(startDate, endDate) {
  const keys = [];
  const cursor = new Date(`${toDateKey(startDate)}T00:00:00.000Z`);
  const end = new Date(`${toDateKey(endDate)}T00:00:00.000Z`);
  let guard = 0;
  while (cursor <= end && guard < 366) {
    keys.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return keys;
}

function buildDailyBucketsAndCalendar({
  dateKeys,
  viewEvents,
  voteEvents,
  comments,
  markers,
  calendarMonth,
}) {
  const markersByDate = new Map();
  for (const m of markers) {
    const dk = toDateKey(m.markerDate);
    if (!dk) continue;
    if (!markersByDate.has(dk)) markersByDate.set(dk, []);
    markersByDate.get(dk).push({
      _id: String(m._id),
      title: m.title,
      description: m.description || '',
      markerDate: m.markerDate,
      color: m.color || 'red',
      targetType: m.targetType || 'multi',
    });
  }

  const dayMap = new Map();
  const ensureDay = (dk) => {
    if (!dayMap.has(dk)) {
      dayMap.set(dk, {
        date: dk,
        articleViews: 0,
        pollViews: 0,
        eventViews: 0,
        totalViews: 0,
        newVotes: 0,
        switches: 0,
        totalVotes: 0,
        comments: 0,
        activeActors: new Set(),
      });
    }
    return dayMap.get(dk);
  };

  for (const ve of viewEvents) {
    const dk = toDateKey(ve.createdAt);
    if (!dk) continue;
    const day = ensureDay(dk);
    if (ve.entityType === 'article') day.articleViews += 1;
    else if (ve.entityType === 'poll') day.pollViews += 1;
    else if (ve.entityType === 'event') day.eventViews += 1;
    day.totalViews += 1;
    if (ve.userId) day.activeActors.add(`u_${ve.userId}`);
  }

  for (const v of voteEvents) {
    const dk = toDateKey(v.createdAt);
    if (!dk) continue;
    const day = ensureDay(dk);
    if (v.isChange) day.switches += 1;
    else day.newVotes += 1;
    day.totalVotes += 1;
    if (v.userId) day.activeActors.add(`u_${v.userId}`);
  }

  for (const c of comments) {
    const dk = toDateKey(c.createdAt);
    if (!dk) continue;
    const day = ensureDay(dk);
    day.comments += 1;
    if (c.userId) day.activeActors.add(`u_${c.userId}`);
  }

  const timeline = [];
  let prevViews = null;
  let prevVotes = null;

  for (const dk of dateKeys) {
    const raw = dayMap.get(dk);
    const entry = {
      date: dk,
      articleViews: raw?.articleViews || 0,
      pollViews: raw?.pollViews || 0,
      eventViews: raw?.eventViews || 0,
      totalViews: raw?.totalViews || 0,
      newVotes: raw?.newVotes || 0,
      switches: raw?.switches || 0,
      totalVotes: raw?.totalVotes || 0,
      comments: raw?.comments || 0,
      activeUsers: raw ? raw.activeActors.size : 0,
      viewsDelta: prevViews === null ? 0 : (raw?.totalViews || 0) - prevViews,
      votesDelta: prevVotes === null ? 0 : (raw?.totalVotes || 0) - prevVotes,
      markers: markersByDate.get(dk) || [],
    };
    prevViews = entry.totalViews;
    prevVotes = entry.totalVotes;
    timeline.push(entry);
  }

  // Build calendar grid for the requested calendarMonth (YYYY-MM)
  const targetMonth =
    calendarMonth && /^\d{4}-\d{2}$/.test(calendarMonth)
      ? calendarMonth
      : new Date().toISOString().slice(0, 7);
  const [yrStr, moStr] = targetMonth.split('-');
  const yr = parseInt(yrStr, 10);
  const mo = parseInt(moStr, 10) - 1;
  const daysInMonth = new Date(Date.UTC(yr, mo + 1, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(yr, mo, 1)).getUTCDay();

  const calendarDays = [];
  let prevCalViews = null;
  let prevCalVotes = null;
  const monthTotals = {
    articleViews: 0,
    pollViews: 0,
    eventViews: 0,
    totalViews: 0,
    newVotes: 0,
    switches: 0,
    totalVotes: 0,
    comments: 0,
    activeDays: 0,
  };

  for (let d = 1; d <= daysInMonth; d += 1) {
    const dk = `${yrStr}-${moStr}-${String(d).padStart(2, '0')}`;
    const raw = dayMap.get(dk);
    const totalViews = raw?.totalViews || 0;
    const totalVotes = raw?.totalVotes || 0;
    const item = {
      date: dk,
      dayOfMonth: d,
      articleViews: raw?.articleViews || 0,
      pollViews: raw?.pollViews || 0,
      eventViews: raw?.eventViews || 0,
      totalViews,
      newVotes: raw?.newVotes || 0,
      switches: raw?.switches || 0,
      totalVotes,
      comments: raw?.comments || 0,
      activeUsers: raw ? raw.activeActors.size : 0,
      viewsDelta: prevCalViews === null ? 0 : totalViews - prevCalViews,
      votesDelta: prevCalVotes === null ? 0 : totalVotes - prevCalVotes,
      markers: markersByDate.get(dk) || [],
    };
    prevCalViews = totalViews;
    prevCalVotes = totalVotes;

    monthTotals.articleViews += item.articleViews;
    monthTotals.pollViews += item.pollViews;
    monthTotals.eventViews += item.eventViews;
    monthTotals.totalViews += totalViews;
    monthTotals.newVotes += item.newVotes;
    monthTotals.switches += item.switches;
    monthTotals.totalVotes += totalVotes;
    monthTotals.comments += item.comments;
    if (totalViews > 0 || totalVotes > 0) monthTotals.activeDays += 1;

    calendarDays.push(item);
  }

  // Trend Summary (second half vs first half of timeline)
  const mid = Math.floor(timeline.length / 2);
  const firstHalf = timeline.slice(0, mid);
  const secondHalf = timeline.slice(mid);
  const sumField = (arr, key) => arr.reduce((acc, x) => acc + (x[key] || 0), 0);

  const viewsFirst = sumField(firstHalf, 'totalViews');
  const viewsSecond = sumField(secondHalf, 'totalViews');
  const votesFirst = sumField(firstHalf, 'totalVotes');
  const votesSecond = sumField(secondHalf, 'totalVotes');

  const peakViewsDay =
    timeline.length > 0
      ? timeline.reduce((best, d) => (d.totalViews > best.totalViews ? d : best), timeline[0])
      : null;
  const peakVotesDay =
    timeline.length > 0
      ? timeline.reduce((best, d) => (d.totalVotes > best.totalVotes ? d : best), timeline[0])
      : null;

  const totalTimelineViews = sumField(timeline, 'totalViews');
  const totalTimelineVotes = sumField(timeline, 'totalVotes');

  return {
    timeline,
    trendSummary: {
      viewsChangePct: computePercentDelta(viewsSecond, viewsFirst),
      votesChangePct: computePercentDelta(votesSecond, votesFirst),
      avgDailyViews: timeline.length > 0 ? Math.round(totalTimelineViews / timeline.length) : 0,
      avgDailyVotes:
        timeline.length > 0 ? Math.round((totalTimelineVotes / timeline.length) * 10) / 10 : 0,
      peakViewsDay: peakViewsDay && peakViewsDay.totalViews > 0 ? peakViewsDay : null,
      peakVotesDay: peakVotesDay && peakVotesDay.totalVotes > 0 ? peakVotesDay : null,
    },
    calendar: {
      month: targetMonth,
      firstWeekday,
      daysInMonth,
      days: calendarDays,
      totals: monthTotals,
    },
  };
}

/**
 * Resolve relational maps & filtered datasets shared across /overview and /timeline.
 */
async function computeFilteredAnalytics(queryParams) {
  const {
    startDate: rawStart,
    endDate: rawEnd,
    categoryId,
    location,
    ageGroup,
    gender,
    articleId,
    pollId,
    eventId,
    calendarMonth,
  } = queryParams;

  const startDt = parseDateBound(rawStart, false);
  const endDt = parseDateBound(rawEnd, true);

  const [categories, articles, polls, events, markers, users] = await Promise.all([
    Category.find({ isSystem: { $ne: true }, slug: { $ne: 'home' } }).sort({ order: 1, createdAt: 1 }).lean(),
    Article.find()
      .select('_id title slug categoryId pollId status views tags createdAt')
      .sort({ createdAt: -1 })
      .lean(),
    Poll.find()
      .select(
        '_id question status options eventId eventIds views votingSettings correctAnswerConfig createdAt'
      )
      .sort({ createdAt: -1 })
      .lean(),
    Event.find()
      .select('_id name customTitle slug eventDate endDate categoryIds pollId pollIds views createdAt')
      .sort({ eventDate: -1 })
      .lean(),
    EventMarker.find().sort({ markerDate: 1 }).lean(),
    User.find()
      .select('_id name location city ageGroup gender authProvider isVerified streakCount lastVotedAt createdAt +city')
      .lean(),
  ]);

  const now = new Date();
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const categoryMap = new Map(categories.map((c) => [String(c._id), c]));
  const articleMap = new Map(articles.map((a) => [String(a._id), a]));
  const pollMap = new Map(polls.map((p) => [String(p._id), p]));
  const eventMap = new Map(events.map((e) => [String(e._id), e]));

  const articlesByPoll = new Map();
  for (const a of articles) {
    if (!a.pollId) continue;
    const pid = String(a.pollId);
    if (!articlesByPoll.has(pid)) articlesByPoll.set(pid, []);
    articlesByPoll.get(pid).push(a);
  }

  const eventsByPoll = new Map();
  const pollsByEvent = new Map();
  const addEventPollLink = (eid, pid) => {
    if (!eventsByPoll.has(pid)) eventsByPoll.set(pid, new Set());
    eventsByPoll.get(pid).add(eid);
    if (!pollsByEvent.has(eid)) pollsByEvent.set(eid, new Set());
    pollsByEvent.get(eid).add(pid);
  };
  for (const ev of events) {
    for (const pid of extractEventPollIds(ev)) {
      addEventPollLink(String(ev._id), pid);
    }
  }
  for (const p of polls) {
    for (const eid of extractPollEventIds(p)) {
      addEventPollLink(eid, String(p._id));
    }
  }

  const pollCategoriesMap = new Map();
  for (const p of polls) {
    const pid = String(p._id);
    const cats = new Set();
    for (const a of articlesByPoll.get(pid) || []) {
      if (a.categoryId) cats.add(String(a.categoryId));
    }
    for (const eid of eventsByPoll.get(pid) || []) {
      const ev = eventMap.get(eid);
      for (const cid of ev?.categoryIds || []) {
        cats.add(String(cid));
      }
    }
    pollCategoriesMap.set(pid, cats);
  }

  const filterCatId = isValidId(categoryId) ? String(categoryId) : null;
  const filterArtId = isValidId(articleId) ? String(articleId) : null;
  const filterPollId = isValidId(pollId) ? String(pollId) : null;
  const filterEventId = isValidId(eventId) ? String(eventId) : null;
  const hasContentFilter = Boolean(filterCatId || filterArtId || filterPollId || filterEventId);

  const scopedArticles = articles.filter((a) => {
    if (filterCatId && String(a.categoryId) !== filterCatId) return false;
    if (filterArtId && String(a._id) !== filterArtId) return false;
    if (filterPollId && String(a.pollId) !== filterPollId) return false;
    if (filterEventId) {
      const evPolls = pollsByEvent.get(filterEventId) || new Set();
      if (!a.pollId || !evPolls.has(String(a.pollId))) return false;
    }
    return true;
  });

  const scopedPolls = polls.filter((p) => {
    const pid = String(p._id);
    if (filterCatId && !pollCategoriesMap.get(pid)?.has(filterCatId)) return false;
    if (filterPollId && pid !== filterPollId) return false;
    if (filterArtId) {
      const art = articleMap.get(filterArtId);
      if (!art?.pollId || String(art.pollId) !== pid) return false;
    }
    if (filterEventId) {
      const evPolls = pollsByEvent.get(filterEventId) || new Set();
      if (!evPolls.has(pid)) return false;
    }
    return true;
  });

  const scopedEvents = events.filter((ev) => {
    const eid = String(ev._id);
    if (filterCatId && !(ev.categoryIds || []).some((c) => String(c) === filterCatId)) {
      return false;
    }
    if (filterEventId && eid !== filterEventId) return false;
    if (filterPollId) {
      const evPolls = pollsByEvent.get(eid) || new Set();
      if (!evPolls.has(filterPollId)) return false;
    }
    if (filterArtId) {
      const art = articleMap.get(filterArtId);
      const evPolls = pollsByEvent.get(eid) || new Set();
      if (!art?.pollId || !evPolls.has(String(art.pollId))) return false;
    }
    return true;
  });

  const scopedArticleIdSet = new Set(scopedArticles.map((a) => String(a._id)));
  const scopedPollIdSet = new Set(scopedPolls.map((p) => String(p._id)));
  const scopedEventIdSet = new Set(scopedEvents.map((e) => String(e._id)));

  const scopedMarkers = markers.filter((m) => {
    if (!hasContentFilter) return true;
    const mPolls = [
      ...(Array.isArray(m.pollIds) ? m.pollIds.map(String) : []),
      ...(m.pollId ? [String(m.pollId)] : []),
    ];
    const mCats = [
      ...(Array.isArray(m.categoryIds) ? m.categoryIds.map(String) : []),
      ...(m.categoryId ? [String(m.categoryId)] : []),
    ];
    const mEvents = [
      ...(Array.isArray(m.eventIds) ? m.eventIds.map(String) : []),
      ...(m.eventId ? [String(m.eventId)] : []),
    ];
    return (
      mPolls.some((id) => scopedPollIdSet.has(id)) ||
      mEvents.some((id) => scopedEventIdSet.has(id)) ||
      (filterCatId && mCats.includes(filterCatId))
    );
  });

  const locTrim = location ? String(location).trim() : '';
  const ageTrim = ageGroup ? String(ageGroup).trim() : '';
  const genTrim = gender ? String(gender).trim() : '';
  const hasDemoFilter = Boolean(locTrim || ageTrim || genTrim);

  const locRegex = locTrim ? new RegExp(`^${escapeRegex(locTrim)}$`, 'i') : null;
  const matchedUsers = users.filter((u) => {
    if (locRegex && !locRegex.test(u.location || '')) return false;
    if (ageTrim && (u.ageGroup || '') !== ageTrim) return false;
    if (genTrim && (u.gender || '') !== genTrim) return false;
    return true;
  });
  const matchedUserIdSet = new Set(matchedUsers.map((u) => String(u._id)));

  const createdAtFilter = {};
  if (startDt) createdAtFilter.$gte = startDt;
  if (endDt) createdAtFilter.$lte = endDt;
  const hasDateFilter = Boolean(startDt || endDt);

  const voteEventQuery = {};
  const viewEventQuery = {};
  const commentQuery = {};
  if (hasDateFilter) {
    voteEventQuery.createdAt = createdAtFilter;
    viewEventQuery.createdAt = createdAtFilter;
    commentQuery.createdAt = createdAtFilter;
  }

  const [rawVoteEvents, rawViewEvents, rawComments, rawVotes] = await Promise.all([
    VoteEvent.find(voteEventQuery).sort({ createdAt: 1 }).lean(),
    ViewEvent.find(viewEventQuery).sort({ createdAt: 1 }).lean(),
    Comment.find(commentQuery)
      .select('_id articleId userId moderationStatus isAnonymous createdAt')
      .lean(),
    Vote.find(hasDateFilter ? { createdAt: createdAtFilter } : {})
      .select('_id pollId userId voterKey optionId location createdAt')
      .lean(),
  ]);

  const matchesDemoForRecord = (rec) => {
    if (!hasDemoFilter) return true;
    const u = rec.userId ? userMap.get(String(rec.userId)) : null;
    const recLoc = rec.location || u?.location || '';
    const recAge = rec.ageGroup || u?.ageGroup || '';
    const recGen = rec.gender || u?.gender || '';
    if (locRegex && !locRegex.test(recLoc)) return false;
    if (ageTrim && recAge !== ageTrim) return false;
    if (genTrim && recGen !== genTrim) return false;
    return true;
  };

  const filteredViewEvents = rawViewEvents.filter((ve) => {
    if (!matchesDemoForRecord(ve)) return false;
    const eid = String(ve.entityId);
    if (ve.entityType === 'article') return scopedArticleIdSet.has(eid);
    if (ve.entityType === 'poll') return scopedPollIdSet.has(eid);
    if (ve.entityType === 'event') return scopedEventIdSet.has(eid);
    return false;
  });

  const filteredVoteEvents = rawVoteEvents.filter((ve) => {
    if (!scopedPollIdSet.has(String(ve.pollId))) return false;
    return matchesDemoForRecord(ve);
  });

  const filteredComments = rawComments.filter((c) => {
    if (!scopedArticleIdSet.has(String(c.articleId))) return false;
    if (hasDemoFilter && (!c.userId || !matchedUserIdSet.has(String(c.userId)))) {
      return false;
    }
    return true;
  });

  // Timeline Date Window
  let rangeStart = startDt;
  let rangeEnd = endDt || now;
  if (!rangeStart) {
    const candidateDates = [
      ...filteredViewEvents.map((v) => new Date(v.createdAt).getTime()),
      ...filteredVoteEvents.map((v) => new Date(v.createdAt).getTime()),
    ].filter((t) => !Number.isNaN(t));

    if (candidateDates.length > 0) {
      const earliest = new Date(Math.min(...candidateDates));
      if (queryParams.includeAllDates === 'true') {
        rangeStart = earliest;
      } else {
        const maxSpanMs = 89 * 24 * 60 * 60 * 1000;
        const clamped = new Date(rangeEnd.getTime() - maxSpanMs);
        rangeStart = earliest > clamped ? earliest : clamped;
      }
    } else {
      rangeStart = new Date(rangeEnd.getTime() - 29 * 24 * 60 * 60 * 1000);
    }
  }
  if (rangeEnd < rangeStart) rangeEnd = rangeStart;

  const dateKeys = buildDateRangeKeys(rangeStart, rangeEnd);
  const { timeline, trendSummary, calendar } = buildDailyBucketsAndCalendar({
    dateKeys,
    viewEvents: filteredViewEvents,
    voteEvents: filteredVoteEvents,
    comments: filteredComments,
    markers: scopedMarkers,
    calendarMonth,
  });

  const monthSet = new Set([new Date().toISOString().slice(0, 7)]);
  for (const ve of rawViewEvents) {
    const k = toDateKey(ve.createdAt);
    if (k) monthSet.add(k.slice(0, 7));
  }
  for (const ve of rawVoteEvents) {
    const k = toDateKey(ve.createdAt);
    if (k) monthSet.add(k.slice(0, 7));
  }
  const availableMonths = [...monthSet].sort().reverse();

  return {
    now,
    categories,
    articles,
    polls,
    events,
    markers,
    users,
    userMap,
    categoryMap,
    pollMap,
    articlesByPoll,
    pollsByEvent,
    pollCategoriesMap,
    filterCatId,
    hasDateFilter,
    hasDemoFilter,
    scopedArticles,
    scopedPolls,
    scopedEvents,
    scopedPollIdSet,
    matchedUsers,
    rawViewEvents,
    rawVotes,
    filteredViewEvents,
    filteredVoteEvents,
    filteredComments,
    matchesDemoForRecord,
    timeline,
    trendSummary,
    calendar,
    availableMonths,
  };
}

// GET /api/analytics/timeline - Dedicated fast endpoint for Calendar & Trend card filtering
router.get('/timeline', requireAdmin, async (req, res, next) => {
  try {
    const ctx = await computeFilteredAnalytics(req.query);
    res.json({
      timeline: ctx.timeline,
      trendSummary: ctx.trendSummary,
      calendar: ctx.calendar,
      availableMonths: ctx.availableMonths,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/overview - Comprehensive platform & filtered analytics
router.get('/overview', requireAdmin, async (req, res, next) => {
  try {
    const ctx = await computeFilteredAnalytics(req.query);
    const {
      now,
      categories,
      articles,
      polls,
      events,
      markers,
      users,
      userMap,
      categoryMap,
      pollMap,
      articlesByPoll,
      pollsByEvent,
      pollCategoriesMap,
      filterCatId,
      hasDateFilter,
      hasDemoFilter,
      scopedArticles,
      scopedPolls,
      scopedEvents,
      scopedPollIdSet,
      matchedUsers,
      rawViewEvents,
      rawVotes,
      filteredViewEvents,
      filteredVoteEvents,
      filteredComments,
      matchesDemoForRecord,
      timeline,
      trendSummary,
      calendar,
      availableMonths,
    } = ctx;

    // Active users within filter
    const activeUserIdSet = new Set();
    const activeVoterUserIdSet = new Set();
    const activeViewerUserIdSet = new Set();
    const activeCommenterUserIdSet = new Set();

    for (const ve of filteredVoteEvents) {
      if (ve.userId) {
        const uid = String(ve.userId);
        activeUserIdSet.add(uid);
        activeVoterUserIdSet.add(uid);
      }
    }
    for (const ve of filteredViewEvents) {
      if (ve.userId) {
        const uid = String(ve.userId);
        activeUserIdSet.add(uid);
        activeViewerUserIdSet.add(uid);
      }
    }
    for (const c of filteredComments) {
      if (c.userId) {
        const uid = String(c.userId);
        activeUserIdSet.add(uid);
        activeCommenterUserIdSet.add(uid);
      }
    }

    const activeUserDocs = [...activeUserIdSet].map((id) => userMap.get(id)).filter(Boolean);

    const filteredVoteRecordsForDemo = filteredVoteEvents.map((ve) => {
      const u = ve.userId ? userMap.get(String(ve.userId)) : null;
      return {
        location: ve.location || u?.location || '',
        city: u?.city || '',
        ageGroup: u?.ageGroup || '',
        gender: u?.gender || '',
      };
    });

    // Aggregate views & votes
    let filteredArticleViews = 0;
    let filteredPollViews = 0;
    let filteredEventViews = 0;
    const viewsByArticle = new Map();
    const viewsByPoll = new Map();
    const viewsByEvent = new Map();

    for (const ve of filteredViewEvents) {
      const eid = String(ve.entityId);
      if (ve.entityType === 'article') {
        filteredArticleViews += 1;
        viewsByArticle.set(eid, (viewsByArticle.get(eid) || 0) + 1);
      } else if (ve.entityType === 'poll') {
        filteredPollViews += 1;
        viewsByPoll.set(eid, (viewsByPoll.get(eid) || 0) + 1);
      } else if (ve.entityType === 'event') {
        filteredEventViews += 1;
        viewsByEvent.set(eid, (viewsByEvent.get(eid) || 0) + 1);
      }
    }

    let newVotesCount = 0;
    let switchActionsCount = 0;
    const votesByPoll = new Map();
    const newVotesByPoll = new Map();
    const switchesByPoll = new Map();
    const votersByPoll = new Map();

    for (const ve of filteredVoteEvents) {
      const pid = String(ve.pollId);
      votesByPoll.set(pid, (votesByPoll.get(pid) || 0) + 1);
      if (ve.isChange) {
        switchActionsCount += 1;
        switchesByPoll.set(pid, (switchesByPoll.get(pid) || 0) + 1);
      } else {
        newVotesCount += 1;
        newVotesByPoll.set(pid, (newVotesByPoll.get(pid) || 0) + 1);
      }
      if (ve.userId) {
        if (!votersByPoll.has(pid)) votersByPoll.set(pid, new Set());
        votersByPoll.get(pid).add(String(ve.userId));
      }
    }

    const commentsByArticle = new Map();
    let activeCommentsCount = 0;
    let moderatedCommentsCount = 0;
    for (const c of filteredComments) {
      const aid = String(c.articleId);
      commentsByArticle.set(aid, (commentsByArticle.get(aid) || 0) + 1);
      if (c.moderationStatus === 'active') activeCommentsCount += 1;
      else moderatedCommentsCount += 1;
    }

    const cumulativeArticleViews = scopedArticles.reduce((s, a) => s + (a.views || 0), 0);
    const cumulativePollViews = scopedPolls.reduce((s, p) => s + (p.views || 0), 0);
    const cumulativeEventViews = scopedEvents.reduce((s, e) => s + (e.views || 0), 0);

    const hasTrackedViews = rawViewEvents.length > 0;
    const useCumulativeFallback = !hasDateFilter && !hasDemoFilter && !hasTrackedViews;

    const effectiveArticleViews = useCumulativeFallback
      ? cumulativeArticleViews
      : filteredArticleViews;
    const effectivePollViews = useCumulativeFallback ? cumulativePollViews : filteredPollViews;
    const effectiveEventViews = useCumulativeFallback ? cumulativeEventViews : filteredEventViews;

    // Category Performance Breakdown
    const categoryStatsMap = new Map(
      categories.map((c) => [
        String(c._id),
        {
          _id: String(c._id),
          name: c.name,
          slug: c.slug,
          isActive: c.isActive,
          articlesCount: 0,
          publishedArticlesCount: 0,
          pollsCount: 0,
          eventsCount: 0,
          articleViews: 0,
          pollViews: 0,
          eventViews: 0,
          totalVotes: 0,
          newVotes: 0,
          switches: 0,
          uniqueVotersSet: new Set(),
          commentsCount: 0,
        },
      ])
    );

    for (const a of scopedArticles) {
      const cid = String(a.categoryId);
      const st = categoryStatsMap.get(cid);
      if (!st) continue;
      st.articlesCount += 1;
      if (a.status === 'Published') st.publishedArticlesCount += 1;
      const artViews = useCumulativeFallback
        ? a.views || 0
        : viewsByArticle.get(String(a._id)) || 0;
      st.articleViews += artViews;
      st.commentsCount += commentsByArticle.get(String(a._id)) || 0;
    }

    for (const p of scopedPolls) {
      const pid = String(p._id);
      const catIds = [...(pollCategoriesMap.get(pid) || [])];
      const pVotes = votesByPoll.get(pid) || 0;
      const pNew = newVotesByPoll.get(pid) || 0;
      const pSwitch = switchesByPoll.get(pid) || 0;
      const pViews = useCumulativeFallback ? p.views || 0 : viewsByPoll.get(pid) || 0;
      const pVoters = votersByPoll.get(pid) || new Set();

      for (const cid of catIds) {
        const st = categoryStatsMap.get(cid);
        if (!st) continue;
        st.pollsCount += 1;
        st.pollViews += pViews;
        st.totalVotes += pVotes;
        st.newVotes += pNew;
        st.switches += pSwitch;
        for (const uid of pVoters) st.uniqueVotersSet.add(uid);
      }
    }

    for (const ev of scopedEvents) {
      const eid = String(ev._id);
      const eViews = useCumulativeFallback ? ev.views || 0 : viewsByEvent.get(eid) || 0;
      for (const cid of ev.categoryIds || []) {
        const st = categoryStatsMap.get(String(cid));
        if (!st) continue;
        st.eventsCount += 1;
        st.eventViews += eViews;
      }
    }

    const categoryPerformance = [...categoryStatsMap.values()]
      .filter((st) => !filterCatId || st._id === filterCatId)
      .map((st) => {
        const uniqueVoters = st.uniqueVotersSet.size;
        const totalViews = st.articleViews + st.pollViews + st.eventViews;
        const votePer100Views =
          st.articleViews > 0 ? Math.round((st.totalVotes / st.articleViews) * 1000) / 10 : 0;
        return {
          _id: st._id,
          name: st.name,
          slug: st.slug,
          isActive: st.isActive,
          articlesCount: st.articlesCount,
          publishedArticlesCount: st.publishedArticlesCount,
          pollsCount: st.pollsCount,
          eventsCount: st.eventsCount,
          articleViews: st.articleViews,
          pollViews: st.pollViews,
          eventViews: st.eventViews,
          totalViews,
          totalVotes: st.totalVotes,
          newVotes: st.newVotes,
          switches: st.switches,
          uniqueVoters,
          commentsCount: st.commentsCount,
          votePer100Views,
        };
      })
      .sort((a, b) => b.totalVotes + b.totalViews - (a.totalVotes + a.totalViews));

    // Recency-sorted full lists & top-12 Popular Articles, Polls & Events (based on active filters)
    const allScopedArticles = scopedArticles
      .map((a) => {
        const aid = String(a._id);
        const pid = a.pollId ? String(a.pollId) : null;
        const cat = categoryMap.get(String(a.categoryId));
        const views = useCumulativeFallback ? a.views || 0 : viewsByArticle.get(aid) || 0;
        return {
          _id: aid,
          title: a.title,
          slug: a.slug,
          status: a.status,
          categoryName: cat?.name || 'Uncategorized',
          categoryId: String(a.categoryId),
          views,
          cumulativeViews: a.views || 0,
          commentsCount: commentsByArticle.get(aid) || 0,
          pollId: pid,
          pollQuestion: pid ? pollMap.get(pid)?.question || '' : '',
          pollVotes: pid ? votesByPoll.get(pid) || 0 : 0,
          createdAt: a.createdAt,
        };
      })
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    const popularArticles = [...allScopedArticles]
      .sort((a, b) => b.views - a.views || b.pollVotes - a.pollVotes)
      .slice(0, 12);

    // Filtered leading option per poll (from filteredVoteEvents or Vote snapshot)
    const voteCountsByPollOpt = new Map();
    for (const v of rawVotes) {
      const pid = String(v.pollId);
      if (!scopedPollIdSet.has(pid)) continue;
      if (hasDemoFilter && !matchesDemoForRecord(v)) continue;
      if (!voteCountsByPollOpt.has(pid)) voteCountsByPollOpt.set(pid, new Map());
      const m = voteCountsByPollOpt.get(pid);
      const oid = String(v.optionId);
      m.set(oid, (m.get(oid) || 0) + 1);
    }

    const allScopedPolls = scopedPolls
      .map((p) => {
        const pid = String(p._id);
        const linkedArts = articlesByPoll.get(pid) || [];
        const catNames = [...(pollCategoriesMap.get(pid) || [])]
          .map((cid) => categoryMap.get(cid)?.name)
          .filter(Boolean);
        const optMap = voteCountsByPollOpt.get(pid) || new Map();
        const totalCurrentVotes = [...optMap.values()].reduce((s, c) => s + c, 0);
        const optionsBreakdown = (p.options || []).map((opt) => {
          const cnt = optMap.get(String(opt._id)) || 0;
          return {
            _id: String(opt._id),
            text: opt.text,
            votes: cnt,
            pct: totalCurrentVotes > 0 ? Math.round((cnt / totalCurrentVotes) * 100) : 0,
          };
        });
        let topOpt = null;
        for (const ob of optionsBreakdown) {
          if (!topOpt || ob.votes > topOpt.count) {
            topOpt = {
              text: ob.text,
              count: ob.votes,
              pct: ob.pct,
            };
          }
        }

        const votes = votesByPoll.get(pid) || 0;
        const views = useCumulativeFallback ? p.views || 0 : viewsByPoll.get(pid) || 0;

        return {
          _id: pid,
          question: p.question,
          status: p.status,
          views,
          cumulativeViews: p.views || 0,
          votes,
          currentVotes: totalCurrentVotes,
          newVotes: newVotesByPoll.get(pid) || 0,
          switches: switchesByPoll.get(pid) || 0,
          uniqueVoters: votersByPoll.get(pid)?.size || 0,
          categories: catNames,
          linkedArticlesCount: linkedArts.length,
          linkedArticleSlug: linkedArts[0]?.slug || null,
          topOption: topOpt,
          optionsBreakdown,
          createdAt: p.createdAt,
        };
      })
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    const popularPolls = [...allScopedPolls]
      .sort((a, b) => b.votes - a.votes || b.views - a.views)
      .slice(0, 12);

    const allScopedEvents = scopedEvents
      .map((ev) => {
        const eid = String(ev._id);
        const evPollIds = [...(pollsByEvent.get(eid) || [])];
        const linkedPollVotes = evPollIds.reduce((s, pid) => s + (votesByPoll.get(pid) || 0), 0);
        const views = useCumulativeFallback ? ev.views || 0 : viewsByEvent.get(eid) || 0;
        const evMarkersCount = markers.filter((m) => {
          const ids = [
            ...(Array.isArray(m.eventIds) ? m.eventIds.map(String) : []),
            ...(m.eventId ? [String(m.eventId)] : []),
          ];
          return ids.includes(eid);
        }).length;

        return {
          _id: eid,
          name: ev.name,
          customTitle: ev.customTitle || ev.name,
          slug: ev.slug,
          eventDate: ev.eventDate,
          endDate: ev.endDate,
          createdAt: ev.createdAt || ev.eventDate,
          isUpcoming: new Date(ev.endDate || ev.eventDate) >= now,
          categories: (ev.categoryIds || [])
            .map((cid) => categoryMap.get(String(cid))?.name)
            .filter(Boolean),
          pollsCount: evPollIds.length,
          markersCount: evMarkersCount,
          views,
          cumulativeViews: ev.views || 0,
          linkedPollVotes,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt || b.eventDate || 0) - new Date(a.createdAt || a.eventDate || 0)
      );

    const popularEvents = [...allScopedEvents]
      .sort((a, b) => b.views + b.linkedPollVotes - (a.views + a.linkedPollVotes))
      .slice(0, 12);

    // Platform Inventory Totals
    const publishedArticlesCount = articles.filter((a) => a.status === 'Published').length;
    const draftArticlesCount = articles.filter((a) => a.status === 'Draft').length;
    const scheduledArticlesCount = articles.filter((a) => a.status === 'Scheduled').length;
    const activePollsCount = polls.filter((p) => p.status === 'Active').length;
    const closedPollsCount = polls.filter((p) => p.status === 'Closed').length;
    const upcomingEventsCount = events.filter(
      (e) => new Date(e.endDate || e.eventDate) >= now
    ).length;

    const totalVoteActions = filteredVoteEvents.length;
    const convictionRatePct =
      activeVoterUserIdSet.size > 0
        ? Math.max(
            0,
            Math.round(
              ((activeVoterUserIdSet.size -
                new Set(filteredVoteEvents.filter((v) => v.isChange).map((v) => String(v.userId)))
                  .size) /
                activeVoterUserIdSet.size) *
                100
            )
          )
        : 100;

    const distinctLocations = [
      ...new Set(users.map((u) => (u.location || '').trim()).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b));

    res.json({
      hasTrackedViews,
      totals: {
        categories: categories.length,
        activeCategories: categories.filter((c) => c.isActive).length,
        articles: articles.length,
        publishedArticles: publishedArticlesCount,
        draftArticles: draftArticlesCount,
        scheduledArticles: scheduledArticlesCount,
        polls: polls.length,
        activePolls: activePollsCount,
        closedPolls: closedPollsCount,
        events: events.length,
        upcomingEvents: upcomingEventsCount,
        pastEvents: Math.max(0, events.length - upcomingEventsCount),
        eventMarkers: markers.length,
        users: users.length,
        verifiedUsers: users.filter((u) => u.isVerified).length,
      },
      engagement: {
        articleViews: effectiveArticleViews,
        pollViews: effectivePollViews,
        eventViews: effectiveEventViews,
        totalViews: effectiveArticleViews + effectivePollViews + effectiveEventViews,
        cumulativeArticleViews,
        cumulativePollViews,
        cumulativeEventViews,
        totalVotes: totalVoteActions,
        newVotes: newVotesCount,
        optionSwitches: switchActionsCount,
        uniqueVoters: activeVoterUserIdSet.size,
        activeUsers: activeUserIdSet.size,
        activeViewers: activeViewerUserIdSet.size,
        activeCommenters: activeCommenterUserIdSet.size,
        matchedRegisteredUsers: matchedUsers.length,
        commentsTotal: filteredComments.length,
        activeComments: activeCommentsCount,
        moderatedComments: moderatedCommentsCount,
        convictionRatePct,
        avgVotesPerPoll:
          scopedPolls.length > 0
            ? Math.round((totalVoteActions / scopedPolls.length) * 10) / 10
            : 0,
      },
      topCategory: categoryPerformance[0] || null,
      audience: {
        registered: buildAudienceSnapshot(matchedUsers),
        activeUsers: buildAudienceSnapshot(activeUserDocs),
        voteEvents: {
          total: filteredVoteRecordsForDemo.length,
          locations: buildDemographicSummary(filteredVoteRecordsForDemo, (r) => r.location),
          cities: buildDemographicSummary(filteredVoteRecordsForDemo, (r) => r.city),
          ageGroups: buildDemographicSummary(
            filteredVoteRecordsForDemo,
            (r) => r.ageGroup,
            AGE_GROUP_ORDER
          ),
          genders: buildDemographicSummary(
            filteredVoteRecordsForDemo,
            (r) => r.gender,
            GENDER_ORDER
          ),
        },
        authProviders: buildDemographicSummary(matchedUsers, (u) => u.authProvider),
      },
      categoryPerformance,
      timeline,
      trendSummary,
      calendar,
      availableMonths,
      popular: {
        articles: popularArticles,
        polls: popularPolls,
        events: popularEvents,
      },
      articlesList: allScopedArticles,
      pollsList: allScopedPolls,
      eventsList: allScopedEvents,
      filterOptions: {
        categories: categories.map((c) => ({ _id: String(c._id), name: c.name, slug: c.slug })),
        articles: articles.map((a) => ({
          _id: String(a._id),
          title: a.title,
          slug: a.slug,
          categoryId: String(a.categoryId),
          pollId: a.pollId ? String(a.pollId) : null,
        })),
        polls: polls.map((p) => ({
          _id: String(p._id),
          question: p.question,
          status: p.status,
        })),
        events: events.map((e) => ({
          _id: String(e._id),
          name: e.customTitle || e.name,
          slug: e.slug,
          eventDate: e.eventDate,
        })),
        locations: distinctLocations,
        ageGroups: AGE_GROUP_ORDER,
        genders: GENDER_ORDER,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/article/:id - Deep-dive analytics for a specific article
router.get('/article/:id', requireAdmin, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid article ID' });
    }
    const article = await Article.findById(req.params.id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig views')
      .lean();

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    const startDt = parseDateBound(req.query.startDate, false);
    const endDt = parseDateBound(req.query.endDate, true);
    const createdAtFilter = {};
    if (startDt) createdAtFilter.$gte = startDt;
    if (endDt) createdAtFilter.$lte = endDt;
    const hasDateFilter = Boolean(startDt || endDt);

    const viewQuery = { entityType: 'article', entityId: article._id };
    const commentQuery = { articleId: article._id };
    const voteEventQuery = article.pollId ? { pollId: article.pollId._id } : null;
    if (hasDateFilter) {
      viewQuery.createdAt = createdAtFilter;
      commentQuery.createdAt = createdAtFilter;
      if (voteEventQuery) voteEventQuery.createdAt = createdAtFilter;
    }

    const [viewEvents, comments, voteEvents, markers] = await Promise.all([
      ViewEvent.find(viewQuery).sort({ createdAt: 1 }).lean(),
      Comment.find(commentQuery).sort({ createdAt: -1 }).lean(),
      voteEventQuery
        ? VoteEvent.find(voteEventQuery).sort({ createdAt: 1 }).lean()
        : Promise.resolve([]),
      EventMarker.find({
        $or: [
          { categoryIds: article.categoryId?._id || article.categoryId },
          { categoryId: article.categoryId?._id || article.categoryId },
          ...(article.pollId ? [{ pollIds: article.pollId._id }, { pollId: article.pollId._id }] : []),
        ],
      })
        .sort({ markerDate: 1 })
        .lean(),
    ]);

    const userIds = [
      ...new Set(
        [
          ...viewEvents.map((v) => v.userId),
          ...comments.map((c) => c.userId),
          ...voteEvents.map((v) => v.userId),
        ]
          .filter(Boolean)
          .map(String)
      ),
    ];
    const users =
      userIds.length > 0
        ? await User.find({ _id: { $in: userIds } })
            .select('_id location ageGroup gender +city')
            .lean()
        : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const viewerRecords = viewEvents.map((ve) => {
      const u = ve.userId ? userMap.get(String(ve.userId)) : null;
      return {
        location: ve.location || u?.location || '',
        city: u?.city || '',
        ageGroup: ve.ageGroup || u?.ageGroup || '',
        gender: ve.gender || u?.gender || '',
      };
    });

    const dateCandidates = [
      ...viewEvents.map((v) => new Date(v.createdAt).getTime()),
      ...voteEvents.map((v) => new Date(v.createdAt).getTime()),
    ].filter((t) => !Number.isNaN(t));

    const end = endDt || new Date();
    const start =
      startDt ||
      (dateCandidates.length > 0
        ? new Date(Math.max(Math.min(...dateCandidates), end.getTime() - 60 * 86400000))
        : new Date(end.getTime() - 29 * 86400000));

    const dateKeys = buildDateRangeKeys(start, end);
    const { timeline, trendSummary } = buildDailyBucketsAndCalendar({
      dateKeys,
      viewEvents,
      voteEvents,
      comments,
      markers,
      calendarMonth: req.query.calendarMonth,
    });

    const filteredViewsCount = viewEvents.length;
    const effectiveViews =
      !hasDateFilter && filteredViewsCount === 0 ? article.views || 0 : filteredViewsCount;
    const totalPollVotes = voteEvents.length;
    const conversionRatePct =
      effectiveViews > 0
        ? Math.min(100, Math.round((totalPollVotes / effectiveViews) * 1000) / 10)
        : 0;

    const stanceCounts = new Map();
    for (const c of comments) {
      const stance = c.votedOptionTextAtPost || 'Not voted';
      stanceCounts.set(stance, (stanceCounts.get(stance) || 0) + 1);
    }

    res.json({
      article: {
        _id: String(article._id),
        title: article.title,
        slug: article.slug,
        status: article.status,
        category: article.categoryId || null,
        tags: article.tags || [],
        cumulativeViews: article.views || 0,
        filteredViews: effectiveViews,
        createdAt: article.createdAt,
        pollId: article.pollId || null,
      },
      metrics: {
        views: effectiveViews,
        pollVotes: totalPollVotes,
        newVotes: voteEvents.filter((v) => !v.isChange).length,
        switches: voteEvents.filter((v) => v.isChange).length,
        conversionRatePct,
        commentsTotal: comments.length,
        activeComments: comments.filter((c) => c.moderationStatus === 'active').length,
        filteredComments: comments.filter((c) => c.moderationStatus !== 'active').length,
        anonymousComments: comments.filter((c) => c.isAnonymous).length,
        uniqueEngagedUsers: userIds.length,
      },
      viewerDemographics: {
        locations: buildDemographicSummary(viewerRecords, (r) => r.location),
        cities: buildDemographicSummary(viewerRecords, (r) => r.city),
        ageGroups: buildDemographicSummary(viewerRecords, (r) => r.ageGroup, AGE_GROUP_ORDER),
        genders: buildDemographicSummary(viewerRecords, (r) => r.gender, GENDER_ORDER),
      },
      commentStances: [...stanceCounts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count),
      timeline,
      trendSummary,
      markers: markers.map((m) => ({
        _id: String(m._id),
        title: m.title,
        description: m.description || '',
        markerDate: m.markerDate,
        color: m.color || 'red',
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/event/:id - Deep-dive analytics for a specific event
router.get('/event/:id', requireAdmin, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid event ID' });
    }
    const event = await Event.findById(req.params.id)
      .populate('categoryIds', 'name slug')
      .lean();
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const startDt = parseDateBound(req.query.startDate, false);
    const endDt = parseDateBound(req.query.endDate, true);
    const createdAtFilter = {};
    if (startDt) createdAtFilter.$gte = startDt;
    if (endDt) createdAtFilter.$lte = endDt;
    const hasDateFilter = Boolean(startDt || endDt);

    const reversePolls = await Poll.find({
      $or: [{ eventIds: event._id }, { eventId: event._id }],
    }).lean();
    const pollIdsSet = new Set(extractEventPollIds(event));
    for (const rp of reversePolls) pollIdsSet.add(String(rp._id));
    const pollIds = [...pollIdsSet];

    const polls =
      pollIds.length > 0 ? await Poll.find({ _id: { $in: pollIds } }).lean() : [];

    const viewQuery = {
      $or: [
        { entityType: 'event', entityId: event._id },
        ...(pollIds.length > 0 ? [{ entityType: 'poll', entityId: { $in: pollIds } }] : []),
      ],
    };
    const voteEventQuery = pollIds.length > 0 ? { pollId: { $in: pollIds } } : null;
    if (hasDateFilter) {
      viewQuery.createdAt = createdAtFilter;
      if (voteEventQuery) voteEventQuery.createdAt = createdAtFilter;
    }

    const [viewEvents, voteEvents, rawVotes, markers, linkedArticles] = await Promise.all([
      ViewEvent.find(viewQuery).sort({ createdAt: 1 }).lean(),
      voteEventQuery
        ? VoteEvent.find(voteEventQuery).sort({ createdAt: 1 }).lean()
        : Promise.resolve([]),
      pollIds.length > 0 ? Vote.find({ pollId: { $in: pollIds } }).lean() : Promise.resolve([]),
      EventMarker.find({
        $or: [
          { eventIds: event._id },
          { eventId: event._id },
          ...(pollIds.length > 0 ? [{ pollIds: { $in: pollIds } }, { pollId: { $in: pollIds } }] : []),
        ],
      })
        .sort({ markerDate: 1 })
        .lean(),
      pollIds.length > 0
        ? Article.find({ pollId: { $in: pollIds } }).select('_id title slug pollId views').lean()
        : Promise.resolve([]),
    ]);

    const userIds = [
      ...new Set(
        [...viewEvents.map((v) => v.userId), ...voteEvents.map((v) => v.userId)]
          .filter(Boolean)
          .map(String)
      ),
    ];
    const users =
      userIds.length > 0
        ? await User.find({ _id: { $in: userIds } })
            .select('_id location ageGroup gender +city')
            .lean()
        : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const demoRecords = [
      ...voteEvents.map((ve) => {
        const u = ve.userId ? userMap.get(String(ve.userId)) : null;
        return {
          location: ve.location || u?.location || '',
          city: u?.city || '',
          ageGroup: u?.ageGroup || '',
          gender: u?.gender || '',
        };
      }),
      ...viewEvents.map((ve) => {
        const u = ve.userId ? userMap.get(String(ve.userId)) : null;
        return {
          location: ve.location || u?.location || '',
          city: u?.city || '',
          ageGroup: ve.ageGroup || u?.ageGroup || '',
          gender: ve.gender || u?.gender || '',
        };
      }),
    ];

    const dateCandidates = [
      ...viewEvents.map((v) => new Date(v.createdAt).getTime()),
      ...voteEvents.map((v) => new Date(v.createdAt).getTime()),
    ].filter((t) => !Number.isNaN(t));

    const end = endDt || new Date();
    const start =
      startDt ||
      (dateCandidates.length > 0
        ? new Date(Math.max(Math.min(...dateCandidates), end.getTime() - 60 * 86400000))
        : new Date(end.getTime() - 29 * 86400000));

    const dateKeys = buildDateRangeKeys(start, end);
    const { timeline, trendSummary } = buildDailyBucketsAndCalendar({
      dateKeys,
      viewEvents,
      voteEvents,
      comments: [],
      markers,
      calendarMonth: req.query.calendarMonth,
    });

    const eventViewCount = viewEvents.filter((v) => v.entityType === 'event').length;
    const effectiveEventViews =
      !hasDateFilter && eventViewCount === 0 ? event.views || 0 : eventViewCount;

    const votesByPoll = new Map();
    for (const v of rawVotes) {
      const pid = String(v.pollId);
      if (!votesByPoll.has(pid)) votesByPoll.set(pid, new Map());
      const m = votesByPoll.get(pid);
      m.set(String(v.optionId), (m.get(String(v.optionId)) || 0) + 1);
    }

    const pollBreakdown = polls.map((p) => {
      const pid = String(p._id);
      const pVoteEvents = voteEvents.filter((ve) => String(ve.pollId) === pid);
      const optMap = votesByPoll.get(pid) || new Map();
      const total = [...optMap.values()].reduce((s, c) => s + c, 0);
      let topOpt = null;
      for (const opt of p.options || []) {
        const cnt = optMap.get(String(opt._id)) || 0;
        if (!topOpt || cnt > topOpt.count) {
          topOpt = {
            text: opt.text,
            count: cnt,
            pct: total > 0 ? Math.round((cnt / total) * 100) : 0,
          };
        }
      }
      return {
        _id: pid,
        question: p.question,
        status: p.status,
        views: p.views || 0,
        votes: pVoteEvents.length,
        newVotes: pVoteEvents.filter((v) => !v.isChange).length,
        switches: pVoteEvents.filter((v) => v.isChange).length,
        topOption: topOpt,
      };
    });

    const markerImpacts = markers.map((m) => {
      const mTime = new Date(m.markerDate).getTime();
      const windowMs = 48 * 60 * 60 * 1000;
      const votesBefore = voteEvents.filter((ve) => {
        const t = new Date(ve.createdAt).getTime();
        return t >= mTime - windowMs && t < mTime;
      }).length;
      const votesAfter = voteEvents.filter((ve) => {
        const t = new Date(ve.createdAt).getTime();
        return t >= mTime && t <= mTime + windowMs;
      }).length;
      return {
        _id: String(m._id),
        title: m.title,
        description: m.description || '',
        markerDate: m.markerDate,
        color: m.color || 'red',
        votesBefore48h: votesBefore,
        votesAfter48h: votesAfter,
        delta: votesAfter - votesBefore,
      };
    });

    res.json({
      event: {
        _id: String(event._id),
        name: event.name,
        customTitle: event.customTitle || event.name,
        slug: event.slug,
        description: event.description || '',
        eventDate: event.eventDate,
        endDate: event.endDate,
        categories: event.categoryIds || [],
        cumulativeViews: event.views || 0,
      },
      metrics: {
        eventViews: effectiveEventViews,
        linkedPollsCount: polls.length,
        linkedArticlesCount: linkedArticles.length,
        markersCount: markers.length,
        totalVotes: voteEvents.length,
        newVotes: voteEvents.filter((v) => !v.isChange).length,
        switches: voteEvents.filter((v) => v.isChange).length,
        uniqueParticipants: userIds.length,
      },
      polls: pollBreakdown,
      linkedArticles,
      markerImpacts,
      audienceDemographics: {
        locations: buildDemographicSummary(demoRecords, (r) => r.location),
        cities: buildDemographicSummary(demoRecords, (r) => r.city),
        ageGroups: buildDemographicSummary(demoRecords, (r) => r.ageGroup, AGE_GROUP_ORDER),
        genders: buildDemographicSummary(demoRecords, (r) => r.gender, GENDER_ORDER),
      },
      timeline,
      trendSummary,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/users - User-level directory with vote/switch/comment counts
router.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const users = await User.find()
      .select(
        'name username email phone authProvider age ageGroup gender country location city isActive isVerified streakCount badges createdAt lastVotedAt'
      )
      .sort({ createdAt: -1 })
      .lean();

    const [voteAgg, switchAgg, commentAgg, viewAgg] = await Promise.all([
      Vote.aggregate([{ $group: { _id: '$userId', count: { $sum: 1 } } }]),
      VoteEvent.aggregate([
        { $match: { isChange: true } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ]),
      Comment.aggregate([
        { $match: { moderationStatus: { $ne: 'permanently_deleted' } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ]),
      ViewEvent.aggregate([
        { $match: { userId: { $ne: null } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ]),
    ]);

    const voteMap = new Map(voteAgg.map((v) => [String(v._id), v.count]));
    const switchMap = new Map(switchAgg.map((s) => [String(s._id), s.count]));
    const commentMap = new Map(commentAgg.map((c) => [String(c._id), c.count]));
    const viewMap = new Map(viewAgg.map((v) => [String(v._id), v.count]));

    let items = users.map((u) => {
      const uid = String(u._id);
      return {
        ...u,
        votesCount: voteMap.get(uid) || 0,
        voteChangesCount: switchMap.get(uid) || 0,
        commentsCount: commentMap.get(uid) || 0,
        viewsCount: viewMap.get(uid) || 0,
      };
    });

    if (q) {
      items = items.filter((u) =>
        [u.name, u.username, u.email, u.phone, u.location, u.city, u.country]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q))
      );
    }

    res.json({ total: items.length, items });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/users/:id - Full user profile with polls voted, vote history, comments, views & reports
router.get('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }
    const user = await User.findById(req.params.id)
      .select('-passwordHash -resetToken -resetTokenExpires')
      .populate('followedCategories', 'name slug')
      .lean();
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const [votes, voteHistoryRaw, comments, viewsRaw, reports, totalViewsCount] = await Promise.all([
      Vote.find({ userId: user._id })
        .populate('pollId', 'question status options createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      VoteEvent.find({ userId: user._id })
        .populate('pollId', 'question status options')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Comment.find({ userId: user._id, moderationStatus: { $ne: 'permanently_deleted' } })
        .populate('articleId', 'title slug')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      ViewEvent.find({ userId: user._id })
        .populate('categoryId', 'name slug')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      AbuseReport.find({ reportedBy: user._id })
        .populate('articleId', 'title slug')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      ViewEvent.countDocuments({ userId: user._id }),
    ]);

    const currentVotes = votes.map((v) => {
      const opt = (v.pollId?.options || []).find((o) => String(o._id) === String(v.optionId));
      return {
        _id: v._id,
        pollId: v.pollId?._id || null,
        pollQuestion: v.pollId?.question || 'Deleted poll',
        pollStatus: v.pollId?.status || '',
        optionText: opt?.text || 'Selected option',
        location: v.location || '',
        createdAt: v.createdAt,
      };
    });

    const voteHistory = voteHistoryRaw.map((ev) => {
      const opts = ev.pollId?.options || [];
      const opt = opts.find((o) => String(o._id) === String(ev.optionId));
      const prevOpt = ev.previousOptionId
        ? opts.find((o) => String(o._id) === String(ev.previousOptionId))
        : null;
      return {
        _id: ev._id,
        pollId: ev.pollId?._id || null,
        pollQuestion: ev.pollId?.question || 'Deleted poll',
        pollStatus: ev.pollId?.status || '',
        optionText: opt?.text || 'Selected option',
        previousOptionText: prevOpt?.text || '',
        isChange: Boolean(ev.isChange),
        changeReason: ev.changeReason || '',
        location: ev.location || '',
        createdAt: ev.createdAt,
      };
    });

    // Resolve entity titles/slugs for viewed articles, polls, and events
    const articleIds = [];
    const pollIds = [];
    const eventIds = [];
    for (const vw of viewsRaw) {
      if (!vw.entityId) continue;
      if (vw.entityType === 'article') articleIds.push(vw.entityId);
      else if (vw.entityType === 'poll') pollIds.push(vw.entityId);
      else if (vw.entityType === 'event') eventIds.push(vw.entityId);
    }

    const [viewedArticles, viewedPolls, viewedEvents] = await Promise.all([
      articleIds.length ? Article.find({ _id: { $in: articleIds } }).select('title slug').lean() : [],
      pollIds.length ? Poll.find({ _id: { $in: pollIds } }).select('question status').lean() : [],
      eventIds.length
        ? Event.find({ _id: { $in: eventIds } }).select('name customTitle slug').lean()
        : [],
    ]);

    const articleMap = new Map(viewedArticles.map((a) => [String(a._id), a]));
    const pollMap = new Map(viewedPolls.map((p) => [String(p._id), p]));
    const eventMap = new Map(viewedEvents.map((e) => [String(e._id), e]));

    const views = viewsRaw.map((vw) => {
      const eid = String(vw.entityId);
      let entityTitle = 'Deleted item';
      let entitySlug = '';
      if (vw.entityType === 'article') {
        const a = articleMap.get(eid);
        entityTitle = a?.title || 'Deleted article';
        entitySlug = a?.slug || '';
      } else if (vw.entityType === 'poll') {
        const p = pollMap.get(eid);
        entityTitle = p?.question || 'Deleted poll';
      } else if (vw.entityType === 'event') {
        const e = eventMap.get(eid);
        entityTitle = e?.customTitle || e?.name || 'Deleted event';
        entitySlug = e?.slug || '';
      }
      return {
        _id: vw._id,
        entityType: vw.entityType,
        entityId: vw.entityId,
        entityTitle,
        entitySlug,
        categoryName: vw.categoryId?.name || '',
        location: vw.location || '',
        createdAt: vw.createdAt,
      };
    });

    res.json({
      user,
      summary: {
        votesCount: currentVotes.length,
        voteChangesCount: voteHistory.filter((h) => h.isChange).length,
        commentsCount: comments.length,
        viewsCount: totalViewsCount,
        reportsCount: reports.length,
      },
      currentVotes,
      voteHistory,
      comments,
      views,
      reports,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
