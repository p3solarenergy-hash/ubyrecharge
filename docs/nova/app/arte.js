/* UBY RECHARGE — desenho dos carregadores (aprovado pelo Eduardo em 02/01/2027: "1A em 3D").
   bomba = DC de rua, 2 plugs · pedestal = DC menor, 1 plug · parede = AC, 1 plug.
   O nível do líquido é a ocupação que chega pronta do motor; sem recarga no período, apagado e vazio.
   UBY_ARTE({ kind, equip, occ: 0..1, on, units: [0..1]|null, wide, live }) devolve o SVG.
   live = [[nº dos plugues carregando agora]|null por unidade] (ao-vivo.js): a unidade fica azul e só o plugue em uso acende. */
(function () {
"use strict";
const C={dc:{a:'#00FF85',b:'#00B863',d:'#04502f',g:'0,255,133'},ac:{a:'#3BEBFF',b:'#00A5C4',d:'#05445a',g:'0,229,255'},vivo:{a:'#5CA8FF',b:'#1769FF',d:'#0b2f86',g:'40,120,255'}};
let N=0;const id=()=>'uba'+(++N);
const BOLT='M6 -15L-9 3H-1L-5 16L10 -4H1L6 -15Z';
const defs=(k,c)=>`<linearGradient id="${k}b" x1="0" x2="1"><stop offset="0" stop-color="#4d6f9f"/><stop offset=".16" stop-color="#26426b"/><stop offset=".62" stop-color="#142747"/><stop offset="1" stop-color="#0a1529"/></linearGradient>
<linearGradient id="${k}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.a}"/><stop offset="1" stop-color="${c.b}"/></linearGradient>
<radialGradient id="${k}r"><stop offset="0" stop-color="rgb(${c.g})" stop-opacity=".6"/><stop offset="1" stop-color="rgb(${c.g})" stop-opacity="0"/></radialGradient>
<filter id="${k}g" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="4"/></filter>`;
const ground=(k,x,rx,on)=>on?`<ellipse cx="${x}" cy="190" rx="${rx}" ry="${rx*.17}" fill="url(#${k}r)"/>`:`<ellipse cx="${x}" cy="190" rx="${rx*.7}" ry="5" fill="#000" opacity=".35"/>`;
const cable=(d,c,on,w=5)=>`<path d="${d}" fill="none" stroke="#050b16" stroke-width="${w+2}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#2c4a75" stroke-width="${w}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#7fa3d4" stroke-width="1" stroke-linecap="round" opacity=".55" transform="translate(-1 -1)"/>${on?`<path class="flow" d="${d}" fill="none" stroke="${c.a}" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 13"/>`:''}`;
const gun=(x,y,r,c,on)=>`<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-5" y="-9" width="10" height="20" rx="4" fill="#1b3156" stroke="#6f93c4" stroke-width=".8"/><rect x="-7" y="-15" width="14" height="9" rx="3.5" fill="#0b1830" stroke="#8fb2e0" stroke-width=".8"/><circle cy="-10.5" r="1.8" fill="${on?c.a:'#44597a'}"/></g>`;
const svg=(w,h,s)=>`<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;

const clamp=f=>Math.max(f,.045);
const bolt=(x,y,s,on,c)=>`${on?`<path d="${BOLT}" transform="translate(${x} ${y}) scale(${s})" fill="${c.a}" opacity=".55" style="filter:blur(3px)"/>`:''}<path d="${BOLT}" transform="translate(${x} ${y}) scale(${s})" fill="${on?'#fff':'#5b7193'}"/>`;
const extra=(k,c)=>`<linearGradient id="${k}M" x1="0" x2="1"><stop offset="0" stop-color="#8fb0db"/><stop offset=".12" stop-color="#dcebff"/><stop offset=".3" stop-color="#5b7fb0"/><stop offset=".7" stop-color="#1e355a"/><stop offset=".93" stop-color="#3f6294"/><stop offset="1" stop-color="#1a2f52"/></linearGradient>
<linearGradient id="${k}L" x1="0" x2="1"><stop offset="0" stop-color="${c.b}"/><stop offset=".25" stop-color="${c.a}"/><stop offset=".6" stop-color="${c.b}"/><stop offset="1" stop-color="${c.d}"/></linearGradient>
<linearGradient id="${k}V" x1="0" x2="1"><stop offset="0" stop-color="#e6f3ff" stop-opacity=".5"/><stop offset=".1" stop-color="#bcd9ff" stop-opacity=".12"/><stop offset=".5" stop-color="#5f8cc4" stop-opacity=".04"/><stop offset=".88" stop-color="#bcd9ff" stop-opacity=".1"/><stop offset="1" stop-color="#e6f3ff" stop-opacity=".38"/></linearGradient>
<linearGradient id="${k}D" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.a}"/><stop offset=".5" stop-color="${c.b}"/><stop offset="1" stop-color="${c.d}"/></linearGradient>`;
const halo=(k,c)=>`<linearGradient id="${k}H" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(${c.g})" stop-opacity="0"/><stop offset="1" stop-color="rgb(${c.g})" stop-opacity=".5"/></linearGradient>`;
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
/* plugue em uso agora: luz azul em volta e, no carregador de 2 plugues, o número dele */
const aceso=(k,x,y,n,s=1)=>`<circle class="pulso" cx="${x}" cy="${y}" r="${17*s}" fill="${C.vivo.b}" opacity=".85" filter="url(#${k}g)"/>`+plug(x,y,C.vivo,true,1.3*s)+(n?`<g transform="translate(${x} ${y+33})"><circle r="9.500" fill="${C.vivo.b}" stroke="#fff" stroke-width="1.400"/><text y="4.200" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="800" fill="#fff">${n}</text></g>`:'');
/* plugue guardado no suporte lateral */
const plug=(x,y,c,on,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-7 -14L0 -11.500L8 -15L1 -17.500Z" fill="#c8deff"/><path d="M-7 -14V-3L0 -.500V-11.500Z" fill="#6c93cb"/><path d="M0 -11.500V-.500L8 -4V-15Z" fill="#1c345c"/><path d="M-4.500 -2V13Q-4.500 16 -.5 16.500Q4.500 16 4.500 12V-2.500L0 -.500Z" fill="#101f3b" stroke="#8fb2e0" stroke-width=".8"/><circle cx="-3.500" cy="-7" r="1.700" fill="${on?c.a:'#33486a'}"/></g>`;
const sombra=(k,x,y,rx,on)=>on?`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${rx*.27}" fill="url(#${k}r)"/>`:`<ellipse cx="${x}" cy="${y}" rx="${rx*.75}" ry="${rx*.16}" fill="#000" opacity=".35"/>`;

const MOD={
/* DC de rua: bomba larga, tampa, dois plugs */
bomba(f,on,v){const k=id(),c=v?C.vivo:C.dc,u=n=>!!v?.includes(n),cabo=(d,n)=>cable(d,c,v?u(n):on,u(n)?7:5.500),pino=(x,y,n)=>u(n)?aceso(k,x,y,n,.95):plug(x,y,c,on&&!v,.95);return svg(150,210,defs3(k,c)+sombra(k,78,188,70,on)+
 cabo('M44 42C10 34 8 96 14 136S32 168 33 140',1)+
 slab(k,34,172,72,9,34,on?c.a:null)+corpo(k,c,42,26,58,148,26,f,on,{r:13,led:1,by:52,bs:1.400})+
 cabo('M112 50C146 44 144 108 138 146S120 176 119 142',2)+pino(33,126,1)+pino(119,128,2))},
/* DC do shopping: cabeça de vidro em pedestal, um plug, mais baixo */
pedestal(f,on,v){const k=id(),c=v?C.vivo:C.dc;return svg(120,210,defs3(k,c)+sombra(k,56,189,50,on)+
 slab(k,24,178,46,7,26,on?c.a:null)+slab(k,39,134,20,48,13)+corpo(k,c,26,60,44,82,19,f,on,{r:12,by:30,bs:1})+
 cable('M80 82C108 80 106 122 101 148S86 172 85 148',c,on,v?6.500:5)+(v?aceso(k,85,134,0,.85):plug(85,134,c,on,.85)))},
/* AC: caixa pequena na parede, um plug com cabo enrolado. Duas unidades ficam lado a lado na mesma parede. */
parede(fs,ons,vs=[]){const n=fs.length,w=88+(n-1)*74,x2=8+w,y2=44+w*.2045;
 const wall=`<path d="M8 44L${x2} ${y2}V${y2+124}L8 168Z" class="pa" fill="#14305a" opacity=".75"/><path d="M8 44L${x2} ${y2}L${x2+4} ${y2-2}L12 42Z" class="pt" fill="#9dbfee" opacity=".7"/><path d="M${x2} ${y2}L${x2+4} ${y2-2}V${y2+122}L${x2} ${y2+124}Z" class="pe" fill="#0a1830"/>${[31,62,93].map(y=>`<path d="M8 ${44+y}L${x2} ${y2+y}" class="pl" stroke="#4d73aa" stroke-width=".8" opacity=".5"/>`).join('')}`;
 return svg(120+(n-1)*74,210+(n-1)*15,wall+fs.map((f,i)=>{const on=ons[i],u=id(),v=vs[i],c=v?C.vivo:C.ac;
  return `${defs3(u,c)}<g transform="translate(${i*74} ${(i*74*.2045).toFixed(1)})"><g class="un${v?" carregando":""}" data-u="${i}"><rect x="18" y="66" width="78" height="100" fill="transparent"/>${on?`<ellipse cx="52" cy="104" rx="46" ry="42" fill="url(#${u}r)" opacity=".8"/>`:''}${corpo(u,c,26,74,42,46,10,f,on,{r:12,by:18,bs:.8})}${cable('M52 130C52 156 30 158 30 144S52 132 62 146S76 176 82 152',c,on,v?5.600:4.200)}${v?aceso(u,82,136,0,.78):plug(82,136,c,on,.78)}</g></g>`}).join(''))}
};

// Regra (Eduardo, 02/01/2027): o desenho segue o cadastro do ponto (Parâmetros → carregadores e conectores), que chega em
// `equip` { ac, dc, dcPlugs }. AC = uma caixa por unidade, todas na mesma parede. DC com 2 plugs = bomba; com 1 plug = pedestal.
const MAX = 6; // acima disso o desenho ficaria ilegível; a tela mostra 6
const fila = (modelo, larg, niveis, acesos, e, vivos) => {
  const n = niveis.length; let s = "";
  for (let i = n - 1; i >= 0; i--) s += `<g class="un${vivos[i] ? " carregando" : ""}" data-u="${i}">${MOD[modelo](niveis[i], acesos[i], vivos[i]).replace(`<svg viewBox="0 0 ${larg} 210"`, `<svg x="${i * e}" y="${(n - 1 - i) * 7.5}" width="${larg * 182 / 210}" height="182" viewBox="0 0 ${larg} 210" overflow="visible"`)}</g>`;
  return svg(Math.round(larg * 182 / 210) + (n - 1) * e, 182 + (n - 1) * 7.5, s);
};
const conta = v => Math.max(0, Math.min(MAX, Math.round(Number(v) || 0)));
const unidades = equip => Math.max(1, conta(equip?.ac) + conta(equip?.dc));
// DC e AC no mesmo ponto: os DC no chão e, ao lado, a parede com os AC.
const medidas = s => /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(s).slice(1).map(Number);
const junta = (a, b, n) => {
  const [aw, ah] = medidas(a), [bw, bh] = medidas(b), h = Math.max(ah, bh), por = (s, x, y, w, hh) => s.replace("<svg ", `<svg x="${x}" y="${y}" width="${w}" height="${hh}" overflow="visible" `);
  return svg(aw + bw + 4, h, por(a, 0, h - ah, aw, ah) + por(b.replace(/data-u="(\d+)"/g, (_, i) => `data-u="${Number(i) + n}"`), aw + 4, h - bh, bw, bh));
};
window.UBY_ARTE = Object.assign(({ kind, equip, occ, on, units, wide, live }) => {
  const lim = x => Math.max(0, Math.min(1, Number(x) || 0)), f = lim(occ), ac = conta(equip?.ac), dc = ac ? conta(equip?.dc) : Math.max(1, conta(equip?.dc));
  const so = kind === "ac" && !conta(equip?.dc), nDc = so ? 0 : dc, nAc = so ? Math.max(1, ac) : ac, own = units?.length === nDc + nAc;
  // Sem ocupação própria (DC e AC juntos), a unidade com recarga mostra o nível do ponto.
  const niveis = own ? units.map(u => u.occupancy == null ? (u.sessions > 0 ? f : 0) : lim(u.occupancy / 100)) : Array(nDc + nAc).fill(f);
  const acesos = own ? units.map(u => u.sessions > 0 || u.energy > 0) : Array(nDc + nAc).fill(!!on);
  // Carregando agora acende mesmo que a recarga ainda não tenha entrado na base.
  const vivos = niveis.map((_, i) => live?.[i]?.length ? live[i] : null);
  vivos.forEach((v, i) => { if (v) acesos[i] = true; });
  const parede = () => MOD.parede(niveis.slice(nDc), acesos.slice(nDc), vivos.slice(nDc));
  if (!nDc) return parede();
  const pedestal = Number(equip?.dcPlugs) > 0 && equip.dcPlugs / nDc < 1.5, a = niveis.slice(0, nDc), b = acesos.slice(0, nDc);
  const chao = nDc === 1 ? MOD[pedestal ? "pedestal" : "bomba"](a[0], b[0], vivos[0]).replace(/^(<svg[^>]*>)([\s\S]*)<\/svg>$/, `$1<g class="un${vivos[0] ? " carregando" : ""}" data-u="0">$2</g></svg>`)
    : pedestal ? fila("pedestal", 120, a, b, wide ? 74 : 60, vivos) : fila("bomba", 150, a, b, wide ? 118 : 100, vivos);
  return nAc ? junta(chao, parede(), nDc) : chao;
}, { unidades, vida });

// ---------- ao passar o mouse (ou tocar, na tela do carregador): a unidade se mexe e abre o quadro dela ----------
// o: { title, units: [{ label, occupancy, revenue, sessions }] | null, total: { occupancy, revenue, sessions }, many, touch }
let tip = null;
const sai = () => { if (tip) tip.hidden = true; };
function vida(el, o) {
  const { fmt, esc } = UBY;
  el._arte = o.arte; // o ao vivo redesenha com os mesmos dados, mudando só quem está carregando
  const rec = n => `${fmt.int(n)} ${Number(n) === 1 ? "recarga" : "recargas"}`;
  // Barra e "do total" = parte da unidade no faturamento do ponto (igual ao quadro Carregadores); ocupação é a da própria unidade.
  const soma = (o.units || []).reduce((s, u) => s + u.revenue, 0), parte = u => soma > 0 ? u.revenue / soma * 100 : 0;
  const linha = (u, i, on) => `<li class="${i === on ? "on" : ""}"><span>${esc(u.label)}</span><i><b style="width:${parte(u).toFixed(1)}%"></b></i><em>${fmt.pct1(parte(u))}</em><em>${u.occupancy == null ? "—" : fmt.pct1(u.occupancy)}</em><strong>${fmt.brl(u.revenue)}</strong></li>`;
  const show = on => {
    if (!tip) { tip = document.createElement("div"); tip.className = "un-tip"; tip.setAttribute("role", "status"); document.body.append(tip); addEventListener("scroll", sai, { passive: true, capture: true }); addEventListener("hashchange", sai); }
    const agora = window.UBY_AO_VIVO?.tip(el) || "", key = `${o.title}|${on}|${agora}`;
    if (tip.hidden || tip.dataset.key !== key) {
      const same = !tip.hidden && tip.dataset.key?.startsWith(`${o.title}|`);
      tip.dataset.key = key; tip.classList.toggle("parado", same);
      tip.innerHTML = `<header><b>${esc(o.title)}</b><span>${fmt.pct1(o.total.occupancy)} ocupado</span></header><p><strong>${fmt.brl(o.total.revenue)}</strong><span>${rec(o.total.sessions)}</span></p>
        ${o.units ? `<ol><li class="cab" aria-hidden="true"><span></span><i></i><em>do total</em><em>ocupação</em><strong>faturou</strong></li>${o.units.map((u, i) => linha(u, i, on)).join("")}</ol>` : o.many ? `<small>A planilha não separa as unidades neste período.</small>` : ""}${agora}`;
      tip.hidden = false;
    }
    const a = el.querySelector("svg").getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, a.left + a.width / 2 - w / 2))}px`;
    tip.style.top = `${a.top - h - 10 > 8 ? a.top - h - 10 : Math.min(innerHeight - h - 8, a.bottom + 10)}px`;
  };
  const vivo = i => el.querySelectorAll(".un").forEach(u => u.classList.toggle("vivo", i >= 0 && Number(u.dataset.u) === i));
  const qual = e => { const u = e.target.closest?.(".un"); return u ? Number(u.dataset.u) : -1; };
  el.addEventListener("pointermove", e => { if (e.pointerType !== "touch") { const i = qual(e); show(i); vivo(i); } });
  el.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") { sai(); vivo(-1); } });
  el.addEventListener("focus", () => { if (el.matches(":focus-visible")) show(-1); });
  el.addEventListener("blur", () => { sai(); vivo(-1); });
  if (o.touch) el.addEventListener("click", e => { const u = qual(e); show(u); vivo(u); });
}
})();
