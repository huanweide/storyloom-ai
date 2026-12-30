import {Matrix4,Quaternion,Vector3} from "three";

const solePins=new WeakMap();

// 两只脚按足弓内侧定位。腿部 IK 接受脚踝坐标，需要把足底与脚踝之差扣回去。
export function claspFeet(actor,axisPoint,followSurface,three) {
  const feet=actor.root.getObjectByName("JadeFeet");
  if (!feet?.isSkinnedMesh) throw Error("足交缺少足部蒙皮");
  if (!solePins.has(feet)) {
    const markers=actor.limbs.map(({s})=>followSurface(three,feet,new Vector3(s*.046,.025,.055)));
    solePins.set(feet,markers);
  }
  const markers=solePins.get(feet);
  for (const [index,leg] of actor.limbs.entries()) {
    const s=leg.s;
    const up=new Vector3(0,0,-s);
    const toes=new Vector3(-.57,.82,0).normalize();
    const across=new Vector3().crossVectors(up,toes);
    const orientation=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across,up,toes));
    // 标记位于内侧足弓，掌垫比标记突出约 14 mm，给软组织保留轻微压合。
    const goal=axisPoint.clone().addScaledVector(up,.0305);
    const ankle=goal.clone();
    const pole=new Vector3(-.18,1,-s*.67);
    for (let pass=0;pass<3;pass++) {
      actor.leg(leg,ankle,pole,orientation);
      actor.root.updateMatrixWorld(true);
      const point=markers[index](new Vector3());
      ankle.add(goal.clone().sub(point));
    }
  }
}

// 沿接触轴移动握持点。先给掌根留厚度，再由手指回抱。
export function holdSelf(actor,link,beat) {
  const axis=new Vector3(0,-.36,1).applyQuaternion(actor.hipQ).normalize();
  const start=link.start(actor);
  link.place(actor,start,axis);
  const aim=start.clone().addScaledVector(axis,.070+.044*beat.wave);
  aim.addScaledVector(new Vector3(1,0,0).applyQuaternion(actor.hipQ),.016);
  for(const arm of actor.limbs) {
    if(arm.s>0) {
      const fingers=new Vector3(-.62,-.78,.12).applyQuaternion(actor.hipQ);
      const normal=new Vector3(-.72,.6,-.3).applyQuaternion(actor.hipQ);
      actor.reach(arm,aim,new Vector3(0,.15,-1),fingers,normal,.85);
    } else {
      actor.reach(arm,actor.rel(actor.chest,-.135,-.08+.01*beat.breath,.128),
        new Vector3(-.75,-.35,-.55).applyQuaternion(actor.upperQ));
    }
  }
}

// 单人循环版收势只减慢，不使用双人叙事版咳退到口外的末段。
export function oralContact(contact) {
  return {
    align(actor,partner,target,axis,gap,type) {
      const inset=Math.min(gap,.14);
      contact.align(actor,partner,target,axis,inset,type);
    },
  };
}
