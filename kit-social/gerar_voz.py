#!/usr/bin/env python3
"""Locução em português do Brasil para os Reels Uby (Kokoro, offline, sem direitos autorais).
Uso: python3 gerar_voz.py post.json <pasta_saida> [voz]   -> saida/voz.wav + saida/segs.json
Segmentos: gancho (chamada+título+subtítulo), 1 por bloco de dados, fechamento. Campo opcional "locucao" no JSON:
{"gancho":"...","dados":["...","..."],"fechamento":"..."} substitui o texto automático."""
import sys, os, json, re, urllib.request
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
BASE='https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'
CACHE=os.environ.get('KOKORO_CACHE','/tmp/kokoro')
os.makedirs(CACHE,exist_ok=True)
for f in ('kokoro-v1.0.onnx','voices-v1.0.bin'):
    if not os.path.exists(f'{CACHE}/{f}'): urllib.request.urlretrieve(BASE+f,f'{CACHE}/{f}')
PRON=[('BYD','bê i dê'),('Dolphin','Dólfin'),('K.Lume','cá lume'),('@uby.recharge','arroba úbi ponto ritchárdji'),('Uby Recharge','Úbi Ritchárdji'),('UBY','Úbi'),('Uby','Úbi'),('uby','úbi'),('Recharge','Ritchárdji'),('WhatsApp','Uatsápi'),(' DC',' dê cê'),(' AC',' á cê'),(' EV',' é vê'),('kWh','quilowatt-hora'),('kW','quilowatts')]
def fala(t):
    for a,b in PRON: t=t.replace(a,b)
    return re.sub(r'\s+',' ',t).strip()
def sentenca(s):
    s=s.strip(); return s if s[-1:] in '.!?…' else s+'.'
def cap(s): s=s.strip().lower(); return s[:1].upper()+s[1:]
p=json.load(open(sys.argv[1])); out=sys.argv[2]; voz=sys.argv[3] if len(sys.argv)>3 else p.get('voz','pm_alex')
os.makedirs(out,exist_ok=True)
L=p.get('locucao',{})
gancho=L.get('gancho') or ' '.join(filter(None,[sentenca(cap(p['chamada'])) if p.get('chamada') else '', sentenca(' '.join(p['titulo']))]))
dados=L.get('dados') or [sentenca(d['texto']) for d in p.get('dados',[])[:4]]
fecha=L.get('fechamento') or ('Úbi Ritchárdji. '+sentenca(p.get('cta','Fale com a Úbi, link na bio')))
segs=[{'tipo':'gancho','texto':gancho}]+[{'tipo':'dado','texto':t} for t in dados]+[{'tipo':'fecho','texto':fecha}]
PROPRIA=os.environ.get('VOZ_PROPRIA')  # pasta com gravações do próprio dono: seg0.*, seg1.*, ... (qualquer formato que o ffmpeg leia)
if not PROPRIA and not os.environ.get('PERMITIR_KOKORO'):
    sys.exit('ERRO: sem áudio ElevenLabs (VOZ_PROPRIA não definido). Gere a locução no ElevenLabs (voz Eric, eleven_v4), divida em seg0..segN e rode com VOZ_PROPRIA=pasta. O Kokoro foi aposentado; só roda com PERMITIR_KOKORO=1.')
k=None if PROPRIA else Kokoro(f'{CACHE}/kokoro-v1.0.onnx',f'{CACHE}/voices-v1.0.bin')
def estilo(v):
    # mistura de vozes: "pm_alex:0.6,pm_santa:0.4" deixa o timbre menos robótico
    if k is None or ':' not in v: return v
    tot=None
    for parte in v.split(','):
        n,pe=parte.split(':'); s=k.get_voice_style(n.strip())*float(pe)
        tot=s if tot is None else tot+s
    return tot
VOZ=estilo(voz)
VEL={'gancho':1.06,'dado':1.02,'fecho':1.0}
def masteriza(path,sr):
    # EQ de locução + compressão + de-esser + leve ambiência (sai mais "gravado em estúdio" e menos sintético)
    tmp=path+'.m.wav'
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',path,'-af','aresample=48000,highpass=f=75,equalizer=f=180:t=q:w=1:g=2,equalizer=f=350:t=q:w=1.2:g=-2.5,equalizer=f=3200:t=q:w=1:g=2.5,equalizer=f=9000:t=h:w=1:g=1.5,deesser=i=0.35,acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=3,aecho=0.85:0.5:28|46:0.08|0.05,alimiter=limit=0.89',tmp],check=True)
    os.replace(tmp,path)
def visemas(a,sr):
    # por quadro (30 fps): 0 boca fechada, 1 meia, 2 aberta, 3 redonda (o/u) -- energia + timbre (centroide espectral)
    hop=sr/30; n=int(len(a)/hop); rms=[];cen=[]
    for j in range(n):
        f=a[int(j*hop):int((j+1)*hop)]
        rms.append(float(np.sqrt(np.mean(f**2))) if len(f) else 0.0)
        if len(f)>32:
            sp=np.abs(np.fft.rfft(f*np.hanning(len(f)))); fr=np.fft.rfftfreq(len(f),1/sr)
            b=(fr>150)&(fr<4000); cen.append(float((sp[b]*fr[b]).sum()/(sp[b].sum()+1e-9)))
        else: cen.append(0.0)
    mx=max(rms) or 1; e=[r/mx for r in rms]
    # suaviza (ataque rápido, soltura mais lenta) como uma boca real
    sm=[];v=0
    for x in e: v=x if x>v else v*0.55+x*0.45; sm.append(v)
    vis=[]
    for x,c in zip(sm,cen):
        if x<0.16: vis.append(0)
        elif x>0.25 and c<640: vis.append(3)
        elif x<0.68: vis.append(1)
        else: vis.append(2)
    # segura cada forma pelo menos 2 quadros (evita tremedeira)
    for j in range(1,len(vis)-1):
        if vis[j]!=vis[j-1] and vis[j]!=vis[j+1]: vis[j]=vis[j-1]
    return vis
SR=24000; res=[]
import glob, subprocess
for i,s in enumerate(segs):
    if PROPRIA:
        fs=sorted(glob.glob(f'{PROPRIA}/seg{i}.*'))
        if not fs: sys.exit(f'falta gravação seg{i}.* em {PROPRIA}: "{s["texto"]}"')
        subprocess.run(['ffmpeg','-y','-loglevel','error','-i',fs[0],'-ar','44100','-ac','1','-af','silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=1:stop_threshold=-45dB:stop_duration=0.4',f'{out}/_p{i}.wav'],check=True)
        a,sr=sf.read(f'{out}/_p{i}.wav',dtype='float32'); sf.write(f'{out}/seg{i}.wav',a,sr)
    else:
      a,sr=k.create(fala(s['texto']),voice=VOZ,speed=float(p.get('velocidade',1.0))*VEL.get(s['tipo'],1.02),lang='pt-br')
    a=np.trim_zeros(a.astype(np.float32),'fb'); sf.write(f'{out}/seg{i}.wav',a,sr)
    if os.environ.get('SEM_MASTER')!='1':
        masteriza(f'{out}/seg{i}.wav',sr); a,sr=sf.read(f'{out}/seg{i}.wav',dtype='float32')
        if a.ndim>1: a=a.mean(1)
    hop=sr/30; env=[float(np.sqrt(np.mean(a[int(j*hop):int((j+1)*hop)]**2))) for j in range(int(len(a)/hop))]; mx=max(env) or 1
    env=[round(e/mx,2) for e in env]
    res.append({'env':env,'vis':visemas(a,sr),'tipo':s['tipo'],'texto':s['texto'].replace('Úbi','Uby').replace('Ritchárdji','Recharge'),'arquivo':f'seg{i}.wav','dur':len(a)/sr,'sr':sr})
json.dump(res,open(f'{out}/segs.json','w'),ensure_ascii=False,indent=1)
print('ok',[round(r['dur'],2) for r in res])
