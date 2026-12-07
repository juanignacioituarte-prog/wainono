/**
 * Wainono Farm Monitor - Web App Backend (Fixed)
 *
 * Complete script. Select all in the Apps Script editor and paste this over
 * the top, then Deploy > Manage deployments > edit > New version > Deploy.
 *
 * Differences from the original version:
 *   1. doGet     - added the 'units' branch
 *   2. doPost    - added the 'save_units' branch
 *   3. getUnits / saveUnits functions at the bottom (Farm Units)
 *   4. getFeedSettings - 'silage' added to the JSON-parse whitelist
 *   5. Herd grass allocation (m2/cow/day) and magnesium / calcium dosing:
 *      normalizeHerds keeps the new fields typed, getFeedSettings no longer
 *      hands the app an empty herd list when the cell is blank, and
 *      saveFeedSettings mirrors the herds into a readable "Herds" sheet.
 *   6. Herd numbers log: doGet 'herd_log' branch, doPost 'herd_log' branch and
 *      getHerdLog / appendHerdLog, backed by a new append-only "HerdLog" sheet.
 *   7. Cow numbers are now owned by the sheet. doPost 'herd_cows' applies one
 *      add / remove / set at a time under the script lock and writes the log row
 *      itself, and saveFeedSettings no longer takes herdCows from the payload,
 *      so a phone holding an old page cannot overwrite everyone else's counts.
 *   8. Silage stock: pins on the map, each with a number of bales or tons,
 *      and kg DM per bale for bales.
 *      doGet 'silage' and 'silage_log'; doPost 'save_silage_location',
 *      'silage_stock', 'delete_silage_location' and 'save_silage_products'.
 *      New sheets "silage", "silage products" and "silage log".
 *   9. Reasons for paddocks out are a list kept in the sheet "out reasons"
 *      (reason | color), managed from the app: doPost 'save_out_reasons'.
 *      The list goes to the app with the feed settings (outReasons) and with
 *      ?type=out (reasons).
 *  10. Partial walks (the app's CHECK screen) go to their own sheet
 *      "partial walk", never to "Farmwalks": doPost 'save_partial_walk',
 *      doGet 'partial_walk'.
 *  12. Parts of paddocks out of rotation, drawn as a polygon (sheet "out
 *      parts"): doGet 'out_parts', doPost 'save_out_part', 'delete_out_part'.
 *  11. Fert ordered per paddock per grazing (the app's Fert screen), sheet
 *      "fert": doPost 'save_fert' (tick or untick), doGet 'fert'.
 * Everything else is byte-identical to what you had.
 */

// Bump this whenever the script changes. ?type=version says what is actually
// deployed, so "did the paste take?" is a question with an answer.
var SCRIPT_VERSION = "2026-12-08-a";

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
                       .setMimeType(ContentService.MimeType.JSON);
}

function errorResponse(msg) {
  return ContentService.createTextOutput(JSON.stringify({ status: "error", message: msg }))
                       .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var type = (e && e.parameter && e.parameter.type) ? e.parameter.type : 'feed_settings';
  if (type === 'breaks') {
    return getBreaks();
  } else if (type === 'units') {
    return getUnits();
  } else if (type === 'out') {
    return getOut();
  } else if (type === 'herd_log') {
    return getHerdLog();
  } else if (type === 'paddocks') {
    return getPaddocks();
  } else if (type === 'tabs') {
    return listTabs();
  } else if (type === 'walk_order') {
    return getWalkOrder();
  } else if (type === 'maintenance') {
    return getMaintenance();
  } else if (type === 'silage') {
    return getSilage();
  } else if (type === 'partial_walk') {
    return getPartialWalk();
  } else if (type === 'fert') {
    return getFert();
  } else if (type === 'out_parts') {
    return getOutParts();
  } else if (type === 'silage_log') {
    return getSilageLog();
  } else if (type === 'version') {
    return jsonResponse({ status: "success", version: SCRIPT_VERSION });
  } else {
    return getFeedSettings();
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);

    if (!e || !e.postData || !e.postData.contents) {
      return errorResponse("Empty POST body");
    }

    var payload = JSON.parse(e.postData.contents);
    var type = payload.type;

    if (type === 'breaks') {
      return saveBreaks(payload.breaks);
    } else if (type === 'feed_settings') {
      return saveFeedSettings(payload);
    } else if (type === 'farmwalk_batch') {
      return saveFarmwalkBatch(payload.entries);
    } else if (type === 'update_paddock_history') {
      return updatePaddockHistory(payload.paddock, payload.entries);
    } else if (type === 'farmwalk_entry' || type === 'farmwalk') {
      return saveFarmwalkEntry(payload);
    } else if (type === 'save_units' || type === 'units') {
      return saveUnits(payload.units);
    } else if (type === 'save_out' || type === 'out') {
      return saveOut(payload.out);
    } else if (type === 'herd_log') {
      return appendHerdLog(payload.entries);
    } else if (type === 'herd_cows') {
      return applyHerdCows(payload);
    } else if (type === 'paddocks') {
      return savePaddocks(payload);
    } else if (type === 'farmwalk_load') {
      return loadFarmwalk(payload);
    } else if (type === 'rename_paddock') {
      return renamePaddockEverywhere(payload);
    } else if (type === 'save_walk_order') {
      return saveWalkOrder(payload.order);
    } else if (type === 'save_maintenance_job') {
      return saveMaintenanceJob(payload.job);
    } else if (type === 'delete_maintenance_job') {
      return deleteMaintenanceJob(payload.id);
    } else if (type === 'save_maintenance_categories') {
      return saveMaintenanceCategories(payload.categories);
    } else if (type === 'save_partial_walk') {
      return savePartialWalk(payload);
    } else if (type === 'save_fert') {
      return saveFert(payload);
    } else if (type === 'save_out_part') {
      return saveOutPart(payload.part);
    } else if (type === 'delete_out_part') {
      return deleteOutPart(payload.id);
    } else if (type === 'save_out_reasons') {
      return saveOutReasons(payload.reasons);
    } else if (type === 'save_silage_location') {
      return saveSilageLocation(payload);
    } else if (type === 'silage_stock') {
      return applySilageStock(payload);
    } else if (type === 'delete_silage_location') {
      return deleteSilageLocation(payload);
    } else if (type === 'save_silage_products') {
      return saveSilageProducts(payload.products);
    } else {
      return errorResponse("Unknown payload type: " + type);
    }
  } catch (err) {
    return errorResponse("Execution error: " + err.toString());
  } finally {
    lock.releaseLock();
  }
}

/* ================== FARMWALK FUNCTIONS ================== */

function saveFarmwalkBatch(entriesList) {
  if (!Array.isArray(entriesList) || entriesList.length === 0) {
    return errorResponse("No entries provided");
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Farmwalks") || ss.getSheets()[0];

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["Date", "Paddock", "Cover", "Reason"]);
  }

  var rows = [];
  entriesList.forEach(function(item) {
    var dateStr = item.date;
    var formattedDate = dateStr;
    if (dateStr && dateStr.indexOf('-') > -1) {
      var parts = dateStr.split('-');
      if (parts.length === 3) formattedDate = parts[2] + '/' + parts[1] + '/' + parts[0];
    }
    var paddock = item.paddock;
    var cover = Number(item.cover);
    var reason = item.reason || "";
    rows.push([formattedDate, paddock, isNaN(cover) ? 0 : cover, reason]);
  });

  if (rows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
  }

  return jsonResponse({ status: "success", count: rows.length });
}

function saveFarmwalkEntry(payload) {
  var paddock = payload.paddock;
  var cover = Number(payload.cover);
  var reason = payload.reason || "";
  var dateStr = payload.date;

  if (!paddock) return errorResponse("Missing paddock name");

  var formattedDate = dateStr;
  if (dateStr && dateStr.indexOf('-') > -1) {
    var parts = dateStr.split('-');
    if (parts.length === 3) formattedDate = parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Farmwalks") || ss.getSheets()[0];

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["Date", "Paddock", "Cover", "Reason"]);
  }

  sheet.appendRow([formattedDate, paddock, isNaN(cover) ? 0 : cover, reason]);

  return jsonResponse({ status: "success", paddock: paddock, cover: cover });
}

function updatePaddockHistory(paddockName, entriesList) {
  if (!paddockName) return errorResponse("Missing paddock name");

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Farmwalks") || ss.getSheets()[0];

  /* Edit the paddock's rows where they are.
   *
   * This used to take every row of the paddock out and write them back at the
   * bottom of the tab. The rows sit in the order they were walked, and the
   * next walk follows that order, so one edit sent the paddock to the end of
   * every walk's route. Now a date that is still there is changed in its own
   * row, a date that was removed is deleted, and only a new date is added. */
  var wanted = [];
  (Array.isArray(entriesList) ? entriesList : []).forEach(function(item) {
    var dateStr = String(item.date || "");
    var formattedDate = dateStr;
    if (dateStr.indexOf('-') > -1) {
      var parts = dateStr.split('-');
      if (parts.length === 3) formattedDate = parts[2] + '/' + parts[1] + '/' + parts[0];
    }
    wanted.push({ date: formattedDate, cover: Number(item.cover) || 0, reason: item.reason || "", used: false });
  });

  var pKey = normalisePaddockKey(paddockName);
  var lastRow = sheet.getLastRow();
  var drop = [];
  if (lastRow > 1) {
    var data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    // Top down, so if a date is in twice the first (original) row is kept.
    for (var i = 0; i < data.length; i++) {
      if (normalisePaddockKey(data[i][1]) !== pKey) continue;
      var match = null;
      for (var w = 0; w < wanted.length; w++) {
        if (!wanted[w].used && sameFarmwalkDate(data[i][0], wanted[w].date)) { match = wanted[w]; break; }
      }
      if (match) {
        match.used = true;
        sheet.getRange(i + 2, 3, 1, 2).setValues([[match.cover, match.reason]]);
      } else {
        drop.push(i + 2);
      }
    }
  }
  for (var d = drop.length - 1; d >= 0; d--) sheet.deleteRow(drop[d]);   // bottom up, so row numbers hold
  wanted.forEach(function(e) {
    if (!e.used) sheet.appendRow([e.date, paddockName, e.cover, e.reason]);
  });

  return jsonResponse({ status: "success", paddock: paddockName });
}

/* ================== BREAKS & SETTINGS HELPERS ================== */

function getBreaks() {
  var sheet = getOrCreateSheet("Breaks");
  var lastRow = sheet.getLastRow();
  var lastColumn = sheet.getLastColumn();
  if (lastRow < 2) return jsonResponse({ status: "success", breaks: [] });
  var headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  var data = sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues();
  var breaks = data.map(function(row) {
    var b = {};
    headers.forEach(function(header, index) {
      var val = row[index];
      if (header === 'vertices') {
        try { b[header] = JSON.parse(val || "[]"); } catch (e) { b[header] = []; }
      } else if (header === 'isCropBreak' || header === 'isDeleted') {
        b[header] = (val === true || String(val).toUpperCase() === 'TRUE');
      } else {
        b[header] = val;
      }
    });
    return b;
  });
  return jsonResponse({ status: "success", breaks: breaks });
}

function saveBreaks(breaksList) {
  if (!Array.isArray(breaksList)) return errorResponse("Payload breaks must be array");
  var sheet = getOrCreateSheet("Breaks");
  sheet.clearContents();
  var headers = ["id", "name", "paddock", "vertices", "areaSqm", "areaHa", "distanceMeters", "cropWidthMeters", "cropMode", "createdAt", "createdBy", "group", "comment", "isCropBreak", "cropStatus", "isDeleted", "deletedBy", "deletedAt", "lastEditedBy", "lastEditedAt"];
  sheet.appendRow(headers);
  var rows = [];
  breaksList.forEach(function(b) {
    rows.push([b.id || "", b.name || "", b.paddock || "", JSON.stringify(b.vertices || []), b.areaSqm || 0, b.areaHa || 0, b.distanceMeters || 0, b.cropWidthMeters || 0, b.cropMode || "", b.createdAt || "", b.createdBy || "", b.group || "", b.comment || "", b.isCropBreak ? "TRUE" : "FALSE", b.cropStatus || "", b.isDeleted ? "TRUE" : "FALSE", b.deletedBy || "", b.deletedAt || "", b.lastEditedBy || "", b.lastEditedAt || ""]);
  });
  if (rows.length > 0) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  return jsonResponse({ status: "success", count: rows.length });
}

var JSON_SETTING_KEYS = ['herdCows', 'cropYields', 'cropHerds', 'customHerds', 'manualBreaks', 'customPaddocks', 'silage'];
var ARRAY_SETTING_KEYS = ['cropHerds', 'customHerds', 'customPaddocks'];

function getFeedSettings() {
  var sheet = getOrCreateSheet("Settings");
  var lastRow = sheet.getLastRow();
  var settings = {};
  if (lastRow > 0) {
    var data = sheet.getRange(1, 1, lastRow, 2).getValues();
    data.forEach(function(row) {
      var key = row[0]; var val = row[1];
      if (JSON_SETTING_KEYS.indexOf(key) !== -1) {
        var fallback = ARRAY_SETTING_KEYS.indexOf(key) !== -1 ? [] : {};
        try { settings[key] = JSON.parse(val || JSON.stringify(fallback)); }
        catch (e) { settings[key] = fallback; }
      } else { settings[key] = val; }
    });
  }

  // The app assigns customHerds straight onto BREAK_GROUPS. A blank or corrupt
  // cell used to hand it {} or [], leaving it with no herds at all - drop the
  // key instead so the app keeps the herds it already has.
  if (Array.isArray(settings.customHerds) && settings.customHerds.length > 0) {
    settings.customHerds = normalizeHerds(settings.customHerds);
  } else {
    delete settings.customHerds;
  }

  // Every phone reads this at start-up, so the reasons travel with it rather
  // than costing another read of the sheet.
  var reasons = readOutReasons();
  if (reasons.length > 0) settings.outReasons = reasons;

  return jsonResponse(settings);
}

// Read one Settings key without disturbing the rest of the sheet.
function readSettingValue(sheet, key) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 1) return null;
  var data = sheet.getRange(1, 1, lastRow, 2).getValues();
  for (var i = 0; i < data.length; i++) {
    if (data[i][0] === key) return data[i][1];
  }
  return null;
}

function writeSettingValue(sheet, key, val) {
  var lastRow = sheet.getLastRow();
  if (lastRow >= 1) {
    var data = sheet.getRange(1, 1, lastRow, 1).getValues();
    for (var i = 0; i < data.length; i++) {
      if (data[i][0] === key) { sheet.getRange(i + 1, 2).setValue(val); return; }
    }
  }
  sheet.appendRow([key, val]);
}

function saveFeedSettings(payload) {
  var sheet = getOrCreateSheet("Settings");

  // Cow numbers are NOT taken from this payload. They belong to the herd_cows
  // endpoint, which applies one change at a time under the script lock. A phone
  // can sit on an open page for days, and this save rewrites the whole sheet -
  // so honouring herdCows here let a stale device push old counts back over
  // everyone else's work. Whatever the sheet already holds wins.
  var existingHerdCows = readSettingValue(sheet, 'herdCows');

  // Same danger for the herd list itself. This payload carries whatever herds
  // that device happens to know about, so a herd it has never heard of must
  // survive the save. Removal happens only through deleteHerds.
  var existingHerdsRaw = readSettingValue(sheet, 'customHerds');
  var existingHerds = [];
  if (existingHerdsRaw) {
    try { existingHerds = JSON.parse(existingHerdsRaw) || []; } catch (e) { existingHerds = []; }
  }
  if (!Array.isArray(existingHerds)) existingHerds = [];

  // A delete has to be remembered for a while. Otherwise the next device that
  // still has the herd in its list simply puts it back.
  var tombstones = readHerdTombstones(sheet);
  if (Array.isArray(payload.deleteHerds)) {
    payload.deleteHerds.forEach(function(id) {
      if (!id) return;
      var known = false;
      tombstones.forEach(function(t) { if (String(t.id) === String(id)) known = true; });
      if (!known) tombstones.push({ id: String(id), ts: new Date().toISOString() });
    });
  }

  if (Array.isArray(payload.customHerds)) {
    payload.customHerds = mergeHerdLists(existingHerds, payload.customHerds,
                                         tombstones.map(function(t) { return t.id; }));
  }
  payload.deletedHerds = tombstones;

  sheet.clearContents();
  var keysToIgnore = ['type', 'breaks', 'herdEdit', 'deleteHerds'];

  if (payload.customHerds) payload.customHerds = normalizeHerds(payload.customHerds);

  var rows = [];
  Object.keys(payload).forEach(function(key) {
    if (keysToIgnore.indexOf(key) !== -1) return;
    var val = payload[key];
    // Only seed herdCows from a client when the sheet has never had it.
    if (key === 'herdCows' && existingHerdCows) val = existingHerdCows;
    if (typeof val === 'object' && val !== null) val = JSON.stringify(val);
    rows.push([key, val]);
  });
  if (rows.length > 0) sheet.getRange(1, 1, rows.length, 2).setValues(rows);

  var herdCowsForReport = existingHerdCows || payload.herdCows;
  if (typeof herdCowsForReport === 'string') {
    try { herdCowsForReport = JSON.parse(herdCowsForReport); } catch (e) { herdCowsForReport = {}; }
  }
  writeHerdSheet(payload.customHerds, herdCowsForReport);

  return jsonResponse({ status: "success" });
}

/**
 * Decide what the herd list should be after a save.
 *
 * A herd being absent from the incoming list means NOTHING. The device may
 * simply never have heard of it - a page opened before it was created, or one
 * that started work before it had finished reading the sheet. Absence used to
 * mean "delete", and that quietly removed herds again and again.
 *
 * incoming wins for herds it knows about, so renames and tick boxes still work.
 * A herd only goes when its id is named in deleteIds, which the app fills in
 * only when someone presses delete on that herd.
 */
// How long a deleted herd stays deleted even if a device still lists it. Long
// enough for every phone to have refreshed, short enough that the same id can
// be used again later.
var HERD_TOMBSTONE_DAYS = 7;

function readHerdTombstones(sheet) {
  var raw = readSettingValue(sheet, 'deletedHerds');
  var list = [];
  if (raw) { try { list = JSON.parse(raw) || []; } catch (e) { list = []; } }
  if (!Array.isArray(list)) list = [];

  var cutoff = new Date().getTime() - (HERD_TOMBSTONE_DAYS * 24 * 60 * 60 * 1000);
  var live = [];
  list.forEach(function(t) {
    if (!t || !t.id) return;
    var when = new Date(t.ts).getTime();
    if (!isFinite(when) || when > cutoff) live.push(t);   // undated entries are kept
  });
  return live;
}

function mergeHerdLists(existing, incoming, deleteIds) {
  var doomed = {};
  if (Array.isArray(deleteIds)) {
    deleteIds.forEach(function(id) { if (id) doomed[String(id)] = true; });
  }

  var seen = {};
  var out = [];
  incoming.forEach(function(h) {
    if (!h || !h.id || doomed[String(h.id)]) return;
    seen[String(h.id)] = true;
    out.push(h);
  });

  existing.forEach(function(h) {
    if (!h || !h.id) return;
    if (seen[String(h.id)] || doomed[String(h.id)]) return;
    out.push(h);            // the sender did not know about this one - keep it
  });

  return out;
}

/**
 * The only thing that may change a herd's cow number.
 *
 * doPost holds the script lock, so read-modify-write here is atomic: two people
 * moving cows at the same moment both land, and "from" is always the number that
 * was really there, not what some phone last saw. The log row is written here
 * for the same reason - a client cannot know the true previous value.
 *
 * mode 'delta' adds or removes; mode 'set' forces a total.
 */
function applyHerdCows(payload) {
  if (!payload || !payload.herd) return errorResponse("Missing herd");

  var sheet = getOrCreateSheet("Settings");

  // Signal at a gate is poor. If the reply was lost on the way back the person
  // is told it failed and taps again, so the same change must never be applied
  // twice. The log row is the record of it having happened.
  if (payload.id) {
    var already = findHerdLogEntry(payload.id);
    if (already) {
      var currentRaw = readSettingValue(sheet, 'herdCows');
      var currentCows = {};
      if (currentRaw) { try { currentCows = JSON.parse(currentRaw) || {}; } catch (e) { currentCows = {}; } }
      return jsonResponse({ status: "success", entry: already, herdCows: currentCows,
                            staleOnClient: false, repeated: true });
    }
  }

  var raw = readSettingValue(sheet, 'herdCows');
  var cows = {};
  if (raw) { try { cows = JSON.parse(raw) || {}; } catch (e) { cows = {}; } }
  if (typeof cows !== 'object' || cows === null || Array.isArray(cows)) cows = {};

  var from = Number(cows[payload.herd]) || 0;
  var to;

  if (payload.mode === 'set') {
    to = Number(payload.to);
    if (!isFinite(to)) return errorResponse("Bad total");
  } else {
    var delta = Number(payload.delta);
    if (!isFinite(delta) || delta === 0) return errorResponse("Bad delta");
    to = from + delta;
  }
  if (to < 0) to = 0;
  to = Math.round(to);

  cows[payload.herd] = to;
  writeSettingValue(sheet, 'herdCows', JSON.stringify(cows));

  var entry = {
    id: payload.id || ('hl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)),
    ts: payload.ts || new Date().toISOString(),
    herd: String(payload.herd),
    herdName: String(payload.herdName || payload.herd),
    from: from,
    to: to,
    delta: to - from,
    user: String(payload.user || 'Unknown User')
  };
  if (entry.delta !== 0) appendHerdLogRows([entry]);

  return jsonResponse({
    status: "success",
    entry: entry,
    herdCows: cows,
    // So the client can say "someone else changed it" instead of silently
    // showing a jump the person did not make.
    staleOnClient: (payload.expectedFrom !== undefined && Number(payload.expectedFrom) !== from)
  });
}

/* ================== HERDS: GRASS ALLOCATION & MINERALS ================== */

function toNumberOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  var n = Number(v);
  return isNaN(n) ? null : n;
}

function toBool(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

/**
 * Keep the per-herd grass allocation (m2/cow/day) and the magnesium / calcium
 * dosing fields as real numbers and booleans, whatever the cell happened to
 * hold. A herd that has never been given these fields keeps them empty, which
 * the app reads as "share the daily area proportionally, no minerals".
 */
function normalizeHerds(herds) {
  if (!Array.isArray(herds)) return [];
  return herds.map(function(h) {
    if (!h || typeof h !== 'object') return h;
    h.m2_per_cow = toNumberOrNull(h.m2_per_cow);
    h.mag_on = toBool(h.mag_on);
    h.mag_g  = toNumberOrNull(h.mag_g);
    h.cal_on = toBool(h.cal_on);
    h.cal_g  = toNumberOrNull(h.cal_g);
    return h;
  });
}

/**
 * Mirror the herds into a readable "Herds" sheet so break size and the mineral
 * amounts to load can be read straight off the spreadsheet. The app still reads
 * herds from the customHerds JSON in Settings - this sheet is a report, not a
 * source, so it can never disagree with what the app is using.
 */
function writeHerdSheet(herds, herdCows) {
  if (!Array.isArray(herds)) return;
  try {
    var cows = (herdCows && typeof herdCows === 'object') ? herdCows : {};
    var sheet = getOrCreateSheet("Herds");
    sheet.clearContents();

    var headers = ["id", "name", "cows", "on grass", "on crop", "OAD",
                   "m2/cow/day", "break ha/day",
                   "magnesium", "Mg g/cow", "Mg kg/day",
                   "calcium", "Ca g/cow", "Ca kg/day"];
    sheet.appendRow(headers);

    var rows = [];
    herds.forEach(function(h) {
      if (!h || h.id === 'all') return;
      var n    = Number(cows[h.id]) || 0;
      var m2   = toNumberOrNull(h.m2_per_cow);
      var magOn = toBool(h.mag_on), magG = toNumberOrNull(h.mag_g);
      var calOn = toBool(h.cal_on), calG = toNumberOrNull(h.cal_g);
      rows.push([
        h.id || "", h.name || "", n,
        h.on_grass ? "TRUE" : "FALSE",
        h.on_crop  ? "TRUE" : "FALSE",
        h.is_oad   ? "TRUE" : "FALSE",
        m2 === null ? "" : m2,
        m2 === null ? "" : (m2 * n) / 10000,
        magOn ? "TRUE" : "FALSE",
        magG === null ? "" : magG,
        (magOn && magG !== null) ? (magG * n) / 1000 : "",
        calOn ? "TRUE" : "FALSE",
        calG === null ? "" : calG,
        (calOn && calG !== null) ? (calG * n) / 1000 : ""
      ]);
    });

    if (rows.length > 0) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  } catch (err) {
    // A reporting sheet must never cost the user their settings save.
  }
}

function getOrCreateSheet(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  return sheet;
}

/* ================== FARM UNITS ================== */

function getUnits() {
  var sheet = getOrCreateSheet("Units");
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return jsonResponse({ status: "success", units: [] });

  var data = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  var units = [];

  data.forEach(function(row) {
    if (!row[0] && !row[1]) return;

    var paddocks = [];
    var raw = row[3];
    try {
      paddocks = JSON.parse(raw || "[]");
    } catch (e) {
      paddocks = String(raw || "").split(/[|,]/).map(function(s) {
        return s.trim();
      }).filter(function(s) { return s.length > 0; });
    }
    if (!Array.isArray(paddocks)) paddocks = [];

    units.push({
      id: String(row[0] || ""),
      name: String(row[1] || ""),
      color: String(row[2] || "") || "#9b59b6",
      paddocks: paddocks
    });
  });

  return jsonResponse({ status: "success", units: units });
}

/* ================== PADDOCKS OUT OF ROTATION ================== */
// Sheet "out": paddock | status   (status is one of the reasons, upper case)
// Row 1 is a header, matching how the app's CSV reader skips the first line.
//
// Sheet "out reasons": reason | color. The reasons are managed from the app.
// While the sheet is empty the app uses its own three: Crop, Silage, Other.

function readOutReasons() {
  var sheet = getOrCreateSheet("out reasons");
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var out = [];
  var seen = {};
  sheet.getRange(2, 1, lastRow - 1, 2).getValues().forEach(function(r) {
    var label = String(r[0] == null ? "" : r[0]).trim();
    if (!label || seen[label.toUpperCase()]) return;
    seen[label.toUpperCase()] = true;
    out.push({ reason: label, color: String(r[1] == null ? "" : r[1]).trim() });
  });
  return out;
}

// The whole list, written in one go (it is short and changes rarely).
function saveOutReasons(list) {
  if (!Array.isArray(list)) return errorResponse("Payload reasons must be array");
  var rows = [];
  var seen = {};
  list.forEach(function(r) {
    if (!r) return;
    var label = String(r.reason == null ? "" : r.reason).trim();
    var color = String(r.color == null ? "" : r.color).trim();
    if (!label || seen[label.toUpperCase()]) return;
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) color = "#7f8c8d";
    seen[label.toUpperCase()] = true;
    rows.push([label, color]);
  });
  if (rows.length === 0) return errorResponse("Empty reason list - nothing saved");

  var sheet = getOrCreateSheet("out reasons");
  sheet.clearContents();
  sheet.getRange(1, 1, 1, 2).setValues([["reason", "color"]]);
  sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  return jsonResponse({ status: "success", count: rows.length, reasons: readOutReasons() });
}

function getOut() {
  var sheet = getOrCreateSheet("out");
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return jsonResponse({ status: "success", out: [], reasons: readOutReasons() });

  var data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  var out = [];
  data.forEach(function(row) {
    var name = String(row[0] || "").trim();
    if (!name) return;
    out.push({
      paddock: name,
      status: String(row[1] || "OUT").trim().toUpperCase()
    });
  });
  return jsonResponse({ status: "success", out: out, reasons: readOutReasons() });
}

function saveOut(outList) {
  if (!Array.isArray(outList)) return errorResponse("Payload out must be array");

  var sheet = getOrCreateSheet("out");
  sheet.clearContents();
  sheet.appendRow(["paddock", "status"]);

  var rows = [];
  outList.forEach(function(o) {
    if (!o) return;
    var name = String(o.paddock || "").trim();
    if (!name) return;
    rows.push([name, String(o.status || "OUT").trim().toUpperCase()]);
  });

  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }

  return jsonResponse({ status: "success", count: rows.length });
}

/* ================== FARM MAINTENANCE ==================
 * Sheet "maintenance": one row per job.
 *   id | status | category | sub | title | notes | type | geometry |
 *   createdBy | createdAt | fixedBy | fixedAt | fixNotes
 * status is "open" or "fixed". geometry is JSON: a point {lat,lng} or a
 * line [{lat,lng},...]. A fixed job keeps its row, which is the history.
 *
 * Sheet "maintenance categories": category | subcategory (one row per pair).
 */
var MAINT_COLS = ["id", "status", "category", "sub", "title", "notes", "type",
                  "geometry", "createdBy", "createdAt", "fixedBy", "fixedAt", "fixNotes"];

function maintenanceSheet() {
  var sheet = getOrCreateSheet("maintenance");
  if (sheet.getLastRow() === 0) sheet.appendRow(MAINT_COLS);
  return sheet;
}

function getMaintenance() {
  var sheet = maintenanceSheet();
  var jobs = [];
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var data = sheet.getRange(2, 1, lastRow - 1, MAINT_COLS.length).getValues();
    data.forEach(function(row) {
      if (!String(row[0] || "").trim()) return;
      var job = {};
      MAINT_COLS.forEach(function(c, i) { job[c] = row[i]; });
      try { job.geometry = JSON.parse(job.geometry || "null"); } catch (e) { job.geometry = null; }
      ["createdAt", "fixedAt"].forEach(function(f) {
        if (job[f] && job[f].toISOString) job[f] = job[f].toISOString();
        else job[f] = String(job[f] || "");
      });
      MAINT_COLS.forEach(function(c) {
        if (c !== "geometry" && typeof job[c] !== "string") job[c] = String(job[c] == null ? "" : job[c]);
      });
      jobs.push(job);
    });
  }
  return jsonResponse({ status: "success", jobs: jobs, categories: readMaintenanceCategories() });
}

// One job at a time, found by its id. Two people can report jobs at once
// without either of them writing over the other's list.
function saveMaintenanceJob(job) {
  if (!job || !job.id) return errorResponse("Missing job id");
  var sheet = maintenanceSheet();
  var row = MAINT_COLS.map(function(c) {
    if (c === "geometry") return JSON.stringify(job.geometry || null);
    return job[c] == null ? "" : String(job[c]);
  });

  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === String(job.id).trim()) {
        sheet.getRange(i + 2, 1, 1, MAINT_COLS.length).setValues([row]);
        return jsonResponse({ status: "success", id: job.id, updated: true });
      }
    }
  }
  sheet.appendRow(row);
  return jsonResponse({ status: "success", id: job.id, updated: false });
}

function deleteMaintenanceJob(id) {
  if (!id) return errorResponse("Missing job id");
  var sheet = maintenanceSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = ids.length - 1; i >= 0; i--) {
      if (String(ids[i][0]).trim() === String(id).trim()) {
        sheet.deleteRow(i + 2);
        return jsonResponse({ status: "success", id: id });
      }
    }
  }
  return errorResponse("Job not found: " + id);
}

function readMaintenanceCategories() {
  var sheet = getOrCreateSheet("maintenance categories");
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var out = [];
  sheet.getRange(2, 1, lastRow - 1, 2).getValues().forEach(function(r) {
    var cat = String(r[0] == null ? "" : r[0]).trim();
    if (!cat) return;
    out.push({ category: cat, sub: String(r[1] == null ? "" : r[1]).trim() });
  });
  return out;
}

function saveMaintenanceCategories(list) {
  if (!Array.isArray(list)) return errorResponse("Payload categories must be array");
  var rows = [];
  var seen = {};
  list.forEach(function(c) {
    if (!c) return;
    var cat = String(c.category == null ? "" : c.category).trim();
    var sub = String(c.sub == null ? "" : c.sub).trim();
    if (!cat) return;
    var key = cat.toLowerCase() + "|" + sub.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    rows.push([cat, sub]);
  });
  if (rows.length === 0) return errorResponse("Empty category list - nothing saved");

  var sheet = getOrCreateSheet("maintenance categories");
  sheet.clearContents();
  sheet.getRange(1, 1, 1, 2).setValues([["category", "subcategory"]]);
  sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  return jsonResponse({ status: "success", count: rows.length });
}

/* ================== SILAGE STOCK ==================
 * Sheet "silage": one row per location (a pin on the map).
 *   id | name | product | form | quantity | dm | notes | lat | lng |
 *   createdBy | createdAt | baleKgDm
 * form is "bales" or "stack". Bales are counted in bales, a stack in tons.
 * dm is the dry matter in percent, or empty when nobody has tested it.
 * baleKgDm is the average kg of dry matter in one bale (bales only), so the
 * bales can be counted as tons of DM too.
 *
 * Sheet "silage products": product (one per row).
 *
 * Sheet "silage log": append only, one row per change of a quantity.
 *   id | timestamp | location id | location | product | form | from | to |
 *   change | user | note
 *
 * The quantity is owned by the sheet, the same way the cow numbers are: a
 * phone asks for "add 12" or "take 4" and the sum is done here under the
 * script lock, so two people at two stacks cannot write over each other.
 */
var SILAGE_COLS = ["id", "name", "product", "form", "quantity", "dm", "notes",
                   "lat", "lng", "createdBy", "createdAt", "baleKgDm"];
var SILAGE_LOG_HEADERS = ["id", "timestamp", "location id", "location", "product",
                          "form", "from", "to", "change", "user", "note"];

function silageSheet() {
  var sheet = getOrCreateSheet("silage");
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(SILAGE_COLS);
  } else {
    // A sheet made by an older script has fewer columns: name the new ones.
    var header = sheet.getRange(1, 1, 1, SILAGE_COLS.length).getValues()[0];
    if (String(header[SILAGE_COLS.length - 1]) !== SILAGE_COLS[SILAGE_COLS.length - 1]) {
      sheet.getRange(1, 1, 1, SILAGE_COLS.length).setValues([SILAGE_COLS]);
    }
  }
  return sheet;
}

function silageLogSheet() {
  var sheet = getOrCreateSheet("silage log");
  if (sheet.getLastRow() === 0) sheet.appendRow(SILAGE_LOG_HEADERS);
  return sheet;
}

// Tons can have a decimal. Two places is plenty and keeps 0.1 + 0.2 honest.
function silageNumber(v) {
  var n = Number(v);
  if (!isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function silageDm(v) {
  if (v === null || v === undefined || v === '') return '';
  var n = Number(v);
  if (!isFinite(n) || n <= 0 || n > 100) return '';
  return Math.round(n * 10) / 10;
}

// kg of DM in one bale: a positive number, or empty when not known.
function silageBaleKg(v) {
  if (v === null || v === undefined || v === '') return '';
  var n = Number(v);
  if (!isFinite(n) || n <= 0 || n > 2000) return '';
  return Math.round(n * 10) / 10;
}

function silageForm(v) {
  return String(v || '').toLowerCase() === 'stack' ? 'stack' : 'bales';
}

function silageStamp(v) {
  var isDate = v && typeof v.getTime === 'function' && !isNaN(v.getTime());
  return isDate ? v.toISOString() : String(v || "");
}

function silageRowToLocation(row) {
  return {
    id: String(row[0]),
    name: String(row[1] == null ? "" : row[1]),
    product: String(row[2] == null ? "" : row[2]),
    form: silageForm(row[3]),
    quantity: silageNumber(row[4]),
    dm: silageDm(row[5]),
    notes: String(row[6] == null ? "" : row[6]),
    lat: Number(row[7]),
    lng: Number(row[8]),
    createdBy: String(row[9] == null ? "" : row[9]),
    createdAt: silageStamp(row[10]),
    baleKgDm: silageBaleKg(row[11])
  };
}

function silageLocationToRow(loc) {
  return [String(loc.id), String(loc.name || ""), String(loc.product || ""), silageForm(loc.form),
          silageNumber(loc.quantity), silageDm(loc.dm), String(loc.notes || ""),
          Number(loc.lat), Number(loc.lng), String(loc.createdBy || ""), String(loc.createdAt || ""),
          silageBaleKg(loc.baleKgDm)];
}

// The sheet row number of a location, or -1.
function findSilageRow(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) return i + 2;
  }
  return -1;
}

function readSilageLocation(sheet, rowNumber) {
  return silageRowToLocation(sheet.getRange(rowNumber, 1, 1, SILAGE_COLS.length).getValues()[0]);
}

function getSilage() {
  var sheet = silageSheet();
  var locations = [];
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, SILAGE_COLS.length).getValues().forEach(function(row) {
      if (!String(row[0] || "").trim()) return;
      locations.push(silageRowToLocation(row));
    });
  }
  return jsonResponse({ status: "success", locations: locations, products: readSilageProducts() });
}

function readSilageProducts() {
  var sheet = getOrCreateSheet("silage products");
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var out = [];
  sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(r) {
    var name = String(r[0] == null ? "" : r[0]).trim();
    if (name) out.push(name);
  });
  return out;
}

function saveSilageProducts(list) {
  if (!Array.isArray(list)) return errorResponse("Payload products must be array");
  var rows = [];
  var seen = {};
  list.forEach(function(p) {
    var name = String(p == null ? "" : p).trim();
    if (!name || seen[name.toLowerCase()]) return;
    seen[name.toLowerCase()] = true;
    rows.push([name]);
  });
  if (rows.length === 0) return errorResponse("Empty product list - nothing saved");

  var sheet = getOrCreateSheet("silage products");
  sheet.clearContents();
  sheet.getRange(1, 1).setValue("product");
  sheet.getRange(2, 1, rows.length, 1).setValues(rows);
  return jsonResponse({ status: "success", count: rows.length });
}

/**
 * A new pin, or new details for an old one (name, %DM, notes, where it is).
 *
 * The quantity is only taken from the payload when the pin is new. After that
 * it changes through applySilageStock alone, so editing a name on a phone that
 * has an old number on screen cannot put that old number back.
 */
function saveSilageLocation(payload) {
  var loc = payload && payload.location;
  if (!loc || !loc.id) return errorResponse("Missing location id");
  if (!isFinite(Number(loc.lat)) || !isFinite(Number(loc.lng))) return errorResponse("Missing position");
  if (!String(loc.name || "").trim()) return errorResponse("Missing name");

  var sheet = silageSheet();
  var rowNumber = findSilageRow(sheet, loc.id);

  if (rowNumber !== -1) {
    var old = readSilageLocation(sheet, rowNumber);
    old.name = String(loc.name).trim();
    old.dm = silageDm(loc.dm);
    old.baleKgDm = old.form === 'bales' ? silageBaleKg(loc.baleKgDm) : '';
    old.notes = String(loc.notes || "");
    old.lat = Number(loc.lat);
    old.lng = Number(loc.lng);
    sheet.getRange(rowNumber, 1, 1, SILAGE_COLS.length).setValues([silageLocationToRow(old)]);
    return jsonResponse({ status: "success", location: old, updated: true });
  }

  var user = String(payload.user || loc.createdBy || "Unknown User");
  var fresh = {
    id: String(loc.id),
    name: String(loc.name).trim(),
    product: String(loc.product || "Silage").trim(),
    form: silageForm(loc.form),
    quantity: Math.max(0, silageNumber(loc.quantity)),
    dm: silageDm(loc.dm),
    notes: String(loc.notes || ""),
    lat: Number(loc.lat),
    lng: Number(loc.lng),
    createdBy: user,
    createdAt: String(loc.createdAt || new Date().toISOString()),
    baleKgDm: ''
  };
  if (fresh.form === 'bales') fresh.baleKgDm = silageBaleKg(loc.baleKgDm);
  sheet.appendRow(silageLocationToRow(fresh));

  if (fresh.quantity !== 0) {
    appendSilageLogRows([{
      id: 'sl_new_' + fresh.id, ts: fresh.createdAt, location: fresh.id, locationName: fresh.name,
      product: fresh.product, form: fresh.form, from: 0, to: fresh.quantity, delta: fresh.quantity,
      user: user, note: "New location"
    }]);
  }
  return jsonResponse({ status: "success", location: fresh, updated: false });
}

/**
 * The only thing that may change the quantity at a location.
 * mode 'delta' adds or takes; mode 'set' forces the number after a count.
 */
function applySilageStock(payload) {
  if (!payload || !payload.location) return errorResponse("Missing location");

  var sheet = silageSheet();
  var rowNumber = findSilageRow(sheet, payload.location);
  if (rowNumber === -1) return errorResponse("Location not found: " + payload.location);
  var loc = readSilageLocation(sheet, rowNumber);

  // Poor signal: the reply can be lost and the person taps again. The log row
  // is the record that the change already happened, so it is not done twice.
  if (payload.id) {
    var already = findSilageLogEntry(payload.id);
    if (already) return jsonResponse({ status: "success", entry: already, location: loc, repeated: true });
  }

  var from = loc.quantity;
  var to;
  if (payload.mode === 'set') {
    to = Number(payload.to);
    if (!isFinite(to)) return errorResponse("Bad total");
  } else {
    var delta = Number(payload.delta);
    if (!isFinite(delta) || delta === 0) return errorResponse("Bad amount");
    to = from + delta;
  }
  if (to < 0) to = 0;
  to = silageNumber(to);

  loc.quantity = to;
  sheet.getRange(rowNumber, SILAGE_COLS.indexOf("quantity") + 1).setValue(to);

  var entry = {
    id: payload.id || ('sl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)),
    ts: payload.ts || new Date().toISOString(),
    location: loc.id,
    locationName: loc.name,
    product: loc.product,
    form: loc.form,
    from: from,
    to: to,
    delta: silageNumber(to - from),
    user: String(payload.user || 'Unknown User'),
    note: String(payload.note || '')
  };
  if (entry.delta !== 0) appendSilageLogRows([entry]);

  return jsonResponse({ status: "success", entry: entry, location: loc });
}

// The pin goes. What was still there is written to the log as taken away, so
// the totals in the log still add up.
function deleteSilageLocation(payload) {
  if (!payload || !payload.id) return errorResponse("Missing location id");
  var sheet = silageSheet();
  var rowNumber = findSilageRow(sheet, payload.id);
  if (rowNumber === -1) return errorResponse("Location not found: " + payload.id);

  var loc = readSilageLocation(sheet, rowNumber);
  if (loc.quantity !== 0) {
    appendSilageLogRows([{
      id: 'sl_del_' + loc.id, ts: new Date().toISOString(), location: loc.id, locationName: loc.name,
      product: loc.product, form: loc.form, from: loc.quantity, to: 0, delta: -loc.quantity,
      user: String(payload.user || 'Unknown User'), note: "Location deleted"
    }]);
  }
  sheet.deleteRow(rowNumber);
  return jsonResponse({ status: "success", id: loc.id });
}

function silageLogRowToEntry(row) {
  return {
    id: String(row[0]),
    ts: silageStamp(row[1]),
    location: String(row[2] || ""),
    locationName: String(row[3] || ""),
    product: String(row[4] || ""),
    form: silageForm(row[5]),
    from: silageNumber(row[6]),
    to: silageNumber(row[7]),
    delta: silageNumber(row[8]),
    user: String(row[9] || ""),
    note: String(row[10] == null ? "" : row[10])
  };
}

function getSilageLog() {
  var sheet = silageLogSheet();
  var lastRow = sheet.getLastRow();
  var entries = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, SILAGE_LOG_HEADERS.length).getValues().forEach(function(row) {
      if (row[0]) entries.push(silageLogRowToEntry(row));
    });
  }
  return jsonResponse({ status: "success", entries: entries });
}

function findSilageLogEntry(id) {
  var sheet = silageLogSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  var data = sheet.getRange(2, 1, lastRow - 1, SILAGE_LOG_HEADERS.length).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) return silageLogRowToEntry(data[i]);
  }
  return null;
}

function appendSilageLogRows(entries) {
  var sheet = silageLogSheet();
  var lastRow = sheet.getLastRow();

  var seen = {};
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(r) {
      if (r[0]) seen[String(r[0])] = true;
    });
  }

  var rows = [];
  entries.forEach(function(e) {
    if (!e || !e.id || seen[String(e.id)]) return;
    seen[String(e.id)] = true;
    rows.push([
      String(e.id), e.ts || new Date().toISOString(), String(e.location || ""),
      String(e.locationName || ""), String(e.product || ""), silageForm(e.form),
      silageNumber(e.from), silageNumber(e.to), silageNumber(e.delta),
      String(e.user || "Unknown User"), String(e.note || "")
    ]);
  });

  if (rows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, SILAGE_LOG_HEADERS.length).setValues(rows);
  }
  return rows.length;
}

/* ================== PARTIAL WALK ==================
 * Sheet "partial walk": covers measured to test the app's estimate (the CHECK
 * screen). Kept apart from "Farmwalks" on purpose (Juani, 13 Oct 2026): a few
 * paddocks measured on a day must not look like a farmwalk, and the last full
 * farmwalk is never changed by them.
 *   date | paddock | cover | group | estimate | start | start date | days | user | saved at
 * group is A (growth), B (1500 + growth) or C (residual). estimate is what the
 * app estimated for that day. One row per paddock per date: saving the same
 * paddock again on the same date replaces its row.
 */
var PARTIAL_COLS = ["date", "paddock", "cover", "group", "estimate", "start", "start date", "days", "user", "saved at"];

function partialWalkSheet() {
  var sheet = getOrCreateSheet("partial walk");
  if (sheet.getLastRow() === 0) sheet.appendRow(PARTIAL_COLS);
  return sheet;
}

function partialText(v) {
  var isDate = v && typeof v.getTime === 'function' && !isNaN(v.getTime());
  if (!isDate) return String(v == null ? "" : v).trim();
  // A date cell: back to the yyyy-mm-dd the app sends, in the farm's time zone.
  return Utilities.formatDate(v, "Pacific/Auckland", "yyyy-MM-dd");
}

function getPartialWalk() {
  var sheet = partialWalkSheet();
  var lastRow = sheet.getLastRow();
  var rows = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, PARTIAL_COLS.length).getValues().forEach(function(r) {
      if (!r[1]) return;
      rows.push({ date: partialText(r[0]), paddock: String(r[1]), cover: Number(r[2]) || 0, group: String(r[3] || ""),
                  estimate: Number(r[4]) || 0, start: Number(r[5]) || 0, startDate: partialText(r[6]),
                  days: Number(r[7]) || 0, user: String(r[8] || ""), savedAt: partialText(r[9]) });
    });
  }
  return jsonResponse({ status: "success", entries: rows });
}

function savePartialWalk(payload) {
  var list = payload && payload.entries;
  if (!Array.isArray(list) || list.length === 0) return errorResponse("No entries");
  var sheet = partialWalkSheet();
  var lastRow = sheet.getLastRow();
  var keys = {};
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 2).getValues().forEach(function(r, i) {
      keys[partialText(r[0]) + "|" + String(r[1]).trim().toLowerCase()] = i + 2;
    });
  }
  var added = 0, replaced = 0;
  list.forEach(function(e) {
    var cover = Number(e.cover);
    if (!e || !e.paddock || !e.date || !(cover > 0)) return;     // a cover of 0 is never saved
    var row = [String(e.date), String(e.paddock), Math.round(cover), String(e.group || ""),
               Math.round(Number(e.estimate) || 0), Math.round(Number(e.start) || 0), String(e.startDate || ""),
               Number(e.days) || 0, String(payload.user || e.user || ""), new Date().toISOString()];
    var key = String(e.date) + "|" + String(e.paddock).trim().toLowerCase();
    if (keys[key]) { sheet.getRange(keys[key], 1, 1, PARTIAL_COLS.length).setValues([row]); replaced++; }
    else { sheet.appendRow(row); keys[key] = sheet.getLastRow(); added++; }
  });
  return jsonResponse({ status: "success", added: added, replaced: replaced });
}

/* ================== FERT ==================
 * Sheet "fert": one row per paddock per grazing that had fert ordered (the
 * app's Fert screen, Juani 15 Oct 2026).
 *   paddock | grazed | round | user | saved at | ordered | spread
 * (ordered and spread added 15 Oct 2026, yyyy-mm-dd) ordered = the day the
 * paddock was ticked, i.e. the day the fert was ordered; kept once set.
 * spread = the day it was spread: round 1 from HawkEye's spread records,
 * later rounds typed in the app; empty until known.
 * grazed is the date of the grazing's first break (yyyy-mm-dd): it names the
 * grazing, so the row stays right when the app's "since" date changes. round
 * is only for reading the sheet. Unticking deletes the row.
 */
var FERT_COLS = ["paddock", "grazed", "round", "user", "saved at", "ordered", "spread"];

function fertSheet() {
  var sheet = getOrCreateSheet("fert");
  if (sheet.getLastRow() === 0) sheet.appendRow(FERT_COLS);
  // Sheets made before "ordered" and "spread" were added get the new header.
  else if (String(sheet.getRange(1, FERT_COLS.length).getValue()) !== FERT_COLS[FERT_COLS.length - 1])
    sheet.getRange(1, 1, 1, FERT_COLS.length).setValues([FERT_COLS]);
  return sheet;
}

function getFert() {
  var sheet = fertSheet();
  var lastRow = sheet.getLastRow();
  var rows = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, FERT_COLS.length).getValues().forEach(function(r) {
      if (!r[0] || !r[1]) return;
      rows.push({ paddock: String(r[0]), grazed: partialText(r[1]), round: Number(r[2]) || 0,
                  user: String(r[3] || ""), savedAt: partialText(r[4]), ordered: partialText(r[5]), spread: partialText(r[6]) });
    });
  }
  return jsonResponse({ status: "success", entries: rows });
}

function saveFert(payload) {
  // One tick ({paddock, grazed, round, ordered}) or several (entries: [...]).
  // The sheet is read once and written once, so a TICK ALL of 100 paddocks
  // takes a few seconds and does not hold the lock for a minute (15 Oct 2026:
  // unticks sent during a slow TICK ALL timed out and were lost).
  var list = (payload && Array.isArray(payload.entries)) ? payload.entries : [payload];
  list = list.filter(function(e) { return e && e.paddock && e.grazed; });
  if (!list.length) return errorResponse("Paddock and grazing date needed");
  var sheet = fertSheet();
  var lastRow = sheet.getLastRow();
  var rows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, FERT_COLS.length).getValues() : [];
  var keyOf = function(p, g) { return String(p).trim().toLowerCase() + "|" + String(g); };
  var byKey = {};
  rows.forEach(function(r) {
    if (!r[0] || !r[1]) return;
    var g = partialText(r[1]);
    byKey[keyOf(r[0], g)] = [String(r[0]), g, r[2], r[3], partialText(r[4]), partialText(r[5]), partialText(r[6])];
  });
  var saved = 0, removed = 0, now = new Date().toISOString();
  list.forEach(function(e) {
    var k = keyOf(e.paddock, e.grazed);
    if (e.ordered) {
      // ordered: the one sent, else the one already there, else today (NZ).
      // spread: the one sent ("" clears it), else the one already there.
      var old = byKey[k];
      var ordered = e.ordered_on ? String(e.ordered_on) : (old && old[5]) ? old[5] : Utilities.formatDate(new Date(), "Pacific/Auckland", "yyyy-MM-dd");
      var spread = (e.spread !== undefined && e.spread !== null) ? String(e.spread) : (old && old[6]) ? old[6] : "";
      byKey[k] = [String(e.paddock), String(e.grazed), Number(e.round) || 0, String(payload.user || e.user || ""), now, ordered, spread];
      saved++;
    } else if (byKey[k]) { delete byKey[k]; removed++; }
  });
  var out = Object.keys(byKey).map(function(k) { return byKey[k]; });
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, FERT_COLS.length).clearContent();
  if (out.length) {
    var range = sheet.getRange(2, 1, out.length, FERT_COLS.length);
    // Plain text, so the date stays yyyy-mm-dd and a paddock called 7 stays "7".
    sheet.getRange(2, 1, out.length, 2).setNumberFormat("@");
    sheet.getRange(2, 6, out.length, 2).setNumberFormat("@");
    range.setValues(out);
  }
  return jsonResponse({ status: "success", saved: saved, removed: removed, rows: out.length });
}

/* ================== OUT PARTS ==================
 * Sheet "out parts": a part of a paddock out of rotation, drawn on the map
 * (Juani, 23 Oct 2026). Whole paddocks out stay in the sheet "out".
 *   id | paddock | status | area ha | vertices | user | saved at
 * vertices is JSON [{lat,lng},...]. One row per part; saving the same id
 * replaces its row; deleting removes it (the part is back in rotation).
 */
var OUT_PART_COLS = ["id", "paddock", "status", "area ha", "vertices", "user", "saved at"];

function outPartsSheet() {
  var sheet = getOrCreateSheet("out parts");
  if (sheet.getLastRow() === 0) sheet.appendRow(OUT_PART_COLS);
  return sheet;
}

function getOutParts() {
  var sheet = outPartsSheet();
  var lastRow = sheet.getLastRow();
  var parts = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, OUT_PART_COLS.length).getValues().forEach(function(r) {
      if (!String(r[0] || "").trim()) return;
      var v = [];
      try { v = JSON.parse(r[4] || "[]"); } catch (e) { v = []; }
      parts.push({ id: String(r[0]), paddock: String(r[1] || ""), status: String(r[2] || "OUT").trim().toUpperCase(),
                   areaHa: Number(r[3]) || 0, vertices: v, user: String(r[5] || ""), savedAt: partialText(r[6]) });
    });
  }
  return jsonResponse({ status: "success", parts: parts });
}

function saveOutPart(part) {
  if (!part || !part.id || !Array.isArray(part.vertices) || part.vertices.length < 3) return errorResponse("A part needs an id and 3 or more points");
  var sheet = outPartsSheet();
  var row = [String(part.id), String(part.paddock || ""), String(part.status || "OUT").trim().toUpperCase(),
             Math.round((Number(part.areaHa) || 0) * 1000) / 1000, JSON.stringify(part.vertices), String(part.user || ""), new Date().toISOString()];
  var lastRow = sheet.getLastRow(), at = 0;
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(r, i) { if (String(r[0]) === String(part.id)) at = i + 2; });
  }
  if (at) sheet.getRange(at, 1, 1, OUT_PART_COLS.length).setValues([row]);
  else {
    sheet.appendRow(row);
    sheet.getRange(sheet.getLastRow(), 1, 1, 2).setNumberFormat("@").setValues([[row[0], row[1]]]);
  }
  return jsonResponse({ status: "success", saved: 1 });
}

function deleteOutPart(id) {
  if (!id) return errorResponse("No id");
  var sheet = outPartsSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = ids.length - 1; i >= 0; i--) {
      if (String(ids[i][0]) === String(id)) { sheet.deleteRow(i + 2); return jsonResponse({ status: "success", removed: 1 }); }
    }
  }
  return jsonResponse({ status: "success", removed: 0 });
}

/* ================== FARMWALK ROUTE ================== */
// Sheet "walk order": paddock   (one per row, in the order they are walked)
// Set in Farm Configuration. A new farmwalk lists the paddocks in this order.

function getWalkOrder() {
  var sheet = getOrCreateSheet("walk order");
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return jsonResponse({ status: "success", order: [] });
  var order = [];
  sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(row) {
    var name = String(row[0] == null ? "" : row[0]).trim();
    if (name) order.push(name);
  });
  return jsonResponse({ status: "success", order: order });
}

function saveWalkOrder(orderList) {
  if (!Array.isArray(orderList)) return errorResponse("Payload order must be array");
  var rows = [];
  var seen = {};
  orderList.forEach(function(n) {
    var name = String(n == null ? "" : n).trim();
    var k = normalisePaddockKey(name);
    if (!name || seen[k]) return;
    seen[k] = true;
    rows.push([name]);
  });
  // An empty list would wipe the route. Nothing in the app sends one.
  if (rows.length === 0) return errorResponse("Empty walk order - nothing saved");

  var sheet = getOrCreateSheet("walk order");
  sheet.clearContents();
  sheet.getRange(1, 1).setValue("paddock");
  // Plain text, so a paddock called 7 stays "7" and not a number.
  sheet.getRange(2, 1, rows.length, 1).setNumberFormat("@").setValues(rows);
  return jsonResponse({ status: "success", count: rows.length });
}

/* ================== HERD NUMBERS LOG ================== */
// Sheet "HerdLog": id | timestamp | herd id | herd | from | to | change | user
//
// Append only. Nothing in here rewrites or clears an existing row, which is why
// it cannot live in Settings - saveFeedSettings clears that sheet on every save.
// Rows are keyed by id so a client re-sending an entry can never duplicate it.

var HERD_LOG_HEADERS = ["id", "timestamp", "herd id", "herd", "from", "to", "change", "user"];

function getHerdLogSheet() {
  var sheet = getOrCreateSheet("HerdLog");
  if (sheet.getLastRow() === 0) sheet.appendRow(HERD_LOG_HEADERS);
  return sheet;
}

function getHerdLog() {
  var sheet = getHerdLogSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return jsonResponse({ status: "success", entries: [] });

  var data = sheet.getRange(2, 1, lastRow - 1, HERD_LOG_HEADERS.length).getValues();
  var entries = [];
  data.forEach(function(row) {
    if (!row[0]) return;
    // A timestamp cell comes back as a Date when the sheet has formatted it and
    // as a plain string when it has not, so duck-type rather than instanceof.
    var ts = row[1];
    var isDate = ts && typeof ts.getTime === 'function' && !isNaN(ts.getTime());
    entries.push({
      id: String(row[0]),
      ts: isDate ? ts.toISOString() : String(ts || ""),
      herd: String(row[2] || ""),
      herdName: String(row[3] || ""),
      from: Number(row[4]) || 0,
      to: Number(row[5]) || 0,
      delta: Number(row[6]) || 0,
      user: String(row[7] || "")
    });
  });
  return jsonResponse({ status: "success", entries: entries });
}

function findHerdLogEntry(id) {
  var sheet = getHerdLogSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  var data = sheet.getRange(2, 1, lastRow - 1, HERD_LOG_HEADERS.length).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      var ts = data[i][1];
      var isDate = ts && typeof ts.getTime === 'function' && !isNaN(ts.getTime());
      return {
        id: String(data[i][0]),
        ts: isDate ? ts.toISOString() : String(ts || ""),
        herd: String(data[i][2] || ""), herdName: String(data[i][3] || ""),
        from: Number(data[i][4]) || 0, to: Number(data[i][5]) || 0,
        delta: Number(data[i][6]) || 0, user: String(data[i][7] || "")
      };
    }
  }
  return null;
}

function appendHerdLogRows(entries) {
  var sheet = getHerdLogSheet();
  var lastRow = sheet.getLastRow();

  var seen = {};
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(r) {
      if (r[0]) seen[String(r[0])] = true;
    });
  }

  var rows = [];
  entries.forEach(function(e) {
    if (!e || !e.id || seen[String(e.id)]) return;
    seen[String(e.id)] = true;
    var from = Number(e.from) || 0;
    var to   = Number(e.to) || 0;
    rows.push([
      String(e.id),
      e.ts || new Date().toISOString(),
      String(e.herd || ""),
      String(e.herdName || ""),
      from,
      to,
      (e.delta === undefined || e.delta === null) ? (to - from) : Number(e.delta),
      String(e.user || "Unknown User")
    ]);
  });

  if (rows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HERD_LOG_HEADERS.length).setValues(rows);
  }
  return rows.length;
}

function appendHerdLog(entries) {
  if (!Array.isArray(entries)) return errorResponse("Payload entries must be array");
  if (entries.length === 0) return jsonResponse({ status: "success", added: 0 });
  return jsonResponse({ status: "success", added: appendHerdLogRows(entries) });
}

/* ================== DIAGNOSTICS ================== */
// Read only. Says which tabs this script can actually see, so nobody has to
// guess where the data lives again.
function listTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = [];
  ss.getSheets().forEach(function(sh) {
    var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
    var header = [];
    if (lastRow > 0 && lastCol > 0) header = sh.getRange(1, 1, 1, Math.min(lastCol, 12)).getValues()[0];
    out.push({ name: sh.getName(), gid: sh.getSheetId(), rows: lastRow, cols: lastCol, header: header });
  });
  return jsonResponse({ status: "success", spreadsheet: ss.getName(), tabs: out });
}

/* ================== FARMWALK LOADING ================== */
/**
 * Put one whole farmwalk into the Farmwalks tab.
 *
 * Rows for that same date are cleared first, so running it twice cannot
 * double up. Every other date is left exactly as it is - the older walks are
 * what the growth figures are worked out from.
 *
 * The tab is written in whatever shape it already has: three columns here
 * (Date, paddock, cover), not the four the batch saver uses.
 */
function loadFarmwalk(payload) {
  var name = payload.sheetName || "Farmwalks";
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) return errorResponse("No '" + name + "' tab in this spreadsheet");
  if (!Array.isArray(payload.entries)) return errorResponse("Payload entries must be array");

  var date = String(payload.date || "").trim();
  if (!date) return errorResponse("Missing date");

  var lastCol = Math.max(3, sheet.getLastColumn());
  // A reason (e.g. "mown" for a silage cut, which Fert counts as a round)
  // needs a 4th column. The Farmwalks tab had only Date | paddock | cover, so
  // every reason was dropped (1 Nov 2026): add the header when it is missing.
  if (lastCol < 4 && payload.entries.some(function(e) { return e && e.reason; })) {
    sheet.getRange(1, 4).setValue("reason");
    lastCol = 4;
  }

  /* mode 'merge' touches only the paddocks named in this message.
   *
   * Two people can walk the same day at once. Replacing the whole date would
   * mean whoever saved last wiped the other's paddocks, so a walk saved from
   * a phone only ever rewrites the paddocks that phone walked.
   *
   * The default, full replace, is what the history screen needs: clearing a
   * box there must actually remove that paddock from the walk, and deleting a
   * walk sends no paddocks at all.
   *
   * An entry with remove:true (merge only) takes that paddock's row for the
   * date out and adds nothing: the farm app sends it when a cover it already
   * sent is cleared, or moves to another date (8 Dec 2026).
   */
  var merge = (payload.mode === 'merge');
  var mine = {};
  if (merge) {
    payload.entries.forEach(function(e) {
      if (e && e.paddock) mine[normalisePaddockKey(e.paddock)] = true;
    });
  }

  // Only the rows for this date are touched. An earlier version read the whole
  // tab, cleared it and wrote it back, which lost a row when the row count it
  // read was one behind the sheet. Deleting and appending never rewrites a row
  // that belongs to another walk, so that cannot happen again.
  var removed = 0;
  var updated = 0;
  var lastRow = sheet.getLastRow();

  /* merge changes a paddock that is already in this walk in its own row.
   * Deleting it and adding it at the bottom moved it to the end of the walk,
   * and the next walk follows this order. */
  var inPlace = {};
  if (merge && lastRow > 1) {
    var byKey = {};
    payload.entries.forEach(function(e) {
      if (e && e.paddock) byKey[normalisePaddockKey(e.paddock)] = e;
    });
    var cur = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var r = 0; r < cur.length; r++) {
      if (!sameFarmwalkDate(cur[r][0], date)) continue;
      var k = normalisePaddockKey(cur[r][1]);
      if (!byKey[k] || inPlace[k] || byKey[k].remove) continue;
      var e0 = byKey[k];
      var cells = [Number(e0.cover) || 0];
      if (lastCol > 3) cells.push(e0.reason ? String(e0.reason) : "");
      sheet.getRange(r + 2, 3, 1, cells.length).setValues([cells]);
      inPlace[k] = r + 2;
      updated++;
    }
  }

  if (lastRow > 1) {
    var existing = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var i = existing.length - 1; i >= 0; i--) {       // bottom up, so row numbers hold
      if (!sameFarmwalkDate(existing[i][0], date)) continue;
      var key = normalisePaddockKey(existing[i][1]);
      if (merge && !mine[key]) continue;                   // someone else's paddock
      if (inPlace[key] === i + 2) continue;                // changed where it is
      sheet.deleteRow(i + 2);
      removed++;
    }
  }

  var rows = [];
  payload.entries.forEach(function(e) {
    if (!e || !e.paddock) return;
    if (e.remove) return;                                  // merge + remove: the row only goes
    if (inPlace[normalisePaddockKey(e.paddock)]) return;   // already written in its row
    var row = [];
    for (var c = 0; c < lastCol; c++) row.push("");
    row[0] = date;
    row[1] = String(e.paddock);
    row[2] = Number(e.cover) || 0;
    if (lastCol > 3 && e.reason) row[3] = String(e.reason);
    rows.push(row);
  });

  // appendRow, not a range write at getLastRow()+1. That was how the row was
  // lost: the sheet reported one row fewer than it held, so the write landed
  // on top of the last real row. appendRow always goes after existing content.
  rows.forEach(function(row) { sheet.appendRow(row); });

  return jsonResponse({
    status: "success", date: date,
    added: rows.length, replaced: removed, updated: updated, totalRows: sheet.getLastRow() - 1
  });
}

// Paddock names are matched loosely: "W4 " and "w4" are the same paddock, and
// a name like 21 arrives as a number.
function normalisePaddockKey(v) {
  return String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, ' ');
}

// Cells come back as a Date or as text depending on how the column is
// formatted, so compare on day/month/year rather than on the raw value.
function sameFarmwalkDate(cell, wanted) {
  var a = farmwalkDateParts(cell), b = farmwalkDateParts(wanted);
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function farmwalkDateParts(v) {
  if (v && typeof v.getDate === 'function' && !isNaN(v.getTime())) {
    return [v.getDate(), v.getMonth() + 1, v.getFullYear()];
  }
  var s = String(v || "").trim();
  var m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return [Number(m[3]), Number(m[2]), Number(m[1])];
  return null;
}

/* ================== RENAMING A PADDOCK ==================
 * A paddock's name is the key in every tab except the boundaries, where the
 * paddockId is. Renaming only the boundary would leave the cover history, the
 * breaks and the units pointing at a name nothing uses any more, and the
 * paddock would start again from nothing.
 *
 * So a rename changes the name everywhere it appears, in one go.
 */

// Tab names are inconsistent - "breaks" is lower case while the rest are not -
// so find them without caring about case.
function findSheetByName(name) {
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  var want = normalisePaddockKey(name);
  for (var i = 0; i < sheets.length; i++) {
    if (normalisePaddockKey(sheets[i].getName()) === want) return sheets[i];
  }
  return null;
}

function renameInColumn(sheet, col, from, to) {
  if (!sheet) return 0;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  var range = sheet.getRange(2, col, lastRow - 1, 1);
  var vals = range.getValues();
  var key = normalisePaddockKey(from), n = 0;
  for (var i = 0; i < vals.length; i++) {
    if (normalisePaddockKey(vals[i][0]) === key) { vals[i][0] = to; n++; }
  }
  if (n > 0) range.setValues(vals);
  return n;
}

function renamePaddockEverywhere(payload) {
  var from = String(payload.from || '').trim();
  var to = String(payload.to || '').trim();
  if (!from || !to) return errorResponse("Missing from or to");
  if (normalisePaddockKey(from) === normalisePaddockKey(to) && from === to) {
    return errorResponse("The new name is the same as the old one");
  }

  var changed = {};

  // 1. The boundary itself. Matched on paddockId when given, because that is
  //    the one thing about a paddock that never changes.
  var pad = findSheetByName(PADDOCK_SHEET);
  if (pad) {
    var lastRow = pad.getLastRow();
    if (lastRow > 1) {
      var rows = pad.getRange(2, 1, lastRow - 1, 2).getValues();
      var wantId = payload.paddockId ? String(payload.paddockId).trim() : null;
      var key = normalisePaddockKey(from), hits = 0;
      for (var i = 0; i < rows.length; i++) {
        var isMatch = wantId ? String(rows[i][0]).trim() === wantId
                             : normalisePaddockKey(rows[i][1]) === key;
        if (isMatch) { pad.getRange(i + 2, 2).setValue(to); hits++; }
      }
      changed.boundaries = hits;
    }
  }

  // 2. The cover history, the breaks and the out list, all keyed by name.
  changed.farmwalks = renameInColumn(findSheetByName("Farmwalks"), 2, from, to);
  changed.breaks    = renameInColumn(findSheetByName("breaks"), 3, from, to);
  changed.out       = renameInColumn(findSheetByName("out"), 1, from, to);
  changed.walkOrder = renameInColumn(findSheetByName("walk order"), 1, from, to);

  // 3. Units keep their paddocks as a JSON list in one cell.
  var units = findSheetByName("Units");
  if (units) {
    var uLast = units.getLastRow();
    if (uLast > 1) {
      var uRange = units.getRange(2, 4, uLast - 1, 1);
      var uVals = uRange.getValues(), uHits = 0;
      for (var u = 0; u < uVals.length; u++) {
        var list = [];
        try { list = JSON.parse(uVals[u][0] || "[]"); } catch (e) { list = []; }
        if (!Array.isArray(list)) continue;
        var touched = false;
        for (var k = 0; k < list.length; k++) {
          if (normalisePaddockKey(list[k]) === normalisePaddockKey(from)) { list[k] = to; touched = true; uHits++; }
        }
        if (touched) uVals[u][0] = JSON.stringify(list);
      }
      if (uHits > 0) uRange.setValues(uVals);
      changed.units = uHits;
    }
  }

  // 4. Settings: crop yields are keyed by name, and a herd can be pointed at a
  //    crop paddock by name.
  var settings = getOrCreateSheet("Settings");
  var yields = readSettingValue(settings, 'cropYields');
  if (yields) {
    try {
      var y = JSON.parse(yields) || {};
      var moved = 0;
      Object.keys(y).forEach(function(k) {
        if (normalisePaddockKey(k) === normalisePaddockKey(from)) {
          y[to] = y[k];
          if (k !== to) delete y[k];
          moved++;
        }
      });
      if (moved > 0) writeSettingValue(settings, 'cropYields', JSON.stringify(y));
      changed.cropYields = moved;
    } catch (e) {}
  }

  var herdsRaw = readSettingValue(settings, 'customHerds');
  if (herdsRaw) {
    try {
      var herds = JSON.parse(herdsRaw) || [];
      var hHits = 0;
      if (Array.isArray(herds)) {
        herds.forEach(function(h) {
          if (h && h.custom_crop_paddock &&
              normalisePaddockKey(h.custom_crop_paddock) === normalisePaddockKey(from)) {
            h.custom_crop_paddock = to; hHits++;
          }
        });
        if (hHits > 0) writeSettingValue(settings, 'customHerds', JSON.stringify(herds));
      }
      changed.herds = hHits;
    } catch (e) {}
  }

  return jsonResponse({ status: "success", from: from, to: to, changed: changed });
}

/* ================== PADDOCK BOUNDARIES ================== */
// Sheet "Paddock Boundaries":
//   paddockId | name | farmId | calcArea | geometryType | geometryJson
//
// paddockId is the real key and never changes. name is only a label, so a
// paddock can be renamed without touching anything that points at it.
// geometryJson holds MultiPolygon coordinates: [[[[lng,lat], ...]]]
//
// Same rules as the herds, for the same reasons: a row is only removed when
// the app names its id, and a paddock the sender has never heard of is left
// exactly as it is.

var PADDOCK_SHEET = "Paddock Boundaries";
var PADDOCK_HEADERS = ["paddockId", "name", "farmId", "calcArea", "geometryType", "geometryJson"];

function getPaddockSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(PADDOCK_SHEET);   // never created blind - it holds the farm
}

function getPaddocks() {
  var sheet = getPaddockSheet();
  if (!sheet) return errorResponse("No '" + PADDOCK_SHEET + "' tab in this spreadsheet");

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return jsonResponse({ status: "success", paddocks: [] });

  var data = sheet.getRange(2, 1, lastRow - 1, PADDOCK_HEADERS.length).getValues();
  var paddocks = [];
  data.forEach(function(row) {
    var id = String(row[0] || "").trim();
    if (!id) return;
    var geom = null;
    try { geom = JSON.parse(row[5] || "null"); } catch (e) { geom = null; }
    paddocks.push({
      paddockId: id,
      name: String(row[1] || "").trim(),
      farmId: String(row[2] || ""),
      calcArea: Number(row[3]) || 0,
      geometryType: String(row[4] || "MultiPolygon"),
      geometry: geom
    });
  });
  return jsonResponse({ status: "success", paddocks: paddocks });
}

/**
 * Upsert by paddockId.
 *
 * Anything not mentioned is left alone, so a device with an old list cannot
 * wipe the farm. Rows go only when their id is in deletePaddocks.
 */
function savePaddocks(payload) {
  var sheet = getPaddockSheet();
  if (!sheet) return errorResponse("No '" + PADDOCK_SHEET + "' tab in this spreadsheet");
  if (!Array.isArray(payload.paddocks)) return errorResponse("Payload paddocks must be array");

  var lastRow = sheet.getLastRow();
  var existing = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, PADDOCK_HEADERS.length).getValues()
    : [];

  var doomed = {};
  if (Array.isArray(payload.deletePaddocks)) {
    payload.deletePaddocks.forEach(function(id) { if (id) doomed[String(id).trim()] = true; });
  }

  var incoming = {};
  payload.paddocks.forEach(function(p) {
    if (p && p.paddockId) incoming[String(p.paddockId).trim()] = p;
  });

  var rows = [];
  var kept = {};
  existing.forEach(function(row) {
    var id = String(row[0] || "").trim();
    if (!id) return;
    if (doomed[id]) return;                       // named for deletion
    kept[id] = true;
    var p = incoming[id];
    if (!p) { rows.push(row); return; }           // sender did not mention it
    rows.push(paddockRow(p, row));
  });

  // paddocks the sheet has never seen (a split makes these)
  payload.paddocks.forEach(function(p) {
    var id = p && p.paddockId ? String(p.paddockId).trim() : "";
    if (!id || kept[id] || doomed[id]) return;
    kept[id] = true;
    rows.push(paddockRow(p, null));
  });

  sheet.clearContents();
  sheet.appendRow(PADDOCK_HEADERS);
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, PADDOCK_HEADERS.length).setValues(rows);
  }

  return jsonResponse({ status: "success", count: rows.length });
}

// Build a row, keeping whatever the caller did not send.
function paddockRow(p, old) {
  var geom = p.geometry;
  var geomText;
  if (geom === undefined || geom === null) {
    geomText = old ? old[5] : "";
  } else {
    geomText = (typeof geom === 'string') ? geom : JSON.stringify(geom);
  }
  return [
    String(p.paddockId).trim(),
    p.name !== undefined && p.name !== null ? String(p.name) : (old ? old[1] : ""),
    p.farmId !== undefined && p.farmId !== null ? String(p.farmId) : (old ? old[2] : ""),
    p.calcArea !== undefined && p.calcArea !== null ? Number(p.calcArea) : (old ? old[3] : 0),
    p.geometryType || (old ? old[4] : "MultiPolygon"),
    geomText
  ];
}

function saveUnits(unitsList) {
  if (!Array.isArray(unitsList)) return errorResponse("Payload units must be array");

  var sheet = getOrCreateSheet("Units");
  sheet.clearContents();

  var headers = ["id", "name", "color", "paddocks"];
  sheet.appendRow(headers);

  var rows = [];
  unitsList.forEach(function(u) {
    if (!u) return;
    rows.push([
      u.id || "",
      u.name || "",
      u.color || "",
      JSON.stringify(u.paddocks || [])
    ]);
  });

  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }

  return jsonResponse({ status: "success", count: rows.length });
}
