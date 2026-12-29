import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Heart, MessageSquareText, Send } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { FeedbackCategory } from '../types/scholar';
import { submitUserFeedback } from '../lib/firebase';

const CATEGORIES: readonly FeedbackCategory[] = [
  'Feature / Update Idea',
  'General Suggestion',
  'Bug Report',
  'Message for the Owner',
];

const MIN_MESSAGE_LEN = 5;
const MAX_MESSAGE_LEN = 2500;
const SUBMIT_COOLDOWN_MS = 4000;

export const HomeFeedbackSection: React.FC<{ onNotify?: (msg: string) => void }> = ({
  onNotify,
}) => {
  const { currentUser } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);

  const [category, setCategory] = useState<FeedbackCategory>('Feature / Update Idea');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cooldownActive, setCooldownActive] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prefilledUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isSignedIn || !currentUser) return;
    if (prefilledUidRef.current === currentUser.uid) return;
    prefilledUidRef.current = currentUser.uid;
    if (currentUser.email) {
      setEmail((prev) => prev || currentUser.email || '');
    }
    if (currentUser.displayName) {
      setName((prev) => prev || currentUser.displayName || '');
    }
  }, [isSignedIn, currentUser]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Anti-spam honeypot: silently pretend success without writing to Firestore
    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      setMessage('');
      return;
    }

    const trimmedMsg = message.trim();
    if (trimmedMsg.length < MIN_MESSAGE_LEN) {
      setError(`Please write at least ${MIN_MESSAGE_LEN} characters so we understand your feedback.`);
      return;
    }
    if (trimmedMsg.length > MAX_MESSAGE_LEN) {
      setError(`Please keep your message under ${MAX_MESSAGE_LEN.toLocaleString()} characters.`);
      return;
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address or leave the email field blank.');
      return;
    }

    setSubmitting(true);
    try {
      await submitUserFeedback({
        category,
        message: trimmedMsg,
        email: trimmedEmail,
        name: name.trim(),
      });
      setSubmitted(true);
      setMessage('');
      setCooldownActive(true);
      window.setTimeout(() => setCooldownActive(false), SUBMIT_COOLDOWN_MS);
      onNotify?.('Feedback sent privately to the ScholarReel creator.');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not send feedback right now. Please try again in a moment.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="feedback"
      aria-labelledby="feedback-heading"
      className="px-4 sm:px-6 py-16 sm:py-20 bg-[#F7F4ED] border-t border-[#181C3A]/10 scroll-mt-16"
    >
      <div className="max-w-3xl mx-auto">
        <div className="text-center mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#4F46E5] shadow-2xs">
            <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Private Creator Inbox</span>
          </div>
          <h2
            id="feedback-heading"
            className="mt-3 font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#181C3A]"
          >
            Help shape what we build next
          </h2>
          <p className="mt-2.5 text-sm sm:text-base text-[#181C3A]/72 max-w-xl mx-auto leading-relaxed">
            Have an idea for a new feature, a research field we should add, a bug to report, or a personal note for the creator? Send it privately—no login required.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white border border-[#181C3A]/15 rounded-3xl p-5 sm:p-8 shadow-sm space-y-5"
          noValidate
        >
          {/* Hidden anti-spam honeypot */}
          <div aria-hidden="true" className="absolute -left-[9999px] top-auto w-px h-px overflow-hidden">
            <label htmlFor="feedback-website">Leave this field empty</label>
            <input
              id="feedback-website"
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          {submitted && (
            <div
              role="status"
              data-testid="feedback-success-banner"
              className="flex items-start gap-3 p-4 rounded-2xl bg-[#ECFDF5] border border-[#10B981]/35 text-[#065F46] text-sm"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#059669]" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Thank you! Your message has been sent privately to the ScholarReel creator.
                </p>
                <p className="text-xs text-[#065F46]/80">
                  We read every note to prioritize updates, new fields, and bug fixes.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/30 text-[#991B1B] text-xs font-medium"
            >
              {error}
            </div>
          )}

          {/* Category pills */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[#181C3A]">
              Topic / Category
            </legend>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((item) => {
                const active = category === item;
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCategory(item);
                      if (submitted) setSubmitted(false);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#181C3A] text-white border-[#181C3A] shadow-xs'
                        : 'bg-[#F7F4ED] text-[#181C3A]/80 border-[#181C3A]/15 hover:border-[#4F46E5] hover:text-[#181C3A]'
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Message textarea */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="feedback-message" className="text-xs font-semibold text-[#181C3A]">
                Your Message / Suggestion <span className="text-[#DC2626]">*</span>
              </label>
              <span className="text-[11px] font-mono text-[#181C3A]/50 tabular-nums">
                {message.length}/{MAX_MESSAGE_LEN}
              </span>
            </div>
            <textarea
              id="feedback-message"
              required
              minLength={MIN_MESSAGE_LEN}
              maxLength={MAX_MESSAGE_LEN}
              rows={4}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                if (error) setError(null);
                if (submitted) setSubmitted(false);
              }}
              placeholder="Tell us what updates you'd like to see, topics we should add, or leave a note for the creator..."
              className="w-full px-4 py-3 rounded-2xl bg-[#F7F4ED]/65 border border-[#181C3A]/15 text-sm text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-colors resize-y min-h-[116px]"
            />
          </div>

          {/* Optional Email & Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="feedback-email" className="text-xs font-semibold text-[#181C3A] block">
                Email address (optional — share if you&apos;d like us to reach out to you in the future)
              </label>
              <input
                id="feedback-email"
                type="email"
                maxLength={160}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F4ED]/65 border border-[#181C3A]/15 text-sm text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="feedback-name" className="text-xs font-semibold text-[#181C3A] block sm:pb-[16px]">
                Your name (optional)
              </label>
              <input
                id="feedback-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="How should we address you?"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F4ED]/65 border border-[#181C3A]/15 text-sm text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5] focus:bg-white transition-colors"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[#181C3A]/55 flex items-center gap-1.5">
              <Heart className="w-3.5 h-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
              <span>Messages go directly to the ScholarReel creator and are never displayed publicly.</span>
            </p>
            <button
              type="submit"
              data-testid="feedback-submit-btn"
              disabled={submitting || cooldownActive}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-bold shadow-md shadow-[#4F46E5]/20 transition-all disabled:opacity-55 disabled:cursor-not-allowed shrink-0"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? 'Sending...' : cooldownActive ? 'Sent!' : 'Send Privately'}</span>
            </button>
          </div>
        </form>
      </div>
    </section>
  );
};
