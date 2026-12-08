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
const VERSION = 2;

function doGet() {
  const props = PropertiesService.getScriptProperties();
  const page = HtmlService.createTemplateFromFile("Lookup");
  page.title = props.getProperty("TITLE") || "摸彩中獎查詢";
  page.sample = props.getProperty("SAMPLE") || "TW00001";
  return page.evaluate()
    .setTitle("中獎查詢")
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
  if (TOKEN === "請改成自己的上傳密碼") return reply({ ok: false, error: "請先在 Apps Script 修改上傳密碼" });
  if (data.token !== TOKEN) return reply({ ok: false, error: "上傳密碼不正確" });
  if (data.action === "load") return reply(loadState());
  const winners = (data.winners || []).map(w => [normalize(w[0]), String(w[1] || "")]).filter(w => w[0]);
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
    writeSheet(SHEET_NAME, [["會議編號", "獎品"]].concat(winners));
    writeSheet(CODES_SHEET, [["會議編號"]].concat(codes.map(c => [c])));
    props.setProperty("TITLE", String(data.title || "").slice(0, 120));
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

function loadState() {
  const savedAt = Number(PropertiesService.getScriptProperties().getProperty("STATE_SAVED_AT") || 0);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(STATE_SHEET);
  if (!savedAt || !sheet || !sheet.getLastRow()) return { ok: true, savedAt: 0, version: VERSION };
  const text = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(r => String(r[0]).slice(1)).join("");
  return { ok: true, savedAt, state: text, version: VERSION };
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
  winners.forEach(([code, prize]) => { parts[bucket(code)][code] = prize; });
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
    fillCache(rowsOf(CODES_SHEET, 1).map(r => normalize(r[0])), rowsOf(SHEET_NAME, 2).map(r => [normalize(r[0]), r[1]]));
    part = cache.get(key) || "{}";
  }
  return JSON.parse(part);
}

// 查詢頁呼叫：必須輸入完整會議編號，只回傳會議編號與獎品。
function lookup(input) {
  const code = normalize(input);
  const sample = PropertiesService.getScriptProperties().getProperty("SAMPLE") || "TW00001";
  if (!code) return { error: "請輸入摸彩券上完整的會議編號，例如 " + sample };
  const part = loadPart(code);
  if (!Object.prototype.hasOwnProperty.call(part, code)) {
    return { error: "查無此會議編號「" + code + "」。請輸入摸彩券上完整的會議編號，例如 " + sample };
  }
  return { number: code, prize: part[code] };
}
