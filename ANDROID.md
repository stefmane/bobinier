# Obtenir l'appli Android (Bobinier.apk)

Le fichier .apk est fabriqué gratuitement par GitHub à partir de ce dossier : rien à installer sur ton PC.
Compte une vingtaine de minutes la première fois, dont 10 minutes d'attente pendant que GitHub compile.

## 1. Créer le dépôt sur GitHub (une seule fois)

1. Va sur **github.com** et crée un compte gratuit (ou connecte-toi).
2. En haut à droite : **+** puis **New repository**.
3. *Repository name* : `bobinier`. Laisse **Public**. Ne coche rien d'autre. Clique **Create repository**.

## 2. Envoyer les fichiers

1. Décompresse le zip sur ton PC. Ouvre le dossier **bobinier** (celui qui contient `package.json`).
2. Sur la page du dépôt vide, clique sur le lien **uploading an existing file**.
3. Dans le dossier bobinier, sélectionne **tout** (Ctrl + A), y compris le dossier **.github**,
   et glisse le tout dans la page GitHub. Attends que la liste des fichiers s'affiche (92 fichiers).
4. En bas, clique **Commit changes**.

## 3. Laisser GitHub fabriquer l'appli

1. Clique sur l'onglet **Actions** du dépôt. Une ligne « Appli Android » est en cours (rond orange).
2. Attends environ 10 minutes. Quand le rond devient une **coche verte**, c'est prêt.
   Une **croix rouge** ? Clique dessus, puis sur l'étape en rouge, et envoie-moi le texte de l'erreur :
   je corrige (la compilation Android n'a pas pu être essayée de mon côté).

## 4. Installer sur le téléphone

1. Sur le téléphone, ouvre Chrome à l'adresse `github.com/TON-NOM/bobinier/releases`
   (remplace TON-NOM par ton nom d'utilisateur GitHub).
2. Touche **Bobinier.apk** dans la dernière version : le téléchargement démarre.
3. Ouvre le fichier téléchargé. Android demande d'autoriser Chrome à installer des applis : accepte.
4. Si Play Protect affiche un avertissement (appli inconnue), touche **Plus de détails** puis **Installer quand même**.
5. L'icône Bobinier apparaît avec tes autres applis.

## Mettre à jour l'appli

Quand je te donne une nouvelle version : renvoie les fichiers modifiés comme à l'étape 2 (GitHub remplace
les anciens), attends la coche verte, puis télécharge et ouvre le nouveau **Bobinier.apk** depuis
« Releases ». Il s'installe **par-dessus** l'ancien : tes bobines sont conservées.

## Bon à savoir

- **Tes données restent dans le téléphone.** Si tu désinstalles l'appli, elles sont effacées : fais une
  **sauvegarde** de temps en temps (bouton « Télécharger la sauvegarde », puis Drive, Gmail ou Fichiers).
  « Restaurer » la recharge, même sur un autre téléphone.
- **Version 1 sans connexion à l'imprimante** : à la fin d'une impression, touche « Saisir une impression »
  et choisis le fichier .3mf découpé (exporté depuis Bambu Studio) : les grammes se remplissent tout seuls.
  La connexion directe à l'A1 viendra dans une prochaine version.
- **Clé de signature** : le fichier `android/app/bobinier.keystore` permet aux mises à jour de s'installer
  par-dessus l'ancienne version. Comme le dépôt est public, n'installe Bobinier **que depuis ta propre page
  « Releases »**. Si tu préfères, passe le dépôt en privé (Settings > General > Change visibility) : il faudra
  alors être connecté à GitHub sur le téléphone pour télécharger l'apk.
- Android 7 ou plus récent.

## Pour les développeurs

- `npm run build:app` construit la version téléphone dans `www/` ; `npm run android` la copie dans le projet Android.
- `npm run test:app` la teste dans Chromium (écran de téléphone, sans serveur).
- L'appli utilise la même logique que le serveur (`src/service.js`, `src/routeur.js`) avec SQLite en WebAssembly
  (`app/main.js`), sauvegardée dans le stockage privé de l'appli.
