// Stories Uby Recharge — modelo escuro (mesma identidade do carrossel de 04/11)
// Uso: node gerar_stories.js stories.json <prefixo-saida>   |  1080x1920 PNG
// Zonas seguras: nada importante acima de y=250 nem abaixo de y=1600 (barra de resposta do Instagram).
// Tipos: capa | texto | dado | lista | enquete | pergunta | cta
// "**palavra**" vira destaque verde. Campo "sticker": reserva área vazia para enquete/pergunta/link.
const fs=require('fs'),path=require('path');const {chromium}=require('playwright');
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const hl=s=>esc(s).replace(/\*\*(.+?)\*\*/g,'<span class="v">$1</span>').replace(/\n/g,'<br>');
const b64=(f,m)=>`data:${m};base64,`+fs.readFileSync(path.resolve(__dirname,f)).toString('base64');
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="#06110C" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CSS=`*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:1920px;font-family:Poppins,sans-serif;overflow:hidden;position:relative;color:#fff;
 background:radial-gradient(900px 700px at 105% -5%,rgba(0,230,118,.30),rgba(0,230,118,0) 70%),
 radial-gradient(800px 600px at -10% 105%,rgba(0,230,118,.20),rgba(0,230,118,0) 70%),#050C0A}
.grade{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:60px 60px}
.foto{position:absolute;inset:0;background-size:cover;background-position:center}
.foto:after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(5,12,10,.55) 0%,rgba(5,12,10,.15) 30%,rgba(5,12,10,.85) 62%,#050C0A 82%)}
.logo{position:absolute;left:72px;top:250px;height:96px}
.tag{position:absolute;right:72px;top:276px;font-weight:700;font-size:24px;letter-spacing:4px;color:#00E676;border:2px solid rgba(0,230,118,.5);border-radius:40px;padding:10px 24px;text-transform:uppercase}
.col{position:absolute;left:72px;right:72px}
.kick{font-weight:700;font-size:30px;letter-spacing:7px;text-transform:uppercase;color:#00E676;margin-bottom:26px}
.tit{font-weight:700;line-height:1.02;letter-spacing:-2px}
.v{color:#00E676}
.sub{font-size:40px;line-height:1.35;color:#C9D2CE;margin-top:34px}
.big{white-space:nowrap;font-weight:700;font-size:200px;line-height:.9;letter-spacing:-10px;color:#00E676;text-shadow:0 0 80px rgba(0,230,118,.35)}
.fonte{font-size:24px;color:#6F7C77;margin-top:30px}
.item{display:flex;gap:30px;align-items:flex-start;background:rgba(255,255,255,.035);border:1.5px solid rgba(0,230,118,.22);border-radius:30px;padding:40px 38px;margin-top:32px}
.ck{flex:0 0 76px;height:76px;border-radius:20px;background:#00E676;display:flex;align-items:center;justify-content:center}.ck svg{width:44px}
.it{font-weight:700;font-size:46px;line-height:1.1}.id{font-size:34px;color:#AEB8B4;line-height:1.3;margin-top:8px}
.vidro{border-radius:44px;background:rgba(255,255,255,.04);border:2px solid rgba(0,230,118,.30);box-shadow:0 0 120px rgba(0,230,118,.12) inset}
.dica{position:absolute;left:0;right:0;text-align:center;font-weight:700;font-size:24px;letter-spacing:5px;color:#00E676;opacity:.85;text-transform:uppercase}
.btn{display:inline-flex;align-items:center;gap:18px;margin-top:50px;background:#00E676;color:#05110C;font-weight:700;font-size:42px;padding:30px 54px;border-radius:80px;box-shadow:0 0 60px rgba(0,230,118,.45)}
.raio{position:absolute;right:-140px;bottom:180px;width:620px;opacity:.07}
.rod{position:absolute;left:72px;right:72px;top:1530px;display:flex;justify-content:space-between;align-items:center}
.handle{font-weight:700;font-size:34px}.handle span{color:#00E676}
.seta{font-weight:700;font-size:26px;letter-spacing:4px;color:#00E676}`;
function corpo(s){
 const k=s.kicker?`<div class="kick">${esc(s.kicker)}</div>`:'';
 const t=tam=>`<div class="tit" style="font-size:${s.tam||tam}px">${hl(s.titulo||'')}</div>`;
 const sub=s.texto?`<div class="sub">${hl(s.texto)}</div>`:'';
 const fonte=s.fonte?`<div class="fonte">Fonte: ${esc(s.fonte)}</div>`:'';
 switch(s.tipo){
  case 'dado': return {top:620,html:`${k}<div class="big">${esc(s.numero)}</div><div style="height:30px"></div>${t(76)}${sub}${fonte}`};
  case 'lista': return {top:500,html:`${k}${t(110)}${(s.itens||[]).map(x=>`<div class="item"><div class="ck">${CHECK}</div><div><div class="it">${hl(x.t)}</div>${x.d?`<div class="id">${hl(x.d)}</div>`:''}</div></div>`).join('')}`};
  case 'enquete': case 'pergunta': return {top:470,html:`${k}${t(92)}${sub}`};
  case 'cta': return {top:s.foto?900:560,html:`${k}${t(100)}${sub}<div class="btn">${esc(s.botao||'Chama no WhatsApp')} →</div>`};
  case 'capa': return {top:s.foto?980:700,html:`${k}${t(118)}${sub}`};
  default: return {top:560,html:`${k}${t(100)}${sub}${fonte}`};
 }
}
function pagina(s,i,n,logo,fotos){
 const c=corpo(s);
 // área reservada para sticker (enquete/pergunta/link): painel de vidro vazio onde o sticker é colado no app
 const st=s.sticker?`<div class="vidro" style="position:absolute;left:150px;right:150px;top:${s.sticker_top||1100}px;height:${s.sticker_h||330}px"></div><div class="dica" style="top:${(s.sticker_top||1100)+(s.sticker_h||330)+26}px">${esc(s.dica||'')}</div>`:'';
 const ult=i===n-1;
 return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>
 ${s.foto?`<div class="foto" style="background-image:url(${fotos[s.foto]});background-position:${s.foto_pos||'center'}"></div>`:'<div class="grade"></div><svg class="raio" viewBox="0 0 24 24" fill="none" stroke="#00E676" stroke-width=".6" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>'}
 <img class="logo" src="${logo}">${s.selo?`<div class="tag">${esc(s.selo)}</div>`:''}
 <div class="col" id="c" style="top:${s.top||c.top}px">${c.html}</div>${st}
 <div class="rod"><div class="handle">@uby<span>.recharge</span></div><div class="seta">${ult?'':'TOQUE PARA SEGUIR →'}</div></div>
 <script>const c=document.getElementById('c');window.__over=(c.offsetTop+c.offsetHeight)>${s.sticker?`${(s.sticker_top||1100)-30}`:'1500'}</script></body></html>`;
}
(async()=>{const p=JSON.parse(fs.readFileSync(process.argv[2]));const pref=process.argv[3];
 const fotos={};
 for(const s of p.stories)if(s.foto&&!fotos[s.foto])fotos[s.foto]=b64(s.foto,/png$/i.test(s.foto)?'image/png':'image/jpeg');
 const br=await chromium.launch();const pg=await br.newPage({viewport:{width:1080,height:1920}});
 // logo: usa assets/logo_dark.png (fundo azul-marinho) e remove o fundo no navegador
 const logo=await pg.evaluate(async src=>{const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);
  const d=x.getImageData(0,0,c.width,c.height),a=d.data,bg=[a[8],a[9],a[10]];
  for(let i=0;i<a.length;i+=4){const k=Math.max(Math.abs(a[i]-bg[0]),Math.abs(a[i+1]-bg[1]),Math.abs(a[i+2]-bg[2]));
   if(k<12)a[i+3]=0;else if(k<60){const al=k/60;for(let j=0;j<3;j++)a[i+j]=Math.min(255,(a[i+j]-bg[j]*(1-al))/al);a[i+3]=al*255;}}
  x.putImageData(d,0,0);return c.toDataURL('image/png');},b64('assets/logo_dark.png','image/png'));
 for(let i=0;i<p.stories.length;i++){await pg.setContent(pagina(p.stories[i],i,p.stories.length,logo,fotos));await pg.evaluate(()=>document.fonts.ready);
  if(await pg.evaluate(()=>window.__over))console.log('AVISO: texto invade área do sticker/rodapé no story',i+1);
  const o=`${pref}-${String(i+1).padStart(2,'0')}.png`;await pg.screenshot({path:o});console.log('ok',o);}
 await br.close();})();
