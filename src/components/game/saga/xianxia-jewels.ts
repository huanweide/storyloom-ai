import type { BufferGeometry, Group, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 } from "three";
import type { XianxiaWear } from "@/core/game/pink-layers";

type Three = typeof import("three");
type Point = [number, number, number];
type Anchor = { bone: Object3D; offset: Matrix4; group: Group };
type Foot = Anchor & { samples: Vector3[]; world: Matrix4 };
const feet = new WeakMap<Object3D, Foot[]>();

// 使用与绣鞋相同的静息变换。支撑点包含鞋面，跪姿脚尖朝下也能贴地。
export function xianxiaSoleY(root: Object3D) {
  let min = Infinity;
  for (const foot of feet.get(root) || []) {
    const e = foot.world.multiplyMatrices(foot.bone.matrixWorld, foot.offset).elements;
    for (const p of foot.samples) min = Math.min(min, e[1]*p.x + e[5]*p.y + e[9]*p.z + e[13]);
  }
  return min;
}

const tau = Math.PI * 2;
const { sin, cos } = Math;
const on = (s: string | undefined) => !!s && s !== "off";

export function makeXianxiaJewels(T: Three, parent: Object3D, root: Object3D, body: Mesh) {
  const skeleton = (body as SkinnedMesh).skeleton;
  const anchors: Anchor[] = [];
  const soles: Foot[] = [];
  feet.set(root, soles);
  const layer = new T.Group();
  layer.name = "云汐 · 钗环与绣鞋";
  parent.add(layer);

  // 各件以毫米绘制，按原模型逆绑定矩阵摆放，中途换衣不会把当前姿势误作静息态。
  function anchor(boneName: string, name: string, x: number, y: number, z: number) {
    const bone = root.getObjectByName("J_Bip_" + boneName);
    const i = bone ? skeleton?.bones.indexOf(bone as import("three").Bone) : -1;
    if (!bone || i == null || i < 0) return;
    const offset = skeleton.boneInverses[i].clone()
      .multiply(new T.Matrix4().makeTranslation(x/1000, y/1000, z/1000))
      .multiply(new T.Matrix4().makeScale(.001,.001,.001));
    const group = new T.Group();
    group.name = name;
    group.matrixAutoUpdate = false;
    layer.add(group);
    const a = { group, bone, offset };
    anchors.push(a);
    return a;
  }

  const groupAt = (g: Group, p: Point) => {
    const a = new T.Group(); a.position.set(...p); g.add(a); return a;
  };
  // 同一骨骼的金线、玉石、丝绸合批，材质间以顶点色区分。
  const satin = new T.MeshStandardMaterial({vertexColors:true, roughness:.48, metalness:.07, side:T.DoubleSide});
  const metal = new T.MeshStandardMaterial({vertexColors:true, roughness:.27, metalness:.41, side:T.DoubleSide});
  const gold = 0xe8ac51, pearl = 0xffebad, jade = 0x36bfc3, ice = 0xb4f5ef, silver = 0xb2ccdb;
  const red = 0x9d261e, silk = 0xa0d8de, ink = 0x241e2b, white = 0xfff4ed, pink = 0xee89ac;
  type Batch = { pos: number[]; norm: number[]; col: number[]; index: number[] };
  const batches = new Map<Group, Map<typeof satin, Batch>>();
  function piece(g: Group, geo: BufferGeometry, color: number, shiny = false) {
    const mat = shiny ? metal : satin;
    if (!batches.has(g)) batches.set(g,new Map());
    const map = batches.get(g)!;
    if (!map.has(mat)) map.set(mat,{pos:[],norm:[],col:[],index:[]});
    const b = map.get(mat)!;
    const base = b.pos.length/3, c = new T.Color(color);
    const {position:p,normal:n} = geo.attributes;
    for (let i=0;i<p.count;i++) {
      b.pos.push(p.getX(i),p.getY(i),p.getZ(i));
      b.norm.push(n.getX(i),n.getY(i),n.getZ(i));
      b.col.push(c.r,c.g,c.b);
    }
    const idx = geo.index;
    for (let i=0;i<(idx?.count ?? p.count);i++) b.index.push(base + (idx ? idx.getX(i) : i));
    geo.dispose();
  }
  function bead(g: Group,p: Point,size: Point,color: number,angle=0) {
    const n = Math.max(...size) < 3 ? 7 : 12;
    piece(g,new T.SphereGeometry(1,n,n === 7 ? 5 : 9).scale(...size).rotateZ(angle).translate(...p),color,true);
  }
  function thread(g: Group,points: Point[],radius: number,color: number,closed=false) {
    const path = new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)),closed);
    piece(g,new T.TubeGeometry(path,Math.max(10,Math.ceil(points.length*1.5)),radius,5,closed),color,color!==red);
  }
  function loop(g:Group,p: Point,rx:number,rz:number,r:number,color:number,slope=0) {
    thread(g,Array.from({length:24},(_,i)=>{
      const a=i*tau/24;
      return [p[0]+rx*cos(a),p[1]+slope*sin(a),p[2]+rz*sin(a)] as Point;
    }),r,color,true);
  }
  function cloth(g: Group,n:number,m:number,point:(u:number,v:number)=>Point,color:number,shiny=false) {
    const pos:number[]=[], idx:number[]=[];
    for(let i=0;i<=n;i++)for(let j=0;j<=m;j++) {
      pos.push(...point(i/n,j/m));
      const k = i*(m+1)+j;
      if (i<n && j<m) idx.push(k,k+1,k+m+1,k+1,k+m+2,k+m+1);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
    geo.setIndex(idx); geo.computeVertexNormals(); piece(g,geo,color,shiny);
  }

  // 玉足横截面的长度、中心偏移、半宽、足背、鞋口角、底缘高度。
  const last = [
    [-50,0,.01,68,1.57,12],[-47,0,13,79,1.57,12],[-41,0,21,85,1.57,12],
    [-37,0,24,86,1.05,12],[-30,0,26,86,.74,12],[-20,0,28,87,.58,12],
    [0,0,29,85,.45,12],[24,1,30,78,.38,13],[46,2,32,72,.36,13],
    [64,3,34,65,.38,11],[78,3,36,59,.51,8],[86,2,37,56,.75,7],
    [92,1,37,53,1.07,7],[96,1,37,51,1.57,7],[108,0,36,48,1.57,7],
    [126,-3,34,44,1.57,8],[136,-5,30,43,1.57,9],[145,-7,24,42,1.57,11],
    [152,-8,17,40,1.57,14],[157,-8,10,37,1.57,18],[159,-8,.01,32,1.57,21],
  ];
  function shoe(foot: Anchor, s: number) {
    const g = foot.group, samples: Vector3[] = [];
    const section = (z:number) => {
      const j = Math.max(1,last.findIndex(row=>row[0]>=z));
      const l=last[j-1], r=last[j], f=(z-l[0])/(r[0]-l[0]);
      return l.map((x,i)=>x+(r[i]-x)*f);
    };
    function upper(z:number,v:number,side:number): Point {
      const [,x,r,h,a,y] = section(z);
      const angle = v*a;
      return [s*x+side*(r+1.3*sin(Math.PI*v))*Math.pow(Math.max(0,cos(angle)),.81),
        y+(h-y)*Math.pow(sin(angle),.93), z];
    }
    const at = (u:number) => -50+209*u;
    for(const side of [-1,1]){
      // 鞋口向内翻折，保持里衬和鞋面之间的厚度。
      cloth(g,60,6,(u,v)=>{
        const [x,y,z]=upper(-38+132*u,1-v*.16,side);
        return [x-side*(.45+v*1.24),y-v*2.1,z];
      },0xe5cdb5);
      cloth(g,80,12,(u,v)=>upper(at(u),v,side),silk);
      // 双层皮底，前掌伏地、后跟有跟块。金滚边沿鞋口和鞋底分别收边。
      cloth(g,80,3,(u,v)=>{
        const [x,y,z]=upper(at(u),0,side); return [x+side*.6*sin(v*Math.PI),y-7*v,z];
      },0x74412d);
      for(const [v,dy,r,color] of [[0,0,1.3,gold],[0,-4,.7,pearl],[1,0,1.5,gold]]){
        thread(g,Array.from({length:48},(_,i)=>{
          const [x,y,z]=upper(v ? -42+138*i/47 : at(i/47),v,side);
          return [x,y+dy,z] as Point;
        }),r,color);
      }
      for(let i=0;i<=56;i++) for(const v of [0,.34,.67,1]){
        const [x,y,z]=upper(at(i/56),v,side);
        samples.push(new T.Vector3(x,y-(v===0 ? 7 : 0),z));
      }
      // 两侧的金丝卷草顺着鞋面展开。
      for (const line of [
        [[-41,.41],[-30,.48],[-14,.65],[-6,.48],[-12,.29],[-19,.43],[-15,.53]],
        [[-28,.55],[-22,.82],[-12,.87],[-4,.72],[11,.58],[17,.81]],
        [[-20,.18],[-6,.24],[6,.42],[15,.22],[29,.32]],
      ]) thread(g,line.map(([z,v])=>upper(z,v,side)),.97,gold);
    }
    cloth(g,80,3,(u,v)=>{
      const [z,x,r,,,y]=section(at(u)); return [s*x+(v*2-1)*r,y-7,z];
    },0x99582f);
    const heel = new T.BoxGeometry(42,6,47).translate(0,3,-16);
    piece(g,heel,0x60332b);
    for(const x of [-21,21]) for(const z of [-39.5,7.5]) samples.push(new T.Vector3(x,0,z));

    // 鞋头五瓣缠枝。用鞋楦弧度反求每根金线高度。
    function stitch(x:number,z:number):Point{
      const [,cx,r]=section(z), dx=x-cx;
      const v=Math.acos(Math.pow(Math.min(1,Math.abs(dx)/r),1/.81))/1.57;
      const [,y]=upper(z,v,1);
      return [s*x,y+.7,z];
    }
    for(let k=0;k<5;k++) {
      const a=tau*k/5;
      const petals = Array.from({length:15},(_,j)=>{
        const b=tau*j/15, h=7.5+7*cos(b), w=4.7*sin(b);
        return stitch(-6+h*cos(a)-w*sin(a),118+h*sin(a)+w*cos(a));
      });
      thread(g,petals,.88,k%2===0?gold:0xd88975,true);
    }
    bead(g,stitch(-6,118),[3.2,2.3,3.2],gold);
    thread(g,[[1,118],[10,119],[17,129],[12,138],[-1,141],[-5,147]].map(([x,z])=>stitch(x,z)),1.1,gold);
    thread(g,[[15,124],[20,120],[23,112],[20,108],[17,112]].map(([x,z])=>stitch(x,z)),.84,pearl);

    // 金线比鞋楦多出约 1 毫米。补上每个主方向的最外点，脚尖、后跟着地时仍取实物轮廓。
    for(const {pos} of batches.get(g)!.values()) {
      for (let axis=0;axis<3;axis++) for(const sign of [-1,1]) {
        let k=0;
        for(let j=3;j<pos.length;j+=3) if(sign*(pos[j+axis]-pos[k+axis])>0) k=j;
        samples.push(new T.Vector3().fromArray(pos,k));
      }
    }
    soles.push({...foot,world:new T.Matrix4(),samples});
  }
  function necklace(g:Group) {
    cloth(g,64,4,(u,v)=>{
      const a = tau*u;
      return [(37.5-1.4*v)*cos(a),17*v-8.5,(37.5-1.2*v)*sin(a)+v];
    },ink);
    loop(g,[0,-8.5,0],37.5,37.5,.96,gold);
    loop(g,[0,8.5,1],36,36.3,.96,gold);
    for(const s of [-1,1]) {
      const scroll:Point[]=[[2,-10,39],[8,-4,38],[7,4,38],[14,5,36],[20,0,32],[17,-3,34],[14,0,36]];
      thread(g,scroll.map(([x,y,z])=>[x*s,y,z]),1.44,gold);
      bead(g,[s*26,1,27],[1.8,2.2,1.8],pearl);
    }
    thread(g,[[0,9,39],[8,0,39],[0,-12,39],[-8,0,39]],1.5,gold,true);
    bead(g,[0,-1,40],[4,6,2.7],ice);
    bead(g,[0,-12,39],[2,2,2],gold);
  }
  function flower(g:Group,x:number,y:number,z:number) {
    for(let i=0;i<6;i++){
      const a = tau*i/6;
      bead(g,[x-9*sin(a),y+9*cos(a),z],[5,9,4],i%2 ? ice : white,a);
    }
    bead(g,[x,y,z-2],[6,6,5],gold);
    bead(g,[x,y,z-5],[4,4,4],jade);
  }
  function pin(g:Group) {
    bead(g,[0,1,14],[16,9,17],silver);
    for(const dy of [-5,5]){
      thread(g,[[-112,dy-4,24],[-40,dy*.45,4],[52,8,3],[117,25,21]],2.4,silver);
    }
    thread(g,[[111,23,20],[123,38,25],[142,31,28],[151,34,32],[143,24,32],[129,17,28],[127,26,26],[135,28,26]],2.3,ice);
    for(const s of [-1,1]) {
      const bow:Point[]=[[0,1,-4],[18,10,-6],[43,15,-3],[56,9,3],[49,-3,2],[28,-5,-1],[4,3,-3]];
      const path=new T.CatmullRomCurve3(bow.map(([x,y,z])=>new T.Vector3(x*s,y,z)));
      cloth(g,35,5,(u,v)=>{
        const p=path.getPoint(u);
        return [p.x,p.y+(v-.5)*(7+9*sin(Math.PI*u)),p.z-2*sin(v*Math.PI)];
      },pink);
    }
    flower(g,0,3,-11);
    flower(g,99,20,12);
    bead(g,[-115,-4,24],[5,5,5],ice);
  }
  const hangers: {g:Group; amplitude:number; phase:number; axis:number}[]=[];
  function hang(parent:Group,at:Point,amplitude:number,phase:number,axis:number) {
    const g=groupAt(parent,at);
    hangers.push({g,amplitude,phase,axis});
    return g;
  }
  function ribbon(g:Group,s:number){
    const tail=hang(g,[s*5,-4,-8],.08,s,0);
    const path=(u:number,v:number):Point=>[
      s*(44*u+17*sin(u*5.5)+v*(9-3*u)),
      -u*(s>0?118:165)+v*4,
      -13*sin(u*3)-12*u+4*sin(Math.PI*v),
    ];
    cloth(tail,30,5,(u,v)=>path(u,v*2-1),s>0?white:pink);
    for(const v of [-1,1])thread(tail,Array.from({length:24},(_,j)=>path(j/23,v)),.8,white);
  }
  function earring(g:Group,s:number){
    const top:Point=[s*84,23,-12];
    bead(g,top,[4,4,4],gold);
    thread(g,[top,[s*90,26,-4],[s*91,24,20],[s*88,18,40]],1,gold);
    const gem=hang(g,[s*88,18,40],.14,s,1);
    bead(g,[0,0,0],[3.4,3.4,3.4],ice);
    thread(gem,[[0,0,0],[0,-7,0],[0,-14,0]],.85,gold);
    bead(gem,[0,-9,0],[2.5,2,2.5],pearl);
    cloth(gem,20,15,(u,v)=>{
      const r=5.8*Math.pow(sin(Math.PI*v),.66)*(.48+.94*v);
      return [r*cos(u*tau),-10-v*21,r*sin(u*tau)];
    },jade,true);
    bead(gem,[-2,-21,4.3],[1,3.4,1.2],ice,-.25);
  }
  function cords(g:Group,s:number,wrist:boolean){
    const band=groupAt(g,[0,0,0]);
    if(wrist) band.rotation.z=-s*Math.PI/2;
    const rx=wrist?17:26.5, rz=wrist?24:34;
    for (const k of [-1,1])loop(band,[0,k*4,0],rx,rz,1.9,red,k*1.7);
    const knot=groupAt(band,[s*rx,0,0]);
    bead(knot,[0,0,0],[3.2,5,4],red);
    for(const k of [-1,1]){
      thread(knot,[[0,0,0],[s*4,-4,k*8],[s*6,-13,k*15],[s*4,-16,k*8],[s*2,-8,k*3],[0,0,0]],1.25,red);
      const end:Point=[s*5,-(k>0?29:23),k*8];
      thread(knot,[[0,0,0],[s*6,-12,k*4],end],1.18,red);
      bead(knot,end,[2.3,3,2.3],gold);
    }
  }
  function anklet(g:Group,s:number){
    loop(g,[0,0,0],25.7,32.5,.65,silver,2.6);
    for (let k=0;k<33;k++){
      const a=tau*k/33;
      bead(g,[25.7*cos(a),2.6*sin(a),32.5*sin(a)],[1.26,1.25,1.26],k%2?white:silver);
    }
    const bell=hang(g,[s*24,0,12],.17,s+1,1);
    thread(bell,[[0,0,0],[s*3,-6,0],[s*5,-13,0]],.9,silver);
    bead(bell,[s*3,-6,0],[1.9,1.9,1.9],pearl);
    bead(bell,[s*5,-14,0],[6.4,6.9,6.4],jade);
    loop(bell,[s*5,-14,0],6.3,6.3,.86,silver);
    bead(bell,[s*5,-20,0],[2,2,2],gold);
    bead(bell,[s*5,-15,6],[1,1,1],ink);
  }
  const neck=anchor("C_Neck","玄金锁云",0,1354,-25);
  const head=anchor("C_Head","碧水坠",0,1401,-23);
  const hair=anchor("C_Head","白玉灵簪",0,1487,-171);
  if(neck) necklace(neck.group);
  if(hair) pin(hair.group);
  const bracelets: Group[] = [], chains: Group[] = [], ties: Group[] = [];
  for(const s of [-1,1]){
    const side = s>0?"L_":"R_";
    const foot=anchor(side+"Foot","冰绡绣履",s*74,0,-33);
    if(foot) shoe(foot,s);
    const wrist=anchor(side+"LowerArm","绛丝手绳",s*502,1294,-25);
    if(wrist){cords(wrist.group,s,true); bracelets.push(wrist.group);}
    const leg=anchor(side+"LowerLeg","银铃链与朱绳",s*74,129,-35);
    if(leg){
      const ribbon=groupAt(leg.group,[0,0,0]);
      cords(ribbon,s,false); ties.push(ribbon);
      if(s===1&&!root.getObjectByName("BellAnklet_L")){
        const chain=groupAt(leg.group,[0,15,-2]);
        anklet(chain,s); chains.push(chain);
      }
    }
    if(head) earring(head.group,s);
    if(hair) ribbon(hair.group,s);
  }
  for(const [g,map] of batches)for(const [mat,b] of map){
    const geo = new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(b.pos,3));
    geo.setAttribute("normal",new T.Float32BufferAttribute(b.norm,3));
    geo.setAttribute("color",new T.Float32BufferAttribute(b.col,3));
    geo.setIndex(b.index);
    const mesh = new T.Mesh(geo,mat);
    mesh.name = g.name || "云汐 · 细饰";
    mesh.castShadow=true; mesh.receiveShadow=true;
    g.add(mesh);
  }
  batches.clear();
  return (time: number, dt: number, wear: XianxiaWear) => {
    const showShoes=on(wear.shoes), showChain=on(wear.hosiery), showJewels=on(wear.accessory);
    layer.visible=showShoes||showChain||showJewels;
    if(!layer.visible)return;
    for(const {group,bone,offset} of anchors){
      group.matrix.multiplyMatrices(bone.matrixWorld,offset);
      group.matrixWorldNeedsUpdate=true;
    }
    if(neck) neck.group.visible=showJewels && wear.accessory!=="half";
    if(hair) hair.group.visible=showJewels;
    if(head) head.group.visible=showJewels;
    for(const g of bracelets)g.visible=showJewels;
    for(const g of ties)g.visible=showShoes && wear.shoes!=="half";
    for(const g of chains)g.visible=showChain;
    for(const foot of soles)foot.group.visible=showShoes;
    const mix = 1-Math.exp(-14*Math.min(.12,dt));
    for(const {g,amplitude,phase,axis} of hangers) {
      const a=amplitude*(sin(2.9*time+phase)+.28*sin(4.3*time+phase));
      const key=axis?"x":"z";
      g.rotation[key]+=(a-g.rotation[key])*mix;
    }
  };
}
