// Gera o vídeo: node render.js [--preview t1,t2,...]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const FPS = 30, DUR = 117;
const SCENES = [[0,3.6],[3.6,12.9],[12.9,24.8],[24.8,41.7],[41.7,57.9],[57.9,76.9],[76.9,99.5],[99.5,DUR]];
const TL_KEYS = [[25.0,'2026-06-08'],[31.0,'2026-08-05'],[34.2,'2026-09-25'],[39.6,'2026-11-30']];
(async () => {
  const dir = __dirname;
  const html = fs.readFileSync(path.join(dir,'scenes.html'),'utf8')
    .replace('__DATA__', fs.readFileSync(path.join(dir,'data.json'),'utf8'))
    .replace('<script>', `<script>window.SCENE_TIMES=${JSON.stringify(SCENES)};window.TL_KEYS=${JSON.stringify(TL_KEYS)};</script><script>`);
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
      '-i', path.join(dir,'narracao.mp3'),'-af','adelay=0|0,apad','-shortest',
      '-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',
      path.join(dir,'uby-historia-investidores.mp4')], { stdio:['pipe','inherit','inherit'] });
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
