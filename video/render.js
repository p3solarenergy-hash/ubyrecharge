// Gera o vídeo: node render.js [--preview t1,t2,...]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const VARIANT = process.argv.includes('--cotista') ? 'cotista' : 'captacao';
const FPS = 30;
let DUR = 135;
let SCENES = [[0, 3.6], [3.6, 11.3], [11.3, 20.05], [20.05, 43.15], [43.15, 57.25], [57.25, 69.05], [69.05, 74.89], [74.89, 104.99],[104.99,DUR]];
let TL_KEYS = [[45.35, '2026-06-08'], [47.65, '2026-08-05'], [50.35, '2026-09-25'], [55.05, '2026-11-30']];
// Versão para quem já é cotista: narração e tempos próprios.
const COT = { dur: 149,
  scenes: [[0, 7.2], [7.2, 15.2], [15.2, 29.0], [29.0, 52.0], [52.0, 66.2], [66.2, 78.0], [78.0, 83.86], [83.86, 114.26], [114.26, 149]],
  tl: [[54.3, '2026-06-08'], [56.6, '2026-08-05'], [59.2, '2026-09-25'], [64.0, '2026-11-30']] };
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
