import React, { useEffect, useState } from 'react';
import { AtSign, Eye, EyeOff, LayoutGrid, Loader2, Lock, Mail } from 'lucide-react';
import {
  formatAuthError,
  prepareNativeGoogleSignIn,
  registerWithEmail,
  signInWithEmail,
  signInWithGoogleAccount,
} from '../firebase';

interface AuthGateViewProps {
  onSuccessDisplayName?: (name: string) => void;
  initialError?: string | null;
}

const GoogleGIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  onSuccessDisplayName,
  initialError = null,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [handleInput, setHandleInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadingAction, setLoadingAction] = useState<'email' | 'google' | null>(null);
  const [errorText, setErrorText] = useState<string | null>(initialError);

  useEffect(() => {
    prepareNativeGoogleSignIn();
  }, []);

  useEffect(() => {
    if (initialError) {
      setErrorText(initialError);
    }
  }, [initialError]);

  const isSignUp = mode === 'signup';

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode);
    setErrorText(null);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorText('Enter a valid email address.');
      return;
    }
    if (passwordInput.length < 6) {
      setErrorText('Password must be at least 6 characters.');
      return;
    }

    setLoadingAction('email');
    setErrorText(null);
    try {
      if (isSignUp) {
        const cleanHandle = handleInput.trim() || cleanEmail.split('@')[0];
        await registerWithEmail(cleanHandle, cleanEmail, passwordInput);
        onSuccessDisplayName?.(cleanHandle);
      } else {
        const user = await signInWithEmail(cleanEmail, passwordInput);
        if (user.displayName) {
          onSuccessDisplayName?.(user.displayName);
        }
      }
    } catch (err) {
      const msg = formatAuthError(err);
      if (msg) setErrorText(msg);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleGoogleAuth = async () => {
    setLoadingAction('google');
    setErrorText(null);
    try {
      const user = await signInWithGoogleAccount();
      if (user?.displayName) {
        onSuccessDisplayName?.(user.displayName);
      }
    } catch (err) {
      const msg = formatAuthError(err);
      if (msg) setErrorText(msg);
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="w-full min-h-[var(--app-vh,100svh)] bg-[#0A0C10] text-slate-100 flex flex-col items-center justify-center px-6 py-8">
      <div className="w-full max-w-[380px] flex flex-col items-center">
        <div className="w-[74px] h-[74px] rounded-2xl bg-gradient-to-br from-[#1B2132] to-[#111520] border border-[#283044] shadow-lg flex items-center justify-center">
          <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center">
            <LayoutGrid className="w-6 h-6 text-indigo-400" />
          </div>
        </div>

        <h1 className="mt-5 text-[24px] font-bold tracking-tight text-white text-center">
          {isSignUp ? 'Create Mexi Account' : 'MEXI'}
        </h1>
        <p className="mt-1.5 text-[12px] text-slate-400 text-center">
          {isSignUp
            ? 'Join to access the app hub, AI chat & utilities'
            : 'Personal App Hub & AI Utility Workspace'}
        </p>

        <form onSubmit={handleEmailSubmit} className="w-full mt-7 space-y-3.5">
          {isSignUp && (
            <div className="relative">
              <AtSign className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={handleInput}
                onChange={(e) => {
                  setHandleInput(e.target.value);
                  setErrorText(null);
                }}
                placeholder="Username / Display Name"
                autoComplete="name"
                className="w-full h-[52px] pl-11 pr-4 rounded-xl bg-[#111520] border border-[#242B3D] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          )}

          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="email"
              value={emailInput}
              onChange={(e) => {
                setEmailInput(e.target.value);
                setErrorText(null);
              }}
              placeholder="Personal / Gmail Address"
              autoComplete="email"
              className="w-full h-[52px] pl-11 pr-4 rounded-xl bg-[#111520] border border-[#242B3D] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>

          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={passwordInput}
              onChange={(e) => {
                setPasswordInput(e.target.value);
                setErrorText(null);
              }}
              placeholder={isSignUp ? 'Password' : 'Master Password'}
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              className="w-full h-[52px] pl-11 pr-12 rounded-xl bg-[#111520] border border-[#242B3D] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {errorText && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-400 leading-relaxed break-words overflow-hidden">
              {errorText}
            </div>
          )}

          <button
            type="submit"
            disabled={loadingAction !== null}
            className="w-full h-[52px] rounded-xl bg-[#5458F7] hover:bg-[#494DE8] active:scale-[0.99] disabled:opacity-70 text-white text-sm font-semibold flex items-center justify-center transition-all cursor-pointer mt-1"
          >
            {loadingAction === 'email' ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isSignUp ? (
              'Complete Registration'
            ) : (
              'Sign In to Mexi'
            )}
          </button>
        </form>

        <div className="w-full flex items-center gap-3 my-5">
          <div className="h-px flex-1 bg-[#222838]" />
          <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            OR
          </span>
          <div className="h-px flex-1 bg-[#222838]" />
        </div>

        <button
          type="button"
          disabled={loadingAction !== null}
          onClick={handleGoogleAuth}
          className="w-full h-[52px] rounded-xl bg-[#111520] hover:bg-[#171C2B] active:scale-[0.99] disabled:opacity-70 border border-[#242B3D] text-slate-100 text-sm font-semibold flex items-center justify-center gap-2.5 transition-all cursor-pointer"
        >
          {loadingAction === 'google' ? (
            <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
          ) : (
            <>
              <GoogleGIcon />
              <span>{isSignUp ? 'Sign Up with Google' : 'Continue with Google'}</span>
            </>
          )}
        </button>

        <div className="mt-6 text-xs text-slate-400 text-center">
          {isSignUp ? 'Already have an account? ' : 'New to Mexi? '}
          <button
            type="button"
            onClick={() => switchMode(isSignUp ? 'signin' : 'signup')}
            className="font-semibold text-[#6E72FF] hover:text-[#8689FF] cursor-pointer"
          >
            {isSignUp ? 'Sign In' : 'Create Account'}
          </button>
        </div>
      </div>
    </div>
  );
};
