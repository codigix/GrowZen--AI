import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useSiteAudit } from './WebsiteAuditTool';
import Improvements from './OnPageImprovements';
import { Card, SkList } from './SeoUi';

const ORDER = { critical: 0, serious: 1, warning: 2, info: 3 };

/** The website audit's improvements (on-page and technical & speed, each with the score it adds and a how-to-fix guide), read from the latest audit of the project's website. */
export default function AuditImprovements({ b }) {
  const sa = useSiteAudit(b);
  const a = sa.report;
  const crawl = a?.result?.crawl;
  const pages = crawl?.pages || [];
  const byDevice = a?.result?.pagespeed_devices;
  const ps = byDevice?.mobile || (byDevice && byDevice[Object.keys(byDevice).find(d => byDevice[d])]) || a?.result?.pagespeed;
  const issues = useMemo(() => {
    const mobile = a?.result?.issues_by_device?.mobile;
    const list = mobile && a?.result?.crawl_issues ? [...mobile, ...a.result.crawl_issues] : (a?.issues || []);
    return [...list].sort((x, y) => (ORDER[x.level] ?? 9) - (ORDER[y.level] ?? 9));
  }, [a]);
  if (!sa.history.data) return <SkList rows={3} />;
  if (!a || a.status !== 'done') {
    return (
      <Card title="Website audit improvements" subtitle="On-page and technical fixes from the site audit">
        <p className="text-13 text-slate-600">{sa.running ? 'The audit is running. The improvements appear here when it finishes.' : 'No website audit has finished yet.'} <Link to="/website-audit" className="font-semibold text-indigo-700 hover:underline">Run the website audit</Link></p>
      </Card>);
  }
  return <Improvements issues={issues} pages={pages} business={b} score={crawl?.score} technical={ps} onRecheck={sa.start} rechecking={sa.busy === 'start' || sa.running} />;
}
