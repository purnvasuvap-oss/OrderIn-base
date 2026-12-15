// GENERATED from shared/customer/DietMark.jsx by scripts/sync-shared.js. Do not edit this copy.

// Indian food-label style veg / non-veg mark. Source: shared/customer/DietMark.jsx.
// Green square with a dot = vegetarian; brown square with a triangle = non-vegetarian.
import React from 'react';

/** 'veg' | 'nonveg' | null from a menu item's type/tags ("Veg", "Non-Veg", "non vegetarian"...). */
export const dietOf = (raw) => {
  const t = String(Array.isArray(raw) ? raw.join(' ') : raw ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!t) return null;
  if (t.includes('nonveg') || t.includes('egg') && !t.includes('eggless')) return 'nonveg';
  if (t.includes('veg')) return 'veg';
  return null;
};

export default function DietMark({ type, size = 14, className = '' }) {
  const diet = type === 'veg' || type === 'nonveg' ? type : dietOf(type);
  if (!diet) return null;
  const color = diet === 'veg' ? '#15803d' : '#8b2e16';
  const label = diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian';
  return (
    <svg
      className={`diet-mark diet-mark--${diet} ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role="img"
      aria-label={label}
      style={{ flex: 'none', verticalAlign: '-2px', marginRight: 6 }}
    >
      <title>{label}</title>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="#fff" stroke={color} strokeWidth="1.6" />
      {diet === 'veg' ? <circle cx="8" cy="8" r="3.6" fill={color} /> : <path d="M8 4.2 L12 11.4 H4 Z" fill={color} />}
    </svg>
  );
}
