import { Link, useNavigate } from 'react-router';
import { useApp } from '../store';
import type { Case } from '../types';
import {
  ago, areaName, atVet, caseDay, coverOf, findAnimal, hasVetTracking, medInfo, medsOf, nameOf, OPEN_STATUSES, parts, photosOf, problemOf,
  SEVERITIES, sevClass, sevLabel, sevRank, updatesOf, vaccine, vetLine
} from '../utils';
import { Img } from './Img';

export function HomeView() {
  const { db, canEdit } = useApp();
  const navigate = useNavigate();
  const rows = db.cases
    .filter(c => OPEN_STATUSES.includes(c['Case Status']) && findAnimal(db, c['Animal ID']))
    .sort((a, b) => sevRank(a.Severity) - sevRank(b.Severity) || String(b['Date Reported']).localeCompare(String(a['Date Reported'])));
  const animalCount = new Set(rows.map(c => c['Animal ID'])).size;
  const onCampusRows = rows.filter(c => !atVet(c));
  const vetRows = rows.filter(atVet);
  const vetCount = new Set(vetRows.map(c => c['Animal ID'])).size;
  // Show the vet section when the Sheet is set up for it, or when any case is already marked With vet.
  const vetOn = hasVetTracking(db) || vetRows.length > 0;
  // The vet gives the medicines of animals at the clinic, so only the team's own doses are counted.
  let doses = 0;
  onCampusRows.forEach(c => medsOf(db, c['Case ID']).forEach(m => { if (medInfo(m).status === 'Ongoing') doses += Number(m['Times per Day']) || 0; }));
  const unrated = rows.filter(c => !SEVERITIES.includes(c.Severity)).length;

  const onCampus = db.animals.filter(a => a.Status === 'Active on campus');
  const watch: [string, number, string][] = [
    ['vaccine', onCampus.filter(a => vaccine(a).status === 'Overdue').length, 'with rabies vaccine overdue'],
    ['novax', onCampus.filter(a => vaccine(a).status === 'No record').length, 'with no rabies record'],
    ['unster', onCampus.filter(a => a.Sterilised === 'No').length, 'not sterilised'],
    ['nophoto', onCampus.filter(a => !photosOf(db, a['Animal ID']).length).length, 'without a photo']
  ];

  return (
    <>
      <section className="band">
        <div className="in">
          <div className="big"><b>{animalCount}</b><h1>{animalCount === 1 ? 'animal needs' : 'animals need'} care right now</h1></div>
          <div className="chips">
            {SEVERITIES.map(s => {
              const n = rows.filter(c => c.Severity === s).length;
              return n ? <span key={s} className="chip"><i className={`dot d-${s}`} />{n} {s}</span> : null;
            })}
            {vetCount > 0 && <span className="chip"><i className="dot d-vet" />{vetCount} with the vet</span>}
            {unrated > 0 && <span className="chip"><i className="dot d-none" />{unrated} not rated</span>}
            <span className="chip">{doses} medicine doses due today</span>
          </div>
        </div>
      </section>
      <div className="wrap">
        {rows.length ? (
          <>
            {(onCampusRows.length > 0 || !vetOn) && (
              <>
                <div className="sec"><h2>{vetOn ? 'Injured on campus' : 'Injured and recovering'}</h2><span className="muted small">Most serious first. Tap an animal for details.</span></div>
                <div className="list">{onCampusRows.map(c => <CaseCard key={c['Case ID']} c={c} />)}</div>
              </>
            )}
            {vetOn && (
              <>
                <div className="sec"><h2>With the vet</h2>{vetRows.length === 0 && <span className="muted small">Nobody is with the vet right now.</span>}</div>
                {vetRows.length > 0 && <div className="list">{vetRows.map(c => <CaseCard key={c['Case ID']} c={c} />)}</div>}
              </>
            )}
          </>
        ) : (
          <>
            <div className="sec"><h2>{vetOn ? 'Injured on campus' : 'Injured and recovering'}</h2></div>
            <div className="empty">No injured animals right now.{canEdit && ' Use “Report injury” when you find one.'}</div>
          </>
        )}
        <div className="sec"><h2>Also keep an eye on</h2></div>
        <div className="row">
          {watch.map(([need, n, label]) => (
            <button key={need} className="btn" onClick={() => navigate('/directory', { state: { need } })}>{n} {label}</button>
          ))}
        </div>
      </div>
    </>
  );
}

/** One case in the home lists. Cases with the vet show the clinic and dates instead of medicines. */
function CaseCard({ c }: { c: Case }) {
  const { db } = useApp();
  const a = findAnimal(db, c['Animal ID'])!;
  const vet = atVet(c);
  const running = medsOf(db, c['Case ID']).filter(m => medInfo(m).status === 'Ongoing').length;
  const last = updatesOf(db, c['Case ID'])[0];
  const status = parts(c['Case Status'], caseDay(c));
  return (
    <Link to={`/animal/${a['Animal ID']}`} className={'case' + (vet ? ' vet' : '')}>
      <Img src={coverOf(db, a)} animal={a} alt={nameOf(a)} w={400} />
      <div>
        <div className="t">
          <h3>{nameOf(a)}</h3>
          <span className="tag">{a['Animal ID']}</span>
          <span className={`pill s-${sevClass(c.Severity)}`}>{sevLabel(c.Severity)}</span>
          {vet && <span className="pill vet">With vet</span>}
        </div>
        <div className="prob">{problemOf(c)}</div>
        <div className="meta">
          <span>{parts(a.Species, areaName(db, a['Area ID']))}</span>
          {status && <span>{status}</span>}
          {vet ? <span>{vetLine(c)}</span> : <span>{running ? `${running} medicine${running > 1 ? 's' : ''} running` : 'No medicine running'}</span>}
          {last?.Date && <span>Last update {ago(last.Date)}</span>}
        </div>
      </div>
    </Link>
  );
}
