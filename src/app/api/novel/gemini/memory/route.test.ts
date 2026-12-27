import {expect,it,vi,afterEach} from "vitest";
import {POST} from "./route";
import {initial} from "@/core/novel-gemini/compose";
import {prisma} from "@/lib/prisma";
import {randomUUID} from "node:crypto";
const id="gemini-memory-test-"+randomUUID();
const base="http://127.0.0.1:3001";
function call(data:object,origin=base){
 return POST(new Request(base,{method:"POST",headers:{host:"127.0.0.1:3001",origin,"content-type":"application/json"},body:JSON.stringify(data)}));
}
afterEach(()=>vi.restoreAllMocks());
it("限制跨站写入和错误数据",async()=>{
 expect((await call({},"https://example.org")).status).toBe(403);
 expect((await call({})).status).toBe(400);
});
it("项目数据库保留记忆并拒绝过期和跨项目写入",async()=>{
 await prisma.project.create({data:{id,name:"记忆单测",genre:[]}});
 try{
  const n=await prisma.storyNode.create({data:{projectId:id,type:"chapter",title:"测试章",order:0}});
  const data={projectId:id,nodeId:n.id,kind:"book",value:{profile:initial,entries:[]},revision:0};
  expect((await call({...data,projectId:"other"})).status).toBe(404);
  expect((await call({...data,value:{}})).status).toBe(400);
  expect((await call(data)).status).toBe(200);
  expect((await call(data)).status).toBe(409);
  const saved=await (await call({...data,kind:"read"})).json();
  expect(saved.book.value).toEqual(data.value);
  expect((await call({...data,revision:saved.book.revision})).status).toBe(200);
  expect((await call({...data,revision:saved.book.revision})).status).toBe(409);
 }finally{await prisma.project.delete({where:{id}})}
});
