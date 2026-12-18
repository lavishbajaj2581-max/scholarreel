import React from 'react';
import { sanitizeSvgCode } from './svgSanitizer';

const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polygon',
  'polyline',
  'path',
  'text',
  'tspan',
]);

const ALLOWED_ATTRS: Record<string, string> = {
  viewbox: 'viewBox',
  width: 'width',
  height: 'height',
  x: 'x',
  y: 'y',
  x1: 'x1',
  y1: 'y1',
  x2: 'x2',
  y2: 'y2',
  cx: 'cx',
  cy: 'cy',
  r: 'r',
  rx: 'rx',
  ry: 'ry',
  d: 'd',
  points: 'points',
  fill: 'fill',
  stroke: 'stroke',
  'stroke-width': 'strokeWidth',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  opacity: 'opacity',
  'font-size': 'fontSize',
  'font-family': 'fontFamily',
  'text-anchor': 'textAnchor',
  transform: 'transform',
};

function remapColor(
  value: string,
  palette?: { primary: string; secondary: string }
): string {
  if (!palette) return value;
  const upper = value.trim().toUpperCase();
  if (upper === '#16181F' || upper === '#1D2029' || upper === '#0E0F13') {
    return '#FFFFFF';
  }
  if (upper === '#2A2E39') {
    return '#CBD5E1';
  }
  if (upper === '#F4F3EF') {
    return '#181C3A';
  }
  if (upper === '#9DA3B0') {
    return '#475569';
  }
  if (upper === '#D99B26') {
    return palette.primary;
  }
  if (upper === '#2DD4BF') {
    return palette.secondary;
  }
  return value;
}

function convertNode(
  node: Element,
  key: string,
  palette?: { primary: string; secondary: string }
): React.ReactNode {
  const tag = node.tagName.toLowerCase();
  if (!ALLOWED_TAGS.has(tag)) return null;

  const props: Record<string, string> = { key };
  for (let i = 0; i < node.attributes.length; i++) {
    const attr = node.attributes[i];
    const mapped = ALLOWED_ATTRS[attr.name.toLowerCase()];
    if (mapped) {
      if (/javascript:|vbscript:|data:text\/html/i.test(attr.value)) {
        continue;
      }
      if (mapped === 'fill' || mapped === 'stroke') {
        const cleanColor = /url\s*\(/i.test(attr.value) ? 'none' : attr.value;
        props[mapped] = remapColor(cleanColor, palette);
      } else {
        props[mapped] = attr.value;
      }
    }
  }

  if (tag === 'svg') {
    props.className = 'w-full h-full';
    if (!props.viewBox) props.viewBox = '0 0 280 140';
  }

  const children: React.ReactNode[] = [];
  node.childNodes.forEach((child, idx) => {
    if (child.nodeType === 3) {
      const txt = child.textContent;
      if (txt && txt.trim()) children.push(txt);
    } else if (child.nodeType === 1) {
      const el = convertNode(child as Element, `${key}-${idx}`, palette);
      if (el) children.push(el);
    }
  });

  return React.createElement(tag, props, children.length > 0 ? children : undefined);
}

/**
 * Safely parses an inline SVG string via DOMParser into allowlisted React SVG elements
 * and maps diagram colors dynamically to the active domain zine palette.
 */
export const SafeSvgDiagram: React.FC<{
  svgCode: string;
  fallbackLabel?: string;
  palette?: { primary: string; secondary: string };
}> = ({ svgCode, fallbackLabel, palette }) => {
  const sanitized = sanitizeSvgCode(svgCode);
  if (!sanitized) return null;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(sanitized, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') {
      return fallbackLabel ? (
        <div className="text-xs font-mono text-[#181C3A]/60">{fallbackLabel}</div>
      ) : null;
    }
    return <>{convertNode(root, 'svg-root', palette)}</>;
  } catch {
    return fallbackLabel ? (
      <div className="text-xs font-mono text-[#181C3A]/60">{fallbackLabel}</div>
    ) : null;
  }
};
