// Intentionally small, flat cut-paper shapes. The head, hat and eyes mount as one
// inline drawing, so a delayed network request can never reveal eyes on their own.
const visitors = [
  {hair:'part',   ink:'#262b25', skin:'#ae9374', coat:'#544e40', shirt:'#968d6d', width:1.02, style:'lapels'},
  {hair:'bob',    ink:'#302722', skin:'#b39476', coat:'#5a4140', shirt:'#aa9674', width:.93, style:'round'},
  {hair:'crop',   ink:'#202622', skin:'#80634f', coat:'#3d514c', shirt:'#827964', width:1.08, style:'knit'},
  {hair:'braid',  ink:'#483b31', skin:'#b69f81', coat:'#4c5546', shirt:'#afaa8d', width:.94, style:'lapels'},
  {hair:'recede', ink:'#595847', skin:'#ab8565', coat:'#414645', shirt:'#89856f', width:.99, style:'knit', glasses:true},
  {hair:'fringe', ink:'#252a25', skin:'#95725a', coat:'#3c494c', shirt:'#86665b', width:1, style:'round', glasses:true}
];

const officers = {
  supervisor: {ink:'#414136', skin:'#a29475', coat:'#374139', shirt:'#ada482', width:1, senior:true},
  'guard-left': {ink:'#1d211c', skin:'#9d8569', coat:'#2b332f', shirt:'#88846e', width:1.06, guard:true},
  'guard-right': {ink:'#21211c', skin:'#796151', coat:'#272f2c', shirt:'#93876e', width:1.12, guard:true}
};

const cuts = {
  part: 'M79 93 72 57 83 35 104 23 136 22 160 39 168 54 160 91 155 66 144 52 120 60 94 58 84 74 83 94Z',
  bob: 'M69 127 64 73 69 47 94 24 126 19 147 25 169 53 174 128 149 138 159 91 154 71 133 57 121 44 114 58 90 74 83 107 94 141Z',
  crop: 'M79 94 71 57 76 39 88 38 91 28 110 29 117 20 130 25 144 22 164 40 169 64 160 93 156 65 148 56 134 58 115 54 95 58 84 65Z',
  braid: 'M78 114 68 66 73 48 97 27 115 25 125 20 151 30 171 48 174 70 159 109 157 72 147 55 127 46 86 72Z',
  recede:'M76 94 68 71 71 49 78 40 75 29 90 32 105 26 119 29 141 27 161 37 167 72 160 99 154 77 150 60 146 45 128 40 110 46 92 45 86 58 83 92Z',
  fringe: 'M71 114 67 55 82 34 105 23 140 24 164 41 171 69 168 128 158 108 154 69 139 67 135 55 132 68 108 70 103 60 100 70 86 71 85 116Z'
};

function jacket({coat,shirt,skin,style,senior,guard,hair,ink}) {
  const uniform = senior || guard;
  const base = style === 'knit' ? 148 : 157;
  return `
    ${hair === 'braid' ? `<path fill="${ink}" d="M151 84 165 104 162 117 172 131 165 147 173 158 160 192 145 180 143 132Z"/>` : ''}
    <path fill="${skin}" d="M95 111 143 116 147 161 122 194 91 163Z"/>
    <path fill="#17211d" opacity=".58" d="m94 121 50 5 1 18-42 12-11-5Z"/>
    <path fill="${coat}" d="M-4 297 7 224Q9 203 33 189L89 ${base} 147 ${base-3} 210 188Q230 200 234 227L247 298Z"/>
    <path fill="#0c1917" opacity=".32" d="M113 182 145 160 210 188 227 204 239 256 244 296 128 296Z"/>
    <path fill="#0e1917" opacity=".38" d="M8 291 33 211 41 235 36 292ZM205 209 216 230 234 292 201 292Z"/>
    <path fill="none" stroke="#b4a87f" opacity=".3" d="M32 214 24 286M205 212 217 288M42 191 81 174M128 240 130 288"/>
    ${style === 'knit' ? `
      <path fill="${shirt}" d="M86 144 149 142 154 168 120 191 85 164Z"/>
      <path fill="#1e2824" d="M75 163 120 186 159 160 174 170 119 207 64 172Z"/>
      <path stroke="#141811" fill="none" opacity=".48" stroke-width="1.5" d="m90 154 61-3m-62 7 61-4m-54 9 50-4m-38 75 49-1"/> ` :
      style === 'round' ? `
      <path fill="${shirt}" d="M88 153 Q121 190 149 151L160 163Q116 223 77 164Z"/>
      <path fill="none" stroke="#baa07b" opacity=".44" d="M74 167Q121 228 164 165M115 198 116 294"/>
      <path fill="none" stroke="#141e1a" opacity=".4" d="M57 188 87 213M182 183 153 213"/>
      <g fill="#a89773"><circle cx="124" cy="213" r="2.5"/><circle cx="124" cy="239" r="2.5"/></g>` : `
      <path fill="${shirt}" d="M88 155 119 167 148 153 122 222Z"/>
      <path fill="${uniform ? '#342b27' : '#4e473d'}" d="M107 172 119 167 130 173 123 183 132 217 121 233 109 216 116 184Z"/>
      <path fill="#c2b795" d="M91 144 119 167 103 184 87 158ZM145 143 119 167 134 182 151 158Z"/>
      <path fill="#222d27" d="M85 153 121 226 67 192 76 184 55 180Z"/>
      <path fill="#556050" d="M151 150 184 179 161 182 171 192 121 226Z"/>
      <path fill="none" stroke="#b6a57d" opacity=".41" d="M85 153 121 226 151 150M66 192 119 230 171 192"/>
      <path fill="#b7a676" d="M121 246h6v6h-6ZM122 275h6v6h-6Z"/>
    `}
    ${uniform ? `<path fill="#5b604a" d="M9 209 17 195 57 176 66 181 34 200ZM173 180 183 175 222 193 231 207 202 198Z"/>
      <path fill="#b5a474" d="M49 220 84 217 84 223 49 226ZM155 215 191 219 190 225 155 221Z"/>
      <path stroke="#151e1a" opacity=".8" d="m45 236 44-3-5 8-31 2ZM151 231l45 5-9 8-31-4Z"/>
      ${senior ? '<path fill="#965546" d="m156 215 12 1-1 6-12-1Z"/><path fill="#c3b481" d="M50 187l6-4 5 2-6 5ZM183 182l6 3-4 4-7-4Z"/>' : ''}` : ''}`;
}

function eyes({guard,senior,glasses,hair}) {
  if (guard) return `<path fill="#141c1a" d="M74 76 117 81 123 80 164 76 158 93 132 94 122 84 116 84 110 95 82 94Z"/>
    <path fill="#575b4d" d="M80 79 108 82 86 85ZM129 83 158 79 135 86Z"/>`;
  const worried = hair === 'bob' || hair === 'part' || hair === 'braid';
  return [0,1].map(i=>`<g transform="${i ? 'translate(240 0) scale(-1 1)' : 'translate(0 1)'}">
    <path fill="#423d30" opacity=".48" d="M81 80 91 74 111 79 115 91 99 96 88 91Z"/>
    <path fill="#242720" d="${worried ? 'M85 79 109 69 113 75 94 78Z' : 'M84 73 112 76 115 81 91 78Z'}"/>
    <g class="actor-eyes">
      <path fill="#dbd2ae" d="M89 86Q99 78 111 86Q104 92 89 86Z"/>
      <circle class="actor-gaze${i ? ' mirrored' : ''}" cx="101" cy="85.5" r="3.55" fill="#121916"/>
      <path fill="#282822" d="M88 86Q95 78 108 82L112 86Q101 81 88 86Z"/>
    </g>
    <path fill="none" stroke="#483c30" opacity=".64" stroke-width="1.4" d="M92 91 105 93 110 91${senior?'M88 88 84 89M92 94 101 96':''}"/>
  </g>`).join('') + (glasses ? `<path stroke="#34332a" fill="none" stroke-width="2.5" d="M85 78 114 79 113 93 106 98 91 97 85 92ZM125 79 155 78 154 91 149 97 132 97 126 92ZM114 82 126 82M85 80 77 77M155 80 162 76"/>` : '');
}

function face(person) {
  const {ink,skin,senior,guard,hair,width} = person;
  const angular = senior || guard || hair === 'crop';
  return `<g transform="translate(120 0) scale(${width} 1) translate(-120 0)">
    <path fill="${ink}" d="M72 86 72 54 97 30 144 31 167 54 164 94 150 120 81 118Z"/>
    <path fill="${skin}" d="m83 87-12-5 1 14 6 11 8 1ZM158 87l12-5-3 18-9 7-7-8Z"/>
    <path fill="${skin}" d="M78 69 88 41 118 32 149 41 162 68 155 112 ${angular ? '148 130 130 142 105 139 86 121' : '142 124 124 140 111 139 87 119'}Z"/>
    <path fill="#232920" opacity=".3" d="M121 44 152 50 162 66 155 111 143 126 121 140 110 139 91 119 109 126 119 124 129 126 136 110 125 101 122 80Z"/>
    <path fill="#362f26" opacity=".27" d="M80 92 103 101 89 112ZM136 101 157 91 150 110 142 116Z"/>
    <path fill="#d8bd8b" opacity=".34" d="M84 66 112 49 119 67 108 70 92 69ZM89 96 101 99 91 100Z"/>
    ${senior || guard ? `<path fill="#23291e" opacity=".46" d="M77 55 160 54 157 77 96 70 81 81Z"/>
      <path fill="#2e3026" opacity=".5" d="M97 68 125 66 139 69 107 68ZM104 72 125 70 114 72Z"/>` : ''}
    <path fill="#473d30" d="M122 80 119 99 127 103 116 105 112 102 117 99Z"/>
    <path fill="#d1b887" opacity=".46" d="m116 85-6 15 6-2Z"/>
    ${eyes(person)}
    ${senior || hair === 'recede' ? '<path fill="#443a2f" opacity=".75" d="M106 103 98 118 100 108ZM131 105 141 116 137 108ZM109 122 125 123 119 125Z"/>' : ''}
    <path fill="#422f28" d="${hair==='bob' || hair==='fringe' ? 'M106 116 116 112 124 113 131 116 116 118Z' : 'M104 118 112 114 128 114 135 117 122 116 112 117Z'}"/>
    ${hair === 'recede' ? '<path fill="#514c3e" d="M101 116 109 108 124 108 137 116 119 113Z"/>' : ''}
    ${hair ? `<path fill="${ink}" d="${cuts[hair]}"/><path fill="#a99a77" opacity=".19" d="M77 56 90 37 111 30 88 44ZM139 34 157 45 161 56Z"/>` :
    `<path fill="#242b23" d="M75 90 69 52 84 48 81 86ZM160 87 154 48 169 52 165 85Z"/>
      <path fill="${senior ? '#3e493a' : '#272e29'}" d="M68 49 64 31 83 16 127 7 165 18 176 33 168 51 160 62 79 61Z"/>
      <path fill="#758069" opacity=".39" d="M65 32 84 16 128 8 163 18 97 21Z"/>
      <path fill="#20271f" d="M70 41 114 37 169 41 166 56 72 55Z"/>
      <path fill="#101813" d="M62 54 108 50 164 54 176 59 146 63 85 62Z"/>
      <path fill="#a99b69" d="M69 52 111 48 166 51 166 53 112 50 70 54Z"/>
      <path fill="#b8aa7c" d="M118 23 129 33 119 45 108 34Z"/><path fill="#675f40" d="M118 27 125 33 118 40Z"/>
      ${senior?'<path fill="#90896a" d="M74 64 82 62 81 85ZM157 63 164 62 158 85Z"/>':''}`}
    </g>`;
}

export function portrait(role, actor) {
  const person = role === 'visitor' ? visitors[actor - 1] : officers[role];
  return `<div class="actor actor-${role}" data-actor="${role}" aria-hidden="true">
    <div class="actor-body">
      <svg viewBox="0 0 240 288" focusable="false">
        ${jacket(person)}
        <g class="actor-head">${face(person)}</g>
      </svg>
    </div>
  </div>`;
}
