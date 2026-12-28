import type { Camera, Material, Mesh, Object3D, Vector3 } from "three";
type Three=typeof import("three");
const turn=Math.PI*2;

// 用真实弧长排布股线，拉伸绳子时编织纹不会同步放大。
export function fibre(T:Three,color:number) {
  const mat=new T.MeshStandardMaterial({color,roughness:.76,side:T.DoubleSide});
  mat.customProgramCacheKey=()=>"rope-lay-v2";
  mat.onBeforeCompile=s=>{
    s.vertexShader="varying vec2 strand;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nstrand=uv;");
    s.fragmentShader="varying vec2 strand;\n"+s.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      float lay=18.849556*(strand.x+strand.y*51.);
      float fade=1.-smoothstep(.9,4.2,fwidth(lay));
      float yarn=.5+.5*cos(lay);
      diffuseColor.rgb*=1.+fade*(.22-.57*yarn*yarn*yarn+.056*sin(lay*4.+sin(strand.y*47.)));
    `);
  };
  return mat;
}

// 固定拓扑的管线。平行移动截面，经过垂直方向时不翻转。
export function sweep(T:Three,parent:Object3D,mat:Material,n:number,r:number,taper=0) {
  const path=Array.from({length:n+1},()=>new T.Vector3()),g=new T.BufferGeometry();
  const radial=12, count=(n+1)*(radial+1);
  const attr=(width:number)=>new T.BufferAttribute(new Float32Array(count*width),width).setUsage(T.DynamicDrawUsage);
  const pos=attr(3),normal=attr(3),uv=attr(2),idx:number[]=[];
  for(let i=0;i<n;i++)for(let j=0;j<radial;j++){
    const a=i*(radial+1)+j,b=a+radial+1;
    idx.push(a,a+1,b,b,a+1,b+1);
  }
  g.setIndex(idx);g.setAttribute("position",pos);g.setAttribute("normal",normal);g.setAttribute("uv",uv);
  const mesh=new T.Mesh(g,mat);parent.add(mesh);mesh.frustumCulled=false;
  const x=new T.Vector3(),y=x.clone(),z=x.clone(),v=x.clone();
  const c=Array.from({length:radial+1},(_,j)=>Math.cos(j*turn/radial)),s=c.map((_,j)=>Math.sin(j*turn/radial));
  return {mesh,path,update(){
    let distance=0;x.set(1,0,0);
    for(let i=0;i<=n;i++){
      if(i)distance+=path[i-1].distanceTo(path[i]);
      z.subVectors(path[Math.min(n,i+1)],path[Math.max(i-1,0)]).normalize();
      if(z.lengthSq()<.5)z.set(0,1,0);
      if(Math.abs(z.dot(x))>.985)x.set(0,Math.abs(z.y)<.9?1:0,Math.abs(z.y)<.9?0:1);
      y.crossVectors(z,x).normalize();x.crossVectors(y,z);
      const radius=r*(1-taper*i/n);
      for(let j=0;j<=radial;j++){
        const k=i*(radial+1)+j;
        v.copy(x).multiplyScalar(c[j]).addScaledVector(y,s[j]);
        normal.setXYZ(k,v.x,v.y,v.z);v.multiplyScalar(radius).add(path[i]);
        pos.setXYZ(k,v.x,v.y,v.z);uv.setXY(k,j/radial,distance);
      }
    }
    pos.needsUpdate=normal.needsUpdate=uv.needsUpdate=true;
  }};
}

type Route=[number,number][];
// 绳路坐标为绕身体的角度、静息高度。每个样点只在第一次建立与身体三角面的对应关系。
export function harness(T:Three,parent:Object3D,body:Mesh,mat:Material) {
  const group=new T.Group();group.name="rope.harness";parent.add(group);
  const {index,attributes:{position:p}}=body.geometry;
  const ray=new T.Ray(),a=new T.Vector3(),b=a.clone(),c=a.clone(),hit=a.clone();
  const buckets=Array.from({length:42},()=>[] as number[][]);
  const ix=(i:number)=>index?index.getX(i):i;
  for(let i=0;i<(index?.count??p.count);i+=3){
    const ids=[ix(i),ix(i+1),ix(i+2)];
    if(ids.some(j=>Math.abs(p.getX(j))>.177))continue;
    const h=ids.map(j=>Math.floor((p.getY(j)-.95)*100));
    for(let k=Math.max(0,Math.min(...h));k<=Math.min(buckets.length-1,Math.max(...h));k++)buckets[k].push(ids);
  }
  const bind=(angle:number,h:number)=>{
    const dir=new T.Vector3(Math.sin(angle),0,Math.cos(angle));
    ray.origin.set(0,h,.003).addScaledVector(dir,.38);ray.direction.copy(dir).negate();
    const w=new T.Vector3(),normal=new T.Vector3();let face:number[]|undefined,near=1;
    for(const ids of buckets[Math.floor((h-.95)*100)]||[]){
      a.fromBufferAttribute(p,ids[0]);b.fromBufferAttribute(p,ids[1]);c.fromBufferAttribute(p,ids[2]);
      if(!ray.intersectTriangle(a,b,c,false,hit))continue;
      const d=ray.origin.distanceTo(hit);
      if(d>=near)continue;
      if(!T.Triangle.getBarycoord(hit,a,b,c,w))continue;
      near=d;face=ids;
    }
    return (v:Vector3,pad:number)=>{
      if(!face){v.set(0,h,.003).addScaledVector(dir,.12+pad).applyMatrix4(body.matrixWorld);return}
      body.getVertexPosition(face[0],a);body.getVertexPosition(face[1],b);body.getVertexPosition(face[2],c);
      T.Triangle.getNormal(a,b,c,normal);
      v.copy(a).multiplyScalar(w.x).addScaledVector(b,w.y).addScaledVector(c,w.z).addScaledVector(normal,pad).applyMatrix4(body.matrixWorld);
    };
  };
  const lines:{mode:string;draw:(coat:boolean,shirt:boolean)=>void}[]=[];
  function add(mode:string,route:Route,layer=0){
    const pins:{h:number;sample:ReturnType<typeof bind>}[]=[];
    for(let j=1;j<route.length;j++){
      const [x0,y0]=route[j-1],[x1,y1]=route[j];
      const steps=Math.max(3,Math.ceil(Math.hypot(.136*(x1-x0),y1-y0)/.008));
      for(let k=j===1?0:1;k<=steps;k++){
        const h=y0+(y1-y0)*k/steps;
        pins.push({h,sample:bind(x0+(x1-x0)*k/steps,h)});
      }
    }
    const cord=sweep(T,group,mat,pins.length-1,.0037);
    const mid=new T.Vector3(),prev=mid.clone(),curr=mid.clone(),outward=mid.clone();
    const center=pins.map(()=>new T.Vector3());
    lines.push({mode,draw(coat,shirt){
      cord.mesh.visible=true;
      for(let i=0;i<pins.length;i++){
        const {h,sample}=pins[i];
        const thick=coat && h>1.043 ? .002+.022*T.MathUtils.smoothstep(h,1.12,1.20) : 0;
        const pad=coat||shirt ? .006+layer*.006 : .0043+layer*.0048;
        sample(cord.path[i],pad+thick+(shirt&&h>1.066 ? .003:0));
        center[i].set(0,h,.003).applyMatrix4(body.matrixWorld);
      }
      // 张紧绳路跨过凹处。只修正折角，限制向内的位移，端点固定。
      const pts=cord.path;
      for(let pass=0;pass<3;pass++){
        prev.copy(pts[0]);
        for(let i=1;i<pts.length-1;i++){
          curr.copy(pts[i]);
          mid.addVectors(prev,pts[i+1]).multiplyScalar(.5).sub(curr);
          outward.subVectors(curr,center[i]).normalize();
          const inward=mid.dot(outward);
          if(inward<0)mid.addScaledVector(outward,-inward);
          pts[i].addScaledVector(mid,.58);
          prev.copy(curr);
        }
      }
      cord.update();
    }});
    return cord.mesh;
  }
  const shapes:{mode:string;mesh:Mesh}[]=[];
  const route=(mode:string,r:Route,layer=0)=>shapes.push({mode,mesh:add(mode,r,layer)});
  for(const h of [1.055,1.065,1.222,1.232])route("both",[[0,h],[turn,h]]);
  for(const side of [-1,1]){
    for(const f of [0,.074]){
      const x=(v:number)=>side*(v+f);
      route("net",[[x(.02),1.274],[x(.52),1.228],[x(.52),1.165],[x(.02),1.125],[x(.52),1.079],[x(.52),1.03],[x(.02),.995]],1);
      route("net",[[x(.52),1.165],[x(1.20),1.12],[x(1.88),1.165],[x(2.52),1.123],[x(3.10),1.16]],1);
      route("net",[[x(1.20),1.12],[x(1.20),1.062],[x(1.84),1.014],[x(2.52),1.061],[x(2.52),1.123]],1);
      route("cross",[[x(1.13),1.245],[x(.56),1.183],[x(0),1.142],[-x(.63),1.103],[-x(1.28),1.058]],side>0?1:2);
      route("both",[[x(1.25),1.229],[x(2.15),1.208],[x(3.12),1.147],[-x(2.13)+turn*side,1.071],[-x(1.32)+turn*side,1.055]],side>0?1:2);
    }
  }
  const axis=new T.Vector3(0,0,1);
  const joins=[0,Math.PI].flatMap(angle=>[1.06,angle===0?1.125:1.148,1.227].map(h=>{
    const anchor=bind(angle,h),inner=new T.Vector3(),loop=new T.Mesh(new T.TorusKnotGeometry(.009,.0032,60,8,2,3),mat);
    group.add(loop);return {anchor,loop,h,inner};
  }));
  return (mode:"off"|"net"|"cross",coat:boolean,shirt:boolean)=>{
    group.visible=mode!=="off";if(!group.visible)return;
    lines.forEach(({mode:m,draw},i)=>{
      if(m==="both"||m===mode)draw(coat,shirt);else shapes[i].mesh.visible=false;
    });
    for(const {anchor,loop,h,inner} of joins){
      anchor(loop.position,(shirt||coat ? .014:.010)+(shirt ? .003:0)+(coat ? .002+.022*T.MathUtils.smoothstep(h,1.12,1.20):0));
      anchor(inner,0);loop.quaternion.setFromUnitVectors(axis,inner.subVectors(loop.position,inner).normalize());
    }
  };
}

// 三维鞭梢沿弧线抵达随姿势移动的落点，命中后收回。相机只确定持柄方向。
export function makeWhip(T:Three,parent:Object3D){
  const group=new T.Group();group.name="strike.whip";parent.add(group);group.visible=false;
  const leather=fibre(T,0x623425),lash=sweep(T,group,leather,48,.0062,.78);
  const handle=new T.Mesh(new T.CylinderGeometry(.011,.014,.175,24),leather);
  const brass=new T.MeshStandardMaterial({color:0xd1a162,metalness:.56,roughness:.29});
  for(const y of [-.079,.066,.078]){
    const ferrule=new T.Mesh(new T.CylinderGeometry(.0148,.0148,.006,24),brass);ferrule.position.y=y;handle.add(ferrule);
  }
  group.add(handle);
  let start=-1,follow:((p:Vector3)=>void)|null=null;
  const right=new T.Vector3(),up=right.clone(),toward=right.clone(),tip=right.clone(),grip=right.clone(),axis=right.clone();
  return {get visible(){return group.visible},swing(t:number,pin:(p:Vector3)=>void){start=t;follow=pin},
    reset(){follow=null;group.visible=false},
    update(t:number,camera:Camera){
      const f=(t-start)/.42;
      if(!follow||f>1){group.visible=false;return}
      group.visible=true;follow(tip);
      right.set(1,0,0).applyQuaternion(camera.quaternion);up.set(0,1,0).applyQuaternion(camera.quaternion);
      toward.set(0,0,1).applyQuaternion(camera.quaternion);
      const away=Math.min(1,Math.abs(f-.32)/(f<.32 ? .32:.68));
      grip.copy(tip).addScaledVector(right,.29+.26*away).addScaledVector(up,.03+.19*away).addScaledVector(toward,.20);
      tip.addScaledVector(right,.31*away*away).addScaledVector(up,(f<.32 ? .43:-.31)*away).addScaledVector(toward,.18*away);
      lash.path.forEach((p,i)=>{
        const u=i/48,arc=Math.sin(Math.PI*u);
        p.lerpVectors(grip,tip,u).addScaledVector(up,arc*(.048+.16*Math.sin(f*7-u*3))).addScaledVector(toward,.05*arc);
      });
      lash.update();axis.subVectors(grip,lash.path[1]).normalize();
      handle.position.copy(grip).addScaledVector(axis,.083);
      handle.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis);
    }};
}


// 收口压在主圈上。袖口和踝部按环的局部坐标旋转。
export function finishCuff(T:Three,ring:Mesh,mat:Material,r:number){
  for(const side of [-1,1]){
    const cord=new T.Mesh(new T.TorusGeometry(r,.0036,10,48),mat);
    cord.position.z=side*.009;ring.add(cord);
  }
  const knot=new T.Mesh(new T.TorusKnotGeometry(.008,.0035,54,8,2,3),mat);
  knot.position.x=r;ring.add(knot);
}

export function tether(T:Three,root:Object3D,collar:Object3D,metal:Material,strap:Material) {
  const group=new T.Group();group.name="leash.hardware";root.add(group);
  const keeper=new T.Mesh(new T.TorusGeometry(.011,.0026,10,32),metal);
  const clasp=new T.Mesh(new T.TorusGeometry(.009,.0024,10,32),metal);
  const sleeve=new T.Mesh(new T.CylinderGeometry(.004,.004,.015,12),metal);
  sleeve.position.x=.009;clasp.add(sleeve);clasp.scale.y=1.6;
  const band=new T.Mesh(new T.CylinderGeometry(.064,.064,.03,64,1,true),strap);
  const stud=new T.Mesh(new T.BoxGeometry(.025,.022,.007),metal);
  stud.position.z=.065;band.add(stud);
  group.add(band,keeper,clasp);
  const eye=(x:number,y:number,z:number)=>{
    const base=new T.Group();
    const plate=new T.Mesh(new T.CylinderGeometry(.05,.055,.009,32),metal);
    const loop=new T.Mesh(new T.TorusGeometry(.024,.005,12,36),metal);
    loop.position.y=.014;
    base.add(loop,plate);group.add(base);base.position.set(x,y,z);
    if(y>1.9) base.rotation.x=Math.PI;return base;
  };
  const floor=eye(.37,.005,.45),left=eye(.34,2.066,.04),right=eye(-.34,2.066,.04);
  const v=new T.Vector3(),up=new T.Vector3(0,1,0);
  return (leash:boolean,suspended:boolean,a:Vector3,b:Vector3)=>{
    group.visible=leash||suspended;band.visible=keeper.visible=clasp.visible=floor.visible=leash;
    left.visible=right.visible=suspended;
    if(!leash)return;
    band.position.copy(collar.position);band.quaternion.copy(collar.quaternion);band.scale.copy(collar.scale);
    b.copy(floor.position);b.y+=.038;
    keeper.position.set(0,-.007,.073).multiply(band.scale).applyQuaternion(band.quaternion).add(band.position);
    keeper.quaternion.copy(band.quaternion);
    v.subVectors(b,keeper.position).normalize();
    clasp.position.copy(keeper.position).addScaledVector(v,.021);
    clasp.quaternion.setFromUnitVectors(up,v);clasp.rotateY(1.07);
    a.copy(keeper.position).addScaledVector(v,.035);
  };
}
