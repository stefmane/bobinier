# Test de la version téléphone (www/) dans Chromium, écran de téléphone, sans serveur Bobinier.
import asyncio, os, subprocess, sys, time, tempfile, json
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT=7990; BASE=f'http://127.0.0.1:{PORT}/'
res=[]
def cas(c,ok,d=''): res.append(ok); print(('OK    ' if ok else 'ÉCHEC ')+c+(' — '+d if d else ''))
async def main():
    srv=subprocess.Popen([sys.executable,'-m','http.server',str(PORT)],cwd=os.path.join(ROOT,'www'),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.8)
    try:
        async with async_playwright() as p:
            b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True,accept_downloads=True)
            pg=await ctx.new_page(); err=[]; pg.on('pageerror',lambda e:err.append(str(e))); pg.on('console',lambda m:err.append(m.text) if m.type=='error' else None)
            await pg.goto(BASE); await pg.wait_for_selector('.slot')
            cas('APP-1 démarre sans serveur, pastille « Sur ce téléphone »',(await pg.inner_text('#pill')).strip()=='Sur ce téléphone',await pg.inner_text('#pill'))
            await pg.get_by_role('button',name="Essayer avec des bobines d'exemple").click(); await pg.wait_for_timeout(500)
            n=await pg.locator('#lib .row').count(); cas('APP-2 bobines d’exemple chargées',n==7,str(n))
            await pg.screenshot(path='/home/claude/out/app_tel_1.png')
            # impression avec .3mf
            await pg.get_by_role('button',name='Saisir une impression').click(); await pg.set_input_files('#p3','/tmp/boule.gcode.3mf'); await pg.wait_for_timeout(400)
            v=await pg.input_value('#pA1'); cas('APP-3 le .3mf remplit les grammes',v=='30.6',v)
            await pg.locator('#dlg').get_by_role('button',name='Décompter').click(); await pg.wait_for_timeout(500)
            t=await pg.locator('.slot[data-k="A1"]').inner_text(); cas('APP-4 décompte appliqué (388 − 30,6 = 357)','357' in t,t.replace('\n',' '))
            # persistance après fermeture / réouverture
            await pg.wait_for_timeout(500); await pg.reload(); await pg.wait_for_selector('.slot'); await pg.wait_for_timeout(500)
            t=await pg.locator('.slot[data-k="A1"]').inner_text(); cas('APP-5 données conservées après réouverture','357' in t,t.replace('\n',' '))
            # nouveau filament + bobine
            await pg.get_by_role('button',name='Catalogue').click(); await pg.get_by_role('button',name='Nouveau filament').click()
            d=pg.locator('#dlg'); await d.get_by_label('Marque').fill('Elegoo'); await d.get_by_label('Nom').fill('PLA Rouge'); await d.get_by_role('button',name='Créer').click(); await pg.wait_for_timeout(300)
            await pg.get_by_role('button',name='Ajouter une bobine').click(); await d.get_by_label('Filament',exact=True).select_option(label='Elegoo PLA Rouge · PLA'); await d.get_by_role('button',name='Ajouter',exact=True).click(); await pg.wait_for_timeout(400)
            cas('APP-6 filament et bobine créés sur le téléphone',await pg.locator('#lib .lnk',has_text='PLA Rouge').count()==1)
            # pesée + erreur métier affichée
            await pg.locator('#lib [data-w="1"]').click(); await d.get_by_label('Poids brut (g)').fill('600'); await d.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(400)
            cas('APP-7 pesée',await pg.locator('#lib .row',has_text='#1 ').locator('.g').inner_text()=='350 g')
            await pg.locator('#lib [data-d="1"]').click(); await d.get_by_label('Filament neuf (g)').fill('100'); await d.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(300)
            cas('APP-8 erreur métier affichée en français',(await pg.inner_text('#dErr')).startswith('Le poids initial ne peut pas'),await pg.inner_text('#dErr')); await pg.keyboard.press('Escape')
            # annulation depuis le journal
            await pg.locator('#log').get_by_role('button',name='Annuler').first.click(); await pg.wait_for_timeout(400)
            cas('APP-9 annulation depuis le journal',await pg.locator('#lib .row',has_text='#1 ').locator('.g').inner_text()!='350 g')
            # export puis import
            async with pg.expect_download() as dl: await pg.locator('#bExport').click()
            f=await (await dl.value).path(); data=json.load(open(f)); cas('APP-10 sauvegarde exportée',data.get('format')=='bobinier' and len(data['bobine'])==8,str(len(data.get('bobine',[]))))
            await pg.set_input_files('#fImport',f); await pg.wait_for_timeout(500); cas('APP-11 restauration',(await pg.inner_text('#msg')).startswith('Sauvegarde restaurée'),await pg.inner_text('#msg'))
            sw=await pg.evaluate('document.documentElement.scrollWidth'); cas('APP-12 pas de défilement horizontal à 390 px',sw<=390,str(sw))
            await pg.evaluate('window.scrollTo(0,0)'); await pg.screenshot(path='/home/claude/out/app_tel_2.png')
            cas('APP-13 aucune erreur JavaScript',not err,'; '.join(err[:3]))
            await b.close()
    finally: srv.terminate()
    print(f'\n{sum(res)}/{len(res)} cas OK'); sys.exit(0 if all(res) else 1)
asyncio.run(main())
