import React from 'react';
import { MessageSquareText, Play, Share2, User } from 'lucide-react';
import type { AppRoute } from '../types/scholar';
import { isPlainLeftClick, toFieldSlug } from '../lib/seo';
import { useAuth } from '../contexts/AuthContext';

interface HomeFooterProps {
  onNavigate: (route: AppRoute) => void;
  onShareSite: () => void;
  onOpenHowItWorks: () => void;
}

const POPULAR_FIELDS: ReadonlyArray<{ label: string; openAlexField: string }> = [
  { label: 'Computer Science', openAlexField: 'Computer Science' },
  { label: 'Medicine', openAlexField: 'Medicine' },
  { label: 'Energy', openAlexField: 'Energy' },
  { label: 'Neuroscience', openAlexField: 'Neuroscience' },
  { label: 'Physics', openAlexField: 'Physics and Astronomy' },
  { label: 'Economics', openAlexField: 'Economics, Econometrics and Finance' },
  { label: 'Environmental Science', openAlexField: 'Environmental Science' },
  { label: 'Psychology', openAlexField: 'Psychology' },
];

export const HomeFooter: React.FC<HomeFooterProps> = ({
  onNavigate,
  onShareSite,
  onOpenHowItWorks,
}) => {
  const { currentUser, openSignInModal } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);
  const year = new Date().getFullYear();

  const scrollToFeedback = () => {
    document.getElementById('feedback')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <footer className="bg-[#181C3A] text-white border-t border-white/10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Column 1 — Brand */}
          <div className="space-y-3.5">
            <a
              href="/"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'home' });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="inline-flex items-center gap-2.5 text-white no-underline group"
            >
              <span className="w-8 h-8 rounded-lg bg-[#4F46E5] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[#4F46E5]/40">
                <Play className="w-4 h-4 fill-white ml-0.5" aria-hidden="true" />
              </span>
              <span className="font-display text-lg font-extrabold tracking-tight group-hover:text-[#A5B4FC] transition-colors">
                ScholarReel
              </span>
            </a>
            <p className="text-xs sm:text-sm text-white/70 leading-relaxed max-w-xs">
              Turning dense academic papers into fun, visual 3–5 minute animated reels so anyone can learn real breakthroughs faster.
            </p>
            <p className="text-[11px] text-white/50 leading-relaxed">
              Open-access research metadata powered by{' '}
              <a
                href="https://openalex.org"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-white/30 hover:text-white transition-colors"
              >
                OpenAlex
              </a>
              .
            </p>
          </div>

          {/* Column 2 — Explore Platform */}
          <div className="space-y-3">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-white/55">
              Explore Platform
            </h3>
            <ul className="space-y-2 text-sm text-white/80">
              {[
                { label: 'Knowledge Box', href: '/knowledge-box', route: { view: 'knowledge-box' } as AppRoute },
                { label: 'Home', href: '/', route: { view: 'home' } as AppRoute },
                { label: 'Feed', href: '/feed', route: { view: 'feed' } as AppRoute },
                { label: 'Explore', href: '/explore', route: { view: 'explore' } as AppRoute },
                { label: 'Library', href: '/library', route: { view: 'library' } as AppRoute },
                { label: 'Radar', href: '/radar', route: { view: 'radar' } as AppRoute },
              ].map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onNavigate(link.route);
                      }
                    }}
                    className="hover:text-white hover:underline decoration-white/30 transition-colors"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href="/how-it-works"
                  onClick={(e) => {
                    if (isPlainLeftClick(e)) {
                      e.preventDefault();
                      onOpenHowItWorks();
                    }
                  }}
                  className="hover:text-white hover:underline decoration-white/30 transition-colors"
                >
                  How It Works
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3 — Popular Research Fields */}
          <div className="space-y-3">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-white/55">
              Popular Research Fields
            </h3>
            <ul className="space-y-2 text-sm text-white/80">
              {POPULAR_FIELDS.map((item) => {
                const slug = toFieldSlug(item.openAlexField);
                return (
                  <li key={item.label}>
                    <a
                      href={`/field/${encodeURIComponent(slug)}`}
                      onClick={(e) => {
                        if (isPlainLeftClick(e)) {
                          e.preventDefault();
                          onNavigate({ view: 'field', fieldSlug: slug });
                        }
                      }}
                      className="hover:text-white hover:underline decoration-white/30 transition-colors"
                    >
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Column 4 — Connect & Feedback */}
          <div className="space-y-3">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-white/55">
              Connect &amp; Feedback
            </h3>
            <div className="flex flex-col items-start gap-2.5">
              <button
                type="button"
                onClick={scrollToFeedback}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-xs font-semibold text-white transition-colors"
              >
                <MessageSquareText className="w-3.5 h-3.5 text-[#818CF8]" aria-hidden="true" />
                <span>Send Feedback</span>
              </button>

              <button
                type="button"
                data-testid="footer-share-site-btn"
                onClick={onShareSite}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-xs font-semibold text-white transition-colors shadow-sm"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share ScholarReel</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isSignedIn) {
                    onNavigate({ view: 'library' });
                  } else {
                    openSignInModal('save');
                  }
                }}
                className="inline-flex items-center gap-2 text-xs font-semibold text-white/75 hover:text-white transition-colors pt-1"
              >
                <User className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSignedIn ? 'My Library' : 'Sign In'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Legal/Meta Strip */}
        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-white/55 text-center sm:text-left">
          <p>© {year} ScholarReel. Built to make research knowledge accessible to everyone.</p>
          <p className="text-[11px] font-mono text-white/40">Open-Access Science · 26 Academic Fields</p>
        </div>
      </div>
    </footer>
  );
};
