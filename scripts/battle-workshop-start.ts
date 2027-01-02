// 从项目目录用 tsx 运行。只读主应用的模型设置，在隔离目录启动正式游戏代码和试功台。
import fs from "node:fs";
import path from "node:path";
import {spawn} from "node:child_process";
import net from "node:net";
import {getSettings} from "../src/lib/llm";
const root=path.resolve(__dirname,"../../_work/storyloom-upgrade/formal/2027-01-02"),app=path.join(root,"storyloom-formal");
const live=(port:number)=>new Promise<boolean>(resolve=>{
  const socket=net.createConnection({port,host:"127.0.0.1"});
  socket.once("connect",()=>{socket.destroy();resolve(true)});
  socket.once("error",()=>resolve(false));
});
async function launch(){
  if(!fs.existsSync(path.join(root,"trial-snapshot.db"))||!fs.existsSync(path.join(app,"data/novelforge.db"))||fs.realpathSync(app)!==app)throw Error("缺少试玩本副本");
  if(!await live(3387)){
    const conf=await getSettings();
    if(!conf.model||!conf.apiKey)throw Error("模型未配置");
    const log=fs.openSync(path.join(root,"isolated.log"),"a");
    const env={...process.env,STORYLOOM_PRACTICE:"1",DATABASE_URL:"file:./data/novelforge.db",LLM_API_KEY:conf.apiKey,LLM_BASE_URL:conf.baseUrl,LLM_PROVIDER:conf.provider,LLM_MODEL:conf.model,DISABLE_THINKING:conf.disableThinking?"1":"0",CHECKPOINT_DISABLE:"1",NEXT_TELEMETRY_DISABLED:"1"};
    const child=spawn(process.execPath,[path.resolve(__dirname,"../node_modules/next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port","3387"],{cwd:app,env,stdio:["ignore",log,log],windowsHide:true,detached:true});
    fs.writeFileSync(path.join(root,"pid"),String(child.pid));child.unref();fs.closeSync(log);
  }
  if(!await live(33967)){
    const log=fs.openSync(path.join(root,"workshop.log"),"a");
    const child=spawn(process.execPath,[path.resolve(__dirname,"battle-workshop.cjs")],{cwd:app,stdio:["ignore",log,log],windowsHide:true,detached:true});
    fs.writeFileSync(path.join(root,"workshop-pid"),String(child.pid));child.unref();fs.closeSync(log);
  }
  console.log("http://127.0.0.1:33967/");
}
launch().catch(()=>{console.error("无法启动，请核对副本和本机游戏配置。");process.exitCode=1});
