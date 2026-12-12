import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  CheckSquare,
  Eye,
  History,
  Landmark,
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
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import {
  DailyBalanceRecord,
  FourBookCounts,
  VaultBranch,
  VaultMovement,
  VaultRole,
} from '../../types/vault';
import {
  fetchEffectiveOpeningBalance,
  subscribeToBranchMovements,
  subscribeToBranches,
  subscribeToDailyBalance,
  subscribeToOpeningBalance,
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
import { PhysicalCountEodView } from './PhysicalCountEodView';
import { PrintEodRegisterView } from './PrintEodRegisterView';
import { AuditTrailView } from './AuditTrailView';
import { AdminDirectoryView } from './AdminDirectoryView';

type VaultTab =
  | 'overview'
  | 'movements'
  | 'approvals'
  | 'eod'
  | 'print'
  | 'audit'
  | 'admin';

const TAB_LABELS: Record<VaultTab, string> = {
  overview: 'Cash Position',
  movements: 'Record Movement',
  approvals: 'Approval Queue',
  eod: 'Physical Count & EOD',
  print: 'Print EOD Register',
  audit: 'Audit Trail',
  admin: 'Branch & User Admin',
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

  const [activeTab, setActiveTab] = useState<VaultTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateStr);
  const [branches, setBranches] = useState<VaultBranch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [adminBranchCode, setAdminBranchCode] = useState<string>('');

  const [movements, setMovements] = useState<VaultMovement[]>([]);
  const [dailyBalance, setDailyBalance] = useState<DailyBalanceRecord | null>(null);
  const [openingBooks, setOpeningBooks] = useState<FourBookCounts>(createEmptyFourBookCounts);
  const [openingSourceLabel, setOpeningSourceLabel] = useState<string>('Loading opening balance...');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [openingNonce, setOpeningNonce] = useState(0);

  const hasMultiBranchAccess = isSuperAdmin || isAdmin;

  const activeBranchCode = useMemo(() => {
    if (hasMultiBranchAccess) {
      if (adminBranchCode && branches.some((b) => b.branchCode === adminBranchCode)) {
        return adminBranchCode;
      }
      if (userProfile?.branchCode && branches.some((b) => b.branchCode === userProfile.branchCode)) {
        return userProfile.branchCode;
      }
      return branches[0]?.branchCode || userProfile?.branchCode || '';
    }
    return userProfile?.branchCode || '';
  }, [hasMultiBranchAccess, adminBranchCode, branches, userProfile?.branchCode]);

  const activeBranchName = useMemo(() => {
    if (!activeBranchCode) return 'Unassigned Branch';
    const found = branches.find((b) => b.branchCode === activeBranchCode);
    if (found) return found.name;
    if (activeBranchCode === userProfile?.branchCode && userProfile?.branchName) {
      return userProfile.branchName;
    }
    return activeBranchCode;
  }, [branches, activeBranchCode, userProfile]);

  const effectiveActor = useMemo(() => {
    if (!actingProfile) return null;
    if (hasMultiBranchAccess && activeBranchCode) {
      return {
        ...actingProfile,
        branchCode: activeBranchCode,
        branchName: activeBranchName,
      };
    }
    return actingProfile;
  }, [actingProfile, hasMultiBranchAccess, activeBranchCode, activeBranchName]);

  // If Super Admin views as a non-Admin role while currently on the Admin tab, switch cleanly back to overview
  useEffect(() => {
    if (activeTab === 'admin' && !isAdmin) {
      setActiveTab('overview');
    }
  }, [activeTab, isAdmin]);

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

  // Real-time listeners for movements, daily balance, and opening stock scoped strictly by branchCode + date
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
    return () => {
      unsubMovements();
      unsubBalance();
      unsubOpening();
    };
  }, [activeBranchCode, selectedDate, branchesLoaded, hasMultiBranchAccess]);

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
      dailyBalance?.physicalCountBooks
        ? normalizeFourBookCounts(dailyBalance.physicalCountBooks)
        : createEmptyFourBookCounts(),
    [dailyBalance]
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

  const queueBadgeCount = useMemo(() => {
    if (effectiveRole === 'SUPERVISOR') {
      return movements.filter((m) => m.status === 'PENDING').length;
    }
    if (effectiveRole === 'MANAGER') {
      return movements.filter((m) => m.status === 'RECOMMENDED').length;
    }
    return unapprovedMovementCount;
  }, [effectiveRole, movements, unapprovedMovementCount]);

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
    { id: 'eod', label: 'Physical Count & EOD', icon: Calculator },
    { id: 'print', label: 'Print EOD Register', icon: Printer },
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
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate font-display">
            Digital Cash Position
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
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
          onClick={() => logout()}
          className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Top Bar */}
        <header className="no-print sticky top-0 z-30 min-h-14 py-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 text-xs min-w-0">
              {activeBranchCode && (
                <>
                  <span className="hidden sm:inline font-mono font-semibold text-slate-500 dark:text-slate-400">
                    {activeBranchCode}
                  </span>
                  <span className="hidden sm:inline text-slate-400">/</span>
                </>
              )}
              <span className="font-bold text-slate-900 dark:text-white truncate">
                {TAB_LABELS[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                <WifiOff className="w-3 h-3" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}

            {/* Super Admin View-As Role Switcher (client-only; DB role stays SUPER_ADMIN) */}
            {isSuperAdmin && (
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hidden sm:block shrink-0" />
                <select
                  aria-label="View as role"
                  value={effectiveRole || 'SUPER_ADMIN'}
                  onChange={(e) => setViewAsRole(e.target.value as VaultRole)}
                  className="h-9 px-2 text-xs font-semibold rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 cursor-pointer"
                >
                  {VAULT_ROLES_ORDER.map((r) => (
                    <option key={r} value={r}>
                      View as: {getRoleLabel(r)}
                      {r === 'SUPER_ADMIN' ? ' (Owner)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {hasMultiBranchAccess && branches.length > 0 && (
              <select
                aria-label="Switch branch view"
                value={activeBranchCode}
                onChange={(e) => setAdminBranchCode(e.target.value)}
                className="h-9 px-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 max-w-[135px] sm:max-w-[220px]"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.branchCode}>
                    {b.branchCode} — {b.name}
                  </option>
                ))}
              </select>
            )}

            <input
              type="date"
              aria-label="Business date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || getTodayDateStr())}
              className="h-9 px-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 shrink-0"
            />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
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
                onClick={() => setViewAsRole('SUPER_ADMIN')}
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
                  selectedDate={selectedDate}
                  openingSourceLabel={openingSourceLabel}
                  openingBooks={effectiveOpeningBooks}
                  reconciliations={reconciliations}
                  movements={movements}
                  dailyBalance={dailyBalance}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onOpeningSaved={() => setOpeningNonce((n) => n + 1)}
                />
              )}

              {activeTab === 'movements' && (
                <RecordMovementView
                  user={effectiveActor}
                  selectedDate={selectedDate}
                  isDayClosed={isDayClosed}
                  onSubmitted={() => setActiveTab('overview')}
                />
              )}

              {activeTab === 'approvals' && (
                <ApprovalQueueView
                  user={effectiveActor}
                  selectedDate={selectedDate}
                  movements={movements}
                  isDayClosed={isDayClosed}
                />
              )}

              {activeTab === 'eod' && (
                <PhysicalCountEodView
                  user={effectiveActor}
                  selectedDate={selectedDate}
                  openingBooks={effectiveOpeningBooks}
                  approvedIssuedBooks={approvedIssuedBooks}
                  approvedLodgedBooks={approvedLodgedBooks}
                  expectedClosingBooks={expectedClosingBooks}
                  dailyBalance={dailyBalance}
                  pendingCount={unapprovedMovementCount}
                  onOpenPrintView={() => setActiveTab('print')}
                />
              )}

              {activeTab === 'print' && (
                <PrintEodRegisterView
                  user={effectiveActor}
                  branchCode={activeBranchCode}
                  branchName={activeBranchName}
                  selectedDate={selectedDate}
                  reconciliations={reconciliations}
                  dailyBalance={dailyBalance}
                  onBack={() => setActiveTab('overview')}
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
                <AdminDirectoryView actor={effectiveActor} branches={branches} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
