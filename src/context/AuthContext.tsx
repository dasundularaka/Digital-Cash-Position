import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase/config';
import { VaultBranch, VaultRole, VaultUserProfile } from '../types/vault';
import {
  appendVaultAuditLog,
  fetchBranchesOnce,
  formatFirebaseActionError,
  makePreProvisionedUserDocId,
  mapRawUserToVaultProfile,
  normalizeBranchCode,
} from '../services/vaultService';
import { getRoleLabel, getTodayDateStr } from '../utils/vaultMath';
import { showIslandError, showIslandSuccess } from '../utils/dynamicIslandBus';

export const BOOTSTRAP_ADMIN_EMAIL = 'dasundularaka@gmail.com';

interface AuthContextValue {
  currentUser: FirebaseUser | null;
  userProfile: VaultUserProfile | null;
  actingProfile: VaultUserProfile | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  viewAsRole: VaultRole | null;
  setViewAsRole: (role: VaultRole | null) => void;
  effectiveRole: VaultRole | null;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isManager: boolean;
  isSupervisor: boolean;
  isUser: boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const FIRESTORE_SUPER_ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'super_admin',
  'Super Admin',
  'superadmin',
  'SuperAdmin',
]);

const FIRESTORE_ADMIN_ROLES = new Set([
  'ADMIN',
  'admin',
  'Admin',
  ...FIRESTORE_SUPER_ADMIN_ROLES,
]);

const FIRESTORE_MANAGER_ROLES = new Set([
  'MANAGER',
  'CHECKER',
  'BRANCH_MANAGER',
  'Branch Manager',
  'manager',
  'Manager',
  'checker',
  'Checker',
  'branch_manager',
  'branch manager',
]);

const FIRESTORE_SUPERVISOR_ROLES = new Set([
  'SUPERVISOR',
  'supervisor',
  'Supervisor',
]);

const FIRESTORE_USER_ROLES = new Set([
  'USER',
  'User',
  'MAKER',
  'Maker',
  'user',
  'maker',
  'employee',
  'Employee',
  'staff',
  'Staff',
  'CHIEF_TELLER',
  'Chief Teller',
  'chief_teller',
  'chief teller',
  'TELLER',
  'Teller',
  'teller',
]);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<VaultUserProfile | null>(null);
  const [viewAsRole, setViewAsRoleState] = useState<VaultRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const clearAuthError = () => setAuthError(null);

  const syncOrFetchProfile = async (user: FirebaseUser): Promise<VaultUserProfile | null> => {
    const branches: VaultBranch[] = await fetchBranchesOnce();
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    const emailLower = (user.email || '').toLowerCase().trim();

    if (snap.exists()) {
      const raw = snap.data() as Record<string, any>;
      const mapped = {
        ...mapRawUserToVaultProfile(snap.id, raw, branches),
        uid: user.uid,
        docId: snap.id,
      };

      const rawFullNameEmpty = raw.fullName == null || raw.fullName === '';
      const rawEmpIdEmpty = raw.employeeId == null || raw.employeeId === '';
      const rawBranchNameEmpty = raw.branchName == null || raw.branchName === '';

      const needsSync =
        raw.uid !== user.uid ||
        !raw.id ||
        rawFullNameEmpty ||
        rawEmpIdEmpty ||
        (!raw.email && Boolean(emailLower)) ||
        (Boolean(mapped.branchCode) && raw.branchCode !== mapped.branchCode) ||
        (Boolean(mapped.branchName) && rawBranchNameEmpty) ||
        raw.active !== mapped.active ||
        raw.role !== mapped.role;

      if (!mapped.active) {
        return mapped;
      }

      if (needsSync) {
        const patch: Record<string, any> = {
          uid: user.uid,
          id: user.uid,
          role: mapped.role,
          active: mapped.active,
          updatedAt: new Date().toISOString(),
        };
        if (rawFullNameEmpty && mapped.fullName) {
          patch.fullName = mapped.fullName.slice(0, 120);
        }
        if (rawEmpIdEmpty && mapped.employeeId) {
          patch.employeeId = mapped.employeeId.slice(0, 40);
        }
        if (!raw.email && emailLower) {
          patch.email = emailLower.slice(0, 160);
        }
        if (mapped.branchCode && raw.branchCode !== mapped.branchCode) {
          patch.branchCode = mapped.branchCode.slice(0, 24);
        }
        if (rawBranchNameEmpty && mapped.branchName) {
          patch.branchName = mapped.branchName.slice(0, 120);
        }
        try {
          await updateDoc(userRef, patch);
        } catch (syncErr) {
          const rawRole = String(raw.role || '').trim();
          const rawIsSuperAdmin = FIRESTORE_SUPER_ADMIN_ROLES.has(rawRole);
          const rawIsAdmin = FIRESTORE_ADMIN_ROLES.has(rawRole);
          const roleMatchesFirestore =
            mapped.role === 'SUPER_ADMIN'
              ? rawIsSuperAdmin || (emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() && user.emailVerified)
              : mapped.role === 'ADMIN'
              ? rawIsAdmin
              : mapped.role === 'MANAGER'
              ? FIRESTORE_MANAGER_ROLES.has(rawRole)
              : mapped.role === 'SUPERVISOR'
              ? FIRESTORE_SUPERVISOR_ROLES.has(rawRole)
              : FIRESTORE_USER_ROLES.has(rawRole);
          const rawBranchExact = typeof raw.branchCode === 'string' ? raw.branchCode.trim() : '';
          const branchMatchesFirestore =
            mapped.role === 'ADMIN' ||
            mapped.role === 'SUPER_ADMIN' ||
            !mapped.branchCode ||
            rawBranchExact === mapped.branchCode;

          if (raw.active === false || !roleMatchesFirestore || !branchMatchesFirestore) {
            if (
              emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
              !user.emailVerified &&
              !rawIsSuperAdmin
            ) {
              throw new Error(
                'Your Super Admin email is not verified under Email/Password sign-in. Click "Continue with Google" so Firestore rules verify your System Owner permissions.'
              );
            }
            throw new Error(
              formatFirebaseActionError(
                syncErr,
                'Could not synchronize your staff role and branch assignment with Firestore security rules.'
              )
            );
          }
        }
      }

      return mapped;
    }

    // Check if an existing or pre-provisioned database user record exists (verified email only)
    if (emailLower && user.emailVerified) {
      let legacyDoc: { id: string; data: () => Record<string, any> } | null = null;

      try {
        const preRef = doc(db, 'users', makePreProvisionedUserDocId(emailLower));
        const preSnap = await getDoc(preRef);
        if (preSnap.exists()) {
          legacyDoc = { id: preSnap.id, data: () => preSnap.data() as Record<string, any> };
        }
      } catch {
        // fallback to email query below
      }

      if (!legacyDoc) {
        try {
          const emailMatches = await getDocs(
            query(collection(db, 'users'), where('email', '==', emailLower), limit(1))
          );
          if (!emailMatches.empty) {
            const first = emailMatches.docs[0];
            legacyDoc = { id: first.id, data: () => first.data() as Record<string, any> };
          }
        } catch {
          legacyDoc = null;
        }
      }

      if (legacyDoc) {
        const legacyRaw = legacyDoc.data();
        const mapped = mapRawUserToVaultProfile(user.uid, { ...legacyRaw, uid: user.uid }, branches);
        if (!mapped.active) {
          return mapped;
        }
        const nowIso = new Date().toISOString();

        const syncPayload: Record<string, any> = {
          uid: user.uid,
          id: user.uid,
          email: emailLower,
          fullName: mapped.fullName,
          name: mapped.fullName,
          employeeId: mapped.employeeId,
          employeeNumber: mapped.employeeId,
          role: mapped.role,
          active: mapped.active,
          createdAt: typeof legacyRaw.createdAt === 'string' ? legacyRaw.createdAt : nowIso,
          updatedAt: nowIso,
        };
        if (mapped.branchCode) {
          syncPayload.branchCode = mapped.branchCode;
        }
        if (mapped.branchName) {
          syncPayload.branchName = mapped.branchName;
          syncPayload.branch = mapped.branchName;
        }

        try {
          await setDoc(userRef, syncPayload);
          if (legacyDoc.id.startsWith('pre_')) {
            await deleteDoc(doc(db, 'users', legacyDoc.id)).catch(() => {});
          }
          return mapped;
        } catch {
          throw new Error(
            'Your staff profile exists under a pre-provisioned or legacy record. Ask an Admin or Super Admin to link your Firebase Auth UID or sync your account under Branch & Users.'
          );
        }
      }
    }

    if (emailLower && !user.emailVerified) {
      throw new Error(
        'No linked profile found for this unverified Email/Password session. Sign in with "Continue with Google", or ask an Admin to sync your account from the project database or link it using your Auth UID/password.'
      );
    }

    // Bootstrap designated System Owner (Super Admin) on initial verified sign-in
    if (emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      if (!user.emailVerified) {
        throw new Error(
          'Your Super Admin email is not verified on Email/Password. Sign in with Google to verify and initialize your System Owner record.'
        );
      }
      const defaultBranch = branches[0];
      const nowIso = new Date().toISOString();
      const resolvedBranchCode = defaultBranch ? normalizeBranchCode(defaultBranch.branchCode) : '';
      const resolvedBranchName = defaultBranch?.name || '';

      const superAdminProfile: VaultUserProfile = {
        uid: user.uid,
        employeeId: 'OWNER-01',
        fullName: user.displayName || 'System Owner',
        email: emailLower,
        branchCode: resolvedBranchCode,
        branchName: resolvedBranchName,
        role: 'SUPER_ADMIN',
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const firestorePayload: Record<string, any> = {
        uid: superAdminProfile.uid,
        id: user.uid,
        employeeId: superAdminProfile.employeeId,
        employeeNumber: superAdminProfile.employeeId,
        fullName: superAdminProfile.fullName,
        name: superAdminProfile.fullName,
        email: superAdminProfile.email,
        role: superAdminProfile.role,
        active: superAdminProfile.active,
        createdAt: superAdminProfile.createdAt,
        updatedAt: superAdminProfile.updatedAt,
      };
      if (resolvedBranchCode) {
        firestorePayload.branchCode = resolvedBranchCode;
      }
      if (resolvedBranchName) {
        firestorePayload.branchName = resolvedBranchName;
        firestorePayload.branch = resolvedBranchName;
      }

      await setDoc(userRef, firestorePayload);
      return superAdminProfile;
    }

    return null;
  };

  useEffect(() => {
    let profileUnsub: (() => void) | null = null;
    let branchesUnsub: (() => void) | null = null;

    const authUnsub = onAuthStateChanged(auth, async (user) => {
      if (profileUnsub) {
        profileUnsub();
        profileUnsub = null;
      }
      if (branchesUnsub) {
        branchesUnsub();
        branchesUnsub = null;
      }

      if (!user) {
        setCurrentUser(null);
        setUserProfile(null);
        setViewAsRoleState(null);
        setLoading(false);
        return;
      }

      try {
        const profile = await syncOrFetchProfile(user);
        if (!profile) {
          await fbSignOut(auth).catch(() => {});
          setCurrentUser(null);
          setUserProfile(null);
          setViewAsRoleState(null);
          setAuthError(
            'Account is not registered in the branch staff directory. Contact an Admin or Super Admin for access.'
          );
          setLoading(false);
          return;
        }

        if (!profile.active) {
          await fbSignOut(auth).catch(() => {});
          setCurrentUser(null);
          setUserProfile(null);
          setViewAsRoleState(null);
          setAuthError('Your account is currently suspended. Please ask an Administrator to grant you system access.');
          setLoading(false);
          return;
        }

        setCurrentUser(user);
        setUserProfile(profile);
        setAuthError(null);
        setLoading(false);

        let latestBranches = await fetchBranchesOnce();
        let latestRaw: Record<string, any> | null = null;

        profileUnsub = onSnapshot(
          doc(db, 'users', user.uid),
          (snap) => {
            if (!snap.exists()) return;
            latestRaw = snap.data() as Record<string, any>;
            const fresh = {
              ...mapRawUserToVaultProfile(snap.id, latestRaw, latestBranches),
              uid: user.uid,
              docId: snap.id,
            };
            setUserProfile(fresh);
            if (fresh.role !== 'SUPER_ADMIN') {
              setViewAsRoleState(null);
            }
          },
          (err) => {
            setAuthError(formatFirebaseActionError(err, 'Failed to sync your staff profile permissions.'));
          }
        );

        branchesUnsub = onSnapshot(
          query(collection(db, 'branches'), limit(200)),
          (snap) => {
            latestBranches = snap.docs.map((d) => {
              const data = d.data() as Record<string, any>;
              return {
                id: d.id,
                docId: d.id,
                branchCode: normalizeBranchCode(data.branchCode || d.id),
                name: String(data.name || 'Unnamed Branch'),
                active: data.active !== false,
              } as VaultBranch;
            });
            if (latestRaw) {
              setUserProfile({
                ...mapRawUserToVaultProfile(user.uid, latestRaw, latestBranches),
                uid: user.uid,
                docId: user.uid,
              });
            }
          },
          () => {}
        );
      } catch (err) {
        await fbSignOut(auth).catch(() => {});
        setCurrentUser(null);
        setUserProfile(null);
        setViewAsRoleState(null);
        const msg = formatFirebaseActionError(err, 'Failed to load user profile.');
        setAuthError(msg);
        setLoading(false);
      }
    });

    return () => {
      authUnsub();
      if (profileUnsub) profileUnsub();
      if (branchesUnsub) branchesUnsub();
    };
  }, []);

  const loginWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      const profile = await syncOrFetchProfile(cred.user);
      if (!profile) {
        await fbSignOut(auth).catch(() => {});
        throw new Error('No staff profile found in the database for this account. Contact an Admin.');
      }
      if (!profile.active) {
        await fbSignOut(auth).catch(() => {});
        throw new Error('Your account is currently suspended. Please ask an Administrator to grant you system access.');
      }
      setCurrentUser(cred.user);
      setUserProfile(profile);
      setViewAsRoleState(null);
      void appendVaultAuditLog({
        branchCode: profile.branchCode || 'SYSTEM',
        date: getTodayDateStr(),
        action: 'USER_LOGIN',
        actor: profile,
        targetType: 'auth',
        targetId: profile.uid,
        summary: `Signed in via Email/Password as ${getRoleLabel(profile.role)} (${profile.email})`,
      });
      showIslandSuccess(
        `Signed in as ${profile.fullName} (${getRoleLabel(profile.role)})`,
        'Authenticated'
      );
    } catch (error) {
      const msg = formatFirebaseActionError(error, 'Invalid email or password.');
      setAuthError(msg);
      showIslandError(msg, 'Sign-In Failed');
      throw new Error(msg);
    }
  };

  const loginWithGoogle = async () => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const profile = await syncOrFetchProfile(cred.user);
      if (!profile) {
        await fbSignOut(auth).catch(() => {});
        throw new Error('This Google account is not registered in the branch staff directory.');
      }
      if (!profile.active) {
        await fbSignOut(auth).catch(() => {});
        throw new Error('Your account is currently suspended. Please ask an Administrator to grant you system access.');
      }
      setCurrentUser(cred.user);
      setUserProfile(profile);
      setViewAsRoleState(null);
      void appendVaultAuditLog({
        branchCode: profile.branchCode || 'SYSTEM',
        date: getTodayDateStr(),
        action: 'USER_LOGIN',
        actor: profile,
        targetType: 'auth',
        targetId: profile.uid,
        summary: `Signed in via Google as ${getRoleLabel(profile.role)} (${profile.email})`,
      });
      showIslandSuccess(
        `Signed in as ${profile.fullName} (${getRoleLabel(profile.role)})`,
        'Authenticated'
      );
    } catch (error) {
      const msg = formatFirebaseActionError(error, 'Google sign-in failed.');
      setAuthError(msg);
      showIslandError(msg, 'Sign-In Failed');
      throw new Error(msg);
    }
  };

  const logout = async () => {
    if (userProfile) {
      await appendVaultAuditLog({
        branchCode: userProfile.branchCode || 'SYSTEM',
        date: getTodayDateStr(),
        action: 'USER_LOGOUT',
        actor: {
          ...userProfile,
          role:
            userProfile.role === 'SUPER_ADMIN' && viewAsRole ? viewAsRole : userProfile.role,
          actualRole: userProfile.role,
        },
        targetType: 'auth',
        targetId: userProfile.uid,
        summary: `Signed out (${userProfile.email})`,
      }).catch(() => {});
    }
    await fbSignOut(auth).catch(() => {});
    setCurrentUser(null);
    setUserProfile(null);
    setViewAsRoleState(null);
  };

  const setViewAsRole = (role: VaultRole | null) => {
    if (!userProfile || userProfile.role !== 'SUPER_ADMIN') {
      setViewAsRoleState(null);
      return;
    }
    const nextRole = role === 'SUPER_ADMIN' ? null : role;
    setViewAsRoleState(nextRole);
    const activeTargetRole = nextRole || 'SUPER_ADMIN';
    void appendVaultAuditLog({
      branchCode: userProfile.branchCode || 'SYSTEM',
      date: getTodayDateStr(),
      action: 'VIEW_AS_SWITCHED',
      actor: {
        ...userProfile,
        role: activeTargetRole,
        actualRole: 'SUPER_ADMIN',
      },
      targetType: 'auth',
      targetId: userProfile.uid,
      summary: `Super Admin switched View-As context to ${getRoleLabel(activeTargetRole)} (DB role unchanged)`,
    });
  };

  const isSuperAdmin = userProfile?.role === 'SUPER_ADMIN';
  const effectiveRole: VaultRole | null = userProfile
    ? isSuperAdmin && viewAsRole
      ? viewAsRole
      : userProfile.role
    : null;

  const actingProfile: VaultUserProfile | null =
    userProfile && effectiveRole
      ? {
          ...userProfile,
          role: effectiveRole,
          actualRole: userProfile.role,
        }
      : null;

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userProfile,
        actingProfile,
        loading,
        authError,
        clearAuthError,
        loginWithEmail,
        loginWithGoogle,
        logout,
        viewAsRole,
        setViewAsRole,
        effectiveRole,
        isSuperAdmin,
        isAdmin: effectiveRole === 'ADMIN' || effectiveRole === 'SUPER_ADMIN',
        isManager: effectiveRole === 'MANAGER',
        isSupervisor: effectiveRole === 'SUPERVISOR',
        isUser: effectiveRole === 'USER',
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
