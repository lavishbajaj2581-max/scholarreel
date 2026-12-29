import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Download, Image as ImageIcon, Link2, Mail, MessageCircle, Share2, X } from 'lucide-react';
import { buildShareDestinationUrls, type SharePayload } from '../lib/share';

interface ShareReelModalProps {
  payload: SharePayload | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/data:([^;]+);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export const ShareReelModal: React.FC<ShareReelModalProps> = ({
  payload,
  onClose,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);

  useEffect(() => {
    setCopied(false);
    setCopiedImage(false);
  }, [payload?.url, payload?.imageDataUrl]);

  useEffect(() => {
    if (!payload) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [payload, onClose]);

  const handleCopyLink = async () => {
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload.url);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = payload.url;
        ta.setAttribute('readonly', 'true');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignore
      }
    }
    setCopied(true);
    onNotify?.(
      payload.kind === 'site'
        ? 'ScholarReel link copied!'
        : payload.kind === 'bite'
          ? 'Knowledge Bite link copied!'
          : 'Reel link copied!'
    );
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadPng = () => {
    if (!payload?.imageDataUrl) return;
    const link = document.createElement('a');
    link.href = payload.imageDataUrl;
    link.download = payload.downloadFilename || 'scholarreel-knowledge-bite.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
    onNotify?.('Saved Knowledge Bite PNG.');
  };

  const handleCopyImage = async () => {
    if (!payload?.imageDataUrl) return;
    try {
      const blob = dataUrlToBlob(payload.imageDataUrl);
      if (blob && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImage(true);
        onNotify?.('Image copied to clipboard!');
        window.setTimeout(() => setCopiedImage(false), 2000);
        return;
      }
      onNotify?.('Use Download PNG in this browser.');
    } catch {
      onNotify?.('Use Download PNG in this browser.');
    }
  };

  const urls = payload ? buildShareDestinationUrls(payload) : null;
  const hasImagePreview = Boolean(payload?.imageDataUrl);

  const shareTargets = urls
    ? [
        {
          id: 'whatsapp',
          label: 'WhatsApp',
          href: urls.whatsapp,
          bg: 'bg-[#ECFDF5] hover:bg-[#D1FAE5] border-[#10B981]/35 text-[#065F46]',
          badge: 'WA',
          badgeBg: 'bg-[#10B981] text-white',
        },
        {
          id: 'x',
          label: 'X (Twitter)',
          href: urls.x,
          bg: 'bg-[#F1F5F9] hover:bg-[#E2E8F0] border-[#181C3A]/20 text-[#181C3A]',
          badge: '𝕏',
          badgeBg: 'bg-[#181C3A] text-white',
        },
        {
          id: 'reddit',
          label: 'Reddit',
          href: urls.reddit,
          bg: 'bg-[#FFF7ED] hover:bg-[#FFEDD5] border-[#F97316]/35 text-[#9A3412]',
          badge: 'r/',
          badgeBg: 'bg-[#F97316] text-white',
        },
        {
          id: 'facebook',
          label: 'Facebook',
          href: urls.facebook,
          bg: 'bg-[#EFF6FF] hover:bg-[#DBEAFE] border-[#2563EB]/30 text-[#1E40AF]',
          badge: 'f',
          badgeBg: 'bg-[#2563EB] text-white',
        },
        {
          id: 'linkedin',
          label: 'LinkedIn',
          href: urls.linkedin,
          bg: 'bg-[#F0F9FF] hover:bg-[#E0F2FE] border-[#0284C7]/30 text-[#075985]',
          badge: 'in',
          badgeBg: 'bg-[#0284C7] text-white',
        },
        {
          id: 'email',
          label: 'Email',
          href: urls.email,
          bg: 'bg-[#FEF2F2] hover:bg-[#FEE2E2] border-[#DC2626]/30 text-[#991B1B]',
          badge: null,
          badgeBg: 'bg-[#DC2626] text-white',
        },
      ]
    : [];

  return (
    <AnimatePresence>
      {payload && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          data-testid="share-reel-modal"
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-modal-title"
            initial={{ y: 32, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-h-[90vh] flex flex-col overflow-y-auto bg-[#F7F4ED] text-[#181C3A] border border-[#181C3A]/15 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl gap-3.5 ${
              hasImagePreview ? 'sm:max-w-3xl' : 'sm:max-w-md'
            }`}
          >
            <div className="flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#4F46E5]/12 text-[#4F46E5] flex items-center justify-center shrink-0">
                  <Share2 className="w-4.5 h-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="share-modal-title" className="font-display text-lg font-bold text-[#181C3A]">
                    {payload.kind === 'site'
                      ? 'Share ScholarReel'
                      : payload.kind === 'bite'
                        ? 'Share Knowledge Bite'
                        : 'Share Research Reel'}
                  </h2>
                  <p className="text-xs text-[#181C3A]/70 line-clamp-1">{payload.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close share dialog"
                className="w-8 h-8 rounded-xl bg-white border border-[#181C3A]/15 flex items-center justify-center text-[#181C3A]/70 hover:text-[#181C3A] hover:border-[#4F46E5] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={
                hasImagePreview
                  ? 'flex flex-col md:flex-row md:items-center gap-4 shrink-0'
                  : 'flex flex-col gap-3.5 shrink-0'
              }
            >
              {hasImagePreview && (
                <div className="w-full md:w-auto md:shrink-0 rounded-2xl bg-[#0F132A] p-2.5 border border-[#181C3A]/15 flex items-center justify-center">
                  <img
                    src={payload.imageDataUrl}
                    alt={`Share card preview: ${payload.title}`}
                    data-testid="share-bite-preview-img"
                    className="max-h-[40vh] sm:max-h-[55vh] w-auto max-w-full object-contain mx-auto rounded-xl shadow-md"
                  />
                </div>
              )}

              <div className="flex-1 min-w-0 flex flex-col gap-3">
                {hasImagePreview && (
                  <div className="w-full grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="share-modal-download-png-btn"
                      onClick={handleDownloadPng}
                      className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-bold transition-colors shadow-xs"
                    >
                      <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Download PNG</span>
                    </button>
                    <button
                      type="button"
                      data-testid="share-modal-copy-image-btn"
                      onClick={() => void handleCopyImage()}
                      className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        copiedImage
                          ? 'bg-[#10B981] border-[#10B981] text-white'
                          : 'bg-white border-[#181C3A]/20 text-[#181C3A] hover:border-[#4F46E5]'
                      }`}
                    >
                      {copiedImage ? (
                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{copiedImage ? 'Image Copied!' : 'Copy Image'}</span>
                    </button>
                  </div>
                )}

                <div
                  className={`grid gap-2 ${
                    hasImagePreview ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
                  }`}
                >
                  {shareTargets.map((target) => {
                    const isEmail = target.id === 'email';
                    return (
                      <a
                        key={target.id}
                        href={target.href}
                        target={isEmail ? undefined : '_blank'}
                        rel={isEmail ? undefined : 'noopener noreferrer'}
                        onClick={() => onNotify?.(`Opening ${target.label}...`)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-2xl border text-xs font-semibold transition-colors ${target.bg}`}
                      >
                        <span
                          className={`w-6.5 h-6.5 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 ${target.badgeBg}`}
                          aria-hidden="true"
                        >
                          {target.id === 'whatsapp' ? (
                            <MessageCircle className="w-3.5 h-3.5" />
                          ) : target.badge ? (
                            target.badge
                          ) : (
                            <Mail className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <span className="truncate">{target.label}</span>
                      </a>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-[#181C3A]/10">
                  <div className="flex items-center gap-2 p-2 rounded-2xl bg-white border border-[#181C3A]/15">
                    <Link2 className="w-4 h-4 text-[#181C3A]/45 shrink-0 ml-1" aria-hidden="true" />
                    <input
                      type="text"
                      readOnly
                      value={payload.url}
                      aria-label="Direct share link"
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 min-w-0 bg-transparent text-xs font-mono text-[#181C3A]/85 outline-none truncate"
                    />
                    <button
                      type="button"
                      data-testid="share-modal-copy-btn"
                      onClick={() => void handleCopyLink()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors shrink-0 ${
                        copied
                          ? 'bg-[#10B981] text-white'
                          : 'bg-[#181C3A] text-white hover:bg-[#4F46E5]'
                      }`}
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Copied!' : 'Copy Link'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
