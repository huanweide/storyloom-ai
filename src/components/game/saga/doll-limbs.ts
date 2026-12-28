import type {Object3D,Vector3} from "three";
type Three=typeof import("three");
export type SpreadChoice="none"|"front"|"rear";

export function strokeMotion(seconds:number){
 const t=Math.max(0,seconds),r=Math.min(1,t/.48);
 return Math.sin(t*5.08+.24*Math.sin(t*1.15))*r*r*(3-2*r);
}

// 用弯曲方向决定掌侧，不能假定模型的手心永远朝向某一世界轴。
export function gripCenter(center:Vector3,across:Vector3,forward:Vector3,palm:Vector3,
 index:Vector3,little:Vector3,wrist:Vector3,tip:Vector3){
 center.lerpVectors(index,little,.5);
 across.subVectors(little,index).normalize();
 forward.subVectors(center,wrist);
 forward.addScaledVector(across,-across.dot(forward)).normalize();
 palm.crossVectors(across,forward).normalize();
 if(palm.dot(tip)<palm.dot(center))palm.negate();
 center.addScaledVector(palm,.032).addScaledVector(forward,-.009);
}

// 在世界空间用肘/膝的弯曲方向解两段骨链，只调整旋转，不改变骨骼长度。
export function limbSolver(T:Three,root:Object3D){
  const V=T.Vector3,from=new V(),to=new V(),p=new V(),j=new V(),w=new V();
  const axis=new V(),bend=new V(),target=new V(),joint=new V();
  const q=new T.Quaternion(),parent=new T.Quaternion(),rot=new T.Quaternion();
  const bone=(s:string,k:string)=>root.getObjectByName("J_Bip_"+s+"_"+k);
  function aim(a:Object3D,b:Object3D,direction:Vector3,weight:number){
    if(!a.parent||direction.lengthSq()<1e-10)return;
    b.getWorldPosition(from).sub(a.getWorldPosition(to)).normalize();
    q.setFromUnitVectors(from,to.copy(direction).normalize());
    a.parent.getWorldQuaternion(parent);
    rot.copy(parent).invert().multiply(q).multiply(parent).multiply(a.quaternion);
    a.quaternion.slerp(rot,weight);
  }
  function solve(a:Object3D,b:Object3D,c:Object3D,end:Vector3,pole:Vector3,weight:number){
    a.getWorldPosition(p);b.getWorldPosition(j);c.getWorldPosition(w);
    const upper=j.distanceTo(p),lower=j.distanceTo(w);
    axis.subVectors(end,p);
    if(axis.lengthSq()<1e-8||upper<.001||lower<.001)return;
    const distance=T.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+.002,upper+lower-.003);
    axis.normalize();
    const along=(distance*distance+upper*upper-lower*lower)/(2*distance);
    bend.copy(pole).addScaledVector(axis,-pole.dot(axis));
    if(bend.lengthSq()<1e-8)return;
    joint.copy(axis).multiplyScalar(along).addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,upper*upper-along*along)));
    target.copy(axis).multiplyScalar(distance).sub(joint);
    aim(a,b,joint,weight);aim(b,c,target,weight);
  }
  const hips=bone("C","Hips");
  const sides=["L","R"].map((s,i)=>({sign:i?-1:1,arm:bone(s,"UpperArm"),elbow:bone(s,"LowerArm"),hand:bone(s,"Hand"),
    middle:bone(s,"Middle1"),thigh:bone(s,"UpperLeg"),knee:bone(s,"LowerLeg"),foot:bone(s,"Foot")}));
  const pos=new V(),hip=new V(),knee=new V(),goal=new V(),dir=new V(),pole=new V(),mid=new V(),other=new V();
  const old=new T.Quaternion(),aligned=new T.Quaternion(),pair=new T.Quaternion();
  const lateral=new V(),ankle=new V(),toe=new V(),slide=new V();
  let open=0,place=0,legs=0,press=0,reach=0;
  const up=new V(),thrust=new V(),opposite=new V();
  const roll=new T.Quaternion(),flex=new T.Quaternion();
  const gripAxis=new V(),index=bone("R","Index1"),little=bone("R","Little1");
  return (pose:string,choice:SpreadChoice,available:boolean,foot:boolean,mix:number,dt:number,t:number,covered:boolean,clampFeet=false,handOn=false,beat=0)=>{
    if(!hips)return 0;
    const ease=1-Math.exp(-dt*9);
    open+=((choice!=="none"&&pose==="butt_up"&&available?1:0)-open)*ease;
    place+=((choice==="front"?1:0)-place)*ease;
    legs+=((foot?1:0)-legs)*ease;
    hips.getWorldPosition(hip);
    press+=((clampFeet&&foot?1:0)-press)*ease;
    reach+=((handOn&&available?1:0)-reach)*ease;
    const right=sides[1];
    if(reach>.001&&right.arm&&right.elbow&&right.hand?.parent&&index&&little){
      right.hand.getWorldPosition(goal);
      right.hand.getWorldQuaternion(old);
      little.getWorldPosition(gripAxis).sub(index.getWorldPosition(other)).normalize();
      right.elbow.getWorldPosition(pole).sub(right.arm.getWorldPosition(pos));
      // 先保持腕部方向，再以手肘补偿前臂行程。限制伸长，避开肘关节反折。
      thrust.subVectors(pos,goal).normalize();
      goal.addScaledVector(thrust,.047).addScaledVector(gripAxis,-.021*beat);
      pole.addScaledVector(gripAxis,.045);
      solve(right.arm,right.elbow,right.hand,goal,pole,reach);
      right.hand.parent.getWorldQuaternion(parent);
      right.hand.quaternion.copy(parent.invert().multiply(old));
    }
    if(legs>.001&&sides[0].foot&&sides[1].foot&&sides[0].thigh&&sides[1].thigh){
      mid.copy(sides[0].foot.getWorldPosition(pos)).lerp(sides[1].foot.getWorldPosition(other),.5);
      // 横轴取左右髋关节的方向，侧卧时仍在两只脚之间，避免把脚向世界 X 轴拉扯。
      sides[0].thigh!.getWorldPosition(lateral).sub(sides[1].thigh!.getWorldPosition(other)).normalize();
      sides[0].foot.getWorldQuaternion(aligned).slerp(sides[1].foot.getWorldQuaternion(pair),.5);
      ankle.set(1,0,0).applyQuaternion(aligned);
      // 左右腿顺序取决于髋关节；即使脚踝交叉也不能反转左右顺序。
      if(ankle.dot(lateral)<-.95){
        roll.setFromAxisAngle(up.set(0,1,0).applyQuaternion(aligned),Math.PI);
        aligned.premultiply(roll);ankle.negate();
      }
      aligned.premultiply(q.setFromUnitVectors(ankle,lateral));
      toe.set(0,0,1).applyQuaternion(aligned);
      slide.copy(hip).sub(mid).normalize();
      up.set(0,1,0).applyQuaternion(aligned);
      // 第二档整个前掌沿脚长方向协同移动，双足轻微内转，相对距离留出接触空间。
      thrust.copy(toe).addScaledVector(lateral,-toe.dot(lateral)).normalize();
      mid.addScaledVector(slide,.027+.032*press).addScaledVector(thrust,press*beat*.025);
      flex.setFromAxisAngle(lateral,-.09*press+.034*press*beat);
      aligned.premultiply(flex);
      for(const {thigh,knee,foot,sign} of sides){
        if(!thigh||!knee||!foot||!foot.parent)continue;
        foot.getWorldQuaternion(old);
        knee.getWorldPosition(pole).sub(thigh.getWorldPosition(pos));pole.addScaledVector(toe,.032);
        goal.copy(mid).addScaledVector(lateral,sign*(.0435+.003*press)).addScaledVector(toe,sign*(.005-.003*press)*beat);
        opposite.copy(lateral).multiplyScalar(sign*.023);
        pole.add(opposite);
        solve(thigh,knee,foot,goal,pole,legs);
        foot.parent.getWorldQuaternion(parent);
        roll.setFromAxisAngle(thrust,sign*press*.034);
        pair.copy(aligned).premultiply(roll);
        foot.quaternion.copy(parent.invert().multiply(old.slerp(pair,legs)));
      }
    }
    if((pose!=="butt_up"&&pose!=="kneel_forward")||!available)return 0;
    for(const {arm,elbow,hand,middle,thigh,knee:lower,sign} of sides){
      if(sign<0&&handOn)continue;
      if(!arm||!elbow||!hand||!middle||!thigh||!lower)continue;
      lower.getWorldPosition(knee);
      if(pose==="kneel_forward"){
        arm.getWorldPosition(goal);goal.y=knee.y-.018;goal.x=hip.x+sign*.272;goal.z+=.058;
        pole.set(sign*.92,.06,-.76);dir.set(sign*.22,-.108,1);
      }else{
        goal.copy(knee).lerp(thigh.getWorldPosition(pos),.35);
        goal.x+=sign*.046;goal.z+=.071;
        // 手腕先从腰侧绕行，再落到臀部两侧。前后两档的手指方向不同。
        pos.copy(hip).add(dir.set(sign*(.151+.012*open),.046-.045*place,-.138+.027*place));
        goal.lerp(pos,open);goal.x+=sign*.125*Math.sin(open*Math.PI);
        pole.set(sign,.32+.82*open,.29-.66*open);
        dir.set(-sign*(.13+.46*open),-1+.61*open,-.065-open*(.63-.54*place));
      }
      // 长袖与裙装预留腕部空间，贴身姿势再完整转入扶膝和分开手势。
      const weight=covered?open:1;
      if(weight>.001)solve(arm,elbow,hand,goal,pole,mix*weight);
      aim(hand,middle,dir,mix*(covered&&pose==="butt_up"?.32+.68*open:1));
    }
    return open*mix;
  };
}

// 手足与接触物共享一条世界坐标轴。蒙皮后再修正局部距离，保留原始蒙皮权重和 UV。
export function limbContact(T:Three){
  const origin=new T.Vector4(),direction=new T.Vector4();
  const q=new T.Quaternion(),v=new T.Vector3();
  function bind(material:import("three").Material,part:"hand"|"foot",baked=false){
    const prev=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>key+"-contact-"+part+(baked?"-baked":"");
    material.onBeforeCompile=(s,r)=>{
      prev.call(material,s,r);
      s.uniforms.uLimbBase={value:origin};
      s.uniforms.uLimbAxis={value:direction};
      const region=baked?"true":part==="hand"?"position.x<-.49 && position.y>.94":"position.y<.17";
      s.vertexShader="uniform vec4 uLimbBase,uLimbAxis;\n"+s.vertexShader.replace("#include <project_vertex>",`
        if(uLimbBase.w>0. && (${region})){
          vec3 diff=(modelMatrix*vec4(transformed,1.)).xyz-uLimbBase.xyz;
          float t=dot(diff,uLimbAxis.xyz)/uLimbAxis.w;
          if(t>0. && t<1.){
            vec3 radial=diff-uLimbAxis.xyz*t*uLimbAxis.w;
            float radius=length(radial);
            float shape=mix(1.,.87,smoothstep(.12,.76,t))+.10*smoothstep(.8,.85,t);
            shape*=1.-smoothstep(.918,1.02,t);
            float surface=uLimbBase.w*shape;
            float fade=smoothstep(0.,.08,t)*(1.-smoothstep(.88,1.,t));
            float delta=clamp(surface-radius,-.005,.008)*fade*(1.-smoothstep(surface+.004,surface+.009,radius));
            transformed+=mat3(inverse(modelMatrix))*(radial/max(radius,.00001))*delta;
          }
        }
        #include <project_vertex>`);
    };
    material.needsUpdate=true;
  }
  return {bind,update(node:Object3D|null,radius:number,length:number){
    if(!node){origin.w=0;return}
    node.getWorldPosition(v);origin.set(v.x,v.y,v.z,radius);
    v.set(0,0,1).applyQuaternion(node.getWorldQuaternion(q));
    direction.set(v.x,v.y,v.z,length);
  }};
}
