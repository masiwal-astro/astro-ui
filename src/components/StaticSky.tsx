/** Luminous celestial sky backdrop for Auth pages and WebGL fallback. Adapts cleanly to Dark and Light themes. */
export function StaticSky() {
  const stars = Array.from({ length: 150 }, (_, i) => {
    const angle = i * 2.39996;
    // Spread across the sky perimeter so stars frame the centered auth card gracefully
    const ring = 14 + (i % 34) * 1.15;
    const x = 50 + Math.cos(angle) * ring * 1.05;
    const y = 50 + Math.sin(angle) * ring * 0.72;
    const gold = i % 3 === 0;
    const sparkle = i % 17 === 0 && ring > 22;
    return {
      x,
      y,
      r: sparkle ? 0.22 : gold ? 0.16 : 0.12,
      gold,
      sparkle,
    };
  });

  return (
    <div className="static-sky" aria-hidden>
      <div className="static-sky-glow" />
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="skySunGlow" cx="50%" cy="50%" r="40%">
            <stop offset="0%" stopColor="var(--sky-aura-core)" />
            <stop offset="52%" stopColor="var(--sky-aura-mid)" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="40" fill="url(#skySunGlow)" />
        <ellipse cx="50" cy="50" rx="28" ry="15" className="sky-orbit" />
        <ellipse cx="50" cy="50" rx="40" ry="22" className="sky-orbit sky-orbit--outer" />
        {stars.map((star, index) => (
          <g key={index}>
            <circle
              cx={star.x}
              cy={star.y}
              r={star.r}
              className={star.gold ? 'sky-star sky-star--gold' : 'sky-star'}
            />
            {star.sparkle && (
              <path
                d={`M ${star.x} ${star.y - 0.95} L ${star.x + 0.18} ${star.y - 0.18} L ${star.x + 0.95} ${star.y} L ${star.x + 0.18} ${star.y + 0.18} L ${star.x} ${star.y + 0.95} L ${star.x - 0.18} ${star.y + 0.18} L ${star.x - 0.95} ${star.y} L ${star.x - 0.18} ${star.y - 0.18} Z`}
                className="sky-star sky-star--gold sky-star--bright"
              />
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
