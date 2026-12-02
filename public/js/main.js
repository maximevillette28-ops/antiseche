/* =========================================================================
   main.js — point d'entrée : attend les polices puis lance le jeu
   ========================================================================= */
(function () {
  function start() { AS.Game.init(); }
  // Les textures du tableau utilisent la police « Caveat » : on l'attend (max 1,5 s)
  const fontsReady = document.fonts && document.fonts.load
    ? Promise.race([
        Promise.all([document.fonts.load('48px "Caveat"'), document.fonts.load('40px "Luckiest Guy"'), document.fonts.load('40px "Baloo 2"')]),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    : Promise.resolve();
  fontsReady.then(start, start);
})();
