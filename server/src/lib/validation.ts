export const NON_DISPLAY_PART_KEYWORDS = [
  'tempered glass',
  'glass guard',
  'uv glass',
  'oca glass',
  'oca ',
  '_glass',
  'battery',
  'battry',
  'charging port',
  'cc board',
  'cc bord',
  'back cover',
  'backpanel',
  'middle frame',
  'freme',
  'sim tray',
  'power pata',
  'volume pata',
  'ringer',
  'speaker',
  'earpiece',
];

export const FEATURED_BRANDS = [
  'Samsung',
  'Vivo',
  'Oppo',
  'Realme',
  'Redmi',
  'Xiaomi',
  'Poco',
  'iQOO',
  'OnePlus',
  'Motorola',
  'Nokia',
  'Infinix',
  'Tecno',
  'Itel',
  'Lava',
  'Apple',
] as const;

export function cleanWhitespace(value: string): string {
  return (value || '').replace(/\s+/g, ' ').trim();
}

export function compactAlnum(value: string): string {
  return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function containsNonDisplayPart(text: string): string | null {
  const low = (text || '').toLowerCase();
  for (const kw of NON_DISPLAY_PART_KEYWORDS) {
    if (low.includes(kw)) {
      return kw.trim();
    }
  }
  // Also reject standalone "glass" token when describing a glass guard rather than display
  if (/\bglass\b/i.test(low) && !/\bdisplay\b|\bcombo\b/i.test(low)) {
    return 'glass';
  }
  return null;
}

export function sanitizeVerificationStatus(
  status?: string,
): 'verified' | 'unverified' | 'pending_correction' {
  const low = (status || '').trim().toLowerCase();
  if (low === 'verified' || low === 'true' || low === '1') return 'verified';
  if (low === 'pending_correction' || low === 'pending') return 'pending_correction';
  return 'unverified';
}

export function validateSearchQuery(raw: string): { valid: boolean; query: string; error?: string } {
  const q = cleanWhitespace(raw);
  if (!q) {
    return { valid: false, query: '', error: 'Please enter a mobile model name or universal combo.' };
  }
  if (q.length > 100) {
    return { valid: false, query: '', error: 'Search query must be 100 characters or fewer.' };
  }
  // Reject control characters
  if (/[\x00-\x1F\x7F]/.test(q)) {
    return { valid: false, query: '', error: 'Search query contains invalid characters.' };
  }
  return { valid: true, query: q };
}
