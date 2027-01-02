'''Monta uma cópia da plataforma com dados de exemplo (nunca os reais) em /tmp/uby-revisao, para fotografar as telas.
Antes: npm i --prefix /tmp/uby-dep chart.js@4.4.1. Uso: python3 scripts/revisao-visual/montar.py'''
import shutil,os,re
R=os.path.abspath(os.path.join(os.path.dirname(__file__),'../..'))
S=R+'/docs/nova';B='/tmp/uby-revisao'
shutil.rmtree(B,ignore_errors=True);os.makedirs(B)
shutil.copytree(S+'/app',B+'/app');shutil.copytree(S+'/assets',B+'/assets')
shutil.copy(R+'/scripts/revisao-visual/dados-exemplo.js',B+'/demo-data.js')
shutil.copy('/tmp/uby-dep/node_modules/chart.js/dist/chart.umd.js',B+'/chart.js')
h=open(S+'/index.html').read()
h=h.replace('<script src="app/storage-ns.js?v=3"></script>','<script src="app/storage-ns.js?v=3"></script>\n<script src="demo-data.js"></script>')
h=h.replace('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>','')
h=h.replace('https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js','chart.js')
open(B+'/index.html','w').write(h)
p=B+'/app/mobile.js';t=open(p).read();t=re.sub(r'if \("serviceWorker".*\n','\n',t);open(p,'w').write(t)

p=B+'/app/core/dados-fixos.js';t=open(p).read();t=re.sub(r'const prospects = \[.*?\n  \];','const prospects = [];',t,flags=re.S);t=re.sub(r'const recentFiles = \[.*?\n  \];','const recentFiles = [];',t,flags=re.S);t=re.sub(r'(obraSheetUrl|link): "https[^"]*"',r'\1: ""',t);t=re.sub(r'"https://docs.google.com[^"]*"','""',t);open(p,'w').write(t)
open(B+'/app/core/config-supabase.js','w').write('window.UBY_SUPABASE_CONFIG = { enabled: true, url: "https://exemplo.invalid", anonKey: "exemplo" };\n')
for f in ('clube','drive'):
    q=B+f'/app/core/config-{f}.js';t=open(q).read();t=re.sub(r'(["\'])(https?://[^"\']*|[A-Za-z0-9_-]{25,}[^"\']*)\1','""',t);open(q,'w').write(t)
h=open(B+'/index.html').read()
h=re.sub(r'    // Sem sessao, vai direto.*?\}\)\(\);\n','',h,flags=re.S)
h=re.sub(r'  <script src="app/push.js[^\n]*\n','',h); h=h.replace('  <link rel="manifest" href="manifest.webmanifest">\n','')
h=h.replace('<title>UBY Recharge — Plataforma</title>','<title>UBY Recharge, novo visual</title>\n  <meta name="claude:search" content="Protótipo navegável do novo visual em vidro da plataforma UBY Recharge, com dados de exemplo. Mostra o painel da rede de carregadores, unidades, clientes, financeiro e obras, com gráficos animados, tema escuro e menu em cápsula no celular.">')
h=h.replace('<body>','<body>\n<style>.ex-faixa{position:fixed;z-index:70;top:0;left:50%;transform:translateX(-50%);padding:3px 14px 4px;border-radius:0 0 12px 12px;background:#FFD600;color:#0A1628;font:700 11.5px Inter,sans-serif;white-space:nowrap;pointer-events:none}@media(max-width:860px){.topbar.topbar{padding-top:22px}}</style><div class="ex-faixa">Protótipo com dados de exemplo</div>',1)
h=h.replace('UBY.start();','UBY.start(); document.getElementById("logoutButton").onclick = function () { UBY.toast("No protótipo não há login."); };')
open(B+'/index.html','w').write(h)
p=B+'/app/shell.js';t=open(p).read();t=t.replace('Dados reais ·','Dados de exemplo ·');open(p,'w').write(t)
# a guarda de sessão não faz sentido no protótipo
import glob
for f in glob.glob(B+'/app/**/*.js',recursive=True):
    t=open(f).read()
    u=re.sub(r'https://docs\.google\.com/[^"\'`\s]*','',t)
    if u!=t: open(f,'w').write(u)

p=B+'/app/shell.js';t=open(p).read();open(p,'w').write(t)
open(B+'/app/core/config-clube.js','w').write('window.UBY_CLUBE_FORM_ENDPOINT = "";\n')
open(B+'/app/core/config-drive.js','w').write('window.UBY_DRIVE_CONFIG = { APPS_SCRIPT_URL: "", OBRAS_ROOT_FOLDER_ID: "", PROSPECTION_SPREADSHEET_ID: "", PROSPECTION_SHEET_NAME: "", KNOWN_OBRA_FOLDERS: {} };\n')

for f in glob.glob(B+'/app/**/*.js',recursive=True):
    t=open(f).read(); u=re.sub(r"(CLUB_FORM_SHEET_ID = ')[^']+",r'\1',t)
    if u!=t: open(f,'w').write(u)
