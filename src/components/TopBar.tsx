import { NavLink, useLocation } from 'react-router';
import { useApp } from '../store';
import { useForms } from '../useForms';
import { openCases } from '../utils';
import { isDemo } from '../api';
import { DEMO_PASSWORD } from '../demo/demoApi';

export function TopBar() {
  const { db, canEdit, logout, toast } = useApp();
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
          {canEdit
            ? <button className="cta" onClick={() => caseForm(currentAnimal)}>+ Report<span className="wide"> injury</span></button>
            : <button className="cta" onClick={loginForm}><span className="wide">Volunteer login</span><span className="narrow">Log in</span></button>}
        </nav>
      </header>
      {isDemo && (
        <div className="note">Demo with test data. Visitors can only view. Log in with the demo password <b>{DEMO_PASSWORD}</b> to edit. Changes vanish on reload.</div>
      )}
      {canEdit && (
        <div className="note edit">
          Editing on: you can add and change records.
          <button className="linkb" onClick={() => logout().then(() => toast('Logged out. View only.'))}>Log out</button>
        </div>
      )}
    </>
  );
}
