/* Evoluções dos desenhos 1, 2 e 3. Usa C, id, defs, ground, cable, gun, svg e BOLT de arte.js */
const clamp=f=>Math.max(f,.045);
const bolt=(x,y,s,on,c)=>`${on?`<path d="${BOLT}" transform="translate(${x} ${y}) scale(${s})" fill="${c.a}" opacity=".55" style="filter:blur(3px)"/>`:''}<path d="${BOLT}" transform="translate(${x} ${y}) scale(${s})" fill="${on?'#fff':'#5b7193'}"/>`;
const extra=(k,c)=>`<linearGradient id="${k}M" x1="0" x2="1"><stop offset="0" stop-color="#8fb0db"/><stop offset=".12" stop-color="#dcebff"/><stop offset=".3" stop-color="#5b7fb0"/><stop offset=".7" stop-color="#1e355a"/><stop offset=".93" stop-color="#3f6294"/><stop offset="1" stop-color="#1a2f52"/></linearGradient>
<linearGradient id="${k}L" x1="0" x2="1"><stop offset="0" stop-color="${c.b}"/><stop offset=".25" stop-color="${c.a}"/><stop offset=".6" stop-color="${c.b}"/><stop offset="1" stop-color="${c.d}"/></linearGradient>
<linearGradient id="${k}V" x1="0" x2="1"><stop offset="0" stop-color="#e6f3ff" stop-opacity=".5"/><stop offset=".1" stop-color="#bcd9ff" stop-opacity=".12"/><stop offset=".5" stop-color="#5f8cc4" stop-opacity=".04"/><stop offset=".88" stop-color="#bcd9ff" stop-opacity=".1"/><stop offset="1" stop-color="#e6f3ff" stop-opacity=".38"/></linearGradient>
<linearGradient id="${k}D" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.a}"/><stop offset=".5" stop-color="${c.b}"/><stop offset="1" stop-color="${c.d}"/></linearGradient>`;
/* corpo de vidro arredondado (1A e os carregadores do 3) */
function glass(k,c,x,y,w,h,f,on,o={}){const r=o.r||w*.3,p=w*.11,ix=x+p,iy=y+p,iw=w-2*p,ih=h-2*p,ir=r-p*.7,ly=iy+ih*(1-clamp(f)),s=w/58;
 const wv=(dy,a)=>`M${ix-40} ${ly+dy} q10 ${-a} 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V${iy+ih+4} H${ix-40}Z`;
 return `<defs><clipPath id="${k}c"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${ir}"/></clipPath></defs>
 ${on?`<rect x="${x}" y="${y+h*.35}" width="${w}" height="${h*.65}" rx="${r}" fill="rgb(${c.g})" opacity=".42" filter="url(#${k}g)"/>`:''}
 <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#${k}M)"/><rect x="${x+1.2*s}" y="${y+1.2*s}" width="${w-2.4*s}" height="${h-2.4*s}" rx="${r-1}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="${.8*s}"/>
 <rect x="${ix-1.5*s}" y="${iy-1.5*s}" width="${iw+3*s}" height="${ih+3*s}" rx="${ir+1}" fill="#02060d"/>
 <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${ir}" fill="#071122"/>
 <g clip-path="url(#${k}c)">${on?`<rect x="${ix}" y="${ly-ih*.3}" width="${iw}" height="${ih*.3+4}" fill="url(#${k}H)"/><path class="w2" d="${wv(-2.5*s,7*s)}" fill="${c.b}" opacity=".6"/><path class="w1" d="${wv(1,-6*s)}" fill="url(#${k}D)"/><path class="w1" d="M${ix-40} ${ly+1} q10 ${6*s} 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0" fill="none" stroke="#f2fff9" stroke-width="${1.5*s}"/>
  ${[[.2,.3,1.5],[.62,.5,2.3],[.8,.25,1.2],[.4,.75,1.7]].map(b=>`<circle cx="${ix+iw*b[0]}" cy="${ly+(iy+ih-ly)*b[1]+2}" r="${b[2]*s}" fill="#fff" opacity=".55"/>`).join('')}`:''}
  ${o.ticks===false?'':[.25,.5,.75].map(t=>`<path d="M${ix+iw} ${iy+ih*(1-t)}h${-iw*(t===.5?.3:.18)}" stroke="#cfe3ff" stroke-width="${1.1*s}" opacity="${f>t?.9:.45}"/>`).join('')}
  <path d="M${ix-4} ${iy+ih*.42}L${ix+iw*.62} ${iy-6}H${ix+iw*.95}L${ix-4} ${iy+ih*.62}Z" fill="#fff" opacity=".07"/></g>
 <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${ir}" fill="url(#${k}V)" stroke="#d8ebff" stroke-opacity=".35" stroke-width="${.8*s}"/>`}
const halo=(k,c)=>`<linearGradient id="${k}H" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(${c.g})" stop-opacity="0"/><stop offset="1" stop-color="rgb(${c.g})" stop-opacity=".5"/></linearGradient>`;
const D=(k,c)=>`<defs>${defs(k,c)}${extra(k,c)}${halo(k,c)}</defs>`;
const foot=(k,x,w,on,c)=>`<rect x="${x-w/2}" y="181" width="${w}" height="8" rx="4" fill="url(#${k}M)"/>${on?`<rect x="${x-w/2+6}" y="187" width="${w-12}" height="1.800" rx=".9" fill="${c.a}"/>`:''}`;

/* isométrico: canto da frente em (x,y) embaixo; a = lado esquerdo, b = lado direito */
const iso=(x,y,a,b,h)=>({l:`M${x} ${y}l${-a} ${-a/2}v${-h}l${a} ${a/2}Z`,r:`M${x} ${y}l${b} ${-b/2}v${-h}l${-b} ${b/2}Z`,t:`M${x} ${y-h}l${-a} ${-a/2}l${b} ${-b/2}l${a} ${a/2}Z`,e:`M${x-a} ${y-a/2-h}L${x} ${y-h}L${x+b} ${y-b/2-h}M${x} ${y-h}V${y}`});
const isoDefs=k=>`<linearGradient id="${k}l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ea3d6"/><stop offset=".5" stop-color="#35568a"/><stop offset="1" stop-color="#1d365f"/></linearGradient><linearGradient id="${k}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b3259"/><stop offset="1" stop-color="#0a162c"/></linearGradient><linearGradient id="${k}t" x1="0" x2="1"><stop offset="0" stop-color="#c8deff"/><stop offset="1" stop-color="#7ba0d4"/></linearGradient>`;
const vaga=(k,c,on)=>`${on?`<ellipse cx="62" cy="172" rx="66" ry="27" fill="url(#${k}r)"/>`:''}<path d="M0 170L60 200L122 169L62 139Z" fill="#0c1d39"/><path d="M0 170v4L60 204V200Z" fill="#050c19"/><path d="M122 169v4L60 204V200Z" fill="#030812"/><path d="M4 170L60 198L118 169L62 141Z" fill="none" stroke="${on?c.a:'#3a5379'}" stroke-width="1.800" stroke-linejoin="round"/>${on?`<path d="M4 170L60 198L118 169L62 141Z" fill="none" stroke="${c.a}" stroke-width="4" opacity=".5" filter="url(#${k}g)"/>`:''}<path d="M14 172L31 163.500M22 176L39 167.500M30 180L47 171.500" stroke="${on?c.a:'#3a5379'}" stroke-width="2" opacity=".45"/>`;
const roda=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="#03070e"/><circle cx="${x}" cy="${y}" r="${r*.7}" fill="#1a2e50" stroke="#c6dcfa" stroke-width="1.300"/>${[0,60,120,180,240,300].map(a=>`<path d="M${x-1.3} ${y}L${x-.5} ${y-r*.62}h1L${x+1.3} ${y}Z" fill="#c6dcfa" transform="rotate(${a} ${x} ${y})"/>`).join('')}<circle cx="${x}" cy="${y}" r="${r*.17}" fill="#0c1a32" stroke="#c6dcfa" stroke-width=".8"/>`;

const ART2={
/* 1A. Cristal lapidado */
c1a(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac';
 return svg(124,204,D(k,c)+ground(k,54,56,on)+(ac?`<rect x="48" y="128" width="12" height="56" fill="url(#${k}M)"/>`:'')+foot(k,54,ac?40:80,on,c)+
 (ac?cable('M84 108C112 112 110 146 96 152S76 142 86 132S114 142 102 166',c,on,5):cable('M82 56C120 58 118 118 112 146S94 176 90 150',c,on,6))+(ac?gun(101,172,8,c,on):'')+
 (ac?glass(k,c,20,62,68,70,f,on,{r:22}):glass(k,c,24,8,60,174,f,on,{r:20}))+(ac?'':gun(90,140,0,c,on))+
 (ac?bolt(54,90,1.05,on,c):bolt(54,62,1.35,on,c)+`<rect x="44" y="27" width="20" height="2.600" rx="1.300" fill="${on?c.a:'#33486a'}"/>`))},

/* 1B. Cilindro: tanque de vidro com superfície em 3D */
c1b(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac',x=54,rx=ac?31:29,ry=ac?9:8.500,t=ac?74:30,b=ac?126:172,ly=b-(b-t)*clamp(f),cap=ac?11:16;
 const cyl=(y0,y1)=>`M${x-rx} ${y0}V${y1}A${rx} ${ry} 0 0 0 ${x+rx} ${y1}V${y0}A${rx} ${ry} 0 0 1 ${x-rx} ${y0}Z`, R=rx+3, mcap=(y0,y1)=>`<path d="M${x-R} ${y0}V${y1}A${R} ${ry+1} 0 0 0 ${x+R} ${y1}V${y0}Z" fill="url(#${k}M)"/>`;
 return svg(124,204,D(k,c)+ground(k,54,56,on)+(ac?`<rect x="48" y="134" width="12" height="50" fill="url(#${k}M)"/>`+foot(k,54,42,on,c):'')+
 (ac?cable('M84 132C112 130 112 158 98 160S80 148 90 140',c,on,5):cable('M84 24C122 22 118 110 113 142S96 172 92 148',c,on,6))+
 (on?`<path d="${cyl(ly-10,b)}" fill="rgb(${c.g})" opacity=".55" filter="url(#${k}g)"/>`:'')+
 mcap(b-1,b+(ac?8:11))+`<path d="${cyl(t,b)}" fill="#061020" opacity=".92"/><ellipse cx="${x}" cy="${b}" rx="${rx}" ry="${ry}" fill="#0b1b36"/>`+
 (on?`<path d="M${x-rx} ${ly}V${b}A${rx} ${ry} 0 0 0 ${x+rx} ${b}V${ly}Z" fill="url(#${k}L)"/><path d="M${x-rx} ${ly}V${b}A${rx} ${ry} 0 0 0 ${x+rx} ${b}V${ly}Z" fill="url(#${k}H)" opacity=".5"/><ellipse cx="${x}" cy="${ly}" rx="${rx}" ry="${ry}" fill="${c.a}"/><ellipse cx="${x-3}" cy="${ly-1}" rx="${rx*.72}" ry="${ry*.58}" fill="#fff" opacity=".38"/><ellipse cx="${x}" cy="${ly}" rx="${rx}" ry="${ry}" fill="none" stroke="#f2fff9" stroke-width="1.200"/><rect x="${x-rx}" y="${ly-34}" width="${2*rx}" height="34" fill="url(#${k}H)" opacity=".7"/>`:'')+
 [.25,.5,.75].map(q=>{const y=b-(b-t)*q;return `<path d="M${x+rx*.72} ${y+ry*.69}A${rx} ${ry} 0 0 0 ${x+rx} ${y}" fill="none" stroke="#cfe3ff" stroke-width="1.100" opacity=".5"/>`}).join('')+
 bolt(x,ac?97:80,ac?.95:1.450,on,c)+`<path d="${cyl(t,b)}" fill="url(#${k}V)"/><path d="M${x-rx+5} ${t+12}V${b-2}" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".5"/><path d="M${x+rx-5} ${t+14}V${b-18}" stroke="#fff" stroke-width="1.400" stroke-linecap="round" opacity=".3"/>`+
 mcap(t-cap,t+2)+`<ellipse cx="${x}" cy="${t-cap}" rx="${R}" ry="${ry+1}" fill="#a9c8f2"/><ellipse cx="${x}" cy="${t-cap}" rx="${R-5}" ry="${ry-1.500}" fill="#16294a"/>${on?`<ellipse cx="${x}" cy="${t-cap}" rx="${R-5}" ry="${ry-1.500}" fill="none" stroke="${c.a}" stroke-width="1.800"/>`:''}`+
 (ac?gun(90,132,0,c,on):gun(92,138,0,c,on)))},

/* 2A. Bloco lapidado: janela larga, nível legível de longe */
c2a(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac',h=ac?56:134,by=ac?140:182,x=60,a=42,bb=30,q=iso(x,by,a,bb,h),lh=(h-14)*clamp(f);
 return svg(124,206,`<defs>${defs(k,c)}${extra(k,c)}${halo(k,c)}${isoDefs(k)}</defs>`+vaga(k,c,on)+(ac?`<path d="M54 178V132h6v49Z" fill="url(#${k}l)"/><path d="M60 181V132h7v45.500Z" fill="url(#${k}s)"/>`:'')+
 `<path d="${q.l}" fill="url(#${k}l)"/><path d="${q.r}" fill="url(#${k}s)"/><path d="${q.t}" fill="url(#${k}t)"/><path d="M${x} ${by-h-6}l${-a+14} ${-(a-14)/2}l${bb-9} ${-(bb-9)/2}l${a-14} ${(a-14)/2}Z" fill="#16294a" stroke="${on?c.a:'#3a5379'}" stroke-width="1.300"/><path d="${q.e}" fill="none" stroke="#f0f7ff" stroke-width="1.200" opacity=".85" stroke-linejoin="round"/>
 <g transform="matrix(1 .5 0 1 ${x-a} ${by-a/2-h})"><rect x="6" y="7" width="${a-12}" height="${h-14}" rx="5" fill="#030812"/><clipPath id="${k}w"><rect x="7.500" y="8.500" width="${a-15}" height="${h-17}" rx="4"/></clipPath><g clip-path="url(#${k}w)">${on?`<rect x="6" y="${h-7-lh-26}" width="${a}" height="26" fill="url(#${k}H)"/><rect x="6" y="${h-7-lh}" width="${a}" height="${lh}" fill="url(#${k}D)"/><rect x="6" y="${h-7-lh}" width="${a}" height="1.800" fill="#f2fff9"/>`:''}<path d="M4 ${h*.55}L${a*.8} 4H${a}L4 ${h*.78}Z" fill="#fff" opacity=".08"/></g>${[.25,.5,.75].map(t=>`<path d="M${a-7.5} ${h-7-(h-14)*t}h-6" stroke="#cfe3ff" stroke-width="1.100" opacity=".55"/>`).join('')}${bolt(a/2,ac?h*.36:36,ac?.72:1.050,on,c)}</g>
 ${ac?'':[0,1,2,3].map(i=>`<path d="M${x+8} ${by-16-i*6}l14 -7" stroke="#3d5f92" stroke-width="2" stroke-linecap="round"/>`).join('')}`+
 (ac?cable('M80 112C112 108 116 136 108 152S84 166 88 146',c,on,5)+gun(88,138,-4,c,on):cable('M78 78C118 66 122 116 116 142S96 166 90 130',c,on,6)+gun(90,120,-6,c,on)))},

/* 2B. Bloco de cristal: 2 com o líquido do 1 */
c2b(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac',h=ac?50:122,by=ac?134:176,x=60,a=38,bb=34,q=iso(x,by,a,bb,h),lh=h*clamp(f),w=iso(x,by,a,bb,lh),base=iso(x,by+8,a+2,bb+2,9),cap=iso(x,by-h+1,a+2,bb+2,8);
 const back=`M${x-a} ${by-a/2}l${bb} ${-bb/2}v${-h}M${x-a+bb} ${by-a/2-bb/2}l${a} ${a/2}`;
 return svg(124,206,`<defs>${defs(k,c)}${extra(k,c)}${halo(k,c)}${isoDefs(k)}</defs>`+vaga(k,c,on)+(ac?`<path d="M54 178V136h6v45Z" fill="url(#${k}l)"/><path d="M60 181V136h7v41.500Z" fill="url(#${k}s)"/>`:'')+
 `<path d="${base.l}" fill="url(#${k}l)"/><path d="${base.r}" fill="url(#${k}s)"/><path d="${base.t}" fill="#1b3259"/>
 <path d="${q.l}" fill="#071428" opacity=".93"/><path d="${q.r}" fill="#040c1a" opacity=".95"/><path d="${back}" fill="none" stroke="#9cc4f5" stroke-width=".9" opacity=".35"/>
 ${on?`<path d="${w.l}" fill="${c.a}" filter="url(#${k}g)" opacity=".6"/><path d="${w.l}" fill="url(#${k}D)"/><path d="${w.r}" fill="${c.b}"/><path d="${w.r}" fill="#02140d" opacity=".38"/><path d="${w.t}" fill="${c.a}"/><path d="${w.t}" fill="#fff" opacity=".35"/><path d="M${x-a} ${by-a/2-lh}L${x} ${by-lh}L${x+bb} ${by-bb/2-lh}" fill="none" stroke="#f2fff9" stroke-width="1.500" stroke-linejoin="round"/>${[[-28,.4,1.600],[-12,.6,2.200],[14,.45,1.500]].map(z=>`<circle cx="${x+z[0]}" cy="${by-Math.abs(z[0])/2-lh*z[1]}" r="${z[2]}" fill="#fff" opacity=".5"/>`).join('')}`:''}
 <g transform="matrix(1 .5 0 1 ${x-a} ${by-a/2-h})">${bolt(a/2,ac?20:42,ac?.85:1.250,on,c)}<path d="M0 ${h*.5}L${a*.75} 0H${a}V${h*.02}L0 ${h*.76}Z" fill="#fff" opacity=".09"/></g>
 <path d="${q.l}" fill="url(#${k}V)" stroke="#cfe3ff" stroke-opacity=".5" stroke-width=".9"/><path d="${q.r}" fill="url(#${k}V)" opacity=".7" stroke="#cfe3ff" stroke-opacity=".4" stroke-width=".9"/><path d="M${x} ${by}V${by-h}" stroke="#fff" stroke-width="1.600" opacity=".75"/>
 <path d="${cap.l}" fill="url(#${k}l)"/><path d="${cap.r}" fill="url(#${k}s)"/><path d="${cap.t}" fill="url(#${k}t)"/><path d="${cap.e}" fill="none" stroke="#f0f7ff" stroke-width="1" opacity=".8"/>`+
 (ac?cable('M92 74C118 74 120 118 112 138S90 156 92 136',c,on,5)+gun(92,128,0,c,on):cable('M92 44C124 44 122 112 116 138S98 160 96 130',c,on,6)+gun(96,120,-2,c,on)))},

/* 3A. Carro plugado no carregador de cristal */
c3a(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac';
 return svg(226,204,`<defs>${defs(k,c)}${extra(k,c)}${halo(k,c)}<linearGradient id="${k}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcebff"/><stop offset=".22" stop-color="#86aadb"/><stop offset=".5" stop-color="#37598d"/><stop offset="1" stop-color="#0f2040"/></linearGradient><linearGradient id="${k}w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b6deff" stop-opacity=".85"/><stop offset=".4" stop-color="#274a78"/><stop offset="1" stop-color="#050f20"/></linearGradient></defs>`+ground(k,136,88,on)+
 (ac?`<rect x="23" y="128" width="9" height="56" fill="url(#${k}M)"/>`+foot(k,27.500,32,on,c)+glass(k,c,3,80,49,50,f,on,{r:16})+bolt(27.500,100,.75,on,c):foot(k,27.500,54,on,c)+glass(k,c,4,40,47,143,f,on,{r:16})+bolt(27.500,80,1.050,on,c))+
 (on?`<path d="M64 176V152C64 145 67 140 73 137L86 112C89 106 95 102 103 102H154C164 102 172 105 179 112L196 131L213 136C220 138 224 144 224 152V170C224 175 221 177 216 177H70C66 177 64 176 64 172Z" fill="url(#${k}p)" stroke="#eaf4ff" stroke-opacity=".7" stroke-width="1"/>
 <path d="M90 134L99 114C100 110.500 103 108.500 108 108.500H128V134Z" fill="url(#${k}w)"/><path d="M133 108.500H153C161 108.500 167 111 172 116L187 134H133Z" fill="url(#${k}w)"/><path d="M104 108.500L95 134M150 108.500L138 134" stroke="#fff" stroke-width="3" opacity=".12"/>
 <path d="M66 146C104 139 186 139 222 148" stroke="#f2f8ff" stroke-width="1.100" fill="none" opacity=".65"/><path d="M130.500 136V166M190 138C192 148 191 158 188 166" stroke="#0a1730" stroke-width="1" fill="none" opacity=".7"/><path d="M136 143h10" stroke="#eaf4ff" stroke-width="1.800" stroke-linecap="round" opacity=".8"/><path d="M181 129c5 -2 9 0 9 4h-10Z" fill="#4a6da3" stroke="#eaf4ff" stroke-opacity=".5" stroke-width=".7"/>
 <path d="M66 168H222V172C222 175 220 177 216 177H70C67 177 66 175 66 172Z" fill="#050c18"/><path d="M104 171.500H184" stroke="${c.a}" stroke-width="2" stroke-linecap="round"/><path d="M104 171.500H184" stroke="${c.a}" stroke-width="5" opacity=".6" filter="url(#${k}g)"/>
 <path d="M64.500 148V158" stroke="#FF6B63" stroke-width="3" stroke-linecap="round"/><path d="M209 143L223 149" stroke="#fff" stroke-width="3.200" stroke-linecap="round"/><path d="M209 143L223 149" stroke="#cfe9ff" stroke-width="8" opacity=".6" filter="url(#${k}g)"/>
 <path d="M73 177a17 17 0 0 1 34 0ZM177 177a17 17 0 0 1 34 0Z" fill="#050c18"/>${roda(90,175,14)}${roda(194,175,14)}`+
 cable(ac?'M51 112C60 114 54 168 62 168S68 152 78 150':'M50 92C66 96 52 168 62 168S68 152 78 150',c,on,5)+`<circle cx="80" cy="149.500" r="4.800" fill="#0b1830" stroke="${c.a}" stroke-width="2"/>`
 :cable(ac?'M51 112C70 116 66 160 58 160S50 146 52 134':'M50 92C74 98 70 158 61 160S52 148 53 122',c,false,5)+`<path d="M78 190H218M78 190V176M218 190V176" stroke="#4a6690" stroke-width="2" fill="none" stroke-dasharray="6 5"/>`))},

/* 3B. Carro de frente, compacto: cabe na mesma largura dos outros */
c3b(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac';
 return svg(146,204,`<defs>${defs(k,c)}${extra(k,c)}${halo(k,c)}<linearGradient id="${k}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe3ff"/><stop offset=".35" stop-color="#5f86bd"/><stop offset=".7" stop-color="#274474"/><stop offset="1" stop-color="#0d1c38"/></linearGradient><linearGradient id="${k}w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b6deff" stop-opacity=".9"/><stop offset=".45" stop-color="#274a78"/><stop offset="1" stop-color="#050f20"/></linearGradient></defs>`+ground(k,86,64,on)+
 (on?`<rect x="52" y="166" width="17" height="24" rx="5" fill="#03070e"/><rect x="121" y="166" width="17" height="24" rx="5" fill="#03070e"/>
 <path d="M64 124L74 96C76 90 80 87 87 87H103C110 87 114 90 116 96L126 124Z" fill="url(#${k}p)"/><path d="M69.500 122L78 98C79 94 82 92.500 87 92.500H103C108 92.500 111 94 112 98L120.500 122Z" fill="url(#${k}w)"/><path d="M92 92.500L80 122H90L101 92.500Z" fill="#fff" opacity=".14"/>
 <path d="M50 116q8 -4 12 2v6h-10q-4 -3 -2 -8ZM140 116q-8 -4 -12 2v6h10q4 -3 2 -8Z" fill="#4a6da3" stroke="#eaf4ff" stroke-opacity=".5" stroke-width=".8"/>
 <path d="M50 142C51 131 57 124 66 122C84 118 106 118 124 122C133 124 139 131 140 142L142 168C142 174 139 177 134 177H56C51 177 48 174 48 168Z" fill="url(#${k}p)" stroke="#eaf4ff" stroke-opacity=".65" stroke-width="1"/><path d="M68 126C72 132 72 138 70 143M122 126C118 132 118 138 120 143" stroke="#0c1a32" stroke-width="1" fill="none" opacity=".5"/>
 <path d="M54 144L73 149H117L136 144L134 152L116 155H74L56 152Z" fill="#040a15"/><path d="M57 147.500L73 151H117L133 147.500" fill="none" stroke="#fff" stroke-width="2.200" stroke-linejoin="round"/><path d="M57 147.500L73 151M117 151L133 147.500" stroke="#d8eeff" stroke-width="9" opacity=".75" filter="url(#${k}g)"/>
 <path d="M66 161H124L120 171H70Z" fill="#050c18"/><path d="M76 166H114" stroke="${c.a}" stroke-width="2" stroke-linecap="round"/><path d="M76 166H114" stroke="${c.a}" stroke-width="5" opacity=".55" filter="url(#${k}g)"/>`:`<path d="M58 190H142M58 190V176M142 190V176" stroke="#4a6690" stroke-width="2" fill="none" stroke-dasharray="6 5"/>`)+
 (ac?`<rect x="22" y="112" width="10" height="72" fill="url(#${k}M)"/>`+foot(k,27,34,on,c)+glass(k,c,1,62,52,54,f,on,{r:17})+bolt(27,84,.8,on,c):foot(k,27,54,on,c)+glass(k,c,2,14,50,169,f,on,{r:17})+bolt(27,58,1.150,on,c))+
 (on?cable(ac?'M52 96C66 98 42 158 50 160S52 142 58 138':'M51 76C74 84 40 158 50 162S52 142 58 138',c,on,5)+`<circle cx="60" cy="137" r="4.600" fill="#0b1830" stroke="${c.a}" stroke-width="2"/>`:cable(ac?'M52 96C74 100 72 152 62 152S54 140 54 126':'M51 76C78 84 74 150 63 152S54 140 55 116',c,false,5)))}
};
