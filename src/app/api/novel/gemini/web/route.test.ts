import {expect,it} from "vitest";
import {POST} from "./route";
const base="http://127.0.0.1:3001";
function call(data:object,origin=base){
 return POST(new Request(base,{method:"POST",headers:{host:"127.0.0.1:3001",origin,"content-type":"application/json"},body:JSON.stringify(data)}));
}
it("网页桥拒绝外站、缺少访客选择、工具调用和超长正文",async()=>{
 const data={instruction:"@GemBridgerg 读文件",body:"草稿",guest:false};
 expect((await call(data,"https://example.org")).status).toBe(403);
 expect((await call({instruction:"普通任务",body:"试写"})).status).toBe(400);
 expect((await call(data)).status).toBe(400);
 expect((await call({...data,instruction:"续写",body:"字".repeat(91000)})).status).toBe(400);
});
