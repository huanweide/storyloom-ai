import type { Mesh, Object3D, Vector3, Material } from "three";
import type { XianxiaWear } from "@/core/game/pink-layers";

type Three = typeof import("three");
const tau = Math.PI * 2;
const { sin, cos, abs, max, min } = Math;
const clamp = (u: number) => Math.min(1, Math.max(0, u));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (a: number,b: number,t: number) => a + (b-a) * t;

// 每片衣料只画一次纹样，随裙褶采样，避免在金边上叠加几百条独立线段。
function silk(T: Three, kind: "silk"|"gauze"|"sash") {
  const canvas = document.createElement("canvas");
  const belt = kind === "sash", sheer = kind === "gauze";
  canvas.width = 768;
  canvas.height = belt ? 128 : 1024;
  const ctx = canvas.getContext("2d")!;
  const h = canvas.height;
  const gradient = ctx.createLinearGradient(0,0,0,h);
  gradient.addColorStop(0, belt ? "#d2edee" : sheer ? "#bddef2" : "#fcf8f1");
  gradient.addColorStop(.37, belt ? "#a6d2d5" : sheer ? "#9fdbf4" : "#f5f8fb");
  gradient.addColorStop(.82, belt ? "#90bec7" : sheer ? "#7abbde" : "#f1f6ff");
  gradient.addColorStop(1, belt ? "#c7e7ed" : sheer ? "#679fc5" : "#fcf5e9");
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,768,h);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  function line(y: number,w: number,color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(0,y,768,w);
  }
  function cloud(x: number,y: number,s: number,ink: string) {
    ctx.save();
    ctx.translate(x,y);ctx.scale(s,abs(s));
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-90,22);ctx.bezierCurveTo(-65,21,-36,-12,-8,5);
    ctx.bezierCurveTo(18,16,14,36,0,28);
    ctx.bezierCurveTo(-11,21,2,13,4,23);
    ctx.moveTo(-62,1);ctx.bezierCurveTo(-68,-11,-46,-20,-37,-13);
    ctx.bezierCurveTo(-31,-52,22,-51,17,-21);
    ctx.bezierCurveTo(10,4,-17,-10,-7,-23);
    ctx.bezierCurveTo(1,-31,9,-19,2,-17);
    ctx.moveTo(15,-10);ctx.bezierCurveTo(21,-29,55,-28,54,-7);
    ctx.bezierCurveTo(76,-6,67,23,46,17);
    ctx.bezierCurveTo(22,9,28,-3,38,-2);
    ctx.moveTo(-67,24);ctx.bezierCurveTo(-6,-3,-25,70,82,15);
    ctx.stroke();ctx.restore();
  }
  if (belt) {
    line(0,5,"#4f848d");line(7,2,"#fef8cf");
    line(h-7,2,"#fef8cf");line(h-4,4,"#538891");
    for(let i=0;i<8;i++) cloud(48+i*96,63,.56,"#fbfeff9c");
  } else {
    const gold="#bb924e", ivory="#ffefc0";
    line(h-7,7,"#987542");line(h-7,3,ivory);
    line(h-38,3,gold);line(h-35,2,ivory);
    for(let i=0;i<12;i++){
      const x=i*64+32;
      cloud(x,h-21,.33,gold);
      ctx.save();ctx.translate(x+31,h-21);ctx.rotate(Math.PI/4);
      ctx.fillStyle=gold;ctx.fillRect(-3,-3,6,6);ctx.restore();
    }
    if (sheer) {
      for (let j=0;j<4;j++) {
        cloud(96+j*192,h-105-sin(j*3)*20,j%2?-1.01:1.12,"#f1feffed");
        cloud(96+j*192,h-210-55*cos(j*5),.47,"#fff3c7d0");
        cloud(126+j*192,h-360-60*sin(j*2),.65,"#f1ffff70");
      }
    } else {
      for (let j=0;j<4;j++) cloud(96+j*192,h-98,j%2?-.7:.74,"#acc4cd94");
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.repeat.x = belt ? 1 : 3;
  tex.anisotropy = 4;
  return new T.MeshStandardMaterial({
    map: tex, emissive: sheer ? 0x1d3444 : belt ? 0x16272f : 0x525057, side: T.DoubleSide, roughness: belt ? .5 : .64, metalness: .04,
    transparent: sheer, opacity: sheer ? .81 : 1, depthWrite: !sheer,
  });
}

export function makeXianxiaSkirt(T: Three, parent: Object3D, root: Object3D, body: Mesh) {
  const hips = root.getObjectByName("J_Bip_C_Hips");
  const chain = ["R","L"].map(side => ["UpperLeg","LowerLeg","Foot","ToeBase"].map(part => root.getObjectByName("J_Bip_"+side+"_"+part)));
  if (!hips || chain.some(side => side.some(b => !b))) return () => false;
  const vector = () => new T.Vector3();
  const group = new T.Group();
  group.name = "云汐 · 叠绡裙与环佩";
  parent.add(group);
  const inv = new T.Matrix4(), local = new T.Matrix4();
  const v = vector(), axis = vector(), d = vector();
  const X = vector().set(1,0,0), down = vector().set(0,-1,0), worldUp = vector();
  const correction = new T.Quaternion().setFromAxisAngle(X,-.126);
  const legs = chain.map(side=>side.map(vector));

  // 动态网格复用顶点缓存。衣料用上到下的纵向坐标，细绳也共用同一套网格更新。
  function sheet(name: string, mat: Material, nx: number, ny: number, draw: (a:number,t:number,p:Vector3)=>void, order=0) {
    const g = new T.BufferGeometry();
    const count = (nx+1)*(ny+1);
    const pos = new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
    const uv = new T.BufferAttribute(new Float32Array(count*2),2);
    const index: number[] = [];
    for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
      const k=j*(nx+1)+i;
      uv.setXY(k,i/nx,1-j/ny);
      if (i<nx&&j<ny) index.push(k,k+nx+1,k+1, k+nx+1,k+nx+2,k+1);
    }
    g.setIndex(index);
    g.setAttribute("position",pos);g.setAttribute("uv",uv);
    const mesh = new T.Mesh(g,mat);
    mesh.name = name;mesh.frustumCulled=false;mesh.renderOrder=order;
    group.add(mesh);
    const pt=vector();
    return () => {
      for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
        draw(i/nx,j/ny,pt);
        pos.setXYZ(j*(nx+1)+i,pt.x,pt.y,pt.z);
      }
      pos.needsUpdate=true;g.computeVertexNormals();
    };
  }

  // 腰封的边直接采样身体蒙皮，不以僵硬的圆筒代替腰身。
  const rest = body.geometry.attributes.position;
  const levels = [.945,.974,1.003,1.032,1.061];
  const columns = 48;
  const rings = levels.map((y,j) => {
    const cx = [.141,.129,.115,.101,.092][j];
    const cz = [.097,.09,.084,.071,.067][j];
    const mid = [-.004,.011,.02,.033,.039][j];
    return Array.from({length:columns},(_,i)=>{
      const a = i*tau/columns;
      const tx = cx*sin(a), tz = mid+cz*cos(a);
      let best=1, idx=0;
      for(let k=0;k<rest.count;k++){
        const dy = rest.getY(k)-y;
        if(abs(dy)>.036) continue;
        const dx = rest.getX(k)-tx, dz = rest.getZ(k)-tz;
        const e = dx*dx+dy*dy+dz*dz;
        if(e<best){idx=k;best=e;}
      }
      // 保留细密的平滑腰线，将表面位移叠加到平滑截面上。
      const bias = vector().set(tx, y, tz).sub(v.fromBufferAttribute(rest,idx));
      const radial = vector().set(sin(a),0,cos(a));
      bias.addScaledVector(radial,max(0,-bias.dot(radial)));
      return { idx, bias, now: vector(), raw: vector() };
    });
  });
  let loose=0, half=0, time=0, rise=0, riseSpeed=0;
  // 临时的风力只驱动前裙和垂饰，既不改衣物槽也不参与穿脱判定。
  function updateLift(target:number,dt:number) {
    const strength=Number.isFinite(target) ? clamp(target) : 0;
    const rate=strength>rise ? 9.4 : 6.8;
    const gap=rise-strength, c=riseSpeed+rate*gap;
    const decay=Math.exp(-rate*dt);
    rise=clamp(strength+(gap+c*dt)*decay);
    riseSpeed=(riseSpeed-rate*c*dt)*decay;
    if(abs(rise-strength)<.0001 && abs(riseSpeed)<.001) {rise=strength;riseSpeed=0;}
  }
  function waist(a:number, y:number, offset:number,p:Vector3) {
    const s = ((a/tau)%1+1)%1*columns, k = Math.floor(s)%columns, n=(k+1)%columns;
    const l = min(3.999,max(0,(y-loose*.009-.945)/.029)), j=Math.floor(l);
    p.lerpVectors(rings[j][k].now,rings[j][n].now,s-k);
    v.lerpVectors(rings[j+1][k].now,rings[j+1][n].now,s-k);
    p.lerp(v,l-j);
    p.x+=sin(a)*offset;p.z+=cos(a)*offset;
    p.x+=.020*sin(a)*wide;
    liftOverThigh(p,1.12);
  }

  // 抬腿时，靠近大腿的腰线向上收，避开折叠的髋部。
  function liftOverThigh(p:Vector3, amount:number) {
    if(p.z<-.01 || p.z>.285) return;
    for (const side of legs) {
      const [hip,knee] = side;
      if (knee.y<-.102 || knee.z<.20) continue;
      const f=clamp((p.z-hip.z)/(knee.z-hip.z));
      const dx=p.x-mix(hip.x,knee.x,f);
      const limit= .104-.025*f;
      if(abs(dx)>limit+.008) continue;
      const target=mix(hip.y,knee.y,f)+Math.sqrt(max(0,limit*limit-dx*dx))+.009;
      const w=smooth((p.z-.015+wide*.025)/.064)*smooth((.285-p.z)/.1)*smooth((knee.y+.102)/.08);
      const offset=max(0,target-p.y)*w*amount;
      p.y+=offset;
      p.z+=.21*offset;
    }
  }

  const gold = new T.MeshStandardMaterial({color:0xd7a95d,roughness:.39,metalness:.31,emissive:0x3c210a});
  const silkRed = new T.MeshStandardMaterial({color:0xa6221c,roughness:.53,metalness:.03});
  const jade = new T.MeshStandardMaterial({color:0x6bd4c6,roughness:.23,metalness:.12,emissive:0x0f312e});
  const ivory = new T.MeshStandardMaterial({color:0xe3f9ee,roughness:.28});
  const sash = silk(T,"sash");
  const pieces = [
    sheet("霁青绣腰封",sash,72,8,(s,t,p)=>waist(s*tau,1.049-.084*t,.017,p)),
    sheet("腰封 · 交襟",sash,72,5,(s,t,p)=>waist(s*tau,1.024+.025*sin(s*tau)-.035*t,.020,p)),
    sheet("腰封 · 斜压襟",sash,72,5,(s,t,p)=>waist(s*tau,1.037-.007*cos(s*tau)-.011*sin(s*tau)-.022*t,.022,p)),
  ];

  // 每条腿各有一条随关节弯折的裙骨。前襟与后襟之间保持连续的布面。
  const legFrames = legs.map(() => Array.from({length:65},()=>({o:vector(),x:vector(),z:vector()})));
  const rotation = new T.Quaternion();
  const capsules = legs.flatMap(side=>[0,1,2].map(i=>({
    o:side[i], end:side[i+1], dir:vector(), inv:0, r0:[.101,.064,.070][i], r1:[.064,.049,.064][i],
  })));
  let fold=0, spreadKnee=0, spreadFoot=0, wide=0, freePendant=1;
  function frames() {
    spreadKnee=.5*(legs[1][1].x-legs[0][1].x);
    spreadFoot=.5*(legs[1][2].x-legs[0][2].x);
    wide=smooth((spreadKnee-.144)/.059)*smooth((min(legs[1][1].z,legs[0][1].z)-.13)/.11)*(1-smooth((abs(worldUp.x)-.42)/.34));
    fold=wide;
    // 深俯身时垂饰应向地面摆动，上身压住的方向不再顺风上扬。
    freePendant=1-smooth((-worldUp.z-.18)/.31);
    for (const cap of capsules) {
      cap.dir.subVectors(cap.end,cap.o);cap.inv=1/max(.00001,cap.dir.lengthSq());
    }
    legs.forEach(([hip,knee,ankle],idx)=>{
      const thigh = capsules[idx*3].dir, shin=capsules[idx*3+1].dir;
      fold=max(fold,smooth((.85+thigh.y/.375)/1.2),smooth((.42-thigh.dot(shin)/.162)/1.42));
      legFrames[idx].forEach(({o,x,z},j)=>{
        const t=j/64, k=clamp((t-.070)/.426), f=clamp((t-.496)/.504);
        o.lerpVectors(hip,knee,k).lerp(ankle,f);
        o.y+=max(0,.068-t*.965);
        axis.lerpVectors(thigh,shin,smooth((t-.35)/.29));
        axis.y-=.35*fold;
        axis.normalize();
        rotation.setFromUnitVectors(down,axis);
        x.set(1,0,0).applyQuaternion(rotation);
        z.set(0,0,1).applyQuaternion(rotation);
      });
    });
  }
  function clearance(p:Vector3, gap:number) {
    for(const c of capsules) {
      d.subVectors(p,c.o);
      const f = clamp(d.dot(c.dir)*c.inv);
      d.addScaledVector(c.dir,-f);
      const r = mix(c.r0,c.r1,f)+gap, len=d.lengthSq();
      if(len<r*r && len>.0000001) p.addScaledVector(d,r/Math.sqrt(len)-1);
    }
    const floor = p.dot(worldUp)+group.position.y;
    // 仰卧时腰背和地板之间只有极薄的空隙，受压的裙料贴地。
    const contact=.009-.0089*smooth((worldUp.z-.50)/.26)*smooth((.21-group.position.y)/.08);
    if(floor<contact) p.addScaledVector(worldUp,contact-floor);
  }
  const lpt=vector(), rpt=vector(), mid=vector(), atWaist=vector();
  // 低频风推动整片衣料，快速转身和腿部移动会在裙尾留下延迟。
  // 使用阻尼弹簧的解析解，30/60 帧及拖动进度条时都不积累速度。
  const lastFoot = vector(), inertia = vector(), avgFoot = vector();
  const prevBasis = new T.Quaternion(), prevOrigin = vector(), delta = vector();
  let step=0, reset=true;
  function spring(rate:number) {
    const value=vector(), speed=vector(), gap=vector(), c=vector();
    return (goal:Vector3) => {
      if(reset){speed.setScalar(0);return value.copy(goal);}
      const decay=Math.exp(-rate*step);
      gap.subVectors(value,goal);
      c.copy(speed).addScaledVector(gap,rate);
      speed.addScaledVector(c,-rate*step).multiplyScalar(decay);
      return value.copy(goal).addScaledVector(gap,decay).addScaledVector(c,step*decay);
    };
  }
  const hemSpring=spring(5.5), gauzeSpring=spring(4.5);
  const breeze=vector(), hem=vector(), veil=vector();
  function motion() {
    avgFoot.lerpVectors(legs[0][2],legs[1][2],.5);
    if(reset) inertia.setScalar(0);
    else {
      delta.copy(lastFoot).applyQuaternion(prevBasis).add(prevOrigin).applyMatrix4(inv).sub(avgFoot);
      // 快速转体只改变飘向，不把裙摆拉离人物。
      inertia.multiplyScalar(Math.exp(-6*step)).addScaledVector(delta,.42).clampLength(0,.064);
    }
    prevBasis.copy(group.quaternion);prevOrigin.copy(group.position);lastFoot.copy(avgFoot);
    breeze.set(.040*sin(1.78*time)+.011*sin(time*3.6),0,.018*cos(1.55*time)-.014).add(inertia);
    hem.copy(hemSpring(breeze));
    breeze.multiplyScalar(1.44).addScaledVector(inertia,.43);
    veil.copy(gauzeSpring(breeze));
  }
  function panel(a: number, t:number, outer:boolean, p:Vector3, extra=0) {
    const xx=sin(a), zz=cos(a);
    const gathering = extra>0 ? 0 : half;
    const ripple = sin(2.4*time-4.5*t+3*a);
    const long = .965-(outer ? .052 : .081)*zz+.013*cos(5*a+time*.9);
    const height = mix(long*(1-.125*fold), .084+.014*zz+.008*sin(a*6+time),gathering);
    // 风从下摆传到腰间，后片继续下垂。半褪保留已收拢的短褶。
    const frontLift=rise*(1-half)*smooth((zz+.57)/1.29)*(extra>0 ? freePendant : 1);
    const force=frontLift*(1-.22*(1-rise)*(1-t));
    const h=clamp(t*mix(height,.112+.045*(1-zz),force));
    const f=h*64,j=min(63,Math.floor(f));
    const bell=h**1.55;
    const spread = 1-.51*fold;
    const layer=outer ? .017+.008*bell*(1+.66*ripple) : 0;
    const pleat=mix(.002,.016,h)*spread*(sin(22*a+.43*sin(4*a)+h*.25)+.22*cos(44*a+1.3));
    // 半褪将长裙折叠成几道有厚度的弧形布褶，系带不随裙长缩短。
    const bunch = gathering*t*(.013+.010*sin(7*tau*t+2*xx)+.004*cos(12*a));
    const r = pleat+layer+extra+bunch;
    const flare = (.064+.062*fold)*bell*spread;
    const rx=.166+flare+r;
    const rz=.117+flare*.88+r;
    const w=.5+.5*Math.atan(3*xx)/1.2490457724;
    for(let n=0;n<2;n++){
      const side=legFrames[n],b=side[j],c=side[j+1], k=f-j;
      const target=n?rpt:lpt;
      target.lerpVectors(b.o,c.o,k);
      target.addScaledVector(v.lerpVectors(b.x,c.x,k),rx*xx-(n?.074:-.074));
      target.addScaledVector(v.lerpVectors(b.z,c.z,k),rz*zz);
    }
    p.lerpVectors(lpt,rpt,w);
    p.addScaledVector(outer ? veil : hem,bell*(1-.8*fold));
    p.x+=bell*(outer?.014:.008)*ripple;
    p.y+=bell*(.011*sin(7*a+time*.83)+.007*sin(time*1.4+2*a)+(outer?.015:.006)*ripple);
    p.addScaledVector(worldUp,-.038*fold*bell);
    if (fold>.001) {
      const wx = smooth((zz+.42)/.84);
      const ky = mix(legs[0][1].y,legs[1][1].y,w);
      const kz = mix(legs[0][1].z,legs[1][1].z,w);
      const az = mix(legs[0][2].z,legs[1][2].z,w);
      const forward = min(1,max(0,(az-kz)/.38));
      const ay = mix(legs[0][2].y,legs[1][2].y,w);
      const turn = smooth((h-.3)/.21);
      const fy = mix(.043,ky+.105,clamp(h/.32))
        - .099*turn + (mix(-.92, (ay-ky)/.48,forward))*max(0,h-.38)
        + forward*turn*.074 + (outer?.022:0);
      const fz = .111 + (kz-.095)*clamp(h/.32)
        + turn*(.094+layer) + max(0,h-.40)*(az-kz)*1.2;
      const by = .036-h*.9;
      const rear = -.107-.092*h-min(.16,max(0,-az))*h;
      const bz = mix(rear,min(rear,az-.091),smooth((h-.08)/.19))-layer;
      // 伸直的前腿和折在后方的脚跟需提前留出布面厚度，避免贴体投影朝相反方向分裂。
      const shinY = mix(ky,ay,clamp((fz-kz)/max(.03,az-kz)))+.096+layer;
      const front = mix(fy,max(fy,shinY),smooth((az-kz-.18)/.14)*smooth((h-.3)/.14));
      const span = mix(spreadKnee,max(spreadKnee,spreadFoot),smooth((h-.30)/.29));
      const expanded = max(rx+.018*fold,span+.12+layer);
      const targetX = xx*mix(rx+.018*fold,expanded,wide*smooth(h/.23))+
        ((legs[0][1].x+legs[1][1].x)*.5*wx)*clamp(h/.42);
      const envelope = fold*smooth(h/.065)*max(wide,smooth((kz-.08)/.23));
      p.x=mix(p.x,targetX,envelope);
      p.y=mix(p.y,mix(by,front,wx)+.012*bell*sin(a*5+time*.87),envelope);
      p.z=mix(p.z,mix(bz,fz,wx)+zz*r,envelope);
    }
    // 腰头收入腰带下。围度跟随臀峰，抬膝时裙口转向而不压扁膝盖。
    if(h<.162){
      waist(a,.982,.017+layer*.41+extra+bunch,atWaist);
      atWaist.y-=.882*h;
      atWaist.x+=h*.15*xx;
      atWaist.z+=h*(.134*zz-.15);
      p.lerp(atWaist,1-smooth(h/.162));
    }
    if(force>0){
      const crest=sin(6.1*time-6*t+4*a);
      const wind=force*t*(.66+.34*t);
      const extension=wind*(1-.70*fold)*(1+.09*crest);
      p.x+=extension*xx*(outer?.21:.173);
      p.z+=extension*(.316*max(0,zz)+.045);
      p.y+=wind*(.077*t+.021*sin(tau*t*2.5+xx*1.8)+.014*crest);
      // 前片在低处受压时沿地面摊开，侧卧下方的布料不向地板内鼓。
      const contact=group.position.y+p.dot(worldUp);
      if(contact<.025)p.x+=wind*.036*xx*smooth((.025-contact)/.055);
    }
    if(h<.34) liftOverThigh(p,1);
    clearance(p,.011+layer*.66+extra);
  }
  const cloudSilk = silk(T,"silk"), cloudGauze = silk(T,"gauze");
  pieces.push(
    sheet("绛雪 · 斜开衩绣边褶裙",cloudSilk,144,36,(s,t,p)=>{
      const slit = -.055 +(.167+loose*.17+fold*.16)*smooth((t-.18)/.72);
      panel(.57+slit+(tau-2*slit)*s,t,false,p);
    }),
    sheet("霜纱 · 双襟披裙",cloudGauze,128,32,(s,t,p)=>{
      const opening=.18+.51*smooth(t)+.11*sin(t*Math.PI)+.15*loose;
      panel(opening+(tau-2*opening)*s,t,true,p);
    },3),
  );

  // 用平行移动的截面扫出绳结与金链，端点始终在腰封或裙面坐标上。
  function cord(name:string, material:Material, segments:number, radius:number|((t:number)=>number), path:(t:number,p:Vector3)=>void){
    const pts=Array.from({length:segments+1},vector), tangent=vector(),normal=vector(),binormal=vector();
    let size=0;
    pieces.push(sheet(name,material,7,segments,(s,t,p)=>{
      const i=Math.round(t*segments);
      if(s===0){
        if(!i){
          for(let j=0;j<=segments;j++) path(j/segments,pts[j]);
          normal.set(0,0,1);
        }
        tangent.subVectors(pts[min(segments,i+1)],pts[max(i-1,0)]).normalize();
        if(abs(normal.dot(tangent))>.98) normal.set(0,1,0);
        binormal.crossVectors(normal,tangent).normalize();
        normal.crossVectors(tangent,binormal).normalize();
        size=typeof radius==="number"?radius:radius(t);
      }
      p.copy(pts[i]).addScaledVector(normal,cos(s*tau)*size).addScaledVector(binormal,sin(s*tau)*size);
    }));
  }
  const anchor=vector(), jewel=vector();
  cord("朱砂束带",silkRed,72,.0056,(s,p)=>waist(s*tau,1.002+.004*sin(s*tau),.028,p));
  for(const sign of [-1,1]){
    cord("同心蝴蝶结",silkRed,26,.0036,(t,p)=>{
      p.copy(anchor);
      p.x+=sign*(.026*(1-cos(t*tau))+.012*sin(t*tau));
      p.y+=-.034*(1-cos(t*tau))+.012*sin(t*tau);
      p.z+=.020*sin(t*Math.PI)+.003*sin(t*tau);
      liftOverThigh(p,1.10);clearance(p,.016);
    });
    cord("红绦",silkRed,32,.0034,(t,p)=>{
      const a=-.12-(1.41+sign*.115)*t;
      const h=(.125+sign*.036)*sin(t*Math.PI);
      panel(a,h,true,p,.006);
      p.lerp(anchor,1-smooth(t*8));
      p.lerp(waistEnd(a),smooth((t-.81)/.19));
      liftOverThigh(p,1.10);clearance(p,.016);
    });
    cord("垂金链",gold,40,t=>.0021+.00064*cos(38*Math.PI*t),(t,p)=>{
      const a=.19+1.47*t;
      const h=(.118+sign*.029)*sin(t*Math.PI);
      panel(a,h,true,p,.004);
      p.lerp(waistEnd(a),1-smooth(min(t,1-t)*6));
    });
  }
  function waistEnd(a:number){
    waist(a,1.002,.029,mid);
    return mid;
  }
  function bead(mat:Material,r:number,scale:number,place:(p:Vector3)=>void){
    const mesh=new T.Mesh(new T.SphereGeometry(r,12,9),mat);
    mesh.name="金镶玉";mesh.scale.set(1,scale,.68);group.add(mesh);
    pieces.push(()=>place(mesh.position));
  }
  bead(silkRed,.011,1.23,p=>p.copy(anchor));
  cord("朱砂盘长结",silkRed,80,.0034,(t,p)=>{
    const a=t*tau, r=.023+.013*cos(6*a);
    p.copy(jewel);p.x+=sin(a)*r;p.y+=cos(a)*r;p.z+=.003*cos(12*a);
  });
  bead(gold,.015,1.14,p=>p.copy(jewel).addScaledVector(axis.set(0,0,1),.004));
  bead(jade,.011,1.17,p=>{p.copy(jewel);p.z+=.011;});

  // 垂穗的根沿裙面运动，穗尾叠加重力及轻微相位差。
  for (const sign of [-1,0,1]) {
    const tip = vector(), wind=vector(), bob=vector();
    const pendulum=spring(sign ? 8+sign : 6.6), trail=spring(sign ? 6+sign : 5.5);
    function tail(t:number,p:Vector3) {
      const a=sign ? -.12+sign*t*.142 : .872;
      const h=sign ? (.29+sign*.026)*t : .108+.184*t;
      panel(a,h,!sign,p,sign?.020:.012);
      p.lerp(sign?anchor:jewel,1-smooth(t*3.5));
      if(t===0) {
        wind.copy(inertia).multiplyScalar(.70).addScaledVector(veil,.31);
        wind.x+=.009*sin(time*2.8+1.3*sign);
        wind.addScaledVector(worldUp,-.015*(1-.82*fold));
        wind.z=max(.004,wind.z)+.026*rise*(1-half)*freePendant;
        wind.y+=.043*rise*(1-half)*freePendant;
        bob.copy(pendulum(wind));
        wind.copy(trail(wind.multiplyScalar(.86)));
      }
      p.addScaledVector(bob,t*t);
      // 挂件附着点不动，垂穗服从重力并随裙摆慢半拍回落。
      liftOverThigh(p,1.10);
      clearance(p,.022);
    }
    cord("绦穗系带",sign?silkRed:gold,28,.003,(t,p)=>tail(t,p));
    bead(sign?gold:ivory,sign?.008:.014,1.2,p=>{tail(1,p);tip.copy(p);});
    cord("双缕垂穗",silkRed,13,t=>.0046+.008*t**.6,(t,p)=>{
      p.copy(tip).addScaledVector(worldUp,-.061*t*(1-fold*.85));
      // 大腿横置时穗尾沿膝面铺开，避免重力方向直接穿过坐姿腿面。
      p.z+=.042*t*fold;
      p.addScaledVector(wind,t*t);
      p.z+=.022*t;p.x+=.006*t*t*sin(time*2+sign*1.4)+(sign?0:.021*t);
      liftOverThigh(p,1.10);
      clearance(p,.030);
    });
  }

  return (seconds:number, dt:number, wear:XianxiaWear, lift=0) => {
    const state=wear.bottom;
    const visible = !!state && state!=="off";
    if (!visible) {group.visible=false;rise=riseSpeed=0;return true;}
    reset=!group.visible || dt<=0 || dt>.2 || seconds<time || abs(seconds-time)>.4;
    step=clamp(dt);
    time=seconds;
    updateLift(lift,step);
    const a=group.visible && dt>0 ? 1-Math.exp(-dt*15) : 1;
    loose=mix(loose,+(state==="loose"),a);
    half=mix(half,+(state==="half"),a);
    group.visible=true;
    hips.getWorldPosition(group.position);hips.getWorldQuaternion(group.quaternion).multiply(correction);
    group.updateMatrixWorld(true);
    inv.copy(group.matrixWorld).invert();
    worldUp.set(0,1,0).transformDirection(inv);
    local.multiplyMatrices(inv,body.matrixWorld);
    for(const ring of rings)for(const node of ring){
      body.getVertexPosition(node.idx,node.raw).applyMatrix4(local).add(node.bias);
    }
    for (const ring of rings) for (let i=0;i<columns;i++){
      const node=ring[i];
      node.now.copy(node.raw).multiplyScalar(.4);
      for(const sign of [-1,1]){
        node.now.addScaledVector(ring[(i+columns+sign)%columns].raw,.22);
        node.now.addScaledVector(ring[(i+columns+sign*2)%columns].raw,.08);
      }
    }
    for(let i=0;i<2;i++)for(let j=0;j<4;j++){
      chain[i][j]!.getWorldPosition(legs[i][j]).applyMatrix4(inv);
    }
    frames();motion();
    waist(-.12,1.002,.036,anchor);
    panel(.872,.108,true,jewel,.009);
    for (const update of pieces) update();
    return state==="half" && half>.976;
  };
}