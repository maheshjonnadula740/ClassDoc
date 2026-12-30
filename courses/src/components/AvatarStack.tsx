'use client';

interface AvatarStackProps {
  colors: string[];
  totalCount: number;
  label?: string;
}

const INITIALS = ['AR', 'KN', 'SM'];

export function AvatarStack({ colors, totalCount, label }: AvatarStackProps) {
  const extra = Math.max(1, totalCount - 3);
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex -space-x-2.5">
        {INITIALS.map((init, i) => (
          <span
            key={init}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-[#17161B]"
            style={{ backgroundColor: colors[i % colors.length] }}
          >
            {init}
          </span>
        ))}
        <span className="inline-flex h-7 items-center justify-center rounded-full border-2 border-white bg-[#17161B] px-2 text-[10px] font-bold text-white">
          +{extra}
        </span>
      </div>
      {label ? <span className="text-xs font-medium text-[var(--muted)]">{label}</span> : null}
    </div>
  );
}
