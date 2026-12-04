import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, isAuthError } from './api';
import type { DB, SaveResult } from './types';
import { load, normalize, store } from './utils';
import type { FormConfig } from './components/Form';

interface AppState {
  db: DB;
  token: string;
  canEdit: boolean;
  /** Runs a save, swaps in the fresh data it returns, handles expired logins. */
  save(p: Promise<SaveResult>): Promise<SaveResult>;
  login(password: string): Promise<void>;
  logout(): Promise<void>;
  toast(msg: string): void;
  openForm(cfg: FormConfig): void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

interface ProviderProps {
  children: (state: { status: 'loading' | 'error' | 'ready'; error: string; toast: string; form: FormConfig | null; closeForm(): void }) => ReactNode;
}

export function AppProvider({ children }: ProviderProps) {
  const [db, setDbRaw] = useState<DB | null>(null);
  const setDb = useCallback((d: DB) => setDbRaw(normalize(d)), []);
  const [error, setError] = useState('');
  const [token, setTokenState] = useState<string>(() => load('pp_token', ''));
  const [toastMsg, setToastMsg] = useState('');
  const [form, setForm] = useState<FormConfig | null>(null);

  const setToken = useCallback((t: string) => { setTokenState(t); store('pp_token', t); }, []);

  useEffect(() => {
    api.getAll(token).then(setDb).catch((e: Error) => setError(e.message));
    // Load once on start; later updates come back with each save.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(''), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // If the server says the stored login is no longer valid, fall back to view only.
  useEffect(() => {
    if (db && token && !db.canEdit) setToken('');
  }, [db, token, setToken]);

  const value = useMemo<AppState | null>(() => {
    if (!db) return null;
    return {
      db,
      token,
      canEdit: db.canEdit,
      toast: setToastMsg,
      openForm: setForm,
      async save(p) {
        try {
          const r = await p;
          setDb(r.data);
          return r;
        } catch (e) {
          if (isAuthError(e)) {
            setToken('');
            setDb({ ...db, canEdit: false });
            setToastMsg('Your login expired. Please log in again.');
          } else {
            setToastMsg('Could not save: ' + (e instanceof Error ? e.message : String(e)));
          }
          throw e;
        }
      },
      async login(password) {
        const r = await api.login(password);
        setToken(r.token);
        setDb(r.data);
      },
      async logout() {
        const d = await api.logout(token);
        setToken('');
        setDb(d);
      }
    };
  }, [db, token, setToken, setDb]);

  const status = error ? 'error' : value ? 'ready' : 'loading';
  const ui = children({ status, error, toast: toastMsg, form, closeForm: () => setForm(null) });
  return value ? <Ctx.Provider value={value}>{ui}</Ctx.Provider> : <>{ui}</>;
}
