# YouTube Music pour Windows

Appli de bureau non officielle pour **YouTube Music**, avec une interface entièrement refaite façon Spotify et un **overlay** utilisable par-dessus n'importe quelle fenêtre.

## Fonctions

- **Interface maison** : accueil, recherche avec suggestions, parcourir par humeur/genre, albums, playlists, artistes, paroles, bibliothèque dans la colonne de gauche.
- **Ton compte YouTube Music** : playlists, titres likés, abonnements, recommandations.
- **File d'attente gérée par l'appli** : lire ensuite, ajouter à la file, glisser-déposer pour réordonner, aléatoire, répéter, radio infinie.
- **Overlay permanent** : mini-lecteur toujours affiché, redimensionnable à volonté (il s'adapte à la taille), au premier plan si tu veux. Pochette, contrôles, volume, recherche rapide et « À suivre ».
- Touches multimédia du clavier, boutons dans l'aperçu de la barre des tâches, icône dans la zone de notification.
- « Écoutés récemment » sur l'accueil, couleur d'accent au choix, reprise de la dernière file d'attente au démarrage, lancement avec Windows (option).

## Installation

Télécharge le dernier `.exe` dans les [Releases](../../releases) (installeur ou version portable).
Windows SmartScreen peut afficher un avertissement (appli non signée) : *Informations complémentaires* → *Exécuter quand même*.

## Développement

```bash
npm install
npm start          # lance l'appli
npm run mock       # interface avec des données factices (sans connexion)
npm run dist       # construit l'installeur Windows dans dist/
```

Pousser un tag `vX.Y.Z` déclenche la construction et la publication automatique d'une release (GitHub Actions).

## Comment ça marche

- `src/main.js` : processus principal. Une fenêtre cachée charge music.youtube.com (connexion, lecture audio, accès à l'API interne). La file d'attente vit ici.
- `src/engine.js` : script injecté dans cette page : appels à l'API `youtubei` et conversion des réponses en objets simples, pilotage du lecteur.
- `src/ui/` : interface principale (HTML/CSS/JS, sans framework).
- `src/overlay/` : overlay.

Projet personnel, sans lien avec Google ni Spotify.
