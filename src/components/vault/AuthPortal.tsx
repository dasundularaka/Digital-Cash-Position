import React, { useState } from 'react';
import {
  AlertCircle,
  Landmark,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export const AuthPortal: React.FC = () => {
  const { loginWithEmail, loginWithGoogle, authError, clearAuthError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    setSubmitting(true);
    try {
      await loginWithEmail(email, password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    clearAuthError();
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Institutional Context Panel */}
        <div className="lg:col-span-6 bg-slate-900 text-slate-100 rounded-xl border border-slate-800 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-teal-600/20 border border-teal-500/40 flex items-center justify-center text-teal-400">
                <Landmark className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white">Digital Cash Position</h1>
                <p className="text-xs text-slate-400">Dual-Control LKR Vault &amp; Cash Balancing</p>
              </div>
            </div>

            <div className="mt-8 space-y-5">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
                Institutional vault accounting with server-enforced Maker-Checker control.
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Synchronized directly with your live branch directory and staff permissions. Track
                all four Sri Lankan Rupee currency books—Running Cash, New Notes, Coins, and
                Sundries &amp; Unserviceable—with denomination calculators, real-time dual custody,
                and audit-ready End-of-Day registers.
              </p>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-800">
                <div>
                  <dt className="text-xs font-medium text-slate-400">Dual Custody Enforcement</dt>
                  <dd className="mt-1 text-sm font-semibold text-white">
                    Firestore Rule &amp; Role Gated
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-400">Currency &amp; Books</dt>
                  <dd className="mt-1 text-sm font-semibold text-white">
                    4 LKR Books · CBSL Denominations
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-400">Day-Lock Integrity</dt>
                  <dd className="mt-1 text-sm font-semibold text-white">
                    Immutable Closed EOD Sheets
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-400">Audit Trail</dt>
                  <dd className="mt-1 text-sm font-semibold text-white">
                    Append-Only Branch Ledger
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800 flex items-start gap-3 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Live database mode active. Branch lists, staff assignments, cash movements, and daily
              EOD balances sync in real time with Cloud Firestore.
            </p>
          </div>
        </div>

        {/* Right Sign-In Card */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-center">
          <div className="pb-5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Vault Officer Sign In
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Sign in with your registered staff credentials or institutional Google account.
            </p>
          </div>

          {displayError && (
            <div className="mt-5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-start gap-2.5 text-rose-800 dark:text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <div className="leading-relaxed">{displayError}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Sign In to Vault</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
            >
              <span>Continue with Institutional Google Account</span>
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center mt-2">
              Access is restricted to active branch staff provisioned in Firestore.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
