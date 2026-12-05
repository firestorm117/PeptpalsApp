import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, isAuthError, isDemo, isGoneError, reasonOf, UserError } from './api';
import type { DB, SaveResult } from './types';
import { load, normalize, publicCopy, store } from './utils';
import { networkStarted, type FormConfig } from './components/Form';

interface AppState {
  db: DB;
  token: string;
  canEdit: boolean;
  /** True while fresh data is being fetched behind a saved copy. */
  syncing: boolean;
  /** Runs a save, swaps in the fresh data it returns, handles expired logins. */
  save(p: Promise<SaveResult>): Promise<SaveResult>;
  login(password: string): Promise<void>;
  logout(): Promise<void>;
  toast(msg: string): void;
  openForm(cfg: FormConfig): void;
  /** Shows the red Failed banner with a message. */
  fail(msg: string): void;
  /** Brings a form back after a failed background save, unless another form is already open. */
  reopenForm(cfg: FormConfig): void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

interface ProviderProps {
  children: (state: { status: 'loading' | 'error' | 'ready'; error: string; toast: string; pending: number; failure: string; dismissFailure(): void; form: FormConfig | null; closeForm(): void }) => ReactNode;
}

/**
 * The last data seen is kept on the device (without private columns) so the site opens at once;
 * fresh data then replaces it a moment later. Not used in demo mode.
 */
const CACHE_KEY = 'pp_cache_v1';
const savedCopy = (): DB | null => {
  if (isDemo) return null;
  const d = load<DB | null>(CACHE_KEY, null);
  return d && Array.isArray(d.animals) ? normalize({ ...d, canEdit: false }) : null;
};

export function AppProvider({ children }: ProviderProps) {
  const [db, setDbRaw] = useState<DB | null>(savedCopy);
  const setDb = useCallback((d: DB) => {
    const n = normalize(d);
    setDbRaw(n);
    if (!isDemo) store(CACHE_KEY, publicCopy(n));
  }, []);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(true);
  const [token, setTokenState] = useState<string>(() => load('pp_token', ''));
  const [toastMsg, setToastMsg] = useState('');
  const [form, setForm] = useState<FormConfig | null>(null);
  const [pending, setPending] = useState(0);
  const [failure, setFailure] = useState('');
  const dismissFailure = useCallback(() => setFailure(''), []);
  const closeForm = useCallback(() => setForm(null), []);
  const started = useRef(0);
  const applied = useRef(0);

  // Leaving the page mid save would lose it, so ask first.
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  const setToken = useCallback((t: string) => { setTokenState(t); store('pp_token', t); }, []);

  useEffect(() => {
    api.getAll(token)
      .then(d => {
        setDb(d);
        // The server no longer accepts the stored login: fall back to view only.
        if (token && !d.canEdit) setToken('');
      })
      .catch((e: Error) => {
        if (savedCopy()) setToastMsg('Could not refresh. Showing the last saved copy.');
        else setError(e.message);
      })
      .finally(() => setSyncing(false));
    // Load once on start; later updates come back with each save.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(''), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const value = useMemo<AppState | null>(() => {
    if (!db) return null;
    return {
      db,
      token,
      canEdit: db.canEdit,
      syncing,
      toast: setToastMsg,
      openForm: setForm,
      fail: setFailure,
      reopenForm: cfg => setForm(cur => cur ?? cfg),
      async save(p) {
        setFailure('');
        networkStarted();
        const seq = (started.current += 1);
        setPending(n => n + 1);
        try {
          const r = await p;
          // Saves can finish out of order: never replace newer data with older data.
          if (seq > applied.current) { applied.current = seq; setDb(r.data); }
          return r;
        } catch (e) {
          if (isAuthError(e)) {
            setToken('');
            setDb({ ...db, canEdit: false });
            setFailure('Not saved: your login expired. Log in again, then redo the change.');
          } else if (isGoneError(e)) {
            // Someone deleted the animal or case in the Sheet. Show the real data again and say so.
            const msg = reasonOf(e);
            api.getAll(token).then(setDb).catch(() => undefined);
            setFailure('Not saved: ' + msg);
            throw new UserError(msg);
          } else {
            setFailure('Not saved: ' + reasonOf(e));
          }
          throw e;
        } finally {
          setPending(n => n - 1);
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
  }, [db, token, syncing, setToken, setDb]);

  const status = error ? 'error' : value ? 'ready' : 'loading';
  const ui = children({ status, error, toast: toastMsg, pending, failure, dismissFailure, form, closeForm });
  return value ? <Ctx.Provider value={value}>{ui}</Ctx.Provider> : <>{ui}</>;
}
