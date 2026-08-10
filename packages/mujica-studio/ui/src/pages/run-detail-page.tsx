import * as React from "react";
import { ArrowLeft, Copy, Gauge, PackageOpen } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ReplayWorkbench } from "@/components/replay-workbench";
import { PageHeading, RouteError, RouteLoading } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useRouteData } from "@/data";
import type { RunRouteData, StudioRouteManifest } from "@/types";

export function RunDetailPage({ manifest }: { manifest: StudioRouteManifest }): React.JSX.Element {
  const { runId = "" } = useParams();
  const packaged = manifest.packagedRuns.find((run) => run.id === runId);
  const { data, error, loading } = useRouteData<RunRouteData>(packaged?.path ?? null);
  const [copied, setCopied] = React.useState(false);

  if (!packaged) {
    const command = `mujica studio . --run ${runId}`;
    return (
      <>
        <PageHeading
          eyebrow="Run detail"
          title="Run is not packaged in this Studio"
          description="The ledger knows this immutable id, but its full trajectory and rendered frames were intentionally not copied into this content-addressed Studio."
        />
        <Card className="grid min-h-[360px] place-items-center">
          <CardContent className="max-w-xl p-10 text-center">
            <PackageOpen className="mx-auto mb-5 size-10 text-slate-500" />
            <p className="font-mono text-sm text-slate-200">{runId}</p>
            <p className="mt-3 text-sm leading-6 text-slate-500">Generate a new Studio artifact with this Run selected:</p>
            <code className="mt-4 block rounded-xl border border-white/[0.08] bg-black/30 p-4 text-left text-xs">{command}</code>
            <div className="mt-5 flex justify-center gap-2">
              <Button asChild variant="outline"><Link to="/runs"><ArrowLeft className="size-4" /> Run ledger</Link></Button>
              <Button onClick={() => {
                void navigator.clipboard.writeText(command).then(() => setCopied(true));
              }}>
                <Copy className="size-4" /> {copied ? "Copied" : "Copy command"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </>
    );
  }

  if (loading || !data && !error) return <RouteLoading label={`Loading ${runId}`} />;
  if (error) return <RouteError error={error} />;
  if (!data) return <RouteLoading />;

  return (
    <>
      <PageHeading
        eyebrow="Run detail"
        title={data.run.subject?.assembly ?? data.run.id}
        description={`${data.run.id} · ${data.run.subject?.controller ?? "unknown controller"} · immutable ${data.role} evidence`}
        aside={(
          <div className="flex items-center gap-2">
            {data.run.manifest?.policyCheckpoint ? (
              <Badge variant="warning">
                checkpoint {data.run.manifest.policyCheckpoint.steps} · diagnostic only
              </Badge>
            ) : null}
            <Badge variant={data.replay ? "success" : "warning"}>
              {data.replay
                ? `${data.replay.frameCount} ${data.replay.renderMode === "webgl-scene-v1" ? "WebGL states" : "display frames"} / ${data.replay.sourceFrameCount ?? data.run.trajectory.total} source`
                : "no replay"}
            </Badge>
            <Button asChild size="sm" variant="outline"><Link to="/runs"><ArrowLeft className="size-3.5" /> Ledger</Link></Button>
          </div>
        )}
      />
      {data.run.performance ? (
        <Card className="mb-5">
          <CardContent className="grid gap-4 p-5 sm:grid-cols-[auto_repeat(4,minmax(0,1fr))] sm:items-center">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300">
                <Gauge className="size-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-100">Host controller timing</p>
                <p className="text-xs text-slate-500">Diagnostic only · outside Judge identity</p>
              </div>
            </div>
            {[
              ["Mean", `${data.run.performance.meanMs.toFixed(3)} ms`],
              ["p99", `${data.run.performance.p99Ms.toFixed(3)} ms`],
              ["Period", `${data.run.performance.controlPeriodMs.toFixed(3)} ms`],
              ["Misses", `${data.run.performance.deadlineMissCount} / ${data.run.performance.sampleCount}`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3">
                <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">{label}</p>
                <p className="mt-1 font-mono text-sm text-slate-100">{value}</p>
              </div>
            ))}
            {data.run.performance.runtimeSchedule ? (
              <div className="sm:col-span-5">
                <p className="mb-2 text-[11px] uppercase tracking-[0.18em] text-slate-500">
                  Runtime-owned deterministic schedule
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {data.run.performance.runtimeSchedule.stages.map((stage) => (
                    <div
                      key={stage.id}
                      className="rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-mono text-xs text-cyan-200">{stage.id}</p>
                        <Badge variant="secondary">{stage.requestedRateHz.toFixed(0)} Hz</Badge>
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        every {stage.periodSteps} tick{stage.periodSteps === 1 ? "" : "s"} · {stage.sampleCount} calls
                      </p>
                      <p className="mt-1 font-mono text-xs text-slate-300">
                        mean {stage.meanMs.toFixed(3)} ms · p99 {stage.p99Ms.toFixed(3)} ms
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {data.run.performance.policyActorExecution ? (
              <div className="sm:col-span-5">
                <p className="mb-2 text-[11px] uppercase tracking-[0.18em] text-slate-500">
                  Frozen Policy actor cadence
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-mono text-xs text-cyan-200">actor inference</p>
                      <Badge variant="secondary">
                        {data.run.performance.policyActorExecution.requestedRateHz.toFixed(0)} Hz
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      zero-order hold · every {data.run.performance.policyActorExecution.periodSteps} ticks · {data.run.performance.policyActorExecution.sampleCount} calls
                    </p>
                    <p className="mt-1 font-mono text-xs text-slate-300">
                      mean {data.run.performance.policyActorExecution.meanMs.toFixed(3)} ms · p99 {data.run.performance.policyActorExecution.p99Ms.toFixed(3)} ms
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">Callback deadline</p>
                    <p className="mt-1 font-mono text-sm text-slate-100">
                      {data.run.performance.policyActorExecution.callbackDeadlineMs.toFixed(3)} ms
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {data.run.performance.policyActorExecution.deadlineMissCount} actor inference misses
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      <ReplayWorkbench
        selection={{
          selectedRun: data.run,
          selectedReplay: data.replay,
          comparisonRun: null,
          comparisonReplay: null,
        }}
      />
    </>
  );
}
