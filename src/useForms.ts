import { useNavigate } from 'react-router';
import { api, reasonOf, UserError } from './api';
import { useApp } from './store';
import type { Animal, Draft, SaveItem } from './types';
import { type Field, type Values } from './components/Form';
import { ageYears, areaName, atVet, BIRTH, CARE_ON_CAMPUS, CARE_WITH_VET, dobFromAge, extraAnimalFields, fmtDate, hasBirthDates, hasVetTracking, inputTypeFor, nameOf, OPEN_STATUSES, openCases, problemOf, shrinkImage, sortByName, today, load, store } from './utils';

const myName = () => load('pp_name', '');
const rememberName = (n: string) => { if (n) store('pp_name', n); };

/** Copies the listed text fields, plus numeric ones as numbers. */
function pick(v: Values, text: string[], nums: string[] = []): Draft {
  const out: Draft = {};
  text.forEach(k => { out[k] = v.text[k] ?? ''; });
  nums.forEach(k => { out[k] = v.num(k); });
  return out;
}

export function useForms() {
  const app = useApp();
  const { db, token, save, toast, openForm } = app;
  const navigate = useNavigate();
  const L = (k: string) => db.lists[k] ?? [];
  const vetOn = hasVetTracking(db);
  const careOptions = () => (L('Care Location').length ? L('Care Location') : [CARE_ON_CAMPUS, CARE_WITH_VET]);
  const areaOptions = (): [string, string][] =>
    db.areas.filter(a => a['Area ID']).map(a => [a['Area ID'], (a.Zone ? a.Zone + ': ' : '') + (a['Area Name'] || a['Area ID'])]);
  const animalOptions = (): [string, string][] =>
    db.animals
      .filter(a => a['Animal ID'] && a.Status !== 'Deceased')
      .sort(sortByName)
      .map(a => [a['Animal ID'], `${nameOf(a)} (${a['Animal ID']}, ${areaName(db, a['Area ID'])})`]);

  async function uploadFiles(files: File[], meta: { animalId: string; caseId?: string; caption?: string; date?: string; by?: string; primary?: boolean }) {
    for (let i = 0; i < files.length; i += 1) {
      try {
        const dataUrl = await shrinkImage(files[i]);
        await save(api.uploadPhoto(token, { ...meta, dataUrl, primary: i === 0 && !!meta.primary }));
      } catch (e) {
        // Photos already sent must not be sent again when the form reopens, so report the partial result instead.
        if (i === 0) throw e;
        app.fail(`${i} of ${files.length} photos were added, the rest failed: ${reasonOf(e)} Add the rest again.`);
        throw new UserError('Some photos were not added.');
      }
    }
  }

  /** For a new animal or case: the record is already saved, so a failed photo must not bring the form back (it would add a second record). */
  async function uploadAfterSave(files: File[], meta: Parameters<typeof uploadFiles>[1]) {
    try { await uploadFiles(files, meta); } catch { toast('Saved, but the photos did not upload. Add them from the animal page.'); }
  }

  /** Moves to a new page only if the volunteer is still where they pressed save. */
  function goIfStillHere() {
    const p = window.location.pathname;
    return (to: string) => { if (window.location.pathname === p) navigate(to); };
  }

  function animalForm(a?: Animal) {
    const birthOn = hasBirthDates(db);
    const fields: Field[] = [
      { k: 'Name', req: true }, { k: 'Species', type: 'select', options: L('Species'), req: true },
      { k: 'Sex', type: 'select', options: L('Sex') }, { k: 'Approx Age (yrs)', type: 'number', hint: birthOn ? 'Saved as a birth date, so the age keeps itself up to date.' : undefined },
      ...(birthOn ? [{ k: BIRTH, label: 'Birth date (if known)', type: 'date' } as Field] : []),
      { k: 'Area ID', label: 'Area', type: 'select', options: areaOptions(), req: true },
      { k: 'Status', type: 'select', options: L('Animal Status'), req: true },
      { k: 'Colour / Markings', full: true, hint: 'Helps others recognise the animal' },
      { k: 'Temperament', type: 'select', options: L('Temperament') },
      { k: 'Sterilised', type: 'select', options: L('Yes No') }, { k: 'Rabies Vaccine Date', type: 'date' },
      { k: 'Notes', type: 'textarea', full: true }
    ];
    const extras = extraAnimalFields(db);
    extras.forEach(k => fields.push({ k, type: inputTypeFor(k), hint: 'Extra column from the Animals sheet' }));
    if (!a) fields.push({ k: 'photos', label: 'Photos', type: 'file', full: true, hint: 'Optional. You can pick several.' });
    openForm({
      title: a ? `Edit ${nameOf(a)}` : 'Add an animal',
      intro: a ? undefined : 'An ID like D013 or C009 is given automatically.',
      fields,
      initial: a ? (birthOn ? { ...a, 'Approx Age (yrs)': ageYears(a) ?? '' } : a) : { Status: 'Active on campus' },
      submitLabel: a ? 'Save changes' : 'Add animal',
      async onSave(v) {
        const rec = pick(v, ['Name', 'Species', 'Sex', 'Area ID', 'Status', 'Colour / Markings', 'Temperament', 'Sterilised',
          'Rabies Vaccine Date', 'Notes',
          ...extras.filter(k => inputTypeFor(k) !== 'number')],
          [...(birthOn ? [] : ['Approx Age (yrs)']), ...extras.filter(k => inputTypeFor(k) === 'number')]);
        if (birthOn) {
          // The age is kept as a birth date. A typed birth date wins; otherwise a changed age becomes one.
          const dobIn = String(v.text[BIRTH] ?? '');
          const rawAge = v.num('Approx Age (yrs)');
          const ageIn = rawAge === '' ? null : rawAge;
          const oldDob = String(a?.[BIRTH] ?? '');
          const oldAge = a ? ageYears(a) : null;
          if (dobIn && dobIn > today()) throw new UserError('The birth date cannot be in the future.');
          if (ageIn != null && (ageIn < 0 || ageIn > 30)) throw new UserError('Age should be between 0 and 30 years.');
          if (dobIn && dobIn !== oldDob) rec[BIRTH] = dobIn;
          else if (ageIn != null && ageIn !== oldAge) rec[BIRTH] = dobFromAge(ageIn);
          else if (!dobIn && ageIn == null) rec[BIRTH] = '';
          else rec[BIRTH] = oldDob;
        }
        if (a) {
          rec['Animal ID'] = a['Animal ID'];
          if (rec.Species !== a.Species) { rec.Species = a.Species; toast(`Species stays ${a.Species}: the ID is already given.`); }
        } else {
          rec['Added On'] = today();
        }
        const go = goIfStillHere();
        const r = await save(api.saveMany(token, [['animals', rec]]));
        const id = r.ids[0];
        await uploadAfterSave(v.files('photos'), { animalId: id, date: today(), by: myName() });
        if (!a) { toast(`Added ${rec.Name} as ${id}`); go(`/animal/${id}`); } else toast('Saved');
      }
    });
  }

  function caseForm(animalId = '') {
    openForm({
      title: 'Report an injury or illness',
      intro: 'This puts the animal on the “Injured now” list.',
      fields: [
        { k: 'Animal ID', label: 'Animal', type: 'select', options: animalOptions(), req: true, full: true, hint: 'Not listed? Add the animal in the Directory first.' },
        { k: 'Problem Type', type: 'select', options: L('Problem Type'), req: true },
        { k: 'Severity', type: 'select', options: L('Severity'), req: true },
        ...(vetOn ? [{ k: 'Care Location', label: 'Where is the animal now?', type: 'select' as const, options: careOptions(), req: true, full: true }] : []),
        { k: 'Description', type: 'textarea', req: true, full: true, hint: 'Where is the injury, how did it happen, how is the animal behaving' },
        { k: 'Date Reported', type: 'date', req: true }, { k: 'Reported By', req: true },
        { k: 'Vet / Clinic', hint: vetOn ? 'Required if the animal is with the vet' : undefined }, { k: 'Other Cost (INR)', type: 'number', hint: 'Vet fee, X ray, transport' },
        { k: 'photos', label: 'Photos of the injury', type: 'file', full: true }
      ],
      initial: { 'Animal ID': animalId, 'Date Reported': today(), 'Reported By': myName(), 'Care Location': CARE_ON_CAMPUS },
      submitLabel: 'Start case',
      async onSave(v) {
        const rec = pick(v, ['Animal ID', 'Problem Type', 'Severity', 'Description', 'Date Reported', 'Reported By', 'Vet / Clinic'], ['Other Cost (INR)']);
        rec['Case Status'] = 'Active';
        if (vetOn) {
          const where = v.text['Care Location'] || CARE_ON_CAMPUS;
          rec['Care Location'] = where;
          if (where.toLowerCase() === CARE_WITH_VET.toLowerCase()) {
            if (!rec['Vet / Clinic']) throw new UserError('Enter the name of the vet or clinic.');
            rec['Vet Admitted Date'] = rec['Date Reported'];
          }
        }
        rememberName(v.text['Reported By']);
        const go = goIfStillHere();
        const r = await save(api.saveMany(token, [['cases', rec]]));
        await uploadAfterSave(v.files('photos'), {
          animalId: String(rec['Animal ID']), caseId: r.ids[0], date: String(rec['Date Reported']),
          caption: `${rec['Problem Type']} on ${fmtDate(String(rec['Date Reported']))}`, by: String(rec['Reported By'])
        });
        toast(`Case ${r.ids[0]} started`);
        go(`/animal/${rec['Animal ID']}`);
      }
    });
  }

  function medForm(caseId: string) {
    openForm({
      title: 'Add a medicine',
      intro: 'Follow the vet’s prescription. The end date is worked out from the number of days.',
      fields: [
        { k: 'Medicine', req: true, full: true }, { k: 'Dose', req: true, hint: 'For example 1 tablet, 2 ml' },
        { k: 'Route', type: 'select', options: L('Route') }, { k: 'Times per Day', type: 'number', req: true },
        { k: 'Timing', hint: 'For example Morning, Night' }, { k: 'Start Date', type: 'date', req: true },
        { k: 'No. of Days', type: 'number', req: true }, { k: 'Cost (INR)', type: 'number' }, { k: 'Notes', full: true }
      ],
      initial: { 'Start Date': today(), 'Times per Day': 1 },
      submitLabel: 'Add medicine',
      async onSave(v) {
        const rec = pick(v, ['Medicine', 'Dose', 'Route', 'Timing', 'Start Date', 'Notes'], ['Times per Day', 'No. of Days', 'Cost (INR)']);
        rec['Case ID'] = caseId;
        await save(api.saveMany(token, [['meds', rec]]));
        toast('Medicine added');
      }
    });
  }

  function updateForm(caseId: string) {
    openForm({
      title: 'Add an update',
      fields: [
        { k: 'Update', type: 'textarea', req: true, full: true, hint: 'Eating? Wound better or worse? Dressing changed?' },
        { k: 'Date', type: 'date', req: true }, { k: 'By', req: true }
      ],
      initial: { Date: today(), By: myName() },
      submitLabel: 'Add update',
      async onSave(v) {
        rememberName(v.text.By);
        await save(api.saveMany(token, [['updates', { ...pick(v, ['Update', 'Date', 'By']), 'Case ID': caseId }]]));
        toast('Update added');
      }
    });
  }

  function statusForm(caseId: string) {
    const c = db.cases.find(x => x['Case ID'] === caseId);
    if (!c) return;
    openForm({
      title: 'Change case status',
      intro: 'Recovered or Died closes the case and removes the animal from “Injured now”.',
      fields: [
        { k: 'Case Status', type: 'select', options: L('Case Status'), req: true },
        { k: 'Severity', type: 'select', options: L('Severity'), req: true },
        { k: 'Date', type: 'date', req: true }, { k: 'By', req: true }, { k: 'Note', type: 'textarea', full: true }
      ],
      initial: { 'Case Status': c['Case Status'], Severity: c.Severity, Date: today(), By: myName() },
      async onSave(v) {
        const t = v.text;
        rememberName(t.By);
        const closed = !OPEN_STATUSES.includes(t['Case Status']);
        const caseRec: Draft = { 'Case ID': caseId, 'Case Status': t['Case Status'], Severity: t.Severity, 'Date Closed': closed ? t.Date : '' };
        // A closed case is no longer with the vet. The admitted date stays as history.
        if (closed && atVet(c)) { caseRec['Care Location'] = CARE_ON_CAMPUS; caseRec['Expected Back Date'] = ''; }
        const items: SaveItem[] = [
          ['cases', caseRec],
          ['updates', { 'Case ID': caseId, Date: t.Date, By: t.By, Update: `Status: ${t['Case Status']}, severity: ${t.Severity}${t.Note ? '. ' + t.Note : ''}` }]
        ];
        if (t['Case Status'] === 'Died') items.push(['animals', { 'Animal ID': c['Animal ID'], Status: 'Deceased' }]);
        await save(api.saveMany(token, items));
        toast('Status updated');
      }
    });
  }

  function vetForm(caseId: string) {
    const c = db.cases.find(x => x['Case ID'] === caseId);
    if (!c) return;
    openForm({
      title: 'Send to the vet',
      intro: 'The animal moves to the “With the vet” list. Medicines the vet gives are not counted as doses for the team.',
      fields: [
        { k: 'Vet / Clinic', req: true, full: true },
        { k: 'Vet Admitted Date', label: 'Admitted on', type: 'date', req: true },
        { k: 'Expected Back Date', label: 'Expected back', type: 'date', hint: 'Optional' },
        { k: 'By', req: true }, { k: 'Note', type: 'textarea', full: true }
      ],
      initial: { 'Vet / Clinic': c['Vet / Clinic'] ?? '', 'Vet Admitted Date': today(), By: myName() },
      submitLabel: 'Send to vet',
      async onSave(v) {
        const t = v.text;
        if (t['Expected Back Date'] && t['Expected Back Date'] < t['Vet Admitted Date']) throw new UserError('Expected back is before the admitted date.');
        rememberName(t.By);
        const text = `Sent to ${t['Vet / Clinic']}${t['Expected Back Date'] ? `. Expected back ${fmtDate(t['Expected Back Date'])}` : ''}${t.Note ? '. ' + t.Note : ''}`;
        await save(api.saveMany(token, [
          ['cases', { 'Case ID': caseId, 'Care Location': CARE_WITH_VET, 'Vet / Clinic': t['Vet / Clinic'], 'Vet Admitted Date': t['Vet Admitted Date'], 'Expected Back Date': t['Expected Back Date'] ?? '' }],
          ['updates', { 'Case ID': caseId, Date: t['Vet Admitted Date'], By: t.By, Update: text }]
        ]));
        toast('Moved to the vet list');
      }
    });
  }

  function backForm(caseId: string) {
    const c = db.cases.find(x => x['Case ID'] === caseId);
    if (!c) return;
    openForm({
      title: 'Back from the vet',
      intro: 'The animal returns to the “Injured on campus” list. Add the vet’s instructions in the note.',
      fields: [
        { k: 'Date', label: 'Back on', type: 'date', req: true }, { k: 'By', req: true },
        { k: 'Note', type: 'textarea', full: true, hint: 'Diagnosis, medicines, when to return' }
      ],
      initial: { Date: today(), By: myName() },
      submitLabel: 'Back on campus',
      async onSave(v) {
        const t = v.text;
        rememberName(t.By);
        await save(api.saveMany(token, [
          ['cases', { 'Case ID': caseId, 'Care Location': CARE_ON_CAMPUS, 'Expected Back Date': '' }],
          ['updates', { 'Case ID': caseId, Date: t.Date, By: t.By, Update: `Back from ${c['Vet / Clinic'] || 'the vet'} to campus${t.Note ? '. ' + t.Note : ''}` }]
        ]));
        toast('Back on campus');
      }
    });
  }

  function photoForm(animalId: string) {
    const oc = openCases(db, animalId);
    openForm({
      title: 'Add photos',
      intro: 'Large photos are shrunk before upload to save data.',
      fields: [
        { k: 'photos', label: 'Photos', type: 'file', req: true, full: true }, { k: 'Caption', full: true },
        { k: 'Date Taken', type: 'date' }, { k: 'Uploaded By' },
        { k: 'Case ID', label: 'Link to injury case', type: 'select', options: oc.map(c => [c['Case ID'], `${c['Case ID']}: ${problemOf(c)}`] as [string, string]) },
        { k: 'Primary', label: 'Use first photo as cover', type: 'select', options: ['No', 'Yes'] }
      ],
      initial: { 'Date Taken': today(), 'Uploaded By': myName(), Primary: 'No' },
      submitLabel: 'Upload',
      async onSave(v) {
        const t = v.text, files = v.files('photos');
        rememberName(t['Uploaded By']);
        await uploadFiles(files, { animalId, caseId: t['Case ID'], caption: t.Caption, date: t['Date Taken'], by: t['Uploaded By'], primary: t.Primary === 'Yes' });
        toast(`${files.length} photo${files.length > 1 ? 's' : ''} added`);
      }
    });
  }

  function loginForm() {
    openForm({
      title: 'Team login',
      intro: 'For PetPals members. Ask a coordinator for the edit password. Visitors can view without logging in.',
      fields: [{ k: 'Password', type: 'password', req: true, full: true }],
      submitLabel: 'Log in',
      async onSave(v) {
        try {
          await app.login(v.text.Password);
        } catch (e) {
          throw new UserError(e instanceof Error ? e.message : 'Login failed');
        }
        toast('Logged in. You can now edit.');
      }
    });
  }

  return { animalForm, caseForm, medForm, updateForm, statusForm, vetForm, backForm, photoForm, loginForm };
}
