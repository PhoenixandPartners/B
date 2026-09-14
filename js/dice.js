// Fair, uniformly-random dice using a cryptographically secure RNG.
// - In Node, delegates to crypto.randomInt(1,7), which itself uses rejection
//   sampling internally to avoid modulo bias.
// - In the browser, uses crypto.getRandomValues() with manual rejection
//   sampling over the byte range so every face has exactly equal probability
//   (a plain `byte % 6` would slightly favor faces 1-4 since 256 is not a
//   multiple of 6).
(function (global) {
  function browserRandomDie(cryptoObj) {
    const max = 256 - (256 % 6); // 252: largest multiple of 6 <= 256
    const arr = new Uint8Array(1);
    let byte;
    do {
      cryptoObj.getRandomValues(arr);
      byte = arr[0];
    } while (byte >= max);
    return (byte % 6) + 1;
  }

  function getRandomInt1to6() {
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('crypto');
        if (nodeCrypto && typeof nodeCrypto.randomInt === 'function') {
          return nodeCrypto.randomInt(1, 7);
        }
        if (nodeCrypto && nodeCrypto.webcrypto && nodeCrypto.webcrypto.getRandomValues) {
          return browserRandomDie(nodeCrypto.webcrypto);
        }
      } catch (e) {
        // fall through to browser path
      }
    }
    const cryptoObj = typeof crypto !== 'undefined' ? crypto : global && global.crypto;
    if (cryptoObj && cryptoObj.getRandomValues) {
      return browserRandomDie(cryptoObj);
    }
    throw new Error('No cryptographically secure RNG available in this environment.');
  }

  function rollDie() {
    return getRandomInt1to6();
  }

  function rollDice() {
    const d1 = rollDie();
    const d2 = rollDie();
    const isDouble = d1 === d2;
    return {
      values: [d1, d2],
      dice: isDouble ? [d1, d1, d1, d1] : [d1, d2],
      isDouble,
    };
  }

  const api = { rollDie, rollDice };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.Backgammon = global.Backgammon || {};
    global.Backgammon.Dice = api;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
