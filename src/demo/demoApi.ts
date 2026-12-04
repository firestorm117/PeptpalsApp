// In-memory stand in for the Apps Script API. Used when VITE_API_URL is not set.
import raw from './data.json';
import type { Api, DB, Draft, Photo, SaveItem, TableKey } from '../types';
import { nameOf, placeholder } from '../utils';

export const DEMO_PASSWORD = 'demo123';

type Tables = Omit<DB, 'canEdit'>;
const ID_COL: Record<TableKey, string> = {
  animals: 'Animal ID', areas: 'Area ID', cases: 'Case ID', meds: 'Med ID', updates: 'Update ID', photos: 'Photo ID'
};
const PREFIX: Record<TableKey, string> = { animals: 'D', areas: 'A', cases: 'CS-', meds: 'MD-', updates: 'UP-', photos: 'PH-' };
const HIDE: Partial<Record<TableKey, string[]>> = {
  animals: ['Caretaker', 'Caretaker Phone', 'Notes'],
  cases: ['Reported By', 'Notes', 'Other Cost (INR)'],
  meds: ['Cost (INR)', 'Notes'],
  updates: ['By'],
  photos: ['Uploaded By']
};

const db: Tables = JSON.parse(JSON.stringify(raw)) as Tables;
db.animals.forEach((a, i) => {
  const n = 1 + (i % 3);
  for (let k = 1; k <= n; k += 1) {
    db.photos.push({
      'Photo ID': 'PH-' + String(db.photos.length + 1).padStart(4, '0'),
      'Animal ID': a['Animal ID'],
      'Photo URL': placeholder(a, `Test photo ${k} of ${n}`),
      Caption: k === 1 ? `${nameOf(a)}, cover photo (test)` : `Test photo ${k}`,
      'Date Taken': a['Added On'],
      Primary: k === 1 ? 'Yes' : 'No',
      'Uploaded By': 'Test Student'
    });
  }
});

let session = '';
const rows = (k: TableKey) => db[k] as unknown as Draft[];

function snapshot(token: string): DB {
  const full = !!token && token === session;
  const copy = JSON.parse(JSON.stringify(db)) as Tables;
  if (!full) {
    (Object.keys(HIDE) as TableKey[]).forEach(k => {
      (copy[k] as unknown as Draft[]).forEach(r => HIDE[k]?.forEach(h => delete r[h]));
    });
  }
  return { ...copy, canEdit: full };
}
function auth(token: string) {
  if (!token || token !== session) throw new Error('AUTH: please log in again');
}
function saveRow(k: TableKey, rec: Draft): string {
  const col = ID_COL[k];
  const list = rows(k);
  const existing = rec[col] ? list.find(r => r[col] === rec[col]) : undefined;
  if (existing) {
    Object.assign(existing, rec);
    return String(rec[col]);
  }
  let prefix = PREFIX[k];
  let pad = 4;
  if (k === 'animals') { prefix = rec.Species === 'Cat' ? 'C' : 'D'; pad = 3; }
  const max = list.reduce((m, r) => {
    const id = String(r[col]);
    return id.startsWith(prefix) ? Math.max(m, parseInt(id.slice(prefix.length), 10) || 0) : m;
  }, 0);
  const id = prefix + String(max + 1).padStart(pad, '0');
  list.push({ ...rec, [col]: id });
  return id;
}
const wait = <T,>(fn: () => T) => new Promise<T>((res, rej) => setTimeout(() => { try { res(fn()); } catch (e) { rej(e); } }, 150));

export const demoApi: Api = {
  getAll: token => wait(() => snapshot(token)),
  login: password => wait(() => {
    if (password !== DEMO_PASSWORD) throw new Error('Wrong password');
    session = 'demo' + Math.random().toString(36).slice(2);
    return { token: session, data: snapshot(session) };
  }),
  logout: () => wait(() => { session = ''; return snapshot(''); }),
  saveMany: (token, items: SaveItem[]) => wait(() => {
    auth(token);
    return { ids: items.map(([k, r]) => saveRow(k, { ...r })), data: snapshot(token) };
  }),
  uploadPhoto: (token, p) => wait(() => {
    auth(token);
    const primary = p.primary || !db.photos.some(x => x['Animal ID'] === p.animalId);
    if (primary) db.photos.forEach(x => { if (x['Animal ID'] === p.animalId) x.Primary = 'No'; });
    const photo: Partial<Photo> = {
      'Animal ID': p.animalId, 'Case ID': p.caseId || '', 'Photo URL': p.dataUrl, Caption: p.caption || '',
      'Date Taken': p.date || '', Primary: primary ? 'Yes' : 'No', 'Uploaded By': p.by || ''
    };
    return { ids: [saveRow('photos', photo as Draft)], data: snapshot(token) };
  }),
  setPrimaryPhoto: (token, photoId) => wait(() => {
    auth(token);
    const ph = db.photos.find(x => x['Photo ID'] === photoId);
    if (!ph) throw new Error('Photo not found');
    db.photos.forEach(x => { if (x['Animal ID'] === ph['Animal ID']) x.Primary = x === ph ? 'Yes' : 'No'; });
    return { ids: [photoId], data: snapshot(token) };
  })
};
