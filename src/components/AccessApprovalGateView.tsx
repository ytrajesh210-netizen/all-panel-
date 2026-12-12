import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Check, Copy, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { UserAccessGrant } from '../types';
import { formatRemainingAccessLabel, normalizeAccessUsername } from '../utils/storage';

interface AccessApprovalGateViewProps {
  user: User;
  accessGrant: UserAccessGrant | null;
  onSignOut: () => Promise<void>;
}

export const AccessApprovalGateView: React.FC<AccessApprovalGateViewProps> = ({
  user,
  accessGrant,
  onSignOut,
}) => {
  const [copied, setCopied] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const rawEmail = user.email || '';
  const cleanUsername = normalizeAccessUsername(rawEmail) || 'mexi_user';
  const handleSlug = `@${cleanUsername}`;
  const displayName = user.displayName?.trim() || rawEmail.split('@')[0] || 'Mexi User';
  const initialLetter = displayName.charAt(0).toUpperCase() || 'M';

  const grantStatus = accessGrant ? formatRemainingAccessLabel(accessGrant) : null;
  const isExpired = Boolean(accessGrant && grantStatus && !grantStatus.active);

  const handleCopyUsername = () => {
    navigator.clipboard?.writeText(handleSlug);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div
      className="w-full min-h-[var(--app-vh,100svh)] bg-[#0A0C10] text-slate-100 flex flex-col items-center justify-center px-6 py-8"
      style={{
        paddingTop: 'max(24px, env(safe-area-inset-top))',
        paddingBottom: 'max(24px, env(safe-area-inset-bottom))',
      }}
    >
      <div className="w-full max-w-[380px] rounded-3xl bg-[#111520] border border-[#242B3D] p-6 flex flex-col items-center text-center shadow-2xl">
        <div
          className={`w-16 h-16 rounded-2xl flex items-center justify-center border ${
            isExpired
              ? 'bg-red-500/10 border-red-500/30 text-red-400'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
          }`}
        >
          {isExpired ? <ShieldAlert className="w-7 h-7" /> : <Lock className="w-7 h-7" />}
        </div>

        <h1 className="mt-5 text-xl font-bold tracking-tight text-white">
          {isExpired ? 'Access Expired' : 'Admin Access Required'}
        </h1>
        <p className="mt-2 text-xs text-slate-400 leading-relaxed max-w-[290px]">
          {isExpired
            ? 'Your access time has ended. Share your @username with the administrator to renew access.'
            : 'Your account is not activated yet. Copy your @username below and send it to the administrator for approval.'}
        </p>

        <div className="w-full mt-5 rounded-2xl bg-[#0A0C10] border border-[#242B3D] p-3.5 flex items-center justify-between gap-3 text-left">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#1E6F2B] border border-[#38BDF8] flex items-center justify-center text-sm font-bold text-white shrink-0">
              {initialLetter}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{displayName}</div>
              <div className="text-xs font-semibold text-[#38BDF8] truncate">{handleSlug}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyUsername}
            aria-label={`Copy ${handleSlug}`}
            className="min-h-[38px] px-3 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy
              </>
            )}
          </button>
        </div>

        <div className="mt-4 text-[11px] text-slate-500">
          This screen opens automatically as soon as the admin approves {handleSlug}.
        </div>

        <button
          type="button"
          disabled={signingOut}
          onClick={handleSignOut}
          className="w-full min-h-[48px] mt-6 rounded-2xl bg-[#161B28] hover:bg-[#1C2233] border border-[#242B3D] text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          {signingOut ? 'Signing Out...' : 'Sign Out / Switch Account'}
        </button>
      </div>
    </div>
  );
};
