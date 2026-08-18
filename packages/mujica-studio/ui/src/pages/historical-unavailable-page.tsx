import * as React from "react";
import { ArrowRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function HistoricalUnavailablePage({
  home = "/live",
  surface = "historical evidence",
}: {
  home?: string;
  surface?: string;
}): React.JSX.Element {
  return (
    <Card className="grid min-h-[420px] place-items-center">
      <CardContent className="max-w-xl p-10 text-center">
        <Radio className="mx-auto mb-4 size-10 text-cyan-200" />
        <h1 className="font-display text-2xl font-semibold">Live session has no {surface}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          This Studio is attached to a local MuJoCo session. It does not package a project charter,
          Design lineage, or completed Runs. Open a generated historical Studio for those snapshots.
        </p>
        <Button asChild className="mt-6">
          <Link to={home}>
            Open live session <ArrowRight className="size-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
