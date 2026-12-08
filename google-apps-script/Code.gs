/**
 * 摸彩線上中獎查詢（Google Apps Script）
 * 設定步驟請見 README.md「線上中獎查詢」。
 * 請把下面的密碼改成只有工作人員知道的文字，並在摸彩系統的「上傳密碼」填入相同內容。
 */
const TOKEN = "請改成自己的上傳密碼";

const SHEET_NAME = "中獎查詢";
const CACHE_PARTS = 10;

function doGet() {
  const page = HtmlService.createTemplateFromFile("Lookup");
  page.title = PropertiesService.getScriptProperties().getProperty("TITLE") || "摸彩中獎查詢";
  return page.evaluate()
    .setTitle("中獎查詢")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

// 會議編號＝英文字母開頭（可省略）＋數字。TW27 與 TW00027 視為同一張券。
function parseCode(text) {
  const m = /^([A-Z]*)(\d{1,9})$/.exec(String(text || "").normalize("NFKC").trim().toUpperCase());
  return m ? { prefix: m[1], value: Number(m[2]) } : null;
}

// 主控電腦每次開獎後上傳完整中獎名單（只有會議編號與獎品）。
function doPost(e) {
  let data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return reply({ ok: false, error: "資料格式錯誤" }); }
  if (TOKEN === "請改成自己的上傳密碼") return reply({ ok: false, error: "請先在 Apps Script 修改上傳密碼" });
  if (data.token !== TOKEN) return reply({ ok: false, error: "上傳密碼不正確" });
  const winners = (data.winners || []).filter(w => parseCode(w[0])).map(w => [String(w[0]).toUpperCase(), String(w[1] || "")]);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME)
      || SpreadsheetApp.getActiveSpreadsheet().insertSheet(SHEET_NAME);
    sheet.clearContents();
    sheet.getRange(1, 1, 1, 2).setValues([["會議編號", "獎品"]]);
    if (winners.length) {
      sheet.getRange(2, 1, winners.length, 1).setNumberFormat("@");
      sheet.getRange(2, 1, winners.length, 2).setValues(winners);
    }
    const props = PropertiesService.getScriptProperties();
    props.setProperty("TITLE", String(data.title || "").slice(0, 120));
    props.setProperty("UPDATED", String(Date.now()));
    fillCache(winners);
  } finally {
    lock.releaseLock();
  }
  return reply({ ok: true, count: winners.length });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 快取分成多份，讓很多人同時查詢時不必每次讀試算表。
function fillCache(winners) {
  const parts = Array.from({ length: CACHE_PARTS }, () => ({}));
  winners.forEach(([code, prize]) => { const c = parseCode(code); if (c) parts[c.value % CACHE_PARTS][code] = prize; });
  const values = { ready: "1" };
  parts.forEach((p, i) => { values["part" + i] = JSON.stringify(p); });
  CacheService.getScriptCache().putAll(values, 21600);
}

function loadPart(number) {
  const cache = CacheService.getScriptCache();
  const key = "part" + (number % CACHE_PARTS);
  let part = cache.get("ready") && cache.get(key);
  if (!part) {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    const rows = sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues() : [];
    fillCache(rows);
    part = cache.get(key) || "{}";
  }
  return JSON.parse(part);
}

// 查詢頁呼叫：只回傳會議編號與獎品。可只輸入數字；有多種開頭符合時請對方輸入完整編號。
function lookup(input) {
  const text = String(input || "").normalize("NFKC").trim().toUpperCase();
  const c = parseCode(text);
  if (!c || c.value < 1) return { error: "請輸入會議編號，例如 TW00027" };
  const part = loadPart(c.value);
  const hits = Object.keys(part).filter(code => {
    const d = parseCode(code);
    return d && d.value === c.value && (!c.prefix || d.prefix === c.prefix);
  });
  if (hits.length > 1) return { error: "有多個編號符合，請輸入完整會議編號，例如 " + hits[0] };
  if (hits.length === 1) return { number: hits[0], prize: part[hits[0]] };
  return { number: text, prize: "" };
}
