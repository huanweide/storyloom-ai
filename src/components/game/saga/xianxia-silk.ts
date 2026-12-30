import type { Mesh, Object3D, SkinnedMesh } from "three";
import type { XianxiaWear } from "@/core/game/pink-layers";
import { followSurface } from "./doll-surface";

type Three = typeof import("three");
export type SilkState = XianxiaWear["top"];
export const level = (state: SilkState) => state === "half" ? 2 : state === "loose" ? 1 : 0;
export const dressed = (state: SilkState) => !!state && state !== "off";

// 云头用双线回纹，纱与缎复用同一笔形，避免平铺的接缝。
export function cloud(ctx: CanvasRenderingContext2D, x: number, y:number, scale:number, color:string) {
  ctx.save();
  ctx.translate(x,y);ctx.scale(scale,Math.abs(scale));
  ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.lineJoin="round";ctx.lineCap="round";
  ctx.beginPath();
  ctx.moveTo(-103,22);ctx.bezierCurveTo(-86,22,-53,27,-36,11);
  ctx.bezierCurveTo(-56,17,-58,-19,-30,-12);
  ctx.bezierCurveTo(-34,-42,8,-44,12,-18);
  ctx.bezierCurveTo(25,-34,45,-27,45,-11);
  ctx.bezierCurveTo(82,-16,69,25,49,12);
  ctx.bezierCurveTo(44,9,48,2,54,5);
  ctx.moveTo(30,13);ctx.bezierCurveTo(56,6,42,-19,27,-9);
  ctx.bezierCurveTo(20,-6,22,5,30,2);
  ctx.moveTo(-24,-9);ctx.bezierCurveTo(2,-33,19,8,0,9);
  ctx.bezierCurveTo(-15,11,-10,-10,-1,-3);
  ctx.moveTo(-89,27);ctx.bezierCurveTo(-44,29,-42,15,-16,16);
  ctx.bezierCurveTo(31,18,8,42,89,15);
  ctx.moveTo(-9,22);ctx.bezierCurveTo(11,27,18,42,62,29);
  ctx.stroke();ctx.restore();
}

// 裁片保留素体的原始权重与形变目标，在绑定姿势上画裁边，弯腰时花纹不会游走。
const cut = `
varying vec3 vCut;
uniform vec3 uSilk;
uniform sampler2D uClouds;
vec3 makeSilk(vec3 p) {
  float x=abs(p.x),side=smoothstep(.036,.15,x);
  float front=smoothstep(-.033,.028,p.z);
  float state=uSilk.x,halfDrop=max(0.,state-1.),loose=min(1.,state);
  float faded=loose*(.014+.021*smoothstep(-.082,.123,p.x));
  vec3 white=vec3(1.,.987,.974), blue=vec3(.294,.632,.735);
  vec3 shade=vec3(.088,.247,.35);
  float hem=0., pattern=0., seam=1., fold=0.;
  if (uSilk.y<.5) {
    float shift=halfDrop*(.100+.022*p.x/.16);
    float band=.94+.017*side-.012*front-faded-shift-p.y;
    float arc=mix(.823+.119*pow(x/.155,2.36),.834+.112*pow(x/.155,1.32),front);
    float opening=p.y+shift-min(arc,.931+.017*side-.012*front-faded);
    hem=min(band,opening);
    if (hem<0. || x>.164) discard;
    seam=abs(x-(.034+max(.0,p.y+shift-.835)*.72));
    float wedge=smoothstep(.0,.003,x-(.036+max(.0,p.y+shift-.835)*.72));
    white=mix(white,blue,.65*wedge+.18*smoothstep(.010,.080,band));
    fold=band*220.+sin(x*55.)*2.+p.z*41.;
  } else {
    float wrap=step(1.5,uSilk.y);
    float drop=halfDrop*(.099+.042*smoothstep(-.11,.11,p.x))+faded*.57;
    float height=p.y+drop;
    float neck=1.255+.022*smoothstep(.015,.088,x);
    float back=mix(1.138,1.223,wrap);
    float collar=mix(back,neck,smoothstep(.013,.066,p.z));
    // 侧翼包过胸部最宽处再向颈部收窄。松开只降领口，半褪才带动侧翼下移。
    float wingHeight=height-.57*faded;
    float edge=mix(.130,.042,smoothstep(1.225,1.305,wingHeight));
    float triangle=min(min(edge-x, height-.98-.94*x),p.z-.005);
    float tie=min(.0038-abs(height-1.106),.138-x);
    float panel=mix(max(min(triangle,1.299-height),tie),min(collar-height,p.y-1.00),wrap);
    float strapX=mix(.078,.042,smoothstep(1.223,1.34,height));
    float strap=min(.008-abs(x-strapX),min(height-1.202,1.34-height));
    if(wrap<.5) {
      // 颈结不下滑，系带在新领口与颈后系结之间连续伸展。
      float along=clamp((height-1.298)/(.048+drop),0.,1.);
      float lace=min(.0034-abs(x-mix(.040,.029,along)),min(height-1.287,1.349-p.y));
      lace=min(lace,p.z+.030+.03*smoothstep(1.323,1.346,p.y));
      float neckBand=min(.0034-abs(p.y-1.346),min(.032-x,-.025-p.z));
      strap=max(lace,neckBand);
    }
    hem=max(panel,strap);
    if (hem<0. || x>.133 || p.y<.969) discard;
    seam=wrap>.5 && p.z>.036 ? abs(p.x-.70*(height-1.14)) : 1.;
    float border=1.-smoothstep(.013,.014,seam);
    white=mix(white,blue,.76*border+.10*(1.-smoothstep(1.00,1.135,p.y)));
    if (wrap>.5 && p.z>.036 && panel>.005) white=mix(white,blue,.76*(1.-smoothstep(.010,.012,panel)));
    vec2 uv=vec2(.5+p.x/.28,(height-.98)/.35);
    pattern=texture2D(uClouds,clamp(uv,.0,1.)).a;
    fold=height*170.+sin(x*34.)*1.25+p.z*45.;
    if(border>.5){
      float jacquard=abs(abs(fract((height+p.x*.36)*28.)-.5)-seam*36.);
      if(jacquard<.062) white=mix(white,vec3(.98,.986,.955),.88);
    }
  }
  float waves=.020*sin(fold)+.009*cos(1.46*fold+1.1);
  vec3 satin=white*(.949+waves+.018*cos(p.x*133.+p.y*41.));
  satin=mix(satin,vec3(.225,.588,.668),.83*pattern);
  float pipe=min(hem,abs(seam-.012)*step(.5,uSilk.y)+seam*step(uSilk.y,.5));
  satin=mix(satin,blue,1.-smoothstep(.0032,.0043,hem));
  satin=mix(satin,shade,.80*(1.-smoothstep(.0010,.0017,pipe)));
  if(abs(hem-.0023)<.00054) satin=vec3(1.,.926,.734);
  return satin;
}
`;

export function makeSilk(T:Three,parent:Object3D,body:Mesh) {
  const source=body as SkinnedMesh;
  const cloth = new T.Group();
  cloth.name="云汐 · 绫罗";parent.add(cloth);
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=768;
  const c=canvas.getContext("2d");
  if (c) {
    cloud(c,350,208,1.46,"#fff");cloud(c,490,245,.91,"#fff");
    cloud(c,575,313,-.78,"#fff");cloud(c,231,405,.87,"#fff");
    cloud(c,290,457,-.59,"#fff");cloud(c,487,495,-1.17,"#fff");
  }
  const clouds=new T.CanvasTexture(canvas);clouds.anisotropy=4;
  function liner(id:number,name:string) {
    const factors=new T.Vector3(0,id,0);
    const material=new T.MeshStandardMaterial({ toneMapped:false,roughness:.56,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1 });
    material.addEventListener("dispose",()=>clouds.dispose());
    material.customProgramCacheKey=()=>"yunxi.silk";
    material.onBeforeCompile=(shader)=>{
      shader.uniforms.uSilk={value:factors};
      shader.uniforms.uClouds={value:clouds};
      shader.vertexShader="varying vec3 vCut; uniform vec3 uSilk;\n"+shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vCut=position;
      float loft=.0015+uSilk.y*.00165;
      transformed+=normal*loft;
      if(uSilk.y>.5 && position.z>.018 && position.y>1.00 && position.y<1.30) {
        float y=position.y;
        float x=abs(position.x);
        float height=.108+.053*smoothstep(1.022,1.177,y)-.043*smoothstep(1.194,1.249,y)-.061*smoothstep(1.228,1.283,y);
        float bridge=height-.042*smoothstep(.023,.125,x)-.025*smoothstep(.081,.128,x);
        float factor=smoothstep(.018,.074,position.z)*(1.-smoothstep(.11,.131,x));
        // 仅在正面架起缎面，侧翼保留原法线偏移，避免前推后露出外侧皮肤。
        if(uSilk.y<1.5) factor*=smoothstep(-.05,.42,normal.z)*(1.-smoothstep(.073,.101,x));
        float z=sqrt(pow(abs(transformed.z-bridge),2.)+.00009);
        transformed.z=mix(transformed.z,.5*(transformed.z+bridge+z)+loft,factor);
      }`);
      shader.fragmentShader=cut+shader.fragmentShader
        .replace("#include <color_fragment>","diffuseColor.rgb=makeSilk(vCut);")
        .replace("#include <opaque_fragment>",`
          float x=abs(vCut.x);
          float front=smoothstep(.01,.08,vCut.z);
          float mask=front*smoothstep(.985,1.078,vCut.y)*(1.-smoothstep(1.232,1.29,vCut.y));
          float sheen=smoothstep(-.5,1.,dot(normal,normalize(vec3(.35,.69,.4))));
          float broad=.78+.19*smoothstep(1.048,1.202,vCut.y)-.12*smoothstep(.065,.132,x);
          vec3 silkShade=mix(vec3(.57,.676,.758),vec3(1.),sheen);
          outgoingLight=diffuseColor.rgb*mix(silkShade,vec3(broad,broad+.016,broad+.048),mask*.98);
          #include <opaque_fragment>
        `);
    };
    const geo=new T.BufferGeometry();
    for(const [k,v] of Object.entries(body.geometry.attributes)) geo.setAttribute(k,v);
    geo.morphAttributes=body.geometry.morphAttributes;geo.morphTargetsRelative=body.geometry.morphTargetsRelative;
    const {index,attributes:{position}}=body.geometry;
    const faces:number[]=[];
    for(let i=0;i<(index?.count??position.count);i+=3) {
      const a=index?.getX(i)??i,b=index?.getX(i+1)??i+1,d=index?.getX(i+2)??i+2;
      if([a,b,d].some(v=>Math.abs(position.getX(v))<.171&&position.getY(v)>(id ? .95 : .68)&&position.getY(v)<(id?1.365:.975))) faces.push(a,b,d);
    }
    geo.setIndex(faces);
    const mesh=new T.SkinnedMesh(geo,material);
    mesh.name=name;mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;
    mesh.bindMode=source.bindMode;mesh.bind(source.skeleton,source.bindMatrix);
    mesh.morphTargetInfluences=source.morphTargetInfluences;
    cloth.add(mesh);
    return (s:SilkState,state=level(s))=>{
      mesh.visible=dressed(s);
      if(!mesh.visible)return;
      factors.x=state;mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;
    };
  }
  const top=liner(2,"霜绡交领"),dudou=liner(1,"流云肚兜"),brief=liner(0,"玉结绫裤");
  const silk=new T.MeshStandardMaterial({color:0xc6e3e4,roughness:.48});
  const jade=new T.MeshStandardMaterial({color:0x70c7c5,roughness:.28});
  const metal=new T.MeshStandardMaterial({color:0xeac181,roughness:.34,metalness:.36});
  const pearl=new T.SphereGeometry(1,12,8);
  const V=T.Vector3;
  function bow(side:number,neck=false) {
    const knot=new T.Group();cloth.add(knot);
    knot.name=neck?"颈后系结":side?"双绦玉结":"背后系结";
    const backTie=!neck&&!side;
    const anchor=(neck?[0]:backTie?[0,1,1.25,1.5,1.75,2]:[0,1,2]).map(l=>{
      const x=.133*side;
      const y=neck?1.346:side ? .942-(l>0?(side>0 ? .037:.014):0)-(l===2?(side>0 ? .119:.081):0):1.106-.0122*Math.min(1,l)-.120*Math.max(0,l-1);
      const backZ=-.024-.049*Math.max(0,l-1)**2;
      return followSurface(T,body,new V(x,y,neck?-.061:side ? .054:backZ));
    });
    function drop(x:number,y:number,z:number,r:number,h:number,m:typeof jade){
      const s=new T.Mesh(pearl,m);s.position.set(x,y,z);s.scale.set(r,h,r);knot.add(s);
    }
    for(const sign of [-1,1]){
      const points=[[0,0,0],[12,9,2],[22,6,5],[18,-3,6],[2,0,2],[11,-17,6],[12,-37,10],[16,-52+sign*6,13]];
      const crv=new T.CatmullRomCurve3(points.map(([x,y,z])=>new V(sign*x,y,z).multiplyScalar(.001)));
      knot.add(new T.Mesh(new T.TubeGeometry(crv,38,.0018,5,false),silk));
    }
    drop(0,0,.003,.005,.004,silk);
    if(side){
      drop(0,-.008,.007,.0027,.004,metal);drop(0,-.016,.008,.005,.0068,jade);
    }
    const normal=new T.Quaternion().setFromAxisAngle(new V(0,1,0),side?side*1.13:Math.PI);
    const bone=source.skeleton.bones.find(b=>b.name===(neck?"J_Bip_C_Neck":side?"J_Bip_C_Hips":"J_Bip_C_Chest"));
    const nextPoint=new V();
    return (s:SilkState,time:number,state=level(s))=>{
      knot.visible=dressed(s); if(!knot.visible)return;
      const frame=neck?0:backTie&&state>1?1+(state-1)*4:state;
      const i=Math.floor(frame);
      anchor[i](knot.position);
      if(frame>i){
        anchor[i+1](nextPoint);
        knot.position.lerp(nextPoint,frame-i);
      }
      knot.quaternion.copy(normal);
      if (bone) {
        bone.getWorldQuaternion(knot.quaternion);
        knot.quaternion.multiply(normal);
      }
      knot.rotateZ(Math.sin(time*2.1+side)*.058);
      knot.translateZ(.0035);
    };
  }
  const left=bow(-1),right=bow(1),back=bow(0),neck=bow(0,true);
  let previousTime=0, position=0, target=0, start=0, elapsed=0, active=false;
  return (time:number,wear:XianxiaWear)=>{
    const next=level(wear.intimate);
    if(!active || time<previousTime){
      start=position=target=next;
      elapsed=0;
    } else if(next!==target){
      start=position;
      target=next;
      elapsed=0;
    }
    // 反向切换从当前裁边接续，中途加载则直接恢复存档的穿着状态。
    elapsed+=Math.min(.065,Math.max(0,time-previousTime));
    previousTime=time;
    active=dressed(wear.intimate);
    const t=Math.min(1,elapsed/(.25+.17*Math.abs(target-start)));
    position=start+(target-start)*t*t*(3-2*t);
    top(wear.top);dudou(wear.intimate,position);brief(wear.underwear);
    const exposed=!(dressed(wear.top)&&wear.top!=="half");
    neck(exposed?wear.intimate:undefined,time);back(exposed?wear.intimate:undefined,time,position);
    left(wear.underwear,time);right(wear.underwear,time);
  };
}
