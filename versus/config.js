/* Réglages de la page Versus hébergée (GitHub Pages). Les valeurs déjà posées avant ce fichier sont conservées. */
window.DTVS_CFG=Object.assign({
  mainUrl:'../',           /* lien « Dice Throne » en haut à gauche : le site principal */
  /* relayUrls:['wss://…/mqtt'],   brokers MQTT de signalisation (défaut : 3 brokers publics de Trystero) */
  /* relais TURN de secours, utilisé seulement quand la liaison directe entre deux navigateurs est impossible (NAT strict, 4G, pare-feu).
     Serveur public gratuit « Open Relay » : le bouton « Diagnostic de connexion » indique s'il est joignable.
     Pour un relais à toi : remplace par [{urls:'turn:…',username:'…',credential:'…'}]. Les données restent chiffrées de bout en bout. */
  turnConfig:[{urls:['turn:openrelay.metered.ca:80','turn:openrelay.metered.ca:443','turn:openrelay.metered.ca:443?transport=tcp','turns:openrelay.metered.ca:443?transport=tcp'],username:'openrelayproject',credential:'openrelayproject'}]
},window.DTVS_CFG||{});
