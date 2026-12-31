# Blind test à buzzers

Un écran (télé) affiche la vidéo YouTube, les scores et un QR code. Chaque téléphone devient un buzzer.
Le premier qui appuie met la vidéo en pause, et son bouton s'allume.

Le HTTPS est obligatoire en ligne : sans lui, les téléphones ne peuvent pas s'inscrire.

## Installer sur un VPS qui a déjà nginx-proxy et acme-companion

    DOMAINE=jeu.mon-domaine.fr VERSION=$(git rev-parse HEAD) docker compose -p blind-test up -d

Le sous-domaine doit pointer vers le VPS. Pour mettre à jour, relancer la commande avec le nouveau commit : les parties sont gardées.

## Installer avec Nginx

    docker compose -f docker-compose.nginx.yml -p blind-test up -d --build

Dans le bloc `server` HTTPS du sous-domaine :

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 120s;
    }

## Essayer sur un seul ordinateur

    npm install
    npm start        puis ouvrir http://localhost:8787

## Bon à savoir

- Les parties sont gardées dans le volume `parties` et survivent à un redémarrage. Une partie sans vidéo, inutilisée depuis 180 jours, est effacée.
- La bibliothèque (titres, thèmes, tags, années) appartient à la partie. L'onglet Réglages permet d'en télécharger une copie.
- `test/partie.mjs` : une soirée jouée de bout en bout dans Chrome, avec un lecteur YouTube simulé.
- `server.js` : le serveur. `public/index.html`, `hote.js`, `bibliotheque.js` : télé et télécommande. `public/jouer.html`, `jouer.js` : le buzzer.
- `public/qrcode.js` : QR Code Generator, Kazuhiko Arase, licence MIT.
- `public/classer.js` lit le thème, l'époque et les tags dans les titres. `public/selection.json` : les vidéos toutes prêtes, musique et culture générale (identifiant YouTube, titre, tags).
