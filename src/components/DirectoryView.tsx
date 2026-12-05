import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useApp } from '../store';
import { useForms } from '../useForms';
import { areaName, atVet, coverOf, EMPTY_FILTERS, load, matchesFilters, nameOf, needOptions, openCases, parts, problemOf, sortByName, store, vaccine, zonesOf, type Filters } from '../utils';
import { Img } from './Img';
import { Select } from './Form';

export function DirectoryView() {
  const { db, canEdit } = useApp();
  const { animalForm } = useForms();
  const loc = useLocation();
  const needs = needOptions(db);
  const [f, setF] = useState<Filters>(() => {
    const need = (loc.state as { need?: string } | null)?.need;
    const saved = { ...EMPTY_FILTERS, ...load<Partial<Filters>>('pp_filters', {}) };
    // A filter saved by an older version of the site may no longer exist.
    if (!needs.some(n => n[0] === saved.need)) saved.need = '';
    return need ? { ...EMPTY_FILTERS, need } : saved;
  });
  useEffect(() => { store('pp_filters', f); }, [f]);
  const upd = (p: Partial<Filters>) => setF(x => ({ ...x, ...p }));

  const list = db.animals
    .filter(a => matchesFilters(db, a, f))
    .sort((a, b) => Number(openCases(db, b['Animal ID']).length > 0) - Number(openCases(db, a['Animal ID']).length > 0) || sortByName(a, b));
  const dogs = list.filter(a => a.Species === 'Dog').length;
  const cats = list.filter(a => a.Species === 'Cat').length;
  const other = list.length - dogs - cats;
  const areaOpts = db.areas.filter(a => !f.zone || a.Zone === f.zone).map(a => [a['Area ID'], a['Area Name']] as [string, string]);
  const total = (sp: string) => db.animals.filter(a => a.Species === sp).length;

  return (
    <>
      <section className="band">
        <div className="in">
          <h1 className="h1m">Campus directory</h1>
          <p className="sub">{db.animals.length} animals recorded: {total('Dog')} dogs, {total('Cat')} cats</p>
        </div>
      </section>
      <div className="wrap">
        <div className="filters">
          <label className="w">Search<input type="search" placeholder="Name, ID, markings" value={f.q} onChange={e => upd({ q: e.target.value })} /></label>
          <div className="w">Species
            <div className="seg">
              {['All', 'Dog', 'Cat'].map(s => (
                <button key={s} className={f.sp === s ? 'on' : ''} aria-pressed={f.sp === s} onClick={() => upd({ sp: s })}>{s === 'All' ? 'All' : s + 's'}</button>
              ))}
            </div>
          </div>
          <label>Zone<Select value={f.zone} options={zonesOf(db)} empty="All zones" onChange={zone => upd({ zone, area: '' })} /></label>
          <label>Area<Select value={f.area} options={areaOpts} empty="All areas" onChange={area => upd({ area })} /></label>
          <label>Status<Select value={f.status} options={db.lists['Animal Status'] ?? []} empty="Any status" onChange={status => upd({ status })} /></label>
          <label>Needs attention<Select value={f.need} options={needs} empty="Any" onChange={need => upd({ need })} /></label>
        </div>
        <div className="sec">
          <span><b>{list.length}</b> shown: {dogs} dogs, {cats} cats{other > 0 && `, ${other} species unknown`}</span>
          <span className="row">
            <button className="btn" onClick={() => setF(EMPTY_FILTERS)}>Clear filters</button>
            {canEdit && <button className="btn pri" onClick={() => animalForm()}>+ Add animal</button>}
          </span>
        </div>
        {list.length ? (
          <div className="grid">
            {list.map(a => {
              const oc = openCases(db, a['Animal ID']);
              const st = a.Status;
              const cls = st === 'Missing' ? 'miss' : /Deceased|Adopted|Relocated/.test(st) ? 'gone' : '';
              return (
                <Link key={a['Animal ID']} to={`/animal/${a['Animal ID']}`} className="card">
                  <Img src={coverOf(db, a)} animal={a} alt={nameOf(a)} w={400} />
                  <div className="nm"><b className={a.Name ? '' : 'nr'}>{nameOf(a)}</b><span className="tag">{a['Animal ID']}</span></div>
                  <div className="sub2">{parts(a.Species || 'Species unknown', areaName(db, a['Area ID']))}</div>
                  <div className="badges">
                    {oc.length ? <span className="st inj">{oc.some(atVet) ? 'With vet' : 'Injured'}: {problemOf(oc.find(atVet) ?? oc[0])}</span> : <span className={`st ${cls}`}>{st || 'Status unknown'}</span>}
                    {st === 'Active on campus' && vaccine(a).status === 'Overdue' && <span className="st miss">Vaccine due</span>}
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="empty">No animals match these filters.</div>
        )}
      </div>
    </>
  );
}
