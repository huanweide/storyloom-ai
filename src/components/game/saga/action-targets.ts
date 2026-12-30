import type {Mesh,Object3D} from "three";
import {followSurface} from "./doll-surface";
import {sockets} from "./doll-fittings";

type Three=typeof import("three");

// 烘焙和回放共用绑定姿态上的三角面，抬腿后重新求世界坐标。
export function bodyTarget(T:Three,body:Mesh,rear:boolean) {
  const point=rear ? new T.Vector3(0,.899,-.0711) : new T.Vector3(0,.872,.056);
  return followSurface(T,body,point);
}

export function bindStageContact(T:Three,stage?:Object3D,performer?:Mesh) {
  const site=stage?.userData.contact;
  if(!stage || (site!=="front" && site!=="rear")) return;
  const body=performer??stage.getObjectByName("Body_(merged)") as Mesh | undefined;
  const tip=stage.getObjectByName("轴端");
  const pivot=tip?.parent;
  if(!body?.isMesh || !tip || !pivot) return;

  const rear=site==="rear";
  const target=bodyTarget(T,body,rear);
  const skin=sockets(T,stage,body);
  const anchor=new T.Object3D();
  const axis=new T.Line3();
  const near=new T.Vector3();
  return ()=>{
    // 先更新骨链，避免材质开口滞后于动作一帧。离开表面就关闭。
    // SkinnedMesh 在 updateMatrixWorld 中刷新逆绑定矩阵，床面抬高也只能计入一次。
    stage.parent?.updateWorldMatrix(true,false);
    stage.updateMatrixWorld(true);
    target(anchor.position);
    pivot.getWorldPosition(axis.start);
    tip.getWorldPosition(axis.end);
    axis.closestPointToPoint(anchor.position,true,near);
    if(near.distanceToSquared(anchor.position)>.018**2){
      skin.reset();
      return;
    }
    pivot.getWorldQuaternion(anchor.quaternion);
    skin.set(rear,anchor,.0168,true);
  };
}
