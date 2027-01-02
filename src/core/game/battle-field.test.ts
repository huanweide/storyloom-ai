import {expect,it} from "vitest";
import type {Book} from "./field-district";
import {fieldBattleWitness} from "./battle-field";

it("游历同名人物按身份取口吻和当面交谈，隔开旁人私事",()=>{
  const f={id:"hall",actors:[{},{}],w:{people:[{name:"阿青",voice:"话少",want:"不公开的企图"},{name:"阿青",voice:"快言快语"}]},
    log:[{actorId:"field:hall:n1",who:"阿青",line:"旁人往事"},{actorId:"field:hall:n0",who:"阿青",line:"旧物还在你手里？"}]};
  const book={areas:[{fields:[f]}]} as unknown as Book;
  expect(fieldBattleWitness(book,"field:hall:n0")).toEqual({口吻:"话少",近谈:[["阿青","旧物还在你手里？"]]});
  expect(fieldBattleWitness(book,"field:hall:n7")).toBeUndefined();
});