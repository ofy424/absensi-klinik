import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import type { MeResponse, PublicSettings, User } from '../types';

interface LoginResponse {
  user: User;
  settings: PublicSettings;
  serverNow: number;
}

interface AuthContextValue {
  user: User | null;
  settings: PublicSettings | null;
  loading: boolean;
  login: (username: string, pin: string) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<MeResponse>('auth.me');
      setUser(data.user);
      setSettings(data.settings);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<MeResponse>('auth.me')
      .then((data) => {
        if (!active) return;
        setUser(data.user);
        setSettings(data.settings);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
    };
    window.addEventListener('ams:session-expired', onExpired);
    return () => window.removeEventListener('ams:session-expired', onExpired);
  }, []);

  const login = useCallback(async (username: string, pin: string) => {
    const data = await api<LoginResponse>('auth.login', { username, pin });
    setUser(data.user);
    setSettings(data.settings);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('auth.logout');
    } catch {
      // Sesi lokal tetap dihapus meskipun server tidak dapat dijangkau.
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, settings, loading, login, logout, refresh }),
    [user, settings, loading, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth harus dipakai di dalam AuthProvider.');
  return context;
}
