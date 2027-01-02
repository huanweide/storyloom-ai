import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { voiceBanks, voiceForAction, voiceTakes, buttons } from "./doll-voice";

describe("角色短声",()=>{
  it("四个字各有长短或语调变化，所有动作只引用同一声线内的有效片段",()=>{
    expect(buttons.map(x=>x.label)).toEqual(["嗯","啊","哈","呀"]);
    for (const gender of ["female","male"] as const) {
      const bank=voiceTakes[gender];
      for (const b of buttons) expect(new Set(bank[b.mood].clips).size).toBeGreaterThanOrEqual(2);
      const {file:id,cues}=voiceBanks[gender];
      const ids=new Set<string>(Object.values(bank).flatMap(t=>Array.from<string>(t.clips)));
      expect(ids).toEqual(new Set(Object.keys(cues)));
      expect(id.startsWith(gender==="female"?"f-":"m-")).toBe(true);
      const path=join(process.cwd(),"public/audio/sfx/wardrobe",id+".wav");
      expect(existsSync(path),id).toBe(true);
      const file=readFileSync(path);
      expect(file.toString("ascii",0,4)).toBe("RIFF");
      expect(file.readUInt16LE(22)).toBe(1);
      expect(file.readUInt32LE(24)).toBe(24000);
      expect(file.readUInt16LE(34)).toBe(16);
      let end=0;
      for (const [label,[offset,duration]] of Object.entries(cues)){
        expect(offset,label).toBeGreaterThanOrEqual(end);
        end=offset+duration;
        expect(44+end*48).toBeLessThanOrEqual(file.length);
        let peak=0;
        for (let i=44+offset*48;i<44+end*48;i+=2) peak=Math.max(peak,Math.abs(file.readInt16LE(i)));
        expect(peak,label).toBeGreaterThan(1500);
        expect(peak,label).toBeLessThan(32000);
        expect(Math.abs(file.readInt16LE(44+offset*48))).toBeLessThan(20);
        expect(Math.abs(file.readInt16LE(44+end*48-2))).toBeLessThan(20);
      }
    }
  });
  it("只响应主动变化，默认、重复选择和复位不出声",()=>{
    expect(voiceForAction("auto","curious")).toBe("question");
    expect(voiceForAction("curious","happy")).toBe("laugh");
    expect(voiceForAction("happy","happy")).toBeUndefined();
    expect(voiceForAction("wink","auto")).toBeUndefined();
    expect(voiceForAction("Walk_Loop","Idle_Loop")).toBeUndefined();
    expect(voiceForAction("Idle_Loop","Dance_Loop")).toBe("ya");
    expect(voiceForAction("none","sit_side")).toBe("hum");
    expect(voiceForAction("sit_side","none")).toBeUndefined();
  });
});

// 在 Web Audio 的播放边界记录文件、起点、片长和速率，验证实际调度。
function mockPlayback(defer=false){
  const calls:string[]=[];
  const starts:Array<{file:string;rate:number;at:number;length:number}>=[];
  const stops:string[]=[];
  const waiting=new Map<string,()=>void>();
  const scalar=()=>({value:0});
  class Player {
    state="running";
    currentTime=0;
    destination={};
    createDynamicsCompressor(){return {threshold:scalar(),ratio:scalar(),knee:scalar(),attack:scalar(),release:scalar(),connect(){}};}
    createGain(){return {gain:scalar(),connect(){}};}
    createBufferSource(){return {buffer:"",playbackRate:scalar(),connect(){},stop(){stops.push(this.buffer)},
      start(_when:number,at:number,length:number){starts.push({file:this.buffer,rate:this.playbackRate.value,at,length})}
    }}
    decodeAudioData(url:string){return Promise.resolve(url)}
  }
  vi.stubGlobal("window",{AudioContext:Player});
  vi.stubGlobal("fetch",(url:string)=>new Promise(resolve=>{
    const name=url.split("/").pop()!;
    calls.push(name);
    const done=()=>resolve({ok:true,arrayBuffer:async()=>name});
    if (defer) waiting.set(name,done);
    else done();
  }));
  return {calls,starts,stops,waiting};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));

describe("同一个角色不换人声",()=>{
  afterEach(()=>{vi.unstubAllGlobals();vi.resetModules()});
  it("切人取消未解码的人声，停止上一人的尾音",async()=>{
    const {starts,stops,waiting}=mockPlayback(true);
    const engine=await import("./doll-sfx");
    engine.playVoice("female","hum");
    engine.stopDollVoice("female");
    waiting.get("f-mv-238641.wav")!();
    await flush();
    expect(starts).toEqual([]);
    engine.playVoice("male","ah");
    waiting.get("m-lucky-252046.wav")!();
    await flush();
    expect(starts.map(s=>s.file)).toEqual(["m-lucky-252046.wav"]);
    engine.stopDollVoice("male");
    expect(stops).toEqual(["m-lucky-252046.wav"]);
  });
  it("关音效取消待播，重新打开不补播旧声",async()=>{
    const {starts,waiting}=mockPlayback(true);
    const engine=await import("./doll-sfx");
    engine.playVoice("female","ya");
    engine.setDollSfxEnabled(false);
    expect(engine.playVoice("male","hum")).toBe(false);
    engine.setDollSfxEnabled(true);
    waiting.get("f-mv-238641.wav")!();
    await flush();
    expect(starts).toEqual([]);
  });
  it("全部动作每种性别只读取一个声源，人声不随机调速",async()=>{
    const {calls,starts}=mockPlayback();
    const engine=await import("./doll-sfx");
    for (const gender of ["female","male"] as const){
      const begin=starts.length;
      for(const [mood,take] of Object.entries(voiceTakes[gender])){
        for(let i=0;i<take.clips.length;i++){
          expect(engine.playVoice(gender,mood as keyof typeof voiceTakes.female)).toBe(true);
          await flush();
          expect(starts.at(-1)?.file).toBe(voiceBanks[gender].file+".wav");
        }
      }
      const played=starts.slice(begin);
      expect(played.length).toBe(Object.values(voiceTakes[gender]).reduce((n,t)=>n+t.clips.length,0));
      expect(new Set(played.map(s=>s.file)).size).toBe(1);
      expect(played.every(s=>s.rate===1)).toBe(true);
      expect(new Set(played.map(s=>s.at)).size).toBeGreaterThanOrEqual(5);
      expect(played.every(s=>s.length>.1&&s.length<1.5)).toBe(true);
    }
    expect(calls).toEqual(["f-mv-238641.wav","m-lucky-252046.wav"]);
  });
});
