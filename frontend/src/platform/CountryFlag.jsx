import React, { useState } from 'react';

// The emoji form of a flag, for when the image cannot load (kept here so this file imports nothing from the app: the dropdown uses it).
const countryFlag = (code) => { const c = String(code || '').toUpperCase(); if (c.length !== 2) return '🌐'; try { return String.fromCodePoint(...[...c].map(ch => ch.charCodeAt(0) + 127397)); } catch { return '🌐'; } };

let names = null; // lower-case country name -> ISO code, from the browser's own region names
const REGIONS = (() => { const a = []; for (let i = 65; i <= 90; i++) for (let j = 65; j <= 90; j++) a.push(String.fromCharCode(i, j)); return a; })();
const ALIAS = { uk: 'GB', 'united kingdom': 'GB', usa: 'US', uae: 'AE', 'south korea': 'KR', russia: 'RU', vietnam: 'VN', turkey: 'TR', czechia: 'CZ' };
function table() {
  if (names) return names;
  names = new Map();
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    for (const c of REGIONS) { let n; try { n = dn.of(c); } catch { n = null; } if (n && n !== c) names.set(n.toLowerCase(), c); }
  } catch { /* no region names in this browser */ }
  return names;
}
/** The ISO code for a country given as a code ("IN") or a name ("India", "United States"); '' when it is neither. */
export function codeOf(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^[A-Za-z]{2}$/.test(s)) return table().size && ![...table().values()].includes(s.toUpperCase()) ? '' : s.toUpperCase();
  const k = s.toLowerCase();
  return ALIAS[k] || table().get(k) || '';
}

/** A country flag as a small image (Windows shows flag emoji as two letters); the emoji when the image cannot load. */
export default function Flag({ code, size = 16 }) {
  const c = String(code || '').toLowerCase();
  const [bad, setBad] = useState(false);
  const h = Math.round(size * 0.75);
  if (c.length !== 2 || bad) return <span className="leading-none" aria-hidden="true">{countryFlag(code)}</span>;
  return <img src={`https://flagcdn.com/w40/${c}.png`} alt="" width={size} height={h} loading="lazy" onError={() => setBad(true)} className="inline-block rounded-[2px] ring-1 ring-black/10 object-cover shrink-0" style={{ width: size, height: h }} />;
}

/** A country's flag and name side by side. Give the code, the name, or both; with neither a known country the name shows alone. */
export function Country({ code, name, className = '' }) {
  const c = codeOf(code) || codeOf(name);
  const label = name ?? code;
  if (!c) return <span className={className}>{label}</span>;
  return <span className={`inline-flex items-center gap-1.5 min-w-0 ${className}`}><Flag code={c} /><span className="truncate">{label}</span></span>;
}
