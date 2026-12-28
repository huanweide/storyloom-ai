"use client";
import { useEffect, useState } from "react";

const choices = {
  home: ["首页横幅",11,124,123],
  novel: ["小说探讨",11,91],
  setup: ["游戏探讨",1,23],
  lobby: ["游戏大厅",88,3],
  game: ["游戏正文两侧",5,10],
  writing: ["小说写作台",10,11],
  avatar: ["织梦人头像",14,13],
} as const;
const names = ["原界面","天机云台","暮色卷轴","晴岚书卷","星海引路","雾港灯塔","织梦星盘","星环书徽","万界织梦","星夜","月相长卷","玉环笺","朱金书徽","墨发执笔","粉发织梦人"];
const artName: Record<number,string> = {123:"星夜织梦",88:"云山晨曦",91:"松间书阁",23:"山中藏卷"};
const wallpaper = (id:number) => artName[id] ? "url(/weaver/ward/"+id+".webp)" : "url(/weaver/"+id+".png)";
const key = "storyloom.weaver.v1";
type Place = keyof typeof choices;
const pages = Object.keys(choices) as Place[];
type Prefs = Partial<Record<Place,number>>;
function read(): Prefs {
  try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; }
}
function pick(p:Prefs,k:Place) {
  const value = p[k];
  return value === 0 || choices[k].slice(1).some(v=>v===value) ? value! : choices[k][1];
}
function apply(p: Prefs) {
  const root = document.documentElement;
  for (const k of pages) {
    const v = pick(p,k);
    const attr = "data-weave-"+k;
    if (v) root.setAttribute(attr,String(v)); else root.removeAttribute(attr);
    root.style.setProperty("--weave-"+k,k==="home" && v===124 ? "url(/weaver/arrival.webp)" : v ? wallpaper(v) : "none");
  }
}
export function WeaverTheme() {
  useEffect(()=>{
    const load = () => apply(read());
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage",load);
  },[]);
  return null;
}
export function WeaverGallery(){
  const [prefs,set] = useState<Prefs>({});
  const [place,select] = useState<Place>("home");
  const [error,warn] = useState(false);
  useEffect(()=>set(read()),[]);
  function change(p:Prefs) {
    set(p); apply(p);
    try { localStorage.setItem(key,JSON.stringify(p)); warn(false); } catch { warn(true); }
  }
  return <section id="weaver" className="mb-5 rounded-2xl border border-[var(--nv-border-2)] bg-[var(--nv-abyss)] p-5">
    <div className="flex flex-wrap items-center gap-3">
      <span className="weave-face h-12 w-12 rounded-full" />
      <div><h2 className="font-semibold">织梦人 · 天机织机之灵</h2>
      <p className="text-xs text-[var(--nv-text-secondary)]">我替你拾起伏笔，理清因果。至于下一步，由你落笔。</p></div>
    </div>
    <div className="my-4 flex flex-wrap gap-2">{pages.map(k=><button key={k} type="button" aria-pressed={place===k} onClick={()=>select(k)} className="rounded-lg border border-[var(--nv-border-2)] px-3 py-2 text-xs aria-pressed:bg-[var(--nv-creative)] aria-pressed:text-white">{choices[k][0]}</button>)}</div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {[0,...choices[place].slice(1).map(Number)].map(id=><button key={id} type="button" aria-pressed={pick(prefs,place)===id} onClick={()=>change({...prefs,[place]:id})} className="overflow-hidden rounded-xl border border-[var(--nv-border-2)] text-xs aria-pressed:ring-2 aria-pressed:ring-[var(--nv-creative)]">
        <span className="block aspect-[2/1] bg-[var(--nv-void)] bg-center bg-no-repeat" style={{backgroundImage:place==="home" && (id===11 || id===124) ? "url(/weaver/arrival.webp)" : id?wallpaper(id):"none",backgroundSize:place==="avatar"||id===10?"contain":"cover"}}/>
        <span className="block py-2">{pick(prefs,place)===id?"✓ ":""}{place==="home" && id===11 ? "出场动画 · 播放一次" : place==="home" && id===124 ? "静态末帧" : artName[id] ?? names[id]}</span>
      </button>)}
    </div>
    <div className="mt-4 flex flex-wrap gap-4 text-xs"><span role="status">{error?"无法保存，当前页面可用":"分页面保存到本机 · 正文区域自动淡化"}</span><button type="button" onClick={()=>change({})}>恢复推荐搭配</button><button type="button" onClick={()=>change(Object.fromEntries(pages.map(k=>[k,0])))}>全部恢复原界面</button></div>
  </section>
}