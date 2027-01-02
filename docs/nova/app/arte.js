/* UBY RECHARGE — desenho grande do carregador (tela do carregador).
   UBY_ARTE(tipo, ocupação 0..1, teve recarga) devolve o SVG; o nível do líquido é a ocupação. */
(function () {
"use strict";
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
   <path d="M${X+5} ${Y+R}V${Y+Hh-R}" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".5"/><path d="M${ix+iw-7} ${iy+10}V${iy+ih*.45}" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".12"/>`)}};
window.UBY_ARTE = (kind, f, on) => ART.cristal(kind === "ac" ? "ac" : "dc", Math.max(0, Math.min(1, f || 0)), !!on);
})();
