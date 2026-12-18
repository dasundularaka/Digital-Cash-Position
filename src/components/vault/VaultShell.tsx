import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckSquare,
  Eye,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Printer,
  RotateCcw,
  Shield,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { VaultAppIcon } from './VaultAppIcon';
import {
  APP_BUILD_INFO,
  consumeRestoredTabAfterOta,
  publishOtaReleaseSignal,
  registerOtaTabProvider,
} from '../../services/otaUpdateService';
import {
  DailyBalanceRecord,
  ExtensionBranchBalance,
  FourBookCounts,
  TellerCashBag,
  TransactionCategory,
  VaultBranch,
  VaultMovement,
  VaultRole,
} from '../../types/vault';
import {
  fetchEffectiveOpeningBalance,
  subscribeToBranchMovements,
  subscribeToBranches,
  subscribeToDailyBalance,
  subscribeToExtensionBalance,
  subscribeToExtensionBalancesForParent,
  subscribeToOpeningBalance,
  subscribeToTellerCashBags,
  subscribeToTransactionCategories,
  syncMissingBranchLinks,
} from '../../services/vaultService';
import {
  aggregateApprovedMovementsByBook,
  computeBookReconciliation,
  computeExpectedClosingBooks,
  createEmptyFourBookCounts,
  getRoleLabel,
  getTodayDateStr,
  normalizeFourBookCounts,
  VAULT_BOOKS,
  VAULT_ROLES_ORDER,
} from '../../utils/vaultMath';
import { CashPositionOverview } from './CashPositionOverview';
import { RecordMovementView } from './RecordMovementView';
import { ApprovalQueueView } from './ApprovalQueueView';
import { PrintEodRegisterView } from './PrintEodRegisterView';
import { AuditTrailView } from './AuditTrailView';
import { AdminDirectoryView } from './AdminDirectoryView';
import { ReportsView } from './ReportsView';
import { ConfirmDialog, ConfirmDialogDetail, ConfirmDialogTone } from './ConfirmDialog';

type VaultTab =
  | 'overview'
  | 'movements'
  | 'approvals'
  | 'print'
  | 'reports'
  | 'audit'
  | 'admin';

const TAB_LABELS: Record<VaultTab, string> = {
  overview: 'Cash Position',
  movements: 'Record Movement',
  approvals: 'Approval Queue',
  print: 'Print EOD Register',
  reports: 'Reports & Exports',
  audit: 'Audit Trail',
  admin: 'Branch & User Admin',
};

const ROLE_CAPABILITIES: Record<VaultRole, string> = {
  SUPER_ADMIN: 'System owner with full access across all controls',
  USER: 'Submit cash movements & baseline opening stock',
  SUPERVISOR: 'Recommend pending cash movements',
  MANAGER: 'Approve movements & lock the EOD register',
  ADMIN: 'Manage branch directory & staff access',
};

export const VaultShell: React.FC = () => {
  const {
    currentUser,
    userProfile,
    actingProfile,
    logout,
    isSuperAdmin,
    isAdmin,
    effectiveRole,
    viewAsRole,
    setViewAsRole,
  } = useAuth();
  const { isDark, updateThemePreferences } = useTheme();
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<VaultTab>(() => {
    const restored = consumeRestoredTabAfterOta() as VaultTab | null;
    if (restored && Object.prototype.hasOwnProperty.call(TAB_LABELS, restored)) {
      return restored;
    }
    return 'overview';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [viewAsOpen, setViewAsOpen] = useState(false);
  const viewAsRef = useRef<HTMLDivElement | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateStr);
  const [branches, setBranches] = useState<VaultBranch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [selectedBranchCode, setSelectedBranchCode] = useState<string>('');

  const [movements, setMovements] = useState<VaultMovement[]>([]);
  const [dailyBalance, setDailyBalance] = useState<DailyBalanceRecord | null>(null);
  const [extensionBalances, setExtensionBalances] = useState<ExtensionBranchBalance[]>([]);
  const [tellerCashBags, setTellerCashBags] = useState<TellerCashBag[]>([]);
  const [transactionCategories, setTransactionCategories] = useState<TransactionCategory[]>([]);
  const [openingBooks, setOpeningBooks] = useState<FourBookCounts>(createEmptyFourBookCounts);
  const [openingSourceLabel, setOpeningSourceLabel] = useState<string>('Loading opening balance...');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [openingNonce, setOpeningNonce] = useState(0);
  const syncedBranchLinkSigRef = useRef<string | null>(null);
  const [shellConfirm, setShellConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: ConfirmDialogTone;
    details?: ConfirmDialogDetail[];
    action: () => Promise<void> | void;
  } | null>(null);
  const [shellConfirmBusy, setShellConfirmBusy] = useState(false);

  const hasMultiBranchAccess = isSuperAdmin || isAdmin;

  // Branches accessible to the signed-in user:
  // - Admins / Super Admins see all branches
  // - Main Branch staff (User/Supervisor/Manager) see their Main Branch + all active Extension Branches assigned to it
  // - Direct Extension Branch staff see their assigned branch
  const accessibleBranches = useMemo<VaultBranch[]>(() => {
    if (hasMultiBranchAccess) {
      return branches;
    }
    const homeCode = userProfile?.branchCode || '';
    if (!homeCode) return [];

    const homeBranch = branches.find((b) => b.branchCode === homeCode);
    const homeEntry: VaultBranch = homeBranch || {
      id: `br_${homeCode.toLowerCase()}`,
      branchCode: homeCode,
      name: userProfile?.branchName || homeCode,
      active: true,
      isExtension: false,
      parentBranchCode: null,
    };

    if (homeEntry.isExtension) {
      return [homeEntry];
    }

    const childExtensions = branches.filter(
      (b) => b.isExtension && b.parentBranchCode === homeCode && b.active !== false
    );
    return [homeEntry, ...childExtensions];
  }, [hasMultiBranchAccess, branches, userProfile?.branchCode, userProfile?.branchName]);

  const activeBranchCode = useMemo(() => {
    if (
      selectedBranchCode &&
      accessibleBranches.some((b) => b.branchCode === selectedBranchCode)
    ) {
      return selectedBranchCode;
    }
    if (
      userProfile?.branchCode &&
      accessibleBranches.some((b) => b.branchCode === userProfile.branchCode)
    ) {
      return userProfile.branchCode;
    }
    return accessibleBranches[0]?.branchCode || userProfile?.branchCode || '';
  }, [selectedBranchCode, accessibleBranches, userProfile?.branchCode]);

  const activeBranchObj = useMemo(
    () =>
      branches.find((b) => b.branchCode === activeBranchCode) ||
      accessibleBranches.find((b) => b.branchCode === activeBranchCode) ||
      null,
    [branches, accessibleBranches, activeBranchCode]
  );

  const isCurrentBranchExtension = Boolean(
    activeBranchObj?.isExtension && activeBranchObj?.parentBranchCode
  );

  const parentMainBranch = useMemo(
    () =>
      isCurrentBranchExtension
        ? branches.find((b) => b.branchCode === activeBranchObj?.parentBranchCode) || null
        : null,
    [isCurrentBranchExtension, branches, activeBranchObj?.parentBranchCode]
  );

  const linkedExtensions = useMemo(
    () =>
      !isCurrentBranchExtension && activeBranchCode
        ? branches.filter(
            (b) => b.isExtension && b.parentBranchCode === activeBranchCode && b.active !== false
          )
        : [],
    [isCurrentBranchExtension, activeBranchCode, branches]
  );

  const activeBranchName = useMemo(() => {
    if (!activeBranchCode) return 'Unassigned Branch';
    if (activeBranchObj) return activeBranchObj.name;
    if (activeBranchCode === userProfile?.branchCode && userProfile?.branchName) {
      return userProfile.branchName;
    }
    return activeBranchCode;
  }, [activeBranchCode, activeBranchObj, userProfile]);

  const effectiveActor = useMemo(() => {
    if (!actingProfile) return null;
    if (activeBranchCode) {
      return {
        ...actingProfile,
        branchCode: activeBranchCode,
        branchName: activeBranchName,
      };
    }
    return actingProfile;
  }, [actingProfile, activeBranchCode, activeBranchName]);

  // If Super Admin views as a non-Admin role while currently on the Admin tab, switch cleanly back to overview
  useEffect(() => {
    if (activeTab === 'admin' && !isAdmin) {
      setActiveTab('overview');
    }
  }, [activeTab, isAdmin]);

  // Preserve active tab across seamless automatic OTA updates
  useEffect(() => {
    return registerOtaTabProvider(() => activeTab);
  }, [activeTab]);

  // In production builds, if Super Admin opens a newly deployed build and systemConfig/appRelease
  // still holds an older version, publish the live build signal so all open branch terminals update immediately.
  const syncedReleaseVersionRef = useRef<string | null>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !isSuperAdmin || viewAsRole || userProfile?.role !== 'SUPER_ADMIN') {
      return;
    }
    const currentVersion = APP_BUILD_INFO.version;
    if (!currentVersion || currentVersion.startsWith('dev-') || syncedReleaseVersionRef.current === currentVersion) {
      return;
    }
    syncedReleaseVersionRef.current = currentVersion;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const manifest = (await res.json()) as { version?: string };
        if (cancelled || manifest?.version !== currentVersion) return;

        const snap = await getDoc(doc(db, 'systemConfig', 'appRelease'));
        const remoteVersion = snap.exists() ? String(snap.data()?.version || '') : '';
        if (!cancelled && remoteVersion !== currentVersion) {
          await publishOtaReleaseSignal({
            releaseNotes: `Automatic update to build ${currentVersion}`,
            updatedBy: userProfile?.fullName || 'Super Admin',
            forceImmediate: true,
          });
        }
      } catch {
        // Non-fatal: fallback /version.json polling & SW still auto-update clients
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, viewAsRole, userProfile?.role, userProfile?.fullName]);

  // Close top-right View-As popup on outside click or Escape key
  useEffect(() => {
    if (!viewAsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (viewAsRef.current && !viewAsRef.current.contains(event.target as Node)) {
        setViewAsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setViewAsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [viewAsOpen]);

  // Subscribe to real Branches directory
  useEffect(() => {
    const unsub = subscribeToBranches(
      (list) => {
        setBranches(list);
        setBranchesLoaded(true);
      },
      (err) => {
        setSyncError(err);
        setBranchesLoaded(true);
      }
    );
    return () => unsub();
  }, []);

  // Ensure branch_links/{extCode} mirrors active extension branches for Main Branch Manager security rules
  useEffect(() => {
    if (!isAdmin || !branchesLoaded || branches.length === 0) return;
    const sig = branches
      .filter((b) => b.isExtension && b.parentBranchCode)
      .map((b) => `${b.branchCode}:${b.parentBranchCode}:${b.active !== false}`)
      .join('|');
    if (syncedBranchLinkSigRef.current === sig) return;
    syncedBranchLinkSigRef.current = sig;
    void syncMissingBranchLinks(branches);
  }, [isAdmin, branchesLoaded, branches]);

  // Subscribe to Super Admin managed transaction categories & auto-loaded remarks
  useEffect(() => {
    const unsub = subscribeToTransactionCategories(
      (list) => setTransactionCategories(list),
      () => {}
    );
    return () => unsub();
  }, []);

  // Load opening balance when branch, date, or opening doc changes
  const refreshOpening = useCallback(async () => {
    if (!branchesLoaded && hasMultiBranchAccess) return;
    const res = await fetchEffectiveOpeningBalance(activeBranchCode, selectedDate);
    setOpeningBooks(res.books);
    setOpeningSourceLabel(res.sourceLabel);
  }, [activeBranchCode, selectedDate, branchesLoaded, hasMultiBranchAccess]);

  useEffect(() => {
    void refreshOpening();
  }, [refreshOpening, openingNonce, dailyBalance?.status]);

  // Real-time listeners for movements, daily balance, opening stock, and extension balances
  useEffect(() => {
    if (!branchesLoaded && hasMultiBranchAccess) return;
    setSyncError(null);
    const unsubMovements = subscribeToBranchMovements(
      activeBranchCode,
      selectedDate,
      setMovements,
      (err) => setSyncError(err)
    );
    const unsubBalance = subscribeToDailyBalance(
      activeBranchCode,
      selectedDate,
      setDailyBalance,
      (err) => setSyncError(err)
    );
    const unsubOpening = subscribeToOpeningBalance(activeBranchCode, () => {
      setOpeningNonce((n) => n + 1);
    });
    const unsubTellerBags = activeBranchCode
      ? subscribeToTellerCashBags(
          activeBranchCode,
          setTellerCashBags,
          (err) => setSyncError(err)
        )
      : () => {
          setTellerCashBags([]);
        };

    let unsubExtensions: () => void = () => {};
    if (isCurrentBranchExtension && activeBranchCode) {
      unsubExtensions = subscribeToExtensionBalance(
        activeBranchCode,
        selectedDate,
        (bal) => setExtensionBalances(bal ? [bal] : []),
        (err) => setSyncError(err)
      );
    } else if (linkedExtensions.length > 0 && activeBranchCode) {
      unsubExtensions = subscribeToExtensionBalancesForParent(
        activeBranchCode,
        selectedDate,
        setExtensionBalances,
        (err) => setSyncError(err)
      );
    } else {
      setExtensionBalances([]);
    }

    return () => {
      unsubMovements();
      unsubBalance();
      unsubOpening();
      unsubTellerBags();
      unsubExtensions();
    };
  }, [
    activeBranchCode,
    selectedDate,
    branchesLoaded,
    hasMultiBranchAccess,
    isCurrentBranchExtension,
    linkedExtensions.length,
  ]);

  // If the day is CLOSED, use the frozen openingBooks snapshot from dailyBalance; otherwise use carried-forward opening
  const effectiveOpeningBooks = useMemo(() => {
    if (dailyBalance?.status === 'CLOSED' && dailyBalance.openingBooks) {
      return normalizeFourBookCounts(dailyBalance.openingBooks);
    }
    return openingBooks;
  }, [dailyBalance, openingBooks]);

  const { issued: approvedIssuedBooks, lodged: approvedLodgedBooks } = useMemo(
    () => aggregateApprovedMovementsByBook(movements),
    [movements]
  );

  const expectedClosingBooks = useMemo(
    () =>
      computeExpectedClosingBooks(
        effectiveOpeningBooks,
        approvedIssuedBooks,
        approvedLodgedBooks
      ),
    [effectiveOpeningBooks, approvedIssuedBooks, approvedLodgedBooks]
  );

  const physicalCountBooks = useMemo(
    () =>
      dailyBalance?.status === 'CLOSED' && dailyBalance.physicalCountBooks
        ? normalizeFourBookCounts(dailyBalance.physicalCountBooks)
        : expectedClosingBooks,
    [dailyBalance, expectedClosingBooks]
  );

  const reconciliations = useMemo(
    () =>
      VAULT_BOOKS.map((b) =>
        computeBookReconciliation(
          b.type,
          effectiveOpeningBooks,
          approvedIssuedBooks,
          approvedLodgedBooks,
          physicalCountBooks
        )
      ),
    [effectiveOpeningBooks, approvedIssuedBooks, approvedLodgedBooks, physicalCountBooks]
  );

  const unapprovedMovementCount = useMemo(
    () => movements.filter((m) => m.status === 'PENDING' || m.status === 'RECOMMENDED').length,
    [movements]
  );

  const unapprovedExtCount = useMemo(
    () =>
      extensionBalances.filter(
        (b) => b.status === 'PENDING' || b.status === 'RECOMMENDED'
      ).length,
    [extensionBalances]
  );

  const queueBadgeCount = useMemo(() => {
    if (effectiveRole === 'SUPERVISOR') {
      return (
        movements.filter((m) => m.status === 'PENDING').length +
        extensionBalances.filter((b) => b.status === 'PENDING').length
      );
    }
    if (effectiveRole === 'MANAGER') {
      return (
        movements.filter((m) => m.status === 'RECOMMENDED').length +
        extensionBalances.filter((b) => b.status === 'RECOMMENDED').length
      );
    }
    return unapprovedMovementCount + unapprovedExtCount;
  }, [effectiveRole, movements, extensionBalances, unapprovedMovementCount, unapprovedExtCount]);

  const isDayClosed = dailyBalance?.status === 'CLOSED';

  if (!userProfile || !effectiveActor) return null;

  const navItems: Array<{
    id: VaultTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    hidden?: boolean;
  }> = [
    { id: 'overview', label: 'Cash Position', icon: LayoutDashboard },
    { id: 'movements', label: 'Record Movement', icon: ArrowLeftRight },
    {
      id: 'approvals',
      label: 'Approval Queue',
      icon: CheckSquare,
      badge: queueBadgeCount > 0 ? queueBadgeCount : undefined,
    },
    { id: 'print', label: 'Print EOD Register', icon: Printer },
    { id: 'reports', label: 'Reports & Exports', icon: FileSpreadsheet },
    { id: 'audit', label: 'Audit Trail', icon: History },
    { id: 'admin', label: 'Branch & Users', icon: Shield, hidden: !isAdmin },
  ];

  const handleSelectTab = (tab: VaultTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <VaultAppIcon className="w-8 h-8 rounded-lg shrink-0 shadow-xs" />
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate font-display">
            Digital Cash Position
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          aria-label="Close menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* User Role & Branch Card */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-1">
        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
          {userProfile.fullName}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
          {userProfile.employeeId} · {getRoleLabel(userProfile.role)}
        </div>
        {isSuperAdmin && viewAsRole && (
          <div className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
            Viewing as: {getRoleLabel(viewAsRole)}
          </div>
        )}
        <div className="text-[11px] text-teal-700 dark:text-teal-400 font-medium truncate">
          {activeBranchCode ? `${activeBranchCode} · ${activeBranchName}` : 'No Branch Assigned'}
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems
          .filter((item) => !item.hidden)
          .map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full min-h-[42px] flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
      </nav>

      {/* Bottom Controls */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <button
          type="button"
          onClick={() =>
            updateThemePreferences({ mode: isDark ? 'light' : 'dark' })
          }
          className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{isDark ? 'Light Appearance' : 'Dark Appearance'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setShellConfirm({
              title: 'Confirm Sign Out',
              description: 'Sign out of Digital Cash Position and end your current session?',
              confirmLabel: 'Sign Out',
              tone: 'danger',
              details: [
                { label: 'Signed-In Staff', value: userProfile.fullName },
                { label: 'Active Role', value: getRoleLabel(effectiveRole || userProfile.role) },
                { label: 'Branch', value: activeBranchCode || 'NONE' },
              ],
              action: () => logout(),
            });
          }}
          className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 sticky top-0 h-dvh">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex h-dvh">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Responsive Top Bar with Top-Right Eye Icon View-As Control */}
        <header className="no-print sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
          <div className="h-14 px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-xs min-w-0">
                {activeBranchCode && (
                  <>
                    <span className="hidden sm:inline font-mono font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      {activeBranchCode}
                    </span>
                    <span className="hidden sm:inline text-slate-400 shrink-0">/</span>
                  </>
                )}
                <span className="font-bold text-slate-900 dark:text-white truncate">
                  {TAB_LABELS[activeTab]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              {!isOnline && (
                <span
                  title="Offline"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[11px] font-semibold"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Offline</span>
                </span>
              )}

              {accessibleBranches.length > 1 && (
                <select
                  aria-label="Switch branch view"
                  value={activeBranchCode}
                  onChange={(e) => setSelectedBranchCode(e.target.value)}
                  className="hidden md:block h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 max-w-[250px]"
                >
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.branchCode}>
                      {b.branchCode} — {b.name}
                      {b.isExtension ? ' (Ext)' : ''}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="date"
                aria-label="Business date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value || getTodayDateStr())}
                className="hidden md:block h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 shrink-0"
              />

              {/* Super Admin View-As: Top-Right Eye Icon Button + Popup Panel */}
              {isSuperAdmin && (
                <div ref={viewAsRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewAsOpen((prev) => !prev)}
                    aria-label={
                      viewAsRole
                        ? `View as ${getRoleLabel(viewAsRole)} (click to change)`
                        : 'View workspace as another role'
                    }
                    aria-expanded={viewAsOpen}
                    aria-haspopup="dialog"
                    title={
                      viewAsRole
                        ? `Viewing as ${getRoleLabel(viewAsRole)}`
                        : 'View workspace as another role'
                    }
                    className={`w-10 h-10 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                      viewAsRole || viewAsOpen
                        ? 'border-indigo-500 dark:border-indigo-400 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Eye className="w-4.5 h-4.5" />
                  </button>

                  {viewAsOpen && (
                    <div
                      role="dialog"
                      aria-label="Switch View-As role"
                      className="absolute right-0 top-full mt-2 z-50 w-[min(20rem,calc(100vw-1.5rem))] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden animate-scale-in origin-top-right"
                    >
                      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          View Workspace As
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {userProfile.fullName} · Database role: Super Admin (Owner)
                        </div>
                      </div>

                      <div className="p-2 space-y-1">
                        {VAULT_ROLES_ORDER.map((r) => {
                          const isSelected = (effectiveRole || 'SUPER_ADMIN') === r;
                          return (
                            <button
                              key={r}
                              type="button"
                              onClick={() => {
                                if ((effectiveRole || 'SUPER_ADMIN') === r) {
                                  setViewAsOpen(false);
                                  return;
                                }
                                setViewAsOpen(false);
                                setShellConfirm({
                                  title: 'Switch Workspace Role View',
                                  description: `Switch active UI permissions to ${getRoleLabel(r)}? Your database role remains Super Admin and all actions are audit-logged.`,
                                  confirmLabel: `Switch to ${getRoleLabel(r)}`,
                                  tone: 'indigo',
                                  details: [
                                    { label: 'Current View', value: getRoleLabel(effectiveRole || 'SUPER_ADMIN') },
                                    { label: 'Target View', value: getRoleLabel(r) },
                                  ],
                                  action: () => setViewAsRole(r),
                                });
                              }}
                              className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 transition cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200'
                                  : 'hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold flex items-center gap-1.5">
                                  <span>{getRoleLabel(r)}</span>
                                  {r === 'SUPER_ADMIN' && (
                                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                      (Owner)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {ROLE_CAPABILITIES[r]}
                                </div>
                              </div>
                              {isSelected && (
                                <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Switches UI permissions without changing your database role. All actions
                          are recorded in the audit trail.
                        </p>
                        {viewAsRole && (
                          <button
                            type="button"
                            onClick={() => {
                              setViewAsOpen(false);
                              setShellConfirm({
                                title: 'Reset to Super Admin View',
                                description: 'Exit View-As mode and restore full Super Admin workspace permissions?',
                                confirmLabel: 'Reset to Super Admin',
                                tone: 'indigo',
                                details: [
                                  { label: 'Current View', value: getRoleLabel(viewAsRole) },
                                  { label: 'Restored Role', value: 'Super Admin' },
                                ],
                                action: () => setViewAsRole('SUPER_ADMIN'),
                              });
                            }}
                            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset to Super Admin</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Mobile / Small-Tablet Context Strip (keeps Eye icon fixed at top-right corner) */}
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center gap-2 bg-slate-50/70 dark:bg-slate-950/40">
            {accessibleBranches.length > 1 && (
              <select
                aria-label="Switch branch view"
                value={activeBranchCode}
                onChange={(e) => setSelectedBranchCode(e.target.value)}
                className="flex-1 min-w-0 h-9 px-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.branchCode}>
                    {b.branchCode} — {b.name}
                    {b.isExtension ? ' (Ext)' : ''}
                  </option>
                ))}
              </select>
            )}

            <input
              type="date"
              aria-label="Business date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || getTodayDateStr())}
              className="h-9 px-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 shrink-0 ml-auto"
            />
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-7xl w-full mx-auto space-y-4 sm:space-y-5 min-w-0">
          {isSuperAdmin && viewAsRole && (
            <div className="no-print px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-900 dark:text-indigo-200">
              <div>
                <strong>View-As Active: {getRoleLabel(viewAsRole)}</strong>
                <span className="mx-2 text-indigo-400">·</span>
                <span>
                  Database role remains <strong>Super Admin</strong>. Actions are logged with your
                  System Owner identity and View-As role.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShellConfirm({
                    title: 'Exit View-As Mode',
                    description: `Exit ${getRoleLabel(viewAsRole)} view and restore full Super Admin permissions?`,
                    confirmLabel: 'Exit View-As',
                    tone: 'indigo',
                    details: [
                      { label: 'Current View', value: getRoleLabel(viewAsRole) },
                      { label: 'Restored Role', value: 'Super Admin' },
                    ],
                    action: () => setViewAsRole('SUPER_ADMIN'),
                  });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Exit View-As</span>
              </button>
            </div>
          )}

          {syncError && (
            <div className="no-print p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1">
              <div>{syncError}</div>
              {syncError.includes('Security Rule Rejection') && !currentUser?.emailVerified && (
                <div className="text-[11px] opacity-90">
                  Your current session email is unverified. If signing in as Super Admin or migrating a legacy staff account, sign out and use Google Sign-In, or confirm your role and branch assignment in Branch &amp; Users.
                </div>
              )}
            </div>
          )}

          {!activeBranchCode && activeTab !== 'admin' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                No Branch Assigned
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {isAdmin
                  ? 'No bank branches exist in the Firestore directory yet. Add a branch under Branch & Users to start managing vault positions.'
                  : 'Your staff profile does not have a branch assignment yet. Ask an Admin or Super Admin to assign your branch in Branch & Users.'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Open Branch &amp; Users
                </button>
              )}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <CashPositionOverview
                  user={effectiveActor}
                  branchCode={activeBranchCode}
                  branchName={activeBranchName}
                  activeBranch={activeBranchObj}
                  parentMainBranch={parentMainBranch}
                  linkedExtensions={linkedExtensions}
                  extensionBalances={extensionBalances}
                  tellerCashBags={tellerCashBags}
                  selectedDate={selectedDate}
                  openingSourceLabel={openingSourceLabel}
                  openingBooks={effectiveOpeningBooks}
                  expectedClosingBooks={expectedClosingBooks}
                  reconciliations={reconciliations}
                  movements={movements}
                  dailyBalance={dailyBalance}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onSwitchBranch={(code) => setSelectedBranchCode(code)}
                  onOpeningSaved={() => setOpeningNonce((n) => n + 1)}
                />
              )}

              {activeTab === 'movements' && (
                <RecordMovementView
                  user={effectiveActor}
                  branchCode={activeBranchCode}
                  branchName={activeBranchName}
                  selectedDate={selectedDate}
                  isDayClosed={isDayClosed}
                  categories={transactionCategories}
                  tellerCashBags={tellerCashBags}
                  onSubmitted={() => setActiveTab('overview')}
                />
              )}

              {activeTab === 'approvals' && (
                <ApprovalQueueView
                  user={effectiveActor}
                  selectedDate={selectedDate}
                  movements={movements}
                  extensionBalances={extensionBalances}
                  isDayClosed={isDayClosed}
                />
              )}

              {activeTab === 'print' && (
                <PrintEodRegisterView
                  user={effectiveActor}
                  branchCode={activeBranchCode}
                  branchName={activeBranchName}
                  activeBranch={activeBranchObj}
                  parentMainBranch={parentMainBranch}
                  linkedExtensions={linkedExtensions}
                  extensionBalances={extensionBalances}
                  tellerCashBags={tellerCashBags}
                  selectedDate={selectedDate}
                  openingSourceLabel={openingSourceLabel}
                  openingBooks={effectiveOpeningBooks}
                  approvedIssuedBooks={approvedIssuedBooks}
                  approvedLodgedBooks={approvedLodgedBooks}
                  expectedClosingBooks={expectedClosingBooks}
                  reconciliations={reconciliations}
                  movements={movements}
                  dailyBalance={dailyBalance}
                  pendingCount={unapprovedMovementCount}
                  unapprovedExtCount={unapprovedExtCount}
                  onBack={() => setActiveTab('overview')}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView
                  user={effectiveActor}
                  branchCode={activeBranchCode}
                  branchName={activeBranchName}
                  linkedExtensions={linkedExtensions}
                  canAccessAllBranches={hasMultiBranchAccess}
                  selectedDate={selectedDate}
                />
              )}

              {activeTab === 'audit' && (
                <AuditTrailView
                  branchCode={activeBranchCode}
                  selectedDate={selectedDate}
                  canViewAllBranches={isSuperAdmin || isAdmin}
                />
              )}

              {activeTab === 'admin' && isAdmin && (
                <AdminDirectoryView
                  actor={effectiveActor}
                  branches={branches}
                  categories={transactionCategories}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ConfirmDialog
        open={Boolean(shellConfirm)}
        title={shellConfirm?.title || ''}
        description={shellConfirm?.description || ''}
        confirmLabel={shellConfirm?.confirmLabel}
        tone={shellConfirm?.tone}
        details={shellConfirm?.details}
        busy={shellConfirmBusy}
        onCancel={() => {
          if (!shellConfirmBusy) setShellConfirm(null);
        }}
        onConfirm={async () => {
          if (!shellConfirm) return;
          setShellConfirmBusy(true);
          try {
            await shellConfirm.action();
            setShellConfirm(null);
          } finally {
            setShellConfirmBusy(false);
          }
        }}
      />
    </div>
  );
};
