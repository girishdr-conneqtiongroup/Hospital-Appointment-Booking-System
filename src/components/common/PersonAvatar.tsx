import { useState } from 'react';

const AVATAR_TONES = [
  'border-teal-200 bg-teal-100 text-teal-800',
  'border-sky-200 bg-sky-100 text-sky-800',
  'border-indigo-200 bg-indigo-100 text-indigo-800',
  'border-emerald-200 bg-emerald-100 text-emerald-800',
  'border-amber-200 bg-amber-100 text-amber-900',
  'border-rose-200 bg-rose-100 text-rose-800',
  'border-violet-200 bg-violet-100 text-violet-800',
  'border-cyan-200 bg-cyan-100 text-cyan-800',
] as const;

export function getPersonInitials(name?: string | null): string {
  const cleaned = String(name || '')
    .trim()
    .replace(/^dr\.?\s+/i, '');
  if (!cleaned) return 'OP';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function getAvatarToneClass(name?: string | null): string {
  const seed = String(name || 'CarePulse');
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

interface PersonAvatarProps {
  name?: string | null;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  statusDot?: 'online' | 'leave' | 'offline';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PersonAvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-lg',
};

const DOT_SIZE_CLASSES: Record<NonNullable<PersonAvatarProps['size']>, string> = {
  xs: 'h-2 w-2',
  sm: 'h-2.5 w-2.5',
  md: 'h-2.5 w-2.5',
  lg: 'h-3.5 w-3.5',
};

export function PersonAvatar({
  name,
  src,
  size = 'sm',
  statusDot,
  className = '',
}: PersonAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = getPersonInitials(name);
  const toneClass = getAvatarToneClass(name);
  const showImage = Boolean(src) && !imgFailed;

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      <div
        className={`flex items-center justify-center overflow-hidden rounded-full border font-semibold select-none ${SIZE_CLASSES[size]} ${
          showImage ? 'border-teal-200 bg-teal-50 shadow-xs' : toneClass
        }`}
      >
        {showImage ? (
          <img
            src={src!}
            alt={name || 'User avatar'}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <span aria-hidden="true">{initials}</span>
        )}
      </div>

      {statusDot && (
        <span
          aria-hidden="true"
          className={`absolute bottom-0 right-0 rounded-full ring-2 ring-white ${DOT_SIZE_CLASSES[size]} ${
            statusDot === 'online'
              ? 'bg-emerald-500'
              : statusDot === 'leave'
                ? 'bg-amber-500'
                : 'bg-slate-400'
          }`}
        />
      )}
    </div>
  );
}

export function MedicalCrossLogo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white shadow-xs ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-[58%] w-[58%] fill-current">
        <path d="M9.5 3.5A1.5 1.5 0 0 1 11 2h2a1.5 1.5 0 0 1 1.5 1.5V9.5h6A1.5 1.5 0 0 1 22 11v2a1.5 1.5 0 0 1-1.5 1.5h-6v6A1.5 1.5 0 0 1 13 22h-2a1.5 1.5 0 0 1-1.5-1.5v-6h-6A1.5 1.5 0 0 1 2 13v-2a1.5 1.5 0 0 1 1.5-1.5h6v-6Z" />
      </svg>
    </span>
  );
}
