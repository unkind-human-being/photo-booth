import { Heart } from "lucide-react";
import type { Size } from "@/lib/protocol";

export function Brand() {
  return (
    <h1 className="logo">
      <span className="wordmark">
        <svg viewBox="0 0 72 76" aria-hidden="true" className="spray">
          <path
            d="M49 36Q18 42 21 20Q22 13 31 17Q35 2 45 11Q51 16 49 36Z"
            fill="#ff8db7"
            stroke="white"
            strokeWidth="3"
          />
          <path d="M21 34Q23 48 36 49Q22 53 21 66Q19 51 6 50Q19 48 21 34Z" fill="#ff6ea6" />
          <path d="M48 53Q49 60 56 61Q49 62 48 70Q47 62 40 61Q47 60 48 53Z" fill="#feb2c9" />
        </svg>
        Milina
        <svg viewBox="0 0 72 76" aria-hidden="true" className="spray right">
          <path d="M41 12Q42 30 60 31Q43 33 41 52Q39 34 22 31Q39 29 41 12Z" fill="#ff74a8" />
          <path
            d="M14 60Q11 47 19 44Q25 42 27 49Q38 45 36 54Q35 62 14 60Z"
            fill="#ff8db7"
            stroke="white"
            strokeWidth="2"
          />
          <path d="M22 4Q23 12 31 13Q23 14 22 22Q21 14 13 13Q21 12 22 4Z" fill="#feb2c9" />
        </svg>
      </span>
      <span className="subtitle">
        <Heart />
        Photo Booth
        <Heart />
      </span>
    </h1>
  );
}

export function CandyHeart() {
  return (
    <svg viewBox="0 0 90 82" className="candy" aria-hidden="true">
      <defs>
        <radialGradient id="c" cx=".47" cy=".28" r=".7">
          <stop stopColor="#ffafc9" />
          <stop offset=".55" stopColor="#ff699e" />
          <stop offset=".88" stopColor="#ed397d" />
          <stop offset="1" stopColor="#ff81aa" />
        </radialGradient>
      </defs>
      <path
        d="M45 75C40 76 3 50 4 28C5 6 31 -2 45 16C59 -2 85 6 86 28C87 50 50 76 45 75Z"
        fill="url(#c)"
        stroke="white"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path
        d="M16 29Q17 19 27 18"
        fill="none"
        stroke="white"
        strokeWidth="5.5"
        strokeLinecap="round"
        opacity=".9"
      />
      <path
        d="M59 18Q68 14 73 22"
        fill="none"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        opacity=".7"
      />
    </svg>
  );
}

export function LayoutIcon({ size }: { size: Size }) {
  const count = size === "2x6" ? 4 : size === "4x6" ? 3 : 1;
  const width = count === 4 ? 16 : count === 3 ? 25 : 30;
  const height = count === 1 ? 30 : 36;
  return (
    <svg aria-hidden="true" width="40" height="40" viewBox="0 0 40 40" fill="currentColor">
      <g transform={`translate(${20 - width / 2},${20 - height / 2})`}>
        <rect width={width} height={height} rx="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        {Array.from({ length: count }, (_, i) => (
          <rect
            key={i}
            x="2.8"
            y={2.8 + (i * (height - 5)) / count}
            rx="1"
            width={width - 5.6}
            height={(height - 5) / count - 1.7}
            opacity=".8"
          />
        ))}
      </g>
    </svg>
  );
}

export function Backdrop() {
  return (
    <div className="doodles" aria-hidden="true">
      <Heart className="d1" />
      <Heart className="d2" />
      <Heart className="d3" />
      <Heart className="d4" />
      <Heart className="d5" />
      <Heart className="d6" />
    </div>
  );
}
