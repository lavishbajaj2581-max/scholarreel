import React from 'react';
import { ArrowRight, Bookmark, ExternalLink, Sparkles } from 'lucide-react';
import {
  OPENALEX_26_FIELDS,
  OPENALEX_TAXONOMY,
  resolveOpenAlexDomain,
} from '../data/openalexTaxonomy';
import type { FeedItem } from '../types/scholar';
import { extractReelSeoContent, getReelSeoSlug, isPlainLeftClick, toFieldSlug } from '../lib/seo';
import { getDomainTheme } from '../lib/domainThemes';
import { resolveReelDocId } from '../lib/engagement';

interface FieldHubViewProps {
  fieldName: string;
  fieldSlug: string;
  items: FeedItem[];
  savedIds: string[];
  onOpenReel: (slug: string) => void;
  onOpenField: (fieldSlug: string) => void;
  onNavigateHome: () => void;
  onNavigateExplore: () => void;
  onToggleSave: (paperId: string) => void;
}

export const FieldHubView: React.FC<FieldHubViewProps> = ({
  fieldName,
  fieldSlug,
  items,
  savedIds,
  onOpenReel,
  onOpenField,
  onNavigateHome,
  onNavigateExplore,
  onToggleSave,
}) => {
  const domainName = resolveOpenAlexDomain(fieldName);
  const theme = getDomainTheme(domainName);
  const domainGroup = OPENALEX_TAXONOMY.find((g) => g.domain === domainName);
  const siblingFields = domainGroup?.fields ?? OPENALEX_26_FIELDS;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#181C3A]/65">
        <a
          href="/"
          onClick={(e) => {
            if (isPlainLeftClick(e)) {
              e.preventDefault();
              onNavigateHome();
            }
          }}
          className="hover:text-[#4F46E5] font-medium"
        >
          ScholarReel
        </a>
        <span aria-hidden="true">/</span>
        <a
          href="/explore"
          onClick={(e) => {
            if (isPlainLeftClick(e)) {
              e.preventDefault();
              onNavigateExplore();
            }
          }}
          className="hover:text-[#4F46E5] font-medium"
        >
          Fields
        </a>
        <span aria-hidden="true">/</span>
        <span className="text-[#181C3A] font-semibold">{fieldName}</span>
      </nav>

      {/* Hero Header */}
      <header className="bg-white border border-[#181C3A]/15 rounded-3xl p-6 sm:p-8 shadow-xs space-y-4">
        <div className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: theme.primary }}>
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{domainName}</span>
          <span className="text-[#181C3A]/35">·</span>
          <span className="font-mono text-[#181C3A]/70">
            {items.length} {items.length === 1 ? 'reel' : 'reels'}
          </span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#181C3A] tracking-tight">
          {fieldName} Research Reels
        </h1>
        <p className="text-sm sm:text-base text-[#181C3A]/75 max-w-2xl leading-relaxed">
          {domainGroup?.tagline
            ? `${domainGroup.tagline.replace(/\.+$/, '')}.`
            : `Animated multi-scene research paper explainers, plain-English takeaways, and verified citations in ${fieldName}.`}{' '}
          Every reel page is open and free to read without signing in.
        </p>
      </header>

      {/* Published Reels Grid */}
      <section aria-label={`${fieldName} published research reels`} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#181C3A]">
            Published Papers in {fieldName}
          </h2>
          <a
            href="/explore"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigateExplore();
              }
            }}
            className="text-xs font-semibold text-[#4F46E5] hover:underline"
          >
            Browse all 26 fields
          </a>
        </div>

        {items.length === 0 ? (
          <div className="bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-3">
            <h3 className="font-display text-lg font-bold text-[#181C3A]">
              No published reels in {fieldName} yet
            </h3>
            <p className="text-xs sm:text-sm text-[#181C3A]/65 max-w-md mx-auto">
              Explore other research fields below or browse the full ScholarReel feed.
            </p>
            <div className="pt-2">
              <a
                href="/explore"
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onNavigateExplore();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold hover:bg-[#4338CA]"
              >
                Explore All Reels
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {items.map((entry) => {
              const seo = extractReelSeoContent(entry);
              const reelSlug = getReelSeoSlug(entry.paper, entry.reel);
              const href = `/reel/${encodeURIComponent(reelSlug)}`;
              const entryDocId = resolveReelDocId(entry);
              const isSaved = savedIds.includes(entryDocId) || savedIds.includes(entry.paper.id);
              return (
                <article
                  key={entry.paper.id}
                  className="bg-white border border-[#181C3A]/15 rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-xs hover:border-[#4F46E5]/50 transition-colors"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#181C3A]/60">
                      <time dateTime={seo.publishedDateIso}>{seo.year}</time>
                      <span>{seo.venue.slice(0, 32)}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#181C3A] leading-snug">
                      <a
                        href={href}
                        onClick={(e) => {
                          if (isPlainLeftClick(e)) {
                            e.preventDefault();
                            onOpenReel(reelSlug);
                          }
                        }}
                        className="hover:text-[#4F46E5] transition-colors"
                      >
                        {seo.title}
                      </a>
                    </h3>
                    <p className="text-xs text-[#181C3A]/75 leading-relaxed line-clamp-3">
                      {seo.keyTakeaway}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#181C3A]/10 flex items-center justify-between gap-2">
                    <a
                      href={href}
                      onClick={(e) => {
                        if (isPlainLeftClick(e)) {
                          e.preventDefault();
                          onOpenReel(reelSlug);
                        }
                      }}
                      style={{ color: theme.primary }}
                      className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                    >
                      Watch & Read Breakdown
                      <ArrowRight className="w-3.5 h-3.5" />
                    </a>
                    <div className="flex items-center gap-1.5">
                      {seo.sourceUrl && (
                        <a
                          href={seo.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open original source for ${entry.paper.title}`}
                          className="p-1.5 rounded-lg text-[#181C3A]/55 hover:text-[#181C3A] hover:bg-[#F7F4ED]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleSave(entryDocId)}
                        aria-label={isSaved ? 'Remove from library' : 'Save paper'}
                        className="p-1.5 rounded-lg text-[#181C3A]/55 hover:text-[#4F46E5] hover:bg-[#F7F4ED]"
                      >
                        <Bookmark
                          className="w-3.5 h-3.5"
                          style={{
                            fill: isSaved ? theme.primary : 'none',
                            color: isSaved ? theme.primary : undefined,
                          }}
                        />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Sibling & All 26 Research Field Hub Links */}
      <section aria-label="All 26 OpenAlex research fields" className="bg-white border border-[#181C3A]/15 rounded-3xl p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-[#181C3A]">
            Explore More in {domainName}
          </h2>
          <p className="text-xs text-[#181C3A]/65">
            Jump directly to another open research field hub.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {siblingFields.map((f) => {
            const slug = toFieldSlug(f);
            const active = slug === toFieldSlug(fieldSlug) || f === fieldName;
            return (
              <a
                key={f}
                href={`/field/${encodeURIComponent(slug)}`}
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onOpenField(slug);
                  }
                }}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#181C3A] text-white border-[#181C3A]'
                    : 'bg-[#F7F4ED] text-[#181C3A] border-[#181C3A]/15 hover:border-[#4F46E5]'
                }`}
              >
                {f}
              </a>
            );
          })}
        </div>

        <div className="pt-4 border-t border-[#181C3A]/10 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[#181C3A]/70">
          {OPENALEX_26_FIELDS.filter((f) => !siblingFields.includes(f)).map((f) => {
            const slug = toFieldSlug(f);
            return (
              <a
                key={f}
                href={`/field/${encodeURIComponent(slug)}`}
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onOpenField(slug);
                  }
                }}
                className="hover:text-[#4F46E5] hover:underline"
              >
                {f}
              </a>
            );
          })}
        </div>
      </section>
    </div>
  );
};
