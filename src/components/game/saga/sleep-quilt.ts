import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Bed } from "./sleep-bed";

export function supportHead(group:T.Group, head:T.Vector3, bed:Bed, lane:number, height:number, mat:T.Material, chair:boolean) {
  if(chair){
    const cushion=new T.Mesh(new T.SphereGeometry(1,24,14),mat);
    cushion.scale.set(.203,.122,.066);
    cushion.position.set(head.x,head.y+.016,T.MathUtils.clamp(head.z-.126,-.28,-.137));
    cushion.rotation.z=-.17;
    group.add(cushion);
    return;
  }
  const w=Math.min(.625,lane-.016);
  const pillow=new T.Mesh(new RoundedBoxGeometry(.375,height,w,4,.04),mat);
  pillow.position.set(Math.max(-bed.length/2+.195,head.x-.055),bed.y+height/2,head.z);
  pillow.userData.furnishing="bed";
  group.add(pillow);
}

// 移植 V4.6 工程/src/sleep.ts 的织纹、双向包络和松弛。用床的局部 X 轴作纵轴，
// 两个独立蒙皮共用一张高度场，避免中缝重叠。离床人物、隐藏衣片均不取样。
export function createQuilt(group:T.Group, bed:Bed, mat:T.MeshStandardMaterial) {
  const tile=document.createElement("canvas");
  tile.width=tile.height=512;
  const ctx=tile.getContext("2d")!;
  ctx.fillStyle="#fff";ctx.fillRect(0,0,512,512);
  ctx.strokeStyle="#ccb893";ctx.lineWidth=.8;
  for(let u=-12;u<25;u++)for(const sign of [-1,1]){
    ctx.beginPath();ctx.moveTo(u*44,0);ctx.lineTo(u*44+sign*512,512);ctx.stroke();
  }
  ctx.fillStyle="#e8d5a8";ctx.fillRect(0,0,512,35);
  for(const y of [3,29,36,43,492,498]){
    ctx.fillStyle=y===36?"#563824":"#886038";ctx.fillRect(0,y,512,y===36?4:1);
  }
  const map=new T.CanvasTexture(tile);
  map.colorSpace=T.SRGBColorSpace;
  mat.map=map;mat.side=T.DoubleSide;
  const nx=68,nz=54,stride=nz+1,n=stride*(nx+1);
  const geo=new T.PlaneGeometry(1,1,nz,nx);
  const cloth=new T.Mesh(geo,mat);
  cloth.frustumCulled=false;
  cloth.visible=false;
  cloth.userData.furnishing="bed";
  group.add(cloth);
  const attr=geo.getAttribute("position");
  const point=new T.Vector3(),local=new T.Matrix4();
  const height=new Float32Array(n),tmp=height.slice();
  const start=-.389,end=bed.length/2-.02,w=bed.width-.008;
  const shells:T.Group[]=[];
  let last=-1, moving=false;
  function sample(){
    height.fill(.024);
    const inv=group.matrixWorld.clone().invert();
    for(const root of shells){
      root.updateWorldMatrix(true,true);
      root.traverseVisible(obj=>{
        const mesh=obj as T.Mesh;
        if(!mesh.isMesh||!mesh.geometry.attributes.position)return;
        local.multiplyMatrices(inv,mesh.matrixWorld);
        const count=mesh.geometry.attributes.position.count;
        // 初次覆盖所有顶点，避免间隔取样漏掉膝、袖口及鞋尖。
        for(let i=0;i<count;i++){
          mesh.getVertexPosition(i,point).applyMatrix4(local);
          const {x,y,z}=point;
          if(x<start-.022||x>end+.018||y<bed.y||Math.abs(z-bed.z)>w/2)continue;
          const u=T.MathUtils.clamp(Math.round((x-start)/(end-start)*nx),0,nx);
          const v=T.MathUtils.clamp(Math.round(((z-bed.z)/w+.5)*nz),1,nz-1);
          const k=u*stride+v;
          height[k]=Math.max(height[k],y-bed.y+.037);
        }
      });
    }
    for(let pass=0;pass<2;pass++){
      for(let k=0;k<n;k++)height[k]=Math.max(height[k],k%stride?height[k-1]-.018:0,k>=stride?height[k-stride]-.018:0);
      for(let k=n-1;k>=0;k--)height[k]=Math.max(height[k],k%stride<nz?height[k+1]-.018:0,k<n-stride?height[k+stride]-.018:0);
    }
    for(let pass=0;pass<5;pass++){
      tmp.set(height);
      for(let i=1;i<nx;i++)for(let j=1;j<nz;j++){
        const k=i*stride+j;
        height[k]=Math.max(height[k]-.001,(tmp[k]*4+tmp[k-1]+tmp[k+1]+tmp[k-stride]+tmp[k+stride])/8);
      }
    }
  }
  return {
    add(root:T.Group,animated=false){moving ||= animated;shells.push(root);cloth.visible=true;last=-1;},
    tick(t:number){
      if(!shells.length)return;
      if(last<0||(moving&&t-last>.65)){group.updateWorldMatrix(true,false);sample();last=t;}
      for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){
        const k=i*stride+j, u=i/nx, v=j/nz;
        const ripple=.004*Math.cos(v*34+u*8)+.003*Math.sin(u*31-v*9)+.003*Math.sin(t*1.54)*(1-u);
        const edge=Math.min(1,i/3,j/3,(nz-j)/3,(nx-i)/3);
        attr.setXYZ(k,start+(end-start)*u,bed.y+(height[k]+ripple)*(.95+.05*edge),bed.z+(v-.5)*w);
      }
      attr.needsUpdate=true;
      geo.computeVertexNormals();
    }
  };
}
