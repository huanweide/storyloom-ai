import {Quaternion,Vector3,MathUtils} from "three";

// 绕骨段的世界轴旋转，再还原至父骨坐标。仅修正超出范围的弯折。
function limitBend(parent,joint,end,limit) {
  const point=joint.getWorldPosition(new Vector3());
  const incoming=point.clone().sub(parent.getWorldPosition(new Vector3())).normalize();
  const outgoing=end.getWorldPosition(new Vector3()).sub(point).normalize();
  const excess=incoming.angleTo(outgoing)-MathUtils.degToRad(limit);
  if(excess<=0) return;
  const axis=outgoing.cross(incoming);
  if(axis.lengthSq()<1e-10) return;
  axis.normalize().applyQuaternion(joint.parent.getWorldQuaternion(new Quaternion()).invert());
  joint.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis,excess));
  joint.updateWorldMatrix(false,true);
}

export function easeArms(actor) {
  for(const arm of actor.limbs) {
    limitBend(arm.u,arm.e,arm.w,144);
    limitBend(arm.e,arm.w,arm.fingers[1][0],58);
  }
}

// 只带入口型两条修形轨，避免每个动作重复打包整套面部表情。
export function mouthShapes(mesh) {
  const keys=["Fcl_MTH_A","Fcl_MTH_O"];
  const positions=mesh.geometry.morphAttributes.position;
  const indices=keys.map(k=>mesh.morphTargetDictionary?.[k]);
  if(!indices.every(i=>positions?.[i]))throw Error("找不到口型修形 "+mesh.name);
  const channels=indices.map(i=>positions[i]);
  return enabled=>{
    mesh.geometry.morphAttributes=enabled?{position:channels}:{};
    mesh.morphTargetInfluences=enabled?[0,0]:[];
    mesh.morphTargetDictionary=enabled?{Fcl_MTH_A:0,Fcl_MTH_O:1}:{};
  };
}
