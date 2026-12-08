"use strict";
// 由 dist/ 產生可離線使用的單一網頁 Lottery.html。修改 dist/ 後執行：node build.cjs
const fs=require("node:fs"),path=require("node:path");
const dist=path.join(__dirname,"dist");
const read=f=>fs.readFileSync(path.join(dist,f),"utf8").trim();
function build(){
  let html=read("index.html");
  const scripts=[...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(m=>m[1]);
  html=html.replace(/<script defer src="[^"]+"><\/script>/g,"");
  html=html.replace('<link rel="stylesheet" href="style.css">',()=>"<style>"+read("style.css")+"\n</style>");
  const inline=scripts.map(f=>"<script>"+read(f)+"\n</script>").join("");
  return html.replace("</body></html>",()=>inline+"</body></html>")+"\n";
}
if(require.main===module){fs.writeFileSync(path.join(__dirname,"Lottery.html"),build());console.log("已產生 Lottery.html");}
module.exports={build};
