// Original vector panorama. Regenerate with node tools/landscape.js.
const fs = require('fs');
let seed = 93841;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
function ridge(y, color, rough, trees) {
  let line = 'M0 280',
    forest = '',
    height = 0;
  for (let x = 0; x <= 800; x += 4) {
    height = height * 0.75 + (rand() - 0.5) * rough;
    const yy = Math.round(y + height + Math.sin(x / 65) * 12 + Math.cos(x / 36) * 7);
    line += 'L' + x + ' ' + yy;
    if (trees && rand() < 0.73) {
      let h = Math.round((0.18 + rand() * 0.95) * trees);
      forest +=
        '<path d="M' +
        x +
        ' ' +
        (yy + 6) +
        'l-3 -6 2 0 -2 -4 2 0 1 -' +
        h +
        ' 2 ' +
        h +
        ' 1 4 -2 0 4 6Z"/>';
    }
  }
  return '<g fill="' + color + '"><path d="' + line + 'L800 280Z"/>' + forest + '</g>';
}
const img = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 260" width="800" height="260">
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#58b4af"/><stop offset=".52" stop-color="#f4dfac"/><stop offset=".83" stop-color="#99d4be"/></linearGradient>
<radialGradient id="halo"><stop stop-color="#fff3be" stop-opacity=".85"/><stop offset="1" stop-color="#ffdd95" stop-opacity="0"/></radialGradient>
<linearGradient id="sea" x2=".25" y2="1"><stop stop-color="#a6d7bb"/><stop offset="1" stop-color="#278b87"/></linearGradient>
<path id="bird" d="M0 0Q9 0 15 5Q22 -2 34 -3L23 2 18 7 21 9 14 8 10 5Z"/>
<path id="sauro" d="M0 14C41 20 68 4 94 1C119 -2 132 7 147 0C171 -14 167 -72 185 -83C194 -90 206 -84 207 -78C208 -72 199 -74 192 -74C180 -70 188 -15 165 11Q158 21 157 33L161 60H147L142 38L135 35L130 60H118L122 36Q106 39 99 34L88 58H75L82 31L79 27L67 51L56 52L68 22Q65 14 49 18Q15 22 0 14Z"/>
</defs>
<path fill="url(#sky)" d="M0 0H800V260H0Z"/><circle cx="554" cy="95" r="168" fill="url(#halo)"/><circle cx="554" cy="95" r="49" fill="#fff3c8"/>
<g fill="#fff5d3" opacity=".45"><path d="M285 45l78 -7 30 1 45 -7 53 6 -34 5zM547 72l101 -8 57 6 -52 4zM473 92l38 -4 70 5 -52 2zM658 32l62 -12 80 7v6z"/></g>
<path fill="#78aaa0" d="M0 129L228 67 316 100 423 47 461 76 492 84 533 116 568 126 613 93 645 89 679 53 718 72 758 22 800 39V230H0Z"/>
<path fill="#548f88" d="M355 135L423 47 402 89 440 84 447 97 462 99 505 160Z M600 148L679 53 678 78 690 76 698 106 758 22 737 84 800 44V191Z"/>
${ridge(150, '#407f76', 9, 4)}
${ridge(170, '#266b65', 6, 8)}
<path fill="url(#sea)" d="M0 178H800V260H0Z"/>
<path fill="#f8e7b8" opacity=".65" d="M506 179h94l-53 2 24 1 -8 2 25 1 -70 2 36 2 -17 2 47 1 -33 4 6 2 -22 1 13 -6 -36 -4 30 -3 -8 -2 27 -2Z"/>
<path fill="#215952" d="M800 153H681l-11 -6 -29 3 -23 16 -43 7 -9 7 92 2 -44 3 186 12Z"/>
<g fill="#123f3b"><use href="#sauro" transform="translate(544 134) scale(.81)"/><use href="#sauro" transform="translate(677 163) scale(.38)"/>
<use href="#bird" transform="translate(472 51) rotate(-9) scale(.83)"/><use href="#bird" transform="translate(512 67) scale(.5)"/><use href="#bird" transform="translate(449 72) rotate(6) scale(.4)"/></g>
<path d="M800 185L723 177 683 181 618 178 579 187 530 197 636 200 589 213 800 252Z" fill="#103e3b"/>
<g fill="#0a3534"><path d="M800 0l-32 0 -9 24 17 -5 -6 12 17 -4 -9 28 21 -11Z M795 13Q762 113 766 210H778Q776 100 800 36Z"/>
${Array.from({ length: 35 }, (_, i) => '<ellipse transform="translate(' + (739 + rand() * 70).toFixed(0) + ' ' + (11 + rand() * 20).toFixed(0) + ') rotate(' + Math.round(rand() * 140) + ')" rx="' + Math.round(rand() * 22 + 6) + '" ry="5"/>').join('')}</g>
${ridge(240, '#104b46', 9, 15)}
${ridge(255, '#082f30', 7, 12)}
</svg>`;
fs.writeFileSync('web/island.svg', img);
