import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { AppState } from 'react-native';
import { api, apiRequest, asList, setCachedToken, setSessionExpiredHandler, studentQuery } from './api';
import { cacheClearAll, cachePurgeDisallowed } from './cache';
import { tryBiometricUnlock } from './biometric';
import { registerForPushNotifications } from './notifications';
import { biometricStore, childStore, tokenStore, userStore } from './storage';
import type { Child, User } from './types';

interface AuthState {
  user: User | null;
  restoring: boolean;
  locked: boolean; // biometric lock engaged on launch
  children: Child[];
  selectedChildId: string | null;
  selectedChild: Child | null;
  isParent: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  unlock: () => Promise<boolean>;
  selectChild: (id: string) => void;
  refreshChildren: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function childIdOf(c: Child): string { return c.studentId ?? c.id; }
export function childName(c: Child): string {
  return c.name ?? [c.firstName, c.lastName].filter(Boolean).join(' ') ?? 'Student';
}
export function childClass(c: Child): string {
  const cls = c.className ?? (typeof c.class === 'string' ? c.class : c.class?.name);
  const sec = c.sectionName ?? (typeof c.section === 'string' ? c.section : c.section?.name);
  return [cls, sec].filter(Boolean).join(' · ');
}

export function AuthProvider({ children: node }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [locked, setLocked] = useState(false);
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const userRef = useRef<User | null>(null);
  const unlockingRef = useRef(false);
  userRef.current = user;

  const endSession = useCallback(async () => {
    setCachedToken(null);
    setUser(null);
    setChildren([]);
    setSelectedChildId(null);
    setLocked(false);
    await Promise.allSettled([tokenStore.clear(), userStore.clear(), childStore.clear(), cacheClearAll()]);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => { void endSession(); });
    return () => setSessionExpiredHandler(null);
  }, [endSession]);

  const loadChildren = useCallback(async (forUser: User) => {
    if (forUser.role !== 'PARENT') { setChildren([]); setSelectedChildId(null); return; }
    try {
      const payload = await apiRequest<unknown>('/me/children');
      const list = asList<Child>(payload as never);
      setChildren(list);
      const saved = await childStore.get();
      const pick =
        list.find((c) => childIdOf(c) === saved) ?? list[0];
      setSelectedChildId(pick ? childIdOf(pick) : null);
    } catch {
      setChildren([]);
    }
  }, []);

  // Restore session on launch: stored token -> verify with GET /auth/me.
  useEffect(() => {
    void cachePurgeDisallowed(); // remove legacy unencrypted PII caches
    (async () => {
      try {
        const token = await tokenStore.get();
        if (!token) return;
        setCachedToken(token);
        const me = await api.me();
        setUser(me);
        await userStore.set(JSON.stringify(me));
        if (await biometricStore.get()) setLocked(true);
        await loadChildren(me);
      } catch {
        await endSession(); // expired/invalid token: start clean at Login
      } finally {
        setRestoring(false);
      }
    })();
  }, [endSession, loadChildren]);

  const login = useCallback(async (email: string, password: string) => {
    const { user: loggedIn, accessToken } = await api.login(email.trim(), password);
    await tokenStore.set(accessToken);
    await userStore.set(JSON.stringify(loggedIn));
    setCachedToken(accessToken);
    setUser(loggedIn);
    setLocked(false);
    await loadChildren(loggedIn);
    // Fire-and-forget: push registration must never block sign-in.
    void registerForPushNotifications();
    return loggedIn;
  }, [loadChildren]);

  const logout = useCallback(async () => {
    try { await api.logout(); } catch { /* local logout proceeds regardless */ }
    await endSession();
  }, [endSession]);

  const unlock = useCallback(async () => {
    unlockingRef.current = true; // biometric prompt itself backgrounds the app
    try {
      const ok = await tryBiometricUnlock();
      if (ok) setLocked(false);
      return ok;
    } finally {
      unlockingRef.current = false;
    }
  }, []);

  // Re-engage the biometric lock when the app leaves the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background' || unlockingRef.current || !userRef.current) return;
      void biometricStore.get().then((on) => { if (on) setLocked(true); });
    });
    return () => sub.remove();
  }, []);

  const selectChild = useCallback((id: string) => {
    setSelectedChildId(id);
    void childStore.set(id);
  }, []);

  const refreshChildren = useCallback(async () => {
    if (userRef.current) await loadChildren(userRef.current);
  }, [loadChildren]);

  const value = useMemo<AuthState>(() => ({
    user,
    restoring,
    locked,
    children,
    selectedChildId,
    selectedChild: children.find((c) => childIdOf(c) === selectedChildId) ?? null,
    isParent: user?.role === 'PARENT',
    login, logout, unlock, selectChild, refreshChildren,
  }), [user, restoring, locked, children, selectedChildId, login, logout, unlock, selectChild, refreshChildren]);

  return <AuthContext.Provider value={value}>{node}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Query suffix scoping /me/* calls to the selected child (parents only). */
export function useStudentQuery(): string {
  const { isParent, selectedChildId } = useAuth();
  return isParent ? studentQuery(selectedChildId) : '';
}
