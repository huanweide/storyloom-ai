import { describe, expect, it } from "vitest";
import { normalizeWorldSettings } from "./npc-line";
import { composeGameProse, proseStyleError, bookProse, gameProse, normalizeProseStyle, PROSE_TEXT } from "./game-prose";
import { getTemplate } from "../templates/styles";
import { buildOffscreenScenePrompt } from "./offscreen-scene";

const base = { round: 2, playerName: "行人", cast: [{ name: "铁算盘", personality: "舍不得收账" }] };
const notes = "先写算盘上那颗裂珠子。";
const firstStyle = {id:"one",title:"河山",layer:"depth1" as const,raw:"白头山上记笔名。\n把绳结系好。"};
const secondStyle = {id:"two",title:"河岸",layer:"system" as const,raw:"河边的麻雀只给乙书。"};
const custom = {customId:"one", customStyles:[firstStyle,secondStyle],notes};
const layers = ["depth2","system","depth1","depth0"] as const;
describe("去AI味 v4 与自存文风的独立层级",()=>{
  it("v4 只注入写法，旧档默认开，关掉不丢文风、笔记和第三人称",()=>{
    const original = gameProse(undefined,"story");
    expect(original.system).toContain("v4.0.0");
    for (const text of ["4–7","逗号","空镜","省主语"]) expect(original.system).toContain(text);
    expect(original.system).not.toMatch(/\[HUMAN_SLOT\]|node bin|虚词CV|腾讯朱雀/);
    for (const preset of ["payoff","grim","chivalry","adult_romance"] as const) {
      const {system,user}=buildOffscreenScenePrompt({...base,proseStyle:{antiAi:false,notes,preset}});
      expect(system+user).not.toMatch(/去AI味文风模板|v4\.0\.0|4–7|同一个起头|连续设问/);
      expect(system).toContain("第三人称");
      expect(user).toContain(notes);
      expect(gameProse({antiAi:false,preset},"story").preset).toBe(preset);
    }
  });
  for(const a of layers) it.each(layers)("去AI味 "+a+" ＋ 自定义 %s，位置各自生效且只出现一次", layer=>{
    const style={...custom,antiLayer:a,customStyles:[{...firstStyle,layer},secondStyle]};
    const saved=normalizeWorldSettings(JSON.parse(JSON.stringify({proseStyle:style}))).proseStyle!;
    for(const scope of ["story","offscreen","battle"] as const){
      const prose=gameProse(saved,scope);
      const msg=composeGameProse("SYS_END","USER_END",prose);
      function at(value:string, key:typeof layers[number]) {
        const sys=key==="depth2"||key==="system", text=sys?msg.system:msg.user;
        expect((msg.system+msg.user).split(value)).toHaveLength(2);
        expect(text).toContain(value);
        expect(text.indexOf(value)<text.indexOf(sys?"SYS_END":"USER_END")).toBe(key==="depth2"||key==="depth1");
      }
      at(firstStyle.raw,layer);
      at(PROSE_TEXT,a);
      expect(msg.system+msg.user).not.toContain(secondStyle.raw);
      expect(prose.legacyTone).toBe(false);
    }
  });
  it("档位和自定义独立保存，恢复默认不激活其余模板，异常层级不提升到系统层",()=>{
    const cfg=normalizeProseStyle({...custom,antiAi:false,preset:"grim",presetLayers:{grim:"depth2"},notesLayer:"depth1"});
    expect(cfg?.preset).toBeUndefined();
    expect(cfg?.customId).toBe("one");
    const msg=composeGameProse("SYS","TASK",gameProse({...cfg,customId:undefined,preset:"grim"},"story"));
    expect(msg.system.indexOf("【黑深残】")).toBe(0);
    expect(msg.user.indexOf(notes)).toBeLessThan(msg.user.indexOf("TASK"));
    expect(msg.user+msg.system).not.toContain(firstStyle.raw);
    const invalid=normalizeProseStyle({...custom,customStyles:[{...firstStyle,layer:"constructor"}]});
    expect(invalid?.customStyles?.[0].layer).toBe("depth1");
    expect(normalizeProseStyle({...custom,customStyles:[]})?.customId).toBeUndefined();
    expect(gameProse({antiAi:false},"story").system).toBe("");
    expect(gameProse({antiAi:false},"story").tail).toBe("");
    expect(gameProse({antiAi:false},"offscreen").system).toContain("第三人称心声");
  });
  it("重名、空文风、越界和失效选择不能覆盖存档",()=>{
    expect(proseStyleError(custom)).toBe("");
    for(const change of [{title:"  "},{title:"文青"},{title:" 河岸 "},{raw:""},{raw:"字".repeat(12001)},{id:"two"}]){
      expect(proseStyleError({...custom,customStyles:[{...firstStyle,...change},secondStyle]})).toBeTruthy();
    }
    expect(proseStyleError({...custom,customId:"missing"})).toBeTruthy();
  });
});

describe("按游戏本切换主调", () => {
  const modes = [
    ["payoff", "装逼打脸", "前倨后恭"],
    ["grim", "黑深残", "不可挽回"],
    ["chivalry", "文青", "侠气"],
    ["adult_romance", "色情", "情欲古风"],
  ] as const;

  it.each(modes)("%s 只给生成送一档，按场景换落笔要求", (preset, label, feature) => {
    const world = normalizeWorldSettings({ allLive:false, proseStyle:{preset, notes, prompt:"伪造文风"} });
    const saved = normalizeWorldSettings(JSON.parse(JSON.stringify(world)));
    expect(saved.proseStyle).toEqual({preset, notes});
    const reminders = new Set<string>();
    for (const scope of ["story", "battle", "offscreen"] as const) {
      const { system, tail } = bookProse(saved,scope);
      expect(system).toContain(PROSE_TEXT);
      expect(system.split("【" + label + "】")).toHaveLength(2);
      expect(system).toContain(feature);
      expect(system).not.toMatch(/伪造文风|巡按大人|卖馄饨|担上白梅/);
      for (const [other, name] of modes) if (other !== preset) expect(system).not.toContain("【" + name + "】");
      expect(tail).toContain(notes);
      expect(system).not.toContain(notes);
      reminders.add(tail);
    }
    expect(reminders.size).toBe(3);
    const scene=buildOffscreenScenePrompt({...base,proseStyle:saved.proseStyle});
    expect(scene.system).toContain(feature);
    expect(scene.system).not.toContain("头一回输剑");
    expect(scene.user).toContain("第三人称");
    expect(scene.user).toMatch(/单个 JSON 对象。$/);
    expect(normalizeProseStyle({...saved.proseStyle,disabled:true})).toEqual({preset,notes,disabled:true});
    expect(gameProse({...saved.proseStyle,disabled:true},"story").system).toBe("");
  });

  it("色情取小说原有节奏，不把角色例名或固定身世当游戏设定",()=>{
    const style=gameProse({preset:"adult_romance"},"story");
    expect(style.system).toContain(getTemplate("adult_romance")!.pacingGuide);
    expect(style.system).not.toMatch(/乖月月|老杂役|QCQC/);
    expect(gameProse({preset:"chivalry"},"story").system).not.toContain(getTemplate("adult_romance")!.pacingGuide);
  });

  it("老档、无效档名和恢复默认都能读，切换不丢本书补充",()=>{
    const original=gameProse({notes},"story");
    for(const preset of ["default","new","__proto__","constructor",[],null,45]) {
      expect(normalizeProseStyle({preset})).toBeUndefined();
      expect(gameProse({preset,notes},"story")).toEqual(original);
    }
    const old = normalizeProseStyle({preset:"grim",notes});
    const changed=normalizeProseStyle({...old,preset:"payoff"});
    expect(changed).toEqual({preset:"payoff",notes});
    expect(gameProse(changed,"story").system).not.toContain("不可挽回");
  });
});

describe("游戏本内置文风", () => {
  it.each(["world", "auto", "self"] as const)("旧档 %s 新幕、续写都只有一份模板，贴着人写，不套用试稿", focus => {
    for (const more of [false,true]) {
      const {system,user} = buildOffscreenScenePrompt({...base,focus,
        continueFrom: more ? {title:"旧账",body:"我又算了一遍。"} as NonNullable<Parameters<typeof buildOffscreenScenePrompt>[0]["continueFrom"]> : undefined});
      expect(system.match(/去AI味文风模板/g)).toHaveLength(1);
      expect(system).toMatch(/本名.*小名/);
      expect(system).toContain("省主语");
      expect(system).toContain("排比");
      expect(system).not.toMatch(/墨渊|青鸾|小青|阮白|神君|石楠花|[？?]/);
      expect(user.lastIndexOf("第三人称")).toBeGreaterThan(user.indexOf("铁算盘"));
      expect(system).toContain("连环问答");
      expect(user).toMatch(/第三人称.*\n请直接输出符合要求的单个 JSON 对象。$/);
    }
  });
  it("本书补充放在人物之后，不能进入系统或下一本书", () => {
    const world = normalizeWorldSettings({allLive:false, proseStyle:{notes, other:"不入档"}});
    expect(world.proseStyle).toEqual({notes});
    const saved = normalizeWorldSettings(JSON.parse(JSON.stringify({...world,chapterTitleStyle:"plain"})));
    expect(saved.allLive).toBe(false);
    const pr=buildOffscreenScenePrompt({...base,proseStyle:saved.proseStyle});
    expect(pr.system).not.toContain(notes);
    expect(pr.user.indexOf(notes)).toBeGreaterThan(pr.user.indexOf("铁算盘"));
    expect(pr.user.lastIndexOf("第三人称")).toBeGreaterThan(pr.user.indexOf(notes));
    expect(buildOffscreenScenePrompt(base).user).not.toContain(notes);
  });
  it("续写只提醒上文确实出现的毛病，保留原文，不把对话算成旁白",()=>{
    const resume = (body:string, disabled=false) => buildOffscreenScenePrompt({
      ...base, proseStyle:disabled ? {disabled:true} : undefined,
      continueFrom: {title:"旧账",body} as NonNullable<Parameters<typeof buildOffscreenScenePrompt>[0]["continueFrom"]>,
    }).user;
    const old="他合上账簿。他取来朱笔。他盯着那笔欠款。真要勾掉？明日又如何？";
    const next=resume(old);
    expect(next).toContain(old);
    expect(next).toContain("从动作起笔");
    expect(next).toContain("直接接答案");
    expect(resume("“"+old+"”")).not.toContain("从动作起笔");
    expect(resume(old,true)).not.toContain("直接接答案");
    expect(resume("柜上有人。她拣了支笔。")).not.toContain("从动作起笔");
  });
  it("停用保留笔记，第三人称和输出契约独立有效",()=>{
    const pr=buildOffscreenScenePrompt({...base,proseStyle:{disabled:true,notes}});
    expect(pr.system).not.toContain("去AI味文风模板");
    expect(pr.user).not.toContain(notes);
    expect(pr.user).toContain("第三人称");
    expect(pr.user).toContain("JSON");
    expect(normalizeWorldSettings({proseStyle:{notes:"  ",disabled:"true"}}).proseStyle).toBeUndefined();
  });
});
