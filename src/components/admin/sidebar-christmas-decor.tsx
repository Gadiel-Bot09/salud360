'use client'

import React from 'react'

/** Crisp inline SVG Santa hat perched cleanly on the brand logo */
export function SantaHatIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Hat red body */}
      <path
        d="M5 23C6.5 11.5 15 4.5 25.5 7.5C28.8 8.4 31 11 31.8 14.2C27.5 13 24.5 15 24 19.2L5 23Z"
        fill="url(#santaRed)"
      />
      {/* Highlight */}
      <path
        d="M11 18C12.5 11.5 18 8.2 24.5 9.2"
        stroke="#FCA5A5"
        strokeOpacity="0.45"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* White fur brim */}
      <rect x="3" y="21" width="23" height="6" rx="3" fill="#F8FAFC" />
      <rect x="3" y="21" width="23" height="2" rx="1" fill="#FFFFFF" />
      {/* Pom-pom */}
      <circle cx="31.5" cy="14.8" r="3.4" fill="#F8FAFC" />
      <circle cx="30.8" cy="14" r="1.2" fill="#FFFFFF" />
      <defs>
        <linearGradient id="santaRed" x1="6" y1="7" x2="29" y2="23" gradientUnits="userSpaceOnUse">
          <stop stopColor="#EF4444" />
          <stop offset="1" stopColor="#B91C1C" />
        </linearGradient>
      </defs>
    </svg>
  )
}

interface SnowflakeSpec {
  id: number
  left: string
  size: number
  duration: string
  delay: string
  sway: string
  opacity: number
  kind: 'flake' | 'dot'
}

const SNOWFLAKES: SnowflakeSpec[] = [
  { id: 1,  left: '8%',  size: 11, duration: '13s', delay: '-2s',   sway: '10px',  opacity: 0.28, kind: 'flake' },
  { id: 2,  left: '18%', size: 4,  duration: '16s', delay: '-7s',   sway: '-8px',  opacity: 0.24, kind: 'dot'   },
  { id: 3,  left: '28%', size: 13, duration: '15s', delay: '-11s',  sway: '12px',  opacity: 0.22, kind: 'flake' },
  { id: 4,  left: '39%', size: 3.5,duration: '12s', delay: '-4s',   sway: '-6px',  opacity: 0.28, kind: 'dot'   },
  { id: 5,  left: '51%', size: 10, duration: '18s', delay: '-9s',   sway: '8px',   opacity: 0.20, kind: 'flake' },
  { id: 6,  left: '62%', size: 4.5,duration: '14s', delay: '-1s',   sway: '-10px', opacity: 0.26, kind: 'dot'   },
  { id: 7,  left: '74%', size: 12, duration: '17s', delay: '-13s',  sway: '9px',   opacity: 0.24, kind: 'flake' },
  { id: 8,  left: '86%', size: 3.5,duration: '11.5s',delay: '-5.5s',sway: '-7px',  opacity: 0.30, kind: 'dot'   },
  { id: 9,  left: '93%', size: 10, duration: '15.5s',delay: '-3s',  sway: '-9px',  opacity: 0.22, kind: 'flake' },
  { id: 10, left: '14%', size: 3,  duration: '19s', delay: '-15s',  sway: '7px',   opacity: 0.20, kind: 'dot'   },
  { id: 11, left: '45%', size: 9,  duration: '14.5s',delay: '-6s',  sway: '-11px', opacity: 0.18, kind: 'flake' },
  { id: 12, left: '68%', size: 3,  duration: '13.5s',delay: '-10s', sway: '6px',   opacity: 0.25, kind: 'dot'   },
  { id: 13, left: '81%', size: 9,  duration: '16.5s',delay: '-8s',  sway: '-8px',  opacity: 0.20, kind: 'flake' },
  { id: 14, left: '34%', size: 4,  duration: '17.5s',delay: '-12s', sway: '9px',   opacity: 0.22, kind: 'dot'   },
]

const TWINKLE_STARS = [
  { id: 1, top: '12%', left: '85%', size: 10, color: '#FDE68A', duration: '3.2s', delay: '0s'   },
  { id: 2, top: '23%', left: '12%', size: 8,  color: '#BAE6FD', duration: '4.1s', delay: '1.1s' },
  { id: 3, top: '44%', left: '90%', size: 9,  color: '#FCD34D', duration: '3.8s', delay: '0.6s' },
  { id: 4, top: '62%', left: '10%', size: 7,  color: '#FDE68A', duration: '4.5s', delay: '1.8s' },
  { id: 5, top: '76%', left: '84%', size: 10, color: '#A7F3D0', duration: '3.5s', delay: '0.9s' },
  { id: 6, top: '87%', left: '20%', size: 8,  color: '#FCD34D', duration: '4.0s', delay: '2.2s' },
]

const FAIRY_BULBS = [
  { cx: 18,  cy: 7,  color: '#FBBF24', delay: '0s',    duration: '2.6s' },
  { cx: 52,  cy: 11, color: '#34D399', delay: '0.6s',  duration: '3.1s' },
  { cx: 90,  cy: 9,  color: '#F87171', delay: '1.2s',  duration: '2.4s' },
  { cx: 130, cy: 13, color: '#FDE68A', delay: '0.3s',  duration: '3.3s' },
  { cx: 170, cy: 9,  color: '#38BDF8', delay: '1.5s',  duration: '2.9s' },
  { cx: 208, cy: 12, color: '#FBBF24', delay: '0.9s',  duration: '2.7s' },
  { cx: 242, cy: 7,  color: '#34D399', delay: '1.8s',  duration: '3.0s' },
]

/**
 * Non-intrusive, GPU-accelerated Christmas & End-of-Year sidebar atmosphere:
 * - Delicate fairy lights garland along the top edge
 * - Soft drifting snowflakes & frost dots
 * - Twinkling golden & frosty stars
 */
export function SidebarChristmasDecor({ collapsed = false }: { collapsed?: boolean }) {
  const activeFlakes = collapsed ? SNOWFLAKES.slice(0, 6) : SNOWFLAKES
  const activeStars  = collapsed ? TWINKLE_STARS.slice(0, 3) : TWINKLE_STARS

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0 select-none"
    >
      {/* Top Festive Ambient Halo (Warm Gold + Pine Emerald) */}
      <div className="absolute -top-12 -left-10 w-52 h-40 rounded-full bg-emerald-500/[0.12] blur-2xl" />
      <div className="absolute -top-10 -right-10 w-44 h-36 rounded-full bg-amber-400/[0.09] blur-2xl" />

      {/* Delicate Top String Fairy Lights Garland */}
      <svg
        viewBox="0 0 260 22"
        preserveAspectRatio="none"
        className="absolute top-0 left-0 w-full h-[22px]"
      >
        <path
          d="M0 3 Q 45 14, 90 8 T 180 11 T 260 4"
          fill="none"
          stroke="rgba(148, 163, 184, 0.25)"
          strokeWidth="1"
        />
        {FAIRY_BULBS.map((b, idx) => (
          <g
            key={idx}
            className="animate-bulb-glow"
            style={
              {
                '--bulb-delay': b.delay,
                '--bulb-duration': b.duration,
              } as React.CSSProperties
            }
          >
            <circle cx={b.cx} cy={b.cy} r="5.5" fill={b.color} opacity="0.18" />
            <circle cx={b.cx} cy={b.cy} r="2.2" fill={b.color} />
          </g>
        ))}
      </svg>

      {/* Soft Drifting Snowflakes */}
      {activeFlakes.map(flake => (
        <span
          key={flake.id}
          className="animate-snowfall absolute -top-4"
          style={
            {
              left: flake.left,
              '--snow-duration': flake.duration,
              '--snow-delay': flake.delay,
              '--snow-sway': flake.sway,
              '--snow-opacity': flake.opacity,
            } as React.CSSProperties
          }
        >
          {flake.kind === 'flake' ? (
            <span
              className="block text-sky-100 leading-none"
              style={{ fontSize: `${flake.size}px` }}
            >
              ❄
            </span>
          ) : (
            <span
              className="block rounded-full bg-sky-100"
              style={{ width: `${flake.size}px`, height: `${flake.size}px` }}
            />
          )}
        </span>
      ))}

      {/* Twinkling Golden & Ice Stars */}
      {activeStars.map(star => (
        <svg
          key={star.id}
          viewBox="0 0 24 24"
          className="animate-twinkle absolute"
          style={
            {
              top: star.top,
              left: star.left,
              width: `${star.size}px`,
              height: `${star.size}px`,
              '--twinkle-duration': star.duration,
              '--twinkle-delay': star.delay,
            } as React.CSSProperties
          }
        >
          <path
            d="M12 1L14.3 9.7L23 12L14.3 14.3L12 23L9.7 14.3L1 12L9.7 9.7L12 1Z"
            fill={star.color}
          />
        </svg>
      ))}

      {/* Subtle Frost Glow at Bottom */}
      <div className="absolute bottom-0 inset-x-0 h-24 bg-gradient-to-t from-emerald-500/[0.06] to-transparent" />
    </div>
  )
}
