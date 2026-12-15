const STATE_BY_REGION = new Map(
  [
    ['andhra pradesh', 'Andhra Pradesh'],
    ['arunachal pradesh', 'Arunachal Pradesh'],
    ['assam', 'Assam'],
    ['bihar', 'Bihar'],
    ['chhattisgarh', 'Chhattisgarh'],
    ['chattisgarh', 'Chhattisgarh'],
    ['delhi', 'Delhi'],
    ['new delhi', 'Delhi'],
    ['nct of delhi', 'Delhi'],
    ['national capital territory of delhi', 'Delhi'],
    ['goa', 'Goa'],
    ['gujarat', 'Gujarat'],
    ['haryana', 'Haryana'],
    ['himachal pradesh', 'Himachal Pradesh'],
    ['jammu and kashmir', 'Jammu & Kashmir'],
    ['jammu & kashmir', 'Jammu & Kashmir'],
    ['jharkhand', 'Jharkhand'],
    ['karnataka', 'Karnataka'],
    ['kerala', 'Kerala'],
    ['madhya pradesh', 'Madhya Pradesh'],
    ['maharashtra', 'Maharashtra'],
    ['manipur', 'Manipur'],
    ['meghalaya', 'Meghalaya'],
    ['mizoram', 'Mizoram'],
    ['nagaland', 'Nagaland'],
    ['odisha', 'Odisha'],
    ['orissa', 'Odisha'],
    ['punjab', 'Punjab'],
    ['rajasthan', 'Rajasthan'],
    ['sikkim', 'Sikkim'],
    ['tamil nadu', 'Tamil Nadu'],
    ['telangana', 'Telangana'],
    ['tripura', 'Tripura'],
    ['uttar pradesh', 'Uttar Pradesh'],
    ['uttarakhand', 'Uttarakhand'],
    ['uttaranchal', 'Uttarakhand'],
    ['west bengal', 'West Bengal'],
  ]
);

const cache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

function emptyPlace() {
  return { location: '', city: '' };
}

export function clientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const headerValue = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const fromHeader = headerValue ? String(headerValue).split(',')[0].trim() : '';
  const raw = fromHeader || req?.ip || req?.socket?.remoteAddress || '';
  return String(raw).replace(/^::ffff:/, '').trim();
}

function isNonPublicIp(ip) {
  const value = String(ip || '').trim().toLowerCase();
  if (!value || value === '::1' || value === 'localhost') return true;
  if (
    value.startsWith('127.') ||
    value.startsWith('10.') ||
    value.startsWith('192.168.') ||
    value.startsWith('169.254.') ||
    value.startsWith('0.') ||
    value.startsWith('fc') ||
    value.startsWith('fd') ||
    value.startsWith('fe80')
  ) {
    return true;
  }
  const match = value.match(/^172\.(\d+)\./);
  if (match) {
    const octet = Number(match[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  return false;
}

export function stateFromRegion(region, countryCode) {
  const key = String(region || '').trim().toLowerCase();
  if (key && STATE_BY_REGION.has(key)) return STATE_BY_REGION.get(key);
  const country = String(countryCode || '').trim().toUpperCase();
  if (country && country !== 'IN') return 'Other';
  if (key) return 'Other';
  return '';
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  return res.json();
}

async function fetchPlace(ip) {
  const encoded = ip ? encodeURIComponent(ip) : '';
  const providers = [
    encoded ? `https://ipwho.is/${encoded}` : 'https://ipwho.is/',
    encoded ? `https://ipapi.co/${encoded}/json/` : 'https://ipapi.co/json/',
  ];

  for (const url of providers) {
    try {
      const data = await fetchJson(url);
      if (!data || data.success === false || data.error) continue;
      const city = String(data.city || '').trim();
      const region = data.region || data.region_name || data.regionName || '';
      const country = data.country_code || data.countryCode || data.country || '';
      const location = stateFromRegion(region, country);
      if (!location && !city) continue;
      return { location, city };
    } catch {
      // Try the next provider.
    }
  }

  return emptyPlace();
}

export async function lookupGeoFromRequest(req) {
  const ip = clientIp(req);
  const cacheKey = isNonPublicIp(ip) ? '__local__' : ip;
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const value = await fetchPlace(isNonPublicIp(ip) ? '' : ip);
  cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value });
  return value;
}

export async function placeFromRequest(req, clientLocation) {
  const geo = await lookupGeoFromRequest(req);
  const chosen = String(clientLocation || '').trim();
  return {
    location: chosen || geo.location || '',
    city: geo.city || '',
  };
}
