export const DEFAULT_SITE_PAGES = [
  {
    slug: 'about-us',
    routePath: '/about',
    title: 'About Us',
    subtitle:
      'Independent journalism paired with transparent community polls, sentiment tracking, and civic dialogue.',
    group: 'Primary',
    content: `<h2>Our Mission</h2>
<p><strong>Public Says</strong> connects thoughtful reporting with real-time public sentiment. Every major story deserves more than passive headlines — it deserves a structured space where readers can weigh in, compare perspectives, and see how public opinion evolves over time.</p>
<h2>What We Do</h2>
<ul>
  <li><strong>Story-Driven Polls:</strong> Every community and prediction poll is paired with context so participants vote with clarity rather than noise.</li>
  <li><strong>Transparent Sentiment Tracking:</strong> Track how opinions shift across timelines, key events, and regions once results are public.</li>
  <li><strong>Moderated Civic Space:</strong> Respectful reader discussions backed by clear community guidelines and active moderation.</li>
</ul>
<h2>Get in Touch</h2>
<p>Have a story tip, partnership inquiry, or feedback? Reach our editorial and community team anytime via our <a href="/contact">Contact Us</a> page or at <strong>hello@publicsays.com</strong>.</p>`,
  },
  {
    slug: 'privacy-policy',
    routePath: '/privacy-policy',
    title: 'Privacy Policy',
    subtitle:
      'How Public Says collects, uses, and protects your account information and poll participation data.',
    group: 'Primary',
    content: `<h2>Information We Collect</h2>
<p>When you create a Public Says account, vote in polls, post comments, or contact our team, we collect only the information needed to operate the platform reliably and fairly.</p>
<ul>
  <li><strong>Account &amp; Profile Details:</strong> Name, username, email address or phone number, and optional demographic details (such as age group, gender, and region) used solely for aggregated audience insights.</li>
  <li><strong>Poll &amp; Discussion Activity:</strong> Your votes, vote change history, and published comments on articles.</li>
  <li><strong>Contact Inquiries:</strong> Name, contact details, and messages submitted through our Contact Us form.</li>
</ul>
<h2>How We Use Your Data</h2>
<ul>
  <li>Ensure one-person-one-vote integrity across community and prediction polls.</li>
  <li>Display anonymized, aggregated sentiment breakdowns without exposing individual identities.</li>
  <li>Respond to reader inquiries, moderation reports, and account support requests.</li>
</ul>
<h2>Your Privacy Controls</h2>
<p>You can update your profile details anytime from your <a href="/profile">Profile</a> page. We never sell personal contact information to third parties. For privacy requests, contact <strong>hello@publicsays.com</strong>.</p>`,
  },
  {
    slug: 'terms-of-service',
    routePath: '/terms-of-service',
    title: 'Terms of Service',
    subtitle:
      'Rules and responsibilities governing your access to and participation on Public Says.',
    group: 'Primary',
    content: `<h2>Acceptance of Terms</h2>
<p>By accessing or using Public Says, creating an account, voting in polls, or submitting comments, you agree to comply with these Terms of Service and our Community Guidelines.</p>
<h2>Eligibility &amp; Accounts</h2>
<ul>
  <li>You are responsible for keeping your login credentials secure and providing accurate account details.</li>
  <li>Creating multiple accounts to manipulate poll outcomes or bypass moderation is strictly prohibited.</li>
</ul>
<h2>User Content &amp; Fair Participation</h2>
<ul>
  <li>Comments and submissions remain your responsibility and must comply with applicable laws and our Community Guidelines.</li>
  <li>Public Says reserves the right to remove abusive content, disqualify automated or fraudulent voting, and suspend accounts that violate platform integrity.</li>
</ul>
<h2>Editorial &amp; Poll Results Disclaimer</h2>
<p>Community poll results reflect the sentiment of participating readers on Public Says and are presented for informational and civic engagement purposes.</p>`,
  },
  {
    slug: 'community-guidelines',
    routePath: '/community-guidelines',
    title: 'Community Guidelines',
    subtitle:
      'Standards that keep discussions on Public Says respectful, constructive, and trustworthy.',
    group: 'Primary',
    content: `<h2>Engage With Respect</h2>
<p>Public Says welcomes diverse viewpoints across politics, sports, technology, culture, and civic affairs. Debate ideas vigorously, but treat fellow readers with respect.</p>
<h2>What Is Not Allowed</h2>
<ul>
  <li><strong>Harassment &amp; Hate Speech:</strong> Personal attacks, slurs, threats, or targeted harassment against individuals or groups.</li>
  <li><strong>Spam &amp; Manipulation:</strong> Repetitive promotional links, impersonation, or coordinated attempts to distort poll results.</li>
  <li><strong>Misleading Claims &amp; Abuse:</strong> Deliberate misinformation or abusive language flagged by our moderation system.</li>
</ul>
<h2>Moderation &amp; Reporting</h2>
<p>Readers can report concerning comments directly from any article discussion thread. Our moderation team reviews flagged content and takes appropriate action to preserve a constructive community.</p>`,
  },
  {
    slug: 'editorial-guidelines',
    routePath: '/editorial-guidelines',
    title: 'Editorial Guidelines',
    subtitle:
      'Our standards for neutral framing, source verification, and transparent poll journalism.',
    group: 'Footer',
    content: `<h2>Neutral &amp; Balanced Framing</h2>
<p>Stories and poll questions on Public Says are written to inform readers fairly rather than steer them toward a predetermined conclusion.</p>
<h2>Accuracy &amp; Corrections</h2>
<p>When factual updates or corrections are required, our editorial desk updates the story promptly. Readers can submit corrections through our <a href="/contact">Contact Us</a> page.</p>`,
  },
  {
    slug: 'poll-methodology',
    routePath: '/poll-methodology',
    title: 'Poll Methodology',
    subtitle:
      'How votes are counted, verified, and visualized across Public Says community and prediction polls.',
    group: 'Footer',
    content: `<h2>Verified Participation</h2>
<p>Each signed-in participant receives one active vote per poll. Where enabled by the poll settings, participants may update their stance while voting remains open, with changes tracked transparently for timeline sentiment analytics.</p>
<h2>Results &amp; Answer Visibility</h2>
<p>Polls may display results immediately, after voting closes, or on a scheduled reveal time depending on the poll configuration. Prediction polls highlight verified answers only after the scheduled or public reveal condition is met.</p>`,
  },
];

export const DEFAULT_SITE_PAGES_MAP = new Map(
  DEFAULT_SITE_PAGES.map((p) => [p.slug, p])
);
