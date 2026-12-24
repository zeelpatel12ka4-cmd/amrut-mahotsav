/**
 * =============================================================================
 * Amrut Mahotsav 2026 — Two-Way Google Sheets <-> Supabase Live Sync Bridge
 * =============================================================================
 * Configured specifically for:
 *   Spreadsheet: Jotana Alumni Data Collection
 *   Sheet ID:    1lq0sIbNZgurhotHzhJUKIuchvyUlU-pq_WHKa_0N32M
 *   Input Tab:   Alumnidata (19 columns)
 *
 * SETUP (2 minutes — NO Google Cloud project needed!):
 * 1. Open "Jotana Alumni Data Collection" -> Extensions -> Apps Script.
 * 2. Click "+" -> Script -> name it `AmrutSync` (DO NOT delete your existing
 *    registration Apps Script!) and paste this entire file.
 * 3. Click Project Settings (gear icon) -> Script Properties -> add these 2:
 *      - AMRUT_API_URL            = https://api-production-65cfa6d7.up.railway.app/api/v1
 *      - AMRUT_SHEETS_SYNC_SECRET = <same value you set in Railway api Variables>
 * 4. Reload the Google Sheet -> click menu "Amrut Sync":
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
 *   - NEVER edits or deletes your `Alumnidata` tab!
 *   - Writes live Supabase data only to 4 separate output tabs:
 *       "Live Registrations", "Day 1 Attendance", "Day 2 Attendance", "Meal Passes"
 *   - Duplicate-safe: server deduplicates by (mobile + normalized name) and
 *     (batch + row number). Shared family mobiles with different names are BOTH kept!
 */

const SOURCE_SHEET_NAME = 'Alumnidata';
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
 * Exact header lookup first, then substring fallback (English & Gujarati).
 */
function findCol_(headers, exactNames, fallbackKeywords) {
  const lower = headers.map(function (h) { return String(h || '').toLowerCase().trim(); });
  for (let k = 0; k < exactNames.length; k++) {
    const target = exactNames[k].toLowerCase().trim();
    const idx = lower.indexOf(target);
    if (idx !== -1) return idx;
  }
  for (let k = 0; k < (fallbackKeywords || []).length; k++) {
    const kw = fallbackKeywords[k].toLowerCase();
    for (let i = 0; i < lower.length; i++) {
      if (lower[i].indexOf(kw) !== -1) return i;
    }
  }
  return -1;
}

function val_(values, idx) {
  return idx >= 0 && values[idx] !== undefined ? String(values[idx]).trim() : '';
}

function mapRowToAlumni_(rowNumber, headers, values) {
  const cTs = findCol_(headers, ['Timestamp'], ['timestamp', 'સમય']);
  const cName = findCol_(headers, ['Full Name'], ['full name', 'first name', 'name', 'નામ']);
  const cCode = findCol_(headers, ['Country Code'], ['country code']);
  const cMob = findCol_(headers, ['Mobile / WhatsApp Number'], ['mobile', 'phone', 'મોબાઇલ', 'મોબાઈલ']);
  const cFullNum = findCol_(headers, ['Full Number'], ['full number']);
  const cBirth = findCol_(headers, ['Birth Place / Native Place'], ['birth place', 'native', 'જન્મસ્થળ', 'વતન']);
  const cAddr = findCol_(headers, ['Current Address'], ['address', 'સરનામું']);
  const cSchool = findCol_(headers, ['School'], ['school', 'institute', 'શાળા']);
  const cYear = findCol_(headers, ['Last Study Year'], ['last study year', 'passing year', 'batch', 'વર્ષ']);
  const cYob = findCol_(headers, ['Year of Birth'], ['year of birth', 'dob', 'જન્મ વર્ષ']);
  const cQual = findCol_(headers, ['Highest Educational Qualification'], ['qualification', 'education', 'લાયકાત']);
  const cCity = findCol_(headers, ['Current Village / City'], ['current village', 'current city', 'village', 'city', 'ગામ']);
  const cEmail = findCol_(headers, ['Email ID'], ['email', 'e-mail', 'ઈમેલ']);
  const cOcc = findCol_(headers, ['Current Occupation / Job / Business'], ['occupation', 'profession', 'job', 'વ્યવસાય']);
  const cDiffWa = findCol_(headers, ['Different WhatsApp Number'], ['different whatsapp']);
  const cNote = findCol_(headers, ['Additional Information / Note'], ['additional information', 'note', 'remark', 'નોંધ']);

  const name = val_(values, cName);
  if (!name) return null;

  // Prefer "Full Number" (already contains country code), else combine Country Code + Mobile
  const fullNum = val_(values, cFullNum);
  const rawCode = val_(values, cCode);
  const rawMob = val_(values, cMob);
  const mobile = fullNum || (rawCode && rawMob && rawMob.indexOf('+') !== 0 ? (rawCode + ' ' + rawMob) : rawMob);

  const rawObj = {};
  for (let i = 0; i < headers.length; i++) {
    rawObj[String(headers[i] || ('col_' + i))] = values[i] === undefined ? '' : String(values[i]);
  }

  return {
    rowNumber: rowNumber,
    fullName: name,
    mobile: mobile,
    whatsapp: val_(values, cDiffWa) || mobile,
    school: val_(values, cSchool),
    lastStudyYear: val_(values, cYear),
    birthPlace: val_(values, cBirth),
    currentCity: val_(values, cCity),
    currentAddress: val_(values, cAddr),
    yearOfBirth: val_(values, cYob),
    qualification: val_(values, cQual),
    occupation: val_(values, cOcc),
    email: val_(values, cEmail),
    additionalNote: val_(values, cNote),
    timestamp: val_(values, cTs),
    rawRow: rawObj,
  };
}

/**
 * Push ONLY unsynced rows from `Alumnidata` -> Supabase alumni_master.
 * First run safely scans from row 2 and server skips all duplicates already in DB.
 */
function pushNewAlumniToSupabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SOURCE_SHEET_NAME);
  if (!sheet) {
    throw new Error('Sheet tab "' + SOURCE_SHEET_NAME + '" not found.');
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
 * registration row to `Alumnidata` for instant (<1 second) push into Supabase!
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
 * into 4 separate read-only tabs (NEVER touches `Alumnidata`!).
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
  SpreadsheetApp.getUi().alert('Auto Sync enabled! Every 5 minutes `Alumnidata` and Supabase will sync both ways.');
}
