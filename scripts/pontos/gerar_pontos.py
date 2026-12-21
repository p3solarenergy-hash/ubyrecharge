#!/usr/bin/env python3
"""Gera as páginas públicas de cada ponto (docs/pontos/<slug>.html), a arte de prévia
(Open Graph 1200x630) de cada ponto e o arquivo de dados usado pelo bottom sheet de
compartilhar (docs/assets/pontos/dados.js).

Uso:  python3 scripts/pontos/gerar_pontos.py
Requer: playwright (Chrome) e Pillow. Fonte Poppins 700/800 nesta pasta (OFL).

Regras: só dados públicos e confirmados dos pontos; nenhum número interno; nenhuma tarifa
publicada enquanto o valor de cada ponto não for confirmado. Logo: recorte da arte oficial
(docs/assets/logo-uby-original.png), nunca redigitada.

A imagem de prévia leva no nome um hash do conteúdo: quando a arte muda, o nome muda e o
cache de prévia do WhatsApp/Instagram/Facebook é furado automaticamente.
"""
import hashlib, html, json, pathlib, re, urllib.parse
from playwright.sync_api import sync_playwright

RAIZ = pathlib.Path(__file__).resolve().parents[2]
DOCS = RAIZ / "docs"
AQUI = pathlib.Path(__file__).resolve().parent
SITE = "https://ubyrecharge.net.br"

PONTOS = [
    {
        "slug": "robert-koch",
        "nome": "Posto Robert Koch",
        "curto": "Robert Koch",
        "endereco": "Av. Robert Koch, 10",
        "cidade": "Londrina/PR",
        "status": "Ativo 24h",
        "chips": ["60 kW DC", "CCS2", "24h"],
        "specs": [
            ("Recarga rápida", "60 kW DC"),
            ("Conector", "CCS2 · 2 conectores"),
            ("Horário", "24 horas, todos os dias"),
        ],
        "maps": "https://maps.app.goo.gl/BziUxpxHEzAvSBHGA",
        "resumo": "Recarga rápida 60 kW DC (CCS2), 24 horas.",
        "desc": "Av. Robert Koch, 10, Londrina/PR. Recarga rápida 60 kW DC (CCS2), 24 horas. Pague pelo app SPOTT.",
    },
    {
        "slug": "central-jk",
        "nome": "Posto Central JK",
        "curto": "Central JK",
        "endereco": "Av. Juscelino Kubitschek, 1395",
        "cidade": "Londrina/PR",
        "status": "Ativo 24h",
        "chips": ["80 kW DC", "22 kW AC", "24h"],
        "specs": [
            ("Recarga rápida", "80 kW DC · CCS2 · 2 conectores"),
            ("Recarga AC", "22 kW · Tipo 2"),
            ("Horário", "24 horas, todos os dias"),
        ],
        "maps": "https://www.google.com/maps/search/?api=1&query="
        + urllib.parse.quote_plus("Posto Central, Av. Juscelino Kubitschek, 1395, Londrina - PR"),
        "resumo": "Recarga rápida 80 kW DC (CCS2) e 22 kW AC (Tipo 2), 24 horas.",
        "desc": "Av. Juscelino Kubitschek, 1395, Londrina/PR. 80 kW DC (CCS2) e 22 kW AC (Tipo 2), 24 horas. App SPOTT.",
    },
    {
        "slug": "shopping-aurora",
        "nome": "Shopping Aurora",
        "curto": "Shopping Aurora",
        "endereco": "Av. Ayrton Senna da Silva, 400 · 1º subsolo",
        "cidade": "Gleba Fazenda Palhano · Londrina/PR",
        "status": "Ativo · horário do shopping",
        "chips": ["5 × 30 kW DC", "2 × 22 kW AC", "1º subsolo"],
        "specs": [
            ("Recarga rápida", "5 carregadores DC de 30 kW · CCS2"),
            ("Recarga AC", "2 carregadores de 22 kW · Tipo 2"),
            ("Onde", "1º subsolo do estacionamento"),
            ("Horário", "Mesmo horário do shopping"),
        ],
        "maps": "https://www.google.com/maps/search/?api=1&query="
        + urllib.parse.quote_plus("Aurora Shopping, Av. Ayrton Senna da Silva, 400, Londrina - PR"),
        "resumo": "5 carregadores DC de 30 kW e 2 AC de 22 kW no 1º subsolo, no horário do shopping.",
        "desc": "Av. Ayrton Senna da Silva, 400, 1º subsolo, Londrina/PR. 5 DC de 30 kW e 2 AC de 22 kW. App SPOTT.",
    },
]

E = html.escape


def titulo(p):
    return f"{p['nome']} · Eletroposto UBY em Londrina"


def descricao(p):
    return p["desc"]


# ---------------------------------------------------------------- arte Open Graph
def arte_html(p):
    fonte = (AQUI / "poppins-800.woff2").as_uri()
    fonte7 = (AQUI / "poppins-700.woff2").as_uri()
    logo = (DOCS / "assets/logo-uby-original.png").as_uri()
    chips = "".join(f"<span>{E(c)}</span>" for c in p["chips"])
    nome_cls = "nome longo" if len(p["nome"]) > 16 else "nome"
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:P8;src:url({fonte})}}@font-face{{font-family:P7;src:url({fonte7})}}
*{{margin:0;padding:0;box-sizing:border-box}}
body{{width:1200px;height:630px;overflow:hidden;background:#06101F;color:#fff;font-family:Inter,sans-serif;position:relative}}
.glow{{position:absolute;right:-180px;top:-200px;width:760px;height:760px;background:radial-gradient(circle,rgba(0,255,133,.20),transparent 62%)}}
.glow2{{position:absolute;left:-200px;bottom:-260px;width:620px;height:620px;background:radial-gradient(circle,rgba(0,229,255,.10),transparent 65%)}}
.logo{{position:absolute;left:71px;top:62px;width:316px;height:141px}}
.pill{{position:absolute;right:72px;top:86px;display:flex;align-items:center;gap:12px;font:700 26px Inter;color:#00FF85;background:rgba(0,255,133,.12);border:2px solid rgba(0,255,133,.45);padding:12px 24px;border-radius:999px}}
.pill i{{width:14px;height:14px;border-radius:50%;background:#00FF85;box-shadow:0 0 0 6px rgba(0,255,133,.2)}}
.nome{{position:absolute;left:78px;top:236px;font:84px/1 P8;letter-spacing:-2px}}
.nome.longo{{font-size:78px}}
.end{{position:absolute;left:80px;top:342px;font:600 34px/1.25 Inter;color:#C9D3E0;display:flex;gap:14px;align-items:flex-start;max-width:1040px}}
.end svg{{flex:none;margin-top:4px}}
.chips{{position:absolute;left:78px;top:444px;display:flex;gap:16px}}
.chips span{{font:44px/1 P7;padding:18px 28px;border-radius:20px;background:#10213A;border:2px solid #253650}}
.chips span:first-child{{background:#00FF85;color:#0A1628;border-color:#00FF85}}
.url{{position:absolute;left:80px;bottom:34px;font:600 24px Inter;color:#00FF85}}
.bar{{position:absolute;left:0;right:0;bottom:0;height:8px;background:linear-gradient(90deg,#00FF85,#00E5FF)}}
</style></head><body><div class="glow"></div><div class="glow2"></div>
<img class="logo" src="{logo}">
<div class="pill"><i></i>{E(p['status'])}</div>
<div class="{nome_cls}">{E(p['nome'])}</div>
<div class="end"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" fill="none" stroke="#00FF85" stroke-width="2.4"/><circle cx="12" cy="10" r="2.6" fill="none" stroke="#00FF85" stroke-width="2.4"/></svg><span>{E(p['endereco'])}<br>{E(p['cidade'])}</span></div>
<div class="chips">{chips}</div>
<div class="url">ubyrecharge.net.br/pontos/{p['slug']}</div><div class="bar"></div>
</body></html>"""


def gerar_artes():
    destino = DOCS / "assets/og"
    destino.mkdir(parents=True, exist_ok=True)
    nomes = {}
    with sync_playwright() as pw:
        nav = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--allow-file-access-from-files"])
        pg = nav.new_page(viewport={"width": 1200, "height": 630})
        tmp = AQUI / "_arte.html"
        for p in PONTOS:
            tmp.write_text(arte_html(p), encoding="utf-8")
            pg.goto(tmp.as_uri())
            pg.evaluate("document.fonts.ready")
            pg.wait_for_timeout(150)
            img = pg.screenshot(type="jpeg", quality=90)
            h = hashlib.sha256(img).hexdigest()[:10]
            nome = f"og-{p['slug']}-{h}.jpg"
            for velho in destino.glob(f"og-{p['slug']}-*.jpg"):
                if velho.name != nome:
                    velho.unlink()
            (destino / nome).write_bytes(img)
            nomes[p["slug"]] = nome
        tmp.unlink()
        nav.close()
    return nomes


# ---------------------------------------------------------------- página do ponto
ICONES = """<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<symbol id="pin" viewBox="0 0 24 24"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/></symbol>
<symbol id="bolt" viewBox="0 0 24 24"><path d="M14 1 4 14h7l-2 9 11-14h-7z" fill="currentColor"/></symbol>
<symbol id="arrow" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="share" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></g></symbol>
</defs></svg>"""

HEAD_COMUM = """<meta name="theme-color" content="#0A1628">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 88 88'%3E%3Crect width='88' height='88' rx='17' fill='%2300FF85'/%3E%3Cpath d='M53 8 45.5 38.5 62 39.5 34 79.5 41.5 49 24.5 49Z' fill='%230A1628'/%3E%3C/svg%3E">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Poppins:wght@600;700;800&display=swap" rel="stylesheet">"""


def pagina(p, og, versao):
    url = f"{SITE}/pontos/{p['slug']}"
    img = f"{SITE}/assets/og/{og}"
    specs = "".join(
        f'<div class="pt-spec"><span>{E(k)}</span><b>{E(v)}</b></div>' for k, v in p["specs"]
    )
    outros = "".join(
        f'<a class="pt-outro" href="/pontos/{o["slug"]}"><svg><use href="#bolt"/></svg><span><b>{E(o["nome"])}</b><span>{E(" · ".join(o["chips"][:2]))}</span></span><svg class="arr"><use href="#arrow"/></svg></a>'
        for o in PONTOS if o is not p
    )
    ld = {
        "@context": "https://schema.org", "@type": "Place", "name": f"UBY Recharge · {p['nome']}",
        "url": url, "image": img,
        "address": {"@type": "PostalAddress", "streetAddress": p["endereco"].split(" · ")[0],
                    "addressLocality": "Londrina", "addressRegion": "PR", "addressCountry": "BR"},
    }
    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>{E(titulo(p))}</title>
<meta name="description" content="{E(descricao(p))}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="place">
<meta property="og:site_name" content="UBY Recharge">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="{E(titulo(p))}">
<meta property="og:description" content="{E(descricao(p))}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{img}">
<meta property="og:image:secure_url" content="{img}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{E(p['nome'])} · {E(p['endereco'])}, {E(p['cidade'])} · {E(' · '.join(p['chips']))}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{E(titulo(p))}">
<meta name="twitter:description" content="{E(descricao(p))}">
<meta name="twitter:image" content="{img}">
{HEAD_COMUM}
<link rel="stylesheet" href="/assets/pontos/ponto.css?v={versao}">
<link rel="stylesheet" href="/assets/pontos/compartilhar.css?v={versao}">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
</head>
<body class="pt-page">
{ICONES}
<header class="pt-nav"><div class="pt-wrap">
  <a href="/" class="pt-logo" aria-label="UBY Recharge — início"><img src="/assets/logo-uby-original.png" alt="UBY Recharge" width="126" height="56"></a>
  <a href="/#pontos" class="pt-voltar">Todos os pontos</a>
</div></header>

<main class="pt-wrap">
  <article class="pt-card pt-chegou" id="ponto" data-ponto="{p['slug']}">
    <span class="pt-pill"><i></i>{E(p['status'])}</span>
    <h1>{E(p['nome'])}</h1>
    <p class="pt-end"><svg><use href="#pin"/></svg><span>{E(p['endereco'])}<br>{E(p['cidade'])}</span></p>
    <div class="pt-specs">{specs}</div>
    <div class="pt-acoes">
      <a class="pt-btn pt-btn-volt" href="{E(p['maps'])}" target="_blank" rel="noopener"><svg><use href="#pin"/></svg>Como chegar</a>
      <button type="button" class="pt-btn pt-btn-ghost" data-compartilhar="{p['slug']}"><svg><use href="#share"/></svg>Compartilhar</button>
    </div>
  </article>

  <section class="pt-sec pt-rv" aria-labelledby="como">
    <h2 id="como">Como carregar pelo SPOTT</h2>
    <ol class="pt-passos">
      <li><i>1</i><span><b>Baixe o app SPOTT</b><span>Grátis para iPhone e Android. Os pontos UBY aparecem no mapa do app.</span></span></li>
      <li><i>2</i><span><b>Estacione na vaga da UBY</b><span>Conecte o cabo no carro.</span></span></li>
      <li><i>3</i><span><b>Leia o QR Code da estação</b><span>Inicie a recarga, acompanhe pelo celular e pague com Pix ou cartão.</span></span></li>
    </ol>
    <div class="pt-lojas">
      <a class="pt-btn pt-btn-ghost" href="https://apps.apple.com/br/app/spott-ev-charging/id1574424820" target="_blank" rel="noopener">SPOTT na App Store</a>
      <a class="pt-btn pt-btn-ghost" href="https://play.google.com/store/apps/details?id=eco.spott.spottapp" target="_blank" rel="noopener">SPOTT no Google Play</a>
    </div>
  </section>

  <section class="pt-sec pt-rv" aria-labelledby="outros">
    <h2 id="outros">Outros pontos UBY em Londrina</h2>
    <div class="pt-outros">{outros}</div>
  </section>
</main>

<footer class="pt-foot"><div class="pt-wrap"><a href="/">ubyrecharge.net.br</a> · <a href="https://www.instagram.com/uby.recharge" target="_blank" rel="noopener">@uby.recharge</a></div></footer>

<script src="/assets/pontos/dados.js?v={versao}"></script>
<script src="/assets/pontos/compartilhar.js?v={versao}" defer></script>
</body>
</html>
"""


def main():
    og = gerar_artes()
    dados = {
        p["slug"]: {
            "nome": p["nome"], "endereco": p["endereco"], "cidade": p["cidade"],
            "chips": p["chips"], "titulo": titulo(p), "descricao": descricao(p),
            "url": f"{SITE}/pontos/{p['slug']}", "imagem": f"/assets/og/{og[p['slug']]}",
        }
        for p in PONTOS
    }
    blob = json.dumps(dados, ensure_ascii=False, indent=1)
    versao = hashlib.sha256(
        (blob + "".join((DOCS / "assets/pontos" / f).read_text() for f in
                        ("ponto.css", "compartilhar.css", "compartilhar.js"))).encode()
    ).hexdigest()[:8]
    (DOCS / "assets/pontos/dados.js").write_text(
        "/* Gerado por scripts/pontos/gerar_pontos.py — não editar à mão. */\n"
        f"window.UBY_PONTOS = {blob};\n", encoding="utf-8")
    for p in PONTOS:
        (DOCS / "pontos" / f"{p['slug']}.html").write_text(pagina(p, og[p["slug"]], versao), encoding="utf-8")

    # versão dos assets na home
    idx = DOCS / "index.html"
    t = idx.read_text(encoding="utf-8")
    t2 = re.sub(r"(/assets/pontos/(?:compartilhar\.css|compartilhar\.js|dados\.js))\?v=[0-9a-f]+", rf"\1?v={versao}", t)
    if t2 != t:
        idx.write_text(t2, encoding="utf-8")

    # sitemap
    sm = DOCS / "sitemap.xml"
    s = sm.read_text(encoding="utf-8")
    for p in PONTOS:
        loc = f"{SITE}/pontos/{p['slug']}"
        if loc not in s:
            s = s.replace("</urlset>", f"  <url><loc>{loc}</loc><lastmod>2026-12-20</lastmod><priority>0.9</priority></url>\n</urlset>")
    sm.write_text(s, encoding="utf-8")
    print("artes:", og, "versão:", versao)


if __name__ == "__main__":
    main()
