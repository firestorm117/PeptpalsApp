import { useNavigate } from 'react-router';
import { api } from './api';
import { useApp } from './store';
import type { Animal, Draft, SaveItem } from './types';
import { UserError, type Field, type Values } from './components/Form';
import { areaName, extraAnimalFields, fmtDate, inputTypeFor, nameOf, OPEN_STATUSES, openCases, problemOf, shrinkImage, sortByName, today, load, store } from './utils';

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
  const areaOptions = (): [string, string][] =>
    db.areas.filter(a => a['Area ID']).map(a => [a['Area ID'], (a.Zone ? a.Zone + ': ' : '') + (a['Area Name'] || a['Area ID'])]);
  const animalOptions = (): [string, string][] =>
    db.animals
      .filter(a => a['Animal ID'] && a.Status !== 'Deceased')
      .sort(sortByName)
      .map(a => [a['Animal ID'], `${nameOf(a)} (${a['Animal ID']}, ${areaName(db, a['Area ID'])})`]);

  async function uploadFiles(files: File[], meta: { animalId: string; caseId?: string; caption?: string; date?: string; by?: string; primary?: boolean }) {
    for (let i = 0; i < files.length; i += 1) {
      const dataUrl = await shrinkImage(files[i]);
      await save(api.uploadPhoto(token, { ...meta, dataUrl, primary: i === 0 && !!meta.primary }));
    }
  }

  function animalForm(a?: Animal) {
    const fields: Field[] = [
      { k: 'Name', req: true }, { k: 'Species', type: 'select', options: L('Species'), req: true },
      { k: 'Sex', type: 'select', options: L('Sex') }, { k: 'Approx Age (yrs)', type: 'number' },
      { k: 'Area ID', label: 'Area', type: 'select', options: areaOptions(), req: true },
      { k: 'Status', type: 'select', options: L('Animal Status'), req: true },
      { k: 'Colour / Markings', full: true, hint: 'Helps others recognise the animal' },
      { k: 'Last Seen Date', type: 'date' }, { k: 'Temperament', type: 'select', options: L('Temperament') },
      { k: 'Sterilised', type: 'select', options: L('Yes No') }, { k: 'Sterilisation Date', type: 'date' },
      { k: 'Ear Notch', type: 'select', options: L('Yes No') }, { k: 'Rabies Vaccine Date', type: 'date' },
      { k: 'Deworming Date', type: 'date' }, { k: 'Caretaker', label: 'Main feeder / caretaker' },
      { k: 'Caretaker Phone', type: 'tel' }, { k: 'Notes', type: 'textarea', full: true }
    ];
    const extras = extraAnimalFields(db);
    extras.forEach(k => fields.push({ k, type: inputTypeFor(k), hint: 'Extra column from the Animals sheet' }));
    if (!a) fields.push({ k: 'photos', label: 'Photos', type: 'file', full: true, hint: 'Optional. You can pick several.' });
    openForm({
      title: a ? `Edit ${nameOf(a)}` : 'Add an animal',
      intro: a ? undefined : 'An ID like D013 or C009 is given automatically.',
      fields,
      initial: a ?? { Status: 'Active on campus', 'Last Seen Date': today() },
      submitLabel: a ? 'Save changes' : 'Add animal',
      async onSave(v) {
        const rec = pick(v, ['Name', 'Species', 'Sex', 'Area ID', 'Status', 'Colour / Markings', 'Last Seen Date', 'Temperament', 'Sterilised',
          'Sterilisation Date', 'Ear Notch', 'Rabies Vaccine Date', 'Deworming Date', 'Caretaker', 'Caretaker Phone', 'Notes',
          ...extras.filter(k => inputTypeFor(k) !== 'number')],
          ['Approx Age (yrs)', ...extras.filter(k => inputTypeFor(k) === 'number')]);
        if (a) {
          rec['Animal ID'] = a['Animal ID'];
          if (rec.Species !== a.Species) { rec.Species = a.Species; toast(`Species stays ${a.Species}: the ID is already given.`); }
        } else {
          rec['Added On'] = today();
        }
        const r = await save(api.saveMany(token, [['animals', rec]]));
        const id = r.ids[0];
        await uploadFiles(v.files('photos'), { animalId: id, date: today(), by: myName() });
        if (!a) { toast(`Added ${rec.Name} as ${id}`); navigate(`/animal/${id}`); } else toast('Saved');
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
        { k: 'Description', type: 'textarea', req: true, full: true, hint: 'Where is the injury, how did it happen, how is the animal behaving' },
        { k: 'Date Reported', type: 'date', req: true }, { k: 'Reported By', req: true },
        { k: 'Vet / Clinic' }, { k: 'Other Cost (INR)', type: 'number', hint: 'Vet fee, X ray, transport' },
        { k: 'photos', label: 'Photos of the injury', type: 'file', full: true }
      ],
      initial: { 'Animal ID': animalId, 'Date Reported': today(), 'Reported By': myName() },
      submitLabel: 'Start case',
      async onSave(v) {
        const rec = pick(v, ['Animal ID', 'Problem Type', 'Severity', 'Description', 'Date Reported', 'Reported By', 'Vet / Clinic'], ['Other Cost (INR)']);
        rec['Case Status'] = 'Active';
        rememberName(v.text['Reported By']);
        const r = await save(api.saveMany(token, [
          ['cases', rec],
          ['animals', { 'Animal ID': rec['Animal ID'], 'Last Seen Date': rec['Date Reported'] }]
        ]));
        await uploadFiles(v.files('photos'), {
          animalId: String(rec['Animal ID']), caseId: r.ids[0], date: String(rec['Date Reported']),
          caption: `${rec['Problem Type']} on ${fmtDate(String(rec['Date Reported']))}`, by: String(rec['Reported By'])
        });
        toast(`Case ${r.ids[0]} started`);
        navigate(`/animal/${rec['Animal ID']}`);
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
        const items: SaveItem[] = [
          ['cases', { 'Case ID': caseId, 'Case Status': t['Case Status'], Severity: t.Severity, 'Date Closed': closed ? t.Date : '' }],
          ['updates', { 'Case ID': caseId, Date: t.Date, By: t.By, Update: `Status: ${t['Case Status']}, severity: ${t.Severity}${t.Note ? '. ' + t.Note : ''}` }]
        ];
        if (t['Case Status'] === 'Died') items.push(['animals', { 'Animal ID': c['Animal ID'], Status: 'Deceased' }]);
        await save(api.saveMany(token, items));
        toast('Status updated');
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

  return { animalForm, caseForm, medForm, updateForm, statusForm, photoForm, loginForm };
}
