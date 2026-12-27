import React, { useEffect, useRef, useState } from 'react';
import { Loader2, LogIn, MessageCircle, Send } from 'lucide-react';
import type { ReelComment } from '../types/scholar';
import { useAuth, type SignInReason } from '../contexts/AuthContext';
import { addReelComment, fetchReelComments } from '../lib/firebase';
import { formatRelativeTime, getAvatarInitial } from '../lib/reelLogic';

interface CommentsTrayContentProps {
  reelId: string;
  initialCount?: number;
  onRequireSignIn?: (reason?: SignInReason) => void;
  onNotify?: (msg: string) => void;
  onCountChange?: (count: number) => void;
}

export const CommentsTrayContent: React.FC<CommentsTrayContentProps> = ({
  reelId,
  initialCount = 0,
  onRequireSignIn,
  onNotify,
  onCountChange,
}) => {
  const { currentUser, userProfile, openSignInModal } = useAuth();
  const [comments, setComments] = useState<ReelComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Keep callback in a ref so playback ticks / inline arrows never re-trigger Firestore reads
  const onCountChangeRef = useRef(onCountChange);
  onCountChangeRef.current = onCountChange;

  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void fetchReelComments(reelId, 30)
      .then((next) => {
        if (cancelled) return;
        setComments(next);
        setLoading(false);
        onCountChangeRef.current?.(next.length);
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
        setLoadError('Unable to load comments right now.');
      });
    return () => {
      cancelled = true;
    };
  }, [reelId]);

  const handlePromptSignIn = () => {
    if (onRequireSignIn) onRequireSignIn('comment');
    else openSignInModal('comment');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn || !currentUser) {
      handlePromptSignIn();
      return;
    }
    const text = draft.trim();
    if (!text || submitting) return;

    setSubmitting(true);
    try {
      const authorName =
        userProfile?.displayName?.trim() ||
        currentUser.displayName?.trim() ||
        currentUser.email?.split('@')[0] ||
        'Scholar';
      const created = await addReelComment({
        reelId,
        uid: currentUser.uid,
        authorName,
        text,
      });
      if (created) {
        setComments((prev) => {
          const next = [created, ...prev];
          onCountChangeRef.current?.(next.length);
          return next;
        });
      }
      setDraft('');
      onNotify?.('Comment posted!');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to post comment right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayCount = Math.max(comments.length, loading ? initialCount : 0);

  return (
    <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181C3A]">
          <MessageCircle className="w-4 h-4 text-[#4F46E5]" aria-hidden="true" />
          <span>Comments ({displayCount})</span>
        </div>
        {!isSignedIn && (
          <button
            type="button"
            onClick={handlePromptSignIn}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EEF2FF] text-[#4F46E5] hover:bg-[#E0E7FF] text-[11px] font-semibold transition-colors"
          >
            <LogIn className="w-3 h-3" aria-hidden="true" />
            <span>Sign in to comment</span>
          </button>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2">
        <label htmlFor={`comment-input-${reelId}`} className="sr-only">
          Write a comment on this research reel
        </label>
        <input
          id={`comment-input-${reelId}`}
          type="text"
          value={isSignedIn ? draft : ''}
          readOnly={!isSignedIn}
          onChange={(e) => {
            if (!isSignedIn) {
              handlePromptSignIn();
              return;
            }
            setDraft(e.target.value);
          }}
          onClick={() => {
            if (!isSignedIn) handlePromptSignIn();
          }}
          onFocus={(e) => {
            if (!isSignedIn) {
              e.currentTarget.blur();
              handlePromptSignIn();
            }
          }}
          placeholder={
            isSignedIn
              ? 'Share a question or insight about this paper...'
              : 'Sign up or sign in to add a comment...'
          }
          maxLength={1000}
          className={`flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 focus:border-[#4F46E5] focus:outline-none text-xs text-[#181C3A] placeholder:text-[#181C3A]/45 ${
            !isSignedIn ? 'cursor-pointer' : ''
          }`}
        />
        <button
          type="submit"
          disabled={submitting || (isSignedIn && !draft.trim())}
          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
        >
          {submitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>Post</span>
        </button>
      </form>

      {loading ? (
        <div className="py-5 flex items-center justify-center gap-2 text-xs text-[#181C3A]/55">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>Loading comments...</span>
        </div>
      ) : loadError ? (
        <p className="py-3 text-xs text-[#BE123C] text-center">{loadError}</p>
      ) : comments.length === 0 ? (
        <p className="py-4 text-xs text-[#181C3A]/55 text-center">
          No comments yet. Be the first to share a note on this paper.
        </p>
      ) : (
        <ul className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
          {comments.map((comment) => {
            const initial = getAvatarInitial(comment.authorName, '');
            return (
              <li
                key={comment.id}
                className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl bg-[#F7F4ED]/80 border border-[#181C3A]/8"
              >
                <span
                  aria-hidden="true"
                  className="w-7 h-7 rounded-full bg-[#181C3A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5"
                >
                  {initial}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#181C3A] truncate">
                      {comment.authorName}
                    </span>
                    <span className="text-[10px] font-mono text-[#181C3A]/50 whitespace-nowrap shrink-0">
                      {formatRelativeTime(comment.createdAtMs)}
                    </span>
                  </div>
                  <p className="text-xs text-[#181C3A]/85 leading-relaxed break-words">
                    {comment.text}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
