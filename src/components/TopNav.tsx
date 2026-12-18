import React from 'react';
import { LogIn, SlidersHorizontal } from 'lucide-react';
import type { AppRoute, UserProfile } from '../types/scholar';

interface TopNavProps {
  activeView: AppRoute['view'];
  onNavigate: (route: AppRoute) => void;
  onOpenOnboarding: () => void;
  onOpenSettings: () => void;
  onSignIn: () => void;
  userProfile: UserProfile | null;
  authLoading: boolean;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeView,
  onNavigate,
  onOpenOnboarding,
  onOpenSettings,
  onSignIn,
  userProfile,
  authLoading,
}) => {
  const navBtnClass = (isActive: boolean) =>
    `text-[11px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
      isActive
        ? 'text-[#181C3A] border-[#4F46E5] font-semibold'
        : 'text-[#181C3A]/65 border-transparent hover:text-[#181C3A]'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-[#F7F4ED]/95 backdrop-blur-sm border-b border-[#181C3A]/15">
      <div className="max-w-[1440px] mx-auto px-2.5 sm:px-6 h-14 flex items-center justify-between gap-1.5 sm:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate({ view: 'feed' })}
          className="font-display text-sm sm:text-xl font-bold text-[#181C3A] whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] rounded"
        >
          ScholarReel
        </button>

        {/* Zone 2: Route navigation links */}
        <nav aria-label="Primary feed navigation" className="flex items-center gap-2 sm:gap-6">
          <button
            type="button"
            onClick={() => onNavigate({ view: 'feed' })}
            aria-current={activeView === 'feed' ? 'page' : undefined}
            className={navBtnClass(activeView === 'feed')}
          >
            Feed
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'explore' })}
            aria-current={activeView === 'explore' ? 'page' : undefined}
            className={navBtnClass(activeView === 'explore')}
          >
            Explore
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'library' })}
            aria-current={activeView === 'library' ? 'page' : undefined}
            className={navBtnClass(activeView === 'library')}
          >
            Library
          </button>
          <button
            type="button"
            onClick={onOpenOnboarding}
            className={navBtnClass(false)}
          >
            Interests
          </button>
          {userProfile?.isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'admin' })}
              aria-current={activeView === 'admin' ? 'page' : undefined}
              className={navBtnClass(activeView === 'admin')}
            >
              Admin Studio
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Workspace settings and curiosity radar"
            className={`${navBtnClass(false)} inline-flex items-center gap-1`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="shrink-0">
          {userProfile ? (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={`Open account settings for ${userProfile.displayName}`}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5]/50 shadow-xs text-xs sm:text-sm font-semibold text-[#181C3A] transition-colors whitespace-nowrap shrink-0"
            >
              <span className="w-5 h-5 rounded-full bg-[#4F46E5] text-white font-semibold text-xs inline-flex items-center justify-center shrink-0">
                {(userProfile.displayName || 'S').charAt(0).toUpperCase()}
              </span>
              <span className="truncate max-w-[68px] sm:max-w-[120px]">{userProfile.displayName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-4 py-1.5 rounded-xl bg-[#181C3A] text-[#F7F4ED] hover:bg-[#2A305E] disabled:opacity-60 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{authLoading ? 'Signing in...' : 'Sign in'}</span>
              {!authLoading && <span className="hidden sm:inline">with Google</span>}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
