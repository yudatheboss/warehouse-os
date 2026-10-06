/**
 * A drawn warehouse for the top of a warehouse's card: a building with a
 * pitched roof and loading doors on a soft sky. The colour follows the
 * warehouse number so each one is easy to tell apart.
 */
const TINTS = [
  ["#2d7a68", "#e3f1ed"],
  ["#3f5fa8", "#e6ecf8"],
  ["#a0612b", "#f6ebdf"],
  ["#7a4d9c", "#efe7f6"],
];

export function WarehouseArt({
  number,
  className = "",
}: {
  number: number;
  className?: string;
}) {
  const [ink, sky] = TINTS[(number - 1) % TINTS.length];
  return (
    <div
      className={className}
      style={{ background: `linear-gradient(${sky}, white 160%)` }}
    >
      <svg
        viewBox="0 0 320 120"
        preserveAspectRatio="xMidYMax meet"
        className="h-full w-full"
        aria-hidden
      >
        <circle cx="268" cy="30" r="14" fill="white" opacity="0.7" />
        <rect x="0" y="104" width="320" height="16" fill={ink} opacity="0.12" />
        <g transform="translate(70 26)">
          <path d="M0 40 L90 8 L180 40 Z" fill={ink} />
          <rect x="6" y="40" width="168" height="40" fill="white" />
          <rect
            x="6"
            y="40"
            width="168"
            height="40"
            fill={ink}
            opacity="0.08"
          />
          {[18, 64, 110].map((x) => (
            <g key={x}>
              <rect
                x={x}
                y="50"
                width="38"
                height="30"
                rx="2"
                fill={ink}
                opacity="0.85"
              />
              {[56, 62, 68, 74].map((y) => (
                <rect
                  key={y}
                  x={x + 3}
                  y={y}
                  width="32"
                  height="1.5"
                  fill="white"
                  opacity="0.35"
                />
              ))}
            </g>
          ))}
          <text
            x="90"
            y="34"
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="white"
            fontFamily="inherit"
          >
            {number}
          </text>
        </g>
      </svg>
    </div>
  );
}
