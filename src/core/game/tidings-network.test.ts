import {describe, expect, it} from "vitest";
import {originate, tell, heard, speech, hearsay, knownWords, recordWords, reach, witnesses, readTidings} from "./tidings-network";
import {tableTalk, recordTableTalk} from "./tidings-talk";
import {parseExtensions, serializeExtensions, inheritCrossChapterMemory} from "./session-extensions";
import {readIntel, intelAction, harvest, noteIntel} from "./world-intelligence";
import {worldStep, inference} from "./rain-world";

const draft=()=>({session:"test",me:"阿青",sheets:{阿青:{},张三:{},王二:{},陈海:{}},round:2,ext:{clock:{day:1,period:0}} as Record<string,any>});
describe("消息归听者，来源与传播分开",()=>{
  it("十个转述者共用一条来路，改词不算新见证；第二位亲见者才独立",()=>{
    const s=draft();
    const r=originate(s,{event:"箱单",actor:"张三",claim:"北渡有一箱新货。",city:"落石镇",place:"北渡",open:true});
    expect(originate(s,{event:"箱单",actor:"张三",claim:"改口",city:"落石镇",place:"北渡",open:true})).toBe(r);
    for(let i=0;i<10;i++){
      tell(s,r,"张三","客"+i,{kind:"talk"});
      tell(s,r,"客"+i,s.me,{kind:"talk",said:"北渡卸下货物，第"+i+"人说起。"});
    }
    expect(witnesses(s.ext,s.me,"箱单")).toBe(1);
    expect(reach(r)).toBe(12);
    expect(hearsay(s.ext,s.me)).toHaveLength(1);
    const z=originate(s,{event:"箱单",actor:"王二",claim:r.claim,city:"落石镇",place:"北渡",open:true});
    tell(s,z,"王二",s.me,{kind:"talk"});
    expect(witnesses(s.ext,s.me,"箱单")).toBe(2);
    expect(readIntel(s.ext.worldIntel)).toHaveLength(2);
    expect(knownWords(s,"不相干的高手")).toEqual([]);
    expect(knownWords(s,"客2")).toEqual([r.claim]);
  });
  it("只同时在场的知情者可说。只听半句也只记半句，口信和暗线均不随账本透露",()=>{
    const s=draft();
    const r=originate(s,{event:"order:wf:991",actor:"张三",claim:"新货刚靠岸。箱子上有枚蓝印。",city:"落石镇",place:"北渡",open:true});
    const secret=originate(s,{actor:"王二",claim:"银票藏在旧砖底下。",city:"落石镇",place:"私室",open:false});
    expect(tableTalk(s,["王二"])).toBeUndefined();
    expect(tableTalk(s,["张三","王二"])?.speaker).toBe("张三");
    recordTableTalk(s,["张三"],r.key,"overhear");
    expect(knownWords(s,s.me)).toEqual(["新货刚靠岸。"]);
    expect(JSON.stringify(s.ext.worldIntel)).not.toMatch(/蓝印|wf:|银票|order:/);
    expect(speech(r,s.me)).not.toContain("蓝印");
    recordTableTalk(s,["张三"],r.key,"reply","码头有人拿旧银票换新货。");
    expect(knownWords(s,s.me).join("")).toContain("蓝印");
    expect(heard(secret,s.me)).toBe(false);
    expect(knownWords(s,"张三").join("")).toContain("旧银票");
    expect(()=>tell(s,secret,"陈海",s.me,{kind:"talk"})).toThrow();
    expect(()=>recordTableTalk(s,["王二"],r.key,"listen")).toThrow();
  });
  it("谎话能传开，未知来源仍未知，读档不把口述变成目击，也不泄露到别人的话里",()=>{
    const s=draft();
    const r=recordWords(s,"阿青","张三","湖心能捞出一把无价神兵。","北渡",true)!;
    tell(s,r,"张三","王二",{kind:"talk"});
    expect(reach(r)).toBe(3);
    expect(r.target).toBeUndefined();
    expect(r.event).toBeUndefined();
    expect(witnesses(s.ext,"王二","湖心")).toBe(0);
    expect(s.ext.itemRumors).toBeUndefined();
    expect(knownWords(s,"陈海")).toEqual([]);
    const saved=serializeExtensions(parseExtensions(JSON.parse(JSON.stringify(s.ext))));
    expect(saved.tidings).toEqual(s.ext.tidings);
    expect(inheritCrossChapterMemory(saved).tidings).toEqual(saved.tidings);
    expect(readTidings({records:[{key:"x",edges:null}],serial:1,jobs:[]})?.records??[]).toEqual([]);
  });
  it("同桌复述的分句不能又记作旧账，真正不同的线索照常收入",()=>{
    const s=draft();
    const r=originate(s,{actor:"王二",claim:"听说渡口的药材已经运走。昨晚船家回来过。",city:"落石镇",place:"西渡口",open:true});
    tell(s,r,"王二",s.me,{kind:"talk"});
    const old=readIntel(s.ext.worldIntel);
    expect(harvest(old,"听说，渡口　的药材已经运走。","张三",[],[])).toHaveLength(1);
    expect(noteIntel(old,{source:"张三",claim:"昨晚船家回来过"})).toHaveLength(1);
    expect(harvest(old,"听说渡口的药材被官府封存了。","张三",[],[])).toHaveLength(2);
  });
  it("旧版消息卖出和模型核实不能绕过新渠道交易",()=>{
    const s=draft();
    const r=originate(s,{event:"矿样",actor:"张三",claim:"山上运下两筐黑石头。",city:"落石镇",place:"桥头",open:true});
    tell(s,r,"张三",s.me,{kind:"talk"});
    const all=readIntel(s.ext.worldIntel);const id=all[0].id;
    expect(all[0].thread).toBe(r.key);
    expect(()=>intelAction(all,id,"sell",{session:"s",party:[],available:[],current:"",round:1})).toThrow();
    expect(()=>worldStep(s,{op:"sell",id})).toThrow();
    expect(()=>inference(s,{op:"search",id})).toThrow();
  });
});
