import type { Mesh, Object3D, Vector3 } from "three";

type Three = typeof import("three");
const sides=56, tau=2*Math.PI;
const cs=Array.from({length:sides},(_,i)=>Math.cos(i*tau/sides));
const sn=Array.from({length:sides},(_,i)=>Math.sin(i*tau/sides));

// 绳圈沿身体切面求包络。顶点与法线缓冲只建一次，着装变化只改厚度。
export function fitBand(T:Three,body:Mesh,band:Object3D,level:number) {
  const m=band.children[0] as Mesh;
  const g=m.geometry, pos=g.attributes.position;
  const source=body.geometry.attributes.position, samples:number[]=[];
  for(let i=0;i<source.count;i++){
    if(Math.abs(source.getY(i)-level)<.105 && Math.abs(source.getX(i))<.169) samples.push(i);
  }
  const inv=new T.Matrix4(),v=new T.Vector3(), widths=new Float32Array(sides);
  const points=cs.map(()=>new T.Vector3());
  const center=new T.Vector3();
  m.frustumCulled=false;
  return (gap:number, skirt?:Mesh)=>{
    band.scale.setScalar(1);m.scale.setScalar(1);
    band.updateWorldMatrix(true,false);
    inv.copy(band.matrixWorld).invert();
    if(skirt) {
      // 取裙腰实际一环，弯折后不再强行拉平。
      const p=skirt.geometry.attributes.position;
      inv.multiply(skirt.matrixWorld);
      center.set(0,0,0);
      for(let j=0;j<sides;j++){
        const f=j*96/sides, k=Math.floor(f);
        points[j].fromBufferAttribute(p,96*6+k).lerp(v.fromBufferAttribute(p,96*6+(k+1)%96),f-k).applyMatrix4(inv);
        center.add(points[j]);
      }
      center.divideScalar(sides);
      for(const pt of points) pt.addScaledVector(v.subVectors(pt,center).normalize(),gap);
    } else {
      inv.multiply(body.matrixWorld);
      widths.fill(.035);
      for(const i of samples){
        body.getVertexPosition(i,v).applyMatrix4(inv);
        const d=Math.abs(v.y);
        if(d>.037) continue;
        const loss=Math.max(0,d-.011)*.70;
        for(let j=0;j<sides;j++) widths[j]=Math.max(widths[j],v.x*cs[j]+v.z*sn[j]-loss);
      }
      for(let j=0;j<sides;j++){
        let r=.24;
        for(let k=0;k<sides;k++){
          const dot=cs[j]*cs[k]+sn[j]*sn[k];
          if(dot>.14) r=Math.min(r,(widths[k]+gap)/dot);
        }
        points[j].set(r*cs[j],0,r*sn[j]);
      }
    }
    // 圆环原始法线位于 XY 平面，父节点绕 X 轴转了 90 度。
    for(let i=0;i<pos.count;i++){
      const j=i%(sides+1)%sides, a=tau*Math.floor(i/(sides+1))/14, p=points[j];
      pos.setXYZ(i,p.x+.008*Math.cos(a)*cs[j],p.z+.008*Math.cos(a)*sn[j],-p.y+.008*Math.sin(a));
    }
    pos.needsUpdate=true; g.computeVertexNormals();
  };
}

// 软绳按固定长度分段。绕开颈、胸、胯和裙摆，保持两端锁在扣环上。
export function cordSolver(T:Three,mesh:Mesh,radius:number) {
  const n=36, radial=10;
  const geometry=new T.CylinderGeometry(radius,radius,1,radial,n,true);
  mesh.geometry.dispose(); mesh.geometry=geometry;
  mesh.frustumCulled=false;
  const p=geometry.attributes.position, uv=geometry.attributes.uv;
  const relative=new T.Vector3(),tangent=new T.Vector3(),side=new T.Vector3(),up=new T.Vector3(),v=new T.Vector3();
  const line=Array.from({length:n+1},()=>new T.Vector3());
  return (a:Vector3,b:Vector3,obstacles:readonly {center:Vector3;radius:number}[],forward:Vector3)=>{
    mesh.visible=a.distanceToSquared(b)>.00001;
    if(!mesh.visible) return;
    const sag=Math.min(.08,.11*a.distanceTo(b));
    for(let i=0;i<=n;i++){
      const f=i/n;
      const pt=line[i].lerpVectors(a,b,f);
      pt.y-=sag*Math.sin(Math.PI*f);
      pt.addScaledVector(forward,.018*Math.sin(Math.PI*f));
    }
    for(let pass=0;pass<5;pass++) {
      for(let i=1;i<n;i++){
        const pt=line[i];
        if(pass) pt.lerp(v.lerpVectors(line[i-1],line[i+1],.5),.68);
        for(const obstacle of obstacles){
          const r=obstacle.radius+radius;
          relative.subVectors(pt,obstacle.center);
          if(relative.lengthSq()>=r*r) continue;
          // 沿选定的外侧投影，左右两端不会从障碍两侧分别跳出。
          const d=relative.dot(forward);
          const h=Math.sqrt(Math.max(0,r*r-relative.lengthSq()+d*d));
          pt.addScaledVector(forward,h-d+.001);
        }
        pt.y=Math.max(radius,pt.y);
      }
    }
    let distance=0;
    side.copy(forward);
    for(let i=0;i<=n;i++){
      if(i) distance+=line[i].distanceTo(line[i-1]);
      tangent.subVectors(line[Math.min(i+1,n)],line[Math.max(i-1,0)]).normalize();
      if(Math.abs(side.dot(tangent))>.985) side.set(0,Math.abs(tangent.y)<.9?1:0,Math.abs(tangent.y)<.9?0:1);
      up.crossVectors(tangent,side).normalize();
      side.crossVectors(up,tangent).normalize();
      for(let j=0;j<=radial;j++){
        const angle=j*tau/radial;
        v.copy(line[i]).addScaledVector(side,radius*Math.cos(angle)).addScaledVector(up,radius*Math.sin(angle));
        uv.setXY(i*(radial+1)+j,j/radial,distance);
        p.setXYZ(i*(radial+1)+j,v.x,v.y,v.z);
      }
    }
    uv.needsUpdate=true;p.needsUpdate=true;geometry.computeVertexNormals();
  };
}

// 在绳圈所在平面测量截面。只抽取四肢对应一侧，双腕交叠也不会量到另一只手。
export function skinCuff(T:Three,body:Mesh,side:number,wrist:boolean){
  const src=body.geometry.attributes.position,ids:number[]=[];
  for(let i=0;i<src.count;i++){
    const x=side*src.getX(i),y=src.getY(i);
    if(wrist ? x>.395 && y>1.175 : x>.015 && x<.152 && y>.075 && y<.265)ids.push(i);
  }
  const inv=new T.Quaternion(),rot=inv.clone(),p=new T.Vector3(),normal=new T.Vector3(0,0,1);
  const offsets=ids.map(()=>new T.Vector3());
  return (ring:Mesh)=>{
    inv.copy(ring.quaternion).invert();
    let count=0,xx=0,xy=0,yy=0;
    for(const idx of ids){
      body.getVertexPosition(idx,p).applyMatrix4(body.matrixWorld).sub(ring.position).applyQuaternion(inv);
      if(Math.abs(p.z)>.014 || p.lengthSq()>.0036)continue;
      offsets[count++].copy(p);
      xx+=p.x*p.x;xy+=p.x*p.y;yy+=p.y*p.y;
    }
    if(count<8)return;
    const angle=.5*Math.atan2(2*xy,xx-yy);
    rot.setFromAxisAngle(normal,angle);
    ring.quaternion.multiply(rot);rot.invert();
    let x0=1,x1=-1,y0=1,y1=-1;
    for(let i=0;i<count;i++){
      const v=offsets[i].applyQuaternion(rot);
      x0=Math.min(x0,v.x);x1=Math.max(x1,v.x);y0=Math.min(y0,v.y);y1=Math.max(y1,v.y);
    }
    const cx=(x0+x1)*.5,cy=(y0+y1)*.5;
    const a=(x1-x0)*.5,b=(y1-y0)*.5;
    if(Math.min(a,b)<.011)return;
    let outer=1;
    for(let i=0;i<count;i++){
      const v=offsets[i];
      outer=Math.max(outer,Math.hypot((v.x-cx)/a,(v.y-cy)/b));
    }
    const {radius,tube}=(ring.geometry as import("three").TorusGeometry).parameters;
    const k=Math.min(1.12,outer)/(radius-tube);
    ring.position.add(p.set(cx,cy,0).applyQuaternion(ring.quaternion));
    ring.scale.set(a*k+.017,b*k+.017,1);
  };
}

export function cuffFitter(T:Three) {
  const normal=new T.Vector3(0,0,1),axis=new T.Vector3(),t=new T.Vector3();
  return (mesh:Mesh,end:Object3D,proximal:Object3D,offset:number,radius:number)=>{
    end.getWorldPosition(mesh.position);
    axis.subVectors(proximal.getWorldPosition(t),mesh.position).normalize();
    mesh.position.addScaledVector(axis,offset);
    mesh.quaternion.setFromUnitVectors(normal,axis);
    const r=(mesh.geometry as import("three").TorusGeometry).parameters.radius;
    mesh.scale.set(radius/r,radius/r,1);
  };
}

// 端点投影到实际环边，不能直接连接两个关节中心。
export function buckle(T:Three,cuff:Mesh,toward:Vector3,out:Vector3){
  const q=cuff.quaternion.clone().invert();
  out.subVectors(toward,cuff.position).applyQuaternion(q);
  out.z=0;
  out.divide(cuff.scale);
  if(out.lengthSq()<1e-8) out.set(1,0,0);
  return out.normalize().multiplyScalar((cuff.geometry as import("three").TorusGeometry).parameters.radius)
    .multiply(cuff.scale).applyQuaternion(cuff.quaternion).add(cuff.position);
}


// 在挂点附近沿器具轴求球体的安全距离。只采相关顶点，避开腿根时连接杆仍从原位置开始。
export function axialClearance(T:Three,body:Mesh) {
  const pos=body.geometry.attributes.position,ids:number[]=[];
  for(let i=0;i<pos.count;i++)
    if(pos.getY(i)>.66 && pos.getY(i)<1.04 && Math.abs(pos.getX(i))<.148) ids.push(i);
  const v=new T.Vector3();
  return (anchor:Vector3,dir:Vector3,radius:number,min:number)=>{
    const rr=(radius+.002)**2;
    let offset=min;
    for(const i of ids) {
      body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld).sub(anchor);
      const along=v.dot(dir);
      if(along < -radius || along>.077) continue;
      const d2=v.lengthSq()-along*along;
      if(d2<rr) offset=Math.max(offset,along+Math.sqrt(rr-d2));
    }
    return offset;
  };
}

// 固定中心，外露段沿两腿之间的净空偏转。只重新采样近端皮肤，迭代复用本帧坐标。
export function guideTool(T:Three,body:Mesh) {
  const pos=body.geometry.attributes.position, ids:number[]=[];
  for(let i=0;i<pos.count;i++){
    if(pos.getY(i)>.53 && pos.getY(i)<1.08 && Math.abs(pos.getX(i))<.196)ids.push(i);
  }
  const start=new T.Vector3(), axis=new T.Vector3(),offset=new T.Vector3(),delta=new T.Vector3();
  const turn=new T.Quaternion(),v=new T.Vector3(),near:Vector3[]=[];
  return (rig:Object3D,r:number,length:number)=>{
    if(length<=.024)return 1;
    start.set(0,0,-1).applyQuaternion(rig.quaternion);
    axis.copy(start);
    const limit=r+.0016;
    let count=0;
    for(const id of ids){
      body.getVertexPosition(id,v).applyMatrix4(body.matrixWorld).sub(rig.position);
      const t=v.dot(start);
      if(t<.018 || t>length+.012 || v.lengthSq()-t*t>(limit+.18*t)**2)continue;
      (near[count++]??=new T.Vector3()).copy(v);
    }
    for(let pass=0;pass<5;pass++){
      let worst=0;
      for(let i=0;i<count;i++){
        const p=near[i],t=p.dot(axis);
        if(t<.023||t>length)continue;
        delta.copy(p).addScaledVector(axis,-t);
        const d=delta.length();
        if(d<.00001 || d>=limit)continue;
        const angle=(limit-d)/t;
        if(angle>worst){worst=angle;offset.copy(delta).multiplyScalar(-angle/d)}
      }
      if(worst<.0001)break;
      axis.add(offset).sub(start).clampLength(0,.17).add(start).normalize();
    }
    // 两边同时夹住时，最坏约束会在左右来回跳。取邻域中净空最大的方向，再按剩余空间收窄外形。
    const gap=(dir:Vector3)=>{
      let space=limit;
      for(let i=0;i<count;i++){
        const p=near[i],t=p.dot(dir);
        if(t<.023||t>length)continue;
        space=Math.min(space,Math.sqrt(Math.max(0,p.lengthSq()-t*t)));
      }
      return space;
    };
    let space=gap(axis);
    if(space<r+.0003){
      const a=new T.Vector3(1,0,0).applyQuaternion(rig.quaternion);
      const b=new T.Vector3().crossVectors(start,a);
      for(const tilt of [.045,.09,.14,.18]){
        for(let k=0;k<16;k++){
          const ang=k*Math.PI/8;
          v.copy(start).addScaledVector(a,tilt*Math.cos(ang)).addScaledVector(b,tilt*Math.sin(ang)).normalize();
          const trial=gap(v);
          if(trial>space){space=trial;axis.copy(v)}
        }
        if(space>r+.0003)break;
      }
    }
    rig.quaternion.premultiply(turn.setFromUnitVectors(start,axis));
    return Math.max(.74,Math.min(1,(space-.00015)/r));
  };
}
