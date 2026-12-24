import React, { useState } from 'react';
import { Copy, LayoutDashboard, Webhook } from 'lucide-react';
import { Button } from './SeoUi';
import ReactSitePanel from './ReactSitePanel';
import SitePublishPanel from './SitePublishPanel';

/** The route handler a Next.js site without an admin panel adds to receive posts from bevisibe (App Router). */
const RECEIVER_CODE = `// app/api/bevisibe/route.ts
import crypto from "crypto";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { savePost } from "@/lib/posts"; // your storage: database table, CMS, file...

export async function POST(req: Request) {
  const raw = await req.text(); // the signature is computed on the RAW body
  const sig = req.headers.get("x-growzen-signature") || "";
  const expected = "sha256=" + crypto.createHmac("sha256", process.env.BEVISIBE_SECRET!).update(raw).digest("hex");
  const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!ok) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  const data = JSON.parse(raw);
  if (data.event === "ping") return NextResponse.json({ ok: true });

  if (data.event === "article.publish") {
    const a = data.article; // id, title, slug, html, meta_description, keyword, secondary_keywords, schema_jsonld
    const status = data.mode === "draft" ? "draft" : data.mode === "schedule" ? "future" : "publish";
    await savePost({ slug: a.slug, title: a.title, html: a.html, description: a.meta_description,
      jsonld: a.schema_jsonld, status, publishAt: data.publish_at }); // upsert on slug
    revalidatePath("/blog");
    revalidatePath(\`/blog/\${a.slug}\`);
    return NextResponse.json({ id: String(a.id), url: \`\${process.env.NEXT_PUBLIC_SITE_URL}/blog/\${a.slug}\`, status });
  }
  return NextResponse.json({ ok: true });
}`;

function Choice({ active, icon: Icon, title, hint, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className={`text-left p-3 rounded-xl border cursor-pointer transition-colors ${active ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
      <span className="flex items-center gap-2 font-bold text-slate-900 text-[13px]"><Icon size={14} className="text-indigo-600" />{title}</span>
      <span className="block text-[11px] text-slate-500 mt-0.5">{hint}</span>
    </button>
  );
}

/**
 * Publishing destination: a Next.js website. Two ways to connect it:
 *  - with an admin panel: the site has its own blog API behind a login or API key (same connection as the React.js website);
 *  - without an admin panel: bevisibe sends each post, signed, to a small route in the site (signed webhook).
 */
export default function NextSitePanel({ b, article, featured, toast, onChanged, onConnection, defaultWhen, adminConnected, webhookConnected, prepare, onEdit }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(`bevisibe.nextmode.${b.id}`) || ''; } catch { return ''; }
  } );
  const chosen = mode || (!webhookConnected && adminConnected ? 'admin' : 'noadmin');
  const pick = (m) => { setMode(m); try { localStorage.setItem(`bevisibe.nextmode.${b.id}`, m); } catch { /* this page only */ } };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-2xl">
        <Choice active={chosen === 'admin'} icon={LayoutDashboard} title="With admin panel" onClick={() => pick('admin')}
          hint="Your Next.js site has an admin/CMS API. bevisibe signs in with an integration user or API key and creates the post." />
        <Choice active={chosen === 'noadmin'} icon={Webhook} title="Without admin panel" onClick={() => pick('noadmin')}
          hint="No admin needed. bevisibe sends each post, signed, to one route you add to your Next.js project." />
      </div>
      {chosen === 'admin' ? (
        <ReactSitePanel b={b} article={article} featured={featured} toast={toast} defaultWhen={defaultWhen} onChanged={onChanged} onConnection={onConnection} prepare={prepare} onEdit={onEdit} />
      ) : (
        <div className="space-y-4">
          <div className="max-w-2xl rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[12px] text-slate-700 space-y-2">
            <div className="font-bold text-slate-900">Add this to your Next.js project first</div>
            <ol className="list-decimal pl-4 space-y-0.5">
              <li>Add the route below as <code className="font-mono">app/api/bevisibe/route.ts</code> and write <code className="font-mono">savePost</code> to store the post (database, CMS or file).</li>
              <li>Set <code className="font-mono">BEVISIBE_SECRET</code> and <code className="font-mono">NEXT_PUBLIC_SITE_URL</code> in your environment (the secret is the one you generate in step 1 below).</li>
              <li>Add <code className="font-mono">/blog</code> and <code className="font-mono">/blog/[slug]</code> pages that read the stored posts, and deploy over HTTPS.</li>
            </ol>
            <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 text-slate-100 p-3 text-[11px] leading-relaxed font-mono">{RECEIVER_CODE}</pre>
            <Button size="sm" icon={Copy} onClick={() => navigator.clipboard?.writeText(RECEIVER_CODE).then(() => toast('Next.js route copied'))}>Copy code</Button>
          </div>
          <SitePublishPanel b={b} article={article} featured={featured} toast={toast} defaultWhen={defaultWhen} onChanged={onChanged} lockMethod="webhook" prepare={prepare} onEdit={onEdit} />
        </div>
      )}
    </div>
  );
}
