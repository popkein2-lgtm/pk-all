interface PkAiLogoProps {
  size?: number;
  className?: string;
}

/**
 * 2026 PK All AI Logo — geometric neural core with acoustic signal rings
 */
export function PkAiLogo({ size = 22, className = '' }: PkAiLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.5L27.5 9V23L16 29.5L4.5 23V9L16 2.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M16 7.5L18.2 13.8L24.5 16L18.2 18.2L16 24.5L13.8 18.2L7.5 16L13.8 13.8L16 7.5Z"
        fill="currentColor"
      />
      <circle cx="16" cy="16" r="2.2" fill="#050806" />
    </svg>
  );
}

export { PK_TRANSPARENT_WATERMARK_SVG } from '../utils/brandAssets.ts';

/**
 * Shared PK All hexagonal brand logo used on both Login and Home pages
 */
export function PkBrandLogo({
  className = 'h-8 w-8 rounded-lg border border-[#00FF66]/65',
  svgClassName = 'h-[82%] w-[82%]',
}: {
  className?: string;
  svgClassName?: string;
}) {
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center bg-[#050806] ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        className={svgClassName}
        role="img"
        aria-label="PK All Logo"
      >
        <polygon
          points="32,4 56,18 56,46 32,60 8,46 8,18"
          fill="#0B110D"
          stroke="#00FF66"
          strokeWidth="2.5"
        />
        <text
          x="32"
          y="40"
          textAnchor="middle"
          fontFamily="Outfit, system-ui, sans-serif"
          fontWeight="800"
          fontSize="24"
          letterSpacing="1"
        >
          <tspan fill="#00FF66">P</tspan>
          <tspan fill="#F2F7F4">K</tspan>
        </text>
      </svg>
    </div>
  );
}
