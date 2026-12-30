import {gentleman} from './gentleman'
// 只改变本角色的原始顶点和材质参数。每次改造型都从绑定姿态重算，保留形态键、骨骼和换装状态。

const clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>{x=clamp(x);return x*x*(3-2*x)}
export function identity(T,root,female){
 const defaults={},head=root.getObjectByName('J_Bip_C_Head'),locks=[],features=[],channels=[],clip=root.getObjectByName('ClawClip')
 const hairGroup=new T.Group(),hairPiece=new T.MeshBasicMaterial(),glint=new T.MeshBasicMaterial(),strand=new T.MeshBasicMaterial()
 const brass=new T.MeshStandardMaterial({color:0xe6b870,metalness:.42,roughness:.4}),tie=new T.MeshStandardMaterial({color:0x973c41,roughness:.61}),pearl=new T.MeshStandardMaterial({color:0xf4e4c7,roughness:.38})
 const scales=[hairPiece,strand,glint]
 const accessory=clip?.visible
 let previous='',now=defaults,parts=[],lastColor='',time=0
 function shader(m,channel){
 // 调色放在已有纹理、阴影和法线之后，色相变化保留细节，关掉时为恒等变换。
 const mat=m.material
 const old=mat.onBeforeCompile,oldKey=mat.customProgramCacheKey()
 const tone={value:new T.Vector3(1,1,1)},amount={value:0}
 mat.customProgramCacheKey=()=>oldKey+'/wardrobe43/'+channel
 mat.onBeforeCompile=function(s,r){
 old.call(this,s,r)
 // 先染皮肤，再由各宿主把织物、纹样和湿痕叠上去。
 if(channel==='skin'){
   s.uniforms.profileTone=tone
   s.fragmentShader='uniform vec3 profileTone;\n'+s.fragmentShader.replace('#include <color_fragment>','diffuseColor.rgb*=profileTone;\n#include <color_fragment>')
   return
 }
 const code=
 channel==='eyes'?'float pv=dot(outgoingLight,vec3(.3,.59,.11));outgoingLight=mix(outgoingLight,profileTone*(.035+2.9*pv)+vec3(.33)*smoothstep(.45,.9,pv),profileAmount);':
 channel==='hair'?'float pv=dot(outgoingLight,vec3(.3,.59,.11));outgoingLight=mix(outgoingLight,profileTone*(.18+1.47*pv)+vec3(.033)*pow(pv,4.),profileAmount);':
 'float pv=dot(outgoingLight,vec3(.3,.59,.11));outgoingLight=mix(outgoingLight,profileTone*min(3.25,4.1*pv+.055)+vec3(.32)*smoothstep(.31,.74,pv),profileAmount);'
 s.uniforms.profileTone=tone;s.uniforms.profileAmount=amount
 s.fragmentShader='uniform vec3 profileTone;uniform float profileAmount;\n'+s.fragmentShader.replace('#include <opaque_fragment>',code+'\n#include <opaque_fragment>')
 }
 mat.needsUpdate=true;channels.push({tone,amount,channel,m})
 }
 const handled=new Map()
 root.traverse(m=>{
 if(!m.isMesh||!m.material||Array.isArray(m.material))return
 const n=m.name,s=m.material.name||''
 if(female&&/^Face_/.test(n))features.push({m,base:m.geometry.attributes.position.array.slice()})
 if(female&&/^Hair001_/.test(n)){
 const g=m.geometry,a=g.attributes
 locks.push({m,base:a.position.array.slice(),index:a.skinIndex.array.slice(),weights:a.skinWeight.array.slice(),normals:a.normal.array.slice(),front:n.endsWith('_1')})
 }
 let c=female?(/_SKIN/.test(s)||n==='AnusRosette'?'skin':/EyeIris/.test(s)?'eyes':/_HAIR|FaceBrow/.test(s)?'hair':''):
 (/^doll(head|body)$/.test(n)?'skin':/^doll(hair|eyebrows)/.test(n)?'hair':n==='dolleye'?'eyes':/outfitboots/.test(n)?'boots':/outfit(legs|belt|kneepads)/.test(n)?'trousers':/^outfit/.test(n)?'coat':'')
 if(!c)return
 if(handled.has(m.material)){
 if(handled.get(m.material)===c)return
 m.material=m.material.clone()
 }
 handled.set(m.material,c);shader(m,c)
 })
 const man=female?null:gentleman(T,root)
 if(head){
 const body=root.getObjectByName('Body_(merged)'),sk=body.skeleton
 hairGroup.name='V43_Coiffure';hairGroup.matrixAutoUpdate=false
 hairGroup.matrix.copy(sk.boneInverses[sk.bones.indexOf(head)]).multiply(body.bindMatrix)
 head.add(hairGroup)
 }
 function attach(g,p,mat,angle=0){
 const o=new T.Mesh(g,mat);o.position.set(...p);o.rotation.z=angle;o.name='V43_HairDetail'
 hairGroup.add(o);parts.push(o);return o
 }
 function bead(p,size,mat,angle=0){
 const o=attach(new T.SphereGeometry(1,25,15),p,mat,angle);o.scale.set(...size);return o
 }
 function cord(points,radius,mat,taper=.03){
 const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
 const n=32,m=9,g=new T.TubeGeometry(path,n,radius,m,false),a=g.attributes.position
 for(let i=0;i<=n;i++){
 const mid=path.getPointAt(i/n)
 const k=1-taper*(i/n)**2
 for(let j=0;j<=m;j++){
 const h=i*(m+1)+j
 a.setXYZ(h,mid.x+(a.getX(h)-mid.x)*k,mid.y+(a.getY(h)-mid.y)*k,mid.z+(a.getZ(h)-mid.z)*k)
 }}
 g.computeVertexNormals();return attach(g,[0,0,0],mat)
 }
 function bun(x,y,z,r,d){
 bead([x,y,z],[r,r*.89,r*.95],hairPiece,-.4*d)
 for(let j=0;j<8;j++){
 const a=[]
 for(let k=0;k<=12;k++){
 const phi=(k/12-.5)*2.95,theta=j*.78+phi*.83
 a.push([x+r*Math.cos(phi)*Math.cos(theta),y+r*.89*Math.sin(phi),z+r*.95*Math.cos(phi)*Math.sin(theta)])
 }
 cord(a,r*.076,j%2?strand:glint)
 }
 bead([x,y-r*.61,z],[r*.82,.009,r*.83],brass,.3*d)
 bead([x+d*r*.8,y+.011,z+r*.39],[.012,.012,.012],pearl)
 }
 function style(id){
 for(const part of parts){hairGroup.remove(part);part.geometry.dispose()}parts=[]
 if(clip&&!id)clip.visible=!!accessory
 if(id===2){
 bun(0,1.614,-.082,.063,1)
 cord([[-.092,1.567,-.090],[0,1.595,-.076],[.115,1.630,-.075]],.0035,brass)
 for(let i=0;i<3;i++)bead([.103+i*.007,1.622-.011*i,-.072],[.008,.009,.008],i===1?tie:pearl)
 }
 if(id===4){
 for(const s of [-1,1]){
 bun(.097*s,1.574,-.042,.051,s)
 cord([[.112*s,1.564,-.004],[.129*s,1.508,-.012],[.115*s,1.444,.012]],.005,tie,.7)
 bead([.115*s,1.444,.012],[.006,.009,.006],brass)
 }}
 if(id===3){
 const path=new T.CatmullRomCurve3([[.068,1.503,-.084],[.111,1.431,-.047],[.125,1.368,.025],[.13,1.301,.104],[.135,1.238,.165],[.114,1.145,.162]].map(p=>new T.Vector3(...p)))
 const frames=path.computeFrenetFrames(38,false)
 for(let j=0;j<3;j++){
 const a=[]
 for(let i=0;i<=38;i++){
 const t=i/38,theta=t*22+Math.PI*2*j/3
 const p=path.getPointAt(t),r=.016*(1-.54*t)
 p.addScaledVector(frames.normals[i],r*Math.cos(theta)).addScaledVector(frames.binormals[i],r*Math.sin(theta))
 a.push(p.toArray())
 }
 cord(a,.015,scales[j],.47)
 }
 bead([.114,1.149,.162],[.022,.011,.021],brass,-.2)
 cord([[.114,1.144,.162],[.118,1.119,.156],[.15,1.072,.157]],.018,hairPiece,.94)
 }
 if(id===6){
 bead([0,1.568,-.140],[.038,.043,.042],brass)
 for(let j=0;j<12;j++){
 const k=(j-5.5)/5.5,l=Math.sin(j*2.4)
 cord([[k*.02,1.575,-.126],[.052*k,1.60+.012*l,-.20],[.065*k+.043,1.516,-.241+l*.03],[.118+.064*k,1.337,-.238+.042*l],[.187+.044*k,1.205+l*.06,-.189]],.022,scales[j%3],.95)
 }}
 if(id===1||id===5){
 const x=id===1?-.091:.098,y=id===1?1.505:1.489,z=.052
 for(let k=0;k<2;k++)cord([[x,y+k*.011,z],[x*.87,y+.013+k*.011,z+.018]],.0027,id===1?brass:pearl)
 }
 }
 function sculpt(id,jaw,gaze){
 for(const {m,base} of features){
 const p=m.geometry.attributes.position
 for(let i=0;i<p.count;i++){
 const x=base[i*3],y=base[i*3+1],z=base[i*3+2]
 const w=ease((1.49-y)/.099)*ease((z+.027)/.049)
 const eyes=ease((y-1.397)/.039)*ease((1.542-y)/.068)*ease((z-.004)/.034)
 p.setXYZ(i,x*(1-jaw*.128*w+gaze*.042*eyes),y-jaw*.008*w+(y-1.454)*eyes*gaze*.165+.004*eyes*gaze*(Math.abs(x)/.05-.52),z)
 }
 p.needsUpdate=true
 }
 for(const {m,base,index,weights,normals,front} of locks){
 const a=m.geometry.attributes,p=a.position,J=a.skinIndex,W=a.skinWeight
 const bone=m.skeleton.bones.indexOf(head)
 J.array.set(index);W.array.set(weights);a.normal.array.set(normals);p.array.set(base)
 if(id)for(let i=0;i<p.count;i++){
 let x=base[i*3],y=base[i*3+1],z=base[i*3+2]
 const u=Math.abs(x),s=Math.sign(x),low=Math.max(0,1.465-y)
 if(front){
 const k=ease((1.566-y)/.108)
 const rise=[0,.006,.031,.016,.004,.027,.022][id]
 y+=rise*k*(1-.58*u/.098)
 x+=k*([0,.008,-.016,.018,0,.015,-.012][id])*(1-ease(u/.102))
 z+=k*.002
 }else if(id===5){
 const w=ease(low/.21)
 x=x*(1+.52*w)+.021*w*Math.sin(y*29+.1*s)
 z+=.013*w*Math.cos(y*33);y-=.072*w*ease((1.24-y)/.22)
 }else{
 const bob=id===1,stop=bob?.133:id===4?.103:.080
 const amt=ease((1.47-y)/.17)
 if(low>0){
 y=1.465-stop*Math.tanh(low/stop)+(bob?.015:.006)*Math.sin(x*36)*amt
 x=x*(1-amt*(bob?.10:.43))
 if(z>0)z=z*(1-.87*amt)+.005*amt
 else z+=Math.min(.068,Math.max(0,-z-.083))*amt*(bob?.08:.42)
 }
 if(!bob&&z<-.092)z+=(-.092-z)*.28
 if(bob)x*=1+.086*ease((1.54-y)/.104)
 if(bone>=0){J.setXYZW(i,bone,0,0,0);W.setXYZW(i,1,0,0,0)}
 }
 p.setXYZ(i,x,y,z)
 }
 p.needsUpdate=true;J.needsUpdate=true;W.needsUpdate=true
 if(id)m.geometry.computeVertexNormals()
 else a.normal.needsUpdate=true
 }
 style(id)
 }
 function update(c,dt){
 const a=c.custom
 man?.update(c,a)
 const sig=[a.hair,a.jaw,a.gaze].join('/')
 if(head&&sig!==previous){sculpt(a.hair,a.jaw,a.gaze);previous=sig}
 if(clip&&a.hair)clip.visible=false
 hairGroup.visible=!!a.hair
 time+=dt
 if(a.hair===3||a.hair===6){
 const offset=Math.sin(time*1.88)*.002
 for(const o of parts)if(o.geometry.type==='TubeGeometry')o.position.x=offset
 }
 if(a.hairColor!==lastColor){
 const color=new T.Color(a.hairColor||'#e6a9bd')
 scales.forEach((m,i)=>m.color.copy(color).multiplyScalar([1.08,.76,1.35][i]));lastColor=a.hairColor
 }
 for(const {channel,tone,amount} of channels){
 if(channel==='skin'){
 const t=new T.Color(a.skin||'#ffe5d7'),base=new T.Color('#ffe5d7'),l=2**(a.light/70),h=a.warmth/190
 tone.value.set(l*t.r/base.r*(1+h),l*t.g/base.g,l*t.b/base.b*(1-h*1.42))
 }else{
 const str=channel==='hair'?a.hairColor:a[channel]
 amount.value=str?1:0
 if(str){const color=new T.Color(str);tone.value.set(color.r,color.g,color.b)}
 }
 }
 now=a
 }
 return {man,update,channels,get current(){return now},get added(){return parts.length}}
}
