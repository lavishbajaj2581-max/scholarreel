import type {
  KnowledgeBite,
  KnowledgeBiteAccentTheme,
  KnowledgeBiteType,
} from '../types/scholar.ts';

export const BITE_TYPE_LABELS: Record<KnowledgeBiteType, string> = {
  'mind-blown-fact': 'Mind-Blown Fact',
  'wild-question': 'Wild Question',
  'hidden-detail': 'Hidden Detail',
  'counter-intuitive': 'Counter-Intuitive',
};

export interface BiteThemePalette {
  surface: string;
  border: string;
  accent: string;
  accentSoft: string;
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
  textOnAccent: string;
  glow: string;
}

export const BITE_THEME_PALETTES: Record<KnowledgeBiteAccentTheme, BiteThemePalette> = {
  'electric-violet': {
    surface: '#F6F4FF',
    border: 'rgba(79, 70, 229, 0.24)',
    accent: '#4F46E5',
    accentSoft: 'rgba(79, 70, 229, 0.12)',
    gradientFrom: '#4F46E5',
    gradientVia: '#7C3AED',
    gradientTo: '#06B6D4',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(79, 70, 229, 0.30)',
  },
  'solar-amber': {
    surface: '#FFFBF0',
    border: 'rgba(217, 119, 6, 0.26)',
    accent: '#B45309',
    accentSoft: 'rgba(245, 158, 11, 0.14)',
    gradientFrom: '#F59E0B',
    gradientVia: '#EA580C',
    gradientTo: '#4F46E5',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(245, 158, 11, 0.28)',
  },
  'cyber-cyan': {
    surface: '#F0FDFA',
    border: 'rgba(6, 182, 212, 0.28)',
    accent: '#0E7490',
    accentSoft: 'rgba(6, 182, 212, 0.13)',
    gradientFrom: '#06B6D4',
    gradientVia: '#0284C7',
    gradientTo: '#4F46E5',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(6, 182, 212, 0.28)',
  },
  'emerald-pulse': {
    surface: '#F0FDF7',
    border: 'rgba(5, 150, 105, 0.26)',
    accent: '#047857',
    accentSoft: 'rgba(16, 185, 129, 0.14)',
    gradientFrom: '#10B981',
    gradientVia: '#0D9488',
    gradientTo: '#0284C7',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(16, 185, 129, 0.26)',
  },
  'crimson-spark': {
    surface: '#FFF5F6',
    border: 'rgba(225, 29, 72, 0.24)',
    accent: '#BE123C',
    accentSoft: 'rgba(244, 63, 94, 0.12)',
    gradientFrom: '#E11D48',
    gradientVia: '#9333EA',
    gradientTo: '#4F46E5',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(225, 29, 72, 0.24)',
  },
};

const VALID_BITE_TYPES = new Set<KnowledgeBiteType>([
  'mind-blown-fact',
  'wild-question',
  'hidden-detail',
  'counter-intuitive',
]);

const VALID_ACCENT_THEMES = new Set<KnowledgeBiteAccentTheme>([
  'electric-violet',
  'solar-amber',
  'cyber-cyan',
  'emerald-pulse',
  'crimson-spark',
]);

export function pickAccentThemeForField(field: string, biteType: KnowledgeBiteType): KnowledgeBiteAccentTheme {
  const lower = String(field || '').toLowerCase();
  if (lower.includes('energy') || lower.includes('economics') || lower.includes('business')) {
    return 'solar-amber';
  }
  if (lower.includes('computer') || lower.includes('physics') || lower.includes('math')) {
    return 'cyber-cyan';
  }
  if (lower.includes('bio') || lower.includes('environment') || lower.includes('neuro') || lower.includes('agri')) {
    return 'emerald-pulse';
  }
  if (lower.includes('medicine') || lower.includes('health') || lower.includes('nursing')) {
    return 'crimson-spark';
  }
  if (biteType === 'wild-question') return 'solar-amber';
  if (biteType === 'counter-intuitive') return 'crimson-spark';
  if (biteType === 'hidden-detail') return 'cyber-cyan';
  return 'electric-violet';
}

export function normalizeKnowledgeBiteDoc(
  docId: string,
  raw: Record<string, unknown>,
  createdAtMs: number
): KnowledgeBite {
  const biteTypeRaw = String(raw.biteType || '').trim() as KnowledgeBiteType;
  const biteType: KnowledgeBiteType = VALID_BITE_TYPES.has(biteTypeRaw)
    ? biteTypeRaw
    : 'mind-blown-fact';

  const field = String(raw.field || 'Research').trim();
  const themeRaw = String(raw.accentTheme || '').trim() as KnowledgeBiteAccentTheme;
  const accentTheme: KnowledgeBiteAccentTheme = VALID_ACCENT_THEMES.has(themeRaw)
    ? themeRaw
    : pickAccentThemeForField(field, biteType);

  const rawYear = raw.year;
  const year =
    typeof rawYear === 'number' && Number.isFinite(rawYear)
      ? rawYear
      : typeof rawYear === 'string' && /^\d{4}$/.test(rawYear.trim())
        ? Number(rawYear.trim())
        : null;

  return {
    reelId: String(raw.reelId || docId).trim(),
    reelSlug: String(raw.reelSlug || raw.reelId || docId).trim(),
    biteType,
    badgeLabel: String(raw.badgeLabel || BITE_TYPE_LABELS[biteType]).trim().slice(0, 36),
    headline: String(raw.headline || 'A surprising discovery').trim().slice(0, 140),
    body: String(raw.body || '').trim().slice(0, 600),
    statHighlight: String(raw.statHighlight || '').trim().slice(0, 48),
    curiosityPrompt: String(raw.curiosityPrompt || 'See how researchers proved this →').trim().slice(0, 90),
    field,
    domain: String(raw.domain || '').trim(),
    paperTitle: String(raw.paperTitle || '').trim().slice(0, 220),
    year,
    accentTheme,
    createdAtMs,
  };
}

export function filterKnowledgeBites(
  bites: readonly KnowledgeBite[],
  opts: { biteType?: KnowledgeBiteType | 'all'; field?: string; search?: string }
): KnowledgeBite[] {
  const typeFilter = opts.biteType ?? 'all';
  const fieldFilter = (opts.field || '').trim().toLowerCase();
  const query = (opts.search || '').trim().toLowerCase();

  return bites.filter((bite) => {
    if (typeFilter !== 'all' && bite.biteType !== typeFilter) return false;
    if (fieldFilter && fieldFilter !== 'all' && bite.field.toLowerCase() !== fieldFilter) return false;
    if (query) {
      const hay = `${bite.headline} ${bite.body} ${bite.paperTitle} ${bite.field} ${bite.badgeLabel} ${bite.statHighlight}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function buildKnowledgeBiteShareText(bite: KnowledgeBite, origin = 'https://scholarreel.org'): {
  url: string;
  title: string;
  text: string;
} {
  const safeOrigin = origin.replace(/\/+$/, '');
  const url = `${safeOrigin}/reel/${encodeURIComponent(bite.reelSlug || bite.reelId)}`;
  const stat = bite.statHighlight ? ` (${bite.statHighlight})` : '';
  return {
    url,
    title: bite.headline,
    text: `${bite.badgeLabel}: ${bite.headline}${stat}\n${bite.body}`,
  };
}

/**
 * Generates a clean 1080x1080 PNG share card for a Knowledge Bite using Canvas 2D
 * so visitors can save and share bite-sized insights anywhere.
 */
export function renderKnowledgeBiteCanvasDataUrl(bite: KnowledgeBite): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];

  // Background
  ctx.fillStyle = '#12152E';
  ctx.fillRect(0, 0, 1080, 1080);

  // Subtle crystalline corner glow
  const glow = ctx.createRadialGradient(920, 160, 40, 920, 160, 620);
  glow.addColorStop(0, palette.gradientFrom + '55');
  glow.addColorStop(0.5, palette.gradientTo + '22');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1080);

  const glow2 = ctx.createRadialGradient(140, 960, 20, 140, 960, 520);
  glow2.addColorStop(0, '#F59E0B30');
  glow2.addColorStop(1, 'transparent');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, 1080, 1080);

  // Border frame
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, 968, 968);

  // Brand top row
  ctx.fillStyle = '#A5B4FC';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('SCHOLARREEL · KNOWLEDGE BOX', 100, 134);

  // Kicker metadata
  ctx.fillStyle = palette.gradientTo;
  ctx.font = '700 26px system-ui, -apple-system, sans-serif';
  const metaLine = [bite.badgeLabel, bite.field, bite.year ? String(bite.year) : '']
    .filter(Boolean)
    .join('  ·  ');
  ctx.fillText(metaLine, 100, 232);

  // Word-wrap helper
  const drawWrapped = (
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines: number
  ): number => {
    const words = text.split(/\s+/).filter(Boolean);
    let line = '';
    let curY = y;
    let lines = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, curY);
        lines++;
        if (lines >= maxLines) return curY + lineHeight;
        line = words[i];
        curY += lineHeight;
      } else {
        line = test;
      }
    }
    if (line && lines < maxLines) {
      ctx.fillText(line, x, curY);
      curY += lineHeight;
    }
    return curY;
  };

  // Headline
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 58px system-ui, -apple-system, sans-serif';
  let cursorY = drawWrapped(bite.headline, 100, 320, 880, 72, 4);

  // Optional stat highlight
  if (bite.statHighlight) {
    cursorY += 24;
    ctx.fillStyle = '#FCD34D';
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.fillText(bite.statHighlight, 100, cursorY);
    cursorY += 54;
  } else {
    cursorY += 20;
  }

  // Body
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '400 32px system-ui, -apple-system, sans-serif';
  drawWrapped(bite.body, 100, cursorY + 24, 880, 48, 6);

  // Footer source paper
  ctx.fillStyle = 'rgba(255,255,255,0.48)';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  const sourceTitle = bite.paperTitle ? `Source: ${bite.paperTitle}` : 'scholarreel.org';
  drawWrapped(sourceTitle, 100, 916, 880, 30, 2);

  ctx.fillStyle = '#A5B4FC';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(bite.curiosityPrompt, 100, 990);

  return canvas.toDataURL('image/png');
}
