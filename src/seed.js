import 'dotenv/config';
import mongoose from 'mongoose';
import Category from './models/Category.js';
import Poll from './models/Poll.js';
import Article from './models/Article.js';
import Vote from './models/Vote.js';

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/public-says-v2';

async function seed() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB for seeding...');

  await Promise.all([
    Category.deleteMany({}),
    Poll.deleteMany({}),
    Article.deleteMany({}),
    Vote.deleteMany({}),
  ]);

  const categories = await Category.insertMany([
    {
      name: 'News',
      slug: 'news',
      description: 'Breaking headlines, national updates, and global briefings.',
      order: 0,
      isActive: true,
    },
    {
      name: 'Politics',
      slug: 'politics',
      description: 'Policy debates, elections, and public opinion on governance.',
      order: 1,
      isActive: true,
    },
    {
      name: 'Sports',
      slug: 'sports',
      description: 'Match previews, tournament predictions, and post-game analysis.',
      order: 2,
      isActive: true,
    },
    {
      name: 'Entertainment',
      slug: 'entertainment',
      description: 'Cinema, music, streaming culture, and awards.',
      order: 3,
      isActive: true,
    },
    {
      name: 'Technology',
      slug: 'technology',
      description: 'AI, startups, consumer hardware, and digital policy.',
      order: 4,
      isActive: true,
    },
  ]);

  const catMap = Object.fromEntries(categories.map((c) => [c.slug, c._id]));

  const tomorrow10PM = new Date();
  tomorrow10PM.setDate(tomorrow10PM.getDate() + 1);
  tomorrow10PM.setHours(22, 0, 0, 0);

  const nextWeek = new Date();
  nextWeek.setDate(nextWeek.getDate() + 7);

  const worldCupPoll = await Poll.create({
    question: 'Who will win the World Cup?',
    options: [
      { text: 'India' },
      { text: 'Australia' },
      { text: 'England' },
      { text: 'Others' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      allowEditVote: true,
      closesAt: tomorrow10PM,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'scheduled',
      revealAt: nextWeek,
    },
  });
  worldCupPoll.correctAnswerConfig.correctOptionId = worldCupPoll.options[0]._id;
  await worldCupPoll.save();

  const techPoll = await Poll.create({
    question: 'Will open-weight AI models overtake proprietary APIs in enterprise adoption by 2027?',
    options: [
      { text: 'Yes, for most workloads' },
      { text: 'Only for specialized tasks' },
      { text: 'No, proprietary APIs will lead' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: false,
      allowEditVote: false,
      closesAt: nextWeek,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'none',
      revealAt: null,
    },
  });

  const policyPoll = await Poll.create({
    question: 'Should municipal transit be fare-free during peak pollution days?',
    options: [
      { text: 'Yes, fully subsidized' },
      { text: 'Half-price discount only' },
      { text: 'No, keep standard fares' },
    ],
    status: 'Active',
    votingSettings: {
      showResultsImmediately: true,
      allowEditVote: true,
      closesAt: null,
    },
    correctAnswerConfig: {
      correctOptionId: null,
      revealMode: 'immediate',
      revealAt: null,
    },
  });
  policyPoll.correctAnswerConfig.correctOptionId = policyPoll.options[0]._id;
  await policyPoll.save();

  const articles = await Article.insertMany([
    {
      title: 'World Cup Final Preview: Tactical Matchups to Watch',
      slug: 'world-cup-final-preview',
      excerpt: 'Breaking down the bowling rotations and powerplay strategies ahead of Sunday.',
      content:
        '<h2>Key Matchups</h2><p>Both finalists arrive with unbeaten streaks in the knockout stage. Top-order stability against new-ball swing will likely decide the opening ten overs.</p><ul><li>Pace vs. spin balance in middle overs</li><li>Fielding positions under lights</li></ul>',
      featuredImage: 'https://images.unsplash.com/photo-1531415074968-036ba1b575da?w=1200&q=80',
      categoryId: catMap.sports,
      tags: ['world-cup', 'cricket', 'final'],
      status: 'Published',
      pollId: worldCupPoll._id,
    },
    {
      title: "India's Road to the Final: Consistency Under Pressure",
      slug: 'indias-road-to-the-final',
      excerpt: 'How disciplined death bowling and middle-order depth carried the squad.',
      content:
        '<p>From the opening group fixture to the semi-final chase, India leaned on adaptable partnerships and sharp fielding rotations.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?w=1200&q=80',
      categoryId: catMap.sports,
      tags: ['world-cup', 'india', 'cricket'],
      status: 'Published',
      pollId: worldCupPoll._id,
    },
    {
      title: "Australia's Performance: Peaking at the Right Moment",
      slug: 'australias-performance-peaking',
      excerpt: 'A closer look at Australia’s late-tournament surge and clutch execution.',
      content:
        '<p>History shows Australia rarely misses a beat in knockout cricket. Their pace trio has found rhythm at the exact moment it matters.</p>',
      featuredImage: '',
      categoryId: catMap.sports,
      tags: ['world-cup', 'australia', 'analysis'],
      status: 'Scheduled',
      scheduledAt: tomorrow10PM,
      pollId: worldCupPoll._id,
    },
    {
      title: 'Open-Weight AI Models Gain Momentum in Enterprise Stacks',
      slug: 'open-weight-ai-models-enterprise',
      excerpt: 'Engineering teams weigh latency, privacy, and fine-tuning control.',
      content:
        '<p>Enterprise architects are increasingly running hybrid model routers—combining hosted frontier models with local open-weight checkpoints for predictable workloads.</p>',
      featuredImage: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1200&q=80',
      categoryId: catMap.technology,
      tags: ['ai', 'enterprise', 'open-source'],
      status: 'Published',
      pollId: techPoll._id,
    },
    {
      title: 'Clean Air Transit Proposal Enters City Council Review',
      slug: 'clean-air-transit-proposal',
      excerpt: 'Draft legislation aims to encourage public transit during high-AQI weeks.',
      content:
        '<p>Council members will vote next month on whether to pilot fare-free metro and bus days whenever air quality crosses the severe threshold.</p>',
      featuredImage: '',
      categoryId: catMap.politics,
      tags: ['transit', 'policy', 'climate'],
      status: 'Draft',
      pollId: null,
    },
  ]);

  // Sample votes
  await Vote.insertMany([
    { pollId: worldCupPoll._id, articleId: articles[0]._id, voterKey: 'seed-1', optionId: worldCupPoll.options[0]._id },
    { pollId: worldCupPoll._id, articleId: articles[0]._id, voterKey: 'seed-2', optionId: worldCupPoll.options[0]._id },
    { pollId: worldCupPoll._id, articleId: articles[1]._id, voterKey: 'seed-3', optionId: worldCupPoll.options[1]._id },
    { pollId: worldCupPoll._id, articleId: articles[1]._id, voterKey: 'seed-4', optionId: worldCupPoll.options[2]._id },
    { pollId: techPoll._id, articleId: articles[3]._id, voterKey: 'seed-5', optionId: techPoll.options[1]._id },
  ]);

  console.log('Seed completed successfully!');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

