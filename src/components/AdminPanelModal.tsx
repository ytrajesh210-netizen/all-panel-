import React, { useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Lock, Pencil, ShieldCheck, Trash2, X } from 'lucide-react';
import { HubVisibilitySettings, SavedWebsite } from '../types';
import { deleteHubAppFromCloud } from '../services/hubAppsFirestore';
import {
  DEFAULT_PAID_PASSCODE,
  extractDomainLabel,
  hashPaidPasscode,
  loadOwnerPinHint,
  saveOwnerPinHint,
} from '../utils/storage';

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
  visibility: HubVisibilitySettings;
  onChangeVisibility: (next: HubVisibilitySettings) => Promise<void>;
  onEditApp: (app: SavedWebsite) => void;
  onClose: () => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  ownerEmail,
  cloudApps,
  visibility,
  onChangeVisibility,
  onEditApp,
  onClose,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [savingVisibilityKey, setSavingVisibilityKey] = useState<keyof HubVisibilitySettings | null>(
    null
  );
  const [savingPasscode, setSavingPasscode] = useState(false);
  const [newPasscode, setNewPasscode] = useState('');
  const [showNewPasscode, setShowNewPasscode] = useState(false);
  const [ownerPinHint, setOwnerPinHint] = useState(() => loadOwnerPinHint());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleToggleVisibility = async (
    key: 'hideFreeApps' | 'hidePaidApps',
    label: string
  ) => {
    const nextValue = !visibility[key];
    const nextSettings: HubVisibilitySettings = {
      ...visibility,
      hideAllApps: false,
      [key]: nextValue,
    };

    setSavingVisibilityKey(key);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      await onChangeVisibility(nextSettings);
      setStatusMessage(`${label}: ${nextValue ? 'Hidden' : 'Visible'} live for all users`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to update visibility right now. Check connection and try again.');
      }
    } finally {
      setSavingVisibilityKey(null);
    }
  };

  const handleDelete = async (app: SavedWebsite) => {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteHubAppFromCloud(app.id);
      setStatusMessage(`Removed "${app.name}" from Apps Hub`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked delete. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to delete app. Check Firestore rules and connection.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const hasCustomPasscode = Boolean(
    visibility.paidPasscodeHash && /^[0-9a-f]{64}$/i.test(visibility.paidPasscodeHash)
  );

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = newPasscode.trim();
    if (cleanPin.length < 4) {
      setErrorMessage('Passcode must be at least 4 characters or digits.');
      return;
    }

    setSavingPasscode(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const nextHash = hashPaidPasscode(cleanPin);
      await onChangeVisibility({
        ...visibility,
        paidPasscodeHash: nextHash,
      });
      saveOwnerPinHint(cleanPin);
      setOwnerPinHint(cleanPin);
      setNewPasscode('');
      setStatusMessage('Paid Apps Passcode updated live for all users');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to update passcode. Check connection and try again.');
      }
    } finally {
      setSavingPasscode(false);
    }
  };

  const handleResetDefaultPasscode = async () => {
    setSavingPasscode(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        paidPasscodeHash: '',
      });
      saveOwnerPinHint('');
      setOwnerPinHint('');
      setNewPasscode('');
      setStatusMessage(`Paid Apps Passcode reset to default (${DEFAULT_PAID_PASSCODE})`);
    } catch {
      setErrorMessage('Unable to reset passcode. Check connection and try again.');
    } finally {
      setSavingPasscode(false);
    }
  };

  const freeCount = cloudApps.filter((a) => a.tier === 'free').length;
  const paidCount = cloudApps.filter((a) => a.tier === 'paid').length;

  const visibilityControls: Array<{
    key: 'hideFreeApps' | 'hidePaidApps';
    title: string;
    subtitle: string;
    badge: string;
    badgeClass: string;
    active: boolean;
  }> = [
    {
      key: 'hideFreeApps',
      title: 'Hide Free Apps',
      subtitle: `Hide Free Apps (${freeCount} apps)`,
      badge: 'FREE',
      badgeClass: 'bg-emerald-600/20 text-emerald-400',
      active: visibility.hideFreeApps,
    },
    {
      key: 'hidePaidApps',
      title: 'Hide Paid Apps',
      subtitle: `Hide Paid Apps (${paidCount} apps)`,
      badge: 'PAID',
      badgeClass: 'bg-violet-600/20 text-violet-300',
      active: visibility.hidePaidApps,
    },
  ];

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

          {/* Hide Apps Section (All / Free / Paid) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                App Visibility Control
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                Live for all users
              </span>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] divide-y divide-slate-200 dark:divide-[#282E3D] overflow-hidden">
              {visibilityControls.map((item) => {
                const isSaving = savingVisibilityKey === item.key;
                const effectivelyHidden = item.active;
                return (
                  <div
                    key={item.key}
                    className="px-3.5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          effectivelyHidden
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {effectivelyHidden ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </span>
                          <span
                            className={`px-1.5 py-[1px] rounded text-[9px] font-bold ${item.badgeClass}`}
                          >
                            {item.badge}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.active}
                      aria-label={item.title}
                      disabled={isSaving}
                      onClick={() => handleToggleVisibility(item.key, item.title)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        item.active
                          ? 'bg-amber-500'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          item.active ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Paid Apps Passcode Control */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Paid Apps Passcode
              </span>
              <span className="text-[11px] font-medium text-violet-400">
                {hasCustomPasscode
                  ? ownerPinHint
                    ? `Current: ${ownerPinHint}`
                    : 'Custom PIN active'
                  : `Default: ${DEFAULT_PAID_PASSCODE}`}
              </span>
            </div>

            <form
              onSubmit={handleSavePasscode}
              className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-3.5 space-y-2.5"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-400 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Lock All Paid Apps
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Required before opening any current or future Paid app
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showNewPasscode ? 'text' : 'password'}
                    inputMode="numeric"
                    value={newPasscode}
                    onChange={(e) => setNewPasscode(e.target.value)}
                    placeholder="Enter new passcode (min 4)"
                    maxLength={20}
                    className="w-full min-h-[40px] pl-8 pr-9 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPasscode((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                    aria-label={showNewPasscode ? 'Hide passcode' : 'Show passcode'}
                  >
                    {showNewPasscode ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={savingPasscode || newPasscode.trim().length < 4}
                  className="min-h-[40px] px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {savingPasscode ? 'Saving...' : 'Save'}
                </button>
              </div>

              {hasCustomPasscode && (
                <button
                  type="button"
                  disabled={savingPasscode}
                  onClick={handleResetDefaultPasscode}
                  className="text-[11px] font-medium text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Reset to default ({DEFAULT_PAID_PASSCODE})
                </button>
              )}
            </form>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Live Cloud Websites ({cloudApps.length})
              </span>
            </div>

            {cloudApps.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                No websites published yet. Use the + button in Apps Hub to add websites for all users.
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
                        disabled={submitting}
                        onClick={() => onEditApp(app)}
                        className="p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                        aria-label={`Edit ${app.name}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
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
