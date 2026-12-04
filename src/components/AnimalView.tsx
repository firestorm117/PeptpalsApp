import { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api } from '../api';
import { useApp } from '../store';
import { useForms } from '../useForms';
import type { Animal, Case } from '../types';
import { addDays, ago, areaName, findAnimal, fmtDate, medInfo, medsOf, OPEN_STATUSES, openCases, photosOf, since, today, updatesOf, vaccine } from '../utils';
import { Gallery } from './Gallery';

export function AnimalView() {
  const { id = '' } = useParams();
  const { db } = useApp();
  const a = findAnimal(db, id.toUpperCase());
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

  const facts = [a.Species, a.Sex, a['Approx Age (yrs)'] ? `about ${a['Approx Age (yrs)']} yrs` : '', areaName(db, a['Area ID'])].filter(Boolean).join(' · ');

  return (
    <>
      <section className="band">
        <div className="in">
          <button className="back" onClick={back}>‹ Back</button>
          <div className="ahead">
            <div>
              <span className="tag gold">{id}</span>
              <h1>{a.Name}</h1>
              <p className="sub">{facts}</p>
            </div>
            <div className="row">
              <span className="chip">{oc.length ? <><i className={`dot d-${oc[0].Severity}`} />Injured</> : st}</span>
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
                <span className="muted small">{photos.length} photo{photos.length === 1 ? '' : 's'}</span>
              </div>
            </div>
            <div className="panel">
              <h2>Health and care</h2>
              <dl className="kv">
                <dt>Status</dt><dd>{st}</dd>
                <dt>Last seen</dt><dd>{fmtDate(a['Last Seen Date']) || 'Unknown'}{a['Last Seen Date'] && ` (${ago(a['Last Seen Date'])})`}</dd>
                <dt>Sterilised</dt><dd>{a.Sterilised || 'Unknown'}{a['Sterilisation Date'] && `, ${fmtDate(a['Sterilisation Date'])}`}{a['Ear Notch'] === 'Yes' && ', ear notched'}</dd>
                <dt>Rabies vaccine</dt>
                <dd>{a['Rabies Vaccine Date'] && `${fmtDate(a['Rabies Vaccine Date'])}, next ${fmtDate(vac.next)} `}<span className={'st' + (vac.status === 'OK' ? '' : ' miss')}>{vac.status}</span></dd>
                <dt>Deworming</dt><dd>{a['Deworming Date'] ? `${fmtDate(a['Deworming Date'])}, next ${fmtDate(addDays(a['Deworming Date'], 90))}` : 'Not recorded'}</dd>
                <dt>Colour / markings</dt><dd>{a['Colour / Markings']}</dd>
                <dt>Temperament</dt><dd>{a.Temperament}</dd>
                {a.Caretaker && <><dt>Caretaker</dt><dd>{a.Caretaker}{a['Caretaker Phone'] ? `, ${a['Caretaker Phone']}` : ''}</dd></>}
                {a.Notes && <><dt>Notes</dt><dd>{a.Notes}</dd></>}
              </dl>
              {canEdit && (st === 'Active on campus' || st === 'Missing') && <div className="row mt"><button className="btn" onClick={seenToday}>Seen today</button></div>}
            </div>
          </div>
          <div>
            {oc.length ? oc.map(c => <CasePanel key={c['Case ID']} c={c} />) : (
              <div className="panel">
                <h2>No current injury</h2>
                {canEdit && <><p className="muted">Found {a.Name} hurt or sick? Start a case so everyone can follow treatment.</p>
                  <button className="btn warn" onClick={() => forms.caseForm(id)}>Report injury</button></>}
              </div>
            )}
            {closed.length > 0 && (
              <div className="panel">
                <h2>Past cases</h2>
                {closed.map(c => (
                  <details key={c['Case ID']} className="hist">
                    <summary>{fmtDate(c['Date Reported'])}: {c['Problem Type']} · {c['Case Status']}</summary>
                    <p>{c.Description}</p>
                    <p className="small muted">Closed {fmtDate(c['Date Closed'])}. Medicines: {medsOf(db, c['Case ID']).map(m => m.Medicine).join(', ') || 'none'}</p>
                  </details>
                ))}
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
  return (
    <div className="panel inj">
      <div className="hd">
        <div><span className="muted small">{c['Case ID']} · {c['Case Status']}</span><h2>{c['Problem Type']}</h2></div>
        <span className={`pill s-${c.Severity}`}>{c.Severity}</span>
      </div>
      <p>{c.Description}</p>
      <dl className="kv">
        <dt>Reported</dt><dd>{fmtDate(c['Date Reported'])}{c['Reported By'] && ` by ${c['Reported By']}`} (day {(since(c['Date Reported']) ?? 0) + 1})</dd>
        <dt>Vet / clinic</dt><dd>{c['Vet / Clinic'] || 'Not yet'}</dd>
        {canEdit && <><dt>Cost so far</dt><dd>₹{cost.toLocaleString('en-IN')}</dd></>}
      </dl>
      <h3 className="mt2">Medicines</h3>
      {meds.length ? meds.map(m => {
        const mi = medInfo(m);
        return (
          <div className="med" key={m['Med ID']}>
            <div className="row between"><b>{m.Medicine}</b><span className={'st' + (mi.status === 'Ongoing' ? ' inj' : '')}>{mi.status}</span></div>
            <div className="meta"><span>{m.Dose}</span><span>{m.Route}</span><span>{m['Times per Day']}x a day{m.Timing ? `: ${m.Timing}` : ''}</span></div>
            {mi.days > 0 && <>
              <div className="bar"><i style={{ width: `${Math.round((mi.day / mi.days) * 100)}%` }} /></div>
              <div className="small muted">Day {mi.day} of {mi.days}, ends {fmtDate(mi.end)}</div>
            </>}
            {m.Notes && <div className="small">{m.Notes}</div>}
          </div>
        );
      }) : <p className="muted">No medicines added.</p>}
      <h3 className="mt2">Updates</h3>
      {ups.length ? (
        <ul className="tl">
          {ups.map(u => <li key={u['Update ID']}><time>{fmtDate(u.Date)}{u.By && ` · ${u.By}`}</time><div>{u.Update}</div></li>)}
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
