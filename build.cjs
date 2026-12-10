"use strict";
// 由 dist/ 產生可離線使用的單一網頁 Lottery.html。修改 dist/ 後執行：node build.cjs
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const dist=path.join(__dirname,"dist");
const read=f=>fs.readFileSync(path.join(dist,f),"utf8").trim();
function build(){
  let html=read("index.html");
  const scripts=[...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(m=>m[1]);
  html=html.replace(/<script defer src="[^"]+"><\/script>/g,"");
  html=html.replace('<link rel="stylesheet" href="style.css">',()=>"<style>"+read("style.css")+"\n</style>");
  const inline=scripts.map(f=>"<script>"+read(f)+"\n</script>").join("");
  const page=html.replace("</body></html>",()=>inline+"</body></html>")+"\n";
  // 版本識別碼＝內容的雜湊值，網站版用來偵測是否有新版本
  const id=crypto.createHash("sha256").update(page).digest("hex").slice(0,12);
  return page.replace('const BUILD_ID="dev";',()=>'const BUILD_ID="'+id+'";');
}
// 抽獎舞台專用網址：同一份程式，開啟時只顯示抽獎舞台，未輸入密碼的設備為觀看模式
function buildStage(){
  const page=build().replace("<head>",()=>"<head><script>window.BLIA_STAGE_PAGE=1</script>");
  const id=crypto.createHash("sha256").update(page).digest("hex").slice(0,12);
  return page.replace(/const BUILD_ID="[0-9a-f]+";/,()=>'const BUILD_ID="'+id+'";');
}
if(require.main===module){
  fs.writeFileSync(path.join(__dirname,"Lottery.html"),build());
  fs.writeFileSync(path.join(__dirname,"stage.html"),buildStage());
  console.log("已產生 Lottery.html、stage.html");
}
module.exports={build,buildStage};
