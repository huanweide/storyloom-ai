import { flourish } from "./battle-flourish";
import type { SignatureForm } from "@/core/game/battle-signature";
import type { planContact } from "@/core/game/battle-choreography";
import type { ArtTone, ArtVisual } from "@/core/game/study-loadout";

type Plan = ReturnType<typeof planContact>;
type Point = { x: number; y: number };
const tau = Math.PI * 2;
const sat = (a: number) => Math.max(0, Math.min(1, a));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// 与人物的缓入缓出近似对齐。只读已算好的关键帧，绘制期间不测量页面。
function shift(plan: Plan, at: number,role:"attacker"|"defender"="defender") {
  let i = 1;
  while (i < plan.poses.length - 1 && plan.poses[i].at < at) i++;
  const a = plan.poses[i-1], b = plan.poses[i];
  const t = sat((at - a.at) / Math.max(1,b.at-a.at));
  const k = a.at === plan.release && plan.collision ? t*(2-t) : t*t*(3-2*t);
  return { x:mix(a[role].x,b[role].x,k), y:mix(a[role].y,b[role].y,k) };
}

export function battlePainter(canvas: HTMLCanvasElement | null, plan: Plan, source: Point, target: Point & {width:number;height:number},
  bounds: {width:number;height:number}, delivery: ArtVisual, portrait: HTMLImageElement | null, heavy: boolean, solo: boolean, tone:ArtTone, ward:ArtTone|undefined, ultimate:boolean, form?:SignatureForm) {
  if (!canvas || !bounds.width || !bounds.height || typeof CanvasRenderingContext2D === "undefined") return;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const scale = window.devicePixelRatio || 1;

  const end = plan.poses.at(-1)!.at;
  const { hitAt, impact, response } = plan;
  const center = shift(plan,hitAt);
  const air = response==="footwork" || response==="dodge";
  const block = response==="guard";
  const slash = Math.atan2(impact.y-source.y,impact.x-source.x);
  const length = Math.hypot(impact.x-source.x,impact.y-source.y);
  const colors:Partial<Record<ArtTone,string>>={sun:"#ff9b23",ember:"#ff6441",petal:"#ff84bd",frost:"#99eaff",tide:"#54ceff",ink:"#bdbcf5",shadow:"#bd8aff",wind:"#76fce4"};
  const hue = air ? "#54ffe7" : block ? (ward ? colors[ward] || "#ffce57" : "#67cdff") : colors[tone] || (heavy ? "#ffa32c" : "#ffdd88");
  const flourishes=flourish(pen,tone,delivery,hue,ultimate,form);
  const energy = ultimate ? 1.47 : heavy ? 1.28 : response === "graze" ? .7 : 1;
  const r = Math.max(34,target.width*.64)*energy;
  // 根据这次的起点、火花飞行半径和受力路径分配画布，不再逐帧清空整块战场。
  const reach=r*(air?2.5:4)+8;
  const originMargin=Math.max(60,r*(form==="回澜"?1.8:1.35));
  const eventAt=form==="追影"?hitAt:plan.beatTimes.at(-1)??hitAt;
  const lifetime=Math.max(1,end-eventAt);
  const dx=plan.poses.map(k=>k.defender.x),dy=plan.poses.map(k=>k.defender.y);
  const bx=air?target.x:impact.x-center.x,by=air?target.y:impact.y-center.y;
  const left=Math.max(0,Math.floor(Math.min(source.x-originMargin,bx+Math.min(...dx)-reach)));
  const top=Math.max(0,Math.floor(Math.min(source.y-originMargin,by+Math.min(...dy)-reach)));
  const w=Math.ceil(Math.min(bounds.width,Math.max(source.x+originMargin,bx+Math.max(...dx)+reach)))-left;
  const h=Math.ceil(Math.min(bounds.height,Math.max(source.y+originMargin,by+Math.max(...dy)+reach)))-top;
  canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);
  Object.assign(canvas.style,{inset:"auto",left:left+"px",top:top+"px",width:w+"px",height:h+"px"});
  pen.scale(scale,scale);pen.translate(-left,-top);pen.lineCap="round";
  const sparks = Array.from({length:heavy?32:19},(_,i)=>{
    const angle = (block ? Math.PI : 0) + slash + (i%3 ? (i*2.39996)%3.8-1.9 : i*2.39996);
    const v = (1.1 + ((i*43)%71)/38) * r;
    return { x:Math.cos(angle)*v, y:Math.sin(angle)*v, w:1+i%3 };
  });
  const strokes=[1,2,3].map(w=>sparks.filter(s=>s.w===w));
  const arc = (x:number,y:number,radius:number,from:number,to:number,color:string,width:number) =>{
    pen.beginPath();pen.arc(x,y,radius,from,to);pen.lineWidth=width;pen.strokeStyle=color;pen.stroke();
  };
  const flash = (x:number,y:number,radius:number) => {
    const light=pen.createRadialGradient(x,y,0,x,y,radius);
    light.addColorStop(0,"#fffff5");light.addColorStop(.17,hue+"cc");light.addColorStop(1,hue+"00");
    pen.fillStyle=light;pen.fillRect(x-radius,y-radius,2*radius,2*radius);
  };
  function ribbon(ctx: CanvasRenderingContext2D, len:number, bow:number, w:number, color:string) {
    ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(len*.48,bow,len,0);
    ctx.quadraticCurveTo(len*.47,bow+w,0,0);ctx.fillStyle=color;ctx.fill();
  }
  return (time:number)=>{
    pen.clearRect(left,top,w,h);
    const p=shift(plan,time), age=time-hitAt;
    const fade=sat((end-time)/(end*.22));
    if (!solo && time>hitAt*.17 && age<460) {
      const k = sat((time/hitAt-.17)/.83);
      const trail = length*k*k*(3-2*k);
      pen.save();pen.translate(source.x,source.y);pen.rotate(slash);
      pen.globalAlpha=(air?.55:1)*sat(k*4)*sat(1-age/460);
      if(delivery==="hidden"){
        for (let i=-1;i<=1;i++) {
          pen.save();pen.translate(trail-13*Math.abs(i),i*17);
          ribbon(pen,-Math.min(95,trail),0,5,"#caacff");
          pen.beginPath();pen.moveTo(0,0);pen.lineTo(-25,-5);pen.lineTo(-18,4);pen.closePath();pen.fillStyle="#fffade";pen.fill();pen.restore();
        }
      }else{
        ribbon(pen,trail,-r*.64,26,hue+"85");ribbon(pen,trail,-r*.53,9,"#fffbe0");
        ribbon(pen,trail,r*.52,-10,hue);
        if(delivery==="ranged") flash(trail,0,r*.55);
      }
      if(!air || age<0)flourishes.lead(trail,r,time,k);
      pen.restore();
    }
    if(form && time>=eventAt){
      const attacker=form==="回澜"?shift(plan,time,"attacker"):null;
      const x=(air?target.x:impact.x-center.x)+p.x, y=(air?target.y:impact.y-center.y)+p.y;
      pen.save();pen.globalAlpha=fade;
      flourishes.technique(x,y,source.x+(attacker?.x??0),source.y+(attacker?.y??0),r,slash,(time-eventAt)/lifetime);
      pen.restore();
    }
    if (air) {
      const alpha=sat(time/(hitAt*.35))*fade;
      const x=target.x+p.x,y=target.y+p.y;
      pen.save();
      if (response==="footwork" && portrait?.naturalWidth && portrait.complete) {
        for (let i=3;i>0;i--){
          const tail=shift(plan,Math.max(0,time-i*92));
          pen.globalAlpha=alpha*(.34-i*.06);
          pen.drawImage(portrait,target.x+tail.x-target.width/2,target.y+tail.y-target.height/2,target.width,target.height);
        }
      }
      pen.globalAlpha=alpha;
      if (response==="footwork"){
        flourishes.steps(target.x,target.y+target.height*.48,r,sat(time/hitAt));
        if(age>=0)flourishes.steps(x,y+target.height*.48,r,sat(age/450));
      }
      pen.translate(x,y);pen.rotate(-.25);
      for(let i=0;i<3;i++){
        pen.save();pen.scale(1,.32+i*.05);
        const spin=time*.005+i*2.1;
        arc(0,0,r*(1.28+i*.22),spin,spin+4.4,i===1?"#efffff":hue,3-i*.6);
        pen.restore();
      }
      pen.translate(-p.x*.6,r*.5);
      for(let i=0;i<12;i++){
        const k=(time/820+i/12)%1;
        pen.globalAlpha=alpha*Math.sin(k*Math.PI);
        const u=(i%2?1:-1)*(r*.9+k*r);
        pen.fillStyle=hue;pen.fillRect(u,-k*r*1.8+Math.sin(i)*r*.6,4,2);
      }
      pen.restore();return;
    }
    if (age<0) return;
    const x=impact.x+p.x-center.x,y=impact.y+p.y-center.y;
    for (const beat of plan.beatTimes) {
      const k=(time-beat)/640;
      if (k<0||k>1)continue;
      const f=(1-k)*(1-k);
      pen.save();pen.globalAlpha=fade*(1-k);
      flash(x,y,r*(.65+f));
      if(!block)flourishes.impact(x,y,r,k,slash);
      const radius=r*(.28+1.55*(1-f));
      if(block){
        if(ward){
          pen.save();pen.translate(x,y);pen.rotate(slash);
          for(let i=0;i<3;i++)arc(0,0,r*(.72+i*.18+.3*k),Math.PI*.35,Math.PI*1.65,i===1?"#fff6bd":hue,4-i);
          pen.restore();
        }
        arc(x,y,radius,slash+2,slash+4.28,hue,5);
        arc(x,y,radius*.91,slash+1.8,slash+4.48,"#f4ffff",2);
      }else{
        arc(x,y,radius,0,tau,hue,3*f+1);
        arc(x,y,radius*.79,slash-2.1,slash+1.8,"#fffce9",2);
        pen.save();pen.translate(x,y);pen.rotate(slash-.77);
        pen.translate(-r*1.5,0);ribbon(pen,r*3,-18,18*f+2,"#fffef2");pen.restore();
      }
      // 同色同宽的火花合并为三次描边，保留所有轨迹。
      const m=1-f, fall=r*k*k;
      for(const group of strokes){
        pen.beginPath();
        for(const spark of group){
          const x1=x+spark.x*m,y1=y+spark.y*m+fall;
          pen.moveTo(x1,y1);
          if(tone==="petal"&&!block)pen.quadraticCurveTo(x1+11*f,y1-10*f,x1-6*f,y1-9*f);
          else pen.lineTo(x+spark.x*(m-.19*f),y+spark.y*(m-.19*f)+fall);
        }
        pen.lineWidth=group[0].w;pen.strokeStyle=group[0].w===2?"#fffceb":hue;pen.stroke();
      }
      pen.restore();
    }
  };
}
