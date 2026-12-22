import { useId, useState, type ReactNode } from 'react';
import type { EventCategory, EventDto } from '../api/types';
import { formatDateTile } from '../lib/format';

type PosterEvent = Pick<EventDto, 'name' | 'category' | 'dateTime' | 'imageUrl'>;

// Each category gets its own "printed poster" palette, the same in light and dark mode.
const PALETTES: Record<EventCategory, { from: string; to: string; accent: string; ink: string }> = {
  concert: { from: '#2B1640', to: '#5A2466', accent: '#F2B84B', ink: '#FCEFD9' },
  conference: { from: '#0E2A40', to: '#1C5578', accent: '#7FD1C7', ink: '#E6F4F2' },
  sports: { from: '#10301F', to: '#1F6140', accent: '#E8D35A', ink: '#F1F5E4' },
  theatre: { from: '#3A0E13', to: '#7A1F2A', accent: '#F0C08A', ink: '#FBEDE3' },
};

function Glyph({
  category,
  accent,
  cutout,
}: {
  category: EventCategory;
  accent: string;
  cutout: string;
}): ReactNode {
  switch (category) {
    case 'concert':
      return (
        <g fill={accent}>
          <ellipse cx="30" cy="96" rx="17" ry="12.5" transform="rotate(-20 30 96)" />
          <ellipse cx="96" cy="82" rx="17" ry="12.5" transform="rotate(-20 96 82)" />
          <rect x="43" y="22" width="8" height="74" rx="2" />
          <rect x="109" y="8" width="8" height="74" rx="2" />
          <path d="M43 22 117 8v20L43 42Z" />
        </g>
      );
    case 'conference':
      return (
        <g>
          <rect
            x="34"
            y="40"
            width="88"
            height="62"
            rx="16"
            fill="none"
            stroke={accent}
            strokeWidth="7"
          />
          <rect x="0" y="6" width="96" height="66" rx="16" fill={accent} />
          <path d="M18 70v26l26-26Z" fill={accent} />
          <circle cx="28" cy="39" r="6" fill={cutout} />
          <circle cx="48" cy="39" r="6" fill={cutout} />
          <circle cx="68" cy="39" r="6" fill={cutout} />
        </g>
      );
    case 'sports':
      return (
        <g>
          <path d="M32 8h64v34a32 32 0 0 1-64 0Z" fill={accent} />
          <path
            d="M32 18H16a16 16 0 0 0 18 26M96 18h16a16 16 0 0 1-18 26"
            fill="none"
            stroke={accent}
            strokeWidth="7"
          />
          <rect x="57" y="72" width="14" height="22" fill={accent} />
          <rect x="38" y="94" width="52" height="14" rx="4" fill={accent} />
          <path
            d="m64 22 4.5 9 10 1.5-7.2 7 1.7 10L64 44.8 55 49.5l1.7-10-7.2-7 10-1.5Z"
            fill={cutout}
          />
        </g>
      );
    case 'theatre':
      return (
        <g>
          <path
            d="M46 30h66v38c0 22-15 38-33 38S46 90 46 68Z"
            fill="none"
            stroke={accent}
            strokeWidth="6"
            transform="rotate(12 79 68)"
          />
          <path d="M6 10h70v40c0 24-15.7 42-35 42S6 74 6 50Z" fill={accent} />
          <ellipse cx="27" cy="38" rx="8" ry="6" fill={cutout} />
          <ellipse cx="55" cy="38" rx="8" ry="6" fill={cutout} />
          <path
            d="M24 60c8 10 26 10 34 0"
            fill="none"
            stroke={cutout}
            strokeWidth="6"
            strokeLinecap="round"
          />
        </g>
      );
    default:
      return null;
  }
}

/** A drawn poster for events without an image (or whose image fails to load). Decorative. */
export function PosterArt({ event, className = '' }: { event: PosterEvent; className?: string }) {
  const palette = PALETTES[event.category] ?? PALETTES.concert;
  const tile = formatDateTile(event.dateTime);
  const bulbs = Array.from({ length: 17 }, (_, i) => 16 + i * 23);
  const gradientId = `poster-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  return (
    <svg
      viewBox="0 0 400 250"
      preserveAspectRatio="xMidYMid slice"
      className={`block h-full w-full ${className}`}
      aria-hidden="true"
      focusable="false"
      data-testid="poster-fallback"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={palette.from} />
          <stop offset="1" stopColor={palette.to} />
        </linearGradient>
      </defs>
      <rect width="400" height="250" fill={`url(#${gradientId})`} />
      <circle cx="330" cy="40" r="140" fill={palette.ink} opacity="0.05" />
      <g transform="translate(232 66) scale(1.05)" opacity="0.95">
        <Glyph category={event.category} accent={palette.accent} cutout={palette.to} />
      </g>
      {bulbs.map((cx, i) => (
        <g key={cx} fill={palette.accent}>
          <circle cx={cx} cy="15" r="3.4" opacity={i % 2 ? 0.55 : 1} />
          <circle cx={cx} cy="235" r="3.4" opacity={i % 2 ? 1 : 0.55} />
        </g>
      ))}
      <g fill={palette.ink}>
        <text
          x="34"
          y="74"
          style={{ fontFamily: 'var(--font-sans)' }}
          fontSize="15"
          fontWeight="700"
          letterSpacing="4"
        >
          {tile.weekday}
        </text>
        <text
          x="30"
          y="158"
          style={{ fontFamily: 'var(--font-display)' }}
          fontSize="88"
          fontWeight="600"
        >
          {tile.day}
        </text>
        <text
          x="34"
          y="192"
          style={{ fontFamily: 'var(--font-sans)' }}
          fontSize="22"
          fontWeight="700"
          letterSpacing="6"
        >
          {tile.month}
        </text>
      </g>
    </svg>
  );
}

/** The event image when there is one (https, no referrer), else the drawn poster. */
export function EventPoster({
  event,
  alt = '',
  className = '',
  eager = false,
}: {
  event: PosterEvent;
  alt?: string;
  className?: string;
  /** The detail page's hero image loads at once (it is the largest paint); card images load lazily. */
  eager?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = event.imageUrl;
  if (url && failedUrl !== url) {
    return (
      <img
        src={url}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(url)}
        className={`block h-full w-full object-cover ${className}`}
      />
    );
  }
  return <PosterArt event={event} className={className} />;
}
