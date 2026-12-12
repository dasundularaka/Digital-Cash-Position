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
import { VaultBranch, VaultUserProfile } from '../types/vault';
import {
  appendVaultAuditLog,
  fetchBranchesOnce,
  formatFirebaseActionError,
  mapRawUserToVaultProfile,
  normalizeBranchCode,
} from '../services/vaultService';
import { getTodayDateStr } from '../utils/vaultMath';
import { showIslandError, showIslandSuccess } from '../utils/dynamicIslandBus';

export const BOOTSTRAP_ADMIN_EMAIL = 'dasundularaka@gmail.com';

interface AuthContextValue {
  currentUser: FirebaseUser | null;
  userProfile: VaultUserProfile | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isMaker: boolean;
  isChecker: boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const FIRESTORE_ADMIN_ROLES = new Set([
  'ADMIN',
  'admin',
  'Admin',
  'super_admin',
  'SUPER_ADMIN',
  'Super Admin',
  'superadmin',
  'SuperAdmin',
]);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<VaultUserProfile | null>(null);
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

      const needsSync =
        raw.uid !== user.uid ||
        !raw.id ||
        !raw.fullName ||
        !raw.employeeId ||
        (!raw.email && Boolean(emailLower)) ||
        (Boolean(mapped.branchCode) && raw.branchCode !== mapped.branchCode) ||
        (Boolean(mapped.branchName) && !raw.branchName) ||
        raw.active !== mapped.active ||
        raw.role !== mapped.role;

      if (needsSync) {
        const patch: Record<string, any> = {
          uid: user.uid,
          id: user.uid,
          fullName: mapped.fullName,
          employeeId: mapped.employeeId,
          role: mapped.role,
          active: mapped.active,
          updatedAt: new Date().toISOString(),
        };
        if (!raw.email && emailLower) {
          patch.email = emailLower;
        }
        if (mapped.branchCode) {
          patch.branchCode = mapped.branchCode;
        }
        if (mapped.branchName) {
          patch.branchName = mapped.branchName;
        }
        try {
          await updateDoc(userRef, patch);
        } catch (syncErr) {
          const rawRole = String(raw.role || '').trim();
          const rawIsAdmin = FIRESTORE_ADMIN_ROLES.has(rawRole);
          const roleMatchesFirestore =
            mapped.role === 'ADMIN'
              ? rawIsAdmin || (emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() && user.emailVerified)
              : rawRole === mapped.role;
          const rawBranchCode = raw.branchCode ? normalizeBranchCode(raw.branchCode) : '';
          const branchMatchesFirestore =
            mapped.role === 'ADMIN' || !mapped.branchCode || rawBranchCode === mapped.branchCode;

          if (raw.active === false || !roleMatchesFirestore || !branchMatchesFirestore) {
            if (
              emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
              !user.emailVerified &&
              !rawIsAdmin
            ) {
              throw new Error(
                'Your administrator email is not verified under Email/Password sign-in. Click "Continue with Institutional Google Account" so Firestore rules verify your Admin permissions.'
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

    // Check if an existing database user record exists under a legacy document ID (verified email only)
    if (emailLower && user.emailVerified) {
      let emailMatches;
      try {
        emailMatches = await getDocs(
          query(collection(db, 'users'), where('email', '==', emailLower), limit(1))
        );
      } catch {
        emailMatches = null;
      }

      if (emailMatches && !emailMatches.empty) {
        const legacyDoc = emailMatches.docs[0];
        const legacyRaw = legacyDoc.data() as Record<string, any>;
        const mapped = mapRawUserToVaultProfile(user.uid, { ...legacyRaw, uid: user.uid }, branches);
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
          await setDoc(userRef, syncPayload, { merge: true });
          return mapped;
        } catch {
          throw new Error(
            'Your staff profile exists under an older record ID. Ask a Vault Administrator to link or re-provision your account under Branch & Users.'
          );
        }
      }
    }

    // Bootstrap designated database owner email on initial sign-in
    if (emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      if (!user.emailVerified) {
        throw new Error(
          'Your administrator email is not verified on Email/Password. Sign in with Google to verify and initialize your Vault Administrator record.'
        );
      }
      const defaultBranch = branches[0];
      const nowIso = new Date().toISOString();
      const resolvedBranchCode = defaultBranch ? normalizeBranchCode(defaultBranch.branchCode) : '';
      const resolvedBranchName = defaultBranch?.name || '';

      const adminProfile: VaultUserProfile = {
        uid: user.uid,
        employeeId: 'ADMIN-01',
        fullName: user.displayName || 'Vault Administrator',
        email: emailLower,
        branchCode: resolvedBranchCode,
        branchName: resolvedBranchName,
        role: 'ADMIN',
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const firestorePayload: Record<string, any> = {
        uid: adminProfile.uid,
        id: user.uid,
        employeeId: adminProfile.employeeId,
        employeeNumber: adminProfile.employeeId,
        fullName: adminProfile.fullName,
        name: adminProfile.fullName,
        email: adminProfile.email,
        role: adminProfile.role,
        active: adminProfile.active,
        createdAt: adminProfile.createdAt,
        updatedAt: adminProfile.updatedAt,
      };
      if (resolvedBranchCode) {
        firestorePayload.branchCode = resolvedBranchCode;
      }
      if (resolvedBranchName) {
        firestorePayload.branchName = resolvedBranchName;
        firestorePayload.branch = resolvedBranchName;
      }

      await setDoc(userRef, firestorePayload);
      return adminProfile;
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
        setLoading(false);
        return;
      }

      try {
        const profile = await syncOrFetchProfile(user);
        if (!profile) {
          await fbSignOut(auth).catch(() => {});
          setCurrentUser(null);
          setUserProfile(null);
          setAuthError(
            'Account is not registered in the branch staff directory. Contact your Administrator for access.'
          );
          setLoading(false);
          return;
        }

        if (!profile.active) {
          await fbSignOut(auth).catch(() => {});
          setCurrentUser(null);
          setUserProfile(null);
          setAuthError('Your account has been deactivated by an Administrator.');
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
                id: String(data.id || d.id),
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
        throw new Error('No staff profile found in the database for this account. Contact an Administrator.');
      }
      if (!profile.active) {
        await fbSignOut(auth).catch(() => {});
        throw new Error('Your account is currently suspended.');
      }
      setCurrentUser(cred.user);
      setUserProfile(profile);
      if (profile.branchCode) {
        void appendVaultAuditLog({
          branchCode: profile.branchCode,
          date: getTodayDateStr(),
          action: 'USER_LOGIN',
          actor: profile,
          targetType: 'auth',
          targetId: profile.uid,
          summary: `Signed in via Email/Password (${profile.role})`,
        });
      }
      showIslandSuccess(`Signed in as ${profile.fullName} (${profile.role})`, 'Authenticated');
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
        throw new Error('Your account is currently suspended.');
      }
      setCurrentUser(cred.user);
      setUserProfile(profile);
      if (profile.branchCode) {
        void appendVaultAuditLog({
          branchCode: profile.branchCode,
          date: getTodayDateStr(),
          action: 'USER_LOGIN',
          actor: profile,
          targetType: 'auth',
          targetId: profile.uid,
          summary: `Signed in via Google (${profile.role})`,
        });
      }
      showIslandSuccess(`Signed in as ${profile.fullName} (${profile.role})`, 'Authenticated');
    } catch (error) {
      const msg = formatFirebaseActionError(error, 'Google sign-in failed.');
      setAuthError(msg);
      showIslandError(msg, 'Sign-In Failed');
      throw new Error(msg);
    }
  };

  const logout = async () => {
    await fbSignOut(auth).catch(() => {});
    setCurrentUser(null);
    setUserProfile(null);
  };

  const role = userProfile?.role;

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userProfile,
        loading,
        authError,
        clearAuthError,
        loginWithEmail,
        loginWithGoogle,
        logout,
        isAdmin: role === 'ADMIN',
        isMaker: role === 'MAKER',
        isChecker: role === 'CHECKER',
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
