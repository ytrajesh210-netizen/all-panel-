import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, ShieldCheck, X } from 'lucide-react';
import {
  compareVersionStrings,
  getInstalledNativeAppVersion,
  sanitizeApkDownloadUrl,
} from '../utils/storage';

interface AppUpdateModalProps {
  version: string;
  downloadUrl: string;
  notes?: string;
  onDismissLater: () => void;
}

type UpdateUiState =
  | 'idle'
  | 'starting'
  | 'downloading'
  | 'verifying'
  | 'permission_needed'
  | 'installing'
  | 'ready'
  | 'error';

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  version,
  downloadUrl,
  notes,
  onDismissLater,
}) => {
  const hasDirectUpdater =
    typeof window !== 'undefined' && typeof window.MexiNative?.startInAppApkUpdate === 'function';

  const [uiState, setUiState] = useState<UpdateUiState>('idle');
  const [progress, setProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [errorText, setErrorText] = useState('');
  const [fallbackStarted, setFallbackStarted] = useState(false);

  const safeUrl = sanitizeApkDownloadUrl(downloadUrl);

  useEffect(() => {
    if (!hasDirectUpdater) return;
    window.__mexiOnApkUpdateState = (payload) => {
      if (!payload || !payload.state) return;
      setUiState(payload.state);
      if (typeof payload.progress === 'number' && Number.isFinite(payload.progress)) {
        setProgress(Math.max(0, Math.min(100, Math.round(payload.progress))));
      }
      if (typeof payload.downloadedBytes === 'number' && Number.isFinite(payload.downloadedBytes)) {
        setDownloadedBytes(Math.max(0, payload.downloadedBytes));
      }
      if (typeof payload.totalBytes === 'number' && Number.isFinite(payload.totalBytes)) {
        setTotalBytes(Math.max(0, payload.totalBytes));
      }
      if (payload.state === 'error') {
        setErrorText((payload.message || '').trim() || 'Could not download update. Please try again.');
      } else if (payload.state === 'permission_needed') {
        setErrorText((payload.message || '').trim());
      } else {
        setErrorText('');
      }
    };
    return () => {
      delete window.__mexiOnApkUpdateState;
    };
  }, [hasDirectUpdater]);

  if (!safeUrl) return null;

  const formatVer = (v: string) => {
    const trimmed = v.trim();
    if (!trimmed) return '';
    return /^v/i.test(trimmed) || !/^\d/.test(trimmed) ? trimmed : `v${trimmed}`;
  };

  const installed = getInstalledNativeAppVersion();
  const installedVersionLabel = installed?.versionName ? formatVer(installed.versionName) : '';
  const displayVersion = formatVer(version);
  const isNumericTarget = /^v?\d+(?:\.\d+)*$/i.test(version.trim());
  const isAlreadyLatest = Boolean(
    installed?.versionName &&
      isNumericTarget &&
      compareVersionStrings(version, installed.versionName) <= 0
  );
  const isBusy = uiState === 'starting' || uiState === 'downloading' || uiState === 'verifying';
  const isReadyOrInstalling = uiState === 'installing' || uiState === 'ready';
  const showUpToDate = isAlreadyLatest && !isBusy && !isReadyOrInstalling && uiState === 'idle';

  const handlePrimaryAction = () => {
    if (hasDirectUpdater) {
      if (isReadyOrInstalling || uiState === 'permission_needed') {
        window.MexiNative?.installDownloadedApk?.();
        return;
      }
      setErrorText('');
      setProgress(0);
      setDownloadedBytes(0);
      setTotalBytes(0);
      setUiState('starting');
      window.MexiNative?.startInAppApkUpdate?.(safeUrl);
      return;
    }

    setFallbackStarted(true);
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

  const handleClose = () => {
    if (isBusy) {
      window.MexiNative?.cancelInAppApkUpdate?.();
    }
    onDismissLater();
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
              {isReadyOrInstalling || showUpToDate ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
              ) : (
                <Download className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                  {showUpToDate ? 'Up to Date' : 'Update Available'}
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 text-[10.5px] font-bold whitespace-nowrap">
                  {showUpToDate
                    ? installedVersionLabel
                    : installedVersionLabel && isNumericTarget
                      ? `${installedVersionLabel} → ${displayVersion}`
                      : displayVersion}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                {showUpToDate
                  ? `You're using the latest version (${installedVersionLabel})`
                  : isBusy
                    ? 'Downloading update inside Mexi...'
                    : isReadyOrInstalling
                      ? 'Update downloaded — ready to install'
                      : 'New Mexi APK is ready to install'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close update prompt"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E2534] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!showUpToDate && notes && notes.trim().length > 0 && (
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#232A38] px-3.5 py-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
            {notes.trim()}
          </div>
        )}

        {showUpToDate ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 flex items-center gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="font-medium">
              You're using the latest version of Mexi ({installedVersionLabel}).
            </span>
          </div>
        ) : hasDirectUpdater && isBusy ? (
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-violet-500/35 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-900 dark:text-white inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 text-violet-500 animate-spin" />
                {uiState === 'starting'
                  ? 'Connecting...'
                  : uiState === 'verifying'
                    ? 'Preparing installer...'
                    : 'Downloading update...'}
              </span>
              <span className="text-violet-600 dark:text-violet-300 tabular-nums">
                {uiState === 'verifying' ? '100%' : `${progress}%`}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-[#232A38] overflow-hidden">
              <div
                className="h-full rounded-full bg-violet-500 transition-all duration-150"
                style={{ width: `${uiState === 'verifying' ? 100 : Math.max(4, progress)}%` }}
              />
            </div>
            {downloadedBytes > 0 && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums text-right">
                {totalBytes > 0
                  ? `${formatMb(downloadedBytes)} / ${formatMb(totalBytes)}`
                  : formatMb(downloadedBytes)}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#232A38] p-3.5 space-y-2 text-[11.5px] text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-violet-600/20 text-violet-500 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <span>
                {hasDirectUpdater ? (
                  <>Tap <strong className="text-slate-900 dark:text-white">Update App</strong> to download inside Mexi</>
                ) : (
                  <>Tap <strong className="text-slate-900 dark:text-white">Update App</strong> to download the new APK</>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-violet-600/20 text-violet-500 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <span>
                {hasDirectUpdater ? (
                  <>Tap <strong className="text-slate-900 dark:text-white">Update</strong> when Android installer opens</>
                ) : (
                  <>Open the downloaded APK and tap <strong className="text-slate-900 dark:text-white">Update</strong></>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0 ml-0.5" />
              <span className="font-medium">No uninstall needed — your data stays safe</span>
            </div>
          </div>
        )}

        {uiState === 'permission_needed' && errorText && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-[11.5px] text-amber-700 dark:text-amber-300 leading-relaxed">
            {errorText}
          </div>
        )}

        {uiState === 'error' && errorText && (
          <div className="rounded-2xl bg-red-500/10 border border-red-500/35 px-3.5 py-2.5 text-[11.5px] text-red-600 dark:text-red-300 leading-relaxed">
            {errorText}
          </div>
        )}

        {showUpToDate ? (
          <button
            type="button"
            onClick={handleClose}
            className="w-full min-h-[46px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            Done
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={handlePrimaryAction}
            className="w-full min-h-[46px] rounded-2xl bg-violet-600 hover:bg-violet-500 disabled:opacity-75 active:scale-[0.99] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-violet-600/25"
          >
            {isBusy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {uiState === 'verifying' ? 'Opening Installer...' : `Downloading ${progress}%`}
              </>
            ) : isReadyOrInstalling || uiState === 'permission_needed' ? (
              <>
                <Download className="w-4 h-4" />
                Install Update
              </>
            ) : uiState === 'error' ? (
              <>
                <Download className="w-4 h-4" />
                Try Again
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                {!hasDirectUpdater && fallbackStarted ? 'Download Again' : 'Update App'}
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
