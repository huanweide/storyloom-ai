import type { Mesh, Object3D, Vector3 } from "three";

type Three = typeof import("three");
const RINGS = 21, SIDES = 96, PLANES = 32;
const tau = 2 * Math.PI;
const clamp = (x:number) => Math.min(1,Math.max(0,x));

// 逐层求横截面的支撑面。取凸包会在两腿之间自然架桥，不会陷入腿缝。
export function skirtEnvelope(points: Float32Array, rows: Float32Array, support: Float32Array) {
  support.fill(0);
  for (let i=0;i<points.length;i+=3) {
    const x=points[i], y=points[i+1], z=points[i+2];
    if (y<-.24 || y>.18) continue;
    const first=Math.max(0,Math.floor((.096-y)/.012)-4);
    const last=Math.min(RINGS-1,first+9);
    for(let j=0;j<PLANES;j++) {
      const width=x*cs[j]+z*sn[j];
      if(width<.04) continue;
      for(let r=first;r<=last;r++){
        const dy=Math.abs(rows[r]-y);
        const d=width-Math.max(0,dy-.009)*.83;
        const n=r*PLANES+j;
        if(d>support[n]) support[n]=d;
      }
    }
  }
}
const cs=Array.from({length:PLANES},(_,i)=>Math.cos(tau*i/PLANES));
const sn=Array.from({length:PLANES},(_,i)=>Math.sin(tau*i/PLANES));
const dirs=Array.from({length:SIDES},(_,i)=>{
  const x=Math.cos(tau*i/SIDES),z=Math.sin(tau*i/SIDES);
  return {x,z,proj:cs.map((c,j)=>x*c+z*sn[j])};
});

export function makeDrape(T: Three, root: Object3D, skirt?: Object3D) {
  const body=root.getObjectByName("Body_(merged)") as Mesh | undefined;
  const bone=(s:string)=>root.getObjectByName("J_Bip_"+s);
  const hip=bone("C_Hips"), l=bone("L_UpperLeg"), r=bone("R_UpperLeg");
  const lk=bone("L_LowerLeg"),rk=bone("R_LowerLeg"),spine=bone("C_Chest");
  if(!body?.isMesh || !skirt || !hip || !l || !r || !lk || !rk || !spine) return null;
  const pos=body.geometry.attributes.position, samples:number[]=[];
  for(let i=0;i<pos.count;i++){
    if(pos.getY(i)>.39 && pos.getY(i)<1.118 && Math.abs(pos.getX(i))<.185) samples.push(i);
  }
  if(samples.length<50) return null;
  const geo=new T.BufferGeometry(), n=RINGS*SIDES;
  const vertices=new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage);
  const bind=new T.BufferAttribute(new Float32Array(n*3),3);
  const colors=new T.BufferAttribute(new Float32Array(n*3),3);
  const indices:number[]=[];
  for(let i=0;i<RINGS;i++){
    const f=i/(RINGS-1);
    for(let j=0;j<SIDES;j++){
      const a=i*SIDES+j, b=i*SIDES+(j+1)%SIDES;
      if(i<RINGS-1) indices.push(a,b,a+SIDES,b,b+SIDES,a+SIDES);
      bind.setXYZ(a,dirs[j].x*(.107+.075*f),1.038-.24*f,dirs[j].z*.13);
      const edge=i===0 || i===2 || i===RINGS-2;
      const tone=edge ? 1.38 : i<2 || i===RINGS-1 ? .73 : 1-.075*Math.cos(tau*j/6);
      colors.setXYZ(a,tone, tone, tone);
    }
  }
  geo.setAttribute("position",vertices); geo.setAttribute("drapeBind",bind);
  geo.setAttribute("color",colors); geo.setIndex(indices);
  const material=new T.MeshStandardMaterial({color:0xc0b6cc,roughness:.84,side:T.DoubleSide,vertexColors:true});
  const mesh=new T.Mesh(geo,material);
  mesh.name="Drape"; mesh.frustumCulled=false; mesh.castShadow=true; mesh.receiveShadow=true;
  for(const child of skirt.children) child.visible=false;
  skirt.add(mesh);
  const points=new Float32Array(samples.length*3), rows=new Float32Array(RINGS), planes=new Float32Array(RINGS*PLANES);
  const vector=()=>new T.Vector3();
  const center=vector(), xAxis=vector(), yAxis=vector(), zAxis=vector(), down=vector(), temp=vector(), point=vector();
  const inverse=new T.Matrix4(), toLocal=new T.Matrix4(), basis=new T.Matrix4();
  const project=(p:Vector3)=>p.applyMatrix4(inverse);
  function update() {
    if(!skirt!.visible) return;
    hip!.getWorldPosition(center);
    l!.getWorldPosition(xAxis).sub(r!.getWorldPosition(temp)).normalize();
    spine!.getWorldPosition(yAxis).sub(center).normalize();
    lk!.getWorldPosition(down).add(rk!.getWorldPosition(temp)).multiplyScalar(.5).sub(center).normalize();
    const fold=clamp((yAxis.dot(down)+.91)*2.7);
    yAxis.addScaledVector(down,-.97).normalize();
    zAxis.crossVectors(xAxis,yAxis).normalize();
    yAxis.crossVectors(zAxis,xAxis).normalize();
    basis.makeBasis(xAxis,yAxis,zAxis).setPosition(center);
    inverse.copy(basis).invert().multiply(body!.matrixWorld);
    toLocal.copy(skirt!.matrixWorld).invert();
    for(let i=0;i<samples.length;i++) project(body!.getVertexPosition(samples[i],temp)).toArray(points,3*i);
    for(let i=0;i<RINGS;i++) rows[i]=.096-.012*i;
    skirtEnvelope(points,rows,planes);
    const liftL=clamp(1+lk!.getWorldPosition(temp).sub(center).normalize().dot(yAxis));
    const liftR=clamp(1+rk!.getWorldPosition(temp).sub(center).normalize().dot(yAxis));
    for(let i=0;i<RINGS;i++){
      const t=i/(RINGS-1), flare=t*t*t;
      for(let j=0;j<SIDES;j++){
        const {x,z,proj}=dirs[j];
        const lift=clamp((x>0?liftL:liftR)*2.7)*Math.abs(x);
        const h=rows[i]-.069*fold*(1-t)**2*(.64+.36*Math.max(z,0))
          +t*t*(.064*fold+.034*lift+.003*Math.sin(3*j*tau/SIDES));
        const section=Math.min(RINGS-1,Math.max(0,(.096-h)/.012));
        const row=Math.floor(section);
        let radius=.27;
        for(let k=0;k<PLANES;k++){
          if(proj[k]<=.22) continue;
          const m=row*PLANES+k;
          const next=planes[m+(row<RINGS-1 ? PLANES : 0)];
          const prev=planes[m-(row>0 ? PLANES : 0)];
          const span=Math.max(planes[m]+(next-planes[m])*(section-row),(next+prev)*.5);
          radius=Math.min(radius,(span+.0155)/proj[k]);
        }
        const pleat=(.5+.5*Math.cos(tau*j/6))**2;
        const hem=Math.max(radius, (.097+.067*clamp(t*2.4))*(.67+.33*x*x));
        const width=hem+(.018+.009*pleat)*flare+.004*t*t*pleat;
        point.set(x*width,h,z*width).applyMatrix4(basis);
        point.y=Math.max(.004,point.y-.012*flare);
        point.applyMatrix4(toLocal);
        vertices.setXYZ(i*SIDES+j,point.x,point.y,point.z);
      }
    }
    vertices.needsUpdate=true;
    geo.computeVertexNormals();
  }
  return {mesh,update};
}
