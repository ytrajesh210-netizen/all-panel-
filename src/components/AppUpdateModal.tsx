import React, { useState } from 'react';
import { Check, Copy, Download, ShieldCheck, X } from 'lucide-react';
import { sanitizeApkDownloadUrl } from '../utils/storage';

interface AppUpdateModalProps {
  version: string;
  downloadUrl: string;
  notes?: string;
  onDismissLater: () => void;
  onMarkUpdated: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  version,
  downloadUrl,
  notes,
  onDismissLater,
  onMarkUpdated,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const safeUrl = sanitizeApkDownloadUrl(downloadUrl);

  if (!safeUrl) return null;

  const displayVersion = /^v/i.test(version.trim()) ? version.trim() : `v${version.trim()}`;

  const handleDownload = () => {
    setDownloadStarted(true);
    if (typeof window !== 'undefined' && typeof window.MexiNative?.openExternalUrl === 'function') {
      window.MexiNative.openExternalUrl(safeUrl);
      return;
    }
    const link = document.createElement('a');
    link.href = safeUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-violet-600/15 text-violet-500 dark:text-violet-400 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                  Update Available
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 text-[10.5px] font-bold">
                  {displayVersion}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                New Mexi APK is ready to install
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissLater}
            aria-label="Close update prompt"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E2534] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {notes && notes.trim().length > 0 && (
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#232A38] px-3.5 py-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
            {notes.trim()}
          </div>
        )}

        <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#232A38] p-3.5 space-y-2 text-[11.5px] text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-violet-600/20 text-violet-500 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span>Tap <strong className="text-slate-900 dark:text-white">Update App</strong> to download the new APK</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-violet-600/20 text-violet-500 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span>Open the downloaded APK and tap <strong className="text-slate-900 dark:text-white">Update</strong></span>
          </div>
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0 ml-0.5" />
            <span className="font-medium">No uninstall needed — your data stays safe</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownload}
          className="w-full min-h-[46px] rounded-2xl bg-violet-600 hover:bg-violet-500 active:scale-[0.99] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-violet-600/25"
        >
          <Download className="w-4 h-4" />
          {downloadStarted ? 'Download Again' : 'Update App'}
        </button>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className="min-h-[38px] px-2 rounded-xl bg-slate-100 dark:bg-[#1B2230] hover:bg-slate-200 dark:hover:bg-[#232C3E] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Link
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onMarkUpdated}
            className="min-h-[38px] px-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 cursor-pointer transition-colors"
          >
            I&apos;ve Updated
          </button>
          <button
            type="button"
            onClick={onDismissLater}
            className="min-h-[38px] px-2 rounded-xl bg-slate-100 dark:bg-[#1B2230] hover:bg-slate-200 dark:hover:bg-[#232C3E] text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer transition-colors"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
};
