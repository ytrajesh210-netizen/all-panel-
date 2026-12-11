import React, { useState } from 'react';
import { Check, Copy, Pencil, Plus, ShieldCheck, Trash2, UploadCloud, X } from 'lucide-react';
import { AppTier, SavedWebsite } from '../types';
import {
  createHubAppInCloud,
  deleteHubAppFromCloud,
  sanitizeHubAppId,
  seedStarterAppsToCloud,
  updateHubAppInCloud,
} from '../services/hubAppsFirestore';
import { extractDomainLabel, STARTER_WEBSITES, WEBSITE_ACCENT_PALETTE } from '../utils/storage';

const OWNER_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} { allow read, write: if false; }
    function isOwner() {
      return request.auth != null
        && request.auth.token.email == 'ytrajesh210@gmail.com'
        && request.auth.token.email_verified == true;
    }
    match /test/connection {
      allow get: if true;
      allow list, write: if false;
    }
    match /hub_apps/{appId} {
      allow get, list: if true;
      allow create, update, delete: if isOwner();
    }
  }
}`;

interface AdminPanelModalProps {
  ownerEmail: string;
  cloudApps: SavedWebsite[];
  onClose: () => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  ownerEmail,
  cloudApps,
  onClose,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [tier, setTier] = useState<AppTier>('free');
  const [accentColor, setAccentColor] = useState<string>(WEBSITE_ACCENT_PALETTE[1]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setUrl('');
    setTier('free');
    setAccentColor(WEBSITE_ACCENT_PALETTE[1]);
  };

  const startEdit = (app: SavedWebsite) => {
    setEditingId(app.id);
    setName(app.name);
    setUrl(app.url);
    setTier(app.tier);
    setAccentColor(app.accentColor || WEBSITE_ACCENT_PALETTE[1]);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    if (!cleanUrl || !cleanUrl.includes('.')) {
      setErrorMessage('Enter a valid website address (e.g. tradingview.com)');
      return;
    }

    const cleanName = name.trim() || extractDomainLabel(cleanUrl);
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (editingId) {
        const existing = cloudApps.find((a) => a.id === editingId);
        await updateHubAppInCloud(editingId, {
          name: cleanName,
          url: cleanUrl,
          accentColor,
          tier,
          isStarter: existing?.isStarter ?? false,
        });
        setStatusMessage(`Updated "${cleanName}" for all users`);
      } else {
        await createHubAppInCloud({
          name: cleanName,
          url: cleanUrl,
          accentColor,
          tier,
          isStarter: false,
        });
        setStatusMessage(`Published "${cleanName}" to all users`);
      }
      resetForm();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked write. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Failed to save app to cloud. Check connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (app: SavedWebsite) => {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteHubAppFromCloud(app.id);
      if (editingId === app.id) resetForm();
      setStatusMessage(`Removed "${app.name}" from App Hub`);
    } catch {
      setErrorMessage('Unable to delete app. Check Firestore rules and connection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSeedStarters = async () => {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const existingIds = new Set(cloudApps.map((a) => sanitizeHubAppId(a.id)));
      const added = await seedStarterAppsToCloud(STARTER_WEBSITES, existingIds);
      setStatusMessage(
        added > 0
          ? `Synced ${added} starter apps to cloud`
          : 'All starter apps are already in cloud'
      );
    } catch {
      setErrorMessage(
        'Could not sync starter apps. Make sure Firestore Rules allow owner writes.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="w-full max-w-md max-h-[90%] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#282E3D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Admin Panel
              </h3>
              <p className="text-[11px] text-emerald-500 font-medium truncate">
                Owner: {ownerEmail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close Admin Panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {editingId ? 'Edit Published Website' : 'Add Website for All Users'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Website Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. TradingView"
                maxLength={80}
                className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Website URL
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setErrorMessage(null);
                }}
                placeholder="tradingview.com"
                maxLength={500}
                className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#14171F]">
              {(['free', 'paid'] as AppTier[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setTier(item)}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    tier === item
                      ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item === 'free' ? 'Free App' : 'Paid App'}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Badge Color
              </span>
              <div className="flex items-center gap-1.5">
                {WEBSITE_ACCENT_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAccentColor(hex)}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                      accentColor.toUpperCase() === hex.toUpperCase()
                        ? 'scale-110 ring-2 ring-white'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Select color ${hex}`}
                  >
                    {accentColor.toUpperCase() === hex.toUpperCase() && (
                      <Check className="w-3.5 h-3.5 text-white" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {errorMessage && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 space-y-2 text-xs text-red-400">
                <div>{errorMessage}</div>
                {errorMessage.toLowerCase().includes('firestore') && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(OWNER_FIRESTORE_RULES);
                      setStatusMessage('Copied Firestore Rules! Paste & Publish in Firebase Console.');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-[11px] font-semibold text-red-200 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    Copy Firestore Rules
                  </button>
                )}
              </div>
            )}

            {statusMessage && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-400">
                {statusMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {submitting
                ? 'Publishing...'
                : editingId
                  ? 'Save Changes Live'
                  : 'Publish Website to App Hub'}
            </button>
          </form>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Live Cloud Websites ({cloudApps.length})
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSeedStarters}
                className="text-[11px] font-semibold text-violet-400 hover:text-violet-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                Sync Starters
              </button>
            </div>

            {cloudApps.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                No websites published to Firestore yet. Add a website above or tap Sync Starters.
              </div>
            ) : (
              <div className="space-y-2">
                {cloudApps.map((app) => (
                  <div
                    key={app.id}
                    className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold shrink-0"
                        style={{
                          backgroundColor: `${app.accentColor}22`,
                          color: app.accentColor,
                        }}
                      >
                        {app.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {app.name}
                          </span>
                          <span
                            className={`px-1.5 py-[1px] rounded text-[9px] font-bold text-white ${
                              app.tier === 'free' ? 'bg-emerald-600' : 'bg-violet-600'
                            }`}
                          >
                            {app.tier.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {extractDomainLabel(app.url)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(app)}
                        className="p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                        aria-label={`Edit ${app.name}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(app)}
                        className="p-2 rounded-lg text-red-400 hover:text-red-300 hover:bg-red-950/40 cursor-pointer"
                        aria-label={`Delete ${app.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
