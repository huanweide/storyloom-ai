import type {Mesh, Object3D, Vector3} from "three";

// 只在绑定时寻找每个关节周围朝外的点。运行时只读这些点的蒙皮位置。
export function supportIndices(mesh:Mesh){
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
  const dirs:number[][]=[];
  for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1])
    if(x||y||z)dirs.push([x,y,z]);
  const groups=new Map<number,{ids:Int32Array;max:Float32Array}>();
  for(let i=0;i<position.count;i++){
    let part=0;
    if(skinIndex&&skinWeight){
      let k=0;
      for(let j=1;j<4;j++)if(skinWeight.getComponent(i,j)>skinWeight.getComponent(i,k))k=j;
      part=skinIndex.getComponent(i,k);
    }
    let group=groups.get(part);
    if(!group){
      group={ids:new Int32Array(dirs.length),max:new Float32Array(dirs.length).fill(-Infinity)};
      groups.set(part,group);
    }
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    for(let j=0;j<dirs.length;j++){
      const v=dirs[j],d=x*v[0]+y*v[1]+z*v[2];
      if(d>group.max[j]){group.max[j]=d;group.ids[j]=i}
    }
  }
  const keep=new Set<number>();
  for(const {ids} of groups.values())for(const i of ids)keep.add(i);
  return [...keep];
}

export function bindPoseFloor(root:Object3D,point:Vector3){
  const surfaces:{mesh:Mesh;ids:number[]}[]=[];
  root.traverse(obj=>{
    const m=obj as Mesh;
    if(!m.isMesh||!m.geometry?.attributes?.position)return;
    const mat=Array.isArray(m.material)?m.material:[m.material];
    if(!/^(doll\.?body|doll\.?head|outfit\.?boots)$/i.test(m.name)&&
      !mat.some(x=>/Body_00_SKIN|Face_00_SKIN/.test(x.name)))return;
    surfaces.push({mesh:m,ids:supportIndices(m)});
  });
  return ()=>{
    let low=Infinity;
    for(const {mesh,ids} of surfaces){
      if(!mesh.visible||mesh.parent?.visible===false)continue;
      for(const i of ids){
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
        low=Math.min(low,point.y);
      }
    }
    return low;
  };
}
