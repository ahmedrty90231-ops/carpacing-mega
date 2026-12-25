interface DialProps {
  value: number;
  max: number;
  step: number;
  minor: number;
  label: string;
  sub?: string;
  redFrom?: number;
  fmt?: (v: number) => string;
  size: string;
}

const START = -135;
const SWEEP = 270;

function point(deg: number, r: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [50 + Math.cos(a) * r, 50 + Math.sin(a) * r];
}

export function Dial({ value, max, step, minor, label, sub, redFrom, fmt, size }: DialProps) {
  const ang = (v: number) => START + (Math.min(Math.max(v, 0), max) / max) * SWEEP;
  const ticks = [];
  for (let v = 0; v <= max + 0.001; v += minor) {
    const major = Math.abs(v / step - Math.round(v / step)) < 0.001;
    const [x1, y1] = point(ang(v), 45);
    const [x2, y2] = point(ang(v), major ? 38 : 41.5);
    const red = redFrom !== undefined && v >= redFrom;
    ticks.push(<line key={v} x1={x1} y1={y1} x2={x2} y2={y2} stroke={red ? "#c22a22" : "var(--dial-ink)"} strokeWidth={major ? 1.4 : 0.6} />);
    if (major) {
      const [tx, ty] = point(ang(v), 30.5);
      ticks.push(
        <text key={"t" + v} x={tx} y={ty} fontSize="7" textAnchor="middle" dominantBaseline="central" fill={red ? "#c22a22" : "var(--dial-ink)"} fontWeight="600">
          {fmt ? fmt(v) : v}
        </text>,
      );
    }
  }
  return (
    <svg viewBox="0 0 100 100" style={{ width: size, height: size }} className="drop-shadow-lg">
      <circle cx="50" cy="50" r="49.5" fill="#8b8f96" />
      <circle cx="50" cy="50" r="48" fill="#2b2d31" />
      <circle cx="50" cy="50" r="46.5" fill="var(--dial)" />
      {ticks}
      <text x="50" y="69" fontSize="6" textAnchor="middle" fill="var(--dial-ink)" opacity="0.65" letterSpacing="0.5">
        {label}
      </text>
      {sub !== undefined && (
        <text x="50" y="83" fontSize="11" textAnchor="middle" fill="var(--dial-ink)" fontWeight="700">
          {sub}
        </text>
      )}
      <g style={{ transform: `rotate(${ang(value)}deg)`, transformOrigin: "50px 50px", transition: "transform 80ms linear" }}>
        <polygon points="49,56 50,9 51,56" fill="#c8261d" />
      </g>
      <circle cx="50" cy="50" r="5" fill="#2b2d31" />
      <circle cx="50" cy="50" r="2" fill="#8b8f96" />
    </svg>
  );
}
