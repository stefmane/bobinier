# Génère les icônes Android et l'écran de démarrage à partir du logo (rendu par Chromium).
import asyncio, os
from PIL import Image
from playwright.async_api import async_playwright
R='android/app/src/main/res'
MARQUE='''<g fill="none" stroke="#fbfaf7" stroke-width="8"><circle cx="35" cy="37" r="14" stroke-opacity=".28"/><path d="M35 23 A14 14 0 1 1 21.7 41.3"/></g><rect x="15" y="9" width="8" height="40" rx="4" fill="#fbfaf7"/><circle cx="35" cy="37" r="3.2" fill="#fbfaf7"/>'''
def svg_carre(fond=True,arrondi=14):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'+(f'<rect width="64" height="64" rx="{arrondi}" fill="#0f6b63"/>' if fond else '')+MARQUE+'</svg>'
def svg_rond(): return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="#0f6b63"/><g transform="translate(3.2 2.4) scale(.9)">'+MARQUE+'</g></svg>'
def svg_avant():   # icône adaptative : 108 unités, zone sûre 66 au centre
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><g transform="translate(22 21) scale(1.0)">'+MARQUE+'</g></svg>'
async def rendre(pg,svg,taille,chemin,fond='transparent'):
    await pg.set_viewport_size({'width':taille,'height':taille})
    await pg.set_content(f'<html><body style="margin:0;background:{fond}">{svg.replace("<svg ",f"<svg width={taille} height={taille} ")}</body></html>')
    await pg.screenshot(path=chemin,omit_background=(fond=='transparent'))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page()
        for d,s in {'mdpi':48,'hdpi':72,'xhdpi':96,'xxhdpi':144,'xxxhdpi':192}.items():
            await rendre(pg,svg_carre(),s,f'{R}/mipmap-{d}/ic_launcher.png')
            await rendre(pg,svg_rond(),s,f'{R}/mipmap-{d}/ic_launcher_round.png')
            await rendre(pg,svg_avant(),int(s*108/48),f'{R}/mipmap-{d}/ic_launcher_foreground.png')
        await rendre(pg,svg_carre(),512,'store-icon-512.png')
        # écran de démarrage : logo centré sur fond papier, aux tailles existantes
        logo='/tmp/logo_splash.png'; await rendre(pg,svg_carre(),400,logo)
        await b.close()
    lg=Image.open(logo).convert('RGBA')
    for racine,_,fichiers in os.walk(R):
        for f in fichiers:
            if f=='splash.png':
                c=os.path.join(racine,f); w,h=Image.open(c).size
                im=Image.new('RGBA',(w,h),'#fbfaf7'); t=int(min(w,h)*0.28); l=lg.resize((t,t),Image.LANCZOS)
                im.paste(l,((w-t)//2,(h-t)//2),l); im.convert('RGB').save(c)
asyncio.run(main())
