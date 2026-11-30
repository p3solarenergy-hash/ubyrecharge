// Gera o vídeo: node render.js [--preview t1,t2,...]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const VARIANT = process.argv.includes('--cotista') ? 'cotista' : 'captacao';
const FPS = 30;
let DUR = 117;
let SCENES = [[0,3.6],[3.6,12.9],[12.9,24.8],[24.8,41.7],[41.7,57.9],[57.9,76.9],[76.9,99.5],[99.5,DUR]];
let TL_KEYS = [[25.0,'2026-06-08'],[31.0,'2026-08-05'],[34.2,'2026-09-25'],[39.6,'2026-11-30']];
// Versão para quem já é cotista: narração e tempos próprios.
const COT = { dur: 134,
  scenes: [[0,7.1],[7.1,19.0],[19.0,32.9],[32.9,49.9],[49.9,66.2],[66.2,86.6],[86.6,109.9],[109.9,134]],
  tl: [[33.1,'2026-06-08'],[39.0,'2026-08-05'],[42.3,'2026-09-25'],[47.6,'2026-11-30']] };
const AUDIO = VARIANT === 'cotista' ? 'narracao-cotistas.mp3' : 'narracao.mp3';
const OUT = VARIANT === 'cotista' ? 'uby-cotistas.mp4' : 'uby-historia-investidores.mp4';
if (VARIANT === 'cotista') { DUR = COT.dur; SCENES = COT.scenes; TL_KEYS = COT.tl; }
(async () => {
  const dir = __dirname;
  const html = fs.readFileSync(path.join(dir,'scenes.html'),'utf8')
    .replace('__DATA__', fs.readFileSync(path.join(dir,'data.json'),'utf8'))
    .replace('<script>', `<script>window.SCENE_TIMES=${JSON.stringify(SCENES)};window.TL_KEYS=${JSON.stringify(TL_KEYS)};window.VARIANT=${JSON.stringify(VARIANT)};</script><script>`);
  const tmp = path.join(dir,'.build.html'); fs.writeFileSync(tmp, html);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport:{width:1920,height:1080}, deviceScaleFactor:1 });
  await page.goto('file://'+tmp); await page.evaluate(()=>document.fonts.ready);
  const pv = process.argv.indexOf('--preview');
  if (pv > 0) {
    for (const t of process.argv[pv+1].split(',').map(Number)) {
      await page.evaluate(t=>window.render(t), t);
      await page.screenshot({ path: path.join(dir, `preview_${t}.png`) });
    }
  } else {
    const ff = spawn('ffmpeg', ['-y','-hide_banner','-loglevel','error','-f','image2pipe','-framerate',String(FPS),'-i','-',
      '-i', path.join(dir,AUDIO),'-af','adelay=0|0,apad','-shortest',
      '-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',
      path.join(dir,OUT)], { stdio:['pipe','inherit','inherit'] });
    const N = Math.round(DUR*FPS);
    for (let f=0; f<N; f++) {
      await page.evaluate(t=>window.render(t), f/FPS);
      const buf = await page.screenshot({ type:'jpeg', quality:92 });
      if (!ff.stdin.write(buf)) await new Promise(r=>ff.stdin.once('drain',r));
      if (f % 300 === 0) console.log(`frame ${f}/${N}`);
    }
    ff.stdin.end(); await new Promise(r=>ff.on('close',r));
  }
  await browser.close(); fs.unlinkSync(tmp);
})();
