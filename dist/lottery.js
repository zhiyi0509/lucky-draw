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
  const defaultBrand={title:"國際佛光會中華總會",event:"2026 會員大會",logo:"",palette:"plum"};
  function initial() {
    return {brand:{...defaultBrand},version:1, rev:0, poolText:"", pool:[], selected:0, batch:1, history:[], display:"ready",
      roster:[], claims:{}, online:{url:"",token:""},
      prizes:catalog.map(([sponsor,name,qty,unit,note]) => ({sponsor,name,qty,unit,note,mode:"live",queue:[]}))};
  }
  function requireValue(ok, msg) { if (!ok) throw Error(msg); }
  function parseNumbers(text) {
    const tokens=text.normalize("NFKC").trim().split(/[\s,、，;；]+/u).filter(Boolean);
    const seen=new Set();
    for (const token of tokens) {
      const m=/^(\d{1,6})(?:[-~～–](\d{1,6}))?$/.exec(token);
      requireValue(m,"請使用數字、逗號或連續區間，例如 1-300, 305。");
      const start=Number(m[1]), end=Number(m[2] ?? m[1]);
      requireValue(start>0 && end>=start,"號碼須為 1 至 999999，區間結尾須大於或等於起點。");
      requireValue(seen.size+end-start+1<=100000,"單場最多可設定 100,000 個號碼。");
      for(let n=start;n<=end;n++){requireValue(!seen.has(n),"號碼重複："+n);seen.add(n);}
    }
    return [...seen];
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
    requireValue(draft.name.trim() && draft.sponsor.trim(),"請填寫獎品及贊助者名稱。");
    requireValue(Number.isSafeInteger(draft.qty)&&draft.qty>=awarded&&draft.qty>=0&&draft.qty<=100000,"請確認總名額，不能少於已抽出的名額。");
    const queue=draft.mode==="preset"?parseNumbers(draft.queueText):[];
    requireValue(queue.length<=draft.qty-awarded,"預設號碼數量超過剩餘獎項名額。");
    const free=new Set(available(s,id));
    requireValue(queue.every(n=>free.has(n)),"預設號碼須在有效號碼池內，且不能已中獎或被其他獎項預留。");
    const digitPlace=draft.digitPlace??"ones";
    requireValue(digitPlace==="ones"||digitPlace==="lastTwo","請選擇末一碼或末兩碼。");
    const endings=draft.mode==="ending"?parseEndings(draft.endingText,digitPlace):[];
    Object.assign(p,{name:draft.name.trim(),sponsor:draft.sponsor.trim(),qty:draft.qty,mode:draft.mode,queue,endings});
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
        candidates=candidates.filter(n=>endings.has(n%modulus));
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
      const picks=parseNumbers(String(replacement??""));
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
  function claim(s,ticket,now=Date.now()) {
    const hit=lookup(s,ticket);
    requireValue(hit && !hit.voided,"此號碼沒有有效的中獎紀錄。");
    s.claims=s.claims??{};
    requireValue(!s.claims[ticket],"此號碼已領取過獎品。");
    s.claims[ticket]=now;
  }
  function unclaim(s,ticket) {
    requireValue((s.claims??{})[ticket],"此號碼尚未領取。");
    delete s.claims[ticket];
  }
  function setRoster(s,people) {
    const seen=new Set();
    for(const p of people){
      requireValue(Number.isSafeInteger(p.number)&&p.number>0&&p.number<=999999,"名單中有無效的抽獎號碼。");
      requireValue(!seen.has(p.number),"名單中的抽獎號碼重複："+p.number);
      seen.add(p.number);
    }
    s.roster=people.map(({number,name,district,branch})=>({number,name,district,branch}));
  }
  return {defaultBrand,initial,parseNumbers,remaining,available,sample,setPool,configure,draw,
    activeIds,savePrize,removePrize,drawRound,lookup,winners,voidAndRedraw,claim,unclaim,setRoster,awardedIn};
})();
if (typeof module!=="undefined") module.exports=Lottery;
