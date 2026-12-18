import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/vault/AuthPortal';
import { VaultShell } from './components/vault/VaultShell';
import { ToastBar } from './components/vault/ToastBar';
import {
  applyOtaUpdate,
  consumeCompletedOtaUpdate,
  getOtaState,
  initOtaUpdater,
  OtaState,
  subscribeOtaState,
} from './services/otaUpdateService';
import { showIslandSuccess } from './utils/dynamicIslandBus';

function VaultAppContent() {
  const { currentUser, userProfile, loading } = useAuth();
  const { bindUserSyncTarget } = useTheme();
  const [otaState, setOtaState] = useState<OtaState>(getOtaState);

  useEffect(() => {
    document.title = 'Digital Cash Position — Bank Vault & Cash Balancing';
  }, []);

  useEffect(() => {
    const completed = consumeCompletedOtaUpdate();
    if (completed) {
      showIslandSuccess(
        completed.releaseNotes || `System automatically updated to build ${completed.version}.`,
        'System Updated',
        5000
      );
    }
    const unsubState = subscribeOtaState(setOtaState);
    const stopUpdater = initOtaUpdater();
    return () => {
      unsubState();
      stopUpdater();
    };
  }, []);

  useEffect(() => {
    bindUserSyncTarget(
      userProfile?.uid || currentUser?.uid || null,
      userProfile?.themePreference
    );
  }, [userProfile?.uid, currentUser?.uid, userProfile?.themePreference, bindUserSyncTarget]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Initializing Bank Vault Session...
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <ToastBar />
      {(otaState.status === 'applying' || otaState.status === 'ready_with_unsaved') && (
        <div className="no-print fixed bottom-4 right-4 z-[90] max-w-sm rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white/95 dark:bg-slate-900/95 shadow-xl px-4 py-3 flex items-center gap-3 backdrop-blur">
          <RefreshCw
            className={`w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400 ${
              otaState.status === 'applying' ? 'animate-spin' : ''
            }`}
          />
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-bold text-slate-900 dark:text-white">
              {otaState.status === 'applying'
                ? 'Installing System Update...'
                : 'System Update Ready'}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
              {otaState.status === 'applying'
                ? 'Applying the latest release automatically.'
                : 'Will install automatically as soon as your draft entry finishes.'}
            </div>
          </div>
          {otaState.status === 'ready_with_unsaved' && (
            <button
              type="button"
              onClick={() => void applyOtaUpdate()}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              Update Now
            </button>
          )}
        </div>
      )}
      {currentUser && userProfile ? (
        <ErrorBoundary fallbackTitle="Vault Workspace Error">
          <VaultShell />
        </ErrorBoundary>
      ) : (
        <AuthPortal />
      )}
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <VaultAppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
