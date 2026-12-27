/**
 * Pollen Panic leaderboard - Google Apps Script.
 *
 * Paste this whole file into the Apps Script editor of a Google Sheet
 * (Extensions > Apps Script), then Deploy > New deployment > Web app,
 * "Execute as: Me", "Who has access: Anyone". See README.md.
 *
 * The sheet gets two tabs, made automatically:
 *   Scores - one row per posted score. Mode says the board, e.g. "Panic L3".
 *            Delete a row to remove a score.
 *   Teams  - team names looked up from team numbers. You can type or fix
 *            names here yourself (for example FLL teams, which have no
 *            free lookup service).
 *
 * No passwords or keys belong in this file. The signing secret is made
 * automatically and kept in Project Settings > Script properties.
 * Team names are read from FIRST's public team pages
 * (frc-events / ftc-events.firstinspires.org/team/NUMBER).
 */

// ---- Rules you can change ----
var ROUND_SECONDS = 60;            // must match ROUND_SECONDS in game.js
var LEVEL_COUNT = 5;
// Highest believable score for each level (index 1-5). Worked out from the
// game's spawn rates with perfect play, plus a margin; Storm never above 600.
var SCORE_CAP = {
  panic: [0, 240, 350, 240, 310, 380],
  storm: [0, 580, 600, 600, 600, 600],
};
var TOP_COUNT = 25;                // rows shown on each leaderboard
var QUALIFY_COUNT = 30;            // a score must reach the top 30 to be accepted
var START_COOLDOWN_SEC = 5;        // per phone: one round start per 5 s
var SUBMIT_COOLDOWN_SEC = 25;      // per phone: one posted score per 25 s
var GLOBAL_SUBMITS_PER_MIN = 60;   // everyone together
var TOKEN_MAX_AGE_MIN = 15;        // a round's score must be posted within 15 min
var BLOCKED_INITIALS = [];         // e.g. ['XX']; letters/numbers only

var MODES = ['panic', 'storm'];
var PROGRAMS = { FLL: 999999, FTC: 99999, FRC: 99999 }; // highest team number allowed

// How a board is written in the sheet's Mode column, e.g. "Panic L3".
function label_(mode, level) { return (mode === 'storm' ? 'Storm' : 'Panic') + ' L' + level; }
function level_(v) { var n = Number(v); return n >= 1 && n <= LEVEL_COUNT && Math.floor(n) === n ? n : 0; }

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'top') return json_(top_(p.mode, p.level, p.me));
    return json_({ ok: true, name: 'Pollen Panic leaderboard' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Server error.' });
  }
}

function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  try {
    if (body.action === 'start') return json_(start_(body));
    if (body.action === 'submit') return json_(submit_(body));
    return json_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Server error, try again.' });
  }
}

// ---- Round start: hand out a signed ticket that says when and what the round was ----
function start_(b) {
  var mode = MODES.indexOf(b.mode) >= 0 ? b.mode : null;
  var level = level_(b.level);
  var dev = deviceHash_(b.device);
  if (!mode || !level || !dev) return { ok: false, error: 'Bad request.' };
  var cache = CacheService.getScriptCache();
  if (cache.get('st-' + dev)) return { ok: false, error: 'Slow down a little.' };
  cache.put('st-' + dev, '1', START_COOLDOWN_SEC);
  var payload = [mode, level, dev, Date.now(), Utilities.getUuid()].join('|');
  return { ok: true, token: b64_(payload) + '.' + sign_(payload) };
}

// ---- Score submission ----
function submit_(b) {
  var parts = String(b.token || '').split('.');
  if (parts.length !== 2) return { ok: false, error: 'This round has no valid ticket.' };
  var payload;
  try { payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); } catch (err) { return { ok: false, error: 'This round has no valid ticket.' }; }
  if (sign_(payload) !== parts[1]) return { ok: false, error: 'This round has no valid ticket.' };
  var f = payload.split('|'), mode = f[0], level = level_(f[1]), dev = f[2], issued = Number(f[3]), nonce = f[4];
  if (!level || deviceHash_(b.device) !== dev) return { ok: false, error: 'This round has no valid ticket.' };
  var age = (Date.now() - issued) / 1000;
  // 10 s of slack: a phone that restarts quickly may get its ticket a few seconds into the round.
  if (age < ROUND_SECONDS - 10) return { ok: false, error: 'That was quicker than a whole round.' };
  if (age > TOKEN_MAX_AGE_MIN * 60) return { ok: false, error: 'This round is too old to post now.' };

  var score = Number(b.score);
  if (!(score >= 1 && score <= SCORE_CAP[mode][level] && Math.floor(score) === score)) return { ok: false, error: "That score doesn't look right." };

  var initials = String(b.initials || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{2}$/.test(initials)) return { ok: false, error: 'Initials must be 2 letters or numbers.' };
  if (BLOCKED_INITIALS.indexOf(initials) >= 0) return { ok: false, error: 'Please pick different initials.' };

  var program = '', team = '';
  if (b.team !== undefined && b.team !== null && String(b.team).trim() !== '') {
    program = String(b.program || '').toUpperCase();
    team = String(b.team).trim();
    if (!PROGRAMS[program] || !/^[1-9][0-9]{0,5}$/.test(team) || Number(team) > PROGRAMS[program]) {
      return { ok: false, error: "That team number doesn't look right." };
    }
  }

  var cache = CacheService.getScriptCache();
  if (cache.get('used-' + nonce)) return { ok: false, error: 'This round was already posted.' };
  if (cache.get('sub-' + dev)) return { ok: false, error: 'Slow down a little.' };
  var minuteKey = 'subs-' + Math.floor(Date.now() / 60000);
  var count = Number(cache.get(minuteKey) || 0);
  if (count >= GLOBAL_SUBMITS_PER_MIN) return { ok: false, error: 'The leaderboard is busy, try again in a minute.' };

  // Only scores that would make the top 30, and beat this phone's own best, are kept.
  var label = label_(mode, level);
  var board = boards_()[label] || [];
  var check = standing_(board, dev);
  if (check.myBest >= score) return { ok: false, error: 'You already have a better score on this board.' };
  if (board.length >= QUALIFY_COUNT && score <= check.cutoff) return { ok: false, error: "Not quite enough for the board this time." };

  if (team) ensureTeamName_(program, team); // look up the name before taking the lock

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (cache.get('used-' + nonce)) return { ok: false, error: 'This round was already posted.' };
    cache.put('used-' + nonce, '1', 21600);
    cache.put('sub-' + dev, '1', SUBMIT_COOLDOWN_SEC);
    cache.put(minuteKey, String(count + 1), 120);
    sheet_('Scores').appendRow([new Date(), label, initials, program, team ? Number(team) : '', score, dev]);
    SpreadsheetApp.flush();
    cache.remove('boards');
  } finally {
    lock.releaseLock();
  }
  var rows = boards_()[label] || [];
  var rank = 0;
  for (var i = 0; i < rows.length; i++) { if (rows[i].me === dev) { rank = i + 1; break; } }
  return { ok: true, rank: rank };
}

// ---- Leaderboards ----
// level 1-5 shows that level; level "all" adds up each phone's best on every level of the mode.
function top_(mode, level, me) {
  if (MODES.indexOf(mode) < 0) return { ok: false, error: 'Bad mode.' };
  var all = boards_();
  var list;
  if (level === 'all') {
    list = overall_(all, mode);
  } else {
    var lv = level_(level);
    if (!lv) return { ok: false, error: 'Bad level.' };
    list = all[label_(mode, lv)] || [];
  }
  var s = standing_(list, String(me || ''));
  return { ok: true, mode: mode, level: level, rows: list.slice(0, TOP_COUNT), count: list.length,
    cutoff: s.cutoff, myBest: s.myBest, top: TOP_COUNT, qualify: QUALIFY_COUNT };
}

// cutoff: the score in place 30 (0 when the board isn't full). myBest: this phone's score on the board.
function standing_(list, me) {
  var myBest = 0;
  for (var i = 0; i < list.length; i++) { if (me && list[i].me === me) { myBest = list[i].score; break; } }
  return { cutoff: list.length >= QUALIFY_COUNT ? list[QUALIFY_COUNT - 1].score : 0, myBest: myBest };
}

function overall_(all, mode) {
  var sum = {};
  for (var lv = 1; lv <= LEVEL_COUNT; lv++) {
    (all[label_(mode, lv)] || []).forEach(function (r) {
      var s = sum[r.me];
      if (!s) s = sum[r.me] = { initials: r.initials, program: r.program, team: r.team, teamName: r.teamName, score: 0, me: r.me, levels: 0, when: 0 };
      s.score += r.score; s.levels += 1;
      if (r.when > s.when) { s.when = r.when; s.initials = r.initials; s.program = r.program; s.team = r.team; s.teamName = r.teamName; }
    });
  }
  var list = Object.keys(sum).map(function (k) { return sum[k]; });
  list.sort(function (a, b) { return b.score - a.score || b.levels - a.levels; });
  return list;
}

// Every board, best score per phone, highest first (earlier wins a tie). Kept for 30 seconds.
function boards_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('boards');
  if (hit) return JSON.parse(hit);
  var values = sheet_('Scores').getDataRange().getValues();
  var names = teamNames_();
  var best = {};
  for (var i = 1; i < values.length; i++) {
    var r = values[i], label = String(r[1]);
    var score = Number(r[5]), dev = String(r[6]), when = new Date(r[0]).getTime() || 0;
    if (!best[label]) best[label] = {};
    var cur = best[label][dev];
    if (!cur || score > cur.score) {
      var program = String(r[3] || ''), team = r[4] ? String(r[4]) : '';
      best[label][dev] = {
        initials: String(r[2]), program: program, team: team,
        teamName: team ? (names[program + '-' + team] || '') : '',
        score: score, me: dev, when: when,
      };
    }
  }
  var out = {};
  Object.keys(best).forEach(function (label) {
    var list = Object.keys(best[label]).map(function (k) { return best[label][k]; });
    list.sort(function (a, b) { return b.score - a.score || a.when - b.when; });
    out[label] = list;
  });
  var text = JSON.stringify(out);
  if (text.length < 90000) cache.put('boards', text, 30);
  return out;
}

// ---- Team names ----
function teamNames_() {
  var values = sheet_('Teams').getDataRange().getValues();
  var out = {};
  for (var i = 1; i < values.length; i++) if (values[i][1]) out[String(values[i][0])] = String(values[i][1]);
  return out;
}

function ensureTeamName_(program, team) {
  var key = program + '-' + team;
  var sh = sheet_('Teams');
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === key) {
      var checked = new Date(values[i][2]).getTime() || 0;
      if (values[i][1] || Date.now() - checked < 86400000) return; // have it, or tried in the last day
      var name = lookupTeam_(program, team);
      sh.getRange(i + 1, 2, 1, 2).setValues([[name, new Date()]]);
      return;
    }
  }
  sh.appendRow([key, lookupTeam_(program, team), new Date()]);
}

function lookupTeam_(program, team) {
  try {
    // FIRST's own public team pages show "Team 10180 - BrainSTEM" as the heading.
    if (program === 'FTC' || program === 'FRC') {
      var site = program === 'FTC' ? 'https://ftc-events.firstinspires.org/team/' : 'https://frc-events.firstinspires.org/team/';
      var r = UrlFetchApp.fetch(site + team, { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) {
        var m = r.getContentText().match(/<h1[^>]*>\s*Team\s+\d+\s*-\s*([^<]+?)\s*<\/h1>/i);
        if (m) return clean_(decode_(m[1]));
      }
    }
    if (program === 'FTC') { // backup source for FTC
      var f = UrlFetchApp.fetch('https://api.ftcscout.org/rest/v1/teams/' + team, { muteHttpExceptions: true });
      if (f.getResponseCode() === 200) return clean_(JSON.parse(f.getContentText()).name);
    }
  } catch (err) {
    console.warn('Team lookup failed for ' + program + ' ' + team + ': ' + err);
  }
  return ''; // FLL has no public team page: type names into the Teams tab yourself
}

// Turn HTML codes like &#39; and &amp; back into normal characters.
function decode_(s) {
  return String(s).replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function clean_(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40); }

// ---- Helpers ----
// The spreadsheet this script writes to. Normally the script is opened from the
// sheet (Extensions > Apps Script) and finds it by itself. If not, add a Script
// property named SHEET_ID holding the long ID from the sheet's web address.
function spreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('No sheet found: open the script from the sheet, or set the SHEET_ID script property.');
  return SpreadsheetApp.openById(id);
}

function sheet_(name) {
  var ss = spreadsheet_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(name === 'Scores'
      ? ['Time', 'Mode', 'Initials', 'Program', 'Team', 'Score', 'Phone ID (scrambled)']
      : ['Program-Team', 'Team name', 'Last looked up']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function secret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SECRET', s); }
  return s;
}

function sign_(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret_()));
}

function b64_(s) { return Utilities.base64EncodeWebSafe(s); }

// The phone's random id is scrambled before it is stored or shown.
function deviceHash_(device) {
  var d = String(device || '');
  if (d.length < 8 || d.length > 64) return '';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d, Utilities.Charset.UTF_8);
  return bytes.map(function (x) { return ((x + 256) % 256).toString(16); })
    .map(function (h) { return h.length < 2 ? '0' + h : h; }).join('').slice(0, 12);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run this once from the editor (select "setup" and press Run) to create the tabs and allow access. */
function setup() {
  sheet_('Scores');
  sheet_('Teams');
  secret_();
  UrlFetchApp.fetch('https://ftc-events.firstinspires.org/team/10180', { muteHttpExceptions: true });
}
