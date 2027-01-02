import {it,expect} from "vitest";
import {wearingMarketMask} from "./market-mask";
import {harmFor,injury,streetConsequences,answerText,recordFor} from "./dungeon-world";
import {normalizeTrainingState} from "./training-buttons";
import {normalizeReputeBook} from "./reputation";

it("36 到30昏迷，昏迷每步3，归零不溢出",()=>{
  let st=normalizeTrainingState({health:36});
  expect(injury(st,"scold").state.health).toBe(36);
  st=injury(st,"flog").state;
  expect([st.health,st.fainted]).toEqual([30,true]);
  for(let i=0;i<10;i++)st=injury(st,"continue_punishment").state;
  expect(st.health).toBe(0);expect(harmFor("flog",1)).toBe(1);expect(harmFor("flog",0)).toBe(0);
});
it("地牢只认当前戴着的黑市实物，不认手持或脱下的配饰",()=>{
  const sheets={甲:{attire:{worn:{accessory:{name:"青铜面具",state:"off"},held:{name:"面具"}}}}};
  expect(wearingMarketMask({justice:{masked:true}},sheets,"甲","甲")).toBe(false);
  expect(wearingMarketMask({townBag:{面具:1},justice:{masked:false}},sheets,"甲","甲")).toBe(false);
  expect(wearingMarketMask({townBag:{面具:1},justice:{masked:true}},sheets,"甲","甲")).toBe(true);
});
it("一次示众仅对暴露身份扣一次，摘面具后补记，名气不变",()=>{
  const args={actor:"甲",target:"乙",round:1,charged:[],masked:true};
  const first=streetConsequences(args);
  expect(first.book.chars.甲).toBeUndefined();
  const second=streetConsequences({...args,masked:false,repute:first.book,charged:first.charged});
  const third=streetConsequences({...args,masked:false,repute:second.book,charged:second.charged});
  expect(third.deltas).toEqual([]);
  const book=normalizeReputeBook(third.book);
  expect(book.chars.甲.marks).toBeUndefined();expect(book.chars.乙.marks).toBeUndefined();
  expect(book.chars.甲.standing).toBe(-8);expect(book.chars.乙.standing).toBe(-5);expect(book.chars.甲.fame).toBe(0);
});
it("无合法模型回执不判成功，死者读档不复活",()=>{
  expect(answerText("消息错误")).toBeNull();
  expect(answerText('{"reply":"不知道","knows":false}')?.knows).toBe(false);
  expect(recordFor({phase:"street",session:"甲"},"甲",true).phase).toBe("remains");
});

it("记录目击者不修改事务原快照",()=>{
  const old=recordFor(undefined,"本局");const copy=recordFor(old,"本局");
  copy.seen.push("掌柜");expect(old.seen).toEqual([]);
});
