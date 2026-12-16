interface BrandSvgProps {
  brand: string;
  size?: number;
  className?: string;
}

/**
 * Monochrome vector SVG brand emblems (`currentColor`) designed to stay sharp
 * on both light brand cards and dark result headers with zero network fetches.
 */
export function BrandSvg({ brand, size = 16, className = '' }: BrandSvgProps) {
  const key = (brand || '').trim().toLowerCase();
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true as const,
    className: `shrink-0 ${className}`.trim(),
  };

  // Samsung: tilted geometric ellipse + bar emblem
  if (key === 'samsung' || key === 'sam') {
    return (
      <svg {...baseProps}>
        <ellipse
          cx="12"
          cy="12"
          rx="10"
          ry="6"
          transform="rotate(-14 12 12)"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <text
          x="12"
          y="14.6"
          textAnchor="middle"
          fill="currentColor"
          fontSize="7"
          fontWeight="800"
          fontFamily="system-ui, sans-serif"
          letterSpacing="0.4"
        >
          SAM
        </text>
      </svg>
    );
  }

  // Apple: minimal geometric bitten-apple glyph
  if (key === 'apple' || key === 'iphone') {
    return (
      <svg {...baseProps}>
        <path
          d="M15.4 4.2c-.8.9-1.9 1.5-3 1.4-.2-1.1.4-2.2 1.1-2.9.8-.8 2-1.4 3-1.4.1 1.1-.3 2.1-1.1 2.9zm2.5 9.1c0-2.1 1.7-3.2 1.8-3.3-1-1.5-2.5-1.7-3-1.7-1.3-.1-2.5.8-3.1.8-.7 0-1.7-.7-2.8-.7-1.4 0-2.7.8-3.4 2.1-1.5 2.6-.4 6.4 1 8.4.7 1 1.5 2.1 2.6 2 1 0 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.7 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.1-.8-2.1-3.3z"
          fill="currentColor"
        />
      </svg>
    );
  }

  // Motorola: clean circular batwing M emblem
  if (key === 'motorola' || key === 'moto') {
    return (
      <svg {...baseProps}>
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.9" />
        <path
          d="M7.2 16.5L10 7.6l2 5.4 2-5.4 2.8 8.9"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // OnePlus: boxed 1+ emblem
  if (key === 'oneplus' || key === 'one plus') {
    return (
      <svg {...baseProps}>
        <rect x="3.5" y="4" width="17" height="17" rx="3" stroke="currentColor" strokeWidth="1.9" />
        <path
          d="M9.5 16V9.2L7.7 10.6M15.5 7v5M13 9.5h5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Xiaomi / Redmi / Mi: signature squircle mi emblem
  if (key.includes('xiaomi') || key.includes('redmi') || key === 'mi') {
    return (
      <svg {...baseProps}>
        <rect x="3" y="3" width="18" height="18" rx="5.5" stroke="currentColor" strokeWidth="1.9" />
        <path
          d="M7.2 15.5v-5.2c0-1 .7-1.6 1.7-1.6h3c1 0 1.7.6 1.7 1.6v5.2M10.4 15.5v-4.2M16.8 8.7v6.8"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Vivo: geometric V chevron inside rounded frame
  if (key === 'vivo') {
    return (
      <svg {...baseProps}>
        <rect x="3" y="4" width="18" height="16" rx="4" stroke="currentColor" strokeWidth="1.8" />
        <path
          d="M7.5 8.5L12 16l4.5-7.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Oppo: symmetric double-oval + ring emblem
  if (key === 'oppo') {
    return (
      <svg {...baseProps}>
        <ellipse cx="7.5" cy="12" rx="4.2" ry="5.5" stroke="currentColor" strokeWidth="1.9" />
        <ellipse cx="16.5" cy="12" rx="4.2" ry="5.5" stroke="currentColor" strokeWidth="1.9" />
      </svg>
    );
  }

  // Realme: bold R monogram frame
  if (key === 'realme') {
    return (
      <svg {...baseProps}>
        <rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke="currentColor" strokeWidth="1.85" />
        <path
          d="M8.5 16.5v-9h3.8a2.7 2.7 0 0 1 0 5.4H8.5m4.2 0l2.8 3.6"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Poco: P geometric pill mark
  if (key === 'poco') {
    return (
      <svg {...baseProps}>
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.85" />
        <path
          d="M9.5 16.5v-9h3.4a2.6 2.6 0 0 1 0 5.2H9.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // iQOO: iQ lightning geometric mark
  if (key === 'iqoo') {
    return (
      <svg {...baseProps}>
        <polygon points="12,2.5 21,7.5 21,16.5 12,21.5 3,16.5 3,7.5" stroke="currentColor" strokeWidth="1.85" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.85" />
        <path d="M14.3 14.3l2.2 2.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }

  // Nokia: clean diamond N mark
  if (key === 'nokia') {
    return (
      <svg {...baseProps}>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.85" />
        <path
          d="M8.2 15.5v-7l7.6 7v-7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Infinix: winged X arrow emblem
  if (key === 'infinix') {
    return (
      <svg {...baseProps}>
        <path
          d="M5 5.5l7 6.5 7-6.5M5 18.5l7-6.5 7 6.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line x1="12" y1="3.5" x2="12" y2="20.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" />
      </svg>
    );
  }

  // Tecno: bold T shield badge
  if (key === 'tecno') {
    return (
      <svg {...baseProps}>
        <rect x="3.5" y="4" width="17" height="16" rx="3.5" stroke="currentColor" strokeWidth="1.85" />
        <path
          d="M7.5 8.5h9M12 8.5v7.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Itel: lowercase i-dot geometric pill
  if (key === 'itel') {
    return (
      <svg {...baseProps}>
        <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeWidth="1.85" />
        <circle cx="12" cy="7.6" r="1.3" fill="currentColor" />
        <path d="M12 10.8v5.7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }

  // Lava: flame / triangle peak L mark
  if (key === 'lava') {
    return (
      <svg {...baseProps}>
        <path
          d="M12 3.5l8 16H4l8-16z"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinejoin="round"
        />
        <path d="M10.2 10.5v5h4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Huawei: minimal 5-petal fan mark
  if (key === 'huawei') {
    return (
      <svg {...baseProps}>
        <path
          d="M12 16.5L7.2 7.5M12 16.5L12 5M12 16.5l4.8-9M12 16.5l-7.5-3.5M12 16.5l7.5-3.5"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
        />
        <path d="M6.5 19h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  // Honor: dual-pillar H emblem
  if (key === 'honor') {
    return (
      <svg {...baseProps}>
        <rect x="4" y="4" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="1.85" />
        <path d="M8.5 7.5v9M15.5 7.5v9M8.5 12h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // Nothing: dotted ring glyph
  if (key === 'nothing') {
    return (
      <svg {...baseProps}>
        <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.2 2.2" />
        <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      </svg>
    );
  }

  // Other brands: 4-tile grid icon
  if (key.includes('other')) {
    return (
      <svg {...baseProps}>
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    );
  }

  // Clean monochrome smartphone silhouette fallback for remaining brands
  return (
    <svg {...baseProps}>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.2" stroke="currentColor" strokeWidth="1.85" />
      <line x1="10.5" y1="18.2" x2="13.5" y2="18.2" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    </svg>
  );
}
