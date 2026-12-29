import React, { useId } from 'react';

interface KnowledgeBiteIconProps {
  size?: number | string;
  animated?: boolean;
  className?: string;
  title?: string;
}

/**
 * Custom animated crystalline "spark-card / curiosity prism" symbol for ScholarReel Knowledge Box.
 * Features a lightning-burst bite notch, orbiting curiosity star glint, and vibrant
 * electric-indigo → cyan → amber gradient.
 */
export const KnowledgeBiteIcon: React.FC<KnowledgeBiteIconProps> = ({
  size = 24,
  animated = true,
  className = '',
  title,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradMain = `kb-main-${uid}`;
  const gradGlow = `kb-glow-${uid}`;
  const gradFacet = `kb-facet-${uid}`;
  const gradSpark = `kb-spark-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 overflow-visible ${className}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={gradMain} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="52%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>

        <linearGradient id={gradFacet} x1="12" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
          <stop offset="45%" stopColor="#67E8F9" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FDE68A" stopOpacity="0.06" />
        </linearGradient>

        <radialGradient id={gradGlow} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.5" />
          <stop offset="55%" stopColor="#4F46E5" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#4F46E5" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={gradSpark} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>

      {/* Ambient halo glow */}
      {animated && (
        <circle cx="32" cy="32" r="28" fill={`url(#${gradGlow})`} className="kb-glow-pulse" />
      )}

      {/* Subtle crystalline prism card with top-right lightning-burst bite notch */}
      <g className={animated ? 'kb-prism-float' : undefined}>
        <path
          d="M17 10H39.5L36.2 19.2H46.5L43.2 26.5L52 24.4V46.5C52 50.6421 48.6421 54 44.5 54H17C12.8579 54 9.5 50.6421 9.5 46.5V17.5C9.5 13.3579 12.8579 10 17 10Z"
          fill={`url(#${gradMain})`}
        />

        {/* Crisp inner crystalline facets */}
        <path
          d="M17 10H39.5L36.2 19.2L19.5 34L9.5 23V17.5C9.5 13.3579 12.8579 10 17 10Z"
          fill={`url(#${gradFacet})`}
        />
        <path
          d="M9.5 23L29 39.5L19 54H17C12.8579 54 9.5 50.6421 9.5 46.5V23Z"
          fill="#181C3A"
          fillOpacity="0.16"
        />

        {/* Subtle prism keyhole / curiosity bolt */}
        <path
          d="M31 23L22.5 35.5H30L27.5 45L38 31.8H30.2L31 23Z"
          fill="#FFFFFF"
          fillOpacity="0.96"
        />

        {/* Top-left specular edge highlight */}
        <path
          d="M17 12H36.6M11.5 18V45"
          stroke="#FFFFFF"
          strokeOpacity="0.42"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>

      {/* Orbiting curiosity star glint in the bite notch */}
      <g
        transform="translate(49 14)"
        className={animated ? 'kb-star-orbit' : undefined}
        style={{ transformOrigin: '49px 14px' }}
      >
        <path
          d="M0 -8L2.1 -2.1L8 0L2.1 2.1L0 8L-2.1 2.1L-8 0L-2.1 -2.1L0 -8Z"
          fill={`url(#${gradSpark})`}
        />
        <circle cx="0" cy="0" r="1.8" fill="#FFFFFF" />
      </g>

      {/* Secondary tiny prism glint */}
      <circle
        cx="55"
        cy="27"
        r="2"
        fill="#67E8F9"
        className={animated ? 'kb-glint-twinkle' : undefined}
      />
    </svg>
  );
};
