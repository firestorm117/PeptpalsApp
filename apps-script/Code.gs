/**
 * PetPals Care API: Google Apps Script backend for the React website on Netlify.
 *
 * Paste into Extensions > Apps Script of the PetPals_Database Google Sheet.
 * Deploy > New deployment > Web app: Execute as "Me", Who has access "Anyone".
 * Copy the /exec URL into Netlify as the environment variable VITE_API_URL.
 *
 * Password: add a Script property NEW_PASSWORD, then run setup(). setup() stores only a
 * salted hash (PASSWORD_HASH), deletes NEW_PASSWORD and logs everyone out.
 */

const SHEETS = {
  animals: 'Animals', areas: 'Areas', cases: 'Cases', meds: 'Medications',
  updates: 'Case Updates', photos: 'Photos', lists: 'Lists'
};
const ID_COL = {
  animals: 'Animal ID', areas: 'Area ID', cases: 'Case ID', meds: 'Med ID',
  updates: 'Update ID', photos: 'Photo ID'
};
const PREFIX = { cases: 'CS-', meds: 'MD-', updates: 'UP-', photos: 'PH-', areas: 'A' };
const PHOTO_FOLDER_NAME = 'PetPals Photos';

/** Columns never sent to visitors who are not logged in. */
const PUBLIC_HIDE = {
  animals: ['Caretaker', 'Caretaker Phone', 'Notes'],
  cases: ['Reported By', 'Notes', 'Other Cost (INR)', 'Medicine Cost (INR)', 'Total Cost (INR)'],
  meds: ['Cost (INR)', 'Notes'],
  updates: ['By'],
  photos: ['Uploaded By', 'File ID']
};
const SESSION_HOURS = 6;     // how long a login lasts
const MAX_FAILS = 8;         // wrong passwords allowed per 15 minutes
const HASH_ROUNDS = 2000;    // SHA 256 rounds, slows down guessing if the hash ever leaks

/* ===== HTTP entry points ===== */

function doGet() {
  return json_({ ok: true, result: 'PetPals API is running' });
}

/** The website sends POST with a text/plain body: {"action": "...", ...}. */
function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const actions = {
      getAll: () => getAll_(isAuthed_(req.token)),
      login: () => login_(req.password),
      logout: () => logout_(req.token),
      saveMany: () => saveMany_(req.token, req.items),
      uploadPhoto: () => uploadPhoto_(req.token, req.photo),
      setPrimaryPhoto: () => setPrimaryPhoto_(req.token, req.photoId)
    };
    const fn = actions[req.action];
    if (!fn) throw new Error('Unknown action');
    return json_({ ok: true, result: fn() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===== reading ===== */

function sheet_(key) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEETS[key]);
  if (!sh) throw new Error('Sheet not found: ' + SHEETS[key]);
  return sh;
}

function cellOut_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return v;
}

/**
 * Reads only the rows that have an ID. The sheet has formula rows prepared far below the
 * data (hundreds of empty rows); reading those on every visit was the main cause of slowness.
 */
function readTable_(key) {
  const sh = sheet_(key);
  const width = sh.getLastColumn();
  const last = sh.getLastRow();
  const head = sh.getRange(1, 1, 1, width).getValues()[0].map(String);
  const idc = head.indexOf(ID_COL[key]);
  if (idc < 0) throw new Error('Column "' + ID_COL[key] + '" missing in sheet ' + SHEETS[key]);
  if (last < 2) return [];
  const ids = sh.getRange(2, idc + 1, last - 1, 1).getValues();
  let n = ids.length;
  while (n > 0 && (ids[n - 1][0] === '' || ids[n - 1][0] === null)) n -= 1;
  if (!n) return [];
  return sh.getRange(2, 1, n, width).getValues()
    .filter(r => r[idc] !== '' && r[idc] !== null)
    .map(r => {
      const o = {};
      head.forEach((h, i) => { if (h) o[h] = cellOut_(r[i]); });
      return o;
    });
}

function readLists_() {
  const values = sheet_('lists').getDataRange().getValues();
  const head = values.shift();
  const out = {};
  head.forEach((h, i) => {
    if (h) out[h] = values.map(r => r[i]).filter(v => v !== '' && v !== null);
  });
  return out;
}

/* ===== ready made copy of the data in Google's cache =====
 * Building the data from the Sheet takes seconds; reading it from the cache takes milliseconds.
 * The copy is cleared after every save through the website and whenever someone types in the
 * Sheet (onEdit below). Changes the Sheet cannot report (deleting whole rows, adding a column)
 * show up within CACHE_MINUTES, or at once after running clearCache from the editor.
 */
const CACHE_MINUTES = 30;
const CACHE_CHUNK = 24000;   // characters per cache entry (the limit is 100 KB per entry)

function readAllFromSheet_() {
  const out = { lists: readLists_() };
  ['areas', 'animals', 'cases', 'meds', 'updates', 'photos'].forEach(k => { out[k] = readTable_(k); });
  return out;
}

function cachedAll_() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('db_n') || 0);
  if (n) {
    const keys = [];
    for (let i = 0; i < n; i += 1) keys.push('db_' + i);
    const got = cache.getAll(keys);
    if (keys.every(k => got[k] != null)) {
      try { return JSON.parse(keys.map(k => got[k]).join('')); } catch (e) { /* rebuild below */ }
    }
  }
  const gen = cache.get('db_gen');
  const data = readAllFromSheet_();
  // A save that happened while the Sheet was being read makes this copy out of date: do not keep it.
  if (cache.get('db_gen') !== gen) return data;
  const text = JSON.stringify(data);
  const parts = {};
  let count = 0;
  for (let i = 0; i < text.length; i += CACHE_CHUNK) { parts['db_' + count] = text.slice(i, i + CACHE_CHUNK); count += 1; }
  try {
    cache.putAll(parts, CACHE_MINUTES * 60);
    cache.put('db_n', String(count), CACHE_MINUTES * 60);
  } catch (e) { /* data too large for the cache: still works, only slower */ }
  return data;
}

/** Clears the ready made copy. Run it from the editor after deleting rows or adding columns. */
function clearCache() {
  const cache = CacheService.getScriptCache();
  cache.put('db_gen', Utilities.getUuid(), 21600);
  cache.remove('db_n');
}

/** Simple trigger: runs by itself whenever someone edits the Sheet by hand. */
function onEdit() {
  clearCache();
}

function getAll_(full) {
  const out = cachedAll_();
  out.canEdit = !!full;
  if (!full) {
    Object.keys(PUBLIC_HIDE).forEach(k => {
      (out[k] || []).forEach(r => PUBLIC_HIDE[k].forEach(h => delete r[h]));
    });
  }
  return out;
}

/* ===== password and login ===== */

function hash_(password, salt) {
  let bytes = Utilities.newBlob(salt + ':' + password).getBytes();
  for (let i = 0; i < HASH_ROUNDS; i += 1) {
    bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
  }
  return Utilities.base64Encode(bytes);
}

function sameText_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Changes whenever the password changes, which ends every existing login. */
function epoch_() {
  return PropertiesService.getScriptProperties().getProperty('SESSION_EPOCH') || '1';
}

function login_(password) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fails') || 0);
  if (fails >= MAX_FAILS) throw new Error('Too many wrong attempts. Try again in 15 minutes.');
  const stored = PropertiesService.getScriptProperties().getProperty('PASSWORD_HASH');
  if (!stored) throw new Error('No edit password set yet. Ask the admin to run setup().');
  const parts = stored.split('$');           // salt$hash
  if (!password || !sameText_(hash_(String(password), parts[0]), parts[1])) {
    cache.put('fails', String(fails + 1), 900);
    Utilities.sleep(800);
    throw new Error('Wrong password');
  }
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put('tok_' + token, epoch_(), SESSION_HOURS * 3600);
  return { token: token, data: getAll_(true) };
}

function logout_(token) {
  if (token) CacheService.getScriptCache().remove('tok_' + token);
  return getAll_(false);
}

function isAuthed_(token) {
  return !!token && CacheService.getScriptCache().get('tok_' + token) === epoch_();
}

function requireAuth_(token) {
  if (!isAuthed_(token)) throw new Error('AUTH: please log in again');
}

/* ===== writing ===== */

function cellIn_(header, v) {
  if (typeof v === 'string' && /date|added on/i.test(header) && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const p = v.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  return v;
}

function newId_(key, ids, obj) {
  let prefix = PREFIX[key], pad = 4;
  if (key === 'animals') { prefix = obj['Species'] === 'Cat' ? 'C' : 'D'; pad = 3; }
  if (key === 'areas') pad = 2;
  let max = 0;
  ids.forEach(id => {
    if (id.indexOf(prefix) === 0) {
      const n = parseInt(id.slice(prefix.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  });
  return prefix + String(max + 1).padStart(pad, '0');
}

/** Existing ID: updates that row. No ID: fills the first empty row. Never overwrites formula cells. */
function saveRow_(key, obj) {
  if (!ID_COL[key]) throw new Error('Unknown table: ' + key);
  const sh = sheet_(key);
  const width = sh.getLastColumn();
  const last = Math.max(sh.getLastRow(), 1);
  const head = sh.getRange(1, 1, 1, width).getValues()[0].map(String);
  const idCol = head.indexOf(ID_COL[key]);
  const ids = last > 1 ? sh.getRange(2, idCol + 1, last - 1, 1).getValues().map(r => String(r[0])) : [];
  let id = obj[ID_COL[key]], row;
  if (id) {
    const i = ids.indexOf(String(id));
    if (i < 0) throw new Error('Record not found: ' + id);
    row = i + 2;
  } else {
    id = newId_(key, ids, obj);
    obj[ID_COL[key]] = id;
    const empty = ids.indexOf('');
    row = empty >= 0 ? empty + 2 : last + 1;
  }
  // Write in as few calls as possible: one call per run of neighbouring columns that are
  // being saved. Formula cells and columns not in obj are left untouched.
  const formulas = sh.getRange(row, 1, 1, width).getFormulas()[0];
  let start = -1, run = [];
  const flush = () => {
    if (run.length) sh.getRange(row, start + 1, 1, run.length).setValues([run]);
    start = -1; run = [];
  };
  head.forEach((h, i) => {
    if (!h || !(h in obj) || formulas[i]) { flush(); return; }
    if (start < 0) start = i;
    run.push(cellIn_(h, obj[h]));
  });
  flush();
  return id;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const out = fn();
    SpreadsheetApp.flush();
    return out;
  } finally {
    clearCache();
    lock.releaseLock();
  }
}

/** items: [[tableKey, record], ...] */
function saveMany_(token, items) {
  requireAuth_(token);
  if (!Array.isArray(items)) throw new Error('Nothing to save');
  const ids = withLock_(() => items.map(it => saveRow_(it[0], it[1])));
  return { ids: ids, data: getAll_(true) };
}

/* ===== photos ===== */

function photoFolder_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('PHOTO_FOLDER_ID');
  if (saved) {
    try { return DriveApp.getFolderById(saved); } catch (e) { /* recreate below */ }
  }
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER_NAME);
  props.setProperty('PHOTO_FOLDER_ID', folder.getId());
  return folder;
}

function unsetPrimary_(animalId) {
  readTable_('photos')
    .filter(x => x['Animal ID'] === animalId && x['Primary'] === 'Yes')
    .forEach(x => saveRow_('photos', { 'Photo ID': x['Photo ID'], 'Primary': 'No' }));
}

/** p: {animalId, caseId, caption, date, primary, by, dataUrl}. Photos are viewable by link so they show on the site. */
function uploadPhoto_(token, p) {
  requireAuth_(token);
  const m = String(p && p.dataUrl).match(/^data:(image\/[\w+.-]+);base64,(.+)$/);
  if (!m) throw new Error('Not an image');
  const ids = withLock_(() => {
    const name = p.animalId + '_' + (p.date || '') + '_' + Date.now() + '.jpg';
    const file = photoFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const isFirst = !readTable_('photos').some(x => x['Animal ID'] === p.animalId);
    const primary = p.primary || isFirst;
    if (primary) unsetPrimary_(p.animalId);
    return [saveRow_('photos', {
      'Animal ID': p.animalId, 'Case ID': p.caseId || '', 'File ID': file.getId(),
      'Photo URL': 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600',
      'Caption': p.caption || '', 'Date Taken': p.date || '', 'Primary': primary ? 'Yes' : 'No',
      'Uploaded By': p.by || ''
    })];
  });
  return { ids: ids, data: getAll_(true) };
}

function setPrimaryPhoto_(token, photoId) {
  requireAuth_(token);
  withLock_(() => {
    const ph = readTable_('photos').filter(x => x['Photo ID'] === photoId)[0];
    if (!ph) throw new Error('Photo not found');
    unsetPrimary_(ph['Animal ID']);
    saveRow_('photos', { 'Photo ID': photoId, 'Primary': 'Yes' });
  });
  return { ids: [photoId], data: getAll_(true) };
}

/* ===== run from the editor ===== */

/**
 * Run once after pasting, and again whenever you change the password.
 * 1. Grants Sheets and Drive permission and creates the photo folder.
 * 2. If a Script property NEW_PASSWORD exists: hashes it into PASSWORD_HASH,
 *    deletes NEW_PASSWORD, and logs everyone out.
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  Logger.log('Photo folder: ' + photoFolder_().getUrl());
  Logger.log('Animals found: ' + readTable_('animals').length);
  const fresh = props.getProperty('NEW_PASSWORD');
  if (fresh) {
    if (fresh.length < 10) throw new Error('Use at least 10 characters for the password.');
    const salt = Utilities.getUuid();
    props.setProperty('PASSWORD_HASH', salt + '$' + hash_(fresh, salt));
    props.setProperty('SESSION_EPOCH', Utilities.getUuid());
    props.deleteProperty('NEW_PASSWORD');
    props.deleteProperty('EDIT_PASSWORD');
    Logger.log('Password saved as a salted hash. NEW_PASSWORD deleted. Everyone has been logged out.');
  } else {
    Logger.log(props.getProperty('PASSWORD_HASH')
      ? 'Password hash is set.'
      : 'WARNING: no password yet. Add Script property NEW_PASSWORD and run setup() again.');
  }
}

/* ===== one time cleanup of test data (run from the editor) ===== */

const KEEP_ANIMALS = ['D001', 'D002', 'C001', 'C003'];
const DELETE_CASES = ['CS-0008', 'CS-0009'];

/**
 * Keeps only the animals in KEEP_ANIMALS and deletes every other animal with its cases,
 * medicines, updates and photo rows. Also deletes the junk test cases in DELETE_CASES.
 * Safe to run twice. Undo: File > Version history in the Sheet.
 */
function cleanupTestData() {
  withLock_(() => {
    const keep = {};
    KEEP_ANIMALS.forEach(id => { keep[id] = true; });
    const dropCase = {};
    readTable_('cases').forEach(c => {
      if (!keep[c['Animal ID']] || DELETE_CASES.indexOf(c['Case ID']) >= 0) dropCase[c['Case ID']] = true;
    });
    const log = [];
    log.push('Animals: ' + deleteRowsWhere_('animals', r => !keep[r['Animal ID']]));
    log.push('Cases: ' + deleteRowsWhere_('cases', r => dropCase[r['Case ID']]));
    log.push('Medications: ' + deleteRowsWhere_('meds', r => dropCase[r['Case ID']]));
    log.push('Case Updates: ' + deleteRowsWhere_('updates', r => dropCase[r['Case ID']]));
    log.push('Photos: ' + deleteRowsWhere_('photos', r => !keep[r['Animal ID']]));
    Logger.log('Deleted rows. ' + log.join(' | '));
  });
}

/** Deletes whole rows (bottom up, so row numbers stay valid). Returns the deleted IDs. */
function deleteRowsWhere_(key, test) {
  const sh = sheet_(key);
  const width = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, width).getValues()[0].map(String);
  const idc = head.indexOf(ID_COL[key]);
  const last = sh.getLastRow();
  if (last < 2) return 'none';
  const rows = sh.getRange(2, 1, last - 1, width).getValues();
  const gone = [];
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const id = rows[i][idc];
    if (id === '' || id === null) continue;
    const o = {};
    head.forEach((h, j) => { o[h] = rows[i][j]; });
    if (test(o)) { sh.deleteRow(i + 2); gone.push(String(id)); }
  }
  return gone.length ? gone.reverse().join(', ') : 'none';
}
