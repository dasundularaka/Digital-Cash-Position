import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/vault/AuthPortal';
import { VaultShell } from './components/vault/VaultShell';
import { ToastBar } from './components/vault/ToastBar';

function VaultAppContent() {
  const { currentUser, userProfile, loading } = useAuth();
  const { bindUserSyncTarget } = useTheme();

  useEffect(() => {
    document.title = 'Digital Cash Position — Bank Vault & Cash Balancing';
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
