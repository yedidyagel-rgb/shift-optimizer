export interface RoleBadgeStyle {
  badge: string;
  chip: string;
  count: string;
  dot: string;
}

const ROLE_PALETTE: readonly RoleBadgeStyle[] = [
  {
    badge: 'bg-amber-100 text-amber-800',
    chip: 'border-amber-200 bg-amber-50 text-amber-900',
    count: 'bg-amber-50 text-amber-800 ring-amber-200/80',
    dot: 'bg-amber-500',
  },
  {
    badge: 'bg-emerald-100 text-emerald-800',
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    count: 'bg-emerald-50 text-emerald-800 ring-emerald-200/80',
    dot: 'bg-emerald-500',
  },
  {
    badge: 'bg-sky-100 text-sky-800',
    chip: 'border-sky-200 bg-sky-50 text-sky-900',
    count: 'bg-sky-50 text-sky-800 ring-sky-200/80',
    dot: 'bg-sky-500',
  },
  {
    badge: 'bg-teal-100 text-teal-800',
    chip: 'border-teal-200 bg-teal-50 text-teal-900',
    count: 'bg-teal-50 text-teal-800 ring-teal-200/80',
    dot: 'bg-teal-500',
  },
  {
    badge: 'bg-indigo-100 text-indigo-800',
    chip: 'border-indigo-200 bg-indigo-50 text-indigo-900',
    count: 'bg-indigo-50 text-indigo-800 ring-indigo-200/80',
    dot: 'bg-indigo-500',
  },
  {
    badge: 'bg-rose-100 text-rose-800',
    chip: 'border-rose-200 bg-rose-50 text-rose-900',
    count: 'bg-rose-50 text-rose-800 ring-rose-200/80',
    dot: 'bg-rose-500',
  },
];

function hashRoleName(role: string): number {
  let h = 0;
  for (let i = 0; i < role.length; i++) {
    h = (h * 31 + role.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Returns deterministic Tailwind classes for any dynamic business role name.
 */
export function getRoleBadgeStyle(
  role: string,
  orderedRoles?: readonly string[]
): RoleBadgeStyle {
  if (orderedRoles && orderedRoles.length > 0) {
    const idx = orderedRoles.findIndex(
      (r) => r.toLowerCase() === role.toLowerCase()
    );
    if (idx !== -1) {
      return ROLE_PALETTE[idx % ROLE_PALETTE.length];
    }
  }
  return ROLE_PALETTE[hashRoleName(role.toLowerCase()) % ROLE_PALETTE.length];
}
