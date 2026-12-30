import type {Object3D,SkinnedMesh,Mesh} from "three";
type Three=typeof import("three");

// 皮肤和甲面始终独立。袜子在皮肤外有自己的拓扑、骨骼权重和透明度。
export const FOOT_SHELLS=["JadeSilk","JadeSheer","JadeWool","JadeTights"] as const;
type FootFabric={
  shell:typeof FOOT_SHELLS[number]|null;
  weave:number; nails:boolean; thick:boolean; white:boolean; opacity:number; roughness:number;
};
export function footLayers(style:import("@/core/game/pink-layers").HosieryStyle,name:string):FootFabric{
  const white=/白|雪|月色|象牙|珍珠/.test(name);
  if(style==="none")return {shell:null,weave:0,nails:true,thick:false,white:false,opacity:0,roughness:.62};
  if(style==="socks")return {shell:"JadeWool",weave:/棉/.test(name)?3:2,nails:false,thick:true,white:true,opacity:1,roughness:.85};
  const silk={weave:white?1.25:1,nails:true,thick:false,white};
  if(/连体|连裤|裤袜/.test(name))return {...silk,shell:"JadeTights",opacity:.46,roughness:.28};
  if(/短|踝/.test(name))return {...silk,shell:"JadeSheer",opacity:white?.62:.5,roughness:.55};
  return {...silk,shell:"JadeSilk",opacity:white?.24:.5,roughness:white?.29:.42};
}

// 按件缓存，切换时只改可见性和材质。旧资产继续走贴图回退。
export function bindPolishFeet(root:Object3D,wet:{value:number}){
  const nails=["Nails_L","Nails_R"].map(name=>root.getObjectByName(name));
  const bells=["BellAnklet_L","BellAnklet_R"].map(name=>root.getObjectByName(name));
  const shells=FOOT_SHELLS.map(name=>root.getObjectByName(name) as SkinnedMesh|undefined);
  if(!nails.every(Boolean)||!shells.every(Boolean))return;
  const inShoes={value:0};
  for(const bell of bells){
    if(!bell)continue;
    const m=(bell as Mesh).material as import("three").MeshStandardMaterial;
    m.emissive.setRGB(.12,.17,.17);
    m.metalness=.56;
  }
  for(const sock of shells){
    if(!sock)continue;
    sock.visible=false;
    sock.castShadow=sock.name==="JadeWool";
    sock.receiveShadow=false;
    const m=sock.material as import("three").MeshStandardMaterial;
    m.depthWrite=true;
    // 两腿交叠处只保留朝向相机的最近袜面。鞋内布料随鞋面遮挡。
    m.customProgramCacheKey=()=>"polish-shell-"+sock.name;
    m.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{polishWet:wet,polishShoes:inShoes});
      shader.vertexShader="varying vec3 restFoot;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nrestFoot=position;");
      shader.fragmentShader="varying vec3 restFoot;uniform float polishWet,polishShoes;\n"+shader.fragmentShader.replace("#include <color_fragment>",`
        #include <color_fragment>
        if(polishShoes>.5 && restFoot.z>.065) discard;
        float strand=sin((restFoot.x+restFoot.z*.16)*3200.)*sin((restFoot.y+restFoot.z)*3500.);
        float edge=1.-smoothstep(.001,.006,abs(restFoot.y-${sock.name==="JadeSilk"?".64":sock.name==="JadeSheer"?".15":sock.name==="JadeWool"?".135":"1.006"}));
        diffuseColor.a=mix(diffuseColor.a,1.,edge*.36);
        diffuseColor.rgb*=1.+strand*${sock.name==="JadeWool"?".037":".012"}-edge*.06;
        float patchWet=polishWet*smoothstep(.018,.082,restFoot.z);
        diffuseColor.rgb*=1.-patchWet*.23;
      `).replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.18,patchWet);");
    };
  }
  return (fabric:FootFabric,shod:boolean,anklet:boolean)=>{
    inShoes.value=shod?1:0;
    for(const item of nails)if(item)item.visible=fabric.nails&&!shod;
    for(const item of bells)if(item)item.visible=anklet;
    for(const item of shells){
      if(!item)continue;
      item.visible=item.name===fabric.shell;
      if(!item.visible)continue;
      const m=item.material as import("three").MeshStandardMaterial;
      if(fabric.white)m.color.setRGB(.95,.94,.92);
      else m.color.setRGB(.03,.03,.035);
      m.opacity=fabric.opacity;
      m.roughness=fabric.roughness;
    }
  };
}

// 只在旧资产没有独立足部时使用填充脚。鞋、袜口和甲面都随原骨骼。
export function wearFeet(jade:Object3D|undefined,fill:Object3D[],shoes:Object3D[],cap:Object3D|undefined,shod:boolean,thick:boolean) {
  for(const m of shoes)m.visible=shod;
  for(const m of fill)m.visible=shod&&!jade;
  if(jade)jade.visible=true;
  if(cap)cap.visible=thick&&!shod;
}

export function tailorShoes(T:Three,shoes:Object3D[]){
 for(const o of shoes){
  const m=o as Mesh;
  if(!m.isMesh||m.userData.jadeFit)continue;
  m.userData.jadeFit=true;
  const p=m.geometry.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const vamp=T.MathUtils.smoothstep(z,-.016,.033)*(1-T.MathUtils.smoothstep(z,.064,.106));
    const toe=T.MathUtils.smoothstep(z,.056,.127);
    const lift=.005*vamp*T.MathUtils.smoothstep(y,.018,.047);
    p.setXYZ(i,x+Math.sign(x)*((Math.abs(x)-.075)*(.055*vamp-.08*toe)-.003*toe),y+lift,z-.005*toe);
  }
  p.needsUpdate=true;
  m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();
 }
}

// 袜尖跨过趾缝。取新版脚前掌横截面，继承局部权重、材质、湿润与阴影。
export function knitToeBox(T:Three,feet:SkinnedMesh){
 if(!feet.isSkinnedMesh||!feet.parent)return;
 const {position:p,skinIndex:si,skinWeight:sw,uv}=feet.geometry.attributes;
 const vertices:number[]=[],uvs:number[]=[],bones:number[]=[],weights:number[]=[],faces:number[]=[];
 const rows=[
  // 前后位置、中心横移、半宽、上沿、下沿，单位为毫米。
  [51,76,28,41,17],[57,76,31.8,41,13.5],[64,76,32.8,39,13.2],[71,75.8,32.5,36.7,13.1],
  [78,75,31.9,35,12.8],[85,73,30,34.7,12.8],[91,71,27.5,34.6,12.9],
  [97,68,24,34,13.1],[103,64.5,19.6,33.6,13.3],[108,62,14.7,32,14.6],
  [111,60,10,29,17],[112.5,59,5,26,20],[113,59,.1,23.1,22.9]
 ];
 const N=36;
 for(const s of [1,-1]){
  const candidates:number[]=[];
  for(let i=0;i<p.count;i+=3)if(p.getX(i)*s>0&&p.getZ(i)>.039)candidates.push(i);
  if(!candidates.length)return;
  const offset=vertices.length/3;
  for(const [k,[z0,c,r,hi,lo]] of rows.entries())for(let j=0;j<N;j++){
   const a=j*2*Math.PI/N,h=Math.cos(a),v=Math.sin(a);
   const x=s*(c+r*Math.sign(h)*Math.pow(Math.abs(h),.78))*.001;
   const y=(hi+lo+(hi-lo)*Math.sign(v)*Math.pow(Math.abs(v),.81))*.0005-.0028*Math.max(h,0)*Math.sin(k/rows.length*Math.PI);
   const z=z0*.001;
   let id=candidates[0],dist=Infinity;
   for(const i of candidates){
    const d=(x-p.getX(i))**2+(y-p.getY(i))**2+(z-p.getZ(i))**2;
    if(d<dist){dist=d;id=i}
   }
   vertices.push(x,y,z);uvs.push(uv.getX(id),uv.getY(id));
   for(let u=0;u<4;u++){bones.push(si.getComponent(id,u));weights.push(sw.getComponent(id,u))}
   if(k){
     const a=offset+(k-1)*N+j,b=offset+(k-1)*N+(j+1)%N;
     if(s>0)faces.push(a,b,a+N,b,b+N,a+N);
     else faces.push(a,a+N,b,b,a+N,b+N);
   }
  }
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
 geo.setAttribute("uv",new T.Float32BufferAttribute(uvs,2));
 geo.setAttribute("skinIndex",new T.Uint16BufferAttribute(bones,4));
 geo.setAttribute("skinWeight",new T.Float32BufferAttribute(weights,4));
 geo.setIndex(faces);geo.computeVertexNormals();
 const cap=new T.SkinnedMesh(geo,feet.material);
 cap.name="JadeKnit";cap.frustumCulled=false;cap.visible=false;
 cap.position.copy(feet.position);cap.quaternion.copy(feet.quaternion);cap.scale.copy(feet.scale);
 cap.bind(feet.skeleton,feet.bindMatrix);cap.bindMode=feet.bindMode;
 feet.parent.add(cap);return cap;
}
