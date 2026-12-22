/* 會員大會抽獎規則。抽獎及預留號碼共用同一個可用號碼池。 */
"use strict";
const Lottery = (() => {
  const catalog = [
    ["維剛","全聯 1,000 元禮券",100,"份","總額 100,000 元"],
    ["瑞珍","電視機",2,"台",""],
    ["游象進","日本品牌吸塵器",5,"台",""],
    ["洪慧珠","Panasonic 多功能鍋",30,"台",""],
    ["賴國津","益樂多水萃維生素 C",100,"盒",""],
    ["阿昭","iPad",5,"台",""],
    ["胡素華","益樂多藍莓穀物棒",100,"盒",""],
    ["周學文","伊威養生葡萄飲",300,"瓶",""],
    ["楊政達","現金贊助",0,"份","總額 80,000 元"],
    ["劉宗澧","益樂多奇亞籽紫薯穀物飲",100,"盒",""],
    ["黃明泰","現金贊助",0,"份","總額 100,000 元"],
    ["趙翠慧","iPhone 18 手機",2,"台",""],
    ["陳順章","現金贊助",0,"份","總額 100,000 元"],
    ["黃敏惠","全聯禮券",0,"份","總額 30,000 元"],
    ["朱唐妹","海能量水果清潔液＋環境清潔液禮盒",30,"份",""]
  ];
  const defaultBrand={title:"國際佛光會中華總會",event:"2026 會員大會",logo:"",palette:"blia"};
  // 新單位（網址有 ?unit=）從全空白開始：沒有獎項、號碼池與名單，標題請到活動設定修改
  const blankBrand={title:"摸彩活動",event:"請到活動設定修改活動名稱",logo:"",palette:"blia"};
  // 從沒動過的總會預設資料（舊版在新單位第一次開啟時會帶入），可安全換成全空白
  function untouchedDefault(s) {
    const b=s.brand||{};
    return !s.history?.length&&!s.pool?.length&&!s.roster?.length&&!b.logo&&b.title===defaultBrand.title&&b.event===defaultBrand.event
      &&s.prizes?.length===catalog.length&&s.prizes.every((p,i)=>p.name===catalog[i][1]&&p.sponsor===catalog[i][0]&&p.qty===catalog[i][2]&&!p.queue?.length&&!p.image);
  }
  function blankOut(s) { s.brand={...blankBrand};s.prizes=[];s.selected=0;s.batch=1;return s; }
  function initial(opt={}) {
    if(opt.blank)return {...initial(),brand:{...blankBrand},prizes:[]};
    return {brand:{...defaultBrand},version:1, rev:0, poolText:"", pool:[], selected:0, batch:1, history:[], display:"ready",
      roster:[], claims:{}, online:{url:"",token:""},
      prizes:catalog.map(([sponsor,name,qty,unit,note]) => ({sponsor,name,qty,unit,note,mode:"live",queue:[]}))};
  }
  function requireValue(ok, msg) { if (!ok) throw Error(msg); }
  // 會議編號＝英文字母開頭（可省略）＋數字，例如 TW00001、MY12、0027。
  // 同一開頭、數值相同的編號視為同一張券（TW27 與 TW00027 相同）。
  function parseCode(text) {
    const m=/^([A-Z]*)(\d{1,9})$/.exec(String(text??"").normalize("NFKC").trim().toUpperCase());
    return m?{prefix:m[1],digits:m[2],value:Number(m[2])}:null;
  }
  function key(code) {const c=parseCode(code);return c?c.prefix+":"+c.value:"";}
  function tail(code) {return parseCode(code)?.value??NaN;}
  function parseNumbers(text) {
    // 允許「TW00001 - TW00100」「TW00001至TW00100」等寫法。
    const tokens=String(text).normalize("NFKC").trim().toUpperCase()
      .replace(/\s*([-~～–—至到])\s*/gu,"-").split(/[\s,、，;；]+/u).filter(Boolean);
    const codes=[],seen=new Map();
    const add=code=>{const k=key(code);requireValue(!seen.has(k),"號碼重複："+(seen.get(k)===code?code:seen.get(k)+" 與 "+code));seen.set(k,code);codes.push(code);};
    for (const token of tokens) {
      const m=/^([A-Z]*)(\d{1,9})(?:-([A-Z]*)(\d{1,9}))?$/.exec(token);
      requireValue(m,"請使用會議編號、逗號或連續區間，例如 TW00001-TW00300, TW00305。");
      const prefix=m[1],start=Number(m[2]);
      requireValue(start>0,"號碼須大於 0："+token);
      if(m[4]===undefined){add(prefix+m[2]);continue;}
      requireValue(!m[3]||m[3]===prefix,"區間的起點與結尾須為相同開頭："+token);
      const end=Number(m[4]),width=m[2].length;
      requireValue(end>=start,"區間結尾須大於或等於起點："+token);
      requireValue(codes.length+end-start+1<=100000,"單場最多可設定 100,000 個號碼。");
      for(let n=start;n<=end;n++)add(prefix+String(n).padStart(width,"0"));
    }
    requireValue(codes.length<=100000,"單場最多可設定 100,000 個號碼。");
    return codes;
  }
  // 把輸入（可只打數字）對應到清單中的正式編號。找不到回傳 null；只打數字但有多種開頭符合時要求輸入完整編號。
  // 依號碼池的格式比對輸入。號碼池可以是含英文字母的會議編號（TW00027），也可以只用後幾碼（027）。
  // 輸入可以是完整會議編號或後幾碼：號碼池是後幾碼時，取輸入的末幾碼比對；輸入比號碼池短時，比對號碼的末幾碼。
  // strict（參與者查詢頁）：只輸入部分號碼時，必須只對得上一個號碼；工作人員頁面另外允許省略前面的 0（27 = TW00027）。
  function match(list,text,strict=false) {
    const c=parseCode(text);
    requireValue(c,"請輸入會議編號，例如 TW00027 或 27。");
    const codes=[...new Set(list)].map(code=>[code,parseCode(code)]).filter(x=>x[1]);
    const pick=(hits,partial=false)=>{
      requireValue(hits.length<=1,!partial?"有多個編號符合「"+String(text).trim()+"」："+hits.slice(0,5).map(h=>h[0]).join("、")+"，請輸入完整會議編號。"
        :"有 "+hits.length+" 個號碼的末 "+c.digits.length+" 碼都是 "+c.digits+"，請輸入摸彩券上完整的號碼。");
      return hits[0]?.[0]??null;};
    const tailOf=([,d])=>!d.prefix&&c.digits.length>d.digits.length&&c.digits.endsWith(d.digits); // 號碼池為後幾碼、輸入較長
    const shortOf=([,d])=>c.digits.length<d.digits.length&&d.digits.endsWith(c.digits);             // 輸入只有末幾碼
    if(c.prefix){
      const exact=codes.filter(([,d])=>d.prefix===c.prefix&&d.value===c.value);
      return pick(exact.length?exact:codes.filter(tailOf));
    }
    if(strict){
      const full=codes.filter(x=>x[1].digits.length<=c.digits.length&&(x[1].prefix?x[1].value===c.value:x[1].digits===c.digits||tailOf(x)));
      return full.length?pick(full):pick(codes.filter(shortOf),true);
    }
    const same=codes.filter(([,d])=>d.value===c.value);
    if(same.length)return pick(same);
    const tails=codes.filter(tailOf);
    return pick(tails.length?tails:codes.filter(shortOf));
  }
  function resolve(list,text) {return match(list,text,false);}
  function canonical(s,codes) {
    const byKey=new Map(s.pool.map(c=>[key(c),c]));
    return codes.map(c=>byKey.get(key(c))??c);
  }
  // 作廢的號碼仍留在紀錄中，因此整場不能再中獎，但不佔用獎項名額。
  function used(s) {return new Set(s.history.flatMap(r=>r.numbers));}
  function voidedIn(r) {return r.voided??[];}
  function awardedIn(r) {const v=voidedIn(r);return r.numbers.length-v.length;}
  function remaining(s,id) {return s.prizes[id].qty - s.history.filter(r=>r.id===id).reduce((a,r)=>a+awardedIn(r),0);}
  function available(s,except=-1) {
    const excluded=used(s);
    s.prizes.forEach((p,i)=>{if(i!==except)p.queue.forEach(n=>excluded.add(n));});
    return s.pool.filter(n=>!excluded.has(n));
  }
  function randomBelow(n) {
    const word=new Uint32Array(1), limit=0x100000000-(0x100000000%n);
    do { crypto.getRandomValues(word); } while(word[0]>=limit);
    return word[0]%n;
  }
  function sample(list,count) {
    requireValue(Number.isSafeInteger(count)&&count>0&&count<=list.length,"可抽號碼不足，請檢查號碼池、預留號碼與本輪名額。");
    const pool=list.slice();
    for(let i=0;i<count;i++){const j=i+randomBelow(pool.length-i);[pool[i],pool[j]]=[pool[j],pool[i]];}
    return pool.slice(0,count);
  }
  function setPool(s,text) {
    const pool=parseNumbers(text), allowed=new Set(pool);
    requireValue(pool.length,"請先輸入本次參加摸彩的號碼。");
    const protectedNumbers=[...used(s),...s.prizes.flatMap(p=>p.queue)];
    requireValue(protectedNumbers.every(n=>allowed.has(n)),"號碼池須保留已中獎及已預留的號碼。");
    s.pool=pool;s.poolText=text.trim();s.display="ready";
  }
  // 舞台與開獎紀錄的號碼顯示方式：只顯示後幾碼（不含英文字母）。
  // mode："auto"（預設，取最少且不會重複的位數）、"full"（完整會議編號）或 "3"～"6"（固定後幾碼）。
  function suffixUnique(pool,k) {
    const seen=new Set();
    for(const code of pool){const c=parseCode(code);if(!c)return false;const t=c.digits.padStart(k,"0").slice(-k);if(seen.has(t))return false;seen.add(t);}
    return true;
  }
  function displayDigits(pool,mode="auto") {
    if(!pool?.length||mode==="full")return 0;
    if(mode&&mode!=="auto"){const k=Number(mode);return suffixUnique(pool,k)?k:0;}
    const width=Math.max(...pool.map(c=>parseCode(c)?.digits.length??0));
    for(let k=1;k<=width;k++)if(suffixUnique(pool,k))return k;
    return 0;
  }
  function showCode(code,k) {
    const c=k?parseCode(code):null;
    return c?c.digits.padStart(k,"0").slice(-k):String(code);
  }
  function setNumberDisplay(s,mode) {
    requireValue(["auto","full","3","4","5","6"].includes(mode),"請選擇號碼顯示方式。");
    if(mode!=="auto"&&mode!=="full")requireValue(suffixUnique(s.pool,Number(mode)),"只顯示後 "+mode+" 碼時，有號碼會重複，請選擇更多位數或「自動」。");
    s.numberDisplay=mode;
  }
  function parseEndings(text,digitPlace) {
    const parts=String(text??"").normalize("NFKC").trim().split(/[\s,、;]+/u).filter(Boolean);
    const two=digitPlace==="lastTwo";
    const pattern=two?/^\d{2}$/:/^\d$/;
    requireValue(parts.length && parts.every(part=>pattern.test(part)),
      two?"末兩碼請填 00 至 99，例如 07、89。":"末一碼請填 0 至 9，例如 1、5、0。");
    return [...new Set(parts.map(Number))];
  }
  function configure(s,id,draft) {
    const p=s.prizes[id], awarded=p.qty-remaining(s,id);
    // 名稱可以換行（抽獎舞台照樣換行）：去掉每行前後空白與空行
    const clean=t=>String(t||"").replace(/\r/g,"").split("\n").map(x=>x.trim()).filter(Boolean).join("\n");
    draft={...draft,name:clean(draft.name),sponsor:clean(draft.sponsor)};
    requireValue(draft.name && draft.sponsor,"請填寫獎品及贊助者名稱。");
    requireValue(Number.isSafeInteger(draft.qty)&&draft.qty>=awarded&&draft.qty>=0&&draft.qty<=100000,"請確認總名額，不能少於已抽出的名額。");
    const queue=draft.mode==="preset"?canonical(s,parseNumbers(draft.queueText)):[];
    requireValue(queue.length<=draft.qty-awarded,"預設號碼數量超過剩餘獎項名額。");
    const free=new Set(available(s,id));
    requireValue(queue.every(n=>free.has(n)),"預設號碼須在有效號碼池內，且不能已中獎或被其他獎項預留。");
    const digitPlace=draft.digitPlace??"ones";
    requireValue(digitPlace==="ones"||digitPlace==="lastTwo","請選擇末一碼或末兩碼。");
    const endings=draft.mode==="ending"?parseEndings(draft.endingText,digitPlace):[];
    Object.assign(p,{name:draft.name.trim(),sponsor:draft.sponsor.trim(),qty:draft.qty,mode:draft.mode,queue,endings});
    if(draft.image!==undefined){if(draft.image)p.image=draft.image;else delete p.image;}
    if(draft.mode==="ending")p.digitPlace=digitPlace;
    s.display="ready";
  }
  function draw(s,now=Date.now()) {
    const id=s.selected,p=s.prizes[id],count=s.batch;
    requireValue(p && !p.deleted,"請先新增並選擇獎項。");
    requireValue(s.pool.length,"請先在「活動設定」儲存參加摸彩的號碼。");
    requireValue(Number.isInteger(count)&&count>=1&&count<=remaining(s,id),"本輪名額超過可抽份數，請調整名額或選擇其他獎項。");
    let numbers;
    if(p.mode==="preset"){
      requireValue(p.queue.length>=count,"本獎項預設號碼不足，請至活動設定補齊或調整本輪名額。");
      numbers=p.queue.slice(0,count);
      const free=new Set(available(s,id));
      requireValue(new Set(numbers).size===count && numbers.every(n=>free.has(n)),
        "預設號碼中有重複或已無法抽出的券號，請回活動設定修正。");
      p.queue.splice(0,count);
    } else {
      let candidates=available(s);
      if(p.mode==="ending"){
        const endings=new Set(p.endings);
        requireValue(p.digitPlace!=="tens","此獎項先前使用十位數規則。請到活動設定填寫要比對的末兩碼，再儲存獎項。");
        const modulus=p.digitPlace==="lastTwo"?100:10;
        candidates=candidates.filter(n=>endings.has(tail(n)%modulus));
        requireValue(candidates.length>=count,"符合尾數規則且可抽的號碼剩 "+candidates.length+" 個，本輪需要 "+count+" 個。請調整名額或尾數。");
      }
      numbers=sample(candidates,count);
    }
    const r={id,name:p.name,sponsor:p.sponsor,mode:p.mode,numbers,time:now,round:s.history.length+1};
    if(s.redrawOf)r.replaces=s.redrawOf;
    if(p.mode==="ending"){
      r.endings=[...p.endings];
      r.digitPlace=p.digitPlace??"ones";
    }
    s.history.push(r);s.display="result";return r;
  }
  function activeIds(s) {
    return s.prizes.flatMap((p,id)=>p.deleted ? [] : [id]);
  }
  function savePrize(s,id,draft) {
    if(id!==-1) {
      requireValue(s.prizes[id] && !s.prizes[id].deleted,"此獎項已刪除。");
      configure(s,id,draft);
      return id;
    }
    const next=s.prizes.length;
    const prizes=[...s.prizes,{qty:0,queue:[],unit:"份",note:""}];
    configure({...s,prizes},next,draft);
    s.prizes=prizes;
    if(s.selected<0)s.selected=next;
    s.display="ready";
    return next;
  }
  function removePrize(s,id) {
    const p=s.prizes[id];
    requireValue(p && !p.deleted,"此獎項已刪除。");
    // Keep the historical index stable, including after new prizes are added.
    p.deleted=true;
    p.queue=[];
    if(s.selected===id) {
      s.selected=activeIds(s)[0]??-1;
      s.batch=1;
    }
    s.display="ready";
  }
  function drawRound(s,rev,count,now=Date.now()) {
    requireValue(s.rev===rev,"場次已更新，請確認目前獎項後再開獎。");
    requireValue(Number.isSafeInteger(count)&&count>0,"請在主控台填寫本輪名額。");
    const next={...s,batch:count};
    const result=draw(next,now);
    s.batch=count;
    s.display=next.display;
    return result;
  }
  // 找出某張券目前有效的中獎紀錄；作廢的券回傳 {voided:true}。
  function lookup(s,ticket) {
    for(const r of s.history){
      if(!r.numbers.includes(ticket))continue;
      return voidedIn(r).includes(ticket)?{round:r,voided:true}:{round:r,voided:false};
    }
    return null;
  }
  function winners(s) {
    return s.history.flatMap(r=>r.numbers.filter(n=>!voidedIn(r).includes(n)).map(n=>({number:n,round:r})));
  }
  // 中獎人未到場：作廢該號碼並立即補抽同一獎項。預設號碼獎項須由工作人員指定補上的號碼。
  function voidAndRedraw(s,ticket,replacement,now=Date.now()) {
    const hit=lookup(s,ticket);
    requireValue(hit,"此號碼沒有中獎紀錄。");
    requireValue(!hit.voided,"此號碼已作廢。");
    requireValue(!(s.claims??{})[ticket],"此號碼已領獎，不能作廢。請先取消領取。");
    const r=hit.round,id=r.id,p=s.prizes[id];
    requireValue(p && !p.deleted,"此獎項已刪除，無法補抽。");
    let pick=null;
    if(p.mode==="preset"){
      const picks=canonical(s,parseNumbers(String(replacement??"")));
      requireValue(picks.length===1,"請輸入一個補上的號碼。");
      requireValue(new Set(available(s,id)).has(picks[0]),"補上的號碼須在號碼池內，且未中獎、未作廢、未被其他獎項預留。");
      pick=picks[0];
    }
    // 以副本試抽，失敗時原資料完全不變。
    const history=s.history.map(h=>h===r?{...h,voided:[...voidedIn(h),ticket]}:h);
    const prizes=s.prizes.map((q,i)=>i===id&&pick!==null?{...q,queue:[pick]}:q);
    const temp={...s,history,prizes,selected:id,batch:1,redrawOf:ticket};
    const result=draw(temp,now);
    if(pick!==null)p.queue=p.queue.filter(q=>q!==pick);
    s.history=history;s.selected=id;s.batch=1;s.display=temp.display;
    return result;
  }
  function claim(s,ticket,now=Date.now(),station="") {
    const hit=lookup(s,ticket);
    requireValue(hit && !hit.voided,"此號碼沒有有效的中獎紀錄。");
    s.claims=s.claims??{};s.claimFrom=s.claimFrom??{};
    requireValue(!s.claims[ticket],"此號碼已領取過獎品。");
    s.claims[ticket]=now;
    if(station)s.claimFrom[ticket]=station;
  }
  function unclaim(s,ticket) {
    requireValue((s.claims??{})[ticket],"此號碼尚未領取。");
    delete s.claims[ticket];
    if(s.claimFrom)delete s.claimFrom[ticket];
  }
  // 多台兌獎電腦：雲端的領獎紀錄以每個號碼最後一筆為準（{號碼:[時間, 櫃台]} 表示已領，null 表示已取消）。
  function mergeClaims(s,log) {
    s.claims=s.claims??{};s.claimFrom=s.claimFrom??{};
    for(const [code,entry] of Object.entries(log??{})){
      if(entry){s.claims[code]=entry[0];if(entry[1])s.claimFrom[code]=entry[1];}
      else{delete s.claims[code];delete s.claimFrom[code];}
    }
  }
  function setRoster(s,people) {
    const seen=new Set();
    for(const p of people){
      requireValue(parseCode(p.number)&&tail(p.number)>0,"名單中有無效的會議編號："+p.number);
      requireValue(!seen.has(key(p.number)),"名單中的會議編號重複："+p.number);
      seen.add(key(p.number));
    }
    s.roster=people.map(({number,name,district,branch})=>({number:canonical(s,[String(number).toUpperCase()])[0],name,district,branch}));
  }
  // 匯入獎項清單。replace 為 true 時先刪除現有獎項（已開出的中獎紀錄保留，未開出的預留號碼釋出）。
  function importPrizes(s,drafts,replace) {
    requireValue(drafts.length,"清單中沒有獎項。");
    const work={...s,prizes:s.prizes.map(p=>({...p,queue:[...(p.queue??[])]}))};
    if(replace)for(const id of activeIds(work))removePrize(work,id);
    work.selected=replace?-1:work.selected;
    const ids=drafts.map(d=>{
      try{
        const id=savePrize(work,-1,d);
        Object.assign(work.prizes[id],{unit:d.unit||"份",note:d.note??""});
        return id;
      }catch(e){throw Error((d.line?"第 "+d.line+" 列「"+(d.name||"未命名")+"」：":"")+e.message);}
    });
    s.prizes=work.prizes;s.selected=replace?ids[0]:(s.selected>=0?s.selected:ids[0]);s.batch=1;s.display="ready";
    return ids;
  }
  function person(s,code) {const k=key(code);return (s.roster??[]).find(p=>key(p.number)===k)??null;}
  // 舊版資料以純數字儲存，轉為字串編號。
  function migrate(s) {
    if(!s.pool.some(n=>typeof n==="number"))return s;
    const str=n=>typeof n==="number"?String(n):n;
    s.pool=s.pool.map(str);
    s.history.forEach(r=>{r.numbers=r.numbers.map(str);if(r.voided)r.voided=r.voided.map(str);if(r.replaces!==undefined)r.replaces=str(r.replaces);});
    s.prizes.forEach(p=>p.queue=(p.queue??[]).map(str));
    (s.roster??[]).forEach(p=>p.number=str(p.number));
    return s;
  }
  return {defaultBrand,initial,untouchedDefault,blankOut,parseNumbers,remaining,available,sample,setPool,configure,draw,
    activeIds,savePrize,removePrize,drawRound,lookup,winners,voidAndRedraw,claim,unclaim,setRoster,awardedIn,
    parseCode,key,resolve,match,person,migrate,importPrizes,mergeClaims,displayDigits,showCode,setNumberDisplay};
})();
if (typeof module!=="undefined") module.exports=Lottery;
