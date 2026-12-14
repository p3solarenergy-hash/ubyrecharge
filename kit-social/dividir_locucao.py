#!/usr/bin/env python3
"""Divide uma locucao (mp3/wav) em N blocos pelos N-1 silencios mais longos.
Uso: python3 dividir_locucao.py locucao.mp3 N pasta  -> pasta/seg0.wav ... seg{N-1}.wav"""
import sys, os, re, subprocess
src, n, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
os.makedirs(out, exist_ok=True)
r = subprocess.run(['ffmpeg','-hide_banner','-i',src,'-af','silencedetect=noise=-40dB:d=0.25','-f','null','-'],capture_output=True,text=True).stderr
ini = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', r)]
fim = [float(x) for x in re.findall(r'silence_end: ([\d.]+)', r)]
dur = float(re.search(r'Duration: (\d+):(\d+):([\d.]+)', r).groups()[2]) + 60*int(re.search(r'Duration: (\d+):(\d+)', r).group(2))
sil = [(e-s, (s+e)/2) for s, e in zip(ini, fim) if s > 0.3 and e < dur-0.3]
if len(sil) < n-1: sys.exit(f'so achei {len(sil)} pausas, preciso de {n-1}: gere a locucao com pausas mais claras entre os blocos')
cortes = sorted(m for _, m in sorted(sil, reverse=True)[:n-1])
pts = [0] + cortes + [dur]
for i in range(n):
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',src,'-ss',f'{pts[i]:.3f}','-to',f'{pts[i+1]:.3f}','-ar','44100','-ac','1',f'{out}/seg{i}.wav'],check=True)
print('ok', [round(pts[i+1]-pts[i],2) for i in range(n)])
