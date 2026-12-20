// Original vector scene. Fixed coordinates keep the skyline stable across renders.
function Tree({x,y,scale}:{x:number;y:number;scale:number}) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`} stroke="currentColor" strokeLinecap="round" fill="none">
    <path d="M0 5 Q-7 -75 2 -117 T-10 -230 M-2 -66 Q37 -114 50 -172 M0 -105 Q-36 -124 -59 -177" strokeWidth="8"/>
    <path d="M1 -150 L-30 -192 -34 -235 M1 -125 L32 -180 37 -217 M-38 -146 L-79 -157 -103 -196 M26 -106 L69 -131 85 -160 M45 -156 L69 -186 74 -221 M-8 -215 L13 -255" strokeWidth="3.4"/>
    {[[32,-180],[37,-217],[-59,-177],[-30,-192],[-34,-235],[69,-186],[85,-160],[-79,-157],[-10,-230]].map(([a,b],i)=>
      <path key={i} transform={`translate(${a} ${b}) scale(${a<0?-1:1} 1)`} d="M0 0l-7 -34 4 -20 M-5 -23l-17 -24 M0 0l31 -27 10 -26 M19 -17l29 -7 M10 -9l1 -19" strokeWidth="1.6"/>)}
  </g>
}

function Lamp({x,y,s}:{x:number;y:number;s:number}) {
  return <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path fill="#102a30" d="M-9 0v-11h4l3 -158h4l3 158h4V0M-5 -164l-7 -26h24l-7 26M-15 -191l15 -12 15 12"/>
    <path fill="#fff6c8" d="M-9 -188h18l-5 20h-8Z"/>
    <circle cy="-177" r="110" fill="url(#lit)"/>
    <ellipse cy="20" rx="64" ry="8" fill="url(#lit)" opacity=".52"/>
  </g>
}

function Walker({x,y,s,coat}:{x:number;y:number;s:number;coat:string}) {
  return <g transform={`translate(${x} ${y}) scale(${s})`}>
    <ellipse rx="32" ry="4" fill="#01171d"/>
    <path fill="#081d23" d="M-14 -47h28L9 -8l6 8H1L-3 -33 -12 0h-12l5 -6Z"/>
    <path fill={coat} stroke="#e5ae65" strokeWidth="1" d="M-13 -91q12 -10 26 2l11 48 -13 4 -26 -3 -9 -6Z"/>
    <circle cy="-103" r="12" fill="#102128"/>
    <path fill="#081d23" d="M-12 -108q7 -19 22 -3l3 10 -25 1Z M-14 -86l-9 43 9 4 8 -38"/>
    <path fill="#ce7642" d="M-15 -96q14 4 28 -1l3 10 -28 2 -8 27 -1 -27Z"/>
  </g>
}

export default function Night(){
  return <svg className="night-art" viewBox="0 0 1400 650" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stopColor="#071e29"/><stop offset=".48" stopColor="#37636b"/><stop offset=".74" stopColor="#9cb1a1"/><stop offset="1" stopColor="#193c44"/></linearGradient>
      <linearGradient id="road" x2="0" y2="1"><stop stopColor="#56706a"/><stop offset=".55" stopColor="#193b42"/><stop offset="1" stopColor="#071f29"/></linearGradient>
      <linearGradient id="canvas" x2=".8" y2=".2"><stop stopColor="#8f512f"/><stop offset=".58" stopColor="#ef9e4b"/><stop offset="1" stopColor="#ffcf75"/></linearGradient>
      <radialGradient id="lit"><stop stopColor="#ffecaa" stopOpacity=".95"/><stop offset=".22" stopColor="#ffb553" stopOpacity=".55"/><stop offset="1" stopColor="#ff923c" stopOpacity="0"/></radialGradient>
      <radialGradient id="haze"><stop stopColor="#d3e2d1" stopOpacity=".7"/><stop offset="1" stopColor="#bed7ce" stopOpacity="0"/></radialGradient>
      <filter id="grain"><feTurbulence baseFrequency=".66" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <path fill="url(#sky)" d="M0 0h1400v650H0z"/>
    <circle fill="url(#haze)" cx="1070" cy="150" r="233" opacity=".45"/>
    <circle fill="#ffefd2" cx="1070" cy="150" r="38"/>
    <g opacity=".63">{Array.from({length:90},(_,i)=><circle key={i} cx={510+(i*137)%890} cy={(i*81)%292} r={i%4===0?1.4:.7} fill="#f9ead0"/>)}</g>
    <g opacity=".45" className="mist"><ellipse cx="1110" cy="195" rx="365" ry="58" fill="url(#haze)"/><ellipse cx="750" cy="261" rx="380" ry="40" fill="url(#haze)"/></g>
    {Array.from({length:38},(_,i)=><g key={i} transform={`translate(${405+i*28} ${345+i*37%68})`}>
      <path d="M0 100V0h9v-6h14v6h10v100" fill="#28505a" opacity=".53"/>
      <path d="M4 10h4m6 0h3m6 0h3M4 23h4m11 0h4" stroke="#ffd289" strokeWidth="3" opacity={i%3===0?.8:.26}/>
    </g>)}
    <g transform="translate(782 237)" fill="#264951">
      <path fillRule="evenodd" d="M0 211v-15h9V55L0 40h12V22h10V9h101v13h10v18h12l-9 15v141h9v15H97v-87a25 34 0 0 0-50 0v87Z"/>
      <path d="M47 199v-75a25 34 0 0 1 50 0v75" stroke="#dda564" strokeWidth="7" fill="none"/>
      <path d="M7 43h130M14 55h121M10 83h123M23 23h99M8 190h37m53 0h38" stroke="#60807a" strokeWidth="3"/>
      <path d="M41 9V3h62v6M18 63h15v13H18zm93 0h15v13h-15z" fill="#152f39"/>
      <text x="72" y="37" textAnchor="middle" fill="#d2b792" fontSize="9" letterSpacing="4">INDIA</text>
      <ellipse cx="72" cy="155" rx="78" ry="115" fill="url(#lit)" opacity=".58"/>
    </g>
    <g color="#274b51">{[535,637,711,967,1120,1201,1333].map((x,i)=><Tree x={x} y={452} scale={.36+i%3*.13} key={x}/>)}</g>
    <ellipse cx="874" cy="413" rx="698" ry="86" fill="url(#haze)" className="mist"/>
    <path fill="url(#road)" d="M0 441H1400V650H0z"/>
    <path fill="#112f37" d="M0 442h805L510 650H0zM932 451l468 7v192h-120z"/>
    {[0,1,2,3].map(i=><Lamp key={i} x={800-i*i*15} y={449+i*i*5} s={.26+i*i*.085}/>)}
    <Lamp x={979} y={462} s={.55}/>
    <ellipse fill="url(#lit)" cx="1115" cy="497" rx="344" ry="92" opacity=".7"/>
    <g transform="translate(1005 325)">
      <path fill="#925332" d="M0 94l126 -8 200 6v72l-200 15L0 148Z"/>
      <path fill="url(#canvas)" d="M0 94l64 -78 62 70v93L0 148Z"/>
      <path fill="#583829" d="M126 87l200 -3v80l-200 15z"/>
      <path fill="#12303a" d="M-13 95L63 9l188 -8 89 84 -215 8 -63 -70L0 96Z"/>
      {[0,1,2,3].map(i=><path key={i} d={`M${64+i*47} ${12-i*2}l70 78`} stroke="#507277" strokeWidth="2"/>)}
      <path d="M27 155V91h66v80" fill="#ffe298"/>
      <path d="M27 91h65l-5 6 -48 1 -5 54h-7Z" fill="#b56938"/>
      {[148,208,268].map(x=><g key={x} transform={`translate(${x} 108)`}><rect width="40" height="33" fill="#ffbf5a"/><path d="M20 0v33M0 17h40" stroke="#673e28" strokeWidth="3"/></g>)}
      <path stroke="#f8bd73" strokeWidth="3" d="M123 92l201 -7M0 94l63 -78 61 76"/>
      <circle cx="62" cy="126" r="170" fill="url(#lit)" opacity=".8"/>
      <path d="M28 154l64 15 123 113 -272 -21z" fill="#ffbc59" opacity=".22"/>
    </g>
    {Array.from({length:100},(_,i)=><path key={i} d={`M${640+i*73%730} ${450+i*47%197}h${6+i*7%43}`} stroke={i%3?'#efbf75':'#82b3b6'} opacity={.08+i%4*.048} strokeWidth={1+i%2}/>)}
    <Lamp x={1281} y={535} s={1.53}/>
    <g color="#081f29"><Tree x={1391} y={556} scale={1.97}/><Tree x={560} y={532} scale={1.52}/></g>
    <Walker x={1037} y={509} s={.66} coat="#663f34"/>
    <Walker x={913} y={575} s={1.04} coat="#17303a"/>
    <Walker x={948} y={583} s={.68} coat="#b96534"/>
    <Walker x={984} y={580} s={.97} coat="#29343b"/>
    <path fill="#051e27" d="M0 535l535 -16 186 84 175 47H0ZM1400 532l-240 86 -48 32h288Z"/>
    <path filter="url(#grain)" opacity=".11" d="M0 0h1400v650H0z"/>
  </svg>
}
