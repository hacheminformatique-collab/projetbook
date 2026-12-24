# Cahier des charges BOOKILI

## Comparaison du 24 décembre 2026

Les deux ZIP contiennent 81 captures professionnelles (2–82), deux captures
d’accueil (83–84) et le PDF Tableau de bord (une page). Les trois captures
jointes séparément (85–87) montrent l’annuaire BOOKILI **sur ordinateur**.
Les références restent hors du dépôt. La comparaison porte sur les fonctions
et l’organisation des écrans, pas sur une conformité au pixel près ni sur
l’état de l’hébergement. Les écrans étroits sont simulés, sans nouvelles
maquettes mobiles dans ce lot.

| Captures | Présent dans BOOKILI | Écart ou décision |
| --- | --- | --- |
| 2 · Agenda | Grille par collaborateur, ordre et couleurs personnalisables, calendrier, jour/semaine sur PC, filtres, pauses, absences, création, déplacement et compteur de liste d’attente. Les préférences restent actives entre rubriques. | Conserver la vue jour sur mobile. |
| 3–4 · Encaissement | Menu latéral groupé, tickets en attente, ajout de produits à l’encaissement du RDV sans modifier ses prestations, reprise des paniers séparés. | Étudier le rattachement d’un ticket indépendant à un client et le montant libre. |
| 5–7 · Transactions | Journal, règlements, fond de caisse, dépôts, retraits et remises en banque. | Comparer le comptage réel au solde attendu et clôturer une session. |
| 8 · Échéances | Enregistrement des règlements déjà reçus. | Gérer les échéances, paiements partiels, soldes, impayés et exports sans débit bancaire. |
| 9–11 · Indicateurs | Ventes, annulations, panier moyen, ventilation, comparaison, impression et CSV. | Compléter graphiques et détail horaire. Distinguer montants de caisse et chiffre d’affaires fiscal. |
| 12–14 · Détails | Rapports par collaborateur, prestation et produit. | Ventiler les remises et définir le coût d’achat historique avant de calculer les marges. |
| 15–19 · États | Règlements, mouvements d’espèces et cartes cadeaux en salon. | Restent les rapports par tranche horaire, session et carte ; pourboires à cadrer. Pas de HT/TVA/TTC sans validation. |
| 20–23 + PDF · Pilotage | Statistiques par période et équipe, panier moyen, taux de retour et ventes par catégorie. | Voir les critères du tableau de bord ci-dessous. |
| 24–28 · Cartes et cures | Cartes émises et expirées, soldes et export. | Isoler l’historique des utilisations et ses exports ; ajouter cures émises, consommées et expirées. |
| 29–32 · Stocks | Seuils, catégories, fournisseurs, commandes et réceptions, mouvements, comptages individuels et en masse. | Distinguer valorisation d’achat et de vente ; ajouter une vue consolidée des inventaires et de leurs écarts. |
| 33–35 · Clients | Création avec ou sans RDV, recherche, notes, historique, fusion réversible par salon, corbeille avec recherche et restauration, RDV depuis la fiche et accès direct sur mobile. | Séparer les fiches fusionnées avant suppression. Aucun RDV annulé ni compte supprimé. |
| 36–40 · Avis | Invitation, quatre notes, commentaire facultatif, alerte des avis nouveaux ou modifiés, modération, refus motivé, réponse, moyennes publiques et statistiques par prestation et collaborateur. | Après 7 jours sans décision, publier les notes seules ; réserver tout texte au super-admin jusqu’à sa décision. |
| 41–46 · Analyse clients | Top 100 par dépenses globales, prestations, produits ou jours de visite ; nouveaux clients par origine ; intervalles entre visites par catégorie de prestation et de clientèle ; répartition par wilaya. | Les produits encaissés avec un RDV sont attribués au client. Les ventes sans RDV restent hors classement. |
| 47–49 · Agenda | Catalogue, collaborateurs, compétences, horaires, ordre et couleurs de l’équipe et des prestations, duplication, tarifs en masse avec aperçu et historique, bouton d’ajout. Ordre, visibilité et couleurs des informations du RDV avec aperçu. | Les informations masquées restent accessibles dans la fiche du RDV. |
| 50–51 · Catalogue | Gestion des produits et des prestations. | Contenus de marque uniquement après accord des partenaires ; ne pas importer les médias des références. |
| 52–56 · Paramètres caisse | Cartes en salon et modes de règlement prédéfinis. | Remises en DA ou %, fidélité, forfaits, cures et modes personnalisés. L’achat en ligne reste en attente. |
| 57–60 · Établissement | Coordonnées, visibilité, message, descriptif, galerie modérée et couverture. | Lien CGV, recadrage et téléchargement ; localisation sur carte à cadrer. |
| 61 · Notifications | Envois transactionnels et suivi des échecs côté administration. | Préférences par événement, destinataires et cloche mobile. |
| 62–64 · Horaires | Horaires hebdomadaires, pauses, fermetures et affichage de la journée complète. | Horaires exceptionnels partiels, plage d’affichage personnalisée et activation des réservations indépendante de la publication. |
| 65–68 · Réservation | Fenêtre commune de 60 jours, premier collaborateur disponible, suggestion du prochain créneau libre et liste d’attente activable par salon. | Paramétrer délais, annulation, fréquence par prestation et jours fériés en Algérie. |
| 69–71 · Accès | Compte professionnel et équipe de planning distincts. | Comptes employés, permissions et révocation des sessions ; intégrations Google/Meta séparées. |
| 72 · RDV annulés | Journal des 30 derniers jours, recherche, auteur, origine et reprise après vérification des disponibilités. | Créer un nouveau RDV sur confirmation, sans réactiver ni supprimer l’original. |
| 73–78 · RDV | Non-présentations et taux de retour, filtre par équipe, statistiques accessibles sur PC et mobile. Origine du premier RDV dans les statistiques clients. | Ventiler l’ensemble des RDV par origine et tranche horaire, détailler les absences par prestation et collaborateur. |
| 79–81 · Occupation | Disponibilités et horaires connus. | Grille jour/heure et taux par prestation et collaborateur ; définir le temps disponible hors pauses, fermetures et absences. |
| 82 · Fiches | Coordonnées, notes privées, dépenses et fréquence. Champs privés du salon (texte, date, oui/non), visibilité et saisie obligatoire configurables. Catégorie de clientèle et wilaya de résidence facultatives. | Les champs du salon ne changent pas les données d’identité obligatoires du compte client. |
| 83–84 · Accueil | Recherche centrée « Salon ou prestation » puis « Ville en Algérie », couverture pleine hauteur, en-tête transparent puis clair, FAQ en dessous. | Conserver le rose BOOKILI et les raccourcis métiers sous la recherche plutôt que dupliquer le menu. Pas de bouton « Offrir » actif. |
| 85–87 · Annuaire | Cartes avec ou sans image, prochain créneau, favoris, commune, wilaya, catégorie, note minimale, tri par note, nombre d’avis, prix, disponibilité ou nom. Retour aux filtres, page, position et focus du salon. | Les deux ou quatre formulaires des captures 86–87 ne sont pas reproduits sur la version locale. Vérifier sur l’hébergement qu’une seule barre reste affichée après plusieurs recherches identiques. |

**Tableau de bord (20–23 et PDF).** Prévoir une vue imprimable affichant
période, équipe, inclusion des clients de passage, jours ouvrés et personnes
actives. Séparer prestations, revente et total en DA, par période, jour et
personne active, avec panier moyen et part de chaque activité. Distinguer
visites avec prestation et ventes seules, puis part des visites par famille de
services. Définir les dénominateurs et les catégories de clientèle avant de
calculer les ratios ; afficher « — » en l’absence de base de calcul. Les
exemples en euros et les classifications fiscales du PDF ne sont pas des
règles de calcul pour BOOKILI.

## Ordre des travaux

1. Comparaison des références reçues : synthèse ci-dessus ; fidélité sur appareils réels à confirmer.
2. Ergonomie : navigation, panier, recherche, progression, nouvelle réservation depuis l’historique, disponibilités, favoris et raccourcis de l’agenda intégrés. Restent les alertes métier (stock faible, impayés, notifications).
3. Agenda et fichier clients : fonctions intégrées, y compris l’analyse clients, l’ordre des informations dans les blocs et la reprise des RDV annulés. Recette sur appareils réels à confirmer.
4. Caisse : ajout de produits à l’encaissement d’un RDV intégré (lot 9). Prochaine priorité : remises en DA ou en pourcentage (lot 10), puis paiements partiels, échéances, impayés, fidélité, forfaits et justificatifs adaptés à l’Algérie.
5. Statistiques et réglages : indicateurs du PDF, occupation et paramètres de réservation.
6. Administration : accès employés, notifications, consultation des paiements et factures côté professionnel, règles d’abonnement avant automatisation.
7. Recette, optimisation et mise en production : voir la liste de contrôle en fin de document.
8. Applications Client et Pro sur Android et iOS après validation du web. Les PWA ne sont pas des versions publiées sur les stores.

La recherche par rayon de 5, 10 ou 30 km, les SMS, le push, les réseaux
sociaux et la publicité nécessitent un cadrage distinct.

## Priorité 1 — Espace professionnel mobile

| Lot | Exigences et critères de validation | Estimation |
| --- | --- | ---: |
| Navigation | Barre fixe **Agenda / Caisse / Statistiques / Réglages** utilisable au clavier et adaptée à la zone de sécurité de l’écran. Fichier clients accessible directement dans l’en-tête et depuis Réglages. Caisse organisée en Encaissement, Transactions et Stocks ; conserver les parcours depuis un rendez-vous, les tickets en cours et le bandeau PC. | 1–2 j |
| Agenda | Conserver le planning quotidien sur mobile et les vues existantes sur PC. Ajouter un panneau latéral de sélection de plusieurs collaborateurs ou de toute l’équipe. Vérifier les pauses, absences, créneaux et changements de date en heure d’Algérie. | À réestimer |
| Statistiques | Les raccourcis **Jour / Semaine / Mois / Année** sont des filtres de statistiques, pas des vues de rendez-vous. Ils couvrent la période en cours jusqu’à aujourd’hui, en heure d’Algérie (semaine à partir du lundi). Prévoir aussi une période personnalisée, les filtres d’équipe, le panier moyen, la ventilation prestations / produits / divers et un export dont le périmètre correspond à l’écran. Afficher en DA et distinguer chiffre d’affaires, encaissements et annulations. Ne pas assimiler un rendez-vous passé à une visite effective. Ne pas afficher HT, TVA ou TTC tant que leur calcul et leur définition ne sont pas validés. | 2–4 j |

La navigation mobile et les statistiques sont publiées sur GitHub. Le panneau
équipe de l’Agenda mobile est publié : il permet d’afficher un ou
plusieurs collaborateurs ou toute l’équipe, avec défilement horizontal si
nécessaire. Par défaut, une seule colonne est affichée pour garder le planning
lisible. Le filtre ne modifie ni la date ni la disponibilité des créneaux.

L’écran Statistiques et son CSV utilisent la même période et le même filtre
d’équipe. Une vente est attribuée d’après le collaborateur du rendez-vous
associé, jamais d’après le compte qui l’a encaissée ; sans collaborateur elle
est comptée dans « Non attribué ». Le panier moyen brut est calculé avant
annulations. La ventilation nette déduit les annulations à leur date et
classe notamment les cartes cadeaux émises dans « Divers ». Il s’agit de
ventes de caisse, pas d’un chiffre d’affaires fiscal.

## Détail des lots intégrés et migrations

Les premiers sous-lots de caisse sont publiés : **Règlements**
est distinct du journal et exportable par période et mode ; les annulations
sont déduites à leur date, avec les cartes cadeaux séparées des montants
encaissés. Les **cartes cadeaux en salon** sont filtrables sur les cartes
expirées et exportables sans code d’utilisation. Le **fond de caisse**
enregistre le montant initial une fois par journée (heure d’Algérie). Les
**mouvements d’espèces** sont horodatés et motivés ; les dépôts s’ajoutent
au solde, les retraits et remises en banque s’en déduisent. Les ventes en
espèces et leurs annulations sont comptées à leur date d’enregistrement,
sans inclure les cartes cadeaux utilisées. Le solde attendu n’est pas un
comptage réel. Les journées passées sont consultables en lecture seule.
Les échéances et les impayés restent à traiter.

Dans **Caisse → Rapports**, les sous-lots publiés sont les ventes
par prestation et par produit, et le journal des annulations de ventes.
Chaque vue se filtre par période et s’exporte en CSV. Les ventes utilisent
les libellés et prix enregistrés sur les tickets ; les annulations sont
comptées à leur date d’enregistrement, même si la vente est antérieure.
Le journal affiche le motif saisi et donne accès au détail de la vente.

Deux sous-lots de rapports sont publiés : ventes par collaborateur
(attribution d’après le rendez-vous) et comparaison avec la période précédente
de même durée. Les deux vues disposent d’un export CSV et ne nécessitent
pas de migration supplémentaire.

Deux sous-lots de stock sont publiés : catégories libres avec
filtre, et stock maximum facultatif avec alerte au-delà de la valeur définie.
Le maximum ne bloque pas les mouvements. Les deux champs figurent dans le
CSV des stocks et utilisent la migration `028_product_stock_settings.sql`.

Le comptage physique par produit et l’export filtrable de son historique sont
publiés. Un comptage consigne le stock avant, l’écart et le stock
compté, même si l’écart est nul. Un mouvement intervenu depuis l’affichage
impose de vérifier et de recompter. Migration : `029_stock_counts.sql`.

Publiés : l’annuaire des fournisseurs du salon et l’association d’un
fournisseur principal à un produit, avec filtre et export du stock. L’archivage
conserve les associations existantes. Migration : `030_stock_suppliers.sql`.

Publiés : saisie des commandes fournisseurs et réception partielle ou
totale. Chaque réception met à jour les stocks et leur historique ; il est
possible d’annuler le reste sans retirer les unités déjà reçues. Aucun envoi
au fournisseur ni paiement n’est déclenché. Migration : `031_stock_orders.sql`.

Publiés : les entrées et sorties de stock en masse, et le comptage
physique de plusieurs produits en une seule opération. Un aperçu présente les
quantités avant et après. Si une ligne a changé ou est invalide, le lot entier
est refusé ; chaque ligne validée apparaît dans l’historique du produit.
Migration : `032_stock_batches.sql`.

Publiés : le marquage « Non présenté » après la fin d’un rendez-vous,
avec correction possible et sans e-mail automatique ; et son décompte dans
les statistiques et le CSV, à la date du rendez-vous et par collaborateur.
Les rendez-vous passés non marqués ne sont pas automatiquement classés.
Migration : `033_appointment_no_show.sql`.

Publiés, sans migration supplémentaire : le taux de non-présentation (absences
marquées rapportées aux rendez-vous terminés non annulés) et le taux de
retour des clients (clients distincts ayant un rendez-vous terminé avec vente
non annulée et un précédent rendez-vous de même nature dans le salon, divisés
par tous les clients distincts avec rendez-vous terminé et vente non annulée
sur la période). Les deux indicateurs et leurs effectifs suivent les filtres
de période et d’équipe et figurent dans le CSV ; l’historique d’un client
peut précéder la période et ne dépend pas du collaborateur filtré.

Publiés dans la fiche client, sans migration supplémentaire : le
détail des dépenses liées aux rendez-vous (total, montant encaissé et cartes
cadeaux utilisées, hors ventes annulées) et la fréquence des visites (nombre
de jours de visite, dernière visite et intervalle moyen). La fréquence compte
seulement les rendez-vous terminés avec vente non annulée, une fois par jour.

Les favoris sont associés au compte client et accessibles dans l’annuaire,
sur la fiche du salon et depuis l’espace client. Migration : `034_client_favorites.sql`.
Les suggestions de créneaux respectent le choix du collaborateur et la durée
cumulée des prestations. Elles ne bloquent pas l’horaire avant confirmation.
Les raccourcis du planning ouvrent un nouveau RDV, la création d’un client
avec RDV ou la caisse, sans effacer un panier en cours.

La migration `035_salon_clients_and_skills.sql` reprend les clients de chaque
salon sans fusion automatique. Une fiche créée sans RDV est immédiatement
disponible dans l’agenda. Après comparaison et confirmation, la fusion réunit
les historiques et dépenses dans la fiche du salon sans modifier les comptes,
les notes d’origine ni les autres salons. La séparation est disponible depuis
la fiche principale. Le rapport de caisse continue à compter les comptes distincts.

Les collaborateurs réalisent toutes les prestations par défaut. Si le salon
définit des compétences, une réservation combinée exige une même personne
pour toutes les prestations. Cette règle s’applique aux suggestions, aux
créations et aux déplacements, sans annuler les rendez-vous existants.

La migration `036_client_fields_and_agenda.sql` s’applique une seule fois
après la 035. La corbeille et les champs supplémentaires sont propres au
salon. Restaurer une fiche rend ses données accessibles ; masquer un champ
ne supprime pas les valeurs saisies. Aucune saisie supplémentaire n’est
demandée au client en ligne.

Dans les réglages, le salon choisit l’ordre et les couleurs des collaborateurs
et prestations. À disponibilité égale, l’ordre de l’équipe départage les
collaborateurs. La couleur de la première prestation prime sur celle du
collaborateur. Une duplication prépare une nouvelle prestation masquée par
défaut et exige un enregistrement explicite, sans modifier l’original.

La migration `037_service_prices_and_waitlist.sql` s’applique une seule fois
après la 036. Le catalogue permet un ajustement en DA ou en pourcentage,
ou un prix commun. L’aperçu montre les différences après arrondi au dinar.
Les changements confirmés sont historisés par salon sans réécrire les RDV
ni les ventes. En cas de modification concurrente, revoir le catalogue avant
de confirmer une nouvelle proposition.

La liste d’attente est désactivée par défaut. Une journée complète peut
donner lieu à une demande si les horaires, pauses, compétences et absences
permettent un créneau en cas de désistement. Le salon peut inscrire un client
du fichier et le rappeler. Une inscription en ligne demande une seule alerte
transactionnelle via le cron existant `send-notifications.php`. La proposition
prépare un RDV sans le réserver. La confirmation d’un RDV correspondant
retire la demande ; sinon elle peut être retirée ou expire à la fin du jour
demandé. Vérifier la réception réelle et le lien HTTPS sur l’hébergement.

La migration `038_appointment_reviews.sql` s’applique une seule fois après
la 037. Elle distingue les nouveaux RDV pris en ligne de ceux saisis par
le salon, sans attribuer d’origine aux anciens RDV. Seul le client ayant
réservé en ligne peut noter une visite terminée, non annulée et sans
non-présentation. Le dépôt est accessible depuis l’historique ou l’invitation
envoyée via `send-notifications.php` à partir de 20 h, heure d’Algérie.
Le client dispose de sept jours après l’envoi ou, à défaut, la fin du RDV.

**Clients → Mes avis** : le salon a sept jours après le dépôt ou la dernière
modification pour approuver avec ou sans réponse ou motiver un refus notifié
par e-mail. La réponse reste modifiable par le salon.
Sans décision, le cron publie uniquement les notes sans commentaire. Les
textes restent privés dans **Super-admin → Avis à modérer** jusqu’à décision.
Les moyennes publiques excluent les avis en attente et refusés. L’option
d’inclusion des refus ne concerne que les statistiques du salon. Vérifier sur
l’hébergement les e-mails d’invitation et de refus et le retour après connexion.

L’annuaire utilise la même moyenne que la fiche du salon. Les seuils de
4,5, 4 et 3,5 incluent la note affichée. **Toutes les notes** conserve aussi
les établissements sans avis publié. Les cinq tris s’appliquent à toute la
recherche avant pagination, sans migration supplémentaire après la 038.

La migration `039_agenda_client_statistics.sql` s’applique une seule fois
après la 038. **Agenda → RDV annulés** affiche les annulations datées des
30 derniers jours. Pour les anciennes, seule la création du message
d’annulation de la même version du RDV permet de retrouver la date. L’auteur
reste inconnu. Une annulation non datée reste dans l’historique, hors journal.
La reprise prépare un nouveau RDV aux conditions actuelles. Elle exige une
confirmation et ne peut créer qu’un seul remplaçant par annulation.

**Réglages → Affichage agenda** permet de déplacer et masquer les informations
du bloc et de désactiver les couleurs personnalisées sans les effacer.
L’aperçu suit les mêmes règles d’affichage que le planning.

**Clients → Statistiques clients** distingue les dépenses à la date de vente,
le premier RDV confirmé même sans vente et les visites terminées avec vente
non annulée. La fréquence compte les jours distincts et l’intervalle moyen
entre deux visites. Les fiches fusionnées comptent une fois et les fiches
supprimées sont exclues. Les catégories de clientèle et les wilayas de
résidence sont privées au salon, facultatives et jamais déduites de l’identité.

**Lot 9 — Encaissement d’un RDV avec produits**, sans migration supplémentaire
après la 039. Dans **Agenda → Encaisser**, les prestations restent au tarif
réservé. Les produits sont recherchés par nom ou référence et leurs quantités
restent modifiables. Le panier est conservé en mémoire par version du RDV,
séparément du ticket indépendant. À la confirmation, la caisse vérifie les
prix et stocks actuels des produits, enregistre une seule vente et met à jour
les stocks et le solde cadeau dans la même transaction. L’annulation intégrale
restaure les quantités et le crédit utilisé sans effacer le ticket d’origine.

## Paiements à garder en attente

**Tap to Pay sur iPhone**, **terminal de paiement**, **paiement en ligne** et
**achat public de cartes cadeaux** ne sont pas activés. Ils peuvent être
affichés avec la mention **« (bientôt disponible) »**, en texte non interactif,
sans bouton trompeur, collecte de paiement ni engagement de date. Conserver
l’enregistrement des paiements sur place et les cartes cadeaux utilisées en
salon. Chiffrer les intégrations après validation des prestataires, des
appareils pris en charge et des conditions applicables en Algérie.

## Recette et suivi

- Distinguer maquette, intégration locale, validation métier sur une base
  jetable, publication GitHub et déploiement. Un test avec réponses simulées
  n’atteste pas les mutations SQL ni le fonctionnement sur iPhone réel.
- Rejouer sur PC et mobile les entrées de menu existantes et les parcours
  agenda → encaissement → journal, compte client et modération.
- Garder la recette cPanel pour la fin : sauvegarde, restauration de test,
  migrations nécessaires, déploiement de `dist/`, HTTPS, courriels, cron et
  parcours de bout en bout. Faire la revue de sécurité et la validation
  légale et fiscale avant le lancement.
