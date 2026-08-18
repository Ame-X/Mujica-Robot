import * as React from "react";
import {
  ArrowRight,
  BookOpenCheck,
  Bot,
  CheckCircle2,
  CircleDot,
  FlaskConical,
  GitBranch,
  PlaySquare,
  Shapes,
} from "lucide-react";
import { Link } from "react-router-dom";
import { PageHeading, RouteError, RouteLoading } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useRouteData } from "@/data";
import { studioHomePath } from "@/lib/studio-routes";
import { HistoricalUnavailablePage } from "@/pages/historical-unavailable-page";
import type { ProjectRouteData, StudioRouteManifest } from "@/types";

function Stat({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  detail: string;
}): React.JSX.Element {
  return (
    <Card className="bg-white/[0.025]">
      <CardContent className="p-4">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {label}<Icon className="size-4 text-cyan-200/70" />
        </div>
        <div className="mt-2 font-display text-2xl font-semibold text-slate-100">{value}</div>
        <div className="mt-1 text-xs text-slate-500">{detail}</div>
      </CardContent>
    </Card>
  );
}

export function OverviewPage({ manifest }: { manifest: StudioRouteManifest }): React.JSX.Element {
  const { data, error, loading } = useRouteData<ProjectRouteData>(manifest.paths.project);
  if (loading) return <RouteLoading label="Loading project charter" />;
  if (error) return <RouteError error={error} />;
  if (!data) return <HistoricalUnavailablePage home={studioHomePath(manifest)} surface="project charter" />;

  const activeStages = data.charter.capabilityStages.filter((stage) => stage.status === "active");
  const designSeries = data.currentDesignSeries?.result;
  const emphasis = designSeries?.route?.nextDevelopmentEmphasis
    ?? data.currentDesignProbe?.result?.nextDevelopmentEmphasis;
  const inceptionStudy = data.inception.study;
  return (
    <>
      <PageHeading
        eyebrow="Project overview"
        title={data.charter.title}
        description={data.charter.proposition}
        aside={(
          <div className="flex flex-wrap gap-2">
            <Badge><Bot className="size-3" /> {data.project.id}</Badge>
            {emphasis ? <Badge variant="warning">{emphasis}</Badge> : null}
          </div>
        )}
      />

      <section className="mb-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Shapes} label="Assemblies" value={data.counts.assemblies} detail="Compiled embodiment variants" />
        <Stat icon={PlaySquare} label="Runs" value={data.counts.runs} detail="Immutable simulation evidence" />
        <Stat icon={FlaskConical} label="Experiments" value={data.counts.researchExperiments} detail={`${data.counts.researchSessions} governed sessions`} />
        <Stat icon={GitBranch} label="Revisions" value={data.counts.revisions} detail="Kept robot lineage" />
      </section>

      {designSeries ? (
        <Card className="mb-5 border-amber-300/15 bg-amber-300/[0.025]">
          <CardHeader>
            <div className="flex flex-wrap gap-2">
              <Badge variant="warning">
                <FlaskConical className="size-3" /> Causal experiment memory
              </Badge>
              <Badge variant="success">retain {designSeries.retainedProbe}</Badge>
              <Badge variant="secondary">
                {designSeries.sourceClosureComplete ? "source-frozen" : "legacy result-only"}
              </Badge>
            </div>
            <CardTitle>
              {designSeries.route?.nextDevelopmentEmphasis} → {designSeries.route?.nextSurface}
            </CardTitle>
            <CardDescription>{designSeries.route?.rationale}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 pt-0 md:grid-cols-[1fr_1fr]">
            <div className="rounded-lg bg-white/[0.035] p-4">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Exhausted intervention classes
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {(designSeries.exhaustedInterventionClasses ?? []).map((item) => (
                  <Badge key={item} variant="destructive">{item}</Badge>
                ))}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.035] p-4 text-xs leading-5 text-slate-400">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Exit condition
              </div>
              {designSeries.route?.switchCondition}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card className="mb-5 overflow-hidden bg-[radial-gradient(circle_at_90%_0%,rgba(167,139,250,0.12),transparent_38%),rgba(2,6,23,0.62)]">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={data.inception.status === "RESEARCH_COMPLETE" ? "success" : "warning"}>
              <BookOpenCheck className="size-3" /> Stage 0 · {data.inception.status}
            </Badge>
            {inceptionStudy ? <Badge>{inceptionStudy.decision.route}</Badge> : null}
          </div>
          <CardTitle>Project inception research</CardTitle>
          <CardDescription>
            {inceptionStudy
              ? `${inceptionStudy.discovery.tracks.length} question-led tracks · ${inceptionStudy.sources.length} repository references · ${inceptionStudy.decision.selectedSources.join(", ")} selected`
              : `${data.inception.purpose ?? "Harness fixture"} · promotion requires ${data.inception.promotionGate ?? "a Prior Art Study"}`}
          </CardDescription>
        </CardHeader>
        {inceptionStudy ? (
          <CardContent className="grid gap-4 pt-0 lg:grid-cols-[1fr_1fr]">
            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Discovery tracks</div>
              <div className="flex flex-wrap gap-2">
                {inceptionStudy.discovery.tracks.map((track) => <Badge key={track.id} variant="secondary">{track.id}</Badge>)}
              </div>
            </div>
            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Known unknowns</div>
              <ul className="space-y-1 text-xs leading-5 text-slate-400">
                {inceptionStudy.discovery.knownUnknowns.slice(0, 3).map((item) => <li key={item}>· {item}</li>)}
              </ul>
              <p className="mt-2 font-mono text-[10px] text-slate-600">
                refresh on {inceptionStudy.discovery.refreshTriggers.join(" · ")}
              </p>
            </div>
          </CardContent>
        ) : null}
      </Card>

      <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <Card className="overflow-hidden bg-[radial-gradient(circle_at_10%_0%,rgba(34,211,238,0.12),transparent_42%),rgba(2,6,23,0.62)]">
          <CardHeader>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-violet-200/70">
              <FlaskConical className="size-4" /> North star
            </div>
            <CardTitle className="text-2xl leading-8">{data.charter.northStar.statement}</CardTitle>
            <CardDescription>
              {data.charter.northStar.stage ?? "project"} · {data.charter.northStar.benchmark ?? "declared capability"}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 pt-1">
            {data.selectedRunId ? (
              <Button asChild>
                <Link to={`/runs/${encodeURIComponent(data.selectedRunId)}`}>
                  Open selected Run <ArrowRight className="size-4" />
                </Link>
              </Button>
            ) : null}
            {data.comparisonRunId ? (
              <Button asChild variant="outline">
                <Link to="/compare">Open A/B comparison</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Capability stages</CardTitle>
            <CardDescription>Charter-defined questions, separated from individual optimization Runs.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.charter.capabilityStages.map((stage) => {
              const active = stage.status === "active";
              const accepted = stage.status === "accepted";
              return (
                <div key={stage.id} className="flex gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                  {accepted
                    ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                    : <CircleDot className={`mt-0.5 size-4 shrink-0 ${active ? "text-cyan-200" : "text-slate-600"}`} />}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-slate-200">{stage.name ?? stage.id}</span>
                      <Badge variant={accepted ? "success" : active ? "default" : "secondary"}>{stage.status}</Badge>
                    </div>
                    {stage.question ? <p className="mt-1 text-xs leading-5 text-slate-500">{stage.question}</p> : null}
                    {accepted ? (
                      <p className="mt-1 font-mono text-[10px] leading-4 text-slate-600">
                        qualified for {stage.evidenceScopes?.map((scope) => scope.assembly).join(", ") || "no Assembly"}
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {activeStages.length === 0 ? <p className="text-sm text-slate-500">No active stage is declared.</p> : null}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
