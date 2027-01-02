// 所有轨迹使用战场坐标，飞行帧只消费位置与时间，绝技不改变原招的射程。
import type { ArtTone, ArtVisual } from "@/core/game/study-loadout";
import type { SignatureForm } from "@/core/game/battle-signature";
type Pen=CanvasRenderingContext2D;
const tau=Math.PI*2;
const sat=(x:number)=>Math.max(0,Math.min(1,x));
const wheel=Array.from({length:24},(_,i)=>({x:Math.cos(i*tau/24),y:Math.sin(i*tau/24)}));
function bloom(c:Pen,n:number,rad:number,tip:number,swirl:number){
  c.beginPath();
  const step=wheel.length/n;
  for(let i=0;i<n;i++){
    const {x,y}=wheel[i*step], bend=swirl*(1+i%3*.2),r=rad*(1+.07*(i%2));
    c.moveTo(x*r,y*r);
    c.quadraticCurveTo(x*(r+tip*.4)-y*bend,y*(r+tip*.4)+x*bend,x*(r+tip),y*(r+tip));
    c.lineTo(x*(r+tip*.65)-y*bend*.22,y*(r+tip*.65)+x*bend*.22);
    c.closePath();
  }
  c.fill();
}
function crescent(c:Pen,r:number,start:number,bow:number,alpha:string){
  c.fillStyle=alpha;
  c.beginPath();c.arc(0,0,r,start,start+bow);
  const end=start+bow;
  c.quadraticCurveTo(Math.cos(end-bow*.45)*r*.44,Math.sin(end-bow*.45)*r*.44,Math.cos(start)*r,Math.sin(start)*r);
  c.fill();
}
function petal(c:Pen,x:number,y:number,a:number,r:number){
  c.save();c.translate(x,y);c.rotate(a);
  c.beginPath();c.moveTo(0,0);c.bezierCurveTo(-r*.59,-r*.22,-r*.24,-r*1.1,0,-r);
  c.bezierCurveTo(r*.78,-r*.9,r*.39,-r*.31,0,0);c.fill();c.restore();
}

export function flourish(c:Pen,tone:ArtTone,delivery:ArtVisual,hue:string,ult:boolean,form:SignatureForm|undefined){
  const ranged=delivery==="ranged"||delivery==="hidden";
  // 招势的前缘始终是原始判定给出的方向。闪开时光束沿旧落点掠过。
  function lead(x:number,r:number,t:number,k:number){
    c.save();
    c.globalCompositeOperation="lighter";
    c.translate(x,0);
    const scale=ult?1.16:.83;
    c.scale(scale,scale);
    const spread=Math.min(x,1.95*r);
    if(tone==="petal"){
      for(let i=0;i<12;i++){
        const u=(t/560+i/12)%1;
        c.fillStyle=i%3===0?"#fff6e4":"#ff7ebfbb";
        petal(c,-spread*u,Math.sin(i*2.4+u*5)*r*.68*(u+.2),i*2+u*5,5+9*u);
      }
    }else if(tone==="frost"){
      c.fillStyle="#98eaffb0";c.beginPath();
      for(let i=-3;i<=3;i++){
        const dx=-Math.abs(i)*9,dy=i*6;
        c.moveTo(dx,dy);c.lineTo(dx-spread*.47,dy*1.6-3);c.lineTo(dx-spread,dy*2.1);
        c.lineTo(dx-spread*.45,dy*1.5+3);c.closePath();
      }
      c.fill();
    }else if(tone==="sun"||tone==="ember"){
      c.rotate(t*.008);c.fillStyle=hue+"b0";
      bloom(c,12,r*.17,r*.41,r*.24);
      crescent(c,r*.55,0,2.6,"#fff5cdbe");crescent(c,r*.49,3.2,2.1,hue+"c0");
    }else if(tone==="tide"||tone==="wind"){
      for(let i=-1;i<=1;i+=2){
        c.beginPath();c.moveTo(0,0);c.bezierCurveTo(-r*.3,i*r*.75,-spread*.5,-i*r*.5,-spread,i*r*.34);
        c.quadraticCurveTo(-spread*.3,i*r*.22,0,0);c.fillStyle=hue+"a0";c.fill();
      }
    }else{
      c.strokeStyle=hue;c.lineWidth=1.7;c.beginPath();
      for(let i=-2;i<=2;i++){c.moveTo(-spread,i*10);c.lineTo(-spread*.16,i*2)}
      c.stroke();
    }
    c.restore();
    if(!ranged || delivery==="hidden")return;
    c.save();c.globalAlpha*=sat(k*6);
    const rayLength=Math.min(x,r*3.4);
    c.fillStyle="#fffee6";c.beginPath();c.moveTo(x+5,0);c.lineTo(x-rayLength,.8);c.lineTo(x-16,-3);c.closePath();c.fill();
    c.strokeStyle=hue;c.lineWidth=2;
    for(let i=1;i<=3;i++){
      const v=k*4-i;if(v<=0||v>=1)continue;
      c.save();c.translate(x-i*13,0);c.scale(.32,1);c.beginPath();c.arc(0,0,r*(.2+v*.42),0,tau);c.stroke();c.restore();
    }
    c.restore();
  }
  function impact(x:number,y:number,r:number,k:number,angle:number){
    c.save();c.translate(x,y);c.rotate(angle);c.globalCompositeOperation="lighter";
    const eased=1-(1-k)**3;
    c.globalAlpha*=1-k;
    if(tone==="petal"){
      for(let i=0;i<12;i++){
        const {x,y}=wheel[i*2];c.fillStyle=i%2?"#ff9fc6":"#ffdaea";
        petal(c,x*r*eased*2.15,y*r*eased*1.7+r*k*k,i+k*5,8+4*(i%3));
      }
    }else if(tone==="frost"){
      c.fillStyle=hue+"b8";bloom(c,12,r*eased*.85,r*(1-k)*1.4,6);
    }else if(tone==="sun"||tone==="ember"){
      c.rotate(k*1.2);c.fillStyle=hue+"94";bloom(c,24,r*eased*.94,r*(1-k)*.86,r*.6);
    }else{
      const radius=r*(.6+eased*1.1);
      for(let i=0;i<3;i++)crescent(c,radius*(1-i*.09),i*2.09+eased*1.8,1.5,i===1?"#fffbeaa0":hue+"82");
    }
    if(ult){
      c.rotate(k*1.55);
      const radius=r*(.77+eased*1.5);
      c.strokeStyle=hue;c.lineWidth=2.5;
      c.beginPath();c.arc(0,0,radius,0,tau);c.stroke();
      c.fillStyle="#fff1b6d0";
      bloom(c,form==="摧锋"?8:12,radius*.91,r*(form==="透劲" ? .72:.29),form==="追影"?r*.64:4);
      if(form==="回澜"){
        c.strokeStyle="#aaffdf";c.beginPath();c.arc(0,0,r*(1-k)*2,0,tau);c.stroke();
      }
    }
    c.restore();
  }
  function steps(x:number,y:number,r:number,k:number){
    c.save();c.translate(x,y);c.scale(1,.24);c.globalAlpha*=1-k;
    c.strokeStyle="#affff2";c.lineWidth=3.5;
    c.beginPath();c.arc(0,0,r*(.18+1.32*k),0,tau);c.stroke();
    c.strokeStyle="#62e2ed";c.lineWidth=1.8;
    c.beginPath();c.arc(0,0,r*(.15+1.7*k),0,tau);c.stroke();c.restore();
  }
  // 单次结算只画一次招纹，连段的每击仍沿用基础功法的色调。
  function technique(x:number,y:number,ax:number,ay:number,r:number,angle:number,k:number){
    if(!form || k<0 || k>=1)return;
    const u=1-(1-k)**3;
    c.save();
    c.globalCompositeOperation="lighter";
    c.globalAlpha*=Math.min(1,3*(1-k));
    if(form==="回澜"){
      const dx=ax-x,dy=ay-y;
      for(let lane=-1;lane<=1;lane++) {
        const bend=r*(.92+lane*.42);
        const t=Math.min(1,k*1.37-lane*.06);
        if(t<0)continue;
        c.beginPath();
        for(let i=0;i<=7;i++){
          const v=Math.max(0,t-(7-i)*.043);
          const px=x+dx*v+lane*.14*r*Math.sin(Math.PI*v);
          const py=y+dy*v-4*v*(1-v)*bend;
          if(i===0)c.moveTo(px,py);else c.lineTo(px,py);
        }
        c.lineWidth=lane===0?4:2;c.strokeStyle=lane===0?"#ecffdf":"#4befbe";c.stroke();
      }
      if(k>.63){
        c.beginPath();c.arc(ax,ay,r*(k-.63)*2.4,0,tau);
        c.strokeStyle="#80ffc8";c.lineWidth=4;c.stroke();
      }
    }else{
      c.translate(x,y);c.rotate(angle);
      if(form==="透劲"){
        const end=r*(.1+1.9*u);
        for(let j=-1;j<=1;j++){
          c.save();c.rotate(j*.19);
          c.fillStyle=j?"#ffad3da8":"#fff9c7";
          c.beginPath();c.moveTo(-r*.9,0);c.lineTo(-r*.1,-r*.08*(1-k));
          c.lineTo(end*(j ? .72 : 1),0);c.lineTo(-r*.12,r*.08*(1-k));c.fill();c.restore();
        }
        c.scale(.28,1);c.strokeStyle="#ffdf93";c.lineWidth=4;
        c.beginPath();c.arc(0,0,r*(.24+u*.56),0,tau);c.stroke();
      }else if(form==="追影"){
        c.strokeStyle="#dbbcff";
        for(let j=-1;j<=1;j+=2){
          c.beginPath();c.moveTo(-1.54*r,j*r*(1-u));
          c.quadraticCurveTo(-.38*r,-j*r*1.6,r*(u-.15),j*r*(.12+.45*u));
          c.lineWidth=5-3*k;c.stroke();
          crescent(c,r*(1.4-.8*u),j*1.52+k,.93,"#faf1ff");
        }
      }else{
        for(let i=0;i<8;i++){
          c.rotate(tau/8);
          const inner=r*(.19+u*.71),outer=inner+r*(i%2 ? .55 : .94)*(1-k);
          c.beginPath();c.moveTo(inner,0);c.lineTo(outer,r*.09);c.lineTo(inner+r*.16,r*.14);
          c.lineTo(inner+r*.05,r*.3);c.closePath();
          c.fillStyle=i%2?"#ff8a4b":"#ffefae";c.fill();
        }
      }
    }
    c.restore();
  }
  return {lead,impact,steps,technique};
}
