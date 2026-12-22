/* Excel（.xlsx）讀寫、名單匯入與完整備份。不依賴外部套件，可離線使用。 */
"use strict";
const Backup = (() => {
  const L=typeof Lottery!=="undefined"?Lottery:require("./lottery.js");
  const RESTORE_SHEET="系統還原資料";
  const enc=new TextEncoder();
  const pad4=n=>String(n);

  // ---- ZIP（.xlsx 本質是 ZIP 壓縮檔） ----
  const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
  function crc32(bytes){let c=0xFFFFFFFF;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
  function zip(files){
    const parts=[],central=[];let offset=0;
    for(const [name,text] of files){
      const nameBytes=enc.encode(name),data=typeof text==="string"?enc.encode(text):text,crc=crc32(data);
      const local=new DataView(new ArrayBuffer(30));
      local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);local.setUint16(6,0x0800,true);
      local.setUint32(14,crc,true);local.setUint32(18,data.length,true);local.setUint32(22,data.length,true);
      local.setUint16(26,nameBytes.length,true);
      const dir=new DataView(new ArrayBuffer(46));
      dir.setUint32(0,0x02014b50,true);dir.setUint16(4,20,true);dir.setUint16(6,20,true);dir.setUint16(8,0x0800,true);
      dir.setUint32(16,crc,true);dir.setUint32(20,data.length,true);dir.setUint32(24,data.length,true);
      dir.setUint16(28,nameBytes.length,true);dir.setUint32(42,offset,true);
      parts.push(new Uint8Array(local.buffer),nameBytes,data);central.push(new Uint8Array(dir.buffer),nameBytes);
      offset+=30+nameBytes.length+data.length;
    }
    const size=central.reduce((a,b)=>a+b.length,0),end=new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);
    end.setUint32(12,size,true);end.setUint32(16,offset,true);
    const all=[...parts,...central,new Uint8Array(end.buffer)],out=new Uint8Array(all.reduce((a,b)=>a+b.length,0));
    let at=0;for(const p of all){out.set(p,at);at+=p.length;}
    return out;
  }
  async function inflate(data){
    const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let end=-1;
    for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
    if(end<0)throw Error("檔案不是有效的 Excel（.xlsx）格式。");
    const count=view.getUint16(end+10,true),files=new Map(),dec=new TextDecoder();
    let p=view.getUint32(end+16,true);
    for(let i=0;i<count;i++){
      if(view.getUint32(p,true)!==0x02014b50)throw Error("Excel 檔案已損毀。");
      const method=view.getUint16(p+10,true),size=view.getUint32(p+20,true);
      const nameLen=view.getUint16(p+28,true),extra=view.getUint16(p+30,true),comment=view.getUint16(p+32,true);
      const local=view.getUint32(p+42,true),name=dec.decode(bytes.subarray(p+46,p+46+nameLen));
      const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
      const raw=bytes.subarray(start,start+size);
      if(method===0)files.set(name,raw);
      else if(method===8)files.set(name,await inflate(raw));
      else throw Error("不支援的 Excel 壓縮格式。");
      p+=46+nameLen+extra+comment;
    }
    return files;
  }

  // ---- XLSX ----
  const esc=t=>String(t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"");
  const unesc=t=>t.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi,(m,e)=>{
    const k=e.toLowerCase();
    if(k[0]==="#")return String.fromCodePoint(k[1]==="x"?parseInt(k.slice(2),16):Number(k.slice(1)));
    return {lt:"<",gt:">",amp:"&",quot:'"',apos:"'"}[k];
  });
  function colName(i){let s="";for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
  function colIndex(ref){let n=0;for(const ch of ref.replace(/\d+$/,""))n=n*26+ch.charCodeAt(0)-64;return n-1;}
  function sheetXml(rows,widths=[]){
    const cols=widths.length?"<cols>"+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+"</cols>":"";
    const body=rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((v,c)=>{
      if(v===null||v===undefined||v==="")return "";
      const ref=colName(c)+(r+1),style=r===0?' s="1"':"";
      if(typeof v==="number")return '<c r="'+ref+'"'+style+"><v>"+v+"</v></c>";
      return '<c r="'+ref+'" t="inlineStr"'+style+'><is><t xml:space="preserve">'+esc(v)+"</t></is></c>";
    }).join("")+"</row>").join("");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+cols+"<sheetData>"+body+"</sheetData></worksheet>";
  }
  // sheets: [{name, rows:[[...]], widths:[...]}]
  function writeXlsx(sheets){
    const ns='xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
    const files=[
      ["[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
        sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+"</Types>"],
      ["_rels/.rels",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships '+ns+'><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+
        sheets.map((s,i)=>'<sheet name="'+esc(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+"</sheets></workbook>"],
      ["xl/_rels/workbook.xml.rels",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships '+ns+">"+
        sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+
        '<Relationship Id="rId'+(sheets.length+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ["xl/styles.xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="12"/><name val="Microsoft JhengHei"/></font><font><b/><sz val="12"/><name val="Microsoft JhengHei"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ...sheets.map((s,i)=>["xl/worksheets/sheet"+(i+1)+".xml",sheetXml(s.rows,s.widths)])
    ];
    return zip(files);
  }
  function parseSheet(xml,shared){
    const rows=[];
    for(const row of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)){
      const rn=/\br="(\d+)"/.exec(row[1]),index=rn?Number(rn[1])-1:rows.length,cells=[];
      let next=0;
      for(const c of (row[2]??"").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
        const attrs=c[1],ref=/\br="([A-Z]+\d+)"/.exec(attrs),type=/\bt="(\w+)"/.exec(attrs)?.[1],inner=c[2]??"";
        const col=ref?colIndex(ref[1]):next;next=col+1;
        let value="";
        if(type==="inlineStr")value=[...inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g,"").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>unesc(m[1])).join("");
        else{
          const v=/<v>([\s\S]*?)<\/v>/.exec(inner);
          if(v)value=type==="s"?shared[Number(v[1])]??"":type==="str"||type==="e"?unesc(v[1]):type==="b"?v[1]:Number(v[1]);
        }
        cells[col]=value;
      }
      rows[index]=Array.from(cells,v=>v??"");
    }
    return Array.from(rows,r=>r??[]);
  }
  // 回傳 {工作表名稱: 二維陣列}
  async function readXlsx(bytes){
    const files=await unzip(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes)),dec=new TextDecoder();
    const text=name=>{const f=files.get(name);return f?dec.decode(f):"";};
    const shared=[...text("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(si=>
      [...si[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g,"").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>unesc(m[1])).join(""));
    const rels=new Map([...text("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map(m=>[/\bId="([^"]+)"/.exec(m[0])?.[1],/\bTarget="([^"]+)"/.exec(m[0])?.[1]]));
    const out={};
    for(const m of text("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)){
      const name=unesc(/\bname="([^"]*)"/.exec(m[0])?.[1]??""),id=/\br:id="([^"]+)"/.exec(m[0])?.[1];
      let target=rels.get(id)??"";target=target.startsWith("/")?target.slice(1):"xl/"+target;
      out[name]=parseSheet(text(target),shared);
    }
    if(!Object.keys(out).length)throw Error("Excel 檔案中沒有工作表。");
    return out;
  }

  // ---- CSV ----
  function decodeText(bytes){
    try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes).replace(/^﻿/,"");}
    catch{return new TextDecoder("big5").decode(bytes);} // 中文版 Excel 另存的 CSV 常為 Big5
  }
  function parseCsv(text){
    const rows=[];let row=[],cell="",quoted=false;
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else quoted=false;}else cell+=ch;}
      else if(ch==='"')quoted=true;
      else if(ch===","||ch==="\t"){row.push(cell);cell="";}
      else if(ch==="\n"||ch==="\r"){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(cell);rows.push(row);row=[];cell="";}
      else cell+=ch;
    }
    if(cell!==""||row.length){row.push(cell);rows.push(row);}
    return rows;
  }
  function csv(rows){
    const cell=value=>{let t=String(value??"");if(/^[=+@\-\t\r]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';};
    return "﻿"+rows.map(row=>row.map(cell).join(",")).join("\r\n");
  }

  // ---- 參加名單 ----
  const headerRules=[["number",/號碼|券號|編號/,"摸彩號碼"],["name",/姓名|名字/,"姓名"],["district",/督導/,"督導區"],["branch",/分會/,"分會"]];
  function rosterFromRows(rows){
    const norm=v=>String(v??"").normalize("NFKC").trim();
    const headerAt=rows.findIndex(r=>r.some(v=>/號碼|券號|編號/.test(norm(v))));
    if(headerAt<0)throw Error("找不到「摸彩號碼」欄位。第一列請填欄位名稱：摸彩號碼、姓名、分會（督導區、分會可省略）。");
    const header=rows[headerAt].map(norm),col={};
    for(const [key,rule] of headerRules)col[key]=header.findIndex(h=>rule.test(h));
    // 督導區、分會可以沒有這一欄，或內容空白
    const missing=headerRules.filter(([key])=>col[key]<0&&key!=="district"&&key!=="branch").map(h=>h[2]);
    if(missing.length)throw Error("名單缺少欄位："+missing.join("、")+"。");
    const people=[],seen=new Map();
    rows.slice(headerAt+1).forEach((r,i)=>{
      const line=headerAt+i+2,raw=norm(r[col.number]).toUpperCase();
      if(!r.some(v=>norm(v)))return;
      const code=L.parseCode(raw);
      if(!code||code.value<1)throw Error("第 "+line+" 列的摸彩號碼「"+raw+"」無效，例如 TW00027。");
      const number=raw,k=L.key(raw);
      if(seen.has(k))throw Error("摸彩號碼 "+raw+" 重複（第 "+seen.get(k)[0]+" 列與第 "+line+" 列）。");
      seen.set(k,[line]);
      people.push({number,name:norm(r[col.name]),district:col.district<0?"":norm(r[col.district]),branch:col.branch<0?"":norm(r[col.branch])});
    });
    if(!people.length)throw Error("名單中沒有資料。");
    return people;
  }
  async function readTable(bytes,fileName){
    if(/\.xlsx$/i.test(fileName)){const sheets=await readXlsx(bytes);return Object.values(sheets)[0];}
    if(/\.(csv|txt)$/i.test(fileName))return parseCsv(decodeText(bytes));
    throw Error("請選擇 Excel（.xlsx）或 CSV 檔。舊版 .xls 請先在 Excel 另存為 .xlsx。");
  }

  // ---- 報表與備份 ----
  const timeText=t=>new Date(t).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false});
  function modeLabel(r){
    if(r.mode==="ending"){
      const place=r.digitPlace==="tens"?"十位數":r.digitPlace==="lastTwo"?"末兩碼":"末一碼";
      return place+"抽獎（"+(r.endings??[]).map(n=>String(n).padStart(r.digitPlace==="lastTwo"?2:1,"0")).join("、")+"）";
    }
    return r.mode==="preset"?"後台預設":"現場隨機";
  }
  function personMap(s){return new Map((s.roster??[]).map(p=>[L.key(p.number),p]));}
  function winnerRows(s){
    const people=personMap(s),claims=s.claims??{},rows=[["輪次","獎品","贊助者","摸彩號碼","姓名","督導區","分會","狀態","領取時間","抽法","開獎時間（臺北）"]];
    for(const r of s.history)for(const n of r.numbers){
      const p=people.get(L.key(n))??{},voided=(r.voided??[]).includes(n);
      rows.push([r.round,r.name,r.sponsor,pad4(n),p.name??"",p.district??"",p.branch??"",
        voided?"已作廢":claims[n]?"已領取":"未領取",claims[n]?timeText(claims[n]):"",
        modeLabel(r)+(r.replaces?"（補抽，取代 "+pad4(r.replaces)+"）":""),timeText(r.time)]);
    }
    return rows;
  }
  function branchRows(s){
    const people=personMap(s),claims=s.claims??{};
    const list=L.winners(s).map(({number,round})=>{const p=people.get(L.key(number))??{};return {...p,number,round};});
    list.sort((a,b)=>(a.district??"").localeCompare(b.district??"","zh-Hant")||(a.branch??"").localeCompare(b.branch??"","zh-Hant")||String(a.number).localeCompare(String(b.number),"en",{numeric:true}));
    return [["督導區","分會","摸彩號碼","姓名","獎品","贊助者","輪次","狀態"],
      ...list.map(w=>[w.district??"",w.branch??"",pad4(w.number),w.name??"",w.round.name,w.round.sponsor,w.round.round,claims[w.number]?"已領取":"未領取"])];
  }
  // 欄位與「匯入獎項清單」相同，可直接當範本修改後匯入；已抽出、剩餘兩欄匯入時忽略。
  const PRIZE_HEADER=["獎品名稱","贊助者","名額","單位","抽法","尾數或預設號碼","備註","已抽出","剩餘"];
  function prizeRows(s){
    return [PRIZE_HEADER,...L.activeIds(s).map(id=>{
      const p=s.prizes[id],left=L.remaining(s,id);
      const mode=p.mode==="ending"?(p.digitPlace==="lastTwo"?"末兩碼":"末一碼"):p.mode==="preset"?"後台預設":"現場隨機";
      const rule=p.mode==="ending"?(p.endings??[]).map(n=>String(n).padStart(p.digitPlace==="lastTwo"?2:1,"0")).join("、"):(p.queue??[]).join(", ");
      return [p.name,p.sponsor,p.qty,p.unit??"份",mode,rule,p.note??"",p.qty-left,left];
    })];
  }
  const prizeRules=[["name",/獎品|品名|名稱/,"獎品名稱"],["sponsor",/贊助/,"贊助者"],["qty",/名額|數量|份數/,"名額"],
    ["unit",/單位/],["mode",/抽法|方式/],["rule",/尾數|預設/],["note",/備註|說明/]];
  function prizesFromRows(rows){
    const norm=v=>String(v??"").normalize("NFKC").trim();
    const headerAt=rows.findIndex(r=>r.some(v=>/獎品|品名/.test(norm(v)))&&r.some(v=>/贊助/.test(norm(v))));
    if(headerAt<0)throw Error("找不到欄位名稱。第一列請填：獎品名稱、贊助者、名額，可另加單位、抽法、尾數或預設號碼、備註。");
    const header=rows[headerAt].map(norm),col={};
    for(const [key,rule] of prizeRules)col[key]=header.findIndex((h,i)=>rule.test(h)&&!Object.values(col).includes(i));
    const missing=prizeRules.filter(r=>r[2]&&col[r[0]]<0).map(r=>r[2]);
    if(missing.length)throw Error("獎項清單缺少欄位："+missing.join("、")+"。");
    const drafts=[];
    rows.slice(headerAt+1).forEach((r,i)=>{
      const line=headerAt+i+2,get=k=>col[k]<0?"":norm(r[col[k]]);
      if(!get("name")&&!get("sponsor"))return;
      const qtyText=get("qty").replace(/[,，]/g,""),qty=qtyText===""?0:Number(qtyText);
      if(!Number.isSafeInteger(qty)||qty<0)throw Error("第 "+line+" 列的名額「"+get("qty")+"」無效，請填 0 以上的整數（0 表示待確認）。");
      const modeText=get("mode"),rule=get("rule");
      let mode="live",digitPlace="ones";
      if(/末兩碼|末二碼|兩碼/.test(modeText)){mode="ending";digitPlace="lastTwo";}
      else if(/末一碼|尾數|一碼/.test(modeText))mode="ending";
      else if(/預設|指定/.test(modeText))mode="preset";
      else if(modeText&&!/現場|隨機/.test(modeText))throw Error("第 "+line+" 列的抽法「"+modeText+"」無法辨識，請填：現場隨機、後台預設、末一碼或末兩碼。");
      const endingText=mode==="ending"&&digitPlace==="lastTwo"?rule.split(/[\s,、，;；]+/u).filter(Boolean).map(t=>/^\d$/.test(t)?"0"+t:t).join("、"):rule;
      drafts.push({line,name:get("name"),sponsor:get("sponsor"),qty,unit:get("unit")||"份",note:get("note"),mode,digitPlace,
        queueText:mode==="preset"?rule:"",endingText:mode==="ending"?endingText:""});
    });
    if(!drafts.length)throw Error("清單中沒有獎項資料。");
    return drafts;
  }
  // 從 Excel 找出含獎項欄位的工作表（備份檔也可以），或讀取 CSV。
  async function readPrizeTable(bytes,fileName){
    if(/\.xlsx$/i.test(fileName)){
      const sheets=await readXlsx(bytes),names=Object.keys(sheets);
      const pick=names.find(n=>n==="獎項設定")??names.find(n=>(sheets[n]??[]).slice(0,10).some(r=>r.some(v=>/獎品|品名/.test(String(v)))&&r.some(v=>/贊助/.test(String(v)))));
      return sheets[pick??names[0]];
    }
    return readTable(bytes,fileName);
  }
  function prizeTemplate(s){return writeXlsx([{name:"獎項設定",rows:prizeRows(s),widths:[30,12,8,6,10,22,20,8,8]}]);}
  function rosterRows(s){
    return [["摸彩號碼","姓名","督導區","分會"],...(s.roster??[]).map(p=>[pad4(p.number),p.name,p.district,p.branch])];
  }
  function backupSheets(s){
    const json=JSON.stringify(s),chunks=[["此工作表用於還原系統，請勿修改。"]];
    for(let i=0;i<json.length;i+=30000)chunks.push([json.slice(i,i+30000)]);
    return [
      {name:"中獎紀錄",rows:winnerRows(s),widths:[7,28,12,12,10,12,14,9,20,26,20]},
      {name:"依分會中獎名單",rows:branchRows(s),widths:[12,14,12,10,28,12,7,9]},
      {name:"獎項設定",rows:prizeRows(s),widths:[30,12,8,6,10,22,20,8,8]},
      {name:"參加名單",rows:rosterRows(s),widths:[12,10,12,14]},
      {name:RESTORE_SHEET,rows:chunks,widths:[60]}
    ];
  }
  function backupXlsx(s){return writeXlsx(backupSheets(s));}
  async function restoreXlsx(bytes){
    const sheets=await readXlsx(bytes),rows=sheets[RESTORE_SHEET];
    if(!rows)throw Error("這不是摸彩系統的備份檔（找不到「"+RESTORE_SHEET+"」工作表）。");
    let data;
    try{data=JSON.parse(rows.slice(1).map(r=>String(r[0]??"")).join(""));}catch{throw Error("備份檔的還原資料已損毀。");}
    if(data?.version!==1||!Array.isArray(data.history)||!Array.isArray(data.prizes))throw Error("備份檔的還原資料格式不正確。");
    return L.migrate(data);
  }
  return {prizeRows,rosterRows,writeXlsx,readXlsx,parseCsv,decodeText,csv,rosterFromRows,readTable,winnerRows,branchRows,backupSheets,backupXlsx,restoreXlsx,modeLabel,prizesFromRows,readPrizeTable,prizeTemplate};
})();
if (typeof module!=="undefined") module.exports=Backup;
