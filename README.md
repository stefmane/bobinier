# Bobinier (nom provisoire)

Savoir ce qui reste sur chaque bobine de filament, sans la peser à chaque impression.
Pensé pour les imprimantes Bambu Lab (A1 + AMS Lite) : Bobinier écoute l'imprimante sur votre réseau
et retire les grammes de la bonne bobine à la fin de chaque impression.

> Version 0.1 issue du test du pack Replica. Tout fonctionne et est testé **sauf la connexion à une
> vraie imprimante**, testée seulement contre une imprimante simulée (voir « État des tests »).

## Ce que ça fait

- Bibliothèque de bobines : restant en grammes, recherche, rangements, archivage.
- Emplacements de l'AMS (A1 à A4 + externe) : vous dites quelle bobine est où, et vous pouvez
  **verrouiller** ce choix pour que l'AMS ne l'écrase pas (bobines sans puce).
- Fin d'impression automatique : lit le poids par filament dans le fichier de l'impression,
  l'associe aux emplacements utilisés (par couleur), et décompte. En cas de doute, l'impression
  apparaît **« à confirmer »** dans le journal au lieu d'être devinée.
- Impression interrompue : estimation au prorata de l'avancement, toujours à confirmer.
- Sans imprimante connectée : « Saisir une impression », avec le fichier .3mf découpé qui remplit les grammes.
- Pesée : poids brut moins la tare de la marque.
- Journal : chaque décompte peut être annulé, les grammes sont rendus.
- Sauvegarde : téléchargement et restauration d'un fichier JSON complet.

## Installation

Deux façons d'utiliser Bobinier :

- **Appli Android** (fichier .apk, tout dans le téléphone) : voir **ANDROID.md**, pas à pas.
- **Sur un PC de la maison** (connexion automatique à l'imprimante possible) : ci-dessous.
  Le téléphone, la tablette ou le PC l'ouvrent ensuite dans leur navigateur.

### Sur un PC Windows (le plus simple)

1. Installez **Node.js**, version « LTS », depuis https://nodejs.org (installation classique, tout par défaut).
2. Décompressez le dossier Bobinier où vous voulez (par exemple dans Documents).
3. Double-cliquez sur **`Demarrer-Bobinier.bat`**. La première fois, il installe ce qu'il faut (une minute),
   puis le navigateur s'ouvre sur Bobinier, avec des bobines d'exemple.
4. Laissez la fenêtre noire ouverte : c'est Bobinier qui tourne. Fermez-la pour l'arrêter.

Si Windows affiche « Windows a protégé votre ordinateur », cliquez sur « Informations complémentaires »
puis « Exécuter quand même » (le fichier n'est pas signé).

Sur Mac : même chose avec **`Demarrer-Bobinier.command`** (clic droit > Ouvrir la première fois).

### Sur le téléphone

1. Le PC où tourne Bobinier doit être allumé, sur le même Wi-Fi que le téléphone.
2. La fenêtre noire affiche une ligne « Depuis le téléphone : http://192.168.x.x:7920 ».
   Tapez cette adresse dans Chrome sur le téléphone.
3. Menu ⋮ de Chrome > **Ajouter à l'écran d'accueil** : Bobinier apparaît comme une appli, avec son icône.

Si le téléphone n'arrive pas à l'ouvrir, autorisez Node.js dans le pare-feu Windows (réseau privé)
quand Windows le demande au premier lancement.

### Sur une machine toujours allumée (NAS, Raspberry Pi) avec Docker

1. Copiez `.env.example` en `.env` et remplissez-le.
2. `docker compose up -d --build`
3. Ouvrez http://adresse-de-la-machine:7920

La base est le fichier `data/bobinier.sqlite` : pour la sauvegarder, copiez le dossier `data`,
ou utilisez « Télécharger la sauvegarde » dans l'appli.

## Brancher l'imprimante

Bobinier ne fait que **lire** l'état de l'imprimante. Il n'envoie aucune commande d'impression, de
mouvement ou de chauffe. Depuis la mise à jour de sécurité de Bambu Lab (2025), un logiciel tiers
n'a accès à l'imprimante en réseau local qu'en **mode « LAN only » + « Developer Mode »**.

1. Dans les réglages réseau de l'imprimante, activez **LAN only**, puis, juste en dessous, **Developer Mode**
   (guide officiel : page « Enable developer mode » du wiki Bambu Lab).
   Conséquence : l'imprimante n'est plus reliée au cloud Bambu (plus de Bambu Handy ni d'impression
   à distance). Bambu Studio continue d'imprimer en réseau local.
2. Notez l'adresse IP, le **code d'accès** et le **numéro de série**, et mettez-les dans `.env`
   (`BAMBU_HOTE`, `BAMBU_CODE`, `BAMBU_SERIE`).
3. Fermez la fenêtre de Bobinier et relancez-le. La pastille en haut doit passer à « Imprimante connectée ».
   Sur Windows, ouvrez `.env` avec le Bloc-notes (il est créé au premier lancement). Mettez `DEMO=0` pour ne plus
   avoir les bobines d'exemple sur une base neuve.

Le code d'accès reste dans `.env`, il n'est jamais stocké dans la base ni envoyé au navigateur.
Bobinier n'a pas de mot de passe : utilisez-le uniquement sur votre réseau local, pas exposé sur Internet.

## Première utilisation

1. **Nouveau filament** : marque, nom, matière, couleur, poids de la bobine vide.
2. **Ajouter une bobine** (plusieurs d'un coup si vous en avez plusieurs identiques).
3. Cliquez chaque emplacement de l'AMS et choisissez la bobine qui y est. Laissez le cadenas.
4. Imprimez. À la fin, les grammes sont retirés, ou l'impression attend votre confirmation.
5. De temps en temps, **Peser** une bobine pour recaler le suivi.

## État des tests

`npm test` lance 26 tests automatiques et `python3 e2e/run.py` 25 cas dans un navigateur (tous verts) :
- logique des bobines : décompte, jamais sous zéro, doublons ignorés, pesée, annulation, sauvegarde ;
- lecture des fichiers .3mf découpés (grammes par filament et par plaque) ;
- association filaments ↔ emplacements par couleur, impression interrompue ;
- une impression bicolore complète rejouée par une **imprimante simulée** (`npm run fake-printer`).

**Pas encore vérifié sur une vraie A1** :
- la connexion MQTT avec votre firmware ;
- le téléchargement automatique du fichier de l'impression (FTPS, port 990) : les chemins varient
  selon les modèles. S'il échoue, l'impression arrive « à confirmer » et vous pouvez déposer le
  .3mf découpé, rien n'est perdu ;
- les numéros envoyés par l'AMS Lite (supposés 0 à 3, et 254 pour la bobine externe).

## Pour les développeurs

- `src/service.js` : toute la logique, sur SQLite intégré à Node (`node:sqlite`).
- `src/bambu.js` : le pont imprimante en lecture seule. `src/threemf.js` : lecture des .3mf.
- `src/server.js` : API HTTP + flux temps réel (Server-Sent Events), décrite dans `API.md`. `public/index.html` : l'interface.
- `tools/fake-printer.js` : l'imprimante simulée.
