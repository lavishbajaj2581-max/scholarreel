import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, LogIn, Mail, Sparkles, X } from 'lucide-react';
import type { SignInReason } from '../contexts/AuthContext';

interface SignInRequiredModalProps {
  open: boolean;
  onClose: () => void;
  onSignInWithGoogle: () => Promise<void>;
  onSignInWithEmail: (email: string, password: string) => Promise<void>;
  onSignUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  authLoading: boolean;
  reason?: SignInReason;
  pendingTopic?: string | null;
}

const REASON_COPY: Record<SignInReason, { title: string; message: string }> = {
  like: {
    title: 'Sign In to Like Reels',
    message: 'Create a free account or sign in to like reels.',
  },
  comment: {
    title: 'Sign In to Comment',
    message: 'Create a free account or sign in to add a comment and join the discussion.',
  },
  save: {
    title: 'Sign In to Save Reels',
    message: 'Create a free account or sign in to save reels to your library.',
  },
  interests: {
    title: 'Sign In to Filter by Interests',
    message: 'Create a free account or sign in to select and filter reels by your research interests.',
  },
  generate: {
    title: 'Sign In to Generate Reels',
    message:
      'Create an account or sign in to generate new research reels. Reels you generate are saved and shared with everyone on ScholarReel.',
  },
  default: {
    title: 'Sign In to ScholarReel',
    message:
      'Create a free account or sign in to like reels, add comments, save to your library, and generate new research reels.',
  },
};

type ModalMode = 'options' | 'email_signin' | 'email_signup';

export const SignInRequiredModal: React.FC<SignInRequiredModalProps> = ({
  open,
  onClose,
  onSignInWithGoogle,
  onSignInWithEmail,
  onSignUpWithEmail,
  authLoading,
  reason = 'default',
  pendingTopic = null,
}) => {
  const copy = REASON_COPY[reason] ?? REASON_COPY.default;
  const [mode, setMode] = useState<ModalMode>('options');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode('options');
    setError(null);
    setPassword('');
    setShowPassword(false);
    setSubmitting(false);
  }, [open]);

  if (!open) return null;

  const busy = authLoading || submitting;

  const handleGoogleClick = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await onSignInWithGoogle();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (mode === 'email_signup' && !displayName.trim()) {
      setError('Please enter your name so your created reels credit you.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'email_signup') {
        await onSignUpWithEmail(displayName.trim(), trimmedEmail, password);
      } else {
        await onSignInWithEmail(trimmedEmail, password);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-required-title"
      className="fixed inset-0 z-[70] bg-[#181C3A]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="bg-[#F7F4ED] border border-[#181C3A]/20 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl relative space-y-5 max-h-[92dvh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close sign-in modal"
          className="absolute top-4 right-4 p-2 rounded-xl text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-white transition-colors disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center space-y-3 pt-1">
          <div className="w-12 h-12 rounded-2xl bg-[#4F46E5] text-white flex items-center justify-center shadow-lg shadow-[#4F46E5]/25">
            <Sparkles className="w-6 h-6" />
          </div>

          <h2 id="signin-required-title" className="font-display text-xl sm:text-2xl font-bold text-[#181C3A]">
            {mode === 'email_signup'
              ? 'Create ScholarReel Account'
              : mode === 'email_signin'
                ? 'Sign In with Email'
                : copy.title}
          </h2>

          <p className="text-xs sm:text-sm text-[#181C3A]/75 leading-relaxed">
            {copy.message}
          </p>

          {pendingTopic && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF2FF] border border-[#4F46E5]/25 text-xs font-semibold text-[#3730A3] max-w-full">
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#4F46E5]" aria-hidden="true" />
              <span className="truncate">Saved query: &ldquo;{pendingTopic}&rdquo;</span>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-[#FFF1F2] border border-[#F43F5E]/35 px-3.5 py-2.5 text-xs font-medium text-[#BE123C]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'options' ? (
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() => void handleGoogleClick()}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-2xl bg-[#181C3A] text-white hover:bg-[#2A305E] disabled:opacity-60 text-sm font-bold shadow-md transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>{busy ? 'Signing in...' : 'Continue with Google'}</span>
            </button>

            <div className="flex items-center gap-3 py-0.5">
              <div className="h-px flex-1 bg-[#181C3A]/12" />
              <span className="text-[11px] font-mono text-[#181C3A]/50">or</span>
              <div className="h-px flex-1 bg-[#181C3A]/12" />
            </div>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('email_signup');
              }}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-white border border-[#181C3A]/20 hover:border-[#4F46E5] text-[#181C3A] text-sm font-semibold transition-all disabled:opacity-60"
            >
              <Mail className="w-4 h-4 text-[#4F46E5]" />
              <span>Create Account with Email</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('email_signin');
              }}
              disabled={busy}
              className="w-full py-2.5 rounded-2xl text-xs font-semibold text-[#4F46E5] hover:bg-[#4F46E5]/8 transition-colors disabled:opacity-60"
            >
              Already have an account? Sign In with Email
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3.5 pt-1">
            {mode === 'email_signup' && (
              <div>
                <label
                  htmlFor="auth-modal-name"
                  className="block text-xs font-semibold text-[#181C3A]/80 mb-1"
                >
                  Full Name
                </label>
                <input
                  id="auth-modal-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Dr. Maya Patel"
                  disabled={busy}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#181C3A]/20 focus:border-[#4F46E5] focus:outline-none text-sm text-[#181C3A]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-modal-email"
                className="block text-xs font-semibold text-[#181C3A]/80 mb-1"
              >
                Email Address
              </label>
              <input
                id="auth-modal-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@university.edu"
                disabled={busy}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#181C3A]/20 focus:border-[#4F46E5] focus:outline-none text-sm text-[#181C3A]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-modal-password"
                className="block text-xs font-semibold text-[#181C3A]/80 mb-1"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-modal-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'email_signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  disabled={busy}
                  required
                  minLength={6}
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white border border-[#181C3A]/20 focus:border-[#4F46E5] focus:outline-none text-sm text-[#181C3A]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#181C3A]/55 hover:text-[#181C3A]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-60 text-sm font-bold shadow-md transition-all"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {busy
                  ? mode === 'email_signup'
                    ? 'Creating account...'
                    : 'Signing in...'
                  : mode === 'email_signup'
                    ? 'Create Account'
                    : 'Sign In'}
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('options');
                }}
                disabled={busy}
                className="inline-flex items-center gap-1 font-semibold text-[#181C3A]/65 hover:text-[#181C3A]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode(mode === 'email_signup' ? 'email_signin' : 'email_signup');
                }}
                disabled={busy}
                className="font-semibold text-[#4F46E5] hover:underline"
              >
                {mode === 'email_signup' ? 'Sign in instead' : 'Need an account?'}
              </button>
            </div>
          </form>
        )}

        <p className="text-[11px] text-center text-[#181C3A]/50">
          Your account keeps your saved library and credits community reels you generate.
        </p>
      </div>
    </div>
  );
};
