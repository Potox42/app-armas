import base64, pathlib
from playwright.sync_api import sync_playwright
font = base64.b64encode(open('node_modules/@fontsource/exo-2/files/exo-2-latin-900-normal.woff2','rb').read()).decode()
def simbolo(c1, c2, blanco, punto):
    return f'''<defs><linearGradient id="a" gradientUnits="userSpaceOnUse" x1="30" y1="170" x2="170" y2="30"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient></defs><path d="M92.47 171.61A72 72 0 0 1 89.98 28.70" fill="none" stroke="url(#a)" stroke-width="22"/><path d="M87.20 8.90 L109.78 25.92 L92.76 48.51Z" fill="url(#a)"/><path d="M110.02 28.70A72 72 0 0 1 171.30 89.98" fill="none" stroke="{blanco}" stroke-width="22"/><path d="M107.53 171.61A72 72 0 0 0 166.76 126.97" fill="none" stroke="url(#a)" stroke-width="22"/><path d="M185.30 134.46 L174.25 108.43 L148.21 119.48Z" fill="url(#a)"/><circle cx="100" cy="100" r="34" fill="none" stroke="url(#a)" stroke-width="8"/><line x1="100" y1="46" x2="100" y2="81" stroke="{blanco}" stroke-width="8" stroke-linecap="round"/><line x1="100" y1="119" x2="100" y2="154" stroke="{blanco}" stroke-width="8" stroke-linecap="round"/><line x1="46" y1="100" x2="81" y2="100" stroke="{blanco}" stroke-width="8" stroke-linecap="round"/><line x1="119" y1="100" x2="154" y2="100" stroke="{blanco}" stroke-width="8" stroke-linecap="round"/><circle cx="100" cy="100" r="11" fill="{punto}"/>'''
V = {
 'basica': dict(fondo='#151B24', c1='#7D8A9C', c2='#D9E1EA', blanco='#F4F7FA', punto='#C9D3DE', banda='#2A3442', txt='#E3E9F0', etiqueta='BÁSICA'),
 'pro':    dict(fondo='#0B1626', c1='#C98A12', c2='#FFD86B', blanco='#F4F7FA', punto='#FFD86B', banda='#E0A526', txt='#0B1626', etiqueta='PRO'),
  'pro-azul': dict(fondo='#0B1626', c1='#1E6BFF', c2='#22D3FF', blanco='#F4F7FA', punto='#22D3FF', banda='#E0A526', txt='#0B1626', etiqueta='PRO'),
}
def svg(v):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<style>@font-face{{font-family:Exo2;src:url(data:font/woff2;base64,{font})}}</style>
<rect width="1024" height="1024" fill="{v['fondo']}"/>
<g transform="translate(212 90) scale(3)">{simbolo(v['c1'],v['c2'],v['blanco'],v['punto'])}</g>
<rect x="232" y="760" width="560" height="150" rx="75" fill="{v['banda']}"/>
<text x="512" y="868" text-anchor="middle" font-family="Exo2" font-weight="900" font-size="{110 if v['etiqueta']=='PRO' else 92}" letter-spacing="8" fill="{v['txt']}">{v['etiqueta']}</text></svg>'''
out = pathlib.Path('salida'); out.mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width':1024,'height':1024})
    for k,v in V.items():
        pg.set_content(f'<html><body style="margin:0">{svg(v)}</body></html>'); pg.wait_for_timeout(300)
        pg.screenshot(path=str(out/f'icono-{k}-1024.png'))
    # vista previa tipo pantalla de inicio
    imgs = {k: base64.b64encode(open(out/f'icono-{k}-1024.png','rb').read()).decode() for k in V}
    actual = base64.b64encode(open('/home/claude/app-armas/assets/icon.png','rb').read()).decode()
    def celda(b64, nombre): return f'<div style="text-align:center;width:200px"><img src="data:image/png;base64,{b64}" style="width:150px;height:150px;border-radius:34px;box-shadow:0 6px 20px #0008"><div style="color:#fff;font:600 22px -apple-system,Helvetica;margin-top:10px">{nombre}</div></div>'
    html = f'''<html><body style="margin:0;background:linear-gradient(160deg,#2b5876,#4e4376);display:flex;gap:40px;justify-content:center;align-items:center;height:360px;font-family:Helvetica">
{celda(imgs['basica'],'T360 Básica')}{celda(imgs['pro'],'Pro · opción A')}{celda(imgs['pro-azul'],'Pro · opción B')}</body></html>'''
    pg.set_viewport_size({'width':800,'height':360}); pg.set_content(html); pg.wait_for_timeout(300)
    pg.screenshot(path=str(out/'vista-previa-iconos.png'))
    b.close()
print('ok')
