import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ScanSearch } from 'lucide-react';
import { SeoShell, Card, Badge, Button, Empty } from './SeoUi';
import { useAuditOverview } from './projectData';

const pct = (v) => (v == null ? '—' : `${v}%`);

// AI readiness reads the project's finished Website Audit. It never runs a second audit: with no audit yet, it asks for the Website Audit first.
function Body({ b }) {
  const r = useAuditOverview(b);
  if (r.loading) return null;
  if (r.error || !r.data) {
    return (
      <Card>
        <Empty>
          <span>Run the Website Audit first. AI readiness is read from it, so there is nothing to show yet.</span>
          <Link to="/website-audit"><Button variant="primary" icon={ScanSearch}>Open Website Audit</Button></Link>
        </Empty>
      </Card>
    );
  }
  const d = r.data;
  const tiles = [['AI Search Health', pct(d.ai)], ['Site Health', pct(d.health)], ['Pages crawled', d.crawled ?? d.pages ?? '—'], ['Errors', d.errors ?? '—']];
  const issues = d.top_issues || [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([k, v]) => <div key={k} className="rounded-lg border border-slate-200 bg-white px-4 py-3"><div className="text-12 text-slate-500">{k}</div><div className="mt-1 text-24 font-bold tabular-nums text-slate-900">{v}</div></div>)}
      </div>
      <Card title="What to fix for AI search" subtitle="From your latest Website Audit">
        {issues.length ? (
          <ul className="divide-y divide-slate-100">
            {issues.map(g => <li key={g.title} className="flex items-start justify-between gap-3 py-2.5"><div><div className="text-13.5 font-semibold text-slate-800">{g.title}</div><div className="text-12.5 text-slate-500">{g.fix}</div></div><Badge>{g.count}</Badge></li>)}
          </ul>
        ) : <Empty>No issues found in the last audit.</Empty>}
        <div className="mt-3"><Link to="/website-audit" className="inline-flex items-center gap-1 text-13 font-semibold text-indigo-600 hover:underline">Open the full audit <ArrowRight size={13} /></Link></div>
      </Card>
    </div>
  );
}

export default function AiReadinessPage() {
  return <SeoShell title="AI Readiness" subtitle="How ready your site is for AI search, read from the Website Audit">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
