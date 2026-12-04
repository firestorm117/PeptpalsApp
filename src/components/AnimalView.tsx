import { useCallback, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api } from '../api';
import { useApp } from '../store';
import { useForms } from '../useForms';
import type { Animal, Case } from '../types';
import {
  addDays, ago, areaName, caseDay, cellOf, dayNum, extraAnimalFields, findAnimal, inputTypeFor, fmtDate, medInfo, medsOf, nameOf, OPEN_STATUSES, openCases,
  parts, photosOf, problemOf, sevClass, sevLabel, today, updatesOf, vaccine
} from '../utils';
import { Gallery } from './Gallery';

const NR = <span className="nr">Not recorded</span>;

/** One line of the details list. Shows "Not recorded" when there is no value. */
function Info({ label, children }: { label: string; children?: ReactNode }) {
  const empty = children == null || children === '' || children === false;
  return <><dt>{label}</dt><dd>{empty ? NR : children}</dd></>;
}

export function AnimalView() {
  const { id = '' } = useParams();
  const { db } = useApp();
  const a = findAnimal(db, id) ?? findAnimal(db, id.toUpperCase());
  if (!a) {
    return (
      <div className="wrap"><div className="empty" style={{ marginTop: 32 }}>No animal with ID {id}. <Link to="/directory">Open the directory</Link></div></div>
    );
  }
  return <AnimalPage a={a} />;
}

function AnimalPage({ a }: { a: Animal }) {
  const { db, token, canEdit, save, toast } = useApp();
  const forms = useForms();
  const navigate = useNavigate();
  const loc = useLocation();
  const [photoIndex, setPhotoIndex] = useState(0);
  const onIndex = useCallback((i: number) => setPhotoIndex(i), []);
  const id = a['Animal ID'];
  const name = nameOf(a);
  const photos = photosOf(db, id);
  const oc = openCases(db, id);
  const vac = vaccine(a);
  const closed = db.cases
    .filter(c => c['Animal ID'] === id && !OPEN_STATUSES.includes(c['Case Status']))
    .sort((x, y) => String(y['Date Reported']).localeCompare(String(x['Date Reported'])));
  const st = a.Status;
  const back = () => (loc.key !== 'default' ? navigate(-1) : navigate('/'));

  const setCover = () => {
    const p = photos[photoIndex];
    if (p) save(api.setPrimaryPhoto(token, p['Photo ID'])).then(() => toast('Cover photo changed')).catch(() => undefined);
  };
  const seenToday = () =>
    save(api.saveMany(token, [['animals', { 'Animal ID': id, 'Last Seen Date': today(), Status: 'Active on campus' }]]))
      .then(() => toast('Marked as seen today')).catch(() => undefined);

  const age = a['Approx Age (yrs)'] ? `about ${a['Approx Age (yrs)']} yrs` : '';
  const facts = parts(a.Species, a.Sex, age, areaName(db, a['Area ID']));
  const lastSeen = a['Last Seen Date'];
  const sterilised = a.Sterilised
    ? parts(a.Sterilised, a['Sterilisation Date'] && fmtDate(a['Sterilisation Date']), a['Ear Notch'] === 'Yes' && 'ear notched')
    : '';
  const deworm = a['Deworming Date'];
  const caretaker = parts(a.Caretaker, a['Caretaker Phone']);
  const missingCount = [a.Species, a.Sex, a['Approx Age (yrs)'], a['Colour / Markings'], a.Sterilised, a['Rabies Vaccine Date'], a['Deworming Date'], a.Temperament]
    .filter(v => !v).length;

  return (
    <>
      <section className="band">
        <div className="in">
          <button className="back" onClick={back}>‹ Back</button>
          <div className="ahead">
            <div>
              <span className="tag gold">{id}</span>
              <h1>{name}</h1>
              {facts && <p className="sub">{facts}</p>}
            </div>
            <div className="row">
              <span className="chip">{oc.length ? <><i className={`dot d-${sevClass(oc[0].Severity)}`} />Injured</> : st || 'Status not recorded'}</span>
              {canEdit && <button className="cta" onClick={() => forms.animalForm(a)}>Edit details</button>}
            </div>
          </div>
        </div>
      </section>
      <div className="wrap">
        <div className="two">
          <div>
            <div className="panel">
              <Gallery animal={a} photos={photos} onIndex={onIndex} />
              <div className="row mt">
                {canEdit && <button className="btn pri" onClick={() => forms.photoForm(id)}>+ Add photos</button>}
                {canEdit && photos.length > 1 && <button className="btn" onClick={setCover}>Make this the cover</button>}
                <span className="muted small">{photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'}` : 'No photos yet'}</span>
              </div>
            </div>
            <div className="panel">
              <h2>Health and care</h2>
              <dl className="kv">
                <Info label="Status">{st}</Info>
                <Info label="Last seen">{lastSeen && (dayNum(lastSeen) != null ? `${fmtDate(lastSeen)} (${ago(lastSeen)})` : fmtDate(lastSeen))}</Info>
                <Info label="Sterilised">{sterilised}</Info>
                <Info label="Rabies vaccine">
                  {a['Rabies Vaccine Date'] ? <>
                    {parts(fmtDate(a['Rabies Vaccine Date']), vac.next && `next ${fmtDate(vac.next)}`)}{' '}
                    <span className={'st' + (vac.status === 'OK' ? '' : ' miss')}>{vac.status}</span>
                  </> : ''}
                </Info>
                <Info label="Deworming">{deworm && parts(fmtDate(deworm), dayNum(deworm) != null && `next ${fmtDate(addDays(deworm, 90))}`)}</Info>
                <Info label="Colour / markings">{a['Colour / Markings']}</Info>
                <Info label="Temperament">{a.Temperament}</Info>
                {extraAnimalFields(db).map(k => (
                  <Info key={k} label={k}>{inputTypeFor(k) === 'date' ? fmtDate(cellOf(a, k)) : cellOf(a, k)}</Info>
                ))}
                {canEdit && <Info label="Caretaker">{caretaker}</Info>}
                {a.Notes && <Info label="Notes">{a.Notes}</Info>}
              </dl>
              {canEdit && missingCount >= 3 && (
                <p className="small muted">Some details are missing. Use <b>Edit details</b> to add what you know; leave the rest blank.</p>
              )}
              {canEdit && st !== 'Deceased' && st !== 'Adopted' && st !== 'Relocated' && (
                <div className="row mt"><button className="btn" onClick={seenToday}>Seen today</button></div>
              )}
            </div>
          </div>
          <div>
            {oc.length ? oc.map(c => <CasePanel key={c['Case ID']} c={c} />) : (
              <div className="panel">
                <h2>No current injury</h2>
                {canEdit && <><p className="muted">Found {name} hurt or sick? Start a case so everyone can follow treatment.</p>
                  <button className="btn warn" onClick={() => forms.caseForm(id)}>Report injury</button></>}
              </div>
            )}
            {closed.length > 0 && (
              <div className="panel">
                <h2>Past cases</h2>
                {closed.map(c => {
                  const meds = medsOf(db, c['Case ID']).map(m => m.Medicine).filter(Boolean).join(', ');
                  return (
                    <details key={c['Case ID']} className="hist">
                      <summary>{parts(fmtDate(c['Date Reported']), problemOf(c), c['Case Status'])}</summary>
                      {c.Description && <p>{c.Description}</p>}
                      <p className="small muted">{parts(c['Date Closed'] && `Closed ${fmtDate(c['Date Closed'])}`, `Medicines: ${meds || 'none recorded'}`)}</p>
                    </details>
                  );
                })}
              </div>
            )}
            {oc.length > 0 && canEdit && <div className="panel"><button className="btn warn" onClick={() => forms.caseForm(id)}>Report another problem</button></div>}
          </div>
        </div>
      </div>
    </>
  );
}

function CasePanel({ c }: { c: Case }) {
  const { db, canEdit } = useApp();
  const forms = useForms();
  const meds = medsOf(db, c['Case ID']);
  const ups = updatesOf(db, c['Case ID']);
  const cost = meds.reduce((s, m) => s + (Number(m['Cost (INR)']) || 0), 0) + (Number(c['Other Cost (INR)']) || 0);
  const reported = parts(c['Date Reported'] && fmtDate(c['Date Reported']), c['Reported By'] && `by ${c['Reported By']}`, caseDay(c));
  return (
    <div className="panel inj">
      <div className="hd">
        <div><span className="muted small">{parts(c['Case ID'], c['Case Status'])}</span><h2>{problemOf(c)}</h2></div>
        <span className={`pill s-${sevClass(c.Severity)}`}>{sevLabel(c.Severity)}</span>
      </div>
      {c.Description ? <p>{c.Description}</p> : <p className="nr">No description yet.</p>}
      <dl className="kv">
        <Info label="Reported">{reported}</Info>
        <Info label="Vet / clinic">{c['Vet / Clinic']}</Info>
        {canEdit && <Info label="Cost so far">{cost ? `₹${cost.toLocaleString('en-IN')}` : ''}</Info>}
      </dl>
      <h3 className="mt2">Medicines</h3>
      {meds.length ? meds.map(m => {
        const mi = medInfo(m);
        const times = Number(m['Times per Day']) ? `${m['Times per Day']}x a day` : '';
        const schedule = [times, m.Timing].filter(Boolean).join(': ');
        return (
          <div className="med" key={m['Med ID']}>
            <div className="row between">
              <b>{m.Medicine || 'Unnamed medicine'}</b>
              {mi.status && <span className={'st' + (mi.status === 'Ongoing' ? ' inj' : '')}>{mi.status}</span>}
            </div>
            {(m.Dose || m.Route || schedule) && (
              <div className="meta">{m.Dose && <span>{m.Dose}</span>}{m.Route && <span>{m.Route}</span>}{schedule && <span>{schedule}</span>}</div>
            )}
            {mi.days > 0 ? <>
              <div className="bar"><i style={{ width: `${Math.round((mi.day / mi.days) * 100)}%` }} /></div>
              <div className="small muted">Day {mi.day} of {mi.days}, ends {fmtDate(mi.end)}</div>
            </> : <div className="small nr">Start date or number of days not recorded</div>}
            {m.Notes && <div className="small">{m.Notes}</div>}
          </div>
        );
      }) : <p className="muted">No medicines added.</p>}
      <h3 className="mt2">Updates</h3>
      {ups.length ? (
        <ul className="tl">
          {ups.map(u => (
            <li key={u['Update ID']}>
              <time>{parts(fmtDate(u.Date), u.By) || 'Date not recorded'}</time>
              <div>{u.Update || <span className="nr">No text</span>}</div>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No updates yet.</p>}
      {canEdit && (
        <div className="row mt">
          <button className="btn pri" onClick={() => forms.medForm(c['Case ID'])}>+ Medicine</button>
          <button className="btn" onClick={() => forms.updateForm(c['Case ID'])}>+ Update</button>
          <button className="btn" onClick={() => forms.statusForm(c['Case ID'])}>Change status</button>
        </div>
      )}
    </div>
  );
}
