# BOOKILI

Site de recherche et de réservation de prestations beauté et bien-être en Algérie.
Le site public est une application React/Vite statique. Les endpoints PHP et la
base MySQL/MariaDB résident sur le même hébergement cPanel.

## État du projet et prochaines étapes

Le [cahier des charges BOOKILI](CAHIER_DES_CHARGES.md) sert de plan de suivi
pour les écarts relevés dans les références PC et mobiles.

Feuille de route mise à jour le 24 décembre 2026. La comparaison des captures
2 à 87 et du PDF est consignée dans le cahier des charges. Les fichiers de
référence ne sont pas distribués avec le site.

### Déjà réalisé

- Le socle web comprend l'accueil, les espaces client, professionnel et
  administration, ainsi que les parcours de réservation, d'agenda, de caisse,
  de gestion client, de stock, de cartes cadeaux et d'abonnements. Les tests
  décrits plus bas couvrent une partie importante de ces parcours ; la recette
  complète sur l’hébergement et sur appareils réels reste à faire.
- Les clients peuvent noter les rendez-vous pris en ligne. Les salons
  modèrent les avis, répondent et consultent les statistiques ; le super-admin
  traite les commentaires restés sans décision pendant sept jours.
- Le salon peut personnaliser les blocs de l’agenda, reprendre un rendez-vous
  annulé et consulter les classements, les nouveaux clients, les intervalles
  entre visites et la répartition par wilaya.
- Depuis l’agenda, le salon peut encaisser les prestations réservées et des
  produits sur un seul ticket, sans modifier le rendez-vous ni ses tarifs.
- Les campagnes disposent de l'aperçu et de la confirmation d'audience, de
  reprises après rechargement, d'une protection contre les créations en double
  et de filtres d'historique par recherche, statut et période.
- Les deux PWA Client et Pro ont des icônes et des points d'entrée distincts.
  Elles ne sont pas encore des applications distribuées par les stores.
- Le contrôle CLI de pré-déploiement vérifie la configuration, les extensions
  PHP, la connexion à la base et la présence du schéma attendu. Il ne remplace
  pas la recette de production.

### Priorités restantes

1. Poursuivre la caisse avec les remises en montant fixe (DA) ou en
   pourcentage (lot 10).
2. Faire la recette préproduction sur cPanel : sauvegarde et vérification de
   restauration, migrations manquantes seulement, téléversement de `dist/`,
   contrôle CLI, HTTPS, courriels, tâches cron et parcours de bout en bout.
3. Corriger les écarts retenus pour l'accueil, le client, le professionnel et
   l'administration, puis refaire les tests sur ordinateur et appareils
   mobiles.
4. Terminer la revue de sécurité, la préparation des sauvegardes et incidents,
   et faire valider les pages et procédures légales par un professionnel
   compétent pour l'Algérie.
5. Vérifier la configuration du sous-domaine professionnel et décider les
   règles d'abonnement avant d'automatiser les restrictions d'accès.

### Applications Android et iOS — phase ultérieure

Conserver la PWA pendant les essais. Après validation des parcours web, étudier
un empaquetage Capacitor en deux applications distinctes (Client et Pro),
réutilisant l'interface et l'API existantes. Cette phase demandera une
vérification de l'authentification mobile, des liens profonds, des notifications
push éventuelles, des versions iOS/Android et des procédures de publication.
Le chiffrage sera établi après un prototype technique ; aucun travail de
publication dans les stores n'est inclus dans la recette web.

Les paiements en ligne, la publicité payante, l'achat en ligne de cartes
cadeaux, la géolocalisation par rayon et les notifications push restent à
cadrer séparément. Les cartes cadeaux utilisables en caisse et les abonnements
saisis manuellement ne constituent pas ces services en ligne.

## Développement local

Prérequis : Node.js 20.9 ou supérieur pour construire le site, et PHP 8.1 ou
supérieur pour tester l'API.

```bash
npm ci
npm run dev
```

Le site de développement s'ouvre sur <http://localhost:5173>.

Dans un deuxième terminal, lancer l'API PHP locale :

```bash
npm run dev:api
```

Le proxy Vite transmet `/api/*` à cette API. `BOOKILI_API_TARGET` permet de
changer l'adresse du serveur PHP. En local, l'API reste sans connexion tant que
la base MySQL cPanel n'a pas été configurée.

Les contrôles statiques du projet sont :

```bash
npm run lint
npm run build
php -l public/api/health.php
php -l public/api/database.php
```

Le test d'intégration `tests/client-account.py` crée des comptes et modifie
des mots de passe : l'exécuter uniquement sur une installation de test avec
une base jetable, jamais en production. Avec l'API de test démarrée :

```bash
BOOKILI_TEST_URL=http://localhost:8765 python3 tests/client-account.py
```

Pour tester aussi le refus d'accès d'un super-admin aux API client, définir
`BOOKILI_TEST_SETUP_TOKEN` avec la clé de configuration de cette installation
de test ; le test crée alors son premier super-admin.

Le test de gestion des images nécessite lui aussi une base jetable sans
super-admin déjà créé :

```bash
BOOKILI_TEST_URL=http://localhost:8765 BOOKILI_TEST_SETUP_TOKEN=cle_de_test python3 tests/homepage-image.py
```

Le test `tests/bookings.py` couvre l'inscription et la validation pro, la
publication, la recherche des salons et des villes, les favoris par compte,
les créneaux de l’équipe et les pauses horaires, les droits d'accès, les
modifications, les annulations et deux réservations concurrentes. Utiliser
une **nouvelle base jetable**, une clé de configuration valide et plusieurs
workers PHP pour exercer la concurrence réelle :

```bash
PHP_CLI_SERVER_WORKERS=4 npm run dev:api
BOOKILI_TEST_URL=http://localhost:8765 BOOKILI_TEST_SETUP_TOKEN=cle_de_test python3 tests/bookings.py
```

Le premier processus reste dans un terminal pendant que le test s'exécute
dans un autre. Ne jamais utiliser ces tests de création de données en production.

Sur une autre **base jetable neuve**, avec PDO MySQL, PHP cURL et le même
`BOOKILI_CONFIG_PATH` que le serveur de test, exécuter
`BOOKILI_DISPOSABLE_TEST=1 BOOKILI_TEST_URL=http://localhost:8765 php tests/directory.php`.
Ce test crée 52 salons et vérifie les cinq tris, les seuils de note publique
et l’ordre des créneaux sur plusieurs pages.

Le test `tests/inventory.py` utilise les mêmes variables et nécessite sa propre
base jetable neuve avec plusieurs workers PHP. Il vérifie les droits par salon,
les entrées/sorties, les stocks bas, l'archivage, l'historique, les exports CSV,
la pagination et des mouvements concurrents ou répétés :

```bash
BOOKILI_TEST_URL=http://localhost:8765 BOOKILI_TEST_SETUP_TOKEN=cle_de_test python3 tests/inventory.py
```

Le test `tests/cash.py` vérifie la caisse et les cartes cadeaux, notamment
l’ajout de produits aux prestations réservées, les conflits de prix et de
stock, deux encaissements simultanés du même rendez-vous, les dépenses
clients et l’annulation de la vente. Le test
`tests/bookings.py` inclut aussi l’agenda multi-collaborateurs, les compétences
par prestation et le consentement aux campagnes marketing. Ils nécessitent chacun une base jetable neuve avec
toutes les migrations à jour.
Le test `tests/professional-agenda.py` vérifie les notes privées, les droits
par salon, la recherche et la création de clients, le cumul de prestations,
les créneaux, les absences individuelles et l’encaissement unique lié au
rendez-vous. Il couvre aussi l’aperçu des tarifs, les arrondis, l’historique,
les conflits de version et la reprise après une réponse perdue.
`tests/waitlist.py` vérifie l’activation par salon, les inscriptions concurrentes,
les propositions après déplacement ou annulation, les compétences, les
absences et le retrait des demandes. Chacun exige une base jetable neuve et
les mêmes variables. Utilisez plusieurs processus PHP pour les tests concurrents.
Pour vérifier la navigation au clavier avec des réponses API simulées, exécutez
`npm run build -- --base=/masalledereception/` puis `node tests/agenda-keyboard.mjs`
sur une machine disposant de Google Chrome. Le test n'accède à aucune base réelle.
`node tests/booking-calendar.mjs` vérifie le format et les horaires du fichier
calendrier, sans accès à une base de données.
`php tests/notification-email.php` vérifie le format MIME, l’invitation calendrier
et le détail des prestations, sans accéder à une base ou envoyer de message.
Après `tests/professional-agenda.py`, `php tests/notification-services.php`
vérifie les messages enregistrés dans la même base jetable, avec
`BOOKILI_CONFIG_PATH` pointant vers sa configuration PHP de test.
`BOOKILI_DISPOSABLE_TEST=1 BOOKILI_TEST_URL=http://localhost:8765 php tests/professional-agenda-integrity.php`
vérifie dans la même installation jetable les détails absents et incomplets
avant encaissement. Ce test modifie temporairement des données.
Après `tests/professional-agenda.py`, `BOOKILI_DISPOSABLE_TEST=1 php tests/notification-worker.php`
teste les livraisons, reprises et traitements concurrents avec une boîte aux
lettres simulée, y compris les alertes de liste d’attente et les invitations
à donner un avis. Il modifie la file d'attente et nécessite impérativement la
même base jetable, PDO MySQL et `BOOKILI_CONFIG_PATH` configuré pour le test.
Sur une **nouvelle base jetable** préparée par `tests/professional-agenda.py`,
`BOOKILI_DISPOSABLE_TEST=1 BOOKILI_TEST_URL=http://localhost:8765 php tests/appointment-reviews.php`
vérifie l’origine des rendez-vous, les e-mails simulés, les délais, les
modifications et décisions concurrentes, les réponses, les statistiques et
la confidentialité des avis. Utiliser plusieurs workers PHP, PDO MySQL, PHP
cURL et le même `BOOKILI_CONFIG_PATH` que pour l’API de test. Ce scénario
modifie les rendez-vous, la file d’envoi et l’état d’un compte.
Sur une autre base jetable préparée par `tests/professional-agenda.py`,
`BOOKILI_DISPOSABLE_TEST=1 BOOKILI_TEST_URL=http://localhost:8765 php tests/notification-admin.php`
vérifie les cinq échecs, les délais de reprise, les droits et le suivi
super-admin ; il nécessite également PHP cURL et la configuration de test.
Sur une base jetable distincte préparée par `tests/professional-agenda.py`,
`BOOKILI_DISPOSABLE_TEST=1 BOOKILI_TEST_URL=http://localhost:8765 php tests/campaign-worker.php`
vérifie l'envoi simulé des campagnes, la désinscription, les reprises et les
traitements concurrents. Il nécessite PDO MySQL, PHP cURL et la configuration
de test ; il modifie les consentements et campagnes de cette base.
Le test `tests/professional-clients.py` couvre la création sans rendez-vous,
la recherche, la fusion réversible des doublons, la corbeille, les champs
privés, les historiques, les notes, l’isolation entre salons et la reprise
unique d’un rendez-vous annulé.
`tests/professional-agenda.py` vérifie également les options d’affichage, les
couleurs, l’ordre des listes et des informations du bloc, la priorité à
disponibilité égale et le journal des annulations.
Sur une **nouvelle base jetable** préparée par `tests/professional-agenda.py`,
`BOOKILI_DISPOSABLE_TEST=1 BOOKILI_TEST_URL=http://localhost:8765 php tests/client-statistics.php`
vérifie les classements, les origines, les intervalles, la répartition par
wilaya et la limite de reprise à 30 jours. Utiliser PDO MySQL, PHP cURL et
le même `BOOKILI_CONFIG_PATH` que pour l’API de test. Ce scénario modifie les
fiches et les rendez-vous et ajoute notamment des ventes mixtes fictives.
`tests/professional-profile.py` vérifie la soumission et la modération des
descriptifs d’établissement, la visibilité publique des contenus validés et
l’isolation entre salons.
`tests/professional-photos.py` vérifie l’import des photos, les limites par
établissement, les permissions, la modération, l’ordre de la galerie publique
et l’image de présentation dans les résultats de recherche.

La clé de test doit correspondre à `setup_token` et contenir au moins
64 caractères. Les tests qui créent le super-admin ne doivent pas partager
une même base déjà initialisée.

Le serveur Node.js n'est nécessaire que pour construire le site localement. Il
n'est pas nécessaire sur cPanel : le dossier généré `dist/` contient le site
statique et l'API PHP.

## Installation sur cPanel

1. Dans **MySQL Databases**, créer une base et un utilisateur, puis leur
   attribuer les droits nécessaires. cPanel ajoute souvent le préfixe du compte
   devant les deux noms.
2. Avant de modifier une installation existante, exporter sa base depuis
   **phpMyAdmin → Exporter** et conserver une copie des fichiers actuellement
   déployés. Garder ces sauvegardes hors de `public_html` ; vérifier à l'avance
   qu'une restauration est possible, idéalement sur une base de test.
3. Dans **phpMyAdmin**, sélectionner cette base et importer
   `database/schema.sql`.
   Si vous aviez déjà importé l'ancien schéma PostgreSQL, créez une base MySQL
   neuve et importez ce schéma ; il n'est pas compatible avec PostgreSQL.
4. Créer `/home/UTILISATEUR_CPANEL/bookili-config.php` à partir de
   `public/api/config.example.php`, puis renseigner l'hôte, le nom de base,
   l'utilisateur et le mot de passe fournis par cPanel. Générez une clé de
   configuration avec `php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"` et
   placez-la dans `setup_token`. Le fichier est ainsi hors de `public_html`.
   En développement local, il reste possible d'utiliser `public/api/config.php`,
   qui n'est jamais inclus dans le dépôt.
5. Construire le projet avec `npm ci && npm run build`, puis téléverser **le
   contenu de `dist/`** dans `public_html/` avec le Gestionnaire de fichiers ou
   FTP.
6. Vérifier `https://votre-domaine/api/health.php`. Une réponse
   `{"status":"ok"}` confirme que PHP et MySQL communiquent.
7. Ouvrir `https://votre-domaine/gestion-commercial` pour créer le premier
   compte super-admin avec la clé, son adresse e-mail et un mot de passe fort.
   Retirer immédiatement `setup_token` du fichier de configuration après sa
   création. La création initiale est verrouillée en base et ne peut réussir
   qu'une fois.

Pour une base existante déjà installée, appliquer uniquement les migrations
qui ne l'ont pas encore été, dans l'ordre et une seule fois. Avant chaque
migration, vérifier qu'une sauvegarde récente est disponible. La liste des
migrations à importer dans phpMyAdmin est :
`database/migrations/003_super_admin_setup.sql`, puis
`database/migrations/004_homepage_image.sql` et
`database/migrations/005_booking.sql`,
`database/migrations/006_appointment_notifications.sql` et
`database/migrations/007_inventory.sql`,
`database/migrations/008_salon_closures.sql` et
`database/migrations/009_cash_register.sql`,
`database/migrations/010_gift_cards.sql`,
`database/migrations/011_admin_billing.sql`,
`database/migrations/012_multi_staff.sql`,
`database/migrations/013_marketing_campaigns.sql`,
`database/migrations/014_staff_hours.sql`,
`database/migrations/015_password_reset.sql`, puis
`database/migrations/016_appointment_notes.sql`,
`database/migrations/017_appointment_services.sql` et
`database/migrations/018_cash_pending_tickets.sql` et
`database/migrations/019_professional_client_notes.sql` et
`database/migrations/020_agenda_display_settings.sql` et
`database/migrations/021_salon_booking_message.sql` et
`database/migrations/022_salon_public_profile.sql` et
`database/migrations/023_salon_photos.sql` et
`database/migrations/024_staff_absences.sql` et
`database/migrations/025_daily_schedule_pauses.sql` et
`database/migrations/026_campaign_request_key.sql`, puis
`database/migrations/027_cash_drawer.sql`, puis
`database/migrations/028_product_stock_settings.sql`, puis
`database/migrations/029_stock_counts.sql`, puis
`database/migrations/030_stock_suppliers.sql`, puis
`database/migrations/031_stock_orders.sql`, puis
`database/migrations/032_stock_batches.sql`, puis
`database/migrations/033_appointment_no_show.sql`, puis
`database/migrations/034_client_favorites.sql`, puis
`database/migrations/035_salon_clients_and_skills.sql`, puis
`database/migrations/036_client_fields_and_agenda.sql`, puis
`database/migrations/037_service_prices_and_waitlist.sql`, puis
`database/migrations/038_appointment_reviews.sql`, puis
`database/migrations/039_agenda_client_statistics.sql`. Les nouvelles
installations utilisent directement `database/schema.sql`.

Après sauvegarde, suspendre les modifications de l’agenda, du fichier clients
et du catalogue ainsi que le cron `send-notifications.php` pendant la mise à jour.
La **035** initialise le fichier de chaque salon à partir de ses rendez-vous
sans fusion ni restriction des collaborateurs. La **036** ajoute la corbeille,
les champs privés, l’ordre et les couleurs. La **037** initialise l’historique
des tarifs sans changer les prix et laisse la liste d’attente désactivée.
La **038** ajoute les avis, l’origine des nouveaux rendez-vous et
les types d’e-mails associés. Les anciens rendez-vous restent d’origine
inconnue et ne déclenchent pas d’invitation.
Sur une base à jour jusqu’à la 038, appliquer **uniquement la 039 si elle
manque**, puis téléverser le contenu actualisé de `dist/` (interface et API
ensemble). La **039** conserve les préférences d’affichage, ajoute l’ordre
et le choix des couleurs, le suivi des annulations et deux champs facultatifs
du fichier clients. **Ne pas rejouer les migrations 036 à 039** : elles ajoutent
des colonnes.
Si le contrôle ci-dessous signale des rattachements manquants, seule la 035
peut être relancée pour les compléter sans modifier les fiches existantes.

Après avoir téléversé `dist/`, exécuter le contrôle structurel avec le même
PHP CLI 8.1+ que celui configuré pour le site :

```bash
php /home/UTILISATEUR_CPANEL/public_html/api/deployment-preflight.php
```

Le script ne modifie pas la base et n'affiche aucun identifiant. Il vérifie la
configuration privée, la connexion MySQL/MariaDB, les tables et des colonnes
critiques des migrations récentes. Corriger chaque `[FAIL]` avant d'utiliser
le site. L'absence de `setup_token` après la création du premier super-admin
est attendue ; sa présence est signalée comme avertissement. Réactiver le
cron et les réservations après le contrôle. Cette vérification
ne prouve pas la livraison des e-mails, l'exécution du cron, le fonctionnement
de `mod_rewrite`, le DNS/HTTPS, ni la possibilité réelle de restaurer une
sauvegarde : contrôler ces points séparément et effectuer un parcours de test
sur le site avant son ouverture au public.

Si l’URL publique contient un sous-dossier, construisez le site avec ce
préfixe, par exemple `npm run build -- --base=/masalledereception/`. Copiez
le contenu de `dist/` (y compris `.htaccess`) dans le sous-dossier correspondant.
Si le domaine pointe directement vers ce dossier et que le préfixe n’apparaît
pas dans l’URL, utilisez plutôt `npm run build`. Gardez `bookili-config.php`
hors de `public_html`. Conservez, le cas échéant, le fichier `api/config.php`
du serveur qui charge le fichier privé par son chemin absolu. Dans l’URL de
contrôle `.../api/health.php` et dans le chemin du cron, incluez le sous-dossier
si nécessaire.

### Installation sur mobile

Les icônes Client et Pro sont incluses dans `public/` et automatiquement copiées
dans `dist/` par chaque build : aucun remplacement manuel n’est nécessaire.
Un appareil ayant déjà installé BOOKILI peut conserver son ancienne icône ;
la réinstallation du raccourci peut être nécessaire.

Sur téléphone, l’agenda occupe l’espace disponible entre son en-tête et la
navigation inférieure. Le sélecteur affiche un collaborateur par défaut,
plusieurs ou toute l’équipe avec défilement horizontal. **Clients** dans
l’en-tête ouvre directement le fichier, également accessible par **Réglages**.
**Menu** donne accès au calendrier et aux autres rubriques ; **Options**
affiche l’échelle et l’actualisation. La vue semaine reste réservée au PC.
La date, la sélection d’équipe de chaque format, la vue, l’échelle et l’option
0–24 h sont conservées entre rubriques tant que l’espace pro reste ouvert.

Sur HTTPS, **📱 Installer l’application** ouvre le guide correspondant :
**BOOKILI Client** sur l’accueil et dans l’espace client, **BOOKILI Pro** dans
l’espace professionnel. Les deux raccourcis ont une icône et une adresse
de lancement distinctes ; ils ouvrent l’espace correspondant, ou sa page de
connexion si nécessaire.

Sur Chrome pour Android, le bouton du guide peut ouvrir l’invitation native.
Si elle n’est pas disponible, utilisez le menu du navigateur. Sur iPhone/iPad,
ouvrez le guide dans Safari, puis choisissez **Partager → Sur l’écran
d’accueil** et, si proposée, l’option **Ouvrir comme app web**.

La connexion reste nécessaire pour consulter les données, réserver ou
enregistrer une vente. Le service worker affiche une page hors ligne sans
stocker les données de compte, de réservation ou de caisse. Les rappels par
e-mail sont inchangés ; l’installation n’active pas de notifications push.

Le serveur doit avoir PHP 8.1+ avec PDO MySQL, MySQL/MariaDB et Apache avec
`mod_rewrite` pour les pages de l'application. L'extension PHP **GD**, avec
prise en charge des formats JPEG, PNG et WebP, est nécessaire pour changer
l'image d'accueil et gérer les photos des établissements. L'extension **EXIF**
est également nécessaire pour orienter correctement les images JPEG. Aucun
processus Node.js à maintenir sur le serveur.

Pour les e-mails, créez dans cPanel une adresse d'expédition sur votre domaine,
puis renseignez `mail_from` et `mail_from_name` dans
`bookili-config.php` (hors de `public_html`). Pour les campagnes, les alertes
de liste d’attente et les avis, ajoutez aussi
`public_url` avec l’URL HTTPS publique exacte de BOOKILI, sous-dossier compris
(par exemple `https://exemple.dz/masalledereception`). Les campagnes ne ciblent
que les clients actifs ayant explicitement coché leur consentement ; celui-ci
peut être retiré depuis le compte ou via le lien de désinscription de chaque
courriel. Les campagnes sont du texte brut, limitées à 5 000 destinataires et
envoyées par lots de 25.
Dans **Super-admin → Campagnes**, l'historique paginé distingue les envois
acceptés, les reprises, les échecs et les annulations. Les échecs définitifs
d'une campagne peuvent être remis en attente sans renvoyer les messages déjà
acceptés. La recherche porte sur une partie de l'objet, et peut être combinée
au filtre de statut et aux dates de création (bornes inclusives, chacune
facultative) ; le compteur de clients consentants reste global. Le consentement
et l'état du compte sont revérifiés avant chaque
envoi ; le cron reste nécessaire pour effectuer la reprise. Une interruption
après acceptation par le transport mais avant confirmation en base peut
exceptionnellement provoquer un envoi en double.
Avant la mise en file, l'aperçu montre l'objet, le texte et un exemple de lien
de désinscription ainsi que le nombre de clients actifs consentants. Modifier
le texte exige un nouvel aperçu. Si le nombre de destinataires change avant
confirmation, la mise en file est refusée : il faut vérifier un nouvel aperçu.
La composition de l'audience peut évoluer même si le nombre reste identique ;
le consentement est toujours vérifié à nouveau avant l'envoi.
Si la réponse de création est incertaine, réessayez la même demande depuis
cet onglet : sa clé unique évite de créer une seconde campagne. L'objet, le
message, l'aperçu et la clé sont conservés dans le stockage de cet onglet,
associés au compte super-admin, sans mot de passe ni jeton de session. Ils
permettent de reprendre après navigation, rechargement ou reconnexion du même
compte, et sont effacés après confirmation ou refus de l'audience. Le stockage
peut être effacé à la fermeture de l'onglet ou par le navigateur ; dans ce cas
vérifiez l'historique avant de recréer la campagne. Sur un appareil partagé,
tenez compte du fait que les données restent lisibles localement tant qu'elles
ne sont pas effacées, même après déconnexion. Si le stockage est inaccessible,
la création est bloquée. L'abandon manuel de la reprise ne garantit pas que
la demande initiale a échoué : elle peut encore aboutir et créer un doublon
si une nouvelle campagne est lancée.
Cette protection ne supprime pas le risque de doublon lors de l'envoi par le
transport. La migration 026 est nécessaire avant de déployer l'API actualisée ;
déployez aussi le nouveau frontend pour que chaque création fournisse une clé.

Ajoutez des tâches cron cPanel, par exemple :

```bash
*/15 * * * * /usr/local/bin/php /home/UTILISATEUR_CPANEL/public_html/api/send-notifications.php
*/15 * * * * /usr/local/bin/php /home/UTILISATEUR_CPANEL/public_html/api/send-campaigns.php
```

**Avis clients :** `send-notifications.php` prépare jusqu’à 25 invitations
par passage pour les rendez-vous en ligne terminés, confirmés et sans avis.
Le traitement commence à 20 h (heure d’Algérie) pour les visites du jour et
rattrape les visites des jours précédents terminées depuis moins de sept jours.
L’éligibilité est revérifiée avant l’envoi. Le même cron traite les refus et
publie à l’échéance les notes sans commentaire. Aucun cron supplémentaire
n’est nécessaire. Vérifier en préproduction la réception et le retour au bon
rendez-vous après connexion depuis le lien HTTPS.

**Liste d’attente :** `send-notifications.php` traite les demandes après les
e-mails de rendez-vous. Aucun cron supplémentaire n’est nécessaire. À chaque
passage, le script supprime les demandes des jours passés, examine jusqu’à
250 demandes et tente jusqu’à 25 alertes. Il revérifie la disponibilité juste
avant l’envoi. Si le transport refuse le message, les reprises sont espacées
de 15 min, 1 h, 6 h puis 24 h, tant que la demande reste valable. Une place
reprise entre deux passages peut ne pas déclencher d’alerte.

Les cartes cadeaux sont utilisables uniquement dans le salon émetteur ; le code
complet n’est montré qu’une seule fois à l’émission. Les abonnements BOOKILI
sont suivis avec des règlements saisis manuellement : aucun paiement ou
prélèvement bancaire n’est effectué. L’export super-admin est un relevé interne
des ventes, annulations et règlements, pas une facture réglementaire ni une
déclaration fiscale.

Le chemin PHP peut être `/usr/bin/php` selon l'hébergeur ; utilisez la version
PHP 8.1+ avec PDO MySQL. Testez le chemin et la configuration en lançant
manuellement la commande sans `*/15 * * * *`. `mail()` doit pouvoir transmettre
à l'agent d'envoi local de l'hébergeur. Configurez SPF/DKIM et vérifiez la
réception de test ; une transmission acceptée par cPanel ne garantit pas la
livraison en boîte de réception. Tant que le cron n'est pas activé, les
notifications restent en attente et les rappels peuvent arriver en retard.
Une interruption après acceptation par le transport mais avant confirmation en
base peut entraîner un nouvel envoi lors d'une reprise.
Dans **Super-admin → Accueil → E-mails de rendez-vous**, les échecs et reprises
automatiques sont listés par page, sans adresse ni contenu du message. Les
échecs définitifs peuvent être remis en attente individuellement ou en bloc ;
le cron effectue ensuite la reprise. Un message devenu obsolète est signalé et
sera ignoré au traitement. Pour diagnostiquer la cause, consulter le journal PHP.
Les courriels de confirmation et de modification comprennent désormais
l’invitation `.ics` du rendez-vous ; les rappels et annulations restent des
messages texte. Pour plusieurs prestations, les nouveaux e-mails indiquent la
durée et le tarif enregistrés pour chacune, y compris dans les rappels et les
annulations. Le corps des messages déjà en attente n’est pas modifié ; leur
éventuelle invitation calendrier est générée au moment de l’envoi.
Pour tester le worker sans envoyer de vrais e-mails, `tests/fake-sendmail.sh`
capture les messages dans le fichier défini par `BOOKILI_TEST_MAILBOX` et
`BOOKILI_TEST_MAIL_FAIL=1` simule un refus temporaire. Utilisez exclusivement
une base jetable et des comptes de test. Après `tests/professional-agenda.py`,
le contenu capturé peut être vérifié par
`python3 tests/notification-calendar-mail.py < fichier-de-capture`.

L'API sert un jeton CSRF de session, chiffre les mots de passe avec
`password_hash`, utilise des requêtes SQL préparées, limite les tentatives de
connexion et d'inscription et refuse les mots de passe de moins de 12
caractères. Les accès aux espaces client et professionnel sont contrôlés par
rôle dans la session PHP. Les demandes professionnelles restent en attente
jusqu'à leur validation commerciale.

L'espace client permet de consulter son profil, modifier son numéro de
téléphone et changer son mot de passe après vérification du mot de passe
actuel. Le changement de mot de passe est limité en nombre de tentatives et
accepte entre 12 et 72 octets pour éviter la troncature bcrypt. Les autres
sessions déjà ouvertes ne sont pas automatiquement déconnectées.

Depuis `/super-admin`, le super-admin peut choisir une image de couverture
JPEG, PNG ou WebP (2 Mo, 8 mégapixels et 6 000 pixels par côté maximum) ou la
supprimer pour rétablir le fond gris. L'image est stockée en base et réencodée
par GD ; les métadonnées sont supprimées. Les réglages PHP cPanel
`upload_max_filesize` et `post_max_size` doivent permettre un envoi de 2 Mo
avec l'enveloppe du formulaire ; la limite MySQL `max_allowed_packet` doit
également dépasser 2 Mo.

## Salon, annuaire et réservations

Après validation commerciale, le professionnel accède à
`/espace-professionnel` avec quatre onglets : **Agenda**, **Caisse**,
**Clients** et **Réglages**. Dans Réglages, il ajoute ses prestations (catégorie,
durée et tarif en DA), renseigne ses horaires et publie le salon. Un salon
reste masqué par défaut ; sa publication exige au moins une prestation
active et un jour d'ouverture. Une prestation peut être modifiée ou masquée
sans supprimer l'historique.
Dans **Réglages → Salon et horaires**, la liste des étapes indique l’état de
publication et les prérequis remplis. Enregistrez d’abord vos horaires, puis
cochez l’ouverture de la réservation en ligne et enregistrez pour publier.

L'annuaire `/recherche` filtre les salons publiés par nom de salon,
prestation, ville, wilaya et catégorie, avec pagination. Sur l’accueil et
dans les résultats, la liste s’ouvre dès trois lettres, même si la commune
n’a pas encore de salon publié. Choisir une commune renseigne sa wilaya ;
la saisie libre reste possible, sans géolocalisation. Le référentiel local
des 1 541 communes couvre les 58 codes de wilaya utilisés par BOOKILI :
les noms latins et arabes et les codes ont été extraits du jeu de données
[Algeria Administrative Divisions](https://github.com/open-admin-data/algeria-administrative-divisions/tree/591dd4664e4b191312227641ec57f093cf6dfccd),
© 2026 jakkrapongt, sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
La configuration du salon conserve ses suggestions issues de l’annuaire.
Depuis les résultats,
le formulaire permet de modifier le salon ou la prestation recherchée, la
ville et la wilaya sans revenir à l’accueil. Le tarif « À partir de » est le
prix le plus bas parmi les prestations actives qui correspondent aux filtres.
Si le mot-clé correspond au nom du salon ou à sa ville, toutes ses prestations
actives dans la catégorie sélectionnée sont prises en compte. Un terme métier
comme « Coiffure » trouve aussi les prestations de cette catégorie, même
si leur nom ne contient pas le mot recherché.

**Trier par** classe tous les résultats avant la pagination : nom de A à Z
par défaut, prix croissant (« À partir de »), meilleure note, popularité
(nombre d’avis publiés) ou prochaine disponibilité. À note égale, le salon
avec le plus d’avis passe en premier ; à popularité égale, la meilleure note
l’emporte. Ces deux tris placent les salons sans avis en dernier. Le tri par
disponibilité compare la date puis l’heure du créneau proposé sur chaque
carte, avec les salons sans créneau jusqu’à J+60 à la fin.

**Filtrer par note** applique un seuil inclusif de 4,5, 4 ou 3,5 sur 5 à la
moyenne publique affichée, arrondie au dixième. Seule l’option **Toutes les
notes** (par défaut) inclut les salons sans avis publié. Les choix s’appliquent
avec **Rechercher** et conservent la catégorie en revenant à la première page.
Par exemple, `/recherche?tri=popularite&note=4.5` classe par nombre d’avis
les salons notés au moins 4,5. Les autres valeurs de `tri` sont `note`, `prix`
et `disponibilite` ; omettre `tri` pour le nom et `note` pour toutes les notes.

Chaque carte propose le premier créneau disponible pour une prestation qui
correspond aux filtres. Le calcul retient, pour chaque collaborateur, la
prestation compatible la plus courte. Le nom et le tarif de la prestation proposée sont
affichés séparément du prix « À partir de ». Le lien prépare la réservation
et revérifie le créneau, sans la confirmer.
Un client connecté peut ajouter ou retirer un établissement depuis l’annuaire
ou sa fiche. **Mon compte → Mes établissements favoris** retrouve les favoris
sur tous ses appareils. Les établissements masqués ou suspendus n’y apparaissent
pas ; ils redeviennent visibles s’ils sont de nouveau publiés et actifs.

Depuis une fiche salon, **Retour à l’annuaire** rétablit les filtres, le tri
et la page. Tant que l’application reste ouverte, le retour replace aussi
le focus et le défilement sur le dernier résultat consulté s’il est toujours
présent. Un lien direct vers un salon revient à l’annuaire sans filtre.
Dans **Historique**, **Réserver à nouveau** reprend les prestations connues
et le collaborateur du rendez-vous, sans réutiliser son horaire ni le modifier.
Le client vérifie les tarifs actuels, choisit un créneau puis confirme.
Si aucun établissement n’est trouvé, le client peut retirer uniquement le
filtre de note ou élargir la zone à la wilaya sélectionnée puis à toute
l’Algérie. Les autres filtres et le tri sont conservés. La fiche
`/salons/ID` présente les prestations, l'adresse, le téléphone et les
disponibilités. Les comptes suspendus et les salons masqués ne sont pas
réservables.

Dans **Réglages → Descriptif établissement**, le professionnel voit la version
publiée à côté du texte à modifier. Le texte publié ne change qu’après
validation. **Gestion des photos** permet d’importer jusqu’à quatre photos
(JPEG, PNG ou WebP, 2 Mo et 8 mégapixels maximum par photo) et de les filtrer
par statut. La première photo validée illustre la carte du salon
dans l’annuaire et apparaît en premier sur sa fiche publique ; le bouton
**Choisir en couverture** permet de choisir une autre photo validée. Les photos en attente
ou refusées ne sont jamais affichées au public. Sans photo validée, la carte
conserve un emplacement gris. Cette évolution réutilise la galerie existante
et ne nécessite pas de nouvelle migration.

Dans **Super-admin → Contenus à valider**, la file se filtre par descriptif,
rubrique ou photo. Le descriptif publié apparaît à côté du texte proposé,
et une photo peut être agrandie avant décision. Si le texte proposé change
pendant la lecture, la décision est refusée et la file est actualisée.

Sur la fiche d'un salon, le client peut choisir jusqu’à six prestations ; leur
durée et leur tarif sont cumulés pour déterminer les créneaux disponibles,
proposés sous forme de boutons radio accessibles et faciles à toucher.
**Premier collaborateur disponible** réunit les horaires des collaborateurs
qui réalisent **toutes** les prestations sélectionnées. Si personne ne peut
les réaliser ensemble, le client est invité à modifier sa sélection ou à
réserver séparément, plutôt qu’à changer de date.
À horaire égal, le premier collaborateur disponible dans l’ordre défini par le
salon est proposé (ordre alphabétique par défaut). Son nom apparaît avant
confirmation et le choix est revérifié après
connexion. Le client peut aussi choisir une personne précise. Si la journée
est complète, la prochaine disponibilité est proposée jusqu’à J+60, pour les
mêmes prestations et, le cas échéant, le même collaborateur. Choisir la
suggestion ne confirme pas le rendez-vous.

**Liste d’attente.** Le salon peut l’activer ou la mettre en pause depuis
**Réglages → Liste d’attente** ou **Agenda → Liste d’attente**. Le client peut
s’inscrire après connexion lorsqu’aucun horaire ne reste libre mais que la
journée permettrait cette sélection sans les rendez-vous déjà pris. Les
fermetures, pauses, absences et compétences restent prises en compte. Le
choix porte sur une date, une à six prestations et, éventuellement, un
collaborateur. Une demande identique ou un rendez-vous à venir déjà confirmé
pour ces prestations ce jour-là empêche une nouvelle inscription dans ce salon.

En s’inscrivant en ligne, le client communique son nom et son téléphone au
salon et demande **une alerte par e-mail**, sans inscription aux campagnes.
Dans **Mon compte → Mes listes d’attente**, il peut actualiser les propositions
ou quitter la liste sans annuler de rendez-vous. Le lien d’une proposition
préremplit le formulaire : **il ne bloque pas le créneau**. L’horaire, la
durée et le tarif sont contrôlés à la confirmation. La prise ou le déplacement
d’un RDV correspondant retire la demande, quel que soit l’ordre des prestations.

Au téléphone, ouvrir un nouveau RDV dans l’agenda avec un client du fichier.
Si la journée est complète pour la sélection, inscrire le client avec son accord.
Cette saisie ne déclenche **aucun e-mail automatique de liste d’attente**.
Le compteur de l’agenda ouvre les demandes. Depuis la liste, appeler le client
et préparer le RDV si sa fiche est active dans le salon ; sinon le client peut
confirmer depuis son compte sur la page publique. Mettre la liste en pause
suspend inscriptions, propositions et alertes sans effacer les demandes en cours.

Si le client doit se connecter avant de confirmer, un récapitulatif lui permet de
vérifier les choix retrouvés ou de les modifier. Si le créneau a disparu, il
doit en sélectionner un autre. Le total et le paiement sur place sont indiqués
avant confirmation. Après confirmation, le client peut ouvrir ses rendez-vous
ou télécharger une invitation `.ics` pour l’ajouter à son calendrier. Lorsque plusieurs
prestations sont réservées, le détail de chacune avec sa durée et son tarif
enregistrés apparaît dans le récapitulatif, dans l’espace client et dans les
invitations calendrier. Il peut aussi
télécharger l’invitation d’un rendez-vous confirmé à venir depuis `/espace-client`.
Dans **Mes rendez-vous**, le prochain rendez-vous confirmé est mis en avant.
Les vues **À venir** et **Historique** donnent accès à une fiche séparée avec
le tarif, le lieu et le contact du salon. La modification, le téléchargement
calendrier et l’annulation ne sont proposés que pour un rendez-vous confirmé à venir.
Les fichiers téléchargés ne se mettent pas à jour automatiquement après modification
ou annulation : le client doit actualiser son calendrier lui-même.
Il peut retrouver ses rendez-vous à venir ou passés dans `/espace-client`, puis
modifier la prestation et le créneau ou annuler avant le début. La modification
présélectionne la date, les prestations et le collaborateur lorsque ceux-ci
sont disponibles, mais le client doit choisir un horaire. Il peut conserver ou
modifier jusqu’à six prestations ; si une prestation initiale n’est plus
disponible, il doit choisir explicitement celles à conserver. La modification
demande également un choix explicite si le détail enregistré des prestations
est absent ou incohérent ; le résumé global reste visible dans l’espace client.
La modification
indique les conditions et le tarif
actuel ; l’annulation demande confirmation
avec les détails du rendez-vous. Après confirmation, un message rappelle la
mise à jour manuelle du calendrier et l’envoi différé de l’e-mail.
Le professionnel consulte la grille de la journée, ouvre les détails et les coordonnées du client, enregistre une note
privée par rendez-vous et peut modifier ou annuler les rendez-vous futurs.
Si les prestations enregistrées sont absentes ou incohérentes, la fiche conserve
le résumé global, signale le problème et bloque l’encaissement lié au rendez-vous.
Pour modifier un rendez-vous dont le détail ne peut pas être vérifié ou dont
une prestation n’est plus au catalogue, le professionnel doit sélectionner à
nouveau les prestations. Si nécessaire, contactez l’assistance pour vérifier les
données avant l’encaissement.
La modification utilise les disponibilités et les prix actuels. Sur ordinateur,
un glisser-déposer vers un créneau visible en vue jour ou semaine prépare le
déplacement, à confirmer depuis la fiche ; sur mobile, la fiche permet de
choisir le nouvel horaire parmi des boutons tactiles accessibles. La création
et la modification de rendez-vous depuis l'agenda professionnel utilisent le
même sélecteur d'horaires.
Pendant le glisser-déposer, la grille vérifie les compétences du collaborateur,
la durée, les horaires et les autres réservations. Un déplacement peut chevaucher son ancien
créneau, mais pas un autre rendez-vous. Les rendez-vous déjà enregistrés en
caisse ne sont pas déplaçables. La validation serveur reste obligatoire et
revérifie les durées, tarifs et disponibilités actuels avant enregistrement.

**Agenda → RDV annulés** liste les annulations des 30 derniers jours, quelle
que soit la date du rendez-vous. On peut chercher un client, une prestation
ou un collaborateur et filtrer par auteur (client ou salon). Pour les anciennes
annulations, la 039 récupère la date de création du message d’annulation
uniquement si sa version correspond à celle du rendez-vous. Elle n’invente
pas l’auteur. Sans date fiable, l’annulation reste dans l’historique du client
mais n’apparaît pas dans le journal.

**Reprendre le RDV** prépare une proposition pour la fiche active du salon
(la fiche principale en cas de fusion). Restaurer d’abord une fiche supprimée.
Le salon vérifie les prestations et leurs tarifs actuels avec le client.
Si le détail manque ou qu’une prestation est indisponible, refaire la sélection.
Le créneau proposé n’est pas bloqué. La confirmation vérifie à nouveau
l’horaire, les compétences, le tarif et la durée. Elle crée un seul nouveau
rendez-vous par annulation, avec sa propre confirmation, sans réactiver
l’ancien ni modifier son historique.

Dans **Réglages → Affichage agenda**, les flèches permettent de réordonner
l’horaire, le nom du client, les prestations et la note privée. L’aperçu se
met à jour avant enregistrement. Chaque information peut être masquée ; si
aucune ne reste à afficher, le bloc indique « Rendez-vous ». Masquer les
couleurs des blocs conserve les couleurs configurées pour les prestations
et l’équipe. Ces préférences sont propres au salon ; la fiche rendez-vous
conserve le détail complet. Masquer les raccourcis de création n’empêche pas
de créer un rendez-vous en cliquant sur un créneau disponible.

Sur ordinateur, la grille commence directement sous la barre de commandes.
Le calendrier et les filtres d’équipe restent à gauche, et le menu **Options**
regroupe l’affichage de 0 h à 24 h et l’aide au clavier. Les actions rapides
sont dans la barre sur ordinateur et au-dessus de la navigation sur téléphone :
**+ Rendez-vous**, **Nouveau client + RDV** (fiche créée à la confirmation)
et **Encaisser** (nouveau ticket ou reprise du panier). Un salon non publié
peut toujours créer ses propres rendez-vous depuis son agenda.
L’onglet **Clients** permet de rechercher par nom, téléphone ou e-mail les
fiches créées manuellement et les clients avec un rendez-vous confirmé.
**+ Nouveau client** crée, avec l’accord du client, une fiche et un compte
BOOKILI sans rendez-vous ni consentement marketing. Le client peut définir son
mot de passe via **Mot de passe oublié**. Une adresse déjà utilisée ne permet
pas de rattacher un compte d’un autre salon : rechercher d’abord la fiche
locale ou inviter le client à effectuer une réservation depuis son compte.
**Prendre rendez-vous** ouvre l’agenda avec ce client déjà sélectionné.
La fiche affiche ses coordonnées, ses statistiques de rendez-vous, les ventes
liées aux rendez-vous et l’historique paginé, avec les notes privées déjà
laissées sur chaque rendez-vous. Une note privée permanente peut aussi être
ajoutée au client ; elle est isolée par salon et invisible au client et aux
autres établissements. Sur ordinateur, la fiche s’affiche à côté du fichier
clients. Sur écran étroit, les boutons **Historique**, **Note privée** et **Infos**
permettent de changer de rubrique. Dans l’agenda, cliquez sur le nom du client
pour ouvrir la fiche, puis sur **Retour au rendez-vous** pour revenir sans
quitter l’agenda.

**Clients → Doublons possibles** compare les fiches actives du salon qui
partagent un numéro (formats algériens `0`, `+213` ou `00213`) ou les mêmes
nom, prénom et date de naissance. Un téléphone familial n’est pas une preuve :
aucune fusion n’est automatique. Après vérification, conserver la fiche à
utiliser pour les nouveaux rendez-vous pris par le professionnel. Une fiche
déjà principale ne peut pas être rattachée à une autre sans séparation préalable.
La recherche retrouve la fiche principale via les coordonnées des fiches
rattachées. Les historiques et les dépenses sont réunis dans cette vue ;
chaque note permanente reste associée à sa fiche. **Séparer cette fiche**
annule le rattachement. Les comptes, les destinataires des notifications,
les rendez-vous et les données des autres salons ne sont jamais transférés.
Le taux de retour du rapport de caisse reste calculé par compte distinct.

**Supprimer la fiche** retire le client du fichier, des suggestions de doublons
et de la recherche dans l’agenda de ce salon uniquement. Séparer d’abord les
fiches fusionnées. Le compte, les notes, les ventes et les rendez-vous sont
conservés ; le client peut encore réserver en ligne sans que la fiche soit
restaurée automatiquement. Utiliser **Annuler la suppression** ou rechercher
la fiche dans **Clients → Fiches supprimées** et choisir **Restaurer**.

**Clients → Champs personnalisés** (également dans **Réglages → Champs des
fiches clients**) permet de définir des champs privés de type texte court
(255 caractères), date ou oui/non. Le nom, la visibilité et le caractère
obligatoire sont modifiables ; le format reste fixe. Masquer un champ conserve
ses valeurs. Les fiches rattachées gardent leurs propres valeurs en lecture
seule jusqu’à leur séparation. Les champs obligatoires s’appliquent à la
création par le salon, avec ou sans rendez-vous, et à **Enregistrer les champs**
dans la fiche. Ils ne bloquent ni la note permanente, ni la réservation pour
une fiche existante, ni la réservation en ligne. Ils ne remplacent pas les
informations d’identité du compte BOOKILI.

La **catégorie de clientèle** et la **wilaya de résidence** sont deux
informations facultatives, à saisir avec l’accord du client à la création
ou dans sa fiche. Elles ne sont ni déduites du nom, du téléphone ou de
l’adresse du salon, ni partagées avec un autre établissement.

**Clients → Statistiques clients** affiche par défaut l’année en cours jusqu’à
aujourd’hui, en heure d’Algérie. Choisir un raccourci ou une période de
366 jours maximum. Les fiches fusionnées comptent comme une seule fiche ;
les fiches supprimées sont exclues jusqu’à leur restauration.

- **100 meilleurs clients** : dépenses globales, prestations ou produits à
  la date d’enregistrement de la vente, ou nombre de jours de visite. Seules
  les ventes non annulées liées à un rendez-vous confirmé sont attribuées.
  Le total compte chaque ticket une fois, produits ajoutés compris. Les
  classements **Dépense prestations** et **Dépense produits** utilisent les
  quantités et prix des lignes correspondantes. Les tickets anonymes ne sont
  pas attribués.
- **Nouveaux clients** : premier rendez-vous confirmé du salon sur tout
  l’historique, avant filtrage par période et origine. Les annulations et
  non-présentations sont exclues. Ce rendez-vous ne prouve pas une visite
  avec vente. L’origine peut être inconnue ; la date de création du compte
  n’est affichée que pour un premier rendez-vous pris en ligne.
- **Fréquences globales** : un jour de visite par fiche et par date de
  rendez-vous terminé avec vente non annulée. Le délai moyen entre visites
  compte chaque intervalle une fois, globalement et par catégorie actuelle
  de prestation et de clientèle. Sans intervalle mesurable, le tableau indique « — ».
- **Par wilaya** : effectifs et parts des clients ayant eu une telle visite
  sur la période, selon la fiche principale, y compris « Non renseignée ».

**Avis clients.** Dans **Mes rendez-vous → Historique → Donner mon avis**,
le client peut noter un rendez-vous dès sa fin s’il l’a réservé en ligne
et qu’il n’est ni annulé ni marqué « non présenté ». Un déplacement ne
change pas l’origine de la réservation. Le lien `/espace-client?avis=…`
demande le compte ayant réservé ; il ne publie rien à lui seul. Le client
dispose de sept jours à compter de l’envoi de l’invitation ou, à défaut, de
la fin du rendez-vous. Il note l’accueil, la propreté, le cadre et l’ambiance
et la qualité de la prestation de 1 à 5 étoiles. Le commentaire est facultatif.
Un seul avis est possible par rendez-vous ; il reste modifiable pendant ce
délai tant qu’il est en attente de décision du salon.

**Clients → Mes avis** regroupe les avis à modérer, modérés et refusés, les
règles et les statistiques. L’alerte de l’en-tête ouvre les avis à traiter
et signale les modifications. Le salon a sept jours après le dépôt ou la
dernière modification pour valider avec ou sans réponse, ou refuser pour
un motif communiqué par e-mail : propos injurieux, menaçants, discriminatoires
ou illicites, spam, avis sans rapport avec la prestation ou contenu commercial.
Une note basse n’est pas un motif de refus. Seul le salon peut ajouter ou
modifier sa réponse publique.

**Après sept jours sans décision**, les notes sans commentaire sont publiées
au prochain passage du cron. Les textes restent privés et apparaissent dans
**Super-admin → Avis à modérer** pour une décision explicite. Seuls les avis
validés comptent dans la note publique. La fiche du salon affiche les avis
sans identité du client ; éviter les données personnelles dans les textes.
**Statistiques avis** filtre par date de dépôt ou de dernière modification
de l’avis, hors avis en attente. Inclure les refus dans ce rapport ne change
pas la moyenne publique. Un rendez-vous combiné compte une fois pour son
collaborateur et une fois par prestation.

**Périmètre de cette version :**
- Un agenda par établissement, avec plusieurs rendez-vous simultanés possibles
  si les collaborateurs sont différents. Un rendez-vous historique sans
  collaborateur assigné bloque temporairement tous les collaborateurs sur
  son créneau.
- Une plage continue et une pause facultative par jour pour le salon et chaque
  collaborateur, sans passage à minuit. La pause doit être complète et située
  strictement à l'intérieur de la plage de travail. Les horaires du
  collaborateur sont limités à l'intersection avec ceux du salon. Les pauses
  du salon bloquent toute l'équipe ; celles d'un collaborateur ne bloquent que
  sa colonne. Les créneaux commencent toutes les
  15 minutes depuis l'ouverture et doivent contenir toute la prestation.
- Les fermetures exceptionnelles du salon s'appliquent à toute l'équipe ;
  les absences individuelles couvrent des journées entières.
- Les dates sont calculées explicitement dans le fuseau `Africa/Algiers`.
  Réservation et modification de créneau possibles jusqu'à 60 jours à l'avance.
- La confirmation est immédiate à l'écran, sans validation manuelle
  supplémentaire du professionnel. Une file transactionnelle programme
  confirmation, modification, annulation et rappels à J−7 et J−1. Le cron
  les traite toutes les 15 minutes avec reprises progressives, jusqu'à cinq
  tentatives. Une modification invalide les rappels précédents et les
  reprogramme ; un rappel dont l'heure est déjà passée n'est pas envoyé.
  Configurez l'expéditeur et le cron ci-dessus : sans eux, les e-mails ne
  partiront pas. Aucun paiement n'est effectué en ligne.
- Les mutations d'agenda sont sérialisées par verrou InnoDB sur le salon et
  la disponibilité est revérifiée avant enregistrement pour éviter les
  doubles réservations. Une modification échouée conserve le rendez-vous initial.
- La modification ou l'annulation vérifie aussi la version du rendez-vous
  affiché : si un autre utilisateur l'a changé entre-temps, la demande est
  refusée. Le client doit actualiser sa liste et rouvrir le rendez-vous ; le
  professionnel doit actualiser son agenda avant de réessayer.
- La mise en file des courriels est dans la même transaction que le rendez-vous ;
  si elle échoue, la réservation est annulée aussi.
- Le prix et la durée sont figés pour une réservation existante. Une
  modification volontaire de la réservation adopte les caractéristiques
  affichées de la prestation choisie ; un changement de tarif ou de durée
  entre affichage et confirmation oblige à recharger la fiche.
- Dans **Réglages → Prestations**, le catalogue est regroupé par catégorie et
  indique la durée, le tarif et la visibilité en ligne. Dans **Collaborateurs**,
  la fiche permet de régler les horaires, les pauses et les prestations réalisées.
  Par défaut, toutes les prestations actuelles et futures sont autorisées.
  Décocher cette option pour sélectionner une ou plusieurs prestations précises.
  Les prestations masquées restent indisponibles à la réservation. Une modification
  des compétences n’annule pas les rendez-vous déjà pris. Sur ordinateur, la
  fiche s’ouvre à côté de la liste ; sur mobile, elle s’affiche seule.
- **Dupliquer** ouvre une copie modifiable et masquée par défaut. Elle n’est
  créée qu’à l’enregistrement, sans modifier l’original. Pour les collaborateurs
  ayant une liste de compétences, affecter la nouvelle prestation si nécessaire.
- **Modifier les tarifs en masse** dans **Réglages → Prestations** permet
  de filtrer par catégorie ou nom, puis de sélectionner les prestations.
  Les prestations masquées sont exclues par défaut. Augmenter ou diminuer
  en DA ou en pourcentage, ou fixer un tarif commun. Le nouveau prix est
  arrondi au dinar le plus proche (1 500 DA + 12,5 % → 1 688 DA).
  L’aperçu ne modifie rien. À la confirmation, un conflit de version ou
  un prix hors limites bloque tout le lot. En cas de réponse incertaine,
  **Réessayer** renvoie la même demande sans appliquer deux fois la variation.
- **Historique des tarifs** affiche les anciens et nouveaux prix par opération,
  y compris les modifications individuelles depuis la migration 037. Un
  changement de catalogue ne réécrit ni les RDV déjà pris ni les ventes.
  Une modification explicite de RDV utilise toujours les tarifs en vigueur.
- **Organiser les prestations** et **Organiser l’équipe** permettent de déplacer
  chaque ligne avec les flèches puis d’enregistrer l’ordre. Les éléments
  masqués ou inactifs conservent leur place sans redevenir réservables. Cet
  ordre s’applique aux listes de l’agenda, à la réservation et à la caisse,
  pas à l’ordre des prestations déjà enregistrées sur un rendez-vous.
  Si la liste a changé entre-temps, l’actualiser avant de recommencer.
- La **couleur dans l’agenda** se règle sur chaque prestation ou collaborateur.
  La première prestation du rendez-vous est prioritaire, puis la couleur du
  collaborateur, puis l’affichage BOOKILI. **Automatique** enlève la couleur
  choisie. Les couleurs ne modifient ni les tarifs ni l’état des paiements.
- Modifier des horaires ou masquer un salon ne supprime pas ses rendez-vous
  déjà confirmés. Les pauses nouvellement définies ne les annulent pas non plus ;
  les conflits existants restent visibles et doivent être gérés par le salon.
  Leur annulation reste possible même si le salon est masqué.
- Dans **Agenda**, le professionnel peut fermer une journée entière jusqu'à
  365 jours à l'avance, puis supprimer cette fermeture. Les nouvelles réservations
  et modifications vers cette journée sont bloquées. Une fermeture est refusée
  si des rendez-vous confirmés existent déjà ce jour : ils doivent d'abord être
  gérés individuellement. Aucun rendez-vous n'est annulé automatiquement.
  Le motif est privé ; les horaires hebdomadaires reprennent à la suppression.
- Dans **Agenda → Absences collaborateurs**, le professionnel peut enregistrer
  une absence couvrant une ou plusieurs journées, jusqu’à un an à l’avance.
  Elle bloque les nouveaux créneaux pour ce collaborateur et apparaît dans sa
  colonne d’agenda ; les motifs restent privés. L’ajout est refusé si des
  rendez-vous confirmés lui sont déjà attribués. La suppression rétablit ses
  disponibilités habituelles et n’annule jamais de rendez-vous.
- Dans la grille, un trait rose indique l’heure actuelle en Algérie sur la
  journée correspondante lorsqu’elle est affichée. Les colonnes d’un
  collaborateur absent sont ombrées ; ses horaires ne deviennent pas disponibles.
- Les créneaux libres de la grille sont accessibles au clavier : Tab atteint
  une colonne, puis les flèches haut/bas parcourent ses créneaux et Entrée
  ouvre le formulaire. Le créneau choisi reste à vérifier selon la durée des
  prestations avant confirmation.

## Produits et stocks professionnels

La rubrique **Caisse → État des stocks** permet de créer et modifier des produits
(nom, référence facultative, prix unitaire en DA et seuil d'alerte), puis
d'enregistrer des entrées ou sorties avec un motif obligatoire. Chaque produit
commence à zéro : l'approvisionnement initial est une entrée de stock.
Les quantités sont des unités entières, limitées à 1 000 000 par produit ;
le prix est un entier compris entre 0 et 10 000 000 DA.

Les mouvements sont historisés avec la date en heure d'Algérie, la variation
et le stock après mouvement. Ils ne sont ni modifiables ni supprimables :
une erreur se corrige par un mouvement inverse motivé. Les quantités et
l'historique sont enregistrés dans une même transaction ; les verrous
empêchent deux sorties concurrentes de rendre le stock négatif. Une même
demande réessayée avec sa clé d'origine n'est comptée qu'une fois.

Un produit dont la quantité est inférieure ou égale à son seuil est signalé
en stock bas. La recherche porte sur le nom et la référence, avec un filtre
stock bas et une option pour consulter les produits archivés. L'archivage
conserve le stock et l'historique, mais interdit les nouveaux mouvements ;
la réactivation est possible depuis le formulaire de modification.

L'export CSV reprend **tous** les produits du salon correspondant aux filtres,
et pas seulement la page affichée. Il utilise UTF-8 et le séparateur
point-virgule ; les textes pouvant être interprétés comme des formules sont
neutralisés. Les données d'un autre salon ne sont jamais exportées.

Une sortie saisie dans **Stocks** n’enregistre pas de vente. Les alertes sont
affichées dans l’espace professionnel, sans e-mail de stock.

## Vente et journal de caisse

La caisse utilise les mêmes groupes sur PC (panneau latéral) et mobile
(**Menu de caisse**) : Encaissement, Transactions, Rapports et Gestion des
stocks. Les statistiques avec filtre d’équipe sont dans Rapports et aussi
accessibles depuis la barre mobile.

Dans **Caisse → Nouveau ticket**, ajoutez des produits et des prestations actifs au
panier, puis indiquez le mode du règlement **déjà reçu**. Le serveur vérifie
les prix et les quantités. L’enregistrement fige le nom et le prix de chaque
ligne, et déduit les produits vendus dans la même transaction. Une réservation
ne crée pas de vente et ne modifie pas les stocks.

Un panier non enregistré reste en mémoire pendant les changements de rubrique
dans l’espace professionnel. **Reprendre le panier** restaure ses lignes,
quantités et mode de règlement sans créer de vente. Pour conserver un ticket
indépendant après rechargement, fermeture ou déconnexion, utilisez **Mettre
en attente** avant de quitter la caisse.

Dans **Agenda**, ouvrez le rendez-vous puis choisissez **Encaisser**. Les
prestations et leurs tarifs restent ceux de la réservation, même si le
catalogue a changé. **+ Ajouter un produit** permet de rechercher par nom ou
référence, de voir le stock et d’ajouter un article disponible. Modifiez sa
quantité ou retirez-le directement sur le ticket. La limite est de 20 lignes,
prestations comprises, et de 100 unités par produit dans la limite du stock.

Les produits ajoutés restent en mémoire séparément pour chaque rendez-vous.
En rouvrant **Encaisser** sur le même rendez-vous non modifié, choisissez
**Reprendre le panier** ou **Repartir des prestations seules**. Cette reprise
ne remplace pas le panier indépendant et ne survit pas au rechargement de
la page. **Mettre en attente** est réservé aux tickets indépendants.

Vérifiez les sous-totaux et le **Total du ticket** avant de **Confirmer le
règlement reçu**. Le stock n’est pas réservé. Si un prix a changé, retirez
puis ajoutez de nouveau le produit ; si le stock est insuffisant, réduisez la
quantité ou retirez la ligne. Aucune vente ni sortie de stock n’est enregistrée
tant que le ticket n’est pas accepté. Une carte cadeau s’applique au total
du ticket, le mode choisi servant au règlement du complément.

Le journal confirme le règlement et affiche le détail de la vente à côté des
opérations sur ordinateur et au-dessus sur mobile. **Retour à l’agenda**
permet de reprendre le planning. Un rendez-vous ne peut être encaissé qu’une
fois, même si la vente est ensuite annulée. En cas de réponse incertaine, utilisez
**Réessayer la même vente** pour conserver la même demande sans doublon.
Pour un rendez-vous déjà encaissé, **Voir la vente n° …** ouvre directement son
détail dans **Caisse → Journal de caisse**, même si la vente est ancienne ou annulée.
Cette consultation ne crée pas de nouveau règlement.

**Caisse → Journal de caisse** affiche les ventes et les annulations de la période,
avec un total net et un export CSV. L’annulation intégrale d’une vente est
motivée, remet les produits en stock, et ajoute une ligne négative datée
sans effacer la vente initiale. À utiliser seulement si les produits ont
été effectivement remis en stock. BOOKILI n’effectue ni paiement ni
remboursement bancaire ; ce journal interne n’est ni une facture ni un export
comptable réglementaire.

**Caisse → Synthèse** présente les ventes brutes, les annulations, le net des
règlements et une ventilation par jour. Les rendez-vous comptés ont un horaire
passé et sont confirmés ; BOOKILI ne suit pas encore la présence effective du
client.

**Caisse → Tickets en attente** permet de sauvegarder un panier, de le reprendre
ou de l’abandonner. Les tickets sont isolés par salon, versionnés pour éviter
les écrasements concurrents et réessayables sans créer de doublon après une
réponse réseau incertaine. Le stock n’est pas réservé lors de la mise en
attente ; prix, disponibilité et quantité sont revérifiés à l’encaissement, qui
marque le ticket payé dans la même transaction que la vente.

Le test `tests/cash.py` utilise les mêmes variables que `tests/bookings.py` et
nécessite sa propre base jetable et plusieurs workers PHP.

## Récupération du mot de passe

Les clients et les professionnels actifs peuvent demander un lien depuis
leur écran de connexion. Il expire après 30 minutes, ne fonctionne qu’une
fois et permet de choisir un nouveau mot de passe sans saisir l’ancien.
La réinitialisation invalide les anciennes sessions du compte. L’envoi est
immédiat (sans cron) et utilise `mail_from`, `mail_from_name` et `public_url`
dans la configuration privée. `public_url` doit être l’URL publique HTTPS
exacte, sous-dossier compris.

## Feuille de route

Le [comparatif par numéro de capture et l’ordre des travaux](CAHIER_DES_CHARGES.md)
centralisent les écarts, les décisions en attente et les critères de recette.

## État du projet

Le socle comprend la page d'accueil et sa FAQ, une recherche par catégorie et
les 58 wilayas algériennes, des formulaires d'inscription client et
professionnel, la connexion par mot de passe, le tableau de bord de validation
des demandes professionnelles, la création initiale du super-admin, la
personnalisation de l'image d'accueil, la gestion du téléphone et du mot
de passe client, la configuration du salon, l'annuaire et le parcours de
réservation avec notifications e-mail et rappels programmés, ainsi que la
gestion des produits, des stocks et des mouvements.
Il comprend également les cartes cadeaux, la répartition des rendez-vous par
collaborateur avec ses horaires hebdomadaires, la suspension/réactivation auditée des comptes, la gestion
manuelle des forfaits et règlements, l’export comptable interne et les
campagnes marketing avec consentement révocable.
Le schéma MySQL crée les tables `accounts`, `client_profiles`,
`registration_rate_limits`, `professional_applications`,
`professional_profiles`, `salons`, `salon_clients`, `salon_client_fields`, `salon_client_values`,
`services`, `staff_members`, `staff_services`, `platform_setup`,
`homepage_image`, `salon_hours`, `salon_closures`, `appointments`, `appointment_reviews`, `notification_outbox`,
`products`, `stock_movements`, `cash_sales` et `cash_sale_lines`.
Pour une
base ayant déjà reçu la première version du schéma MySQL, appliquez
`database/migrations/002_registration_auth.sql`, puis
`database/migrations/003_super_admin_setup.sql`,
`database/migrations/004_homepage_image.sql`,
`database/migrations/005_booking.sql`,
`database/migrations/006_appointment_notifications.sql` et
`database/migrations/007_inventory.sql`,
`database/migrations/008_salon_closures.sql` et
`database/migrations/009_cash_register.sql`,
`database/migrations/010_gift_cards.sql`,
`database/migrations/011_admin_billing.sql`,
`database/migrations/012_multi_staff.sql`,
`database/migrations/013_marketing_campaigns.sql`,
`database/migrations/014_staff_hours.sql`,
`database/migrations/015_password_reset.sql`,
`database/migrations/016_appointment_notes.sql`,
`database/migrations/017_appointment_services.sql` et
`database/migrations/018_cash_pending_tickets.sql` et
`database/migrations/019_professional_client_notes.sql` et
`database/migrations/020_agenda_display_settings.sql` et
`database/migrations/021_salon_booking_message.sql` et
`database/migrations/022_salon_public_profile.sql` et
`database/migrations/023_salon_photos.sql` et
`database/migrations/024_staff_absences.sql`,
`database/migrations/025_daily_schedule_pauses.sql` et
`database/migrations/026_campaign_request_key.sql` et
`database/migrations/027_cash_drawer.sql` et
`database/migrations/028_product_stock_settings.sql` et
`database/migrations/029_stock_counts.sql` et
`database/migrations/030_stock_suppliers.sql` et
`database/migrations/031_stock_orders.sql` et
`database/migrations/032_stock_batches.sql` et
`database/migrations/033_appointment_no_show.sql` et
`database/migrations/034_client_favorites.sql` et
`database/migrations/035_salon_clients_and_skills.sql` et
`database/migrations/036_client_fields_and_agenda.sql` et
`database/migrations/037_service_prices_and_waitlist.sql` et
`database/migrations/038_appointment_reviews.sql` et
`database/migrations/039_agenda_client_statistics.sql`, dans cet ordre,
uniquement si ces migrations ne sont pas déjà appliquées.
