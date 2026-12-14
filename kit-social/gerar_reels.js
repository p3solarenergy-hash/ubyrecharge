// Gerador de Reels padrão Uby Recharge — v2 (1080x1920, MP4 com trilha)
// Visual alinhado aos criativos UBY (fundo #050D0A, grid, brilhos, "UBY" fantasma, verde neon),
// foto REAL do banco gerador-arte/fotos e trilha procedural (assets/music.mp3, sem direitos autorais).
// v3: COM LOCUÇÃO (Kokoro pt-BR, gerar_voz.py) e LEGENDA animada palavra a palavra queimada no vídeo; a duração segue a fala.
// Uso: node gerar_reels.js <post.json> <saida.mp4> [--sem-voz]   (mesmo JSON da arte; campo opcional "voz": pm_alex|pf_dora|pm_santa, "locucao")
// Campos extras opcionais no JSON: "chamada" (texto pequeno acima do título, ex.: "MERCADO EV"),
// "cta" (texto do botão final; padrão "Fale com a UBY · link na bio").
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ICONES = require('./icones.js');

const FPS = 30;
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function tempos(n, segs) {
  const S = segs || [{ dur: 2.4 }, ...Array.from({ length: n }, () => ({ dur: 1.0 })), { dur: 2.2 }];
  const g = S[0].dur, f = S[S.length - 1].dur;
  const A = Math.max(3.4, g + 0.5 + 0.7);          // cena 1: gancho (fala começa em 0.5s)
  const B0 = A, intro = 1.1;                       // cena 2: foto + título, depois 1 cartão por bloco
  const ini = [], fim = []; let t = B0 + intro;
  for (let i = 0; i < n; i++) { ini.push(t); t += S[1 + i].dur + 0.6; fim.push(t - 0.45); }
  const B = (t + 0.4) - B0;
  const C0 = B0 + B, C = Math.max(3.2, f + 0.6 + 0.9);
  return { A, B0, B, C0, C, ini, fim, falas: [0.5, ...ini, C0 + 0.5], DUR: +(C0 + C).toFixed(2) };
}

function html(p, foto, logoDark, segs, pers) {
  const dados = (p.dados || []).slice(0, 4);
  const T = tempos(dados.length, segs);
  const linhas = p.titulo.map((l, i) =>
    `<div class="mask"><span class="ln ${i === p.destaque ? 'verde' : ''}" style="animation:sobeMask .6s ${0.15 + i * 0.18}s both cubic-bezier(.16,1,.3,1)">${esc(l)}</span></div>`).join('');
  const linhasB = p.titulo.map((l, i) => `<div class="${i === p.destaque ? 'verde' : ''}">${esc(l)}</div>`).join('');
  const blocos = dados.map((d, i) => `
    <div class="dado" style="opacity:0;animation:pop .5s ${T.ini[i]}s both cubic-bezier(.34,1.56,.64,1), sai .3s ${T.fim[i]}s forwards">
      <div class="ic"><svg viewBox="0 0 36 36" fill="#00FF85" stroke="#00FF85">${ICONES[d.icone] || ICONES.raio}</svg></div>
      <div class="tx"><div class="num">${esc(d.numero)}</div><div class="rot">${esc(d.rotulo)}</div><div class="desc">${esc(d.texto)}</div></div>
    </div>`).join('');
  return { T, doc: `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{width:1080px;height:1920px;overflow:hidden;background:#050D0A;font-family:Inter,Poppins,sans-serif;color:#EAFBF2}
  @keyframes fade{from{opacity:0}to{opacity:1}}
  @keyframes sai{to{opacity:0;transform:translateY(-40px)}}
  @keyframes sobeMask{from{transform:translateY(115%)}to{transform:none}}
  @keyframes sobe{from{opacity:0;transform:translateY(50px)}to{opacity:1;transform:none}}
  @keyframes pop{from{opacity:0;transform:translateY(40px) scale(.94)}to{opacity:1;transform:none}}
  @keyframes kb{from{transform:scale(1.18)}to{transform:scale(1.02)}}
  @keyframes card{from{opacity:0;transform:translateY(80px) scale(.96)}to{opacity:1;transform:none}}
  @keyframes glowA{0%{transform:scale(1)}50%{transform:scale(1.18)}100%{transform:scale(1)}}
  @keyframes glowB{0%{transform:translate(0,0)}50%{transform:translate(120px,90px)}100%{transform:translate(0,0)}}
  @keyframes ghost{to{transform:translateX(-160px)}}
  @keyframes grid{to{transform:translateY(90px)}}
  @keyframes barra{from{width:0}to{width:180px}}
  @keyframes pulso{0%,100%{transform:scale(1);box-shadow:0 0 0 0 rgba(0,255,133,.5)}50%{transform:scale(1.04);box-shadow:0 0 0 18px rgba(0,255,133,0)}}
  .bg{position:absolute;inset:0;overflow:hidden}
  #glowA{position:absolute;border-radius:50%;width:1100px;height:1100px;left:380px;top:1000px;background:radial-gradient(circle,rgba(0,255,133,.30) 0%,rgba(0,255,133,0) 66%);animation:glowA ${T.DUR}s ease-in-out both}
  #glowB{position:absolute;border-radius:50%;width:900px;height:900px;left:-380px;top:-260px;background:radial-gradient(circle,rgba(56,212,255,.18) 0%,rgba(56,212,255,0) 68%);animation:glowB ${T.DUR}s ease-in-out both}
  #grid{position:absolute;left:0;top:-90px;width:1080px;height:2010px;opacity:.5;animation:grid ${T.DUR}s linear both}
  #ghost{position:absolute;left:-40px;top:560px;font-size:860px;font-weight:900;letter-spacing:-.06em;color:#00FF85;opacity:.06;line-height:1;white-space:nowrap;animation:ghost ${T.DUR}s linear both}
  .verde{color:#00FF85}
  /* cena 1 */
  #c1{position:absolute;left:70px;top:520px;width:950px;animation:sai .35s ${T.A - 0.35}s forwards}
  .eye{font-size:32px;font-weight:700;letter-spacing:.32em;color:#00FF85;margin-bottom:22px;animation:fade .5s .05s both}
  .mask{overflow:hidden;padding:4px 0 12px;margin:-4px 0 -12px}
  .ln{display:block;font-size:128px;font-weight:900;letter-spacing:-.035em;line-height:.98;text-transform:uppercase;white-space:nowrap}
  .sub1{margin-top:44px;font-size:44px;font-weight:600;line-height:1.25;color:rgba(234,251,242,.82);animation:sobe .6s ${0.4 + p.titulo.length * 0.18}s both}
  /* cena 2 */
  #foto{position:absolute;left:70px;top:150px;width:940px;height:700px;border-radius:40px;overflow:hidden;border:5px solid #00FF85;box-shadow:0 0 60px rgba(0,255,133,.25);animation:card .7s ${T.B0}s both cubic-bezier(.16,1,.3,1), sai .35s ${T.C0 - 0.4}s forwards}
  #foto .img{position:absolute;inset:0;background:url(${foto}) ${p.foto_pos || 'center'}/cover;filter:grayscale(.45) contrast(1.15) brightness(.88);animation:kb ${T.B + 0.5}s ${T.B0}s linear both}
  #foto .tint{position:absolute;inset:0;background:linear-gradient(165deg,#050D0A 10%,#0F3D3A 60%,#00FF85 140%);mix-blend-mode:color;opacity:.6}
  #foto .sombra{position:absolute;inset:0;background:linear-gradient(180deg,rgba(5,13,10,0) 45%,rgba(5,13,10,.8) 100%)}
  #c2{position:absolute;left:70px;top:900px;width:940px;font-size:66px;font-weight:900;line-height:1.02;letter-spacing:-.02em;text-transform:uppercase;animation:sobe .6s ${T.B0 + 0.45}s both, sai .35s ${T.C0 - 0.4}s forwards}
  #c2 div{white-space:nowrap}
  #lista{position:absolute;left:70px;width:940px;height:200px}
  #lista .dado{position:absolute;left:0;right:0;top:0}
  .dado{display:flex;gap:26px;align-items:center;background:rgba(0,255,133,.06);border:2px solid rgba(0,255,133,.35);border-radius:28px;padding:20px 26px;margin-bottom:20px}
  .ic{flex:0 0 96px;height:96px;border-radius:22px;background:rgba(0,255,133,.12);display:flex;align-items:center;justify-content:center}
  .ic svg{width:56px;height:56px}
  .num{font-weight:900;font-size:50px;line-height:1;color:#00FF85}
  .rot{font-weight:800;font-size:25px;text-transform:uppercase;margin-top:4px;letter-spacing:.02em}
  .desc{font-size:23px;color:rgba(234,251,242,.72);line-height:1.25;margin-top:2px}
  #fonte{position:absolute;left:70px;bottom:70px;font-size:24px;color:rgba(234,251,242,.55);animation:fade .5s ${T.B0 + 1}s both, sai .35s ${T.C0 - 0.4}s forwards}
  /* legenda queimada */
  #leg{position:absolute;left:70px;right:70px;top:1450px;text-align:center;font-family:Poppins,sans-serif;font-weight:700;font-size:56px;line-height:1.18;color:#fff;opacity:0}
  #leg span.b{display:inline-block;background:rgba(5,13,10,.72);padding:6px 20px;border-radius:18px;margin:0 3px 10px;box-decoration-break:clone}
  #leg span.w{display:inline-block;margin:0 .13em;transition:none}
  #leg span.on{color:#00FF85}
  /* personagem (facecam) */
  #pers{position:absolute;right:56px;top:96px;width:300px;height:300px;border-radius:50%;overflow:hidden;border:6px solid #00FF85;box-shadow:0 0 50px rgba(0,255,133,.35);background:radial-gradient(circle at 50% 40%,#1D5B4A,#07140F 75%);animation:pop .5s .15s both cubic-bezier(.34,1.56,.64,1);z-index:5}
  #pers .cab{position:absolute;inset:0;transform-origin:50% 85%;will-change:transform}
  #pers img{position:absolute;width:380px;left:-40px;top:-6px;visibility:hidden}
  #pers img.v0{visibility:visible}
  #pers img.olh{width:${(600*380/1080).toFixed(1)}px;left:${(-40+240*380/1080).toFixed(1)}px;top:${(-6+330*380/1080).toFixed(1)}px;visibility:visible;opacity:0}
  /* cena 3 */
  #c3{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:56px;text-align:center;animation:fade .6s ${T.C0}s both}
  #c3 img{width:720px}
  #c3 .barra{height:8px;border-radius:4px;background:#00FF85;animation:barra .6s ${T.C0 + 0.4}s both}
  #c3 .slogan{font-weight:900;font-size:70px;line-height:1.08;letter-spacing:-.02em;text-transform:uppercase}
  #c3 .cta{font-weight:800;font-size:38px;color:#050D0A;background:#00FF85;border-radius:70px;padding:24px 56px;animation:pulso 1.6s ${T.C0 + 0.8}s 2 both}
  </style></head><body>
  <div class="bg">
    <div id="glowA"></div><div id="glowB"></div>
    <svg id="grid" viewBox="0 0 1080 2010"><defs><pattern id="gp" width="90" height="90" patternUnits="userSpaceOnUse"><path d="M90 0H0V90" fill="none" stroke="#14382a" stroke-width="2"/></pattern></defs><rect width="1080" height="2010" fill="url(#gp)"/></svg>
    <div id="ghost">UBY</div>
  </div>
  <div id="c1"><div class="eye">${esc(p.chamada || 'UBY RECHARGE')}</div>${linhas}<div class="sub1">${esc(p.subtitulo)}</div></div>
  <div id="foto"><div class="img"></div><div class="tint"></div><div class="sombra"></div></div>
  <div id="c2">${linhasB}</div>
  <div id="lista">${blocos}</div>
  ${p.fonte ? `<div id="fonte">Fonte: ${esc(p.fonte)}</div>` : ""}
  <div id="c3"><img src="${logoDark}"><div class="barra"></div><div class="slogan"><span class="verde">Energia</span><br>para seguir<br>em frente.</div><div class="cta">${esc(p.cta || 'Fale com a UBY · link na bio')}</div></div>
  <div id="leg"></div>
  ${pers ? `<div id="pers"><div class="cab">${pers.v.map((src, i) => `<img class="v${i}" src="${src}">`).join('')}${pers.o ? `<img class="olh" src="${pers.o}">` : ''}</div></div>` : ''}
  <script>
    const fit=(el,W,min)=>{let f=parseFloat(getComputedStyle(el).fontSize);const w=()=>Math.max(...[...el.querySelectorAll('.ln,div')].map(e=>e.scrollWidth));while(w()>W&&f>min){f-=2;el.style.fontSize=f+'px';el.querySelectorAll('.ln').forEach(x=>x.style.fontSize=f+'px')}};
    document.querySelectorAll('#c1 .ln').forEach(()=>{});
    (function(){const c1=document.getElementById('c1');let f=128;const lns=[...c1.querySelectorAll('.ln')];while(Math.max(...lns.map(e=>e.scrollWidth))>950&&f>60){f-=2;lns.forEach(e=>e.style.fontSize=f+'px')}})();
    fit(document.getElementById('c2'),940,40);
    const c2=document.getElementById('c2'), l=document.getElementById('lista');
    l.style.top=(c2.offsetTop+c2.offsetHeight+40)+'px';
    window.__overflow=(l.offsetTop+l.offsetHeight)>1450-20;
    // legenda: quebra a fala em trechos de até 5 palavras; palavra ativa em verde, no ritmo da locução
    window.SEGS=${JSON.stringify(segs || [])}; window.FALAS=${JSON.stringify(T.falas)};
    window.TRECHOS=[];
    SEGS.forEach((sg,si)=>{const ws=sg.texto.replace(/\\s+/g,' ').trim().split(' ');const tot=ws.reduce((a,w)=>a+w.replace(/[^\\p{L}\\p{N}]/gu,'').length+2,0);
      let t=FALAS[si],cur=[];const flush=()=>{if(cur.length){TRECHOS.push({ws:cur,ini:cur[0].t0,fim:cur[cur.length-1].t1});cur=[];}};
      ws.forEach(w=>{const d=sg.dur*((w.replace(/[^\\p{L}\\p{N}]/gu,'').length+2)/tot);cur.push({w,t0:t,t1:t+d});t+=d;if(cur.length>=5||/[.!?…]$/.test(w)||(cur.length>=3&&/[,;:]$/.test(w)))flush();});flush();});
    // personagem: 4 formas de boca (fechada, meia, aberta, redonda) escolhidas pelo áudio, piscadas e movimento de cabeça
    window.PISC=(()=>{let r=7,ps=[],t=1.2;const rnd=()=>{r=(r*16807)%2147483647;return r/2147483647;};while(t<200){ps.push(t);t+=2.4+rnd()*3.2;if(rnd()<0.18){ps.push(t+0.28);t+=0.6;}}return ps;})();
    window.boca=ms=>{const el=document.getElementById('pers');if(!el)return;const t=ms/1000;let v=0,vis=0,fala=false;
      SEGS.forEach((sg,si)=>{const i=Math.floor((t-FALAS[si])*30);if(i>=0&&sg.env&&i<sg.env.length){fala=true;v=sg.env[i];
        if(sg.vis&&i<sg.vis.length)vis=sg.vis[i];else vis=v>0.45?2:v>0.18?1:0;}});
      const imgs=el.querySelectorAll('img[class^="v"]');const n=imgs.length;if(n<4&&vis===3)vis=v>0.45?2:1;if(n<3&&vis===1)vis=v>0.32?2:0;
      if(n===2)vis=vis>=1?1:0;
      imgs.forEach((im,k)=>im.style.visibility=(k===vis)?'visible':'hidden');
      // piscada: fecha em ~0,13 s (curva suave)
      const ol=el.querySelector('.olh');if(ol){let o=0;PISC.forEach(p=>{const d=t-p;if(d>=0&&d<0.16)o=Math.max(o,Math.sin(d/0.16*Math.PI));});ol.style.opacity=o.toFixed(2);}
      // cabeça: balanço lento + aceno leve que acompanha a fala + respiração
      let ev=0;SEGS.forEach((sg,si)=>{for(let k=0;k<6;k++){const i=Math.floor((t-FALAS[si])*30)-k;if(i>=0&&sg.env&&i<sg.env.length)ev+=sg.env[i]/6;}});
      const rot=Math.sin(t*0.9)*1.6+Math.sin(t*2.3+1)*0.6+(fala?Math.sin(t*5.1)*0.9*ev:0);
      const tx=Math.sin(t*0.7+0.5)*4, ty=Math.sin(t*1.1)*3-ev*7, sc=1+Math.sin(t*1.6)*0.006+ev*0.012;
      el.querySelector('.cab').style.transform='translate('+tx.toFixed(1)+'px,'+ty.toFixed(1)+'px) rotate('+rot.toFixed(2)+'deg) scale('+sc.toFixed(4)+')';};
    window.legenda=ms=>{const t=ms/1000;const leg=document.getElementById('leg');const tr=TRECHOS.find(x=>t>=x.ini-0.05&&t<=x.fim+0.25);
      if(!tr){leg.style.opacity=0;return;}leg.style.opacity=1;
      leg.innerHTML='<span class="b">'+tr.ws.map(x=>'<span class="w'+(t>=x.t0&&t<x.t1?' on':'')+'">'+x.w.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</span>').join('')+'</span>';};
  </script></body></html>` };
}

(async () => {
  const [, , jsonPath, outPath] = process.argv;
  const base = __dirname;
  const p = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const toData = f => 'data:image/' + (f.endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + fs.readFileSync(f).toString('base64');
  const foto = path.isAbsolute(p.foto) ? p.foto : path.join(base, p.foto);
  // locução
  let segs = null, vozDir = null;
  if (!process.argv.includes('--sem-voz')) {
    vozDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-'));
    execFileSync('python3', [path.join(base, 'gerar_voz.py'), jsonPath, vozDir], { stdio: 'inherit' });
    segs = JSON.parse(fs.readFileSync(path.join(vozDir, 'segs.json'), 'utf8'));
  }
  const pdir = path.join(base, 'assets/personagem');
  const formas = ['boca_fechada.png', 'boca_meia.png', 'boca_aberta.png', 'boca_o.png'].map(f => path.join(pdir, f)).filter(f => fs.existsSync(f));
  const olhos = path.join(pdir, 'olhos_overlay.png');
  const pers = (p.personagem !== false && segs && formas.length >= 2) ? { v: formas.map(toData), o: fs.existsSync(olhos) ? toData(olhos) : null } : null;
  const { T, doc } = html(p, toData(foto), toData(path.join(base, 'assets/logo_dark.png')), segs, pers);
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium/chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch());
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.setContent(doc, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => window.__overflow);
  await page.evaluate(() => document.getAnimations().forEach(a => a.pause()));
  if (process.env.QUADROS) { // teste rápido: QUADROS=2,7,12 -> grava <saida>-q<seg>.png sem renderizar o vídeo
    for (const sec of process.env.QUADROS.split(',').map(Number)) {
      await page.evaluate(ms => { document.getAnimations().forEach(a => { a.currentTime = ms; }); window.legenda(ms); window.boca(ms); }, sec * 1000);
      await page.screenshot({ path: `${outPath}-q${sec}.png` });
    }
    await browser.close(); console.log('quadros ok, duração', T.DUR); return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  const total = Math.round(FPS * T.DUR);
  // capa: gerada pelo gerar_capa.py e usada nos 2 primeiros quadros (~66 ms) para a miniatura automática já sair com título
  const capaPng = path.join(dir, 'capa.png');
  try { execFileSync('python3', [path.join(base, 'gerar_capa.py'), jsonPath, capaPng], { stdio: 'inherit' }); } catch (e) { console.log('AVISO: capa não gerada', e.message); }
  for (let f = 0; f < total; f++) {
    if (f < 2 && fs.existsSync(capaPng)) { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', capaPng, '-q:v', '2', path.join(dir, String(f).padStart(4, '0') + '.jpg')]); continue; }
    const ms = (f / FPS) * 1000;
    await page.evaluate(ms => document.getAnimations().forEach(a => { a.currentTime = ms; }), ms);
    await page.evaluate(ms => { window.legenda && window.legenda(ms); window.boca && window.boca(ms); }, ms);
    await page.screenshot({ path: path.join(dir, String(f).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 90 });
  }
  await browser.close();
  const musica = path.join(base, 'assets/music.mp3');
  const saida = path.resolve(outPath);
  const entradas = ['-i', musica];
  let filtro;
  if (segs) {
    segs.forEach(sg => entradas.push('-i', path.join(vozDir, sg.arquivo)));
    const vozes = segs.map((sg, i) => `[${i + 2}:a]aresample=44100,adelay=${Math.round(T.falas[i] * 1000)}|${Math.round(T.falas[i] * 1000)},volume=1.6[v${i}]`).join(';');
    filtro = `${vozes};${segs.map((_, i) => `[v${i}]`).join('')}amix=inputs=${segs.length}:normalize=0[voz];[1:a]afade=t=in:d=0.3,afade=t=out:st=${(T.DUR - 1.6).toFixed(2)}:d=1.6,volume=0.30[mus];[mus][voz]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.95,apad[a]`;
  } else filtro = `[1:a]afade=t=in:d=0.3,afade=t=out:st=${(T.DUR - 1.6).toFixed(2)}:d=1.6,volume=0.8,apad[a]`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.jpg'), ...entradas,
    '-filter_complex', filtro, '-map', '0:v', '-map', '[a]', '-t', String(T.DUR),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-crf', '19', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '160k', saida]);
  if (vozDir) fs.rmSync(vozDir, { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(overflow ? 'AVISO: conteúdo passou do limite, encurte textos' : 'ok', outPath, T.DUR + 's');
})();
