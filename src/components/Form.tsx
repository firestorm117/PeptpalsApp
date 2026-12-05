import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAuthError } from '../api';
import { useApp } from '../store';

export type FieldType = 'text' | 'number' | 'date' | 'select' | 'textarea' | 'file' | 'password' | 'tel';
export type Option = string | [value: string, label: string];

export interface Field {
  k: string;
  label?: string;
  type?: FieldType;
  options?: Option[];
  req?: boolean;
  full?: boolean;
  hint?: string;
}

export interface Values {
  text: Record<string, string>;
  num: (k: string) => number | '';
  files: (k: string) => File[];
}

export interface FormConfig {
  title: string;
  intro?: string;
  fields: Field[];
  initial?: object;
  /** Files kept when a form is reopened after a failed background save. */
  initialFiles?: Record<string, File[]>;
  /** Message shown when a form is reopened after a failed background save. */
  initialError?: string;
  submitLabel?: string;
  onSave(v: Values): Promise<void>;
}

/** Throw this from onSave to show its message in the form instead of the generic one. */
export class UserError extends Error {}

/**
 * A form closes as soon as its save reaches the network, and the save finishes in the background.
 * store.save calls this the moment a request starts; the form that is submitting reacts to it.
 */
let detachHook: (() => void) | null = null;
export const networkStarted = () => detachHook?.();

export function Select({ id, value, options, empty, onChange }: {
  id?: string; value: string; options: Option[]; empty?: string; onChange(v: string): void;
}) {
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)}>
      {empty != null && <option value="">{empty}</option>}
      {options.map(o => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
  );
}

export function FormModal({ cfg, onClose }: { cfg: FormConfig; onClose(): void }) {
  const [text, setText] = useState<Record<string, string>>(() =>
    Object.fromEntries(cfg.fields.map(f => [f.k, (cfg.initial as Record<string, unknown> | undefined)?.[f.k] == null ? '' : String((cfg.initial as Record<string, unknown>)[f.k])]))
  );
  const { reopenForm } = useApp();
  const [files, setFiles] = useState<Record<string, File[]>>(() => cfg.initialFiles ?? {});
  const [err, setErr] = useState(cfg.initialError ?? '');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const firstRef = useRef<HTMLElement | null>(null);

  // Focus the first box once, when the form opens. Not on phones: it would pop the keyboard up and scroll the form.
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)').matches) firstRef.current?.focus();
  }, []);

  // Escape closes the form unless a save is running. Kept apart from the focus effect so a save never moves focus.
  const live = useRef({ busy, onClose });
  live.current = { busy, onClose };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !live.current.busy) live.current.onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    for (const f of cfg.fields) {
      const empty = f.type === 'file' ? !(files[f.k]?.length) : !text[f.k]?.trim();
      if (f.req && empty) { setErr(`${f.label ?? f.k} is required.`); return; }
    }
    setErr('');
    setBusy(true);
    const trimmed = Object.fromEntries(Object.entries(text).map(([k, v]) => [k, v.trim()]));
    // Checks run first and stay in the form. Once the save reaches the network the form closes and the
    // save finishes in the background, so the volunteer can keep working.
    let detached = false;
    const hook = () => { if (!detached) { detached = true; onClose(); } };
    detachHook = hook;
    try {
      await cfg.onSave({
        text: trimmed,
        num: k => (trimmed[k] === '' || trimmed[k] == null ? '' : Number(trimmed[k])),
        files: k => files[k] ?? []
      });
      if (!detached) onClose();
    } catch (ex) {
      if (!detached) {
        setBusy(false);
        setErr(ex instanceof UserError ? ex.message : 'Not saved. Check your connection and try again.');
      } else if (!(ex instanceof UserError) && !isAuthError(ex)) {
        // The background save failed (no signal, say). Bring the form back with everything typed so nothing is lost.
        reopenForm({ ...cfg, initial: { ...(cfg.initial ?? {}), ...trimmed }, initialFiles: files, initialError: 'Not saved, nothing was lost. Check your connection and press save again.' });
      }
    } finally {
      if (detachHook === hook) detachHook = null;
    }
  }

  const set = (k: string) => (v: string) => setText(t => ({ ...t, [k]: v }));

  return (
    <div className="ovl" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="mt">
        {busy && <div className="saving" role="status"><i className="spin" />Saving. This can take a few seconds.</div>}
        <h2 id="mt">{cfg.title}</h2>
        {cfg.intro && <p className="muted small intro">{cfg.intro}</p>}
        <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
          <fieldset className="fields" disabled={busy}>
          {cfg.fields.map((f, i) => {
            const id = 'f_' + f.k.replace(/\W/g, '');
            const ref = i === 0 ? (el: HTMLElement | null) => { firstRef.current = el; } : undefined;
            let input;
            if (f.type === 'select') {
              input = (
                <select id={id} ref={ref} value={text[f.k]} onChange={e => set(f.k)(e.target.value)}>
                  <option value="">{f.req ? 'Choose…' : ''}</option>
                  {(f.options ?? []).map(o => {
                    const [v, l] = Array.isArray(o) ? o : [o, o];
                    return <option key={v} value={v}>{l}</option>;
                  })}
                </select>
              );
            } else if (f.type === 'textarea') {
              input = <textarea id={id} ref={ref} value={text[f.k]} onChange={e => set(f.k)(e.target.value)} />;
            } else if (f.type === 'file') {
              input = <input id={id} ref={ref} type="file" accept="image/*" multiple onChange={e => setFiles(s => ({ ...s, [f.k]: [...(e.target.files ?? [])] }))} />;
            } else {
              // A date typed in the Sheet as free text (e.g. "March 2025") would be wiped by a date picker,
              // so show it as plain text instead and let the volunteer fix it.
              const oddDate = f.type === 'date' && !!text[f.k] && !/^\d{4}-\d{2}-\d{2}$/.test(text[f.k]);
              const isPw = f.type === 'password';
              input = (
                <input id={id} ref={ref} type={isPw ? (showPw ? 'text' : 'password') : oddDate ? 'text' : f.type ?? 'text'} value={text[f.k]} onChange={e => set(f.k)(e.target.value)}
                  {...(f.type === 'number' ? { min: 0, step: 'any', inputMode: 'decimal' as const } : {})}
                  {...(isPw ? { autoComplete: 'current-password', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } : {})} />
              );
              if (isPw) {
                input = (
                  <span className="pw">
                    {input}
                    <button type="button" className="pwtoggle" aria-pressed={showPw} onClick={() => setShowPw(v => !v)}>
                      {showPw ? 'Hide' : 'Show'}
                    </button>
                  </span>
                );
              }
            }
            return (
              <label key={f.k} className={f.full ? 'full' : undefined}>
                <span>{f.label ?? f.k}{f.req && <span className="req"> *</span>}</span>
                {input}
                {f.type === 'file' && !!files[f.k]?.length && <span className="hint">{files[f.k].length} photo{files[f.k].length > 1 ? 's' : ''} attached. Pick again to change.</span>}
                {f.hint && <span className="hint">{f.hint}</span>}
                {f.type === 'date' && !!text[f.k] && !/^\d{4}-\d{2}-\d{2}$/.test(text[f.k]) && (
                  <span className="hint">Not a full date in the Sheet. Type it as YYYY-MM-DD, or clear it if unknown.</span>
                )}
              </label>
            );
          })}
          </fieldset>
          <div className="err full" role="alert">{err}</div>
          <div className="row full end savebar">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="btn pri" disabled={busy}>{busy ? 'Saving…' : cfg.submitLabel ?? 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
