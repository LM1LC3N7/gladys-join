# Join (non officiel)

Envoyez des notifications et des commandes Tasker depuis vos scènes Gladys vers vos appareils Android (et les
autres appareils de votre compte Join), par l'[API Join](https://joaoapps.com/join/api/) officielle.

Connecteur non officiel, sans lien avec joaoapps. Il suit la documentation officielle de l'API ; l'intégration
n'a **jamais été testée avec un vrai compte** Join (seulement contre une fausse API Join sur la machine locale).

## Ce qu'il faut

- L'application Join sur vos appareils, connectée à votre compte.
- Votre clé d'API Join : sur le [site de Join](https://joinjoaomgcd.appspot.com/), cliquez sur un appareil,
  puis sur **Join API** (ou « Create a Join API link for your device ») : la clé y est affichée.

## Configuration

1. **Clé d'API Join** : collez-la. Elle permet à quiconque d'envoyer vers vos appareils : gardée par Gladys
   dans sa base, jamais réaffichée, envoyée seulement à l'API Join. Join la reçoit dans l'URL de chaque
   requête : l'intégration n'écrit jamais cette URL dans un journal, un statut ou une erreur.
2. Cliquez sur **Lister mes appareils Join** : les noms et identifiants de vos appareils s'affichent (20 au
   plus ; l'adresse e-mail du compte n'est jamais affichée).
3. **Destinataires** : jusqu'à 10 identifiants d'appareils séparés par des virgules, ou un seul groupe
   (`group.all`, `group.android`, `group.phone`, `group.tablet`, `group.pc`, `group.windows10`).
4. **Commandes Tasker autorisées** (facultatif) : les noms de commandes qu'une scène peut envoyer, séparés
   par des virgules. Vide : aucune commande ne peut partir.
5. Cliquez sur **Envoyer une notification de test**.

## Actions de scène

- **Envoyer une notification Join** : un titre (vide : « Gladys ») et un texte (coupé à 1000 caractères ; un
  texte qui rendrait la requête plus longue que 8000 octets est coupé plus court). Une notification a
  toujours un titre : Join ne la prend donc jamais pour une commande Tasker. « Un seul destinataire » : l'un
  des destinataires de la configuration, sinon rien n'est envoyé.
- **Envoyer une commande Tasker Join** : `nom=:=paramètres` (500 caractères au plus, jamais coupée), envoyée
  comme un texte sans titre : Join la transmet à Tasker (ou EventGhost). Seule une commande dont le nom (la
  partie avant `=:=`, casse comprise) figure dans **Commandes Tasker autorisées** part ; les paramètres sont
  libres.

Join indique seulement qu'il a accepté l'envoi : l'API ne confirme pas l'affichage sur l'appareil.

## Limites et erreurs

- Une requête à la fois, à une seconde d'intervalle, 10 en attente au plus ; un envoi qui n'a pas démarré
  dans les 15 s est abandonné (« Rien envoyé »).
- Un envoi parti sans réponse lisible est signalé « parti, sans confirmation » et n'est jamais renvoyé par
  l'intégration : vérifiez l'appareil avant de le renvoyer.
- HTTP 429 ou 5xx : toutes les requêtes (scènes et boutons) sont suspendues, 1 min doublée jusqu'à 1 h (un
  `Retry-After` plus long respecté jusqu'à 6 h), gardé après un redémarrage.
- **Clé refusée** (Join répond « User Not Authenticated » à un envoi) : aucune scène n'envoie plus rien avec
  cette clé, même après un redémarrage, jusqu'à l'enregistrement d'une autre clé ou un clic sur **Envoyer une
  notification de test** (ou une réussite de **Lister mes appareils Join**) qui montre qu'elle marche de
  nouveau. Un refus sur la seule liste des appareils est affiché mais ne bloque jamais les scènes. Un HTTP
  401 ou 403 n'est jamais pris pour une clé refusée.
- `/data` garde la pause et deux empreintes salées de 8 bits d'une clé refusée, jamais la clé elle-même. Une
  nouvelle clé est toujours essayée tant que l'intégration tourne ; après un redémarrage, une nouvelle clé
  dont les deux empreintes coïncident avec celles de la clé refusée (1 chance sur 65 536) attend un clic sur
  le bouton de test.
- Les redirections ne sont jamais suivies (l'URL contient la clé) ; les réponses sont limitées à 16 Ko (64 Ko
  pour la liste des appareils) et à 10 s.

## Hors de cette version

Presse-papiers, SMS, appels, fichiers, URL à ouvrir, fonds d'écran, « trouver mon appareil », volumes et
touches multimédia de l'API Join : laissés de côté exprès (plusieurs agissent sur le téléphone ou coûtent de
l'argent). Demandez sur le forum si l'un d'eux vous manque.

Join et son logo sont des marques de leur titulaire. Cette intégration est non officielle, sans lien avec Join ou joaoapps ni approuvée par eux.
