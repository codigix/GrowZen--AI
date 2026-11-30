import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, ChevronRight } from 'lucide-react';
import { useApi } from './seoApi';

/**
 * The keyword process as one thin bar above the Keywords pages: Find and select, Prepare, My keywords, Roles (primary / secondary), Groups (topics), Use (mapping).
 * Each step opens its page and says what is left in it (counts come from the project's keywords, the same ones those pages show). It adds nothing to the pages
 * and changes none of them: it only shows where you are in the process and what is still open.
 */
const STEPS = [
  { id: 'find', label: 'Find and select', to: '/keyword-management/workspace', at: ['/keyword-management/workspace'] },
  { id: 'prepare', label: 'Prepare', to: '/keyword-management/prepare', at: ['/keyword-management/prepare'] },
  { id: 'roles', label: 'Primary / secondary', to: '/keyword-management/tracked?role=none', at: [] }, // opens My keywords on the ones with no role yet
  { id: 'mine', label: 'My keywords', to: '/keyword-management/tracked', at: ['/keyword-management/tracked'] },
  { id: 'groups', label: 'Groups', to: '/keyword-management/topics', at: ['/keyword-management/topics'] },
  { id: 'use', label: 'Use', to: '/keyword-management/mapping', at: ['/keyword-management/mapping', '/keyword-management/use'] },
];

export function KeywordSteps({ b }) {
  const { pathname } = useLocation();
  const kws = useApi(b ? `/businesses/${b.id}/keywords` : null);
  const sum = useApi(b ? `/businesses/${b.id}/keyword-workspace/summary` : null);
  const all = Array.isArray(kws.data) ? kws.data : kws.data?.keywords;
  const ready = Array.isArray(all);
  const list = (all || []).filter(k => k.tracked !== false);
  const noRole = list.filter(k => k.role !== 'primary' && k.role !== 'secondary').length;
  const ungrouped = list.filter(k => !k.cluster).length;
  const unmapped = list.filter(k => !k.target_url).length;
  const waiting = sum.data?.workspace ?? null;
  // what is left in each step: null = nothing to say, 0 = done
  const left = {
    find: waiting,
    prepare: null,
    mine: ready ? list.length : null,
    roles: ready && list.length ? noRole : null,
    groups: ready && list.length ? ungrouped : null,
    use: ready && list.length ? unmapped : null,
  };
  const text = {
    find: (n) => (n === 0 ? 'nothing waiting' : `${n} to review`),
    mine: (n) => `${n} saved`,
    roles: (n) => (n === 0 ? 'all set' : `${n} without a role`),
    groups: (n) => (n === 0 ? 'all grouped' : `${n} not grouped`),
    use: (n) => (n === 0 ? 'all mapped' : `${n} not mapped`),
  };
  const { search } = useLocation();
  const onRoles = (pathname === '/keyword-management/tracked' && new URLSearchParams(search).has('role')) || (pathname === '/keyword-management/prepare' && new URLSearchParams(search).get('step') === 'roles');
  const here = onRoles ? 'roles' : (STEPS.find(s => s.at.some(p => pathname === p || pathname.startsWith(`${p}/`)))?.id || '');
  return (
    <nav aria-label="Keyword process" className="mb-3 rounded-xl bg-white ring-1 ring-slate-200 px-2 py-1.5 flex flex-wrap items-center gap-x-0.5 gap-y-1">
      {STEPS.map((s, i) => {
        const n = left[s.id];
        const done = n === 0 && s.id !== 'mine';
        const on = here === s.id;
        return (
          <React.Fragment key={s.id}>
            {i > 0 && <ChevronRight size={14} className="text-slate-300 shrink-0" aria-hidden="true" />}
            <Link to={s.id === 'roles' && n === 0 ? '/keyword-management/tracked?role=primary' : s.to} aria-current={on ? 'step' : undefined} title={s.id === 'roles' ? 'Mark each keyword as the primary keyword of its page or as a secondary one (in My keywords)' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-12.5 whitespace-nowrap ${on ? 'bg-indigo-50 text-indigo-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
              <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-11 font-bold ${done ? 'bg-emerald-100 text-emerald-700' : on ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{done ? <Check size={12} /> : i + 1}</span>
              {s.label}
              {n != null && text[s.id] && <span className={`text-12 font-normal ${done ? 'text-emerald-700' : n > 0 && s.id !== 'mine' && s.id !== 'find' ? 'text-amber-700' : 'text-slate-500'}`}>· {text[s.id](n)}</span>}
            </Link>
          </React.Fragment>
        );
      })}
    </nav>
  );
}

export default KeywordSteps;
