import * as React from "react";
import { Activity, Archive, CircleStop, Pause, Play, RotateCcw, SkipForward, Sparkles, Wifi, WifiOff } from "lucide-react";
import { LiveScene } from "@/components/live-scene";
import { PageHeading } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { LiveModelDescription, LiveSessionEvent, LiveSessionMessage, LiveSessionReceipt, LiveSessionState, LiveStateFrame, StudioRouteManifest } from "@/types";

function commandId(kind: string): string {
  return `${kind}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

export function LivePage({ manifest }: { manifest: StudioRouteManifest }): React.JSX.Element {
  const live = manifest.live;
  const [connected, setConnected] = React.useState(false);
  const [model, setModel] = React.useState<LiveModelDescription | null>(null);
  const [frame, setFrame] = React.useState<LiveStateFrame | null>(null);
  const [state, setState] = React.useState<LiveSessionState | null>(null);
  const [events, setEvents] = React.useState<LiveSessionEvent[]>([]);
  const [receipts, setReceipts] = React.useState<LiveSessionReceipt[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [motion, setMotion] = React.useState<[number, number, number]>([0.35, 0, 0]);

  React.useEffect(() => {
    if (!live) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${window.location.host}${live.endpointBase}/stream?capability=${encodeURIComponent(live.capability)}`);
    socket.onopen = () => { setConnected(true); setError(null); };
    socket.onclose = () => setConnected(false);
    socket.onerror = () => setError("Live session transport failed");
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as LiveSessionMessage;
        if (message.kind === "model") setModel(message);
        else if (message.kind === "frame") setFrame(message);
        else if (message.kind === "state") setState(message);
        else if (message.kind === "event") setEvents((current) => [...current.slice(-39), message]);
        else if (message.kind === "receipt") setReceipts((current) => [...current.slice(-11), message]);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    return () => socket.close();
  }, [live]);

  const send = React.useCallback(async (payload: Record<string, unknown>) => {
    if (!live) return;
    const response = await fetch(`${live.endpointBase}/commands`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${live.capability}` },
      body: JSON.stringify({ version: 1, id: commandId(String(payload.kind)), ...payload }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) setError(result.error ?? `Command returned ${response.status}`);
  }, [live]);

  if (!live) {
    return (
      <Card className="grid min-h-[420px] place-items-center"><CardContent className="max-w-xl text-center">
        <WifiOff className="mx-auto mb-4 size-10 text-slate-500" />
        <h1 className="text-xl font-semibold">No live Runtime attached</h1>
        <p className="mt-3 text-sm text-slate-500">Launch this route with <code>mujica studio . --live</code>. Historical snapshots remain read-only.</p>
      </CardContent></Card>
    );
  }

  const status = state?.status ?? frame?.status ?? "created";
  const running = status === "running";
  const terminal = status === "completed" || status === "failed" || status === "terminated";
  const latestReceipt = receipts.at(-1);
  const finalizedEvent = [...events].reverse().find((item) => item.event.type === "studio.session-finalized");
  return (
    <>
      <PageHeading
        eyebrow="Live Simulation"
        title={model?.subject.assembly ?? "Connecting to MuJoCo"}
        description={model ? `${model.subject.controller} · ${model.subject.task} · ${model.subject.scenario} · seed ${model.subject.seed}` : live.sessionId}
        aside={<div className="flex items-center gap-2"><Badge variant={connected ? "success" : "warning"}>{connected ? <Wifi className="size-3" /> : <WifiOff className="size-3" />} {connected ? "Runtime linked" : "Disconnected"}</Badge><Badge variant={status === "failed" ? "destructive" : running ? "success" : "secondary"}>{status}</Badge></div>}
      />
      {error || state?.message ? <div className="mb-4 rounded-xl border border-red-400/25 bg-red-400/10 px-4 py-3 text-sm text-red-200">{error ?? state?.message}</div> : null}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="overflow-hidden">
          <CardContent className="p-2"><LiveScene model={model} frame={frame} /></CardContent>
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] px-4 py-3">
            <Button onClick={() => void send({ kind: running ? "pause" : "resume" })} disabled={!connected || terminal}>
              {running ? <Pause className="size-4" /> : <Play className="size-4" />} {running ? "Pause" : "Run"}
            </Button>
            <Button variant="outline" onClick={() => void send({ kind: "step" })} disabled={!connected || running || terminal}><SkipForward className="size-4" /> Step</Button>
            <Button variant="outline" onClick={() => void send({ kind: "reset" })} disabled={!connected}><RotateCcw className="size-4" /> Reset</Button>
            <Button variant="outline" onClick={() => void send({ kind: "finalize" })} disabled={!connected || running}><Archive className="size-4" /> Save compact</Button>
            <Button variant="ghost" onClick={() => void send({ kind: "terminate" })} disabled={!connected || status === "terminated"}><CircleStop className="size-4" /> Terminate</Button>
            <span className="ml-auto font-mono text-xs text-slate-500">attempt {frame?.attempt ?? state?.attempt ?? 0} · step {frame?.step ?? state?.step ?? 0} · {(frame?.time ?? state?.simulationTimeSeconds ?? 0).toFixed(3)} s</span>
          </div>
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4 text-cyan-300" /> Runtime state</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-xs">
              {[
                ["Control", model ? `${model.controlHz.toFixed(0)} Hz` : "—"],
                ["Display", model ? `${model.displayHz.toFixed(0)} Hz` : "—"],
                ["Healthy", frame ? String(frame.healthy) : "—"],
                ["Coalesced", frame ? `${frame.coalescedPhysicsSteps} steps` : "—"],
                ["Mode", frame?.controllerMode ?? "—"],
                ["Phase", frame?.controllerPhase ?? "—"],
                ["Trace", model ? (model.diagnosticTrace ? "5 s armed" : "compact only") : "—"],
                ["Command", frame ? frame.motionCommand.map((value) => value.toFixed(2)).join(", ") : "—"],
                ["Measured", frame ? frame.measuredMotion.map((value) => value.toFixed(2)).join(", ") : "—"],
              ].map(([label, value]) => <div key={label} className="rounded-xl border border-white/[0.07] bg-black/20 p-3"><p className="text-slate-500">{label}</p><p className="mt-1 truncate font-mono text-slate-100">{value}</p></div>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Motion command</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {(["vx m/s", "vy m/s", "yaw rad/s"] as const).map((label, index) => <label key={label} className="grid grid-cols-[88px_1fr_54px] items-center gap-2 text-xs text-slate-400"><span>{label}</span><input type="range" min={index === 2 ? -2 : -1} max={index === 2 ? 2 : 1} step="0.05" value={motion[index] ?? 0} onChange={(event) => setMotion((current) => current.map((value, item) => item === index ? Number(event.target.value) : value) as [number, number, number])} /><span className="font-mono text-slate-200">{(motion[index] ?? 0).toFixed(2)}</span></label>)}
              <Button className="w-full" variant="outline" onClick={() => void send({ kind: "motion-command", value: motion })} disabled={!connected || terminal}>Apply command</Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-amber-300" /> Bounded disturbance</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              {[["Forward", [1, 0]], ["Backward", [-1, 0]], ["Left", [0, 1]], ["Right", [0, -1]]] .map(([label, direction]) => <Button key={String(label)} variant="outline" onClick={() => void send({ kind: "disturbance", forceNewton: 20, directionXY: direction, durationSeconds: 0.15 })} disabled={!connected || terminal}>{String(label)} push</Button>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Live receipts</CardTitle></CardHeader>
            <CardContent className="max-h-52 space-y-2 overflow-auto font-mono text-[11px] text-slate-400">
              {events.slice(-6).map((item, index) => <div key={`${String(item.event.type)}-${index}`} className="rounded-lg bg-black/25 p-2"><span className="text-cyan-300">{String(item.event.type ?? "event")}</span> · {Number(item.event.time ?? 0).toFixed(3)} s</div>)}
              {latestReceipt ? <div className="rounded-lg border border-white/[0.07] p-2">{latestReceipt.accepted ? "accepted" : "rejected"} · {latestReceipt.command}{latestReceipt.reason ? ` · ${latestReceipt.reason}` : ""}</div> : null}
              {finalizedEvent ? <div className="rounded-lg border border-emerald-300/20 bg-emerald-300/5 p-2 text-emerald-100">Saved compact · {Number(finalizedEvent.event.logicalBytes ?? 0).toLocaleString()} bytes<div className="mt-1 break-all text-slate-500">{String(finalizedEvent.event.artifactPath ?? "")}</div></div> : null}
              {!events.length && !latestReceipt ? <p>No events yet.</p> : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
