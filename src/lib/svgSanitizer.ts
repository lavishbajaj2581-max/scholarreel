const DANGEROUS_PAIRED_TAGS = [
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
  'style',
  'link',
  'meta',
  'base',
  'use',
];

/**
 * Strips executable or unsafe elements (<script>, <foreignObject>, on* handlers,
 * javascript: URIs, etc.) from AI-generated inline SVG markup before storage or React rendering.
 */
export function sanitizeSvgCode(rawSvg: string): string {
  if (!rawSvg || typeof rawSvg !== 'string') return '';

  let cleaned = rawSvg.trim();
  if (!cleaned || !/<svg\b/i.test(cleaned)) {
    return '';
  }

  // Strip dangerous paired and self-closing tags (case-insensitive, multiline)
  for (const tag of DANGEROUS_PAIRED_TAGS) {
    const pairedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const selfClosingRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(pairedRe, '').replace(selfClosingRe, '');
  }

  // Strip any stray closing tags left over
  for (const tag of DANGEROUS_PAIRED_TAGS) {
    cleaned = cleaned.replace(new RegExp(`<\\/${tag}>`, 'gi'), '');
  }

  // Strip HTML comments and CDATA blocks that may conceal payloads
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, '');

  // Strip all inline on* event handler attributes (double-quoted, single-quoted, or unquoted)
  cleaned = cleaned.replace(
    /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ''
  );

  // Strip inline style attributes to prevent CSS expression / url() injection
  cleaned = cleaned.replace(
    /\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ''
  );

  // Strip dangerous URI schemes in href / xlink:href / src / action attributes
  cleaned = cleaned.replace(
    /\s+(?:xlink:)?(?:href|src|action|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ''
  );

  // Neutralize any remaining javascript: / vbscript: / data:text/html schemes or url(...)
  cleaned = cleaned
    .replace(/javascript\s*:/gi, 'blocked:')
    .replace(/vbscript\s*:/gi, 'blocked:')
    .replace(/data\s*:\s*text\/html/gi, 'blocked:')
    .replace(/data\s*:\s*image\/svg\+xml/gi, 'blocked:');

  if (!/<svg\b/i.test(cleaned)) {
    return '';
  }

  return cleaned.slice(0, 16_000).trim();
}
