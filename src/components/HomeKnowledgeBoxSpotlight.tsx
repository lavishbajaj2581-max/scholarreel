import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Lock } from 'lucide-react';
import type { AppRoute } from '../types/scholar';
import { isPlainLeftClick } from '../lib/seo';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

interface HomeKnowledgeBoxSpotlightProps {
  onNavigate: (route: AppRoute) => void;
}

const MYSTERY_SPARKS: ReadonlyArray<{
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  delay: string;
  duration: string;
}> = [
  { id: 1, left: '14%', top: '20%', size: 5, color: '#67E8F9', delay: '0s', duration: '3.6s' },
  { id: 2, left: '84%', top: '18%', size: 4, color: '#FCD34D', delay: '0.8s', duration: '4.1s' },
  { id: 3, left: '22%', top: '76%', size: 4, color: '#A5B4FC', delay: '1.3s', duration: '3.9s' },
  { id: 4, left: '78%', top: '74%', size: 6, color: '#C4B5FD', delay: '0.4s', duration: '4.5s' },
  { id: 5, left: '50%', top: '10%', size: 3.5, color: '#6EE7B7', delay: '1.7s', duration: '3.4s' },
  { id: 6, left: '8%', top: '52%', size: 3.5, color: '#FDA4AF', delay: '2.1s', duration: '4.2s' },
  { id: 7, left: '92%', top: '48%', size: 4.5, color: '#67E8F9', delay: '0.6s', duration: '3.8s' },
  { id: 8, left: '36%', top: '86%', size: 3, color: '#FCD34D', delay: '1.1s', duration: '4.4s' },
];

/**
 * Pure curiosity teaser for the Homepage (/).
 * Intentionally performs ZERO Firestore reads and shows ZERO spoiled bite facts.
 */
export const HomeKnowledgeBoxSpotlight: React.FC<HomeKnowledgeBoxSpotlightProps> = ({
  onNavigate,
}) => {
  return (
    <section
      aria-labelledby="home-kb-heading"
      data-testid="home-kb-mystery-teaser"
      className="px-4 sm:px-6 py-16 sm:py-24 kb-cosmic-bg text-white relative overflow-hidden"
    >
      {/* Ambient nebula glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -right-24 w-[420px] h-[420px] rounded-full bg-[#4F46E5]/28 blur-3xl kb-nebula-drift"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-24 w-[380px] h-[380px] rounded-full bg-[#06B6D4]/20 blur-3xl kb-nebula-drift-alt"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[340px] rounded-full bg-[#6366F1]/14 blur-3xl"
      />

      <div className="relative max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left: High-curiosity mystery copy + SINGLE primary action link */}
        <div className="lg:col-span-6 space-y-5 text-center lg:text-left flex flex-col items-center lg:items-start">
          <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold tracking-wider uppercase text-[#67E8F9]">
            <KnowledgeBiteIcon size={26} animated={true} />
            <span>The Knowledge Box</span>
          </span>

          <h2
            id="home-kb-heading"
            className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] text-white [text-wrap:balance]"
          >
            What mind-bending discovery is sealed inside?
          </h2>

          <p className="text-base sm:text-lg text-white/75 leading-relaxed max-w-xl">
            A hidden vault of mind-bending research sparks — one wild fact, twist, or question at a time. Ready to test your curiosity?
          </p>

          <motion.div
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            className="pt-2"
          >
            <a
              href="/knowledge-box"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'knowledge-box' });
                }
              }}
              data-testid="home-open-knowledge-box-btn"
              className="group relative inline-flex items-center justify-center gap-3 px-8 py-4 rounded-2xl bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#0891B2] text-white font-extrabold text-base sm:text-lg shadow-[0_16px_42px_-10px_rgba(6,182,212,0.58)] hover:shadow-[0_20px_48px_-8px_rgba(99,102,241,0.72)] transition-shadow overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#67E8F9]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/25 to-transparent skew-x-[-22deg] transition-transform duration-700 ease-out group-hover:translate-x-[360%]"
              />
              <KnowledgeBiteIcon size={22} animated={false} />
              <span className="relative">Open Knowledge Box</span>
              <ArrowRight
                className="relative w-5 h-5 transition-transform duration-200 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </a>
          </motion.div>
        </div>

        {/* Right: Sealed holographic mystery-vault centerpiece (ZERO spoiled facts or preview text) */}
        <div
          aria-hidden="true"
          className="lg:col-span-6 relative h-[300px] sm:h-[360px] flex items-center justify-center"
        >
          {/* Drifting curiosity sparks */}
          {MYSTERY_SPARKS.map((spark) => (
            <span
              key={spark.id}
              style={{
                left: spark.left,
                top: spark.top,
                width: `${spark.size}px`,
                height: `${spark.size}px`,
                backgroundColor: spark.color,
                boxShadow: `0 0 12px ${spark.color}`,
                animationDelay: spark.delay,
                animationDuration: spark.duration,
              }}
              className="absolute rounded-full kb-star-twinkle"
            />
          ))}

          {/* Cosmic orbital rings */}
          <div className="absolute w-[250px] h-[250px] sm:w-[300px] sm:h-[300px] rounded-full border border-white/12 kb-orbit-ring" />
          <div className="absolute w-[190px] h-[190px] sm:w-[232px] sm:h-[232px] rounded-full border border-dashed border-[#67E8F9]/30 kb-orbit-ring-reverse" />

          {/* Tilted sealed back mystery card silhouette */}
          <div className="absolute w-44 h-60 sm:w-48 sm:h-64 rounded-[26px] border border-white/12 bg-gradient-to-br from-[#4F46E5]/25 via-white/[0.04] to-[#06B6D4]/20 backdrop-blur-md -rotate-12 -translate-x-10 translate-y-2 shadow-[0_24px_54px_-18px_rgba(4,6,20,0.9)]" />
          {/* Tilted sealed right mystery card silhouette */}
          <div className="absolute w-44 h-60 sm:w-48 sm:h-64 rounded-[26px] border border-white/12 bg-gradient-to-br from-[#F59E0B]/20 via-white/[0.04] to-[#4F46E5]/25 backdrop-blur-md rotate-12 translate-x-10 translate-y-3 shadow-[0_24px_54px_-18px_rgba(4,6,20,0.9)]" />

          {/* Center sealed frosted holographic vault card */}
          <div className="relative w-48 h-64 sm:w-56 sm:h-72 rounded-[30px] border border-white/25 bg-gradient-to-br from-[#1C2150]/85 via-[#131738]/88 to-[#0E2944]/85 backdrop-blur-xl shadow-[0_32px_80px_-16px_rgba(79,70,229,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] flex flex-col items-center justify-center gap-5 overflow-hidden kb-mystery-float">
            <div className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-[#06B6D4]/30 blur-2xl" />
            <div className="pointer-events-none absolute -bottom-12 -left-12 w-36 h-36 rounded-full bg-[#6366F1]/35 blur-2xl" />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(103,232,249,0.18),transparent_62%)]" />

            <div className="relative flex items-center justify-center">
              <div className="absolute w-24 h-24 rounded-full bg-[#6366F1]/30 blur-xl kb-glow-pulse" />
              <KnowledgeBiteIcon size={76} animated={true} />
            </div>

            <div className="relative flex items-center gap-1.5 text-white/60">
              <Lock className="w-3.5 h-3.5 text-[#67E8F9]" />
              <span className="w-16 h-1.5 rounded-full bg-white/15 overflow-hidden">
                <span className="block h-full w-1/2 rounded-full bg-gradient-to-r from-[#67E8F9] to-[#A5B4FC] animate-pulse" />
              </span>
            </div>

            {/* Abstract glowing energy bars (pure silhouette, no text) */}
            <div className="relative flex flex-col items-center gap-2 w-28 opacity-60">
              <span className="h-2 w-full rounded-full bg-white/15" />
              <span className="h-2 w-4/5 rounded-full bg-white/10" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
