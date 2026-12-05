import type { Animal, Case, CaseUpdate, DB, Med, Photo, TableKey } from './types';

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
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(String(s))) return null;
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
/** Formats yyyy-mm-dd nicely. Anything else typed in the Sheet is shown as it is. */
export function fmtDate(s?: string): string {
  if (!s) return '';
  const d = dayNum(s);
  if (d == null || Number.isNaN(d)) return String(s);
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
  if (!d) return { status: 'No record' };
  if (dayNum(d) == null) return { status: 'Check date' };
  const next = addDays(d, 365);
  const left = (dayNum(next) ?? 0) - (dayNum(today()) ?? 0);
  return { next, status: left < 0 ? 'Overdue' : left <= 30 ? 'Due soon' : 'OK' };
}

/* ===== missing data ===== */

/**
 * Makes every record safe to display: blank cells become '', numbers typed in the
 * Sheet (a name like 7) become text, stray spaces are trimmed, photos without a URL are dropped.
 */
export function normalize(d: DB): DB {
  const clean = <T,>(rows: T[] | undefined): T[] =>
    (rows ?? []).map(r => Object.fromEntries(
      Object.entries(r as object).map(([k, v]) => [k, v == null ? '' : typeof v === 'string' ? v.trim() : String(v)])
    ) as T);
  // A row copied and pasted in the Sheet repeats its ID. Keep the first one so lists show it once.
  const uniq = <T,>(rows: T[], idKey: string): T[] => {
    const seen = new Set<string>();
    return rows.filter(r => {
      const id = (r as Record<string, string>)[idKey];
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };
  return {
    ...d,
    areas: uniq(clean(d.areas), 'Area ID'),
    animals: uniq(clean(d.animals), 'Animal ID'),
    cases: uniq(clean(d.cases), 'Case ID'),
    meds: uniq(clean(d.meds), 'Med ID'),
    updates: uniq(clean(d.updates), 'Update ID'),
    photos: uniq(clean(d.photos).filter(p => p['Photo URL']), 'Photo ID'),
    lists: Object.fromEntries(Object.entries(d.lists ?? {}).map(([k, v]) => [k, (v ?? []).map(String).filter(Boolean)])),
    canEdit: !!d.canEdit
  };
}

export const nameOf = (a?: Pick<Animal, 'Name'>) => a?.Name || 'Unnamed';
export const problemOf = (c: Case) => c['Problem Type'] || 'Problem not specified';
export const sevClass = (s?: string) => (SEVERITIES.includes(s ?? '') ? s : 'none');
export const sevLabel = (s?: string) => (SEVERITIES.includes(s ?? '') ? s : 'Not rated');
/** Joins the parts that have a value with " · ". */
export const parts = (...p: unknown[]) => p.filter(x => x !== '' && x != null && x !== false).map(String).join(' · ');
/** "day 3" counted from the report date, or '' when the date is missing. */
export function caseDay(c: Case): string {
  const n = since(c['Date Reported']);
  return n == null ? '' : `day ${n + 1}`;
}

/* ===== age from an approximate birth date ===== */

export const BIRTH = 'Approx Birth Date';

/** True once the Animals sheet has the Approx Birth Date column. */
export const hasBirthDates = (db: DB): boolean => db.animals.some(a => BIRTH in a);

/** Whole months from the birth date to today, or null when there is no usable date. */
export function ageMonths(a: Animal): number | null {
  const b = String(a[BIRTH] ?? '');
  if (dayNum(b) == null) return null;
  const [y, m, d] = b.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = today().split('-').map(Number);
  const n = (ty - y) * 12 + (tm - m) - (td < d ? 1 : 0);
  return n < 0 ? null : n;
}

/** Age in years with one decimal, for pre-filling the form. */
export function ageYears(a: Animal): number | null {
  const m = ageMonths(a);
  if (m != null) return Math.round((m / 12) * 10) / 10;
  const v = Number(a['Approx Age (yrs)']);
  return a['Approx Age (yrs)'] !== '' && a['Approx Age (yrs)'] != null && Number.isFinite(v) ? v : null;
}

/** "5 months", "1 yr 3 mo", "4 yrs". Falls back to the old typed age when there is no birth date. */
export function ageText(a: Animal): string {
  const m = ageMonths(a);
  if (m == null) {
    const v = a['Approx Age (yrs)'];
    return v === '' || v == null ? '' : `${v} yrs`;
  }
  if (m < 1) return 'under 1 month';
  if (m < 12) return `${m} ${m === 1 ? 'month' : 'months'}`;
  const y = Math.floor(m / 12);
  const r = m % 12;
  if (y >= 2 || r === 0) return `${y} ${y === 1 ? 'yr' : 'yrs'}`;
  return `${y} yr ${r} mo`;
}

/** The birth date (yyyy-mm-dd) of an animal that is this many years old today. */
export function dobFromAge(years: number): string {
  const [y, m, d] = today().split('-').map(Number);
  const total = y * 12 + (m - 1) - Math.round(years * 12);
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const day = Math.min(d, new Date(ny, nm, 0).getDate());
  return `${ny}-${String(nm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/* ===== extra columns added to the Animals sheet later ===== */

/** Columns the site already knows how to show. */
const ANIMAL_CORE = ['Animal ID', 'Name', 'Species', 'Sex', 'Approx Age (yrs)', 'Approx Birth Date', 'Colour / Markings', 'Area ID', 'Status',
  'Sterilised', 'Rabies Vaccine Date', 'Temperament', 'Notes', 'Added On'];
/** Formula columns in the template: calculated by the Sheet, never typed. */
const ANIMAL_FORMULAS = ['Area Name', 'Next Vaccine Due', 'Vaccine Status', 'Currently Injured', 'Photo Count'];

/** Columns the site no longer uses. They may stay in the Sheet; the site ignores them. */
const ANIMAL_IGNORED = ['Last Seen Date', 'Days Since Seen', 'Sterilisation Date', 'Ear Notch', 'Deworming Date', 'Next Deworming Due',
  'Caretaker', 'Caretaker Phone'];

/** Any other column in the Animals sheet, in Sheet order. Lets the group add e.g. "Weight (kg)" with no code change. */
export function extraAnimalFields(db: DB): string[] {
  const seen = new Set<string>();
  db.animals.forEach(a => Object.keys(a).forEach(k => seen.add(k)));
  return [...seen].filter(k => k && !ANIMAL_CORE.includes(k) && !ANIMAL_FORMULAS.includes(k) && !ANIMAL_IGNORED.includes(k));
}

/** Picks an input type from the column heading. */
export function inputTypeFor(header: string): 'date' | 'number' | 'text' {
  if (/date/i.test(header)) return 'date';
  if (/\((kg|g|cm|yrs|years|months|inr|rs)\)|^no\.|count|number of/i.test(header)) return 'number';
  return 'text';
}

export const cellOf = (row: object, k: string) => String((row as Record<string, unknown>)[k] ?? '');

/* ===== lookups ===== */

export const findAnimal = (db: DB, id?: string) => db.animals.find(a => a['Animal ID'] === id);
export const findArea = (db: DB, id?: string) => db.areas.find(a => a['Area ID'] === id);
export const areaName = (db: DB, id?: string) => findArea(db, id)?.['Area Name'] || id || 'Area not recorded';
export const openCases = (db: DB, id: string): Case[] =>
  db.cases.filter(c => c['Animal ID'] === id && OPEN_STATUSES.includes(c['Case Status']));
/* ===== animals with the vet ===== */

export const CARE_ON_CAMPUS = 'On campus';
export const CARE_WITH_VET = 'With vet';
/** The vet controls appear only after the Care Location column and list exist in the Sheet. */
export const hasVetTracking = (db: DB) => (db.lists['Care Location'] ?? []).length > 0;
/** True when the case is currently with the vet. Blank or anything else counts as on campus. */
export const atVet = (c: Pick<Case, 'Care Location'>) => (c['Care Location'] ?? '').trim().toLowerCase() === CARE_WITH_VET.toLowerCase();
/** "day 3 at the vet", or nothing when the admitted date is missing. */
export function vetDay(c: Case): string {
  const n = since(c['Vet Admitted Date']);
  return n == null ? '' : `day ${n + 1} at the vet`;
}
/** One line about where the animal is: clinic, since when, expected back. */
export function vetLine(c: Case): string {
  return parts(
    c['Vet / Clinic'] || 'With the vet',
    c['Vet Admitted Date'] && `since ${fmtDate(c['Vet Admitted Date'])}`,
    vetDay(c),
    c['Expected Back Date'] && `expected back ${fmtDate(c['Expected Back Date'])}`
  );
}
export const medsOf = (db: DB, caseId: string): Med[] => db.meds.filter(m => m['Case ID'] === caseId);
export const updatesOf = (db: DB, caseId: string): CaseUpdate[] =>
  db.updates.filter(u => u['Case ID'] === caseId).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
export const photosOf = (db: DB, id: string): Photo[] =>
  db.photos
    .filter(p => p['Animal ID'] === id)
    .sort((a, b) => Number(b.Primary === 'Yes') - Number(a.Primary === 'Yes'));
export const sortByName = (a: Animal, b: Animal) => nameOf(a).localeCompare(nameOf(b));
/**
 * Drive thumbnail links carry the size (sz=w1600). Ask for the width a spot really needs, so a small
 * card downloads a few KB instead of the full photo. Other kinds of links are left alone.
 */
export const sized = (url: string, width: number) => url.replace(/([?&]sz=)w\d+/, `$1w${width}`);

export const coverOf = (db: DB, a: Animal) => photosOf(db, a['Animal ID'])[0]?.['Photo URL'] || placeholder(a);
export const zonesOf = (db: DB) => [...new Set(db.areas.map(a => a.Zone).filter((z): z is string => !!z))];

/* ===== directory filters ===== */

export interface Filters { q: string; sp: string; zone: string; area: string; status: string; need: string }
export const EMPTY_FILTERS: Filters = { q: '', sp: 'All', zone: '', area: '', status: '', need: '' };
export const NEEDS: [string, string][] = [
  ['injured', 'Injured now'],
  ['vaccine', 'Vaccine overdue'],
  ['unster', 'Not sterilised'],
  ['novax', 'No rabies record'],
  ['nophoto', 'No photo yet']
];
/** The filter choices. "With the vet" appears once the Sheet has the Care Location column. */
export const needOptions = (db: DB): [string, string][] =>
  (hasVetTracking(db) ? [NEEDS[0], ['atvet', 'With the vet'] as [string, string], ...NEEDS.slice(1)] : NEEDS);

export function matchesFilters(db: DB, a: Animal, f: Filters): boolean {
  if (f.sp !== 'All' && a.Species !== f.sp) return false;
  if (f.zone && findArea(db, a['Area ID'])?.Zone !== f.zone) return false;
  if (f.area && a['Area ID'] !== f.area) return false;
  if (f.status && a.Status !== f.status) return false;
  const onCampus = a.Status === 'Active on campus';
  if (f.need === 'injured' && !openCases(db, a['Animal ID']).length) return false;
  if (f.need === 'atvet' && !openCases(db, a['Animal ID']).some(atVet)) return false;
  if (f.need === 'vaccine' && !(onCampus && vaccine(a).status === 'Overdue')) return false;
  if (f.need === 'unster' && !(onCampus && a.Sterilised === 'No')) return false;
  if (f.need === 'novax' && !(onCampus && vaccine(a).status === 'No record')) return false;
  if (f.need === 'nophoto' && !(onCampus && !photosOf(db, a['Animal ID']).length)) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    const hay = [a.Name, a['Animal ID'], a['Colour / Markings']];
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
    (label ? `<text x="100" y="26" font-family="Inter,Arial" font-size="15" font-weight="600" text-anchor="middle" fill="#3b3f58">${escXml(label)}</text>` : '') + '</svg>';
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

/** Columns only logged in volunteers see. Same list as PUBLIC_HIDE in apps-script/Code.gs. */
export const PUBLIC_HIDE: Partial<Record<TableKey, string[]>> = {
  animals: ['Caretaker', 'Caretaker Phone', 'Notes'],
  cases: ['Reported By', 'Notes', 'Other Cost (INR)', 'Medicine Cost (INR)', 'Total Cost (INR)'],
  meds: ['Cost (INR)', 'Notes'],
  updates: ['By'],
  photos: ['Uploaded By', 'File ID']
};

/** A copy without private columns, safe to show anyone or keep on the device. */
export function publicCopy(d: DB): DB {
  const out = { ...d, canEdit: false };
  (Object.keys(PUBLIC_HIDE) as TableKey[]).forEach(k => {
    const hide = PUBLIC_HIDE[k] ?? [];
    (out as unknown as Record<TableKey, Record<string, unknown>[]>)[k] = (d[k] as unknown as Record<string, unknown>[])
      .map(r => Object.fromEntries(Object.entries(r).filter(([h]) => !hide.includes(h))));
  });
  return out;
}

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
