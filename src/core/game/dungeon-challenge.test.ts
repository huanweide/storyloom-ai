import {expect, it} from "vitest";
import {advanceChallenge, startChallenge} from "./dungeon-challenge";
const base={fear:40,taming:35,stamina:95,numb:false,fainted:false};
const changed={...base,fear:49,stamina:89};
const one=advanceChallenge(startChallenge(),"punish","flog",base,changed);
const two=advanceChallenge(one,"reward","bath",changed,base);
it("无效与重复动作不加步数",()=>{
  expect(advanceChallenge(startChallenge(),"punish","scold",base,{...base,fear:38}).stage).toBe(0);
  expect(one.stage).toBe(1);
  expect(advanceChallenge(one,"punish","flog",base,changed).stage).toBe(1);
});
it("先换招再恢复，体力下限包含 80",()=>{
  expect(two.stage).toBe(2);
  for(const n of [79,80,100])expect(advanceChallenge(two,"reward","rest",changed,{...base,stamina:n}).stage).toBe(n<80?2:3);
});
it("昏倒或麻木中止",()=>{
  for(const k of ["fainted","numb"])expect(advanceChallenge(two,"reward","rest",changed,{...base,[k]:true}).stage).toBe(0);
});
