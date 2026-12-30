import type {Mesh,Object3D} from "three";
type Three=typeof import("three");

// 前后局部表面以同一根器具轴为中心。只处理开口邻域，避免大腿经过轴线时被误裁。
function openingAspect(rear:boolean,width:number){
  return rear?1.035:1.21+.56*(1-Math.min(1,width/.015));
}
export function sockets(T:Three,root:Object3D,body:Mesh) {
  const ports=Array.from({length:2},()=>({center:new T.Vector4(),vertical:new T.Vector4(),axis:new T.Vector3()}));
  const origin=new T.Vector3();
  for(const m of [body,root.getObjectByName("AnusRosette") as Mesh|undefined]){
    if(!m?.isMesh)continue;
    for(const mat of Array.isArray(m.material)?m.material:[m.material]){
      const prev=mat.onBeforeCompile,key=mat.customProgramCacheKey();
      mat.customProgramCacheKey=()=>key+"-socket-8";
      mat.onBeforeCompile=(shader,renderer)=>{
        prev.call(mat,shader,renderer);
        ports.forEach(({center,axis,vertical},i)=>{
          shader.uniforms["uVertical"+i]={value:vertical};
          shader.uniforms["uMount"+i]={value:center};
          shader.uniforms["uAxis"+i]={value:axis};
        });
        const coords="varying vec3 fitWorld;varying vec3 fitBind;\n";
        shader.vertexShader=coords+shader.vertexShader.replace("#include <project_vertex>",
          "#include <project_vertex>\nfitWorld=(modelMatrix*vec4(transformed,1.)).xyz;fitBind=position;");
        shader.fragmentShader=coords+`
          uniform vec4 uMount0,uMount1,uVertical0,uVertical1;
          float fitDist(vec3 v,vec4 up){
            float y=dot(v,up.xyz);
            return sqrt(max(0.,dot(v,v)+up.w*y*y));
          }
          uniform vec3 uAxis0,uAxis1;
          // 静息坐标固定色带，接触边缘按世界坐标求距。
          vec3 contactTint(vec3 color) {
            if(abs(fitBind.x)>.042 || fitBind.y<.808 || fitBind.y>.948) return color;
            bool rear=fitBind.z<0.;
            vec3 local=fitBind-(rear?vec3(0.,.899,-.0711):vec3(-.001,.867,.059));
            float along=rear?local.y:dot(local.yz,vec2(.86,.51));
            vec2 q=vec2(local.x,along)/(rear?vec2(.0125,.0115):vec2(.016,.033));
            float r=length(q);
            float limit=1.-smoothstep(.016,.032,abs(local.z));
            float rim=1.-smoothstep(.46,1.58,r);
            float fold=rear ? 1.-smoothstep(.1,.6,r) :
              (1.-smoothstep(.055,.38,abs(q.x+.022*sin(q.y*5.))))*(1.-smoothstep(.43,1.,abs(q.y)));
            float contour=rear ? .5+.5*cos(12.*atan(q.y,q.x+.0001)) : .5+.5*cos(q.x*11.);
            float relief=(1.-smoothstep(.55,1.,r))*contour;
            vec3 rose=mix(rear?vec3(1.045,.493,.622):vec3(1.035,.53,.611),rear?vec3(.60,.182,.268):vec3(.51,.125,.16),fold);
            rose*=1.-.095*relief;
            vec3 blush=color*rose+vec3(.031,.013,.012)*(1.-fold);
            color=mix(color,blush,limit*rim*(rear?.89:.91));
            vec4 mount=rear?uMount1:uMount0;
            if(mount.w>0.){
              vec3 axis=rear?uAxis1:uAxis0;
              vec3 d=fitWorld-mount.xyz;
              float h=dot(d,axis);
              vec3 radial=d-h*axis;
              float dist=fitDist(radial,rear?uVertical1:uVertical0);
              float expansion=smoothstep(.0002,.011,mount.w);
              color*=mix(vec3(1.),vec3(1.,.84,.85),expansion*(1.-smoothstep(.0,.012,abs(dist-mount.w)))*(1.-smoothstep(.009,.027,abs(h))));
              float edge=1.-smoothstep(.0002,.0055,abs(dist-mount.w));
              color*=mix(vec3(1.),vec3(.77,.52,.56),edge*(1.-smoothstep(.012,.033,abs(h))));
            }
            return color;
          }
          bool socketInside(vec4 p,vec3 axis,vec4 up) {
            vec3 delta=fitWorld-p.xyz;
            float d=dot(delta,axis);
            return p.w>0. && d>-.026 && d<.042 && fitDist(delta-axis*d,up)<p.w;
          }
        `+shader.fragmentShader.replace("#include <color_fragment>","#include <color_fragment>\n diffuseColor.rgb=contactTint(diffuseColor.rgb);").replace("#include <clipping_planes_fragment>",`#include <clipping_planes_fragment>
          if(abs(fitBind.x)<.042 && fitBind.y>.805 && fitBind.y<.946) {
            if(fitBind.z>0. && socketInside(uMount0,uAxis0,uVertical0))discard;
            if(fitBind.z<0. && socketInside(uMount1,uAxis1,uVertical1))discard;
          }`);
      };
      mat.needsUpdate=true;
    }
  }
  return {reset(){for(const p of ports)p.center.w=0},set(rear:boolean,rig:Object3D,radius:number,dynamic=false){
    const p=ports[rear?1:0];
    origin.copy(rig.position);
    p.center.set(origin.x,origin.y,origin.z,Math.min(.019,radius));
    p.axis.set(0,0,1).applyQuaternion(rig.quaternion);
    const aspect=dynamic?openingAspect(rear,radius):1;
    origin.set(0,1,0).applyQuaternion(rig.quaternion);
    p.vertical.set(origin.x,origin.y,origin.z,1/(aspect*aspect)-1);
  }};
}

// 连续剖面替代相交圆柱和球体，轮廓、法线与接触半径共用同一套尺度。
const profile=[[.0001,0],[.0135,.0015],[.0175,.009],[.0178,.021],[.0168,.055],[.0156,.098],
    [.0149,.115],[.0152,.121],[.0168,.125],[.017,.132],[.016,.138],[.014,.143],[.010,.147],[.005,.1494],[.0001,.150]];
// 长度以实际剖面为准，头端过渡不再按球体近似。
export function profileRadius(z:number){
  if(z<0||z>.15)return 0;
  for(let i=1;i<profile.length;i++){
    const [r0,z0]=profile[i-1],[r,z1]=profile[i];
    if(z<=z1)return r0+(r-r0)*(z-z0)/(z1-z0);
  }
  return 0;
}
export function motionTool(T:Three,pivot:Object3D){
  const body=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),48);
  body.rotateX(Math.PI/2);
  const attr=body.attributes.position;
  const colors=[];
  for(let i=0;i<attr.count;i++){
    const t=T.MathUtils.smoothstep(attr.getZ(i),.114,.132);
    colors.push(.68+.026*t,.29-.086*t,.231-.034*t);
  }
  body.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  pivot.add(new T.Mesh(body,new T.MeshStandardMaterial({vertexColors:true,roughness:.48})));
  const base=new T.MeshStandardMaterial({color:0xc78275,roughness:.59});
  const shape=new T.SphereGeometry(.021,24,18);
  for(const sign of [-1,1]){
    const lobe=new T.Mesh(shape,base);
    lobe.position.set(sign*.016,-.021,.006);lobe.scale.set(1,.94,1.22);pivot.add(lobe);
  }
}

export function fittings(T:Three,plug:Object3D,wand:Object3D) {
  // 棚灯倒影只加在金属面，其他角色材质、场景灯光不变。
  const chrome=new T.MeshStandardMaterial({color:0xe9eaf0,roughness:.13,metalness:.85});
  chrome.customProgramCacheKey=()=>"polished-mirror-v1";
  chrome.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>",`
      vec3 r=reflect(-normalize(vViewPosition),normal);
      float strips=.64+.27*r.y-.52*smoothstep(.36,.40,r.x)*(1.-smoothstep(.70,.80,r.x));
      strips+=.62*pow(max(0.,dot(r,normalize(vec3(-.7,.6,.2)))),10.);
      strips*=1.-.78*(1.-smoothstep(.035,.11,abs(r.y+.28)));
      outgoingLight+=vec3(.83,.88,1.)*max(.012,strips)*1.25;
      #include <opaque_fragment>`);
  };
  const black=new T.MeshStandardMaterial({color:0x181622,roughness:.15,metalness:.32,flatShading:true});
  const metal=new T.Group();metal.name="insertable.mirror";plug.add(metal);
  const profile=[[.0001,.057],[.004,.056],[.008,.051],[.012,.045],[.014,.036],[.013,.029],[.009,.021],[.006,.014],[.0058,.004],[.0058,-.005],[.008,-.01],[.015,-.014],[.017,-.016],[.017,-.019],[.014,-.02],[.001,-.02]];
  const geom=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),64);
  geom.rotateX(Math.PI/2);metal.add(new T.Mesh(geom,chrome));
  const bezel=new T.Mesh(new T.TorusGeometry(.0156,.0015,14,64),chrome);
  bezel.position.z=-.020;metal.add(bezel);
  const gem=new T.Mesh(new T.IcosahedronGeometry(.0157,1),black);
  gem.position.z=-.020;gem.scale.z=.33;metal.add(gem);
  const silicone=new T.MeshStandardMaterial({color:0x994060,roughness:.47,metalness:.03});
  const device=new T.Group();device.name="insertable.vibrator";wand.add(device);
  const contour=[[0,.041],[.006,.039],[.009,.034],[.009,.011],[.0088,-.022],[.012,-.045],[.0135,-.067],[.011,-.088],[.006,-.094],[0,-.095]];
  const shell=new T.LatheGeometry(contour.map(([x,y])=>new T.Vector2(x,y)),48);
  shell.rotateX(Math.PI/2);device.add(new T.Mesh(shell,silicone));
  for(const z of [-.048,-.052]){
    const rim=new T.Mesh(new T.TorusGeometry(.0126,.00095,10,40),chrome);rim.position.z=z;device.add(rim);
  }
  const button=new T.Mesh(new T.SphereGeometry(.004,18,12),new T.MeshStandardMaterial({color:0xffc5be,emissive:0x441621}));
  button.position.set(0,.012,-.067);button.scale.y=.45;device.add(button);
  return {plug(name:string){
    const mirror=/黑钻|金属|不锈钢|银塞/.test(name);
    metal.visible=mirror;
    for(const child of plug.children) if(child!==metal)child.visible=!mirror;
    return mirror ? .0056:.0072;
  },wand(name:string){
    device.visible=/自慰棒|震动棒|振动棒|按摩棒/.test(name);
    for(const child of wand.children)if(child!==device)child.visible=!device.visible;
    return device.visible ? .0087:.0116;
  }};
}


// 局部剖面从表面外缘连续过渡到内壁和封底，半径与着色器裁切共用帧状态。
// 外缘随三角面移动。离开后半径缓慢回落，已脱离的液滴留在世界空间。
export function contactDetail(T:Three,parent:Object3D){
  const ring=new T.Group();ring.name="contact.inner";parent.add(ring);
  const count=64;
  const sections=[
    [1.33,.002,.985,.64,.65],[1.17,-.0003,.97,.48,.55],[1.07,-.0011,.91,.33,.42],
    [.98,-.0007,.83,.16,.24],[.97,.002,.63,.093,.15],[1.03,.006,.46,.061,.10],
    [.97,.011,.34,.038,.062],[.96,.018,.24,.02,.046],[.84,.027,.15,.013,.028],
    [.75,.042,.095,.008,.015],[.025,.047,.052,.005,.008],[0,.048,.04,.003,.005]
  ];
  const vertices=new T.BufferAttribute(new Float32Array(sections.length*count*3),3);
  vertices.setUsage(T.DynamicDrawUsage);
  const colors=[],indices=[];
  for(let i=0;i<sections.length;i++)for(let j=0;j<count;j++){
    const a=i*count+j,b=i*count+(j+1)%count;
    if(i>0)indices.push(a-count,b-count,a,a,b-count,b);
    const factor=1-.073*Math.sin(j*Math.PI/4+i*.42);
    colors.push(...sections[i].slice(2).map(c=>c*factor));
  }
  const shell=new T.BufferGeometry();
  shell.setIndex(indices);shell.setAttribute("position",vertices);
  shell.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  const lining=new T.Mesh(shell,new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.52,vertexColors:true}));
  lining.frustumCulled=false;ring.add(lining);
  const drops=new T.Group();drops.name="contact.drops";parent.add(drops);
  const geo=new T.SphereGeometry(1,14,10);
  const mat=new T.MeshStandardMaterial({color:0xfff5de,roughness:.19,transparent:true,opacity:.84,depthWrite:false});
  const pool=Array.from({length:16},(_,i)=>{
    const mesh=new T.Mesh(geo,mat);mesh.visible=false;drops.add(mesh);
    const thread=new T.Mesh(geo,mat);thread.visible=false;drops.add(thread);
    return {mesh,thread,start:new T.Vector3(),velocity:new T.Vector3(),
      born:.134*i+.045*Math.sin(i*7),hold:.135+.047*Math.cos(5*i),
      radius:.0021+.0025*(.5+.5*Math.sin(2.3*i)),launched:false};
  });
  const normal=new T.Vector3(),origin=new T.Vector3();
  const axisY=new T.Vector3(0,1,0),span=new T.Vector3();
  let previous=-1;
  function hide(){
    ring.visible=false;drops.visible=false;previous=-1;
    for(const d of pool){d.thread.visible=d.mesh.visible=d.launched=false}
  }
  hide();
  return {hide,update(rig:Object3D,state:import("@/core/game/doll-contact").ContactFrame,rear:boolean){
    ring.position.copy(rig.position);ring.quaternion.copy(rig.quaternion);
    const radius=state.width;
    ring.visible=radius>.0002;
    if(ring.visible){
      const lift=Math.min(1,radius/.007),aspect=openingAspect(rear,radius);
      for(let i=0;i<sections.length;i++){
        const [scale,z]=sections[i];
        for(let j=0;j<count;j++){
          const theta=j*2*Math.PI/count,fold=Math.sin(theta*8+i*.32);
          const edge=Math.max(0,1-i/5);
          // 表层与裁切共用长短轴比例，越深越接近圆形。
          const inner=Math.min(1,Math.max(0,(i-3)/6));
          const ripple=fold*(.014+.055*inner)+.02*inner*Math.cos(theta*5-i*.54);
          const width=radius*scale*(1+ripple);
          const sy=1+(aspect-1)*(1-inner);
          const tx=Math.cos(theta),ty=Math.sin(theta);
          const taper=rear?1:1-.12*ty*ty*edge;
          vertices.setXYZ(i*count+j,tx*width*taper,ty*width*sy,(z+.00047*(edge+inner)*fold)*lift);
        }
      }
      vertices.needsUpdate=true;shell.computeVertexNormals();
    }
    const time=state.dripAge;
    drops.visible=time>=0;
    normal.set(0,0,-1).applyQuaternion(rig.quaternion);
    origin.copy(rig.position).addScaledVector(normal,.009);
    for(let i=0;i<pool.length;i++){
      const d=pool[i],t=time-d.born;
      if(time<previous || time<0)d.launched=false;
      d.thread.visible=false;
      d.mesh.visible=t>=0&&t<1.28;
      if(!d.mesh.visible)continue;
      const size=d.radius*Math.min(1,t*19,Math.max(0,(1.28-t)*4));
      const flight=Math.max(0,t-d.hold);
      // 先挂在表面，断开后保持脱离瞬间的位置和速度，不再随姿势转向。
      if(!flight||!d.launched){
        d.start.copy(origin);
        d.start.x+=Math.sin(i*9)*.0024;
        d.velocity.copy(normal).multiplyScalar(.046+.018*(i%4));
        d.velocity.x+=Math.sin(i*9)*.022;
        d.velocity.y-=.058;
        d.launched=true;
      }
      d.mesh.position.copy(d.start).addScaledVector(d.velocity,flight);
      d.mesh.position.y-=.009*Math.min(1,t/d.hold)+4.905*flight*flight;
      const landed=d.mesh.position.y<size;
      const spread=landed?Math.min(1,(size-d.mesh.position.y)*44):0;
      const ry=size*(landed?1-.78*spread:1+.55*Math.min(1,t/d.hold)+Math.min(.9,flight*3));
      d.mesh.position.y=Math.max(ry,d.mesh.position.y);
      d.mesh.scale.set(size*(1+1.65*spread),ry,size*(1+spread));
      if(!landed && flight<.062 && size>.0001){
        span.subVectors(d.mesh.position,origin);
        const len=span.length();
        if(len>.0002&&len<.047){
          d.thread.visible=true;
          d.thread.position.copy(origin).lerp(d.mesh.position,.5);
          d.thread.quaternion.setFromUnitVectors(axisY,span.multiplyScalar(1/len));
          const neck=size*(.62-.21*Math.min(t/d.hold,1))*(1-flight/.062);
          d.thread.scale.set(neck,len*.56,neck);
        }
      }
    }
    previous=time;
  }};
}
