import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar, ExternalLink } from 'lucide-react';
import type { FeedItem, KnowledgeBite } from '../types/scholar';
import { fetchKnowledgeBiteById } from '../lib/firebase';
import { buildBiteSlug } from '../lib/knowledgeBites';
import { extractReelSeoContent, isPlainLeftClick } from '../lib/seo';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

interface ReelSeoBreakdownProps {
  item: FeedItem;
  onOpenField: (fieldSlug: string) => void;
}

export const ReelSeoBreakdown: React.FC<ReelSeoBreakdownProps> = ({
  item,
  onOpenField,
}) => {
  const c = extractReelSeoContent(item);
  const [matchingBite, setMatchingBite] = useState<KnowledgeBite | null>(null);

  useEffect(() => {
    let active = true;
    setMatchingBite(null);
    void fetchKnowledgeBiteById(item.reel.id)
      .then((bite) => {
        if (active && bite) setMatchingBite(bite);
      })
      .catch(() => {
        // Optional link — ignore silently
      });
    return () => {
      active = false;
    };
  }, [item.reel.id]);

  const biteSlug = matchingBite
    ? matchingBite.biteSlug || buildBiteSlug(matchingBite.reelSlug || matchingBite.reelId)
    : '';

  return (
    <article
      aria-label="Paper summary and structured facts"
      className="bg-white border border-[#181C3A]/15 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6"
    >
      {/* Breadcrumb & Publication Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#181C3A]/65 border-b border-[#181C3A]/10 pb-4">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2">
          <a href="/" className="hover:text-[#4F46E5] font-medium">
            ScholarReel
          </a>
          <span aria-hidden="true">/</span>
          <a
            href={`/field/${encodeURIComponent(c.fieldSlug)}`}
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onOpenField(c.fieldSlug);
              }
            }}
            className="text-[#4F46E5] font-semibold hover:underline"
          >
            {c.fieldName}
          </a>
        </nav>
        <div className="inline-flex items-center gap-1.5 font-mono">
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            Published: <time dateTime={c.publishedDateIso}>{c.publishedDateDisplay}</time>
          </span>
        </div>
      </div>

      {/* Key Takeaway (~50-word concise answer for Google & AI Search) */}
      <section className="rounded-2xl bg-[#EEF2FF] border border-[#4F46E5]/20 p-4 sm:p-5 space-y-1.5">
        <h2 className="font-display text-sm font-bold text-[#3730A3] uppercase tracking-wide">
          Key Takeaway
        </h2>
        <p className="text-sm sm:text-base text-[#181C3A] leading-relaxed font-medium">
          {c.keyTakeaway}
        </p>
      </section>

      {matchingBite && biteSlug && (
        <section
          aria-label="Knowledge Bite link"
          className="rounded-2xl bg-[#12152E] text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <KnowledgeBiteIcon size={34} animated={false} className="shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#67E8F9]">
                {matchingBite.badgeLabel}
              </div>
              <p className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                {matchingBite.headline}
              </p>
            </div>
          </div>
          <a
            href={`/knowledge-box/${encodeURIComponent(biteSlug)}`}
            data-testid="reel-open-knowledge-bite-link"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#0891B2] text-white text-xs sm:text-sm font-bold hover:brightness-110 transition-all shrink-0 whitespace-nowrap"
          >
            <span>Open this paper&rsquo;s Knowledge Bite</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </a>
        </section>
      )}

      {/* Structured HTML Fact Table */}
      <section aria-label="Study Fact Table" className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#181C3A]">
          Study Fact Sheet
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-[#181C3A]/15">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <tbody>
              <tr className="border-b border-[#181C3A]/10">
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] w-36 sm:w-48 align-top">
                  Authors
                </th>
                <td className="px-4 py-3 text-[#181C3A]/85">{c.authorsText}</td>
              </tr>
              <tr className="border-b border-[#181C3A]/10">
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] align-top">
                  Institution
                </th>
                <td className="px-4 py-3 text-[#181C3A]/85">{c.institution}</td>
              </tr>
              <tr className="border-b border-[#181C3A]/10">
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] align-top">
                  Year
                </th>
                <td className="px-4 py-3 font-mono text-[#181C3A]/85">{c.year}</td>
              </tr>
              <tr className="border-b border-[#181C3A]/10">
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] align-top">
                  Venue
                </th>
                <td className="px-4 py-3 text-[#181C3A]/85">{c.venue}</td>
              </tr>
              <tr className="border-b border-[#181C3A]/10">
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] align-top">
                  Field
                </th>
                <td className="px-4 py-3 text-[#181C3A]/85">
                  <a
                    href={`/field/${encodeURIComponent(c.fieldSlug)}`}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onOpenField(c.fieldSlug);
                      }
                    }}
                    className="text-[#4F46E5] font-semibold hover:underline"
                  >
                    {c.fieldName}
                  </a>
                  <span className="text-[#181C3A]/55"> ({c.domainName})</span>
                </td>
              </tr>
              <tr className="border-b border-[#181C3A]/10">
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] align-top">
                  Methodology
                </th>
                <td className="px-4 py-3 text-[#181C3A]/85 leading-relaxed">{c.methodology}</td>
              </tr>
              <tr>
                <th scope="row" className="bg-[#F7F4ED] px-4 py-3 font-semibold text-[#181C3A] align-top">
                  Key Result
                </th>
                <td className="px-4 py-3 text-[#181C3A]/85 leading-relaxed font-medium">
                  {c.keyResult}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Dynamic Article Sections (seo.seoSections) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
        {c.seoSections.map((section, idx) => (
          <section key={`${section.heading}-${idx}`} className="space-y-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#181C3A]">
              {section.heading}
            </h2>
            <p className="text-xs sm:text-sm text-[#181C3A]/80 leading-relaxed">
              {section.body}
            </p>
          </section>
        ))}
      </div>

      {/* Visible FAQ Block (seo.faqs) matching FAQPage JSON-LD */}
      {c.faqs.length > 0 && (
        <section aria-label="Frequently Asked Questions" className="pt-4 border-t border-[#181C3A]/10 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#181C3A]">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {c.faqs.map((faq, idx) => (
              <div
                key={`${faq.question}-${idx}`}
                className="rounded-2xl bg-[#F7F4ED]/70 border border-[#181C3A]/10 p-4 space-y-1.5"
              >
                <h3 className="font-display text-sm sm:text-base font-semibold text-[#181C3A]">
                  {faq.question}
                </h3>
                <p className="text-xs sm:text-sm text-[#181C3A]/80 leading-relaxed">
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Explicit Original Source Footer */}
      <footer className="pt-4 border-t border-[#181C3A]/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#181C3A]/70">
        <div>
          Original publication: <strong className="text-[#181C3A]">{c.venue}</strong> ({c.year})
          {c.doi ? <span className="font-mono ml-2">DOI: {c.doi}</span> : null}
        </div>
        {c.sourceUrl && (
          <a
            href={c.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[#4F46E5] font-semibold hover:underline"
          >
            View original paper source
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
      </footer>
    </article>
  );
};
