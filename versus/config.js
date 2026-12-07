/* Réglages de la page Versus hébergée (GitHub Pages). Les valeurs déjà posées avant ce fichier sont conservées. */
window.DTVS_CFG=Object.assign({
  mainUrl:'../'            /* lien « Dice Throne » en haut à gauche : le site principal */
  /* relayUrls:['wss://…/mqtt'],   brokers MQTT de signalisation (défaut : 3 brokers publics de Trystero) */
  /* Relais TURN, utilisé seulement quand la liaison directe entre deux navigateurs est impossible (NAT strict, 4G, pare-feu) ;
     les données restent chiffrées de bout en bout. Le bouton « Diagnostic de connexion » dit s'il est joignable.
     Service gratuit (Open Relay de Metered, 20 Go/mois) : compte sur dashboard.metered.ca, puis colle ici l'adresse de la forme
       turnApi:'https://TONAPP.metered.live/api/v1/turn/credentials?apiKey=TA_CLE'
     ou, avec des identifiants fixes : turnConfig:[{urls:'turn:…',username:'…',credential:'…'}] */
},window.DTVS_CFG||{});
