// Carrossel Uby Recharge — MODELO ESCURO (padrão oficial, publicado em 04/11/2026): fundo #050D0A com grade e brilho verde,
// título Poppins 800 com palavra em verde, bolinhas de progresso, @uby.recharge no rodapé. Capa com foto cheia.
// Uso: node gerar_carrossel.js carrossel.json <prefixo-saida>   |  1080x1350, 2-10 slides
// Tipos: capa (foto cheia), texto, dado, lista, comparativo (barras: itens [{t,v,d,pct,destaque}]), cta. Destaque verde com **palavra**.
const fs=require('fs'),path=require('path');const {chromium}=require('playwright');
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const hl=s=>esc(s).replace(/\*\*(.+?)\*\*/g,'<span class="v">$1</span>');
const b64=(f,m)=>`data:${m};base64,`+fs.readFileSync(path.join(__dirname,f)).toString('base64');
const CSS=`*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:1350px;font-family:Poppins,sans-serif;overflow:hidden;background:#050D0A;position:relative;color:#fff}
.grade{position:absolute;inset:0;background-image:linear-gradient(rgba(0,230,118,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(0,230,118,.05) 1px,transparent 1px);background-size:54px 54px}
.glow1{position:absolute;right:-300px;top:-300px;width:900px;height:900px;background:radial-gradient(closest-side,rgba(0,230,118,.20),rgba(0,230,118,0))}
.glow2{position:absolute;left:-350px;bottom:-350px;width:900px;height:900px;background:radial-gradient(closest-side,rgba(0,230,118,.16),rgba(0,230,118,0))}
.foto{position:absolute;inset:0;background-size:cover;background-repeat:no-repeat;filter:grayscale(.35) contrast(1.1) brightness(.62)}
.veu{position:absolute;inset:0;background:linear-gradient(180deg,rgba(5,13,10,.55) 0%,rgba(5,13,10,.15) 28%,rgba(5,13,10,.80) 52%,rgba(5,13,10,.97) 74%,#050D0A 100%)}
.tint{position:absolute;inset:0;background:linear-gradient(165deg,#0A1628 10%,#0F3D3A 60%,#00E676 140%);mix-blend-mode:color;opacity:.35}
.logo{position:absolute;left:64px;top:56px;height:88px}
.cont{position:absolute;right:64px;top:84px;font-weight:700;font-size:24px;color:#8A9A92;letter-spacing:2px}
.col{position:absolute;left:64px;right:64px}
.kick{font-weight:700;font-size:23px;letter-spacing:5px;text-transform:uppercase;color:#00E676;margin-bottom:26px}
.tit{font-weight:800;line-height:1.08;color:#fff;letter-spacing:-2px}
.v{color:#00E676}
.sub{font-size:32px;line-height:1.4;color:#C3CEC8;margin-top:34px;font-weight:400}
.big{font-weight:800;font-size:230px;line-height:.95;color:#00E676;letter-spacing:-8px;margin-bottom:10px}
.fonte{font-size:20px;color:#7F8F87;margin-top:30px}
.card{display:flex;gap:24px;align-items:flex-start;margin-top:22px;padding:26px 30px;border-radius:26px;background:rgba(255,255,255,.06);border:1.5px solid rgba(255,255,255,.12)}
.ck{flex:0 0 56px;height:56px;border-radius:15px;background:#00E676;display:flex;align-items:center;justify-content:center}
.ck svg{width:32px;height:32px}
.ct{font-weight:700;font-size:34px;line-height:1.15;color:#fff}
.cd{font-size:25px;line-height:1.35;color:#C3CEC8;margin-top:6px}
.btn{display:inline-block;margin-top:44px;background:#00E676;color:#06120C;font-weight:800;font-size:34px;padding:26px 52px;border-radius:70px}
.arr{position:absolute;right:64px;bottom:196px;font-weight:800;font-size:23px;letter-spacing:1px;color:#00E676;text-transform:uppercase}
.assin{position:absolute;left:64px;bottom:108px;font-weight:800;font-size:26px;letter-spacing:.5px}.assin span{color:#00E676}
.handle{position:absolute;left:64px;bottom:56px;font-weight:700;font-size:25px;color:#fff}.handle span{color:#00E676}
.dots{position:absolute;right:64px;bottom:66px;display:flex;gap:12px;align-items:center}
.dots i{display:block;width:11px;height:11px;border-radius:6px;background:#3B4A43}.dots i.on{width:44px;background:#00E676}
.cmp{margin-top:30px;padding:26px 30px 28px;border-radius:26px;background:rgba(255,255,255,.05);border:1.5px solid rgba(255,255,255,.10)}
.cmp.on{background:rgba(0,230,118,.10);border-color:#00E676}
.cmph{display:flex;justify-content:space-between;align-items:baseline;gap:20px}
.cmpt{font-weight:700;font-size:32px;color:#fff}.cmpv{font-weight:800;font-size:52px;color:#fff;letter-spacing:-1px;white-space:nowrap}
.cmp.on .cmpv{color:#00E676}
.bar{height:16px;border-radius:9px;background:rgba(255,255,255,.08);margin-top:14px;overflow:hidden}.bar i{display:block;height:100%;border-radius:9px;background:#5E6E66}
.cmp.on .bar i{background:#00E676}
.cmpd{font-size:23px;color:#A9B6AF;margin-top:12px}`;
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="#06120C" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function corpo(s,i){
 const k=s.kicker?`<div class="kick">${esc(s.kicker)}</div>`:'';
 const t=(tam)=>`<div class="tit" style="font-size:${s.tam||tam}px">${hl(s.titulo||'')}</div>`;
 const sub=s.texto?`<div class="sub">${hl(s.texto)}</div>`:'';
 if(s.tipo==='capa')return {top:590,html:`${k}${t(96)}${sub}`};
 if(s.tipo==='dado')return {top:300,html:`${k}<div class="big">${esc(s.numero)}</div>${t(60)}${sub}${s.fonte?`<div class="fonte">${esc(s.fonte)}</div>`:''}`};
 if(s.tipo==='lista'){const d=(s.itens||[]).map(x=>`<div class="card"><div class="ck">${CHECK}</div><div><div class="ct">${hl(x.t)}</div><div class="cd">${hl(x.d||'')}</div></div></div>`).join('');return {top:228,html:`${k}${t(70)}<div style="margin-top:14px">${d}</div>`};}
 if(s.tipo==='comparativo'){const d=(s.itens||[]).map(x=>`<div class="cmp${x.destaque?' on':''}"><div class="cmph"><div class="cmpt">${hl(x.t)}</div><div class="cmpv">${esc(x.v)}</div></div><div class="bar"><i style="width:${x.pct||0}%"></i></div><div class="cmpd">${hl(x.d||'')}</div></div>`).join('');return {top:228,html:`${k}${t(64)}${d}${s.fonte?`<div class="fonte" style="margin-top:22px">${esc(s.fonte)}</div>`:''}`};}
 if(s.tipo==='cta')return {top:318,html:`${k}${t(80)}${sub}<div class="btn">${esc(s.botao||'Chama no WhatsApp')}</div>`};
 return {top:318,html:`${k}${t(80)}${sub}`};
}
function slide(s,i,n,p,logo,fotos){
 const ultimo=i===n-1,capa=s.tipo==='capa';const c=corpo(s,i);
 const f=capa?fotos[s.foto||p.foto]:null;const leve=!!s.leve;
 const dots=Array.from({length:n},(_,j)=>`<i class="${j===i?'on':''}"></i>`).join('');
 return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>
 ${capa&&f?`<div class="foto" style="background-image:url(${f});background-position:${s.foto_pos||p.foto_pos||'50% 20%'}${leve?';filter:brightness(1.0) contrast(1.05)':''}"></div><div class="tint"></div><div class="veu" style="${leve?'background:linear-gradient(180deg,rgba(5,13,10,.35) 0%,rgba(5,13,10,0) 25%,rgba(5,13,10,.35) 50%,rgba(5,13,10,.88) 72%,#050D0A 100%)':''}"></div>`:`<div class="grade"></div><div class="glow1"></div><div class="glow2"></div>`}
 <img class="logo" src="${logo}"><div class="cont">${String(i+1).padStart(2,'0')}/${String(n).padStart(2,'0')}</div>
 <div class="col" id="c" style="top:${s.top||c.top}px">${c.html}</div>
 ${capa?'<div class="arr">Arraste →</div>':''}
 ${ultimo?'<div class="assin">UBY RECHARGE. <span>ENERGIA PARA SEGUIR EM FRENTE.</span></div>':''}
 <div class="handle">@uby.<span>recharge</span></div><div class="dots">${dots}</div>
 <script>const c=document.getElementById('c');window.__overflow=(c.offsetTop+c.offsetHeight)>(1350-200)</script></body></html>`;
}
(async()=>{const p=JSON.parse(fs.readFileSync(process.argv[2]));const pref=process.argv[3];
 const logo=b64('assets/logo_dark.png','image/png');const fotos={};
 for(const f of new Set([p.foto,...p.slides.map(s=>s.foto).filter(Boolean)]))fotos[f]=b64(f,'image/jpeg');
 const br=await chromium.launch();const pg=await br.newPage({viewport:{width:1080,height:1350}});
 for(let i=0;i<p.slides.length;i++){await pg.setContent(slide(p.slides[i],i,p.slides.length,p,logo,fotos));await pg.evaluate(()=>document.fonts.ready);
  if(await pg.evaluate(()=>window.__overflow))console.log('AVISO: texto longo no slide',i+1);
  const o=`${pref}-${String(i+1).padStart(2,'0')}.png`;await pg.screenshot({path:o});console.log('ok',o);}
 await br.close();})();
