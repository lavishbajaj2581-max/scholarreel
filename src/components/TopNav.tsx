import React, { useEffect, useRef, useState } from 'react';
import { BookMarked, Compass, LogIn, LogOut, Sparkles } from 'lucide-react';
import type { AppRoute } from '../types/scholar';
import { useAuth } from '../contexts/AuthContext';
import { getAvatarInitial } from '../lib/reelLogic';
import { isPlainLeftClick } from '../lib/seo';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

interface TopNavProps {
  activeView: AppRoute['view'];
  onNavigate: (route: AppRoute) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  savedCount?: number;
  generatedCount?: number;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeView,
  onNavigate,
  onSignIn,
  onSignOut,
  savedCount,
  generatedCount,
}) => {
  const { currentUser, userProfile, authLoading, authActionBusy } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const navTabClass = (isActive: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
      isActive
        ? 'text-[#181C3A] border-[#4F46E5] font-semibold'
        : 'text-[#181C3A]/65 border-transparent hover:text-[#181C3A]'
    }`;

  const handleRouteClick = (nextRoute: AppRoute) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isPlainLeftClick(e)) {
      e.preventDefault();
      setMenuOpen(false);
      onNavigate(nextRoute);
    }
  };

  const showNavTabs = true;
  const displayName =
    userProfile?.displayName?.trim() ||
    currentUser?.displayName?.trim() ||
    currentUser?.email?.split('@')[0] ||
    'Scholar';
  const displayEmail = userProfile?.email || currentUser?.email || '';
  const avatarInitial = getAvatarInitial(
    currentUser?.displayName || userProfile?.displayName,
    currentUser?.email || userProfile?.email
  );
  const effectiveSavedCount = savedCount ?? userProfile?.savedIds.length ?? 0;
  const effectiveGeneratedCount = generatedCount ?? userProfile?.generatedIds?.length ?? 0;

  return (
    <header className="sticky top-0 z-30 bg-[#F7F4ED]/95 backdrop-blur-sm border-b border-[#181C3A]/15">
      {/* Row 1: Brand wordmark on left + Auth skeleton / Circular Initial Avatar / Sign in on right */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-12 sm:h-13 flex items-center justify-between gap-4">
        <a
          href="/"
          onClick={handleRouteClick({ view: 'home' })}
          className="font-display text-lg sm:text-xl font-bold text-[#181C3A] whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] rounded"
        >
          ScholarReel
        </a>

        <div className="shrink-0 relative" ref={menuRef}>
          {authLoading ? (
            <div
              aria-label="Checking sign-in status"
              data-testid="auth-avatar-skeleton"
              className="w-9 h-9 rounded-full bg-[#181C3A]/12 animate-pulse shrink-0"
            />
          ) : currentUser ? (
            <>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={`Account menu for ${displayName}`}
                data-testid="user-avatar-button"
                className="w-9 h-9 rounded-full bg-[#4F46E5] hover:bg-[#4338CA] text-white font-display font-bold text-sm inline-flex items-center justify-center shrink-0 shadow-sm ring-2 ring-white transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#181C3A]"
              >
                {avatarInitial}
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Account menu"
                  className="absolute right-0 mt-2 w-68 rounded-2xl bg-white border border-[#181C3A]/15 shadow-xl py-2 z-50"
                >
                  <div className="px-4 py-2.5 border-b border-[#181C3A]/10 space-y-2">
                    <div>
                      <div className="text-sm font-bold text-[#181C3A] truncate">
                        {displayName}
                      </div>
                      {displayEmail && (
                        <div className="text-xs text-[#181C3A]/60 truncate mt-0.5">
                          {displayEmail}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <div className="rounded-xl bg-[#F7F4ED] px-2.5 py-1.5 text-center">
                        <div className="font-mono text-xs font-bold text-[#181C3A]">
                          {effectiveSavedCount}
                        </div>
                        <div className="text-[10px] text-[#181C3A]/60">Saved</div>
                      </div>
                      <div className="rounded-xl bg-[#EEF2FF] px-2.5 py-1.5 text-center">
                        <div className="font-mono text-xs font-bold text-[#4F46E5]">
                          {effectiveGeneratedCount}
                        </div>
                        <div className="text-[10px] text-[#3730A3]/75">Generated</div>
                      </div>
                    </div>
                  </div>

                  <div className="py-1 px-1.5 space-y-0.5">
                    <a
                      href="/library"
                      role="menuitem"
                      onClick={handleRouteClick({ view: 'library' })}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-medium text-[#181C3A] hover:bg-[#EEF2FF] hover:text-[#4F46E5] flex items-center gap-2.5 transition-colors"
                    >
                      <BookMarked className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>My Library</span>
                    </a>
                    <a
                      href="/explore"
                      role="menuitem"
                      onClick={handleRouteClick({ view: 'explore' })}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-medium text-[#181C3A] hover:bg-[#EEF2FF] hover:text-[#4F46E5] flex items-center gap-2.5 transition-colors"
                    >
                      <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>My Interests (Explore)</span>
                    </a>
                    <a
                      href="/radar"
                      role="menuitem"
                      onClick={handleRouteClick({ view: 'radar' })}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-medium text-[#181C3A] hover:bg-[#EEF2FF] hover:text-[#4F46E5] flex items-center gap-2.5 transition-colors"
                    >
                      <Compass className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Radar</span>
                    </a>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-medium text-[#BE123C] hover:bg-[#FFF1F2] flex items-center gap-2.5 transition-colors"
                    >
                      <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authActionBusy}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-xl bg-[#181C3A] text-[#F7F4ED] hover:bg-[#2A305E] disabled:opacity-60 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{authActionBusy ? 'Signing in...' : 'Sign in'}</span>
              {!authActionBusy && <span className="hidden sm:inline">with Google</span>}
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Dedicated horizontal scrolling navigation bar (Knowledge Box first, before Home) */}
      {showNavTabs && (
        <div className="border-t border-[#181C3A]/10 bg-white/80">
          <nav
            aria-label="Primary navigation"
            className="max-w-[1440px] mx-auto px-3 sm:px-6 flex items-center gap-1.5 sm:gap-3.5 overflow-x-auto whitespace-nowrap no-scrollbar py-1"
          >
            <a
              href="/knowledge-box"
              onClick={handleRouteClick({ view: 'knowledge-box' })}
              aria-current={activeView === 'knowledge-box' ? 'page' : undefined}
              data-testid="nav-knowledge-box"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all border ${
                activeView === 'knowledge-box'
                  ? 'bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#0891B2] text-white border-[#4F46E5] shadow-[0_0_16px_rgba(79,70,229,0.42)]'
                  : 'bg-[#EEF2FF]/90 text-[#312E81] border-[#4F46E5]/30 hover:border-[#06B6D4] hover:shadow-[0_0_14px_rgba(6,182,212,0.32)]'
              }`}
            >
              <KnowledgeBiteIcon size={18} animated={true} />
              <span>Knowledge Box</span>
            </a>
            <a
              href="/"
              onClick={handleRouteClick({ view: 'home' })}
              aria-current={activeView === 'home' ? 'page' : undefined}
              className={navTabClass(activeView === 'home')}
            >
              Home
            </a>
            <a
              href="/feed"
              onClick={handleRouteClick({ view: 'feed' })}
              aria-current={activeView === 'feed' ? 'page' : undefined}
              className={navTabClass(activeView === 'feed')}
            >
              Feed
            </a>
            <a
              href="/explore"
              onClick={handleRouteClick({ view: 'explore' })}
              aria-current={activeView === 'explore' ? 'page' : undefined}
              className={navTabClass(activeView === 'explore')}
            >
              Explore
            </a>
            <a
              href="/library"
              onClick={handleRouteClick({ view: 'library' })}
              aria-current={activeView === 'library' ? 'page' : undefined}
              className={navTabClass(activeView === 'library')}
            >
              Library
            </a>
            <a
              href="/radar"
              onClick={handleRouteClick({ view: 'radar' })}
              aria-current={activeView === 'radar' ? 'page' : undefined}
              className={navTabClass(activeView === 'radar')}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Radar</span>
            </a>
            {userProfile?.isAdmin && (
              <a
                href="/admin"
                onClick={handleRouteClick({ view: 'admin' })}
                aria-current={activeView === 'admin' ? 'page' : undefined}
                className={navTabClass(activeView === 'admin')}
              >
                Admin
              </a>
            )}
          </nav>
        </div>
      )}
    </header>
  );
};
