import type { Intersection, Mesh, Object3D, Vector3, Vector4 } from "three";
import type { PinkShowcaseLayers } from "@/core/game/pink-layers";

type Three = typeof import("three");
export type SurfaceSpot = "head" | "neck" | "handL" | "handR" | "footL" | "footR" | "back" | "thighL" | "thighR" | "butt" | "buttL" | "buttR" | "chest" | "chestL" | "chestR" | "rear" | "pelvic" | "belly" | "armL" | "armR" | "calfL" | "calfR";
export const CONTACT_LIMIT = 24;

// 模型静止坐标以米为单位，+X 在角色左侧。锁定点稍后吸附到实际三角面。
const guides: Record<SurfaceSpot, [number, number, number]> = {
  head:[.035,1.43,.075],neck:[0,1.35,.009],
  handL:[.573,1.293,.008],handR:[-.573,1.293,.008],
  footL:[.074,.057,.043],footR:[-.074,.057,.043],
  chestL:[.054,1.212,.148],chestR:[-.054,1.212,.148],rear:[0,.899,-.0711],
  pelvic:[0,.867,.059], chest: [0,1.22,.113], belly: [0,1.035,0.12],
  armL: [0.325,1.22,0.02], armR: [-0.325,1.22,0.02],
  calfL: [0.085,0.34,-0.06], calfR: [-0.085,0.34,-0.06],
  buttL: [0.072, 0.875, -0.13], buttR: [-0.072, 0.875, -0.13],
  butt: [0, 0.894, -0.115], back: [0, 1.175, -0.09],
  thighL: [0.086, 0.68, -0.08], thighR: [-0.086, 0.68, -0.08],
};

export function surfaceSpot(p: Vector3): SurfaceSpot {
  if(p.y>1.382)return "head";
  if(p.y>1.332 && Math.abs(p.x)<.067)return "neck";
  if(Math.abs(p.x)>.518 && p.y>.94)return p.x>0?"handL":"handR";
  if(p.y<.118)return p.x>0?"footL":"footR";
  if (Math.abs(p.x) > 0.17 && p.y > 0.92) return p.x > 0 ? "armL" : "armR";
  if (p.y < 0.46) return p.x >= 0 ? "calfL" : "calfR";
  if(Math.abs(p.x)<.038 && p.y>.816 && p.y<.916 && p.z>.002)return "pelvic";
  if (Math.abs(p.x)<.023 && Math.abs(p.y-.899)<.026 && p.z<-.023)return "rear";
  if (p.y<.846 && (p.z>0 || p.y<.805))return p.x>=0?"thighL":"thighR";
  if (p.z > 0.035 && p.y >= 0.84) return p.y<1.13?"belly":Math.abs(p.x)<.012?"chest":p.x>0?"chestL":"chestR";
  if (p.y >= 0.99) return "back";
  if (p.y < 0.805) return p.x >= 0 ? "thighL" : "thighR";
  return Math.abs(p.x) < 0.024 ? "butt" : p.x > 0 ? "buttL" : "buttR";
}

// 射线命中的是变形后的三角面。用同一组重心坐标还原静止位置，无需反算骨骼旋转。
export function restHit(T: Three, hit: Intersection) {
  const mesh = hit.object as Mesh;
  if (!mesh.isMesh) return null;
  const {face, barycoord: weights} = hit;
  if (!face || !weights) return null;
  const pos = mesh.geometry.attributes.position;
  const v = new T.Vector3();
  return new T.Vector3().addScaledVector(v.fromBufferAttribute(pos, face.a), weights.x)
    .addScaledVector(v.fromBufferAttribute(pos, face.b), weights.y)
    .addScaledVector(v.fromBufferAttribute(pos, face.c), weights.z);
}

function surfaceTriangle(T: Three, mesh: Mesh, guide: Vector3) {
  const indices = [0,0,0], weights = new T.Vector3();
  const {index, attributes: {position}} = mesh.geometry;
  const tri = new T.Triangle(), q = new T.Vector3(), best = guide.clone();
  let distance = Infinity;
  const at = (i: number) => index ? index.getX(i) : i;
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    tri.a.fromBufferAttribute(position, at(i));
    tri.b.fromBufferAttribute(position, at(i+1));
    tri.c.fromBufferAttribute(position, at(i+2));
    tri.closestPointToPoint(guide, q);
    const d = q.distanceToSquared(guide);
    if (d < distance && tri.getBarycoord(q, weights) !== null) {
      distance = d; best.copy(q);
      indices[0]=at(i); indices[1]=at(i+1); indices[2]=at(i+2);
    }
  }
  tri.a.fromBufferAttribute(position,indices[0]);
  tri.b.fromBufferAttribute(position,indices[1]);
  tri.c.fromBufferAttribute(position,indices[2]);
  tri.getBarycoord(best,weights);
  return {best, weights, indices};
}

export function closestSurface(T: Three, mesh: Mesh, guide: Vector3) {
  return surfaceTriangle(T, mesh, guide).best;
}

// 一次定位，之后每帧只采样三个随骨骼运动的顶点，返回当前表面世界坐标。
export function followSurface(T: Three, mesh: Mesh, guide: Vector3) {
  const {indices, weights} = surfaceTriangle(T,mesh,guide);
  const tri=new T.Triangle(), normal=new T.Vector3(), ref=new T.Vector3();
  const points=[tri.a,tri.b,tri.c], turn=new T.Quaternion();
  return (out: Vector3, orientation?:import("three").Quaternion) => {
    out.set(0,0,0);
    for(let k=0;k<3;k++){
      mesh.getVertexPosition(indices[k],points[k]).applyMatrix4(mesh.matrixWorld);
      out.addScaledVector(points[k],weights.getComponent(k));
    }
    // 以骨盆朝向限制法线偏转，防止三角面在深屈髋下翻转后器具掉头。
    if(orientation) {
      ref.set(0,0,1).applyQuaternion(orientation);
      tri.getNormal(normal);
      const facing=normal.dot(ref);
      if(facing<0) normal.negate();
      if(normal.lengthSq()>.9){
        // 面片接近侧切或翻面时，把方向连续交还骨盆，锚点仍用实际蒙皮。
        normal.lerp(ref,1-.37*T.MathUtils.smoothstep(Math.abs(facing),.03,.52)).normalize();
        orientation.premultiply(turn.setFromUnitVectors(ref,normal));
      }
    }
    return out;
  };
}

const ink = `
uniform vec4 uMarks[${CONTACT_LIMIT}];
uniform int uMarksCount;
varying vec3 vRestSkin;
float fingerMask(vec2 p, vec2 end, float r) {
  return 1.0 - smoothstep(r*0.55, r, length(p - end*clamp(dot(p,end)/dot(end,end), 0.0, 1.0)));
}
float surfaceRed(vec3 point) {
  vec3 localN=normalize(cross(dFdx(point),dFdy(point))+vec3(.000000001));
  float strength = 0.0;
  for (int i=0; i<${CONTACT_LIMIT}; ++i) {
    if (i >= uMarksCount) break;
    vec4 m = uMarks[i];
    vec3 d = point - m.xyz;
    if (dot(d,d) > 0.018) continue;
    if (m.y<.924 && m.y>.816 && abs(m.x)<.04 && point.z*m.z<0.) continue;
    vec2 p = d.xy;
    float mask;
    float glow;
    if (m.w < 0.0) {
      // 用身体表面的切线展开，侧面和足底也能产生完整的线状痕。
      vec3 n=localN;
      float angle=.41+.26*sin(m.x*106.+m.y*31.+m.z*32.);
      // 在整条痕迹上使用同一朝向，避免胸侧、腿侧等曲面切换参考轴产生断线。
      vec3 axis=abs(n.y)>.965 ? vec3(1.,-.21,.16) : vec3(angle*.45,-1.,.08);
      vec3 across=normalize(cross(n,axis));
      vec2 strip=vec2(dot(d,across),dot(d,cross(across,n)));
      float size=(abs(m.x)<.032&&m.y<.925&&m.y>.81)?.36:(m.y>1.13&&m.y<1.31&&abs(m.x)<.16&&m.z>0.)?.70:(abs(m.x)>.44||m.y<.14||m.y>1.34)?.46:(m.y<.72?.67:1.);
      strip/=size;
      strip.x+=.0034*sin(46.*strip.y);
      float power=abs(m.w);
      float width=.0027+.0051*power;
      float taper=1.-smoothstep(.032,.088,abs(strip.y));
      float core=1.-smoothstep(.0005,width,abs(strip.x));
      float edges=1.-smoothstep(.0002,.0026,abs(abs(strip.x)-width*.73));
      mask=taper*(core+.27*edges*power);
      glow=1.-smoothstep(.0,1.,length(strip/vec2(.011+.021*power,.101)));
      float depth=1.-smoothstep(.009,.031,abs(dot(d,n)));
      strength=max(strength,power*(.73*mask+.41*glow)*depth);
      continue;
    } else {
      vec3 tangent=normalize(cross(abs(localN.y)>.93?vec3(0.,0.,1.):vec3(0.,1.,0.),localN));
      p=vec2(dot(d,tangent),dot(d,cross(localN,tangent)));
      p.x *= m.x < 0.0 ? -1.0 : 1.0;
      mask = 1.0-smoothstep(0.62,1.0,length(p/vec2(0.031,0.03)));
      mask = max(mask, fingerMask(p-vec2(-0.021,0.002),vec2(-0.020,0.023),0.008));
      mask = max(mask, fingerMask(p-vec2(-0.018,0.018),vec2(-0.009,0.036),0.006));
      mask = max(mask, fingerMask(p-vec2(-0.005,0.020),vec2(-0.002,0.043),0.006));
      mask = max(mask, fingerMask(p-vec2(0.008,0.019),vec2(0.005,0.038),0.006));
      mask = max(mask, fingerMask(p-vec2(0.020,0.015),vec2(0.010,0.029),0.0055));
      glow = 1.0-smoothstep(0.012,0.075,length(p-vec2(0.,0.012)));
    }
    float ink=abs(m.w)*(.68*mask+.30*glow)*(1.-smoothstep(.012,.042,abs(dot(d,localN))));
    strength=max(strength,ink)+min(strength,ink)*.08;
  }
  return min(.98,strength);
}`;

// 只改这次加载的衣料，不动磁盘上的模型。肩袖和腰头收回原尺寸，保留接缝。
function tailor(mesh: Mesh) {
  const p = mesh.geometry.attributes.position;
  const ramp = (v:number) => Math.max(0,Math.min(1,v));
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    if (mesh.name.startsWith("Skirt")) {
      const ease = ramp((1.055-y)/0.16);
      p.setXYZ(i,x*(1+0.12*ease),y-0.018*ease,(z-0.008)*(1+0.16*ease)+0.008);
    } else {
      const coat = mesh.name.startsWith("Puffer");
      const panel = ramp((0.22-Math.abs(x))/0.085)*ramp((1.345-y)/0.09);
      const lift = ramp((y-1.045)/0.085)*ramp((1.335-y)/0.08);
      const extra = z>0.035 ? (coat ? 0.023 : 0.016)*lift : -0.005;
      p.setXYZ(i,x*(1+0.035*panel),y,z+panel*extra*ramp(Math.abs(z-0.035)/0.045));
    }
  }
  p.needsUpdate=true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
}

// 衣料邻近身体的部分借用皮肤权重。按高度分桶，一次计算，保留原衣物的独立摆动。
function matchSkin(body: Mesh, clothes: Mesh[]) {
  const src = body.geometry.attributes;
  const rig = (body as import("three").SkinnedMesh).skeleton;
  if (!rig || !src.skinWeight) return;
  const rows = new Map<number,number[]>();
  for (let i=0;i<src.position.count;i++) {
    const h = src.position.getY(i);
    if (h < 0.76 || h > 1.36 || Math.abs(src.position.getX(i))>0.185) continue;
    const k = Math.floor(h*50);
    if (!rows.has(k)) rows.set(k,[]);
    rows.get(k)!.push(i);
  }
  for (const cloth of clothes) {
    const bones = (cloth as import("three").SkinnedMesh).skeleton?.bones;
    const dst = cloth.geometry.attributes;
    if (!bones || !dst.skinWeight || rig.bones.some((b,i)=>bones[i]!==b)) continue;
    const skirt = cloth.name.startsWith("Skirt");
    const coat = cloth.name.startsWith("Puffer");
    for (let i=0;i<dst.position.count;i++) {
      const x=dst.position.getX(i), y=dst.position.getY(i), z=dst.position.getZ(i);
      const blend = skirt ? 0.45*Math.min(1,Math.max(0,(1.04-y)/0.10))
        : (coat ? 0.60 : 0.9)*Math.max(0,Math.min(1,(0.16-Math.abs(x))/0.045,
            (y-1.04)/0.07,(1.32-y)/0.055));
      if (blend < 0.01) continue;
      let min = Infinity, nearest = -1;
      const row = Math.floor(y*50);
      for (let k=row-2;k<=row+2;k++) {
        for (const j of rows.get(k) ?? []) {
          const dx=x-src.position.getX(j), dy=y-src.position.getY(j), dz=z-src.position.getZ(j);
          const sq=dx*dx+dy*dy*1.8+dz*dz;
          if (sq < min) {min=sq;nearest=j;}
        }
      }
      if (nearest<0 || min>0.012) continue;
      const weights = new Map<number,number>();
      for (let j=0;j<4;j++) {
        const a=dst.skinIndex.getComponent(i,j), b=src.skinIndex.getComponent(nearest,j);
        weights.set(a,(weights.get(a)??0)+(1-blend)*dst.skinWeight.getComponent(i,j));
        weights.set(b,(weights.get(b)??0)+blend*src.skinWeight.getComponent(nearest,j));
      }
      const top=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4);
      const sum=top.reduce((s,v)=>s+v[1],0);
      if (sum<=0) continue;
      for(let j=0;j<4;j++) {
        dst.skinIndex.setComponent(i,j,top[j]?.[0]??0);
        dst.skinWeight.setComponent(i,j,(top[j]?.[1]??0)/sum);
      }
    }
    dst.skinIndex.needsUpdate = dst.skinWeight.needsUpdate = true;
  }
}

// 与身体共用顶点、法线与深度。花边和缎带的坐标随蒙皮变化，不额外叠加硬质腰圈。
// 共用静息坐标和裁片边界，袖口、门襟与厚度同步弯折。
const coat = `
uniform vec4 uOuter;
uniform vec3 uOuterCut;
uniform float uArmor;
float coatEdge(vec3 p) {
  float x=abs(p.x), front=smoothstep(.01,.05,p.z);
  float collar=1.36-.054*front*(1.-smoothstep(.0,.095,x));
  float edge=min(collar-p.y,min(p.y-1.043,.513-x));
  return min(edge,-dot(vec3(p.xy,1.),uOuterCut));
}
float quilt(vec3 p) {
  float x=abs(p.x);
  float line=mix(p.y+.12*x,x,smoothstep(.155,.204,x));
  return .5+.5*cos(101.*line);
}
`;
const knit = coat + `
vec3 overcoat(vec3 p,vec3 base) {
  float edge=coatEdge(p);
  if(edge<0. || uOuter.w<.001) return base;
  float x=abs(p.x), facing=smoothstep(.015,.046,p.z)*(1.-smoothstep(.13,.19,x));
  float seam=smoothstep(.80,1.,quilt(p));
  float binding=1.-smoothstep(.009,.012,edge);
  float zip=(1.-smoothstep(.005,.007,x))*facing;
  float panels=smoothstep(.011,.016,abs(mod(p.y+.38*x,.073)-.036));
  vec3 c=uOuter.rgb*mix(1.04-.18*seam,.85+.23*panels,uArmor);
  vec3 trim=mix(uOuter.rgb*.42,vec3(.64,.42,.18),uArmor);
  c=mix(c,trim,max(binding,zip));
  c=mix(c,vec3(.95,.83,.66),zip*(1.-smoothstep(.001,.002,x))*(.7+.28*cos(910.*p.y)));
  float pipe=abs(edge-.009);
  c+=vec3(.18)*(1.-smoothstep(.0006,.0018,pipe));
  return mix(base,c,uOuter.w);
}

uniform vec4 uKnit;
uniform vec3 uKnitCut;
float topEdge(vec3 p) {
  float x=abs(p.x);
  float v=1.347-0.061*(1.0-smoothstep(0.0,0.086,x))*smoothstep(-.02,.025,p.z);
  float opening = min(v-p.y, p.y-1.066);
  opening=min(opening,.488-x);
  opening=min(opening, -dot(vec3(p.xy,1.0),uKnitCut));
  return opening;
}
vec3 jersey(vec3 p,vec3 skin){
  float edge=topEdge(p);
  if (edge < 0. || uKnit.w<.002) return skin;
  float x=abs(p.x);
  float knitX=mix(p.x,p.y,smoothstep(.15,.19,x));
  float rib=cos(1180.0*knitX+1.7*sin(750.0*p.y));
  vec3 c=uKnit.rgb*(.94+.036*rib);
  vec3 inkBlue=vec3(.059,.064,.128),gold=vec3(.92,.57,.21);
  vec3 trim=mix(c,inkBlue,.86);
  float rim=1.-smoothstep(.014,.016,edge);
  c=mix(c,trim*(.96+.09*cos(knitX*1520.)),rim);
  if(abs(edge-.004)<.0012 || abs(edge-.010)<.00085)c=mix(c,vec3(.995,.907,.77),.95);
  if(p.z>.046 && x<.011) {
    c=mix(c,vec3(.99,.85,.69),.38);
    vec2 f=vec2(p.x,mod(p.y-1.068,.042)-.021);
    float radius=length(f);
    if(radius<.0065)c=mix(gold*.53,vec3(1.,.934,.87),1.-smoothstep(.004,.006,radius));
    if(length(f-vec2(.001,.002))<.0024)c=vec3(1.);
  }
  if(p.z>.032 && p.y>1.191 && p.y<1.306 && x<.087){
    vec2 v=vec2(x,p.y-1.264);
    vec2 loop=(v-vec2(.025,.003))/vec2(.027,.016);
    float wing=length(loop*vec2(1.,1.52-.69*loop.x));
    float tail=abs(v.x+.5*v.y);
    if(tail<.009 && v.y<-.002 && v.y>-.060+tail*.72)c=tail>.0068?vec3(.37,.043,.082):vec3(.60,.067,.131);
    if(wing<1.)c=vec3(.53,.04,.094)*(.8+.27*cos(5.*loop.y)+.16*loop.x);
    if(length(v)<.010)c=length(v)>.0075?gold:vec3(.94,.74,.62);
  }
  return mix(skin,c,uKnit.w);
}
uniform vec3 uBriefTint;
uniform vec3 uBrief;
float oval(vec2 v, vec2 radius) {
  return 1.0-smoothstep(0.83,1.0,length(v/radius));
}
vec3 fabricAt(vec3 p, vec3 base) {
  if (uBrief.x < 0.5 || p.y<0.68 || p.y>0.975 || abs(p.x)>0.17) return base;
  float x=abs(p.x), front=smoothstep(-0.033,0.028,p.z);
  float side=smoothstep(0.035,0.15,x);
  float waist=0.941+0.016*side-0.013*front-uBrief.y*(0.013+0.026*smoothstep(-0.1,0.13,p.x));
  float band=waist-p.y;
  float narrow=step(1.5,uBrief.x)*step(uBrief.x,3.5);
  float lace=step(3.5,uBrief.x)*step(uBrief.x,4.5);
  float leg=mix(0.832+0.061*pow(x/0.155,2.65),0.838+0.064*smoothstep(0.018,0.15,x),front);
  leg=mix(leg,waist-mix(0.009,0.016,step(2.5,uBrief.x))-0.19*(1.0-smoothstep(0.008,mix(0.027,0.100,front),x)),narrow);
  leg+=lace*0.024*side;
  float shift=uBrief.z*(0.105+0.025*(p.x/0.16));
  band-=shift;
  float opening=p.y-leg+shift;
  float arc=sin(340.0*x+90.0*p.z);
  float scallop=0.0014*arc;
  if(band<scallop || opening<scallop) return base;
  vec3 cream=vec3(1.0,0.923,0.875);
  vec3 trim=mix(uBriefTint*0.50,vec3(0.6,0.084,0.176),0.23);
  float rib=0.025*sin(820.0*p.x+115.0*p.z);
  vec3 col=mix(uBriefTint,cream,0.18+rib);
  float edge=min(band,opening)-scallop;
  if(edge<0.007) col=mix(cream,trim,0.65*smoothstep(0.002,0.006,edge));
  if(abs(band-0.010)<0.0009) col=cream;
  vec2 tile=fract(vec2((p.x+0.32*p.z)*55.0+floor(band*62.0)*0.5,band*62.0))-0.5;
  if(edge>0.012) col=mix(col,cream,(1.0-smoothstep(0.065,0.11,length(tile)))*0.81);
  if(lace>0.5 && edge>0.01) col=mix(col,cream,0.38*pow(abs(sin(230.0*p.x)*cos(250.0*band)),3.0));
  if(uBrief.x>4.5 && edge>0.012) col=mix(col,base,0.24);
  if(p.z>0.043 && x<0.034) {
    vec2 d=vec2(x,band-0.013);
    float tail=1.0-smoothstep(0.003,0.004,abs(d.x-0.46*d.y));
    tail*=step(0.002,d.y)*step(d.y,0.022-0.004*sin(550.0*d.x));
    vec2 loop=vec2(d.x-0.012,d.y+0.22*d.x);
    float ribbon=oval(loop,vec2(0.012,0.004+0.31*d.x));
    col=mix(col,trim,tail);
    col=mix(col,mix(trim,cream,0.40+0.31*cos(loop.y*460.0)),ribbon);
    col=mix(col,trim,oval(d,vec2(0.005,0.0045)));
    col=mix(col,cream,oval(d,vec2(0.0028)));
  }
  return col;
}
`;

export function bindSurface(T: Three, root: Object3D, female: boolean, fittedTop=false) {
  const bodies: Mesh[] = [], clothes: Mesh[] = [];
  const marks = Array.from({length:CONTACT_LIMIT}, () => new T.Vector4(0,0,0,0));
  // 玉足原网格的五个甲床，单位毫米。在静息坐标着色，脚趾弯曲也不会漂移。
  const showNails={value:1},parting={value:0};
  const wet=Array.from({length:12},()=>new T.Vector4(0,0,0,0));
  const film=new T.Vector3(),targetFilm=new T.Vector3();
  const tone={value:0},sock={value:0},sockWet={value:0},shoeWet={value:0};
  let tip=0;
  const wetShader=`
    uniform vec4 uWet[12];
    uniform float uSock,uSockWet,uTone;
    uniform vec3 uFilm;
    // 沿静息皮肤上的局部曲线铺开，先形成小片，随后缓慢下垂；末态保留。
    float coatDrop(vec3 p,float k,float seed){
      float y=-p.y;
      float len=.008+k*.043;
      float t=clamp(y/len,0.,1.);
      float radius=.003+.004*(1.-smoothstep(0.,.48,t))+.0045*smoothstep(.74,1.,t);
      float d=length(vec2(p.x+.003*sin(t*5.+seed),y-len*t));
      return k*(1.-smoothstep(radius*.64,radius+.0015,d))*(1.-smoothstep(.015,.052,abs(p.z)));
    }
    vec3 wetSheen(vec3 base,vec3 n,vec3 viewDir){
      float layer=0.,line=0.;
      if(uSock>.5 && vRestSkin.y<.64){
        float cuff=uSock<1.5?.64:uSock<2.5?.135:.224;
        float fabric=1.-smoothstep(cuff-.006,cuff,vRestSkin.y);
        float rib=sin(2100.*vRestSkin.x+60.*vRestSkin.y)*sin(1200.*vRestSkin.y);
        // 同一足型上区分半透薄纱、珍珠白短袜和奶油色罗纹棉袜。
        float cuffDist=cuff-vRestSkin.y;
        float edge=1.-smoothstep(.001,.002,min(abs(cuffDist-.007),abs(cuffDist-.012)));
        float welt=smoothstep(.0,.003,cuffDist)*(1.-smoothstep(.016,.019,cuffDist));
        float stitch=cos(atan(vRestSkin.z+.02,abs(vRestSkin.x)-.075)*48.);
        if(uSock<1.5){
          // 纱线只改变反射和透光，颜色叠在真实皮肤及指甲上，轮廓和骨骼与赤足一致。
          float white=step(1.12,uSock);
          float rim=pow(1.-clamp(abs(dot(n,viewDir)),0.,1.),2.);
          float toe=smoothstep(.066,.093,vRestSkin.z)*(1.-smoothstep(.042,.066,vRestSkin.y));
          float knit=mix(.715,.32,white)+.068*toe+.135*welt;
          vec3 shade=mix(vec3(.016,.013,.028),vec3(.87,.88,.91),white);
          vec3 yarn=shade*(.62+.43*dot(base,vec3(.3333)));
          base=mix(base,yarn,knit*fabric);
          base+=fabric*(.054*rim+.013*welt*stitch)*mix(vec3(.81,.77,1.),vec3(1.),white);
          base*=1.-.23*edge*welt;
        }else{
          vec3 yarn=uSock>2.5?vec3(.845,.762,.676):vec3(.869,.887,.934);
          vec3 shaded=yarn*clamp(.6+.56*dot(base,vec3(.33)),.63,1.05);
          base=mix(base,shaded,fabric*.94);
          base*=1.+stitch*(.036*welt+(uSock>2.5?.026:.0))*fabric;
          base=mix(base,vec3(.194,.176,.293),edge*welt*.83);
        }
        base*=1.+fabric*rib*(uSock<1.5?.014:.035);
        float dampSpot=length((vec3(abs(vRestSkin.x),vRestSkin.yz)-vec3(.077,.057,.072))*vec3(17.,15.,11.));
        layer=uSockWet*fabric*(1.-smoothstep(.45,1.1,dampSpot));
        base*=1.-.19*layer;
      }
      for(int i=0;i<12;i++){
        vec4 hit=uWet[i];
        if(hit.w<=0.)continue;
        float age=min(.18,hit.w*.18);
        vec3 v=vRestSkin-hit.xyz;
        v.y+=.012-.033*smoothstep(0.,.036,age)+.013*smoothstep(.15,.88,age);
        v.x+=.003*sin(v.y*88.);
        float r=length(v*vec3(50.,mix(69.,24.,smoothstep(.0,.042,age)),56.));
        float a=smoothstep(0.,.52,hit.w);
        layer=max(layer,(1.-smoothstep(.54,1.08,r))*a);
        line=max(line,(1.-smoothstep(.0,.12,abs(r-.73)))*a);
      }
      float spec=pow(max(0.,dot(n,normalize(viewDir+vec3(-.38,.55,.31)))),18.);
      float cream=0.;
      if(uFilm.x>.01&&vRestSkin.y>1.34){
        cream=max(coatDrop(vRestSkin-vec3(.032,1.434,.057),uFilm.x,1.),coatDrop(vRestSkin-vec3(-.023,1.422,.057),uFilm.x*.77,2.));
      }
      if(uFilm.y>.01&&vRestSkin.y>.96&&vRestSkin.y<1.2){
        cream=max(coatDrop(vRestSkin-vec3(.023,1.114,.105),uFilm.y,2.),coatDrop(vRestSkin-vec3(-.009,1.085,.089),uFilm.y*.92,0.));
        cream=max(cream,coatDrop(vRestSkin-vec3(.005,1.121,.102),uFilm.y*.65,4.));
      }
      if(uFilm.z>.01)cream=max(cream,coatDrop(vRestSkin-vec3(0.,.877,.05),uFilm.z*.72,2.));
      if(uSock>.5&&vRestSkin.y<.15){
        float spark=pow(max(0.,sin(vRestSkin.x*388.+vRestSkin.y*109.)*cos(vRestSkin.z*440.)),6.);
        base+=layer*vec3(.9,.96,1.)*(.26*spark+spec*.46);
      }
      base=mix(base,vec3(.99,.946,.844)+vec3(spec*.73),.86*cream);
      return mix(base,base*vec3(.97,.82,.84)+vec3(.09,.063,.064),layer)+
             vec3(.98,1.,1.)*(layer*spec*.63+line*(.15+.15*spec));
    }
  `;
  const nailShader=`
    uniform float uNail;
    vec3 pearl(vec3 skin,vec2 q){
      float r=length(q*vec2(1.+.09*q.y,1.));
      float rim=smoothstep(.62,.87,q.y);
      float glint=1.-smoothstep(.11,.24,length((q-vec2(-.38,.07))*vec2(1.6,.64)));
      vec3 rose=mix(skin*vec3(1.05,.40,.56),vec3(1.,.244,.401),.82+.15*rim);
      return mix(skin,rose+vec3(.23,.62,.57)*glint+vec3(0.,.14,.13)*rim,1.-smoothstep(.83,1.05,r));
    }
    // 指甲画在指节静息坐标上，握拳及反向视角使用相同甲床。
    vec3 fingerNails(vec3 c,vec3 p){
      float x=abs(p.x);
      if(x<.578||x>.669||p.y<1.268||p.y>1.31)return c;
      if(p.y>1.2978){
        c=pearl(c,vec2((p.z+.006)/.00446,(x-.649)/.0069));
        c=pearl(c,vec2((p.z+.022)/.00455,(x-.656)/.0073));
        c=pearl(c,vec2((p.z+.037)/.00428,(x-.648)/.0067));
        c=pearl(c,vec2((p.z+.052)/.00355,(x-.638)/.0055));
      }
      vec2 t=vec2(x-.589,p.z-.045);
      if(dot(t,vec2(.69,-.72))>.0014)
        c=pearl(c,vec2((p.y-1.281)/.0048,dot(t,vec2(.72,.69))/.0068));
      return c;
    }
    vec3 jadeNails(vec3 skin,vec3 p){
      if(uNail<.5 || p.y<.021 || p.z<.069)return skin;
      vec2 a=vec2(abs(p.x),p.z)*1000.;
      vec3 c=pearl(skin,(a-vec2(53.,102.))/vec2(6.35,5.95));
      c=pearl(c,(a-vec2(66.6,98.1))/vec2(4.38,4.8));
      c=pearl(c,(a-vec2(78.1,92.5))/vec2(4.,4.3));
      c=pearl(c,(a-vec2(89.3,85.))/vec2(3.55,3.75));
      c=pearl(c,(a-vec2(99.,76.6))/vec2(3.,3.24));
      return mix(skin,c,smoothstep(.021,.026,p.y));
    }
  `;
  const count = {value:0}, impulses=Array.from({length:4},()=>new T.Vector4(0,0,0,0));
  const outer=new T.Vector4(0,0,0,0), outerCut=new T.Vector3(0,1,-2);
  const shellColor=new T.Color(), armor={value:0};
  const cover = new T.Vector3();
  const jersey = new T.Vector4(0,0,0,0), jerseyCut=new T.Vector3(0,1,-2);
  const liningTop = new T.Color(), briefTint = new T.Color(), brief = new T.Vector3();
  const cache = new Map<SurfaceSpot,Vector3>();
  root.traverse(o => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const extra=female && /^(Face_\(merged\)_3|JadeFeet|FootFill|AnusRosette|Body_\(merged\)_1)$/.test(mesh.name);
    const skin = female ? /^(Body|Body_\(merged\))$/i.test(mesh.name) || extra : mesh.name === "dollbody";
    const fabric = female && mesh.visible && /^(Cardigan|Skirt|Puffer)/.test(mesh.name);
    if (!skin && !fabric) return;
    if (skin) { if(extra)bodies.push(mesh);else bodies.unshift(mesh); }
    if (fabric) { clothes.push(mesh); tailor(mesh); }
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const previous = mat.onBeforeCompile;
      const key = mat.customProgramCacheKey();
      const jade=female && mesh.name==="JadeFeet";
      const painted=jade&&!root.getObjectByName("Nails_L");
      mat.customProgramCacheKey = () => key + (painted?"-painted":jade?"-polish":fabric ? "-fabric" : female ? "-skin" : "-base");
      mat.onBeforeCompile = (s,renderer) => {
        previous.call(mat,s,renderer);
        Object.assign(s.uniforms,{uTone:tone,uSock:sock,uSockWet:sockWet,uParting:parting,uMarks:{value:marks},uMarksCount:count,uImpulses:{value:impulses},uOuter:{value:outer},uOuterCut:{value:outerCut},uArmor:armor,uCover:{value:cover},uKnit:{value:jersey},uKnitCut:{value:jerseyCut},uBriefTint:{value:briefTint},uBrief:{value:brief}});
        s.vertexShader = coat + "uniform float uTone; uniform float uParting; uniform vec4 uKnit; uniform vec3 uKnitCut; uniform vec4 uImpulses[4]; varying vec3 vRestSkin;\n"+s.vertexShader.replace(
          "#include <begin_vertex>", `#include <begin_vertex>
          vRestSkin = position;
          if(uTone>0.){
            float distanceToTip=length((vec3(abs(position.x),position.yz)-vec3(.058,1.172,.158))*vec3(1.,1.,.6));
            transformed+=normal*uTone*.0038*(1.-smoothstep(.0015,.009+uTone*.002,distanceToTip));
          }
          float spreadFalloff=1.-smoothstep(.036,.132,length((position.xyz-vec3(0.,.89,-.078))*vec3(.91,1.23,1.4)));
          transformed.x+=uParting*.017*spreadFalloff*sign(position.x)*smoothstep(.006,.036,abs(position.x));
          float displacement=0.;
          for(int j=0;j<4;j++){
            vec4 hit=uImpulses[j];
            float r=distance(position,hit.xyz);
            displacement+=hit.w*(1.-smoothstep(0.,.082,r)-.19*exp(-pow(abs(r-.067)/.018,2.)));
          }
          transformed -= normal * clamp(displacement,-.009,.016);
          float loft=mix(.024-.007*quilt(position),.012,uArmor);
          float sx=abs(position.x);
          float underarm=smoothstep(.055,.104,sx)*(1.-smoothstep(.24,.345,sx))*(1.-smoothstep(1.245,1.30,position.y));
          loft*=(.08+.92*smoothstep(1.12,1.2,position.y))*(1.-.92*underarm);
          transformed += normal * smoothstep(0.,.023,coatEdge(position))*loft*uOuter.w;
          ${skin && female ? "float hem = min(min(position.y-1.066,1.34-position.y),min(.488-abs(position.x),-dot(vec3(position.xy,1.),uKnitCut))); transformed += normal * smoothstep(0.,.014,hem) * uKnit.w * .0032;" : ""}`);
        if (fabric) return;
        const mask = extra ? `
          float red=surfaceRed(vRestSkin);
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.04,.24,.28),red);
        ` : female ? `
          if(uTone>0.){
            float tipDist=length(vec3(abs(vRestSkin.x),vRestSkin.yz)-vec3(.058,1.172,.158));
            float tint=.28*(1.-smoothstep(.007,.017,tipDist))+.43*(1.-smoothstep(.002,.008,tipDist));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.92,.30,.39),tint*(.73+.27*uTone));
          }
          float red = surfaceRed(vRestSkin);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.04,0.22,0.27)+vec3(0.1,0.0,0.0),red);
          diffuseColor.rgb *= mix(vec3(1.),vec3(.66,.46,.75),smoothstep(.55,.98,red));
          diffuseColor.rgb = fabricAt(vRestSkin,diffuseColor.rgb);
          diffuseColor.rgb = jersey(vRestSkin,diffuseColor.rgb);
          diffuseColor.rgb = overcoat(vRestSkin,diffuseColor.rgb);
` : `
          if (uCover.x>0.5 && vRestSkin.y>1.015 && vRestSkin.y<1.53) discard;
          if (uCover.y>0.5 && vRestSkin.y>0.436 && vRestSkin.y<1.078) discard;
          if (uCover.z>0.5 && vRestSkin.y<0.448) discard;`;
        s.uniforms.uWet={value:wet};s.uniforms.uFilm={value:film};
        if(jade)s.uniforms.uNail=showNails;
        if(jade&&!painted&&mesh.geometry.getAttribute("color")){
          s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>",`
            float rimFoot=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),2.);
            float ankleBlend=1.-smoothstep(.078,.116,vRestSkin.y);
            outgoingLight*=mix(vec3(1.),vec3(.97,.93,.92)-rimFoot*vec3(.21,.38,.38),ankleBlend);
            #include <opaque_fragment>`);
        }
        s.fragmentShader = (female?nailShader:"")+"uniform vec3 uCover;\n"+(female ? knit + ink + "\n" : "varying vec3 vRestSkin;\n")+s.fragmentShader.replace(
          "#include <color_fragment>", "#include <color_fragment>\n"+mask+(jade?"\nif(uCover.z>.5 && vRestSkin.z>.065)discard;"+(painted?"\ndiffuseColor.rgb=jadeNails(diffuseColor.rgb,vRestSkin);":""):female&&!extra?"\ndiffuseColor.rgb=fingerNails(diffuseColor.rgb,vRestSkin);":""));
        s.fragmentShader=s.fragmentShader.replace("void main() {",wetShader+"\nvoid main() {")
          .replace("#include <opaque_fragment>","outgoingLight=wetSheen(outgoingLight,normal,normalize(vViewPosition));\n#include <opaque_fragment>");
      };
      mat.needsUpdate = true;
    }
  });
  if (female && bodies[0]) matchSkin(bodies[0],clothes);
  return {bodies,marks,count,impulses,showNails,wet,parting,nailShader,shoeWet,tone,sock,sockWet,film,targetFilm,
    // 上衣用静息网格坐标。每块布的局部变换先烘入属性，骨骼运动不改变落点。
    attachFabric(mesh:Mesh){
      const mat=mesh.material as import("three").Material;
      if(!mesh.geometry?.attributes?.position||!mat||Array.isArray(mat))return;
      mesh.updateMatrix();
      const local=mesh.geometry.attributes.position.clone();
      const pt=new T.Vector3();
      for(let i=0;i<local.count;i++){
        pt.fromBufferAttribute(local,i).applyMatrix4(mesh.matrix);
        local.setXYZ(i,pt.x,pt.y,pt.z);
      }
      mesh.geometry.setAttribute("aClothLocal",local);
      if(mat.userData.boundWet)return;
      mat.userData.boundWet=true;
      const prev=mat.onBeforeCompile;
      mat.onBeforeCompile=(s,r)=>{
        prev.call(mat,s,r);Object.assign(s.uniforms,{uWet:{value:wet},uFilm:{value:new T.Vector3()},uSock:{value:0},uSockWet:sockWet,uTone:tone});
        s.vertexShader="attribute vec3 aClothLocal; varying vec3 vRestSkin;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvRestSkin=aClothLocal;");
        s.fragmentShader="varying vec3 vRestSkin;\n"+s.fragmentShader.replace("void main() {",wetShader+"\nvoid main() {").replace("#include <opaque_fragment>","outgoingLight=wetSheen(outgoingLight,normal,normalize(vViewPosition));\n#include <opaque_fragment>");
      };
      mat.needsUpdate=true;
    },
    lick(point:Vector3){
      const slot=wet.find(h=>h.w>0&&Math.hypot(h.x-point.x,h.y-point.y,h.z-point.z)<.011)??wet[tip++%wet.length];
      slot.set(point.x,point.y,point.z,.05);
    },
    advance(dt:number){film.lerp(targetFilm,1-Math.exp(-dt*2.35));for(const h of wet)if(h.w>0)h.w=Math.min(1,h.w+dt*2.6)},
    outer(opacity:number,plane:Vector3) {
      if(!fittedTop) return;
      outer.set(shellColor.r,shellColor.g,shellColor.b,opacity);
      outerCut.copy(plane);
    },
    dress(opacity: number,plane: Vector3) {
      if (!fittedTop) return;
      jersey.set(liningTop.r,liningTop.g,liningTop.b,opacity);
      jerseyCut.copy(plane);
    },
    fit(l: PinkShowcaseLayers) {
      armor.value=+(l.outerStyle==="armor");
      shellColor.set(l.tints.puffer || (armor.value ? "#526585" : "#de9daf"));
      liningTop.set(l.tints.cardigan || "#fff2df");
      const piece = l.lingerie.panty;
      const cut = ["brief","thong","string","lace","gauze"].indexOf(piece?.kind ?? "")+1;
      brief.set(cut, +(piece?.loose ?? false), +(piece?.slip ?? false));
      briefTint.set(piece?.tint || "#efe8de");
      cover.set(+(l.cardigan || l.puffer), +l.skirt, +l.shoes);
    },
    anchor(spot:SurfaceSpot) {
      if (!cache.has(spot)) {
        const p = new T.Vector3(...guides[spot]);
        cache.set(spot,bodies[0] ? closestSurface(T,bodies[0],p) : p);
      }
      return cache.get(spot)!.clone();
    }
  };
}
