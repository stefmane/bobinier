# Tests de bout en bout (Playwright Python). Lance son propre serveur de démo sur une base temporaire.
# Usage : python3 e2e/run.py   — chaque cas affiche OK ou ÉCHEC ; code de sortie 1 au moindre échec.
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT=7944; BASE=f'http://127.0.0.1:{PORT}'
AXE=open(os.path.join(ROOT,'node_modules/axe-core/axe.min.js')).read()
resultats=[]
def cas(code,ok,detail=''): resultats.append((code,ok,detail)); print(('OK    ' if ok else 'ÉCHEC ')+code+(' — '+detail if detail else ''))
def etat(): return json.load(urllib.request.urlopen(BASE+'/api/etat'))
def rest(e,slot): b=e['slots'][slot]['s']; return next(x for x in e['bobines'] if x['id']==b)['restant']

async def main():
    data=tempfile.mkdtemp()
    try: urllib.request.urlopen(BASE+'/api/etat',timeout=1); sys.exit(f'Le port {PORT} est déjà pris : arrêtez l’ancien serveur de test.')
    except OSError: pass
    import atexit
    srv=subprocess.Popen(['node','--no-warnings','src/server.js'],cwd=ROOT,env={**os.environ,'DEMO':'1','PORT':str(PORT),'BOBINIER_DATA':data},stdout=subprocess.DEVNULL,stderr=subprocess.PIPE); atexit.register(lambda: srv.poll() is None and srv.terminate())
    for _ in range(50):
        try: urllib.request.urlopen(BASE+'/api/etat'); break
        except Exception: time.sleep(.1)
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1440,'height':900}); pg=await ctx.new_page()
        erreurs=[]; pg.on('pageerror',lambda e:erreurs.append(str(e))); pg.on('console',lambda m:erreurs.append(m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
        r5=[]; pg.on('response',lambda r:r5.append(r.url) if r.status>=500 else None)
        await pg.route('**/fonts.g*/**',lambda r:r.abort())
        await pg.goto(BASE); await pg.wait_for_selector('.slot')
        # accessibilité, écran principal
        await pg.add_script_tag(content=AXE)
        v=await pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa']}).then(r=>r.violations.map(v=>v.id+' ('+v.nodes.length+')'))")
        cas('A11Y-1 écran principal sans violation WCAG A/AA',not v,', '.join(v))
        # F01-H1 ajouter un filament puis 2 bobines
        await pg.get_by_role('button',name='Catalogue').click(); await pg.get_by_role('button',name='Nouveau filament').click()
        await pg.locator('#dlg').get_by_label('Marque').fill('Elegoo'); await pg.locator('#dlg').get_by_label('Nom').fill('PLA Rouge'); await pg.locator('#dlg').get_by_label('Bobine vide (g)').fill('154')
        await pg.get_by_role('button',name='Créer').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button',name='Ajouter une bobine').click()
        await pg.locator('#dlg').get_by_label('Filament',exact=True).select_option(label='Elegoo PLA Rouge · PLA'); await pg.locator('#dlg').get_by_label('Nombre de bobines').fill('2')
        n0=len(etat()['bobines']); await pg.get_by_role('button',name='Ajouter',exact=True).dblclick(); await pg.wait_for_timeout(500)
        cas('F01-H1 + F01-E4 double clic : 2 bobines créées, pas 4',len(etat()['bobines'])-n0==2,str(len(etat()['bobines'])-n0))
        # F01-E1 nom piégé + très long : affiché comme texte, page non élargie
        f=json.loads(await pg.evaluate("fetch('/api/filaments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fabricant:'Test ✓ éàü',nom:'<img src=x onerror=window.__xss=1>'+'Très long nom de filament '.repeat(4),matiere:'PLA',couleurs:['#ff00aa']})}).then(r=>r.text())"))
        await pg.evaluate(f"fetch('/api/bobines',{{method:'POST',headers:{{'content-type':'application/json'}},body:JSON.stringify({{filament_id:{f['id']},poids_initial_g:1000}})}})"); await pg.wait_for_timeout(500)
        cas('F01-E1 nom avec HTML affiché comme texte',await pg.evaluate('!window.__xss') and await pg.get_by_text('<img src=x').count()>0)
        await pg.set_viewport_size({'width':390,'height':844}); await pg.wait_for_timeout(200)
        sw=await pg.evaluate('document.documentElement.scrollWidth'); cas('F01-E2 nom très long, largeur 390 px sans défilement horizontal',sw<=390,str(sw))
        await pg.set_viewport_size({'width':1440,'height':900})
        # F02 pesée au clavier seulement
        await pg.locator('#lib [data-w="1"]').focus(); await pg.keyboard.press('Enter')
        await pg.keyboard.press('Control+A'); await pg.keyboard.type('600'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
        e=etat(); r1=next(x for x in e['bobines'] if x['id']==1); cas('F02-H1 + clavier : pesée 600 g − 250 g = 350 g',r1['restant']==350,f"restant {r1['restant']} tare {r1['tare']} journal {e['journal'][0]['txt']}")
        # F02-H2 recaler par la longueur (100 m de PLA 1,75 mm ≈ 298 g)
        await pg.locator('#lib [data-w="1"]').click(); await pg.get_by_role('button',name='Par longueur').click()
        await pg.locator('#dlg').get_by_label('Mètres restants').fill('100'); await pg.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(400)
        cas('F02-H2 recalage par longueur : 100 m → 298 g',round(next(x for x in etat()['bobines'] if x['id']==1)['restant'])==298)
        # F06 fiche bobine : lot, prix, commentaire, rangement
        await pg.locator('#lib [data-d="1"]').click()
        await pg.locator('#dlg').get_by_label('Lot').fill('24E1707'); await pg.locator('#dlg').get_by_label('Prix (€)').fill('19,99'); await pg.locator('#dlg').get_by_label('Commentaire').fill('Ouverte le 1er décembre')
        await pg.locator('#dlg').get_by_label('Rangement').fill('Boîte sèche'); await pg.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(400)
        x=next(x for x in etat()['bobines'] if x['id']==1)
        cas('F06-H1 fiche bobine enregistrée (lot, prix 19,99 €, commentaire, rangement)',[x['lot'],x['prix_centimes'],x['commentaire'],x['loc']]==['24E1707',1999,'Ouverte le 1er décembre','Boîte sèche'],str([x['lot'],x['prix_centimes'],x['loc']]))
        # F07 filament multicolore + températures
        await pg.get_by_role('button',name='Catalogue').click(); await pg.locator('[data-ef]').first.click()
        await pg.get_by_role('button',name='+ couleur').click(); await pg.locator('#dlg').get_by_label('Disposition des couleurs').select_option('longitudinal')
        await pg.locator('#dlg').get_by_label('Buse (°C)').fill('215'); await pg.locator('#dlg').get_by_label('Plateau (°C)').fill('55'); await pg.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(400)
        f0=etat()['filaments'][0]; cas('F07-H1 filament : 2 couleurs le long du fil, 215 °C / 55 °C',len(f0['c'])==2 and f0['sens']=='longitudinal' and f0['temp_buse']==215 and f0['temp_plateau']==55,str(f0['c']))
        # F08 fabricant : tare par défaut
        await pg.get_by_role('button',name='Catalogue').click(); await pg.locator('[data-eb]').first.click()
        nomfab=await pg.locator('#dlg').get_by_label('Nom').input_value(); await pg.locator('#dlg').get_by_label('Bobine vide par défaut (g)').fill('199'); await pg.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(400)
        cas('F08-H1 fabricant modifié',next(x for x in etat()['fabricants'] if x['nom']==nomfab)['tare']==199,nomfab)
        # F09 tri et filtres
        await pg.locator('#mB').select_option('PETG'); await pg.wait_for_timeout(150)
        noms=await pg.locator('#lib .lnk').all_inner_texts(); cas('F09-H1 filtre matière PETG',noms==['PETG Rouge'],str(noms))
        await pg.locator('#mB').select_option(''); await pg.locator('#gB').select_option('aucun'); await pg.locator('#tB').select_option('restant'); await pg.wait_for_timeout(150)
        vals=[int(v.replace(' g','')) for v in await pg.locator('#lib .g').all_inner_texts()]; cas('F09-H2 tri du moins rempli au plus rempli',vals==sorted(vals) and len(vals)>3,str(vals[:5]))
        await pg.locator('#gB').select_option('loc')
        # F02-N1 valeur refusée par l'API
        st=await pg.evaluate("fetch('/api/bobines/1/pesee',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({poids_brut_g:-5})}).then(r=>r.status)")
        cas('F02-N1 pesée négative refusée (400)',st==400,str(st))
        # F03 saisie d'impression + annulation depuis le journal
        a1=rest(etat(),'A1')
        await pg.get_by_role('button',name='Saisir une impression').click(); await pg.locator('#dlg').get_by_label('A1 · PLA Basic Or (g)').fill('12.5'); await pg.get_by_role('button',name='Décompter').click(); await pg.wait_for_timeout(400)
        cas('F03-H1 saisie manuelle décompte 12,5 g',abs(rest(etat(),'A1')-(a1-12.5))<.01)
        await pg.locator('#log').get_by_role('button',name='Annuler').first.click(); await pg.wait_for_timeout(400)
        cas('F03-H2 annuler rend les grammes',abs(rest(etat(),'A1')-a1)<.01)
        # F03-E1 deux onglets : le second se met à jour tout seul
        pg2=await ctx.new_page(); await pg2.route('**/fonts.g*/**',lambda r:r.abort()); await pg2.goto(BASE); await pg2.wait_for_selector('.slot')
        await pg.get_by_role('button',name='Saisir une impression').click(); await pg.locator('#dlg').get_by_label('A1 · PLA Basic Or (g)').fill('7'); await pg.get_by_role('button',name='Décompter').click(); await pg.wait_for_timeout(800)
        txt=await pg2.locator('.slot[data-k="A1"]').inner_text(); cas('F03-E1 deuxième onglet mis à jour en direct',str(round(a1-7)) in txt,txt.replace('\n',' '))
        await pg2.close()
        # F04 charger l'emplacement A4 avec une autre bobine
        await pg.locator('.slot[data-k="A4"]').click(); opts=await pg.locator('#sSel option').all_inner_texts()
        await pg.locator('#dlg').get_by_label('Bobine',exact=True).select_option(index=len(opts)-1); await pg.get_by_role('button',name='Enregistrer').click(); await pg.wait_for_timeout(400)
        cas('F04-H1 emplacement A4 changé',etat()['slots']['A4']['s'] is not None)
        # F04-E1 déplacer une bobine déjà chargée d'un emplacement à l'autre
        await pg.locator('.slot[data-k="A3"]').click(); ids=await pg.locator('#sSel option').evaluate_all("o=>o.map(x=>+x.value)")
        a1s=etat()['slots']['A1']['s']; cas('F04-E1 bobine de A1 proposée pour A3 (déplacement)',a1s in ids); await pg.keyboard.press('Escape')
        # F05 archiver une bobine chargée vide son emplacement
        b2=etat()['slots']['A2']['s']; await pg.evaluate(f"fetch('/api/bobines/{b2}/archiver',{{method:'POST',headers:{{'content-type':'application/json'}},body:'{{}}'}})"); await pg.wait_for_timeout(400)
        cas('F05-H1 archivage vide l’emplacement',etat()['slots']['A2']['s'] is None)
        # SAUV : export puis restauration par l'interface
        exp=urllib.request.urlopen(BASE+'/api/export').read(); fn=os.path.join(data,'s.json'); open(fn,'wb').write(exp)
        await pg.set_input_files('#fImport',fn); await pg.wait_for_timeout(500); cas('SAUV-H1 restauration acceptée',(await pg.inner_text('#msg')).startswith('Sauvegarde restaurée'),await pg.inner_text('#msg'))
        bad=os.path.join(data,'bad.json'); open(bad,'w').write('{"x":1}'); await pg.set_input_files('#fImport',bad); await pg.wait_for_timeout(400)
        cas('SAUV-N1 mauvais fichier refusé avec message',(await pg.inner_text('#msg')).startswith('Fichier de sauvegarde non reconnu'))
        # accessibilité, dialogue ouvert
        await pg.get_by_role('button',name='Ajouter une bobine').click(); await pg.add_script_tag(content=AXE)
        v=await pg.evaluate("axe.run(document.querySelector('#ov'),{runOnly:['wcag2a','wcag2aa']}).then(r=>r.violations.map(v=>v.id))"); cas('A11Y-2 dialogue sans violation',not v,', '.join(v)); await pg.keyboard.press('Escape')
        # SEC : requête d'un autre site refusée
        st=await pg.evaluate("fetch('/api/bobines/1/consommer',{method:'POST',headers:{'content-type':'text/plain'},body:JSON.stringify({g:1})}).then(r=>r.status)")
        cas('SEC-1 requête « simple » (text/plain) refusée',st in (403,415),str(st))
        # serveur coupé : message clair, pas de page blanche
        srv.terminate(); srv.wait(); await pg.get_by_role('button',name='Saisir une impression').click()
        await pg.locator('#dlg').get_by_label('A1 · PLA Basic Or (g)').fill('1'); await pg.get_by_role('button',name='Décompter').click(); await pg.wait_for_timeout(400)
        cas('F03-N1 serveur arrêté : message clair en français',(await pg.inner_text('#dErr')).startswith('Bobinier ne répond pas'),await pg.inner_text('#dErr'))
        cas('CONSOLE pas d’erreur JavaScript (hors serveur coupé)',not [x for x in erreurs if 'Failed to fetch' not in x and 'ERR_CONNECTION' not in x and 'net::' not in x],'; '.join(erreurs[:3]))
        cas('HTTP aucune réponse 5xx',not r5,', '.join(r5[:3]))
        await b.close()
    if srv.poll() is None: srv.terminate()
    ko=[r for r in resultats if not r[1]]; print(f'\n{len(resultats)-len(ko)}/{len(resultats)} cas OK'); sys.exit(1 if ko else 0)
asyncio.run(main())
