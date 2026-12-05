import { Link, useNavigate } from 'react-router';
import { useApp } from '../store';
import {
  ago, areaName, caseDay, coverOf, findAnimal, medInfo, medsOf, nameOf, OPEN_STATUSES, parts, problemOf,
  SEVERITIES, sevClass, sevLabel, sevRank, since, updatesOf, vaccine
} from '../utils';
import { Img } from './Img';

export function HomeView() {
  const { db, canEdit } = useApp();
  const navigate = useNavigate();
  const rows = db.cases
    .filter(c => OPEN_STATUSES.includes(c['Case Status']) && findAnimal(db, c['Animal ID']))
    .sort((a, b) => sevRank(a.Severity) - sevRank(b.Severity) || String(b['Date Reported']).localeCompare(String(a['Date Reported'])));
  const animalCount = new Set(rows.map(c => c['Animal ID'])).size;
  let doses = 0;
  rows.forEach(c => medsOf(db, c['Case ID']).forEach(m => { if (medInfo(m).status === 'Ongoing') doses += Number(m['Times per Day']) || 0; }));
  const unrated = rows.filter(c => !SEVERITIES.includes(c.Severity)).length;

  const onCampus = db.animals.filter(a => a.Status === 'Active on campus');
  const watch: [string, number, string][] = [
    ['unseen', onCampus.filter(a => (since(a['Last Seen Date']) ?? 0) >= 3).length, 'not seen for 3+ days'],
    ['vaccine', onCampus.filter(a => vaccine(a).status === 'Overdue').length, 'with rabies vaccine overdue'],
    ['unster', onCampus.filter(a => a.Sterilised === 'No').length, 'not sterilised']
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
            {unrated > 0 && <span className="chip"><i className="dot d-none" />{unrated} not rated</span>}
            <span className="chip">{doses} medicine doses due today</span>
          </div>
        </div>
      </section>
      <div className="wrap">
        <div className="sec"><h2>Injured and recovering</h2><span className="muted small">Most serious first. Tap an animal for details.</span></div>
        {rows.length ? (
          <div className="list">
            {rows.map(c => {
              const a = findAnimal(db, c['Animal ID'])!;
              const running = medsOf(db, c['Case ID']).filter(m => medInfo(m).status === 'Ongoing').length;
              const last = updatesOf(db, c['Case ID'])[0];
              const status = parts(c['Case Status'], caseDay(c));
              return (
                <Link key={c['Case ID']} to={`/animal/${a['Animal ID']}`} className="case">
                  <Img src={coverOf(db, a)} animal={a} alt={nameOf(a)} w={400} />
                  <div>
                    <div className="t">
                      <h3>{nameOf(a)}</h3>
                      <span className="tag">{a['Animal ID']}</span>
                      <span className={`pill s-${sevClass(c.Severity)}`}>{sevLabel(c.Severity)}</span>
                    </div>
                    <div className="prob">{problemOf(c)}</div>
                    <div className="meta">
                      <span>{parts(a.Species, areaName(db, a['Area ID']))}</span>
                      {status && <span>{status}</span>}
                      <span>{running ? `${running} medicine${running > 1 ? 's' : ''} running` : 'No medicine running'}</span>
                      {last?.Date && <span>Last update {ago(last.Date)}</span>}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="empty">No injured animals right now.{canEdit && ' Use “Report injury” when you find one.'}</div>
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
