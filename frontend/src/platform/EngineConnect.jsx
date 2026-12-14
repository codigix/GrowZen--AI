import React, { useState } from 'react';
import { Check, ExternalLink, PlugZap, X } from 'lucide-react';
import { Card, Button, useAction } from './SeoUi';
import { api } from './seoApi';

const KEY_PAGE = { Gemini: 'https://aistudio.google.com/apikey', Groq: 'https://console.groq.com/keys', NVIDIA: 'https://build.nvidia.com/settings/api-keys', Claude: 'https://console.anthropic.com/settings/keys' };

/** The AI platforms the prompts are asked to: which have a key on the server, a real test of each, and where to get the missing keys. */
export default function EngineConnect({ b, engines, onChange }) {
  const [busy, , run] = useAction();
  const [res, setRes] = useState({});
  const list = engines?.length ? engines : Object.keys(KEY_PAGE).map(engine => ({ engine, connected: false, env: '' }));
  const missing = list.filter(e => !e.connected).length;
  const test = (e) => run(e.engine, async () => { const r = await api(`/businesses/${b.id}/geo/engines/${e.engine}/test`, { method: 'POST' }); setRes(x => ({ ...x, [e.engine]: r })); if (r.ok) onChange?.(); });
  return (
    <Card title="Connect AI platforms" subtitle={missing ? `${list.length - missing} of ${list.length} connected: each prompt is asked to every connected platform. Answers from the API can differ from the logged-in apps, so read them as a trend.` : 'All platforms connected: each prompt is asked to every one. Press Test to check a key.'} action={<PlugZap size={16} className="text-indigo-500" />}>
      <ul className="divide-y divide-slate-100">
        {list.map(e => {
          const r = res[e.engine];
          return (
            <li key={e.engine} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className={`grid h-6 w-6 place-items-center rounded-full ${e.connected ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>{e.connected ? <Check size={14} /> : <X size={14} />}</span>
              <div className="min-w-[160px] flex-1">
                <div className="text-13.5 font-semibold text-slate-900">{e.engine}</div>
                <div className="text-12 text-slate-500">{e.connected ? 'Key found on the server' : <>Add <code className="rounded bg-slate-100 px-1 text-slate-700">{e.env}</code> to the server settings (backend .env) and restart it</>}</div>
                {r && <div className={`mt-0.5 text-12 ${r.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{r.message}</div>}
              </div>
              {!e.connected && <a href={KEY_PAGE[e.engine]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">Get a key <ExternalLink size={12} /></a>}
              <Button size="sm" busy={busy === e.engine} onClick={() => test(e)}>Test</Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
