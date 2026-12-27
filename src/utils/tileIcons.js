// Original vector drawings of national flags, with their native proportions.
// Keep emblems circular and stripes undistorted wherever these flags appear.
const rect = (fill,x,y,width,height) => `<rect fill="${fill}" x="${x}" y="${y}" width="${width}" height="${height}"/>`;
const path = (fill,d) => `<path fill="${fill}" d="${d}"/>`;
const dot = (fill,x,y,r) => `<circle fill="${fill}" cx="${x}" cy="${y}" r="${r}"/>`;
const tricolor = (a,b,c,w=30,h=20) => rect(a,0,0,w/3,h)+rect(b,w/3,0,w/3,h)+rect(c,2*w/3,0,w/3,h);
const bands = (a,b,c,w=30,h=20) => rect(a,0,0,w,h/3)+rect(b,0,h/3,w,h/3)+rect(c,0,2*h/3,w,h/3);
function star(x,y,r) {
  const points=Array.from({length:10},(_,i)=>{
    const a=-Math.PI/2+i*Math.PI/5, rr=i%2?r*.42:r;
    return [(x+Math.cos(a)*rr).toFixed(3),(y+Math.sin(a)*rr).toFixed(3)].join(',');
  }).join(' ');
  return `<polygon fill="#fff" points="${points}"/>`;
}
const spokes=Array.from({length:24},(_,i)=>{
  const a=i*Math.PI/12;
  return `<path d="M15 10L${15+2.55*Math.cos(a)} ${10+2.55*Math.sin(a)}" stroke="#000080" stroke-width=".23"/>`;
}).join('');
const flags = {
  Peru:{w:30,h:20,art:tricolor('#d91023','#fff','#d91023')},
  India:{w:30,h:20,art:bands('#ff9933','#fff','#138808')+
    `<circle cx="15" cy="10" r="2.75" fill="none" stroke="#000080" stroke-width=".4"/>`+spokes+dot('#000080',15,10,.4)},
  Brazil:{w:70,h:49,art:rect('#009c3b',0,0,70,49)+path('#ffdf00','M6 24.5L35 5.5L64 24.5L35 43.5Z')+
    dot('#002776',35,24.5,12.25)+path('#fff','M23.3 21.1Q36 19.1 46.9 28.1L46.1 30.1Q35.6 21.6 23.1 23.3Z')+
    [[28,28],[31,31],[35,28],[39,32],[42,29],[35,35],[38,25],[32,25],[40,19],[43,32]].map(([x,y])=>star(x,y,.58)).join('')},
  Italy:{w:30,h:20,art:tricolor('#009246','#fff','#ce2b37')},
  Germany:{w:100,h:60,art:bands('#161616','#dd0000','#ffce00',100,60)},
  Sweden:{w:32,h:20,art:rect('#006aa7',0,0,32,20)+rect('#fecc02',10,0,4,20)+rect('#fecc02',0,8,32,4)},
  'United States':{w:38,h:20,art:rect('#fff',0,0,38,20)+Array.from({length:7},(_,i)=>
    rect('#b22234',0,i*40/13,38,20/13)).join('')+rect('#3c3b6e',0,0,15.2,140/13)+
    Array.from({length:9},(_,row)=>Array.from({length:row%2?5:6},(_,col)=>
      star(1.25+col*2.52+(row%2?1.26:0),.68+row*1.17,.59)).join('')).join('')},
  France:{w:30,h:20,art:tricolor('#002395','#fff','#ed2939')},
  Japan:{w:30,h:20,art:rect('#fff',0,0,30,20)+dot('#bc002d',15,10,6)}
};

const painted = {
  go: 'go', jail: 'jail', 'go-to-jail': 'police', 'free-parking': 'park',
  'community-chest': 'chest', railroad: 'train', chance: 'chance',
  tax: 'tax', 'Luxury Tax': 'gem', utility: 'power', 'Water Works': 'water',
};


// Tax characters are drawn for MonoTrade: an empty wallet and a glum gem.
// Their expressions are decorative; the authoritative tax value remains text.
function taxCharacter(luxury) {
  const coins = `<circle cx="25" cy="6.5" r="4.1" fill="#ffe4a5" stroke="#996a45" stroke-width="1.2"/>
      <path d="M25 4.5v4" stroke="#996a45" stroke-width="1.15" stroke-linecap="round"/>
      <path d="m21 2-2 1m11 9 2-1" stroke="#ffe4a5" stroke-width="1.3" stroke-linecap="round"/>`;
  const face = `<g class="tax-face" fill="none">
      <ellipse cx="10.5" cy="18" rx="2.8" ry="3.2" fill="#fff8e7"/>
      <ellipse cx="18.5" cy="18" rx="2.8" ry="3.2" fill="#fff8e7"/>
      <circle cx="11.3" cy="18.7" r="1.5" fill="#233233"/>
      <circle cx="19.3" cy="18.7" r="1.5" fill="#233233"/>
      <path d="M7.8 14.4l4.9 1m3.9 0 4.6-1M12.5 24q2.5-3 5 0" stroke="#194350" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M7.9 21.5q-1.8 3.5 0 4.4q1.8-.9 0-4.4" fill="#8ad9f0"/>
    </g>`;
  const body = luxury
    ? `<path d="M8 9h13l6 7-12 14L2 16Z" fill="#9dbeb8" stroke="#194350" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="m8 9 6 7-12 0m19-7-7 7 13 0M14 16l1 14" fill="none" stroke="#dcece1" stroke-width="1.4" stroke-linejoin="round"/>`
    : `<path d="m4 11 17-4 4 6" fill="#bd6767" stroke="#102e38" stroke-width="1.7" stroke-linejoin="round"/>
      <rect x="2" y="11" width="26" height="18" rx="4" fill="#ff8882" stroke="#194350" stroke-width="1.6"/>
      <path d="M4 14h22" stroke="#ffc2b4" stroke-width="1.5"/>
      <path d="M24 19h5v5h-5a2.5 2.5 0 0 1 0-5" fill="#cf6e6d" stroke="#194350" stroke-width="1.2"/>
      <circle cx="25.4" cy="21.5" r=".9" fill="#ffc2b4"/>`;
  return `<svg class="board-svg-icon tile-art tax-character" viewBox="0 0 32 32" aria-hidden="true">${coins}${body}${face}</svg>`;
}

export function getTileIcon(space) {
  if (space.type === 'property' && Object.hasOwn(flags, space.country)) {
    const {w,h,art} = flags[space.country];
    return `<svg class="board-svg-icon tile-art city-flag" data-country="${space.country}"
      viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      ${art}
      <rect class="flag-edge" x="0" y="0" width="${w}" height="${h}" fill="none" stroke="#fff8e7" stroke-opacity=".42" stroke-width="1" vector-effect="non-scaling-stroke"/>
    </svg>`;
  }
  if (space.type === 'tax') return taxCharacter(space.name === 'Luxury Tax');
  const art = painted[space.name] ?? painted[space.type] ?? 'chance';
  return `<svg class="board-svg-icon tile-art painted-piece" viewBox="0 0 32 32" aria-hidden="true">
    <image href="/pieces/${art}.webp" width="32" height="32"/>
  </svg>`;
}
