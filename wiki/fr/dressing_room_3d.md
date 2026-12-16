# Cabine d'essayage 3D et Vue 3D

Inspectez vos vêtements un par un de près en 3D ou essayez des tenues complètes superposées sur votre avatar 3D personnel sous tous les angles.

## Vue d'ensemble

La **Cabine d'essayage 3D** (`3D Try-On`) vous permet de pivoter à 360°, de zoomer sur les matières, d'afficher ou de masquer des couches et d'observer le tombé d'une tenue complète sur votre avatar 3D avant de vous habiller. Lorsque vous souhaitez examiner une seule pièce isolée, comme un sweat à capuche, une chemise à col, une paire de talons, un sac ou un chapeau, **Vue 3D** (`3D View`) ouvre ce vêtement immédiatement sans attendre le chargement de l'avatar.

## Prérequis

- Un ou plusieurs vêtements enregistrés dans votre **Dressing** (ou prévisualisés dans **Ajouter un article**).
- Un navigateur moderne (Google Chrome ou Apple Safari) ou un appareil mobile prenant en charge le rendu graphique **WebGL**.
- *(Facultatif)* Des mensurations corporelles enregistrées dans votre **Profil** afin que l'avatar 3D corresponde à vos proportions, ainsi que des photos de face, de dos et de profil regroupées via **Groupes d'articles** (`Item Groups`) pour des textures 3D multi-angles.

## Instructions étape par étape

1. **Ouvrir l'Essayage 3D ou la Vue 3D autonome** :
   - **Essayage 3D d'une tenue complète** : Appuyez sur **Essayage 3D** (`3D Try-On`) depuis le **Planificateur de tenues**, les Tenues enregistrées ou les cartes du Styliste IA, ou appuyez sur **Cabine d'essayage 3D** (`3D Dressing Room`) dans votre **Dressing** ou l'écran d'aperçu **Ajouter un article** (sur mobile, ouvrez **Essayage 3D** depuis l'aperçu du Planificateur de tenues).
   - **Vue 3D d'un seul article** : Ouvrez la fiche détaillée d'un vêtement sur le Web et appuyez sur **Vue 3D** (`3D View`) pour l'inspecter immédiatement seul. Appuyez à tout moment sur **Afficher l'avatar** (`Show Avatar`) dans le studio pour voir comment il s'ajuste sur votre modèle 3D, ou sur **Vêtement seul** (`Garment Only`) pour masquer de nouveau l'avatar.
2. **Pivoter, zoomer et changer d'angle de caméra** :
   - Faites glisser n'importe où sur la zone d'affichage pour pivoter à 360°, pincez ou faites défiler pour zoomer, et utilisez les boutons de vue prédéfinis (**Corps entier** / `Full Body`, **Haut du corps** / `Upper Body`, **Bas du corps** / `Lower Body`, **Vue de profil** / `Side view`, **Vue de dos** / `Back view`, **Rotation 360°** / `360° Rotate` et **Réinitialiser** / `Reset`) pour cadrer chaque angle.
3. **Gérer les couches de la tenue** :
   - Dépliez **Couches de la tenue** (`Outfit Layers`) pour voir vos vêtements empilés dans l'ordre naturel d'habillage (des hauts et bas de base jusqu'aux manteaux, chaussures et accessoires).
   - Appuyez sur l'icône **Œil** à côté de n'importe quelle couche pour la masquer ou l'afficher temporairement, ou touchez la ligne d'un article pour ouvrir sa fiche complète.
4. **Utiliser les options intelligentes et alertes de conflit** :
   - Des boutons contextuels apparaissent automatiquement lorsque des articles compatibles sont portés : **Capuche relevée / Capuche baissée** (`Hood On / Hood Off` pour les sweats et manteaux à capuche), **Col ouvert / Col boutonné** (`Collar Open / Collar Buttoned` pour les chemises à col ; boutonné automatiquement avec une cravate) et **Bandana complet / Bandeau plié** (`Full Bandana / Folded Band` pour les bandanas et bandeaux).
   - Si votre tenue présente un conflit de superposition, activez **À ajuster** (`Needs Attention`) pour mettre en évidence l'article concerné directement en 3D.
5. **Afficher les photos multi-angles et un ajustement réaliste** :
   - Les articles associés avec des photos de face, de dos et de profil via **Groupes d'articles** (`Item Groups`) affichent de véritables textures photographiées sur chaque face ; les vêtements à photo unique génèrent automatiquement un dos propre et assorti.
   - Les chaussures à talons ajustent la posture et la taille de l'avatar, tandis que les chapeaux, hijabs, capuches, gants et chaussures fermées rentrent proprement les cheveux, mains ou pieds qui se superposent.

## Résultats attendus

**Vue 3D** ouvre immédiatement les vêtements individuels seuls, tandis qu'**Essayage 3D** restitue des tenues complètes superposées à 360° avec une rotation fluide, des préréglages de caméra, des interrupteurs de visibilité par couche et des commandes fonctionnelles pour capuche, col et bandana.

## Dépannage

- **Le studio 3D devient blanc après un changement d'onglet ou le verrouillage du téléphone** : Patientez brièvement pendant que la bannière automatique **Restauration du studio 3D...** (`Restoring 3D Studio...`) recharge la vue 3D. Sur mobile, appuyez sur **Réessayer** ou sur **Passer en 2D** pour revenir immédiatement à votre aperçu de tenue 2D sans perdre vos choix.
- **Le studio 3D ne s'ouvre pas du tout** : Vérifiez que **WebGL** / l'accélération matérielle est activée dans les paramètres de votre navigateur, ou essayez avec un navigateur ou un appareil plus récent.
- **Les boutons Capuche, Col ou Bandana n'apparaissent pas** : Ces commandes intelligentes ne s'affichent automatiquement que lorsque la tenue actuelle contient un vêtement compatible.

## Limites

- Les aperçus 3D Web et Mobile nécessitent du matériel et des navigateurs compatibles WebGL ; les appareils plus anciens sans prise en charge WebGL doivent utiliser l'aperçu 2D du Planificateur de tenues.
- Si un article ne dispose que d'une seule photo de face (et d'aucune photo de dos ou de profil associée via **Groupes d'articles**), le moteur 3D crée automatiquement un dos propre assorti au lieu d'afficher des motifs arrière photographiés.
- Sur l'application mobile, **Essayage 3D** s'ouvre actuellement depuis l'aperçu du **Planificateur de tenues** ; la **Vue 3D** autonome sur les fiches d'articles individuels est actuellement disponible sur le Web.
