/* Réglages de la page Versus hébergée (GitHub Pages). Les valeurs déjà posées avant ce fichier sont conservées. */
window.DTVS_CFG=Object.assign({
  mainUrl:'../',           /* lien « Dice Throne » en haut à gauche : le site principal */
  turnApi:'https://dicethrone-m4.metered.live/api/v1/turn/credentials?apiKey=01d0a12aec451e76069765717a239d505d1c'   /* relais TURN (Metered, identifiant « dicethrone-versus ») : la clé ne donne accès qu'à ce credential */
  /* relayUrls:['wss://…/mqtt'],   brokers MQTT de signalisation (défaut : 3 brokers publics de Trystero) */
  /* Relais TURN, utilisé seulement quand la liaison directe entre deux navigateurs est impossible (NAT strict, 4G, pare-feu) ;
     les données restent chiffrées de bout en bout. Le bouton « Diagnostic de connexion » dit s'il est joignable.
     Service Metered (compte gratuit, dashboard.metered.ca) : turnApi ci-dessus renvoie la liste iceServers.
     Autre possibilité, identifiants fixes : turnConfig:[{urls:'turn:…',username:'…',credential:'…'}] */
},window.DTVS_CFG||{});
