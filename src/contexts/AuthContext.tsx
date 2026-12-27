import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  authPersistenceReady,
  ensureUserProfileDocExists,
  getFriendlyAuthError,
  resolveRedirectSignInResult,
  signInWithEmailPassword,
  signInWithGooglePopup,
  signOutUser,
  signUpWithEmailPassword,
  subscribeToUserProfile,
} from '../lib/firebase';
import type { UserProfile } from '../types/scholar';

export type SignInReason = 'default' | 'generate' | 'like' | 'comment' | 'save' | 'interests';

export interface AuthContextValue {
  currentUser: User | null;
  userProfile: UserProfile | null;
  authLoading: boolean;
  authActionBusy: boolean;
  showSignInModal: boolean;
  signInModalReason: SignInReason;
  openSignInModal: (reason?: SignInReason) => void;
  closeSignInModal: () => void;
  signInWithGoogle: () => Promise<User>;
  signInWithEmail: (email: string, password: string) => Promise<User>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<User>;
  signOut: () => Promise<void>;
  updateLocalUserProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: React.ReactNode;
  onNotify?: (message: string) => void;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children, onNotify }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authActionBusy, setAuthActionBusy] = useState(false);
  const [showSignInModal, setShowSignInModal] = useState(false);
  const [signInModalReason, setSignInModalReason] = useState<SignInReason>('default');

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const notify = useCallback((msg: string) => {
    onNotifyRef.current?.(msg);
  }, []);

  useEffect(() => {
    let disposed = false;
    let profileUnsub: (() => void) | null = null;

    const cleanupProfileListener = () => {
      if (profileUnsub) {
        profileUnsub();
        profileUnsub = null;
      }
    };

    // Handle redirect sign-in result on mobile browsers cleanly
    void resolveRedirectSignInResult()
      .then((redirectUser) => {
        if (disposed || !redirectUser) return;
        setCurrentUser(redirectUser);
        setAuthLoading(false);
        if (!redirectUser.isAnonymous) {
          setShowSignInModal(false);
        }
      })
      .catch((err) => {
        if (disposed) return;
        const msg = getFriendlyAuthError(err);
        console.error('Redirect sign-in error:', err);
        notify(msg);
      });

    // Ensure persistence finishes initializing while subscribing immediately
    void authPersistenceReady;

    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      cleanupProfileListener();

      // 1. NEVER block UI rendering or avatar display on Firestore profile hydration
      setCurrentUser(firebaseUser);
      setAuthLoading(false);

      if (!firebaseUser) {
        setUserProfile(null);
        return;
      }

      if (!firebaseUser.isAnonymous) {
        setShowSignInModal(false);
      }

      // 2. Separately hydrate & live-sync users/{uid} in Firestore without ever clearing currentUser on failure
      void (async () => {
        try {
          await ensureUserProfileDocExists(firebaseUser);
        } catch (err) {
          console.error('Unable to ensure users/{uid} profile doc:', err);
        }

        if (disposed) return;

        try {
          profileUnsub = subscribeToUserProfile(
            firebaseUser,
            (liveProfile) => {
              if (!disposed) {
                setUserProfile(liveProfile);
              }
            },
            (err) => {
              console.error('Firestore user profile snapshot error:', err);
            }
          );
        } catch (err) {
          console.error('Unable to subscribe to users/{uid} profile doc:', err);
        }
      })();
    });

    return () => {
      disposed = true;
      cleanupProfileListener();
      unsubAuth();
    };
  }, [notify]);

  const signInWithGoogle = useCallback(async (): Promise<User> => {
    setAuthActionBusy(true);
    try {
      const user = await signInWithGooglePopup();
      setCurrentUser(user);
      setAuthLoading(false);
      setShowSignInModal(false);
      return user;
    } catch (err) {
      const msg = getFriendlyAuthError(err);
      console.error('Google sign-in error:', err);
      notify(msg);
      throw new Error(msg);
    } finally {
      setAuthActionBusy(false);
    }
  }, [notify]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<User> => {
      setAuthActionBusy(true);
      try {
        const user = await signInWithEmailPassword(email, password);
        setCurrentUser(user);
        setAuthLoading(false);
        setShowSignInModal(false);
        notify('Signed in! You can now generate and save research reels.');
        return user;
      } catch (err) {
        const msg = getFriendlyAuthError(err);
        console.error('Email sign-in error:', err);
        notify(msg);
        throw new Error(msg);
      } finally {
        setAuthActionBusy(false);
      }
    },
    [notify]
  );

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string): Promise<User> => {
      setAuthActionBusy(true);
      try {
        const user = await signUpWithEmailPassword(name, email, password);
        setCurrentUser(user);
        setAuthLoading(false);
        setShowSignInModal(false);
        notify('Account created! Welcome to ScholarReel.');
        return user;
      } catch (err) {
        const msg = getFriendlyAuthError(err);
        console.error('Email sign-up error:', err);
        notify(msg);
        throw new Error(msg);
      } finally {
        setAuthActionBusy(false);
      }
    },
    [notify]
  );

  const signOut = useCallback(async (): Promise<void> => {
    setAuthActionBusy(true);
    try {
      await signOutUser();
      setCurrentUser(null);
      setUserProfile(null);
      notify('Signed out.');
    } catch (err) {
      const msg = getFriendlyAuthError(err);
      console.error('Sign-out error:', err);
      notify(msg);
    } finally {
      setAuthActionBusy(false);
    }
  }, [notify]);

  const openSignInModal = useCallback((reason: SignInReason = 'default') => {
    setSignInModalReason(reason);
    setShowSignInModal(true);
  }, []);
  const closeSignInModal = useCallback(() => {
    setShowSignInModal(false);
    setSignInModalReason('default');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      currentUser,
      userProfile,
      authLoading,
      authActionBusy,
      showSignInModal,
      signInModalReason,
      openSignInModal,
      closeSignInModal,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      updateLocalUserProfile: setUserProfile,
    }),
    [
      currentUser,
      userProfile,
      authLoading,
      authActionBusy,
      showSignInModal,
      signInModalReason,
      openSignInModal,
      closeSignInModal,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
