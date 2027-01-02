'''Fotografa as telas da cópia de exemplo (rode montar.py e sirva /tmp/uby-revisao na porta 8123).
Uso: python3 fotografar.py <prefixo> <largura> [light] [r=comando,uso,...]. Largura 1440 = computador, 390 = celular.'''
import sys,asyncio,re
from playwright.async_api import async_playwright
R="comando,resumo,unidades,unidades/malassise/UBY%20RECHARGE%20-%20POSTO%20ROBERT%20KOCH,uso,comparar,locais,precos,clientes,clube,financeiro,parametros,p3,analisadores,mercado,tarefas,obras,modelo,engenharia,lancamentos,relatorios,avisos,seguros,auditoria,configuracao".split(',')
async def main():
    pre=sys.argv[1]; w=int(sys.argv[2]); light='light' in sys.argv
    rs=[a[2:] for a in sys.argv if a.startswith('r=')]; rs=rs[0].split(',') if rs else R
    async with async_playwright() as p:
        b=await p.chromium.launch(); c=await b.new_context(viewport={'width':w,'height':900},is_mobile=w<800,has_touch=w<800,timezone_id='America/Sao_Paulo',locale='pt-BR')
        if light: await c.add_init_script("localStorage.setItem('nova:uby-theme-v1','light')")
        pg=await c.new_page(); cur=['']
        pg.on('pageerror',lambda e:print('ERR',cur[0],str(e)[:200]))
        await pg.goto('http://localhost:8123/index.html'); await pg.wait_for_timeout(8000)
        for r in rs:
            cur[0]=r; await pg.evaluate(f"location.hash='#/{r}'"); await pg.wait_for_timeout(2500)
            i=await pg.evaluate("({h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth,t:document.querySelector('#pageTitle,.topbar h1,.topbar strong')?.textContent,c:UBY.state.charts.map(c=>c.canvas.id),hash:location.hash})")
            n=re.sub(r'\W+','_',r)[:24]; print(n,i); await pg.screenshot(path=f'{pre}-{n}.png',full_page=True)
        await b.close()
asyncio.run(main())
