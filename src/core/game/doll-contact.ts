export type ContactKind="none"|"vagina"|"anus";
export interface CycleInput {
  actorGauge?:number;
  targetGauge?:number;
  actorPeak?:boolean;
  /** 两侧的进度分别结算，只有实际释放才驱动液体。 */
  emitsFluid?:boolean;
  targetPeak?:boolean;
  stopping?:boolean;
  waiting?:boolean;
}
export type CycleStage="idle"|"approach"|"loop"|"hold"|"withdraw"|"recover"|"done";
const unit=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(x:number)=>{const a=unit(x);return a*a*(3-2*a)};
const meter=(v?:number)=>Number.isFinite(v)?unit(v!/100):0;

// 只消费地牢的结算结果。画面循环不会重发训练请求，也不会自行推进人物卡数值。
export function createContactTrack(){
  let port:ContactKind="none",lastKey=-1,age=0,phase=0,amount=0,width=0;
  let finishAt=Infinity,stopAt=Infinity,reactAt=Infinity,exitFrom=0,release=false;
  let speed=0,pressure=0,excite=0;
  const state={
    stage:"idle" as CycleStage,amount:0,depth:0,radius:0,width:0,length:1,retreat:0,
    response:0,tremor:0,spread:0,actorResponse:0,contraction:0,dripAge:-1,tool:false,active:false
  };
  function reset(kind:ContactKind){
    port=kind;lastKey=-1;age=phase=amount=width=exitFrom=speed=pressure=excite=0;
    finishAt=stopAt=reactAt=Infinity;release=false;
    Object.assign(state,{stage:"idle",amount:0,depth:0,radius:0,width:0,length:1,retreat:0,
      response:0,tremor:0,spread:0,actorResponse:0,contraction:0,dripAge:-1,tool:false,active:false});
  }
  return {state,step(kind:ContactKind,key:number,input:CycleInput,dt:number){
    if(kind!==port || ((state.stage==="done"||stopAt<Infinity||state.stage==="recover")&&key!==lastKey&&!input.stopping))reset(kind);
    if(kind==="none"||state.stage==="done")return state;
    const rear=kind==="anus";
    // 数值满后保持已有接触。第一次点击就结算，先完成接近动作再等待。
    if(input.waiting&&!input.stopping&&age>=1.32)return state;
    if(key!==lastKey){
      lastKey=key;
      if(input.targetPeak)reactAt=Math.max(age,input.actorPeak?2.48:1.35);
      if(input.actorPeak && finishAt===Infinity && stopAt===Infinity){
        release=input.emitsFluid!==false;finishAt=Math.max(2.8,age);
      }
    }
    if(input.stopping && stopAt===Infinity && age<finishAt+1.86){
      stopAt=age;exitFrom=amount;
      if(age<finishAt+.52)release=false;
    }
    const delta=Math.min(.5,Math.max(0,dt));
    age+=delta;
    const k=1-Math.exp(-delta*3);
    speed+=(meter(input.actorGauge)-speed)*k;
    excite+=(meter(input.targetGauge)-excite)*k;
    phase+=delta*Math.PI*2*(.54+speed*.62+.08*excite+.045*Math.sin(age*1.37));
    const wave=.5-.5*Math.cos(phase);
    const finish=age-finishAt;
    const forced=stopAt<Infinity;
    const exit=forced?age-stopAt:finish-1.86;
    const progress=smooth(age/7);
    // 三段逐渐减弱的脉冲。响应和停留独立，切姿不会重置进度。
    const beat=(t:number,at:number,duration:number)=>Math.sin(Math.PI*unit((t-at)/duration))**2;
    const pulse=exit>=0?0:beat(finish,.29,.41)+.74*beat(finish,.79,.39)+.48*beat(finish,1.27,.42);
    state.actorResponse=pulse;
    const base=smooth(age/1.32)*(.14+.22*progress+(.21+.36*progress)*wave);
    if(exit>=0){
      if(!forced)exitFrom=.97;
      amount=exitFrom*(1-smooth(exit/1.34));
      state.stage=exit<1.34?"withdraw":exit<6.28?"recover":"done";
    }else if(finish>=0){
      amount=base+(.97-base)*smooth(finish/.49)+pulse*.018;
      state.stage="hold";
    }else{
      amount=base;state.stage=age<1.32?"approach":"loop";
    }
    const responseAge=age-reactAt;
    const peak=smooth(responseAge/.37)*(1-smooth((responseAge-1.05)/2.3));
    state.response=peak;
    state.contraction=peak*(beat(responseAge,.12,.47)+.87*beat(responseAge,.74,.52)+.61*beat(responseAge,1.51,.64)+.33*beat(responseAge,2.25,.72));
    state.tremor=peak>0?peak*(.4+.76*state.contraction)*(Math.sin(responseAge*25)*.69+Math.sin(responseAge*38)*.31):0;
    state.spread=peak*8+smooth(age/1.6)*(1-smooth(exit/1.55))*(2.4+excite*2);
    state.amount=amount;
    state.depth=amount*(rear ? .087:.096);
    state.length=1+.14*smooth(age/4)+pulse*.012;
    state.radius=(rear ? .0092:.0126)*(1+(rear?.16:.27)*smooth(age/4)+.06*speed+.018*pulse);
    // 用头端实际截面算接触宽度。开始与回收都连续，避免一帧从细缝变成圆孔。
    const tip=unit(state.depth/(.018*state.length));
    const vessel=state.radius*Math.sqrt(tip*(2-tip))*(1-.095*smooth((state.depth-.021)/.016));
    pressure=Math.max(vessel,pressure*Math.exp(-delta*.43));
    // 接触时沿器具轮廓，退出后先回弹再缓慢收拢。静息尺寸不沿用受力峰值。
    const recovery=(1-.29*smooth((exit-1.13)/.84))*(1-smooth((exit-1.65)/(rear?2.34:3.87)));
    const retained=exit>=0 ? pressure*recovery*(1-.05*state.contraction) : 0;
    width=state.stage==="done"?0:Math.min(state.radius,Math.max(vessel,retained,width*Math.exp(-delta*(rear?6:3.2))));
    state.width=width;
    state.dripAge=release && exit>=1.14 && state.stage!=="done"?exit-1.14:-1;
    state.retreat=.058*smooth((exit-1.32)/.64);
    state.tool=exit<1.96;
    state.active=state.stage!=="done";
    return state;
  }};
}
export type ContactFrame=ReturnType<typeof createContactTrack>["state"];

// 同一部位可以保留不同落点，距离越近局部反应越强。
export function traceWeight(distance:number){
  const x=Math.max(0,1-distance/.043);
  return x*x*(3-2*x);
}
export function traceInk(count:number,age:number){
  const k=Math.max(0,Math.min(5,count-1));
  const peak=.43+.65*(1-Math.exp(-k*.43));
  return peak*(.79+.21*Math.exp(-Math.max(0,age)/38))*(1-(.19/(1+k))*Math.max(0,1-age/.19));
}
