"use strict";
const $=id=>document.getElementById(id);
// 多單位共用同一個網站：網址加上 ?unit=單位代碼（英文小寫、數字、連字號），
// 各單位的瀏覽器資料分開存放，雲端試算表依 cloud.json 的 units 登記對應。
const UNIT_PARAM=new URLSearchParams(location.search).get("unit");
const UNIT=UNIT_PARAM===null?"":String(UNIT_PARAM).trim().toLowerCase();
const UNIT_BAD=UNIT_PARAM!==null&&!/^[a-z0-9][a-z0-9-]{0,31}$/.test(UNIT);
const UNIT_QS=UNIT&&!UNIT_BAD?"?unit="+encodeURIComponent(UNIT):"";
const BASE_KEY="blia.assembly.2026.lottery.v1"+(UNIT?".u."+(UNIT_BAD?"invalid":UNIT):"");
// 抽獎舞台專用網址（stage.html）：這台設備還沒輸入過上傳密碼時為「觀看模式」，
// 不需密碼，從雲端讀取舞台用的資料（不含參加名單與後台預設號碼），資料另存，不影響主控台。
const STAGE_PAGE=!!window.BLIA_STAGE_PAGE;
// 舞台頁能不能開獎只看「舞台開獎權」：這台持有後台發出的臨時開獎碼（STAGE-…）才可以開獎。
// 舞台頁的資料與後台分開存放，在後台輸入過密碼的設備開舞台頁仍是觀看模式。
const STAGE_STORE=BASE_KEY+".stage",CONNECT_KEY=BASE_KEY+(STAGE_PAGE?".stageConnect":".connect");
const VIEWER=STAGE_PAGE&&!(()=>{try{const d=JSON.parse(localStorage.getItem(STAGE_STORE));return d?.online?.url&&String(d.online.token||"").startsWith("STAGE-");}catch{return false;}})()
  &&!(()=>{try{return localStorage.getItem(CONNECT_KEY);}catch{return null;}})()
  &&!/[#&]cloud=/.test(location.hash)&&!new URLSearchParams(location.search).has("stage");
const KEY=VIEWER?BASE_KEY+".public":STAGE_PAGE?STAGE_STORE:BASE_KEY;
const APP_VERSION="版本 2026-12-22・摸彩號碼";
// 產生 Lottery.html 時會換成這一版的識別碼，網站版用來判斷網站上是否已有新版本
const BUILD_ID="dev";
// 單一檔案版（Lottery.html）在任何修改前先留一份原始內容，用來產生「已連結雲端」的專用檔。
const PRISTINE=[...document.scripts].some(x=>x.src)?"":"<!doctype html>\n"+document.documentElement.outerHTML;
// 其他設備免設定：專用檔內的 BLIA_CLOUD，或設定連結網址中的 #cloud=…
function presetCloud(){
  if(window.BLIA_CLOUD?.url)return window.BLIA_CLOUD;
  try{const pend=localStorage.getItem(CONNECT_KEY);if(pend&&!VIEWER){localStorage.removeItem(CONNECT_KEY);const v=JSON.parse(pend);if(v.url)return v;}}catch{}
  const m=/[#&]cloud=([^&]+)/.exec(location.hash);
  if(!m)return null;
  try{const v=JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1]).replace(/-/g,"+").replace(/_/g,"/")))));return v.url?v:null;}catch{return null;}
}
const projection=new URLSearchParams(location.search).has("stage");
// 網站版的 Lottery.html 是後台（活動設定、中獎紀錄、兌獎核對），抽獎舞台在 stage.html；
// 電腦上的單一檔案版仍包含全部分頁。
const BACKEND=!STAGE_PAGE&&!projection&&/^https?:$/.test(location.protocol);
const format=n=>String(n);
// 獎品名稱、贊助者可換行：抽獎舞台照樣換行，清單與紀錄等一行顯示的地方改成空格
const oneLine=t=>String(t??"").replace(/\s*\n\s*/g," ");
// 舞台、投影、開獎紀錄只顯示後幾碼（依「活動設定 → 號碼顯示方式」）；兌獎與匯出仍使用完整摸彩號碼。
let digitsCache={key:"",k:0};
function displayDigits(){
  if(projection)return state.shownDigits??0;
  const pool=state.pool??[],key=pool.length+"|"+(pool[0]??"")+"|"+(pool.at(-1)??"")+"|"+(state.numberDisplay??"auto");
  if(digitsCache.key!==key)digitsCache={key,k:Lottery.displayDigits(pool,state.numberDisplay??"auto")};
  return digitsCache.k;
}
const shown=code=>Lottery.showCode(code,displayDigits());
const el=(tag,cls,t)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(t!==undefined)e.textContent=t;return e;};
let state,view="stage",editId=0,editRev=0,noticeTimer,animTimer,pending=false;
let music=null,projector=null;
let logoDraft="",logoLoading=false,logoSerial=0,stageSending=false,stageTimeout;
const targetOrigin=location.protocol==="file:"?"*":location.origin;
function sendStage(){
  if(!projector||projector.closed)return;
  const p=state.prizes[state.selected],last=state.history.at(-1);
  const snapshot={rev:state.rev,brand:state.brand,selected:p?0:-1,batch:Number($("batch").value),display:state.display,pool:state.pool.length?[1]:[],
    prizes:p?[{name:p.name,sponsor:p.sponsor,image:p.image,qty:Lottery.remaining(state,state.selected)}]:[],history:[],roundCount:state.history.length,shape:state.pool[0]??"",balls:drumLabels(),shownDigits:displayDigits(),locked:VIEWER};
  if(state.display==="result" && last)snapshot.history=[{id:-1,name:last.name,sponsor:last.sponsor,image:state.prizes[last.id]?.image,round:last.round,time:last.time,numbers:last.numbers}];
  projector.postMessage({type:"blia-stage-view",snapshot},location.protocol==="file:"?"*":location.origin);
}
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
// ---- 瀏覽器儲存 ----
// 同一個網站（後台、抽獎舞台）共用約 5 MB 的儲存空間。圖片（Logo、獎品圖片）另外存一份、各頁共用，
// 活動資料裡只記「img:編號」，避免後台與舞台各存一份圖片而把空間用完。
// 觀看模式的資料隨時可從雲端重新載入，只放在這個分頁（sessionStorage），不佔共用空間。
const STORE=(()=>{try{return VIEWER?sessionStorage:localStorage;}catch{return localStorage;}})();
const IMG_PREFIX=BASE_KEY+".img.",IMG_REF="img:";
function imageKey(data){let h=5381;for(let i=0;i<data.length;i++)h=(h*33^data.charCodeAt(i))>>>0;return h.toString(36)+data.length.toString(36);}
function packState(obj){
  if(STORE!==localStorage)return JSON.stringify(obj);
  return JSON.stringify(obj,(k,v)=>{
    if(typeof v!=="string"||v.length<2000||!v.startsWith("data:image/"))return v;
    const id=imageKey(v);
    if(localStorage.getItem(IMG_PREFIX+id)!==v){localStorage.setItem(IMG_PREFIX+id,v);packState.wrote=true;}
    return IMG_REF+id;
  });
}
function unpackState(raw){
  return JSON.parse(raw,(k,v)=>typeof v==="string"&&v.startsWith(IMG_REF)&&v.length<40?localStorage.getItem(IMG_PREFIX+v.slice(IMG_REF.length))??"":v);
}
// 清掉沒有任何資料在用的圖片，以及舊版觀看模式留下的整份資料
function cleanStorage(){
  try{
    for(const k of [BASE_KEY+".public",BASE_KEY+".public.cloud",BASE_KEY+".public.draft"])localStorage.removeItem(k);
    const used=new Set();
    for(const k of [BASE_KEY,STAGE_STORE,BASE_KEY+".draft",STAGE_STORE+".draft"]){
      const raw=localStorage.getItem(k)||"";for(const m of raw.matchAll(/"img:([0-9a-z]+)"/g))used.add(m[1]);}
    for(const k of Object.keys(localStorage))if(k.startsWith(IMG_PREFIX)&&!used.has(k.slice(IMG_PREFIX.length)))localStorage.removeItem(k);
  }catch{}
}
function storageUsed(){let n=0;try{for(const k of Object.keys(localStorage))n+=k.length+(localStorage.getItem(k)||"").length;}catch{}return n;}
function read(){
  const raw=STORE.getItem(KEY);
  if(!raw)return Lottery.initial({blank:!!UNIT});   // 各單位第一次開啟時是全空白的資料
  const data=unpackState(raw);
  if(data.version!==1||!Array.isArray(data.history)||!Array.isArray(data.prizes))throw Error("活動資料無法讀取，請保留此瀏覽器資料。");
  if(UNIT&&Lottery.untouchedDefault(data)){Lottery.blankOut(data);read.blanked=true;}   // 舊版帶入的總會預設資料，換成全空白
  return withDefaults(data);
}
function withDefaults(data){
  data.brand={...Lottery.defaultBrand,...data.brand};
  data.roster??=[];data.claims??={};data.claimFrom??={};data.online={url:"",token:"",info:"",...data.online};
  return Lottery.migrate(data);
}
// 確認這個視窗能長期保存資料；無法保存時在頁面上方持續提醒。
function checkStorage(){
  if(projection)return;
  let problem="";
  try{const t=KEY+".check";localStorage.setItem(t,"1");if(localStorage.getItem(t)!=="1")throw 0;localStorage.removeItem(t);}
  catch{problem="這個視窗無法儲存資料，關閉後輸入的內容都會消失。";}
  let framed=false;try{framed=window.top!==window.self;}catch{framed=true;}
  if(!problem&&framed)problem="目前是在預覽畫面中開啟，關閉後資料可能不會保留。";
  if(problem){const w=$("storageWarn");w.textContent="⚠ "+problem+"請將 Lottery.html 下載到電腦，用 Chrome 或 Edge 的一般視窗（非無痕模式）直接開啟。";w.hidden=false;}
  try{navigator.storage?.persist?.();}catch{}
}
function note(message){const box=$("notice");box.textContent=message;box.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>box.hidden=true,5500);}
function busy(s){return s.display==="result" && Date.now()-(s.history.at(-1)?.time??0)<2300;}
// 存入瀏覽器。空間不足時，先清掉還沒按「儲存」的設定草稿再試一次，確保開獎與領獎紀錄能存進去。
// 空間不足時，先清掉用不到的圖片、舊的觀看模式資料與還沒按「儲存」的設定草稿再試一次，確保開獎與領獎紀錄能存進去。
function store(obj){
  const full=e=>e&&(e.name==="QuotaExceededError"||e.code===22||/quota/i.test(e.message));
  const put=()=>STORE.setItem(KEY,packState(obj));
  try{packState.wrote=false;put();if(packState.wrote)cleanStorage();return;}catch(e){if(!full(e))throw e;}
  try{cleanStorage();STORE.removeItem(DRAFT_KEY);STORE.removeItem(KEY+".check");put();cleanStorage();return;}
  catch(e){if(!full(e))throw e;}
  const mb=n=>(n*2/1048576).toFixed(1);
  const stage=!STAGE_PAGE&&localStorage.getItem(STAGE_STORE);
  throw Error("瀏覽器儲存空間已滿（這個網站已用約 "+mb(storageUsed())+" MB，上限約 10 MB），這次變更沒有存進來。"+
    (stage?"這台電腦也保存了抽獎舞台開獎電腦的資料（約 "+mb(stage.length)+" MB）；如果這台不是舞台電腦，可在後台按「更換開獎電腦」或「關閉舞台開獎」釋出空間。":"請到「活動設定」移除部分獎品圖片或 Logo 後再試一次。"));
}
async function change(fn,success,onError=note){
  if(pending){onError('操作進行中，請稍候。');return false;}
  pending=true;
  try{
    if(!navigator.locks)throw Error("請使用 Chrome 或 Edge，以活動網址或 localhost 開啟控制台。");
    await navigator.locks.request(KEY,()=>{
      const fresh=read();
      if(busy(fresh))throw Error("本輪正在揭曉，請稍候。");
      fn(fresh);fresh.rev++;store(fresh);state=fresh;
    });
    render();afterSave();if(success)note(typeof success==="function"?success():success);return true;
  }catch(e){onError(e.message);return false;}finally{pending=false;}
}
function show(v){
  if(projection)return;
  if(STAGE_PAGE&&v!=="stage")v="stage";
  if(BACKEND&&v==="stage")v="settings";
  view=v;for(const id of ["stage","settings","history","claim"])$(id).hidden=id!==v;
  document.querySelectorAll("[data-view]").forEach(b=>{const active=b.dataset.view===v;b.classList.toggle("active",active);b.setAttribute("aria-current",active?"page":"false");});
  if(v==="settings"){editId=state.selected;loadSettings(true);}
  if(v==="history")historyView();
  if(v==="claim"){claimView();$("claimInput").focus();pollClaims();}
}
function setLogo(node,logo) {
  if(node.dataset.src===logo)return;
  node.dataset.src=logo;
  node.classList.toggle("blia",!logo); // 未上傳 Logo 時使用佛光會會徽
  if(!logo){node.replaceChildren();return;}
  const img=el("img");img.src=logo;img.alt="";node.replaceChildren(img);
}
function renderBrand(){
  const brand=state.brand??Lottery.defaultBrand;
  document.body.dataset.palette=brand.palette;
  document.title=brand.title+"｜"+brand.event+(projection?"｜投影":STAGE_PAGE?"｜抽獎舞台":"｜摸彩");
  document.querySelectorAll("[data-brand]").forEach(node=>node.textContent=brand.title);
  document.querySelectorAll("[data-event]").forEach(node=>node.textContent=brand.event);
  document.querySelectorAll("[data-logo]").forEach(node=>setLogo(node,brand.logo));
}
// 縮小圖片以節省空間：最長邊 max 像素；有透明背景用 PNG，否則用 JPEG。
// 獎品圖片一律縮小並存成白底 JPG（舞台上的圖框本來就是白底），每張約 30～80 KB。
// 瀏覽器只給每個網站約 5 MB 的儲存空間，透明背景的 PNG 一張可能就有數百 KB，十幾張就會放不下。
const IMAGE_LIMIT=80000;
async function shrinkImage(source,max=480){
  const isFile=typeof source!=="string";
  if(isFile&&!/^image\/(png|jpeg|webp|gif)$/.test(source.type))throw Error("請選擇 PNG、JPG 或 WebP 圖檔。");
  const url=isFile?URL.createObjectURL(source):source;
  try{
    const img=new Image();img.src=url;await img.decode();
    let out="";
    for(const [size,quality] of [[max,.82],[max,.7],[Math.round(max*.8),.7],[Math.round(max*.65),.65]]){
      const scale=Math.min(1,size/Math.max(img.width,img.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
      const g=canvas.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(img,0,0,canvas.width,canvas.height);
      out=canvas.toDataURL("image/jpeg",quality);
      if(out.length<=IMAGE_LIMIT)break;
    }
    return out;
  }finally{if(isFile)URL.revokeObjectURL(url);}
}
// 舊版存下的大圖（PNG 或超過限制）在開啟時自動縮小，釋出儲存空間
async function compactImages(){
  if(projection||VIEWER)return;
  const smaller=new Map();   // 獎項以清單中的位置識別
  for(const [i,p] of state.prizes.entries()){
    if(!p.image||(p.image.length<=IMAGE_LIMIT*1.25&&!p.image.startsWith("data:image/png")))continue;
    try{const img=await shrinkImage(p.image);if(img.length<p.image.length)smaller.set(i,{from:p.image,to:img});}catch{}
  }
  if(!smaller.size)return;
  let count=0;
  const saved=await change(s=>{count=0;for(const [i,x] of smaller)if(s.prizes[i]?.image===x.from){s.prizes[i].image=x.to;count++;}},null,()=>{});
  if(saved&&count)note("已自動縮小 "+count+" 張獎品圖片，釋出瀏覽器儲存空間。");
}

let prizeImageDraft="";
function showPrizeImage(){const img=$("prizeImagePreview");img.hidden=!prizeImageDraft;if(prizeImageDraft)img.src=prizeImageDraft;else img.removeAttribute("src");$("removePrizeImage").hidden=!prizeImageDraft;}
async function choosePrizeImage(file){
  if(!file)return;
  try{prizeImageDraft=await shrinkImage(file);showPrizeImage();draftSave("prize");}
  catch(err){note("無法載入圖片："+err.message);}
  $("prizeImageFile").value="";
}
async function chooseLogo(file){
  if(!file)return;
  const serial=++logoSerial;
  logoLoading=true;
  const url=URL.createObjectURL(file);
  try{
    if(!["image/png","image/jpeg","image/webp"].includes(file.type))throw Error("請選擇 PNG、JPG 或 WebP 圖檔。");
    const img=new Image();img.src=url;await img.decode();
    const scale=Math.min(1,320/Math.max(img.width,img.height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
    if(serial===logoSerial){logoDraft=canvas.toDataURL("image/png");setLogo($("logoPreview"),logoDraft);draftSave("brand");}
  }catch(err){if(serial===logoSerial)note("無法載入 Logo。"+err.message);}
  finally{URL.revokeObjectURL(url);if(serial===logoSerial)logoLoading=false;}
}
function loadSettings(announce=false){
  const brand=state.brand??Lottery.defaultBrand;
  $("brandTitle").value=brand.title;$("brandEvent").value=brand.event;$("palette").value=brand.palette;
  logoSerial++;logoLoading=false;logoDraft=brand.logo;$("logoFile").value="";setLogo($("logoPreview"),logoDraft);
  editRev=state.rev;$("pool").value=state.poolText;
  $("onlineUrl").value=state.online.url;$("onlineToken").value=state.online.token;$("onlineInfo").value=state.online.info??"";$("onlineFullName").checked=!!state.online.fullName;rosterInfo();
  $("poolCount").textContent="已儲存 "+state.pool.length.toLocaleString()+" 個有效號碼";
  $("numberDisplay").value=state.numberDisplay??"auto";displayPreview();
  const ids=Lottery.activeIds(state);
  const options=ids.map((id,i)=>{const p=state.prizes[id];const o=el("option","",String(i+1).padStart(2,"0")+"　"+oneLine(p.sponsor)+"｜"+oneLine(p.name));o.value=id;return o;});
  const add=el("option","","＋ 新獎項");add.value=-1;
  $("pick").replaceChildren(...options,add);
  if(!ids.includes(editId))editId=-1;
  $("pick").value=editId;loadPrize();
  const restored=["brand","pool","online"].map(draftApply).some(Boolean);
  if(announce&&(restored||$("prizeForm").dataset.unsaved!==undefined))note("已還原上次尚未儲存的內容（標示「尚未儲存」），請確認後按「儲存」。");
}
function loadPrize(){
  const adding=editId===-1;
  const p=state.prizes[editId]??{name:"",sponsor:"",qty:1,queue:[],mode:"live",note:""};
  $("deletePrize").disabled=adding;
  $("savePrize").textContent=adding?"儲存新獎項":"儲存獎項設定";
  $("prizeName").value=p.name;$("sponsor").value=p.sponsor;$("quantity").value=p.qty;
  $("queue").value=p.queue.map(format).join(", ");$("generateCount").value=1;
  prizeImageDraft=p.image??"";showPrizeImage();
  const oldTens=p.mode==="ending" && p.digitPlace==="tens";
  $("endingDigits").value=oldTens?"":endingText(p);
  const selected=p.mode==="ending"?(oldTens?"lastTwo":(p.digitPlace??"ones")):p.mode;
  for(const option of modeOptions)$(option+"Mode").checked=option===selected;
  showModeFields();
  $("note").textContent=[p.note,p.qty?"已配置 "+p.qty+" 個名額":"名額待確認",oldTens?"請重新指定末兩碼並儲存。":""].filter(Boolean).join(" ｜ ");
  draftApply("prize");
}
// 號碼顯示方式的預覽（依輸入框中的號碼池即時計算）
function displayPreview(){
  let pool=state.pool;try{const t=$("pool").value.trim();if(t)pool=Lottery.parseNumbers(t);}catch{}
  const mode=$("numberDisplay").value,k=Lottery.displayDigits(pool,mode),sample=pool[Math.min(pool.length-1,Math.floor(pool.length*.6))];
  $("displayNote").textContent=!pool.length?"":mode!=="auto"&&mode!=="full"&&!k?"只顯示後 "+mode+" 碼時有號碼會重複，儲存時將無法通過，請選更多位數。":
    k?"舞台與開獎紀錄顯示後 "+k+" 碼，例如 "+sample+" 顯示為「"+Lottery.showCode(sample,k)+"」":"顯示完整摸彩號碼，例如 "+sample;
}
function revision(s){if(s.rev!==editRev)throw Error("另一個操作已更新活動，請重新開啟活動設定後再儲存。");}
// 活動設定的草稿：輸入中、尚未按「儲存」的內容也會即時保存在這台電腦，重新開啟頁面後自動還原。
const DRAFT_KEY=KEY+".draft",DRAFT_FORMS={brand:"brandForm",pool:"poolForm",online:"onlineForm",prize:"prizeForm"};
let draftApplying=false;
function draftRead(){try{return JSON.parse(localStorage.getItem(DRAFT_KEY))||{};}catch{return {};}}
function draftWrite(d){try{Object.keys(d).length?localStorage.setItem(DRAFT_KEY,JSON.stringify(d)):localStorage.removeItem(DRAFT_KEY);}catch{}}
function draftFields(form){return [...$(DRAFT_FORMS[form]).querySelectorAll("input[id],textarea[id],select[id]")].filter(n=>n.type!=="file"&&n.id!=="pick"&&n.id!=="generateCount");}
function draftCapture(form){const v={};for(const n of draftFields(form))v[n.id]=n.type==="radio"||n.type==="checkbox"?n.checked:n.value;if(form==="brand")v.logo=logoDraft;if(form==="prize")v.image=prizeImageDraft;return v;}
function draftSlot(form){return form==="prize"?"prize:"+editId:form;}
function draftMark(form,on){const f=$(DRAFT_FORMS[form]);if(on)f.dataset.unsaved="";else delete f.dataset.unsaved;}
function draftSave(form){
  if(draftApplying||projection)return;
  const d=draftRead(),slot=draftSlot(form),now=draftCapture(form);
  if(JSON.stringify(now)===JSON.stringify(draftBase[slot]))delete d[slot];else d[slot]=now;
  draftWrite(d);draftMark(form,slot in d);
}
function draftClear(slot){const d=draftRead();delete d[slot];draftWrite(d);}
function draftClearPrizes(){const d=draftRead();for(const k of Object.keys(d))if(k.startsWith("prize:"))delete d[k];draftWrite(d);}
const draftBase={};
// 載入已儲存的值後呼叫：記下基準值，若有草稿就填回表單。回傳是否有還原。
function draftApply(form){
  const slot=draftSlot(form);draftBase[slot]=draftCapture(form);
  const d=draftRead(),v=d[slot];
  if(!v||JSON.stringify(v)===JSON.stringify(draftBase[slot])){if(v){delete d[slot];draftWrite(d);}draftMark(form,false);return false;}
  draftApplying=true;
  for(const n of draftFields(form))if(n.id in v){if(n.type==="radio"||n.type==="checkbox")n.checked=v[n.id];else n.value=v[n.id];}
  if(form==="brand"&&"logo" in v){logoDraft=v.logo;setLogo($("logoPreview"),logoDraft);}
  if(form==="prize"){if("image" in v)prizeImageDraft=v.image;showPrizeImage();showModeFields();}
  draftApplying=false;draftMark(form,true);return true;
}
function draftPending(){return Object.keys(draftRead()).length>0;}
// 舞台上的獎項：名稱放大、金色漸層，有圖片時顯示在左側
function prizeLine(name,sponsor,image){
  const box=$("onPrize"),key=name+"|"+sponsor+"|"+(image?image.length+image.slice(-24):"");
  if(box.dataset.key===key)return;
  box.dataset.key=key;
  // 左邊：本輪獎項（圖片＋名稱）；右邊：贊助者。寬螢幕投影時分放舞台左右兩側，其他畫面排在抽獎箱上方。
  const main=el("div","prize-main");
  if(image){const img=el("img","prize-photo");img.src=image;img.alt="";main.append(img);}
  main.append(el("small","side-label","本輪獎項"),el("div","prize-name",name));
  const kids=[main];
  if(sponsor){const sp=el("div","prize-sponsor");sp.append(el("small","side-label","感謝贊助"),el("span","sponsor-name",sponsor),el("span","sponsor-word"," 贊助"));kids.push(sp);}
  box.replaceChildren(...kids);box.classList.toggle("has-photo",!!image);
  fitSide();if(image)kids[0].querySelector("img").onload=fitSide;
}
function list(){
  const area=$("prizes");
  const ids=Lottery.activeIds(state);
  $("total").textContent=ids.length+" 項";
  area.replaceChildren(...ids.map((i,ordinal)=>{
    const p=state.prizes[i];
    const b=el("button","item"+(i===state.selected?" current":""));b.type="button";b.setAttribute("aria-pressed",String(i===state.selected));
    b.append(el("span","index",String(ordinal+1).padStart(2,"0")));
    if(p.image){const img=el("img","thumb");img.src=p.image;img.alt="";b.classList.add("with-thumb");b.append(img);}
    const t=el("span");t.append(el("strong","",oneLine(p.name)),el("small","",oneLine(p.sponsor)+" 贊助　·　"+(p.qty?"剩 "+Lottery.remaining(state,i)+" / "+p.qty:"名額待確認")));b.append(t);
    b.onclick=()=>change(s=>{s.selected=i;s.batch=1;s.display="ready";});return b;
  }));
}
function fitNumbers(){
  const grid=$("numbers");
  if(!grid.classList.contains("number-grid"))return;
  const w=grid.clientWidth,h=grid.clientHeight,count=grid.childElementCount;
  if(!w||!h||!count)return;
  const digits=Number(grid.dataset.digits),gap=1;
  let best=0,columns=1;
  for(let cols=1;cols<=count;cols++){
    const rows=Math.ceil(count/cols);
    const font=Math.min((w-(cols-1)*gap)/(cols*(digits*.63+.28)),(h-(rows-1)*gap)/(rows*1.2));
    if(font>best){best=font;columns=cols;}
    if(font<best && w/cols<(digits*.63+.28)*best)break;
  }
  grid.style.gridTemplateColumns="repeat("+columns+", minmax(0, 1fr))";
  grid.style.gridTemplateRows="repeat("+Math.ceil(count/columns)+", minmax(0, 1fr))";
  grid.style.fontSize=Math.max(.1,Math.floor(best*10)/10)+"px";
}
// 寬螢幕投影時，獎項（圖片、名稱）放在抽獎箱左邊、贊助者放右邊；9 位以上的號碼格需要全寬，仍排在上方。
function sideStage(){
  const body=document.body,w=document.querySelector(".board")?.clientWidth||0;
  const on=body.classList.contains("projecting")&&!body.classList.contains("many-winners")&&w>=1000&&innerWidth/innerHeight>=1.45;
  body.classList.toggle("side-stage",on);
  fitSide();
}
// 左右兩側的獎項名稱與贊助者姓名用大字；名稱較長時自動縮小，直到放得進框內（獎項最多 3 行、有圖時 2 行；贊助者 6 個字以內保持一行，較長時最多 2 行）。
function fitSide(){
  const on=document.body.classList.contains("side-stage"),stage=document.querySelector(".stage-body");
  const rows=sel=>($("onPrize").querySelector(sel)?.textContent.trim().split("\n").length||1);   // 後台設定時按了換行的行數
  const sponsorRows=rows(".sponsor-name"),sponsorText=$("onPrize").querySelector(".sponsor-name")?.textContent.trim()||"";
  for(const [sel,lines] of [[".prize-name",Math.max(rows(".prize-name"),$("onPrize").classList.contains("has-photo")?2:3)],[".sponsor-name",sponsorRows>1?sponsorRows:sponsorText.length<=6?1:2]]){
    const e=document.querySelector("#onPrize "+sel);if(!e)continue;
    e.style.fontSize="";if(!on)continue;
    let size=parseFloat(getComputedStyle(e).fontSize);
    for(let i=0;i<40&&size>20;i++){
      const tooMany=e.offsetHeight>size*1.18*lines+2,tooWide=e.scrollWidth>e.clientWidth+1,tooTall=e.parentElement.offsetHeight>stage.clientHeight;
      if(!tooMany&&!tooWide&&!tooTall)break;
      size*=.94;e.style.fontSize=size.toFixed(1)+"px";
    }
  }
}
function resultPage(r){
  const dense=r.numbers.length>8;
  document.body.classList.toggle("many-winners",dense);
  const grid=$("numbers");
  grid.className=dense?"number-grid":"results";
  grid.dataset.digits=String(r.numbers.reduce((max,n)=>Math.max(max,shown(n).length),4));
  const fragment=document.createDocumentFragment();
  r.numbers.forEach((n,i)=>{const w=el("span","winner"+(r.numbers.length===1?" only":""),shown(n));w.style.setProperty("--i",String(dense?Math.min(i,60):i));fragment.append(w);});
  grid.replaceChildren(fragment);
  $("stageStatus").textContent="恭喜中獎　·　本輪共 "+r.numbers.length+" 位";
  sideStage();fitNumbers();
}
// 開獎格子依號碼池編號的格式顯示，例如 TW00001 → T W – – – – –。
function codeShape(){return (projection?state.shape:state.pool?.[0])||"0000";}
function tickets(chars,mode=""){
  const list=Array.from(chars),box=$("numbers");
  document.body.classList.remove("many-winners");sideStage();box.className=mode;box.style.setProperty("--n",String(list.length));
  box.replaceChildren(...list.map((c,i)=>{const t=el("span","ticket"+(/[A-Z]/.test(c)?" alpha":""),c);t.style.setProperty("--i",String(i));return t;}));
}
function showDrum(mode){
  document.body.classList.remove("many-winners");sideStage();
  $("numbers").className="";$("numbers").replaceChildren();
  $("drum").hidden=false;$("stage").classList.remove("showing-result");document.body.classList.remove("showing-result");
  drumMode(mode);if(mode==="idle"||mode==="roll")drumRefill();
}
function renderStage(){
  clearInterval(animTimer);
  renderBrand();
  drumLoad(projection?state.balls??[]:drumLabels());
  const p=state.prizes[state.selected],r=state.history.at(-1),result=state.display==="result"&&r;
  $("round").textContent="第 "+String(result?r.round:(state.roundCount??state.history.length)+1).padStart(2,"0")+" 輪";
  if(!p){
    prizeLine("尚無獎項","","");$("current").textContent="尚無獎項";$("balance").textContent="";
    $("draw").disabled=true;$("stageStatus").textContent=projection?"敬候開獎":"請至活動設定新增獎項";
    showDrum("idle");return;
  }
  prizeLine(result?r.name:p.name,result?r.sponsor:p.sponsor,result?(r.image??state.prizes[r.id]?.image):p.image);
  $("current").textContent=oneLine(p.name);$("balance").textContent=p.qty?"本獎項尚餘 "+Lottery.remaining(state,state.selected)+" 個名額":"名額待確認";
  $("batch").value=state.batch;
  $("draw").disabled=!state.pool.length||Lottery.remaining(state,state.selected)<1;
  if(!result){
    showDrum("idle");$("stageStatus").textContent=!state.pool.length?(projection?"敬候開獎":"請先至活動設定輸入摸彩號碼"):!p.qty?"獎項名額待確認":Lottery.remaining(state,state.selected)===0?"本獎項已抽畢":"準備開獎　·　本輪 "+state.batch+" 位";return;
  }
  const finish=(reveal=false)=>{
    clearInterval(animTimer);drumMode("settle");
    document.body.classList.add("showing-result");resultPage(r);
    $("drum").hidden=document.body.classList.contains("many-winners");
    $("draw").disabled=Lottery.remaining(state,state.selected)<1;if(reveal)celebrate(r);
  };
  const id=r.round+"-"+r.time;
  if(drum.popping===id)return; // 彈出動畫進行中，不要中斷
  const reveal=()=>{
    clearInterval(animTimer);drumMode("settle");
    if(r.numbers.length>8||$("drum").hidden){finish(true);return;}
    drum.popping=id;$("stageStatus").textContent="恭喜中獎";
    popBalls(r).then(()=>{if(drum.popping===id){drum.popping="";drum.popped=id;renderStage();}});
  };
  if(!busy(state)){
    // 剛揭曉（2 秒內）且尚未播放過，就補播彈出動畫；否則直接顯示結果
    if(drum.popped!==id&&fx.celebrated!==id&&Date.now()-r.time<4300)reveal();
    else finish(fx.celebrated!==id&&Date.now()-r.time<8000);
    return;
  }
  if(music)playDrawCue(r);
  showDrum("roll");
  $("draw").disabled=true;$("stageStatus").textContent="號碼球翻滾中　·　祝福揭曉中";
  animTimer=setInterval(()=>{if(!busy(state))reveal();},80);
}
const modeOptions=["live","preset","ones","lastTwo"];
function selectedMode(){return modeOptions.find(option=>$(option+"Mode").checked)??"live";}
function showModeFields(){
  const mode=selectedMode();
  $("presets").hidden=mode!=="preset";
  const two=mode==="lastTwo";
  $("endingRule").hidden=mode!=="ones"&&!two;
  $("endingDigits").placeholder=two?"例如 07、89":"例如 1、5、0";
  $("endingHint").textContent=two?"請填 00 至 99。指定 89 時，0089、1789 都符合；多組尾數可用逗號分隔。":"請填 0 至 9。指定 9 時，1789 符合；多個數字可用逗號分隔。";
}
function endingText(rule){
  return (rule.endings??[]).map(n=>String(n).padStart(rule.digitPlace==="lastTwo"?2:1,"0")).join("、");
}
function modeLabel(round){
  if(round.mode==="ending"){
    const place=round.digitPlace==="tens"?"十位數":round.digitPlace==="lastTwo"?"末兩碼":"末一碼";
    return place+"抽獎（"+endingText(round)+"）";
  }
  return round.mode==="preset"?"後台預設":"現場隨機";
}
function historyView(){
  const query=$("historySearch").value.normalize("NFKC").trim().toUpperCase();
  const searching=query.length>0;
  const rounds=state.history;
  const found=searching?findCode(query,rounds.flatMap(r=>r.numbers)):{};
  const valid=searching&&!found.error;
  const ticket=found.code??query;
  let list=rounds;
  if(searching)list=valid?rounds.filter(r=>r.numbers.includes(ticket)||r.replaces===ticket):[];
  let summary;
  if(!searching){
    const total=Lottery.winners(state).length,voided=rounds.reduce((a,r)=>a+(r.voided?.length??0),0);
    summary=rounds.length?"已完成 "+rounds.length+" 輪，共 "+total+" 個有效中獎號碼"+(voided?"，另有 "+voided+" 個已作廢":"")+"。":"尚無中獎紀錄。";
  }else if(!valid){
    summary=found.error;
  }else{
    summary=list.length?"查到 "+format(ticket)+" 的中獎紀錄。":"目前沒有 "+format(ticket)+" 的中獎紀錄。";
  }
  $("historyCount").textContent=summary;
  $("clearSearch").disabled=!searching;
  $("export").disabled=!rounds.length;
  $("rows").replaceChildren(...list.slice().reverse().map(r=>{
    const record=el("article","record");
    const when=new Date(r.time).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false});
    const numbers=searching?r.numbers.filter(n=>n===ticket):r.numbers;
    const group=el("div","record-numbers");
    for(const n of numbers){
      const voided=r.voided?.includes(n),claimed=!voided&&state.claims[n];
      const span=el("span",voided?"voided":claimed?"claimed":"",shown(n));span.title=format(n);
      if(voided||claimed)span.append(el("small","",voided?"已作廢":"已領取"));
      group.append(span);
    }
    record.append(el("strong","","第 "+r.round+" 輪　"+oneLine(r.name)),el("small","",oneLine(r.sponsor)+" 贊助　·　"+modeLabel(r)+"　·　"+when));
    if(r.replaces)record.append(el("small","redraw","補抽，取代已作廢的 "+format(r.replaces)));
    record.append(group);
    return record;
  }));
  const hit=searching&&valid?Lottery.lookup(state,ticket):null;
  if(hit&&!hit.voided&&!state.claims[ticket]){
    const b=el("button","outline void-one","作廢 "+format(ticket)+" 並立即補抽");b.type="button";b.onclick=()=>voidTicket(ticket);
    $("rows").prepend(b);
  }
}
// 把輸入對應到清單中的正式編號：{code} 或 {error}；找不到時 code 為 null。
function findCode(text,list){
  try{return {code:Lottery.resolve(list,text)};}catch(e){return {code:null,error:e.message};}
}
async function voidTicket(ticket){
  const hit=Lottery.lookup(state,ticket);
  if(!hit){note("查無 "+format(ticket)+" 的中獎紀錄。");return false;}
  if(hit.voided){note(format(ticket)+" 已作廢。");return false;}
  const p=state.prizes[hit.round.id];
  if(!confirm("作廢 "+format(ticket)+"（"+oneLine(hit.round.name)+"）並立即補抽 1 名？\n作廢的號碼整場不能再中獎。"))return false;
  let replacement="";
  if(p?.mode==="preset"){
    const next=p.queue[0];
    replacement=prompt("「"+oneLine(p.name)+"」是後台預設號碼獎項，請輸入補上的摸彩號碼：",next?format(next):"");
    if(replacement===null)return false;
  }
  let result;
  return change(s=>{result=Lottery.voidAndRedraw(s,ticket,replacement);},()=>"已作廢 "+format(ticket)+"，補抽結果："+result.numbers.map(format).join("、"));
}
// ---- 兌獎：快速兌獎、多台兌獎電腦同步 ----
const STATION_KEY=KEY+".station",PENDING_KEY=KEY+".pendingClaims",QUICK_KEY=KEY+".quickClaim";   // 預設先查詢、核對後再按「確認領取」；勾選才會直接登記
let lastClaim={ticket:"",time:0},claimTimer=0,claimPolled=0;
function stationName(){try{return localStorage.getItem(STATION_KEY)||"";}catch{return "";}}
function pendingClaims(){try{return JSON.parse(localStorage.getItem(PENDING_KEY))||[];}catch{return [];}}
function setPendingClaims(list){try{list.length?localStorage.setItem(PENDING_KEY,JSON.stringify(list)):localStorage.removeItem(PENDING_KEY);}catch{}}
const sharedClaims=()=>!!(state.online.url&&state.online.token&&sync.version>=3);
// 套用雲端領獎紀錄（不觸發整份資料上傳）
async function applyClaims(map){
  const differs=Object.entries(map).some(([code,e])=>e?state.claims[code]!==e[0]||(e[1]&&state.claimFrom?.[code]!==e[1]):!!state.claims[code]);
  if(!differs)return;
  sync.quiet=true;
  try{await change(s=>Lottery.mergeClaims(s,map),undefined,()=>{});}finally{sync.quiet=false;}
}
// 登記或取消領取。連結雲端時先向雲端登記，避免兩個櫃台重複發獎；網路中斷時先記在這台電腦，稍後補上傳。
async function claimTicket(ticket,undo=false){
  const station=stationName();
  if(sharedClaims()){
    try{
      const res=await cloudPost(state.online.url,{action:"claim",token:state.online.token,code:ticket,undo,station});
      if(res.claims)await applyClaims(res.claims);
      sync.claimAt=Date.now();renderClaimSync();
      return res.already?{already:res.already}:{ok:true};
    }catch{
      setPendingClaims([...pendingClaims(),{code:ticket,undo,station,time:Date.now()}]);
      sync.quiet=true;
      try{await change(s=>undo?Lottery.unclaim(s,ticket):Lottery.claim(s,ticket,Date.now(),station),undefined,()=>{});}finally{sync.quiet=false;}
      renderClaimSync();return {ok:true,offline:true};
    }
  }
  const ok=await change(s=>undo?Lottery.unclaim(s,ticket):Lottery.claim(s,ticket,Date.now(),station));
  return ok?{ok:true}:{error:true};
}
async function flushPendingClaims(){
  let list=pendingClaims();
  while(list.length&&sharedClaims()){
    const item=list[0];
    try{
      const res=await cloudPost(state.online.url,{action:"claim",token:state.online.token,code:item.code,undo:item.undo,station:item.station});
      if(res.already&&!item.undo)note("注意："+item.code+" 在離線期間重複登記，已於 "+clockOf(res.already[0])+(res.already[1]?" 在「"+res.already[1]+"」":"")+"領取過。");
      if(res.claims)await applyClaims(res.claims);
    }catch{break;}
    list=pendingClaims().slice(1);setPendingClaims(list);
  }
  renderClaimSync();
}
async function pollClaims(){
  clearTimeout(claimTimer);
  if(view!=="claim"||projection||!state.online.url||!state.online.token){return;}
  claimTimer=setTimeout(pollClaims,6000);
  if(document.hidden||pending)return;
  try{
    await cloudCheck(8000,false);
    if(sharedClaims()){
      await flushPendingClaims();
      if(Date.now()-claimPolled>5000){claimPolled=Date.now();const res=await cloudPost(state.online.url,{action:"claims",token:state.online.token});if(res.claims)await applyClaims(res.claims);}
      sync.claimAt=Date.now();
    }
  }catch{}
  renderClaimSync();
}
const clockOf=t=>new Date(t).toLocaleTimeString("zh-TW",{hour12:false,hour:"2-digit",minute:"2-digit"});
function renderClaimSync(){
  const line=$("claimSync");if(!line)return;
  const waiting=pendingClaims().length,on=!!(state.online.url&&state.online.token);
  let cls="",text;
  if(!on)text="單機兌獎（未連結雲端；要多台電腦同時兌獎，請先在活動設定連結雲端）";
  else if(sync.version&&sync.version<3){cls="bad";text="Apps Script 是舊版，多台兌獎無法同步，請更新 Code.gs";}
  else if(waiting){cls="bad";text="網路中斷：有 "+waiting+" 筆領取紀錄尚未上傳，恢復連線後自動補上";}
  else if(sync.claimAt){cls="ok";text="多台兌獎同步中　·　"+new Date(sync.claimAt).toLocaleTimeString("zh-TW",{hour12:false})+" 更新";}
  else text="連線中…";
  line.className="health-line "+cls;line.replaceChildren(el("i"),"　"+text);
}
function beep(ok){
  try{
    const ctx=beep.ctx??=new AudioContext(),t=ctx.currentTime;
    for(const [i,f] of (ok?[[0,880],[1,1320]]:[[0,220],[1,180]])){
      const o=ctx.createOscillator(),g=ctx.createGain();o.type=ok?"sine":"square";o.frequency.value=f;
      g.gain.setValueAtTime(.0001,t+i*.12);g.gain.exponentialRampToValueAtTime(ok?.25:.12,t+i*.12+.02);g.gain.exponentialRampToValueAtTime(.0001,t+i*.12+.11);
      o.connect(g).connect(ctx.destination);o.start(t+i*.12);o.stop(t+i*.12+.12);
    }
  }catch{}
}
function quickMode(){try{return localStorage.getItem(QUICK_KEY)==="1";}catch{return false;}}
// 快速兌獎：輸入或掃描條碼後按 Enter，有效且未領取就直接登記
async function quickClaim(){
  const input=$("claimInput").value;if(!input.trim())return;
  const found=findCode(input,[...new Set([...state.pool,...state.roster.map(p=>p.number)])]);
  const ticket=found.code,hit=ticket?Lottery.lookup(state,ticket):null;
  if(!ticket||!hit||hit.voided||state.claims[ticket]){claimView();beep(false);$("claimInput").select();return;}
  $("claimResult").replaceChildren(el("div","claim-card wait",format(ticket)+"　登記中…"));
  const res=await claimTicket(ticket);
  if(res.already){claimView(res.already);beep(false);}
  else if(res.ok){lastClaim={ticket,time:Date.now(),offline:!!res.offline};claimView();beep(true);}
  else claimView();
  $("claimInput").select();
}
function claimView(already){
  const input=$("claimInput").value,box=$("claimResult");
  const winners=Lottery.winners(state),claimed=winners.filter(w=>state.claims[w.number]).length;
  $("claimStats").textContent="已領取 "+claimed+" / 有效中獎 "+winners.length+" 份"+(state.roster.length?"":"　·　尚未匯入參加名單");
  if(!input.trim()){box.replaceChildren();return;}
  const found=findCode(input,[...new Set([...state.pool,...state.roster.map(p=>p.number)])]);
  if(found.error){box.replaceChildren(el("p","",found.error));return;}
  const ticket=found.code??input.normalize("NFKC").trim().toUpperCase();
  const person=Lottery.person(state,ticket),hit=found.code?Lottery.lookup(state,ticket):null,claimedAt=already?.[0]??state.claims[ticket];
  const claimedFrom=already?already[1]:state.claimFrom?.[ticket];
  const justNow=claimedAt&&lastClaim.ticket===ticket&&Date.now()-lastClaim.time<120000;
  const card=el("div","claim-card");
  card.append(el("div","claim-number",format(ticket)));
  const who=el("div","claim-person",person?person.name||"（未填姓名）":state.roster.length?"名單中查無此號碼":"");
  if(person)who.append(el("small","",[person.district,person.branch].filter(Boolean).join("　·　")));
  card.append(who);
  if(!hit){card.classList.add("lose");card.append(el("div","claim-status","未中獎"));}
  else if(hit.voided){card.classList.add("warn");card.append(el("div","claim-status","此號碼已作廢，不可領獎"));}
  else{
    const r=hit.round;
    card.classList.add(justNow?"done":claimedAt?"warn":"win");
    const where=claimedFrom?"（"+claimedFrom+"）":"";
    card.append(el("div","claim-status",justNow?"✓ 已登記領取，請發獎：" +oneLine(r.name)+(lastClaim.offline?"（離線，稍後上傳）":""):claimedAt?"已於 "+clockOf(claimedAt)+where+" 領取過，請勿重複發獎":"中獎：" +oneLine(r.name)),
      el("p","",(claimedAt&&!justNow?"獎品："+oneLine(r.name)+"　·　":"")+oneLine(r.sponsor)+" 贊助　·　第 "+r.round+" 輪"));
    const b=el("button",claimedAt?"text-button":"solid",justNow?"登記錯了，取消這筆":claimedAt?"取消領取登記":"確認領取");b.type="button";
    b.onclick=async ()=>{
      if(claimedAt&&!justNow&&!confirm("取消 "+format(ticket)+" 的領取登記？"))return;
      b.disabled=true;
      const res=await claimTicket(ticket,!!claimedAt);
      if(claimedAt){lastClaim={ticket:"",time:0};if(res.ok)note("已取消 "+format(ticket)+" 的領取登記。");claimView();}
      else if(res.already){claimView(res.already);beep(false);}
      else{if(res.ok)lastClaim={ticket,time:Date.now(),offline:!!res.offline};claimView();}
      $("claimInput").select();
    };
    card.append(b);
  }
  box.replaceChildren(card);
}
function rosterInfo(){
  const n=state.roster.length,pool=new Set(state.pool),outside=state.roster.filter(p=>!pool.has(p.number)).length;
  $("rosterCount").textContent=n?"已匯入 "+n.toLocaleString()+" 人"+(state.pool.length&&outside?"；其中 "+outside+" 個號碼不在號碼池內":""):"尚未匯入名單";
}
function download(bytes,name,type){
  const a=el("a");a.href=URL.createObjectURL(new Blob([bytes],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
const XLSX_TYPE="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const stamp=()=>new Date().toLocaleString("sv-SE",{timeZone:"Asia/Taipei"}).replace(/[-: ]/g,"").slice(0,12);
async function pickFile(input){
  return new Promise(resolve=>{input.value="";input.onchange=()=>resolve(input.files[0]??null);input.click();});
}
// ---- 自動備份：覆寫同一個 Excel 檔（Chrome／Edge 的檔案存取功能） ----
const auto={handle:null,status:"none",saved:0,message:"",dirty:false,chain:Promise.resolve()};
function handleStore(mode,fn){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open("blia-lottery-files",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("handles");
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction("handles",mode),req=fn(tx.objectStore("handles"));
      tx.oncomplete=()=>{db.close();resolve(req.result);};tx.onerror=()=>{db.close();reject(tx.error);};};
  });
}
// 不支援覆寫檔案的瀏覽器（Safari、Firefox、iPad、手機）：開獎紀錄自動保存在這台電腦與雲端，需要備份時請按「另存一份備份」。
async function loadAutoBackup(){
  if(!window.showSaveFilePicker){auto.status="unsupported";renderHealth();return;}
  try{
    const handle=await handleStore("readonly",store=>store.get("auto"));
    if(handle){auto.handle=handle;auto.status=await handle.queryPermission({mode:"readwrite"})==="granted"?"ok":"permission";}
  }catch{auto.status="none";}
  renderHealth();
}
async function pickAutoBackup(){
  if(!window.showSaveFilePicker){note("這個瀏覽器無法自動覆寫備份檔，需要時請按「另存一份備份」。");return;}
  try{
    const handle=await showSaveFilePicker({suggestedName:"摸彩自動備份.xlsx",types:[{description:"Excel 活頁簿",accept:{[XLSX_TYPE]:[".xlsx"]}}]});
    await handleStore("readwrite",store=>store.put(handle,"auto"));
    auto.handle=handle;auto.status="ok";scheduleBackup();await auto.chain;
    if(auto.status==="ok")note("已設定自動備份檔："+handle.name);
  }catch(e){if(e.name!=="AbortError")note("無法設定自動備份檔："+e.message);}
}
async function resumeAutoBackup(){
  try{
    if(await auto.handle.requestPermission({mode:"readwrite"})==="granted"){auto.status="ok";scheduleBackup();}
  }catch(e){note("無法啟用自動備份："+e.message);}
  renderHealth();
}
function scheduleBackup(){
  if(projection)return;
  if(auto.status==="unsupported")return;
  auto.dirty=true;
  auto.chain=auto.chain.then(async ()=>{
    if(!auto.dirty||!auto.handle||auto.status==="permission")return;
    auto.dirty=false;
    try{
      const writer=await auto.handle.createWritable();
      await writer.write(Backup.backupXlsx(state));await writer.close();
      auto.status="ok";auto.saved=Date.now();
    }catch(e){
      auto.status=e.name==="NotAllowedError"?"permission":"error";
      auto.message=e.name==="NoModificationAllowedError"||e.name==="InvalidStateError"?"備份檔可能正被 Excel 開啟，請關閉後再試。":e.message;
      auto.dirty=true;
    }
    renderHealth();
  });
}
// ---- 線上查詢與雲端保存：上傳「券號＋獎品」供查詢，並把完整活動資料存到 Google 試算表 ----
// 換設備時，只要輸入同一組網址與上傳密碼，開啟頁面就會自動載入雲端最後儲存的內容。
const sync={status:"off",time:0,message:"",dirty:false,timer:0,chain:Promise.resolve(),oldScript:false,cloudAt:0,quiet:false};
const CLOUD_KEY=KEY+".cloud";
function cloudMeta(){try{return {savedAt:0,dirty:false,...JSON.parse(localStorage.getItem(CLOUD_KEY))};}catch{return {savedAt:0,dirty:false};}}
function setCloudMeta(patch){try{localStorage.setItem(CLOUD_KEY,JSON.stringify({...cloudMeta(),...patch}));}catch{}}
async function cloudPost(url,body){
  let res;
  try{res=await fetch(url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(body)});}
  catch{throw Error(navigator.onLine===false?"這台電腦沒有連上網路。":"連不上這個 Apps Script 網址。請確認網址正確、部署作業沒有封存，且「誰可以存取」是「所有人」。");}
  const data=await res.json().catch(()=>{throw Error("Google 沒有回傳摸彩資料。請確認網址正確、部署作業沒有封存，且「誰可以存取」是「所有人」。");});
  if(!data.ok&&!data.conflict&&!data.already)throw Error(data.error||"連線失敗");
  if(data.version)sync.version=data.version;
  return data;
}
function cloudParse(text){
  const data=JSON.parse(text);
  if(data.version!==1||!Array.isArray(data.history)||!Array.isArray(data.prizes))throw Error("雲端資料無法讀取。");
  return data;
}
// 以雲端資料取代這台電腦的資料（不會再回傳雲端）
async function cloudApply(cloud,online,announce=true){
  const data=withDefaults(cloudParse(cloud.state));if(online)data.online={...data.online,...online};
  if(cloud.claims)Lottery.mergeClaims(data,cloud.claims);
  // 新單位的雲端若還是舊版帶入、從沒動過的總會預設資料，換成全空白並回存雲端
  const blanked=UNIT&&Lottery.untouchedDefault(data);if(blanked)Lottery.blankOut(data);
  sync.quiet=true;
  try{
    const ok=await change(s=>{const rev=s.rev,display=s.display;for(const k of Object.keys(s))delete s[k];Object.assign(s,data,{rev,display:announce?"ready":display==="result"&&data.display==="result"?"result":"ready"});},
      announce?"已載入雲端最後儲存的資料（"+new Date(cloud.savedAt).toLocaleString("zh-TW",{hour12:false})+"）。":undefined);
    if(!ok)return false;
  }finally{sync.quiet=false;}
  setCloudMeta({savedAt:cloud.savedAt,dirty:blanked});sync.status="ok";sync.time=Date.now();sync.cloudAt=0;
  if(blanked)scheduleSync();
  editRev=state.rev;if(view==="settings")loadSettings();renderHealth();
  return true;
}
let cloudChecked=0;
// 開啟頁面（或切回這個視窗）時，檢查雲端是否有比這台電腦更新的資料，有就自動載入。
async function cloudCheck(interval=20000,announce=true){
  if(projection||!state.online.url||!state.online.token||Date.now()-cloudChecked<interval)return;
  cloudChecked=Date.now();
  try{
    const meta=cloudMeta();
    const cloud=await cloudPost(state.online.url,{action:"load",token:state.online.token,since:meta.dirty?0:meta.savedAt});
    if(!cloud.version){sync.oldScript=true;renderHealth();return;}
    if(cloud.savedAt>meta.savedAt&&cloud.state){
      if(meta.dirty&&meta.savedAt&&!confirm("雲端有其他設備較晚儲存的資料（"+new Date(cloud.savedAt).toLocaleString("zh-TW",{hour12:false})+"），這台電腦也有尚未上傳的變更。\n按「確定」載入雲端資料；按「取消」保留這台電腦的資料。")){sync.status="conflict";sync.cloudAt=cloud.savedAt;renderHealth();return;}
      await cloudApply(cloud,state.online,announce);
    }else if(cloud.claims){await applyClaims(cloud.claims);}
    if(cloud.savedAt<=meta.savedAt&&(meta.dirty||!cloud.savedAt)){scheduleSync();}
    else{sync.status="ok";sync.time=Date.now();renderHealth();}
  }catch(e){sync.status="error";sync.message=e.message==="Failed to fetch"?"網路連線失敗":e.message;renderHealth();}
}
async function cloudReload(){
  try{const cloud=await cloudPost(state.online.url,{action:"load",token:state.online.token});
    if(cloud.state&&confirm("載入雲端最後儲存的資料？這台電腦目前的資料會被取代。"))await cloudApply(cloud,state.online);}
  catch(e){note("無法載入雲端資料："+e.message);}
}
// 其他設備免設定：產生已內含雲端網址與密碼的專用檔，或設定連結
function cloudLinkCode(){
  const json=JSON.stringify({url:state.online.url,token:state.online.token});
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function downloadCloudFile(){
  if(!PRISTINE){note("請用單一檔案版 Lottery.html 開啟後再下載。");return;}
  const tag="<script id=\"cloudConfig\">window.BLIA_CLOUD="+JSON.stringify({url:state.online.url,token:state.online.token}).replace(/</g,"\\u003c")+"</scr"+"ipt>";
  // 只處理 <head>：移除舊的連結設定後放入新的（程式本身的文字不受影響）
  const cut=PRISTINE.indexOf("</head>"),head=PRISTINE.slice(0,cut).replace(/<script id="cloudConfig">.*?<\/script>/s,"");
  const html=head.replace("<head>","<head>"+tag)+PRISTINE.slice(cut);
  download(new TextEncoder().encode(html),"Lottery_雲端連結.html","text/html");
  note("已下載「Lottery_雲端連結.html」。用這個檔案在任何電腦開啟，都會自動載入雲端資料。");
}
// 舞台授權連結：活動前在舞台電腦開一次，這台電腦就能開獎（現場不會跳出密碼視窗）
async function copyStageLink(){
  const link=new URL("stage.html",location.href).href.split("#")[0].split("?")[0]+UNIT_QS+"#cloud="+cloudLinkCode();
  try{await navigator.clipboard.writeText(link);note("已複製舞台授權連結。活動前在舞台電腦開啟一次，這台電腦就能開獎。");}
  catch{prompt("請複製這個舞台授權連結：",link);}
}
async function copyCloudLink(){
  const link=location.origin+location.pathname+UNIT_QS+"#cloud="+cloudLinkCode();
  try{await navigator.clipboard.writeText(link);note("已複製設定連結。在其他設備開啟這個連結，就會自動載入雲端資料。");}
  catch{prompt("請複製這個設定連結：",link);}
}
function renderCloudShare(){
  renderStageGate();renderViewer();
  const on=!!(state.online.url&&state.online.token);
  $("cloudShare").hidden=!on;
  $("cloudFile").hidden=!PRISTINE;$("cloudLink").hidden=!/^https?:$/.test(location.protocol);$("stageLink").hidden=!BACKEND;
  // 網站版：顯示網站是否已記住試算表（cloud.json）
  const site=$("siteCloud"),web=/^https?:$/.test(location.protocol);
  site.hidden=!web;
  if(web&&siteCloudUrl!==null){
    if(on&&siteCloudUrl===state.online.url)site.textContent="✓ 網站已記住這個試算表。其他設備直接開啟網址，輸入一次上傳密碼就會載入資料。";
    else if(on)site.textContent=UNIT?"cloud.json 為單位「"+UNIT+"」登記的試算表和上面的網址不同：請系統管理者確認 cloud.json 的 units（見 README）。":"網站還沒記住這個試算表：請把上面的 Apps Script 網址填到 GitHub 儲存庫的 cloud.json（見 README），其他設備就只要輸入密碼。";
    else site.textContent=siteCloudUrl?"網站已設定試算表，可按「輸入密碼載入雲端資料」。":"";
  }
  $("siteCloudLoad").hidden=!(web&&!on&&siteCloudUrl);
  urlHint();
}
// 輸入框的網址和 cloud.json 登記的不同時（例如還留著舊的部署作業網址），提醒並可一鍵改回
function urlHint(){
  const v=$("onlineUrl").value.trim();
  $("onlineUrlHint").hidden=!(siteCloudUrl&&v&&v!==siteCloudUrl);
}
// 網站記住的試算表：GitHub Pages 上與 Lottery.html 同一層的 cloud.json（只放 Apps Script 網址，不放密碼）。
// 新設備開啟網址時，只要輸入一次上傳密碼就會載入雲端活動資料，之後這台設備會記住。
const SKIP_KEY=KEY+".cloudSkip";
let siteCloudUrl=null,siteCloudTask=null,siteUnitName="",siteUnitMissing=false;
// cloud.json：{"url":"總會（網址沒有 ?unit=）","units":{"taipei":{"name":"台北協會","url":"…/exec"}}}
function siteCloudPick(json){
  if(!UNIT)return {url:String(json?.url||"").trim(),name:"",missing:false};
  const u=UNIT_BAD?null:json?.units?.[UNIT];
  const url=String((typeof u==="string"?u:u?.url)||"").trim();
  return {url,name:String(u?.name||"").trim(),missing:!url};
}
function siteCloud(){
  return siteCloudTask??=(async()=>{
    let url="";
    if(UNIT_BAD)siteUnitMissing=true;
    else if(!projection&&/^https?:$/.test(location.protocol))try{
      const res=await fetch(new URL("cloud.json",location.href)+"?t="+Date.now(),{cache:"no-store"});
      const pick=siteCloudPick(res.ok?await res.json():{});
      siteUnitName=pick.name;siteUnitMissing=res.ok&&pick.missing;
      if(/^https:\/\/script\.google\.com\/.+\/exec$/.test(pick.url))url=pick.url;
    }catch{}
    siteCloudUrl=url;renderUnit();renderCloudShare();return url;
  })();
}
// 網址有單位代碼時，在畫面上方顯示目前的單位；代碼沒有登記時提醒，不會連到其他單位的試算表
function renderUnit(){
  const box=$("unitBar");if(!box)return;
  box.hidden=!UNIT||(STAGE_PAGE||projection)&&!siteUnitMissing;if(box.hidden)return;
  box.classList.toggle("bad",siteUnitMissing);
  box.textContent=siteUnitMissing
    ?"⚠ 找不到單位代碼「"+UNIT+"」：請確認網址是否正確，或請系統管理者把這個代碼登記到 cloud.json。"
    :"單位："+(siteUnitName?siteUnitName+"（"+UNIT+"）":UNIT);
}
function askCloudPassword(url,opt={}){
  return new Promise(resolve=>{
    const box=el("dialog","cloud-dialog");
    const form=el("form");form.method="dialog";
    const input=el("input");input.type="password";input.autocomplete="current-password";input.placeholder="上傳密碼";input.required=true;
    const msg=el("p","cloud-dialog-msg");
    const ok=el("button","solid",opt.ok||"載入");ok.type="submit";
    const skip=el("button","text-button",opt.cancel||"先不要");skip.type="button";
    form.append(el("h2","",opt.title||"載入雲端活動資料"),
      el("p","",opt.text||"輸入上傳密碼，就會從 Google 試算表載入最新的獎項、號碼池、參加名單與開獎、領獎紀錄。這台設備之後會記住，不必再輸入。"),
      el("label","","上傳密碼"),input,msg,(()=>{const r=el("div","prize-tools");r.append(ok,skip);return r;})());
    box.append(form);document.body.append(box);
    const close=v=>{box.close();box.remove();resolve(v);};
    skip.onclick=()=>{if(!opt.verifyOnly)try{localStorage.setItem(SKIP_KEY,url);}catch{}close(false);};
    box.addEventListener("cancel",e=>{e.preventDefault();skip.click();});
    form.onsubmit=async e=>{
      e.preventDefault();ok.disabled=true;msg.textContent="載入中…";
      try{await cloudPost(url,{action:"load",token:input.value,since:Date.now()});}   // 先確認密碼，不下載資料
      catch(err){msg.textContent=/密碼/.test(err.message)?"密碼不正確，請再輸入一次。":"無法連線："+err.message;ok.disabled=false;input.select();return;}
      if(opt.verifyOnly){close({url,token:input.value});return;}
      try{localStorage.removeItem(SKIP_KEY);}catch{}
      close(await connectPreset({url,token:input.value}));
    };
    box.showModal();input.focus();
  });
}
async function offerSiteCloud(force=false){
  if(VIEWER||state.online.url)return false;
  const url=await siteCloud();if(!url)return false;
  let skipped="";try{skipped=localStorage.getItem(SKIP_KEY)||"";}catch{}
  if(skipped===url&&!force)return false;
  return askCloudPassword(url);
}
// 觀看模式：每 5～7 秒向雲端取一次舞台資料（有變動才下載），主控台開獎後這裡自動跟著揭曉
const viewer={savedAt:0,time:0,error:"",busy:false,claimed:false,fails:0};
async function viewerPoll(){
  if(!VIEWER||viewer.busy||document.hidden)return;
  const url=await siteCloud();
  if(!url){viewer.error=siteUnitMissing?"找不到單位代碼「"+UNIT+"」，請確認網址。":"網站尚未設定試算表（cloud.json）。";renderViewer();return;}
  viewer.busy=true;
  try{
    // 剛開啟網址的第一次讀取：後台已「開放舞台開獎」且還沒有開獎電腦時，這台自動取得開獎權
    // 剛被後台收回開獎權而重新載入的設備，這次不再取得（避免「更換開獎電腦」又回到同一台）
    let revoked=false;try{revoked=!!sessionStorage.getItem(BASE_KEY+".revoked");sessionStorage.removeItem(BASE_KEY+".revoked");}catch{}
    const claim=!viewer.claimed&&!projection&&!revoked;viewer.claimed=true;
    const res=await cloudPost(url,{action:"stage",since:viewer.savedAt,...claim?{claim:true,device:deviceLabel()}:{}});
    if(!res.version||res.version<6)throw Error("Apps Script 需要更新到新版才能使用抽獎舞台網址。");
    if(res.claimKey){
      try{localStorage.setItem(CONNECT_KEY,JSON.stringify({url,token:res.claimKey,replace:true}));}catch{}
      location.reload();return;
    }
    if(res.state){
      const data=withDefaults(cloudParse(res.state));data.online={url:"",token:"",info:""};
      await change(s=>{const rev=s.rev;for(const k of Object.keys(s))delete s[k];Object.assign(s,data,{rev});},null,()=>{});
    }
    viewer.savedAt=res.savedAt||viewer.savedAt;viewer.time=Date.now();viewer.error="";viewer.fails=0;
  }catch(e){viewer.fails++;viewer.error=e.message==="Failed to fetch"?"網路連線失敗，稍後自動重試。":e.message;}
  finally{viewer.busy=false;renderViewer();}
}
function renderViewer(){
  const box=$("viewerBar");if(!box)return;
  box.hidden=!STAGE_PAGE||projection;if(box.hidden)return;
  if(!VIEWER){box.className="viewer-bar ok"+(stageKey.lost?" bad":"");box.textContent=stageKey.lost?"⚠ 後台已收回這台的開獎權，這台還有開獎紀錄尚未上傳雲端，請先不要關閉，並通知工作人員。":"✓ 這台是開獎電腦";return;}
  box.className="viewer-bar"+(viewer.error?" bad":"");
  const login=el("button","text-button","工作人員登入");login.type="button";login.onclick=viewerUnlock;
  box.replaceChildren(el("span","",viewer.error?"⚠ "+viewer.error:viewer.time?"觀看模式・自動同步雲端開獎結果（"+clockOf(viewer.time)+"）":"觀看模式・正在載入雲端資料…"),login);
}
// 工作人員登入（觀看模式）：確認上傳密碼後，這台設備改為可以開獎
async function viewerUnlock(){
  const url=await siteCloud();if(!url){note(siteUnitMissing?"找不到單位代碼「"+UNIT+"」，無法開獎。":"網站尚未設定試算表（cloud.json），無法開獎。");return;}
  const ok=await askCloudPassword(url,{title:"工作人員登入",ok:"登入",text:"登入後這台設備就成為開獎電腦（取代目前的開獎電腦），現場開獎不會再出現任何視窗。後台可隨時更換或關閉。",verifyOnly:true,cancel:"取消"});
  if(!ok)return;
  try{localStorage.setItem(CONNECT_KEY,JSON.stringify(ok));}catch{}
  location.reload();
}
function deviceLabel(){
  const u=navigator.userAgent;
  const os=/iPad/.test(u)||/Macintosh/.test(u)&&navigator.maxTouchPoints>1?"iPad":/iPhone/.test(u)?"iPhone":/Android/.test(u)?"Android":/Windows/.test(u)?"Windows":/Mac/.test(u)?"Mac":"其他設備";
  const br=/Edg\//.test(u)?"Edge":/Chrome\//.test(u)?"Chrome":/Firefox\//.test(u)?"Firefox":/Safari\//.test(u)?"Safari":"瀏覽器";
  return os+"・"+br;
}
// 舞台開獎權：由後台開關自動取得的是臨時開獎碼（STAGE-…），後台收回後這台改回觀看模式
const stageKey={lost:false,busy:false};
const isStageKey=()=>String(state.online.token||"").startsWith("STAGE-");
async function stageKeyCheck(){
  if(!STAGE_PAGE||VIEWER||projection||!isStageKey()||stageKey.busy||document.hidden||pending||busy(state))return;
  stageKey.busy=true;
  try{
    const res=await cloudPost(state.online.url,{action:"stage",key:state.online.token,since:9e15});
    if(res.keyValid===false){
      if(cloudMeta().dirty||sync.dirty){stageKey.lost=true;renderViewer();return;}
      try{localStorage.removeItem(STAGE_STORE);localStorage.removeItem(STAGE_STORE+".cloud");sessionStorage.setItem(BASE_KEY+".revoked","1");}catch{}
      location.reload();
    }else if(stageKey.lost){stageKey.lost=false;renderViewer();}
  }catch{}
  finally{stageKey.busy=false;}
}
// 後台：開放／關閉舞台開獎、更換開獎電腦
const gate={status:null,busy:false,error:""};
async function stageGate(op="status"){
  if(!BACKEND||!state.online.url||!state.online.token||isStageKey()||gate.busy)return;
  if(op==="close"&&!confirm("關閉舞台開獎？舞台電腦會改回觀看模式，不能再開獎。"))return;
  if(op==="lookupOff"&&!confirm("暫停會員中獎查詢？會員打開查詢頁只會看到「中獎查詢尚未開放」，也不能按「完成領獎」。"))return;
  if(op==="staffOff"&&!confirm("暫停工作人員兌獎？兌獎人員的手機將無法查詢與登記領獎（後台「兌獎核對」不受影響）。"))return;
  if(op==="reset"&&!confirm("更換開獎電腦？目前的開獎電腦會改回觀看模式，接著第一台開啟（或重新整理）抽獎舞台網址的電腦會取得開獎權。"))return;
  gate.busy=true;if(op!=="status")renderStageGate();
  try{
    const res=await cloudPost(state.online.url,{action:"stageAdmin",token:state.online.token,op});
    if(!res.version||res.version<7)throw Error("請先把 Apps Script 更新到 VERSION 7（見 README），才能使用舞台開獎權。");
    gate.status=res;gate.error="";
    if(op==="open")note("已開放舞台開獎。請在舞台電腦開啟抽獎舞台網址（已開著的請重新整理）。");
    if(op==="reset")note("已收回開獎權。請在新的舞台電腦開啟抽獎舞台網址（已開著的請重新整理）。");
    if(op==="close")note("已關閉舞台開獎。");
    const msg={lookupOn:"已開放會員中獎查詢。",lookupOff:"已暫停會員中獎查詢。",staffOn:"已開放工作人員兌獎。",staffOff:"已暫停工作人員兌獎。"}[op];
    if(msg&&res.version<9)throw Error("請先把 Apps Script 更新到 VERSION 9，才能使用查詢開關。");
    if(msg)note(msg);
  }catch(e){gate.error=e.message==="Failed to fetch"?"網路連線失敗":/未知|unknown/i.test(e.message)?"請先把 Apps Script 更新到 VERSION 7。":e.message;}
  finally{gate.busy=false;renderStageGate();}
}
function renderStageGate(){
  const box=$("stageGate");if(!box)return;
  box.hidden=!BACKEND||!state.online.url||!state.online.token||isStageKey();if(box.hidden)return;
  if(!gate.status&&!gate.busy&&!gate.asked){gate.asked=true;setTimeout(()=>stageGate(),0);}   // 剛連結雲端：馬上讀取開關狀態
  const s=gate.status,text=$("stageGateText");
  const clock=t=>new Date(t).toLocaleTimeString("zh-TW",{hour12:false,hour:"2-digit",minute:"2-digit"});
  $("stageRow").classList.toggle("on",!!s?.open&&!!s?.taken);
  // 會員中獎查詢、工作人員兌獎（Apps Script VERSION 9）
  for(const [row,flag,on,off,openText,closedText] of [
    ["lookup","lookupOpen","lookupOn","lookupOff","● 開放中：會員可以查詢中獎與按「完成領獎」。","⏸ 暫停中：會員查詢頁只顯示「中獎查詢尚未開放」。"],
    ["staff","staffOpen","staffOn","staffOff","● 開放中：兌獎人員可以用手機查詢與登記領獎。","⏸ 暫停中：兌獎人員的手機無法查詢與登記（後台「兌獎核對」不受影響）。"]]){
    const btn=$(row+"Toggle"),known=s&&typeof s[flag]==="boolean";
    $(row+"Row").classList.toggle("on",known&&s[flag]);$(row+"Row").classList.toggle("off",known&&!s[flag]);
    $(row+"Text").textContent=!s?(gate.error?"⚠ "+gate.error:"正在讀取…"):!known?"請先把 Apps Script 更新到 VERSION 9，才能使用這個開關。":s[flag]?openText:closedText;
    btn.hidden=!known;btn.disabled=gate.busy;btn.textContent=known&&s[flag]?(row==="lookup"?"暫停查詢":"暫停兌獎"):(row==="lookup"?"開放查詢":"開放兌獎");
    btn.className=known&&s[flag]?"outline":"solid";
    btn.onclick=()=>stageGate(known&&s[flag]?off:on);
  }
  text.textContent=gate.error?"⚠ "+gate.error:!s?"正在讀取…":!s.open?"目前未開放。活動開始前按「開放舞台開獎」，再到舞台電腦開啟抽獎舞台網址，那台電腦就能直接開獎，不必輸入密碼；其他設備只能觀看。"
    :s.taken?"✓ 開獎電腦："+s.device+"（"+clock(s.at)+" 取得）。其他設備開啟抽獎舞台網址只能觀看。不是這台的話，請按「更換開獎電腦」。"
    :"已開放，等待舞台電腦開啟抽獎舞台網址（已開著的請重新整理）。第一台開啟的電腦會取得開獎權。";
  $("stageOpen").hidden=!!s?.open;$("stageReset").hidden=!s?.open;$("stageClose").hidden=!s?.open;
  for(const id of ["stageOpen","stageReset","stageClose"])$(id).disabled=gate.busy;
}
// 由專用檔或設定連結開啟：自動連結雲端並載入資料
async function connectPreset(preset=presetCloud()){
  if(/[#&]cloud=/.test(location.hash))history.replaceState(null,"",location.pathname+location.search);
  // 舞台頁：授權連結或「工作人員登入」用上傳密碼向後台取得開獎權，這台只保存臨時開獎碼
  if(STAGE_PAGE&&preset&&!String(preset.token||"").startsWith("STAGE-")){
    try{
      const res=await cloudPost(preset.url,{action:"stageAdmin",token:preset.token,op:"take",device:deviceLabel()});
      if(!res.key)throw Error("請先把 Apps Script 更新到 VERSION 7。");
      preset={url:preset.url,token:res.key,replace:true};
    }catch(e){note("無法取得開獎權："+e.message);return false;}
  }
  if(!preset||(preset.url===state.online.url&&preset.token===state.online.token))return false;
  try{
    const cloud=await cloudPost(preset.url,{action:"load",token:preset.token});
    if(cloud.version&&cloud.state){
      const empty=!state.history.length&&!state.pool.length&&!state.roster.length;
      if(empty||preset.replace||confirm("要載入雲端 "+new Date(cloud.savedAt).toLocaleString("zh-TW",{hour12:false})+" 儲存的活動資料嗎？這台電腦目前的資料會被取代。")){await cloudApply(cloud,{url:preset.url,token:preset.token});return true;}
      return false;
    }
    // 雲端還沒有資料（新的試算表）：連結後也要把網址與密碼顯示在活動設定
    if(await change(s=>{s.online={...s.online,url:preset.url,token:preset.token};},"已連結雲端保存。")){editRev=state.rev;if(view==="settings")loadSettings();return true;}
  }catch(e){note("無法連結雲端："+e.message);}
  return false;
}
function cloudOverwrite(){
  if(!confirm("用這台電腦的資料覆蓋雲端？其他設備較晚儲存的內容會被取代。"))return;
  setCloudMeta({savedAt:sync.cloudAt});sync.cloudAt=0;sync.status="syncing";scheduleSync(0);
}
function scheduleSync(delay=300){
  if(projection)return;
  if(!state.online.url){sync.status="off";renderHealth();return;}
  sync.dirty=true;clearTimeout(sync.timer);
  sync.timer=setTimeout(()=>{sync.chain=sync.chain.then(runSync);},delay);
}
function textHash(t){let h=5381;for(let i=0;i<t.length;i++)h=(h*33^t.charCodeAt(i))>>>0;return h.toString(36)+t.length.toString(36);}
async function runSync(){
  if(!sync.dirty||!state.online.url)return;
  sync.dirty=false;sync.status="syncing";renderHealth();
  const payload={token:state.online.token,title:state.brand.title+"　"+state.brand.event,
    // 查詢頁顯示中獎人的姓名與分會（只送中獎號碼的資料）
    winners:(()=>{const people=new Map(state.roster.map(p=>[Lottery.key(p.number),p]));
      return Lottery.winners(state).map(w=>{const p=people.get(Lottery.key(w.number));return [format(w.number),oneLine(w.round.name),p?.name||"",p?.branch||""];});})(),fullName:!!state.online.fullName,codes:state.pool,
    state:JSON.stringify(state),base:cloudMeta().savedAt,info:state.online.info||"",
    log:state.history.flatMap(r=>r.numbers.map(n=>[r.round,new Date(r.time).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false}),oneLine(r.name),oneLine(r.sponsor),format(n),r.voided?.includes(n)?"已作廢":r.replaces?"補抽":"有效"]))};
  // 試算表上可直接查看的「獎項設定」「參加名單」：內容有變才上傳
  const tables={"獎項設定":Backup.prizeRows(state),"參加名單":Backup.rosterRows(state)},sent=cloudMeta().tables||{},hashes={};
  for(const [name,rows] of Object.entries(tables)){const h=textHash(JSON.stringify(rows));hashes[name]=h;if(sent[name]!==h)(payload.tables??={})[name]=rows;}
  try{
    const data=await cloudPost(state.online.url,payload);
    if(data.conflict){sync.status="conflict";sync.cloudAt=data.savedAt;renderHealth();return;}
    sync.oldScript=!data.version;
    if(data.savedAt)setCloudMeta({savedAt:data.savedAt,dirty:sync.dirty});
    if(data.version>=5)setCloudMeta({tables:hashes});
    sync.status="ok";sync.time=Date.now();
  }catch(e){
    sync.status="error";sync.message=e.message==="Failed to fetch"?"網路連線失敗":e.message;
    if(!sync.dirty)scheduleSync(15000); // 網路中斷時每 15 秒重試
  }
  renderHealth();
}
function afterSave(){scheduleBackup();if(sync.quiet)return;if(state.online.url)setCloudMeta({dirty:true});scheduleSync();}
function renderHealth(){
  if(projection)return;
  const clock=t=>new Date(t).toLocaleTimeString("zh-TW",{hour12:false});
  const cloudOn=!!(state.online.url&&state.online.token);
  const backup={none:["bad","自動備份未設定"],
    unsupported:["ok",cloudOn?"開獎紀錄已自動保存（本機與雲端）":"開獎紀錄已自動保存在這台電腦"],permission:["bad","自動備份已暫停，請按「啟用」"],
    error:["bad","自動備份失敗："+auto.message],ok:["ok",auto.saved?"已自動備份 "+clock(auto.saved):"自動備份已啟用"]}[auto.status];
  const online={off:["","雲端保存未設定"],syncing:["","雲端同步中…"],error:["bad","雲端同步失敗："+sync.message+"（自動重試中）"],
    conflict:["bad","雲端有其他設備較晚儲存的資料"],
    ok:sync.oldScript?["bad","線上查詢已同步，但 Apps Script 是舊版，無法跨設備保存，請更新 Code.gs"]:["ok","雲端已同步 "+clock(sync.time)]}[sync.status];
  const item=([cls,text],action)=>{
    const span=el("span",cls);span.append(el("i"),text);
    if(action){const b=el("button","outline",action[0]);b.type="button";b.onclick=action[1];span.append(b);}
    return span;
  };
  const backupAction=auto.status==="permission"?["啟用",resumeAutoBackup]:auto.status==="none"?["設定",pickAutoBackup]:auto.status==="error"?["重試",()=>scheduleBackup()]:
    null;
  const onlineAction=sync.status==="conflict"?["載入雲端",cloudReload]:null;
  $("health").replaceChildren(item(backup,backupAction),item(online,onlineAction));
  $("cloudTools").hidden=sync.status!=="conflict";
  for(const [id,[cls,text]] of [["autoStatus",backup],["onlineStatus",online]]){$(id).className="health-line "+cls;$(id).replaceChildren(el("i"),"　"+text);}
  $("pickAuto").textContent=auto.handle?"更換自動備份檔":"設定自動備份檔";$("pickAuto").hidden=auto.status==="unsupported";
  $("backupHint").textContent="每次開獎、作廢補抽或登記領獎，開獎紀錄都會自動保存在這台電腦"+(cloudOn?"，並即時存到 Google 試算表（「開獎紀錄」工作表可直接查看）":"")+"，不會跳出下載。需要留存時，請按「另存一份備份」。"+
    (auto.status==="unsupported"?"":"使用 Chrome／Edge 時，也可以設定自動備份檔，系統會在背景自動覆寫同一個 Excel 檔（選用）。");
  renderCloudShare();renderClaimSync();
  const link=$("onlineOpen");link.hidden=!state.online.url;if(state.online.url)link.href=state.online.url;
  const staff=$("staffOpen");staff.hidden=!state.online.url;if(state.online.url)staff.href=state.online.url+"?staff=1";
}
function render(){renderStage();if(!projection){list();sendStage();renderHealth();}if(view==="history")historyView();if(view==="claim")claimView();if(view==="settings")rosterInfo();}
function flowerArt(){
  const c=$("art"),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;
  const scale=Math.min(devicePixelRatio||1,2);c.width=w*scale;c.height=h*scale;
  const ctx=c.getContext("2d");ctx.scale(scale,scale);
  // Gold-foil rosettes extend beyond opposite edges of the stage.
  function medallion(x,y,r,alpha){
    ctx.save();ctx.translate(x,y);ctx.strokeStyle="rgba(244,200,134,"+alpha+")";ctx.lineWidth=.85;
    for(let ring=0;ring<4;ring++){
      const size=r*(1-ring*.18);
      for(let i=0;i<16;i++){
        ctx.save();ctx.rotate(i*Math.PI/8+ring*Math.PI/16);
        ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-size*.32,-size*.37,-size*.13,-size*.8,0,-size);ctx.bezierCurveTo(size*.13,-size*.8,size*.32,-size*.37,0,0);ctx.stroke();
        ctx.beginPath();ctx.moveTo(0,-size*.23);ctx.quadraticCurveTo(size*.18,-size*.62,0,-size*.89);ctx.stroke();ctx.restore();
      }
    }
    ctx.restore();
  }
  medallion(w*1.015,h*.10,Math.min(w*.32,h*.59),.25);
  medallion(w*.005,h*.98,Math.min(w*.29,h*.53),.22);
  for(let i=1;i<85;i++){
    const x=((i*817%997)/997)*w,y=((i*283%619)/619)*h;
    ctx.fillStyle="rgba(250,214,151,"+(i%3===0?.38:.2)+")";ctx.beginPath();ctx.arc(x,y,i%6===0?1.4:.75,0,Math.PI*2);ctx.fill();
  }
}
const scores={
  festival:{bpm:150,roots:[53,58,50,48],lead:[72,76,77,81,79,77,84],chords:[0,4,7],
    phrase:[0,null,1,2,null,3,4,null,5,null,4,2,6,null,3,4],kick:[0,6,8,14],snare:[4,12],fanfare:[77,81,84,89]},
  dance:{bpm:160,roots:[50,46,53,48],lead:[74,77,81,84,86,89],
    phrase:[0,2,3,2,1,2,4,2,0,2,3,5,4,2,1,2],kick:[0,4,8,12],snare:[4,12],fanfare:[74,81,86,93]},
  drums:{bpm:172,roots:[48,48,46,43],lead:[67,70,72,75,79],
    phrase:[0,null,null,1,2,null,2,null,0,null,3,null,4,3,null,2],kick:[0,3,8,10,14],snare:[4,7,12,15],fanfare:[72,79,84,87]}
};
function createScore(ctx,track){
  const score=scores[track]??scores.festival;
  const output=ctx.createGain();
  output.gain.value=.64;output.connect(ctx.destination);
  const noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.22),ctx.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;

  function voice(source,time,length,volume,filter){
    const env=ctx.createGain();
    env.gain.setValueAtTime(.0001,time);
    env.gain.exponentialRampToValueAtTime(volume,time+.006);
    env.gain.exponentialRampToValueAtTime(.0001,time+length);
    if(filter){source.connect(filter);filter.connect(env);}else{source.connect(env);}
    env.connect(output);source.start(time);source.stop(time+length);
    source.onended=()=>{source.disconnect();env.disconnect();if(filter)filter.disconnect();};
  }
  function tone(time,midi,length,volume,type="triangle"){
    const osc=ctx.createOscillator();osc.type=type;
    osc.frequency.value=440*2**((midi-69)/12);
    voice(osc,time,length,volume);
  }
  function drum(time,volume,high=false){
    const hit=ctx.createBufferSource();hit.buffer=noise;
    const filter=ctx.createBiquadFilter();filter.type="highpass";filter.frequency.value=high?6300:950;
    voice(hit,time,high?.05:.12,volume,filter);
  }
  function kick(time){
    const osc=ctx.createOscillator();
    osc.frequency.setValueAtTime(135,time);osc.frequency.exponentialRampToValueAtTime(46,time+.14);
    voice(osc,time,.18,.28);
  }
  function tom(time,hz){
    const osc=ctx.createOscillator();osc.type="triangle";
    osc.frequency.setValueAtTime(hz*1.8,time);osc.frequency.exponentialRampToValueAtTime(hz,time+.10);
    voice(osc,time,.21,.32);
  }
  function brass(time,note,length,level){
    const osc=ctx.createOscillator(),filter=ctx.createBiquadFilter();
    osc.type="sawtooth";osc.frequency.value=440*2**((note-69)/12);
    filter.type="lowpass";filter.frequency.setValueAtTime(2600,time);
    filter.frequency.exponentialRampToValueAtTime(1200,time+length);
    voice(osc,time,length,level,filter);
  }
  const sixteenth=60/score.bpm/4;
  function measure(time,step){
    const beat=step%16,bar=Math.floor(step/16)%4,root=score.roots[bar];
    if(score.kick.includes(beat))kick(time);
    if(score.snare.includes(beat))drum(time,.22);
    if(beat%2===0)drum(time,beat%4===2?.09:.05,true);
    if(beat%4===0||beat===10)tone(time,root-12,.19,.24);
    const degree=score.phrase[beat];
    if(degree!==null){
      const pitch=score.lead[degree]+(bar===3?-2:0);
      if(track==="festival")brass(time,pitch,.13,.12);
      else tone(time,pitch,sixteenth*.88,.105,track==="dance"?"square":"sawtooth");
    }
    if(track==="festival"&&[2,6,11,14].includes(beat)){
      for(const interval of score.chords)brass(time,root+interval,.14,.065);
    }else if(track==="dance"&&beat%4===2){
      tone(time,root+7,.14,.14,"sawtooth");
    }else if(track==="drums"&&[0,3,5,8,10,13,14].includes(beat)){
      tom(time,[88,116,147][beat%3]);
    }
  }
  let step=0,next=ctx.currentTime+.025;
  function pump(){
    next=Math.max(next,ctx.currentTime);
    while(next<ctx.currentTime+.15){
      measure(next,step);
      next+=sixteenth;step++;
    }
  }
  function drawCue(reveal){
    const start=reveal-2.3;
    // Shorten the drum spacing as the numbers roll.
    for(let t=0;t<2.26;t+=t<.8?.19:t<1.6?.115:.065){
      if(start+t>=ctx.currentTime)drum(start+t,.11+.085*t/2.3);
    }
    for(let i=0;i<12;i++){
      const time=start+i*(2.3/12);
      if(time<ctx.currentTime)continue;
      const note=score.fanfare[i%4]-12+Math.floor(i/4)*2;
      if(track==="drums")tom(time,85+i*9);
      else if(track==="festival")brass(time,note,.14,.16);
      else tone(time,note,.13,.14,"square");
      if(i%3===0)kick(time);
    }
    kick(reveal);
    for(const [i,note] of score.fanfare.entries())brass(reveal+i*.09,note,i===3?.62:.21,.17);
    for(const interval of [0,4,7])tone(reveal+.27,score.fanfare[0]-12+interval,.7,.10);
    next=reveal+1.05;step=0;
  }
  pump();
  const timer=setInterval(pump,65);
  return {ctx,drawCue,lastRound:null,disconnect:()=>{clearInterval(timer);output.disconnect();}};
}
function playDrawCue(round){
  const id=round.round+"-"+round.time;
  if(music.lastRound===id)return;
  music.lastRound=id;
  const remaining=Math.max(.015,(round.time+2300-Date.now())/1000);
  music.drawCue(music.ctx.currentTime+remaining);
}
async function toggleMusic(){
  const button=$("music");if(button.disabled)return;
  button.disabled=true;
  try{
    if(music){const score=music;music=null;score.disconnect();await score.ctx.close();}
    else{
      const ctx=new AudioContext();
      try{await ctx.resume();music=createScore(ctx,$("track").value);}catch(error){await ctx.close();throw error;}
      if(busy(state))playDrawCue(state.history.at(-1));
    }
  }finally{
    button.disabled=false;button.textContent="♫　背景音樂："+(music?"開":"關");
    button.setAttribute("aria-pressed",String(!!music));
  }
}
function switchTrack(){
  if(!music)return;
  const ctx=music.ctx;
  music.disconnect();music=createScore(ctx,$("track").value);
  if(busy(state))playDrawCue(state.history.at(-1));
}
function exportCsv(){
  download(Backup.csv(Backup.winnerRows(state)),"2026會員大會中獎紀錄.csv","text/csv;charset=utf-8");
}
// ---- 透明抽獎箱：號碼球物理模擬 ----
// idle：球靜置箱底偶爾輕跳；roll：箱底吹氣，球在箱內翻滾碰撞；settle：停止吹氣，球落回箱底。
const drum={ctx:null,w:0,h:0,balls:[],removed:[],labels:"",mode:"idle",running:false,last:0,nudge:0,poolKey:"",sample:[],time:0,blow:0,popping:"",popped:""};
const BALL_COLORS=[["#ffe39a","#d99a2b"],["#ff8f8f","#c22c3a"],["#fffaf0","#d8cbb0"],["#8fd9b4","#2c8a5d"],["#ffb3cf","#cf4f82"],["#9cc7ff","#3569c2"],["#ffc58a","#d96f1f"]];
function drumLabels(){
  const pool=state.pool??[],key=pool.length+"|"+(pool[0]??"")+"|"+(pool.at(-1)??"")+"|"+displayDigits();
  if(drum.poolKey!==key){
    drum.poolKey=key;
    const picks=pool.length<=36?pool.slice():Array.from({length:36},()=>pool[Math.floor(Math.random()*pool.length)]);
    const k=displayDigits();
    drum.sample=picks.map(c=>k?shown(c):String(c).replace(/^[A-Z]+/,"").replace(/^0+(?=\d)/,""));
  }
  return drum.sample.length?drum.sample:Array.from({length:30},(_,i)=>String(i+1));
}
function drumResize(){
  const c=$("drumCanvas"),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;
  const scale=Math.min(devicePixelRatio||1,2);c.width=Math.round(w*scale);c.height=Math.round(h*scale);
  drum.ctx=c.getContext("2d");drum.ctx.setTransform(scale,0,0,scale,0,0);
  const changed=Math.abs(drum.w-w)>2||Math.abs(drum.h-h)>2;drum.w=w;drum.h=h;
  if(changed){drum.labels="";drumLoad(projection?state.balls??[]:drumLabels());}
  drumDraw();
}
function drumLoad(labels){
  if(!drum.w||!labels.length)return;
  const key=labels.join(",");if(drum.labels===key)return;drum.labels=key;
  const r=Math.max(10,Math.min(drum.w/19,drum.h/6.2)),fit=Math.floor(drum.w*drum.h*.42/(Math.PI*r*r));
  drum.balls=labels.slice(0,Math.max(8,Math.min(labels.length,fit))).map((label,i)=>({
    x:r+Math.random()*(drum.w-2*r),y:drum.h-r-Math.random()*drum.h*.5,vx:0,vy:0,r:r*(.94+Math.random()*.12),
    label,color:BALL_COLORS[i%BALL_COLORS.length],angle:Math.random()*.6-.3,w:0,phase:Math.random()*6.3}));
  drum.removed=[];
  for(let i=0;i<120;i++)drumStep(1/60,true); // 先讓球堆在箱底
  drumDraw();drumStart();
}
function drumMode(mode){drum.mode=mode;$("drum").classList.toggle("rolling",drum.mode==="roll");drumStart();}
function drumStart(){if(!drum.running&&drum.ctx&&!document.hidden&&!$("drum").hidden){drum.running=true;drum.last=performance.now();requestAnimationFrame(drumFrame);}}
// 模擬吹氣式抽獎機：箱底中央向上吹氣，球在上方向兩側散開、沿兩側落下，再被吸回中央。
function drumStep(dt,quiet=false){
  const {w,h,balls}=drum,g=h*6.2,roll=drum.mode==="roll"&&!quiet;
  drum.time+=dt;const t=drum.time;
  drum.blow+=((roll?1:0)-drum.blow)*Math.min(1,dt*(roll?3.5:5)); // 吹氣漸強、漸弱
  const blow=quiet?0:drum.blow,active=blow>.02;
  if(drum.mode==="idle"&&!quiet){
    drum.nudge-=dt;
    if(drum.nudge<0){drum.nudge=1.1+Math.random()*1.8;const b=balls[Math.floor(Math.random()*balls.length)];
      if(b&&b.y>h-b.r*1.6){b.vy=-Math.sqrt(2*g*h*(.12+Math.random()*.12));b.vx+=(Math.random()-.5)*w*.25;}}
  }
  for(const b of balls){
    b.vy+=g*dt;
    if(active){
      const nx=(b.x-w/2)/(w*.3),jet=Math.exp(-nx*nx),side=Math.sign(b.x-w/2)||1;
      b.vy-=g*2.15*jet*(.3+.7*b.y/h)*blow*dt;                      // 中央氣流
      if(b.y<h*.45)b.vx+=side*g*.4*blow*dt;                          // 上方往兩側散開
      else b.vx-=side*g*.3*(1-jet)*blow*dt;                          // 下方被吸回中央
      b.vx+=Math.sin(t*2.3+b.phase)*g*.22*blow*dt;                   // 平滑的亂流
      b.vy+=Math.cos(t*1.9+b.phase*1.7)*g*.12*blow*dt;
    }
    const drag=active?.55:.25;b.vx-=b.vx*drag*dt;b.vy-=b.vy*drag*dt;
    b.x+=b.vx*dt;b.y+=b.vy*dt;
    const wall=active?.7:.45;let floor=false;
    if(b.x<b.r){b.x=b.r;b.vx=Math.abs(b.vx)*wall;}
    if(b.x>w-b.r){b.x=w-b.r;b.vx=-Math.abs(b.vx)*wall;}
    if(b.y<b.r){b.y=b.r;b.vy=Math.abs(b.vy)*wall;}
    if(b.y>h-b.r){b.y=h-b.r;b.vy=Math.abs(b.vy)<g*.03?0:-Math.abs(b.vy)*wall;floor=true;b.vx-=b.vx*3*dt;}
    // 貼地時滾動；在空中保持原本的轉速，慢慢衰減
    b.w+=((floor?b.vx/b.r:b.w)-b.w)*Math.min(1,dt*8);b.w-=b.w*.4*dt;b.angle+=b.w*dt;
    if(!active&&Math.abs(b.vx)+Math.abs(b.vy)<h*.2){b.angle=Math.atan2(Math.sin(b.angle),Math.cos(b.angle));b.angle*=Math.pow(.2,dt);b.w*=Math.pow(.2,dt);}
  }
  const rest=active?.86:.45;
  for(let i=0;i<balls.length;i++)for(let j=i+1;j<balls.length;j++){
    const a=balls[i],c=balls[j],dx=c.x-a.x,dy=c.y-a.y,min=a.r+c.r,d2=dx*dx+dy*dy;
    if(d2>=min*min||d2===0)continue;
    const d=Math.sqrt(d2),nx=dx/d,ny=dy/d,push=(min-d)/2;
    a.x-=nx*push;a.y-=ny*push;c.x+=nx*push;c.y+=ny*push;
    const rel=(c.vx-a.vx)*nx+(c.vy-a.vy)*ny;
    if(rel<0){const k=-(1+rest)*rel/2;a.vx-=k*nx;a.vy-=k*ny;c.vx+=k*nx;c.vy+=k*ny;
      const tang=(c.vx-a.vx)*-ny+(c.vy-a.vy)*nx;a.w+=tang/a.r*.15;c.w-=tang/c.r*.15;}
  }
}
// 揭曉：中獎號碼球從投球口彈出（最多 8 顆），箱內最靠近投球口的球同時被吸走。
function popBalls(r){
  const layer=$("popLayer"),glass=$("drumCanvas");
  const n=r.numbers.length,size=Math.max(54,Math.min(110,glass.clientWidth*.15));
  const leaving=drum.balls.slice().sort((a,b)=>Math.hypot(a.x-drum.w/2,a.y)-Math.hypot(b.x-drum.w/2,b.y)).slice(0,n);
  drum.balls=drum.balls.filter(b=>!leaving.includes(b));drum.removed.push(...leaving);
  const lift=Math.max(size*1.25,Math.min(glass.clientHeight*.55,size*2.2));
  const slot=$("drum").getBoundingClientRect(),board=$("fx").getBoundingClientRect();
  fxBurst(slot.left+slot.width/2-board.left,slot.top-board.top,40);
  const anims=r.numbers.map((code,i)=>{
    const ball=el("div","pop-ball");ball.style.width=ball.style.height=size+"px";ball.style.fontSize=Math.round(size*.62/Math.max(4,shown(code).length)*1.55)+"px";
    ball.append(el("span","",shown(code)));layer.append(ball);
    const dx=(i-(n-1)/2)*size*1.08,delay=i*110;
    return ball.animate([
      {transform:"translate(-50%,40%) scale(.35)",opacity:0},
      {transform:"translate(-50%,-10%) scale(.6)",opacity:1,offset:.12},
      {transform:`translate(calc(-50% + ${dx}px),${-lift}px) scale(1.12) rotate(${dx>0?8:-8}deg)`,offset:.5,easing:"cubic-bezier(.2,.8,.3,1)"},
      {transform:`translate(calc(-50% + ${dx}px),${-lift+size*.12}px) scale(1) rotate(0deg)`,offset:.68},
      {transform:`translate(calc(-50% + ${dx}px),${-lift+size*.12}px) scale(1)`,opacity:1,offset:.86},
      {transform:`translate(calc(-50% + ${dx*1.4}px),${-lift+size*.6}px) scale(1.25)`,opacity:0}
    ],{duration:1500,delay,easing:"ease-out",fill:"forwards"}).finished.then(()=>ball.remove(),()=>ball.remove());
  });
  return Promise.all(anims);
}
// 上一輪被吸走的球，在下一輪開始前從上方掉回箱內
function drumRefill(){
  if(!drum.removed.length)return;
  for(const b of drum.removed){b.x=drum.w*(.3+Math.random()*.4);b.y=b.r;b.vx=(Math.random()-.5)*drum.w*.6;b.vy=0;drum.balls.push(b);}
  drum.removed=[];drumStart();
}
function drumFrame(now){
  if(document.hidden||$("drum").hidden){drum.running=false;return;}
  const dt=Math.min(.033,(now-drum.last)/1000);drum.last=now;
  for(let i=0;i<4;i++)drumStep(dt/4);
  drumDraw();
  const moving=drum.balls.some(b=>Math.abs(b.vx)+Math.abs(b.vy)>4);
  if(drum.mode!=="settle"||moving||drum.blow>.02)requestAnimationFrame(drumFrame);else drum.running=false;
}
function drumDraw(){
  const ctx=drum.ctx;if(!ctx)return;
  ctx.clearRect(0,0,drum.w,drum.h);
  for(const b of drum.balls){
    ctx.save();ctx.translate(b.x,b.y);
    ctx.fillStyle="rgba(20,0,8,.25)";ctx.beginPath();ctx.ellipse(b.r*.12,b.r*.22,b.r*.98,b.r*.9,0,0,6.283);ctx.fill();
    const grad=ctx.createRadialGradient(-b.r*.35,-b.r*.4,b.r*.1,0,0,b.r);
    grad.addColorStop(0,"#ffffff");grad.addColorStop(.25,b.color[0]);grad.addColorStop(1,b.color[1]);
    ctx.fillStyle=grad;ctx.beginPath();ctx.arc(0,0,b.r,0,6.283);ctx.fill();
    ctx.rotate(b.angle);
    ctx.fillStyle="rgba(255,255,255,.93)";ctx.beginPath();ctx.arc(0,0,b.r*.56,0,6.283);ctx.fill();
    const size=b.r*(b.label.length>3?.5:b.label.length>2?.62:.78);
    ctx.fillStyle="#4a1426";ctx.font="700 "+size+"px Georgia,serif";ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillText(b.label,0,size*.06);
    ctx.restore();
    ctx.fillStyle="rgba(255,255,255,.55)";ctx.beginPath();ctx.ellipse(b.x-b.r*.38,b.y-b.r*.45,b.r*.22,b.r*.12,-.6,0,6.283);ctx.fill();
  }
}
// ---- 舞台特效：飄浮金光與揭曉時的花瓣 ----
const fx={ctx:null,w:0,h:0,motes:[],petals:[],sparks:[],running:false,last:0,celebrated:""};
function fxResize(){
  const c=$("fx"),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;
  const scale=Math.min(devicePixelRatio||1,1.5);c.width=Math.round(w*scale);c.height=Math.round(h*scale);
  fx.ctx=c.getContext("2d");fx.ctx.setTransform(scale,0,0,scale,0,0);fx.w=w;fx.h=h;
  const want=reduced?0:Math.min(90,Math.round(w*h/12000));
  while(fx.motes.length<want)fx.motes.push(newMote(true));
  fx.motes.length=want;fxStart();
}
function newMote(anywhere){
  return {x:Math.random()*fx.w,y:anywhere?Math.random()*fx.h:fx.h+10,r:.6+Math.random()*1.8,v:8+Math.random()*18,
    sway:6+Math.random()*16,phase:Math.random()*6.3,a:.25+Math.random()*.5};
}
function celebrate(r){
  const id=r.round+"-"+r.time;
  if(reduced||fx.celebrated===id||!fx.w)return;
  fx.celebrated=id;
  const colors=["#ffd27a","#ffe7b0","#f7a8b8","#ffc6d0","#fff3d6","#f0b45a"];
  const count=Math.round(Math.min(170,fx.w/7)*(r.numbers.length>8?.35:1)); // 號碼多時減少花瓣，避免遮住號碼
  for(let i=0;i<count;i++)fx.petals.push({x:Math.random()*fx.w,y:-20-Math.random()*fx.h*.5,vy:55+Math.random()*90,vx:-20+Math.random()*40,
    size:6+Math.random()*8,rot:Math.random()*6.3,vr:-3+Math.random()*6,flip:Math.random()*6.3,vf:3+Math.random()*4,
    sway:20+Math.random()*40,phase:Math.random()*6.3,color:colors[i%colors.length]});
  const cx=fx.w/2,cy=fx.h*.45;
  for(let i=0;i<70;i++){const a=Math.random()*Math.PI*2,sp=120+Math.random()*320;
    fx.sparks.push({x:cx,y:cy,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-60,life:0,max:.9+Math.random()*.7});}
  fxStart();
}
function fxBurst(x,y,count){
  if(reduced||!fx.w)return;
  for(let i=0;i<count;i++){const a=-Math.PI/2+(Math.random()-.5)*2.2,sp=140+Math.random()*260;
    fx.sparks.push({x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,life:0,max:.6+Math.random()*.6});}
  fxStart();
}
function fxStart(){if(!fx.running&&fx.ctx&&!document.hidden){fx.running=true;fx.last=performance.now();requestAnimationFrame(fxFrame);}}
function fxFrame(now){
  if(document.hidden){fx.running=false;return;}
  const dt=Math.min(.05,(now-fx.last)/1000),t=now/1000,ctx=fx.ctx;fx.last=now;
  ctx.clearRect(0,0,fx.w,fx.h);
  for(const m of fx.motes){
    m.y-=m.v*dt;if(m.y<-10)Object.assign(m,newMote(false));
    const x=m.x+Math.sin(t*.6+m.phase)*m.sway,tw=.6+.4*Math.sin(t*2+m.phase);
    ctx.fillStyle="rgba(255,214,150,"+(m.a*.25*tw)+")";ctx.beginPath();ctx.arc(x,m.y,m.r*3.2,0,6.283);ctx.fill();
    ctx.fillStyle="rgba(255,236,200,"+(m.a*tw)+")";ctx.beginPath();ctx.arc(x,m.y,m.r,0,6.283);ctx.fill();
  }
  fx.sparks=fx.sparks.filter(p=>(p.life+=dt)<p.max);
  for(const p of fx.sparks){
    p.vy+=260*dt;p.vx*=.985;p.x+=p.vx*dt;p.y+=p.vy*dt;
    const k=1-p.life/p.max;ctx.fillStyle="rgba(255,"+Math.round(200+40*k)+",140,"+k+")";
    ctx.beginPath();ctx.arc(p.x,p.y,1+2.2*k,0,6.283);ctx.fill();
  }
  fx.petals=fx.petals.filter(p=>p.y<fx.h+30);
  for(const p of fx.petals){
    p.y+=p.vy*dt;p.x+=p.vx*dt;p.rot+=p.vr*dt;p.flip+=p.vf*dt;
    ctx.save();ctx.translate(p.x+Math.sin(t*1.4+p.phase)*p.sway*.3,p.y);ctx.rotate(p.rot);ctx.scale(1,Math.cos(p.flip));
    ctx.fillStyle=p.color;ctx.globalAlpha=.9;ctx.beginPath();ctx.ellipse(0,0,p.size,p.size*.55,0,0,6.283);ctx.fill();
    ctx.globalAlpha=.35;ctx.fillStyle="#fff";ctx.beginPath();ctx.ellipse(-p.size*.25,-p.size*.12,p.size*.45,p.size*.18,0,0,6.283);ctx.fill();
    ctx.restore();
  }
  if(fx.motes.length||fx.petals.length||fx.sparks.length)requestAnimationFrame(fxFrame);else fx.running=false;
}
// ---- 匯入獎項清單 ----
async function importPrizeList(){
  const file=await pickFile($("prizeFile"));if(!file)return;
  let drafts;
  try{drafts=Backup.prizesFromRows(await Backup.readPrizeTable(new Uint8Array(await file.arrayBuffer()),file.name));}
  catch(err){note("無法匯入獎項："+err.message);return;}
  const total=drafts.reduce((a,d)=>a+d.qty,0),pending=drafts.filter(d=>!d.qty).length;
  $("importSummary").textContent="「"+file.name+"」共 "+drafts.length+" 個獎項、"+total.toLocaleString()+" 個名額"+(pending?"，其中 "+pending+" 項名額待確認":"")+"。";
  $("importPreview").replaceChildren(...drafts.slice(0,8).map(d=>el("li","",oneLine(d.name)+"｜"+oneLine(d.sponsor)+"｜"+(d.qty?d.qty+" "+d.unit:"名額待確認"))),...(drafts.length>8?[el("li","more","…還有 "+(drafts.length-8)+" 項")]:[]));
  const dialog=$("importDialog");dialog.returnValue="cancel";dialog.showModal();
  const choice=await new Promise(resolve=>dialog.addEventListener("close",()=>resolve(dialog.returnValue),{once:true}));
  if(choice!=="replace"&&choice!=="append")return;
  if(await change(s=>{revision(s);Lottery.importPrizes(s,drafts,choice==="replace");},"已匯入 "+drafts.length+" 個獎項。")){if(choice==="replace")draftClearPrizes();editRev=state.rev;editId=state.selected;loadSettings();}
}
function setup(){
  state=read();
  // 這台電腦存的是舊版帶入的總會預設資料：存回全空白，已連結雲端的話也一併更新雲端
  if(read.blanked&&!VIEWER&&!projection){read.blanked=false;try{store(state);}catch{}if(state.online.url&&state.online.token){setCloudMeta({dirty:true});setTimeout(()=>scheduleSync(),0);}}
  if(!projection){cleanStorage();if(STORE===localStorage&&localStorage.getItem(KEY)&&!/"img:/.test(localStorage.getItem(KEY))&&/"data:image\//.test(localStorage.getItem(KEY)))try{store(state);}catch{}}   // 舊版資料：圖片改為共用存放
  if(STAGE_PAGE&&!projection)document.body.classList.add("stage-page");
  if(BACKEND){document.body.classList.add("backend");show("settings");}
  if(projection){document.body.classList.add("projecting");$("fullscreen").hidden=false;document.title="千喜萬福｜現場投影";}
  document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>show(b.dataset.view));
  $("project").onclick=()=>{const url=new URL(location.href);url.searchParams.set("stage","1");projector=window.open(url,"blia_2026_stage");if(!projector)note("請允許此頁面開啟投影視窗。");};
  window.addEventListener("message",event=>{
    if(event.origin!==location.origin)return;
    if(projection && window.opener && event.source===window.opener && event.data?.type==="blia-stage-view"){
      state=event.data.snapshot;document.body.classList.toggle("viewer",!!state.locked);renderStage();
    }else if(!projection && projector && event.source===projector){
      if(event.data?.type==="blia-stage-ready")sendStage();
      if(event.data?.type==="blia-stage-draw"){
        const {rev,count,request}=event.data;
        let message="";
        if(VIEWER){   // 觀看模式不能從投影開獎：請在舞台頁輸入密碼
          message="這台設備是觀看模式，無法開獎。";
          if(!projector.closed)projector.postMessage({type:"blia-stage-ack",message,request},targetOrigin);
          return;
        }
        change(s=>{
          if(count!==Number($("batch").value))throw Error("本輪名額已更新，請確認後再按開獎。");
          Lottery.drawRound(s,rev,count);
        },null,error=>{message=error;note(error);}).then(()=>{
          sendStage();
          if(!projector.closed)projector.postMessage({type:"blia-stage-ack",message,request},targetOrigin);
        });
      }
    }else if(projection && event.source===window.opener && event.data?.type==="blia-stage-ack" && event.data.request===stageSending){
      clearTimeout(stageTimeout);stageSending=false;
      if(event.data.message)note(event.data.message);
    }
  });
  if(projection && window.opener)window.opener.postMessage({type:"blia-stage-ready"},location.protocol==="file:"?"*":location.origin);
  $("fullscreen").onclick=()=>document.documentElement.requestFullscreen().catch(()=>note("請使用瀏覽器的全螢幕功能。"));
  $("editPrize").onclick=()=>show("settings");$("music").onclick=()=>toggleMusic().catch(()=>note("無法播放音樂，請檢查瀏覽器音訊權限。"));
  $("batch").oninput=()=>{sendStage();if(state.display==="ready" && state.pool.length && state.selected>=0 && Lottery.remaining(state,state.selected)>0)$("stageStatus").textContent="準備開獎　·　本輪 "+$("batch").value+" 位";};
  $("draw").onclick=()=>{
    if(VIEWER)return;   // 觀看模式沒有開獎按鈕
    if(projection && window.opener){
      if(window.opener.closed){note("請回主控台重新開啟投影。");return;}
      if(stageSending)return;
      stageSending=crypto.randomUUID();
      window.opener.postMessage({type:"blia-stage-draw",request:stageSending,rev:state.rev,count:state.batch},targetOrigin);
      stageTimeout=setTimeout(()=>{stageSending=false;note("未收到主控台回應，請先核對中獎紀錄。");},5000);
    }else{
      const rev=state.rev,count=Number($("batch").value);
      change(s=>Lottery.drawRound(s,rev,count));
    }
  };
  $("logoFile").onchange=()=>chooseLogo($("logoFile").files[0]);
  $("prizeImageFile").onchange=()=>choosePrizeImage($("prizeImageFile").files[0]);
  $("removePrizeImage").onclick=()=>{prizeImageDraft="";showPrizeImage();draftSave("prize");};
  $("restoreLogo").onclick=()=>{logoSerial++;logoLoading=false;logoDraft="";$("logoFile").value="";setLogo($("logoPreview"),"");draftSave("brand");};
  $("brandForm").onsubmit=async e=>{
    e.preventDefault();
    if(logoLoading){note("Logo 載入中，請稍候再儲存。");return;}
    const title=$("brandTitle").value.trim(),event=$("brandEvent").value.trim();
    if(!title||!event){note("請填寫主標題與活動名稱。");return;}
    const brand={title,event,palette:$("palette").value,logo:logoDraft};
    if(await change(s=>{revision(s);s.brand=brand;},"已儲存主題與 Logo。")){editRev=state.rev;draftClear("brand");draftBase.brand=draftCapture("brand");draftMark("brand",false);}
  };
  $("addPrize").onclick=()=>{editId=-1;$("pick").value=-1;loadPrize();$("prizeName").focus();};
  $("deletePrize").onclick=async ()=>{
    const id=editId,p=state.prizes[id];if(!p)return;
    if(!confirm("刪除「"+oneLine(p.name)+"」？尚未開出的預留號碼將釋出，過往中獎紀錄會保留。"))return;
    if(await change(s=>{revision(s);Lottery.removePrize(s,id);},"已刪除獎項。")){draftClear("prize:"+id);editId=state.selected;loadSettings();}
  };
  $("numberDisplay").onchange=displayPreview;$("pool").addEventListener("input",displayPreview);
  $("poolForm").onsubmit=async e=>{e.preventDefault();if(await change(s=>{revision(s);Lottery.setPool(s,$("pool").value);Lottery.setNumberDisplay(s,$("numberDisplay").value);},"已儲存參加摸彩號碼與顯示方式。")){displayPreview();editRev=state.rev;draftClear("pool");draftBase.pool=draftCapture("pool");draftMark("pool",false);$("poolCount").textContent="已儲存 "+state.pool.length.toLocaleString()+" 個有效號碼";}};
  $("pick").onchange=()=>{editId=Number($("pick").value);loadPrize();};
  $("mode").onchange=showModeFields;
  $("track").onchange=switchTrack;
  $("generate").onclick=()=>{try{
    const existing=Lottery.parseNumbers($("queue").value), skip=new Set(existing),n=Number($("generateCount").value),qty=Number($("quantity").value);
    const awarded=editId<0?0:state.prizes[editId].qty-Lottery.remaining(state,editId);
    if(existing.length+n>qty-awarded)throw Error("預設個數超過剩餘名額。");
    const added=Lottery.sample(Lottery.available(state,editId).filter(v=>!skip.has(v)),n);
    $("queue").value=[...existing,...added].map(format).join(", ");draftSave("prize");note("已加入號碼，請按「儲存獎項設定」完成預留。");
  }catch(e){note(e.message);}};
  $("prizeForm").onsubmit=async e=>{
    e.preventDefault();
    const option=selectedMode(),ending=option==="ones"||option==="lastTwo";
    const draft={name:$("prizeName").value,sponsor:$("sponsor").value,qty:Number($("quantity").value),
      mode:ending?"ending":option,queueText:$("queue").value,endingText:$("endingDigits").value,digitPlace:ending?option:"ones",image:prizeImageDraft};
    const slot=draftSlot("prize");
    if(await change(s=>{revision(s);editId=Lottery.savePrize(s,editId,draft);},"已儲存獎項設定。")){draftClear(slot);loadSettings();}
  };
  $("historySearch").oninput=historyView;
  $("clearSearch").onclick=()=>{$("historySearch").value="";historyView();$("historySearch").focus();};
  $("export").onclick=exportCsv;
  $("reset").onclick=()=>{const rev=state.rev;if(prompt("確定清除全部中獎紀錄、領獎登記與預設號碼？請輸入「清除彩排」確認。")==="清除彩排")change(s=>{if(s.rev!==rev)throw Error("活動已更新，請重新確認再清除。");s.history=[];s.claims={};s.prizes.forEach(p=>p.queue=[]);s.display="ready";s.batch=1;},"已清除彩排紀錄、領獎登記與預設號碼。");};
  $("voidForm").onsubmit=async e=>{
    e.preventDefault();
    if(!$("voidInput").value.trim()){note("請輸入要作廢的摸彩號碼。");return;}
    const found=findCode($("voidInput").value,state.history.flatMap(r=>r.numbers));
    if(found.error){note(found.error);return;}
    if(!found.code){note("查無 "+$("voidInput").value.trim().toUpperCase()+" 的中獎紀錄。");return;}
    const ticket=found.code;
    if(await voidTicket(ticket))$("voidInput").value="";
  };
  $("claimForm").onsubmit=e=>{e.preventDefault();if($("quickClaim").checked)quickClaim();else{claimView();$("claimInput").select();}};
  $("quickClaim").checked=quickMode();
  $("quickClaim").onchange=()=>{try{localStorage.setItem(QUICK_KEY,$("quickClaim").checked?"1":"0");}catch{}$("claimInput").focus();};
  $("station").value=stationName();
  $("station").onchange=()=>{try{localStorage.setItem(STATION_KEY,$("station").value.trim());}catch{}};
  $("cloudFile").onclick=downloadCloudFile;$("cloudLink").onclick=copyCloudLink;$("stageLink").onclick=copyStageLink;
  $("stageOpen").onclick=()=>stageGate("open");$("stageReset").onclick=()=>stageGate("reset");$("stageClose").onclick=()=>stageGate("close");
  $("siteCloudLoad").onclick=()=>offerSiteCloud(true);siteCloud();
  $("onlineUrl").addEventListener("input",urlHint);
  $("onlineUrlFix").onclick=()=>{$("onlineUrl").value=siteCloudUrl;$("onlineUrl").dispatchEvent(new Event("input",{bubbles:true}));note("已改用網站登記的網址，請按「儲存並立即同步」。");};
  $("openStage").href="stage.html"+UNIT_QS;renderUnit();
  // 改了號碼就清掉上一筆的結果，避免按到別的號碼的「確認領取」
  $("claimInput").oninput=()=>{if(!$("claimInput").value.trim())claimView();else $("claimResult").replaceChildren();};
  $("exportBranch").onclick=()=>download(Backup.writeXlsx([{name:"依分會中獎名單",rows:Backup.branchRows(state),widths:[12,14,12,10,28,12,7,9]}]),"分會中獎名單_"+stamp()+".xlsx",XLSX_TYPE);
  $("importRoster").onclick=async ()=>{
    const file=await pickFile($("rosterFile"));if(!file)return;
    try{
      const people=Backup.rosterFromRows(await Backup.readTable(new Uint8Array(await file.arrayBuffer()),file.name));
      if(state.roster.length&&!confirm("以「"+file.name+"」的 "+people.length+" 人取代目前名單？"))return;
      if(await change(s=>Lottery.setRoster(s,people),"已匯入 "+people.length.toLocaleString()+" 人的參加名單。"))editRev=state.rev;
    }catch(err){note("無法匯入名單："+err.message);}
  };
  $("pickAuto").onclick=pickAutoBackup;
  $("version").textContent=APP_VERSION+(BUILD_ID==="dev"?"":"・"+BUILD_ID.slice(0,7));
  for(const form of Object.keys(DRAFT_FORMS))for(const type of ["input","change"])$(DRAFT_FORMS[form]).addEventListener(type,e=>{if(e.target.id!=="pick"&&e.target.type!=="file")draftSave(form);});
  window.addEventListener("beforeunload",e=>{if(!projection&&draftPending()){e.preventDefault();e.returnValue="";}});
  checkStorage();
  $("importPrizes").onclick=importPrizeList;
  $("exportPrizes").onclick=()=>download(Backup.prizeTemplate(state),"獎項清單_"+stamp()+".xlsx",XLSX_TYPE);
  $("exportBackup").onclick=()=>download(Backup.backupXlsx(state),"摸彩備份_"+stamp()+".xlsx",XLSX_TYPE);
  $("importBackup").onclick=async ()=>{
    const file=await pickFile($("backupFile"));if(!file)return;
    try{
      const data=await Backup.restoreXlsx(new Uint8Array(await file.arrayBuffer()));
      const rounds=data.history.length;
      if(!confirm("用「"+file.name+"」還原？\n備份內有 "+rounds+" 輪開獎紀錄。目前這台電腦上的活動資料會被完全取代。"))return;
      await change(s=>{const rev=s.rev;for(const k of Object.keys(s))delete s[k];Object.assign(s,withDefaults(data),{rev,display:"ready"});},"已從備份還原，共 "+rounds+" 輪開獎紀錄。");
      draftWrite({});loadSettings();
    }catch(err){note("無法還原："+err.message);}
  };
  $("cloudLoad").onclick=cloudReload;$("cloudOverwrite").onclick=cloudOverwrite;
  $("onlineForm").onsubmit=async e=>{
    e.preventDefault();
    const url=$("onlineUrl").value.trim(),token=$("onlineToken").value,info=$("onlineInfo").value.trim(),fullName=$("onlineFullName").checked;
    if(url&&!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)){note("請貼上 Google Apps Script 部署後的網址，結尾應為 /exec。");return;}
    if(url&&!token){note("請填寫上傳密碼。");return;}
    if(url&&(url!==state.online.url||token!==state.online.token)){
      // 換設備或第一次連結：先看雲端有沒有資料
      let cloud;
      try{cloud=await cloudPost(url,{action:"load",token});}catch(err){note("無法連線："+err.message);return;}
      if(cloud.conflict||!cloud.ok){note("無法連線。");return;}
      if(cloud.version&&cloud.state&&cloud.savedAt!==cloudMeta().savedAt){
        const empty=!state.history.length&&!state.pool.length&&!state.roster.length;
        const when=new Date(cloud.savedAt).toLocaleString("zh-TW",{hour12:false});
        if(empty||confirm("雲端已有 "+when+" 儲存的活動資料。\n按「確定」載入雲端資料（取代這台電腦的資料）；\n按「取消」改用這台電腦的資料覆蓋雲端。")){
          draftClear("online");await cloudApply(cloud,{url,token});return;}
        setCloudMeta({savedAt:cloud.savedAt});
      }
    }
    if(await change(s=>{revision(s);s.online={url,token,info,fullName};},url?"已儲存，正在同步。":"已關閉雲端保存與線上查詢。")){editRev=state.rev;draftClear("online");draftBase.online=draftCapture("online");draftMark("online",false);}
  };
  window.addEventListener("storage",e=>{if((e.key===KEY||e.key===null) && !(projection && window.opener)){try{state=read();render();}catch(err){note(err.message);}}});
  window.addEventListener("pageshow",()=>{try{state=read();render();if(projection&&window.opener)window.opener.postMessage({type:"blia-stage-ready"},location.protocol==="file:"?"*":location.origin);}catch(err){note(err.message);}});
  renderViewer();
  if(VIEWER){
    document.body.classList.add("viewer");viewerPoll();
    // 每 5～7 秒同步一次（錯開各設備的時間）；雲端忙碌或斷線時逐步放慢到 30 秒，減輕 Apps Script 負擔
    const next=()=>setTimeout(()=>viewerPoll().finally(next),viewer.error?Math.min(30000,5000*2**Math.min(viewer.fails,3)):5000+Math.random()*2000);next();
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)viewerPoll();});
  }
  if(!projection&&!VIEWER){loadAutoBackup();
    connectPreset().then(async done=>{
      // 舞台頁沒有取得開獎權：改回觀看模式
      if(STAGE_PAGE&&!state.online.url){setTimeout(()=>location.reload(),3000);return;}
      if(!done&&!state.online.url)done=await offerSiteCloud();if(!done){if(state.online.url)cloudCheck().then(()=>{if(!cloudMeta().tables&&sync.status!=="conflict")scheduleSync(1500);});else scheduleSync();}});
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)cloudCheck();});
    if(STAGE_PAGE){setInterval(stageKeyCheck,10000);setTimeout(stageKeyCheck,3000);}
    // 後台：在「活動設定」時每 10 秒更新舞台開獎權狀態
    if(BACKEND){setTimeout(()=>stageGate(),1500);setInterval(()=>{if(view==="settings"&&!document.hidden)stageGate();},10000);}
    // 不在兌獎頁時，每 30 秒取回其他櫃台的領獎紀錄，讓主控台的備份與統計也包含領獎資料
    setInterval(async ()=>{
      if(view==="claim"||document.hidden||pending||!sharedClaims()||busy(state))return;
      try{const res=await cloudPost(state.online.url,{action:"claims",token:state.online.token});if(res.claims)await applyClaims(res.claims);}catch{}
    },30000);}
  new ResizeObserver(fitNumbers).observe($("numbers"));
  new ResizeObserver(sideStage).observe(document.querySelector(".board"));
  document.fonts?.ready.then(fitSide);
  new ResizeObserver(flowerArt).observe($("art"));
  new ResizeObserver(fxResize).observe($("fx"));
  new ResizeObserver(drumResize).observe($("drumCanvas"));
  document.addEventListener("visibilitychange",drumStart);
  document.addEventListener("visibilitychange",fxStart);render();flowerArt();
}
// 網站版（GitHub Pages）：檢查網站上是否已有新版本。合併更新後，不必等瀏覽器的快取過期。
// 剛開啟頁面時發現新版就直接重新載入；使用中發現新版則在畫面上方提醒，由工作人員按「立即更新」。
let updateFound=false;
async function checkUpdate(atStart){
  if(projection||updateFound||BUILD_ID==="dev"||!/^https?:$/.test(location.protocol))return;
  try{
    const page=location.origin+location.pathname;
    const res=await fetch(page+"?update="+Date.now(),{cache:"no-store"});
    const id=res.ok&&(await res.text()).match(/const BUILD_ID="([0-9a-f]+)"/)?.[1];
    if(!id||id===BUILD_ID)return;
    updateFound=true;
    await fetch(page,{cache:"reload"}).catch(()=>{});   // 讓瀏覽器快取換成新版，重新載入時才會拿到新的
    // 每個新版本只自動重新載入一次，避免網站還沒更新完成時一直重新整理
    let tried="";try{tried=sessionStorage.getItem(KEY+".update")||"";sessionStorage.setItem(KEY+".update",id);}catch{}
    if(atStart&&tried!==id&&!pending&&!busy(state)){location.reload();return;}
    const bar=el("div","update-bar");bar.setAttribute("role","status");
    const go=el("button","","立即更新");go.onclick=()=>{if(pending||busy(state)){note("請等這一輪開獎完成後再更新。");return;}location.reload();};
    bar.append(el("span","","系統有新版本。資料都已保存，更新不會遺失。"),go);
    document.body.append(bar);
  }catch{}
}
if(!projection){
  setTimeout(()=>checkUpdate(true),1500);
  setInterval(()=>{if(!document.hidden)checkUpdate(false);},120000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)checkUpdate(false);});
}
try{setup();setTimeout(compactImages,800);}catch(e){$("draw").disabled=true;note("無法載入活動："+e.message);}
