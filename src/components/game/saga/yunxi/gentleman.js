const bootStyles=['长靴','胡桃骑靴','黑革便靴','铜扣军靴','墨蓝翘头靴']
// 男角原发独立绑定在头骨上；附加发束与原发使用完全相同的局部坐标系。
export function gentleman(T,root){
 const hair=root.getObjectByName('dollhair'),boot=root.getObjectByName('outfitboots'),head=root.getObjectByName('dollhead'),eyes=root.getObjectByName('dolleye')
 const group=new T.Group();group.name='V43_MensCut'
 hair.updateMatrix();group.matrix.copy(hair.matrix);group.matrixAutoUpdate=false;hair.parent.add(group)
 const lids=new T.Group();lids.name='V43_Eyelids';group.add(lids)
 const styles=new T.Group();styles.name='V43_StyledLocks';group.add(styles)
 const v=(...a)=>new T.Vector3(...a),tau=Math.PI*2
 const hairColors=[.87,1.13,.68].map(()=>new T.MeshStandardMaterial({roughness:.7,side:T.DoubleSide}))
 const cord=new T.MeshStandardMaterial({color:0x9b6937,metalness:.48,roughness:.38})
 const lash=new T.MeshBasicMaterial({color:0x352726}),skin=new T.MeshStandardMaterial({roughness:.91,side:T.DoubleSide})
 function sweep(group,path,r,mat,taper=.83,width=1){
 const n=22,m=9,line=new T.CatmullRomCurve3(path.map(p=>v(...p))),geo=new T.TubeGeometry(line,n,r,m,false),p=geo.attributes.position
 for(let i=0;i<=n;i++){
 const mid=line.getPointAt(i/n),s=(1-taper*(i/n)**2)
 for(let k=0;k<=m;k++){
 const j=i*(m+1)+k
 p.setXYZ(j,mid.x+(p.getX(j)-mid.x)*s*width,mid.y+(p.getY(j)-mid.y)*s,mid.z+(p.getZ(j)-mid.z)*s)
 }}
 geo.computeVertexNormals()
 const o=new T.Mesh(geo,mat);o.name='V43_MenLock_'+group.children.length;group.add(o);return o
 }
 for(const d of [-1,1]){
 const arc=[[.013*d,1.696,.078],[.023*d,1.694,.0812],[.034*d,1.693,.081],[.044*d,1.695,.074],[.050*d,1.697,.067]]
 sweep(lids,arc,.00117,lash,.34)
 const lid=new T.Mesh(new T.SphereGeometry(1,20,12),skin)
 lid.scale.set(.019,.0083,.0067);lid.position.set(.032*d,1.697,.0731);lid.rotation.y=.19*d;lids.add(lid)
 }
 const origin=hair.geometry.attributes.position.array.slice(),foot=boot.geometry.attributes.position.array.slice()
 const originalEyes=eyes.visible
 let style=-1,shoe=-1,tint='',closed=false
 function build(k){
 while(styles.children.length){const o=styles.children[0];styles.remove(o);o.geometry.dispose()}
 const a=hair.geometry.attributes.position
 a.array.set(origin)
 for(let i=0;i<a.count;i++){
 let x=a.getX(i),y=a.getY(i),z=a.getZ(i),h=Math.max(0,Math.min(1,(y-1.753)/.08))
 if(k===1){y-=.019*h;z-=.008*h;x*=.96}
 if(k===2){x+=h*.017;y+=.017*h;z+=.014*h}
 if(k===3||k===4){z-=.018*h;x*=1.028}
 if(k===5){x-=.017*h;y+=.014*h;z+=.008*h}
 a.setXYZ(i,x,y,z)
 }
 a.needsUpdate=true;hair.geometry.computeVertexNormals()
 if(k===2||k===5){
 for(let i=-5;i<=5;i++){
 const x=i*.0125,y=1.828-.017*Math.abs(i)/5
 const s=k===2?1:-1
 sweep(styles,[[x,1.802,-.042],[x*.97+.021*s,y,-.012],[x*.88+.026*s,y+.007,.046],[x*.76+.031*s,1.795-.024*Math.cos(i*.46),.075],[x*.8+.024*s,1.747+.027*Math.abs(i)/5,.081]],.011,hairColors[(i+6)%3],.97)
 }}
 if(k===3){
 for(let i=0;i<10;i++){
 const a=i*tau/10,u=Math.cos(a),q=Math.sin(a)
 sweep(styles,[[.012*u,1.774,-.084],[.025*u,1.763,-.141+q*.01],[.042*u,1.683,-.181+.03*q],[.045*u+.023,1.575,-.165+.035*q],[.055*u+.04,1.461-.024*q,-.182+.02*q]],.017,hairColors[i%3],.91)
 }
 const ring=new T.Mesh(new T.TorusGeometry(.037,.007,8,28),cord);ring.position.set(0,1.757,-.138);styles.add(ring)
 }
 if(k===4||k===5){
 for(let i=0;i<18;i++){
 const a=(i/17-.5)*Math.PI*1.10,d=Math.sin(a),q=Math.cos(a),z=-.114*q-.018
 const end=k===4?1.473+.054*Math.sin(i*4):1.622+.026*Math.cos(i*3)
 sweep(styles,[[.062*d,1.782,z*.56],[.082*d,1.729,z*.87],[.088*d,1.659,z],[.095*d,(end+1.635)/2,z-.014],[.10*d,end,z-.028]],.019,hairColors[i%3],.96)
 }}
 }
 function update(c,p){
 const id=p.maleHair||0
 if(style!==id){build(id);style=id}
 if(p.hairColor!==tint){tint=p.hairColor;hairColors.forEach((m,i)=>m.color.set(tint||'#aaa59c').multiplyScalar([.82,1.16,.66][i]))}
 styles.visible=!c.set.accessory||c.states.accessory==='off'
 const k=Math.max(0,bootStyles.indexOf(c.set.shoes))
 if(shoe!==k){
 const a=boot.geometry.attributes.position;a.array.set(foot);shoe=k
 for(let i=0;k&&i<a.count;i++){
 let x=a.getX(i),y=a.getY(i),z=a.getZ(i),toe=Math.max(0,Math.min(1,(z-.052)/.12))
 const base=.107*Math.sign(x),rim=Math.max(0,Math.min(1,(y-.32)/.10)),wide=[0,.048,-.016,.115,.024][k]
 x+=(x-base)*wide*rim
 y+=rim*[0,.016,-.008,.026,.006][k]+toe*toe*[0,.003,.009,.005,.017][k]
 z+=toe*[0,.012,.004,.016,.019][k]
 a.setXYZ(i,x,y,z)
 }
 a.needsUpdate=true;boot.geometry.computeVertexNormals()
 }
 const sleep=!c.duo&&['bed','sideBed','nap'].includes(c.pose)
 lids.visible=sleep
 if(sleep||closed){eyes.visible=sleep?false:originalEyes;closed=sleep}
 if(sleep){
 const col=new T.Color(p.skin||'#ffe5d7'),b=new T.Color('#ffe5d7'),l=2**(p.light/70)
 skin.color.setRGB(.34*col.r/b.r*l*(1+p.warmth/190),.157*col.g/b.g*l,.085*col.b/b.b*l*(1-p.warmth/135))
 }
 }
 return {update,lids,styles}
}
