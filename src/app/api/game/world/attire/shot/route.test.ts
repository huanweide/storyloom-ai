import { beforeEach, expect, it, vi } from "vitest";
import { currentOutfit } from "@/core/game/current-outfit";
import { GET, POST } from "./route";

const mocks=vi.hoisted(()=>({findUnique:vi.fn(),updateSheets:vi.fn(),readFile:vi.fn(),generate:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{gameSession:{findUnique:mocks.findUnique}}}));
vi.mock("@/core/game/state-write",()=>({stateWriter:{updateSheets:mocks.updateSheets}}));
vi.mock("@/core/game/avatar-ref",()=>({loadCharacterAvatarRef:vi.fn()}));
vi.mock("@/core/llm/image-client",()=>({generateImageWithReference:mocks.generate,IMAGE_DEFAULTS:{},sniffMime:vi.fn()}));
vi.mock("@/core/llm/bailian-cli",()=>({bailianImageEdit:mocks.generate}));
vi.mock("fs/promises",()=>({readFile:mocks.readFile,writeFile:vi.fn(),mkdir:vi.fn(),rename:vi.fn()}));

const url="http://localhost/api/game/world/attire/shot?sessionId=demo&with=小雨";
const post=(expectedKey:string)=>POST(new Request(url,{method:"POST",body:JSON.stringify({sessionId:"demo",with:"小雨",expectedKey})}));
const sheet=(name:string)=>({name:"小雨",avatarVersion:3,attire:{worn:{top:{slot:"top",name,state:"worn"}}}});
const session=(name:string)=>({sagaId:"saga123",saga:{id:"saga123",characterSheets:{小雨:sheet(name)}},extensions:{}});
beforeEach(()=>{vi.clearAllMocks();mocks.findUnique.mockResolvedValue(session("短衫"));mocks.readFile.mockResolvedValue(new Uint8Array());});

it("查看后换装，旧请求返回冲突，既不绘制也不覆盖现有卡片",async()=>{
  const {key}=await (await GET(new Request(url))).json();
  expect(key).toBeTruthy();
  mocks.findUnique.mockResolvedValue(session("长袍"));
  expect((await post(key)).status).toBe(409);
  expect(mocks.generate).not.toHaveBeenCalled();
  expect(mocks.updateSheets).not.toHaveBeenCalled();
});

it("当前衣装命中缓存即绑定，换回衣装仍取同一张",async()=>{
  const {key}=await (await GET(new Request(url))).json();
  const response=await post(key);
  expect(await response.json()).toMatchObject({ok:true,cached:true,key});
  expect(mocks.generate).not.toHaveBeenCalled();
  expect(mocks.updateSheets).toHaveBeenCalledTimes(1);
  const apply=mocks.updateSheets.mock.calls[0][1];
  const saved=apply({sheets:{小雨:sheet("长袍")}}).sheets.小雨;
  expect(currentOutfit("saga123","小雨",saved,new Set([key]),"")).toBeUndefined();
  const returned={...saved,...sheet("短衫"),attire:{...sheet("短衫").attire,pose:"sit"}};
  expect(currentOutfit("saga123","小雨",returned,new Set([key]),"")?.key).toBe(key);
});
