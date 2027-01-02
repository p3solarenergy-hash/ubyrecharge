/* Cinco desenhos de carregador. f = ocupação 0..1, on = teve recarga. Chão em y=190. */
const C={dc:{a:'#00FF85',b:'#00B863',d:'#04502f',g:'0,255,133'},ac:{a:'#3BEBFF',b:'#00A5C4',d:'#05445a',g:'0,229,255'}};
let N=0;const id=()=>'k'+(++N);
const BOLT='M6 -15L-9 3H-1L-5 16L10 -4H1L6 -15Z';
const defs=(k,c)=>`<linearGradient id="${k}b" x1="0" x2="1"><stop offset="0" stop-color="#4d6f9f"/><stop offset=".16" stop-color="#26426b"/><stop offset=".62" stop-color="#142747"/><stop offset="1" stop-color="#0a1529"/></linearGradient>
<linearGradient id="${k}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.a}"/><stop offset="1" stop-color="${c.b}"/></linearGradient>
<radialGradient id="${k}r"><stop offset="0" stop-color="rgb(${c.g})" stop-opacity=".6"/><stop offset="1" stop-color="rgb(${c.g})" stop-opacity="0"/></radialGradient>
<filter id="${k}g" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="4"/></filter>`;
const ground=(k,x,rx,on)=>on?`<ellipse cx="${x}" cy="190" rx="${rx}" ry="${rx*.17}" fill="url(#${k}r)"/>`:`<ellipse cx="${x}" cy="190" rx="${rx*.7}" ry="5" fill="#000" opacity=".35"/>`;
const cable=(d,c,on,w=5)=>`<path d="${d}" fill="none" stroke="#050b16" stroke-width="${w+2}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#2c4a75" stroke-width="${w}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#7fa3d4" stroke-width="1" stroke-linecap="round" opacity=".55" transform="translate(-1 -1)"/>${on?`<path class="flow" d="${d}" fill="none" stroke="${c.a}" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 13"/>`:''}`;
const gun=(x,y,r,c,on)=>`<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-5" y="-9" width="10" height="20" rx="4" fill="#1b3156" stroke="#6f93c4" stroke-width=".8"/><rect x="-7" y="-15" width="14" height="9" rx="3.5" fill="#0b1830" stroke="#8fb2e0" stroke-width=".8"/><circle cy="-10.5" r="1.8" fill="${on?c.a:'#44597a'}"/></g>`;
const svg=(w,h,s)=>`<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;

const ART={
/* 1. Cristal: câmara de vidro com a energia líquida subindo */
cristal(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac';
  const X=ac?27:25,Y=ac?66:12,Wd=ac?60:58,Hh=ac?70:174,R=ac?20:18, ix=X+8,iy=Y+8,iw=Wd-16,ih=Hh-16,ly=iy+ih*(1-Math.max(f,.05));
  const wave=(o,a)=>`M${ix-40} ${ly+o} q10 ${-a} 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V${iy+ih+4} H${ix-40}Z`;
  return svg(124,200,`<defs>${defs(k,c)}<linearGradient id="${k}v" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dff0ff" stop-opacity=".55"/><stop offset=".35" stop-color="#8fb7e6" stop-opacity=".16"/><stop offset="1" stop-color="#bfe0ff" stop-opacity=".3"/></linearGradient>
   <clipPath id="${k}c"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${R-7}"/></clipPath></defs>
   ${ground(k,X+Wd/2,50,on)}
   ${ac?`<rect x="52" y="134" width="10" height="54" fill="url(#${k}b)"/><rect x="40" y="185" width="34" height="5" rx="2.5" fill="#26426b"/>`:`<rect x="18" y="184" width="72" height="6" rx="3" fill="#26426b"/><rect x="18" y="184" width="72" height="1.5" rx=".7" fill="#8fb2e0" opacity=".6"/>`}
   ${ac?cable('M84 112C108 116 104 150 92 152S74 138 88 132S110 150 100 168',c,on,4):cable('M83 62C116 66 112 120 108 146S92 172 88 150',c,on)}
   ${ac?gun(100,172,8,c,on):gun(87,140,0,c,on)}
   ${on?`<rect x="${X}" y="${Y}" width="${Wd}" height="${Hh}" rx="${R}" fill="rgb(${c.g})" opacity=".2" filter="url(#${k}g)"/>`:''}
   <rect x="${X}" y="${Y}" width="${Wd}" height="${Hh}" rx="${R}" fill="#0c1c36"/><rect x="${X}" y="${Y}" width="${Wd}" height="${Hh}" rx="${R}" fill="url(#${k}v)" stroke="#d8ebff" stroke-opacity=".7" stroke-width="1.1"/>
   <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${R-7}" fill="#040a15"/>
   <g clip-path="url(#${k}c)">${on?`<ellipse cx="${ix+iw/2}" cy="${ly}" rx="36" ry="26" fill="url(#${k}r)"/><path class="w2" d="${wave(-2,7)}" fill="${c.b}" opacity=".55"/><path class="w1" d="${wave(1,-6)}" fill="url(#${k}f)"/><path class="w1" d="M${ix-40} ${ly+1} q10 6 20 0 t20 0 t20 0 t20 0 t20 0 t20 0" fill="none" stroke="#eafff5" stroke-width="1.3" opacity=".85"/>${[[.25,8,1.6],[.6,15,2.2],[.78,6,1.2]].map(b=>`<circle class="bub" cx="${ix+iw*b[0]}" cy="${Math.min(ly+b[1],iy+ih-4)}" r="${b[2]}" fill="#fff" opacity=".6"/>`).join('')}`:''}</g>
   <path d="${BOLT}" transform="translate(${ix+iw/2} ${iy+(ac?ih*.4:50)}) scale(${ac?1:1.15})" fill="${on?'#fff':'#5b7193'}"/>
   <path d="M${X+5} ${Y+R}V${Y+Hh-R}" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".5"/><path d="M${ix+iw-7} ${iy+10}V${iy+ih*.45}" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".12"/>`)},

/* 2. Bloco 3D: isométrico, com volume, sobre a vaga iluminada */
bloco(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac',h=ac?48:128,by=ac?132:180,t=by-h; // canto da frente em (58,by)
  const L=(y)=>`22 ${y-18}`, n=ac?6:12, lit=on?Math.max(1,Math.round(f*n)):0, sh=ac?30:h-38, seg=sh/n;
  return svg(124,200,`<defs>${defs(k,c)}<linearGradient id="${k}l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5c82b8"/><stop offset=".5" stop-color="#2a4875"/><stop offset="1" stop-color="#1a3157"/></linearGradient><linearGradient id="${k}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14274a"/><stop offset="1" stop-color="#091428"/></linearGradient><linearGradient id="${k}t" x1="0" x2="1"><stop offset="0" stop-color="#9cc0ee"/><stop offset="1" stop-color="#5f86bd"/></linearGradient></defs>
   ${on?`<ellipse cx="60" cy="176" rx="62" ry="24" fill="url(#${k}r)"/>`:''}
   <path d="M2 172L58 196L120 170L64 148Z" fill="#0b1a33" stroke="${on?c.a:'#3a5379'}" stroke-width="1.6" stroke-linejoin="round"/><path d="M2 172V176L58 200L120 174V170L58 196Z" fill="#050c19"/>
   <path d="M12 172L58 191.500L110 170L64 152Z" fill="none" stroke="${on?c.a:'#3a5379'}" stroke-width=".7" stroke-dasharray="4 4" opacity=".7"/>
   ${ac?`<path d="M52 176V128L58 131V179Z" fill="url(#${k}l)"/><path d="M58 179V131L65 128V176Z" fill="url(#${k}s)"/>`:''}
   <path d="M${L(by)}L58 ${by}V${t}L${L(t)}Z" fill="url(#${k}l)"/><path d="M58 ${by}L92 ${by-16}V${t-16}L58 ${t}Z" fill="url(#${k}s)"/><path d="M${L(t)}L58 ${t}L92 ${t-16}L56 ${t-34}Z" fill="url(#${k}t)"/>
   <path d="M${L(t)}L58 ${t}L92 ${t-16}" fill="none" stroke="#e4f1ff" stroke-width="1" opacity=".8"/><path d="M58 ${t}V${by}" stroke="#a9c9f2" stroke-width=".9" opacity=".6"/>
   <g transform="matrix(1 .5 0 1 22 ${t-18})"><rect x="5" y="8" width="26" height="${h-16}" rx="4" fill="#050c19" stroke="#0a1730"/>
     <path d="${BOLT}" transform="translate(18 ${ac?15:21}) scale(${ac?.42:.62})" fill="${on?'#fff':'#5b7193'}"/>
     ${Array.from({length:n},(_,i)=>{const on2=i<lit,y=h-11-(i+1)*(ac?(h-34)/n:(h-52)/n),hh=(ac?(h-34)/n:(h-52)/n)-1.6;return `<rect x="9" y="${y.toFixed(1)}" width="18" height="${hh.toFixed(1)}" rx="1" fill="${on2?c.a:'#17294a'}"/>${on2?`<rect x="9" y="${y.toFixed(1)}" width="18" height="${hh.toFixed(1)}" fill="${c.a}" filter="url(#${k}g)" opacity=".8"/>`:''}`}).join('')}</g>
   ${ac?'':Array.from({length:5},(_,i)=>`<path d="M68 ${by-22-i*5}L84 ${by-29.500-i*5}" stroke="#2f4c78" stroke-width="1.6" stroke-linecap="round"/>`).join('')}
   ${ac?cable('M80 112C104 110 110 128 104 146S84 160 86 142',c,on,4)+gun(86,134,-4,c,on):cable('M76 78C112 70 118 110 112 138S92 158 88 128',c,on)+gun(87,116,-6,c,on)}`)},

/* 3. Carro plugado: a bateria do carro mostra a ocupação */
carro(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac';
  const bx=92,bw=112,n=12,lit=on?Math.max(1,Math.round(f*n)):0;
  return svg(240,200,`<defs>${defs(k,c)}<linearGradient id="${k}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9d5f7"/><stop offset=".3" stop-color="#5a80b3"/><stop offset=".62" stop-color="#223d66"/><stop offset="1" stop-color="#0d1b34"/></linearGradient><linearGradient id="${k}w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fd4ff" stop-opacity=".75"/><stop offset=".45" stop-color="#1c3a63"/><stop offset="1" stop-color="#071326"/></linearGradient></defs>
   ${ground(k,140,98,on)}
   ${ac?`<rect x="26" y="130" width="8" height="58" fill="url(#${k}b)"/><rect x="16" y="186" width="28" height="4" rx="2" fill="#26426b"/><rect x="11" y="90" width="38" height="44" rx="12" fill="url(#${k}b)" stroke="#9fc0ea" stroke-opacity=".6"/><rect x="18" y="97" width="24" height="30" rx="7" fill="#040a15"/><path d="${BOLT}" transform="translate(30 112) scale(.72)" fill="${on?c.a:'#5b7193'}"/>`
   :`<rect x="8" y="48" width="42" height="140" rx="11" fill="url(#${k}b)" stroke="#9fc0ea" stroke-opacity=".6"/><rect x="15" y="57" width="28" height="44" rx="6" fill="#040a15"/><path d="${BOLT}" transform="translate(29 79) scale(.95)" fill="${on?c.a:'#5b7193'}"/><rect x="15" y="112" width="28" height="2.500" rx="1" fill="${on?c.a:'#33486a'}"/><rect x="2" y="186" width="54" height="4" rx="2" fill="#26426b"/>`}
   ${on?`<path d="M72 168V151C72 144 75 140 80 137L91 114C94 108 99 105 107 105H160C170 105 177 108 184 115L202 133L222 138C230 140 234 146 234 154V166C234 171 231 173 226 173H80C75 173 72 172 72 168Z" fill="url(#${k}p)" stroke="#d8ebff" stroke-opacity=".55" stroke-width="1"/>
   <path d="M95 134L102 117C104 113 107 111 112 111H137V134Z" fill="url(#${k}w)"/><path d="M142 111H159C167 111 173 114 178 119L192 134H142Z" fill="url(#${k}w)"/>
   <path d="M75 147C110 141 190 140 232 148" stroke="#e6f3ff" stroke-width="1" fill="none" opacity=".55"/><path d="M144 142H153" stroke="#dcecff" stroke-width="1.600" stroke-linecap="round" opacity=".7"/>
   <path d="M73 149V160" stroke="${c.a}" stroke-width="3" stroke-linecap="round"/><path d="M219 144L232 149" stroke="#eaf6ff" stroke-width="3" stroke-linecap="round"/>
   <rect x="${bx+19}" y="152" width="${bw-24}" height="13" rx="4" fill="#040a15" stroke="#7fa3d4" stroke-opacity=".6" stroke-width=".8"/>${Array.from({length:n},(_,i)=>`<rect x="${(bx+21.5+i*7).toFixed(1)}" y="154.500" width="5.400" height="8" rx="1.300" fill="${i<lit?c.a:'#17294a'}"/>`).join('')}
   <rect x="${bx+21}" y="154" width="${lit*7}" height="9" fill="${c.a}" filter="url(#${k}g)" opacity=".8"/>
   ${[98,208].map(x=>`<circle cx="${x}" cy="173" r="16" fill="#050b16"/><circle cx="${x}" cy="173" r="10.500" fill="#142747" stroke="#a9c9f2" stroke-width="1.300"/>${[0,72,144,216,288].map(a=>`<path d="M${x} 173V164" stroke="#a9c9f2" stroke-width="2" transform="rotate(${a} ${x} 173)"/>`).join('')}<circle cx="${x}" cy="173" r="2.400" fill="#d8ebff"/>`).join('')}
   ${cable(ac?'M48 118C60 120 58 168 68 166S74 148 84 145':'M49 92C66 96 56 168 68 166S74 148 84 145',c,on,4)}<circle cx="86" cy="145" r="4.500" fill="#0b1830" stroke="${c.a}" stroke-width="1.600"/>`
   :cable(ac?'M48 112C66 116 62 160 54 160S46 142 48 130':'M49 92C72 98 68 156 60 158S48 146 49 120',c,false,4)+`<path d="M72 190H232M72 190V176M232 190V176" stroke="#3a5379" stroke-width="1.600" fill="none" stroke-dasharray="5 5"/>`}`)},

/* 4. Monólito: lâmina escura, braço em arco e régua de LED */
monolito(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac',n=ac?10:20,top=ac?84:40,h=ac?58:138,lit=on?Math.max(1,Math.round(f*n)):0,st=h/n;
  return svg(124,200,`<defs>${defs(k,c)}<linearGradient id="${k}m" x1="0" x2="1"><stop offset="0" stop-color="#16233b"/><stop offset=".5" stop-color="#070d18"/><stop offset="1" stop-color="#0d1729"/></linearGradient><linearGradient id="${k}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f8ff"/><stop offset=".5" stop-color="#7fa3d4" stop-opacity=".5"/><stop offset="1" stop-color="${on?c.a:'#7fa3d4'}"/></linearGradient></defs>
   ${ground(k,52,52,on)}
   ${ac?`<path d="M50 150V188" stroke="#0d1729" stroke-width="7"/><path d="M46.500 150V188" stroke="#7fa3d4" stroke-width=".8" opacity=".6"/><rect x="34" y="186" width="32" height="4" rx="2" fill="#1b2d4d"/>`:''}
   <path d="${ac?'M32 78Q32 70 40 70H60Q68 70 68 78V144Q68 152 60 152H40Q32 152 32 144Z':'M32 24Q32 12 44 12H60Q72 12 72 24L76 188H28Z'}" fill="url(#${k}m)" stroke="url(#${k}e)" stroke-width="1.300"/>
   <path d="${ac?'M35 80V142':'M35.500 26L32 184'}" stroke="#cfe5ff" stroke-width="1.400" opacity=".45" stroke-linecap="round"/>
   ${ac?'':`<path d="${BOLT}" transform="translate(52 27) scale(.55)" fill="${on?'#fff':'#5b7193'}"/>`}
   ${on?`<rect x="${ac?45:46}" y="${top+h-lit*st}" width="${ac?10:12}" height="${lit*st}" fill="${c.a}" filter="url(#${k}g)"/>`:''}
   ${Array.from({length:n},(_,i)=>`<rect x="${ac?44:45}" y="${(top+h-(i+1)*st+.8).toFixed(1)}" width="${ac?12:14}" height="${(st-1.800).toFixed(1)}" rx="1.200" fill="${i<lit?c.a:'#15233c'}"/>`).join('')}
   ${ac?cable('M68 88C90 82 100 96 98 120S92 148 94 156',c,on,3.500)+gun(94,165,4,c,on):cable('M70 24C92 2 112 18 110 56S102 104 104 118',c,on,4)+gun(104,128,4,c,on)}`)},

/* 5. Anel: o mostrador redondo é a ocupação */
anel(kind,f,on){const k=id(),c=C[kind],ac=kind==='ac',r=ac?29:37,cx=60,cy=ac?84:56,L=2*Math.PI*r,p=on?Math.max(f,.03):0;
  const ticks=Array.from({length:40},(_,i)=>{const a=i/40*2*Math.PI-Math.PI/2,o=r+(ac?8.500:10),q=o-(i%10?2:4);return `<path d="M${(cx+Math.cos(a)*o).toFixed(1)} ${(cy+Math.sin(a)*o).toFixed(1)}L${(cx+Math.cos(a)*q).toFixed(1)} ${(cy+Math.sin(a)*q).toFixed(1)}" stroke="#9fc0ea" stroke-width=".8" opacity="${i%10?.35:.8}"/>`}).join('');
  return svg(124,200,`<defs>${defs(k,c)}<radialGradient id="${k}o" cx=".35" cy=".28" r=".85"><stop offset="0" stop-color="#31517f"/><stop offset=".5" stop-color="#12233f"/><stop offset="1" stop-color="#060d1a"/></radialGradient></defs>
   ${ground(k,cx,50,on)}
   <path d="${ac?`M55 ${cy+30}H65V188H55Z`:`M48 ${cy+38}H72L77 188H43Z`}" fill="url(#${k}b)"/>${ac?'':`<path d="M60 112V178" stroke="${on?c.a:'#33486a'}" stroke-width="2" stroke-linecap="round" opacity=".8"/>`}
   <rect x="${ac?42:34}" y="185" width="${ac?36:52}" height="5" rx="2.500" fill="#26426b"/>
   ${cable(ac?`M84 ${cy+20}C108 120 104 152 92 154S82 138 90 134`:`M72 112C112 108 118 146 108 164S86 172 86 150`,c,on,4)}${gun(ac?91:86,ac?128:142,0,c,on)}
   ${on?`<circle cx="${cx}" cy="${cy}" r="${r+12}" fill="rgb(${c.g})" opacity=".16" filter="url(#${k}g)"/>`:''}
   <circle cx="${cx}" cy="${cy}" r="${r+(ac?11:13)}" fill="url(#${k}o)" stroke="#d8ebff" stroke-opacity=".65" stroke-width="1.100"/>${ticks}
   <circle cx="${cx}" cy="${cy}" r="${r}" fill="#040a15" stroke="#1a2f53" stroke-width="${ac?7:8}"/>
   ${on?`<g transform="rotate(-90 ${cx} ${cy})" fill="none" stroke-linecap="round" stroke="${c.a}" stroke-dasharray="${(p*L).toFixed(1)} ${L.toFixed(1)}"><circle cx="${cx}" cy="${cy}" r="${r}" stroke-width="10" opacity=".7" filter="url(#${k}g)"/><circle cx="${cx}" cy="${cy}" r="${r}" stroke-width="${ac?7:8}"/></g>`:''}
   <path d="${BOLT}" transform="translate(${cx} ${cy}) scale(${ac?1:1.300})" fill="${on?'#fff':'#5b7193'}"/>
   <path d="M${cx-r*.8} ${cy-r*.95}A${r*1.25} ${r*1.25} 0 0 1 ${cx+r*.35} ${cy-r*1.200}" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none" opacity=".45"/>`)}
};
if(typeof module!=='undefined')module.exports={ART};
