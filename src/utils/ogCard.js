import { Resvg } from '@resvg/resvg-js';

const POLL_OPTION_COLORS = [
  '#6C63F5',
  '#F28C28',
  '#10B981',
  '#0EA5E9',
  '#EC4899',
  '#8B85FC',
  '#14B8A6',
  '#EAB308',
];

const LOGO_SVG_PATHS = `<rect x="14" y="34" width="11.8" height="24" rx="3.5" fill="#6B63F5"/><rect x="28.2" y="25" width="11.6" height="33" rx="3.5" fill="#6B63F5"/><rect x="42.2" y="16" width="11.6" height="42" rx="3.5" fill="#6B63F5"/><rect x="56.2" y="7" width="11.8" height="51" rx="3.5" fill="#6B63F5"/><path d="M14 46H25.8V58.8a1.2 1.2 0 0 0 2.4 0V46H39.8V58.8a1.2 1.2 0 0 0 2.4 0V46H53.8V58.8a1.2 1.2 0 0 0 2.4 0V46H68V72a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8Z" fill="#6B63F5"/><rect x="70" y="36" width="12" height="46" rx="4" fill="#6B63F5"/><rect x="14" y="83" width="54" height="9" rx="3" fill="#6B63F5"/><path d="M98.7 80V37.5h16.9q4.1 0 7.4 1t5.7 2.9q2.3 1.9 3.6 4.7 1.2 2.9 1.2 6.8 0 5-2.3 8.3t-6.6 5.1q-4.4 1.7-11 1.7H108V80ZM108 44.7v16.1h6.9q4.6 0 7-1.9t2.3-6.3q0-3.9-2.2-5.9-2.1-2-6.6-2ZM149.7 80.9q-6 0-9-4t-3-12.3V46.2h9.3v17.3q0 5 1.5 7.3 1.5 2.4 4.5 2.4 1.8 0 3.2-.9 1.3-.9 2.3-2.5t1.4-3.8q.5-2.2.6-4.7V46.2h9.3V80h-7.5l-.1-10.6h-1.2q-.9 4-2.4 6.5t-3.6 3.8q-2.3 1.2-5.3 1.2ZM197.1 80.9q-3.3 0-5.6-1.3-2.4-1.2-3.9-3.6t-2-5.8h-1.3L184.3 80h-7.7V34h9.3v11.1q0 1.5-.2 3.3t-.6 3.6q-.3 1.9-.7 3.9h1.4q.8-3.2 2.3-5.6 1.4-2.3 3.7-3.6 2.2-1.2 5.3-1.2 4.3 0 7.4 2.1 3.1 2.2 4.8 6.2 1.7 4 1.7 9.5t-1.7 9.3q-1.7 3.9-4.8 6.1-3.1 2.2-7.4 2.2Zm-3.3-7.6q2.3 0 4-1.2 1.6-1.3 2.5-3.6t.9-5.4q0-3.1-.8-5.4-.9-2.2-2.5-3.5-1.6-1.3-3.9-1.3-1.6 0-2.9.6t-2.2 1.6q-1 1-1.7 2.2-.7 1.3-1 2.6t-.3 2.6v1.2q0 1.5.4 3.2t1.5 3.2q1 1.4 2.5 2.3 1.4.9 3.5.9ZM216 80V34h9.2v46ZM232.1 80V46.2h9.2V80Zm4.7-38.9q-2.7 0-4.2-1.1-1.4-1.1-1.4-3.3 0-2.3 1.4-3.4 1.5-1.2 4.2-1.2 2.7 0 4.2 1.2 1.4 1.1 1.4 3.4t-1.4 3.3q-1.5 1.1-4.2 1.1ZM263.9 80.9q-4.4 0-7.7-1.3-3.2-1.3-5.4-3.6-2.2-2.3-3.3-5.5t-1.1-7q0-4 1.1-7.3 1.2-3.3 3.4-5.7 2.1-2.5 5.4-3.8 3.2-1.4 7.3-1.4 4.1 0 7.2 1.4t5 3.7q1.8 2.5 2.6 5.7l-8.6 2.8q-.2-2-1.1-3.4-.8-1.5-2.3-2.2-1.4-.8-3.2-.8-1.9 0-3.2.8-1.4.7-2.3 2.1-.9 1.4-1.4 3.3-.5 2-.5 4.4 0 3.5.9 5.9 1 2.4 2.8 3.7 1.8 1.3 4.5 1.3 2.6 0 4.1-1 1.6-1 2.3-2.6t.9-3.3l8.1 1.8q-.3 2.5-1.4 4.7-1 2.2-3 3.8-1.9 1.6-4.6 2.5-2.8 1-6.5 1ZM310.7 80.9q-3.4 0-6.1-.6-2.8-.7-4.8-1.9t-3.2-2.9q-1.2-1.7-1.6-3.9l7.1-2.9q.2 1.5 1.4 2.7 1.1 1.2 3.1 2 2 .7 4.7.7 3 0 4.6-.9t1.6-2.4q0-1.3-.9-2-1-.7-2.7-1.2t-4.1-1q-2.4-.5-4.9-1.2-2.5-.6-4.5-1.8t-3.5-3q-1.3-1.9-1.3-4.9 0-3.1 1.7-5.4 1.7-2.3 4.9-3.6t7.8-1.4q4.2 0 7.4 1.2 3.1 1.1 5.2 3.2 2 2.1 2.7 5l-7.5 2.5q-.3-1.6-1.3-2.7-1-1.2-2.6-1.7-1.7-.6-3.9-.6-2.7 0-4.2.9-1.5.9-1.5 2.4 0 1.2 1 2 1 .7 2.8 1.2 1.8.5 4.2 1 2.6.5 5 1.2 2.5.7 4.4 1.8 2 1 3.2 2.9 1.1 1.8 1.1 4.6 0 3.3-1.8 5.8-1.8 2.4-5.2 3.7-3.4 1.3-8.2 1.3ZM338.5 80.9q-2.8 0-5-1.1t-3.4-3.3q-1.2-2.1-1.2-5.2 0-2.8 1-4.7 1.1-1.8 3.2-3 2-1.1 5-1.9 3.1-.8 6.9-1.4 2.1-.3 3.4-.6t2-1q.6-.6.6-1.9 0-1.8-1.3-3.1-1.3-1.3-4-1.3-1.9 0-3.5.7-1.5.6-2.7 1.9-1.1 1.3-1.6 3.3l-8.2-2.6q.8-2.6 2.2-4.5t3.6-3.3q2-1.3 4.7-1.9 2.6-.7 5.7-.7 5 0 8.1 1.6 3.1 1.6 4.7 4.9t1.5 8.5v5.8q0 2.3.1 4.6l.3 4.6q.1 2.4.3 4.7h-8.2q-.2-1.6-.4-3.7l-.4-4.2h-1.2q-.9 2.4-2.5 4.4-1.7 2-4.1 3.2-2.4 1.2-5.5 1.2Zm4-6.7q1.2 0 2.4-.4 1.3-.5 2.5-1.3t2.2-2q1-1.2 1.6-2.8l-.1-4.2-1.2.4q-1.6.5-3.2.8l-3.3.6q-1.6.3-2.8.8-1.3.5-2 1.4-.8.9-.8 2.4 0 2 1.3 3.2 1.3 1.1 3.4 1.1ZM379.5 91.7q-2.6 0-5.3-.5-2.6-.5-5-1.5-2.3-1-4-2.5l2.6-7.9q2.1 2.1 5.2 3.2 3.1 1 6.1 1 3.4 0 5.7-1.3t3.5-4.3q1.2-2.9 1.3-7.2l.4-5.8h-1.4q-.6 4.2-2.1 6.9-1.4 2.7-3.7 4-2.2 1.2-5.2 1.2-3.7 0-6.2-1.9-2.5-1.8-3.7-5.6-1.3-3.7-1.3-9.2V46.2h9.3v11.9q0 6 1.3 8.6 1.4 2.7 4.1 2.7 1.5 0 2.8-.8 1.2-.8 2-2.4.9-1.5 1.4-3.7.5-2.3.5-5V46.2h9.2v24.9q0 4-.7 7.3-.7 3.3-2.1 5.8t-3.5 4.2q-2.1 1.6-4.9 2.5-2.8.8-6.3.8ZM417.3 80.9q-3.4 0-6.2-.6-2.8-.7-4.8-1.9t-3.2-2.9q-1.2-1.7-1.6-3.9l7.1-2.9q.3 1.5 1.4 2.7 1.2 1.2 3.1 2 2 .7 4.8.7 2.9 0 4.5-.9t1.6-2.4q0-1.3-.9-2-.9-.7-2.6-1.2t-4.2-1q-2.4-.5-4.9-1.2t-4.5-1.8q-2.1-1.1-3.5-3-1.3-1.9-1.3-4.9 0-3.1 1.7-5.4 1.7-2.3 4.9-3.6t7.8-1.4q4.2 0 7.4 1.2 3.1 1.1 5.2 3.2 2 2.1 2.7 5l-7.5 2.5q-.3-1.6-1.3-2.7-1-1.2-2.6-1.7-1.7-.6-3.8-.6-2.8 0-4.3.9t-1.5 2.4q0 1.2 1 2 1 .7 2.8 1.2 1.8.5 4.2 1 2.6.5 5 1.2 2.5.7 4.5 1.8 1.9 1 3.1 2.9 1.1 1.8 1.1 4.6 0 3.3-1.8 5.8-1.8 2.4-5.2 3.7-3.4 1.3-8.2 1.3Z" fill="#6B63F5"/>`;

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapChars(text, maxChars, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    } else {
      current = candidate;
    }
  }
  if (lines.length < maxLines && current) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const usedLen = lines.join(' ').length;
    const totalLen = words.join(' ').length;
    if (totalLen > usedLen) {
      lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(0, maxChars - 1))}…`;
    }
  }
  return lines;
}

function svgToPng(svg) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'sans-serif',
    },
  });
  return resvg.render().asPng();
}

function buildCardShell({ badgeText, bodySvg, footerText, ctaText = 'Cast Your Vote →' }) {
  const cleanFooter = escapeXml(
    footerText.length > 82 ? `${footerText.slice(0, 79)}…` : footerText
  );
  const pillW = Math.max(180, badgeText.length * 10.2 + 40);
  const pillX = 1116 - pillW;
  const ctaW = Math.max(160, ctaText.length * 9.5 + 36);
  const ctaX = 1116 - ctaW;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F1F0FE"/>
      <stop offset="55%" stop-color="#F8F8FC"/>
      <stop offset="100%" stop-color="#FFF5EB"/>
    </linearGradient>
    <linearGradient id="barGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6C63F5"/>
      <stop offset="75%" stop-color="#8B85FC"/>
      <stop offset="100%" stop-color="#F28C28"/>
    </linearGradient>
    <clipPath id="cardClip">
      <rect x="44" y="38" width="1112" height="554" rx="28" ry="28"/>
    </clipPath>
  </defs>

  <rect width="1200" height="630" fill="url(#bgGrad)"/>
  <circle cx="1120" cy="90" r="180" fill="#6C63F5" opacity="0.08"/>
  <circle cx="80" cy="560" r="150" fill="#F28C28" opacity="0.08"/>

  <!-- Card Container -->
  <rect x="44" y="42" width="1112" height="554" rx="28" ry="28" fill="#0F0D1E" opacity="0.06"/>
  <rect x="44" y="38" width="1112" height="554" rx="28" ry="28" fill="#FFFFFF" stroke="#E0DEFB" stroke-width="2"/>
  <rect x="44" y="38" width="1112" height="10" fill="url(#barGrad)" clip-path="url(#cardClip)"/>

  <!-- Public Says Logo -->
  <g transform="translate(80, 70) scale(0.43)">
    ${LOGO_SVG_PATHS}
  </g>

  <!-- Top Right Badge Pill -->
  <rect x="${pillX}" y="74" width="${pillW}" height="38" rx="19" fill="#F1F0FE" stroke="#E0DEFB" stroke-width="1.5"/>
  <text x="${pillX + pillW / 2}" y="99" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700" fill="#5149D6">${escapeXml(badgeText)}</text>

  ${bodySvg}

  <!-- Footer -->
  <line x1="84" y1="526" x2="1116" y2="526" stroke="#E8E7F0" stroke-width="1.5"/>
  <text x="84" y="562" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="500" fill="#6B6890">${cleanFooter}</text>

  <rect x="${ctaX}" y="539" width="${ctaW}" height="34" rx="17" fill="#6C63F5"/>
  <text x="${ctaX + ctaW / 2}" y="561" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="700" fill="#FFFFFF">${escapeXml(ctaText)}</text>
</svg>`;
}

export function renderPollOgPng(poll, shareLabel = 'publicsays.com') {
  const totalVotes = poll.totalVotes ?? 0;
  const showNumbers = !poll.chartsHidden && !poll.resultsHidden;
  const badgeText = showNumbers
    ? `${totalVotes.toLocaleString()} ${totalVotes === 1 ? 'vote' : 'votes'} · Live Poll`
    : 'Live Community Poll';

  const qLines = wrapChars(poll.question || 'Community Poll', 56, 2);
  let y = 166;
  const questionSvg = qLines
    .map((line) => {
      const el = `<text x="84" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="33" font-weight="700" fill="#0F0D1E">${escapeXml(line)}</text>`;
      y += 42;
      return el;
    })
    .join('\n  ');

  const options = (poll.options || []).slice(0, 4);
  const maxVotes = Math.max(0, ...options.map((o) => o.votes || 0));
  const startY = qLines.length > 1 ? y + 10 : y + 20;
  const availableH = 516 - startY;
  const rowGap = 12;
  const rowH = Math.min(
    68,
    Math.floor((availableH - rowGap * Math.max(0, options.length - 1)) / Math.max(1, options.length))
  );

  const optionsSvg = options
    .map((opt, idx) => {
      const rowY = startY + idx * (rowH + rowGap);
      const votes = opt.votes || 0;
      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
      const isLeader = showNumbers && totalVotes > 0 && votes === maxVotes;
      const fill = isLeader ? '#F6F5FF' : '#F8F8FC';
      const stroke = isLeader ? '#B8B3FA' : '#E8E7F0';
      const strokeWidth = isLeader ? 2 : 1.5;
      const label = escapeXml(String(opt.text || '').slice(0, 54));
      const labelY = showNumbers ? rowY + 28 : rowY + rowH / 2 + 7;

      let barSvg = '';
      if (showNumbers) {
        const trackY = rowY + rowH - 22;
        const fillColor = isLeader ? '#6C63F5' : POLL_OPTION_COLORS[idx % POLL_OPTION_COLORS.length];
        const fillW = pct > 0 ? Math.max(14, Math.round((984 * pct) / 100)) : 0;
        barSvg = `
    <text x="1092" y="${rowY + 28}" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="700" fill="${isLeader ? '#5149D6' : '#0F0D1E'}">${pct}%</text>
    <rect x="108" y="${trackY}" width="984" height="10" rx="5" fill="#E8E7F0"/>
    ${fillW > 0 ? `<rect x="108" y="${trackY}" width="${fillW}" height="10" rx="5" fill="${fillColor}"/>` : ''}`;
      }

      return `<rect x="84" y="${rowY}" width="1032" height="${rowH}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
  <text x="108" y="${labelY}" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="${isLeader ? '700' : '600'}" fill="#0F0D1E">${label}</text>${barSvg}`;
    })
    .join('\n  ');

  const svg = buildCardShell({
    badgeText,
    bodySvg: `${questionSvg}\n  ${optionsSvg}`,
    footerText: `Vote & join the discussion · ${shareLabel}`,
    ctaText: 'Cast Your Vote →',
  });

  return svgToPng(svg);
}

export function renderArticleOgPng(article, shareLabel = 'publicsays.com') {
  const categoryName = article.categoryId?.name || 'Featured Story';
  const titleLines = wrapChars(article.title || 'Public Says Article', 48, 3);
  let y = 190;
  const titleSvg = titleLines
    .map((line) => {
      const el = `<text x="84" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="38" font-weight="700" fill="#0F0D1E">${escapeXml(line)}</text>`;
      y += 48;
      return el;
    })
    .join('\n  ');

  const excerptLines = wrapChars(article.excerpt || '', 72, 2);
  let ey = y + 18;
  const excerptSvg = excerptLines
    .map((line) => {
      const el = `<text x="84" y="${ey}" font-family="Segoe UI, Arial, sans-serif" font-size="21" font-weight="500" fill="#4A4670">${escapeXml(line)}</text>`;
      ey += 30;
      return el;
    })
    .join('\n  ');

  const svg = buildCardShell({
    badgeText: categoryName,
    bodySvg: `${titleSvg}\n  ${excerptSvg}`,
    footerText: `Read full story · ${shareLabel}`,
    ctaText: 'Read Article →',
  });

  return svgToPng(svg);
}

export function renderEventOgPng(event, pollCount = 0, shareLabel = 'publicsays.com') {
  const title = event.customTitle || event.name || 'Community Event';
  const titleLines = wrapChars(title, 48, 2);
  let y = 195;
  const titleSvg = titleLines
    .map((line) => {
      const el = `<text x="84" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="38" font-weight="700" fill="#0F0D1E">${escapeXml(line)}</text>`;
      y += 48;
      return el;
    })
    .join('\n  ');

  const descLines = wrapChars(event.description || 'Explore live polls and community discussion for this event.', 72, 2);
  let dy = y + 18;
  const descSvg = descLines
    .map((line) => {
      const el = `<text x="84" y="${dy}" font-family="Segoe UI, Arial, sans-serif" font-size="21" font-weight="500" fill="#4A4670">${escapeXml(line)}</text>`;
      dy += 30;
      return el;
    })
    .join('\n  ');

  const badgeText = pollCount > 0 ? `Event · ${pollCount} Live Poll${pollCount === 1 ? '' : 's'}` : 'Community Event';
  const svg = buildCardShell({
    badgeText,
    bodySvg: `${titleSvg}\n  ${descSvg}`,
    footerText: `Join the event · ${shareLabel}`,
    ctaText: 'View Event →',
  });

  return svgToPng(svg);
}
