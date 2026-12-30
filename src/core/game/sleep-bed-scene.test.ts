import {expect,it} from "vitest";
import { buildSleepScene } from "./sleep-scene";
import { resolveSleepModelSpec } from "./sleep-model-registry";
const source = {
  venue: "inn", room: "plum", night: true, outside: false, infiltrated: true, noise: 0,
  guardAlerted: false, people: ["甲","乙"], sleeping: ["甲","乙"], sedated: [], awake: [], patrol: [],
  sheets: {甲: {characterId:"one",gender:"女", recipeId:"moon", attire:{worn:{
    outer:{itemId:"j",name:"青袍"},intimate:{name:"里衣"},top:{name:"旧衣",state:"off"},
  },insertables:[{name:"隐私"}]}, preview:{worn:{top:{name:"试穿"}}}},乙:{id:"two",gender:"男"}},
  me:"丙",place:"梅间",
};
const actors = buildSleepScene(source).actors;

it("两张卡不丢身份",()=>expect(actors.map(x=>x.characterId)).toEqual(["one","two"]));
it("历史床面绝对坐标转换为局部坐标",()=>expect(resolveSleepModelSpec("bed_female").mount.position[1]).toBe(0));
