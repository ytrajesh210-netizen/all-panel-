import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree } from 'lucide-react';
import { auth } from '../firebase';
import { AndroidFileEntry } from '../types';

export const AndroidProjectExplorer: React.FC = () => {
  const [files, setFiles] = useState<AndroidFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('app/src/main/java/com/pocketdeck/app/MainActivity.kt');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) throw new Error('Owner sign-in required to view Android source.');
        const res = await fetch('/api/android-files', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error('Unable to load Android project files');
        const data = (await res.json()) as { files: AndroidFileEntry[] };
        if (cancelled) return;
        setFiles(data.files);
        if (data.files.length > 0 && !data.files.some((f) => f.path === selectedPath)) {
          setSelectedPath(data.files[0].path);
        }
        setLoading(false);
      } catch (err: unknown) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load files');
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDownloadZip = async () => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Owner sign-in required to export Android project.');
      const res = await fetch('/api/download-android-zip', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to download Android ZIP.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Mexi-Android.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  const activeFile = files.find((f) => f.path === selectedPath) || null;

  const handleCopy = () => {
    if (!activeFile?.content) return;
    void navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex flex-col h-full rounded-3xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold text-base">
            <FolderTree className="w-4 h-4 text-[#1A56DB] dark:text-[#93B4FF] shrink-0" />
            <span className="truncate">Native Android Source</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Kotlin · Jetpack Compose · Material 3 · Gradle 8.10.2 · {files.length} files
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleDownloadZip()}
          disabled={downloading}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1A56DB] hover:bg-[#1648B8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          {downloading ? 'Preparing...' : 'Download ZIP'}
        </button>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400">
          Loading Android project files...
        </div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center p-8 text-sm text-red-600 dark:text-red-400">
          {error}
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr]">
          <div className="border-b md:border-b-0 md:border-r border-slate-200/80 dark:border-slate-800 overflow-y-auto p-2 space-y-0.5 max-h-56 md:max-h-none bg-slate-50/70 dark:bg-[#0F141E]/50">
            {files.map((file) => {
              const isSelected = file.path === selectedPath;
              const shortPath = file.path.replace('app/src/main/java/com/pocketdeck/app/', 'src/.../');
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  title={file.path}
                  className={`w-full px-3 py-2 rounded-xl text-left text-xs font-mono flex items-center gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#DCE6FF] dark:bg-[#153E99] text-[#001947] dark:text-white font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{shortPath}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col min-h-0 bg-slate-950 text-slate-100">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900">
              <span className="text-xs font-mono text-slate-300 truncate">
                {activeFile?.path}
              </span>
              {activeFile && !activeFile.isBinary && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-auto p-4">
              {activeFile?.isBinary ? (
                <div className="text-xs font-mono text-slate-400">
                  Binary archive ({activeFile.size.toLocaleString()} bytes) — included automatically in Download ZIP.
                </div>
              ) : (
                <pre className="text-xs leading-relaxed font-mono text-slate-200 whitespace-pre">
                  {activeFile?.content}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
