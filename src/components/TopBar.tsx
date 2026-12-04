import { NavLink, useLocation } from 'react-router';
import { useApp } from '../store';
import { useForms } from '../useForms';
import { openCases } from '../utils';
import { isDemo } from '../api';
import { DEMO_PASSWORD } from '../demo/demoApi';

export function TopBar() {
  const { db, canEdit, syncing, token, logout, toast } = useApp();
  const { caseForm, loginForm } = useForms();
  const loc = useLocation();
  const injured = db.animals.filter(a => openCases(db, a['Animal ID']).length).length;
  const currentAnimal = loc.pathname.startsWith('/animal/') ? decodeURIComponent(loc.pathname.slice(8)) : '';

  return (
    <>
      <header className="top">
        <NavLink to="/" className="brand" aria-label="PetPals Care home">
          <svg viewBox="0 0 32 32" aria-hidden="true"><g fill="#ffc845"><ellipse cx="16" cy="21" rx="7" ry="6" /><circle cx="7.5" cy="13" r="3" /><circle cx="12.5" cy="7.5" r="3" /><circle cx="19.5" cy="7.5" r="3" /><circle cx="24.5" cy="13" r="3" /></g></svg>
          PetPals Care
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end className={({ isActive }) => 'tab' + (isActive ? ' on' : '')}>Injured now<span className="n">{injured}</span></NavLink>
          <NavLink to="/directory" className={({ isActive }) => 'tab' + (isActive ? ' on' : '')}>Directory</NavLink>
          {syncing && <span className="sync" role="status" title="Getting the latest data"><i className="sync-dot" aria-hidden="true" /><span className="wide">Updating…</span></span>}
          {canEdit ? (
            <>
              <button className="cta" onClick={() => caseForm(currentAnimal)}>+ Report<span className="wide"> injury</span></button>
              <button
                className="iconbtn"
                aria-label="Log out of editing"
                title="Editing on. Click to log out."
                onClick={() => logout().then(() => toast('Logged out. View only.')).catch(() => toast('Could not log out. Try again.'))}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M9 16l-4-4 4-4" /><path d="M5 12h11" />
                </svg>
                <span className="wide">Log out</span>
                <i className="on-dot" aria-hidden="true" />
              </button>
            </>
          ) : syncing && token ? null : (
            <button className="cta" onClick={loginForm}><span className="wide">Volunteer login</span><span className="narrow">Log in</span></button>
          )}
        </nav>
      </header>
      {isDemo && (
        <div className="note">Demo with test data. Visitors can only view. Log in with the demo password <b>{DEMO_PASSWORD}</b> to edit. Changes vanish on reload.</div>
      )}
    </>
  );
}
