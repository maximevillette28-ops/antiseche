# ANTISÈCHE en ligne

Le jeu solo, plus un mode **coopération** de 2 à 4 joueurs avec un code de partie à 4 chiffres.

## 1. Lancer sur ton ordinateur

1. Installe **Node.js** version 18 ou plus (https://nodejs.org, bouton « LTS »).
2. Ouvre un terminal dans le dossier `antiseche-multi`.
3. Installe les dépendances (une seule fois) :

```powershell
npm install
```

4. Démarre le serveur :

```powershell
npm start
```

5. Ouvre **http://localhost:3000**. Pour arrêter : `Ctrl + C` dans le terminal.

Si PowerShell refuse `npm` (« exécution de scripts désactivée »), écris `npm.cmd install` puis `npm.cmd start`.
Windows peut demander d'autoriser Node sur le réseau : ce n'est utile que pour jouer depuis d'autres appareils.

## 2. Tester à 2 sur le même ordinateur

1. Ouvre http://localhost:3000 dans **deux fenêtres** côte à côte (pas deux onglets de la même fenêtre : le navigateur ralentit l'onglet caché).
2. Fenêtre 1 : « Créer une partie », pseudo, puis copie le code.
3. Fenêtre 2 : « Rejoindre une partie », le code, un autre pseudo, puis « Prêt ! ».
4. Fenêtre 1 : « Lancer la partie ».
5. Passe d'une fenêtre à l'autre : `Échap` libère la souris (le contrôle continue !), puis clique « Reprendre ».

À essayer : lire une cachette, recopier (`Espace`), envoyer un papier (`4` puis clic sur le coéquipier), les messages (`5` à `8`), fermer une fenêtre et revenir en moins de 30 s avec le même pseudo.

Tests automatiques (faux joueurs, tricheurs, coupures) :

```powershell
npm test
```

## 3. Jouer à plusieurs sur le même Wi-Fi

Lance le serveur, trouve ton adresse avec `ipconfig` (ligne « Adresse IPv4 », par exemple 192.168.1.20), puis les autres ouvrent `http://192.168.1.20:3000`. Beaucoup de réseaux d'école bloquent cela : il faut alors héberger le jeu.

## 4. Héberger gratuitement sur Render, pas à pas

1. Crée un compte sur https://github.com puis un nouveau dépôt, par exemple `antiseche`.
2. Sur la page du dépôt : « Add file » → « Upload files ». Glisse **le contenu** de `antiseche-multi` **sans** le dossier `node_modules`. Valide avec « Commit changes ».
3. Crée un compte sur https://render.com (connexion avec GitHub).
4. « New » → « Web Service » → choisis ton dépôt.
5. Remplis : *Build Command* `npm install` · *Start Command* `npm start` · *Instance Type* « Free ».
6. Dans « Environment », ajoute `TRUST_PROXY` avec la valeur `1`.
7. « Create Web Service ». Au bout de quelques minutes, Render donne une adresse en `https://….onrender.com` : c'est celle à partager.

À savoir : l'offre gratuite s'endort sans visite, et le premier chargement peut alors prendre environ une minute. Un redémarrage efface les parties en cours. Garde **une seule instance** : les parties sont en mémoire.

**Railway** (https://railway.app) : « New Project » → « Deploy from GitHub repo », ajoute `TRUST_PROXY=1`, puis « Settings » → « Networking » → « Generate Domain ». Vérifie l'offre du moment : c'est souvent un crédit d'essai.

## 5. Organisation

```
antiseche-multi/
├─ server.js               Express + Socket.io, limites anti-spam
├─ package.json
├─ serveur/
│  ├─ Validation.js        contrôle de tout ce qui vient des joueurs
│  ├─ Salon.js             codes, salle d'attente, hôte, nettoyage
│  ├─ Partie.js            simulation du contrôle (fait autorité)
│  ├─ ProfServeur.js       IA du prof face à plusieurs joueurs
│  └─ Donnees.js           charge niveaux, cachettes et IA du solo
├─ public/
│  ├─ index.html  game.js  style.css     le multijoueur
│  └─ js/  css/                          le jeu solo
└─ test/test-coop.js
```

- Le serveur **charge lui-même** `public/js/Levels.js`, `CheatAction.js` et `TeacherAI.js` : changer l'équilibrage change le solo **et** le multi.
- 20 fois par seconde, le serveur calcule puis envoie `etat`. Le navigateur affiche avec 100 ms de retard pour interpoler.
- Le navigateur envoie seulement ses touches, l'orientation de sa tête et l'objet visé. Le serveur vérifie la posture, le zoom, le stock et les délais.
- La copie compte 40 réponses. Chaque joueur a un ensemble de réponses : s'échanger des papiers ne peut pas en fabriquer.

## 6. Limites connues (étape 1)

- L'objet visé est annoncé par le navigateur : un tricheur pourrait lire une cachette sans la regarder. Il ne peut pas inventer de réponses ni ignorer le prof.
- N'importe qui connaissant le code et le pseudo peut reprendre une place pendant les 30 s de coupure, comme prévu dans la demande.
- En ligne, il n'y a pas encore le rapporteur, les interrogations, le contrôle des trousses ni les défis. Ils restent en solo.
- Si tous les joueurs sont déconnectés, le contrôle est en pause ; le salon est supprimé après 5 minutes.
