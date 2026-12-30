// Bake two height fields into a single texture. Slanted sunlight in RG, top-down
// ambient occlusion in BA. Reuse them for orbit, dragging and marble playback.
const lightSize=1536,lightSpan=48;
let lightBase,lightImage,lightTexture;
function castSurface(a,pixels){
 const n=lightSize,k=n/lightSpan;
 for(let i=0;i<a.length;i+=27){
  const z0=a[i+2],z1=a[i+11],z2=a[i+20];
  if(Math.max(z0,z1,z2)>10||Math.min(z0,z1,z2)<-9)continue;
  for(let pass=0;pass<=2;pass+=2){
   const dx=pass?0:.472,dy=pass?0:.302;
   const x=(a[i]+dx*z0+24)*k-.5,y=(a[i+1]+dy*z0+24)*k-.5;
   const x1=(a[i+9]+dx*z1+24)*k-.5,y1=(a[i+10]+dy*z1+24)*k-.5;
   const x2=(a[i+18]+dx*z2+24)*k-.5,y2=(a[i+19]+dy*z2+24)*k-.5;
   const xmin=Math.max(0,Math.ceil(Math.min(x,x1,x2))),xmax=Math.min(n-1,Math.floor(Math.max(x,x1,x2)));
   const ymin=Math.max(0,Math.ceil(Math.min(y,y1,y2))),ymax=Math.min(n-1,Math.floor(Math.max(y,y1,y2)));
   if(xmin>xmax||ymin>ymax)continue;
   const det=(x1-x)*(y2-y)-(x2-x)*(y1-y);if(Math.abs(det)<1e-7)continue;
   const xstep=(y2-y)/det,ystep=(x-x2)/det,xstep2=(y-y1)/det,ystep2=(x1-x)/det;
   for(let row=ymin;row<=ymax;row++){
    let s=(row-y)*ystep+(xmin-x)*xstep,t=(row-y)*ystep2+(xmin-x)*xstep2;
    for(let col=xmin,j=(row*n+xmin)*4+pass;col<=xmax;col++,s+=xstep,t+=xstep2,j+=4){
     if(s<-.000001||t<-.000001||s+t>1.000001)continue;
     const depth=Math.round((10+z0+s*(z1-z0)+t*(z2-z0))*3000);
     if(depth>(pixels[j]<<8)+pixels[j+1]){pixels[j]=depth>>8;pixels[j+1]=depth&255}
    }
   }
  }
 }
}
function prepareLighting(world){
 if(!gl.createTexture||typeof ROOM_WORLD==='undefined')return;
 lightBase=new Uint8Array(lightSize*lightSize*4);
 castSurface(world,lightBase);
 for(const key of ['back','table'])if(ROOM_WORLD[key])castSurface(unpack(ROOM_WORLD[key]),lightBase);
 lightImage=new Uint8Array(lightBase.length);
 lightTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,lightTexture);
 for(const field of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER])gl.texParameteri(gl.TEXTURE_2D,field,gl.NEAREST);
 for(const field of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,field,gl.CLAMP_TO_EDGE);
 gl.uniform1i(gl.getUniformLocation(program,'uHeights'),0)
}
function updateLighting(data){
 if(!lightTexture||hover)return;
 lightImage.set(lightBase);castSurface(data,lightImage);
 gl.bindTexture(gl.TEXTURE_2D,lightTexture);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,lightSize,lightSize,0,gl.RGBA,gl.UNSIGNED_BYTE,lightImage)
}
const studioFragment=`
precision highp float;
uniform float uRoomTable;
uniform sampler2D uHeights;
uniform vec3 uForward;
varying vec3 vN,vC,vP;
float boxDist(vec2 p,vec2 center,vec2 halfsize){return length(max(abs(p-center)-halfsize,vec2(0.0)));}
float unpackD(vec2 v){return dot(v,vec2(65280.,255.))/3000.-10.;}
float lightDepth(vec2 uv){return unpackD(texture2D(uHeights,uv).rg);}
float overhead(vec2 uv){return unpackD(texture2D(uHeights,uv).ba);}
float occlusion(vec3 pos,vec3 normal,float sun){
 vec2 slant=vec2(.472,.302);
 vec3 pp=pos+normal*.038;
 vec2 uv=(pp.xy+slant*pp.z)/48.+.5;
 vec2 top=pp.xy/48.+.5;
 if(max(abs(pos.x),abs(pos.y))>23.0 || pos.z>9.)return 1.;
 float center=lightDepth(uv)-pp.z;
 float spread=clamp(.067+.041*max(0.,center),.075,.32);
 float shade=0.;
 float ambient=0.;
 vec2 tap=vec2(.98,.19);
 for(int i=0;i<12;i++){
   float t=(float(i)+.5)/12.;
   float r=spread*sqrt(t);
   float gap=lightDepth(uv+tap*r/48.)-pp.z;
   float bias=.025+r*(1.0-sun)*2.3;
   shade+=smoothstep(bias,bias+.048,gap);
   float hit=overhead(top+tap*(.053+.36*t)/48.)-pp.z;
   ambient+=smoothstep(.037+t*.04,.17+t*.21,hit);
   tap=mat2(-.737369,.67549,-.67549,-.737369)*tap;
 }
 return 1.-(shade*(.075+.204*sun)+ambient*(.055+.11*max(0.,normal.z)))/12.;
}
uniform vec3 uLamps;
uniform vec2 uTray;uniform float uBoxWidth;
float lantern(vec2 pos,float w,float h){
 float cap=max(pos.y-(h-w),0.);
 float d=max(length(vec2(pos.x,cap))-w,-pos.y);
 return 1.-smoothstep(-.016,.016,d);
}
vec3 lightTower(vec3 c,vec3 pos,float radius,float level){
 if(abs(pos.x)>1.03||pos.y>-.47||pos.y< -1.1)return c;
 vec2 uv=vec2(pos.x,pos.z+1.24);
 uv.x=abs(uv.x);
 float ix=step(.2,uv.x);
 uv.x-=ix*.4;
 uv.y-=ix*.025;
 float edge=lantern(uv,.148,.59-ix*.07);
 float pane=lantern(uv-vec2(0.,.034),.111,.515-ix*.07);
 float halo=exp(-10.*dot(uv-vec2(0.,.25),uv-vec2(0.,.25)));
 c=mix(c,vec3(.69,.39,.14),edge*.88);
 c=mix(c,mix(vec3(.43,.27,.17),mix(vec3(1.,.65,.18),vec3(1.,1.,.82),level),min(level*3.6,1.)),pane);
 return c+vec3(.28,.19,.04)*halo*level;
}

void main(){
 vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;
 vec3 l=normalize(vec3(-.472,-.302,1.0));
 float sun=max(dot(n,l),0.0);
 bool room=uRoomTable>1.5&&uRoomTable<2.5;
 bool table=uRoomTable>.5&&uRoomTable<1.5;
 bool marble=uRoomTable>2.5;
 float light=.665+.048*max(n.z,0.)+.32*sun+.066*max(-n.y,0.)+.035*max(n.x,0.);
 vec3 c=vC*light+vec3(.041,.032,.025);
 float occ=occlusion(vP,n,sun);
 c*=mix(vec3(occ),vec3(occ*.88+.12,occ*.91+.09,occ*.81+.19),.45);
 if(table&&n.z>.65&&abs(vP.z+.55)<.075){
  float x=vP.x,y=vP.y;
  float wave=y*18.6+sin(x*.76+y*.36)*1.44+sin(x*2.19+y*.6)*.37;
  float grain=sin(wave)*.008+sin(wave*.326)*.011+sin(wave*2.347)*.005;
  float board=max(0.,length((vP.xy-vec2(0.,.875))/vec2(11.289,8.4448)/(uBoxWidth>10.?1.09:1.))-1.)*9.;
  float tray=boxDist(vec2(dot(vP.xy,uTray),dot(vP.xy,vec2(-uTray.y,uTray.x))),vec2(0.,uBoxWidth>10.?-13.73:-11.265),vec2(uBoxWidth,uBoxWidth>10.?3.92:1.945));
  float shade=.125*exp(-board*4.)+.1*exp(-tray*5.);
  
  float patch=x+.56*y;
  float daylight=1.-smoothstep(4.,10.,abs(patch+3.));
  float mullion=1.-smoothstep(.16,.82,abs(mod(patch+1.6,5.8)-2.9));
  c=c*(1.-shade)+vec3(grain,grain*.86,grain*.66);
  c+=vec3(.048,.046,.038)*daylight*(1.-mullion*.72);
  c*=1.-.041*smoothstep(7.8,15.,abs(x));
  
 }
 if(room){
  if(vP.z< -8.1){
   float rug=boxDist(vP.xy,vec2(0.,-1.),vec2(12.2,10.));
   c*=1.-.11*exp(-rug*.49);
  }
  c=mix(c,vec3(.977,.943,.889),.24);
  if(abs(vP.y-16.3)<.27&&vP.z> -9.0&&abs(vP.x)<8.79){
    float glow=smoothstep(1.,11.,vP.z+6.);
    c=mix(vec3(.998,.966,.877),vec3(.78,.903,.947),glow);
    float ridge=-2.0+sin(vP.x*.93)*.8+.63*cos(vP.x*2.04);
    c=mix(c,vec3(.796,.87,.716),.51*(1.-smoothstep(ridge-.14,ridge+.19,vP.z)));
   }
 }else if(!marble&&!table){
  float vein=sin(vP.x*14.+sin(vP.y*2.4+vP.x)+vP.z*2.)*.007;
  c+=vein+.011*max(n.z,0.);
 }
 if(marble){
  float spec=pow(max(0.,dot(n,normalize(uForward+l))),28.);
  c=c*1.065+vec3(.62,.60,.54)*spec+.09*pow(1.-max(dot(n,uForward),0.),2.);
 }
 if(!table&&!room&&!marble&&vP.y>3.98&&vP.z>1.19){
  if(vP.z>2.9){
   c=lightTower(c,vP-vec3(-6.55,5.02,4.60),.84,uLamps.x);
   c=lightTower(c,vP-vec3(2.4,5.22,5.25),.94,uLamps.y);
   c=lightTower(c,vP-vec3(6.55,5.02,4.45),.84,uLamps.z);
  }else if(vC.r<.60&&vP.y<5.01&&vP.z<2.82){
   float a=vP.x< -2.5?uLamps.x:vP.x>3.4?uLamps.z:uLamps.y;
   c=mix(c,vec3(1.,.84,.36),min(1.,a*1.36));
  }
 }
 gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

const $=s=>document.querySelector(s),canvas=$('#scene'),overlay=$('#overlay'),oc=overlay.getContext('2d');
const TYPES={rest:{name:'休止',color:[.91,.79,.57],css:'#dec395',hits:[]},rhythm:{name:'节奏',color:[.76,.39,.28],css:'#ce8c6d',hits:[.16,.52,.72,.86]},pitch:{name:'音高',color:[.88,.65,.27],css:'#e1b862',hits:[.12,.3,.48,.66,.84]},curve:{name:'延音',color:[.35,.52,.58],css:'#86aab4',hits:[.26,.76]},ramp:{name:'速度',color:[.67,.48,.54],css:'#a37582',hits:[.25,.65]}},MATS=[['wood','木',[.69,.42,.21]],['metal','金属',[.65,.72,.70]],['cork','软木',[.69,.53,.34]],['acrylic','亚克力',[.37,.72,.52]]],SCALE=[261.63,293.66,329.63,392,440];
const VOICE_NAMES=['高音','低音','中音'],VOICE_COLOR=['#a6703d','#6c7953','#527e8b'],midiHz=n=>440*Math.pow(2,(n-69)/12);
const LEN=1.7,WIDTH=.72,GROUND=.23,TAU=Math.PI*2,MAX_PIECES=80,ISO_AZ=0,ISO_ELEV=.494,CAMERA_DISTANCE=54;let pieces=[],balls=[],selected=null,pending=null,pendingVariant=null,forceNew=false,nextId=1,nextBall=1,az=ISO_AZ,elev=ISO_ELEV,zoom=1,orbit=false,perspective=false,playing=false,frame=0,lastTime=0,drag=null,hover=null,preset='mint',audio=null,master=null,voices=new Set(),toastTimer=0,geometryDirty=true;
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),norm=a=>{let d=Math.hypot(...a)||1;return a.map(x=>x/d)},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),snapGrid=x=>Math.round(x*4)/4,angle=d=>((d%4)+4)%4,dist=(a,b)=>Math.hypot(...sub(a,b));
const lengthOf=p=>p.kind==='rest'?(p.length??LEN):LEN,dropOf=p=>p.kind==='spring'?p.drop||0:p.kind==='ramp'?(p.drop??.85):0,restLevelOf=p=>p.restLevel??clamp(Math.round(lengthOf(p)/.85)-1,0,2),speedLevelOf=p=>p.speedLevel??(dropOf(p)<.70?0:dropOf(p)<1.0?1:2);
function local(kind,t,p={kind}){if(kind==='bend'){let a=t*Math.PI/2;return[LEN*Math.sin(a),LEN*(1-Math.cos(a)),0]}return[lengthOf(p)*t,0,-dropOf(p)*t]}
function rotate(p,r){let a=angle(r)*Math.PI/2;return[p[0]*Math.cos(a)-p[1]*Math.sin(a),p[0]*Math.sin(a)+p[1]*Math.cos(a),p[2]]}
function point(p,t,h=0){let q=rotate(local(p.kind,t,p),p.rot);return[p.x+q[0],p.y+q[1],p.z+q[2]+h]}
function port(p,end){return{pos:point(p,end?1:0),dir:angle(p.rot+(end&&p.kind==='bend'?1:0))}}
function starts(){let s=pieces.filter(p=>!pieces.some(q=>linked(q,p)));return s.length?s:pieces.slice(0,1)}
function routeVoice(p){if(!p)return null;let cur=p,seen=new Set();while(!seen.has(cur.id)){seen.add(cur.id);const prev=pieces.find(q=>linked(q,cur));if(!prev)break;cur=prev}return cur.voice??p.voice??null}
function floorAt(x,y){if(preset==='empty'&&(y<.85||(x>=-6&&x<=-4&&y>=2&&y<=4.68&&!(x>=-4.29&&y>=3.61&&y<=4.56))||(x>=4.4&&x<=6.93&&y>=.86&&y<=3.30)))return GROUND;if(x>=-6.00&&x<=-4.00&&y>=2.0&&y<=4.68)return 3.30;if(x>=4.40&&x<=6.93&&y>=.86&&y<=3.30)return 3.30;if(x>=-3.45&&x<=-1.60&&y>=-2.14&&y<=-.61)return 2.45;if(x>=-.94&&x<=.94&&y>=3.35&&y<=4.65)return 1.50;if(x>=2.98&&x<=5.38&&y>=3.48&&y<=4.68)return 2.0;if(x>=-4.29&&x<=-2.05&&y>=3.61&&y<=4.56)return 1.99;return GROUND}
const rect=(x1,y1,x2,y2)=>[[x1,y1],[x2,y1],[x2,y2],[x1,y2]],ring=(x,y,r)=>Array.from({length:16},(_,i)=>[x+r*Math.cos(i*TAU/16),y+r*Math.sin(i*TAU/16)]);
const obstacle=(x,y,X,Y,hi,lo=.12)=>({shape:rect(x,y,X,Y),lo,hi});
const fullScenery=[obstacle(-6.92,4.9,6.92,5.83,4.05),obstacle(-1.68,2.03,-1.06,3.43,4.23),obstacle(1.06,2.03,1.68,3.43,4.23),obstacle(-1.06,2.03,1.06,3.43,4.23,2.17),obstacle(-6,2,-4,4.68,3.30),obstacle(4.4,.86,6.93,3.30,3.30),obstacle(-3.45,-2.14,-1.60,-.61,2.45),obstacle(-.94,3.35,.94,4.65,1.50),obstacle(2.98,3.48,5.38,4.68,2),obstacle(-4.29,3.61,-2.05,4.56,1.99),obstacle(-7.2,-.35,-5.7,.7,1.35),obstacle(6.05,-.20,7.35,.88,1.08),obstacle(-4.98,-.42,-3.82,.76,1.70),obstacle(4.58,-.84,5.88,.46,1.82),obstacle(-6.20,-5.01,-4.70,-3.53,2.10,.23),obstacle(-4.66,-4.77,-3.44,-3.55,1.80,.23),obstacle(-3.42,-4.74,-1.58,-3.48,2.34,.23),obstacle(3.57,-5.17,5.01,-3.89,2.10,.23),obstacle(4.94,-5.17,6.20,-3.91,1.80,.23),obstacle(-6.95,-2.62,-5.60,-1.62,2.17,.23),...[[-2.65,-2.86,.59,2.96],[-6.55,5.02,1.02,6.1],[6.55,5.02,1.02,6.1],[2.4,5.22,1.17,7.4],[-7.45,-4.8,.78,2.3],[7.45,-4.8,.78,2.3],[-7.55,-.5,.75,2.4],[7.55,-.5,.75,2.4],[-7.8,2.8,.66,2.4]].map(([x,y,r,hi])=>({shape:ring(x,y,r),lo:.12,hi})),...Array.from({length:5},(_,i)=>obstacle(-5.7+i*2.8,-5.87,-4.8+i*2.8,-5.67,.38,.10))];
function footprint(p){let out=[],N=p.kind==='bend'||p.kind==='ramp'?12:1;for(let i=0;i<N;i++){let a=i/N,b=(i+1)/N,A=point(p,a),B=point(p,b),ang=t=>(p.rot*Math.PI/2)+(p.kind==='bend'?t*Math.PI/2:0),edge=(v,t,s)=>[v[0]-Math.sin(ang(t))*WIDTH*s,v[1]+Math.cos(ang(t))*WIDTH*s];out.push({shape:[edge(A,a,-1),edge(B,b,-1),edge(B,b,1),edge(A,a,1)],lo:Math.min(A[2],B[2]),hi:Math.max(A[2],B[2])+.55})}return out}
function overlap2(a,b){for(const v of [a,b])for(let i=0;i<v.length;i++){const p=v[i],q=v[(i+1)%v.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy)||1,u=[-dy/len,dx/len];let aa=a.map(x=>dot(x,u)),bb=b.map(x=>dot(x,u));if(Math.min(Math.max(...aa),Math.max(...bb))-Math.max(Math.min(...aa),Math.min(...bb))<=.015)return false}return true}
function intersects(a,b){return Math.min(a.hi,b.hi)-Math.max(a.lo,b.lo)>.025&&overlap2(a.shape,b.shape)}

const gardenBack=fullScenery.filter((_,i)=>i<10&&i!==6||i>=21&&i<=23||i===28);
let blockers=fullScenery,openGarden=false;
function refreshGarden(){
 const free=preset==='empty'?'workshop':!!moz();
 if(free===openGarden)return;
 openGarden=free;
 const studio=free==='workshop';
 blockers=studio?gardenBack.filter(b=>b!==fullScenery[4]&&b!==fullScenery[5]):free?gardenBack:fullScenery;
 supplies=studio?allSupplies.filter(s=>s.rack===1):allSupplies;geometryDirty=true;
 const world=woodWorld();
 // Preserve vertex addresses used for animated flags and roofs.
 if(free&&world.length>=1250856){
   for(const [from,to] of [[631260,641304],[673056,898128],[901152,975024],[1122768,1250856]])world.fill(0,from,to)
 }
 if(studio&&world.length>=1250856){
   // The oval plinth precedes the castle; remove both raised side gateways.
   world.fill(0,611172,631260);
   for(let i=0;i<116640;i+=9){
    world[i]*=1.09;world[i+1]=.875+(world[i+1]-.875)*1.09;
    const len=Math.hypot(world[i+3],world[i+4],world[i+5]*1.09)||1;
    world[i+3]/=len;world[i+4]/=len;world[i+5]*=1.09/len
   }
 }
 if(!gl){fallbackData=world;return}
 gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferData(gl.ARRAY_BUFFER,world,gl.STATIC_DRAW);
 for(const r of roofs)r.dy=0;
 if(lightTexture){lightBase.fill(0);castSurface(world,lightBase);
   for(const key of ['back','table'])if(ROOM_WORLD[key])castSurface(unpack(ROOM_WORLD[key]),lightBase)
 }
}
function valid(p){const fs=footprint(p);for(const a of fs){if(a.lo<GROUND-.025||a.shape.some(([x,y])=>(x/10.26)**2+((y-.875)/7.44)**2>(preset==="empty"?1.09**2:1)||y>4.72))return false;if(blockers.some(b=>intersects(a,b)))return false;for(const q of pieces)if(q.id!==p.id&&footprint(q).some(b=>intersects(a,b)))return false}return true}

function add(kind,p){let m={id:nextId++,kind,x:p.x,y:p.y,z:p.z,rot:angle(p.rot||0),snap:false};if(kind==='rest'){m.length=p.length??LEN;m.restLevel=p.restLevel}if(kind==='ramp'){m.drop=p.drop??.85;m.speedLevel=p.speedLevel}if(kind==='curve')m.sustain=p.sustain??1.38;if(kind==='rhythm')m.pattern=p.pattern??1;if(p.hits)m.hits=[...p.hits];if(p.score)m.score=p.score.map(n=>({...n}));if(m.kind==='spring')m.drop=p.drop||0;if(p.variant)m.variant=p.variant;if(p.plain)m.plain=true;if(p.noteIndex!=null)m.noteIndex=p.noteIndex;pieces.push(m);return m}
function connect(kind,p){const e=port(p,true);return add(kind,{x:e.pos[0],y:e.pos[1],z:e.pos[2],rot:e.dir})}
// Three playable reductions of public-domain themes. Each route covers the same
// duration, even where its physical length, number of bends or slope differs.
const trackMaps={
 mint:['sdbsdsb','sdsbss','sdbsds'],
 tiger:['sdbsbs','sdssbs','ssbsbs'],
 joy:['sdbsdsb','sdsbs','sdbsbbs']
};
const experiments={
 mint:{'0:1':'ramp-1','0:3':'curve-1','1:2':'rest-1','1:4':'rhythm-1','2:3':'rhythm-0','2:4':'ramp-1','1:5':'curve-0'},
 tiger:{'0:1':'ramp-1','0:3':'curve-1','0:5':'curve-0','1:1':'ramp-1','1:2':'rest-0','1:5':'rhythm-1','2:3':'rhythm-2','2:5':'curve-2'},
 joy:{'0:1':'ramp-1','0:3':'curve-1','0:5':'curve-0','1:1':'ramp-1','1:2':'rest-0','1:4':'rhythm-1','2:1':'ramp-1','2:3':'rhythm-2','2:6':'curve-2'}
};

const arrangements={mint:[
 ['pitch','ramp','bend','pitch','ramp','pitch','bend'],
 ['rhythm','ramp','rest','bend','rhythm','pitch'],
 ['pitch','ramp','bend','pitch','ramp','pitch']
]};
const scores={
 mint:['小星星','儿歌实验室',1],
 tiger:['两只老虎','儿歌实验室',1],
 joy:['欢乐颂','儿歌实验室',1],
 empty:['旋律工坊','七声音阶',1]
};
const pieceRate=p=>p.kind==='ramp'?1+[.45,.85,1.25][speedLevelOf(p)]*.25/.85:p.kind==='rest'?LEN/([.85,1.7,2.55][restLevelOf(p)]):1;
// Ah, vous dirai-je, maman. Theme of Mozart K.265, Breitkopf & Härtel, 1878.
const BEAT=60/108,TWINKLE_BEATS=48,SONG_DURATION=TWINKLE_BEATS*BEAT;
const TWINKLE_PHRASES=[[72,72,79,79,81,81,79],[77,77,76,76,74,74,72],[79,79,77,77,76,76,74],[79,79,77,77,76,76,74],[72,72,79,79,81,81,79],[77,77,76,76,74,74,72]];
const TWINKLE_CHORDS=['C','C','F','C','F','C','G','C','C','F','C','G','C','F','C','G','C','C','F','C','F','C','G','C'];
const chordNotes={C:[48,64,67],F:[53,60,65],G:[55,62,67]};
const TWINKLE_SCORE=[TWINKLE_PHRASES.flatMap((phrase,k)=>phrase.map((m,i)=>({beat:k*8+i,midi:m,len:i===6?2:1}))),TWINKLE_CHORDS.map((ch,k)=>({beat:k*2,midi:chordNotes[ch][0],len:1.82})),TWINKLE_CHORDS.map((ch,k)=>({beat:k*2+.55,midi:chordNotes[ch][1+(k%2)],len:1.15}))];
function themeLine(notes){
 let beat=0;
 return notes.map(n=>{
  const [midi,len]=Array.isArray(n)?n:[n,1],note={midi,len,beat};beat+=len;return note
 })
}
// Frère Jacques, J.-B. Weckerlin, Chansons et rondes enfantines, Garnier
// 1870, p. 85. Transposed to C. The middle register echoes the round.
const tigerLine=themeLine([
 72,74,76,72,72,74,76,72,
 76,77,[79,2],76,77,[79,2],
 [79,.5],[81,.5],[79,.5],[77,.5],76,72,
 [79,.5],[81,.5],[79,.5],[77,.5],76,72,
 72,67,[72,2],72,67,[72,2]
]);
const tigerScore=[tigerLine,
 [52,48,52,48,48,52,48,52,48,52,48,52,48,48,48,48].map((midi,i)=>({beat:i*2,midi,len:1.55})),
 tigerLine.filter(n=>n.beat<24).map(n=>({beat:n.beat+8,midi:n.midi-12,len:n.len*.86}))
];
// Beethoven, Symphony No. 9 Op. 125, IV, Freude theme. Schott first edition,
// 1826, plate 2322. The singable 16 bars are reduced to C for the toy keys.
const joyA=[76,76,77,79,79,77,76,74,72,72,74,76];
const joyEnd=[[74,1.5],[72,.5],[72,2]];
const joyLine=themeLine([
 ...joyA,[76,1.5],[74,.5],[74,2],
 ...joyA,...joyEnd,
 74,74,76,72,74,[76,.5],[77,.5],76,72,
 74,[76,.5],[77,.5],76,74,72,74,[67,2],
 ...joyA,...joyEnd
]);
const joyHarmony=[
 [48,67],[55,62],[48,64],[55,59],[48,64],[53,60],[48,67],[55,59],
 [48,67],[55,62],[48,64],[55,59],[48,64],[53,60],[55,59],[48,64],
 [55,59],[48,67],[55,59],[48,67],[55,59],[52,67],[53,60],[55,59],
 [48,67],[55,62],[48,64],[55,59],[48,64],[53,60],[55,59],[48,64]
];
const joyScore=[joyLine,
 joyHarmony.map(([midi],i)=>({beat:i*2,midi,len:1.72})),
 joyHarmony.map(([,midi],i)=>({beat:i*2+(i===31?0:.5),midi,len:1.25}))
];
const songBooks={
 mint:{beats:48,bpm:108,parts:TWINKLE_SCORE},
 tiger:{beats:32,bpm:112,parts:tigerScore},
 joy:{beats:64,bpm:120,parts:joyScore}
};
function lead(p){return p?.voice===0&&preset!=='empty'}
function locked(){return labMode()}
function choices(p,i,n){
 const root=Math.floor(n/12)*12,book=songBooks[preset];
 if(!book||p.fromBeat==null)return [0,2,4,7,9].map(k=>root+k);
 const beat=p.fromBeat+trackHits(p)[i]*p.beats;
 const pcs=new Set();
 for(const line of book.parts){
   const a=line.findLast(e=>e.beat<=beat+.001);if(a)pcs.add(a.midi%12)
 }
 const bass=book.parts[1].findLast(e=>e.beat<=beat+.001)?.midi??48;
 for(const d of [0,7,12])if(DIATONIC.includes((bass+d)%12))pcs.add((bass+d)%12);
 const result=[...pcs].sort((a,b)=>a-b).map(k=>root+k);
 return [result.at(-1)-12,...result,result[0]+12].filter(k=>k>=36&&k<=88)
}
function fit(p,i,n){
 return choices(p,i,n).reduce((a,b)=>Math.abs(a-n)<=Math.abs(b-n)?a:b)
}
function shiftKey(p,i,start,delta){
 if(!delta)return start;
 const keys=choices(p,i,start);
 const list=delta>0?keys.filter(k=>k>start):keys.filter(k=>k<start).reverse();
 return list[Math.min(list.length-1,Math.abs(delta)-1)]??start
}
function colorPhrase(p){
 if(!songBooks[preset]||p.fromBeat==null||lead(p))return;
 const book=songBooks[preset],line=book.parts[p.voice];
 if(p.kind==='rhythm'){
   p.score=p.hits.map((h,i)=>{
     const at=p.fromBeat+p.beats*h;
     const source=line.findLast(e=>e.beat<=at+.001)??line[0];
     return {midi:fit(p,i,source.midi),len:Math.min(.32,((p.hits[i+1]??1)-h)*p.beats*48/book.bpm)}
   })
 }else if(p.kind==='pitch'&&p.score)p.score.forEach((e,i)=>e.midi=fit(p,i,e.midi))
}
function songRate(b,p){if(p.clip)return 1/p.clip;if(moz())return mozRate(p);if(!labMode()&&p.kind==='ramp'&&!p.plain)return b.speed*[.54,.86,1.28][speedLevelOf(p)];
 if(!b.plan?.has(p.id))return b.speed*.75*pieceRate(p);
 return 1/b.plan.get(p.id)
}
function planBars(b){
 b.plan=null;
 const book=songBooks[preset],root=pieces.find(v=>v.id===b.start);
 if(!book||root?.fromBeat==null)return;
 const path=[],seen=new Set();
 for(let p=root;p&&!seen.has(p.id);p=nextPiece(p)){
   if(p.fromBeat==null||p.voice!==root.voice)break;
   path.push(p);seen.add(p.id)
 }
 
 b.plan=new Map(path.map(p=>[p.id,p.beats*60/book.bpm]));
}
function localClock(p,t){
 if(p.kind!=='ramp'||!p.beats||speedLevelOf(p)===1)return t;
 const bars=p.beats/4,u=(t*bars)%1;
 return t-(speedLevelOf(p)-1)*.43*u*(1-u)/bars
}
function progressAt(p,t){
 if(p.kind!=='ramp'||!p.beats||speedLevelOf(p)===1||t>=1)return t;
 let lo=0,hi=1;for(let i=0;i<30;i++){const mid=(lo+hi)/2;if(localClock(p,mid)<t)lo=mid;else hi=mid}
 return hi
}
function plank(out,p,t,width,z,c){
 const v=point(p,t),a=p.rot*Math.PI/2;
 for(const sign of [-1,1]){
   const s=sign*.545,dx=Math.cos(a),dy=Math.sin(a);
   const x=v[0]-s*dy,y=v[1]+s*dx,w=p.rot%2?.29:width,d=p.rot%2?width:.29;
   solidBox(out,x-w/2,y-d/2,v[2]+.517,w,d,z,c);
   solidBox(out,x-w/2+.009,y-d/2+.009,v[2]+.516+z,w-.018,d-.018,.018,c.map(k=>k*.79+.21))
 }
}

function assignSong(route,events,book){
 const beatDuration=60/book.bpm;
 const weights=route.map(p=>1/pieceRate(p)),sum=weights.reduce((a,b)=>a+b,0);
 let start=0;
 route.forEach((p,i)=>{
  
  const end=4*Math.round(book.beats/4*weights.slice(0,i+1).reduce((a,b)=>a+b,0)/sum),duration=end-start;
  p.fromBeat=start;p.beats=duration;
  p.hits=[];p.score=[];
  if(p.kind!=='rest'){
   for(const e of events)if(e.beat>=start-1e-7&&e.beat<end-1e-7){
    p.hits.push(clamp((e.beat-start)/duration,.00001,.99999));
    p.score.push({midi:e.midi,len:e.len*beatDuration})
   }
  }
  if(p.kind==="rhythm"){const k=i===0?0:1;p.pattern=k;p.variant="rhythm-"+k;p.hits=[...VARIANTS.rhythm[k].spec.hits];colorPhrase(p)}
  if(!p.hits.length&&p.kind==="pitch"){p.kind="rest";p.length=LEN;p.restLevel=1} start=end
 });
 return sum/(.75*book.beats*beatDuration)
}
function loadPreset(key){mozDrag=null;if(workshop)finishNotes();drawer='path';lab=null;
 if(guideIndex>=0)finishGuide();
 if(ready)stop();clearPlacement();closePanels();
 pieces=[];balls=[];selected=null;preset=key;fillBox();nextId=1;nextBall=1;
 if(key!=='empty'){
  const book=songBooks[key];
  const layout=[[-5,3.70,3.30,3],[0,4.20,1.50,3],[6.10,1.40,3.30,2]],roots=[],speeds=[];
  for(const [r,row] of trackMaps[key].entries()){
   const list=[...row].map(c=>({s:'road',b:'bend',d:'ramp'})[c]);
   const [x,y,z,rot]=layout[r];let p=add(list[0],{x,y,z,rot}),route=[p];roots.push(p.id);p.voice=r;
   for(let i=1;i<list.length;i++){p=connect(list[i],p);p.voice=r;route.push(p)}
   speeds[r]=assignSong(route,book.parts[r],book);prepareRoute(route,r,book);
   route[0].reference=speeds[r]
  }
  const m=['acrylic','cork','wood'];
  balls=[0,2,1].map(r=>({id:nextBall++,mat:m[r],speed:speeds[r],reference:speeds[r],start:roots[r],octave:r===1?.5:1,gain:[.85,.69,.58][r],voice:r}));
 }
 change();ready=true;initialScores.set(key,serialize());syncRestore()
}

// Meshes use an identical channel opening; curved and ramp pieces keep tangent-aligned ends.
const PROFILE=[[-WIDTH,0],[WIDTH,0],[WIDTH,.40],[.65,.51],[.53,.55],[.43,.53],[.37,.44],[.30,.34],[.20,.285],[0,.265],[-.20,.285],[-.30,.34],[-.37,.44],[-.43,.53],[-.53,.55],[-.65,.51],[-WIDTH,.40]];
function tri(a,b,c,color,out){const n=norm(cross(sub(b,a),sub(c,a)));for(const p of [a,b,c])out.push(...p,...n,...color)}function quad(a,b,c,d,color,out){tri(a,b,c,color,out);tri(a,c,d,color,out)}
function solidBox(out,x,y,z,w,d,h,color){let a=[x,y,z],b=[x+w,y,z],c=[x+w,y+d,z],d0=[x,y+d,z],e=[x,y,z+h],f=[x+w,y,z+h],g=[x+w,y+d,z+h],h0=[x,y+d,z+h];for(const q of [[a,d0,c,b],[e,f,g,h0],[a,b,f,e],[b,c,g,f],[c,d0,h0,g],[d0,a,e,h0]])quad(...q,color,out)}
function circle(out,x,y,z,r,h,c,N=24){for(let i=0;i<N;i++){let t=i*TAU/N,u=(i+1)*TAU/N,A=[x+r*Math.cos(t),y+r*Math.sin(t),z],B=[x+r*Math.cos(u),y+r*Math.sin(u),z],C=[B[0],B[1],z+h],D=[A[0],A[1],z+h];quad(A,B,C,D,c,out);tri([x,y,z+h],D,C,c,out)}}
function sphere(out,x,y,z,r,c,N=20,M=12){const p=(a,b)=>[x+r*Math.sin(a)*Math.cos(b),y+r*Math.sin(a)*Math.sin(b),z+r*Math.cos(a)];for(let i=0;i<M;i++)for(let j=0;j<N;j++){let a=i*Math.PI/M,A=(i+1)*Math.PI/M,b=j*TAU/N,B=(j+1)*TAU/N;quad(p(a,b),p(A,b),p(A,B),p(a,B),c,out)}}
const PITCH_COLORS=[[.76,.43,.32],[.82,.58,.34],[.86,.72,.38],[.65,.70,.43],[.43,.63,.49],[.46,.62,.68],[.63,.53,.68]],DIATONIC=[0,2,4,5,7,9,11],TIMBRE_COLORS=[[.78,.56,.35],[.69,.74,.73],[.60,.44,.29],[.46,.69,.56]];
const trackHits=p=>p.hits??TYPES[p.kind].hits;
const markerPoint=(p,t,side=1)=>{let a=p.rot*Math.PI/2+(p.kind==='bend'?t*Math.PI/2:0),v=point(p,t,.557);return[v[0]-.60*Math.sin(a)*side,v[1]+.60*Math.cos(a)*side,v[2]]};
function strip(out,p,t,d,w,z,color){let a=p.rot*Math.PI/2+(p.kind==='bend'?t*Math.PI/2:0),v=point(p,t,z),q=(x,y)=>[v[0]+x*Math.cos(a)-y*Math.sin(a),v[1]+x*Math.sin(a)+y*Math.cos(a),v[2]];quad(q(-d/2,-w/2),q(d/2,-w/2),q(d/2,w/2),q(-d/2,w/2),color,out)}
// Musical markings are wood inlays, not a row of raised dots. The same geometry follows the curved and sloped tracks.
function inlay(out,p,t0,t1,u0,u1,z,color){const N=Math.max(1,Math.ceil((t1-t0)*(p.kind==='bend'?20:6))),v=(t,u)=>{const a=p.rot*Math.PI/2+(p.kind==='bend'?t*Math.PI/2:0),q=point(p,t,z);return[q[0]-Math.sin(a)*u,q[1]+Math.cos(a)*u,q[2]]};for(let i=0;i<N;i++){let a=t0+(t1-t0)*i/N,b=t0+(t1-t0)*(i+1)/N;quad(v(a,u0),v(b,u0),v(b,u1),v(a,u1),color,out)}}
function noteRegions(p){const hits=trackHits(p);return hits.map((t,i)=>({t0:i?(hits[i-1]+t)/2:Math.max(.045,t*.45),t1:i<hits.length-1?(t+hits[i+1])/2:Math.min(.955,(t+1)/2),i}))}
function makeTrack(p,out,ghost=false,mini=false){if(devices[p.kind]){deviceModel(p,out,TYPES[p.kind].color);if(p.kind==='fork')return}const type=TYPES[p.kind],c=ghost?[.69,.79,.61]:p.quick&&p.plain?TYPES.ramp.color:p.plain?woodColor:p.noteIndex!=null?scalePaint[p.noteIndex]:type.color,n=p.kind==='bend'?36:1,rings=[];for(let i=0;i<=n;i++){let t=i/n,a=(p.rot*Math.PI/2)+(p.kind==='bend'?t*Math.PI/2:0),v=point(p,t);rings.push(PROFILE.map(([u,z])=>[v[0]-u*Math.sin(a),v[1]+u*Math.cos(a),v[2]+z]))}for(let i=0;i<n;i++)for(let j=0;j<PROFILE.length;j++){let k=(j+1)%PROFILE.length;let col=j>=5&&j<=12?c.map(x=>Math.min(1,x*1.13)):c;quad(rings[i][j],rings[i+1][j],rings[i+1][k],rings[i][k],col,out)}for(let i of [0,n]){let r=rings[i],v=point(p,i===0?0:1,.10);for(let j=0;j<r.length;j++)tri(v,r[j],r[(j+1)%r.length],c,out)}

 if(p.kind==='rhythm'||p.kind==='pitch'){
  const ts=trackHits(p),red=p.kind==='rhythm';
  for(let i=0;i<ts.length;i++){
   const w=p.noteIndex!=null?.58:Math.min(.16,LEN*.72*Math.min((ts[i+1]??1.15)-ts[i],ts[i]-(ts[i-1]??-.15)));
   const t=clamp(ts[i],w/LEN/2,1-w/LEN/2);
   const n=p.score?.[i]?.midi??60,pc=Math.max(0,DIATONIC.indexOf(n%12));
   plank(out,p,t,w,p.muted?.[i]?.03:red?.119:.06+.047*clamp(n-([72,48,60][p.voice]??60),0,12),p.muted?.[i]?[.48,.29,.23]:red?[.99,.78,.45]:p.noteIndex!=null?[1,.88,.58]:PITCH_COLORS[pc]);
  }
 }else if(p.kind==='curve'){
   const s=p.sustain??1.38,end=s<1.1?.37:s<1.7?.65:.93;
   for(const k of [-1,1]){
     inlay(out,p,.06,end,.55*k-.115,.55*k+.115,.56,[.96,.78,.42]);
     inlay(out,p,.06,end,.55*k-.041,.55*k+.041,.564,[1,.94,.7])
   }
 }

 if(p.kind==='ramp'&&!p.plain){
   const count=speedLevelOf(p)+1;
   for(let j=0;j<count;j++)for(const k of [-1,1]){
     const t=.5+(j-(count-1)/2)*.14;
     inlay(out,p,t-.036,t+.036,k*.555-.13,k*.555+.13,.562,[1,.85,.45])
   }
 }
 if(p.kind==='rest'){
   const blank=[.32,.63,.96][restLevelOf(p)];
   for(const k of [-1,1]){
     for(const ends of [[0,.5-blank/2],[.5+blank/2,1]])inlay(out,p,...ends,k*.55-.135,k*.55+.135,.561,[.72,.52,.32]);
     inlay(out,p,.5-blank/2,.5+blank/2,k*.55-.135,k*.55+.135,.561,[1,.94,.75])
   }
 }
 // Automatically build short architectural piers under elevated spans with no fixed platform.
 if(!ghost&&!mini){for(const t of [.18,.82]){let v=point(p,t),base=floorAt(v[0],v[1]),shape=rect(v[0]-.22,v[1]-.40,v[0]+.22,v[1]+.40);for(const b of blockers)if(b.hi<v[2]-.02&&overlap2(shape,b.shape))base=Math.max(base,b.hi);const pillar={shape,lo:base,hi:v[2]};if(v[2]-base>.19&&!pieces.some(q=>q.id!==p.id&&footprint(q).some(s=>intersects(pillar,s))))solidBox(out,v[0]-.22,v[1]-.40,base,.44,.8,v[2]-base,[.77,.66,.49])}}
}
// Each column in the physical toy box contains three separate, pre-shaped musical pieces.
const VARIANTS={
 rest:[{short:'短',name:'短休止',spec:{length:.85,restLevel:0},desc:'短轨道，让音乐停顿一格。'},{short:'中',name:'中休止',spec:{length:1.7,restLevel:1},desc:'两格长的静音轨道。'},{short:'长',name:'长休止',spec:{length:2.55,restLevel:2},desc:'长轨道，为音乐留下更多空白。'}],
 rhythm:[{short:'疏',name:'疏节奏',spec:{pattern:0,hits:[.25,.75]},desc:'两个间隔较远的敲击点。'},{short:'错',name:'错落节奏',spec:{pattern:1,hits:[.16,.52,.72,.86]},desc:'四个由疏到密的敲击点。'},{short:'密',name:'密节奏',spec:{pattern:2,hits:[.095,.26,.42,.58,.74,.905]},desc:'六个敲击点，快速而连贯。'}],
 pitch:[{short:'上',name:'上行音高',spec:{hits:[.12,.3,.48,.66,.84],pitches:[0,2,4,7,9]},desc:'从低到高，旋律向上走。'},{short:'下',name:'下行音高',spec:{hits:[.12,.3,.48,.66,.84],pitches:[9,7,4,2,0]},desc:'从高到低，旋律向下走。'},{short:'跳',name:'跳跃音高',spec:{hits:[.12,.3,.48,.66,.84],pitches:[0,7,4,9,7]},desc:'音符之间跳跃，形成活泼变化。'}],
 curve:[{short:'短',name:'短延音',spec:{sustain:.90},desc:'浅色短边让尾音很快收住。'},{short:'中',name:'中延音',spec:{sustain:1.38},desc:'中等长度的嵌条，留一点余音。'},{short:'长',name:'长延音',spec:{sustain:1.90},desc:'长嵌条让转弯时的余音更长。'}],
 ramp:[{short:'缓',name:'缓坡速度',spec:{drop:.45,speedLevel:0},desc:'低矮坡道，速度变化较轻。'},{short:'中',name:'中坡速度',spec:{drop:.85,speedLevel:1},desc:'标准坡度，速度适度增加。'},{short:'陡',name:'陡坡速度',spec:{drop:1.25,speedLevel:2},desc:'更高的坡道，滚球更快。'}]
};
const woodColor=[.864,.684,.473],scaleNotes=[["哆","Do",0,"#de6551",[0.88,0.34,0.25]],["来","Re",2,"#ed9541",[0.97,0.53,0.21]],["咪","Mi",4,"#edc140",[0.97,0.75,0.19]],["发","Fa",5,"#afc769",[0.66,0.78,0.36]],["嗦","Sol",7,"#5aad8d",[0.31,0.72,0.53]],["啦","La",9,"#5199c3",[0.33,0.62,0.84]],["西","Si",11,"#a187bc",[0.63,0.49,0.73]]],scaleNames=scaleNotes.map(n=>n[0]+' '+n[1]),scaleSteps=scaleNotes.map(n=>n[2]),scalePaint=scaleNotes.map(n=>n[4]);
Object.assign(TYPES,{road:{name:'直道',hits:[],color:woodColor,css:'#b48756'},bend:{name:'弯道',hits:[],color:woodColor,css:'#b48756'}});
const timber=[
 {kind:'road',name:'原木直道',id:'road-0',spec:{hits:[],plain:true}},
 {kind:'bend',name:'原木弯道',id:'bend-0',spec:{hits:[],plain:true}},
 {kind:'ramp',name:'原木坡道',id:'wood-0',spec:{drop:.85,hits:[],plain:true}}
];
const singles=scaleSteps.map((n,i)=>({kind:'pitch',name:scaleNames[i],id:'pitch-'+i,spec:{hits:[.5],pitches:[n],noteIndex:i}}));
let trayItems=[],BASKETS=[],trayMesh=[],boxMode='';
const devices={
 fork:['分岔',[.25,.64,.58],'点一下换方向，直走或拐弯。'],
 repeat:['循环',[.56,.42,.75],'重走前面最多三块。点一下换成两遍或三遍。'],
 spring:['弹跳',[.94,.46,.24],'小球弹起，落地响一次。可从高处跳到下一层。']
};
for(const [kind,[name,color]] of Object.entries(devices))TYPES[kind]={name,color,hits:kind==='spring'?[.965]:[],css:'#528870'};
let drawer='path',lab=null;
const labMode=()=>preset!=='empty';
function setPage(page){
 if(playing||labMode())return;
 clearPlacement();selected=null;drawer=page;fillBox();geometryDirty=true;selectedUI();render()
}
function musicBins(){
 return ['rest','rhythm','curve','ramp'].map(k=>[TYPES[k].name,VARIANTS[k].map((v,i)=>({...v,kind:k,id:k+'-'+i}))])
}
function fillBox(){
 const mode=moz()?'moz':labMode()?'song':drawer;
 if(mode===boxMode)return;
 boxMode=mode;BASKETS=[];trayItems=[];
 const wood=timber.map((v,i)=>({...v,spec:{...v.spec,hits:[.5]}}));
 const basics=[...wood.map((v,i)=>[['直道','弯道','坡道'][i],[v]]),...singles.map((v,i)=>[scaleNames[i],[v]])];
 const machines=Object.entries(devices).map(([kind,[name]])=>[name,[{kind,name,id:kind+'-0',spec:{hits:TYPES[kind].hits}}]]);if(!labMode()){studioTray([basics.slice(3),[...basics.slice(0,3),...musicBins(),...machines]]);return}
 const groups=moz()?mozBins():musicBins();const w=labMode()?3.3:2.25;
 const startX=-groups.length*w/2;
 groups.forEach(([name,list],j)=>{
   const x=startX+(j+.5)*w;
   BASKETS.push({x,name,kind:list[0].kind,ids:list.map(v=>v.id)});
   list.forEach((v,row)=>{
     const spec={...v.spec};
     if(!labMode()&&v.kind==='curve')spec.hits=[.12];
     if(!labMode()&&!spec.plain&&v.kind==='ramp')spec.hits=[.18,.52,.86];
     trayItems.push({...v,spec,x,y:list.length===1?-11.25:-10.18-1.10*row,z:.38,tilt:0,miniW:w-.43,large:true,single:list.length===1,slotW:w})
   })
 });
 trayMesh=trayGeometry();
 const b=(x,y,z,W,d,h,c)=>solidBox(trayMesh,x,y,z,W,d,h,c),woodEdge=[.64,.43,.26];
 b(startX,-13.14,-.55,-2*startX,3.72,.61,[.96,.83,.61]);
 b(startX-.07,-13.24,-.55,-2*startX+.14,.22,.82,woodEdge);
 b(startX-.07,-9.57,-.55,-2*startX+.14,.23,.86,[.72,.49,.29]);
 for(let j=0;j<=groups.length;j++)b(startX+j*w-.07,-13.05,.05,.14,3.55,.225,[.75,.536,.34]);
 b(startX-.07,-13.24,.24,-2*startX+.14,.235,.05,[.8,.57,.36])
}

function studioTray(rows){
 const width=23,frames=[];
 for(const [level,row] of rows.entries()){
  const w=width/row.length,back=level?-13.57:-9.85,front=level?-17.63:-13.51,rise=level?0:.68;
  frames.push({w,back,front,rise,count:row.length});
  row.forEach(([name,items],j)=>{
   const x=(j+.5)*w-width/2;
   BASKETS.push({x,name,kind:items[0].kind,ids:items.map(v=>v.id),front,labelZ:rise-.11});
   items.forEach((v,k)=>{
    const spec={...v.spec};
    if(v.kind==='curve')spec.hits=[.12];
    if(v.kind==='ramp'&&!spec.plain)spec.hits=[.18,.52,.86];
    const single=items.length===1;
    const y=single?(front+back)/2:back-.87-k*1.1;
    trayItems.push({...v,spec,x,y,rise,z:rise+.38,tilt:0,miniW:w-.42,large:true,single,slotW:w})
   })
  })
 }
 trayMesh=trayGeometry();
 const box=(...v)=>solidBox(trayMesh,...v),edge=[.64,.43,.26];
 for(const {w,back,front,rise,count} of frames){
  box(-width/2,front+.235,-.55,width,back-front-.235,.61+rise,[.96,.83,.61]);
  box(-width/2-.07,front,-.55,width+.14,.235,.88+rise,edge);
  box(-width/2-.07,front,.32+rise,width+.14,.235,.055,[.82,.59,.37]);
  for(let j=0;j<=count;j++)box(j*w-width/2-.07,front+.235,.06+rise,.14,back-front-.235,.225,[.75,.536,.34])
 }
 box(-width/2-.07,-10.03,-.55,width+.14,.22,1.53,[.72,.49,.29])
}
function setCabinet(){}
function slotExit(p,side){
 if(!side)return port(p,true);
 const d=rotate([LEN/2,LEN/2,0],p.rot);
 return {pos:[p.x+d[0],p.y+d[1],p.z],dir:angle(p.rot+1)}
}
function outlets(p){return p.kind==='fork'?[slotExit(p,false),slotExit(p,true)]:[port(p,true)]}
function meets(x,y){return x.dir===y.dir&&dist(x.pos,y.pos)<.035}
function linked(a,b){return a.id!==b.id&&outlets(a).some(o=>meets(o,port(b,false)))}
function branch(p,side){return pieces.find(v=>p.id!==v.id&&meets(slotExit(p,side),port(v,false)))}
function nextPiece(p){
 if(p.kind!=='fork')return branch(p,false);
 return branch(p,!!p.turn)||branch(p,!p.turn)
}
function ride(b,p){
 if(p.kind!=='fork'||!b.side)return point(p,b.t,.50);
 const t=b.t,u=1-t,v=rotate([.85*(1-u*u),.85*t*t,0],p.rot);
 return [p.x+v[0],p.y+v[1],p.z+.50]
}
function switchDevice(p){
 if(!p||!devices[p.kind])return;
 if(p.kind==='fork'){
    p.turn=!p.turn;
    const a=branch(p,false),c=branch(p,true);
    notify(!a||!c?'两个出口都接上，就能切换路线':p.turn?'下一颗球拐弯':'下一颗球直走')
 }else if(p.kind==='repeat'){
   p.times=p.times===3?2:3;notify('这一段走 '+p.times+' 遍')
 }else {notify('从高处接出弹跳块，小球能跳下一层');return}
 geometryDirty=true;
 if(playing){remember();render()}else change()
}
function deviceModel(p,out,c){
 const at=(x,y,z)=>{const v=rotate([x,y,z],p.rot);return [p.x+v[0],p.y+v[1],p.z+v[2]]};
 const box=(x,y,z,w,d,h,col)=>{
   const a=at(x,y,z);if(p.rot%2)[w,d]=[d,w];solidBox(out,a[0]-w/2,a[1]-d/2,a[2],w,d,h,col)
 };
 const ivory=[1,.93,.69],gold=[1,.7,.15];
 if(p.kind==='fork'){
    box(.85,0,0,1.7,1.44,.27,c);box(.85,-.6,.27,1.7,.24,.26,c);
    for(const x of [.13,1.57])box(x,.6,.27,.26,.5,.24,c);
    for(let i=0;i<6;i++)box(.25+i*.195,0,.274,.118,.085,.018,ivory);
    for(let i=1;i<4;i++)box(.85,i*.21,.274,.085,.125,.018,ivory);
    circle(out,...at(.85,0,.30),.266,.055,gold);
    const tip=p.turn?[.85,.4]:[1.26,0];box(tip[0],tip[1],.32,p.turn?.13:.46,p.turn?.46:.13,.076,gold);
 }else if(p.kind==='repeat'){
    for(const sign of [-1,1])for(let i=0;i<(p.times||2);i++)box(.56+i*.28,sign*.55,.56,.155,.25,.075,ivory)
 }else{
    for(let i=0;i<4;i++)circle(out,...at(.29,0,.27+i*.065),.20+i*.028,.045,i%2?ivory:gold);
    circle(out,...at(.29,0,.51),.35,.067,[.99,.68,.23])
 }
}
function toyMarks(){if(moz())return mozMarks();
 if(labMode()){
  if(!playing&&pendingVariant)for(const p of pieces)if(duoMatch(p,pendingVariant))markSlot(p,'',true);
  if(lab&&!playing){const p=pieces.find(p=>p.id===lab.id);if(p)markSlot(p,'★',true)}
  return
 }
 for(const p of pieces){
  if(p.kind==='fork'){
    const side=!!p.turn,a=slotExit(p,side),c=screen(point(p,.5,.74)),d=screen(a.pos.map((v,i)=>v+(i===2?.74:0)));
    oc.save();oc.translate(c[0],c[1]);oc.rotate(Math.atan2(d[1]-c[1],d[0]-c[0]));oc.fillStyle='#276b60';oc.beginPath();oc.arc(0,0,12,0,TAU);oc.fill();oc.lineWidth=2.6;oc.strokeStyle='#fff8da';oc.lineCap='round';oc.beginPath();oc.moveTo(-6,0);oc.lineTo(6,0);oc.moveTo(1,-5);oc.lineTo(6,0);oc.lineTo(1,5);oc.stroke();oc.restore();
    if(!playing)for(const s of [false,true])if(!branch(p,s)){
      const o=slotExit(p,s),d=rotate([.85,0,0],o.dir),v=screen([o.pos[0]+d[0],o.pos[1]+d[1],o.pos[2]+.38]);oc.save();oc.strokeStyle='#24735f';oc.fillStyle='#fff9df';oc.beginPath();oc.arc(v[0],v[1],10,0,TAU);oc.fill();oc.stroke();oc.textAlign='center';oc.fillStyle='#23664c';oc.font='bold 16px sans-serif';oc.fillText('+',v[0],v[1]+5);oc.restore()
    }
  }else if(p.kind==='repeat')markSlot(p,'×'+(p.times||2));
  else if(p.kind==='spring')markSlot(p,'↗')
 }
}
function markSlot(p,text,lit=false){
 const a=screen(point(p,.5,lit?.46:.74));oc.save();oc.translate(a[0],a[1]);oc.lineWidth=2.4;oc.strokeStyle='#fff5b7';oc.fillStyle=lit?'#ffd45066':'#62468e';oc.beginPath();oc.arc(0,0,lit?cam.s*.58:13,0,TAU);oc.fill();oc.stroke();oc.fillStyle='#fff';oc.font='bold 15px sans-serif';oc.textAlign='center';oc.fillText(text,0,5);oc.restore()
}
function enterBlock(b,p){workshop?.seen?.add(p.variant);
 b.side=p.kind==='fork'&&!!branch(p,true)&&(p.turn||!branch(p,false));
 if(p.kind!=='repeat'){
   b.recent.push({id:p.id,halo:b.halo,side:b.side});if(b.recent.length>3)b.recent.shift()
 }
}
function rewind(b,p){
 if(p.kind!=='repeat'||!b.recent.length||b.steps>=85)return false;
 const n=b.repeats[p.id]||1;
 if(n>=(p.times||2))return false;
 b.repeats[p.id]=n+1;
 const first=b.recent[0],target=pieces.find(v=>v.id===first.id);
 if(!target)return false;
 b.rewind={start:point(p,1,.54),end:point(target,0,.54),t:0,first};return true
}
function returnArc(b,dt){
 const r=b.rewind;r.t=Math.min(1,r.t+dt*1.7);
 if(r.t===1){
  b.t=0;b.current=r.first.id;b.halo=r.first.halo;b.side=r.first.side;
  b.recent=[r.first];b.rewind=null;b.reserve=null;b.steps++
 }
}

const defaultVariant=kind=>trayItems.find(v=>v.id===kind+'-1')||trayItems.find(v=>v.kind===kind)||trayItems[0];
function basketOf(p){
 if(!p)return '';
 if(p.plain)return p.kind==='ramp'?'wood-0':p.kind+'-0';
 return p.variant||p.kind+'-1'
}
function blankPiece(p){return p?.plain||p?.spec?.plain}
function fitSong(p,v){
 const s=v.spec,orig=p.sourceNotes;
 p.kind=v.kind;p.plain=!!s.plain;p.variant=v.id;p.hits=orig.map(n=>n.t);p.score=orig.map(({midi,len})=>({midi,len}));
 delete p.muted;delete p.restLevel;delete p.sustain;
 if(p.kind==='rhythm'){
   p.pattern=s.pattern;p.hits=s.hits.slice();
   p.score=p.hits.map((t,i)=>{
    const e=orig.findLast(n=>n.t<=t)??orig[0];
    return {midi:e.midi,len:Math.min(.31,(p.hits[i+1]??1)-t>0?((p.hits[i+1]??1)-t)*p.beats*42/songBooks[preset].bpm:.16)}
   })
 }
 if(p.kind==='rest'){
   p.length=LEN;p.restLevel=s.restLevel;
   const count=Math.min(orig.length,s.restLevel+1);
   p.muted=Object.fromEntries(Array.from({length:count},(_,i)=>[i,true]))
 }
 if(p.kind==='curve')p.sustain=s.sustain;
 if(p.kind==='ramp')p.speedLevel=s.speedLevel??1;
 return true
}
function prepareRoute(route,voice,book){
 for(const [i,p] of route.entries()){
   p.sourceNotes=book.parts[voice].filter(n=>n.beat>=p.fromBeat&&n.beat<p.fromBeat+p.beats).map(n=>({t:clamp((n.beat-p.fromBeat)/p.beats,.00001,.99999),midi:n.midi,len:n.len*60/book.bpm}));
   const id=experiments[preset][voice+":"+i];
   const v=id?trayItems.find(v=>v.id===id):timber[p.kind==='bend'?1:p.kind==='ramp'?2:0];
   fitSong(p,v)
 }
}
function duoMatch(p,v){if(labMode()&&(!v||p.plain||v.spec.plain||!p.sourceNotes||!p.sourceNotes.length))return false;if(!labMode()&&(devices[p.kind]||devices[v?.kind]))return false;
 if(!v)return false;
 if(p.kind==='ramp'||v.kind==='ramp'||p.kind==='bend'||v.kind==='bend')return p.kind===v.kind;
 return !p.sourceNotes||p.sourceNotes.length||v.kind==='road'
}
function duoReplace(p,v){
 if(!duoMatch(p,v))return false;
 if(!labMode()&&p.kind==='ramp'&&p.drop!==v.spec.drop&&!reshape(p,'drop',v.spec.drop)){
  if(!p.sourceNotes){notify('坡道放不下，换个地方吧');return false}
 }
 if(p.sourceNotes){p.experiment=true;return fitSong(p,v)}
 const old={id:p.id,x:p.x,y:p.y,z:p.z,rot:p.rot,snap:p.snap};if(p.clip){old.clip=p.clip;old.voice=p.voice}
 const data=variantData(v);
 if(p.clip){
  if(v.kind==='pitch')data.score=[{midi:([72,48,60][p.voice]??60)+scaleSteps[v.spec.noteIndex],len:Math.min(.7,p.clip*.75)}];
  else if(v.kind!=='rest'&&!v.spec.plain&&p.score?.length){
    data.score=(data.hits||[]).map((_,i)=>({midi:p.score[i%p.score.length].midi,len:.22}));
    if(v.kind==='ramp')data.hits=[[.05,.46,.88],[.05,.35,.65],[.05,.22,.39]][v.spec.speedLevel]
  }
 }
 if(p.kind==='rest'&&p.length!==LEN&&!reshape(p,'length',LEN))return false;
 if(v.kind==='rest'&&v.spec.length!==LEN){const before=p.kind;p.kind='rest';p.length=LEN;if(!reshape(p,'length',v.spec.length)){p.kind=before;return false}}
 old.x=p.x;old.y=p.y;old.z=p.z;
 for(const k of Object.keys(p))delete p[k];
 Object.assign(p,old,{kind:v.kind},data);return true
}
function noteHalo(out,q,i){
 if(i==null)return;
 const pt=(a,r)=>[q[0]+Math.cos(a)*r,q[1]+Math.sin(a)*r,q[2]-.08];
 for(let k=0;k<32;k++){
 const a=k*TAU/32,b=(k+1)*TAU/32;
 quad(pt(a,.315),pt(a,.407),pt(b,.407),pt(b,.315),scalePaint[i],out)
 }
}

function variantData(v,base=60){const p={variant:v.id,...v.spec};if(v.spec.hits)p.hits=[...v.spec.hits];if(v.spec.timbres)p.timbres=[...v.spec.timbres];if(v.spec.pitches)p.score=v.spec.pitches.map(n=>({midi:base+n,len:.48}));return p}
function trayGeometry(){let all=[];for(const item of trayItems){let raw=[],part={kind:item.kind,x:0,y:0,z:item.spec.drop??0,rot:0,...variantData(item)};makeTrack(part,raw,false,true);let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<raw.length;i+=9)for(let j=0;j<3;j++){min[j]=Math.min(min[j],raw[i+j]);max[j]=Math.max(max[j],raw[i+j])}const cx=(min[0]+max[0])/2,cy=(min[1]+max[1])/2,cs=Math.cos(item.tilt),sn=Math.sin(item.tilt);let bx=0,by=0;for(let i=0;i<raw.length;i+=9){const x=raw[i]-cx,y=raw[i+1]-cy,X=x*cs-y*sn,Y=x*sn+y*cs;raw[i]=X;raw[i+1]=Y;bx=Math.max(bx,Math.abs(X));by=Math.max(by,Math.abs(Y));const nx=raw[i+3],ny=raw[i+4];raw[i+3]=nx*cs-ny*sn;raw[i+4]=nx*sn+ny*cs}let scale=item.single?Math.min(boxMode==='toys'?1.55:1.16,item.miniW/(2*bx),2.78/(2*by)):Math.min(item.kind==='rest'?.424:.61,item.miniW/(2*bx),.926/(2*by));for(let i=0;i<raw.length;i+=9){raw[i]=raw[i]*scale+item.x;raw[i+1]=raw[i+1]*scale+item.y;raw[i+2]=(raw[i+2]-min[2])*scale+.096+(item.rise||0)}all.push(...raw)}return all}

function facility(p,end){const portInfo=port(p,end),v=portInfo.pos,ang=portInfo.dir*Math.PI/2,sign=end?1:-1,dir=[Math.cos(ang),Math.sin(ang)],x=v[0]+sign*dir[0]*.61,y=v[1]+sign*dir[1]*.61;let f={shape:ring(x,y,.64),lo:v[2],hi:v[2]+.65};const external=!blockers.some(b=>intersects(f,b))&&!pieces.some(q=>q.id!==p.id&&footprint(q).some(s=>intersects(f,s)));if(external)return{x,y,z:v[2],r:.64,dir:ang+(end?Math.PI:0),compact:false,p};const k=point(p,end?.92:.08);return{x:k[0],y:k[1],z:k[2],r:.35,dir:ang+(end?Math.PI:0),compact:true,p}}
function makeFacility(p,end,out){const f=facility(p,end),c=end?[.67,.48,.29]:[.84,.64,.25],N=36,base=f.z+.265,cut=.7;for(let i=0;i<N;i++){let a=i*TAU/N,b=(i+1)*TAU/N,mid=(a+b)/2,d=Math.abs(Math.atan2(Math.sin(mid-f.dir),Math.cos(mid-f.dir)));const q=(r,z,t)=>[f.x+r*Math.cos(t),f.y+r*Math.sin(t),z];tri([f.x,f.y,base],q(f.r,base,a),q(f.r,base,b),c,out);if(d>cut){quad(q(f.r,base,a),q(f.r,base,b),q(f.r,base+.24,b),q(f.r,base+.24,a),c,out);quad(q(f.r,base+.24,a),q(f.r,base+.24,b),q(f.r*.83,base+.20,b),q(f.r*.83,base+.20,a),c.map(v=>Math.min(1,v*1.12)),out);quad(q(f.r*.83,base+.20,a),q(f.r*.83,base+.20,b),q(f.r*.73,base,b),q(f.r*.73,base,a),c,out)}}if(!f.compact){let floor=floorAt(f.x,f.y),shape=rect(f.x-.22,f.y-.22,f.x+.22,f.y+.22);for(const b of blockers)if(b.hi<f.z-.02&&overlap2(shape,b.shape))floor=Math.max(floor,b.hi);const support={shape,lo:floor,hi:f.z};if(f.z-floor>.18&&!pieces.some(q=>q.id!==p.id&&footprint(q).some(s=>intersects(support,s))))solidBox(out,f.x-.22,f.y-.22,floor,.44,.44,f.z-floor,[.78,.65,.47])}return f}
// True depth-buffered renderer. Orthographic camera also supplies 3D picking coordinates.
let gl=null,program=null,staticBuffer=null,dynamicBuffer=null,ballBuffer=null,staticCount=0,dynamicCount=0,fallbackData=null;let width=1,height=1,dpr=1,cam=null,roomEnabled=true,roomBuffers=[];
function initRenderer(){const room=typeof ROOM_WORLD==='undefined'?{}:ROOM_WORLD;try{gl=canvas.getContext('webgl',{antialias:true,alpha:true,preserveDrawingBuffer:false})}catch{}if(!gl){fallbackData=woodWorld();roomBuffers=Object.entries(room).map(([name,data])=>({name,data:unpack(data)}));return}const compile=(type,src)=>{let s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s};program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,'attribute vec3 aPos;attribute vec3 aNorm;attribute vec3 aColor;uniform vec3 uRight,uUp,uForward,uTarget;uniform vec2 uScale,uShift;uniform float uPerspective,uDistance;varying vec3 vN,vC,vP;void main(){vec3 p=aPos-uTarget;float d=dot(p,uForward);float depth=uDistance-d;float w=mix(1.0,depth/uDistance,uPerspective);float orthoZ=-d/70.0;float perspZ=((180.5/179.5)*depth-180.0/179.5)/uDistance;gl_Position=vec4(dot(p,uRight)*uScale.x+uShift.x*w,dot(p,uUp)*uScale.y+uShift.y*w,mix(orthoZ,perspZ,uPerspective),w);vN=aNorm;vC=aColor;vP=aPos;}'));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,studioFragment));
gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(0,0,0,0);staticBuffer=gl.createBuffer();dynamicBuffer=gl.createBuffer();ballBuffer=gl.createBuffer();const data=woodWorld();saveRooftops(data);staticCount=data.length/9;prepareLighting(data);gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);roomBuffers=Object.entries(room).map(([name,value])=>{let data=unpack(value),buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return{name,buffer,count:data.length/9}})}
function visibleRoom(){if(!roomEnabled||!cam)return[];return roomBuffers.filter(r=>r.name==='table'||r.name==='floor'||roomEnabled!=='table'&&(r.name==='decor'||r.name==='back'&&cam.forward[1]<.04||r.name==='side'&&cam.forward[0]<.04||r.name==='front'&&cam.forward[1]>.08||r.name==='left'&&cam.forward[0]>.08))}
function setRoomMode(on){roomEnabled=on;render()}
function woodWorld(){const w=unpack(WORLD);return w.length===1531899?w.subarray(0,1303803):w}
function unpack(b64){const b=atob(b64),bytes=new Uint8Array(b.length);for(let i=0;i<b.length;i++)bytes[i]=b.charCodeAt(i);return new Float32Array(bytes.buffer)}
function camera(){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 dpr=Math.min(2,devicePixelRatio||1);
 if(w!==width||h!==height||canvas.width!==Math.round(w*dpr)){
  width=w;height=h;canvas.width=overlay.width=Math.round(w*dpr);canvas.height=overlay.height=Math.round(h*dpr);
  if(gl)gl.viewport(0,0,canvas.width,canvas.height)
 }
 const se=Math.sin(elev),ce=Math.cos(elev),sa=Math.sin(az),ca=Math.cos(az),top=(5.22*ca+6.6*Math.abs(sa))*se+7.87*ce,bottom=(labMode()?13.21:17.69)*se+.55*ce;
 const t=h<530?49:Math.min(78,h*.091),b=h<520?51:Math.min(96,Math.max(68,h*.093));
 const ext=Math.abs(sa)*13.23+9.96*ca;
 const s=labMode()?Math.min(w/24.1,(h-Math.min(118,h*.157))/20.4):Math.min(w/26.4,(h-t-b)/(top+bottom+.34));
 const shift=0;
 const margin=Math.max(0,h-t-b-s*(top+bottom));
 cam={right:[ca,sa,0],up:[-sa*se,ca*se,ce],forward:[sa*ce,-ca*ce,se],target:[0,0,0],s,mid:[w*.5+shift,t+(h-t-b-s*(top+bottom))*.5+top*s],distance:54};
 return cam
}
function screen(v){return [cam.mid[0]+dot(v,cam.right)*cam.s,cam.mid[1]-dot(v,cam.up)*cam.s,dot(v,cam.forward)]}
function atHeight(x,y,z){const u=(x-cam.mid[0])/cam.s,v=((cam.mid[1]-y)/cam.s-z*cam.up[2])/Math.sin(elev),[c,s]=cam.right;return [u*c-v*s,u*s+v*c,z]}
function trayLocation(item){
 return screen(rotate([item.x,item.y,.24+(item.rise||0)+(item.spec.drop||0)*.18],az*2/Math.PI));
}
function trayPick(x,y){
 let best=null;
 for(const item of trayItems){
  const p=trayLocation(item),q=rotate(atHeight(x,y,.24+(item.rise||0)+(item.spec.drop||0)*.18),-az*2/Math.PI),dx=Math.abs(q[0]-item.x)*cam.s,dy=Math.abs(q[1]-item.y)*cam.s*Math.sin(elev),d=Math.hypot(x-p[0],y-p[1]);
  if(dx<cam.s*(item.slotW/2)&&dy<Math.max(9,cam.s*(item.single?.76:.249))&&(!best||d<best.d))best={...item,d}
 }
 return best
}
function drawTrayHints(){
 oc.save();oc.textAlign='center';oc.textBaseline='middle';
 const font=clamp(cam.s*.34,11,17);
 for(const basket of BASKETS){
  const q=screen(rotate([basket.x,basket.front??-13.22,basket.labelZ??-.13],az*2/Math.PI));
  oc.font='700 '+font+'px "Microsoft YaHei",system-ui';oc.fillStyle='#fff8df';oc.shadowColor='#654024';oc.shadowBlur=1.8;
  oc.save();oc.translate(q[0],q[1]);
 const live=playing?balls.filter(b=>!b.done&&b.launch===1&&b.collect==null&&basket.ids.includes(basketOf(pieces.find(p=>p.id===b.current)))):[];
 if(live.length){
   const w=Math.max(font*2.7,cam.s*1.45),h=font*1.42;
   oc.shadowColor='#ffce67';oc.shadowBlur=6+Math.max(...live.map(b=>b.flash))*45;
   oc.beginPath();oc.roundRect(-w/2,-h/2,w,h,h/2);oc.fillStyle='#fff1be';oc.fill();
   oc.shadowBlur=0;oc.fillStyle='#57311c';
 }
 oc.fillText(basket.name,0,0,cam.s*(basket.front?2.18:1.99));oc.restore()
 }
 oc.restore();
 if(!playing){
  const item=trayFocus||pendingVariant;
  if(item){
   const [x,y]=trayLocation(item),w=cam.s*(item.large?2.37:1.90),h=Math.max(10,cam.s*(item.single?1.12:.41));
   oc.save();oc.translate(x,y);oc.beginPath();oc.roundRect(-w/2,-h/2,w,h,6);oc.strokeStyle='#fffcec';oc.lineWidth=4;oc.stroke();oc.strokeStyle='#247c64';oc.lineWidth=1.9;oc.stroke();oc.restore();
  }
  drawBallHints()
 }
}
function restingShelves(arr){
 for(const row of racks){if(preset==='empty'&&row!==racks[1])continue;
  const {x,y,z}=row;
  const wood=[.86,.65,.399],edge=[.656,.434,.238],top=[.97,.804,.55];
  function plank(d,b,h,col){
   solidBox(arr,x-1.084,y-d,b,2.168,d*2,h,col);
   for(const sign of [-1,1])circle(arr,x+1.084*sign,y,b,d,h,col,32)
  }
  plank(.417,z-.186,.09,edge);plank(.438,z-.115,.109,wood);plank(.404,z-.01,.04,top);
  for(const u of [-.857,.857]){
   circle(arr,x+u,y,row.floor,.092,z-row.floor-.18,edge,20);
   circle(arr,x+u,y,row.floor,.137,.065,wood,20)
  }
  for(let i=0;i<4;i++){
   const X=x+(i-1.5)*.715;
   circle(arr,X,y,z+.03,.301,.015,edge,30);
   circle(arr,X,y,z+.046,.25,.01,[.49,.33,.22],30)
  }
 }
}

function controlAnchors(){return []}
function oval(x,y,r,fill,stroke,weight=1){
 oc.beginPath();oc.arc(x,y,r,0,TAU);if(fill){oc.fillStyle=fill;oc.fill()}
 if(stroke){oc.strokeStyle=stroke;oc.lineWidth=weight;oc.stroke()}
}
function caption(q,t,bg,ink,size=12){
 oc.font='600 '+size+'px "Microsoft YaHei",system-ui';oc.textBaseline='middle';oc.textAlign='center';
 const w=t.length*(size+.4)+17,h=size+11,x=clamp(q[0],w/2+2,width-w/2-2),y=clamp(q[1],h/2+3,height-h/2-2);
 oc.beginPath();if(oc.roundRect)oc.roundRect(x-w/2,y-h/2,w,h,h/2);else oc.rect(x-w/2,y-h/2,w,h);
 oc.fillStyle=bg;oc.fill();oc.fillStyle=ink;oc.fillText(t,x,y+.5);
}
function traceTrack(p,shade,fill){
 const pts=[];
 for(const side of [1,-1])for(let i=0;i<=18;i++){
  const t=side===1?i/18:1-i/18,a=p.rot*Math.PI/2+(p.kind==='bend'?t*Math.PI/2:0),q=point(p,t,.555);
  pts.push(screen([q[0]-.68*side*Math.sin(a),q[1]+.68*side*Math.cos(a),q[2]]));
 }
 oc.beginPath();pts.forEach(([x,y],i)=>i?oc.lineTo(x,y):oc.moveTo(x,y));oc.closePath();
 oc.lineJoin='round';oc.fillStyle=fill;oc.fill();
 oc.lineWidth=4.6;oc.strokeStyle='#fff8e7df';oc.stroke();oc.lineWidth=2.45;oc.strokeStyle=shade;oc.stroke();
}
function drawOverlay(){
 oc.setTransform(dpr,0,0,dpr,0,0);oc.clearRect(0,0,width,height);
 if(playing){
  if(shot?.over){const [x,y,r,m]=shot.over;oval(x,y,r,'rgb('+paint[m].map(v=>Math.round(v*255))+')','#fff1c1',1.5)}
  for(const b of balls){
   if(!b.flash||b.done)continue;
   const p=pieces.find(p=>p.id===b.current);if(!p)continue;
   const q=screen(point(p,b.t,.56));
   oc.globalAlpha=clamp(b.flash*7,0,1);oval(q[0],q[1],cam.s*.27+4+(1-b.flash/.15)*10,null,'#fff4b7',2.2);oc.globalAlpha=1;
  }
  return;
 }
 if(orbit)return;
 const p=pieces.find(p=>p.id===selected);
 if(p&&!hover&&!pending){
  traceTrack(p,'#246f59','#fffbd911');
  for(const end of [0,1]){const q=screen(point(p,end,.55));oval(q[0],q[1],4.5,'#fff9dd','#246f59',1.6)}
 }
 if(pending||hover){
  for(const socket of openSnapPorts(hover?.id||0)){
   if(forceNew)break;
   const q=screen(point(socket.piece,socket.after?1:0,.50));
   const lit=socket.piece.id===hover?.snapPort?.piece.id&&socket.after===hover?.snapPort?.after;
   oval(q[0],q[1],lit?8:5,lit?'#197658':'#fffbeca8',lit?'#fff':'#428871',2);
  }
 }
 if(hover){
  const good=hover.valid,ink=good?'#207359':'#b34e31',q=screen(point(hover,.5,.65));
  traceTrack(hover,ink,good?'#58ce843b':'#e6755155');
  caption([q[0],q[1]-Math.max(22,cam.s*.71)],good?(hover.replacement?'换成这块':hover.snap?'接在这里':'放在这里'):(hover.full?'已放满':'放不下'),ink,'#fffdf4',11)
 }
}
function coords(e){const r=canvas.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]}
function restingPoint(x,y){for(const z of [3.3,2.45,2,1.99,1.5,GROUND]){let q=atHeight(x,y,z);if(Math.abs(floorAt(q[0],q[1])-z)<.035)return q}return atHeight(x,y,GROUND)}

function dynamic(){
 const arr=[...trayMesh];const ca=Math.cos(az),sa=Math.sin(az);for(let i=0;i<arr.length;i+=9)for(let j=i;j<=i+3;j+=3){const x=arr[j],y=arr[j+1];arr[j]=x*ca-y*sa;arr[j+1]=x*sa+y*ca}restingShelves(arr);const ghost=hover?.valid&&!hover.replacement?hover:null;
 const connected=(p,end)=>ghost?.snapPort?.piece?.id===p.id&&ghost.snapPort.after===end;
 pieces.forEach(p=>makeTrack(p,arr));
 for(const p of starts())if(!connected(p,false))makeFacility(p,false,arr);
 bowls.clear();
 for(const p of pieces)if(!nextPiece(p)&&!connected(p,true)){
 const offset=arr.length;makeFacility(p,true,arr);
 bowls.set(p.id,{offset,f:facility(p,true),arr:new Float32Array(arr.slice(offset)),tilt:0})
 }
 if(ghost)makeTrack(ghost,arr,true);
 return new Float32Array(arr)
}
function attrib(buffer){gl.bindBuffer(gl.ARRAY_BUFFER,buffer);for(const [n,off] of [['aPos',0],['aNorm',12],['aColor',24]]){let i=gl.getAttribLocation(program,n);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,off)}}
function drawBuffer(buffer,n){if(n){attrib(buffer);gl.drawArrays(gl.TRIANGLES,0,n)}}
let dynamicData=new Float32Array();
let lastBoxAz;function render(){refreshGarden();setCabinet();if(!canvas.clientWidth||!canvas.clientHeight)return;camera();if(lastBoxAz!==az){geometryDirty=true;lastBoxAz=az}if(geometryDirty){dynamicData=dynamic();if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,dynamicBuffer);gl.bufferData(gl.ARRAY_BUFFER,dynamicData,gl.DYNAMIC_DRAW);dynamicCount=dynamicData.length/9;updateLighting(dynamicData)}geometryDirty=false}const ballData=ballGeometry();
 if(gl){moveToys();gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(program);gl.uniform3fv(gl.getUniformLocation(program,'uLamps'),stageLights());gl.uniform2f(gl.getUniformLocation(program,'uTray'),Math.cos(az),Math.sin(az));gl.uniform1f(gl.getUniformLocation(program,'uBoxWidth'),moz()?8.32:labMode()?6.7:11.57);for(const [n,v] of [['uRight',cam.right],['uUp',cam.up],['uForward',cam.forward],['uTarget',cam.target]])gl.uniform3fv(gl.getUniformLocation(program,n),v);gl.uniform2f(gl.getUniformLocation(program,'uScale'),2*cam.s/width,2*cam.s/height);gl.uniform2f(gl.getUniformLocation(program,'uShift'),2*cam.mid[0]/width-1,1-2*cam.mid[1]/height);gl.uniform1f(gl.getUniformLocation(program,'uPerspective'),perspective?1:0);gl.uniform1f(gl.getUniformLocation(program,'uDistance'),cam.distance);const tableUniform=gl.getUniformLocation(program,'uRoomTable');for(const r of visibleRoom()){gl.uniform1f(tableUniform,r.name==='table'?1:2);drawBuffer(r.buffer,r.count)}gl.uniform1f(tableUniform,0);drawBuffer(staticBuffer,staticCount);drawBuffer(dynamicBuffer,dynamicCount);const ba=new Float32Array(ballData);gl.bindBuffer(gl.ARRAY_BUFFER,ballBuffer);gl.bufferData(gl.ARRAY_BUFFER,ba,gl.DYNAMIC_DRAW);gl.uniform1f(tableUniform,3);drawBuffer(ballBuffer,ba.length/9)}else fallbackRender(dynamicData,ballData);drawOverlay();drawTrayHints();workshopMarks();toyMarks();tabs();theatre();demoLayer();showKeys();if(guideIndex>=0)guideLayout();positionTools()}
// Canvas 2D path for the orthographic scene. Packed mesh format is xyz, normal, rgb.
// The scene, the current build, and the transient marbles have separate lifetimes.
function fallbackRender(data, ba) {
  const dw = canvas.width, dh = canvas.height;
  if (!dw || !dh || !cam) return;
  const ctx = canvas.getContext('2d');
  if (!ctx || !ctx.createImageData) return;

  // Supersample small windows, but cap the two colour/depth pairs at ~36 MiB.
  // A separate, smaller scratch surface is used only while orbiting. Releasing
  // the pointer or leaving orbit restores the fully sampled build immediately.
  const orbiting = typeof drag!=='undefined' && drag?.kind==='camera' && drag.moved;
  const budget = orbiting ? 470000 : 2304000;
  const ratio = Math.min(orbiting ? .8 : 2, Math.sqrt(budget / (width * height)));
  const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
  const slot = orbiting ? 'motion' : 'still';
  let cache = fallbackRender[slot];
  if (!cache || cache.w !== w || cache.h !== h || cache.dw !== dw || cache.dh !== dh) {
    const stage = (w === dw && h === dh) ? canvas : document.createElement('canvas');
    if (stage !== canvas) { stage.width = w; stage.height = h; }
    const target = stage.getContext('2d'), image = target.createImageData(w, h);
    cache = fallbackRender[slot] = {
      w, h, dw, dh, stage, target, image, colour:new Uint32Array(image.data.buffer),
      depth:new Float32Array(w*h), baseColour:new Uint32Array(w*h), baseDepth:new Float32Array(w*h),
      previous:[], undo:[]
    };
  }
  const switched = cache !== fallbackRender.cache;
  fallbackRender.cache = cache;
  const {colour, depth, image, stage, target, undo} = cache;
  const R = cam.right, U = cam.up, F = cam.forward, T = cam.target;
  const rx = cam.s*w/width, ry = cam.s*h/height;
  const mx = cam.mid[0]*w/width-.5, my = cam.mid[1]*h/height-.5;
  const key = [rx,ry,mx,my,...R,...U,...F,...T,roomEnabled].join(',');
  const repaint = cache.key !== key || cache.world !== fallbackData || cache.room !== roomBuffers;
  const rebuild = repaint || cache.dynamic !== data;
  const dirty = [];

  // A small world-space texture is shared across all camera positions. It contains
  // only the table grain and two soft contact shadows, never any scene geometry.
  if (!fallbackRender.oak) {
    const oak = fallbackRender.oak = new Float32Array(832*768);
    for (let j=0; j<768; ++j) {
      const y = (j+.5)/32-12;
      const by = Math.max(0,Math.abs(y-.10)-6.55), ty = Math.max(0,Math.abs(y+11.18)-1.945);
      for (let i=0; i<832; ++i) {
        const x = (i+.5)/32-13;
        const bx = Math.max(0,Math.abs(x-.08)-8.4), tx = Math.max(0,Math.abs(x-.08)-5.85);
        const shadow = .185*Math.exp(-Math.max(0,Math.hypot((x-.08)/11.289,(y-.975)/8.4448)-1)*32) + .15*Math.exp(-Math.sqrt(tx*tx+ty*ty)*4);
        const wave = y*17 + Math.sin(1.18*x+.7*y)*1.12 + Math.sin(x*3.3+y*1.2)*.29;
        oak[j*832+i] = 1-shadow+.010*Math.sin(wave)+.011*Math.sin(.31*wave)+.004*Math.sin(2.3*wave);
      }
    }
  }

  // Rasterise scanline spans, interpolating signed depth at each pixel centre.
  // No centroid sorting, so even a room-sized floor cannot cover a nearer tabletop.
  function raster(mesh, kind) {
    if (!mesh || !mesh.length) return;
    const background = kind===1, table = kind===2, marble = kind===3, oak = fallbackRender.oak;
    const ax=R[0]*rx, ay=R[1]*rx, az=R[2]*rx, bx=-U[0]*ry, by=-U[1]*ry, bz=-U[2]*ry;
    const fx=F[0], fy=F[1], fz=F[2];
    const ox=mx-ax*T[0]-ay*T[1]-az*T[2], oy=my-bx*T[0]-by*T[1]-bz*T[2], od=-fx*T[0]-fy*T[1]-fz*T[2];
    const txStep=32*R[0]/rx, tyStep=32*R[1]/rx;
    let box;
    for (let i=0; i<mesh.length; i+=27) {
      // One dirty rectangle per sphere; the size only controls upload granularity.
      if (marble && i%12960===0) { box=[w,h,-1,-1]; dirty.push(box); }
      const X=mesh[i],Y=mesh[i+1],Z=mesh[i+2], A=mesh[i+9],B=mesh[i+10],C=mesh[i+11], P=mesh[i+18],Q=mesh[i+19],S=mesh[i+20];
      let x0=ax*X+ay*Y+az*Z+ox, x1=ax*A+ay*B+az*C+ox, x2=ax*P+ay*Q+az*S+ox;
      if (Math.max(x0,x1,x2)<0 || Math.min(x0,x1,x2)>w-1) continue;
      let y0=bx*X+by*Y+bz*Z+oy, y1=bx*A+by*B+bz*C+oy, y2=bx*P+by*Q+bz*S+oy;
      if (Math.ceil(Math.min(y0,y1,y2))>Math.floor(Math.max(y0,y1,y2)) || Math.max(y0,y1,y2)<0 || Math.min(y0,y1,y2)>h-1) continue;
      const area=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0);
      if (Math.abs(area)<1e-7) continue;
      const d0=fx*X+fy*Y+fz*Z+od, da=fx*A+fy*B+fz*C+od-d0, db=fx*P+fy*Q+fz*S+od-d0;
      const stepX=(da*(y2-y0)-db*(y1-y0))/area, stepY=(db*(x1-x0)-da*(x2-x0))/area;
      const origin=d0-x0*stepX-y0*stepY;
      let nx=mesh[i+3], ny=mesh[i+4], nz=mesh[i+5];
      if (nx*fx+ny*fy+nz*fz<0) { nx=-nx; ny=-ny; nz=-nz; }
      const sun=Math.max(0,-.405*nx-.475*ny+.781*nz);
      const light=.646+.085*Math.max(nz,0)+.333*sun+.045*Math.max(nx,0);
      const gain=255*light*(background ? .78 : 1);
      const gleam=marble?44*Math.pow(Math.max(0,-.24*nx-.74*ny+.625*nz),18):0;
      const r=Math.min(254,mesh[i+6]*gain+(background?58:7)+gleam+.5);
      const g=Math.min(254,mesh[i+7]*gain+(background?55:6)+gleam+.5);
      const b=Math.min(254,mesh[i+8]*gain+(background?51:5)+gleam+.5);
      const rgb=0xff000000|(b<<16)|(g<<8)|r;
      const grain=table && nz>.88 && Math.abs(Z+.55)<.008 && Math.abs(C+.55)<.008 && Math.abs(S+.55)<.008;
      let t;
      if (y0>y1) {t=y0;y0=y1;y1=t;t=x0;x0=x1;x1=t;}
      if (y1>y2) {t=y1;y1=y2;y2=t;t=x1;x1=x2;x2=t;}
      if (y0>y1) {t=y0;y0=y1;y1=t;t=x0;x0=x1;x1=t;}
      const ab=(x1-x0)/(y1-y0 || 1), ac=(x2-x0)/(y2-y0), bc=(x2-x1)/(y2-y1 || 1);
      const bottom=Math.min(h-1,Math.floor(y2));
      for (let y=Math.max(0,Math.ceil(y0)); y<=bottom; ++y) {
        const a=x0+(y-y0)*ac, bEdge=y<y1?x0+(y-y0)*ab:x1+(y-y1)*bc;
        const left=Math.max(0,Math.ceil(Math.min(a,bEdge)-1e-6)), right=Math.min(w-1,Math.floor(Math.max(a,bEdge)+1e-6));
        if (right<left) continue;
        let j=y*w+left, last=y*w+right, d=origin+y*stepY+left*stepX;
        if (grain) {
          const q=(my-y)/ry, k=(Z-T[2]-q*U[2])/fz;
          let tx=32*(T[0]+13+q*U[0]+k*fx)+(left-mx)*txStep;
          let ty=32*(T[1]+12+q*U[1]+k*fy)+(left-mx)*tyStep;
          for (;j<=last;++j,d+=stepX,tx+=txStep,ty+=tyStep) {
            if (d<depth[j]) continue;
            const shade=oak[(ty|0)*832+(tx|0)] || 1;
            depth[j]=d;
            colour[j]=0xff000000|(Math.min(255,b*shade)<<16)|(Math.min(255,g*shade)<<8)|Math.min(255,r*shade);
          }
        } else if (marble) {
          if (left<box[0]) box[0]=left;
          if (y<box[1]) box[1]=y;
          if (right>box[2]) box[2]=right;
          if (y>box[3]) box[3]=y;
          for (;j<=last;++j,d+=stepX) if (d>=depth[j]) {
            undo.push(j,colour[j],depth[j]);
            depth[j]=d; colour[j]=rgb;
          }
        } else {
          for (;j<=last;++j,d+=stepX) if (d>=depth[j]) {depth[j]=d; colour[j]=rgb;}
        }
      }
    }
  }

  if (repaint) {
    depth.fill(-Infinity); colour.fill(0);
    raster(fallbackData,0);
    for (const room of visibleRoom()) raster(room.data,room.name==='table'?2:1);
    cache.baseColour.set(colour); cache.baseDepth.set(depth);
    cache.key=key; cache.world=fallbackData; cache.room=roomBuffers;
  } else if (rebuild) {
    colour.set(cache.baseColour); depth.set(cache.baseDepth);
  }
  if (rebuild) { raster(data,0); cache.dynamic=data; }
  raster(ba,3);

  // Upload just the old and new marble footprints during playback. Clip in
  // destination pixels so fractional browser zoom cannot leave a one-pixel seam.
  const boxes = (rebuild || switched) ? [[0,0,w-1,h-1]] : cache.previous.concat(dirty);
  const scaled=stage!==canvas;
  if (scaled) {ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();}
  for (const [a,b,c,d] of boxes) {
    if (a>c || b>d) continue;
    const x=Math.max(0,a-3), y=Math.max(0,b-3), endX=Math.min(w,c+4), endY=Math.min(h,d+4);
    target.putImageData(image,0,0,x,y,endX-x,endY-y);
    if (scaled) {
      const x0=Math.floor(x*dw/w), y0=Math.floor(y*dh/h);
      ctx.rect(x0,y0,Math.ceil(endX*dw/w)-x0,Math.ceil(endY*dh/h)-y0);
    }
  }
  if (scaled) {
    ctx.clip(); ctx.clearRect(0,0,dw,dh); ctx.imageSmoothingEnabled=true;
    ctx.drawImage(stage,0,0,dw,dh); ctx.restore();
  }
  cache.previous=dirty;
  for (let i=undo.length; i>0; i-=3) {
    const p=undo[i-3]; colour[p]=undo[i-2]; depth[p]=undo[i-1];
  }
  undo.length=0;
}

function pick(x,y){
 let nearest=null;
 for(const p of pieces){
  const q=screen(point(p,.5,.45)),d=Math.hypot(x-q[0],y-q[1]);
  if(d<cam.s*.15&&(!nearest||d<nearest.d))nearest={d,p};
 }
 if(nearest)return nearest.p;
 let best=null;for(let p of pieces)for(let t=0;t<=1.001;t+=.08){let q=screen(point(p,t,.34)),d=Math.hypot(x-q[0],y-q[1]);if(d<Math.max(9,cam.s*.58)&&(!best||d<best.d-1||(Math.abs(d-best.d)<1&&q[2]>best.depth)))best={p,d,depth:q[2]}}return best?.p}
// The shelves belong to the launch towers. Every marble can also be transferred to a newly built route.
const racks=[{x:-5,y:3.72,z:4.63,floor:3.30,voice:0},{x:0,y:2.85,z:4.26,floor:3.91,voice:1},{x:5.82,y:2.70,z:4.32,floor:3.3,voice:2}];
const paint={wood:[.83,.396,.223],metal:[.556,.731,.861],cork:[.932,.672,.266],acrylic:[.215,.715,.563]};
let supplies;const allSupplies=supplies=racks.flatMap((rack,k)=>MATS.map(([mat,title],i)=>({rack:k,mat,title,pos:[rack.x+(i-1.5)*.715,rack.y,rack.z+.349]})));
let holding=null,ballHover=null,ballEdit=null,mouseSpot=null;
const matTitle=m=>MATS.find(v=>v[0]===m)[1]+'球';
function seat(root,i=0){
 const f=facility(root,false),sgn=f.x>0?-1:1;
 return [f.x+sgn*.79*(i%4),f.y,f.z+.552+.70*Math.floor(i/4)]
}
function bench(){
 const roots=starts();
 return roots.flatMap(root=>{
  const line=balls.filter(b=>b.start===root.id);
  return Array.from({length:1},(_,i)=>{
   const pos=seat(root,i),q=screen(pos);
   return {root,index:i,id:line[i]?.id,mat:line[i]?.mat,pos,x:q[0],y:q[1],extra:i>0&&!line[i]}
  })
 })
}
function drawMarble(arr,q,r,mat){
 const first=arr.length;
 sphere(arr,q[0],q[1],q[2],r,paint[mat],20,12);
 for(let i=first;i<arr.length;i+=9){
  const x=(arr[i]-q[0])/r,y=(arr[i+1]-q[1])/r,z=(arr[i+2]-q[2])/r;
  const a=x*4+y*5+z*12;
  const bump=mat==='wood'?.049*Math.cos(a+Math.sin(x*4)):mat==='metal'?.09*Math.sin(a*.41):mat==='cork'?.063*Math.cos(x*248+y*131+z*48):.015*Math.sin(a);
  for(let j=0;j<3;j++){arr[i+3+j]=(arr[i+j]-q[j])/r;arr[i+6+j]=clamp(arr[i+6+j]+bump,0,1)}
 }
}
function toyMotion(out,b,p,q){
 const t=b.t||0, hits=trackHits(p), rate=songRate(b,p);
 if(reducedMotion())return;
 const color=TYPES[p.kind].color;
 if(p.plain)return;
 if(p.kind==='rhythm'||p.kind==='pitch'){
   for(let i=hits.length-1;i>=0;i--){
     if(hits[i]>t||p.muted?.[i])continue;
     const age=(t-hits[i])/rate;
     if(age>.38)break;
     let end=1;
     for(let j=i+1;j<hits.length;j++)if(!p.muted?.[j]){end=hits[j];break}
     const span=Math.min(.38,(end-hits[i])/rate),u=age/span;
     if(u<1){
       const note=p.score?.[i]?.midi;
       const level=note!=null?clamp((note-[72,48,60][b.voice??0]+2)/12,0,1):(p.notes?.[i]??i%5)/4;
       const h=(p.kind==='pitch'?.18+.47*level:.395)*Math.min(1,span/.24);
       q[2]+=4*u*(1-u)*h;
     }
     if(age<.21){
       const w=.12+.42*age/.21;
       inlay(out,p,Math.max(0,hits[i]-.045),Math.min(1,hits[i]+.045),-w,w,.285,[1,.88,.46])
     }
     break
   }
 }else if(p.kind==='curve'||p.kind==='ramp'){
   const slow=p.kind==='curve',len=slow?.14*(p.sustain??1.38):.09*pieceRate(p);
   for(let i=0;i<10;i++){
     const a=t-len*(i+1)/10,d=t-len*i/10;
     if(d<=0)break;
     const w=(1-i/11)*(slow?.155:.067);
     for(const offset of slow?[0]:[-.16,.16])inlay(out,p,Math.max(0,a),d,offset-w,offset+w,.312,color.map((v,j)=>v+([1,.95,.76][j]-v)*(1-i/12)))
   }
 }else if(p.kind==='rest'){
   const w=.09*Math.sin(Math.PI*t);
   for(const side of [-1,1])for(const d of [-.03,.03])if(t>.05&&t<.95)inlay(out,p,t+d-.012,t+d+.012,side*.39-w,side*.39+w,.565,[1,.99,.86])
 }
}


function ballGeometry(){
 const arr=[];
 for(const s of supplies)drawMarble(arr,s.pos,.294,s.mat);
 const counts=new Map();
 for(const b of balls){
  const p=pieces.find(p=>p.id===(playing?b.current:b.start));
  if(!p)continue;
  const index=counts.get(b.start)||0;counts.set(b.start,index+1);
  if(holding?.id===b.id&&holding.moved)continue;
  let q,r=.277;
  if(!playing||b.launch<1){
   const a=seat(p,index),end=point(p,0,.50),t=playing?b.launch:0;
   q=a.map((v,i)=>v+(end[i]-v)*t);r=.285-t*.035;
  }else if(b.collect!=null){
   const f=facility(p,true),a=point(p,1,.50),end=[f.x,f.y,f.z+.51],t=b.collect;
   q=a.map((v,i)=>v+(end[i]-v)*t);r=.247;
  }else if(b.rewind){const a=b.rewind;q=a.start.map((v,i)=>v+(a.end[i]-v)*a.t+(i===2?1.25*Math.sin(a.t*Math.PI):0))}else{q=ride(b,p);r=.249;toyMotion(arr,b,p,q);if(p.kind==='spring')q[2]+=(reducedMotion()?.24:1.54)*4*b.t*(1-b.t)}
  if(playing&&shot?.id===b.id&&b.launch<1){
   const k=Math.pow(1-b.launch,4),dy=shot.dy*k/cam.s,dx=shot.dx*k/cam.s;
   q=q.map((v,j)=>v+cam.right[j]*dx-cam.up[j]*dy+(j===2?Math.sin(b.launch*Math.PI)*.5*shot.power:0));
   if(b.launch<.4){const s=screen(q);shot.over=[s[0],s[1],r*cam.s,b.mat]}else shot.over=null
  }
  if(playing&&!b.done&&preset==='empty')noteHalo(arr,q,b.halo);drawMarble(arr,q,r,b.mat)
 }
 return arr
}
function hitBall(x,y){
 const range=clamp(cam.s*.375,11,37);
 let best=null;
 function offer(item,X,Y){
  const d=Math.hypot(X-x,Y-y);if(d<range&&(!best||d<best.d))best={...item,d,x:X,y:Y}
 }
 for(const a of supplies)offer(a,...screen(a.pos));
 for(const v of bench())if(v.id)offer(v,v.x,v.y);
 return best
}
function ballTarget(x,y){
 if(holding?.id&&supplies.some(a=>{const q=screen(a.pos);return Math.abs(x-q[0])<cam.s*.455&&Math.abs(y-q[1])<cam.s*.64}))return {back:true};
 const opts=bench().map(s=>({...s,d:Math.hypot(s.x-x,s.y-y)}));
 return opts.filter(s=>s.d<(holding?.hand?Math.max(27,cam.s*.78):Math.max(15,cam.s*.56))).sort((a,b)=>a.d-b.d)[0]
}
// Visual guidance only. ballTarget() still decides whether and where a drop lands.
function drawPortHints(rad,target){
  if(!holding)return;
  const slots=bench().filter(s=>holding.id!=null||balls.length<8||s.id!=null);
  const ports=slots.filter(s=>s.index===0);
  if(!ports.length)return;
  const distance=(s,x,y)=>Math.hypot(s.x-x,s.y-y);
  const nearest=(list,score)=>list.reduce((best,s)=>!best||score(s)<score(best)?s:best,null);
  let focus=target?.root;
  if(!focus&&!target?.back){
    // The player can move a launch platform or split a track. Use its current
    // projection, gently preferring the matching voice if ports are close.
    const rack=racks[holding.rack];
    if(rack){
      const [x,y]=screen([rack.x,rack.y,rack.z]);
      focus=nearest(ports,s=>distance(s,x,y+cam.s)+Math.max(0,y-s.y)
        -(s.root.voice===rack.voice ? .42*cam.s : 0)).root;
    }else focus=holding.root;
    if(holding.moved){
      const gap=s=>distance(s,holding.x,holding.y);
      const near=nearest(slots,gap);
      if(!focus||gap(near)<Math.max(32,cam.s*1.58))focus=near.root;
    }
  }
  oc.save();
  const cream='#fff8dd',mint='#247b67';
  for(const p of ports){
    if(p.root===focus)continue;
    oval(p.x,p.y,rad+1,null,'#fff9dc88',1.3);
  }
  for(const s of slots){
    if(s.root!==focus)continue;
    const over=target?.root===s.root&&target.index===s.index;
    const r=(s.extra ? .79 : 1)*rad+(over?3:1);
    if(over)oval(s.x,s.y,rad+5,null,'#fff7cba8',3);
    oval(s.x,s.y,r,s.id==null?(over?mint:'#fff8dde8'):null,cream,3.6);
    oval(s.x,s.y,r,null,mint,over?2:1.35);
    if(s.id==null){
      oc.font='600 '+Math.max(13,Math.round(rad*1.2))+'px system-ui';
      oc.fillStyle=over?cream:mint;
      oc.fillText('+',s.x,s.y-1);
    }
  }
  oc.restore();
}

function drawBallHints(){
 const rad=clamp(cam.s*.348,9,33);
 oc.save();oc.textBaseline='middle';oc.textAlign='center';
 if(!playing){
  for(const v of bench()){
   if(!v.id||v.index===0||(holding?.id===v.id&&holding.moved))continue;
   const r=cam.s*.285;
   oc.beginPath();oc.ellipse(v.x,v.y+r*.72,r*1.19,r*.52,0,0,Math.PI);oc.lineWidth=Math.max(3,cam.s*.13);oc.strokeStyle='#9f6b36';oc.stroke();
   oc.lineWidth=Math.max(2,cam.s*.066);oc.strokeStyle='#efbd73';oc.stroke();
   if(v.index>1||Math.abs(v.root.x)<1){
    const g=oc.createRadialGradient(v.x-r*.3,v.y-r*.36,0,v.x,v.y,r);
    const rgb=paint[v.mat].map(n=>Math.floor(n*255));g.addColorStop(0,'#fffcea');g.addColorStop(.4,'rgb('+rgb+')');g.addColorStop(1,'rgb('+rgb.map(a=>Math.floor(a*.56))+')');oval(v.x,v.y,r,g,null)
   }
  }
 }
 if(returning?.pos)oval(...returning.pos,rad*.85,'rgb('+paint[returning.mat].map(v=>Math.round(v*255))+')','#fff5cc',1.5);
 if(holding){
  const target=ballTarget(holding.x,holding.y);
  if(holding.id&&holding.moved&&!target?.back&&(!target||target.id===holding.id))elastic(holding,rad);else drawPortHints(rad,target);
  if(holding.moved){
   const {x,y,mat}=holding,r=rad*1.04;
   const grad=oc.createRadialGradient(x-r*.28,y-r*.40,r*.03,x,y,r);
   const rgb=paint[mat].map(n=>Math.round(n*255));
   grad.addColorStop(0,'#fff9e5');grad.addColorStop(.34,'rgb('+rgb+')');grad.addColorStop(1,'rgb('+rgb.map(n=>Math.round(n*.57))+')');
   oval(x,y,r,grad,'#fff7e9',1.8);
   const label=target?.back?'放回球架':target?.id?(target.id===holding.id?'原位':'换球'):target?'放入轨道':holding.id?'拖回木架可收起':'拖到发光的投球口';
   if(!holding.id||target?.back||target?.id&&target.id!==holding.id)caption([x,y-r-18],label,target?'#226e57':'#594433ed','#fffdf0',12)
  }else{
   oval(holding.x,holding.y,rad+1,null,'#fffbe6',2.6);
   caption([holding.x,holding.y-rad-15],holding.id?'向下拉，松手弹球':'拖到投球口换球','#246e58','#fffdf6',11)
  }
 }else if(ballHover&&!pending&&!drag&&!ballEdit){
  const a=ballHover;
  oval(a.x,a.y,rad+1,null,'#fffbee',2.3);
  caption([a.x,a.y-rad-17],matTitle(a.mat)+(a.id?' · 向下拉，松手弹球':' · 拖去投球'), '#50402ce8','#fff9e9',11)
 }else if(ballEdit){
  const a=bench().find(s=>s.id===ballEdit);
  if(a)oval(a.x,a.y,rad+1,null,'#fffbdf',3)
 }
 oc.restore()
}
function clearBall(){holding=ballHover=ballEdit=null;$('#ballEditor').hidden=true;canvas.style.cursor='default'}
function resetBallRate(b,root){
 const role=routeVoice(root),ref=root.reference||balls.find(a=>a.start===root.id&&a.id!==b.id)?.reference||1;
 b.speed=b.speed/(b.reference||1)*ref;b.reference=ref;b.start=root.id;
 b.voice=role;b.octave=role===1?.5:1;b.gain=[.85,.69,.58][role]??.75;
}
function putBall(x,y){
 const t=ballTarget(x,y),a=holding;clearBall();
 if(!t){render();notify('没有放入轨道，小球已归位');return}
 if(t.back){balls=balls.filter(b=>b.id!==a.id);change();notify('小球已收起');return}
 const old=balls.find(b=>b.id===a.id),dest=balls.find(b=>b.id===t.id),before=dest?.mat;
 if(dest){
  if(old&&old!==dest){[old.mat,dest.mat]=[dest.mat,old.mat]}
  else {if(before!==a.mat)backHome(t,before);dest.mat=a.mat}
 }else if(old){
  resetBallRate(old,t.root);
  balls=balls.filter(b=>b!==old).concat(old)
 }else{
  if(balls.length>=8){notify('最多放 8 颗球，拖回球架可以收起');render();return}
  const next={id:nextBall++,mat:a.mat,speed:1};resetBallRate(next,t.root);balls.push(next)
 }
 change();if(guideIndex<0){try{initAudio();setTimeout(()=>{if(!playing)tone(midiHz(72),a.mat,1.4,1,.28)},65)}catch{}}if(!teachBall(before,a.mat,t))notify((dest?old?'已交换小球':'已换成':'已放入')+matTitle(a.mat));
}
function editBall(id){
 clearBall();const b=balls.find(b=>b.id===id),spot=bench().find(s=>s.id===id);if(!b||!spot)return;
 ballEdit=id;
 const el=$('#ballEditor');el.hidden=false;
 $('#marbleTitle').textContent=matTitle(b.mat)+' · '+(spot.root.voice!=null?VOICE_NAMES[spot.root.voice]+'声部':'路线 '+(starts().indexOf(spot.root)+1));
 el.style.left=clamp(spot.x-el.offsetWidth/2,9,width-el.offsetWidth-9)+'px';
 el.style.top=clamp(spot.y+cam.s*.42+8,8,height-el.offsetHeight-14)+'px';render()
}
$('#marbleAway').onclick=()=>{balls=balls.filter(b=>b.id!==ballEdit);clearBall();change()};
$('#marbleClose').onclick=()=>{clearBall();render()};
function ballDown(x,y,e){
 if(playing||pending||drag)return false;
 if(holding&&holding.tap){
  if(ballTarget(x,y)){putBall(x,y);return true}
  clearBall();render()
 }
 const hit=hitBall(x,y);if(!hit)return false;
 selected=null;clearBall();trayFocus=null;selectedUI();
 holding={...hit,hand:e.pointerType==='hand',ox:hit.x,oy:hit.y,pointer:e.pointerId,moved:false,tap:false};
 if(e.pointerId!=null)canvas.setPointerCapture?.(e.pointerId);
 render();return true
}
function ballMove(x,y,e){
 if(playing||pending||drag)return false;
 if(holding){
  if(holding.pointer!=null&&e.pointerId!=null&&e.pointerId!==holding.pointer)return true;
  if(!holding.moved&&Math.hypot(x-holding.ox,y-holding.oy)>(holding.hand?9:4))holding.moved=true;
  if(holding.moved){holding.x=x;holding.y=y;canvas.style.cursor='grabbing';render()}
  return true
 }
 const a=hitBall(x,y);
 if(a?.id!==ballHover?.id||a?.mat!==ballHover?.mat||a?.rack!==ballHover?.rack){ballHover=a;render()}
 if(a){setTrayFocus(null);canvas.style.cursor='grab';return true}
 return false
}
function ballUp(x,y,e){
 if(!holding||holding.tap||e.pointerId!=null&&holding.pointer!==e.pointerId)return;
 if(holding.id&&holding.moved){
  const target=ballTarget(x,y),power=pullPower(holding);
  if(power&&!target?.back&&(!target||target.id===holding.id)){launchBall(holding,power);return}
  if(!target){clearBall();render();return}
 }
 if(holding.moved||Math.hypot(x-holding.ox,y-holding.oy)>(holding.hand?9:4))putBall(x,y);
 else if(holding.id)editBall(holding.id);
 else{holding.tap=true;holding.pointer=null;render()}
}


function replaceTarget(kind,x,y){
 if(forceNew)return null;
 let best=null,limit=Math.max(11,cam.s*.49);
 for(const p of pieces)if(duoMatch(p,pendingVariant||defaultVariant(kind))){
  const q=screen(point(p,.5,.45)),d=Math.hypot(x-q[0],y-q[1]);
  if(d<limit){best=p;limit=d}
 }
 return best
}
function replacement(p,v){return duoReplace(p,v)}
function draftPlacement(kind,x,y){
  const variant=pendingVariant?.kind===kind?pendingVariant:defaultVariant(kind);
  const lessonDrop=trailDrop(variant,x,y);if(lessonDrop)return lessonDrop;const replacementTarget=replaceTarget(kind,x,y);
  const p={id:0,kind,rot:heldRotation??0,...variantData(variant)};
  // A point on a high bridge may be several world units from the ground below.
  // Compare projected destinations first, then use the matched socket's exact 3D height.
  if(labMode())return replacementTarget?trialReplacement(replacementTarget,variant):{...p,valid:false,replacement:true};const match=forceNew?null:screenSnap(p,x,y);
  if(replacementTarget){
    const center=screen(point(replacementTarget,.5,.45));
    if(!match || Math.hypot(x-center[0],y-center[1])<=match.snapCost+1){
      return trialReplacement(replacementTarget,variant);
    }
  }
  const result=match||freePlacement(p,x,y);
  if(pieces.length>=MAX_PIECES){result.valid=false;result.full=true}
  return result;
}

let heldRotation=null,heldPointer=null,trayFocus=null;

function openSnapPorts(id=0){
  const sockets=[];
  for(const piece of pieces){
    if(piece.id===id)continue;
    sockets.push({piece,after:false,...port(piece,false)});for(const out of outlets(piece))sockets.push({piece,after:true,...out});
  }
  return sockets.filter(a=>!sockets.some(b=>b.piece!==a.piece&&b.after!==a.after&&
    b.dir===a.dir&&Math.hypot(a.pos[0]-b.pos[0],a.pos[1]-b.pos[1],a.pos[2]-b.pos[2])<.035));
}

function screenSnap(p,x,y){
  const options=[],reach=clamp(cam.s*.66,15,48);
  for(const socket of openSnapPorts(p.id)){
    const {after,pos,dir}=socket;
    const rot=angle(dir-(!after&&p.kind==='bend'?1:0));
    if(heldRotation!==null && heldRotation!==rot)continue;
    const offset=rotate(local(p.kind,after?0:1,p),rot);
    const q={...p,x:pos[0]-offset[0],y:pos[1]-offset[1],z:pos[2]-offset[2],rot};
    if(p.kind==='spring'&&after&&q.z>=GROUND+.85)q.drop=.85;if(q.z-dropOf(q)<GROUND-.025)continue;
    const center=screen(point(q,.5,.38)),end=screen(point(q,after?0:1,.38));
    const dc=Math.hypot(x-center[0],y-center[1]),de=Math.hypot(x-end[0],y-end[1]);
    if(dc>reach && de>reach*.83)continue;
    options.push({...q,snap:true,snapPort:socket,snapCost:Math.min(dc,de+reach*.15)});
  }
  options.sort((a,b)=>a.snapCost-b.snapCost);
  for(const q of options)if(valid(q))return {...q,valid:true};
  return null;
}

function freePlacement(p,x,y){
  const drop=dropOf(p);
  // A moving bridge keeps its height away from sockets. A new piece rests on
  // the platform under its visible centre, including the rise of a ramp.
  const floor=restingPoint(x,y+cam.up[2]*cam.s*(.38+drop/2))[2];
  const z=p.id?Math.max(floor+drop,p.z):floor+drop;
  const center=atHeight(x,y,z-drop/2+.38),offset=rotate(local(p.kind,.5,p),p.rot);
  const raw={...p,x:snapGrid(center[0]-offset[0]),y:snapGrid(center[1]-offset[1]),z,snap:false};
  return {...raw,valid:valid(raw)};
}

function trialReplacement(target,variant){
 return {...target,kind:variant.kind,...variantData(variant),replacement:true,snap:false,valid:duoMatch(target,variant)}
}
function clearPlacement(){mozDrag=null;
  cancelToyPreview();
  clearBall();
  const pointer=drag?.pointerId;
  drag=null;pending=null;pendingVariant=null;forceNew=false;hover=null;
  heldRotation=null;heldPointer=null;trayFocus=null;
  canvas.style.cursor=orbit?'grab':'default';
  geometryDirty=true;
  if(pointer!=null&&canvas.hasPointerCapture?.(pointer))canvas.releasePointerCapture(pointer);
}

function cancelPlacement(){
  const active=!!(drag||hover||pending||trayFocus||forceNew);
  clearPlacement();
  selectedUI();render();
  return active;
}

function rotateHeld(delta=1){if(labMode())return false;
  if(!pending&&drag?.kind!=='piece')return false;
  heldRotation=angle((heldRotation??hover?.rot??drag?.original?.rot??0)+delta);
  if(drag?.kind==='piece')drag.moved=true;
  if(heldPointer)previewAt(...heldPointer);
  else render();
  return true;
}

function pickFromBox(item,newRoute=false){
  cancelToyPreview();
  clearPlacement();
  selected=null;pending=item.kind;pendingVariant=item;forceNew=newRoute;
  selectedUI();render();
  status(newRoute?'点空地开始新路线':'选好位置放下，也可再次点它放回盒中');
}

function previewAt(x,y){
  heldPointer=[x,y];
  const last=hover;
  if(drag?.kind==='piece'){
    const p={...drag.original,rot:heldRotation??drag.original.rot};
    const cx=x+drag.offsetX,cy=y+drag.offsetY;
    hover=screenSnap(p,cx,cy)||freePlacement(p,cx,cy);
  }else if(pending)hover=draftPlacement(pending,x,y);
  else return;
  if(x<0||x>width||y<0||y>height)hover.valid=false;
  canvas.style.cursor=hover.valid?'grabbing':'not-allowed';
  if(last && ['id','x','y','z','rot','valid','snap','replacement','variant'].every(k=>last[k]===hover[k]))return;
  geometryDirty=true;render();
}

function place(kind,x,y){let was=null;
  const v=pendingVariant?.kind===kind?pendingVariant:defaultVariant(kind);
  const a=draftPlacement(kind,x,y);
  if(!a.valid||x<0||x>width||y<0||y>height){
    cancelPlacement();
    notify(a.practice?'跟着星星，看看亮起的地方':labMode()?'拖到亮起来的彩色积木上':a.full?'积木已用完，先收回一块':a.replacement?'这里有点挤，换个地方试试':'这里放不下，已放回积木盒');
    return false;
  }
  let prior=null;
  if(a.replacement){
    const target=pieces.find(p=>p.id===a.id);
    if(target&&guideIndex>=0&&v.kind==="rhythm")prior={...target,hits:[...trackHits(target)]};
    if(target?.sourceNotes)was=JSON.parse(JSON.stringify(target));if(!target||!replacement(target,v)){cancelPlacement();notify('这里放不下，试试旁边的直道');return false}
    selected=target.id;gradeLab(target);
  }else{
    const m=add(kind,a);if(v.spec.plain){m.plain=true;m.hits=[.5]}
    if((!balls.length||forceNew||preset==='empty'&&!a.snap)&&balls.length<8){
      balls.push({id:nextBall++,mat:'wood',speed:1,reference:1,start:m.id});
    }
    if(kind==='pitch'){
      const base=60;m.noteIndex=v.spec.noteIndex;
      m.score=variantData(v,base).score;
    }
    selected=m.id;
  }
  if(workshop&&workshop.mode!=='done'){selected=null;clearPlacement();change();return true}clearPlacement();change();if(a.replacement&&guideIndex<0)showDemo(pieces.find(t=>t.id===selected));
  if(!teachTrack(v,a,pieces.find(p=>p.id===selected),prior)&&!sampleBall)notify((a.replacement?'已换成 ':a.snap?'接好啦 · ':'摆好啦 · ')+toyCopy(v,v.kind)[0]);
  return true;
}

function commitMove(x,y){if(labMode()){cancelPlacement();return}
  previewAt(x,y);
  const p=pieces.find(p=>p.id===drag.id),a=hover;
  if(locked(p)){cancelPlacement();return}if(!p||!a?.valid){cancelPlacement();notify('这里放不下，积木已回到原位');return}
  Object.assign(p,{x:a.x,y:a.y,z:a.z,rot:a.rot,snap:a.snap});
  clearPlacement();change();
  if(a.snap)notify('接好啦！');
}

function setTrayFocus(item){
  if(trayFocus?.id===item?.id)return;
  trayFocus=item||null;
  if(selected!=null||pending)return;else if(item)info(item.kind,item);
  else info(pending||pieces.find(p=>p.id===selected)?.kind);
  render();
}

$('#newRoute').onclick=()=>{if(labMode())return;
  if(playing)stop();
  closePanels();
  
  pickFromBox(defaultVariant(preset==='empty'?'pitch':'road'),true);
  notify('把积木放到空地上，也可以从盒里换一块');
};

canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(lessonFeedback||drag||e.isPrimary===false||e.button!==0)return;
  const [x,y]=coords(e),base={x,y,pointerId:e.pointerId,moved:false,threshold:e.pointerType==='hand'?10:e.pointerType==='touch'?7:4};
  closePanels();
  if(moz())return mozDown(x,y,e);if(workshop&&workshop.mode!=='done'){
    if(playing)return;
    const t=workshop,item=trayPick(x,y);
    if(t.mode==='switch'){
      const [u,w]=screen(point(t.target,.5,.45));
      if(Math.hypot(u-x,w-y)<Math.max(30,cam.s*1.1))switchDevice(t.target);
      return
    }
    if(t.mode==='play')return;
    if(item&&item.id!==t.item&&!(t.mode==='listen'&&item.kind==='pitch')){notify('试试绿框里的积木');return}
    if(!item&&!pending)return;
  }
  if(playing){const p=pick(x,y);if(p?.kind==='fork')switchDevice(p);return}
  if(ballDown(x,y,e))return;
  {
    const item=trayPick(x,y);
    if(item){
      if(pendingVariant?.id===item.id&&item.kind!=='pitch'){cancelPlacement();status('已放回积木盒');return}
      pickFromBox(item,forceNew);if(item.kind==='pitch'){
        tapSound(60+scaleSteps[item.spec.noteIndex]);
        if(workshop){const listening=workshop.mode==='listen';workshop.heard.add(item.spec.noteIndex);noteGuideChange();render();if(listening){cancelPlacement();return}}
      }
      drag={...base,kind:'tray'};
    }else if(pending){
      drag={...base,kind:'drop'};
      previewAt(x,y);
    }else{
      const current=pieces.find(p=>p.id===selected);
      if(current&&controlAnchors(current).some(q=>Math.hypot(x-q.x,y-q.y)<14)){
        rotateSelected(1);return;
      }
      let marker=-1;
      if(current&&!current.clip&&current.kind==='pitch'&&current.noteIndex==null){
        let nearest=Math.max(7,cam.s*.16);
        trackHits(current).forEach((t,i)=>{
          const q=screen(markerPoint(current,t)),d=Math.hypot(x-q[0],y-q[1]);
          if(d<nearest){nearest=d;marker=i}
        });
      }
      const p=marker>=0?current:pick(x,y);
      if(labMode()&&p?.plain){selected=null;selectedUI();notify('原木路是固定的，试试彩色积木吧');render();return}selected=p?.id??null;trayFocus=null;selectedUI();if(labMode()){render();return}
      if(!p){render();return}
      const center=screen(point(p,.5,.38));
      drag={...base,kind:'piece',id:p.id,original:{...p},marker,offsetX:center[0]-x,offsetY:center[1]-y};
      heldPointer=[x,y];
    }
  }
  if(e.pointerId!=null)canvas.setPointerCapture?.(e.pointerId);
  render();
};

canvas.onpointermove=e=>{
  if(e.isPrimary===false||(drag&&e.pointerId!=null&&drag.pointerId!==e.pointerId))return;
  const [x,y]=coords(e);
  if(moz()){if(mozDrag&&mozDrag.id===e.pointerId){mozDrag.x=x;mozDrag.y=y;render()}return}if(ballMove(x,y,e))return;
  if(!drag){
    if(playing||orbit){canvas.style.cursor=orbit?'grab':'default';return}
    const item=trayPick(x,y);
    if(pending&&!item){setTrayFocus(null);previewAt(x,y);return}
    if(hover){hover=null;heldPointer=null;geometryDirty=true;render()}
    setTrayFocus(item);
    canvas.style.cursor=item||pick(x,y)?'grab':'default';
    return;
  }
  const dx=x-drag.x,dy=y-drag.y;
  if(!drag.moved && Math.hypot(dx,dy)<drag.threshold)return;
  if(!drag.moved)cancelToyPreview();
  drag.moved=true;
previewAt(x,y);
};

canvas.onpointerup=e=>{
  if(moz()){if(mozDrag){const [x,y]=coords(e);if(Math.hypot(x-mozDrag.ox,y-mozDrag.oy)>6)mozDrop(x,y);else{mozDrag.id=null;render()}}return}
  if(holding){ballUp(...coords(e),e);return}

  if(!drag||(e.pointerId!=null&&drag.pointerId!==e.pointerId))return;
  const [x,y]=coords(e),d=drag;
  const moved=d.moved||Math.hypot(x-d.x,y-d.y)>=d.threshold;
  if(d.kind==='piece'){
    if(moved)commitMove(x,y);
    else{
      drag=null;heldPointer=null;
      const toy=pieces.find(p=>p.id===d.id);if(toy&&devices[toy.kind])switchDevice(toy);if(d.marker>=0)editMarker(pieces.find(p=>p.id===d.id),d.marker);
    }
    return;
  }
  if(d.kind==='tray'&&!moved){drag=null;if(workshop&&workshop.mode==='listen'){cancelPlacement();return}if(workshop?.mode==='build')return;if(!devices[pendingVariant?.kind]&&pendingVariant?.kind!=='pitch'&&!blankPiece(pendingVariant))auditionToy();return}
  if(trayPick(x,y)){cancelPlacement();status('已放回积木盒');return}
  if(pending)place(pending,x,y);
  else cancelPlacement();
};

canvas.onpointerleave=()=>{
  if(holding)return;
  if(ballHover){ballHover=null;render()}
  if(drag)return;
  setTrayFocus(null);
  if(hover){hover=null;heldPointer=null;geometryDirty=true;render()}
};
canvas.onpointercancel=e=>{if(!drag||e?.pointerId==null||e.pointerId===drag.pointerId)cancelPlacement()};
canvas.onlostpointercapture=e=>{if((drag&&drag.pointerId===e.pointerId)||(holding&&!holding.tap&&holding.pointer===e.pointerId))cancelPlacement()};
window.addEventListener('blur',()=>{if(hover||pending||drag||trayFocus||holding)cancelPlacement()});
function rotateSelected(delta){if(locked(pieces.find(p=>p.id===selected)))return;let p=pieces.find(p=>p.id===selected);if(!p)return;stop();let mid=point(p,.5),r=angle(p.rot+delta),q=rotate(local(p.kind,.5,p),r),a={...p,rot:r,x:snapGrid(mid[0]-q[0]),y:snapGrid(mid[1]-q[1])};if(!valid(a)){notify('旋转会碰到其他积木，先移到空位');return}Object.assign(p,a);change()}
function lift(delta){if(locked(pieces.find(p=>p.id===selected)))return;let p=pieces.find(p=>p.id===selected);if(!p)return;stop();let a={...p,z:clamp(p.z+delta,GROUND+dropOf(p),5.0)};if(!valid(a)){notify('这个高度会与建筑或积木重叠');return}Object.assign(p,a);change()}

function ensureScore(p){if(p.score?.length===trackHits(p).length&&p.score.length)return;const base=routeVoice(p)===0?72:routeVoice(p)===1?48:60,sem=[0,2,4,7,9];p.hits=[...trackHits(p)];p.score=p.hits.map((_,i)=>({midi:base+sem[i%5],len:.48}));}
function moveNote(n,delta){const oct=Math.floor(n/12)*12,idx=Math.max(0,DIATONIC.indexOf(n%12));return oct+DIATONIC[(idx+delta+7)%7]}
function editMarker(p,i,delta=1){if(p?.noteIndex!=null)return;if(playing||!p||i<0||i>=trackHits(p).length)return;{ensureScore(p);p.score[i].midi=shiftKey(p,i,p.score[i].midi,delta);const pitch=p.score[i].midi;change();try{initAudio();tone(midiHz(pitch),'wood',1.35,1,.28)}catch{}$('#noteEditor').querySelector?.('[data-note="'+i+'"]')?.classList?.add('hop')}}
function reshape(p,prop,value){if(p[prop]===value)return true;const oldEnd=point(p,1),tail=[],seen=new Set([p.id]);let q=nextPiece(p);while(q&&!seen.has(q.id)){seen.add(q.id);tail.push(q);q=nextPiece(q)}if(q)return false;const old=p[prop],head=[],visited=new Set([p.id]);q=pieces.find(x=>linked(x,p));while(q&&!visited.has(q.id)){visited.add(q.id);head.push(q);const previous=q;q=pieces.find(x=>linked(x,previous))}if(q)return false;const attempt=(group,dx)=>{const saved=group.map(x=>[x,x.x,x.y,x.z]);for(const x of group){x.x+=dx[0];x.y+=dx[1];x.z+=dx[2]}if(valid(p)&&group.every(x=>valid(x)))return true;for(const [x,a,b,c] of saved){x.x=a;x.y=b;x.z=c}return false};p[prop]=value;const d=sub(point(p,1),oldEnd);if(attempt(tail,d))return true;if(attempt([p,...head],d.map(x=>-x)))return true;p[prop]=old;return false}
function moduleValue(p){if(!p)return'';if(p.kind==='rest')return'休止时值 · '+(restLevelOf(p)+1)+' 格';if(p.kind==='rhythm')return'节奏 · '+trackHits(p).length+' 个敲击点';if(p.kind==='ramp')return'速度 · '+(pieceRate(p)).toFixed(2)+'×';if(p.kind==='curve')return'延音 · '+((p.sustain??1.38)<1.1?'短':(p.sustain??1.38)<1.7?'中':'长');return'音高 · 点击彩色音符'}

function remove(){if(locked(pieces.find(p=>p.id===selected)))return;if(selected===null)return;stop();pieces=pieces.filter(p=>p.id!==selected);selected=null;change()}
$('#rotateLeft').onclick=()=>rotateSelected(-1);$('#rotateRight').onclick=()=>rotateSelected(1);$('#raise').onclick=()=>lift(.35);$('#lower').onclick=()=>lift(-.35);$('#delete').onclick=remove;$('#duplicate').onclick=()=>{let p=pieces.find(p=>p.id===selected);if(!p||locked(p)||pieces.length>=MAX_PIECES)return;stop();let e=port(p,true),a={...p,id:0,x:e.pos[0],y:e.pos[1],z:Math.max(GROUND+dropOf(p),e.pos[2]),rot:e.dir};if(!valid(a)){notify('这边没有足够的空间，试试其他位置');return}let m=add(p.kind,a);if(p.score){m.score=p.score.map(n=>({...n}));m.hits=[...p.hits];m.voice=p.voice}selected=m.id;change()};
const undoStack=[],redoStack=[];
let baseline='',restoring=false,ready=false;const initialScores=new Map();
function serialize(){
 return JSON.stringify({pieces,balls:balls.map(({id,mat,speed,reference,start,octave,gain,voice})=>({id,mat,speed,reference,start,octave,gain,voice})),nextId,nextBall,preset})
}
function updateHistory(){
 $('#undo').disabled=!undoStack.length;$('#redo').disabled=!redoStack.length
}
function remember(){
 const now=serialize();
 if(baseline&&now!==baseline&&!restoring){
  undoStack.push(baseline);if(undoStack.length>60)undoStack.shift();redoStack.length=0
 }
 baseline=now;updateHistory();syncRestore()
}
function historyStep(undo){lab=null;mozDrag=null;
 finishGuide();
 const from=undo?undoStack:redoStack,to=undo?redoStack:undoStack;
 if(!from.length)return;
 closePanels();stop();clearPlacement();selected=null;
 to.push(baseline);const data=JSON.parse(from.pop());
 ({pieces,balls,preset,nextId,nextBall}=data);restoring=true;
 try{change()}finally{restoring=false}
 notify(undo?'已撤销':'已重做')
}
function notify(t){
 $('#toast').textContent=t;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,1550)
}
function status(t){$('#status').textContent=t}
const descriptions={rest:'让音乐停一会儿。轨道越长，留白越久。',rhythm:'刻纹越密，小球敲得越快。',pitch:'声音会跳高，也会跳低。',curve:'转弯时让尾音多留一会儿。',ramp:'坡越陡，小球经过这段时越快。'};
const kidNames={rest:'停一停',rhythm:'敲一敲',pitch:'跳一跳',curve:'留一留',ramp:'跑一跑'};
const toyVariants={
 rest:[['停得短','两声之间，停一下。'],['停一会儿','中间多等一会儿。'],['停得久','空白更长，下一声来得更晚。']],
 rhythm:[['敲两下','同样长的路，只响两下。'],['敲四下','一会儿慢，一会儿密。'],['敲六下','同样长的路，敲得更多。']],
 pitch:[['越唱越高','声音从低慢慢走向高处。'],['越唱越低','声音从高慢慢走向低处。'],['高低跳跳','声音高高低低地跳。']],
 curve:[['响得短','声音很快就安静下来。'],['响一会儿','声音多留一小会儿。'],['响得久','声音慢慢消失，留住余音。']],
 ramp:[['慢慢滚','坡缓一点，小球走得慢些。'],['平常滚','中间的坡度，小球走得适中。'],['快快滚','坡陡一点，小球走得快些。']]
};
let toyTimers=[],previewKey='',previewActive=false,previewSeq=0;
function cancelToyPreview(){sampleBall=null;
 previewSeq++;toyTimers.forEach(clearTimeout);toyTimers=[];previewActive=false;
 $('#toyChart')?.querySelectorAll?.('.hit')?.forEach?.(n=>n.classList.remove('hit'))
}
function currentToy(){
 const p=pieces.find(p=>p.id===selected&&!pending);
 return pendingVariant||p||trayFocus||null
}
function toyIndex(v){
 if(v?.id&&typeof v.id==='string'&&v.id.includes('-'))return +v.id.slice(-1);
 if(v?.variant)return +v.variant.slice(-1);
 return v?.kind==='rest'?restLevelOf(v):v?.kind==='ramp'?speedLevelOf(v):v?.kind==='curve'?(v.sustain<1.1?0:v.sustain<1.7?1:2):v?.kind==='rhythm'?(trackHits(v).length<=2?0:trackHits(v).length>=6?2:1):1
}
function toyData(v){
 return v?.spec?{kind:v.kind,...variantData(v,60)}:v
}
function toyCopy(v,kind){if(v?.clip&&v.kind==='pitch'&&v.noteIndex==null)return ['小乐句','这一块有几个音。换上唱名积木，就变成一个音。'];
 if(devices[kind])return [devices[kind][0],devices[kind][2]];if(blankPiece(v)||kind==='bend'||kind==='road')return [kind==='bend'?'弯道':kind==='ramp'?'坡道':'直道',preset==='empty'?'再唱一次刚才的音':'按原曲播放'];
 if(kind==='pitch')return [scaleNames[v?.noteIndex??v?.spec?.noteIndex??0],'一块积木，一个音'];
 if(!v)return [kidNames[kind],descriptions[kind]];
 const i=clamp(toyIndex(v),0,2),pair=toyVariants[kind][i];
 if(!v.spec&&v.kind==='rhythm')return ['敲 '+trackHits(v).filter((_,i)=>!v.muted?.[i]).length+' 下','听听这块轨道里的敲击。'];
 if(!v.spec&&v.kind==='pitch')return ['听听高低','小木条越高，声音越高。'];
 return pair
}
function toyScore(v){
 if(devices[v.kind]||blankPiece(v))return {duration:0,notes:[]};const p=toyData(v),i=clamp(toyIndex(v),0,2),kind=p.kind;
 // All previews use the actual selected variant. The rest and speed examples
 // use the familiar first three notes of the existing Twinkle theme.
 if(kind==='rest')return {duration:480+(i+1)*390,notes:[{at:0,midi:72,len:.15},{at:330+(i+1)*390,midi:72,len:.15}]};
 if(kind==='rhythm'){
  const hits=trackHits(p);return {duration:1700,notes:hits.slice(0,12).flatMap((t,i)=>p.muted?.[i]?[]:[{at:t*1460,midi:p.score?.[i]?.midi??72,len:.11,sustain:.45}])}
 }
 if(kind==='pitch'){
  const notes=p.score?.length?p.score.map(a=>a.midi).slice(0,7):[60,62,64,67,69];
  return {duration:notes.length*230+340,notes:notes.map((midi,i)=>({at:i*230,midi,len:.18}))}
 }
 if(kind==='curve'){
  const sustain=p.sustain??1.38;return {duration:Math.max(950,sustain*970),notes:[{at:0,midi:p.score?.[0]?.midi??67,len:.12,sustain}]}
 }
 const rate=pieceRate(p),interval=640/rate;
 return {duration:interval*2+510,notes:[72,72,79].map((midi,i)=>({at:i*interval,midi,len:.18}))}
}
function chartFor(v,kind){
 const p=toyData(v||defaultVariant(kind)),data=toyScore(v||defaultVariant(kind)),c=TYPES[kind].css;
 let shapes='';
 if(kind==='ramp'){
  const h=12+12*toyIndex(v||defaultVariant(kind));
  shapes=`<path d="M15 ${42-h}L178 42H15Z" fill="#dec5a5"/><path d="M15 ${42-h}L178 42" stroke="#a57949" stroke-width="3" stroke-linecap="round"/><circle data-step="0" cx="15" cy="${36-h}" r="8" fill="#bc724a"/><path d="M181 37l12 6-12 6" fill="none" stroke="#9d7042" stroke-width="2"/>`;
 }else if(kind==='curve'){
  const width=40+(toyIndex(v||defaultVariant(kind))+1)*45;
  shapes=`<defs><linearGradient id="toyTail"><stop stop-color="#69a0b7"/><stop offset="1" stop-color="#9abcc6" stop-opacity=".09"/></linearGradient></defs><circle data-step="0" cx="12" cy="23" r="6.5" fill="#6792a4"/><path d="M22 23Q28 4 35 23T48 23T61 23T74 23T87 23T100 23T113 23T126 23T139 23T152 23T165 23T178 23" fill="none" stroke="url(#toyTail)" stroke-width="4" stroke-linecap="round" stroke-dasharray="${width} 240"/>`
 }else{
  const notes=data.notes,max=Math.max(...notes.map(n=>n.midi)),min=Math.min(...notes.map(n=>n.midi));
  shapes=`<path d="M9 34H193" stroke="#d4bc96" stroke-width="2" stroke-dasharray="2 5"/>`;
  shapes+=notes.map((n,i)=>{
   const x=kind==='pitch'?10+i*180/Math.max(1,notes.length-1):10+180*n.at/Math.max(1,data.duration-140);
   const y=kind==='pitch'?32-24*(n.midi-min)/Math.max(1,max-min):26;
   return kind==='pitch'?`<rect data-step="${i}" x="${x-5}" y="${y}" width="11" height="${43-y}" rx="3" fill="${c}"/><circle cx="${x}" cy="${y-3}" r="3.5" fill="#fcdd8a"/>`:`<circle data-step="${i}" cx="${x}" cy="${y}" r="5.7" fill="${c}"/><path d="M${x+5} ${y}v-12" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`
  }).join('')
 }
 return '<svg viewBox="0 0 202 48" aria-hidden="true">'+shapes+'</svg>'
}
function auditionToy(){
 const v=currentToy();if(!v||playing||filmState!=='off')return;
 if(previewActive){cancelToyPreview();return}
 if(guideIndex>=0&&lessonFeedback)return;
 cancelToyPreview();
 const seq=previewSeq,score=toyScore(v),q=v.spec?trayLocation(v):screen(point(v,.5,.50));
 try{initAudio()}catch{}
 previewActive=true;
 const schedule=(ms,fn)=>toyTimers.push(setTimeout(()=>{if(seq===previewSeq&&previewActive)fn()},ms));
 score.notes.forEach((n,i)=>schedule(50+n.at,()=>{
  if(v.muted?.[i])return;const key=keys.querySelector?.('[data-k="'+i+'"]');key?.classList?.add('beat');setTimeout(()=>key?.classList?.remove('beat'),360);tone(midiHz(n.midi),'wood',1.2,n.sustain??1,n.len??.15);
  const dot=$('#toyChart').querySelector?.('[data-step="'+i+'"]');dot?.classList?.add('hit');
  $('#noteEditor').querySelector?.('[data-note=\"'+i+'\"]')?.classList?.add('hop');flySound(q[0],q[1],'#e8b552');
 }));
 schedule(score.duration+100,()=>cancelToyPreview())
}
function info(kind,variant=null){
 const v=TYPES[kind],p=pieces.find(p=>p.id===selected&&p.kind===kind&&!variant&&!pending),item=variant||(pending===kind?pendingVariant:null)||p||null;
 $('#readout').hidden=!v||playing||orbit;
 if(!v||playing||orbit){cancelToyPreview();return}
 if(devices[kind]){const [name,color,tips]=devices[kind];$('#pieceInfo').innerHTML='<b>'+name+'</b><span style="display:block">'+tips+'</span>';$('#meaning').dataset.kind='';$('#meaning').innerHTML='';$('#toyChart').innerHTML='';$('#toyHelp').textContent=tips;$('#noteEditor').hidden=true;return}if(blankPiece(item)||kind==='road'||kind==='bend'||kind==='pitch'){
 const [label,help]=toyCopy(item,kind);
 $('#pieceInfo').innerHTML='<b>'+label+'</b><span style="display:block">'+help+'</span>';
 $('#meaning').dataset.kind='';$('#meaning').innerHTML='';
 $('#toyChart').innerHTML='';$('#noteEditor').hidden=true;
 $('#readout').style.borderColor=kind==='pitch'?'#e9b56b':'#d5ad79';
 $('#toyHelp').textContent=kind==='pitch'?'从哆到西，声音越来越高':preset==='empty'?'还没碰到彩色积木时，小球唱 Do':'用原木直道换回原曲';
 return
 }
 const key=kind+':'+(item?.id??'')+':'+(item?.variant??'')+':'+(p?.score?.map(n=>n.midi).join(',')||'');
 if(previewKey!==key){cancelToyPreview();previewKey=key}
 $('#readout').style.borderColor=v.css;
 const [name,desc]=toyCopy(item,kind);
 termCard(kind);$('#pieceInfo').innerHTML='<b>'+v.name+'<small>'+kidNames[kind]+'</small></b><span>'+name+'</span>';
 $('#toyChart').innerHTML=chartFor(item,kind);

 $('#toyHelp').textContent=pending?(labMode()?'放到亮起的彩色轨道上':'接到路上，改变刚才那个音'):p?'拖动积木，或听听这一段':'点一下听声音，拖动就能搭';
 const edit=false&&p?.kind==='pitch'&&p?.score?.length>0&&!pending&&!variant;
 $('#noteEditor').hidden=!edit;
 const colors=['#408c80','#60a78d','#84b15f','#e9b340','#e88c48','#d87054','#ac7294'];
 const base=edit?Math.floor(Math.min(...p.score.map(n=>n.midi))/12)*12:0;
 $('#noteEditor').innerHTML=edit?'<small>点点木条，听听高低</small><div>'+p.score.map((n,i)=>{
 const level=clamp(n.midi-base,0,20);
 return '<button data-note="'+i+'" aria-label="第'+(i+1)+'根小木条，点一下换个高低" style="--bar:'+colors[Math.max(0,DIATONIC.indexOf(n.midi%12))]+';--tall:'+(14+level*(p.score.some(m=>m.midi-base>11)?2.1:3.65))+'px"><i></i></button>'
 }).join('')+'</div>':''

}


$('#noteEditor').onclick=e=>{const b=e.target.closest('[data-note]'),p=pieces.find(p=>p.id===selected);if(b&&p?.score)editMarker(p,+b.dataset.note)};
function selectedUI(){
 const p=pieces.find(p=>p.id===selected),mode=pending?'hold':p?'edit':'idle';
 $('#actions').hidden=playing||orbit;

 $('#actions').setAttribute?.('data-mode',mode);
 for(const id of ['raise','lower','delete','duplicate'])$('#'+id).hidden=mode!=='edit';
 for(const id of ['rotateLeft','rotateRight','cancel'])$('#'+id).hidden=mode==='idle';
 $('#routeCount').hidden=$('#newRoute').hidden=mode!=='idle';
 $('#cancel').title=pending?'放回木盒 (Esc)':'取消选择 (Esc)';
 $('#cancel span').textContent=pending?'放回':'完成';
 $('#playIcon').textContent=playing?'■':'▶';
 $('#play').classList.toggle('playing',playing);$('#play').setAttribute?.('aria-label',playing?'停止':'播放');
 $('#playCaption').textContent=playing?'停止':'播放';playUI();
 info(pending||p?.kind);if(labMode()){for(const id of ['rotateLeft','rotateRight','raise','lower','delete','duplicate'])$('#'+id).hidden=true;$('#newRoute').hidden=true}
}
function change(){fillBox();if(!workshop&&$('#noteStar'))$('#noteStar').hidden=true;noteGuideChange();
 geometryDirty=true;selectedUI();renderBalls();render();
 const count=starts().length;
 $('#routeCount').textContent=pieces.length?count+' 条路线 · '+pieces.length+' 块积木':'从木盒拿一块积木';
 $('#musicTitle').textContent=scores[preset][0];$('#songStyle').textContent=moz()?(pieces[0].turn?'我的变奏':'变奏教学 · 主题'):scores[preset][1];
 document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',b.dataset.preset===(moz()?'variations':preset)));
 status($('#routeCount').textContent);remember()
}
function rootFor(p){
 const visited=new Set();
 while(p&&!visited.has(p.id)){
  visited.add(p.id);const prev=pieces.find(x=>linked(x,p));if(!prev)break;p=prev
 }
 return p
}
function renderBalls(){
 const roots=starts();
 for(const b of balls){
  let root=rootFor(pieces.find(p=>p.id===b.start));
  if(!roots.includes(root))root=roots.find(p=>b.voice!=null&&p.voice===b.voice)||roots[0];
  b.start=root?.id
 }
 if(!roots.length)balls=[];
 const used=new Set();balls=balls.filter(b=>{
 if(used.has(b.start))return false;
 used.add(b.start);return true
 });
 $('#play').disabled=!pieces.length;
}
const panes=[['settings','config'],['presetBtn','presetMenu']];
function closePanels(){syncRestore();
 for(const [id,pane] of panes){$('#'+pane).hidden=true;$('#'+id).setAttribute?.('aria-expanded','false')}
 if(ballEdit){clearBall();render()}
}
for(const [id,pane] of panes)$('#'+id).onclick=()=>{
 finishGuide();
 const show=$('#'+pane).hidden;dismiss();
 if(show){$('#'+pane).hidden=false;$('#'+id).setAttribute('aria-expanded','true')}
};
$('#presetMenu').onclick=e=>{
 const button=e.target.closest('[data-preset]');if(!button)return;
 const key=button.dataset.preset;if(key==='variations'){closePanels();if(!moz())mozBegin();return}if(key==='mint'&&moz()){$('#mozExit').onclick();return}if(key===preset&&!moz()){closePanels();return}
 const play=playing;loadPreset(key);if(key==='empty')welcomeNotes();else if(key==='mint')beginLesson();else if(play)start();
};
$('#closeConfig').onclick=closePanels;
function syncRestore(){if(moz()){$('#restoreRow').hidden=true;return}
 $('#restoreRow').hidden=!initialScores.has(preset)||initialScores.get(preset)===baseline;
 $('#restoreAsk').hidden=true;$('#resetBtn').hidden=false;
}
$('#resetBtn').onclick=()=>{$('#resetBtn').hidden=true;$('#restoreAsk').hidden=false};
$('#keepBuild').onclick=syncRestore;
$('#restoreYes').onclick=()=>{if($('#restoreAsk').hidden)return;loadPreset(preset);notify(preset==='empty'?'已收回积木，可以撤销':'已恢复原曲，可点撤销找回积木')};
function dismiss(){closePanels();selected=null;clearBall();cancelPlacement()}
$('#cancel').onclick=dismiss;
$('#undo').onclick=()=>historyStep(true);$('#redo').onclick=()=>historyStep(false);
$('#rotateLeft').onclick=()=>{if(!rotateHeld(-1))rotateSelected(-1)};
$('#rotateRight').onclick=()=>{if(!rotateHeld(1))rotateSelected(1)};
function togglePlay(){
 if(grip||holding&&!holding.tap)return;if(playing){togglePause();return}
 if(!balls.length){notify('从木架拖一颗球到投球口');return}
 const next=guideIndex===3&&preset==='mint'&&!moz();selected=null;clearPlacement();closePanels();if(next)mozBegin();start()
}
$('#play').onclick=togglePlay;
document.addEventListener('keydown',e=>{
 if(filmState!=='off'){if(e.key==='Escape')exitFilm(true);return}
 if(e.key==='Escape'){if(guideIndex>=0)finishGuide();dismiss();return}
 if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
 const k=e.key.toLowerCase();
 if((e.ctrlKey||e.metaKey)&&(k==='z'||k==='y')){e.preventDefault();historyStep(k==='z'&&!e.shiftKey);return}
 if(e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();if(!e.repeat)togglePlay();return}
 if(playing||holding)return;
 if(k==='r'){e.preventDefault();if(!rotateHeld(1))rotateSelected(1)}
 if((k==='delete'||k==='backspace')&&!drag){e.preventDefault();remove()}
});
function starFace(id){
 const shape='M0 -39 Q6 -39 11 -28 L18 -16 L34 -14 Q49 -12 38 0 L26 12 L29 29 Q32 43 18 37 L0 28 L-18 37 Q-32 43 -29 29 L-26 12 L-38 0 Q-49 -12 -34 -14 L-18 -16 L-11 -28 Q-6 -39 0 -39Z';
 return `<defs><linearGradient id="${id}shine" x1="0" y1="0" x2=".35" y2="1"><stop stop-color="#fff8a6"/><stop offset=".48" stop-color="#ffdf50"/><stop offset="1" stop-color="#ffad32"/></linearGradient></defs>
 <g stroke="none"><path d="${shape}" transform="translate(0 4)" fill="#c57a31" stroke="#f7943d" stroke-width="2"/>
 <path d="${shape}" fill="url(#${id}shine)" stroke="#fff0a2" stroke-width="2.7"/>
 <path d="M-9 -26 Q-1 -46 6 -29" fill="none" stroke="#fffbd8" stroke-width="3.5" stroke-linecap="round"/>
 <ellipse cx="-16" cy="10" rx="6" ry="3.6" fill="#ff9562"/><ellipse cx="16" cy="10" rx="6" ry="3.6" fill="#ff9562"/>
 <g fill="#643527"><ellipse cx="-10" cy="3" rx="3.2" ry="5"/><ellipse cx="10" cy="3" rx="3.2" ry="5"/></g>
 <path d="M-4 9Q0 14 4 9" fill="none" stroke="#744026" stroke-width="2.5" stroke-linecap="round"/></g>`
}

const opening=$('#prologue'),phrase=TWINKLE_PHRASES[0];
let filmFrame=0,filmTimer=0,filmState='off',filmVisit=false,filmOriginal=null,filmDemo=null,filmLights=0;
function reducedMotion(){return !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches}
function flySound(x,y,color='#f2bf65'){
 if(reducedMotion())return;
 const n=document.createElement?.('span'),garden=$('#soundGarden');
 if(!n?.style)return;
 while(garden.children.length>=20)garden.firstElementChild.remove();
 n.className='musicFly';n.innerHTML=(Math.random()<.48?'♪':'♫')+'<i></i>';
 Object.assign(n.style,{left:x+'px',top:y+'px'});
 n.style.setProperty('--note',color);
 n.style.setProperty('--drift',(Math.random()>.5?1:-1)*(14+Math.random()*22)+'px');
 n.style.setProperty('--twist',(Math.random()*18-9)+'deg');
 garden.append(n);n.addEventListener('animationend',()=>n.remove(),{once:true});
 setTimeout(()=>n.remove(),1600)
}
function musicAt(p,t,n){
 if(!p||!cam)return;
 const [x,y]=screen(point(p,t,.60));
 const colors={rest:'#a47e39',rhythm:'#c76c48',pitch:'#d7a138',curve:'#568da5',ramp:'#a37582'};
 flySound(x,y,colors[p.kind]||'#f2bf65')
 if(filmState==='running'&&filmLights<8){
  filmLights++;$('#wakeWindows').querySelectorAll('rect').forEach((el,k)=>el.classList.toggle('on',k<filmLights))
 }
}
function clearSounds(){$('#soundGarden').innerHTML=''}
function initAmbient(){
 $('#softMotes').innerHTML=Array.from({length:14},(_,i)=>`<i style="left:${20+(i*17.69)%60}%;top:${12+(i*13.43)%36}%;animation-duration:${6+(i%5)*1.7}s;animation-delay:-${i*1.73}s;transform:scale(${.6+(i%4)*.14})"></i>`).join('')
}
function storyRoot(){return starts().find(p=>p.voice===0)||starts()[0]}
function wakeWindows(){
 // Bounds of the visible wooden window insets in the existing castle mesh.
 const windows=[[-6.55,4.162,2.20,.32,.62],[2.40,4.262,2.525,.32,.62],[-5.82,-4.974,.9356,.18,.24],[-5.0786,-4.974,.9356,.18,.24],[-4.32,-4.734,.8096,.18,.24],[3.945,-5.134,.9356,.18,.24],[4.649,-5.134,.9356,.18,.24],[5.286,-5.134,.7466,.18,.24]];
 $('#wakeWindows').innerHTML=windows.map(([x,y,z,w,h],i)=>{
  const a=screen([x-w/2,y,z+h]),b=screen([x+w/2,y,z]);
  return '<rect class="'+(i<filmLights?'on':'')+'" x="'+a[0]+'" y="'+a[1]+'" width="'+(b[0]-a[0])+'" height="'+(b[1]-a[1])+'" rx="1.2"/>'
 }).join('')
}
function storyLayout(elapsed=0){
 if(!cam||filmState==='off')return;
 const root=storyRoot(),q=root?screen(seat(root,0)):[width*.34,height*.36],s=cam.s;
 const star=$('#introStar'),bubble=$('#introTalk'),sw=star.offsetWidth||76;
 const left=clamp(q[0]-s*5.6,12,width-sw-12),top=clamp(q[1]-sw*.58,height*.18,height*.68);
 const tucked=filmState==='waiting'||elapsed<1.55;
 const dx=tucked?s*1.14:0,dy=tucked?s*.45:0;
 const x=left+dx,y=top+dy;
 star.style.transform=`translate(${x}px,${y}px) scale(${tucked?.74:1})`;
 star.style.opacity=tucked?'.9':'1';
 const bw=bubble.offsetWidth||195,bh=bubble.offsetHeight||65;
 bubble.style.left=clamp(left-8,8,width-bw-9)+'px';
 bubble.style.top=clamp(top-bh-19,12,height-bh-15)+'px';
 if(root&&elapsed>=3.9&&elapsed<5.4&&!reducedMotion()){
  $('#storyPath').setAttribute('d',`M${left+sw*.72} ${top+sw*.52} Q${q[0]-s*.90} ${q[1]-s*1.15} ${q[0]} ${q[1]}`)
 }else $('#storyPath').setAttribute('d','')
}
function storyText(text){
 const b=$('#introTalk');b.hidden=!text;
 if(b.innerHTML!==text)b.innerHTML=text;
}
function beginStoryBall(){
 const root=storyRoot();if(!root)return;
 filmOriginal=balls;
 const original=balls.find(b=>b.start===root.id);
 const b=original||{id:-99,start:root.id,mat:'acrylic',speed:root.reference||.4,gain:.85,voice:0};
 filmDemo={...b,current:root.id,t:0,steps:0,done:false,flash:0,launch:0,collect:null,delay:0};
 balls=filmOriginal.filter(a=>a!==original).map(a=>({...a,current:a.start,t:0,steps:0,done:true,flash:0,launch:0,collect:null,delay:0})).concat(filmDemo);
 playing=true;
 if(audio){const base=audio.currentTime+.4;
 [72,72,79,79,81,81,79,null,77,77,76,76,74,74,72].forEach((n,i)=>{if(n)tone(midiHz(n),'wood',1.14,i===14?2:1,i===14?1.05:i===6?.68:.32,base+i*.435)})}
 render()
}
function restoreStory(){
 if(filmOriginal){
  playing=false;
  balls=filmOriginal;filmOriginal=null;filmDemo=null;
 }
 stop();clearSounds()
}
function cancelFilm(){
 cancelAnimationFrame(filmFrame);clearTimeout(filmTimer);filmState='off';opening.hidden=true;
 opening.classList.remove('running','awake');document.body?.classList?.remove('story-on');
 document.querySelectorAll('body > :not(#prologue):not(script):not(style)').forEach(e=>e.inert=false)
}
function exitFilm(skip=false){
 if(filmState==='leaving'||filmState==='off')return;
 const origin=!skip&&filmVisit?$('#introStar').getBoundingClientRect():null;
 cancelAnimationFrame(filmFrame);filmState='leaving';restoreStory();opening.classList.add('awake');
 document.body?.classList?.remove('story-on');
 try{localStorage.setItem('roll.play.castle.story.3','seen')}catch{}
 filmTimer=setTimeout(()=>{cancelFilm();if(filmVisit)openChoice()},reducedMotion()?0:520)
}
function showFilm(tutor=false){az=0;elev=ISO_ELEV;zoom=1;
 if(run?.stream)closeVision('播放开场时已关闭摄像头');
 finishGuide();cancelToyPreview();stop();dismiss();cancelFilm();clearSounds();
 filmState='waiting';filmVisit=tutor;opening.hidden=false;
 filmLights=0;wakeWindows();
 $('#introStar').innerHTML=`<svg viewBox="-52 -52 104 104" aria-hidden="true">${starFace('openingwood')}</svg>`;
 $('#storyWash').style.opacity='.9';storyText('');
 document.body?.classList?.add('story-on');
 document.querySelectorAll('body > :not(#prologue):not(script):not(style)').forEach(e=>e.inert=true);
 $('#filmAction').disabled=false;storyLayout(0);$('#filmAction').focus({preventScroll:true})
}
function rollStar(){
 if(filmState!=='waiting')return;
 filmState='running';opening.classList.add('running');$('#filmAction').disabled=true;
 $('#skipFilm').focus({preventScroll:true});try{initAudio()}catch{}
 let last=performance.now(),elapsed=0,started=false,phase=-1;
 function phaseAt(i,text){
  if(phase===i)return;phase=i;storyText(text);storyLayout(elapsed)
 }
 function tick(now){
  if(filmState!=='running')return;
  const dt=clamp((now-last)/1000,0,.12);last=now;elapsed+=dt;
  if(elapsed<1.6)phaseAt(0,'');
  else if(elapsed<4.4)phaseAt(1,'咦，<br>城堡里的音乐呢？');
  else if(elapsed<7.0){
   phaseAt(2,'听！<br>小球会发出声音！');
   if(!started&&elapsed>=5.0){started=true;beginStoryBall()}
  }else if(elapsed<10.9)phaseAt(3,'原来声音就藏在<br>这些积木里！');
  else phaseAt(4,'听，最后一个音……<br>接下来轮到你啦！');
  $('#storyWash').style.opacity=String(clamp(.92-(elapsed-3.5)*.12,0,.92));
  if(filmDemo&&!filmDemo.done){stepBall(filmDemo,dt);render()}
  if(elapsed>13.65){exitFilm();return}
  filmFrame=requestAnimationFrame(tick)
 }
 filmFrame=requestAnimationFrame(tick)
}
$('#filmAction').onclick=rollStar;
$('#skipFilm').onclick=()=>exitFilm(true);
$('#filmAgain').onclick=()=>showFilm(false);
window.addEventListener('resize',()=>{if(filmState!=='off'){storyLayout();wakeWindows()}});

let guideIndex=-1,lessonTimers=[],lessonFeedback=null,lessonHash='',lessonAnimations=[];
const lesson=$('#lesson');
function later(ms,fn){lessonTimers.push(setTimeout(fn,ms))}
function resetLessonTimers(){
 lessonTimers.forEach(id=>clearTimeout(id));lessonTimers=[];
 for(const a of lessonAnimations)a?.cancel?.();lessonAnimations=[];
 $('#glint').hidden=true
}
function lessonAnimate(el,frames,opts){
 if(reducedMotion()||typeof el.animate!=='function')return;
 lessonAnimations.push(el.animate(frames,opts))
}
function sparkle(){
 const box=$('#spark').getBoundingClientRect();if(box.width)flySound(box.left+box.width*.85,box.top+box.height*.23);
}
function finishGuide(){if(discovery.goal){keys.querySelector?.('.targetKey')?.classList?.remove('targetKey');keyId=''}silenceGuide();discovery.goal=null;discovery.trial=null;discovery.compare=null;discovery.finished=false;
 resetLessonTimers();guideIndex=-1;lesson.hidden=true;lessonFeedback=null;lessonHash='';tabs();
}
function lessonPort(){
 const seats=bench().filter(s=>s.index===0);
 return seats.find(s=>s.root.voice===0&&s.id)||seats.find(s=>s.id)||seats[0]
}
function lessonPiece(){
 const options=pieces.filter(p=>p.kind==='rhythm'&&pick(...screen(point(p,.5,.45)))?.id===p.id);
 return options.find(p=>p.voice===1&&p.x>0)||options[0]
}
function lessonStep(i){silenceGuide();discovery.trial=null;
 resetLessonTimers();lessonFeedback=null;lessonHash='';
 if(i===0&&!lessonPort())i++;
 if(i===1&&!lessonPiece())i++;
 if(i>=2&&(!balls.length||!pieces.length)){finishGuide();return}
 guideIndex=i;lesson.hidden=false;tabs();
 if(i===2){lessonStep(3);return;
 discovery.goal=pitchGoal();if(!discovery.goal){lessonStep(3);return}
 selected=discovery.goal.p.id;selectedUI();keyId='';render()
 }
 guideLayout()
}
function beginLesson(origin){if(moz())return mozBegin();lab=null;az=0;elev=ISO_ELEV;zoom=1;
 if(playing)stop();dismiss();finishGuide();
 if(!pieces.length){notify('先选一首儿歌，再跟星星一起玩吧');return}
 $('#spark').innerHTML=`<svg viewBox="-52 -52 104 104" aria-hidden="true">${starFace('guide')}</svg>`;
 lessonStep(0)
 if(origin?.width&&guideIndex>=0&&!reducedMotion()){
  const s=$('#spark');s.style.transition='none';
  const box=s.getBoundingClientRect(),dx=origin.left+origin.width/2-box.left-box.width/2,dy=origin.top+origin.height/2-box.top-box.height/2;
  s.style.transition='';
  const inner=$('#spark svg');
  lessonAnimate(inner,[{transform:'translate('+dx+'px,'+dy+'px) scale(2.05)'},{transform:'translate('+dx*.44+'px,'+(dy*.44-55)+'px) scale(1.5) rotate(-15deg)',offset:.52},{transform:'translateY(0) scale(1)'}],{duration:760,easing:'ease-in-out'});
  for(const id of ['hint','trail','ring'])lessonAnimate($('#'+id),[{opacity:0},{opacity:0,offset:.65},{opacity:1}],{duration:900})
 }
}
function guideLayout(){
 if(guideIndex<0||!cam)return;
 const busy=!!(holding||pending||drag||ballEdit);
 lesson.dataset.stage=String(guideIndex);lesson.dataset.busy=busy?'yes':'no';
 const s=cam.s,ring=$('#ring'),star=$('#spark'),hint=$('#hint');
 const target=guideIndex===1?lessonPiece():null;
 let x,y,w,h,msg,path='',tx,ty,edge=0;
 if(lessonFeedback){
  const q=lessonFeedback;
  [x,y]=q.kind==='ball'?screen(q.pos):screen(point(q.p,.5,.45));
  [w,h]=q.kind==='ball'?[s*.64,s*.64]:[s*1.68,s*.84];
  msg=q.msg
 }else if(guideIndex===0){
  const port=lessonPort();if(!port){lessonStep(1);return}
  const k=port.root.voice??0;
  const rack=supplies.filter(a=>a.rack===k);
  const supply=rack.find(a=>a.mat===(port.mat==='metal'?'wood':'metal'))||supplies[1];
  [x,y]=screen(supply.pos);tx=port.x;ty=port.y;
  w=h=Math.max(16,s*.64);
  msg=port.id?'音色是声音的特点。<br>把<em>'+matTitle(supply.mat)+'</em>拖到球窝里。':'把<em>'+matTitle(supply.mat)+'</em><br>放进投球口吧！';
 }else if(guideIndex===1){
  if(!target){lessonStep(2);return}
  const dense=trackHits(target).length<6;
  const choice=trayItems.find(v=>v.id===(dense?'rhythm-2':'rhythm-0'));
  [x,y]=trayLocation(choice);[tx,ty]=screen(point(target,.5,.45));
  w=s*1.77;h=Math.max(10,s*.43);
  msg='同样长的一段，能敲几下？<br>把'+(dense?'<em>敲六下</em>':'<em>敲两下</em>')+'的积木，<br>拖到红色轨道上';
  edge=dense?s*1.13:s*.36
 }else if(guideIndex===2&&discovery.goal){
 const g=discovery.goal;
 if(!pieces.includes(g.p)){lessonStep(3);return}
 const el=keys.querySelector?.('[data-k="'+g.index+'"]');
 const rc=el?.getBoundingClientRect?.();
 if(selected===g.p.id&&rc?.width){x=rc.left+rc.width/2;y=rc.top+rc.height/2;w=rc.width+3;h=rc.height+3;msg='声音的高低叫<em>音高</em>。<br>把发光的木条往上拉。'}
 else{[x,y]=screen(point(g.p,.5,.45));w=s*1.7;h=s*.65;msg='点这块黄色积木，<br>找找高低不同的声音。'}
 }else{
  const r=$('#play').getBoundingClientRect();
  w=r.width;h=r.height;x=r.left+w/2;y=r.top+h/2;
  msg=preset==='mint'?'换了节奏，还是小星星吗？<br>点<em>播放</em>，先听原来的第一句。':'点<em>播放</em>，听听你的变化。'+(discovery.compare?'<br><button data-hear="pair">再听高低</button>':'');
 }
 const busyRing=busy&&!holding&&pending==='rhythm'&&target&&!lessonFeedback;
 if(busyRing){x=tx;y=ty;w=s*1.7;h=s*.74}
 ring.hidden=busy&&!busyRing;
 if(tx!=null&&!busy){
  const dir=Math.sign(ty-y)||1,k=guideIndex===0?-1:1,delta=Math.max(s*.76,Math.abs(tx-x)*.22);
  path=`M${x} ${y+dir*h*.65} Q${x+k*delta} ${ty*.6+y*.4} ${tx} ${ty}`
 }
 const hash=[x,y,w,h,msg,path,width,height,busy,busyRing].join('|');if(lessonHash===hash)return;
 lessonHash=hash;
 $('#trailPath').setAttribute('d',path);
 Object.assign(ring.style,{width:w+'px',height:h+'px',left:x-w/2+'px',top:y-h/2+'px',borderRadius:w>h*1.35?'100px':'50%'});
 hint.innerHTML='<div class="chapter">'+['① 音色','② 节奏','③ 音高','一起演奏'][guideIndex]+'<button data-read aria-label="读一读提示">读一读</button></div>'+msg;
 const sw=star.offsetWidth||64,hh=hint.offsetHeight||55,hw=hint.offsetWidth||175;
 const left=width>760?clamp(width*.025,12,36):9,top=width>760?Math.max(83,height*.134):62;
 hint.dataset.compact='no';hint.style.left=left+'px';hint.style.top=top+'px';
 star.style.transform='translate('+(left+hint.offsetWidth-sw*.71)+'px,'+(top+hint.offsetHeight+6)+'px)';

}

function teachBall(before,after,t){
 if(guideIndex!==0||lessonFeedback)return false;
 if(before===after){notify('这是同一种球，再试试别的颜色吧');return true}
 if(!before){notify('球放好啦，再换一种试试');return true}
 startListening('ball',[before,after],t);return true
}
function teachTrack(v,a,p,prior){
 if(guideIndex!==1||v.kind!=='rhythm'||!p||lessonFeedback)return false;
 const old=prior?.hits,now=trackHits(p);
 if(!old?.length||old.length===now.length){notify('把敲击次数不同的积木放到发光的红轨道上');return true}
 selected=null;selectedUI();render();
 lessonFeedback={kind:'track',p,msg:'听！敲得越多，<br>节奏就越密。'};showDemo(p);later(2750,()=>lessonStep(3));return true
}
$('#freePlay').onclick=finishGuide;
$('#guideAgain').onclick=()=>preset==='empty'?welcomeNotes():moz()?mozBegin():beginLesson();
window.addEventListener('resize',()=>{if(ballEdit)clearBall();render();guideLayout()});
function firstVisit(){showFilm(true)
}

const SOUND={wood:{decay:.53,partials:[[1,.15],[2,.042],[3,.028],[4.1,.019]]},metal:{decay:1.85,partials:[[1,.112],[2.01,.033],[2.76,.037],[4.12,.018],[5.43,.012]]},cork:{decay:.31,partials:[[1,.179],[2,.008]]},acrylic:{decay:.99,partials:[[1,.125],[3,.039],[5,.014],[7,.005]]}};
function tone(freq,mat,level=1,sustain=1,length=null,when=null){if(!audio||when==null&&audio.state!=='running')return;let now=when??audio.currentTime,s=SOUND[mat]||SOUND.wood;for(const [i,[r,amp]] of s.partials.entries()){let o=audio.createOscillator(),g=audio.createGain(),decay=Math.max(s.decay*sustain,length?length*.88+.12:0)*(i===0?1:.62),peak=Math.max(.0002,amp*level);o.type=mat==='wood'&&!i?'triangle':'sine';o.frequency.value=freq*r;if(mat==='cork'||mat==='wood'){o.frequency.setValueAtTime(freq*r*(mat==='cork'?1.085:1.025),now);o.frequency.exponentialRampToValueAtTime(freq*r,now+.034)}g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(peak,now+(mat==="metal"?.005:mat==="wood"?.007:mat==="cork"?.014:.029));if(length&&i===0){let tail=Math.min(decay-.03,Math.max(.08,length*.67));g.gain.exponentialRampToValueAtTime(Math.max(.0002,peak*.34),now+tail)}g.gain.exponentialRampToValueAtTime(.0001,now+decay);o.connect(g);g.connect(master);voices.add(o);o.onended=()=>{voices.delete(o);o.disconnect();g.disconnect()};o.start(now);o.stop(now+decay+.03)}}
function initAudio(){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;if(!audio){audio=new AC();master=audio.createGain();const mix=outputChain(audio);let dry=audio.createGain();dry.gain.value=.88;master.connect(dry);dry.connect(mix);try{let delay=audio.createDelay(.5),wet=audio.createGain(),feedback=audio.createGain(),filter=audio.createBiquadFilter();delay.delayTime.value=.115;wet.gain.value=.16;feedback.gain.value=.20;filter.type='lowpass';filter.frequency.value=2200;master.connect(delay);delay.connect(filter);filter.connect(wet);wet.connect(mix);filter.connect(feedback);feedback.connect(delay)}catch{}}master.gain.value=playing&&!shot?3.18/Math.sqrt(Math.max(1,balls.length/2)):2.58;Promise.resolve(audio.resume()).catch(()=>{})}
function stepBall(b,dt){if(b.done)return;if(b.rewind){returnArc(b,dt);return}if(b.delay>0){b.delay=Math.max(0,b.delay-dt);return}if(b.launch<1){b.launch=Math.min(1,b.launch+dt*2.5);return}if(b.collect!==null&&b.collect!==undefined){b.collect=Math.min(1,b.collect+dt*2.5);if(b.collect>=1){b.done=true;b.launch=0;b.current=b.start};return}let remain=dt;b.flash=Math.max(0,b.flash-dt);while(remain>1e-6&&!b.done){const p=pieces.find(p=>p.id===b.current);if(!p){b.done=true;break}const rate=songRate(b,p);let old=b.t,t=reserve(b,p,Math.min(1,progressAt(p,localClock(p,old)+remain*rate))),type=TYPES[p.kind];if(t<=old)break;if(t>1-1e-10)t=1;for(const [i,h] of (p.hits||type.hits).entries())if(h>old&&h<=t&&!p.muted?.[i]){const scored=p.score?.[i],f=p.clip&&scored?midiHz(scored.midi):!labMode()?midiHz(60+scaleSteps[p.noteIndex??b.halo??0]):scored?midiHz(scored.midi):SCALE[p.notes?.[i]??(p.kind==='pitch'?i%5:(b.steps+i)%5)]*(b.octave||1),len=scored?scored.len:null,sustain=p.clip&&scored?.sustain?scored.sustain:p.kind==='curve'?(labMode()?p.sustain??1.38:[.72,1.9,3.5][toyIndex(p)]):1;try{if(b!==filmDemo){if(labMode()&&p.experiment&&p.kind==='rhythm')tone(f,'wood',.55,.21,.065);if(!moz()||mozStartTime==null)tone(f,b.mat,focusMix(b,p)*(b.gain??.72)*(shot?.id===b.id?.36+shot.power*1.52:1),sustain,len)}}catch{}if(p.noteIndex!=null)b.halo=p.noteIndex;else if(p.clip&&scored)b.halo=Math.max(0,scaleSteps.indexOf(scored.midi%12));musicAt(p,h,scored?.midi);const channel=b.voice??(b.id%3);lampClock[channel]=1;lampCount[channel]++;b.flash=.15}remain-=(localClock(p,t)-localClock(p,old))/rate;b.t=t;if(t>=1){if(!labMode()&&rewind(b,p))return;let q=p.kind==='fork'?branch(p,b.side):nextPiece(p);if(!q||b.steps>=96){b.collect=0;break}b.previous=p.id;b.current=q.id;b.reserve=null;b.t=0;b.steps++;if(!labMode()||moz())enterBlock(b,q);glowAt(q,b)}}}
function start(single=null){if(!pieces.length||!balls.length||playing)return;finishGuide();stop();workshopPlay();shot=single;playing=true;let counts={};for(let b of balls){b.current=b.start||starts()[0]?.id;b.halo=labMode()?null:0;b.recent=[];b.repeats={};b.rewind=null;b.side=false;const first=pieces.find(p=>p.id===b.current);if(first&&(!labMode()||moz()))enterBlock(b,first);planBars(b);b.t=0;b.steps=0;b.done=!b.current||!!(single&&single.id!==b.id);b.reserve=null;b.previous=null;b.flash=0;b.launch=0;b.collect=null;b.delay=(counts[b.current]||0)*.32;counts[b.current]=(counts[b.current]||0)+1}try{initAudio();mozSchedule()}catch{}$('#playIcon').textContent='■';$('#play').classList.add('playing');$('#playCaption').textContent='停止';selectedUI();lastTime=performance.now();frame=requestAnimationFrame(animate)}
function animate(now){if(!playing||paused)return;let dt=Math.min(.12,Math.max(0,(now-lastTime)/1000));lastTime=now;for(let j=0;j<3;j++)lampClock[j]*=Math.exp(-dt*3.25);if(moz()&&mozStartTime!=null)mozFrame();else{seconds+=dt;balls.forEach(b=>stepBall(b,dt))}render();if(balls.every(b=>b.done)){mozAfter();if(!shot&&balls.length>=3)celebrate();shot=null;bursts=[];playing=false;render();$('#playIcon').textContent='▶';$('#play').classList.remove('playing');$('#playCaption').textContent='再玩一次';trailFinish();status('小球到达轨道终点');selectedUI();return}status('♫ 小球正在演奏');frame=requestAnimationFrame(animate)}
function stop(){mozStartTime=null;if(workshop)noteGuideChange();seconds=0;lampClock.fill(0);lampCount.fill(0);shot=null;bursts=[];returning=null;paused=false;cancelToyPreview();clearSounds();playing=false;status('已停止');cancelAnimationFrame(frame);voices.forEach(o=>{try{o.stop()}catch{}});voices.clear();for(let b of balls){b.current=null;b.t=0;b.flash=0;b.done=false;b.launch=0;b.collect=null;b.delay=0}$('#playIcon').textContent='▶';$('#play').classList.remove('playing');$('#playCaption').textContent='释放小球';selectedUI();if(cam)render()}
let paused=false,lastAuto=-Infinity,lastTurn=-Infinity;
function playUI(){
 const label=playing?(paused?'继续':'暂停'):'播放';
 $('#playIcon').textContent=playing&&!paused?'Ⅱ':'▶';$('#playCaption').textContent=label;
 $('#play').title=label+'（空格）';$('#play').setAttribute('aria-label',label);
 $('#endSong').hidden=!playing;
}
function togglePause(){
 paused=!paused;
 if(paused){cancelAnimationFrame(frame);voices.forEach(o=>{try{o.stop()}catch{}});voices.clear();clearSounds();status('已暂停')}
 else{try{initAudio();mozSchedule()}catch{}lastTime=performance.now();frame=requestAnimationFrame(animate)}
 playUI();render()
}
$('#endSong').onclick=()=>{stop();notify('小球回到起点啦！')};
let rotating=null;
function viewChange(a,e,z){
 az=clamp(a,-.61,.61);elev=clamp(e,.38,.84);zoom=1;
 if(ballEdit)clearBall();render()
}
$('#frontView').onclick=()=>viewChange(0,ISO_ELEV,1);
$('#highView').onclick=()=>viewChange(0,1.03,1);
const originalDown=canvas.onpointerdown,originalMove=canvas.onpointermove,originalUp=canvas.onpointerup;
canvas.onpointerdown=e=>{
 const [x,y]=coords(e);
 if(moz()&&mozDrag)return originalDown(e);if(e.pointerType==='hand')return originalDown(e);
 if(filmState!=='off'||rotating||grip||e.isPrimary===false)return;
 if(e.button===0&&!drag&&!pending&&!holding&&!ballEdit&&((playing&&pick(x,y)?.kind!=='fork')||(!hitBall(x,y)&&!trayPick(x,y)&&!pick(x,y)))){
  if(!playing){selected=null;closePanels();trayFocus=null;selectedUI()}
  rotating={x,y,az,elev,id:e.pointerId};if(e.pointerId!=null)canvas.setPointerCapture?.(e.pointerId);
  canvas.style.cursor='grabbing';render();return
 }
 originalDown(e)
};
canvas.onpointermove=e=>{
 if(!rotating)return originalMove(e);
 if(rotating.id!==e.pointerId)return;
 const [x,y]=coords(e);
 viewChange(rotating.az+(x-rotating.x)*.004,rotating.elev+(y-rotating.y)*.0038,zoom)
};
function endOrbit(){rotating=null;canvas.style.cursor='default'}
canvas.onpointerup=e=>{if(!rotating)return originalUp(e);if(e.pointerId===rotating.id)endOrbit()};
for(const name of ['onlostpointercapture','onpointercancel']){
 const old=canvas[name];canvas[name]=e=>{if(rotating){endOrbit();return}old(e)}
}
window.addEventListener('blur',endOrbit);
function handAim(x,y){
 if(playing||drag||holding||pending||grip||rotating||lessonFeedback||pointNode(x,y)!==canvas)return null;
 const range=clamp(cam.s*.63,20,36);
 let best=null;
 function test(X,Y,r,kind){
  const d=Math.hypot(x-X,y-Y);
  if(d<=r&&(!best||d<best.d))best={x:X,y:Y,d,kind}
 }
 for(const s of supplies)test(...screen(s.pos).slice(0,2),range,'球');
 for(const s of bench())if(s.id)test(s.x,s.y,range,'球');
 if(best&&best.d<=range*.8)return best;
 const item=trayPick(x,y);
 if(item){const [u,v]=trayLocation(item);return {x:u,y:v,kind:'积木'}}
 for(const v of trayItems)test(...trayLocation(v).slice(0,2),Math.max(range,cam.s*.78),'积木');
 if(best)return best;
 if(pick(x,y))return {x,y,kind:'积木'};
 for(const p of pieces)for(const d of [.12,.36,.62,.88]){
   const [u,v]=screen(point(p,d,.39));test(u,v,range,'积木')
 }
 return best
}
function handPose(g,hand,t,metric,palm,p,rawX,rawY){
 const node=pointNode(g.handX,g.handY),clear=node===canvas&&!pending&&!holding&&!drag&&!grip&&!rotating;
 const aimAt=clear&&!g.pinched?handAim(g.handX,g.handY):null;
 if(!g.pinched&&!g.action){
  if(aimAt&&p>.42&&!g.look?.active&&(p>.65||!g.lastPick||t-g.lastPick.t>210))g.lastPick={...aimAt,t};
  if(node!==canvas||t-(g.lastPick?.t??-1000)>290)g.lastPick=null
 }
 const near=!!(aimAt||g.lastPick);
 const stretched=i=>metric(i,0)>metric(i-2,0)*1.18;
 const sign=!g.pinched&&!g.action&&clear&&filmState==='off'&&
  (g.look?.active||(!near&&!hitBall(g.handX,g.handY)&&!trayPick(g.handX,g.handY)&&!pick(g.handX,g.handY)))&&
  p>.56&&stretched(8)&&stretched(12)&&!stretched(16)&&!stretched(20)&&metric(8,12)>palm*.53;
 if(sign&&!(t<g.cool)){
  const x=(hand[8].x+hand[12].x)*.5*($('#mirror').checked?-1:1),y=(hand[8].y+hand[12].y)*.5;
  if(!g.look){g.look={t,x,y,az,elev};aim(null);g.since=null;g.transition=null;ballHover=null;setTrayFocus(null)}
  const v=g.look;
  if(!v.active&&Math.hypot(x-v.x,y-v.y)>.052){v.t=t;v.x=x;v.y=y}
  const progress=clamp((t-v.t)/720,0,1);
  g.x=g.handX;g.y=g.handY;
  cursor.hidden=false;cursor.classList.remove('readyGrab');cursor.classList.add('viewing');
  cursor.style.transform='translate3d('+(g.handX-16)+'px,'+(g.handY-16)+'px,0)';
  cursor.style.background='conic-gradient(#70d2ba '+progress*360+'deg,#fffde9 0deg)';
  stateLine.textContent=progress<1?'空白处保持 V':'转动中 · 收手停';
  if(progress<1)return true;
  if(!v.active){v.active=true;v.x=x;v.y=y;g.lastPick=null}
  const dead=n=>Math.sign(n)*Math.max(0,Math.abs(n)-.009);
  const a=v.az+dead(x-v.x)*3.65,e=v.elev+dead(y-v.y)*2.8;
  if(Math.abs(a-az)+Math.abs(e-elev)>.005)viewChange(az+(a-az)*.34,elev+(e-elev)*.34,1);
  return true
 }
 if(g.look){
  if(g.look.active){g.cool=t+380;g.grabAfter=t+130}
  g.look=null;g.transition=null;cursor.classList.remove('viewing');cursor.style.background='';
 }
 const crossing=g.pinched?p>.57:p<.415&&!(t<g.grabAfter);
 if(crossing){
  if(g.transition==null){g.transition=t;g.samples=1}
  else if(++g.samples>=2&&t-g.transition>=(g.pinched?60:28)){
   g.transition=null;
   if(g.pinched){
    g.pinched=false;g.biasX=g.biasY=0;handRelease(g.x,g.y);
    g.grabAfter=t+100;g.lastPick=null;
    if(gesture!==g)return true
   }else{
    const last=g.lastPick;
    const snap=last&&Math.hypot(last.x-g.handX,last.y-g.handY)<Math.max(68,cam.s*1.6)?last:aimAt;
    if(snap){g.x=snap.x;g.y=snap.y}
    g.pinched=true;g.biasX=g.x-g.handX;g.biasY=g.y-g.handY;
    handPress(g.x,g.y);g.lastPick=null
   }
  }
 }else{
  g.transition=null;
  const x=clamp(g.handX+g.biasX,2,width-3),y=clamp(g.handY+g.biasY,2,height-3);
  if(Math.hypot(x-g.x,y-g.y)>1.4){g.x=x;g.y=y}
  if(!g.pinched&&aimAt){const lock=p<.65&&g.lastPick?g.lastPick:aimAt;g.x=lock.x;g.y=lock.y}
  handMove(g.x,g.y)
 }
 g.near=!g.pinched&&aimAt?.kind;
 cursor.classList.toggle('readyGrab',!!g.near);
 return false
}



function gateway(v){
 if(Math.abs(v[0])>1.45||Math.abs(v[1]-2.68)>1.85)return;
 oc.save();oc.globalAlpha=.82*clamp(1-Math.abs(v[1]-2.68)/1.85,0,1);
 oc.strokeStyle='#ffec9a';oc.shadowBlur=10;oc.shadowColor='#ffc24f';oc.lineWidth=3;
 oc.beginPath();
 for(let i=0;i<=36;i++){const a=i*Math.PI/36,[x,y]=screen([1.06*Math.cos(a),2.075,2.15+1.06*Math.sin(a)]);oc[i?'lineTo':'moveTo'](x,y)}
 oc.stroke();oc.restore()
}

canvas.onwheel=e=>{
 if(filmState!=='off'||e.ctrlKey||e.metaKey||!e.deltaY)return;
 e.preventDefault();
 const [x,y]=coords(e),p=pick(x,y);
 if(!labMode()&&!playing&&!rotating&&!holding&&!grip&&(pending||drag?.kind==='piece'||p)){
  const t=performance.now();if(t-lastTurn<150)return;lastTurn=t;
  const d=e.deltaY<0?-1:1;
  if(!rotateHeld(d)&&p){selected=p.id;rotateSelected(d)}return
 }

};
function resetDwell(){
 if(typeof gesture!=='undefined'){gesture.since=null;gesture.lock=false;gesture.target=null}
 $('#hand').style.background='';
}
function watchButtons(g,t,p,metric){
 const node=pointNode(g.x,g.y),target=node===canvas?null:node;
 if(target?.dataset?.k!=null&&target.dataset.k===g.target?.dataset?.k)g.target=target;if(target!==g.target&&target?.dataset?.note!=null&&target.dataset.note===g.target?.dataset?.note)g.target=target;if(target!==g.target){g.target=target;g.lock=false;g.since=null}
 cursor.style.background='';
 const indexOut=metric(8,0)>metric(6,0)*1.12;
 const tucked=[12,16,20].filter(i=>metric(i,0)<metric(i-2,0)*1.09).length>=2;
 if(!target||g.action||g.pinched||p<.50||!indexOut||!tucked||drag||holding||g.lock||t<g.cool){
  g.since=null;return
 }
 if(g.since==null){g.since=t;g.anchor=[g.x,g.y]}
 if(Math.hypot(g.x-g.anchor[0],g.y-g.anchor[1])>29){g.since=null;return}
 const progress=clamp((t-g.since)/(target.id==='delete'?1500:1000),0,1);
 cursor.style.background='conic-gradient(#ffbe46 '+progress*360+'deg,#fffae58a 0deg)';
 if(progress>=1){
  g.lock=true;g.cool=t+600;cursor.style.background='';
  target.click()
 }
}

function positionTools(){
 const el=$('#actions'),card=$('#readout'),edit=!!(pending||selected!=null);
 if(!document.body?.append)return;
 if(edit&&el.parentElement!==card)card.insertBefore(el,$('#toyChart'));
 if(!edit&&el.parentElement!==document.body)document.body.append(el);
 card.style.visibility=drag?.moved||holding?'hidden':'';card.dataset.edit=edit?'yes':'no';
 const p=pieces.find(p=>p.id===selected),x=p?screen(point(p,.5,.5))[0]:width;
 card.classList.toggle('rightSide',true);
}


// A launched marble has one route. Route ownership lasts through the collection bowl.
let shot=null,launchTime=0,returning=null,bursts=[],echoes=[],sparkFrame=0;
function pullPower(a){
 const dx=a.x-a.ox,dy=a.y-a.oy;
 if(dy<Math.max(a.hand?24:16,Math.abs(dx)*.72))return 0;
 return clamp(dy/clamp(height*.19,90,170),.12,1)
}
function elastic(a,r){
 const power=pullPower(a),ink=power>.7?'#b95835':power>.34?'#227662':'#477697';
 oc.save();oc.lineCap='round';
 for(const side of [-1,1]){
  oc.beginPath();oc.moveTo(a.ox+side*r*.86,a.oy);oc.lineTo(a.x+side*r*.52,a.y);
  oc.lineWidth=5;oc.strokeStyle='#fff6d9';oc.stroke();oc.lineWidth=2.6;oc.strokeStyle=ink;oc.stroke()
 }
 oval(a.ox,a.oy,r,'#ffeacc77','#ffeeac',1.5);oc.restore();
 caption([clamp(a.x,83,width-83),Math.min(height-25,a.y+r+21)],power?(power>.7?'响亮':power>.34?'刚刚好':'轻轻')+' · 松手发球':'向下拉，再松开',ink,'#fffbe9',12);
}
function backHome(t,mat){
 const rack=supplies.filter(s=>s.mat===mat).map(s=>screen(s.pos)).sort((a,b)=>Math.hypot(a[0]-t.x,a[1]-t.y)-Math.hypot(b[0]-t.x,b[1]-t.y))[0];
 if(!rack||reducedMotion())return;
 const start=performance.now(),n={};returning=n;
 const tick=now=>{
  if(returning!==n||playing||holding||now-start>430){if(returning===n){returning=null;render()}return}
  const k=clamp((now-start)/430,0,1);
  n.pos=[t.x+(rack[0]-t.x)*k,t.y+(rack[1]-t.y)*k-44*Math.sin(Math.PI*k)];
  n.mat=mat;render();requestAnimationFrame(tick)
 };requestAnimationFrame(tick)
}
function launchBall(a,power){
 const b=balls.find(b=>b.id===a.id);if(!b||playing)return;
 selected=null;clearPlacement();closePanels();start({id:b.id,power,dx:a.x-a.ox,dy:a.y-a.oy})
}
function sharing(b,q){
 // Reserve the last section of a junction before either centre reaches the seam.
 return balls.some(o=>o!==b&&!o.done&&(
 o.current===q.id||
 (o.previous===q.id&&o.t*lengthOf(pieces.find(v=>v.id===o.current)||{})<.64)||
 (o.reserve===q.id&&o.current!==q.id)))
}
function reserve(b,p,t){
 const q=p.kind==='fork'?branch(p,b.side):nextPiece(p);if(!q)return t;
 const stop=1-.63/lengthOf(p);
 if(t<stop||b.reserve===q.id)return t;
 if(sharing(b,q))return Math.max(b.t,stop);
 b.reserve=q.id;return t
}
function glowAt(p,b){
 if(reducedMotion())return;
 const now=performance.now(),q=screen(point(p,.5,.55));
 bursts.push({now,q,c:inkFor(b.mat)});
 if(bursts.length>10)bursts.shift()
}
function inkFor(m){return {wood:'#ffbf54',acrylic:'#75f1df',metal:'#d6f0ff',cork:'#ffb597'}[m]}
function theatre(){illuminate();
 if(!playing||reducedMotion())return;
 const now=performance.now();
 oc.save();oc.lineCap='round';
 bursts=bursts.filter(e=>now-e.now<620);
 for(const e of bursts){
  let f=(now-e.now)/620;oc.globalAlpha=(1-f)*.78;
  for(let i=0;i<4;i++){const a=i*1.57+.38;oval(e.q[0]+Math.cos(a)*(9+f*21),e.q[1]+Math.sin(a)*(9+f*21)-f*13,3-f*2,e.c,'#fff9dc',1)}
 }
 for(const b of balls){
  if(b.done)continue;
  const p=pieces.find(v=>v.id===b.current);if(!p)continue;
  const q=screen(point(p,b.t,.54)),color=inkFor(b.mat);
  if(b.launch<1){
   if(shot&&shot.id===b.id){
    const s=bench().find(v=>v.id===b.id),t=1-Math.min(1,b.launch*2.8);
    if(s&&t>0)oval(s.x,s.y,cam.s*.34+15*(1-t),null,'#ffeb9f',t*3)
   }continue
  }
  if(b.collect!=null){
   const f=facility(p,true),[x,y]=screen([f.x,f.y,f.z+.51]);oc.globalAlpha=1-b.collect;
   oc.beginPath();oc.ellipse(x,y,cam.s*(.48+b.collect*.45),cam.s*(.19+b.collect*.3),0,0,TAU);oc.strokeStyle=color;oc.lineWidth=3;oc.stroke();continue
  }
  ribbon(p,b);for(let i=1;i<=(p.kind==='curve'?12:6);i++){
   if(b.t<i*.028)break;
   const [x,y]=screen(point(p,b.t-i*.028,.5));oc.globalAlpha=.65*(1-i/14);
   oval(x,y,cam.s*.105*(1-i/14),color,null)
  }
  if(p.kind==='rest'&&(!p.sourceNotes||b.t<(p.hits[(p.restLevel??1)+1]??1))){oc.globalAlpha=.85;caption([q[0],q[1]-22],'z Z','#705537','#fff5dd',12)}
  gateway(point(p,b.t));const lights=[[-5.82,-4.974,.94],[-5.08,-4.974,.94],[-4.32,-4.73,.81],[3.945,-5.13,.94],[4.65,-5.13,.94],[5.28,-5.13,.82]];
  for(const pos of lights){
   const [x,y]=screen(pos),d=Math.hypot(q[0]-x,q[1]-y);if(d>cam.s*3.6)continue;
   oc.globalAlpha=(1-d/(cam.s*3.6))*.66;oc.shadowBlur=10;oc.shadowColor='#ffb640';
   oc.fillStyle='#fff2a0';oc.fillRect(x-cam.s*.085,y-cam.s*.17,cam.s*.17,cam.s*.34);oc.shadowBlur=0
  }
 }
 oc.restore()
}
function celebrate(){
 if(!document.body?.append||reducedMotion())return;
 for(let i=0;i<12;i++){
 const n=document.createElement('i');n.className='confetti';n.textContent=i%3?'✦':'★';n.style.left=(30+i*3.7)+'%';n.style.top=(17+9*Math.sin(i*1.8))+'%';n.style.animationDelay=(i%4)*.08+'s';document.body.append(n);setTimeout(()=>n.remove(),1500)
 }
}



const keys=$('#chimes');
let grip=null,keyId='',watchKey=null;
function keyData(p){
 const n=trackHits(p).length;
 const tones=Array.from({length:n},(_,i)=>p.score?.[i]?.midi??(routeVoice(p)===0?72:routeVoice(p)===1?48:60)+[0,2,4,7,9][i%5]);
 return {tones,base:Math.floor(Math.min(...tones)/12)*12}
}
function scaleHeight(note,base){return Math.min(60,15+(note-base)*3)}
function level(p){return p.kind==='rest'?restLevelOf(p):p.kind==='ramp'?speedLevelOf(p):toyIndex(p)}
function showKeys(){
 if(!document.body?.append)return;
 const p=pieces.find(v=>v.id===selected);
 keys.hidden=!!(!p||devices[p.kind]||p.plain||p.kind==='pitch'||pending||playing||holding||drag?.moved||filmState!=='off'||ballEdit);
 if(keys.hidden){keyId='';return}
 const [x,y]=screen(point(p,.5,.49)),isNote=p.kind==='pitch',beats=p.kind==='rhythm',data=keyData(p);
 const id=JSON.stringify([p.id,p.kind,p.muted,data.tones,level(p)]);
 if(keyId!==id&&!grip){
  keyId=id;
  const title={pitch:'上下拉木条，听听高低',rhythm:'竖起来会响，躺下就休息',curve:'拉长小尾巴，让声音留久点',ramp:'上下拉一拉，试试快慢',rest:'拉长一点，多停一会儿'}[p.kind];
  let html='';
  if(isNote||beats){
   html=data.tones.map((n,i)=>'<button data-k="'+i+'" aria-label="第'+(i+1)+'根木条" aria-pressed="'+(!p.muted?.[i])+'" style="--t:'+scaleHeight(n,data.base)+'px;--ink:'+(['#458e82','#6fa875','#c7aa48','#e8a34a','#d57451','#b67384','#837ab0'][Math.max(0,DIATONIC.indexOf(n%12))])+'"><i></i></button>').join('');
  }else{
   const labels={curve:['短','长','更长'],rest:['停一下','停一会','停久点'],ramp:['慢','中','快']}[p.kind];
   html=labels.map((v,i)=>'<button data-k="'+i+'" aria-pressed="'+(i===level(p))+'"><i style="--k:'+i+'"></i>'+v+'</button>').join('')
  }
  keys.dataset.kind=p.kind;
  keys.innerHTML='<strong>'+title+'</strong><div>'+html+'</div>';if(discovery.goal?.p===p)keys.querySelector('[data-k="'+discovery.goal.index+'"]')?.classList.add('targetKey');
 }
 const w=keys.offsetWidth,h=keys.offsetHeight,below=y-h<90||(y+h+38<height-98&&bench().some(s=>Math.abs(s.x-x)<w/2+16&&s.y>y-h-45&&s.y<y-15));
 let left=clamp(x-w/2,6,Math.max(6,width-w-6));
 const box=$('#readout').getBoundingClientRect();
 if(left+w>box.left-6&&box.left>w+14)left=box.left-w-8;
 keys.style.left=left+'px';keys.style.top=clamp(below?y+30:y-h-28,6,Math.max(6,height-h-6))+'px';
 keys.style.setProperty('--pointer',clamp(x-left,14,w-14)+'px');keys.classList.toggle('below',below)
}
function tapSound(n){
 try{initAudio();tone(midiHz(n),'wood',1.55,1,.23)}catch{}
}
function keyDown(b,x,y,hand=false){
 const p=pieces.find(v=>v.id===selected);if(!p||p.plain||p.kind==='pitch'||grip||playing||lessonFeedback)return;
 cancelToyPreview();const i=+b.dataset.k,data=keyData(p);
 grip={b,x,y,i,p,hand,start:data.tones[i],base:data.base,active:i,dirty:false,old:JSON.stringify(p)};
 b.classList.add('lift')
}
function keyMove(x,y){
 if(!grip)return;
 const {b,p,i,base,start}=grip;
 if(p.kind==='pitch'){
  const step=Math.round((grip.y-y)/(grip.hand?15:10));
  if(!step&&!grip.dirty)return;
  ensureScore(p);
  const midi=shiftKey(p,i,start,step);
  if(midi!==p.score[i].midi){
   p.score[i].midi=midi;grip.dirty=true;b.style.setProperty('--t',scaleHeight(midi,base)+'px');
   tapSound(midi);geometryDirty=true;render()
  }
 }else if(p.kind!=='rhythm'){
  const dx=x-grip.x,dy=grip.y-y;
  grip.active=clamp(i+Math.round((p.kind==='ramp'&&Math.abs(dy)>Math.abs(dx)?dy:dx)/(p.kind==='ramp'&&Math.abs(dy)>Math.abs(dx)?24:b.offsetWidth+4)),0,2);
  keys.querySelectorAll('button').forEach((el,k)=>el.setAttribute('aria-pressed',String(k===grip.active)))
 }
}
function keyUp(cancel=false){
 if(!grip)return;const {b,p,i,dirty,active,old}=grip;grip=null;b.classList.remove('lift');keyId='';
 if(cancel||playing||selected!==p.id){if(dirty){delete p.hits;delete p.score;Object.assign(p,JSON.parse(old));geometryDirty=true}render();return}
 if(p.kind==='rhythm'){
  p.muted??={};p.muted[i]=!p.muted[i];
  if(p.sourceNotes)p.experiment=true;change();showDemo(p)
 }else if(p.kind==='pitch'){
  if(!dirty)tapSound(keyData(p).tones[i]);change();tryPitch(p,i)
 }else{
  const v=trayItems.find(t=>t.id===p.kind+'-'+active);
  const was=JSON.parse(old);if(v&&replacement(p,v)){gradeLab(p);change();showDemo(p)}else render()
 }
}
keys.onpointerdown=e=>{
 const b=e.target.closest('button');if(!b||!e.isPrimary)return;
 e.preventDefault();b.setPointerCapture(e.pointerId);keyDown(b,e.clientX,e.clientY)
};
keys.onpointermove=e=>{if(grip&&!grip.hand)keyMove(e.clientX,e.clientY)};
keys.onpointerup=e=>{if(grip&&!grip.hand)keyUp()};
keys.onpointercancel=()=>keyUp(true);
keys.onclick=e=>{const b=e.target.closest('button');if(b&&e.detail===0){keyDown(b,0,0);keyUp()}};
window.addEventListener('blur',()=>keyUp(true));


const roofs=[],bowls=new Map();
function saveRooftops(data){if(data.length>1296891)for(const offset of [1282824,1296810,1289817])pennants.push({offset,data:data.slice(offset,offset+81)});
 if(!gl.bufferSubData||!data.length)return;
 for(const [offset,fromX] of [[746928,-5.45],[773064,-4.05],[828900,4.29],[855036,5.57]]){
  const arr=data.slice(offset,offset+216);
  if(arr.length===216)roofs.push({offset,fromX,arr,dy:0})
 }
}
function moveToys(){flagWave();
 if(!gl?.bufferSubData)return;
 const live=playing&&!reducedMotion();
 for(const r of openGarden?[]:roofs){
  let dy=0;
  if(live)for(const b of balls){
   if(!b.flash||b.done)continue;
   const p=pieces.find(p=>p.id===b.current);if(!p)continue;
   const v=point(p,b.t);
   const d=Math.hypot(r.fromX-v[0],(v[1]+4.3)*.62);
   dy=Math.max(dy,.038*Math.sin(Math.PI*clamp(b.flash/.15,0,1))*clamp(1-d/3.5,0,1))
  }
  if(r.dy===dy)continue;r.dy=dy;
  const arr=r.arr.slice();for(let k=2;k<arr.length;k+=9)arr[k]+=dy;
  gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,r.offset*4,arr)
 }
 for(const [id,bowl] of bowls){
  const b=live&&balls.find(b=>b.current===id&&b.collect!=null&&!b.done);
  const tilt=b?.collect?Math.sin(b.collect*TAU)*.13:0;
  if(bowl.tilt===tilt)continue;bowl.tilt=tilt;
  const arr=bowl.arr.slice();
  for(let k=0;k<arr.length;k+=9)if(arr[k+2]>=bowl.f.z+.25)arr[k+2]+=(arr[k]-bowl.f.x)*tilt;
  gl.bindBuffer(gl.ARRAY_BUFFER,dynamicBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,bowl.offset*4,arr)
 }
}
const words={
 rest:['音乐里有意停下来的空白，就叫休止。','两声之间，安静了多久？'],
 rhythm:['声音的长短和停顿排在一起，就是节奏。','让一片木片躺下，听哪里空了一拍。'],
 pitch:['声音有高有低，这就是音高。','把一根木条拉高，再往下拉。'],
 curve:['让同一个声音多响一会儿，叫延音。','听听尾巴长的声音什么时候消失。'],
 ramp:['音乐走得快还是慢，就是速度。','换个坡度，听同一句快了还是慢了。']
};
const discovery={trial:null,goal:null,finished:false,read:null};
function silenceGuide(){
 if(discovery.read)window.speechSynthesis?.cancel();discovery.read=null
}
function say(text){
 const synth=window.speechSynthesis;
 const voice=synth?.getVoices?.().find(v=>v.localService&&/^zh[-_](CN|Hans)/i.test(v.lang));
 if(!voice||!window.SpeechSynthesisUtterance){notify('请大人帮我读一读吧');return}
 silenceGuide();const u=new window.SpeechSynthesisUtterance(text);u.lang='zh-CN';u.volume=+fader.value/100;u.voice=voice;u.rate=.87;
 discovery.read=u;u.onend=()=>{if(discovery.read===u)discovery.read=null};synth.speak(u)
}
function termCard(kind){
 const el=$('#meaning');if(!kind||!el)return;
 if(el.dataset.kind===kind)return;
 el.dataset.kind=kind;
 el.innerHTML='<div class="tinyStar"><svg viewBox="-52 -52 104 104">'+starFace('learn'+kind)+'</svg></div><p>'+words[kind][0]+'</p><button id="speakWord" aria-label="读一读'+TYPES[kind].name+'的意思">读一读</button>';
 el.onclick=e=>{if(e.target.closest('button'))say(words[kind].join(' '))}
}
function startListening(kind,items,t){
 discovery.trial={kind,items,answer:Math.random()<.5?0:1,t};
 hearPart(0)
}
function afterReading(fn){
 if(discovery.read&&window.speechSynthesis?.speaking){later(200,()=>afterReading(fn));return}
 fn()
}
function hearPart(i){
 const t=discovery.trial;if(!t||t.listening)return;
 resetLessonTimers();silenceGuide();cancelToyPreview();try{initAudio()}catch{}
 t.part=i;t.listening=true;
 const material=t.kind==='ball',sample=t.items[i===2?t.answer:i];
 const title=i===2?'猜一猜':material?matTitle(sample):['第一段','第二段'][i];
 const lead='<em>'+title+'</em><br>'+(i===2?(material?'听听是哪颗球？':'听听敲了几下？'):material?'听听它的声音。':'听听敲击有多密。');
 lessonFeedback={kind:t.kind,pos:t.t.pos,p:t.t,msg:lead};guideLayout();
 const duration=i===2?(material?1500:2140):(material?1900:2400)+(i===1?220:0);
 if(material)later(420,()=>tone(midiHz(72),sample,1.45,1,.42));
 else for(const h of sample)later(420+1600*h,()=>tone(midiHz(72),'wood',2.1,.48,.12));
 later(duration,()=>{
  t.listening=false;
  if(i===2){question();return}
  afterReading(()=>hearPart(i+1))
 })
}
function question(){
 const t=discovery.trial,isBall=t.kind==='ball';
 const choices=t.items.map((item,i)=>{
  const label=isBall?matTitle(item):item.length+' 下';
  const shape=isBall?'<i class="bead" style="--bead:rgb('+paint[item].map(n=>Math.round(n*255))+')"></i>':'<i class="pips" data-count="'+item.length+'" aria-hidden="true">'+'<b></b>'.repeat(item.length)+'</i>';
  return '<button data-guess="'+i+'">'+shape+label+'</button>'
 }).join('');
 lessonFeedback.msg=(isBall?'刚才是哪颗球？':'刚才敲了几下？')+'<div class="choices">'+choices+'</div><button data-hear="again">再听一次</button> <button data-hear="first">从头听</button>';
 guideLayout()
}
function answerRound(i){
 const t=discovery.trial;if(!t||t.listening||t.part!==2)return;
 silenceGuide();
 if(t.answer!==i){
  t.listening=true;lessonFeedback.msg='没关系，再听听。';guideLayout();
  later(1150,()=>afterReading(()=>{t.listening=false;hearPart(2)}));return
 }
 const ball=t.kind==='ball';sparkle();discovery.trial=null;
 lessonFeedback.msg=(ball?'你听出了<em>'+matTitle(t.items[i])+'</em>！<br>同一个音，换颗球，<br>音色就变啦。':'你听出了<em>'+t.items[i].length+' 下</em>！<br>一样长的时间里，<br>敲得越多就越密。');guideLayout();later(3150,()=>afterReading(()=>lessonStep(ball?1:2)))
}
function pitchListen(high){
 const d=discovery.compare;if(!d||d.busy)return;
 silenceGuide();resetLessonTimers();d.busy=true;
 const words=high?'听听<em>拉高后</em>的声音。':'听听<em>原来</em>的声音。';
 lessonFeedback={kind:'track',p:d.p,msg:words};guideLayout();
 later(450,()=>tapSound(high?d.after:d.before));
 later(high?2050:1760,()=>afterReading(()=>{
  d.busy=false;
  if(!high){pitchListen(true);return}
  lessonStep(3)
 }))
}
function advanceListening(action){
 const t=discovery.trial;if(guideIndex<0||t?.listening||discovery.compare?.busy)return;
 if(action==='pair'&&discovery.compare){guideIndex=2;pitchListen(false);return}
 if(t)hearPart(action==='first'?0:2)
}
function pitchGoal(){
 for(const p of pieces.filter(q=>!lead(q)&&q.kind==='pitch'&&q.score?.length)){
  const index=p.score.findIndex(n=>n.midi%12<9);if(index<0)continue;
  return {p,index,old:p.score[index].midi}
 }
 return null
}
function tryPitch(p,i){
 const g=discovery.goal;if(!g||guideIndex!==2||lessonFeedback||p!==g.p)return;
 const newPitch=p.score[i]?.midi;
 if(i!==g.index||newPitch<=g.old){notify('试试把发光的木条往上拉');return}
 discovery.goal=null;discovery.finished=true;selected=null;selectedUI();render();sparkle();
 discovery.compare={before:g.old,after:newPitch,busy:false,p};
 lessonFeedback={kind:'track',p,msg:'你让声音变高啦！'};guideLayout();
 later(1050,()=>afterReading(()=>pitchListen(false)))
}
$('#hint').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.hear)advanceListening(b.dataset.hear);
 else if(b.dataset.guess!=null)answerRound(+b.dataset.guess);
 else if(b.hasAttribute('data-read')){const copy=$('#hint').cloneNode(true);copy.querySelectorAll('button').forEach(n=>n.remove());say(copy.textContent)}
};


let volumeBus=null;
const fader=$('#castleLevel');
function setLevel(){
 const value=clamp(Number(fader.value)||0,0,100);
 $('#castlePct').textContent=value+'%';
 if(volumeBus)volumeBus.gain.setTargetAtTime(value/100,audio.currentTime,.018);
 if(!value)silenceGuide()
}
fader.oninput=setLevel;
function outputChain(ac){
 const input=ac.createGain(),soft=ac.createWaveShaper(),curve=new Float32Array(8193);
 // A linear centre preserves quiet differences. Round the peaks before the final fader.
 for(let i=0;i<curve.length;i++){
  const x=i/4096-1,t=Math.abs(x);
  curve[i]=Math.sign(x)*(t<.55?t:.55+.39*Math.tanh((t-.55)/.39))
 }
 soft.curve=curve;
 const comp=ac.createDynamicsCompressor();
 comp.threshold.value=-11;comp.knee.value=9;comp.ratio.value=3.5;
 comp.attack.value=.005;comp.release.value=.19;
 volumeBus=ac.createGain();volumeBus.gain.value=(+fader.value)/100;
 input.connect(comp);comp.connect(soft);soft.connect(volumeBus);volumeBus.connect(ac.destination);
 return input
}
const lampClock=[0,0,0],lampCount=[0,0,0],pennants=[];
let seconds=0;
const towers=[[-6.55,5.02,6.43,4.6],[2.4,5.22,7.24,5.25],[6.55,5.02,6.28,4.45]];
function stageLights(){
 const levels=[0,0,0];
 if(playing)for(const b of balls){
   if(b.done)continue;
   const k=b.voice??(b.id%3);
   levels[k]=Math.max(levels[k],reducedMotion()?.55:.28+.72*lampClock[k])
 }
 return levels
}
function flagWave(){
 if(!gl?.bufferSubData||!pennants.length)return;
 const on=playing&&!reducedMotion();
 for(const [i,f] of pennants.entries()){
  if(!on&&!f.moving)continue;
  f.moving=on;const m=f.data.slice(),x=towers[i][0];
  if(on)for(let j=0;j<m.length;j+=9){
   const u=clamp((m[j]-x)/.59,0,1),s=seconds*3.7+i-u*2.8;
   m[j+2]+=u*(.065+.11*lampClock[i])*Math.sin(s);
   m[j+1]+=u*.09*Math.cos(s)
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,f.offset*4,m)
 }
}
function aureole(x,y,r,a){
 if(a<.01)return;
 const g=oc.createRadialGradient(x,y,0,x,y,r);
 g.addColorStop(0,'#ffffcc');g.addColorStop(.38,'#ffd04c9e');g.addColorStop(1,'#ffaf2600');
 oc.globalAlpha=a;oval(x,y,r,g,null)
}
function starAt(x,y,r){
 oc.beginPath();
 for(let j=0;j<8;j++){const a=j*Math.PI/4,k=j%2?r*.31:r;oc[j?'lineTo':'moveTo'](x+k*Math.cos(a),y+k*Math.sin(a)*1.25)}
 oc.closePath();oc.fillStyle='#fffad2';oc.fill()
}
function illuminate(){
 if(!playing)return;
 const light=stageLights(),s=cam.s;
 oc.save();
 for(const [i,[x,y,z,roof]] of towers.entries()){
  const a=light[i];if(!a)continue;
  garland(x,y,roof,i,a,s);const [u,v]=screen([x,y,z]);
  aureole(u,v,s*(.43+.43*a),a*.88);
  oc.globalAlpha=.42+a*.58;starAt(u,v,s*(.084+.13*a));
  if(!reducedMotion()&&a>.43){
   const side=i===2?-1:1;
   oc.globalAlpha=(a-.43)*1.7;
   starAt(u-side*s*(.46+.28*(1-a)),v-s*(.2+.65*(1-a)),s*.09)
  }
  // In the software renderer the arched lanterns are projected on the same tower faces.
  if(!gl){
   for(const dx of [-.39,0,.39]){
    const [xx,yy]=screen([x+dx,y-.82,roof-.96]);
    oc.globalAlpha=.88;oc.beginPath();oc.roundRect(xx-s*.108,yy-s*.235,s*.216,s*.47,[s*.1,s*.1,1,1]);oc.fillStyle='#ffe48b';oc.fill()
   }
  }
 }
 const crest=Math.max(...light);
 for(let j=0;j<4;j++){
  const [x,y]=screen([-1.31+.79*j,2.05,4.005]);
  const power=light[j===0?0:j===3?2:1];
  if(power){aureole(x,y,.31*s,power*.64);oc.globalAlpha=.52+.47*power;oval(x,y,s*.075,'#fff8bd','#d99840',1)}
 }
 oc.restore()
}
function ribbon(p,b){
 if(p.kind==='rest')return;
 const k=b.voice??(b.id%3),glow=lampClock[k],s=cam.s;
 oc.save();oc.lineCap='round';oc.lineJoin='round';
 for(const side of [-1,1]){
  oc.beginPath();
  for(let i=0;i<=22;i++){
   const t=i/22,theta=p.rot*Math.PI/2+(p.kind==='bend'?t*Math.PI/2:0),v=point(p,t,.56);
   const [x,y]=screen([v[0]-.57*side*Math.sin(theta),v[1]+.57*side*Math.cos(theta),v[2]]);
   if(i)oc.lineTo(x,y);else oc.moveTo(x,y)
  }
  oc.globalAlpha=.48+.52*glow;oc.shadowColor='#ffcf61';oc.shadowBlur=7;
  oc.lineWidth=Math.max(1.4,s*.074);oc.strokeStyle='#fff4b0';oc.stroke()
 }
 oc.restore()
}
function garland(x,y,roof,i,a,s){
 const [cx,cy]=screen([x,y,roof+.28]);
 const radius=(i===1?.95:.85)*s;
 const yy=dx=>cy+Math.sin(elev)*Math.sqrt(Math.max(0,radius*radius-dx*dx));
 oc.save();oc.lineCap='round';oc.beginPath();
 for(let k=-16;k<=16;k++){
  const dx=k*radius*.054;
  if(k===-16)oc.moveTo(cx+dx,yy(dx));else oc.lineTo(cx+dx,yy(dx))
 }
 oc.globalAlpha=.7;oc.strokeStyle='#d69646';oc.lineWidth=1.5;oc.stroke();
 for(let k=0;k<7;k++){
  const dx=(k-3)*radius*.28,Y=yy(dx);
  const phase=(lampCount[i]+k)%7;
  const intensity=reducedMotion()?.7:phase===0||phase===6?1:phase===1||phase===5?.64:.32;
  const power=.28+a*intensity;
  aureole(cx+dx,Y,s*(.14+.16*intensity),Math.min(.94,power));
  oc.globalAlpha=.68+.32*intensity;
  oval(cx+dx,Y,s*(.047+.032*intensity),intensity>.6?'#fffbd7':'#ffd678','#e7a544',.55)
 }
 oc.restore()
}


function recordingCursor(){
 if(!document.body?.append)return;
 const dot=$('#mouseDot'),html=document.documentElement;
 function hide(){html.classList.remove('roundAim');dot.hidden=true;dot.classList.remove('down')}
 function move(e){
  if(e.pointerType!=='mouse'||e.clientX<0||e.clientY<0||e.clientX>=window.innerWidth||e.clientY>=window.innerHeight){hide();return}
  dot.style.transform='translate3d('+(e.clientX-13)+'px,'+(e.clientY-13)+'px,0)';
  if(dot.hidden){dot.hidden=false;html.classList.add('roundAim')}
  dot.classList.toggle('down',!!(e.buttons&1))
 }
 window.addEventListener('pointermove',move,true);
 window.addEventListener('pointerup',move,true);
 window.addEventListener('pointerdown',e=>{
  move(e);if(dot.hidden||e.button!==0||reducedMotion())return;
  const halo=document.createElement('i');halo.className='tapHalo';halo.setAttribute('aria-hidden','true');
  halo.style.left=e.clientX-12+'px';halo.style.top=e.clientY-12+'px';document.body.append(halo);setTimeout(()=>halo.remove(),480)
 },true);
 window.addEventListener('pointerout',e=>{if(!e.relatedTarget)hide()},true);
 window.addEventListener('pointercancel',hide,true);
 window.addEventListener('blur',hide);
 document.addEventListener('visibilitychange',hide);
 window.addEventListener('keydown',e=>{if(e.key==='Tab')hide()});
 window.hideMouseDot=hide
}
recordingCursor();
let sampleBall=null;
function demoLayer(){
 const a=sampleBall;if(!a||playing)return;
 const {p,t}=a,[x,y]=screen(point(p,.5,.42));
 oc.save();
 const w=cam.s;
 const pos=screen(point(p,t,.68));
 oc.lineJoin='round';oc.lineCap='round';
 oc.strokeStyle='#fff9dc';oc.lineWidth=w*.89;
 oc.beginPath();for(let i=0;i<=18;i++){const q=screen(point(p,i/18,.39));if(i===0)oc.moveTo(q[0],q[1]);else oc.lineTo(q[0],q[1])}
 oc.globalAlpha=.62;oc.stroke();oc.globalAlpha=1;oc.strokeStyle='#e5a938';oc.lineWidth=2;oc.setLineDash([4,5]);oc.stroke();oc.setLineDash([]);
 const label='积木演示 · '+TYPES[p.kind].name;
 oc.font='bold 14px "Microsoft YaHei",sans-serif';const half=64;
 const cx=clamp(x,half+6,width-half-6),cy=clamp(y-w*1.14-24,53,height-44);
 oc.fillStyle='#fff7d6';oc.strokeStyle='#dda74a';oc.lineWidth=2;
 oc.beginPath();oc.roundRect(cx-half,cy-16,half*2,32,15);oc.fill();oc.stroke();
 oc.fillStyle='#69431e';oc.textAlign='center';oc.textBaseline='middle';oc.fillText(label,cx,cy-1);
 oc.strokeStyle='#d18d23';oc.beginPath();oc.moveTo(cx-46,cy+11);oc.lineTo(cx-46+92*a.u,cy+11);oc.stroke();
 oc.translate(pos[0],pos[1]);oc.shadowBlur=12;oc.shadowColor='#ffce45';
 oc.fillStyle='#ffbe33';oc.strokeStyle='#fffce8';oc.lineWidth=2.3;
 oc.beginPath();for(let j=0;j<10;j++){const d=j*Math.PI/5-Math.PI/2,r=j%2?7:14;oc.lineTo(r*Math.cos(d),r*Math.sin(d))}oc.closePath();oc.fill();oc.stroke();
 oc.restore()
}
function showDemo(p){
 if(playing||!p||devices[p.kind]||!labMode()&&p.kind==='pitch')return;
 cancelToyPreview();
 const seq=previewSeq,ms=p.kind==='ramp'?[2300,1820,1440][speedLevelOf(p)]:p.kind==='rest'&&!labMode()?[760,1290,1850][restLevelOf(p)]:2050;
 const root=rootFor(p),mat=balls.find(b=>b.start===root?.id)?.mat||'wood';
 let prev=p,carry=0;
 for(let i=0;i<pieces.length;i++){prev=pieces.find(v=>linked(v,prev));if(!prev)break;if(prev.noteIndex!=null){carry=prev.noteIndex;break}}
 try{initAudio()}catch{}
 const begin=performance.now()+180;
 const notes=trackHits(p).map((t,i)=>({t:localClock(p,t),i})).filter(v=>p.kind==='rhythm'||!p.muted?.[v.i]);
 const scheduled=!!audio&&p.kind==='rhythm';
 if(scheduled){
 const base=audio.currentTime+.18;
 for(const {t,i} of notes)tone(midiHz(p.score?.[i]?.midi??72),'wood',1.85,1,.21,base+t*ms/1000)
 }
 let k=0;
 const walk=now=>{
  if(seq!==previewSeq||playing)return;
  const u=clamp((now-begin)/ms,0,1);
  while(k<notes.length&&notes[k].t<=u){
    const hit=notes[k++],n=p.score?.[hit.i];
    if(!scheduled)tone(midiHz(n?.midi??60+scaleSteps[carry]),mat,1.35,p.sustain??1,.22)
  }
  sampleBall=now>begin+ms+220?null:{p,t:reducedMotion()?.5:progressAt(p,u),u};
  render();if(sampleBall)requestAnimationFrame(walk)
 };
 walk(performance.now())
}

const doors=$('#choosePlay');
function openChoice(){
 if(!doors.showModal){beginLesson();return}
 doors.showModal()
}
let workshop=null;
const trailSteps=[
 ['pitch-0','把红色哆拖到虚线里，给小球搭起点。'],
 ['road-0','接一块原木直道。它会再唱一次哆。'],
 ['wood-0','接上原木坡道。下坡后，音会变低吗？'],
 ['fork-0','三个哆一样高！接上分岔，给小球两条路。'],
 ['pitch-5','先在右边接蓝色啦，把低音换成高音。'],
 ['rhythm-1','在啦后面接节奏块，让它多敲几下。'],
 ['curve-2','再接蓝色延音。刚才的节奏还在，最后一个啦会拉长。'],
 ['spring-0','接上弹跳。小球落地时，还会再唱一个啦。'],
 ['pitch-2','换条路！把黄色咪接到分岔的另一边。'],
 ['bend-0','用原木弯道拐个弯。换了方向，还是咪。'],
 ['repeat-0','接上循环，让小球回来再走一遍。']
];
function trailPlan(){
 const a=[];
 for(const [i,[id]] of trailSteps.entries()){
  const v=trayItems.find(v=>v.id===id),s=i===0?{dir:0,pos:[-6.65,-3.65,GROUND+.85]}:i===8?slotExit(a[3],true):port(a[i-1],true);
  a.push({id:0,kind:v.kind,...variantData(v),x:s.pos[0],y:s.pos[1],z:s.pos[2],rot:s.dir,snap:i>0})
 }
 return a
}
function welcomeNotes(){
 if(preset!=='empty')return;
 if(workshop){noteGuideChange();render();return}
 const saved=pieces.length?{data:serialize(),undo:[...undoStack],redo:[...redoStack]}:null;
 if(saved){loadPreset('empty');undoStack.length=redoStack.length=0;updateHistory()}
 workshop={saved,heard:new Set(),mode:'listen',plan:trailPlan(),passed:0};
 const h=$('#noteStar');
 h.innerHTML='<svg viewBox="-52 -52 104 104" width="57" height="57">'+starFace('tinyNotes')+'</svg><span></span><button>'+(saved?'回到作品':'自己玩')+'</button>';
 h.onclick=e=>{if(e.target.closest('button'))finishNotes()};
 noteGuideChange();render()
}
function finishNotes(){
 const saved=workshop?.saved;workshop=null;$('#noteStar').hidden=true;
 if(saved){
  stop();clearPlacement();selected=null;({pieces,balls,preset,nextId,nextBall}=JSON.parse(saved.data));
  undoStack.splice(0,undoStack.length,...saved.undo);redoStack.splice(0,redoStack.length,...saved.redo);
  baseline=saved.data;change()
 }else render()
}
function noteGuideChange(){
 if(!workshop)return;
 if(preset!=='empty'){workshop=null;$('#noteStar').hidden=true;return}
 const t=workshop,h=$('#noteStar');
 const matches=t.plan.map(q=>pieces.find(p=>p.kind===q.kind&&p.rot===q.rot&&dist([q.x,q.y,q.z],[p.x,p.y,p.z])<.03&&q.variant===p.variant));
 let i=matches.findIndex(p=>!p);if(i<0)i=matches.length;
 const fork=matches[3],msg=h.querySelector('span');
 t.index=i;t.target=null;t.mode='build';t.item=null;
 if(i<3)t.passed=0;else if(i<8)t.passed=Math.min(1,t.passed);else if(i<11)t.passed=Math.min(2,t.passed);
 let words;
 if(!i&&(!t.heard.has(0)||!t.heard.has(6))){
   t.mode='listen';const low=t.heard.has(0);t.item=low?'pitch-6':'pitch-0';
   words=low?'再点紫色西，听听它比哆高多少。':'七个音排好啦！先点红色哆，也可以点点别的音。'
 }else if(i>=3&&!t.passed){
   t.mode='play';words='点播放，数一数小球唱了几次哆。'
 }else if(i>=8&&t.passed===1){
   t.mode='play';words='点播放。听，高高的啦先敲几下，再拖长。'
 }else if(i<11){
   t.item=trailSteps[i][0];t.target=t.plan[i];words=trailSteps[i][1]
 }else if(t.passed<3){
   t.mode=fork.turn?'play':'switch';t.target=fork;
   words=fork.turn?'点播放，听听咪是怎么重复的。':'点一下圈里的分岔，让小球转弯去找咪。'
 }else{
   t.mode='done';words='两条路都会唱了！同一句里，音高、节奏和长短可以一起变。';
   if(!t.saved&&h.querySelector('button'))h.querySelector('button').textContent='自己搭'
 }
 if(msg)msg.textContent=words;h.hidden=false
}
function workshopMarks(){
 const t=workshop;if(!t||playing||preset!=='empty')return;
 oc.save();oc.strokeStyle='#267864';oc.lineWidth=3;oc.shadowBlur=4;oc.shadowColor='#fff';
 const outline=(x,y,w,h)=>{oc.beginPath();oc.roundRect(x-w/2,y-h/2,w,h,9);oc.stroke()};
 if(t.mode==='play'){
  const r=$('#play').getBoundingClientRect();outline(r.left+r.width/2,r.top+r.height/2,r.width+8,r.height+8)
 }else{
  const v=trayItems.find(v=>v.id===t.item),s=cam.s;
  if(v){const [x,y]=trayLocation(v);outline(x,y,s*2.04,s*(v.single?1.56:.67))}
  if(t.target){
   const [x,y]=screen(point(t.target,.5,.45));
   if(t.mode==='switch'){oc.beginPath();oc.arc(x,y,s*.93,0,TAU);oc.stroke()}
   else{
    const a=screen(point(t.target,0,.45)),b=screen(point(t.target,1,.45));
    oc.setLineDash([6,4]);outline(x,y,Math.max(s*1.4,Math.abs(b[0]-a[0])+6),Math.max(s*.85,Math.abs(b[1]-a[1])+9));
    oc.fillStyle='rgba(255,255,238,.64)';oc.fill();oc.setLineDash([]);
    oc.fillStyle='#27705c';oc.beginPath();oc.arc(x,y,4,0,TAU);oc.fill()
   }
  }
 }
 oc.restore()
}
function workshopPlay(){
 const t=workshop;if(!t)return;
 t.seen=new Set();$('#noteStar').hidden=true
}
function trailFinish(){
 const t=workshop;if(!t)return;
 if(t.mode==='play'&&t.seen?.has(t.plan[[2,7,10][t.passed]]?.variant))t.passed++;
 noteGuideChange();render()
}
function trailDrop(v,x,y){
 const t=workshop;
 if(!t||t.mode==='done')return null;
 const q=t.target;
 if(t.mode==='build'&&v.id===t.item){
  const [u,w]=screen(point(q,.5,.45));
  if(Math.hypot(x-u,y-w)<Math.max(42,cam.s*1.55))return {...q,valid:valid(q)}
 }
 return {valid:false,practice:true}
}



$('#toNotes').onclick=()=>{doors.close();cancelFilm();loadPreset('empty');welcomeNotes()};
$('#toSongs').onclick=()=>{doors.close();cancelFilm();loadPreset('mint');beginLesson()};
doors.oncancel=e=>{e.preventDefault();$('#toSongs').click()};
function compareSong(old,p){showDemo(p)}
function tabs(){
 const free=!labMode(),on=filmState==='off'&&!playing&&guideIndex<0&&!doors.open;
 $('#boxTabs').hidden=!on||!!lab;
 for(const k of ['path','music','toys']){
   const el=$('#'+k+'Bin');el.hidden=true;el.setAttribute('aria-pressed',String(k===drawer))
 }
 $('#morePath').hidden=true;$('#lessonShelf').hidden=!free||!!workshop;$('#boxTabs').hidden=!on||!!lab||free&&!!workshop;$('#quest').hidden=free;
 $('#labHint').hidden=!(lab&&on);mozUI();$('#bringSong').hidden=free||!!lab||!on
}
for(const k of ['path','music','toys'])$('#'+k+'Bin').onclick=()=>{
 if(workshop&&k!=='path')finishNotes();
 setPage(k);
 if(k==='toys')notify('拖到路上，点分岔换方向，点循环换次数');
 if(k==='music')notify('小球记住上一个音，遇到节奏就再敲几下')
};
$('#morePath').onclick=()=>{setPage('path');pickFromBox(timberForPath(),true)};
function timberForPath(){return trayItems.find(t=>t.kind==='pitch')||trayItems[0]}
const challenges=[
 ['rhythm',2,'听一听','星星敲了几下？把同样的节奏放到星星上。'],
 ['rest',1,'找一找','哪块能让音乐歇一会儿？把它放到星星上。'],
 ['curve',2,'试一试','把星星这里的尾音拖到最长。找找哪条金色彩带最长。'],
 ['rhythm',0,'修一修','我把这里的节奏换乱了。听听原来的敲法，再帮我换回来。']
];
function newLab(i){
 finishGuide();dismiss();cancelToyPreview();
 const [kind,k,name,desc]=challenges[i];
 const targets=pieces.filter(p=>!p.plain&&p.kind!=='ramp'&&p.sourceNotes?.length);
 const p=targets.find(p=>p.kind===kind&&pick(...screen(point(p,.5,.45)))===p)||targets[0];
 if(!p)return;
 const goal=i===3?['rhythm-0','rhythm-1','rhythm-2'].find(x=>x===p.variant)||'rhythm-1':kind+'-'+k;
 lab={id:p.id,i,goal,solved:false};
 if(i===3){fitSong(p,trayItems.find(t=>t.id===(goal==='rhythm-2'?'rhythm-0':'rhythm-2')));change()}
 $('#labName').textContent='★ '+name;$('#labText').textContent=desc;
 $('#advanceLab').textContent='换一题';$('#listenGoal').hidden=i===1;
 geometryDirty=true;render();if(i!==1)hearTarget()
}
function hearTarget(){
 if(!lab)return;
 cancelToyPreview();
 const v=trayItems.find(t=>t.id===lab.goal);
 const hits=v.spec.hits||[.06],seq=previewSeq;
 try{initAudio()}catch{}
 for(const t of hits)toyTimers.push(setTimeout(()=>{if(previewSeq===seq)tone(midiHz(60),'wood',1.5,v.spec.sustain??1,.16)},t*1920))
}
function gradeLab(p){
 if(!lab||lab.solved||!p||p.id!==lab.id)return;
 lab.solved=lab.i===1?p.kind==='rest':p.variant===lab.goal;
 $('#labText').textContent=lab.solved?['听对了！同一段路，木片越多，敲得越密。','找到了！音乐里安静的那一段叫休止。','成功啦！尾音留得更久，这就是延音。','修好了！你找回了刚才的节奏。'][lab.i]:'再试一次，看看木片的数量和彩带的长短。';
 if(lab.solved){sparkle();$('#advanceLab').textContent=lab.i===3?'完成':'下一题'}
}
function quitLab(){lab=null;cancelToyPreview();render()}
$('#listenGoal').onclick=hearTarget;
$('#advanceLab').onclick=()=>lab?.i===3&&lab.solved?quitLab():newLab(((lab?.i??0)+1)%4);
$('#quest').onclick=()=>newLab(0);
$('#exitLab').onclick=quitLab;

function focusMix(b,p){
 if(!labMode()||shot)return 1;
 if(p.experiment&&p.kind==='rhythm')return 1.55;
 return balls.some(o=>o!==b&&!o.done&&o.launch===1&&o.collect==null&&pieces.some(v=>v.id===o.current&&v.experiment&&v.kind==='rhythm'))?.32:1
}
$('#lessonShelf').onclick=()=>{dismiss();welcomeNotes()};
// Four bars, 2/4. Educational reduction inspired by K.265, not a transcription.
function moz(){return pieces[0]?.moz}
const mozTools=[
 ['高音加花','pitch',[.1,.3,.5,.7,.9]],['低音加花','rhythm',[.1,.26,.42,.58,.74,.9]],
 ['休止','rest',[]],['延音','curve',[.1]],['速度','ramp',[.18,.52,.86]]
];
function mozBins(){return mozTools.map(([name,kind,hits],i)=>[name,[{name,kind,id:'moz'+i,spec:{hits,drop:i===4?.65:0,pitches:i===0?[0,4,7,4,9]:undefined}}]])}
let verseSave=null;function mozBegin(){if(!moz())verseSave=preset==='mint'?serialize():null;if(workshop)finishNotes();
 stop();dismiss();finishGuide();lab=null;az=0;elev=ISO_ELEV;
 pieces=[];balls=[];nextId=1;nextBall=1;preset='mint';
 const f=add('fork',{x:-5,y:1.95,z:3.3,rot:3,hits:[]});
 f.turn=false;f.moz={step:0,fx:[false,false,false,false,false]};f.voice=0;f.intro=.32;
 const bend=connect('bend',f);bend.intro=.48;bend.hits=[];bend.plain=true;
 const port2=slotExit(f,true),bridge=add('road',{x:port2.pos[0],y:port2.pos[1],z:3.3,rot:0,hits:[],plain:true});bridge.intro=.48;
 const mid=add('road',{x:-5,y:-2.95,z:1.54,rot:0,hits:[],plain:true}),bass=add('road',{x:-5,y:-4.53,z:.38,rot:0,hits:[],plain:true});
 mid.intro=bass.intro=.8;mid.voice=2;bass.voice=1;
 for(const [row,root] of [bend,bridge,mid,bass].entries()){
  let prev=root;
  for(let i=0;i<4;i++){
   const p=connect('road',prev);p.row=row;p.bar=i;p.voice=[0,0,2,1][row];prev=p
  }
 }
 balls=[f,mid,bass].map((p,i)=>({id:nextBall++,start:p.id,mat:['wood','cork','wood'][i],speed:1,reference:1,gain:[.95,.3,.64][i],voice:p.voice}));
 $('#mozFace').innerHTML='<svg viewBox="-52 -52 104 104">'+starFace('mozGuide')+'</svg>';
 mozScore();change()
}
function mozScore(){
 const f=pieces[0],m=moz(),[high,low,gap,ring,fast]=m.fx;
 const melody=[[72,72],[79,79],[81,81],[79]];
 const treble=[[72,71,72,74,76,74,76,77],[79,78,79,81,83,81,79,77],[81,80,81,83,84,83,81,77],[79,76,74,72,79]];
 const bass=[[48,55,52,55,48,55,52,55],[52,55,60,55,52,55,60,55],[53,57,60,57,53,57,60,57],[48,55,52,55,48,55,52,55]];
 for(const p of pieces){
  if(p.row==null)continue;
  const i=p.bar,r=p.row,active=r===1||r>=2&&f.turn;
  const ornate=r===1&&high||r===3&&f.turn&&low;
  let ns=r===3?(ornate?bass[i]:[[48],[52],[53],[48]][i]):r===2?[[64],[67],[65],[64]][i]:ornate?treble[i]:melody[i];
  const quiet=active&&gap&&i===1,long=active&&ring&&i===3;
  p.kind=quiet?'rest':long?'curve':ornate?(r===1?'pitch':'rhythm'):'road';
  p.plain=p.kind==='road';p.quick=active&&fast;p.sustain=long?2.25:1;
  const units=ornate?8:r<2?2:1;
  p.hits=ns.map((_,j)=>j/units+.026);
  p.score=ns.map((midi,j)=>({midi,len:long&&j===ns.length-1?1.35:ornate?.13:ns.length===1?.83:.39}));
  p.muted=quiet?ns.map((_,j)=>j>=units/2||units===1):[];
  if(quiet&&units===1){p.muted=[false];p.score[0].len=.23}
  p.variant=quiet?'moz2':long?'moz3':ornate?(r===1?'moz0':'moz1'):null
 }
}
function mozRate(p){return 1/(p.intro||(pieces[0].turn&&moz().fx[4]?1.02:1.38))}
const mozSteps=[
 ['主题 · 找到小星星','点播放，听听「哆哆、嗦嗦、啦啦、嗦」。'],
 ['分岔 · 换条路','一条路唱原曲，另一条换个唱法。点发光的分岔换路。'],
 ['第一变奏 · 高音','给歌添几个小音，叫加花。把「高音加花」拖到亮处。'],
 ['第一变奏 · 听高音','点播放。添了小音，还能听出《小星星》吗？'],
 ['第二变奏 · 低音','同一首歌换个唱法，叫变奏。把「低音加花」拖到最下层试试。'],
 ['第二变奏 · 听低音','点播放，听最下面的小球怎样为旋律伴奏。'],
 ['我的变奏 · 合起来','保留低音，再把「高音加花」拖到上面。'],
 ['我的变奏 · 一起跑','点播放。这次高音和低音一起跑！'],
 ['我的变奏','再加休止、延音或速度。也可以带到旋律工坊，接着搭！']
];
let mozDrag=null;
function mozGoal(){return ({2:0,4:1,6:0})[moz()?.step]}
function mozRows(i){return i===0?[1]:i===1?[3]:[1,2,3]}
function mozToggle(){
 const m=moz(),f=pieces[0];if(!m||playing)return;
 f.turn=!f.turn;if(f.turn&&m.step===1)m.step=2;
 mozDrag=null;mozScore();change()
}
function mozAfter(){
 const m=moz();if(!m||shot)return;
 if(m.step===0&&!pieces[0].turn)m.step=1;
 else if(pieces[0].turn&&[3,5,7].includes(m.step))m.step++;
 render()
}
function mozApply(i){
 const m=moz();if(!m||playing)return;
 if(m.step<8&&i!==mozGoal()){notify('先跟着星星试一试');return}
 pieces[0].turn=true;
 if(m.step===4)m.fx[0]=false;
 m.fx[i]=m.step<8||!m.fx[i];if(m.step<8)m.step++;
 mozDrag=null;mozScore();change()
}
function mozUI(){
 const m=moz(),on=!!m&&filmState==='off'&&!doors.open;
 $('#mozHint').hidden=!on;
 $('#mozOpen').hidden=!!m||preset!=='mint';$('#mozExit').hidden=$('#mozRoute').hidden=$('#mozFree').hidden=!m;
 if(!m)return;
 $('#quest').hidden=true;
 const side=pieces[0].turn,step=m.step,fx=m.fx.map((v,i)=>v?mozTools[i][0]:'').filter(Boolean);
 const [title,words]=mozSteps[step];
 $('#mozChapter').textContent=playing?(side?'正在演奏 · 变奏':'正在演奏 · 主题'):title;
 $('#mozWords').textContent=!side&&step>=2?'现在走主题。点分岔切回变奏，刚才的积木还在。':playing?(side?fx.join(' · ')||'听听熟悉的旋律':'跟着小球唱一唱。'):step===8?'点分岔再听原曲。想接着搭？点上方歌名，选「用这首歌继续搭」。':words;
 $('#mozRoute').textContent=side?'分岔 · 回主题':'分岔 · 去变奏';
 $('#mozRoute').hidden=step===0;
 $('#mozFree').textContent=step===8?'再学一次':'自己试';
 $('#songStyle').textContent=side?'我的变奏':'变奏教学 · 主题'
}
function mozHit(x,y,q){const a=screen(point(q,.5,.45));return Math.hypot(a[0]-x,a[1]-y)}
function mozDown(x,y,e){
 if(playing)return;
 const m=moz(),v=trayPick(x,y);
 if(v){
  const i=trayItems.indexOf(trayItems.find(t=>t.id===v.id));
  if(m.step<8&&i!==mozGoal()){notify('看看星星的提示');return}
  mozDrag={i,x,y,ox:x,oy:y,id:e.pointerId};
  if(e.pointerType!=='hand')try{canvas.setPointerCapture(e.pointerId)}catch{}
  render();return
 }
 if(mozDrag){mozDrop(x,y);return}
 if(mozHit(x,y,pieces[0])<Math.max(cam.s,29)){if(m.step>0)mozToggle();else notify('先点播放，听听主题');return}
 if(m.step===8){const p=pieces.find(p=>p.row!=null&&mozHit(x,y,p)<cam.s*.77);if(p&&((p.row===0)===pieces[0].turn))mozToggle()}
}
function mozDrop(x,y){
 const d=mozDrag;mozDrag=null;
 if(!d||!moz())return;
 const ok=pieces.some(p=>mozRows(d.i).includes(p.row)&&mozHit(x,y,p)<Math.max(cam.s*1.14,32));
 if(ok)mozApply(d.i);else{notify('放在亮起来的轨道上');render()}
}
function mozMarks(){
 const m=moz(),s=cam.s;
 oc.save();oc.textBaseline='middle';oc.textAlign='center';oc.font='bold '+clamp(s*.4,12,17)+'px "Microsoft YaHei",sans-serif';
 function badge(x,y,txt,active){
  const w=(oc.measureText(txt)?.width||32)+19;
  oc.beginPath();oc.roundRect(x-w/2,y-12,w,24,12);oc.fillStyle=active?'#357661':'#fff5dc';oc.fill();oc.strokeStyle=active?'#f7dc98':'#dfbc83';oc.lineWidth=1.6;oc.stroke();oc.fillStyle=active?'#fff8e7':'#805936';oc.fillText(txt,x,y)
 }
 const i=mozDrag?.i??mozGoal(),f=pieces[0];
 for(let r=0;r<4;r++){
  const row=pieces.filter(p=>p.row===r),a=screen(point(row[0],0,.48)),b=screen(point(row[3],1,.48));
  const live=r<2?(r===1)===f.turn:f.turn&&r===3&&m.fx[1];
    for(const p of row)if(p.plain){
   for(const hit of p.hits){
    const [u,v]=screen(point(p,hit,.39));
    oc.beginPath();oc.arc(u,v,Math.max(2,s*.102),0,TAU);oc.fillStyle=live?'#31775e':'#92663a';oc.fill()
   }
  }
  if(!playing&&i!=null&&mozRows(i).includes(r)){
   oc.save();oc.beginPath();oc.moveTo(a[0],a[1]);oc.lineTo(b[0],b[1]);oc.strokeStyle='#ffde7a99';oc.lineWidth=s*.64;oc.lineCap='round';oc.stroke();oc.setLineDash([6,5]);oc.strokeStyle='#fff8d6';oc.lineWidth=3;oc.stroke();oc.restore()
  }
  badge(b[0]+Math.cos(az)*s*2.36,b[1]+Math.sin(az)*s, [ '主题','变奏','和声','低音'][r],live)
 }
 if(!playing){
  if(m.step===1||m.step>=2&&!f.turn)markSlot(f,'↗',true);
  for(const [j,v] of trayItems.entries()){
    const [x,y]=trayLocation(v);
    if(j===i||m.fx[j]){
     oc.strokeStyle=j===i?'#25806c':'#c29344';oc.lineWidth=3;oc.beginPath();oc.roundRect(x-s*1.43,y-s*.85,s*2.86,s*1.65,9);oc.stroke();
     if(m.fx[j])badge(x,y-s*.89,'✓',true)
    }
  }
  if(mozDrag)badge(mozDrag.x,mozDrag.y-24,mozTools[i][0],true)
 }
 oc.restore()
}
$('#mozOpen').onclick=mozBegin;
$('#mozExit').onclick=()=>{loadPreset('mint');if(verseSave){({pieces,balls,preset,nextId,nextBall}=JSON.parse(verseSave));change()}notify('已回到整首《小星星》')};
$('#mozRoute').onclick=mozToggle;
$('#mozFree').onclick=()=>{if(moz().step===8){mozBegin();return}moz().step=8;pieces[0].turn=true;mozScore();change()};

let mozStartTime=null;
function mozSchedule(){
 mozStartTime=null;
 if(!moz()||!audio||!audio.createOscillator)return;
 const origin=audio.currentTime-seconds+.025;
 for(const b of balls){
  if(b.done)continue;
  let at=.4;
  for(let p=pieces.find(p=>p.id===b.start);p;p=nextPiece(p)){
   const duration=1/mozRate(p);
   for(let j=0;j<p.hits.length;j++){
    const event=at+p.hits[j]*duration;
    if(event<seconds||p.muted?.[j])continue;
    const n=p.score[j],gain=b.gain*(j%4===0?1:.72);
    tone(midiHz(n.midi),b.mat,gain,p.sustain,n.len,origin+event)
   }
   at+=duration
  }
 }
 mozStartTime=origin
}
function mozFrame(){
 let delta=Math.max(0,Math.min(12,audio.currentTime-mozStartTime-seconds));
 while(delta>1e-7){
  const step=Math.min(.01,delta);
  balls.forEach(b=>stepBall(b,step));seconds+=step;delta-=step
 }
}


function bringSong(){
 if(playing||!labMode())return;
 const source=moz()?(pieces[0].turn?'我的变奏':'小星星主题'):scores[preset][0];
 const lanes=balls.map(b=>{
  const events=[],seen=new Set();planBars(b);
  let time=0;
  for(let p=pieces.find(p=>p.id===b.start);p&&!seen.has(p.id);p=nextPiece(p)){
   seen.add(p.id);if(p.intro)continue;
   const span=1/songRate(b,p);
   trackHits(p).forEach((t,i)=>{
    const n=p.score?.[i];if(!n||p.muted?.[i])return;
    events.push({time:time+localClock(p,t)*span,midi:n.midi,len:n.len,sustain:p.kind==='curve'?p.sustain??1.38:1})
   });
   time+=span
  }
  return {events,time,mat:b.mat,voice:b.voice,gain:b.gain}
 }).sort((a,b)=>[0,2,1].indexOf(a.voice)-[0,2,1].indexOf(b.voice));
 if(!lanes.length||!lanes.some(v=>v.events.length)){notify('先把小球放进投球口');return}
 const count=8,span=Math.max(...lanes.map(l=>l.time))/count;
 if(!span)return;
 dismiss();finishGuide();lab=null;az=0;elev=ISO_ELEV;nextId=1;nextBall=1;preset='empty';pieces=[];balls=[];fillBox();
 lanes.forEach(({events,mat,voice,gain},row)=>{
  let prev;
  for(let i=0;i<count;i++){
    const ns=events.filter(e=>Math.min(count-1,Math.floor(e.time/span+1e-7))===i);
    const p=add(ns.length?'pitch':'road',{x:-6.8+i*LEN,y:.22-2.38*row,z:GROUND,rot:0});
    p.voice=voice;p.clip=span;p.hits=ns.map(n=>clamp(n.time/span-i,.00001,.99999));
    p.score=ns.map(({midi,len,sustain})=>({midi,len,sustain}));
    if(ns.length===1){
      const k=scaleSteps.indexOf(ns[0].midi%12);
      if(k>=0){p.noteIndex=k;p.variant='pitch-'+k}
    }
    if(!ns.length)p.plain=true;
    if(i===0)balls.push({id:nextBall++,start:p.id,mat,gain,voice,speed:1,reference:1});
  }
 });
 change();notify('《'+source+'》带来啦！拖一个音换掉一块，或接在路的末尾。')
}
$('#bringSong').onclick=bringSong;


initRenderer();loadPreset('mint');

// Gesture input shares the exact same scene handlers as a physical pointer.
// No video source is requested on load or by the offline self-check.
const video=$('#camera'),cursor=$('#hand'),stateLine=$('#handStatus');
let run=null,pointed=null,gesture={},holdMouseUntil=0;
function notice(message,warn=false){
 const box=$('#camNotice');box.textContent=message;box.hidden=!message;box.dataset.level=warn?'warn':'ok'
}
function aim(node){
 if(node!==pointed){pointed?.classList.remove('pointed');pointed=node;node?.classList.add('pointed')}
}
function resetGesture(cancel=true){if(grip?.hand)keyUp(true);resetDwell();
 if(cancel&&gesture.action==='canvas'){
  selected=null;cancelPlacement()
 }
 gesture={armed:false,pinched:false,seen:0,handX:null,handY:null,action:null};
 cursor.hidden=true;cursor.classList.remove('closed','lost','viewing','readyGrab');aim(null)
}
function pointNode(x,y){
 const n=document.elementFromPoint(x,y);
 if(!n)return null;
 const b=n.closest('button');
 if(b&&!b.disabled&&b.id!=='camToggle'&&b.id!=='checkHand')return b;

 if(n===canvas)return canvas;
 return null
}
const pseudo=(x,y)=>({clientX:x,clientY:y,isPrimary:true,button:0,pointerType:'hand'});

function handPress(x,y){
 const node=pointNode(x,y);if(!playing&&node?.dataset?.k!=null){gesture.action='key';keyDown(node,x,y,true);return}if(playing||rotating||node!==canvas)return;
 if(!moz()&&!pending&&!holding&&!trayPick(x,y)&&!hitBall(x,y)&&!pick(x,y))return;
 gesture.action='canvas';originalDown(pseudo(x,y))
}
function handMove(x,y){
 if(gesture.action==='key')keyMove(x,y);else if(gesture.action==='canvas')originalMove(pseudo(x,y));
 else if(!gesture.pinched){
  const n=pointNode(x,y);aim(n===canvas?null:n);
  if(n===canvas)originalMove(pseudo(x,y));
  else if(ballHover||trayFocus)canvas.onpointerleave()
 }
}
function handRelease(x,y){
 const g=gesture,mode=g.action;g.action=null;
 g.cool=performance.now()+340;
 if(mode==='key'){keyUp();return}if(mode==='canvas'){
  if(pointNode(x,y)===canvas)originalUp(pseudo(x,y));
  else cancelPlacement()
 }
}
function handMissing(t){resetDwell();if(gesture.look){gesture.look=null;gesture.cool=t+320;cursor.classList.remove('viewing');cursor.style.background=''}
 const g=gesture;
 if(g.seen&&t-g.seen>450){
  resetGesture();stateLine.textContent='请重新张开手掌';
  if(!drag&&!holding&&(!pending||g.pinched))canvas.onpointerleave()
 }else if(g.seen){cursor.classList.add('lost');g.transition=null;g.lastPick=null}
}
function handSample(hand,t,ratio=4/3){
 if(t<holdMouseUntil||(!gesture.action&&(drag?.pointerId!=null||holding?.pointer!=null)))return;
 if(!hand||hand.length!==21){handMissing(t);return}
 const metric=(i,j)=>Math.hypot((hand[i].x-hand[j].x)*ratio,hand[i].y-hand[j].y);
 const palm=Math.max(metric(5,17),metric(0,9)*.8);
 if(!Number.isFinite(palm)||palm<.044){handMissing(t);return}
 if(gesture.seen&&t-gesture.seen>480)resetGesture();
 if(!$('#mouseDot').hidden)window.hideMouseDot?.();const g=gesture,index=hand[8],p=metric(4,8)/palm;
 const rawX=clamp(((($('#mirror').checked?1-index.x:index.x)-.5)/.77+.5)*width,2,width-3);
 const rawY=clamp(((index.y-.43)/.70+.5)*height,2,height-3);
 if(!Number.isFinite(rawX+rawY+p)){handMissing(t);return}
 const dt=g.seen?clamp(t-g.seen,10,95):50;
 g.seen=t;cursor.classList.remove('lost');
 if(!g.armed){
  if(p<.5){stateLine.textContent='先张开手指';return}
  g.armed=true;g.handX=rawX;g.handY=rawY;g.x=rawX;g.y=rawY;g.biasX=g.biasY=0
 }
 const travel=Math.hypot(rawX-g.handX,rawY-g.handY);
 const ease=1-Math.exp(-dt/(18+(+$('#steady').value)*18/(1+travel/38)));
 g.handX+=(rawX-g.handX)*ease;g.handY+=(rawY-g.handY)*ease;
 if(handPose(g,hand,t,metric,palm,p,rawX,rawY))return;
 watchButtons(g,t,p,metric);cursor.hidden=false;cursor.style.transform='translate3d('+(g.x-16)+'px,'+(g.y-16)+'px,0)';
 cursor.classList.toggle('closed',g.pinched);
 stateLine.textContent=g.near?'捏住拿起'+g.near:g.pinched?(g.action==='key'?'上下拉，松开选好':holding?.id?'往下拉，松开弹球':g.action==='canvas'?'拿好了 · 松开放下':'捏合拿积木和球'):g.target?(g.lock?'移开手指再选':g.since!=null?'保持指向 · 等圆环走满':'只伸食指 · 停一秒'):'捏合拿放 · 单指选 · V 转动'
}
function closeVision(message='',warn=false){
 const r=run;run=null;
 if(r){
  clearTimeout(r.loop);clearInterval(r.guard);
  r.stream?.getTracks().forEach(t=>{t.onended=null;t.stop()});
  r.kit?.close()
 }
 video.pause();video.srcObject=null;$('#eye').hidden=true;
 $('#settings').classList.remove('active');$('#camToggle').classList.remove('live');
 $('#camToggle').textContent='开启摄像头';$('#checkHand').disabled=false;
 resetGesture();notice(message,warn)
}
function failVision(err){
 const map={NotAllowedError:'没有获得摄像头权限。允许后再试，也可以继续用鼠标。',NotFoundError:'没有找到摄像头，请检查设备连接。',NotReadableError:'摄像头被其他程序占用或暂不可用。',SecurityError:'当前窗口不允许摄像头，请在新版 Edge 或 Chrome 中打开此文件。'};
 closeVision(map[err?.name]||('手势暂不可用。'+(err?.message||'请使用新版 Edge 或 Chrome。')),true);
 if($('#config').hidden)notify('手势已暂停，请在设置里查看原因')
}

let handsModulePromise=null;
function loadHandsModule(){
 if(typeof window.createLocalHands==='function')return Promise.resolve();
 if(!handsModulePromise)handsModulePromise=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src='castle-hands.js';s.async=true;
  s.onload=()=>{if(typeof window.createLocalHands==='function')resolve();else reject(Error('识别资源初始化失败'))};
  s.onerror=()=>{s.remove();handsModulePromise=null;reject(Error('识别资源下载失败，请重试'))};document.head.appendChild(s);
 });
 return handsModulePromise
}

async function openVision(testOnly){
 if(run){closeVision('已关闭');return}
 const context=run={testing:testOnly};$('#checkHand').disabled=true;
 $('#camToggle').textContent='取消';$('#camToggle').classList.add('live');
 notice('正在加载本机手势模型…');
 try{
  if(!testOnly){
   if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new DOMException('摄像头不可用','SecurityError');
   try{initAudio()}catch{}
  }
  await loadHandsModule();if(run!==context)return;context.kit=createLocalHands();await context.kit.ready;
  if(run!==context)return;
  if(testOnly){
   const test=document.createElement('canvas');test.width=320;test.height=240;
   const c=test.getContext('2d');c.fillStyle='#fff6dc';c.fillRect(0,0,320,240);c.fillStyle='#467961';c.fillRect(110,100,100,40);
   await context.kit.detect(test,performance.now());
   if(run===context)closeVision('本机识别模型已通过测试。摄像头未开启。');return
  }
  notice('请在浏览器里允许使用摄像头。');
  const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:24,max:30}}});
  if(run!==context){stream.getTracks().forEach(t=>t.stop());return}
  context.stream=stream;
  stream.getVideoTracks()[0].onended=()=>{if(run===context)closeVision('摄像头已断开',true)};
  video.srcObject=stream;await video.play();if(run!==context)return;
  dismiss();finishGuide();resetGesture();
  $('#eye').hidden=false;$('#settings').classList.add('active');$('#camToggle').textContent='关闭摄像头';
  stateLine.textContent='请张开手掌';notice('摄像头已开启，点预览画面的 × 即可关闭。');
  context.guard=setInterval(()=>{if(run===context&&gesture.seen&&performance.now()-gesture.seen>460)handMissing(performance.now())},130);
  async function frameLoop(){
   if(run!==context)return;
   const t=performance.now();
   try{
    if(video.readyState>=2&&video.currentTime!==context.last){
     context.last=video.currentTime;
     const points=await context.kit.detect(video,t);
     if(run!==context)return;
     handSample(points,performance.now(),video.videoWidth/video.videoHeight)
    }
    if(run===context)context.loop=setTimeout(frameLoop,Math.max(4,42-performance.now()+t))
   }catch(err){if(run===context)failVision(err)}
  }
  frameLoop()
 }catch(err){if(run===context)failVision(err)}
}
$('#camToggle').onclick=()=>openVision(false);
$('#endCam').onclick=()=>closeVision('已关闭摄像头');
$('#checkHand').onclick=()=>openVision(true);
$('#mirror').onchange=()=>{video.style.transform=$('#mirror').checked?'scaleX(-1)':'';resetGesture()};
$('#mirror').onchange();
document.addEventListener('visibilitychange',()=>{if(document.hidden&&run)closeVision('已在切离页面时关闭摄像头')});
window.addEventListener('pagehide',()=>{if(run)closeVision()});
document.addEventListener('pointerdown',()=>{if(run?.stream){holdMouseUntil=performance.now()+1100;resetGesture()}},true);
window.addEventListener('resize',()=>{if(run?.stream)resetGesture()});


initAmbient();firstVisit();


window.castleReady=true;document.getElementById("webLoading")?.remove();
