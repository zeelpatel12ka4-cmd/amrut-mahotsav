/**
 * =============================================================================
 * Amrut Mahotsav 2026 — Two-Way Google Sheets <-> Supabase Live Sync Bridge
 * =============================================================================
 *
 * SETUP (takes 2 minutes — NO Google Cloud project needed!):
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Create a NEW script file named `AmrutSync.gs` (do NOT delete your existing
 *    registration Apps Script!) and paste this entire file.
 * 3. Click Project Settings (gear icon) -> Script Properties -> add these 2:
 *      - AMRUT_API_URL            = https://api-production-65cfa6d7.up.railway.app/api/v1
 *      - AMRUT_SHEETS_SYNC_SECRET = <paste the secret I gave you privately>
 * 4. Change SOURCE_SHEET_NAME below if your registration responses tab has a
 *    different name (example: 'Form Responses 1' or 'Sheet1').
 * 5. Reload the Google Sheet -> click menu "Amrut Sync":
 *      - "Test Connection"
 *      - "Run Full 2-Way Sync"
 *      - "Setup Auto Sync (Every 5 min)"
 *
 * OPTIONAL INSTANT SYNC (<1 second):
 *   Inside your existing registration Apps Script function right after
 *   `sheet.appendRow(...)`, add ONE line:
 *     pushLastRowToAmrut_();
 *
 * SAFETY:
 *   - NEVER edits or deletes your registration input tab!
 *   - Writes live Supabase data only to 4 separate output tabs:
 *       "Live Registrations", "Day 1 Attendance", "Day 2 Attendance", "Meal Passes"
 *   - Duplicate-safe: server deduplicates by (mobile + normalized name) and
 *     (batch + row number). Shared family mobiles with different names are BOTH kept!
 */

const SOURCE_SHEET_NAME = 'Form Responses 1'; // <-- Change if your tab name is different
const BATCH_SIZE = 100;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Amrut Sync')
    .addItem('Test Connection', 'testAmrutConnection')
    .addItem('Run Full 2-Way Sync', 'runFullAmrutSync')
    .addSeparator()
    .addItem('Push New Alumni → Supabase', 'pushNewAlumniToSupabase')
    .addItem('Pull Live Data ← Supabase', 'pullLiveSnapshotFromSupabase')
    .addSeparator()
    .addItem('Setup Auto Sync (Every 5 min)', 'setupAutoSyncTrigger')
    .addToUi();
}

function getAmrutConfig_() {
  const props = PropertiesService.getScriptProperties();
  const apiUrl = (props.getProperty('AMRUT_API_URL') || '').replace(/\/+$/, '');
  const secret = (props.getProperty('AMRUT_SHEETS_SYNC_SECRET') || '').trim();
  if (!apiUrl || !secret) {
    throw new Error('Missing Script Properties: set AMRUT_API_URL and AMRUT_SHEETS_SYNC_SECRET in Apps Script Project Settings.');
  }
  return { apiUrl, secret };
}

function amrutFetch_(path, method, payload) {
  const cfg = getAmrutConfig_();
  const opts = {
    method: method || 'get',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: {
      'X-Sheets-Sync-Secret': cfg.secret,
    },
  };
  if (payload !== undefined) opts.payload = JSON.stringify(payload);
  const res = UrlFetchApp.fetch(cfg.apiUrl + path, opts);
  const code = res.getResponseCode();
  const text = res.getContentText();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error('HTTP ' + code + ': ' + text.slice(0, 200));
  }
  if (code < 200 || code >= 300 || json.success === false) {
    throw new Error('API Error HTTP ' + code + ': ' + (json.error && json.error.message ? json.error.message : text));
  }
  return json.data;
}

function testAmrutConnection() {
  const data = amrutFetch_('/integrations/sheets/ping', 'get');
  SpreadsheetApp.getUi().alert(
    'Connected to Amrut Mahotsav 2026!\n\n' +
    'Alumni Master rows: ' + data.alumniMasterCount + '\n' +
    'Active Event Registrations: ' + data.activeRegistrationsCount
  );
}

/**
 * Finds the column index (0-based) matching any of the English/Gujarati header hints.
 */
function findCol_(headers, keywords) {
  const lower = headers.map(function (h) { return String(h || '').toLowerCase().trim(); });
  for (let k = 0; k < keywords.length; k++) {
    const kw = keywords[k].toLowerCase();
    for (let i = 0; i < lower.length; i++) {
      if (lower[i].indexOf(kw) !== -1) return i;
    }
  }
  return -1;
}

function mapRowToAlumni_(rowNumber, headers, values) {
  const cName = findCol_(headers, ['full name', 'first name', 'student name', 'alumni name', 'name', 'નામ']);
  const cMobile = findCol_(headers, ['mobile', 'phone', 'contact', 'મોબાઇલ', 'મોબાઈલ', 'નંબર']);
  const cWa = findCol_(headers, ['whatsapp', 'વોટ્સએપ', 'વોટ્સેપ']);
  const cSchool = findCol_(headers, ['school', 'institute', 'શાળા', 'સંસ્થા']);
  const cYear = findCol_(headers, ['passing year', 'last study', 'year of study', 'batch', 'pass', 'અભ્યાસ વર્ષ', 'વર્ષ']);
  const cBirth = findCol_(headers, ['birth place', 'native', 'જન્મસ્થળ', 'વતન']);
  const cCity = findCol_(headers, ['current city', 'village', 'city', 'ગામ', 'શહેર']);
  const cAddr = findCol_(headers, ['address', 'સરનામું']);
  const cYob = findCol_(headers, ['year of birth', 'dob', 'birth year', 'જન્મ વર્ષ']);
  const cQual = findCol_(headers, ['qualification', 'education', 'degree', 'લાયકાત', 'શિક્ષણ']);
  const cOcc = findCol_(headers, ['occupation', 'profession', 'business', 'job', 'વ્યવસાય', 'નોકરી']);
  const cEmail = findCol_(headers, ['email', 'e-mail', 'ઈમેલ']);
  const cNote = findCol_(headers, ['note', 'remark', 'comment', 'નોંધ', 'માહિતી']);
  const cTs = findCol_(headers, ['timestamp', 'date', 'સમય']);

  const name = cName >= 0 ? String(values[cName] || '').trim() : '';
  if (!name) return null;

  const rawObj = {};
  for (let i = 0; i < headers.length; i++) {
    rawObj[String(headers[i] || ('col_' + i))] = values[i] === undefined ? '' : String(values[i]);
  }

  return {
    rowNumber: rowNumber,
    fullName: name,
    mobile: cMobile >= 0 ? String(values[cMobile] || '').trim() : '',
    whatsapp: cWa >= 0 ? String(values[cWa] || '').trim() : '',
    school: cSchool >= 0 ? String(values[cSchool] || '').trim() : '',
    lastStudyYear: cYear >= 0 ? String(values[cYear] || '').trim() : '',
    birthPlace: cBirth >= 0 ? String(values[cBirth] || '').trim() : '',
    currentCity: cCity >= 0 ? String(values[cCity] || '').trim() : '',
    currentAddress: cAddr >= 0 ? String(values[cAddr] || '').trim() : '',
    yearOfBirth: cYob >= 0 ? String(values[cYob] || '').trim() : '',
    qualification: cQual >= 0 ? String(values[cQual] || '').trim() : '',
    occupation: cOcc >= 0 ? String(values[cOcc] || '').trim() : '',
    email: cEmail >= 0 ? String(values[cEmail] || '').trim() : '',
    additionalNote: cNote >= 0 ? String(values[cNote] || '').trim() : '',
    timestamp: cTs >= 0 ? String(values[cTs] || '').trim() : '',
    rawRow: rawObj,
  };
}

/**
 * Push ONLY unsynced rows from SOURCE_SHEET_NAME -> Supabase alumni_master.
 */
function pushNewAlumniToSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SOURCE_SHEET_NAME);
  if (!sheet) {
    throw new Error('Sheet tab "' + SOURCE_SHEET_NAME + '" not found. Update SOURCE_SHEET_NAME in AmrutSync.gs.');
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { received: 0, inserted: 0, skippedExisting: 0 };

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const props = PropertiesService.getScriptProperties();
  const prevSynced = Number(props.getProperty('AMRUT_LAST_SYNCED_ROW') || '1');
  const startRow = Math.max(2, prevSynced + 1);
  if (startRow > lastRow) {
    Logger.log('No new rows to push (lastSynced=' + prevSynced + ', lastRow=' + lastRow + ').');
    return { received: 0, inserted: 0, skippedExisting: 0 };
  }

  let totalInserted = 0;
  let totalSkipped = 0;
  let totalReceived = 0;

  for (let r = startRow; r <= lastRow; r += BATCH_SIZE) {
    const count = Math.min(BATCH_SIZE, lastRow - r + 1);
    const values = sheet.getRange(r, 1, count, lastCol).getDisplayValues();
    const payloadRows = [];
    for (let i = 0; i < values.length; i++) {
      const mapped = mapRowToAlumni_(r + i, headers, values[i]);
      if (mapped) payloadRows.push(mapped);
    }
    if (payloadRows.length > 0) {
      const res = amrutFetch_('/integrations/sheets/import-alumni', 'post', {
        sheetName: SOURCE_SHEET_NAME,
        rows: payloadRows,
      });
      totalReceived += res.received || 0;
      totalInserted += res.inserted || 0;
      totalSkipped += res.skippedExisting || 0;
    }
    props.setProperty('AMRUT_LAST_SYNCED_ROW', String(r + count - 1));
  }

  Logger.log('Push done: received=' + totalReceived + ', inserted=' + totalInserted + ', skipped=' + totalSkipped);
  return { received: totalReceived, inserted: totalInserted, skippedExisting: totalSkipped };
}

/**
 * Call this 1-line helper right after your existing Apps Script appends a new
 * registration row for instant (<1 second) push into Supabase!
 */
function pushLastRowToAmrut_() {
  try {
    pushNewAlumniToSupabase();
  } catch (err) {
    Logger.log('pushLastRowToAmrut_ error (5-min trigger will retry): ' + err);
  }
}

/**
 * Helper to overwrite a dedicated READ-ONLY output tab atomically.
 */
function writeTab_(ss, tabName, rows) {
  let ws = ss.getSheetByName(tabName);
  if (!ws) ws = ss.insertSheet(tabName);
  ws.clearContents();
  if (!rows || rows.length === 0) return;
  const numCols = rows[0].length;
  ws.getRange(1, 1, rows.length, numCols).setValues(rows);
  ws.getRange(1, 1, 1, numCols)
    .setFontWeight('bold')
    .setBackground('#6B1426')
    .setFontColor('#FFF8ED');
  ws.setFrozenRows(1);
}

/**
 * Pull live registrations, Day 1 & Day 2 attendance, and Meal Passes from Supabase
 * into 4 separate read-only tabs (NEVER touches your input registration tab!).
 */
function pullLiveSnapshotFromSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const snap = amrutFetch_('/integrations/sheets/snapshot', 'get');
  writeTab_(ss, 'Live Registrations', snap.sheets.registrations);
  writeTab_(ss, 'Day 1 Attendance', snap.sheets.day1Attendance);
  writeTab_(ss, 'Day 2 Attendance', snap.sheets.day2Attendance);
  writeTab_(ss, 'Meal Passes', snap.sheets.mealPasses);
  return snap.summary;
}

function runFullAmrutSync() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    const pushRes = pushNewAlumniToSupabase();
    const pullSummary = pullLiveSnapshotFromSupabase();
    Logger.log('Full sync OK: push=' + JSON.stringify(pushRes) + ' pull=' + JSON.stringify(pullSummary));
  } finally {
    lock.releaseLock();
  }
}

/**
 * Installs a 5-minute automatic 2-way sync trigger (idempotent — won't duplicate triggers).
 */
function setupAutoSyncTrigger() {
  const existing = ScriptApp.getProjectTriggers();
  for (let i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === 'runFullAmrutSync') {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger('runFullAmrutSync').timeBased().everyMinutes(5).create();
  SpreadsheetApp.getUi().alert('Auto Sync enabled! Every 5 minutes this Sheet and Supabase will sync both ways.');
}
