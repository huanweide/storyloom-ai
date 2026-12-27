// 眼神只输出相对表情与头颈角度，不持有相机。经过、接触各有自己的停顿。
type Phase="rest"|"glimpse"|"lower"|"peek"|"blink"|"avert";
const smooth=(a:number,b:number,x:number)=>{
  const u=Math.min(1,Math.max(0,(x-a)/(b-a)));
  return u*u*(3-2*u);
};
export function createAttention(){
  const pose={x:0,y:0,nod:0,turn:0,tilt:0,shy:0,blink:0,phase:"rest" as Phase};
  let age=10,quiet=0,side=1,strength=0,variant=0,glance=10,last=-1,lastTouch=10;
  let sampleX=0,sampleY=0,duration=1;
  function touch(level:number){
    if(age>3.05&&lastTouch>.55){
      age=0;variant=(variant+1)%5;duration=[1,.98,1.08,.94,1.03][variant];
      side=Math.abs(pose.x)>.14?-Math.sign(pose.x):variant%2?1:-1;
      strength=level;glance=10;
    }else if(age<1.35)strength=Math.min(1,Math.max(strength,level)+.014);
    lastTouch=0;
  }
  function frame(delta:number,pointer:{x:number;y:number},enabled:boolean,revision:number){
    const dt=Math.min(.14,Math.max(0,delta));
    quiet-=dt;age+=dt;glance+=dt;lastTouch+=dt;
    let x=0,y=0,nod=0,turn=0,tilt=0,shy=0,blink=0;
    pose.phase="rest";
    if(!enabled){
      age=glance=10;quiet=.15;last=revision;
    }else if(age<2.85*duration){
      const t=age/duration;
      const down=smooth(.04,.57,t)*(1-smooth(.82,1.6,t));
      const up=smooth(.64,.98,t)*(1-smooth(1.32,1.59,t));
      const away=smooth(1.38,1.76,t)*(1-smooth(2.04,2.82,t));
      pose.phase=t<.76?"lower":t<1.29?"peek":t<1.57?"blink":"avert";
      blink=smooth(1.28,1.39,t)*(1-smooth(1.4,1.57,t));
      // 低头尚未结束就先抬眼，视线转开后头才跟过去。
      x=(-side*.11*down+pointer.x*.12*up+side*.47*away)*strength;
      y=(-.56*down+.71*up-.23*away)*strength;
      nod=(9.4*down+3.4*away)*strength;
      turn=side*(1.7*down+5.2*away)*strength;
      tilt=side*(-2.8*down+1.65*away)*strength;
      shy=smooth(0,.3,t)*(1-smooth(1.75,2.8,t))*strength;
      quiet=.92;last=revision;
    }else{
      if(revision!==last&&quiet<=0&&revision>0){
        last=revision;glance=0;sampleX=pointer.x;sampleY=pointer.y;
        quiet=1.72+.61*Math.abs(pointer.y);
      }
      if(glance<.99){
        pose.phase="glimpse";
        const look=smooth(.045,.18,glance)*(1-smooth(.41,.86,glance));
        const head=smooth(.12,.39,glance)*(1-smooth(.46,.99,glance));
        x=(sampleX*.6+pointer.x*.4)*look*.56;
        y=(sampleY*.6+pointer.y*.4)*look*.39;
        turn=sampleX*head*3.2;nod=-sampleY*head*2.3;
      }
      last=revision;
    }
    const eyes=1-Math.exp(-dt*23),head=1-Math.exp(-dt*9);
    pose.x+=(x-pose.x)*eyes;pose.y+=(y-pose.y)*eyes;
    pose.nod+=(nod-pose.nod)*head;pose.tilt+=(tilt-pose.tilt)*head;
    pose.turn+=(turn-pose.turn)*head;pose.shy+=(shy-pose.shy)*head;
    pose.blink=blink;
    return pose;
  }
  return {touch,frame};
}
