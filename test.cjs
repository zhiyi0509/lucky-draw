"use strict";
const assert=require("node:assert/strict");
const test=require("node:test");
const L=require("./dist/lottery.js");
const B=require("./dist/backup.js");
function setup(){const s=L.initial();L.setPool(s,"1-1000");return s;}
function preset(s,id,text){const p=s.prizes[id];L.configure(s,id,{...p,mode:"preset",queueText:text});}
test("15 筆贊助，已知名額 774，四筆待分配",()=>{
 const s=L.initial();assert.equal(s.prizes.length,15);assert.deepEqual(s.prizes.flatMap((p,i)=>p.qty===0?[i+1]:[]),[9,11,13,14]);assert.equal(s.prizes.reduce((n,p)=>n+p.qty,0),774);
});
test("新單位從全空白開始",()=>{
 const s=L.initial({blank:true});assert.equal(s.prizes.length,0);assert.equal(s.pool.length,0);assert.equal(s.roster.length,0);assert.equal(s.history.length,0);assert.notEqual(s.brand.title,L.defaultBrand.title);
 L.setPool(s,"1-10");assert.throws(()=>L.draw(s));
});
test("舊版帶入的總會預設資料可換成全空白；動過就不換",()=>{
 const s=L.initial();assert.ok(L.untouchedDefault(s));L.blankOut(s);assert.equal(s.prizes.length,0);assert.ok(!L.untouchedDefault(s));
 const t=L.initial();t.brand.title="佛光道場";assert.ok(!L.untouchedDefault(t));
 const u=L.initial();L.setPool(u,"1-5");assert.ok(!L.untouchedDefault(u));
 const v=L.initial();v.prizes[0].name="腳踏車";assert.ok(!L.untouchedDefault(v));
});
test("解析非連號、全形數字、前置零與重疊區間",()=>{
 assert.deepEqual(L.parseNumbers("０００１-003、8, 11"),["0001","0002","0003","8","11"]);
 for(const value of ["0","3-1","1-3,2","1.5","1-100001","TW1-MY3","TW01,tw1","T-W1"])assert.throws(()=>L.parseNumbers(value));
});
test("跨獎項預留、同獎項順序揭曉、重新載入後續抽",()=>{
 const s=setup();preset(s,1,"0017,23");s.batch=100;
 assert.ok(L.draw(s).numbers.every(n=>n!=="17"&&n!=="23"));
 const restored=JSON.parse(JSON.stringify(s));restored.selected=1;restored.batch=1;
 assert.deepEqual(L.draw(restored).numbers.map(Number),[17]);assert.deepEqual(L.draw(restored).numbers.map(Number),[23]);assert.throws(()=>L.draw(restored));assert.equal(L.remaining(restored,1),0);
});
test("重複、越界、撤掉預留號、預設不足均阻擋",()=>{
 const s=setup();preset(s,1,"18");s.selected=1;s.batch=2;
 assert.throws(()=>L.draw(s));assert.deepEqual(s.prizes[1].queue,["18"]);assert.equal(s.history.length,0);
 assert.throws(()=>preset(s,2,"18"));assert.throws(()=>preset(s,2,"1001"));assert.throws(()=>L.setPool(s,"1-10"));
});
test("釋出預留、已中獎與名額不可回溯、待確認獎不可抽",()=>{
 const s=setup();preset(s,1,"3");L.configure(s,1,{...s.prizes[1],mode:"live",queueText:""});preset(s,2,"3");
 s.selected=2;assert.deepEqual(L.draw(s).numbers.map(Number),[3]);assert.throws(()=>preset(s,1,"3"));assert.throws(()=>L.configure(s,2,{...s.prizes[2],qty:0,queueText:""}));s.selected=8;assert.throws(()=>L.draw(s));
});
test("批次抽完 774 份後全場號碼唯一、庫存歸零",()=>{
 const s=setup();L.setPool(s,"1-774");
 for(const [id,p] of s.prizes.entries()){if(p.qty){s.selected=id;s.batch=p.qty;L.draw(s);assert.equal(L.remaining(s,id),0);}}
 assert.equal(L.available(s).length,0);assert.equal(new Set(s.history.flatMap(r=>r.numbers)).size,774);
});
test("號碼不足、空號碼池、無效批次、隨機預設無重號",()=>{
 const s=L.initial();assert.throws(()=>L.draw(s));L.setPool(s,"1-3");s.batch=4;assert.throws(()=>L.draw(s));assert.throws(()=>L.setPool(s,""));
 for(const n of [0,-1,1.5]){s.batch=n;assert.throws(()=>L.draw(s));}
 const a=L.sample(s.pool,3);assert.equal(new Set(a).size,3);preset(s,0,a.join(","));s.batch=3;assert.deepEqual(L.draw(s).numbers,a);
});

test("新增與刪除獎項不改變歷史歸屬，未使用的預留號可以再抽",()=>{
 const s=setup();preset(s,1,"17,18");s.selected=1;L.draw(s);
 L.removePrize(s,1);
 assert.ok(!L.activeIds(s).includes(1));assert.ok(L.available(s).includes("18"));assert.ok(!L.available(s).includes("17"));
 const id=L.savePrize(s,-1,{name:"新獎項",sponsor:"大會",qty:2,mode:"preset",queueText:"18"});
 assert.equal(id,15);assert.equal(s.history[0].name,"電視機");assert.equal(L.remaining(s,id),2);
 L.savePrize(s,id,{name:"新禮盒",sponsor:"協會",qty:1,mode:"preset",queueText:"18"});s.selected=id;
 assert.deepEqual(L.drawRound(s,s.rev,1).numbers.map(Number),[18]);assert.equal(s.history.at(-1).name,"新禮盒");
});
test("可刪除最後一項後再新增；失敗的新增不留下空獎項",()=>{
 const s=setup();for(const id of L.activeIds(s))L.removePrize(s,id);
 assert.equal(s.selected,-1);assert.throws(()=>L.draw(s));
 assert.throws(()=>L.savePrize(s,-1,{name:"",sponsor:"",qty:1,mode:"live"}));assert.equal(s.prizes.length,15);
 const id=L.savePrize(s,-1,{name:"摸彩",sponsor:"大會",qty:1,mode:"live"});assert.equal(s.selected,id);
});
test("主控及投影的開獎請求共用輪次與名額檢查，300 號一次開出",()=>{
 const s=setup();s.selected=7;const rev=s.rev;
 const r=L.drawRound(s,rev,300);s.rev++;
 assert.equal(r.numbers.length,300);assert.throws(()=>L.drawRound(s,rev,300));assert.equal(s.history.length,1);
});
test("尾數可含 0、多個數字及全形輸入，排除保留與歷史中獎號碼",()=>{
 const s=L.initial();L.setPool(s,"1-30");preset(s,1,"20");
 preset(s,2,"11");s.selected=2;L.draw(s);
 const draft={name:"尾數獎",sponsor:"大會",qty:10,mode:"ending",endingText:"０、１，0"};
 L.savePrize(s,0,draft);s.selected=0;s.batch=4;
 const r=L.draw(s);assert.deepEqual(r.numbers.map(Number).sort((a,b)=>a-b),[1,10,21,30]);
 assert.deepEqual(r.endings,[0,1]);assert.equal(r.mode,"ending");
 L.savePrize(s,0,{...draft,endingText:"5"});assert.deepEqual(r.endings,[0,1]);
});
test("尾數條件不足與無效規則均不異動已儲存資料",()=>{
 const s=setup();const draft={name:"尾數獎",sponsor:"大會",qty:100,mode:"ending",endingText:"0"};
 L.setPool(s,"1-12");L.savePrize(s,0,draft);s.batch=2;
 const before=JSON.stringify(s);assert.throws(()=>L.draw(s),/剩 1 個/);assert.equal(JSON.stringify(s),before);
 for(const endingText of ["","10","-1","三",", ,"])assert.throws(()=>L.savePrize(s,0,{...draft,endingText}));
 assert.equal(JSON.stringify(s),before);
});
test("四種抽法跨獎項及輪次共用已中獎券號，重載後仍然排除",()=>{
 const s=L.initial();L.setPool(s,"7,17,27,72,77,88,127");
 preset(s,1,"77");s.selected=1;assert.deepEqual(L.draw(s).numbers.map(Number),[77]);
 const rule={name:"數字獎",sponsor:"大會",qty:10,mode:"ending",endingText:"27",digitPlace:"lastTwo"};
 L.savePrize(s,0,rule);s.selected=0;s.batch=2;
 const tens=L.draw(s);assert.deepEqual(tens.numbers.map(Number).sort((a,b)=>a-b),[27,127]);
 const saved=JSON.parse(JSON.stringify(s));
 L.savePrize(saved,2,{...rule,endingText:"7",digitPlace:"ones"});saved.selected=2;
 assert.deepEqual(L.draw(saved).numbers.map(Number).sort((a,b)=>a-b),[7,17]);
 saved.selected=3;assert.deepEqual(L.draw(saved).numbers.map(Number).sort((a,b)=>a-b),[72,88]);
 assert.throws(()=>preset(saved,1,"127"));assert.throws(()=>L.draw(saved));
 const all=saved.history.flatMap(r=>r.numbers);assert.equal(new Set(all).size,all.length);
 assert.equal(tens.digitPlace,"lastTwo");
});
test("末兩碼支援 00、07 及前置零，舊末一碼規則仍可使用",()=>{
 const s=L.initial();L.setPool(s,"7,17,70,100,107");
 const draft={name:"尾數獎",sponsor:"大會",qty:10,mode:"ending",endingText:"00、０７",digitPlace:"lastTwo"};
 L.savePrize(s,0,draft);s.batch=3;
 assert.deepEqual(L.draw(s).numbers.map(Number).sort((a,b)=>a-b),[7,100,107]);
 delete s.prizes[0].digitPlace;s.prizes[0].endings=[7];s.batch=1;const legacy=L.draw(s);
 assert.deepEqual(legacy.numbers,["17"]);assert.equal(legacy.digitPlace,"ones");
});
test("指定 89 完整比對末兩碼；位於開頭或中間的 89 不符合",()=>{
 const s=L.initial();L.setPool(s,"89,1789,8912,1892,1799,1780,189");
 const rule={name:"末兩碼",sponsor:"大會",qty:10,mode:"ending",endingText:"89",digitPlace:"lastTwo"};
 L.savePrize(s,0,rule);s.batch=3;
 assert.deepEqual(L.draw(s).numbers.map(Number).sort((a,b)=>a-b),[89,189,1789]);
 for(const endingText of ["9","089","-1","8,9"])assert.throws(()=>L.savePrize(s,0,{...rule,endingText}));
 assert.throws(()=>L.draw(s));assert.equal(s.history.length,1);
});
test("既有十位數規則須指定末兩碼後才能開獎，舊紀錄保留",()=>{
 const s=setup();Object.assign(s.prizes[0],{mode:"ending",digitPlace:"tens",endings:[8]});
 const before=JSON.stringify(s);assert.throws(()=>L.draw(s),/重新|填寫/);assert.equal(JSON.stringify(s),before);
});
test("已中獎或同一批重複的舊預設名單不會再開出",()=>{
 const s=setup();preset(s,1,"7");s.selected=1;L.draw(s);s.selected=0;s.batch=2;
 for(const queue of [[7,10],[10,10]]){
   Object.assign(s.prizes[0],{mode:"preset",queue});const before=JSON.stringify(s);
   assert.throws(()=>L.draw(s),/重複/);assert.equal(JSON.stringify(s),before);
 }
});
test("未到場作廢：立即補抽同獎項 1 名，作廢號整場不能再中，名額不變",()=>{
 const s=setup();s.batch=5;const first=L.draw(s,1000);const gone=first.numbers[2];
 assert.equal(L.remaining(s,0),95);
 const redo=L.voidAndRedraw(s,gone,"",2000);
 assert.equal(redo.numbers.length,1);assert.equal(redo.id,0);assert.equal(redo.replaces,gone);assert.equal(redo.round,2);
 assert.notEqual(redo.numbers[0],gone);assert.equal(L.remaining(s,0),95);
 assert.deepEqual(L.lookup(s,gone),{round:s.history[0],voided:true});
 assert.equal(L.winners(s).length,5);assert.ok(!L.available(s).includes(gone));
 s.selected=0;s.batch=95;const rest=L.draw(s);assert.ok(!rest.numbers.includes(gone));
 assert.throws(()=>L.voidAndRedraw(s,gone),/已作廢/);assert.throws(()=>L.voidAndRedraw(s,"999999"),/沒有中獎/);
});
test("作廢補抽遵守末尾數規則，符合的號碼不足時資料不變",()=>{
 const s=L.initial();L.setPool(s,"9,19,29,30");
 L.savePrize(s,0,{name:"尾數獎",sponsor:"大會",qty:3,mode:"ending",endingText:"9",digitPlace:"ones"});
 s.batch=2;const r=L.draw(s);const other=["9","19","29"].find(n=>!r.numbers.includes(n));
 assert.deepEqual(L.voidAndRedraw(s,r.numbers[0]).numbers,[other]);
 const before=JSON.stringify(s);assert.throws(()=>L.voidAndRedraw(s,r.numbers[1]),/尾數/);assert.equal(JSON.stringify(s),before);
});
test("後台預設獎項作廢時，由工作人員指定補上的號碼",()=>{
 const s=setup();preset(s,2,"5,6,7");s.selected=2;s.batch=1;L.draw(s);
 assert.throws(()=>L.voidAndRedraw(s,"5",""),/補上的號碼/);
 assert.throws(()=>L.voidAndRedraw(s,"5","5"),/補上的號碼/);
 preset(s,3,"40");assert.throws(()=>L.voidAndRedraw(s,"5","40"),/預留/);
 assert.deepEqual(L.voidAndRedraw(s,"5","0007").numbers,["7"]);assert.deepEqual(s.prizes[2].queue,["6"]);
 assert.equal(L.remaining(s,2),s.prizes[2].qty-1);
});
test("領獎登記：只能領一次，作廢前須先取消領取",()=>{
 const s=setup();const n=L.draw(s).numbers[0];
 assert.throws(()=>L.claim(s,n==="1"?"2":"1"),/沒有有效/);
 L.claim(s,n,5);assert.equal(s.claims[n],5);assert.throws(()=>L.claim(s,n),/已領取/);
 assert.throws(()=>L.voidAndRedraw(s,n),/已領獎/);
 L.unclaim(s,n);L.voidAndRedraw(s,n);assert.throws(()=>L.claim(s,n),/沒有有效/);
});
test("名單匯入：辨識欄位、全形與前置零，拒絕重複與缺欄",()=>{
 const people=B.rosterFromRows([["2026 會員大會"],["抽獎號碼","姓名","督導區","分會"],["０００７","王小明","北區","台北"],["",""," "],[12,"林美","南區","高雄"]]);
 assert.deepEqual(people,[{number:"0007",name:"王小明",district:"北區",branch:"台北"},{number:"12",name:"林美",district:"南區",branch:"高雄"}]);
 assert.deepEqual(B.rosterFromRows([["摸彩號碼","姓名","督導區","分會"],["tw00027","甲","北區","台北"],["ＭＹ5","乙","海外","吉隆坡"]]).map(p=>p.number),["TW00027","MY5"]);
 assert.throws(()=>B.rosterFromRows([["摸彩號碼","姓名","督導區","分會"],["TW27","a","",""],["TW00027","b","",""]]),/重複/);
 // 分會、督導區可以空白，也可以沒有這一欄；欄名寫「會議編號」也可以
 assert.deepEqual(B.rosterFromRows([["摸彩號碼","姓名","分會"],["TW00001","甲",""],["TW00002","乙","台北"]]).map(p=>[p.number,p.name,p.district,p.branch]),[["TW00001","甲","",""],["TW00002","乙","","台北"]]);
 assert.deepEqual(B.rosterFromRows([["會議編號","姓名"],["TW00003","丙"]]).map(p=>[p.number,p.branch]),[["TW00003",""]]);
 // 只有摸彩號碼必填
 assert.deepEqual(B.rosterFromRows([["摸彩號碼","分會"],["TW00003","台北"]]).map(p=>[p.number,p.name,p.branch]),[["TW00003","","台北"]]);
 assert.deepEqual(B.rosterFromRows([["摸彩號碼"],["TW00004"],["TW00005"]]).map(p=>[p.number,p.name,p.district,p.branch]),[["TW00004","","",""],["TW00005","","",""]]);
 assert.throws(()=>B.rosterFromRows([["姓名","分會"],["甲","台北"]]),/摸彩號碼/);
 assert.throws(()=>B.rosterFromRows([["抽獎號碼","姓名","督導區","分會"],[7,"a","",""],["0007","b","",""]]),/重複/);
 assert.equal(B.rosterFromRows([["抽獎號碼","姓名"],[7,"a"]])[0].branch,"");
 assert.throws(()=>B.rosterFromRows([["抽獎號碼","姓名","督導區","分會"],["12A","a","",""]]),/無效/);
 assert.deepEqual(B.parseCsv('抽獎號碼,姓名\r\n7,"王, ""小明"""\n'),[["抽獎號碼","姓名"],["7",'王, "小明"']]);
 assert.equal(B.decodeText(new Uint8Array([0xa4,0xa4,0xb5,0xd8])),"中華");
});
test("Excel 備份可完整還原，並含中獎、分會與名單工作表",async ()=>{
 const s=setup();L.setRoster(s,[{number:"0003",name:"王<&>",district:"北區",branch:"台北"}]);s.online={url:"",token:""};
 s.batch=30;const r=L.draw(s);L.voidAndRedraw(s,r.numbers[0]);L.claim(s,r.numbers[1]);
 s.brand.logo="data:image/png;base64,"+"A".repeat(70000);
 const bytes=B.backupXlsx(s),sheets=await B.readXlsx(bytes);
 assert.deepEqual(Object.keys(sheets),["中獎紀錄","依分會中獎名單","獎項設定","參加名單","系統還原資料"]);
 assert.equal(sheets["中獎紀錄"].length,1+31);assert.equal(sheets["依分會中獎名單"].length,1+30);
 assert.deepEqual(sheets["參加名單"][1],["3","王<&>","北區","台北"]);
 assert.deepEqual(await B.restoreXlsx(bytes),JSON.parse(JSON.stringify(s)));
 await assert.rejects(B.restoreXlsx(B.writeXlsx([{name:"其他",rows:[["a"]]}])),/不是摸彩系統的備份檔/);
});
test("Lottery.html 與 dist/ 內容一致（修改後請執行 node build.cjs）",()=>{
 const fs=require("node:fs");
 assert.equal(fs.readFileSync(__dirname+"/Lottery.html","utf8").replace(/\r\n/g,"\n"),require("./build.cjs").build());
 assert.equal(fs.readFileSync(__dirname+"/stage.html","utf8").replace(/\r\n/g,"\n"),require("./build.cjs").buildStage());
});
test("摸彩號碼：多種開頭、位數不固定、只打數字也能找到",()=>{
 const s=L.initial();L.setPool(s,"TW00001-TW00030, tw00099, MY1-MY30, 7777");
 assert.equal(s.pool.length,62);assert.equal(s.pool[0],"TW00001");assert.equal(s.pool[30],"TW00099");assert.equal(s.pool[31],"MY1");
 assert.deepEqual(L.parseNumbers("TW00008-00010"),["TW00008","TW00009","TW00010"]);
 assert.equal(L.resolve(s.pool,"tw27"),"TW00027");assert.equal(L.resolve(s.pool,"ＴＷ０００２７"),"TW00027");
 assert.equal(L.resolve(s.pool,"99"),"TW00099");assert.equal(L.resolve(s.pool,"7777"),"7777");
 assert.throws(()=>L.resolve(s.pool,"27"),/多個編號符合.*TW00027.*MY27/);
 assert.equal(L.resolve(s.pool,"TW31"),null);assert.throws(()=>L.resolve(s.pool,"T W1"),/請輸入摸彩號碼/);
 L.savePrize(s,0,{name:"尾數獎",sponsor:"大會",qty:10,mode:"ending",endingText:"99",digitPlace:"lastTwo"});
 assert.deepEqual(L.draw(s).numbers,["TW00099"]);
 preset(s,1,"tw5");assert.deepEqual(s.prizes[1].queue,["TW00005"]);
 s.selected=1;L.draw(s);assert.deepEqual(L.voidAndRedraw(s,"TW00005","my2").numbers,["MY2"]);
 L.setRoster(s,[{number:"tw2",name:"甲",district:"",branch:""}]);assert.equal(L.person(s,"TW00002").name,"甲");assert.equal(s.roster[0].number,"TW00002");
});
test("舊版純數字資料自動轉換",()=>{
 const old={version:1,pool:[1,2,3],history:[{id:0,numbers:[2],voided:[2],numbers2:0,replaces:undefined}],prizes:[{queue:[3]}],roster:[{number:1}]};
 const s=L.migrate(old);assert.deepEqual(s.pool,["1","2","3"]);assert.deepEqual(s.history[0].numbers,["2"]);assert.deepEqual(s.prizes[0].queue,["3"]);assert.equal(s.roster[0].number,"1");
});
test("號碼池區間可含空格、至、到",()=>{
 assert.equal(L.parseNumbers("TW00001 - TW00010").length,10);assert.equal(L.parseNumbers("TW00001至TW00010, TW00020到TW00021").length,12);
 assert.equal(L.parseNumbers("ＴＷ００００１ － ＴＷ００００３")[2],"TW00003");
});
test("獎項清單匯入：取代或加在最後，抽法與尾數欄位，錯誤指出列號",async ()=>{
 const s=L.initial();L.setPool(s,"TW00001-TW00100");s.batch=2;L.draw(s);const free=L.available(s)[0];
 const rows=[["2026 獎項"],["獎品名稱","贊助者","名額","單位","抽法","尾數或預設號碼","備註"],
  ["電視機","瑞珍",2,"台","","",""],["禮券","維剛","1,000","份","末兩碼",7,"每份千元"],["iPad","阿昭",1,"台","後台預設",free.toLowerCase(),""],["","","","","","",""],["待確認","某人","","","現場隨機","",""]];
 const drafts=B.prizesFromRows(rows);assert.equal(drafts.length,4);assert.equal(drafts[1].endingText,"07");assert.equal(drafts[1].qty,1000);
 const before=s.prizes.length;
 L.importPrizes(s,drafts,true);
 const active=L.activeIds(s).map(i=>s.prizes[i]);
 assert.deepEqual(active.map(p=>p.name),["電視機","禮券","iPad","待確認"]);
 assert.equal(s.prizes.length,before+4);assert.equal(s.history[0].name,"全聯 1,000 元禮券");assert.ok(s.prizes[0].deleted);
 assert.deepEqual(active[1].endings,[7]);assert.equal(active[1].digitPlace,"lastTwo");assert.equal(active[1].note,"每份千元");assert.equal(active[0].unit,"台");
 assert.deepEqual(active[2].queue,[free]);assert.equal(active[3].qty,0);assert.equal(s.selected,L.activeIds(s)[0]);
 L.importPrizes(s,B.prizesFromRows([["獎品","贊助者","名額"],["加碼","大會",3]]),false);assert.equal(L.activeIds(s).length,5);
 const snap=JSON.stringify(s);
 assert.throws(()=>L.importPrizes(s,B.prizesFromRows([["獎品名稱","贊助者","名額","抽法","尾數或預設號碼"],["A","x",1,"",""],["B","y",1,"後台預設",s.history[0].numbers[0]]]),true),/第 3 列「B」/);
 assert.equal(JSON.stringify(s),snap);
 assert.throws(()=>B.prizesFromRows([["獎品名稱","贊助者","名額"],["A","x","兩個"]]),/第 2 列的名額/);
 assert.throws(()=>B.prizesFromRows([["獎品名稱","贊助者","名額","抽法"],["A","x",1,"抽籤"]]),/無法辨識/);
 assert.throws(()=>B.prizesFromRows([["獎品名稱","名額"],["A",1]]),/贊助/);
 const again=B.prizesFromRows((await B.readXlsx(B.prizeTemplate(s)))["獎項設定"]);
 assert.deepEqual(again.map(d=>[d.name,d.qty,d.mode]),L.activeIds(s).map(i=>[s.prizes[i].name,s.prizes[i].qty,s.prizes[i].mode]));
 const fromBackup=await B.readPrizeTable(B.backupXlsx(s),"備份.xlsx");assert.equal(fromBackup[0][0],"獎品名稱");
});

test("號碼池兩種格式：含英文字母或後幾碼，查詢頁兩種輸入都可以",()=>{
 const a=L.initial();L.setPool(a,"TW00001-TW02000");
 const q=t=>L.match(a.pool,t,true);
 assert.equal(q("TW00027"),"TW00027");assert.equal(q("tw27"),"TW00027");assert.equal(q("00027"),"TW00027");
 assert.equal(q("1999"),"TW01999");                       // 末四碼只對得上一個
 assert.throws(()=>q("027"),/有 2 個號碼的末 3 碼都是 027/); // TW00027、TW01027
 assert.throws(()=>q("27"),/末 2 碼都是 27/);
 assert.equal(q("TW03000"),null);assert.equal(q("03000"),null);
 assert.equal(L.resolve(a.pool,"27"),"TW00027");            // 工作人員頁面可省略前面的 0
 const b=L.initial();L.setPool(b,"001-500");                // 號碼池只用後三碼
 const qb=t=>L.match(b.pool,t,true);
 assert.equal(qb("TW00027"),"027");assert.equal(qb("00027"),"027");assert.equal(qb("027"),"027");
 assert.equal(qb("TW01499"),"499");assert.equal(qb("TW00777"),null);
 assert.throws(()=>qb("27"),/末 2 碼都是 27/);
 assert.equal(L.resolve(b.pool,"TW00027"),"027");assert.equal(L.resolve(b.pool,"27"),"027");
 const m=L.initial();L.setPool(m,"TW00001-TW00100, MY00001-MY00100");
 assert.throws(()=>L.match(m.pool,"00027",true),/TW00027、MY00027.*完整摸彩號碼/);
});
test("多台兌獎電腦：合併雲端領獎紀錄",()=>{
 const s=L.initial();L.setPool(s,"TW00001-TW00100");s.prizes[0].qty=3;s.batch=3;const r=L.draw(s,1000);
 const [x,y,z]=r.numbers;L.claim(s,x,2000,"兌獎1");
 assert.throws(()=>L.claim(s,x),/已領取/);assert.equal(s.claimFrom[x],"兌獎1");
 L.mergeClaims(s,{[x]:null,[y]:[3000,"兌獎2"]});
 assert.equal(s.claims[x],undefined);assert.equal(s.claims[y],3000);assert.equal(s.claimFrom[y],"兌獎2");
 L.unclaim(s,y);assert.equal(s.claimFrom[y],undefined);
});
test("獎項圖片：儲存、移除",()=>{
 const s=L.initial();
 L.savePrize(s,0,{name:"電視",sponsor:"甲",qty:1,mode:"live",image:"data:image/jpeg;base64,AAA"});assert.equal(s.prizes[0].image,"data:image/jpeg;base64,AAA");
 L.savePrize(s,0,{name:"電視",sponsor:"甲",qty:1,mode:"live"});assert.equal(s.prizes[0].image,"data:image/jpeg;base64,AAA");
 L.savePrize(s,0,{name:"電視",sponsor:"甲",qty:1,mode:"live",image:""});assert.equal(s.prizes[0].image,undefined);
});

test("號碼顯示方式：自動取最少且不重複的後幾碼",()=>{
 const s=L.initial();L.setPool(s,"TW00001-TW02000");
 assert.equal(L.displayDigits(s.pool),4);assert.equal(L.showCode("TW01729",4),"1729");assert.equal(L.showCode("TW00013",4),"0013");
 L.setPool(s,"TW00001-TW00500");assert.equal(L.displayDigits(s.pool),3);assert.equal(L.showCode("TW00027",3),"027");
 L.setPool(s,"TW00001-TW00300, MY00001-MY00010");assert.equal(L.displayDigits(s.pool),0);   // 兩種開頭有相同數字，只能顯示完整編號
 L.setPool(s,"001-500");assert.equal(L.displayDigits(s.pool),3);
 L.setPool(s,"TW00001-TW02000");
 assert.equal(L.displayDigits(s.pool,"full"),0);assert.equal(L.displayDigits(s.pool,"5"),5);
 assert.throws(()=>L.setNumberDisplay(s,"3"),/後 3 碼時，有號碼會重複/);
 L.setNumberDisplay(s,"5");assert.equal(s.numberDisplay,"5");assert.equal(L.showCode("TW00027",0),"TW00027");
});
