import * as React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/app-shell";
import { ComparePage } from "@/pages/compare-page";
import { DesignsPage } from "@/pages/designs-page";
import { EvidencePage } from "@/pages/evidence-page";
import { HistoricalUnavailablePage } from "@/pages/historical-unavailable-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { OverviewPage } from "@/pages/overview-page";
import { RunDetailPage } from "@/pages/run-detail-page";
import { RunsPage } from "@/pages/runs-page";
import { LivePage } from "@/pages/live-page";
import { historicalRoutesAvailable, studioHomeLabel, studioHomePath } from "@/lib/studio-routes";
import type { StudioRouteManifest } from "@/types";

export function App({ manifest }: { manifest: StudioRouteManifest }): React.JSX.Element {
  const home = studioHomePath(manifest);
  const historical = historicalRoutesAvailable(manifest);
  const unavailable = <HistoricalUnavailablePage home={home} />;
  return (
    <Routes>
      <Route element={<AppShell manifest={manifest} />}>
        <Route index element={<Navigate replace to={home} />} />
        <Route path="overview" element={historical ? <OverviewPage manifest={manifest} /> : unavailable} />
        <Route path="designs" element={historical ? <DesignsPage manifest={manifest} /> : unavailable} />
        <Route path="runs" element={historical ? <RunsPage manifest={manifest} /> : unavailable} />
        <Route path="runs/:runId" element={historical ? <RunDetailPage manifest={manifest} /> : unavailable} />
        <Route path="live" element={<LivePage manifest={manifest} />} />
        <Route path="compare" element={historical ? <ComparePage manifest={manifest} /> : unavailable} />
        <Route path="evidence" element={historical ? <EvidencePage /> : unavailable} />
        <Route path="*" element={<NotFoundPage home={home} homeLabel={studioHomeLabel(manifest)} />} />
      </Route>
    </Routes>
  );
}
