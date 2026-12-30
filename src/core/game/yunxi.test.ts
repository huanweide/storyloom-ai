import {expect,it} from "vitest";
import {castFor, bedActor, canRehearse,roomWitness} from "./yunxi";

it("项目外貌、游戏文字、旧配方和改名均按同一人物处理",()=>{
  const card={id:"a",appearance:{hair:"银白色长发"},recipeId:"female-02"};
  const a=castFor("甲","female",card);
  expect(a.index).toBe(1);
  expect(a.hair).toBe("#d9dce8");
  expect(castFor("新名","female",card)).toEqual(a);
  expect(castFor("乙","male",{appearance:"白衣，乌黑长发"}).hair).toBe("#24202c");
  expect(castFor("丁","male",{appearance:{hairColor:"#37aB91"}}).hair).toBe("#37ab91");
  expect(castFor("丙","male",card).recipeId).toMatch(/^male-/);
  expect(castFor("白蘅","female",{rainHair:"#29283f"}).hair).toBe("#29283f");
  expect(castFor("甲","female")).toEqual(castFor("甲","female"));
});
it("只从当前房间已知成年人物确定同室反应，配偶优先",()=>{
  const sheets={甲:{age:25,spouse:"乙"},乙:{age:26},丙:{age:23},丁:{age:16}};
  expect(roomWitness("甲",["丙","乙"],sheets)).toEqual({name:"乙",partner:true});
  expect(roomWitness("甲",["甲","丙"],sheets)).toEqual({name:"丙",partner:false});
  expect(roomWitness("甲",["甲","丁"],sheets)).toBeUndefined();
});
it("只取当前实穿和袜层，角色与存档隔离",()=>{
  const sheet={age:22,gender:"女",attire:{worn:{top:{name:"月白衫"},hosiery:{name:"云汐·银链玉铃"},shoes:{name:"靴",state:"off"}},sockLayers:[{name:"短袜"}]}};
  const a=bedActor("甲","female",sheet);
  expect(a.attire).toEqual({top:"月白衫",hosiery:"短袜"});
  sheet.attire.worn.hosiery={name:"棉袜",state:"off"} as typeof sheet.attire.worn.hosiery;
  expect(bedActor("甲","female",sheet).attire.hosiery).toBeUndefined();
  expect(a.id).not.toBe(bedActor("乙","female",sheet).id);
  expect(canRehearse(sheet)).toBe(true);
  expect(canRehearse({age:null})).toBe(true);
  expect(canRehearse({age:"22岁"})).toBe(true);
  for(const invalid of [{age:17},{age:"年龄不详"},{age:30,consent:false},{age:26,isMinor:true},{age:23,fainted:true}])expect(canRehearse(invalid)).toBe(false);
});
