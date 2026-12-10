// One HTML page per demo dish card. Usage: node make-html.js <outDir> (reads cards.json)
const fs = require('fs');
const cards = require('./cards.json');
const tones = {
  pizza: ['#ffecd2', '#fcb69f'], burger: ['#fddb92', '#f6a96b'], dessert: ['#fbc2eb', '#f6d5f7'], drink: ['#c2e9fb', '#a1c4fd'],
  healthy: ['#d4fc79', '#96e6a1'], snack: ['#ffe29f', '#ffa99f'], main: ['#ffd3a5', '#fd6585'], bar: ['#e0c3a8', '#a77c5a'],
};
for (const c of cards) {
  const [a, b] = tones[c.tone] || tones.main;
  fs.writeFileSync(`${process.argv[2]}/${c.slug}.html`, `<!doctype html><meta charset="utf-8"><style>
  html,body{margin:0;width:800px;height:600px;overflow:hidden}
  body{background:linear-gradient(135deg,${a},${b});display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:-apple-system,"Helvetica Neue",Arial,sans-serif}
  .e{width:300px;height:300px;filter:drop-shadow(0 18px 24px rgba(0,0,0,.18))}
  .n{margin-top:36px;font-size:46px;font-weight:700;color:rgba(40,30,30,.82);text-align:center;padding:0 40px}
  </style><img class="e" src="https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${c.twemoji}.svg" alt=""><div class="n">${c.label}</div>`);
}
console.log(cards.length, 'pages');
