import 'dotenv/config';
import mongoose from 'mongoose';

import Category from './models/Category.js';
import Poll from './models/Poll.js';
import Article from './models/Article.js';
import Vote from './models/Vote.js';
import VoteEvent from './models/VoteEvent.js';
import Event from './models/Event.js';
import Comment from './models/Comment.js';
import AbuseReport from './models/AbuseReport.js';
import BlacklistedWord from './models/BlacklistedWord.js';
import SiteConfig from './models/SiteConfig.js';
import Sponsorship from './models/Sponsorship.js';
import User from './models/User.js';

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/public-says-v2';

function daysOffset(days, hour = 14, minute = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}

async function seed() {
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  console.log('Connected to MongoDB for demo seeding...');

  // 1. Clean wipe of all test data
  await Promise.all([
    Category.deleteMany({}),
    Poll.deleteMany({}),
    Article.deleteMany({}),
    Vote.deleteMany({}),
    VoteEvent.deleteMany({}),
    Event.deleteMany({}),
    Comment.deleteMany({}),
    AbuseReport.deleteMany({}),
    BlacklistedWord.deleteMany({}),
    SiteConfig.deleteMany({}),
    Sponsorship.deleteMany({}),
    User.deleteMany({}),
  ]);
  console.log('Cleared all existing collections.');

  // 2. Categories
  const categories = await Category.insertMany([
    {
      name: 'News',
      slug: 'news',
      description: 'Breaking headlines, civic updates, and national briefings.',
      order: 0,
      isActive: true,
    },
    {
      name: 'Politics',
      slug: 'politics',
      description: 'Policy debates, governance, and public opinion on legislation.',
      order: 1,
      isActive: true,
    },
    {
      name: 'Sports',
      slug: 'sports',
      description: 'Match previews, tournament predictions, and tactical breakdowns.',
      order: 2,
      isActive: true,
    },
    {
      name: 'Entertainment',
      slug: 'entertainment',
      description: 'Cinema, streaming culture, music, and awards buzz.',
      order: 3,
      isActive: true,
    },
    {
      name: 'Technology',
      slug: 'technology',
      description: 'AI models, startups, consumer hardware, and digital policy.',
      order: 4,
      isActive: true,
    },
  ]);

  const catMap = Object.fromEntries(categories.map((c) => [c.slug, c._id]));

  // 3. Demo Users (26 voters across states + demographics)
  const userSeeds = [
    {
      name: 'Prasad Kulkarni',
      phone: '+919876543210',
      email: 'prasad@publicsays.demo',
      authProvider: 'phone_otp',
      location: 'Maharashtra',
      ageGroup: '25-34',
      gender: 'Male',
      streakCount: 7,
      badges: ['First Vote', '7-Day Streak'],
      followedCategories: [catMap.sports, catMap.technology, catMap.news],
      followedTags: ['cricket', 'ai', 'policy'],
    },
    { name: 'Ananya Sharma', phone: '+919811100001', email: 'ananya@demo.test', location: 'Delhi', ageGroup: '25-34', gender: 'Female', streakCount: 5 },
    { name: 'Rohan Mehta', phone: '+919811100002', email: 'rohan@demo.test', location: 'Maharashtra', ageGroup: '18-24', gender: 'Male', streakCount: 3 },
    { name: 'Vikram Nair', phone: '+919811100003', email: 'vikram@demo.test', location: 'Karnataka', ageGroup: '35-44', gender: 'Male', streakCount: 6 },
    { name: 'Meera Iyer', phone: '+919811100004', email: 'meera@demo.test', location: 'Tamil Nadu', ageGroup: '25-34', gender: 'Female', streakCount: 4 },
    { name: 'Kabir Verma', phone: '+919811100005', email: 'kabir@demo.test', location: 'Delhi', ageGroup: '18-24', gender: 'Male', streakCount: 2 },
    { name: 'Sneha Patel', phone: '+919811100006', email: 'sneha@demo.test', location: 'Gujarat', ageGroup: '25-34', gender: 'Female', streakCount: 4 },
    { name: 'Arjun Deshmukh', phone: '+919811100007', email: 'arjun@demo.test', location: 'Maharashtra', ageGroup: '35-44', gender: 'Male', streakCount: 8 },
    { name: 'Divya Krishnan', phone: '+919811100008', email: 'divya@demo.test', location: 'Karnataka', ageGroup: '25-34', gender: 'Female', streakCount: 3 },
    { name: 'Siddharth Roy', phone: '+919811100009', email: 'siddharth@demo.test', location: 'West Bengal', ageGroup: '35-44', gender: 'Male', streakCount: 2 },
    { name: 'Neha Joshi', phone: '+919811100010', email: 'neha@demo.test', location: 'Maharashtra', ageGroup: '18-24', gender: 'Female', streakCount: 1 },
    { name: 'Aditya Rao', phone: '+919811100011', email: 'aditya@demo.test', location: 'Karnataka', ageGroup: '25-34', gender: 'Male', streakCount: 4 },
    { name: 'Pooja Malhotra', phone: '+919811100012', email: 'pooja@demo.test', location: 'Delhi', ageGroup: '35-44', gender: 'Female', streakCount: 2 },
    { name: 'Karthik Subramanian', phone: '+919811100013', email: 'karthik@demo.test', location: 'Tamil Nadu', ageGroup: '45+', gender: 'Male', streakCount: 3 },
    { name: 'Ishita Sen', phone: '+919811100014', email: 'ishita@demo.test', location: 'West Bengal', ageGroup: '25-34', gender: 'Female', streakCount: 2 },
    { name: 'Devansh Shah', phone: '+919811100015', email: 'devansh@demo.test', location: 'Gujarat', ageGroup: '18-24', gender: 'Male', streakCount: 5 },
    { name: 'Tanvi Gokhale', phone: '+919811100016', email: 'tanvi@demo.test', location: 'Maharashtra', ageGroup: '25-34', gender: 'Female', streakCount: 2 },
    { name: 'Manish Tiwari', phone: '+919811100017', email: 'manish@demo.test', location: 'Delhi', ageGroup: '45+', gender: 'Male', streakCount: 1 },
    { name: 'Riya Kapoor', phone: '+919811100018', email: 'riya@demo.test', location: 'Maharashtra', ageGroup: '18-24', gender: 'Female', streakCount: 3 },
    { name: 'Nikhil Menon', phone: '+919811100019', email: 'nikhil@demo.test', location: 'Karnataka', ageGroup: '25-34', gender: 'Male', streakCount: 2 },
    { name: 'Shreya Chatterjee', phone: '+919811100020', email: 'shreya@demo.test', location: 'West Bengal', ageGroup: '25-34', gender: 'Female', streakCount: 1 },
    { name: 'Varun Bansal', phone: '+919811100021', email: 'varun@demo.test', location: 'Delhi', ageGroup: '35-44', gender: 'Male', streakCount: 3 },
    { name: 'Aarti Reddy', phone: '+919811100022', email: 'aarti@demo.test', location: 'Karnataka', ageGroup: '25-34', gender: 'Female', streakCount: 2 },
    { name: 'Saurabh Joshi', phone: '+919811100023', email: 'saurabh@demo.test', location: 'Maharashtra', ageGroup: '35-44', gender: 'Male', streakCount: 4 },
    { name: 'Kriti Agarwal', phone: '+919811100024', email: 'kriti@demo.test', location: 'Gujarat', ageGroup: '25-34', gender: 'Female', streakCount: 2 },
    { name: 'Harshvardhan Singh', phone: '+919811100025', email: 'harsh@demo.test', location: 'Delhi', ageGroup: '18-24', gender: 'Male', streakCount: 1 },
  ].map((u) => ({
    ...u,
    isVerified: true,
    consentGiven: true,
    lastVotedAt: daysOffset(0, 10, 0),
    badges: u.badges || ['First Vote'],
  }));

  const users = await User.insertMany(userSeeds);

  // 4. Polls (covering immediate, after_close, scheduled, never, minVotes threshold, and editable)
  const championsPoll = await Poll.create({
    question: 'Who will win the Champions Trophy 2026?',
    options: [
      { text: 'India' },
      { text: 'Australia' },
      { text: 'England' },
      { text: 'South Africa' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(4, 22, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'scheduled',
      revealAt: daysOffset(5, 23, 0),
    },
  });
  championsPoll.correctAnswerConfig.correctOptionId = championsPoll.options[0]._id;
  await championsPoll.save();

  const aiPoll = await Poll.create({
    question: 'Will open-weight AI models overtake proprietary APIs in enterprise adoption by 2027?',
    options: [
      { text: 'Yes, for most workloads' },
      { text: 'Only for specialized tasks' },
      { text: 'No, proprietary APIs will lead' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(10, 20, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  const transitPoll = await Poll.create({
    question: 'Should municipal transit be fare-free during severe AQI pollution days?',
    options: [
      { text: 'Yes, fully subsidized' },
      { text: '50% peak-hour discount' },
      { text: 'No, expand bus fleet instead' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: null,
      chartsDisabled: false,
      minVotesToShowCharts: 10,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'immediate',
      revealAt: null,
    },
  });
  transitPoll.correctAnswerConfig.correctOptionId = transitPoll.options[0]._id;
  await transitPoll.save();

  const streamingPoll = await Poll.create({
    question: 'Which format had the strongest viewer retention on streaming platforms this year?',
    options: [
      { text: 'Crime & Thriller Series' },
      { text: 'Regional Language Dramas' },
      { text: 'True-Crime & Sports Docs' },
      { text: 'Original Feature Films' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(8, 18, 0),
      chartsDisabled: false,
      minVotesToShowCharts: 10,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  // Below-threshold poll (5 votes vs 10 needed — great to demo minVotes gate!)
  const highwayPoll = await Poll.create({
    question: 'Should national expressways introduce dynamic congestion pricing on holiday weekends?',
    options: [
      { text: 'Yes, smooths peak traffic' },
      { text: 'Commercial trucks only' },
      { text: 'No, keep standard toll rates' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: false,
      closesAt: daysOffset(12, 20, 0),
      chartsDisabled: false,
      minVotesToShowCharts: 10,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  // Scheduled results reveal poll
  const codingPoll = await Poll.create({
    question: 'Should AI & computing literacy be mandatory from Grade 6 nationwide?',
    options: [
      { text: 'Yes, core curriculum' },
      { text: 'Offer as an elective track' },
      { text: 'Focus on math & science basics' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: false,
      resultsVisibility: 'scheduled',
      resultsVisibleAt: daysOffset(5, 12, 0),
      allowEditVote: true,
      closesAt: daysOffset(7, 20, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  // Closed poll (after_close revealed)
  const odiRulePoll = await Poll.create({
    question: 'Did the revised ODI Powerplay fielding restriction create fairer contests?',
    options: [
      { text: 'Yes, balanced bat vs ball' },
      { text: 'Minimal difference' },
      { text: 'No, tilted too far to bowlers' },
    ],
    status: 'Closed',
    votingSettings: {
      showResultsImmediately: false,
      resultsVisibility: 'after_close',
      resultsVisibleAt: null,
      allowEditVote: false,
      closesAt: daysOffset(-2, 22, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  // Never-show-results private poll
  const privatePulsePoll = await Poll.create({
    question: 'Reader Pulse: Which beat deserves deeper investigative series in 2027?',
    options: [
      { text: 'Climate & Clean Energy' },
      { text: 'City Infrastructure & Transit' },
      { text: 'AI & Deep Tech Economy' },
      { text: 'Cinema & Cultural Criticism' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: false,
      resultsVisibility: 'never',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(14, 20, 0),
      chartsDisabled: true,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  const gridBatteryPoll = await Poll.create({
    question: 'Will 4-hour utility battery storage beat gas & diesel peaker costs in metros by 2028?',
    options: [
      { text: 'Yes, auctions already beat peaker tariffs' },
      { text: 'Only when paired with rooftop solar' },
      { text: 'No, grid transmission upgrades will lag' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(9, 20, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'immediate',
      revealAt: null,
    },
  });
  gridBatteryPoll.correctAnswerConfig.correctOptionId = gridBatteryPoll.options[0]._id;
  await gridBatteryPoll.save();

  const evMandatePoll = await Poll.create({
    question: 'Should metro delivery fleets transition 100% to electric two-wheelers by 2027?',
    options: [
      { text: 'Yes, with battery-swap corridors' },
      { text: 'Phase in over 4 years' },
      { text: 'Keep incentives optional' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(11, 20, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  const passkeyPoll = await Poll.create({
    question: 'Which sign-in method do you trust most for banking and payments?',
    options: [
      { text: 'Device Passkey / Biometrics' },
      { text: 'Authenticator App (TOTP)' },
      { text: 'SMS One-Time Passcode' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      resultsVisibility: 'immediate',
      resultsVisibleAt: null,
      allowEditVote: true,
      closesAt: daysOffset(13, 21, 0),
      chartsDisabled: false,
      minVotesToShowCharts: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'immediate',
      revealAt: null,
    },
  });
  passkeyPoll.correctAnswerConfig.correctOptionId = passkeyPoll.options[0]._id;
  await passkeyPoll.save();

  // 5. Events (past events for timeline markers + 6 upcoming events for Home, Events Page & navbar highlight)
  const events = await Event.insertMany([
    {
      name: 'Champions Trophy Semi-Finals',
      customTitle: 'Semi-Final Doubleheader: India & Australia Advance',
      slug: 'champions-trophy-semi-finals',
      description: 'Two dramatic semi-final wins reshaped tournament favorites and sparked heavy voter switches.',
      heroImage: 'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(-11, 14, 30),
      endDate: daysOffset(-10, 22, 30),
      hasTime: true,
      categoryIds: [catMap.sports],
      pollIds: [championsPoll._id, odiRulePoll._id],
      pollId: championsPoll._id,
    },
    {
      name: 'Champions Trophy Grand Final',
      customTitle: 'Champions Trophy 2026',
      slug: 'champions-trophy-grand-final',
      description: 'Live predictions, tactical matchups, and fan pulse ahead of the championship decider.',
      heroImage: 'https://images.unsplash.com/photo-1531415074968-036ba1b575da?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(3, 14, 0),
      endDate: daysOffset(3, 22, 30),
      hasTime: true,
      categoryIds: [catMap.sports, catMap.news],
      pollIds: [championsPoll._id, odiRulePoll._id],
      pollId: championsPoll._id,
    },
    {
      name: 'Global AI Developers Summit',
      customTitle: 'Global AI Summit: Enterprise Model Benchmarks',
      slug: 'global-ai-developers-summit',
      description: 'Engineering leaders debated cost, latency, and privacy between open-weight and hosted frontier APIs.',
      heroImage: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(-9, 10, 0),
      endDate: daysOffset(-8, 18, 0),
      hasTime: true,
      categoryIds: [catMap.technology],
      pollIds: [aiPoll._id, codingPoll._id],
      pollId: aiPoll._id,
    },
    {
      name: 'Open Model Benchmark Release',
      customTitle: 'Open-Weight V4 Benchmarks Published',
      slug: 'open-model-benchmark-release',
      description: 'New open-weight checkpoints matched proprietary reasoning scores at 40% lower inference cost.',
      heroImage: 'https://images.unsplash.com/photo-1555949963-aa79dcee981c?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(-4, 11, 0),
      endDate: null,
      hasTime: true,
      categoryIds: [catMap.technology],
      pollIds: [aiPoll._id],
      pollId: aiPoll._id,
    },
    {
      name: 'Clean Air Mobility Townhall',
      customTitle: 'Clean Air & Urban Transit Council Hearing',
      slug: 'clean-air-mobility-townhall',
      description: 'City planners and commuters weighed emergency fare-free transit subsidies against fleet expansion.',
      heroImage: 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(-7, 16, 0),
      endDate: null,
      hasTime: true,
      categoryIds: [catMap.politics, catMap.news],
      pollIds: [transitPoll._id, highwayPoll._id],
      pollId: transitPoll._id,
    },
    {
      name: 'Streaming Critics Showcase',
      customTitle: 'Annual Streaming & Cinema Roundtable',
      slug: 'streaming-critics-showcase',
      description: 'Showrunners and critics break down audience retention trends across regional and thriller originals.',
      heroImage: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(6, 19, 0),
      endDate: daysOffset(7, 22, 0),
      hasTime: true,
      categoryIds: [catMap.entertainment],
      pollIds: [streamingPoll._id],
      pollId: streamingPoll._id,
    },
    {
      name: 'Digital Identity & Fintech Forum',
      customTitle: 'Fintech Security Summit: Passkeys & Fraud',
      slug: 'digital-identity-fintech-forum',
      description: 'Security engineers and retail banks compare FIDO2 passkeys against SMS OTPs for payment authentication.',
      heroImage: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(1, 18, 0),
      endDate: daysOffset(1, 21, 0),
      hasTime: true,
      categoryIds: [catMap.technology, catMap.news],
      pollIds: [passkeyPoll._id, aiPoll._id],
      pollId: passkeyPoll._id,
    },
    {
      name: 'Clean Energy & Grid Storage Expo',
      customTitle: 'Metro Grid Storage & Clean Energy Expo',
      slug: 'clean-energy-grid-storage-expo',
      description: 'Utility regulators review four-hour battery tender economics and clean peak dispatch schedules.',
      heroImage: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(5, 11, 30),
      endDate: daysOffset(5, 17, 30),
      hasTime: true,
      categoryIds: [catMap.news, catMap.politics],
      pollIds: [gridBatteryPoll._id, transitPoll._id],
      pollId: gridBatteryPoll._id,
    },
    {
      name: 'Urban EV & Mobility Policy Dialogue',
      customTitle: 'Urban EV Fleet & Charging Policy Forum',
      slug: 'urban-ev-mobility-policy-dialogue',
      description: 'Logistics operators, commuters, and policymakers debate last-mile electric fleet mandates and swap stations.',
      heroImage: 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(9, 10, 0),
      endDate: null,
      hasTime: true,
      categoryIds: [catMap.technology, catMap.politics],
      pollIds: [evMandatePoll._id, highwayPoll._id],
      pollId: evMandatePoll._id,
    },
    {
      name: 'Summer Cricket Rules & Fan Townhall',
      customTitle: 'Summer Cricket Format & Fan Rules Townhall',
      slug: 'summer-cricket-rules-fan-townhall',
      description: 'Former players and fan clubs review ODI fielding circles, impact rules, and stadium upgrades.',
      heroImage: 'https://images.unsplash.com/photo-1562077772-3bd90403f7f0?w=800&h=600&fit=crop&q=80',
      eventDate: daysOffset(12, 16, 0),
      endDate: daysOffset(12, 20, 0),
      hasTime: true,
      categoryIds: [catMap.sports],
      pollIds: [championsPoll._id, odiRulePoll._id],
      pollId: championsPoll._id,
    },
  ]);

  // Link primary & multiple events back onto polls
  championsPoll.eventIds = [events[0]._id, events[1]._id, events[9]._id];
  championsPoll.eventId = events[1]._id;
  aiPoll.eventIds = [events[2]._id, events[3]._id, events[6]._id];
  aiPoll.eventId = events[2]._id;
  transitPoll.eventIds = [events[4]._id, events[7]._id];
  transitPoll.eventId = events[4]._id;
  highwayPoll.eventIds = [events[4]._id, events[8]._id];
  highwayPoll.eventId = events[4]._id;
  odiRulePoll.eventIds = [events[0]._id, events[1]._id, events[9]._id];
  odiRulePoll.eventId = events[0]._id;
  streamingPoll.eventIds = [events[5]._id];
  streamingPoll.eventId = events[5]._id;
  gridBatteryPoll.eventIds = [events[7]._id];
  gridBatteryPoll.eventId = events[7]._id;
  evMandatePoll.eventIds = [events[8]._id];
  evMandatePoll.eventId = events[8]._id;
  passkeyPoll.eventIds = [events[6]._id];
  passkeyPoll.eventId = events[6]._id;
  await Promise.all([
    championsPoll.save(),
    aiPoll.save(),
    transitPoll.save(),
    highwayPoll.save(),
    odiRulePoll.save(),
    streamingPoll.save(),
    gridBatteryPoll.save(),
    evMandatePoll.save(),
    passkeyPoll.save(),
  ]);

  // 6. Articles (23 Published + 1 Scheduled + 1 Draft)
  const articles = await Article.insertMany([
    {
      title: 'Champions Trophy Final Preview: Tactical Matchups That Could Decide the Title',
      slug: 'champions-trophy-final-preview',
      excerpt: 'Breaking down new-ball swing, middle-over spin matchups, and death bowling rotations ahead of Sunday.',
      content:
        '<h2>Key Tactical Battlegrounds</h2><p>Both finalists arrive with unbeaten knockout momentum. Top-order composure against early seam movement will likely shape the first ten overs.</p><blockquote><p>Whoever controls overs 11 to 35 with economical spin will dictate the chase.</p></blockquote><h3>What Fans Are Watching</h3><ul><li><strong>Powerplay aggression:</strong> Can the openers clear the infield without early wickets?</li><li><strong>Death overs execution:</strong> Yorkers and slower bouncers under lights.</li></ul><p>Check the <a href="/event/champions-trophy-grand-final" target="_blank" rel="noopener noreferrer">Champions Trophy Event Hub</a> for linked fixtures and live polls.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1531415074968-036ba1b575da?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.sports,
      tags: ['champions-trophy', 'cricket', 'final'],
      status: 'Published',
      views: 1420,
      pollId: championsPoll._id,
      createdAt: daysOffset(-15, 9, 0),
    },
    {
      title: "India's Road to the Final: Consistency Under Knockout Pressure",
      slug: 'indias-road-to-the-final',
      excerpt: 'How adaptable middle-order partnerships and disciplined death bowling carried the squad through the semi-finals.',
      content:
        '<h2>Built for Pressure Chases</h2><p>From the opening group match to the semi-final win, <strong>India</strong> leaned on calm strike rotation and sharp fielding rotations.</p><p>With all-rounders extending batting depth down to number eight, the team has absorbed early breakthroughs without losing scoring tempo.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.sports,
      tags: ['champions-trophy', 'india', 'cricket'],
      status: 'Published',
      views: 980,
      pollId: championsPoll._id,
      createdAt: daysOffset(-11, 16, 0),
    },
    {
      title: 'Open-Weight AI Models Gain Real Ground in Enterprise Production',
      slug: 'open-weight-ai-models-enterprise',
      excerpt: 'Engineering teams weigh latency, data residency, and fine-tuning control against hosted frontier APIs.',
      content:
        '<h2>The Hybrid Router Shift</h2><p>Enterprise architects are increasingly deploying <strong>hybrid model routers</strong>—pairing open-weight checkpoints for high-volume classification and RAG with hosted APIs for complex edge cases.</p><blockquote><p>Latest benchmark releases show open-weight models closing the reasoning gap at substantially lower per-token cost.</p></blockquote><h3>Top Adoption Drivers</h3><ul><li>Predictable latency on dedicated GPUs</li><li>Full VPC data privacy compliance</li><li>Domain-specific LoRA fine-tuning</li></ul>',
      featuredImage: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['ai', 'enterprise', 'open-source'],
      status: 'Published',
      views: 1290,
      pollId: aiPoll._id,
      createdAt: daysOffset(-13, 11, 0),
    },
    {
      title: 'Clean Air Transit Proposal Enters City Council Review',
      slug: 'clean-air-transit-proposal',
      excerpt: 'Draft legislation aims to encourage metro and bus ridership whenever urban AQI crosses severe thresholds.',
      content:
        '<h2>Subsidies vs. Capacity</h2><p>Council members heard testimony from commuter unions and transit economists during this week’s townhall. Proponents argue fare-free AQI days deliver immediate mode shift, while skeptics favor expanding peak-hour bus frequency first.</p><ul><li>Estimated 14% drop in peak private car trips during trial weeks</li><li>Funding proposed via green congestion surcharge</li></ul>',
      featuredImage: 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.politics,
      tags: ['transit', 'policy', 'clean-air'],
      status: 'Published',
      views: 870,
      pollId: transitPoll._id,
      createdAt: daysOffset(-10, 10, 0),
    },
    {
      title: 'Why Regional Thrillers Are Leading Streaming Completion Rates',
      slug: 'regional-thrillers-leading-streaming',
      excerpt: 'Tighter six-episode pacing and grounded local settings are outperforming big-budget tentpoles.',
      content:
        '<h2>Audience Retention Over Hype</h2><p>Platform analysts report that viewers finish grounded regional crime dramas at nearly twice the rate of sprawling multi-season franchises.</p><p>Critics point to crisp writing, authentic dialogue, and word-of-mouth momentum over opening-weekend marketing blitzes.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.entertainment,
      tags: ['streaming', 'cinema', 'series'],
      status: 'Published',
      views: 760,
      pollId: streamingPoll._id,
      createdAt: daysOffset(-8, 15, 0),
    },
    {
      title: 'Expressway Authorities Weigh Dynamic Holiday Toll Pricing',
      slug: 'expressway-dynamic-holiday-toll-pricing',
      excerpt: 'Could variable peak-hour tolls cut three-hour long-weekend bottlenecks at major highway plazas?',
      content:
        '<h2>Managing Long-Weekend Gridlock</h2><p>Transport researchers proposed off-peak toll rebates paired with slight surcharges during Friday evening rush hours.</p><p>Commuter associations remain divided on whether public transit alternatives are reliable enough to make dynamic pricing fair.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1449824913935-59a10b8d2000?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.news,
      tags: ['infrastructure', 'highways', 'transport'],
      status: 'Published',
      views: 640,
      pollId: highwayPoll._id,
      createdAt: daysOffset(-6, 9, 30),
    },
    {
      title: 'Schools Debate Mandatory AI & Computing Literacy From Grade 6',
      slug: 'schools-debate-mandatory-ai-literacy',
      excerpt: 'Educators weigh hands-on computational thinking against preserving core math and language hours.',
      content:
        '<h2>Preparing Students for an AI-Native Workforce</h2><p>State education boards are reviewing pilot curricula that introduce data literacy, prompt critique, and basic Python logic in middle school.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['education', 'ai', 'curriculum'],
      status: 'Published',
      views: 530,
      pollId: codingPoll._id,
      createdAt: daysOffset(-5, 12, 0),
    },
    {
      title: 'Post-Tournament Review: How Powerplay Fielding Tweaks Changed ODIs',
      slug: 'powerplay-fielding-tweaks-odi-review',
      excerpt: 'A data-backed look at boundary rates and middle-over wickets since the updated fielding circle rules.',
      content:
        '<h2>Restoring the Bat-Ball Balance</h2><p>With one extra fielder allowed outside the ring in overs 11–40, run rates dipped slightly while tactical dot-ball pressure returned to one-day cricket.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1587280501635-68a0e82cd5ff?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.sports,
      tags: ['cricket', 'odi', 'rules'],
      status: 'Published',
      views: 710,
      pollId: odiRulePoll._id,
      createdAt: daysOffset(-9, 13, 0),
    },
    {
      title: 'Urban Heat Action Plans: What Cities Are Changing Before Next Summer',
      slug: 'urban-heat-action-plans-cities',
      excerpt: 'Cool-roof mandates, shaded bus shelters, and early-warning AQI & heat alerts expand across metros.',
      content:
        '<h2>Designing Cooler Neighborhoods</h2><p>Municipal corporations are pairing reflective roof coatings on public buildings with ward-level hydration kiosks and shaded transit corridors.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.news,
      tags: ['climate', 'cities', 'policy'],
      status: 'Published',
      views: 495,
      pollId: privatePulsePoll._id,
      createdAt: daysOffset(-3, 8, 30),
    },
    {
      title: 'Municipal Budget Priorities: Voters Call for Faster Last-Mile Metro Links',
      slug: 'municipal-budget-last-mile-metro',
      excerpt: 'Feeder electric shuttles and pedestrian walkways top citizen feedback ahead of budget voting.',
      content:
        '<h2>Bridging the Last Mile</h2><p>Ward consultations across four metro corridors highlighted safe footpaths and predictable feeder buses as the biggest unlock for rail ridership.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1494522855154-9297ac14b55f?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.politics,
      tags: ['transit', 'budget', 'cities'],
      status: 'Published',
      views: 420,
      pollId: transitPoll._id,
      createdAt: daysOffset(-2, 11, 0),
    },
    {
      title: 'Independent Cinema Finds Bigger Theatrical Windows via Festival Buzz',
      slug: 'independent-cinema-festival-buzz',
      excerpt: 'Word-of-mouth screenings in Tier-2 cities are helping mid-budget films sustain four-week runs.',
      content:
        '<h2>Beyond Opening Friday</h2><p>Distributors are experimenting with staggered regional releases fueled by festival audience awards and college film-club screenings.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.entertainment,
      tags: ['cinema', 'indie', 'box-office'],
      status: 'Published',
      views: 390,
      pollId: streamingPoll._id,
      createdAt: daysOffset(-1, 15, 0),
    },
    {
      title: 'Battery Swapping Standards: Draft Policy Up for Public Comment',
      slug: 'battery-swapping-standards-draft',
      excerpt: 'Interoperable two-wheeler battery packs could halve delivery fleet charging downtime.',
      content:
        '<p>Industry working groups submitted standardized connector specs for review ahead of next week’s public consultation.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['ev', 'policy', 'tech'],
      status: 'Scheduled',
      scheduledAt: daysOffset(2, 10, 0),
      pollId: null,
      createdAt: daysOffset(0, 8, 0),
    },
    {
      title: 'Draft: Local Stadium Accessibility Upgrades Ahead of Summer Fixtures',
      slug: 'draft-stadium-accessibility-upgrades',
      excerpt: 'Working notes on ramp expansions, shaded concourses, and digital ticketing.',
      content: '<p>Editorial draft pending confirmation from stadium authorities.</p>',
      featuredImage: '',
      categoryId: catMap.sports,
      tags: ['cricket', 'infrastructure'],
      status: 'Draft',
      pollId: null,
      createdAt: daysOffset(0, 7, 0),
    },
    // Additional Published Articles across all 5 categories so Home, New Posts, Popular Posts & Category Grids stay full
    {
      title: 'Spin Strategy Under Lights: Why Left-Arm Wrist Spinners Dominated Group Play',
      slug: 'spin-strategy-under-lights-champions-trophy',
      excerpt: 'Match analytics reveal sharp dip in boundary percentages against late drift in evening fixtures.',
      content:
        '<h2>Evening Dew vs. Grip</h2><p>Bowling coaches highlighted seam angle and subtle pace variations through overs 15 to 35 as decisive weapons even under humid floodlights.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1562077772-3bd90403f7f0?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.sports,
      tags: ['cricket', 'analytics', 'champions-trophy'],
      status: 'Published',
      views: 685,
      pollId: championsPoll._id,
      createdAt: daysOffset(-1, 18, 0),
    },
    {
      title: 'Fast Bowling Workload Telemetry Enters Domestic Red-Ball Tournaments',
      slug: 'fast-bowling-workload-telemetry-domestic',
      excerpt: 'Wearable GPS vests and spell limits aim to cut stress fractures among emerging pace bowlers.',
      content:
        '<h2>Keeping Pacers Fresh Year-Round</h2><p>Sports science panels across regional academies adopted shared bowling-load dashboards to coordinate domestic and international calendars.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.sports,
      tags: ['sports-science', 'bowling', 'cricket'],
      status: 'Published',
      views: 510,
      pollId: null,
      createdAt: daysOffset(-2, 17, 0),
    },
    {
      title: 'Edge Inference Chips Bring Sub-20ms Voice Assistants to Offline Devices',
      slug: 'edge-inference-chips-offline-voice',
      excerpt: 'Quantized 3B parameter models now run locally on mid-range NPUs without cloud roundtrips.',
      content:
        '<h2>Privacy-First Local AI</h2><p>Hardware vendors showcased battery-efficient neural accelerators running multilingual transcription completely on-device.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1555949963-aa79dcee981c?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['hardware', 'ai', 'edge'],
      status: 'Published',
      views: 615,
      pollId: aiPoll._id,
      createdAt: daysOffset(-1, 10, 15),
    },
    {
      title: 'Passkey Adoption Surpasses 60% Among Major Banking & Fintech Apps',
      slug: 'passkey-adoption-fintech-apps',
      excerpt: 'Phishing-resistant biometric sign-ins steadily replace SMS OTP delays for everyday transfers.',
      content:
        '<h2>Saying Goodbye to SMS OTP Fatigue</h2><p>Security audits indicate account-takeover fraud fell sharply after FIDO2 passkeys rolled out as default login credentials.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['security', 'fintech', 'authentication'],
      status: 'Published',
      views: 475,
      pollId: codingPoll._id,
      createdAt: daysOffset(-2, 14, 20),
    },
    {
      title: 'Public Grid Battery Auctions Unlock Peak Solar Evening Dispatch',
      slug: 'public-grid-battery-auctions-solar',
      excerpt: 'Four-hour utility storage tenders dip below natural gas peaker costs across three states.',
      content:
        '<h2>Solving the Sunset Ramp</h2><p>Grid operators awarded 2.4 GWh of co-located storage capacity designed to smooth evening peak demand without diesel backups.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.news,
      tags: ['energy', 'solar', 'grid'],
      status: 'Published',
      views: 560,
      pollId: privatePulsePoll._id,
      createdAt: daysOffset(-1, 12, 30),
    },
    {
      title: 'Coastal Rail Corridor Fast-Tracks Electrification Ahead of Monsoon Schedule',
      slug: 'coastal-rail-corridor-electrification',
      excerpt: 'Dual-track signaling upgrades promise 45-minute savings for daily intercity express commuters.',
      content:
        '<h2>Cleaner Intercity Freight & Commutes</h2><p>Engineering crews completed overhead traction tests along 180 kilometers of coastal viaducts this week.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.news,
      tags: ['rail', 'infrastructure', 'transport'],
      status: 'Published',
      views: 430,
      pollId: highwayPoll._id,
      createdAt: daysOffset(-1, 8, 45),
    },
    {
      title: 'National Freight Logistics Portal Cuts Highway Border Wait Times by a Third',
      slug: 'national-freight-logistics-portal-cut-waits',
      excerpt: 'Unified e-waybill verification lets interstate cold-chain trucks clear checkpoints nonstop.',
      content:
        '<h2>Faster Cold-Chain Farm-to-Market Transit</h2><p>Fleet operators reported faster turnaround times and reduced spoilage on perishable produce corridors.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.news,
      tags: ['logistics', 'highways', 'economy'],
      status: 'Published',
      views: 380,
      pollId: null,
      createdAt: daysOffset(-4, 16, 15),
    },
    {
      title: 'Digital Land Registry Pilot Aims to Eliminate Property Title Disputes',
      slug: 'digital-land-registry-pilot-property-titles',
      excerpt: 'GIS parcel mapping and instant encumbrance checks roll out across twelve urban districts.',
      content:
        '<h2>Transparent Civic Recordkeeping</h2><p>Homebuyers can now inspect verified historical ownership chains online prior to registration appointments.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.politics,
      tags: ['governance', 'civic-tech', 'policy'],
      status: 'Published',
      views: 520,
      pollId: transitPoll._id,
      createdAt: daysOffset(-1, 14, 0),
    },
    {
      title: 'Participatory Ward Budgets Expand Digital Citizen Voting Pilots',
      slug: 'participatory-ward-budgets-citizen-voting',
      excerpt: 'Residents directly allocate neighborhood funds toward parks, LED streetlights, and storm drains.',
      content:
        '<h2>Micro-Democracy at Neighborhood Scale</h2><p>Over 80,000 verified residents voted on civic micro-projects during the spring municipal pilot.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.politics,
      tags: ['civic', 'budget', 'democracy'],
      status: 'Published',
      views: 445,
      pollId: transitPoll._id,
      createdAt: daysOffset(-3, 15, 30),
    },
    {
      title: 'Sports Docuseries Surge: Inside Locker-Room Access Deals in 2026',
      slug: 'sports-docuseries-locker-room-access-2026',
      excerpt: 'Multi-camera tournament documentaries pull record weekend binges alongside live broadcasts.',
      content:
        '<h2>Behind the Trophy Run</h2><p>Streaming platforms are pairing live match rights with intimate post-match dressing room chronicles.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1574267432553-4b4628081c31?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.entertainment,
      tags: ['documentaries', 'streaming', 'sports'],
      status: 'Published',
      views: 490,
      pollId: streamingPoll._id,
      createdAt: daysOffset(-1, 19, 0),
    },
    {
      title: 'Live Concert Stadium Tours Break Single-City Attendance Records',
      slug: 'live-concert-stadium-tours-attendance',
      excerpt: 'Dynamic stage visuals and high-speed transit shuttles turn touring weekends into citywide festivals.',
      content:
        '<h2>The Experience Economy Booms</h2><p>Hospitality and metro rail authorities coordinated late-night express departures for 70,000 concertgoers.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.entertainment,
      tags: ['music', 'concerts', 'culture'],
      status: 'Published',
      views: 410,
      pollId: null,
      createdAt: daysOffset(-4, 20, 0),
    },
    {
      title: 'Metro Delivery Fleets Test Standardized Two-Wheeler EV Swap Hubs',
      slug: 'metro-delivery-fleets-ev-swap-hubs',
      excerpt: 'Shared battery stations near logistics parks could enable rapid fleet electrification across cities.',
      content:
        '<h2>Two-Minute Turnarounds for Urban Fleets</h2><p>Fleet operators piloted cross-brand battery swaps across 40 neighborhood micro-hubs ahead of 2027 emission targets.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['ev', 'logistics', 'clean-air'],
      status: 'Published',
      views: 745,
      pollId: evMandatePoll._id,
      createdAt: daysOffset(0, 9, 15),
    },
    {
      title: 'Why 4-Hour Battery Tenders Are Displacing Diesel Backup Peakers',
      slug: '4-hour-battery-tenders-displacing-peakers',
      excerpt: 'Falling LFP cell prices helped utility battery bids clear well below thermal peaking generation.',
      content:
        '<h2>Clean Peak Dispatch Economics</h2><p>Recent state energy auctions show four-hour storage systems storing midday solar and dispatching evening peaks at record-low tariffs.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.news,
      tags: ['energy', 'grid', 'solar'],
      status: 'Published',
      views: 810,
      pollId: gridBatteryPoll._id,
      createdAt: daysOffset(0, 10, 30),
    },
    {
      title: 'Zero-Trust Consumer Banking: Inside the Shift From SMS OTPs to Passkeys',
      slug: 'zero-trust-banking-sms-otps-to-passkeys',
      excerpt: 'Major payment apps report sharp drop in phishing losses after biometric passkeys became default.',
      content:
        '<h2>Ending Phishable Logins</h2><p>Device-bound passkeys tie authentication cryptographically to genuine bank domains, blocking lookalike scam links.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.technology,
      tags: ['fintech', 'security', 'passkeys'],
      status: 'Published',
      views: 690,
      pollId: passkeyPoll._id,
      createdAt: daysOffset(0, 11, 45),
    },
    {
      title: 'Regional Civic Grids: How Cities Coordinate Monsoon Drainage & Transit Alerts',
      slug: 'regional-civic-grids-monsoon-transit-alerts',
      excerpt: 'Sensor-backed stormwater dashboards link street telemetry directly with metro bus routing.',
      content:
        '<h2>Smart Infrastructure Readiness</h2><p>Municipal control rooms are integrating live water-level sensors with public transit dispatch alerts.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=800&h=600&fit=crop&q=80',
      categoryId: catMap.politics,
      tags: ['infrastructure', 'cities', 'governance'],
      status: 'Published',
      views: 505,
      pollId: transitPoll._id,
      createdAt: daysOffset(0, 12, 10),
    },
  ]);

  // 7. Helper to replay multi-day votes + option switches into Vote & VoteEvent
  async function seedPollTimeline(poll, actions) {
    const latestVoteByUser = new Map();
    const voteEventDocs = [];

    for (const act of actions) {
      const u = users[act.userIdx];
      const opt = poll.options[act.optIdx];
      const ts = daysOffset(act.day, act.hour ?? 15, act.min ?? 15);
      const isChange = latestVoteByUser.has(String(u._id));

      latestVoteByUser.set(String(u._id), {
        pollId: poll._id,
        optionId: opt._id,
        voterKey: `user_${u._id}`,
        userId: u._id,
        location: u.location || '',
        createdAt: ts,
        updatedAt: ts,
      });

      voteEventDocs.push({
        pollId: poll._id,
        userId: u._id,
        optionId: opt._id,
        optionText: opt.text,
        reason: act.reason || '',
        location: u.location || '',
        isChange,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    await Vote.insertMany([...latestVoteByUser.values()]);
    await VoteEvent.insertMany(voteEventDocs);
  }

  // Poll 1: Champions Trophy (16-day trend, 24 voters + 8 switches around Semi-Finals!)
  // Options: 0=India, 1=Australia, 2=England, 3=South Africa
  await seedPollTimeline(championsPoll, [
    { userIdx: 1, optIdx: 2, day: -15, hour: 11 },
    { userIdx: 2, optIdx: 1, day: -15, hour: 16 },
    { userIdx: 3, optIdx: 0, day: -14, hour: 10 },
    { userIdx: 4, optIdx: 2, day: -14, hour: 18 },
    { userIdx: 5, optIdx: 3, day: -13, hour: 12 },
    { userIdx: 6, optIdx: 1, day: -13, hour: 15 },
    { userIdx: 7, optIdx: 0, day: -12, hour: 14 },
    { userIdx: 8, optIdx: 2, day: -12, hour: 19 },
    // Day -11: Semi-Finals event -> new crowd + switches to India & Australia
    { userIdx: 0, optIdx: 1, day: -11, hour: 13 },
    { userIdx: 9, optIdx: 0, day: -11, hour: 17 },
    { userIdx: 10, optIdx: 0, day: -11, hour: 20 },
    { userIdx: 1, optIdx: 0, day: -10, hour: 11, reason: 'India bowled brilliantly in the semi-final' },
    { userIdx: 4, optIdx: 0, day: -10, hour: 14, reason: 'England knocked out, backing India now' },
    { userIdx: 11, optIdx: 1, day: -9, hour: 12 },
    { userIdx: 12, optIdx: 0, day: -9, hour: 18 },
    { userIdx: 5, optIdx: 1, day: -8, hour: 10, reason: 'Australia pace attack looks lethal' },
    { userIdx: 13, optIdx: 0, day: -7, hour: 16 },
    { userIdx: 14, optIdx: 1, day: -6, hour: 13 },
    { userIdx: 15, optIdx: 0, day: -5, hour: 11 },
    { userIdx: 8, optIdx: 1, day: -5, hour: 17, reason: 'Australia thrives in finals' },
    { userIdx: 16, optIdx: 0, day: -4, hour: 14 },
    { userIdx: 17, optIdx: 3, day: -4, hour: 19 },
    { userIdx: 18, optIdx: 0, day: -3, hour: 12 },
    { userIdx: 0, optIdx: 0, day: -3, hour: 16, reason: 'Switching to India after pitch report' },
    { userIdx: 19, optIdx: 1, day: -2, hour: 11 },
    { userIdx: 20, optIdx: 0, day: -2, hour: 15 },
    { userIdx: 11, optIdx: 0, day: -1, hour: 13, reason: 'Spin depth gives India the edge' },
    { userIdx: 21, optIdx: 0, day: -1, hour: 18 },
    { userIdx: 22, optIdx: 1, day: 0, hour: 9 },
    { userIdx: 23, optIdx: 0, day: 0, hour: 11 },
    { userIdx: 17, optIdx: 1, day: 0, hour: 12, reason: 'Moving pick to Australia for the final' },
  ]);

  // Poll 2: AI Models (14-day trend, 20 voters + 6 switches after AI Summit & Benchmark Release)
  // Options: 0=Yes most workloads, 1=Specialized tasks, 2=No proprietary
  await seedPollTimeline(aiPoll, [
    { userIdx: 1, optIdx: 2, day: -13, hour: 10 },
    { userIdx: 2, optIdx: 2, day: -13, hour: 14 },
    { userIdx: 3, optIdx: 1, day: -12, hour: 12 },
    { userIdx: 4, optIdx: 2, day: -11, hour: 15 },
    { userIdx: 5, optIdx: 0, day: -10, hour: 16 },
    // Day -9: Global AI Developers Summit
    { userIdx: 0, optIdx: 1, day: -9, hour: 11 },
    { userIdx: 6, optIdx: 1, day: -9, hour: 17 },
    { userIdx: 7, optIdx: 2, day: -8, hour: 13 },
    { userIdx: 1, optIdx: 1, day: -7, hour: 12, reason: 'Hybrid routers look practical after summit demos' },
    { userIdx: 8, optIdx: 0, day: -7, hour: 18 },
    { userIdx: 9, optIdx: 1, day: -6, hour: 14 },
    { userIdx: 10, optIdx: 0, day: -5, hour: 11 },
    // Day -4: Open Model Benchmark Release -> switches to Yes!
    { userIdx: 11, optIdx: 0, day: -4, hour: 12 },
    { userIdx: 4, optIdx: 0, day: -4, hour: 16, reason: 'New V4 benchmarks matched frontier reasoning' },
    { userIdx: 7, optIdx: 1, day: -3, hour: 10, reason: 'Open weights now viable for internal RAG' },
    { userIdx: 12, optIdx: 0, day: -3, hour: 15 },
    { userIdx: 13, optIdx: 1, day: -2, hour: 14 },
    { userIdx: 0, optIdx: 0, day: -2, hour: 18, reason: 'Cost savings make open-weight default' },
    { userIdx: 14, optIdx: 0, day: -1, hour: 12 },
    { userIdx: 15, optIdx: 1, day: -1, hour: 17 },
    { userIdx: 2, optIdx: 1, day: 0, hour: 10, reason: 'Moving from proprietary-only to hybrid' },
    { userIdx: 16, optIdx: 0, day: 0, hour: 11 },
  ]);

  // Poll 3: Clean Air Transit (18 voters -> unlocks minVotesToShowCharts: 10!)
  await seedPollTimeline(transitPoll, [
    { userIdx: 1, optIdx: 0, day: -10, hour: 10 },
    { userIdx: 2, optIdx: 2, day: -10, hour: 15 },
    { userIdx: 3, optIdx: 1, day: -9, hour: 12 },
    { userIdx: 4, optIdx: 0, day: -8, hour: 14 },
    { userIdx: 0, optIdx: 1, day: -7, hour: 17 },
    { userIdx: 5, optIdx: 0, day: -7, hour: 19 },
    { userIdx: 6, optIdx: 2, day: -6, hour: 11 },
    { userIdx: 7, optIdx: 0, day: -5, hour: 13 },
    { userIdx: 8, optIdx: 1, day: -5, hour: 16 },
    { userIdx: 2, optIdx: 1, day: -4, hour: 12, reason: '50% discount balances ridership and revenue' },
    { userIdx: 9, optIdx: 0, day: -4, hour: 17 },
    { userIdx: 10, optIdx: 0, day: -3, hour: 11 },
    { userIdx: 11, optIdx: 2, day: -3, hour: 15 },
    { userIdx: 12, optIdx: 0, day: -2, hour: 10 },
    { userIdx: 13, optIdx: 1, day: -2, hour: 14 },
    { userIdx: 14, optIdx: 0, day: -1, hour: 13 },
    { userIdx: 15, optIdx: 0, day: 0, hour: 9 },
    { userIdx: 16, optIdx: 1, day: 0, hour: 11 },
  ]);

  // Poll 4: Streaming Formats (14 voters -> unlocked above 10)
  await seedPollTimeline(streamingPoll, [
    { userIdx: 0, optIdx: 1, day: -8, hour: 16 },
    { userIdx: 1, optIdx: 0, day: -7, hour: 14 },
    { userIdx: 2, optIdx: 0, day: -7, hour: 18 },
    { userIdx: 3, optIdx: 1, day: -6, hour: 12 },
    { userIdx: 4, optIdx: 2, day: -5, hour: 15 },
    { userIdx: 5, optIdx: 1, day: -5, hour: 20 },
    { userIdx: 6, optIdx: 0, day: -4, hour: 14 },
    { userIdx: 7, optIdx: 3, day: -3, hour: 17 },
    { userIdx: 8, optIdx: 1, day: -3, hour: 19 },
    { userIdx: 9, optIdx: 0, day: -2, hour: 13 },
    { userIdx: 1, optIdx: 1, day: -2, hour: 16, reason: 'Regional dramas had much stronger word of mouth' },
    { userIdx: 10, optIdx: 1, day: -1, hour: 14 },
    { userIdx: 11, optIdx: 2, day: -1, hour: 18 },
    { userIdx: 12, optIdx: 0, day: 0, hour: 10 },
  ]);

  // Poll 5: Highway Congestion Pricing (5 votes — intentionally under 10 to showcase threshold lock!)
  await seedPollTimeline(highwayPoll, [
    { userIdx: 1, optIdx: 2, day: -5, hour: 11 },
    { userIdx: 2, optIdx: 0, day: -4, hour: 15 },
    { userIdx: 3, optIdx: 1, day: -3, hour: 12 },
    { userIdx: 4, optIdx: 2, day: -2, hour: 16 },
    { userIdx: 5, optIdx: 0, day: -1, hour: 14 },
  ]);

  // Poll 6: Coding Literacy (scheduled results reveal — 8 votes)
  await seedPollTimeline(codingPoll, [
    { userIdx: 1, optIdx: 0, day: -5, hour: 10 },
    { userIdx: 2, optIdx: 1, day: -4, hour: 12 },
    { userIdx: 3, optIdx: 0, day: -3, hour: 15 },
    { userIdx: 4, optIdx: 0, day: -3, hour: 18 },
    { userIdx: 5, optIdx: 1, day: -2, hour: 11 },
    { userIdx: 6, optIdx: 0, day: -1, hour: 13 },
    { userIdx: 7, optIdx: 2, day: -1, hour: 16 },
    { userIdx: 8, optIdx: 0, day: 0, hour: 9 },
  ]);

  // Poll 7: Closed ODI Rule Poll (14 votes before closing)
  await seedPollTimeline(odiRulePoll, [
    { userIdx: 0, optIdx: 0, day: -12, hour: 14 },
    { userIdx: 1, optIdx: 0, day: -11, hour: 15 },
    { userIdx: 2, optIdx: 1, day: -10, hour: 12 },
    { userIdx: 3, optIdx: 0, day: -9, hour: 16 },
    { userIdx: 4, optIdx: 2, day: -8, hour: 11 },
    { userIdx: 5, optIdx: 0, day: -7, hour: 14 },
    { userIdx: 6, optIdx: 0, day: -6, hour: 17 },
    { userIdx: 7, optIdx: 1, day: -5, hour: 13 },
    { userIdx: 8, optIdx: 0, day: -5, hour: 18 },
    { userIdx: 9, optIdx: 2, day: -4, hour: 15 },
    { userIdx: 10, optIdx: 0, day: -4, hour: 19 },
    { userIdx: 11, optIdx: 0, day: -3, hour: 12 },
    { userIdx: 12, optIdx: 1, day: -3, hour: 16 },
    { userIdx: 13, optIdx: 0, day: -3, hour: 20 },
  ]);

  // Poll 8: Never Show Results (7 private votes)
  await seedPollTimeline(privatePulsePoll, [
    { userIdx: 0, optIdx: 2, day: -3, hour: 10 },
    { userIdx: 1, optIdx: 0, day: -2, hour: 12 },
    { userIdx: 2, optIdx: 1, day: -2, hour: 15 },
    { userIdx: 3, optIdx: 2, day: -1, hour: 11 },
    { userIdx: 4, optIdx: 0, day: -1, hour: 17 },
    { userIdx: 5, optIdx: 3, day: 0, hour: 8 },
    { userIdx: 6, optIdx: 2, day: 0, hour: 10 },
  ]);

  // Poll 9: Grid Battery Storage (with immediate correct answer insight + switches toward right call)
  await seedPollTimeline(gridBatteryPoll, [
    { userIdx: 1, optIdx: 1, day: -6, hour: 10 },
    { userIdx: 2, optIdx: 2, day: -6, hour: 14 },
    { userIdx: 3, optIdx: 0, day: -5, hour: 11 },
    { userIdx: 4, optIdx: 1, day: -5, hour: 16 },
    { userIdx: 5, optIdx: 0, day: -4, hour: 12 },
    { userIdx: 6, optIdx: 2, day: -4, hour: 18 },
    { userIdx: 7, optIdx: 0, day: -3, hour: 13 },
    { userIdx: 8, optIdx: 0, day: -3, hour: 19 },
    { userIdx: 2, optIdx: 0, day: -2, hour: 10, reason: 'Latest auction tariffs clearly beat gas peakers' },
    { userIdx: 4, optIdx: 0, day: -2, hour: 15, reason: '4-hour LFP pricing closed the gap' },
    { userIdx: 9, optIdx: 0, day: -1, hour: 11 },
    { userIdx: 10, optIdx: 1, day: -1, hour: 16 },
    { userIdx: 11, optIdx: 0, day: -1, hour: 20 },
    { userIdx: 6, optIdx: 0, day: 0, hour: 9, reason: 'Transmission tenders were cleared too' },
    { userIdx: 12, optIdx: 0, day: 0, hour: 11 },
    { userIdx: 13, optIdx: 1, day: 0, hour: 13 },
  ]);

  // Poll 10: EV Delivery Mandate (14 voters + 3 switches)
  await seedPollTimeline(evMandatePoll, [
    { userIdx: 0, optIdx: 1, day: -5, hour: 11 },
    { userIdx: 1, optIdx: 0, day: -5, hour: 14 },
    { userIdx: 2, optIdx: 0, day: -4, hour: 12 },
    { userIdx: 3, optIdx: 2, day: -4, hour: 16 },
    { userIdx: 4, optIdx: 1, day: -3, hour: 10 },
    { userIdx: 5, optIdx: 0, day: -3, hour: 18 },
    { userIdx: 6, optIdx: 0, day: -2, hour: 13 },
    { userIdx: 7, optIdx: 1, day: -2, hour: 17 },
    { userIdx: 0, optIdx: 0, day: -1, hour: 12, reason: 'Battery-swap corridors solve range downtime' },
    { userIdx: 8, optIdx: 0, day: -1, hour: 15 },
    { userIdx: 9, optIdx: 2, day: -1, hour: 19 },
    { userIdx: 10, optIdx: 0, day: 0, hour: 9 },
    { userIdx: 4, optIdx: 0, day: 0, hour: 11, reason: 'Swap hubs make 2027 realistic' },
    { userIdx: 11, optIdx: 1, day: 0, hour: 12 },
  ]);

  // Poll 11: Passkey Security (12 voters + 2 switches + immediate correct answer insight)
  await seedPollTimeline(passkeyPoll, [
    { userIdx: 1, optIdx: 1, day: -4, hour: 10 },
    { userIdx: 2, optIdx: 0, day: -4, hour: 15 },
    { userIdx: 3, optIdx: 2, day: -3, hour: 11 },
    { userIdx: 4, optIdx: 0, day: -3, hour: 16 },
    { userIdx: 5, optIdx: 0, day: -2, hour: 12 },
    { userIdx: 6, optIdx: 1, day: -2, hour: 17 },
    { userIdx: 3, optIdx: 0, day: -1, hour: 11, reason: 'SMS SIM-swap risks convinced me' },
    { userIdx: 7, optIdx: 0, day: -1, hour: 14 },
    { userIdx: 8, optIdx: 0, day: -1, hour: 19 },
    { userIdx: 9, optIdx: 1, day: 0, hour: 9 },
    { userIdx: 1, optIdx: 0, day: 0, hour: 10, reason: 'Domain-bound passkeys stop phishing links' },
    { userIdx: 10, optIdx: 0, day: 0, hour: 12 },
  ]);

  // 8. Comments (Active + Switched-Vote Indicators + Moderated Samples)
  const comments = await Comment.insertMany([
    {
      articleId: articles[0]._id,
      userId: users[1]._id,
      authorName: users[1].name,
      isAnonymous: false,
      votedOptionIdAtPost: championsPoll.options[2]._id,
      votedOptionTextAtPost: 'England',
      content: 'Early swing looked great for England, though after the semi-finals India looks far more balanced across spin and pace.',
      createdAt: daysOffset(-13, 14, 0),
    },
    {
      articleId: articles[0]._id,
      userId: users[7]._id,
      authorName: users[7].name,
      isAnonymous: false,
      votedOptionIdAtPost: championsPoll.options[0]._id,
      votedOptionTextAtPost: 'India',
      content: 'Middle-over spin economy has been the decisive edge all tournament. Whoever bowls overs 15-35 tightly lifts the trophy.',
      createdAt: daysOffset(-6, 16, 20),
    },
    {
      articleId: articles[0]._id,
      userId: users[8]._id,
      authorName: users[8].name,
      isAnonymous: true,
      votedOptionIdAtPost: championsPoll.options[2]._id,
      votedOptionTextAtPost: 'England',
      content: 'Knockout pressure changes everything—never count out Australia on a big final stage.',
      createdAt: daysOffset(-9, 11, 30),
    },
    {
      articleId: articles[2]._id,
      userId: users[4]._id,
      authorName: users[4].name,
      isAnonymous: false,
      votedOptionIdAtPost: aiPoll.options[2]._id,
      votedOptionTextAtPost: 'No, proprietary APIs will lead',
      content: 'Reliability and zero-ops still matter, though the new V4 open-weight benchmarks seriously narrowed the gap.',
      createdAt: daysOffset(-9, 18, 0),
    },
    {
      articleId: articles[2]._id,
      userId: users[0]._id,
      authorName: users[0].name,
      isAnonymous: false,
      votedOptionIdAtPost: aiPoll.options[0]._id,
      votedOptionTextAtPost: 'Yes, for most workloads',
      content: 'Running a hybrid router in production cut our inference bill by 55% while keeping frontier fallback only for 10% of queries.',
      createdAt: daysOffset(-1, 13, 15),
    },
    {
      articleId: articles[3]._id,
      userId: users[2]._id,
      authorName: users[2].name,
      isAnonymous: false,
      votedOptionIdAtPost: transitPoll.options[2]._id,
      votedOptionTextAtPost: 'No, expand bus fleet instead',
      content: 'Without extra buses on peak corridors, making rides free just overcrowds existing routes. A 50% off-peak discount makes more sense.',
      createdAt: daysOffset(-6, 10, 45),
    },
    // Moderated comments for Moderation tab demo
    {
      articleId: articles[0]._id,
      userId: users[24]._id,
      authorName: users[24].name,
      isAnonymous: false,
      votedOptionTextAtPost: 'Australia',
      content: 'Check this spam link for free match tickets right now!',
      moderationStatus: 'auto_filtered',
      moderationType: 'automatic',
      matchedWords: ['spam'],
      moderatedAt: daysOffset(-2, 12, 0),
    },
    {
      articleId: articles[2]._id,
      userId: users[25]._id,
      authorName: users[25].name,
      isAnonymous: false,
      votedOptionTextAtPost: 'Only for specialized tasks',
      content: 'Total clickbait scam article, nobody uses these benchmarks.',
      moderationStatus: 'auto_filtered',
      moderationType: 'automatic',
      matchedWords: ['clickbait', 'scam'],
      moderatedAt: daysOffset(-1, 16, 30),
    },
  ]);

  // 9. Blacklisted Words (English & Hindi)
  await BlacklistedWord.insertMany([
    { word: 'spam', language: 'en' },
    { word: 'scam', language: 'en' },
    { word: 'clickbait', language: 'en' },
    { word: 'fake news', language: 'en' },
    { word: 'phishing', language: 'en' },
    { word: 'bot', language: 'en' },
    { word: 'फर्जी', language: 'hi' },
    { word: 'घोटाला', language: 'hi' },
    { word: 'धोखा', language: 'hi' },
    { word: 'बकवास', language: 'hi' },
  ]);

  // 10. Sample Abuse Report for Moderation tab
  await AbuseReport.insertMany([
    {
      targetType: 'comment',
      targetId: comments[2]._id,
      articleId: articles[0]._id,
      reason: 'Off-topic reply under final preview thread',
      reportedBy: users[3]._id,
      status: 'pending',
    },
  ]);

  // 11. SiteConfig (Curated Homepage, RHS, Category Highlights, Popular & Highlighted Event)
  await SiteConfig.create({
    key: 'homepage',
    heroCount: 5,
    heroArticleIds: [
      articles[0]._id, // Champions Trophy Final Preview
      articles[2]._id, // Open-Weight AI
      articles[3]._id, // Clean Air Transit
      articles[4]._id, // Regional Thrillers
      articles[5]._id, // Expressway Dynamic Pricing
    ],
    rhsArticleIds: [
      articles[1]._id,
      articles[6]._id,
      articles[7]._id,
      articles[8]._id,
    ],
    categoryHighlights: [
      {
        categoryId: catMap.sports,
        articleIds: [articles[0]._id, articles[1]._id, articles[7]._id, articles[13]._id],
      },
      {
        categoryId: catMap.technology,
        articleIds: [articles[2]._id, articles[6]._id, articles[15]._id, articles[16]._id],
      },
      {
        categoryId: catMap.politics,
        articleIds: [articles[3]._id, articles[9]._id, articles[20]._id, articles[21]._id],
      },
      {
        categoryId: catMap.entertainment,
        articleIds: [articles[4]._id, articles[10]._id, articles[22]._id, articles[23]._id],
      },
      {
        categoryId: catMap.news,
        articleIds: [articles[5]._id, articles[8]._id, articles[17]._id, articles[18]._id],
      },
    ],
    categoryPopular: [
      {
        categoryId: catMap.sports,
        articleIds: [articles[0]._id, articles[1]._id, articles[7]._id],
      },
    ],
    highlightedEventId: events[1]._id, // Champions Trophy Grand Final
  });

  console.log('Demo seed completed successfully!');
  console.log({
    categories: categories.length,
    users: users.length,
    events: events.length,
    polls: 11,
    articles: articles.length,
    comments: comments.length,
  });
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
