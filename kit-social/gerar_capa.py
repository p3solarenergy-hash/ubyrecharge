#!/usr/bin/env python3
"""Capa de Reels Uby Recharge (1080x1920) — mesma identidade dos Reels (foto tingida, verde neon, UBY fantasma).
Uso: python3 gerar_capa.py <post.json> <saida.png>
Usa os campos do JSON do post: chamada, titulo[], destaque, foto, foto_pos.
Zona segura: conteúdo entre y=300 e y=1620 e x=90..990 (o grid do Instagram corta 3:4 no centro)."""
import json, sys, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance, ImageChops

W, H = 1080, 1920
VERDE = (0, 255, 133)
BG = (5, 13, 10)
BASE = os.path.dirname(os.path.abspath(__file__))
PASTA_JSON = BASE
FONT = '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf'


def f(size):
    return ImageFont.truetype(FONT, size)


def cover_fit(img, pos):
    px, py = 0.5, 0.5
    if pos:
        parts = pos.replace('%', '').split()
        try:
            px = float(parts[0]) / 100
            py = float(parts[1]) / 100 if len(parts) > 1 else 0.5
        except ValueError:
            pass
    s = max(W / img.width, H / img.height)
    img = img.resize((int(img.width * s) + 1, int(img.height * s) + 1), Image.LANCZOS)
    x = int((img.width - W) * px)
    y = int((img.height - H) * py)
    return img.crop((x, y, x + W, y + H))


def gradient(h, a0, a1, rgb=BG):
    g = Image.new('L', (1, h))
    for y in range(h):
        g.putpixel((0, y), int(a0 + (a1 - a0) * y / max(h - 1, 1)))
    return g.resize((W, h))


def montar(p, saida):
    cand = [p['foto']] if os.path.isabs(p['foto']) else [os.path.join(BASE, p['foto']), os.path.join(PASTA_JSON, os.path.basename(p['foto']))]
    caminho = next((c for c in cand if os.path.exists(c)), cand[0])
    foto = Image.open(caminho).convert('RGB')
    img = cover_fit(foto, p.get('foto_pos'))
    # tratamento igual ao do Reels: dessaturar, contraste, tinta verde-escura
    img = ImageEnhance.Color(img).enhance(0.55)
    img = ImageEnhance.Contrast(img).enhance(1.15)
    img = ImageEnhance.Brightness(img).enhance(0.8)
    tint = Image.new('RGB', (W, H), (15, 61, 58))
    img = Image.blend(img, ImageChops.multiply(img, tint.point(lambda v: min(255, v * 3))), 0.35)

    base = img.convert('RGBA')
    # escurecimento: topo leve, base forte onde fica o título
    sombra = Image.new('RGBA', (W, H), BG + (0,))
    a = Image.new('L', (W, H), 0)
    a.paste(gradient(700, 190, 40), (0, 0))
    a.paste(Image.new('L', (W, 420), 40), (0, 700))
    a.paste(gradient(800, 40, 238), (0, 1120))
    sombra.putalpha(a)
    base = Image.alpha_composite(base, sombra)

    # brilho verde no canto inferior direito
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((380, 1250, 1500, 2370), fill=VERDE + (70,))
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    base = Image.alpha_composite(base, glow)

    # "UBY" fantasma
    ghost = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ghost).text((-60, 640), 'UBY', font=f(820), fill=VERDE + (14,))
    base = Image.alpha_composite(base, ghost)

    d = ImageDraw.Draw(base)

    # logo no topo da zona segura
    logo = Image.open(os.path.join(BASE, 'assets/logo_dark.png')).convert('RGBA')
    lw = 360
    logo = logo.resize((lw, int(logo.height * lw / logo.width)), Image.LANCZOS)
    base.alpha_composite(logo, (90, 310))

    # título: maior fonte que cabe em 900 px, linhas em caixa alta
    linhas = [l.upper() for l in p['titulo']]
    dest = p.get('destaque', -1)
    tam = 150
    while tam > 70 and max(d.textlength(l, font=f(tam)) for l in linhas) > 900:
        tam -= 2
    stroke = max(2, tam // 40)
    lh = int(tam * 1.02)
    bloco = lh * len(linhas)
    fundo = 1560                      # base do título (dentro da zona segura)
    topo = fundo - bloco
    y = topo
    for i, l in enumerate(linhas):
        cor = VERDE if i == dest else (255, 255, 255)
        d.text((90, y), l, font=f(tam), fill=cor, stroke_width=stroke, stroke_fill=cor)
        y += lh

    # chamada (pill verde) acima do título
    chamada = (p.get('chamada') or 'UBY RECHARGE').upper()
    fc = f(38)
    tw = d.textlength(chamada, font=fc)
    px0, py0 = 90, topo - 120
    d.rounded_rectangle((px0, py0, px0 + tw + 64, py0 + 76), radius=38, fill=VERDE)
    d.text((px0 + 32, py0 + 38), chamada, font=fc, fill=BG, anchor='lm')

    # barra de acento sob o título
    d.rounded_rectangle((90, fundo + 36, 270, fundo + 44), radius=4, fill=VERDE)

    base.convert('RGB').save(saida, quality=95)


if __name__ == '__main__':
    PASTA_JSON = os.path.dirname(os.path.abspath(sys.argv[1]))
    post = json.load(open(sys.argv[1], encoding='utf-8'))
    montar(post, sys.argv[2])
    print('ok', sys.argv[2])
