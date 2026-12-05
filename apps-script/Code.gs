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

/* ===== one time: columns for animals that are with the vet (run from the editor) ===== */

function colLetter_(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Adds three columns to the end of the Cases sheet (Care Location, Vet Admitted Date, Expected Back
 * Date), a Care Location list to the Lists sheet, and two rows to the Summary sheet. Only adds:
 * existing cells are never changed. Safe to run twice: whatever already exists is skipped.
 * Until this has been run, the website hides everything about the vet.
 */
function addVetColumns() {
  const ss = SpreadsheetApp.getActive();
  const log = [];
  const lists = sheet_('lists');
  const cases = sheet_('cases');

  // 1. The dropdown list on the Lists sheet. The website shows the vet controls once this exists.
  const lw = Math.max(lists.getLastColumn(), 1);
  const lhead = lists.getRange(1, 1, 1, lw).getValues()[0].map(String);
  if (lhead.indexOf('Care Location') < 0) {
    const col = lw + 1;
    lists.getRange(1, lw).copyTo(lists.getRange(1, col), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    lists.getRange(1, col).setValue('Care Location');
    lists.getRange(2, col, 2, 1).setValues([['On campus'], ['With vet']]);
    log.push('Lists: added Care Location');
  } else {
    log.push('Lists: Care Location already there');
  }

  // 2. The columns on the Cases sheet, formatted like the Notes column.
  const cw = cases.getLastColumn();
  const chead = cases.getRange(1, 1, 1, cw).getValues()[0].map(String);
  const rows = Math.max(cases.getLastRow(), 2);
  const style = (chead.indexOf('Notes') >= 0 ? chead.indexOf('Notes') : cw - 1) + 1;
  ['Care Location', 'Vet Admitted Date', 'Expected Back Date'].forEach(h => {
    if (chead.indexOf(h) >= 0) { log.push('Cases: ' + h + ' already there'); return; }
    const col = chead.length + 1;
    cases.getRange(1, style, rows, 1).copyTo(cases.getRange(1, col, rows, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    cases.getRange(1, col).setValue(h);
    cases.setColumnWidth(col, 140);
    if (h === 'Care Location') {
      const rule = SpreadsheetApp.newDataValidation().requireValueInList(['On campus', 'With vet'], true).setAllowInvalid(false).build();
      cases.getRange(2, col, rows - 1, 1).setDataValidation(rule);
    } else {
      cases.getRange(2, col, rows - 1, 1).setNumberFormat('dd-mmm-yyyy');
    }
    chead.push(h);
    log.push('Cases: added ' + h);
  });

  // 3. Two rows at the bottom of the Summary sheet: dogs and cats that are with the vet right now.
  const sum = ss.getSheetByName('Summary');
  const colOf = h => chead.indexOf(h) + 1;
  if (!sum) {
    log.push('Summary: sheet not found, skipped');
  } else if (!colOf('Species') || !colOf('Case Status') || !colOf('Care Location')) {
    log.push('Summary: a needed Cases column is missing, skipped');
  } else {
    const last = sum.getLastRow();
    const labels = sum.getRange(1, 1, last, 1).getValues().map(r => String(r[0]));
    if (labels.indexOf('With the vet right now (open cases)') >= 0) {
      log.push('Summary: rows already there');
    } else {
      const at = last + 2;
      const from = labels.findIndex(t => t.indexOf('Injured right now') === 0) + 1;
      if (from > 0) sum.getRange(from, 1, 2, 4).copyTo(sum.getRange(at, 1, 2, 4), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      const sheetName = SHEETS.cases;
      const rng = h => sheetName + '!$' + colLetter_(colOf(h)) + '$2:$' + colLetter_(colOf(h));
      const count = sp => ['Active', 'Recovering'].map(st =>
        'COUNTIFS(' + rng('Species') + ',"' + sp + '",' + rng('Case Status') + ',"' + st + '",' + rng('Care Location') + ',"With vet")').join('+');
      sum.getRange(at, 1, 1, 4).setValues([['With the vet right now (open cases)', 'Dogs', 'Cats', 'Total']]);
      sum.getRange(at + 1, 1).setValue('Cases with the vet');
      sum.getRange(at + 1, 2).setFormula('=' + count('Dog'));
      sum.getRange(at + 1, 3).setFormula('=' + count('Cat'));
      sum.getRange(at + 1, 4).setFormula('=B' + (at + 1) + '+C' + (at + 1));
      log.push('Summary: added rows at ' + at);
    }
  }
  clearCache();
  Logger.log(log.join(' | '));
}
