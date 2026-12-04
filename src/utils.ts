import type { Animal, Case, CaseUpdate, DB, Med, Photo } from './types';

export const OPEN_STATUSES = ['Active', 'Recovering'];
export const SEVERITIES = ['Critical', 'Severe', 'Moderate', 'Mild'];
export const sevRank = (s?: string) => {
  const i = SEVERITIES.indexOf(s ?? '');
  return i < 0 ? 9 : i;
};

/* ===== dates (stored as yyyy-mm-dd, compared as whole days) ===== */

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function dayNum(s?: string): number | null {
  if (!s) return null;
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d) / 864e5;
}
export function addDays(s: string, n: number): string {
  const base = dayNum(s);
  if (base == null) return '';
  return new Date((base + n) * 864e5).toISOString().slice(0, 10);
}
export function since(s?: string): number | null {
  const d = dayNum(s);
  const t = dayNum(today());
  return d == null || t == null ? null : t - d;
}
export function fmtDate(s?: string): string {
  const d = dayNum(s);
  if (d == null) return '';
  return new Date(d * 864e5).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export function ago(s?: string): string {
  const n = since(s);
  if (n == null) return '';
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

/* ===== derived values (mirror the formulas in the Sheet) ===== */

export interface MedInfo { status: string; day: number; days: number; end: string }
export function medInfo(m: Med): MedInfo {
  const start = m['Start Date'];
  const days = Number(m['No. of Days']) || 0;
  if (!start || !days) return { status: '', day: 0, days: 0, end: '' };
  const end = addDays(start, days - 1);
  const t = today();
  const status = t > end ? 'Completed' : t < start ? 'Not started' : 'Ongoing';
  return { status, end, days, day: Math.min(days, Math.max(0, (since(start) ?? 0) + 1)) };
}

/** Assumes a yearly rabies booster. Change 365 if your vet advises otherwise. */
export function vaccine(a: Animal): { status: string; next?: string } {
  const d = a['Rabies Vaccine Date'];
  if (!d) return { status: 'Not vaccinated' };
  const next = addDays(d, 365);
  const left = (dayNum(next) ?? 0) - (dayNum(today()) ?? 0);
  return { next, status: left < 0 ? 'Overdue' : left <= 30 ? 'Due soon' : 'OK' };
}

/* ===== lookups ===== */

export const findAnimal = (db: DB, id?: string) => db.animals.find(a => a['Animal ID'] === id);
export const findArea = (db: DB, id?: string) => db.areas.find(a => a['Area ID'] === id);
export const areaName = (db: DB, id?: string) => findArea(db, id)?.['Area Name'] || id || 'No area';
export const openCases = (db: DB, id: string): Case[] =>
  db.cases.filter(c => c['Animal ID'] === id && OPEN_STATUSES.includes(c['Case Status']));
export const medsOf = (db: DB, caseId: string): Med[] => db.meds.filter(m => m['Case ID'] === caseId);
export const updatesOf = (db: DB, caseId: string): CaseUpdate[] =>
  db.updates.filter(u => u['Case ID'] === caseId).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
export const photosOf = (db: DB, id: string): Photo[] =>
  db.photos
    .filter(p => p['Animal ID'] === id)
    .sort((a, b) => Number(b.Primary === 'Yes') - Number(a.Primary === 'Yes'));
export const coverOf = (db: DB, a: Animal) => photosOf(db, a['Animal ID'])[0]?.['Photo URL'] || placeholder(a);
export const zonesOf = (db: DB) => [...new Set(db.areas.map(a => a.Zone).filter((z): z is string => !!z))];

/* ===== directory filters ===== */

export interface Filters { q: string; sp: string; zone: string; area: string; status: string; need: string }
export const EMPTY_FILTERS: Filters = { q: '', sp: 'All', zone: '', area: '', status: '', need: '' };
export const NEEDS: [string, string][] = [
  ['injured', 'Injured now'],
  ['unseen', 'Not seen 3+ days'],
  ['vaccine', 'Vaccine overdue'],
  ['unster', 'Not sterilised']
];

export function matchesFilters(db: DB, a: Animal, f: Filters): boolean {
  if (f.sp !== 'All' && a.Species !== f.sp) return false;
  if (f.zone && findArea(db, a['Area ID'])?.Zone !== f.zone) return false;
  if (f.area && a['Area ID'] !== f.area) return false;
  if (f.status && a.Status !== f.status) return false;
  const onCampus = a.Status === 'Active on campus';
  if (f.need === 'injured' && !openCases(db, a['Animal ID']).length) return false;
  if (f.need === 'unseen' && !(onCampus && (since(a['Last Seen Date']) ?? 0) >= 3)) return false;
  if (f.need === 'vaccine' && !(onCampus && vaccine(a).status === 'Overdue')) return false;
  if (f.need === 'unster' && !(onCampus && a.Sterilised !== 'Yes')) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    const hay = [a.Name, a['Animal ID'], a['Colour / Markings'], a.Caretaker];
    if (!hay.some(x => String(x ?? '').toLowerCase().includes(q))) return false;
  }
  return true;
}

/* ===== images ===== */

const escXml = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** A drawn dog or cat face, used when an animal has no photo yet. */
export function placeholder(a?: Pick<Animal, 'Animal ID' | 'Species'>, label = 'No photo yet'): string {
  const colours = ['#f4b183', '#9fc5e8', '#b6d7a8', '#ffd966', '#d5a6bd', '#a2c4c9', '#f9cb9c'];
  let h = 0;
  for (const ch of a?.['Animal ID'] ?? 'x') h = (h * 31 + ch.charCodeAt(0)) % 997;
  const ears = a?.Species === 'Cat'
    ? '<path d="M62 70 L74 30 L96 62 Z M138 70 L126 30 L104 62 Z" fill="#3b3f58"/>'
    : '<ellipse cx="62" cy="66" rx="16" ry="30" fill="#3b3f58" transform="rotate(-20 62 66)"/><ellipse cx="138" cy="66" rx="16" ry="30" fill="#3b3f58" transform="rotate(20 138 66)"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${colours[h % colours.length]}"/>${ears}` +
    '<circle cx="100" cy="100" r="46" fill="#3b3f58"/><circle cx="84" cy="94" r="5" fill="#fff"/><circle cx="116" cy="94" r="5" fill="#fff"/><ellipse cx="100" cy="114" rx="8" ry="6" fill="#fff"/>' +
    `<text x="100" y="26" font-family="Inter,Arial" font-size="15" font-weight="600" text-anchor="middle" fill="#3b3f58">${escXml(label)}</text></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

/** Shrinks a phone photo to at most 1600px and JPEG, so uploads stay small. */
export function shrinkImage(file: File, max = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not read image'));
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/* ===== small storage helpers (never crash if storage is blocked) ===== */

export function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function store(key: string, value: unknown) {
  try {
    if (value === null || value === '') localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: ignore */
  }
}
