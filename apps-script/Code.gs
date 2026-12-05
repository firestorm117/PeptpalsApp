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
      logout: () => logout_(),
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
 * show up within CACHE_MINUTES, or at once if the On change trigger from docs/SETUP.md is installed.
 */
const CACHE_MINUTES = 5;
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

/**
 * Logins do not expire. A token is "issuedAt.random.signature". The signature is an HMAC made
 * with a key built from the stored password hash and SESSION_EPOCH, so nothing is stored per login
 * (the cache cannot hold anything longer than 6 hours). Changing the password changes both
 * values, which makes every existing token invalid at once.
 */
function sign_(payload) {
  const key = (PropertiesService.getScriptProperties().getProperty('PASSWORD_HASH') || '') + '|' + epoch_();
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, key));
}

function newToken_() {
  const payload = Date.now() + '.' + Utilities.getUuid();
  return payload + '.' + sign_(payload);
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
  return { token: newToken_(), data: getAll_(true) };
}

/** The token only lives on the device, so logging out means the device forgets it. */
function logout_() {
  return getAll_(false);
}

function isAuthed_(token) {
  if (!token || typeof token !== 'string') return false;
  if (!PropertiesService.getScriptProperties().getProperty('PASSWORD_HASH')) return false;
  const cut = token.lastIndexOf('.');
  if (cut < 1) return false;
  return sameText_(sign_(token.slice(0, cut)), token.slice(cut + 1));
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

/** Tables that point at another table by ID. Used to stop an ID being handed out twice. */
const DEPENDENTS = {
  animals: [['cases', 'Animal ID'], ['photos', 'Animal ID']],
  cases: [['meds', 'Case ID'], ['updates', 'Case ID'], ['photos', 'Case ID']]
};
/** Which earlier record each table must point at: [column, table, required for a new record]. */
const REFS = {
  cases: [['Animal ID', 'animals', true]],
  meds: [['Case ID', 'cases', true]],
  updates: [['Case ID', 'cases', true]],
  photos: [['Animal ID', 'animals', true], ['Case ID', 'cases', false]]
};

/** One column (without the heading) as text. A missing sheet row or column gives an empty list. */
function column_(key, header) {
  const sh = sheet_(key);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const c = head.indexOf(header);
  if (c < 0) return [];
  return sh.getRange(2, c + 1, last - 1, 1).getValues().map(r => String(r[0]));
}

function idSet_(key) {
  const set = {};
  column_(key, ID_COL[key]).forEach(v => { if (v) set[v] = true; });
  return set;
}

/** Error whose text starts with GONE: the website then refreshes its data and tells the user. */
function gone_(what) {
  return new Error('GONE: ' + what + ' no longer exists in the Sheet (someone deleted it). The page has been refreshed.');
}

/**
 * Checks a whole batch before anything is written: every record being edited must still exist and
 * every record it points at (the animal of a case, the case of a medicine) must still exist.
 * A half saved batch would otherwise be possible after someone deleted a row in the Sheet.
 */
function checkItems_(items) {
  const sets = {};
  const has = (key, id) => {
    if (!sets[key]) sets[key] = idSet_(key);
    return !!sets[key][String(id)];
  };
  items.forEach(it => {
    const key = it[0], obj = it[1];
    if (!ID_COL[key]) throw new Error('Unknown table: ' + key);
    if (!obj || typeof obj !== 'object') throw new Error('Bad record');
    const id = obj[ID_COL[key]];
    if (id && !has(key, id)) throw gone_('The record ' + id);
    (REFS[key] || []).forEach(r => {
      const v = obj[r[0]];
      if (v) {
        if (!has(r[1], v)) throw gone_((r[1] === 'animals' ? 'The animal ' : 'The case ') + v);
      } else if (!id && r[2]) {
        throw new Error('Missing ' + r[0]);
      }
    });
  });
}

/**
 * Next free ID. It is above every ID still in the table, every ID that other tables still point at,
 * and the highest number ever handed out (kept in a Script property). So deleting the newest row in
 * the Sheet can never make its ID come back and pick up the old cases or photos of the deleted record.
 */
function newId_(key, ids, obj) {
  let prefix = PREFIX[key], pad = 4;
  if (key === 'animals') { prefix = obj['Species'] === 'Cat' ? 'C' : 'D'; pad = 3; }
  if (key === 'areas') pad = 2;
  let max = 0;
  const see = id => {
    id = String(id);
    if (id.indexOf(prefix) === 0) {
      const n = parseInt(id.slice(prefix.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  };
  ids.forEach(see);
  (DEPENDENTS[key] || []).forEach(d => column_(d[0], d[1]).forEach(see));
  const props = PropertiesService.getScriptProperties();
  const mark = 'MAXID_' + key + '_' + prefix.replace(/\W/g, '_');
  const kept = Number(props.getProperty(mark) || 0);
  if (kept > max) max = kept;
  props.setProperty(mark, String(max + 1));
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
    if (i < 0) throw gone_('The record ' + id);
    row = i + 2;
  } else {
    id = newId_(key, ids, obj);
    obj[ID_COL[key]] = id;
    // A new record may reuse a row whose ID was cleared by hand. Blank every column it does not set,
    // so nothing of the old record is left behind.
    head.forEach(h => { if (h && !(h in obj)) obj[h] = ''; });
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
  const ids = withLock_(() => {
    checkItems_(items);
    return items.map(it => saveRow_(it[0], it[1]));
  });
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
    checkItems_([['photos', { 'Animal ID': p.animalId, 'Case ID': p.caseId || '' }]]);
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
    if (!ph) throw gone_('That photo');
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

/* ===== backups (run from the editor, or on a weekly timer you add by hand) ===== */

const BACKUP_FOLDER = 'PetPals backups';
const BACKUP_KEEP = 8;

/**
 * Saves a full copy of this spreadsheet into a Drive folder called "PetPals backups" and keeps the
 * newest 8 copies (older ones go to the Drive bin, so they can still be restored for 30 days).
 * Only files inside that folder whose name starts with "PetPals backup " are ever removed.
 * Photos are not copied: they already live in Drive and the Sheet only holds their links.
 */
function backupNow() {
  const props = PropertiesService.getScriptProperties();
  let folder = null;
  const savedId = props.getProperty('BACKUP_FOLDER_ID');
  if (savedId) {
    try { folder = DriveApp.getFolderById(savedId); if (folder.isTrashed()) folder = null; } catch (e) { folder = null; }
  }
  if (!folder) {
    const found = DriveApp.getFoldersByName(BACKUP_FOLDER);
    folder = found.hasNext() ? found.next() : DriveApp.createFolder(BACKUP_FOLDER);
    props.setProperty('BACKUP_FOLDER_ID', folder.getId());
  }
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const src = DriveApp.getFileById(SpreadsheetApp.getActive().getId());
  src.makeCopy('PetPals backup ' + stamp, folder);

  const copies = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName().indexOf('PetPals backup ') === 0) copies.push(f);
  }
  copies.sort((a, b) => b.getDateCreated().getTime() - a.getDateCreated().getTime());
  copies.slice(BACKUP_KEEP).forEach(f => f.setTrashed(true));
  Logger.log('Backup saved: PetPals backup ' + stamp + '. Copies kept: ' + Math.min(copies.length, BACKUP_KEEP));
}

/* ===== one time: store a birth date instead of a typed age (run from the editor) ===== */

/**
 * Adds an "Approx Birth Date" column at the end of the Animals sheet. For every animal that has a
 * typed age and no birth date, it fills in a birth date that many years ago. Then the "Approx Age
 * (yrs)" column becomes a formula (calculated from the birth date, never typed) so it stays current.
 * Nothing is lost: each typed age is turned into a birth date before the column is replaced.
 * Safe to run twice: it skips what is already done. Until it has run the site keeps the old typed age.
 */
function addBirthDateColumn() {
  const sh = sheet_('animals');
  const log = [];
  const width = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, width).getValues()[0].map(String);
  const ageCol = head.indexOf('Approx Age (yrs)') + 1;
  const idCol = head.indexOf('Animal ID') + 1;
  if (!ageCol || !idCol) throw new Error('The Animals sheet needs the headings "Animal ID" and "Approx Age (yrs)".');
  const rows = sh.getLastRow() - 1;
  if (rows < 1) throw new Error('The Animals sheet has no rows.');

  // 1. The new column, formatted like the Added On column (typed, dd-mmm-yyyy).
  let dobCol = head.indexOf('Approx Birth Date') + 1;
  if (!dobCol) {
    dobCol = width + 1;
    // The sheet may have no spare column to the right: make room first.
    if (sh.getMaxColumns() < dobCol) sh.insertColumnsAfter(sh.getMaxColumns(), dobCol - sh.getMaxColumns());
    const style = (head.indexOf('Added On') >= 0 ? head.indexOf('Added On') : width - 1) + 1;
    sh.getRange(1, style, rows + 1, 1).copyTo(sh.getRange(1, dobCol, rows + 1, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    sh.getRange(1, dobCol).setValue('Approx Birth Date');
    sh.getRange(2, dobCol, rows, 1).setNumberFormat('dd-mmm-yyyy');
    sh.setColumnWidth(dobCol, 140);
    log.push('added Approx Birth Date');
  } else {
    log.push('Approx Birth Date already there');
  }

  // 2. Typed ages become birth dates. Only rows with an ID, a plain number and no birth date yet.
  const ageRange = sh.getRange(2, ageCol, rows, 1);
  const alreadyFormula = ageRange.getFormulas().some(r => r[0]);
  if (!alreadyFormula) {
    const ids = sh.getRange(2, idCol, rows, 1).getValues();
    const ages = ageRange.getValues();
    const dobs = sh.getRange(2, dobCol, rows, 1).getValues();
    const now = new Date();
    let filled = 0;
    for (let i = 0; i < rows; i += 1) {
      const age = ages[i][0];
      if (!ids[i][0] || dobs[i][0] !== '' || age === '' || isNaN(Number(age))) continue;
      const months = Math.round(Number(age) * 12);
      const d = new Date(now.getFullYear(), now.getMonth() - months, 1);
      d.setDate(Math.min(now.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      dobs[i][0] = d;
      filled += 1;
    }
    sh.getRange(2, dobCol, rows, 1).setValues(dobs);
    log.push('birth dates filled from ages: ' + filled);

    // 3. The age column becomes a formula, styled like a calculated (blue) column.
    const calc = head.indexOf('Photo Count') + 1;
    if (calc) sh.getRange(1, calc, rows + 1, 1).copyTo(sh.getRange(1, ageCol, rows + 1, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    sh.getRange(1, ageCol).setValue('Approx Age (yrs)');
    const dobLetter = colLetter_(dobCol);
    const f = [];
    for (let r = 2; r <= rows + 1; r += 1) f.push(['=IF(' + dobLetter + r + '="","",ROUND(YEARFRAC(' + dobLetter + r + ',TODAY()),1))']);
    ageRange.setFormulas(f);
    ageRange.setNumberFormat('0.0');
    log.push('Approx Age (yrs) is now calculated');
  } else {
    log.push('Approx Age (yrs) is already calculated');
  }
  clearCache();
  Logger.log(log.join(' | '));
}

function colLetter_(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/* ===== one time: repair dates written before the Sheet time zone was set to India ===== */

/* ===== one time: remove Animals columns the site no longer uses (run from the editor) ===== */

/** Columns the site stopped using. Edit this list if you want to keep one. */
const OLD_ANIMAL_COLUMNS = ['Sterilisation Date', 'Ear Notch', 'Deworming Date', 'Next Deworming Due', 'Caretaker', 'Caretaker Phone'];

/**
 * Deletes the old columns from the Animals sheet. It saves a backup copy first. A column is left alone
 * (and named in the log) when another formula still points at it, because deleting it would break that formula.
 * Safe to run twice: columns that are already gone are skipped.
 */
function removeOldColumns() {
  const sh = sheet_('animals');
  const width = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, width).getValues()[0].map(h => String(h).trim());
  const targets = [];
  head.forEach((h, i) => { if (OLD_ANIMAL_COLUMNS.indexOf(h) >= 0) targets.push({ name: h, col: i + 1 }); });
  if (!targets.length) { Logger.log('Nothing to remove: the old columns are already gone.'); return; }

  // Every formula that could point at a target column: those on Animals, and any elsewhere that mention Animals.
  const targetCols = targets.map(t => t.col);
  const refs = [];
  SpreadsheetApp.getActive().getSheets().forEach(s => {
    const isAnimals = s.getSheetId() === sh.getSheetId();
    const rows = s.getLastRow();
    const cols = s.getLastColumn();
    if (!rows || !cols) return;
    const forms = s.getRange(1, 1, rows, cols).getFormulas();
    forms.forEach((row, r) => row.forEach((f, c) => {
      if (!f || (isAnimals && targetCols.indexOf(c + 1) >= 0)) return;
      if (!isAnimals && f.indexOf('Animals') < 0) return;
      refs.push(f);
    }));
  });
  const used = t => {
    const L = colLetter_(t.col);
    const re = new RegExp('(^|[^A-Za-z0-9_])\\$?' + L + '\\$?[0-9]*(:\\$?' + L + '\\$?[0-9]*)?(?![A-Za-z0-9_(])');
    return refs.some(f => re.test(f.replace(/"[^"]*"/g, '')));
  };
  const keep = targets.filter(used);
  const drop = targets.filter(t => keep.indexOf(t) < 0);
  if (!drop.length) { Logger.log('Nothing removed. Still used by a formula: ' + keep.map(t => t.name).join(', ')); return; }

  backupNow();
  drop.sort((a, b) => b.col - a.col).forEach(t => sh.deleteColumn(t.col));
  clearCache();
  Logger.log('Removed: ' + drop.map(t => t.name).join(', ') + (keep.length ? ' | Kept, a formula uses them: ' + keep.map(t => t.name).join(', ') : ''));
}

/**
 * Before the Sheet's own time zone matched the script's (Asia/Kolkata), dates saved by the website
 * were stored as 18:30 on the day before. They displayed one day early in the Sheet. Changing the
 * time zone does not move values that are already stored, so this moves them to the right midnight.
 * Only plain date cells with a time of day are touched (formulas and typed dates are left alone).
 * Safe to run twice: after the first run nothing has a time of day, so nothing more changes.
 */
function fixDateShift() {
  const log = [];
  Object.keys(SHEETS).forEach(key => {
    const sh = sheet_(key);
    const w = sh.getLastColumn();
    const n = sh.getLastRow() - 1;
    if (w < 1 || n < 1) return;
    const head = sh.getRange(1, 1, 1, w).getValues()[0].map(String);
    const vals = sh.getRange(2, 1, n, w).getValues();
    const forms = sh.getRange(2, 1, n, w).getFormulas();
    let fixed = 0;
    head.forEach((h, c) => {
      if (!/date|added on/i.test(h)) return;
      for (let r = 0; r < n; r += 1) {
        const v = vals[r][c];
        if (!(v instanceof Date) || forms[r][c]) continue;
        if (!v.getHours() && !v.getMinutes() && !v.getSeconds()) continue;
        sh.getRange(r + 2, c + 1).setValue(new Date(v.getFullYear(), v.getMonth(), v.getDate() + (v.getHours() >= 12 ? 1 : 0)));
        fixed += 1;
      }
    });
    log.push(SHEETS[key] + ': ' + fixed);
  });
  clearCache();
  Logger.log('Dates moved to midnight. ' + log.join(' | '));
}
