import * as React from "react";
import { ArrowRight, Copy, GitCompareArrows, PlaySquare, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { PageHeading, RouteError, RouteLoading } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useRouteData } from "@/data";
import type { RunsRouteData, StudioRouteManifest } from "@/types";

export function RunsPage({ manifest }: { manifest: StudioRouteManifest }): React.JSX.Element {
  const { data, error, loading } = useRouteData<RunsRouteData>(manifest.paths.runs);
  const [query, setQuery] = React.useState("");
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  if (loading || !data && !error) return <RouteLoading label="Loading immutable Run ledger" />;
  if (error) return <RouteError error={error} />;
  if (!data) return <RouteLoading />;

  const packaged = new Map(data.packagedRuns.map((run) => [run.id, run]));
  const filtered = data.runs
    .filter((run) => run.id.toLowerCase().includes(query.trim().toLowerCase()))
    .reverse();

  return (
    <>
      <PageHeading
        eyebrow="Iteration ledger"
        title="Simulation and evaluation Runs"
        description="Browse completed evidence without mounting every replay at once. Runs selected when this Studio was generated are marked playable; the rest remain immutable ledger entries."
        aside={manifest.paths.compare ? (
          <Button asChild variant="outline">
            <Link to="/compare"><GitCompareArrows className="size-4" /> Open packaged comparison</Link>
          </Button>
        ) : undefined}
      />

      <div className="mb-4 flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4">
        <Search className="size-4 text-slate-500" />
        <input
          aria-label="Filter Runs"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter by immutable Run id…"
          className="h-12 w-full bg-transparent text-sm text-slate-200 outline-none placeholder:text-slate-600"
        />
        {query ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setQuery("")}>
            Clear
          </Button>
        ) : null}
        <Badge variant="secondary">{filtered.length} / {data.runs.length}</Badge>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="divide-y divide-white/[0.06] p-0">
          {query.trim() && filtered.length === 0 ? (
            <div className="px-5 py-4">
              <p className="text-sm text-slate-200">No Runs match “{query.trim()}”.</p>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                The ledger still has {data.runs.length} immutable {data.runs.length === 1 ? "row" : "rows"}. Clear the filter to see them.
              </p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setQuery("")}>
                Clear filter
              </Button>
            </div>
          ) : filtered.map((run) => {
            const packagedRun = packaged.get(run.id);
            const command = `mujica studio . --run ${run.id}`;
            const runHref = `/runs/${encodeURIComponent(run.id)}`;
            return (
              <div key={run.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(7rem,0.5fr))_auto] lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {packagedRun ? (
                      <span className="truncate font-mono text-xs text-slate-200">{run.id}</span>
                    ) : (
                      <Link
                        to={runHref}
                        className="truncate font-mono text-xs text-slate-200 hover:text-cyan-200 hover:underline underline-offset-2"
                      >
                        {run.id}
                      </Link>
                    )}
                    {packagedRun ? <Badge variant="success">{packagedRun.role} · playable</Badge> : <Badge variant="secondary">ledger only</Badge>}
                    {run.policyCheckpoint ? (
                      <Badge variant="warning">
                        checkpoint {run.policyCheckpoint.steps} · diagnostic
                      </Badge>
                    ) : null}
                  </div>
                  <div
                    className="mt-1 break-all font-mono text-[10px] text-slate-600"
                    title={run.resultHash ?? undefined}
                  >
                    {run.resultHash ?? "no result hash"}
                  </div>
                </div>
                <div className="text-xs">
                  <div className="text-slate-500">Seed</div>
                  <div className="mt-1 font-mono text-slate-300">{run.seed ?? "—"}</div>
                </div>
                <div className="text-xs">
                  <div className="text-slate-500">Training steps</div>
                  <div className="mt-1 font-mono text-slate-300">{run.trainingSteps ?? 0}</div>
                </div>
                <div className="text-xs">
                  <div className="text-slate-500">MuJoCo</div>
                  <div className="mt-1 font-mono text-slate-300">{run.mujocoVersion ?? "—"}</div>
                </div>
                {packagedRun ? (
                  <Button asChild size="sm">
                    <Link to={runHref}>
                      <PlaySquare className="size-3.5" /> Open <ArrowRight className="size-3.5" />
                    </Link>
                  </Button>
                ) : (
                  <div className="flex min-w-0 flex-col items-stretch gap-1.5 lg:max-w-xs lg:justify-self-end">
                    <span className="text-[11px] leading-4 text-slate-600">not packaged in this Studio</span>
                    <code className="block overflow-x-auto rounded-xl border border-white/[0.08] bg-black/30 px-2.5 py-1.5 text-left text-xs text-slate-300">
                      {command}
                    </code>
                    <Button
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(command).then(() => setCopiedId(run.id));
                      }}
                    >
                      <Copy className="size-3.5" /> {copiedId === run.id ? "Copied" : "Copy command"}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </>
  );
}
