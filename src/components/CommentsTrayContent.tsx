import React, { useEffect, useRef, useState } from 'react';
import { Loader2, LogIn, MessageCircle, Send, Trash2 } from 'lucide-react';
import type { ReelComment } from '../types/scholar';
import { useAuth, type SignInReason } from '../contexts/AuthContext';
import { addReelComment, deleteReelComment, fetchReelComments } from '../lib/firebase';
import {
  COMMENT_MAX_LENGTH,
  extractFirebaseErrorInfo,
  reconcileFetchedCommentCount,
  resolveCommentAuthorName,
  resolveReelDocId,
  validateCommentText,
} from '../lib/engagement';
import { formatRelativeTime, getAvatarInitial } from '../lib/reelLogic';
import { useReelPlayer } from './ReelPlayerContext';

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
  const { adjustEngagementCount, setEngagementCount } = useReelPlayer();
  const [comments, setComments] = useState<ReelComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const canonicalReelId = resolveReelDocId({ id: reelId });

  // Keep callbacks & initialCount in refs so count updates / playback ticks never re-trigger Firestore reads
  const onCountChangeRef = useRef(onCountChange);
  onCountChangeRef.current = onCountChange;
  const setEngagementCountRef = useRef(setEngagementCount);
  setEngagementCountRef.current = setEngagementCount;
  const initialCountRef = useRef(initialCount);
  initialCountRef.current = initialCount;

  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);

  useEffect(() => {
    if (!canonicalReelId) {
      setComments([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setSubmitError(null);
    void fetchReelComments(canonicalReelId, 50, true)
      .then((next) => {
        if (cancelled) return;
        setComments(next);
        setLoading(false);
        const reconciled = reconcileFetchedCommentCount(next.length, initialCountRef.current);
        if (reconciled > initialCountRef.current) {
          setEngagementCountRef.current(canonicalReelId, 'commentCount', reconciled);
          onCountChangeRef.current?.(reconciled);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const info = extractFirebaseErrorInfo(err);
        console.error('Comment read failed:', info.code, info.message);
        setLoading(false);
        setLoadError('Unable to load comments right now.');
      });
    return () => {
      cancelled = true;
    };
  }, [canonicalReelId]);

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
    if (submitting || !canonicalReelId) return;

    const validation = validateCommentText(draft);
    if (!validation.valid) {
      setSubmitError(validation.error || 'Please write a comment before posting.');
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const authorName = resolveCommentAuthorName(currentUser, userProfile);
      const authorPhotoURL = currentUser.photoURL || '';
      const created = await addReelComment({
        reelId: canonicalReelId,
        uid: currentUser.uid,
        authorName,
        authorPhotoURL,
        text: validation.text,
      });
      setComments((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      const nextInitial = Math.max(initialCountRef.current + 1, comments.length + 1);
      initialCountRef.current = nextInitial;
      adjustEngagementCount(canonicalReelId, 'commentCount', 1);
      setDraft('');
      setSubmitError(null);
      onNotify?.('Comment posted!');
    } catch (err) {
      const info = extractFirebaseErrorInfo(err);
      console.error('Comment submit failed:', info.code, info.message);
      setSubmitError('Could not post comment. Please try again.');
      onNotify?.('Could not post comment. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (comment: ReelComment) => {
    if (!isSignedIn || !currentUser || !canonicalReelId || deletingId) return;
    setDeletingId(comment.id);
    setSubmitError(null);
    try {
      await deleteReelComment(canonicalReelId, comment.id);
      setComments((prev) => prev.filter((c) => c.id !== comment.id));
      initialCountRef.current = Math.max(0, initialCountRef.current - 1);
      adjustEngagementCount(canonicalReelId, 'commentCount', -1);
      onNotify?.('Comment removed.');
    } catch (err) {
      const info = extractFirebaseErrorInfo(err);
      console.error('Comment delete failed:', info.code, info.message);
      setSubmitError('Could not delete comment. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const displayCount = Math.max(comments.length, initialCount);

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
        <label htmlFor={`comment-input-${canonicalReelId}`} className="sr-only">
          Write a comment on this research reel
        </label>
        <input
          id={`comment-input-${canonicalReelId}`}
          type="text"
          value={isSignedIn ? draft : ''}
          readOnly={!isSignedIn}
          onChange={(e) => {
            if (!isSignedIn) {
              handlePromptSignIn();
              return;
            }
            if (submitError) setSubmitError(null);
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
          maxLength={COMMENT_MAX_LENGTH}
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

      {submitError && (
        <p role="alert" className="text-[11px] font-medium text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-2.5 py-1.5">
          {submitError}
        </p>
      )}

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
            const canDelete =
              isSignedIn &&
              currentUser &&
              (comment.uid === currentUser.uid || Boolean(userProfile?.isAdmin));
            return (
              <li
                key={comment.id}
                className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl bg-[#F7F4ED]/80 border border-[#181C3A]/8"
              >
                {comment.authorPhotoURL ? (
                  <img
                    src={comment.authorPhotoURL}
                    alt=""
                    className="w-7 h-7 rounded-full object-cover shrink-0 mt-0.5 border border-[#181C3A]/10"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-7 h-7 rounded-full bg-[#181C3A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5"
                  >
                    {initial}
                  </span>
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#181C3A] truncate">
                      {comment.authorName}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono text-[#181C3A]/50 whitespace-nowrap">
                        {formatRelativeTime(comment.createdAtMs)}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(comment)}
                          disabled={deletingId === comment.id}
                          aria-label="Delete comment"
                          className="p-0.5 rounded text-[#181C3A]/40 hover:text-[#BE123C] disabled:opacity-40 transition-colors"
                        >
                          {deletingId === comment.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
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
