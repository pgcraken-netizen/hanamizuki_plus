import './helper.css';

export type Pose = 'idle' | 'wave' | 'point' | 'dance' | 'spin' | 'roll' | 'cheer';
const PETAL = 'M0 0C-30-12-36-48-17-60C-10-64-3-60 0-52C3-60 10-64 17-60C36-48 30-12 0 0Z';

/** 花みずきの花の精「みずぽん」。布のお人形のような姿で、色はロゴにそろえる。このアプリのために描いた、オリジナルのキャラクター */
export function Mascot({ pose, size = 112 }: { pose: Pose; size?: number }) {
  const glad = pose === 'dance' || pose === 'spin' || pose === 'roll' || pose === 'cheer';
  return (
    <svg className={`mz mz-${pose}`} viewBox="0 0 170 200" width={size} height={(size * 200) / 170} aria-hidden>
      <ellipse className="mz-shade" cx="85" cy="191" rx="38" ry="6" fill="#8f4312" opacity=".16" />
      {glad && <g className="mz-notes" fill="#d93a66">
        <path d="M18 60v-22l14-4v20a6 5 0 1 1-3-4v-11l-8 2v17a6 5 0 1 1-3 2z" /><path d="M146 48v-20l3 0c1 5 8 6 7 13c-2-4-5-5-7-5v14a6 5 0 1 1-3-2z" />
      </g>}
      <g className="mz-all">
        <g className="mz-leg l"><path d="M72 158v20" stroke="#f3cfae" strokeWidth="11" strokeLinecap="round" /><path d="M58 186c0-9 8-12 19-10v12H61c-2 0-3-1-3-2z" fill="#8f4312" /></g>
        <g className="mz-leg r"><path d="M98 158v20" stroke="#f3cfae" strokeWidth="11" strokeLinecap="round" /><path d="M112 186c0-9-8-12-19-10v12h16c2 0 3-1 3-2z" fill="#8f4312" /></g>
        <path d="M85 102c17 0 23 12 28 38 2 12 4 18-1 22-9 7-45 7-54 0-5-4-3-10-1-22 5-26 11-38 28-38z" fill="#d93a66" />
        <path d="M58 156c14 8 40 8 54 0" stroke="#fff" strokeWidth="2.500" fill="none" strokeLinecap="round" strokeDasharray="5 6" /><path d="M66 110c6 9 13 11 19 4 6 7 13 5 19-4-6-6-32-6-38 0z" fill="#7fae7a" />
        <path d="M70 111 107 148" stroke="#8f4312" strokeWidth="4" />
        <g><rect x="94" y="140" width="24" height="19" rx="6" fill="#c98a55" /><path d="M106 155c-7-5-6-10-3-10 2 0 3 2 3 2s1-2 3-2c3 0 4 5-3 10z" fill="#fff" /></g>
        <g className="mz-head">
          {[-48, 48, 132, 228].map((a) => <g key={a} transform={`translate(85 70) rotate(${a})`}><path d={PETAL} fill={a > 100 ? '#f590aa' : '#f9a9bd'} stroke="#fff" strokeWidth="2.500" /><path d="M0-22V-46M-7-24-13-44M7-24 13-44" stroke="#e8698b" strokeWidth="1.800" strokeLinecap="round" opacity=".6" /><path d="M-6-60Q0-50 6-60Q0-56-6-60Z" fill="#c21a4b" /></g>)}
          <circle cx="85" cy="70" r="35" fill="#fff4e4" stroke="#fff" strokeWidth="2.500" />
          <g className="mz-tuft">{[[-10, 0], [10, 0], [0, -5], [-5, 3], [5, 3]].map(([x, y]) => <circle key={x} cx={85 + x} cy={37 + y} r="6" fill={y < 0 ? '#e6d15c' : '#c9cf62'} />)}</g>
          <ellipse cx="64" cy="81" rx="7" ry="4.500" fill="#f8b2bd" /><ellipse cx="106" cy="81" rx="7" ry="4.500" fill="#f8b2bd" />
          {glad ? <>
            <path d="M65 71q6-8 12 0M93 71q6-8 12 0" stroke="#4d2a24" strokeWidth="3.500" fill="none" strokeLinecap="round" />
            <path d="M77 80h16c0 15-16 15-16 0z" fill="#a8324f" stroke="#a8324f" strokeWidth="2" strokeLinejoin="round" /><path d="M80 88c3-3 7-3 10 0-2 4-8 4-10 0z" fill="#f590aa" />
          </> : <>
            <g className="mz-eyes" fill="#4d2a24"><ellipse cx="71" cy="69" rx="4.500" ry="6.500" /><ellipse cx="99" cy="69" rx="4.500" ry="6.500" /><circle cx="72.500" cy="66.500" r="1.700" fill="#fff" /><circle cx="100.500" cy="66.500" r="1.700" fill="#fff" /></g>
            <path d="M78 81q7 7 14 0" stroke="#a8324f" strokeWidth="3" fill="none" strokeLinecap="round" />
          </>}
        </g>
        <g className="mz-arm l"><path d="M66 119 24 153" stroke="#fff" strokeWidth="14" strokeLinecap="round" /><path d="M66 119 24 153" stroke="#f3cfae" strokeWidth="10" strokeLinecap="round" /><path d="M72 111c-14 0-24 9-26 22 10 5 22 1 27-9z" fill="#b8204c" /></g>
        <g className="mz-arm r"><path d="M104 119l42 34" stroke="#fff" strokeWidth="14" strokeLinecap="round" /><path d="M104 119l42 34" stroke="#f3cfae" strokeWidth="10" strokeLinecap="round" /><path d="M98 111c14 0 24 9 26 22-10 5-22 1-27-9z" fill="#b8204c" /></g>
      </g>
    </svg>
  );
}
