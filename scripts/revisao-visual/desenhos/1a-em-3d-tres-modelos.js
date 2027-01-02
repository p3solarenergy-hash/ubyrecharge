/* 1A em 3D, três modelos: bomba (DC de rua, 2 plugs), pedestal (DC 1 plug) e parede (AC 1 plug).
   Frente inclinada (SX,SY), profundidade para a direita e para cima (VX,VY). */
const SX=.93,SY=.2,VX=.9,VY=-.4;
const P=(X,Y,x,y,z=0)=>[X+SX*x+VX*z,Y+SY*x+y+VY*z], pt=a=>a.map(n=>n.toFixed(1)).join(' ');
const poly=(pts,fill,x='')=>`<path d="M${pts.map(pt).join('L')}Z" fill="${fill}" ${x}/>`;
const defs3=(k,c)=>`<defs>${defs(k,c)}${extra(k,c)}${halo(k,c)}
<linearGradient id="${k}S" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9dbfee"/><stop offset=".07" stop-color="#4a6fa5"/><stop offset=".3" stop-color="#1f3a66"/><stop offset="1" stop-color="#0b1932"/></linearGradient>
<linearGradient id="${k}F" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eaf3ff"/><stop offset=".22" stop-color="#9dbde8"/><stop offset=".6" stop-color="#4d73aa"/><stop offset="1" stop-color="#2b4a7b"/></linearGradient>
<linearGradient id="${k}T" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${c.a}"/><stop offset="1" stop-color="#eafff6"/></linearGradient></defs>`;
/* bloco reto (bases, tampas) */
const slab=(k,X,Y,w,h,d,glow)=>{const a=P(X,Y,0,0),b=P(X,Y,w,0),e=P(X,Y,w,0,d),g=P(X,Y,0,0,d),dn=p=>[p[0],p[1]+h];
 return poly([a,b,dn(b),dn(a)],`url(#${k}F)`)+poly([b,e,dn(e),dn(b)],`url(#${k}S)`)+poly([a,b,e,g],'#b9d3f8')+`<path d="M${pt(a)}L${pt(b)}L${pt(e)}" fill="none" stroke="#fff" stroke-width="1" opacity=".7" stroke-linejoin="round"/>`+(glow?`<path d="M${pt(dn(a))}L${pt(dn(b))}L${pt(dn(e))}" fill="none" stroke="${glow}" stroke-width="2" stroke-linejoin="round"/>`:'')};
/* corpo arredondado com profundidade e câmara de vidro */
function corpo(k,c,X,Y,w,h,d,f,on,o={}){const r=o.r||w*.27,m=`matrix(${SX} ${SY} 0 1`,n=Math.ceil(d/1.1),b=w*.1,iw=w-2*b,ih=h-2*b,ir=r-b*.75,ly=b+ih*(1-clamp(f)),cd=Math.min(d*.8,iw*.34),ox=VX*cd/SX,oy=VY*cd-SY*ox,s=w/56;
 const side=Array.from({length:n},(_,i)=>{const z=d*(1-i/n);return `<rect transform="${m} ${(X+VX*z).toFixed(2)} ${(Y+VY*z).toFixed(2)})" width="${w}" height="${h}" rx="${r}" fill="url(#${k}S)"/>`}).join('');
 const wave=(y,a)=>`M${b-44} ${y} q10 ${-a} 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0`;
 return (on?`<rect transform="${m} ${X} ${Y})" y="${h*.45}" width="${w+8}" height="${h*.55}" rx="${r}" fill="rgb(${c.g})" opacity=".5" filter="url(#${k}g)"/>`:'')+side+
 `<g transform="${m} ${X} ${Y})"><rect width="${w}" height="${h}" rx="${r}" fill="url(#${k}F)"/><rect x=".6" y=".6" width="${w-1.2}" height="${h-1.2}" rx="${r-.5}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1"/>
 <clipPath id="${k}c"><rect x="${b}" y="${b}" width="${iw}" height="${ih}" rx="${ir}"/></clipPath><rect x="${b-1.3}" y="${b-1.3}" width="${iw+2.6}" height="${ih+2.6}" rx="${ir+1}" fill="#02060d"/>
 <g clip-path="url(#${k}c)"><rect x="${b}" y="${b}" width="${iw}" height="${ih}" fill="#050d1b"/><rect x="${b+ox}" y="${b+oy}" width="${iw}" height="${ih}" rx="${ir}" fill="#0d1f3d"/><path d="M${b+ox} ${b}V${b+ih+oy}H${b+iw}" stroke="#7fa8de" stroke-opacity=".35" fill="none"/>
 ${on?`<rect x="${b}" y="${ly+oy-ih*.28}" width="${iw}" height="${ih*.28}" fill="url(#${k}H)"/><path d="M${b} ${ly}L${b+ox} ${ly+oy}H${b+iw+ox}V${ly+2}H${b}Z" fill="url(#${k}T)"/><path d="M${b+ox} ${ly+oy}H${b+iw}" stroke="#fff" stroke-width="1" opacity=".7"/>
 <path class="w1" d="${wave(ly,3.5*s)} V${h} H${b-44}Z" fill="url(#${k}D)"/><path class="w1" d="${wave(ly,3.5*s)}" fill="none" stroke="#f4fffa" stroke-width="${1.5*s}"/>${[[.22,.35,1.5],[.6,.55,2.3],[.8,.3,1.3],[.42,.78,1.7]].map(q=>`<circle cx="${b+iw*q[0]}" cy="${ly+(h-b-ly)*q[1]+1}" r="${q[2]*s}" fill="#fff" opacity=".5"/>`).join('')}`:''}
 ${[.25,.5,.75].map(t=>`<path d="M${b+iw} ${b+ih*(1-t)}h${-iw*(t===.5?.26:.16)}" stroke="#dcebff" stroke-width="${1.1*s}" opacity=".55"/>`).join('')}
 <path d="M${b-4} ${b+ih*.45}L${b+iw*.6} ${b-4}H${w}L${b-4} ${b+ih*.68}Z" fill="#fff" opacity=".08"/></g>
 <rect x="${b}" y="${b}" width="${iw}" height="${ih}" rx="${ir}" fill="url(#${k}V)" stroke="#d8ebff" stroke-opacity=".4" stroke-width=".8"/>${o.led?`<rect x="${w*.34}" y="${b+h*.055}" width="${w*.32}" height="2.600" rx="1.300" fill="${on?c.a:'#33486a'}"/>`:''}${bolt(w/2,o.by||h*.33,o.bs||1,on,c)}</g>`}
/* plugue guardado no suporte lateral */
const plug=(x,y,c,on,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-7 -14L0 -11.500L8 -15L1 -17.500Z" fill="#c8deff"/><path d="M-7 -14V-3L0 -.500V-11.500Z" fill="#6c93cb"/><path d="M0 -11.500V-.500L8 -4V-15Z" fill="#1c345c"/><path d="M-4.500 -2V13Q-4.500 16 -.5 16.500Q4.500 16 4.500 12V-2.500L0 -.500Z" fill="#101f3b" stroke="#8fb2e0" stroke-width=".8"/><circle cx="-3.500" cy="-7" r="1.700" fill="${on?c.a:'#33486a'}"/></g>`;
const sombra=(k,x,y,rx,on)=>on?`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${rx*.27}" fill="url(#${k}r)"/>`:`<ellipse cx="${x}" cy="${y}" rx="${rx*.75}" ry="${rx*.16}" fill="#000" opacity=".35"/>`;

const MOD={
/* DC de rua: bomba larga, tampa, dois plugs */
bomba(f,on){const k=id(),c=C.dc;return svg(150,210,defs3(k,c)+sombra(k,78,188,70,on)+
 cable('M44 42C10 34 8 96 14 136S32 168 33 140',c,on,5.500)+
 slab(k,34,172,72,9,34,on?c.a:null)+corpo(k,c,42,26,58,148,26,f,on,{r:13,led:1,by:52,bs:1.400})+slab(k,39,21.500,64,8,31)+
 cable('M112 50C146 44 144 108 138 146S120 176 119 142',c,on,5.500)+plug(33,126,c,on,.95)+plug(119,128,c,on,.95))},
/* DC do shopping: cabeça de vidro em pedestal, um plug, mais baixo */
pedestal(f,on){const k=id(),c=C.dc;return svg(120,210,defs3(k,c)+sombra(k,56,189,50,on)+
 slab(k,24,178,46,7,26,on?c.a:null)+slab(k,39,134,20,48,13)+corpo(k,c,26,60,44,82,19,f,on,{r:12,by:30,bs:1})+
 cable('M80 82C108 80 106 122 101 148S86 172 85 148',c,on,5)+plug(85,134,c,on,.85))},
/* AC: caixa pequena na parede, um plug com cabo enrolado */
parede(f,on){const k=id(),c=C.ac;return svg(120,210,defs3(k,c)+
 `<path d="M8 44L96 62V186L8 168Z" fill="#14305a" opacity=".75"/><path d="M8 44L96 62L100 60L12 42Z" fill="#9dbfee" opacity=".7"/><path d="M96 62L100 60V184L96 186Z" fill="#0a1830"/>${[75,106,137].map(y=>`<path d="M8 ${y}L96 ${y+18}" stroke="#4d73aa" stroke-width=".8" opacity=".5"/>`).join('')}`+
 (on?`<ellipse cx="52" cy="104" rx="46" ry="42" fill="url(#${k}r)" opacity=".8"/>`:'')+corpo(k,c,26,74,42,46,10,f,on,{r:12,by:18,bs:.8})+
 cable('M52 130C52 156 30 158 30 144S52 132 62 146S76 176 82 152',c,on,4.200)+plug(82,136,c,on,.78))},
/* Aurora DC: as cinco unidades em fila */
fila(f,on,n=5,e=33){const fs=Array.isArray(f)?f:Array(n).fill(f);let s='';for(let i=n-1;i>=0;i--){const a=MOD.pedestal(fs[i],on).replace('<svg viewBox="0 0 120 210"',`<svg x="${i*e}" y="${30-i*Math.min(7.500,e*.16)}" width="104" height="182" viewBox="0 0 120 210" overflow="visible"`);s+=a}return svg(104+(n-1)*e,212,s)}
};
