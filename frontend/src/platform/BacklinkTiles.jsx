import React from 'react';

/**
 * A row of figure tiles shared by the Backlinks pages.
 * items: [{ label, value, sub, tone?: 'text-...', onClick?, active?, hint?, bar?: 0-100, barColor? }]
 * A tile with onClick is a button (and a filter when `active` says it is on).
 */
export default function Tiles({ items, cols = 'lg:grid-cols-5' }) {
  return (
    <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${cols}`}>
      {items.map(t => {
        const Tag = t.onClick ? 'button' : 'div';
        return (
          <Tag key={t.label} type={t.onClick ? 'button' : undefined} onClick={t.onClick} aria-pressed={t.onClick ? !!t.active : undefined} title={t.hint}
            className={`min-w-0 rounded-xl bg-white px-4 py-3 text-left ring-1 ${t.active ? 'ring-2 ring-indigo-400' : 'ring-slate-200'} ${t.onClick ? 'cursor-pointer hover:ring-slate-300' : ''}`}>
            <div className="truncate text-12.5 text-slate-600">{t.label}</div>
            <div className={`text-24 font-bold tabular-nums leading-tight ${t.value === 0 || t.value === '0' ? 'text-slate-300' : (t.tone || 'text-slate-900')}`}>{typeof t.value === 'number' ? t.value.toLocaleString('en-US') : t.value}</div>
            {t.bar != null && <div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, t.bar))}%`, backgroundColor: t.barColor || '#6366f1' }} /></div>}
            {t.sub && <div className="mt-0.5 truncate text-12 text-slate-500">{t.sub}</div>}
          </Tag>
        );
      })}
    </div>
  );
}
