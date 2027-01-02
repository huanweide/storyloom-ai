const path=require("node:path"), fs=require("node:fs"), http=require("node:http"), crypto=require("node:crypto");
const {DatabaseSync}=require("node:sqlite");
const root=path.resolve(__dirname,"../../_work/storyloom-upgrade/formal/2027-01-02");
const origin="http://127.0.0.1:33967";
const base=path.join(root,"trial-snapshot.db"),dbfile=path.join(root,"storyloom-formal/data/novelforge.db");
function assertCopy(){
  if(!fs.existsSync(dbfile)||!fs.existsSync(base)||[dbfile,base].some(f=>path.resolve(fs.realpathSync(f)).toLowerCase()!==f.toLowerCase()||fs.statSync(f).nlink!==1))throw Error("需要隔离的试玩本副本");
}
const allowed=["穿云掌","一阳指","烈阳掌","飞花掌","雨隙指","飞镖","冰魄掌"];
const defaults=["穿云掌","一阳指","烈阳掌","飞花掌"];
const hero="阮白";
const opponents={
 "厉行云":["伏虎拳","擂台搏杀","断山掌","铁布衫","无相步"],
 "叶锦书":["青锋剑诀","御剑术","雨隙指","踏雪无痕步","冰心诀"],
 "青鸾":["拂云掌","飞花掌","一阳指","无相步","金钟罩"],
 "顾砚":["烈阳掌","玄冰掌","弹指劲","踏雪步","归元吐纳法"]
};
function grant(card,martial,ult,rank,charge){
 const set=[...new Set(martial)];
 const trained=set.map(name=>({name,source:"self",xp:9,need:4,category:"martial",stage:"炉火纯青"}));
 card.abilities=[...new Set([...set,...(Array.isArray(card.abilities)?card.abilities:[])])];
 card.study={...card.study,lessons:[...trained,...(card.study?.lessons||[]).filter(x=>!set.includes(x.name))],loadout:{martial:set.filter(x=>!["金钟罩","铁布衫","冰心诀","归元吐纳法"].includes(x))}};
 card.realm=rank;card.cultivation={...card.cultivation,realm:rank};
 card.powerPanel={...card.powerPanel,realm:rank,arts:trained.map(x=>({name:x.name,mastery:"炉火纯青"}))};
 card.ultimate={art:ult,source:"pool",line:"此招，破阵！"};delete card.ultimateLine;
 card.practiceCharge=charge;
}
function fresh(body){
 assertCopy();
 const attacks=Array.isArray(body.arts)?[...new Set(body.arts)]:defaults;
 if(!attacks.length||attacks.length>4||attacks.some(a=>!allowed.includes(a))||!attacks.includes(body.finisher)||![0,3].includes(body.charge)||!["金丹","元婴","化神"].includes(body.rank))throw Error("请检查出战功法和必杀");
 const src=new DatabaseSync(base,{readOnly:true}); const db=new DatabaseSync(dbfile);
 const sid="dojo"+crypto.randomBytes(11).toString("hex");
 try{
  const tables=["GameSaga","GameSagaChapter","GameSession","GameState","GameWorldGraph"];
  const lists=tables.map(t=>src.prepare("select * from "+t).all());
  // 只在已核验的单书试玩副本中选取活跃章节，不绑定某台机器的会话号。
  const session=process.env.STORYLOOM_TRIAL_SESSION || lists[2].filter(s=>s.status==="active").sort((a,b)=>Number(b.updatedAt)-Number(a.updatedAt))[0]?.id;
  if(lists[0].length!==1||lists[0][0].playAsName!==hero||!lists[2].some(s=>s.id===session))throw Error("不是指定试玩本");
  const ids=new Map(lists.flat().map(row=>[row.id,"c"+crypto.randomBytes(12).toString("hex")]));
  ids.set(lists[0][0].id,sid);
  const sheets=JSON.parse(lists[0][0].characterSheets);
  grant(sheets[hero],[...attacks,...(body.foot===false?[]:["凌波微步"]),...(body.ward===false?[]:["金钟罩"])],body.finisher,body.rank,body.charge);
  sheets[hero].speed=26;
  for(const [name,arts] of Object.entries(opponents)){
    if(!sheets[name])continue;
    grant(sheets[name],arts,arts[0],body.tough?"元婴":body.rank,0);
    sheets[name].speed=body.tough?29:24;
  }
  const saga=lists[0][0];saga.characterSheets=JSON.stringify(sheets);saga.title="试功 · "+body.finisher+" · "+(body.charge?"满势":"零势")+" · "+sid.slice(-4);
  db.exec("BEGIN IMMEDIATE");
  for(const [i,rows] of lists.entries()){
    const names=Object.keys(rows[0]||{});if(!names.length)continue;
    const ins=db.prepare('insert into '+tables[i]+' ('+names.map(k=>'"'+k+'"').join(',')+') values ('+names.map(()=>'?').join(',')+')');
    for(const row of rows)ins.run(...names.map(col=>ids.get(row[col])||row[col]));
  }
  db.exec("COMMIT");
  return {id:sid,session:ids.get(session),url:"http://127.0.0.1:3387/gamesaga/"+sid};
 }catch(e){if(db.isTransaction) db.exec("ROLLBACK");throw e}finally{src.close();db.close()}
}
const app=http.createServer(async(req,res)=>{
 res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
 const fail=(n,m)=>{res.writeHead(n,{"Content-Type":"text/plain;charset=utf-8"});res.end(m)};
 if(req.headers.host!=="127.0.0.1:33967")return fail(403,"仅本机访问");
 if(req.method==="GET"&&req.url==="/"){res.setHeader("Content-Type","text/html;charset=utf-8");return res.end(fs.readFileSync(path.join(__dirname,"battle-workshop.html")))}
 if(req.method!=="POST"||req.url!=="/create"||req.headers.origin!==origin||req.headers["content-type"]!=="application/json")return fail(403,"请从试功台开启");
 try{let data="";req.setEncoding("utf8");for await(const part of req){data+=part;if(data.length>4096)return fail(400,"选项格式不正确")}
 const health=await fetch("http://127.0.0.1:3387/api/health");if(!health.ok)throw Error("游戏未就绪");
 const info=fresh(JSON.parse(data));res.setHeader("Content-Type","application/json");res.end(JSON.stringify(info))
 }catch(e){fail(400,"副本未建成，请检查游戏服务、招式与必杀是否匹配。")}
});
if(require.main===module){assertCopy();app.listen(33967,"127.0.0.1",()=>console.log("试功台",origin))}
module.exports={fresh};