/** 妆阁本地实录。来源与剪辑说明见 public/audio/sfx/wardrobe/CREDITS.md。 */
export type SlapKind = "hand" | "whip";
import { voiceBanks, voiceTakes as voices, voiceForAction, type Take, type VoiceGender, type VoiceMood } from "./doll-voice";
export type {VoiceGender,VoiceMood} from "./doll-voice";

const LS_KEY = "doll.sfx.on";

interface SfxStore {
  enabled: boolean;
  prefLoaded: boolean;
  ctx: AudioContext | null;
  master: AudioNode | null;
  slaps: number;
  voices: number;
  last: string;
  pulses: number[];
}

const store: SfxStore = { enabled: true, prefLoaded: false, ctx: null, master: null, slaps: 0, voices: 0, last: "", pulses: [] };
const playing=new Set<AudioBufferSourceNode>();
let epoch=0;

function loadPref() {
  if (store.prefLoaded) return;
  store.prefLoaded = true;
  try {
    const v = window.localStorage.getItem(LS_KEY);
    if (v === "0") store.enabled = false;
  } catch { /* 隐私模式下读不到就用默认开 */ }
}

export function isDollSfxEnabled(): boolean {
  loadPref();
  return store.enabled;
}

export function setDollSfxEnabled(on: boolean): void {
  loadPref();
  store.enabled = !!on;
  if (!on) {
    epoch++;
    if (speaker) stopDollVoice(speaker);
    for (const node of playing) node.stop();
    playing.clear();
  }
  try { window.localStorage.setItem(LS_KEY, on ? "1" : "0"); } catch { /* ignore */ }
  publishStats();
}

function publishStats() {
  try {
    (window as unknown as { __dollSfx?: unknown }).__dollSfx = {
      enabled: store.enabled, slaps: store.slaps, voices: store.voices, last: store.last,
      count: store.slaps + store.voices, pulses: store.pulses.slice(),
    };
  } catch { /* SSR */ }
}

function record(kind: "slap" | "voice", detail: string) {
  if (kind === "slap") store.slaps += 1;
  else store.voices += 1;
  store.last = `${kind}:${detail}`;
  store.pulses.push(Date.now());
  if (store.pulses.length > 60) store.pulses.shift();
  publishStats();
}

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AC = w.AudioContext || w.webkitAudioContext;
  if (!AC) return null;
  if (!store.ctx) {
    try {
      const c = new AC();
      // 总线上挂一级压缩器防爆音（连打/连鞭不会削波）
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;
      const out = c.createGain();
      out.gain.value = 0.9;
      comp.connect(out);
      out.connect(c.destination);
      store.ctx = c;
      store.master = comp;
    } catch { return null; }
  }
  if (store.ctx.state === "suspended") {
    try { void store.ctx.resume(); } catch { /* 等手势 */ }
  }
  return store.ctx;
}

const slaps=["slap-1","slap-2","slap-3","slap-4","slap-5"] as const;
type Clip=typeof slaps[number] | "whip" | typeof voiceBanks[VoiceGender]["file"];
const loaded=new Map<Clip,AudioBuffer>();
const pending=new Map<Clip,Promise<AudioBuffer>>();
let decoder:OfflineAudioContext|undefined;
function sample(id:Clip,ctx?:BaseAudioContext):Promise<AudioBuffer>{
  const ready=loaded.get(id);
  if (ready) return Promise.resolve(ready);
  const inflight=pending.get(id);
  if (inflight) return inflight;
  const request=fetch("/audio/sfx/wardrobe/"+id+".wav").then(async response=>{
    if (!response.ok) throw Error("音效未能载入 "+id);
    const target=ctx ?? (decoder??=new OfflineAudioContext(1,1,24000));
    const buffer=await target.decodeAudioData(await response.arrayBuffer());
    loaded.set(id,buffer);
    return buffer;
  }).finally(()=>pending.delete(id));
  pending.set(id,request);
  return request;
}

// 在后台解码，浏览器第一次手势只需启动输出。失败可在下次点击重试。
export function warmDollSfx(gender:VoiceGender){
  if (!isDollSfxEnabled() || typeof OfflineAudioContext==="undefined") return;
  // 同一角色所有短声共用一次请求和一次解码。
  const ids:Clip[]=[...slaps,"whip",voiceBanks[gender].file];
  for (const id of ids) void sample(id).catch(()=>{});
}

type Segment = readonly [offsetMs:number, durationMs:number];
function startSample(ctx:BaseAudioContext,dest:AudioNode,buf:AudioBuffer,when:number,rate:number,level:number,segment?:Segment){
  const src=ctx.createBufferSource();
  const amp=ctx.createGain();
  src.buffer=buf;
  src.playbackRate.value=rate;
  amp.gain.value=level;
  src.connect(amp);
  amp.connect(dest);
  src.onended=()=>{playing.delete(src);src.disconnect();amp.disconnect();};
  if (segment) src.start(when,segment[0]/1000,segment[1]/1000);
  else src.start(when);
  return src;
}
let nextHand=0;
const takes=new Map<Take,number>();
function select(spec:SfxOfflineSpec,live:boolean):{clip:Clip;rate:number;gain:number;segment?:Segment}{
  if (spec.kind==="slap") {
    const strength=Math.max(.3,Math.min(1.8,spec.strength??1));
    const clip:Clip=spec.tool==="whip"?"whip":slaps[live?nextHand++%slaps.length:0];
    return {clip,rate:1.02-.035*(strength-1),gain:Math.min(1,.74*strength)};
  }
  const take=voices[spec.gender][spec.mood];
  const i=live?takeIndex(take):0;
  const bank=voiceBanks[spec.gender];
  const cues:Record<string,Segment>=bank.cues;
  return {clip:bank.file,rate:1,gain:take.gain,segment:cues[take.clips[i]]};
}
function takeIndex(take:Take){
  const i=takes.get(take)??0;
  takes.set(take,(i+1)%take.clips.length);
  return i;
}
let lastImpact=-1;
let voiceSeq=0;
let previousVoice:AudioBufferSourceNode|undefined;
let speaker:VoiceGender|undefined;

// 切人时既停止尾声，也作废尚在读取的上一条人声。不截断独立的环境音效。
export function stopDollVoice(gender:VoiceGender) {
  if (speaker!==gender) return;
  voiceSeq++;
  if (previousVoice && playing.has(previousVoice)) {
    previousVoice.stop();
    playing.delete(previousVoice);
  }
  previousVoice=undefined;
  speaker=undefined;
}

export function playActionVoice(gender:VoiceGender,previous:string,next:string) {
  const mood=voiceForAction(previous,next);
  return mood ? playVoice(gender,mood) : false;
}

function play(spec:SfxOfflineSpec):boolean {
  if (!isDollSfxEnabled()) return false;
  const ctx=ensureCtx();
  const master=store.master;
  if (!ctx || !master) return false;
  const {clip,rate,gain,segment}=select(spec,true);
  if (spec.kind==="voice") {
    if (speaker && speaker!==spec.gender) stopDollVoice(speaker);
    speaker=spec.gender;
  }
  const seq=spec.kind==="voice"?++voiceSeq:0;
  const started=ctx.currentTime;
  const version=epoch;
  if (spec.kind==="slap") lastImpact=started;
  const delay=spec.kind==="voice" && started-lastImpact<.08 ? .068 : .003;
  const fire=(buffer:AudioBuffer)=>{
    if (version!==epoch || (seq && seq!==voiceSeq) || ctx.currentTime-started>.45) return;
    const at=Math.max(started+delay,ctx.currentTime+.002);
    // 连击保留拍击尾音，人声仅留最近一次，避免同时响起多个人声。
    if (seq && previousVoice && playing.has(previousVoice)) {
      previousVoice.stop(ctx.currentTime);
      playing.delete(previousVoice);
    }
    while (playing.size>=6) {
      const oldest=playing.values().next().value!;
      oldest.stop();
      playing.delete(oldest);
    }
    const speed=spec.kind==="voice"?rate:rate*(.98+Math.random()*.04);
    const node=startSample(ctx,master,buffer,at,speed,gain,segment);
    playing.add(node);
    if (seq) previousVoice=node;
    record(spec.kind,spec.kind==="voice"?spec.gender+":"+spec.mood:spec.tool);
  };
  const ready=loaded.get(clip);
  if (ready) fire(ready);
  else void sample(clip,ctx).then(fire).catch(()=>{});
  return true;
}
export function playSlap(kind:SlapKind,opts?:{strength?:number}):boolean {
  return play({kind:"slap",tool:kind,strength:opts?.strength});
}
export function playVoice(gender:VoiceGender,mood:VoiceMood):boolean {
  if (!voices[gender] || !Object.hasOwn(voices[gender],mood)) return false;
  return play({kind:"voice",gender,mood});
}

/** 拍击 + 人声（一声落手：先拍击，再叠人声） */
export function playStrikeSfx(kind: SlapKind, gender: VoiceGender, mood: VoiceMood | null, strength?: number): boolean {
  const a = playSlap(kind, { strength });
  const b = mood ? playVoice(gender, mood) : false;
  return a || b;
}

export interface SfxStats { enabled: boolean; slaps: number; voices: number; last: string; count: number; pulses: number[] }

export function getDollSfxStats(): SfxStats {
  loadPref();
  return { enabled: store.enabled, slaps: store.slaps, voices: store.voices, last: store.last, count: store.slaps + store.voices, pulses: store.pulses.slice() };
}

export type SfxOfflineSpec =
  | { kind: "slap"; tool: SlapKind; strength?: number }
  | { kind: "voice"; gender: VoiceGender; mood: VoiceMood };

/**
 * 离线渲染一段音效并返回 RMS / 峰值（浏览器内验证"确实出声了、没爆音"用）。
 * 不触碰全局单例，也不依赖用户手势。
 */
export async function renderSfxOffline(spec: SfxOfflineSpec): Promise<{ rms: number; peak: number; dur: number }> {
  const w = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const OAC = w.OfflineAudioContext || w.webkitOfflineAudioContext;
  if (!OAC) return { rms: 0, peak: 0, dur: 0 };
  const {clip,rate,gain,segment}=select(spec,false);
  const audio=await sample(clip);
  const dur=(segment?segment[1]/1000:audio.duration)/rate+.05;
  const oc=new OAC(1,Math.ceil(44100*dur),44100);
  startSample(oc,oc.destination,audio,.01,rate,gain,segment);
  const buf = await oc.startRendering();
  const d = buf.getChannelData(0);
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < d.length; i++) {
    const v = d[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  return { rms: Math.sqrt(sum / Math.max(1, d.length)), peak, dur };
}

// 浏览器端调试 / 端到端验证入口：暴露采样器与离线渲染（Node/SSR 下跳过）
if (typeof window !== "undefined") {
  (window as unknown as { __dollSfxEngine?: unknown }).__dollSfxEngine = {
    playSlap, playVoice, playStrikeSfx, getDollSfxStats, isDollSfxEnabled, setDollSfxEnabled, renderSfxOffline,
  };
}
