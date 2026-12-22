/**
 * 摸彩線上中獎查詢（Google Apps Script）
 * 設定步驟請見 README.md「線上中獎查詢」。
 * 請把下面的密碼改成只有工作人員知道的文字，並在摸彩系統的「上傳密碼」填入相同內容。
 */
const TOKEN = "請改成自己的上傳密碼";

const SHEET_NAME = "中獎查詢";
const CODES_SHEET = "有效編號";
const CACHE_PARTS = 50;
const STATE_SHEET = "系統資料";   // 完整活動資料（換設備時自動載入），請勿修改
const STATE_CHUNK = 40000;       // 每格最多 5 萬字，分段存放
const CLAIM_SHEET = "領獎紀錄";   // 多台兌獎電腦共用，每次領取或取消新增一列
const LOG_SHEET = "開獎紀錄";     // 每輪開獎結果，方便直接查看
const VIEW_SHEETS = ["獎項設定", "參加名單"];   // 摸彩系統的設定，方便在試算表直接查看（修改請在摸彩系統）
const VERSION = 10;

// 查詢頁。網址加上 ?staff=1 為兌獎人員版：輸入上傳密碼後可直接登記領取（不能取消）。
function doGet(e) {
  const props = PropertiesService.getScriptProperties();
  const page = HtmlService.createTemplateFromFile("Lookup");
  page.staff = e && e.parameter && e.parameter.staff ? "1" : "";
  // 瀏覽器分頁名稱：會員查詢頁與工作人員兌獎頁分開顯示，方便兌獎人員分辨
  const tabTitle = page.staff ? "工作人員兌獎查詢" : "中獎查詢";
  page.title = props.getProperty("TITLE") || "摸彩中獎查詢";
  page.sample = props.getProperty("SAMPLE") || "TW00001";
  // 後台「開放設定」關閉時，查詢頁只顯示暫停訊息（後台與抽獎舞台照常運作）
  page.closed = props.getProperty(page.staff ? "STAFF_OFF" : "LOOKUP_OFF") === "1" ? "1" : "";
  return page.evaluate()
    .setTitle(tabTitle)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

// 會議編號一律以大寫、半形比對，查詢頁必須輸入完整編號。
function normalize(text) {
  return String(text || "").normalize("NFKC").replace(/\s+/g, "").toUpperCase();
}
function bucket(code) {
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 1000003;
  return h % CACHE_PARTS;
}

// 主控電腦每次變更後上傳：
// 1. 查詢頁用的號碼池編號與中獎名單（只有會議編號與獎品，沒有個資）。
// 2. 完整活動資料，存在隱藏的「系統資料」工作表，只有知道上傳密碼的設備能讀取，換設備時自動載入。
function doPost(e) {
  let data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return reply({ ok: false, error: "資料格式錯誤" }); }
  // 抽獎舞台專用網址（觀看模式）不需密碼，只回傳舞台需要的資料
  if (data.action === "stage") return reply(stageReply(data));
  if (TOKEN === "請改成自己的上傳密碼") return reply({ ok: false, error: "請先在 Apps Script 修改上傳密碼" });
  if (data.action === "stageAdmin") return reply(data.token === TOKEN ? stageAdmin(String(data.op || ""), data.device) : { ok: false, error: "上傳密碼不正確" });
  if (data.token !== TOKEN && !stageKeyValid(data.token)) return reply({ ok: false, error: "上傳密碼不正確" });
  if (data.action === "load") return reply(loadState(Number(data.since || 0), data.token !== TOKEN));
  if (data.action === "claims") return reply({ ok: true, claims: claimMapCached(), version: VERSION });
  if (data.action === "claim") return reply(recordClaim(data));
  // [會議編號, 獎品, 姓名, 分會]：查詢頁中獎時顯示姓名與分會
  const winners = (data.winners || []).map(w => [normalize(w[0]), String(w[1] || ""), String(w[2] || "").slice(0, 40), String(w[3] || "").slice(0, 40)]).filter(w => w[0]);
  const codes = [...new Set((data.codes || []).map(normalize).filter(Boolean).concat(winners.map(w => w[0])))];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let savedAt = 0;
  try {
    const props = PropertiesService.getScriptProperties();
    if (typeof data.state === "string") {
      // 這台設備不是根據雲端最新版本修改的（另一台設備較晚儲存），不覆蓋。
      const current = Number(props.getProperty("STATE_SAVED_AT") || 0);
      if (current > Number(data.base || 0)) return reply({ ok: false, conflict: true, savedAt: current, version: VERSION });
      savedAt = Math.max(Date.now(), current + 1);
      saveState(data.state, savedAt);
    }
    writeSheet(SHEET_NAME, [["會議編號", "獎品", "姓名", "分會"]].concat(winners));
    writeSheet(CODES_SHEET, [["會議編號"]].concat(codes.map(c => [c])));
    // 獎項設定、參加名單：內容有變動時，摸彩系統才會送來
    if (data.tables) VIEW_SHEETS.forEach(name => {
      const rows = data.tables[name];
      if (Array.isArray(rows) && rows.length) writeSheet(name, tableRows(rows));
    });
    if (Array.isArray(data.log)) writeSheet(LOG_SHEET, [["輪次", "時間", "獎項", "贊助者", "會議編號", "狀態"]].concat(data.log.map(row => [0, 1, 2, 3, 4, 5].map(i => String(row[i] == null ? "" : row[i])))));
    props.setProperty("TITLE", String(data.title || "").slice(0, 120));
    props.setProperty("INFO", String(data.info || "").slice(0, 600));
    props.setProperty("NAME_FULL", data.fullName ? "1" : "");
    props.setProperty("SAMPLE", codes[0] || "TW00001");
    props.setProperty("UPDATED", String(Date.now()));
    fillCache(codes, winners);
  } finally {
    lock.releaseLock();
  }
  return reply({ ok: true, count: winners.length, savedAt, version: VERSION });
}

function saveState(text, savedAt) {
  const rows = [];
  for (let i = 0; i < text.length; i += STATE_CHUNK) rows.push(["~" + text.slice(i, i + STATE_CHUNK)]); // 開頭加 ~，避免被當成公式
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName(STATE_SHEET) || book.insertSheet(STATE_SHEET);
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 1).setNumberFormat("@").setValues(rows);
  if (!sheet.isSheetHidden()) sheet.hideSheet();
  PropertiesService.getScriptProperties().setProperty("STATE_SAVED_AT", String(savedAt));
}

// since：設備上已有的版本；雲端沒有更新時不回傳整份資料，節省流量。
// hideToken：舞台開獎電腦（臨時開獎碼）讀取時，不回傳上傳密碼
function loadState(since, hideToken) {
  const savedAt = Number(PropertiesService.getScriptProperties().getProperty("STATE_SAVED_AT") || 0);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(STATE_SHEET);
  const claims = claimMap();
  if (!savedAt || !sheet || !sheet.getLastRow()) return { ok: true, savedAt: 0, claims, version: VERSION };
  if (since && since >= savedAt) return { ok: true, savedAt, claims, version: VERSION };
  let text = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(r => String(r[0]).slice(1)).join("");
  if (hideToken) {
    try { const s = JSON.parse(text); if (s.online) s.online.token = ""; text = JSON.stringify(s); }
    catch (err) { return { ok: false, error: "雲端資料無法讀取" }; }
  }
  return { ok: true, savedAt, state: text, claims, version: VERSION };
}

// ---- 舞台開獎權：後台按「開放舞台開獎」後，第一台開啟抽獎舞台網址的設備自動取得開獎權（免密碼） ----
// 取得的是一組臨時開獎碼（不是上傳密碼）；後台「更換開獎電腦」或「關閉舞台開獎」後立即失效。
function stageKeyValid(key) {
  if (!key || String(key).indexOf("STAGE-") !== 0) return false;
  const props = PropertiesService.getScriptProperties();
  return props.getProperty("STAGE_OPEN") === "1" && props.getProperty("STAGE_KEY") === String(key);
}
function stageStatus() {
  const props = PropertiesService.getScriptProperties();
  return { ok: true, open: props.getProperty("STAGE_OPEN") === "1", taken: !!props.getProperty("STAGE_KEY"),
    lookupOpen: props.getProperty("LOOKUP_OFF") !== "1", staffOpen: props.getProperty("STAFF_OFF") !== "1",
    device: props.getProperty("STAGE_DEVICE") || "", at: Number(props.getProperty("STAGE_AT") || 0), version: VERSION };
}
// take：舞台授權連結或舞台頁的「工作人員登入」，直接把開獎權交給這台（取代目前的開獎電腦）
function stageAdmin(op, device) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let key = "";
  try {
    const props = PropertiesService.getScriptProperties();
    if (op === "open" || op === "reset" || op === "close" || op === "take") ["STAGE_KEY", "STAGE_DEVICE", "STAGE_AT"].forEach(k => props.deleteProperty(k));
    if (op === "open" || op === "take") props.setProperty("STAGE_OPEN", "1");
    if (op === "close") props.deleteProperty("STAGE_OPEN");
    // 開放設定：會員中獎查詢、工作人員兌獎
    if (op === "lookupOff") props.setProperty("LOOKUP_OFF", "1");
    if (op === "lookupOn") props.deleteProperty("LOOKUP_OFF");
    if (op === "staffOff") props.setProperty("STAFF_OFF", "1");
    if (op === "staffOn") props.deleteProperty("STAFF_OFF");
    if (op === "take") {
      key = "STAGE-" + Utilities.getUuid();
      props.setProperty("STAGE_KEY", key);
      props.setProperty("STAGE_DEVICE", String(device || "未知設備").slice(0, 60));
      props.setProperty("STAGE_AT", String(Date.now()));
    }
  } finally {
    lock.releaseLock();
  }
  const res = stageStatus();
  if (key) res.key = key;
  return res;
}
function stageReply(data) {
  const res = stageState(Number(data.since || 0));
  if (data.key) res.keyValid = stageKeyValid(data.key);
  // 剛開啟舞台網址的設備：開放中且還沒有開獎電腦時，取得開獎權
  if (data.claim && res.ok) {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const props = PropertiesService.getScriptProperties();
      if (props.getProperty("STAGE_OPEN") === "1" && !props.getProperty("STAGE_KEY")) {
        const key = "STAGE-" + Utilities.getUuid();
        props.setProperty("STAGE_KEY", key);
        props.setProperty("STAGE_DEVICE", String(data.device || "未知設備").slice(0, 60));
        props.setProperty("STAGE_AT", String(Date.now()));
        res.claimKey = key;
      }
    } finally {
      lock.releaseLock();
    }
  }
  return res;
}

// 抽獎舞台觀看模式：去掉參加名單、上傳密碼、後台預設號碼、領獎紀錄等不公開的資料
function stageState(since) {
  const savedAt = Number(PropertiesService.getScriptProperties().getProperty("STATE_SAVED_AT") || 0);
  if (!savedAt) return { ok: true, savedAt: 0, version: VERSION };
  if (since && since >= savedAt) return { ok: true, savedAt, version: VERSION };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(STATE_SHEET);
  if (!sheet || !sheet.getLastRow()) return { ok: true, savedAt: 0, version: VERSION };
  let s;
  try { s = JSON.parse(sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(r => String(r[0]).slice(1)).join("")); }
  catch (err) { return { ok: false, error: "雲端資料無法讀取" }; }
  s.roster = [];
  s.online = { url: "", token: "", info: "" };
  s.claims = {};
  s.claimFrom = {};
  (s.prizes || []).forEach(p => { p.queue = []; });
  return { ok: true, savedAt, state: JSON.stringify(s), version: VERSION };
}

// ---- 多台兌獎電腦：領獎紀錄 ----
// 回傳每個號碼最後一筆紀錄：已領 [時間, 櫃台]；已取消 null。
function claimMap() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CLAIM_SHEET);
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues().forEach(([time, code, action, station]) => {
    code = normalize(code);
    if (code) map[code] = action === "取消" ? null : [Number(new Date(time)), String(station || "")];
  });
  return map;
}
// 查詢頁用的領獎紀錄：放在快取，不必每次查詢都讀整張「領獎紀錄」工作表（人多時比較快）。
// 每次登記或取消都會更新快取；快取放不下（約 3000 筆以上）時改讀工作表。
const CLAIM_CACHE = "claims";
function claimMapCached() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CLAIM_CACHE);
  if (hit) { try { return JSON.parse(hit); } catch (err) {} }
  const map = claimMap();
  saveClaimCache(map);
  return map;
}
function saveClaimCache(map) {
  const cache = CacheService.getScriptCache();
  try { cache.put(CLAIM_CACHE, JSON.stringify(map), 600); }
  catch (err) { try { cache.remove(CLAIM_CACHE); } catch (e) {} }
}
function recordClaim(data) {
  const code = normalize(data.code), station = String(data.station || "").slice(0, 30), undo = !!data.undo;
  if (!code) return { ok: false, error: "缺少會議編號" };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const map = claimMap();
    // 另一個櫃台已經登記領取：不重複登記，回傳原本的時間與櫃台
    if (!undo && map[code]) return { ok: false, already: map[code], claims: map, version: VERSION };
    if (undo && !map[code]) return { ok: true, claims: map, version: VERSION };
    const book = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = book.getSheetByName(CLAIM_SHEET);
    if (!sheet) { sheet = book.insertSheet(CLAIM_SHEET); sheet.appendRow(["時間", "會議編號", "動作", "櫃台"]); }
    const now = new Date();
    sheet.appendRow([now, code, undo ? "取消" : "領取", station]);
    map[code] = undo ? null : [now.getTime(), station];
    saveClaimCache(map);
    return { ok: true, claims: map, version: VERSION };
  } finally {
    lock.releaseLock();
  }
}

// 轉成文字，並補齊每列的欄數；開頭是 = + - @ 的內容前面加 '，避免被當成公式
function tableRows(rows) {
  const width = Math.max(...rows.map(r => Array.isArray(r) ? r.length : 0), 1);
  return rows.map(r => Array.from({ length: width }, (_, i) => {
    const v = Array.isArray(r) && r[i] != null ? String(r[i]) : "";
    return /^[=+\-@]/.test(v) ? "'" + v : v;
  }));
}

function writeSheet(name, rows) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, rows[0].length).setNumberFormat("@").setValues(rows);
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 快取分成多份，讓很多人同時查詢時不必每次讀試算表。值為獎品名稱，空字串表示尚未中獎。
function fillCache(codes, winners) {
  const parts = Array.from({ length: CACHE_PARTS }, () => ({}));
  codes.forEach(code => { parts[bucket(code)][code] = ""; });
  winners.forEach(([code, prize, name, branch]) => { parts[bucket(code)][code] = name || branch ? [prize, name || "", branch || ""] : prize; });
  const values = { ready: "1" };
  parts.forEach((p, i) => { values["part" + i] = JSON.stringify(p); });
  CacheService.getScriptCache().putAll(values, 21600);
}

function rowsOf(name, width) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  return sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getDisplayValues() : [];
}

function loadPart(code) {
  const cache = CacheService.getScriptCache();
  const key = "part" + bucket(code);
  let part = cache.get("ready") && cache.get(key);
  if (!part) {
    fillCache(rowsOf(CODES_SHEET, 1).map(r => normalize(r[0])), rowsOf(SHEET_NAME, 4).map(r => [normalize(r[0]), r[1], r[2], r[3]]));
    part = cache.get(key) || "{}";
  }
  return JSON.parse(part);
}

function loadAll() {
  const cache = CacheService.getScriptCache();
  const keys = Array.from({ length: CACHE_PARTS }, (_, i) => "part" + i);
  let got = cache.get("ready") ? cache.getAll(keys) : {};
  if (Object.keys(got).length < CACHE_PARTS) {
    fillCache(rowsOf(CODES_SHEET, 1).map(r => normalize(r[0])), rowsOf(SHEET_NAME, 4).map(r => [normalize(r[0]), r[1], r[2], r[3]]));
    got = cache.getAll(keys);
  }
  return keys.reduce((all, k) => Object.assign(all, JSON.parse(got[k] || "{}")), {});
}

// 與摸彩系統相同的比對方式：號碼池可以是含英文字母的會議編號，也可以只用後幾碼；
// 參與者可輸入完整會議編號或後幾碼，只輸入部分號碼時必須只對得上一個號碼。
function parseCode(text) {
  const m = /^([A-Z]*)(\d{1,9})$/.exec(normalize(text));
  return m ? { prefix: m[1], digits: m[2], value: Number(m[2]) } : null;
}
function matchCode(codes, text) {
  const c = parseCode(text);
  if (!c) return { error: "format" };
  const list = codes.map(code => [code, parseCode(code)]).filter(x => x[1]);
  const tailOf = ([, d]) => !d.prefix && c.digits.length > d.digits.length && c.digits.endsWith(d.digits);
  const shortOf = ([, d]) => c.digits.length < d.digits.length && d.digits.endsWith(c.digits);
  let hits, partial = false;
  if (c.prefix) {
    hits = list.filter(([, d]) => d.prefix === c.prefix && d.value === c.value);
    if (!hits.length) hits = list.filter(tailOf);
  } else {
    hits = list.filter(x => x[1].digits.length <= c.digits.length && (x[1].prefix ? x[1].value === c.value : x[1].digits === c.digits || tailOf(x)));
    if (!hits.length) { hits = list.filter(shortOf); partial = true; }
  }
  if (hits.length > 1) return { error: partial ? "partial" : "many", count: hits.length, digits: c.digits };
  return { code: hits.length ? hits[0][0] : null };
}

// 查詢頁呼叫：可輸入完整會議編號或後幾碼，只回傳會議編號與獎品（中獎時附上兌獎資訊）。
function lookup(input, key) {
  const code = normalize(input);
  const props = PropertiesService.getScriptProperties();
  const sample = props.getProperty("SAMPLE") || "TW00001";
  if (!key && props.getProperty("LOOKUP_OFF") === "1") return { error: "中獎查詢尚未開放，請留意現場公告。", closed: true };
  if (key && props.getProperty("STAFF_OFF") === "1") return { error: "工作人員兌獎目前暫停，請洽主控台。", closed: true };
  if (!code) return { error: "請輸入摸彩券上的會議編號，例如 " + sample };
  let part = loadPart(code), found = Object.prototype.hasOwnProperty.call(part, code) ? code : null;
  if (!found) {
    part = loadAll();
    const m = matchCode(Object.keys(part), code);
    if (m.error === "format") return { error: "請輸入摸彩券上的會議編號，例如 " + sample };
    if (m.error === "partial") return { error: "有 " + m.count + " 個號碼的末 " + m.digits.length + " 碼都是 " + m.digits + "，請輸入摸彩券上完整的號碼，例如 " + sample };
    if (m.error === "many") return { error: "有多個編號符合「" + code + "」，請輸入含英文字母的完整會議編號，例如 " + sample };
    found = m.code;
  }
  if (!found) return { error: "查無此號碼「" + code + "」。請確認摸彩券上的號碼，例如 " + sample };
  const value = part[found], prize = Array.isArray(value) ? value[0] : value;
  const result = { number: found, prize, info: prize ? props.getProperty("INFO") || "" : "" };
  // 兌獎人員版：先確認密碼
  if (key) {
    if (!staffKey(key)) return { error: "兌獎密碼不正確，請重新輸入。", badKey: true };
    result.staff = true;
  }
  // 中獎人的姓名與分會：兌獎人員版顯示完整姓名；會員查詢頁依後台設定，預設遮住中間的字（王O明）
  if (prize && Array.isArray(value)) {
    result.name = result.staff || props.getProperty("NAME_FULL") === "1" ? value[1] : maskName(value[1]);
    result.branch = value[2];
  }
  // 中獎時一併回傳是否已領取，會員查詢頁據此顯示「完成領獎」或「已領取」
  if (prize) result.claimed = claimMapCached()[found] || null;
  return result;
}

function maskName(name) {
  const c = Array.from(String(name || ""));
  if (c.length <= 1) return c.join("");
  if (c.length === 2) return c[0] + "O";
  return c[0] + "O".repeat(c.length - 2) + c[c.length - 1];
}

function staffKey(key) {
  return TOKEN !== "請改成自己的上傳密碼" && String(key || "") === TOKEN;
}

// 會員查詢頁：會員領到獎品後按「完成領獎」，登記到「領獎紀錄」。只能登記中獎號碼，不提供取消。
function memberClaim(input) {
  const found = lookup(input, "");
  if (found.error || !found.prize) return found;
  if (found.claimed) return found;
  const res = recordClaim({ code: found.number, station: "會員查詢頁" });
  if (res.already) { found.claimed = res.already; return found; }
  if (!res.ok) return { error: res.error || "登記失敗，請再試一次。" };
  found.claimed = res.claims[found.number];
  found.justClaimed = true;
  return found;
}

// 兌獎人員版查詢頁：中獎且未領取就登記領取。不提供取消，取消請在摸彩系統的「兌獎核對」操作。
function staffClaim(input, key, station) {
  if (!staffKey(key)) return { error: "兌獎密碼不正確，請重新輸入。", badKey: true };
  const found = lookup(input, key);
  if (found.error || !found.prize) return found;
  const res = recordClaim({ code: found.number, station: station || "查詢頁" });
  if (res.already) { found.claimed = res.already; return found; }
  if (!res.ok) return { error: res.error || "登記失敗，請再試一次。" };
  found.claimed = res.claims[found.number];
  found.justClaimed = true;
  return found;
}
