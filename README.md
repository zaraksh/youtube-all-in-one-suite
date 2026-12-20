# YouTube All-in-One Suite — Control Hub

Userscript Tampermonkey (`v1.3.1`) qui ajoute un panneau flottant sombre sur YouTube sans `innerHTML` (compatible TrustedHTML).

<img width="444" height="582" alt="image" src="https://github.com/user-attachments/assets/20d7d95f-1374-4038-a7ed-3500abed5197" />

## Fonctions
- **Vitesse en direct (`0.1x–16x`)** : curseur, presets rapides et saisie numérique directe au clavier (entrée bloquée pendant la frappe pour éviter les raccourcis YouTube).
- **Qualité max (`quality-pref`)** : demande la résolution la plus haute disponible via `movie_player`.
- **Pubs (`ad-skip`)** : clique sur les boutons *Ignorer* / fermeture d'overlay et coupe le son pendant `.ad-showing`.
- **SponsorBlock (`sponsorblock`)** : récupère les segments (`sponsor`, `selfpromo`, `interaction`) via `sponsor.ajay.app` et saute automatiquement.
- **CPU Saver (`cpu-saver`)** : coupe l'animation canvas quand le panneau est fermé, réduit les transitions et ralentit la boucle en arrière-plan.
- **Sous-titres (`subtitles-helper`)** : active/désactive en direct selon la case.
- **Download helper (`download-helper`)** : affiche/masque le bouton `Download` et copie des commandes `yt-dlp` (vidéo ou MP3).
- **Persistance** : sauvegarde de la config via `GM_setValue` (ou `localStorage`) + export JSON.

## Installation (sans terminal)
1. Installe **Tampermonkey**.
2. Ouvre `yt-suite.user.js` sur GitHub puis clique sur **Raw** pour l'installer.
3. Recharge YouTube (`Ctrl + F5`) et clique sur **⚙ YT Suite** en bas à droite.

## Limites connues
- Le skip de pubs côté userscript est un complément et ne remplace pas un bloqueur réseau dédié (ex. uBlock Origin).
- SponsorBlock dépend des segments disponibles dans la base communautaire.
