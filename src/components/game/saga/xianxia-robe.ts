import { followSurface } from "./doll-surface";
import type { Mesh, Object3D, Vector3 } from "three";
import type { XianxiaWear } from "@/core/game/pink-layers";
import { cloud, dressed, level, makeSilk } from "./xianxia-silk";

type Three = typeof import("three");

function gauze(T:Three, sleeve:boolean) {
  const canvas=document.createElement("canvas");
  canvas.width=512;canvas.height=1024;
  const c=canvas.getContext("2d");
  if(c) {
    const fade=c.createLinearGradient(0,0,0,1024);
    fade.addColorStop(0,"#87c1ca");fade.addColorStop(.36,"#b8e1e6");fade.addColorStop(.79,"#d5eeee");fade.addColorStop(1,"#a1cbd3");
    c.fillStyle=fade;c.fillRect(0,0,512,1024);
    for(let i=0;i<512;i++){
      const phase=i*Math.PI/256;
      const f=.102*Math.sin(6*phase+.6*Math.sin(2*phase))+.036*Math.sin(12*phase);
      c.fillStyle=f>0?"rgba(255,255,255,"+(2*f)+")":"rgba(20,66,90,"+(-f)+")";
      c.fillRect(i,0,1,1024);
    }
    for(const [x,y,w,h] of [[0,0,512,31],[0,990,512,34],...(!sleeve?[[0,0,18,1024],[494,0,18,1024]]:[])]) {
      c.fillStyle="#86bdc9";c.fillRect(x,y,w,h);
      c.strokeStyle="#3e7689";c.lineWidth=3.5;
      c.strokeRect(x+1,y+1,w-2,h-2);
      c.strokeStyle="#fcf0c9";c.lineWidth=2;
      c.strokeRect(x+5,y+6,w-10,h-12);
    }
    cloud(c,117,113,.94,"#f6ffff");cloud(c,274,161,-1.1,"#f5ffff");cloud(c,396,98,.76,"#fffbe8");
    cloud(c,221,805,.97,"#ffffffad");cloud(c,332,864,-.68,"#ffffffbf");
    for(let x=10;x<512;x+=32){
      c.beginPath();c.moveTo(x,17);c.lineTo(x+8,11);c.lineTo(x+16,17);c.lineTo(x+8,23);c.closePath();c.stroke();
    }
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const material=new T.MeshStandardMaterial({map,toneMapped:false,transparent:true,opacity:sleeve ? .81 : .65,roughness:.60,side:T.DoubleSide,depthWrite:false});
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
      float sheen=.5+.5*dot(normal,normalize(vec3(.28,.71,.63)));
      float rim=pow(1.-abs(normal.z),2.);
      outgoingLight=diffuseColor.rgb*mix(vec3(.58,.73,.81),vec3(1.08,1.1,1.16),sheen)+vec3(.03,.056,.062)*rim;
      #include <opaque_fragment>
    `);
  };
  return material;
}

export function makeXianxiaRobe(T:Three,parent:Object3D,root:Object3D,body:Mesh) {
  const silk=makeSilk(T,parent,body);
  const gown=new T.Group();gown.name="云汐 · 雾绡披帛";parent.add(gown);
  const armSilk=gauze(T,true),trailSilk=gauze(T,false);
  const V=T.Vector3;
  const {smoothstep}=T.MathUtils;
  const tau=2*Math.PI;
  const bone=(name:string)=>root.getObjectByName("J_Bip_"+name)??root;
  const hips=bone("C_Hips"),chest=bone("C_UpperChest");
  const waist=new V(),upper=new V(),front=new V(),side=new V(),back=new V(),zenith=new V();
  const hipQ=new T.Quaternion(),chestQ=new T.Quaternion();
  const rest=new T.Quaternion().setFromAxisAngle(new V(1,0,0),-.126);


  // 用当前骨段构造两端不同粗细的包络。取最近点、逐渐偏开，肩线不因袖摆碰腿而脱离。
  const capsule=(start:string,end:string,r0:number,r1:number)=>({
    a:bone(start),b:bone(end),origin:new V(),axis:new V(),r0,r1,inv:0,
  });
  const bounds=[
    capsule("C_Hips","C_Chest",.115,.094),
    capsule("C_Chest","C_UpperChest",.099,.106),
    capsule("C_Neck","C_Head",.049,.098),
    ...["L_","R_"].flatMap(k=>[
      capsule(k+"UpperLeg",k+"LowerLeg",.093,.052),
      capsule(k+"LowerLeg",k+"Foot",.052,.032),
      capsule(k+"UpperArm",k+"LowerArm",.042,.035),
      capsule(k+"LowerArm",k+"Hand",.034,.025),
    ]),
  ];
  const bust=[-1,1].map(sign=>({
    at:followSurface(T,body,new V(.056*sign,1.168,.158)),center:new V(),
  }));
  const delta=new V(),chestUp=new V(),guard=new V();
  function avoid(p:Vector3,loft:number){
    for(const r of bounds){
      delta.subVectors(p,r.origin);
      const k=Math.max(0,Math.min(1,delta.dot(r.axis)*r.inv));
      delta.addScaledVector(r.axis,-k);
      const radius=r.r0+(r.r1-r.r0)*k+loft;
      const d2=delta.lengthSq();
      if(d2>=radius*radius)continue;
      // 蜷身时优先沿后背退让，避免方向在骨段中心翻转。
      if(d2<.0004)delta.addScaledVector(back,.020*(1-d2/.0004));
      const d=Math.max(.0001,delta.length());
      p.addScaledVector(delta,Math.min(2.4,radius/d-1));
    }
    for(const r of bust){
      delta.subVectors(p,r.center);
      const size=delta.lengthSq();
      if(size<.0096)p.addScaledVector(delta,.098/Math.max(.006,Math.sqrt(size))-1);
    }
  }
  // 延迟只施加到远离缝线的自由端。跳帧、换装、拖动时间轴时不继承旧场景的惯性。
  let reset=true,step=0;
  function trail(rate:number,limit:number){
    const follow=new V(),offset=new V();
    return (at:Vector3)=>{
      if(reset||follow.distanceToSquared(at)>.55)follow.copy(at);
      follow.lerp(at,1-Math.exp(-step*rate));
      return offset.subVectors(follow,at).clampLength(0,limit);
    };
  }

  function cloth(name:string,m:number,n:number,tube:boolean,order:number){
    const geo=new T.BufferGeometry();
    const count=(m+1)*(n+1);
    const xyz=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
    const uv=new T.BufferAttribute(new Float32Array(count*2),2);
    const faces:number[]=[];
    for(let j=0;j<=n;j++)for(let i=0;i<=m;i++){
      const k=j*(m+1)+i;
      uv.setXY(k,i/m,j/n);
      if(i<m&&j<n)faces.push(k,k+m+1,k+1,k+1,k+m+1,k+m+2);
    }
    geo.setAttribute("position",xyz);geo.setAttribute("uv",uv);geo.setIndex(faces);
    const mesh=new T.Mesh(geo,tube?armSilk:trailSilk);
    mesh.name=name;mesh.frustumCulled=false;mesh.renderOrder=order;
    gown.add(mesh);
    const p=new V(),rad=new V(),axisPoint=new V();
    const filtered=new Float32Array(xyz.array.length);
    function soften(){
      // 沿织线摊平尖角。袖圈是闭环，不能把纹理拼缝当作布料两端。
      const raw=xyz.array, stride=3*(m+1);
      for(let round=0;round<2;round++){
        for(let j=0;j<=n;j++)for(let i=0;i<=m;i++){
          const k=j*stride+i*3;
          const a=i?k-3:tube?k+(m-1)*3:k;
          const b=i===m?(tube?k-(m-1)*3:k):k+3;
          const lo=j?k-stride:k,hi=j===n?k:k+stride;
          const horizontal=tube ? .225 : i&&i<m ? .13 : 0;
          const along=j&&j<n ? .15 : 0;
          for(let c=0;c<3;c++){
            filtered[k+c]=raw[k+c]+horizontal*(raw[a+c]+raw[b+c]-2*raw[k+c])
              +along*(raw[lo+c]+raw[hi+c]-2*raw[k+c]);
          }
        }
        raw.set(filtered);
      }
    }
    const lateral=name.endsWith("L_")?1:name.endsWith("R_")?-1:0;
    return (set:(out:Vector3,u:number,v:number)=>void)=>{
      for(let j=0;j<=n;j++)for(let i=0;i<=m;i++){
        set(p,i/m,j/n);
        avoid(p,tube ? .004 : .013);
        if(tube) {
          const arm=bounds[lateral===1?5:9];
          const u=Math.min(1,Math.max(0,delta.subVectors(p,arm.origin).dot(arm.axis)*arm.inv));
          axisPoint.copy(arm.origin).addScaledVector(arm.axis,u);
          rad.subVectors(p,axisPoint).normalize();
          // 夹臂或侧卧时，内袖只能沿胸廓外侧滑动，不能从躯干另一侧弹出。
          delta.subVectors(p,upper);
          const y=delta.dot(chestUp),z=delta.dot(front),x=lateral*delta.dot(side);
          const through=smoothstep(y,-.285,-.138)*(1-smoothstep(y,.046,.092))
            *smoothstep(z,-.007,.041)*(1-smoothstep(z,.155,.218));
          if(x<.142)p.addScaledVector(side,lateral*(.142-x)*through);
          delta.subVectors(p,waist);
          const low=delta.dot(zenith),depth=delta.dot(behind),outside=lateral*delta.dot(lowerSide);
          const guardHip=smoothstep(low,-.378,-.226)*(1-smoothstep(low,.085,.179))*(1-smoothstep(Math.abs(depth),.105,.186));
          if(outside<.204)p.addScaledVector(lowerSide,lateral*(.204-outside)*guardHip);
          if(j<n*.84) {
            const re=Math.max(0,Math.min(1,delta.subVectors(p,arm.origin).dot(arm.axis)*arm.inv));
            delta.addScaledVector(arm.axis,-re);
            const size=delta.length();
            const min=.052-.006*re;
            if(size<min) {
              if(size<.034)delta.addScaledVector(rad,.034-size);
              p.copy(arm.origin).addScaledVector(arm.axis,re).addScaledVector(delta.normalize(),min);
            }
          }
        } else {
          // 同一条披帛始终从对应上臂的后侧通过，防止相邻顶点向相反方向绕开骨段。
          for(let n=3;n<bounds.length;n++){
            const r=bounds[n];
            const leg=(n-3)%4<2;
            if(lateral && (n<7)!==(lateral===1))continue;
            guard.copy(leg?behind:back);
            delta.subVectors(p,r.origin);
            const k=Math.max(0,Math.min((n-3)%4===3 ? 1.57 : 1,delta.dot(r.axis)*r.inv));
            delta.addScaledVector(r.axis,-k);
            const along=guard.dot(delta),radius=r.r0+(r.r1-r.r0)*Math.min(1,k)+(leg ? .076:.052);
            const perp=Math.sqrt(Math.max(0,delta.lengthSq()-along*along));
            if(perp<radius+.057 && along<radius && along>-.23){
              p.addScaledVector(guard,(radius-along)*smoothstep(along,-.23,-.069)*(1-smoothstep(perp,radius*.57,radius+.057)));
            }
          }
        }
        // 超出地面的余量横向摊开，沿布料经线起褶，保持袖口首尾同点。
        if(p.y<.046) {
          const room=.046-p.y;
          const below=room-.040*(1.-Math.exp(-room/.040));
          const phase=tau*(i/m)*(tube?5:3)+j/n*17.;
          const spread=(tube ? .067:.20)*(1-Math.exp(-below/(tube ? .089:.24)));
          const outward=lateral||Math.tanh((i/m-.5)*6);
          p.x+=spread*(outward+.14*Math.cos(phase));
          p.z-=spread*(.60+.21*Math.sin(phase));
          p.y=.006+.040*Math.exp(-room/.040)+(.006+.005*Math.cos(phase))*smoothstep(room,.01,.16);
          if(!tube && !lateral)p.y*=1-.92*smoothstep(-behind.y,.55,.90);
        }
        // 俯卧转蹲期间手掌会压到地面，地面修正后的纱边沿掌根向腰侧收拢。
        if(lateral && !tube && p.y<.13) {
          const arm=bounds[lateral>0?6:10];
          delta.copy(arm.origin).add(arm.axis);
          const gap=(p.x-delta.x)*lateral;
          const weight=(1-smoothstep(delta.y,.064,.14))*(1-smoothstep(p.y,.052,.13))
            *(1-smoothstep(Math.abs(p.z-delta.z),.140,.226))*(1-smoothstep(gap,.183,.31));
          p.x-=lateral*Math.max(0,gap+.090)*weight;
        }
        xyz.setXYZ(j*(m+1)+i,p.x,p.y,p.z);
      }
      soften();
      xyz.needsUpdate=true;geo.computeVertexNormals();
      if(tube){
        const normals=geo.getAttribute("normal");
        const q=new V();
        for(let j=0;j<=n;j++){
          const a=j*(m+1),b=a+m;
          p.fromBufferAttribute(normals,a).add(q.fromBufferAttribute(normals,b)).normalize();
          normals.setXYZ(a,p.x,p.y,p.z);normals.setXYZ(b,p.x,p.y,p.z);
        }
      }
    };
  }

  function arm(sign:number){
    const label=sign===1?"L_":"R_";
    const shoulder=bone(label+"UpperArm"),elbow=bone(label+"LowerArm"),hand=bone(label+"Hand");
    const a=new V(),b=new V(),d=new V(),line=new V(),axis=new V(),across=new V(),radial=new V(),other=new V(),h=new V();
    const edge=new V(),toward=new V(),bend=new V(),guide=new V();
    const sleeve=cloth("云袖"+label,36,30,true,6);
    const stole=cloth("垂帛"+label,12,36,false,5);
    const streamer=cloth("游丝"+label,8,40,false,5);
    const armLag=trail(10,.096),sashLag=trail(6,.135),hipLag=trail(5,.107);
    const t=new T.Quaternion();
    const baseSide=new V(),baseBack=new V(),shoulderBack=new V();
    return (time:number,drop:number)=>{
      shoulder.getWorldPosition(a);elbow.getWorldPosition(b);hand.getWorldPosition(d);
      const lower=.282+drop*.17;
      edge.lerpVectors(a,b,lower);
      shoulder.getWorldQuaternion(t);
      axis.subVectors(b,a).normalize();
      across.set(0,0,1).applyQuaternion(t);
      across.addScaledVector(axis,-across.dot(axis)).normalize();
      radial.crossVectors(axis,across).normalize();
      toward.subVectors(d,b).normalize();
      bend.subVectors(b,a).normalize();
      baseSide.set(sign,0,0).applyQuaternion(hipQ);
      baseBack.set(0,0,-1).applyQuaternion(hipQ);
      shoulderBack.copy(back).addScaledVector(bend,-back.dot(bend)).addScaledVector(baseSide,.12).normalize();
      const lag=armLag(d),fall=sashLag(edge),sway=hipLag(waist);
      // 从上臂到手腕平行移动袖圈，过肘处只弯折轴线。整圈使用相同的自由端延迟。
      sleeve((p,u,v)=>{
        const k=lower+v*(1.91-lower);
        if(u===0) {
          if(k<=1)line.lerpVectors(a,b,k);else line.lerpVectors(b,d,k-1);
          axis.lerpVectors(bend,toward,smoothstep(k,.78,1.23)).normalize();
          other.crossVectors(axis,across);
          if(other.lengthSq()>.0001) {
            other.normalize();across.crossVectors(other,axis).normalize();radial.copy(other);
          }
        }
        const w=tau*u+.19*Math.sin(v*6+time*.8)*v;
        h.copy(across).multiplyScalar(Math.cos(w)).addScaledVector(radial,Math.sin(w));
        const open=smoothstep(v,.12,1);
        const ripples=.0035*Math.cos(5*w+v*4)+.002*Math.sin(8*w-v*2);
        const welt=.007*Math.exp(-Math.pow((v-.065)/.042,2));
        const radius=.049+.006*(1-v)+welt+ripples+.0027*Math.sin(v*23)+.038*open;
        // 水袖上缘贴臂、下缘向地面坠落。手臂竖直时轻向背后倾，留出手掌的活动空间。
        const below=smoothstep(-h.y+.31*h.dot(baseBack)+.09*h.dot(baseSide),-.39,1.02);
        const bell=(.015+.262*open+.047*Math.sin(Math.PI*v))*below;
        const wave=Math.sin(time*1.9+sign*.52-v*4.8);
        p.copy(line).addScaledVector(h,radius+.021*below*open);
        p.addScaledVector(axis,.012*Math.max(0,h.y)*(1-v)-.024*open*below-.018*v*v*Math.max(0,h.y));
        p.y-=bell*(1-.25*Math.abs(axis.y));
        p.addScaledVector(baseBack,bell*(.27+.32*Math.abs(axis.y)+wave*.086));
        p.addScaledVector(baseSide,bell*(.11+.09*wave));
        p.addScaledVector(lag,below*open*.79);
      });

      // 宽纱在腰侧折回，窄帛沿另一条曲线绕过裙摆，末端的波峰错开。
      function veil(p:Vector3,u:number,v:number,thin:boolean){
        const x=2*u-1,phase=thin?1.93:0;
        const wave=Math.sin(time*1.38+phase+sign*.77-v*6.4);
        const curl=Math.sin(v*7.25+phase+wave*.36);
        const arc=Math.sin(Math.PI*v),pull=smoothstep(v,0,.40);
        const tail=smoothstep(v,.5,1);
        const width=(.19+.81*smoothstep(v,.0,.26))*(thin ? .020+.012*arc : .050+.032*arc)*(1-(thin ? .81 : .51)*smoothstep(v,.77,1));
        const flare=(thin ? .095 : .065)*arc + .064*tail;
        const reach=.195+.077*v+flare+.044*curl*arc+.038*v*wave;
        const depth=.058+.204*v+(thin ? .083 : .031)*arc+.068*v*curl;
        const length=thin?1.08:.81;
        guide.copy(waist).addScaledVector(baseSide,reach).addScaledVector(baseBack,depth);
        guide.addScaledVector(zenith,.263-length*v);
        guide.y-=.084*arc+.073*v*(1-Math.max(0,zenith.y));
        p.copy(edge).addScaledVector(shoulderBack,.065+.040*Math.sin(6*v)).lerp(guide,pull);
        p.addScaledVector(fall,.74*arc).addScaledVector(sway,.76*tail);
        const twist=(thin ? .68 : .35)*Math.sin(v*7+wave*.45+phase);
        p.addScaledVector(baseSide,width*x*Math.cos(twist+.53));
        p.addScaledVector(baseBack,-width*x*Math.sin(twist+.53)+width*.093*Math.sin(x*7+v*6));
        p.y+=width*x*.34*twist+v*(.029*wave+.012*curl)-.016*v*v*(1-x*x);
      }
      stole((p,u,v)=>veil(p,u,v,false));
      streamer((p,u,v)=>veil(p,u,v,true));
    };
  }
  const left=arm(1),right=arm(-1);
  const cape=cloth("披肩纱",32,19,false,4);
  const q=new V(),s=new V(),lowerSide=new V(),behind=new V();
  let easeDrop=0,active=false,last=0;
  const capeLag=trail(7,.085);
  return (time:number,dt:number,wear:XianxiaWear)=>{
    silk(time,wear);
    gown.visible=dressed(wear.outer);
    if(!gown.visible){ active=false;return; }
    hips.getWorldPosition(waist);hips.getWorldQuaternion(hipQ).multiply(rest);
    chest.getWorldPosition(upper);chest.getWorldQuaternion(chestQ);
    side.set(1,0,0).applyQuaternion(chestQ);front.set(0,0,1).applyQuaternion(chestQ);
    back.copy(front).negate();zenith.set(0,1,0).applyQuaternion(hipQ);
    lowerSide.set(1,0,0).applyQuaternion(hipQ);behind.set(0,0,-1).applyQuaternion(hipQ);
    chestUp.set(0,1,0).applyQuaternion(chestQ);
    for(const r of bust)r.at(r.center).addScaledVector(front,-.074);
    step=Math.max(0,Math.min(.08,dt));
    reset=!active||time<last||time-last>.25;
    last=time;
    for(const r of bounds){
      r.a.getWorldPosition(r.origin);
      r.b.getWorldPosition(r.axis).sub(r.origin);
      r.inv=1/Math.max(.00001,r.axis.lengthSq());
    }
    easeDrop+=(level(wear.outer)-easeDrop)*(active ? 1-Math.exp(-15*Math.max(0,dt)) : 1);
    active=true;
    const drop=easeDrop;
    left(time,drop);right(time,drop);
    const lag=capeLag(waist);
    cape((p,u,v)=>{
      const x=u*2-1;
      const rumple=Math.sin(x*19+v*4+time*.8);
      q.copy(upper).addScaledVector(side,.154*x).addScaledVector(back,.09-.04*x*x);
      q.addScaledVector(s.set(0,1,0).applyQuaternion(chestQ),.008+.017*x*x-drop*.046);
      p.copy(waist).addScaledVector(lowerSide,x*(.125+.098*v)).addScaledVector(behind,.129+.159*v-.083*x*x);
      p.addScaledVector(zenith,.283-v*(.871-.10*x*x));
      p.lerp(q,1-smoothstep(v,0,.48));
      p.addScaledVector(behind,(.008+.015*v)*rumple).addScaledVector(lag,v*v);
      p.y-=v*v*(.043+.020*Math.cos(time*1.6-x*6));
    });
  };
}