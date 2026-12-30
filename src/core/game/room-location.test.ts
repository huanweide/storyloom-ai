import { describe,it,expect } from "vitest";
import { buildSleepScene } from "./sleep-scene";

const source={venue:"inn",room:"plum",night:true,outside:false,infiltrated:false,noise:0,
  guardAlerted:false,people:["余娘"],sleeping:["余娘"],sedated:[],awake:[],patrol:[],
  sheets:{余娘:{age:32,gender:"女"}},me:"林岚",place:"栖云酒楼"};
describe("只在真实有人寝房展开操作",()=>{
  it.each(["manor/hall","manor/library","manor/garden","courtyard/","merchant-street/cloth","blackmarket/black","workshop/stores","brothel/chamber","brothel/bath","brothel/quiet","brothel/hall","inn/coffer","palace/court","palace/garden","palace/throne","palace/training"])("%s 不生成卧榻",addr=>{
    const [venue,room]=addr.split("/");
    expect(buildSleepScene({...source,venue,room,place:venue==="palace"?"宫中":"店内"}).active).toBe(false);
  });
  it.each(["manor/wing","courtyard/main","courtyard/east","courtyard/west","homes/bridge","brothel/room","palace/orchid","inn/plum","inn/bamboo","inn/rain"])("%s 有人时可见",addr=>{
    const [venue,room]=addr.split("/");
    const scene=buildSleepScene({...source,venue,room});
    expect(scene.mode).toBe("room_bed");
    expect(scene.actors.map(a=>a.name)).toEqual(["余娘"]);
  });
  it("白天进入真实客房，清醒者保留坐姿",()=>{
    const scene=buildSleepScene({...source,night:false,sleeping:[]});
    expect(scene.mode).toBe("room_bed");
    expect(scene.actors[0]?.awake).toBe(true);
  });
  it("门外没有真实守卫不凭空补人，房间里的无卡姓名也不生成新人物",()=>{
    expect(buildSleepScene({...source,outside:true,privateDoor:true}).active).toBe(false);
    expect(buildSleepScene({...source,sheets:{}}).active).toBe(false);
    expect(buildSleepScene({...source,people:[]}).active).toBe(false);
  });
});
