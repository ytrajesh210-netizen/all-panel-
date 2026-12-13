import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Lock,
  LockOpen,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AccessDurationUnit,
  DeviceLockClaim,
  HubVisibilitySettings,
  SavedWebsite,
  UserAccessGrant,
  UserAppAccessEntry,
} from '../types';
import {
  deleteHubAppFromCloud,
  getDeviceLockDocId,
  grantUserAccessInCloud,
  resetUserDeviceLockInCloud,
  revokeUserAccessFromCloud,
  updateUserAccessPinInCloud,
} from '../services/hubAppsFirestore';
import {
  extractDomainLabel,
  formatRemainingAccessLabel,
  generateRandomSixDigitPin,
  getOwnerUserPinHintKey,
  hashPaidPasscode,
  isAppPinRevoked,
  isLifetimeGrant,
  loadOwnerUserPins,
  normalizeAccessUsername,
  saveOwnerUserPinHint,
} from '../utils/storage';

const OWNER_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} { allow read, write: if false; }
    function isSignedIn() { return request.auth != null; }
    function isOwner() {
      return isSignedIn()
        && request.auth.token.email == 'ytrajesh210@gmail.com'
        && request.auth.token.email_verified == true;
    }
    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_-]+$');
    }
    function isValidHubApp(data) {
      return data.keys().hasAll(['id', 'name', 'url', 'accentColor', 'tier', 'isStarter', 'updatedAt'])
        && data.keys().hasOnly(['id', 'name', 'url', 'accentColor', 'tier', 'isStarter', 'createdAt', 'updatedAt'])
        && isValidId(data.id)
        && data.name is string && data.name.size() >= 1 && data.name.size() <= 80
        && data.url is string && data.url.size() >= 4 && data.url.size() <= 500 && data.url.matches('^https?://.+')
        && data.accentColor is string && data.accentColor.size() == 7 && data.accentColor.matches('^#[0-9a-fA-F]{6}$')
        && data.tier in ['free', 'paid']
        && data.isStarter is bool;
    }
    function isDeviceLockDocId(id) {
      return id is string && id.matches('^hub_lock_[a-zA-Z0-9_-]+$');
    }
    match /test/connection {
      allow get: if true;
      allow list, write: if false;
    }
    match /hub_apps/{appId} {
      allow get: if isValidId(appId);
      allow list: if true;
      allow create: if isValidId(appId)
        && isValidHubApp(request.resource.data)
        && request.resource.data.id == appId
        && request.resource.data.createdAt == request.time
        && request.resource.data.updatedAt == request.time
        && (isOwner() || (isSignedIn() && isDeviceLockDocId(appId) && request.resource.data.name == 'SYS_DEVICE_LOCK'));
      allow update: if isOwner()
        && isValidId(appId)
        && isValidHubApp(request.resource.data)
        && request.resource.data.id == appId
        && request.resource.data.createdAt == resource.data.createdAt
        && request.resource.data.updatedAt == request.time
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['name', 'url', 'accentColor', 'tier', 'isStarter', 'updatedAt']);
      allow delete: if isOwner() && isValidId(appId);
    }
  }
}`;

type AdminTab = 'users' | 'apps' | 'visibility';

interface AdminPanelModalProps {
  ownerEmail: string;
  cloudApps: SavedWebsite[];
  allWebsites?: SavedWebsite[];
  userAccessGrants: Record<string, UserAccessGrant>;
  deviceLocks: Record<string, DeviceLockClaim>;
  visibility: HubVisibilitySettings;
  onChangeVisibility: (next: HubVisibilitySettings) => Promise<void>;
  onEditApp: (app: SavedWebsite) => void;
  onClose: () => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  ownerEmail,
  cloudApps,
  allWebsites = [],
  userAccessGrants,
  deviceLocks,
  visibility,
  onChangeVisibility,
  onEditApp,
  onClose,
}) => {
  const [adminTab, setAdminTab] = useState<AdminTab>('users');
  const [submitting, setSubmitting] = useState(false);
  const [savingVisibilityKey, setSavingVisibilityKey] = useState<keyof HubVisibilitySettings | null>(
    null
  );
  const [ownerUserPins, setOwnerUserPins] = useState<Record<string, string>>(() =>
    loadOwnerUserPins()
  );
  const [copiedUserPin, setCopiedUserPin] = useState<string | null>(null);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [grantUsernameInput, setGrantUsernameInput] = useState('');
  const [grantDurationUnit, setGrantDurationUnit] = useState<AccessDurationUnit>('days');
  const [grantDurationValue, setGrantDurationValue] = useState('7');
  const [grantPinInput, setGrantPinInput] = useState(() => generateRandomSixDigitPin());
  const [grantAppPins, setGrantAppPins] = useState<Record<string, string>>({});
  const [grantAllPaid, setGrantAllPaid] = useState(false);
  const [grantAppIds, setGrantAppIds] = useState<string[]>([]);
  const [editingGrantUsername, setEditingGrantUsername] = useState<string | null>(null);
  const [editingGrantAppId, setEditingGrantAppId] = useState<string | null>(null);
  const [expandedUsername, setExpandedUsername] = useState<string | null>(null);
  const [inlineUnlockKey, setInlineUnlockKey] = useState<string | null>(null);
  const [inlineUnit, setInlineUnit] = useState<AccessDurationUnit>('days');
  const [inlineValue, setInlineValue] = useState('7');
  const [inlinePinInput, setInlinePinInput] = useState('');
  const [recentlyUnlockedKeys, setRecentlyUnlockedKeys] = useState<Record<string, boolean>>({});
  const [recentlyLockedKeys, setRecentlyLockedKeys] = useState<Record<string, boolean>>({});
  const [appsDropdownOpen, setAppsDropdownOpen] = useState(false);
  const [savingAccessUser, setSavingAccessUser] = useState<string | null>(null);
  const [togglingPinId, setTogglingPinId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const triggerRowFlash = (keys: string[], mode: 'unlock' | 'lock') => {
    const setter = mode === 'unlock' ? setRecentlyUnlockedKeys : setRecentlyLockedKeys;
    setter((prev) => {
      const next = { ...prev };
      for (const k of keys) next[k] = true;
      return next;
    });
    window.setTimeout(() => {
      setter((prev) => {
        const next = { ...prev };
        for (const k of keys) delete next[k];
        return next;
      });
    }, 1_400);
  };

  useEffect(() => {
    setOwnerUserPins(loadOwnerUserPins());
  }, [userAccessGrants]);

  useEffect(() => {
    const now = Date.now();
    const hasShortActiveGrant = Object.values(userAccessGrants).some((g) => {
      const entries = g.appGrants ? Object.values(g.appGrants) : [g];
      return entries.some(
        (entry) => !isLifetimeGrant(entry) && entry.expiresAt > now && entry.expiresAt - now <= 86_400_000
      );
    });
    if (!hasShortActiveGrant) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [userAccessGrants]);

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

  const cloudPinnedIds = visibility.pinnedAppIds || [];

  const handleToggleCloudPin = async (app: SavedWebsite) => {
    const currentlyPinned = cloudPinnedIds.includes(app.id);
    const nextPinned = currentlyPinned
      ? cloudPinnedIds.filter((id) => id !== app.id)
      : [...cloudPinnedIds, app.id];

    setTogglingPinId(app.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        pinnedAppIds: nextPinned,
      });
      setStatusMessage(
        currentlyPinned
          ? `Unpinned "${app.name}" for all users`
          : `Pinned "${app.name}" to top of Apps Hub`
      );
    } catch {
      setErrorMessage(`Unable to update pin status for "${app.name}".`);
    } finally {
      setTogglingPinId(null);
    }
  };

  const mergedApps = React.useMemo(() => {
    const byId = new Map<string, SavedWebsite>();
    for (const app of cloudApps) {
      byId.set(app.id, app);
    }
    for (const app of allWebsites) {
      if (!byId.has(app.id)) {
        byId.set(app.id, app);
      }
    }
    return Array.from(byId.values());
  }, [allWebsites, cloudApps]);

  const paidAppsList = mergedApps.filter((a) => a.tier === 'paid');
  const accessGrantsList = Object.values(userAccessGrants).sort((a, b) => b.expiresAt - a.expiresAt);
  const normalizedUserSearch = userSearchQuery.trim().toLowerCase().replace(/^@+/, '');
  const filteredGrants = normalizedUserSearch
    ? accessGrantsList.filter((g) => g.username.includes(normalizedUserSearch))
    : accessGrantsList;

  const generateUniqueSixDigitPin = (excludePins: Set<string>) => {
    for (let i = 0; i < 30; i += 1) {
      const candidate = generateRandomSixDigitPin();
      if (!excludePins.has(candidate)) {
        return candidate;
      }
    }
    return generateRandomSixDigitPin();
  };

  const handleToggleSelectPaidApp = (appId: string) => {
    if (grantAllPaid) {
      setGrantAllPaid(false);
      setGrantAppIds([appId]);
      setGrantAppPins((prev) => ({
        ...prev,
        [appId]: /^\d{6}$/.test(grantPinInput) ? grantPinInput : prev[appId] || generateRandomSixDigitPin(),
      }));
      return;
    }

    const exists = grantAppIds.includes(appId);
    if (exists) {
      const nextIds = grantAppIds.filter((id) => id !== appId);
      setGrantAppIds(nextIds);
      if (nextIds.length === 1) {
        const remainingPin = grantAppPins[nextIds[0]];
        if (remainingPin && /^\d{6}$/.test(remainingPin)) {
          setGrantPinInput(remainingPin);
        }
      }
      return;
    }

    const nextIds = [...grantAppIds, appId];
    setGrantAppIds(nextIds);
    setGrantAppPins((prev) => {
      const nextPins = { ...prev };
      const used = new Set(Object.values(nextPins).filter((p) => /^\d{6}$/.test(p)));
      if (grantAppIds.length === 1 && /^\d{6}$/.test(grantPinInput)) {
        nextPins[grantAppIds[0]] = grantPinInput;
        used.add(grantPinInput);
      }
      if (!nextPins[appId] || !/^\d{6}$/.test(nextPins[appId]) || used.has(nextPins[appId])) {
        nextPins[appId] = generateUniqueSixDigitPin(used);
      }
      return nextPins;
    });
  };

  const handleSelectGrantUnit = (unit: AccessDurationUnit) => {
    setGrantDurationUnit(unit);
    if (unit === 'minutes') setGrantDurationValue('30');
    else if (unit === 'days') setGrantDurationValue('7');
    else if (unit === 'months') setGrantDurationValue('1');
  };

  const handleGrantUsernameAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = normalizeAccessUsername(grantUsernameInput);
    if (!cleanUser) {
      setErrorMessage('Paste a valid user @username (e.g. @rahul123).');
      return;
    }
    const parsedValue =
      grantDurationUnit === 'lifetime' ? 1 : Number.parseInt(grantDurationValue, 10);
    if (grantDurationUnit !== 'lifetime' && (!Number.isFinite(parsedValue) || parsedValue <= 0)) {
      setErrorMessage(`Enter valid ${grantDurationUnit} (at least 1).`);
      return;
    }

    const existingGrant = userAccessGrants[cleanUser];

    if (!grantAllPaid && grantAppIds.length === 0) {
      if (existingGrant) {
        setExpandedUsername(cleanUser);
        setGrantUsernameInput('');
        setAppsDropdownOpen(false);
        setErrorMessage(null);
        setStatusMessage(`Opened @${cleanUser} below — tap Unlock on any app to set a passcode.`);
        return;
      }

      setSavingAccessUser(cleanUser);
      setErrorMessage(null);
      setStatusMessage(null);
      try {
        await grantUserAccessInCloud({
          username: cleanUser,
          unit: grantDurationUnit,
          value: parsedValue,
          appIds: [],
        });
        setExpandedUsername(cleanUser);
        setEditingGrantUsername(null);
        setEditingGrantAppId(null);
        setGrantUsernameInput('');
        setGrantAppIds([]);
        setGrantAppPins({});
        setGrantAllPaid(false);
        setGrantPinInput(generateRandomSixDigitPin());
        setAppsDropdownOpen(false);
        setStatusMessage(
          `Added @${cleanUser} (all apps locked). Tap @${cleanUser} below to unlock apps & make passcodes.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          setErrorMessage(
            'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
          );
        } else {
          setErrorMessage(`Unable to add @${cleanUser}. Check connection.`);
        }
      } finally {
        setSavingAccessUser(null);
      }
      return;
    }

    if (grantAllPaid) {
      const cleanPin = grantPinInput.trim();
      if (cleanPin.length > 0 && !/^\d{6}$/.test(cleanPin)) {
        setErrorMessage('Enter a 6-digit user passcode (0-9) or tap New to generate one.');
        return;
      }

      const existingAllEntry = existingGrant?.appGrants?.['all'];
      const oldHash = existingAllEntry?.pinHash || (existingGrant?.appIds.includes('all') ? existingGrant.pinHash : undefined);
      let nextPinHash = '';
      let effectivePlainPin = cleanPin;
      if (/^\d{6}$/.test(cleanPin)) {
        nextPinHash = hashPaidPasscode(cleanPin);
      } else if (oldHash && !isAppPinRevoked(oldHash)) {
        nextPinHash = oldHash;
        effectivePlainPin =
          ownerUserPins[getOwnerUserPinHintKey(cleanUser, 'all')] ||
          ownerUserPins[cleanUser] ||
          '';
      } else {
        effectivePlainPin = generateRandomSixDigitPin();
        nextPinHash = hashPaidPasscode(effectivePlainPin);
      }

      setSavingAccessUser(cleanUser);
      setErrorMessage(null);
      setStatusMessage(null);
      try {
        if (oldHash && oldHash !== nextPinHash) {
          await resetUserDeviceLockInCloud(cleanUser, oldHash);
        }
        await grantUserAccessInCloud({
          username: cleanUser,
          unit: grantDurationUnit,
          value: parsedValue,
          appIds: ['all'],
          pinHash: nextPinHash,
        });
        if (effectivePlainPin) {
          setOwnerUserPins(saveOwnerUserPinHint(cleanUser, effectivePlainPin, 'all'));
        }
        setExpandedUsername(cleanUser);
        triggerRowFlash([`${cleanUser}__all`], 'unlock');
        setEditingGrantUsername(null);
        setEditingGrantAppId(null);
        setGrantUsernameInput('');
        setGrantAppIds([]);
        setGrantAppPins({});
        setGrantAllPaid(false);
        setGrantPinInput(generateRandomSixDigitPin());
        setAppsDropdownOpen(false);
        const pinNote = effectivePlainPin ? ` • PIN: ${effectivePlainPin}` : '';
        setStatusMessage(
          grantDurationUnit === 'lifetime'
            ? `@${cleanUser} granted Lifetime access • All Paid${pinNote}`
            : `@${cleanUser} granted ${parsedValue} ${grantDurationUnit} access • All Paid${pinNote}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          setErrorMessage(
            'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
          );
        } else {
          setErrorMessage(`Unable to grant access to @${cleanUser}. Check connection.`);
        }
      } finally {
        setSavingAccessUser(null);
      }
      return;
    }

    const uniqueSelectedIds = Array.from(new Set(grantAppIds));
    const pinsUsed = new Set<string>();
    const resolvedItems: Array<{
      appId: string;
      appName: string;
      pinHash: string;
      plainPin: string;
      oldPinHash?: string;
    }> = [];

    for (const appId of uniqueSelectedIds) {
      const appName = mergedApps.find((a) => a.id === appId)?.name || appId;
      const rawPin =
        uniqueSelectedIds.length === 1
          ? grantPinInput.trim()
          : (grantAppPins[appId] || '').trim();
      if (rawPin.length > 0 && !/^\d{6}$/.test(rawPin)) {
        setErrorMessage(`Enter a valid 6-digit passcode for "${appName}" or tap New.`);
        return;
      }

      const existingEntry = existingGrant?.appGrants?.[appId];
      const oldPinHash =
        existingEntry?.pinHash ||
        existingGrant?.appPinHashes?.[appId] ||
        (existingGrant?.appIds.includes(appId) ? existingGrant.pinHash : undefined);
      const existingHint =
        ownerUserPins[getOwnerUserPinHintKey(cleanUser, appId)] ||
        (existingGrant && existingGrant.appIds.length === 1 ? ownerUserPins[cleanUser] : '') ||
        '';

      let pinHash = '';
      let plainPin = rawPin;
      if (/^\d{6}$/.test(rawPin)) {
        pinHash = hashPaidPasscode(rawPin);
      } else if (oldPinHash && !isAppPinRevoked(oldPinHash)) {
        pinHash = oldPinHash;
        plainPin = existingHint;
      } else {
        plainPin = generateUniqueSixDigitPin(pinsUsed);
        pinHash = hashPaidPasscode(plainPin);
      }
      if (plainPin) pinsUsed.add(plainPin);
      resolvedItems.push({ appId, appName, pinHash, plainPin, oldPinHash });
    }

    setSavingAccessUser(cleanUser);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      for (const item of resolvedItems) {
        if (item.oldPinHash && item.oldPinHash !== item.pinHash) {
          const sharedElsewhere = Object.values(existingGrant?.appGrants || {}).some(
            (e) => e.appId !== item.appId && e.pinHash === item.oldPinHash
          );
          if (!sharedElsewhere) {
            await resetUserDeviceLockInCloud(cleanUser, item.oldPinHash);
          }
        }
        await grantUserAccessInCloud({
          username: cleanUser,
          unit: grantDurationUnit,
          value: parsedValue,
          appIds: [item.appId],
          pinHash: item.pinHash,
        });
        if (item.plainPin) {
          setOwnerUserPins(saveOwnerUserPinHint(cleanUser, item.plainPin, item.appId));
        }
      }

      setExpandedUsername(cleanUser);
      triggerRowFlash(
        resolvedItems.map((item) => `${cleanUser}__${item.appId}`),
        'unlock'
      );
      setEditingGrantUsername(null);
      setEditingGrantAppId(null);
      setGrantUsernameInput('');
      setGrantAppIds([]);
      setGrantAppPins({});
      setGrantAllPaid(false);
      setGrantPinInput(generateRandomSixDigitPin());
      setAppsDropdownOpen(false);

      const summaryParts = resolvedItems.map((item) =>
        item.plainPin ? `${item.appName} (${item.plainPin})` : item.appName
      );
      setStatusMessage(
        grantDurationUnit === 'lifetime'
          ? `@${cleanUser} granted Lifetime access • ${summaryParts.join(', ')}`
          : `@${cleanUser} granted ${parsedValue} ${grantDurationUnit} • ${summaryParts.join(', ')}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage(`Unable to grant access to @${cleanUser}. Check connection.`);
      }
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleOpenInlineUnlock = (grant: UserAccessGrant, appId: string, existingEntry?: UserAppAccessEntry) => {
    const key = `${grant.username}__${appId}`;
    if (inlineUnlockKey === key) {
      setInlineUnlockKey(null);
      return;
    }
    setInlineUnlockKey(key);
    setInlineUnit(existingEntry?.durationUnit || grant.durationUnit || 'days');
    setInlineValue(String(existingEntry?.durationValue || grant.durationValue || 7));
    const hintKey = getOwnerUserPinHintKey(grant.username, appId);
    const existingHint =
      existingEntry && !isAppPinRevoked(existingEntry.pinHash)
        ? ownerUserPins[hintKey] ||
          (appId === 'all' ? ownerUserPins[grant.username] : '') ||
          ''
        : '';
    const usedPins = new Set(
      Object.entries(ownerUserPins)
        .filter(([k]) => k === grant.username || k.startsWith(`${grant.username}__`))
        .map(([, v]) => v)
    );
    setInlinePinInput(existingHint || generateUniqueSixDigitPin(usedPins));
    setErrorMessage(null);
  };

  const handleSaveInlineUnlock = async (grant: UserAccessGrant, appId: string) => {
    const cleanPin = inlinePinInput.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setErrorMessage('Enter a 6-digit passcode (0-9) or tap New to generate one.');
      return;
    }
    const parsedVal = inlineUnit === 'lifetime' ? 1 : Number.parseInt(inlineValue, 10);
    if (inlineUnit !== 'lifetime' && (!Number.isFinite(parsedVal) || parsedVal <= 0)) {
      setErrorMessage(`Enter valid ${inlineUnit} (at least 1).`);
      return;
    }

    const nextPinHash = hashPaidPasscode(cleanPin);
    const existingEntry = grant.appGrants?.[appId];
    const oldPinHash = existingEntry?.pinHash;

    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (oldPinHash && oldPinHash !== nextPinHash) {
        const sharedElsewhere = Object.values(grant.appGrants || {}).some(
          (e) => e.appId !== appId && e.pinHash === oldPinHash
        );
        if (!sharedElsewhere) {
          await resetUserDeviceLockInCloud(grant.username, oldPinHash);
        }
      }
      await grantUserAccessInCloud({
        username: grant.username,
        unit: inlineUnit,
        value: parsedVal,
        appIds: [appId],
        pinHash: nextPinHash,
      });
      setOwnerUserPins(saveOwnerUserPinHint(grant.username, cleanPin, appId));
      setInlineUnlockKey(null);
      triggerRowFlash([`${grant.username}__${appId}`], 'unlock');
      const appTitle =
        appId === 'all'
          ? 'All Paid Apps'
          : mergedApps.find((a) => a.id === appId)?.name || appId;
      setStatusMessage(`Unlocked "${appTitle}" for @${grant.username} • PIN: ${cleanPin}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage(`Unable to unlock app for @${grant.username}.`);
      }
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleExtendUserAccess = async (grant: UserAccessGrant, entry: UserAppAccessEntry) => {
    if (isLifetimeGrant(entry)) return;
    const now = Date.now();
    const baseTime = Math.max(now, entry.expiresAt);
    const addUnit: AccessDurationUnit =
      entry.durationUnit === 'minutes'
        ? 'minutes'
        : entry.durationUnit === 'months'
          ? 'months'
          : 'days';
    const addVal = addUnit === 'minutes' ? 30 : addUnit === 'months' ? 1 : 7;

    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await grantUserAccessInCloud({
        username: grant.username,
        unit: addUnit,
        value: addVal,
        appIds: [entry.appId],
        pinHash: entry.pinHash || grant.pinHash,
        baseTime,
        docId: entry.appId === 'all' ? undefined : entry.docId,
      });
      const appName =
        entry.appId === 'all'
          ? 'All Paid'
          : mergedApps.find((a) => a.id === entry.appId)?.name || entry.appId;
      setStatusMessage(`Extended @${grant.username} (${appName}) by +${addVal} ${addUnit}`);
    } catch {
      setErrorMessage(`Unable to extend access for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleResetUserDevice = async (grant: UserAccessGrant, targetPinHash?: string) => {
    const hash = targetPinHash || grant.pinHash;
    if (!hash) return;
    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await resetUserDeviceLockInCloud(grant.username, hash);
      setStatusMessage(`Device lock reset for @${grant.username}. Next login binds 1 new device.`);
    } catch {
      setErrorMessage(`Unable to reset device lock for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleDeleteUserPasscode = async (
    grant: UserAccessGrant,
    appId?: string,
    targetPinHash?: string
  ) => {
    const hash = targetPinHash || grant.pinHash;
    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (hash) {
        const usedElsewhere = Object.values(grant.appGrants || {}).some(
          (e) => e.appId !== appId && e.pinHash === hash
        );
        if (!usedElsewhere) {
          await resetUserDeviceLockInCloud(grant.username, hash);
        }
      }
      await updateUserAccessPinInCloud(grant, `revoked_${Date.now()}`, appId);
      setOwnerUserPins(saveOwnerUserPinHint(grant.username, '', appId || 'all'));
      triggerRowFlash([`${grant.username}__${appId || 'all'}`], 'lock');
      const appLabel =
        appId && appId !== 'all'
          ? ` (${mergedApps.find((a) => a.id === appId)?.name || appId})`
          : '';
      setStatusMessage(`Deleted passcode for @${grant.username}${appLabel}. App locked.`);
    } catch {
      setErrorMessage(`Unable to delete passcode for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleRevokeUserAccess = async (grant: UserAccessGrant, appId?: string) => {
    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (appId) {
        const entry = grant.appGrants?.[appId];
        const targetHash =
          entry?.pinHash ||
          (appId === 'all' ? grant.pinHash : grant.appPinHashes?.[appId] || grant.pinHash);
        if (targetHash) {
          const usedElsewhere = Object.values(grant.appGrants || {}).some(
            (e) => e.appId !== appId && e.pinHash === targetHash
          );
          if (!usedElsewhere) {
            await resetUserDeviceLockInCloud(grant.username, targetHash);
          }
        }
        const otherUnlockedApps = grant.appIds.filter((id) => id && id !== 'none' && id !== appId);
        await revokeUserAccessFromCloud(grant.username, grant, appId);
        if (otherUnlockedApps.length === 0) {
          await grantUserAccessInCloud({
            username: grant.username,
            unit: grant.durationUnit || 'days',
            value: grant.durationValue || 7,
            appIds: [],
          });
        }
        setOwnerUserPins(saveOwnerUserPinHint(grant.username, '', appId));
        triggerRowFlash([`${grant.username}__${appId}`], 'lock');
        const appLabel =
          appId === 'all'
            ? 'All Paid Apps'
            : mergedApps.find((a) => a.id === appId)?.name || appId;
        setStatusMessage(`Locked "${appLabel}" for @${grant.username}`);
      } else {
        const hashes = new Set<string>();
        if (grant.pinHash) hashes.add(grant.pinHash);
        if (grant.appPinHashes) {
          for (const h of Object.values(grant.appPinHashes)) {
            if (h) hashes.add(h);
          }
        }
        if (grant.appGrants) {
          for (const e of Object.values(grant.appGrants)) {
            if (e.pinHash) hashes.add(e.pinHash);
          }
        }
        await Promise.all(
          Array.from(hashes).map((h) => resetUserDeviceLockInCloud(grant.username, h))
        );
        await revokeUserAccessFromCloud(grant.username, grant);
        setOwnerUserPins(saveOwnerUserPinHint(grant.username, ''));
        if (expandedUsername === grant.username) {
          setExpandedUsername(null);
        }
        setStatusMessage(`Removed user @${grant.username}`);
      }
    } catch {
      setErrorMessage(`Unable to remove access for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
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
      <div className="w-full max-w-md max-h-[92%] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] flex flex-col overflow-hidden shadow-2xl">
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

        {/* Dedicated Admin Sections Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-200 dark:border-[#282E3D] shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0A0C10]">
            {(
              [
                { id: 'users', label: `Users (${accessGrantsList.length})` },
                { id: 'apps', label: `Apps (${cloudApps.length})` },
                { id: 'visibility', label: 'Visibility' },
              ] as Array<{ id: AdminTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAdminTab(tab.id)}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  adminTab === tab.id
                    ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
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

          {/* Dedicated Per-User Access Section */}
          {adminTab === 'users' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    User Access by @username
                  </span>
                  <span className="text-[11px] font-medium text-emerald-400">
                    Multi-App · 1 Device
                  </span>
                </div>

                <form
                  onSubmit={handleGrantUsernameAccess}
                  className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-3.5 space-y-3"
                >
                  {editingGrantUsername && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px]">
                      <span className="font-semibold text-amber-300 truncate">
                        Editing @{editingGrantUsername}
                        {editingGrantAppId && editingGrantAppId !== 'all'
                          ? ` · ${mergedApps.find((a) => a.id === editingGrantAppId)?.name || editingGrantAppId}`
                          : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGrantUsername(null);
                          setEditingGrantAppId(null);
                          setGrantUsernameInput('');
                          setGrantAppIds([]);
                          setGrantAppPins({});
                          setGrantAllPaid(false);
                          setGrantPinInput(generateRandomSixDigitPin());
                        }}
                        className="text-[10.5px] font-semibold text-slate-300 hover:text-white cursor-pointer shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <UserCheck className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={grantUsernameInput}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setGrantUsernameInput(nextVal);
                          if (
                            editingGrantUsername &&
                            normalizeAccessUsername(nextVal) !== editingGrantUsername
                          ) {
                            setEditingGrantUsername(null);
                            setEditingGrantAppId(null);
                          }
                        }}
                        placeholder="Paste @username (e.g. @rahul123)"
                        className="w-full min-h-[38px] pl-8 pr-2.5 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    {grantDurationUnit !== 'lifetime' && (
                      <div className="relative w-20">
                        <Clock className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="number"
                          min={1}
                          max={
                            grantDurationUnit === 'minutes'
                              ? 525600
                              : grantDurationUnit === 'months'
                                ? 120
                                : 3650
                          }
                          value={grantDurationValue}
                          onChange={(e) => setGrantDurationValue(e.target.value)}
                          aria-label="Duration value"
                          className="w-full min-h-[38px] pl-6 pr-2 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 tabular-nums"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D]">
                    {(
                      [
                        { id: 'minutes', label: 'Minutes' },
                        { id: 'days', label: 'Days' },
                        { id: 'months', label: 'Months' },
                        { id: 'lifetime', label: 'Lifetime' },
                      ] as Array<{ id: AccessDurationUnit; label: string }>
                    ).map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => handleSelectGrantUnit(u.id)}
                        className={`min-h-[32px] rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                          grantDurationUnit === u.id
                            ? 'bg-emerald-500 text-black'
                            : 'text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {u.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {grantDurationUnit === 'lifetime' ? (
                      <span className="text-[11px] font-medium text-emerald-400">
                        Never expires · Unlimited access
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(grantDurationUnit === 'minutes'
                          ? [
                              { v: '10', l: '10m' },
                              { v: '30', l: '30m' },
                              { v: '60', l: '60m' },
                              { v: '120', l: '120m' },
                            ]
                          : grantDurationUnit === 'months'
                            ? [
                                { v: '1', l: '1mo' },
                                { v: '3', l: '3mo' },
                                { v: '6', l: '6mo' },
                                { v: '12', l: '12mo' },
                              ]
                            : [
                                { v: '1', l: '1d' },
                                { v: '7', l: '7d' },
                                { v: '15', l: '15d' },
                                { v: '30', l: '30d' },
                              ]
                        ).map((preset) => (
                          <button
                            key={preset.v}
                            type="button"
                            onClick={() => setGrantDurationValue(preset.v)}
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold transition-colors cursor-pointer tabular-nums ${
                              grantDurationValue === preset.v
                                ? 'bg-emerald-500 text-black'
                                : 'bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-slate-500 dark:text-slate-300'
                            }`}
                          >
                            {preset.l}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Clickable Expandable Paid Apps Section above Passcode */}
                  <div className="rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setAppsDropdownOpen((open) => !open)}
                      className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-[#1A1F2B] transition-colors cursor-pointer"
                      aria-expanded={appsDropdownOpen}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-violet-500/15 text-violet-400 flex items-center justify-center shrink-0">
                          <LayoutGrid className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                            Optional: Select Paid Apps ({paidAppsList.length})
                          </div>
                          <div className="text-[10.5px] font-medium text-emerald-400 truncate">
                            {grantAllPaid
                              ? 'All Paid (Current + Future)'
                              : grantAppIds.length === 0
                                ? 'All apps start Locked · tap user below to unlock'
                                : grantAppIds
                                    .map((id) => paidAppsList.find((a) => a.id === id)?.name || id)
                                    .join(', ')}
                          </div>
                        </div>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                          appsDropdownOpen ? 'rotate-180 text-violet-400' : ''
                        }`}
                      />
                    </button>

                    {appsDropdownOpen && (
                      <div className="p-2.5 pt-2 border-t border-slate-200 dark:border-[#282E3D] bg-slate-50/70 dark:bg-[#0D1017] space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            setGrantAllPaid(true);
                            setGrantAppIds([]);
                            setGrantAppPins({});
                          }}
                          className={`w-full rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                            grantAllPaid
                              ? 'bg-emerald-500/15 border border-emerald-500/40'
                              : 'bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] hover:border-emerald-500/40'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              All Paid Apps (Current + Future)
                            </div>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                              Auto-includes apps you add later
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                              grantAllPaid
                                ? 'bg-emerald-500 text-black'
                                : 'border border-slate-400/50 dark:border-slate-600'
                            }`}
                          >
                            {grantAllPaid && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </button>

                        <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                          {paidAppsList.length === 0 ? (
                            <div className="rounded-xl bg-white dark:bg-[#14171F] border border-dashed border-slate-300 dark:border-[#282E3D] px-3 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                              No Paid apps yet. Future Paid apps you add via + will show here.
                            </div>
                          ) : (
                            paidAppsList.map((app) => {
                              const selected = !grantAllPaid && grantAppIds.includes(app.id);
                              return (
                                <button
                                  key={app.id}
                                  type="button"
                                  onClick={() => handleToggleSelectPaidApp(app.id)}
                                  className={`w-full rounded-xl px-2.5 py-2 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-violet-600/20 border border-violet-500/50'
                                      : 'bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] hover:border-violet-500/40'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                      className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                                      style={{
                                        backgroundColor: `${app.accentColor}22`,
                                        color: app.accentColor,
                                      }}
                                    >
                                      {app.name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                        {app.name}
                                      </div>
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                        {extractDomainLabel(app.url)}
                                      </div>
                                    </div>
                                  </div>

                                  <span
                                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                      selected
                                        ? 'bg-violet-600 text-white'
                                        : 'border border-slate-400/50 dark:border-slate-600'
                                    }`}
                                  >
                                    {selected && <Check className="w-3.5 h-3.5" />}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {grantAllPaid || grantAppIds.length === 1 ? (
                    <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-violet-300 inline-flex items-center gap-1.5">
                          <Lock className="w-3 h-3" />
                          User 6-Digit Passcode
                        </span>
                        <span className="text-[10px] text-violet-300/80">Unique to this app</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            inputMode="numeric"
                            value={grantPinInput}
                            onChange={(e) => {
                              const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                              setGrantPinInput(val);
                              if (!grantAllPaid && grantAppIds.length === 1) {
                                setGrantAppPins((prev) => ({ ...prev, [grantAppIds[0]]: val }));
                              }
                            }}
                            placeholder="6-digit PIN"
                            maxLength={6}
                            className="w-full min-h-[36px] pl-8 pr-2 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold tracking-widest text-slate-900 dark:text-slate-100 placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextPin = generateRandomSixDigitPin();
                            setGrantPinInput(nextPin);
                            if (!grantAllPaid && grantAppIds.length === 1) {
                              setGrantAppPins((prev) => ({ ...prev, [grantAppIds[0]]: nextPin }));
                            }
                          }}
                          title="Generate unique 6-digit PIN"
                          className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-violet-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          New
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {!grantAllPaid && grantAppIds.length >= 2 && (
                    <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-violet-300 inline-flex items-center gap-1.5">
                          <Lock className="w-3 h-3" />
                          Separate 6-Digit Passcodes
                        </span>
                        <span className="text-[10px] text-violet-300/80">1 unique PIN per app</span>
                      </div>
                      <div className="space-y-2">
                        {grantAppIds.map((appId) => {
                          const appItem = mergedApps.find((a) => a.id === appId);
                          const appName = appItem?.name || appId;
                          const pinValue = grantAppPins[appId] || '';
                          return (
                            <div key={appId} className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                                  {appName}
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  Separate PIN
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <div className="relative flex-1">
                                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={pinValue}
                                    onChange={(e) => {
                                      const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                                      setGrantAppPins((prev) => ({ ...prev, [appId]: val }));
                                    }}
                                    placeholder={`6-digit PIN for ${appName}`}
                                    maxLength={6}
                                    className="w-full min-h-[34px] pl-8 pr-2 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold tracking-widest text-slate-900 dark:text-slate-100 placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const used = new Set(
                                      Object.entries(grantAppPins)
                                        .filter(([id, val]) => id !== appId && /^\d{6}$/.test(val))
                                        .map(([, val]) => val)
                                    );
                                    setGrantAppPins((prev) => ({
                                      ...prev,
                                      [appId]: generateUniqueSixDigitPin(used),
                                    }));
                                  }}
                                  title={`Generate new PIN for ${appName}`}
                                  className="min-h-[34px] px-2.5 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-violet-400 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  New
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={Boolean(savingAccessUser)}
                    className="w-full min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {savingAccessUser
                      ? 'Saving User...'
                      : !grantAllPaid && grantAppIds.length === 0
                        ? 'Add User (Apps Start Locked)'
                        : 'Grant User Access'}
                  </button>
                </form>
              </div>

              {/* Per-User Separate Directory */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Approved Users ({accessGrantsList.length})
                  </span>
                  <span className="text-[11px] text-slate-400">Tap user to unlock apps</span>
                </div>

                {accessGrantsList.length > 2 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder="Filter by @username..."
                      className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}

                {filteredGrants.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    {accessGrantsList.length === 0
                      ? 'No users added yet. Paste a user @username above to add them — then tap the user to unlock apps & set passcodes.'
                      : 'No matching username found.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredGrants.map((grant) => {
                      const isExpanded = expandedUsername === grant.username;
                      const existingEntriesMap = grant.appGrants || {};
                      const allPaidEntry = existingEntriesMap['all'];

                      const orderedAppIds = Array.from(
                        new Set([
                          'all',
                          ...paidAppsList.map((a) => a.id),
                          ...grant.appIds.filter((id) => id && id !== 'none' && id !== 'all'),
                        ])
                      );

                      const unlockedCount = paidAppsList.filter((app) => {
                        const specific = existingEntriesMap[app.id];
                        const entry = specific || allPaidEntry;
                        if (!entry) return false;
                        const pHash = entry.pinHash || grant.appPinHashes?.[app.id] || grant.pinHash;
                        const activeTime = isLifetimeGrant(entry) || entry.expiresAt > nowMs;
                        return activeTime && Boolean(pHash) && !isAppPinRevoked(pHash);
                      }).length;

                      const hasAllPaidUnlocked = Boolean(
                        allPaidEntry &&
                          (isLifetimeGrant(allPaidEntry) || allPaidEntry.expiresAt > nowMs) &&
                          allPaidEntry.pinHash &&
                          !isAppPinRevoked(allPaidEntry.pinHash)
                      );

                      const scopeSummary = hasAllPaidUnlocked
                        ? 'All Paid Unlocked (Current + Future)'
                        : unlockedCount === 0
                          ? `All Apps Locked (${paidAppsList.length}) · Tap to unlock`
                          : `${unlockedCount} / ${Math.max(paidAppsList.length, unlockedCount)} Unlocked · Separate PINs`;

                      return (
                        <div
                          key={grant.username}
                          className={`rounded-2xl border transition-colors overflow-hidden ${
                            isExpanded
                              ? 'bg-slate-50 dark:bg-[#0A0C10] border-emerald-500/40'
                              : 'bg-slate-50 dark:bg-[#0A0C10] border-slate-200 dark:border-[#282E3D]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedUsername((prev) =>
                                prev === grant.username ? null : grant.username
                              );
                              setInlineUnlockKey(null);
                            }}
                            aria-expanded={isExpanded}
                            className="w-full p-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-[#121620] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                  unlockedCount > 0 || hasAllPaidUnlocked
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {grant.username.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                  @{grant.username}
                                </div>
                                <div
                                  className={`text-[11px] truncate ${
                                    unlockedCount === 0 && !hasAllPaidUnlocked
                                      ? 'text-amber-400 font-medium'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {scopeSummary}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  unlockedCount > 0 || hasAllPaidUnlocked
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {hasAllPaidUnlocked
                                  ? 'All Paid'
                                  : unlockedCount > 0
                                    ? `${unlockedCount} Open`
                                    : 'Locked'}
                              </span>
                              <ChevronDown
                                className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180 text-emerald-400' : ''
                                }`}
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200 dark:border-[#282E3D] space-y-2.5 animate-mexi-sheet">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Paid Apps ({paidAppsList.length}) · Current & Future
                                </span>
                                <button
                                  type="button"
                                  disabled={savingAccessUser === grant.username}
                                  onClick={() => handleRevokeUserAccess(grant)}
                                  className="px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-[10px] font-semibold text-red-400 inline-flex items-center gap-1 cursor-pointer shrink-0"
                                  title={`Delete user @${grant.username}`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Remove User
                                </button>
                              </div>

                              <div className="space-y-2">
                                {orderedAppIds.map((appId) => {
                                  const isAllRow = appId === 'all';
                                  const appItem = isAllRow
                                    ? null
                                    : mergedApps.find((a) => a.id === appId);
                                  const appTitle = isAllRow
                                    ? 'All Paid Apps (Current + Future)'
                                    : appItem?.name || appId;

                                  const entry = existingEntriesMap[appId];
                                  const entryPinHash = entry
                                    ? entry.pinHash ||
                                      (isAllRow
                                        ? grant.pinHash
                                        : grant.appPinHashes?.[appId] || grant.pinHash)
                                    : undefined;
                                  const entryPinRevoked = isAppPinRevoked(entryPinHash);
                                  const entryStatus = entry
                                    ? formatRemainingAccessLabel(
                                        {
                                          ...grant,
                                          expiresAt: entry.expiresAt,
                                          durationUnit: entry.durationUnit,
                                          durationValue: entry.durationValue,
                                        },
                                        nowMs
                                      )
                                    : null;
                                  const isUnlocked = Boolean(
                                    entry &&
                                      entryStatus?.active &&
                                      entryPinHash &&
                                      !entryPinRevoked
                                  );

                                  const unlockedViaAll =
                                    !isAllRow && !isUnlocked && hasAllPaidUnlocked;

                                  const hintKey = getOwnerUserPinHintKey(grant.username, appId);
                                  const fallbackHint =
                                    isAllRow || grant.appIds.length === 1
                                      ? ownerUserPins[grant.username]
                                      : undefined;
                                  const entryPinHint =
                                    entry && !entryPinRevoked
                                      ? ownerUserPins[hintKey] || fallbackHint || ''
                                      : '';
                                  const copyKey = `${grant.username}__${appId}`;
                                  const isInlineOpen = inlineUnlockKey === copyKey;
                                  const isJustUnlocked = Boolean(recentlyUnlockedKeys[copyKey]);
                                  const isJustLocked = Boolean(recentlyLockedKeys[copyKey]);
                                  const lockId =
                                    entryPinHash && !entryPinRevoked
                                      ? getDeviceLockDocId(grant.username, entryPinHash)
                                      : '';
                                  const deviceClaim = lockId ? deviceLocks[lockId] : undefined;
                                  const entryLifetime = entry ? isLifetimeGrant(entry) : false;
                                  const entryExtendLabel = entry
                                    ? entry.durationUnit === 'minutes'
                                      ? '+30m'
                                      : entry.durationUnit === 'months'
                                        ? '+1mo'
                                        : '+7d'
                                    : '+7d';

                                  return (
                                    <div
                                      key={appId}
                                      className={`rounded-xl border px-2.5 py-2 space-y-2 transition-colors ${
                                        isJustUnlocked
                                          ? 'bg-emerald-500/5 border-emerald-400 animate-mexi-card-unlock'
                                          : isJustLocked
                                            ? 'bg-amber-500/5 border-amber-400/60'
                                            : isUnlocked
                                              ? 'bg-white dark:bg-[#14171F] border-emerald-500/35'
                                              : 'bg-white dark:bg-[#14171F] border-slate-200 dark:border-[#282E3D]'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <div
                                            key={isJustUnlocked ? 'u-anim' : isJustLocked ? 'l-anim' : isUnlocked ? 'u' : 'l'}
                                            className={`relative w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                                              isJustUnlocked
                                                ? 'animate-mexi-unlock'
                                                : isJustLocked
                                                  ? 'animate-mexi-lock'
                                                  : ''
                                            }`}
                                            style={{
                                              backgroundColor: isUnlocked
                                                ? '#10B98122'
                                                : `${appItem?.accentColor || '#64748B'}22`,
                                              color: isUnlocked
                                                ? '#10B981'
                                                : appItem?.accentColor || '#94A3B8',
                                            }}
                                          >
                                            {isJustUnlocked && (
                                              <span className="absolute inset-0 rounded-lg border-2 border-emerald-400 animate-mexi-ring pointer-events-none" />
                                            )}
                                            {isJustLocked && (
                                              <span className="absolute inset-0 rounded-lg border-2 border-amber-400 animate-mexi-ring pointer-events-none" />
                                            )}
                                            {isUnlocked || unlockedViaAll ? (
                                              <LockOpen className="w-3.5 h-3.5" />
                                            ) : (
                                              <Lock className="w-3.5 h-3.5" />
                                            )}
                                          </div>
                                          <div className="min-w-0">
                                            <div className="text-[11.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                              {appTitle}
                                            </div>
                                            {isAllRow && (
                                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                Optional 1 master PIN for all Paid apps
                                              </div>
                                            )}
                                          </div>
                                        </div>

                                        {isUnlocked && entryStatus ? (
                                          <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0 ${
                                              isJustUnlocked
                                                ? 'bg-emerald-500 text-black animate-mexi-unlock'
                                                : 'bg-emerald-500/15 text-emerald-400'
                                            }`}
                                          >
                                            {isJustUnlocked ? 'Unlocked!' : entryStatus.shortText}
                                          </span>
                                        ) : unlockedViaAll ? (
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400">
                                              Via All Paid
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleOpenInlineUnlock(grant, appId)}
                                              className="px-2 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-[10px] font-semibold text-violet-300 cursor-pointer"
                                            >
                                              {isInlineOpen ? 'Close' : 'Own PIN'}
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleOpenInlineUnlock(grant, appId, entry)}
                                            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                                              isInlineOpen
                                                ? 'bg-slate-700 text-slate-200'
                                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                            }`}
                                          >
                                            {isInlineOpen ? (
                                              'Cancel'
                                            ) : entryPinRevoked ? (
                                              <>
                                                <KeyRound className="w-3 h-3" />
                                                Make PIN
                                              </>
                                            ) : entry && !entryStatus?.active ? (
                                              <>
                                                <LockOpen className="w-3 h-3" />
                                                Re-Unlock
                                              </>
                                            ) : (
                                              <>
                                                <LockOpen className="w-3 h-3" />
                                                Unlock
                                              </>
                                            )}
                                          </button>
                                        )}
                                      </div>

                                      {isInlineOpen && (
                                        <div className="rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-violet-500/35 p-2.5 space-y-2.5 animate-mexi-sheet">
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-[10.5px] font-semibold text-violet-300">
                                              Unlock & Create 6-Digit Passcode
                                            </span>
                                            {inlineUnit !== 'lifetime' && (
                                              <input
                                                type="number"
                                                min={1}
                                                max={
                                                  inlineUnit === 'minutes'
                                                    ? 525600
                                                    : inlineUnit === 'months'
                                                      ? 120
                                                      : 3650
                                                }
                                                value={inlineValue}
                                                onChange={(e) => setInlineValue(e.target.value)}
                                                aria-label="Unlock duration value"
                                                className="w-16 min-h-[28px] px-2 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold text-slate-900 dark:text-slate-100 text-center tabular-nums"
                                              />
                                            )}
                                          </div>

                                          <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D]">
                                            {(
                                              [
                                                { id: 'minutes', label: 'Min' },
                                                { id: 'days', label: 'Days' },
                                                { id: 'months', label: 'Mo' },
                                                { id: 'lifetime', label: 'Life' },
                                              ] as Array<{ id: AccessDurationUnit; label: string }>
                                            ).map((u) => (
                                              <button
                                                key={u.id}
                                                type="button"
                                                onClick={() => {
                                                  setInlineUnit(u.id);
                                                  if (u.id === 'minutes') setInlineValue('30');
                                                  else if (u.id === 'days') setInlineValue('7');
                                                  else if (u.id === 'months') setInlineValue('1');
                                                }}
                                                className={`min-h-[28px] rounded-md text-[10.5px] font-semibold cursor-pointer ${
                                                  inlineUnit === u.id
                                                    ? 'bg-emerald-500 text-black'
                                                    : 'text-slate-500 dark:text-slate-300'
                                                }`}
                                              >
                                                {u.label}
                                              </button>
                                            ))}
                                          </div>

                                          <div className="flex items-center gap-1.5">
                                            <div className="relative flex-1">
                                              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                              <input
                                                type="text"
                                                inputMode="numeric"
                                                value={inlinePinInput}
                                                onChange={(e) =>
                                                  setInlinePinInput(
                                                    e.target.value.replace(/\D/g, '').slice(0, 6)
                                                  )
                                                }
                                                placeholder="6-digit PIN"
                                                maxLength={6}
                                                className="w-full min-h-[34px] pl-8 pr-2 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold tracking-widest text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
                                              />
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const used = new Set(
                                                  Object.entries(ownerUserPins)
                                                    .filter(
                                                      ([k]) =>
                                                        k === grant.username ||
                                                        k.startsWith(`${grant.username}__`)
                                                    )
                                                    .map(([, v]) => v)
                                                );
                                                setInlinePinInput(generateUniqueSixDigitPin(used));
                                              }}
                                              className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-violet-400 inline-flex items-center gap-1 cursor-pointer"
                                            >
                                              <RefreshCw className="w-3 h-3" />
                                              New
                                            </button>
                                          </div>

                                          <button
                                            type="button"
                                            disabled={savingAccessUser === grant.username}
                                            onClick={() => handleSaveInlineUnlock(grant, appId)}
                                            className="w-full min-h-[34px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                                          >
                                            {savingAccessUser === grant.username
                                              ? 'Saving...'
                                              : isUnlocked
                                                ? 'Save New Passcode'
                                                : 'Unlock & Create Passcode'}
                                          </button>
                                        </div>
                                      )}

                                      {isUnlocked && entry && (
                                        <>
                                          <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <KeyRound className="w-3.5 h-3.5 shrink-0 text-violet-400" />
                                              <span className="text-[11px] font-medium truncate text-slate-700 dark:text-slate-200">
                                                {entryPinHint ? `PIN: ${entryPinHint}` : 'Unique PIN active'}
                                              </span>
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                              {entryPinHint && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    navigator.clipboard?.writeText(entryPinHint);
                                                    setCopiedUserPin(copyKey);
                                                    window.setTimeout(() => setCopiedUserPin(null), 1500);
                                                  }}
                                                  className="px-2 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-[10px] font-semibold text-violet-300 inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                  {copiedUserPin === copyKey ? (
                                                    <>
                                                      <Check className="w-3 h-3 text-emerald-400" />
                                                      Copied
                                                    </>
                                                  ) : (
                                                    <>
                                                      <Copy className="w-3 h-3" />
                                                      Copy
                                                    </>
                                                  )}
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                onClick={() => handleOpenInlineUnlock(grant, appId, entry)}
                                                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                                              >
                                                {isInlineOpen ? 'Close' : 'New PIN'}
                                              </button>
                                              <button
                                                type="button"
                                                disabled={savingAccessUser === grant.username}
                                                onClick={() =>
                                                  handleDeleteUserPasscode(grant, appId, entryPinHash)
                                                }
                                                title={`Delete passcode for ${appTitle}`}
                                                className="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-[10px] font-semibold text-red-400 inline-flex items-center gap-1 cursor-pointer"
                                              >
                                                <Trash2 className="w-3 h-3" />
                                                Del PIN
                                              </button>
                                            </div>
                                          </div>

                                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#1E2433]">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <Smartphone
                                                className={`w-3.5 h-3.5 shrink-0 ${
                                                  deviceClaim ? 'text-sky-400' : 'text-slate-400'
                                                }`}
                                              />
                                              <span
                                                className={`text-[10.5px] font-medium truncate ${
                                                  deviceClaim ? 'text-sky-400' : 'text-slate-400'
                                                }`}
                                              >
                                                {deviceClaim
                                                  ? 'Locked to 1 Device'
                                                  : 'Waiting for 1st device'}
                                              </span>
                                            </div>
                                            {deviceClaim && (
                                              <button
                                                type="button"
                                                disabled={savingAccessUser === grant.username}
                                                onClick={() =>
                                                  handleResetUserDevice(grant, entryPinHash)
                                                }
                                                className="px-2 py-0.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 text-[10px] font-semibold text-sky-300 cursor-pointer shrink-0"
                                              >
                                                Reset Device
                                              </button>
                                            )}
                                          </div>

                                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#1E2433]">
                                            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                              {entryStatus?.text}
                                            </span>

                                            <div className="flex items-center gap-1.5 shrink-0">
                                              {!entryLifetime && (
                                                <button
                                                  type="button"
                                                  disabled={savingAccessUser === grant.username}
                                                  onClick={() => handleExtendUserAccess(grant, entry)}
                                                  className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-[10.5px] font-semibold text-emerald-400 cursor-pointer"
                                                >
                                                  {entryExtendLabel}
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                disabled={savingAccessUser === grant.username}
                                                onClick={() => handleRevokeUserAccess(grant, appId)}
                                                className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-[10.5px] font-semibold text-amber-400 inline-flex items-center gap-1 cursor-pointer"
                                                title={`Lock ${appTitle} for @${grant.username}`}
                                              >
                                                <Lock className="w-3 h-3" />
                                                Lock
                                              </button>
                                            </div>
                                          </div>
                                        </>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    1-Device Lock Firestore Rules
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    Paste & Publish in Firebase Console → Firestore → Rules
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(OWNER_FIRESTORE_RULES);
                    setStatusMessage('Copied Firestore Rules! Paste & Publish in Firebase Console.');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-[11px] font-semibold text-violet-300 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Copy Rules
                </button>
              </div>
            </div>
          )}

          {/* Apps Tab (Live Cloud Websites only; passcodes live in Users tab) */}
          {adminTab === 'apps' && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Live Cloud Websites ({cloudApps.length})
                  </span>
                </div>

                {cloudApps.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                    No websites published yet. Use the + button in Apps Hub to add websites for
                    all users.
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
                            disabled={togglingPinId === app.id}
                            onClick={() => handleToggleCloudPin(app)}
                            className={`p-2 rounded-lg transition-colors cursor-pointer ${
                              cloudPinnedIds.includes(app.id)
                                ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                                : 'text-slate-400 hover:text-amber-400 hover:bg-slate-800'
                            }`}
                            title={
                              cloudPinnedIds.includes(app.id)
                                ? `Unpin ${app.name} from top`
                                : `Pin ${app.name} to top`
                            }
                            aria-label={
                              cloudPinnedIds.includes(app.id)
                                ? `Unpin ${app.name}`
                                : `Pin ${app.name}`
                            }
                          >
                            {cloudPinnedIds.includes(app.id) ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>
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
          )}

          {/* Visibility Section */}
          {adminTab === 'visibility' && (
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
                          item.active ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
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
          )}
        </div>
      </div>
    </div>
  );
};
