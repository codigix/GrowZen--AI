import React from 'react';
import { Bot, UserRound, AlertTriangle } from 'lucide-react';
import { Card, Badge, ErrorNote } from './SeoUi';
import { useApi } from './seoApi';

const WHO = {
  agent: ['The agent fixes this', 'green', Bot],
  you: ['You or your developer', 'amber', UserRound],
};

/** The critical problems of the latest audits, on the Website Audit page: each kind with the number of pages, and who solves it (the agent by itself, or the person). */
export default function CriticalWho({ b }) {
  const r = useApi(`/businesses/${b.id}/seo-autopilot/critical`);
  if (r.error) return <Card title="Critical problems"><ErrorNote>{r.error.message}</ErrorNote></Card>;
  const d = r.data;
  if (!d || !d.total) return null;
  return (
    <Card title={`${d.total} critical problem${d.total === 1 ? '' : 's'} found by the audit`} subtitle={`${d.agent} the agent solves by itself · ${d.you} you or your developer have to solve. The same problem on many pages is one line.`}>
      <ul className="divide-y divide-slate-100">
        {d.items.map(x => { const [label, tone, Icon] = WHO[x.who] || WHO.you; return (
          <li key={x.code} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <AlertTriangle size={15} className="shrink-0 text-red-500" />
              <b className="text-14 text-slate-900">{x.title}</b>
              {x.count > 1 && <Badge tone="red">{x.count} pages</Badge>}
              <Badge tone={tone}><span className="inline-flex items-center gap-1"><Icon size={12} />{label}</span></Badge>
              {x.done && <Badge tone="green">Already fixed once</Badge>}
            </div>
            <p className="mt-1.5 text-13 text-slate-700"><b className="font-semibold">{x.who === 'agent' ? 'What the agent does: ' : 'Why it is yours: '}</b>{x.how}</p>
            {x.fix && <p className="mt-1 text-13 text-slate-600"><b className="font-semibold">How to fix it: </b>{x.fix}</p>}
            {x.examples?.length > 0 && <details className="mt-1.5 text-12.5 text-slate-500"><summary className="cursor-pointer font-semibold text-slate-600">Where ({x.count})</summary><ul className="mt-1 list-disc pl-5">{x.examples.map((e, i) => <li key={i}>{e}</li>)}{x.count > x.examples.length && <li>and {x.count - x.examples.length} more</li>}</ul></details>}
          </li>); })}
      </ul>
      {!d.connected && <p className="mt-2 text-13 text-amber-800">The website is not connected yet, so the agent cannot change anything on it. Connect it in Website changes (SEO Autopilot, Fixes &amp; website) and the “agent” lines can start.</p>}
    </Card>);
}
