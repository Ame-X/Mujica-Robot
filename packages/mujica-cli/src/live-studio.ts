import { mkdir, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { extname, join, normalize, resolve } from "node:path";
import type { Subprocess } from "bun";
import {
  liveStudioHtml,
  parseLiveSessionCommand,
  prepareLiveStudioRenderer,
  type LiveSessionMessage,
} from "@mujica/studio";
import { getRuntimeRoot } from "./runtime";

type LiveWorker = Subprocess<"pipe", "pipe", "pipe">;

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function sameOrigin(request: Request, port: number): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

async function staticResponse(bundleRoot: string, pathname: string): Promise<Response> {
  const relative = normalize(pathname).replace(/^[/\\]+/, "");
  if (!relative || relative.startsWith("..")) return new Response("Not found", { status: 404 });
  const path = resolve(bundleRoot, relative);
  if (path !== bundleRoot && !path.startsWith(`${bundleRoot}/`)) return new Response("Not found", { status: 404 });
  try {
    const value = await stat(path);
    if (!value.isFile()) return new Response("Not found", { status: 404 });
    return new Response(Bun.file(path), {
      headers: {
        "Content-Type": contentTypes[extname(path)] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Response("Not found", { status: 404 });
    throw error;
  }
}

async function consumeWorkerLines(
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => void,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  while (true) {
    const { done, value } = await reader.read();
    buffered += decoder.decode(value, { stream: !done });
    let newline = buffered.indexOf("\n");
    while (newline >= 0) {
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      if (line) onLine(line);
      newline = buffered.indexOf("\n");
    }
    if (done) break;
  }
  if (buffered.trim()) onLine(buffered.trim());
}

export async function startLiveStudioServer(input: {
  request: Record<string, unknown>;
  project: { id: string; name: string; rootDir: string };
  host?: string;
  port?: number;
}): Promise<{
  sessionId: string;
  url: string;
  host: string;
  port: number;
  capability: string;
  worker: LiveWorker;
}> {
  const host = input.host ?? "127.0.0.1";
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error("Live Studio may bind only to loopback");
  }
  const requestedPort = input.port ?? 0;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65_535) {
    throw new Error("Live Studio port is invalid");
  }
  const capability = randomBytes(32).toString("hex");
  const sessionId = `live-${randomBytes(8).toString("hex")}`;
  const renderer = await prepareLiveStudioRenderer(input.project.rootDir);
  const runtimeRoot = getRuntimeRoot();
  const requestPath = join(
    input.project.rootDir,
    ".mujica",
    "live-sessions",
    `${sessionId}.request.json`,
  );
  await mkdir(join(input.project.rootDir, ".mujica", "live-sessions"), { recursive: true });
  await Bun.write(requestPath, JSON.stringify({
    ...input.request,
    sessionId,
    displayHz: 30,
    liveSessionRoot: join(input.project.rootDir, ".mujica", "live-sessions"),
    project: { id: input.project.id, name: input.project.name },
  }));
  const worker = Bun.spawn([
    "uv",
    "run",
    "--project",
    runtimeRoot,
    "python",
    "-m",
    "mujica_runtime.cli",
    "live-session",
    "--request",
    requestPath,
  ], {
    cwd: resolve(runtimeRoot, ".."),
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, PYTHONPATH: join(runtimeRoot, "src") },
  });

  let lastModel: LiveSessionMessage | null = null;
  let lastState: LiveSessionMessage | null = null;
  let lastFrame: LiveSessionMessage | null = null;
  let server!: ReturnType<typeof Bun.serve<{ authorized: boolean }>>;
  const channel = `mujica-live:${sessionId}`;
  const routeManifest = {
    version: 1,
    kind: "mujica-studio-route-manifest",
    renderer: { id: "react-v2", sourceHash: renderer.sourceHash },
    project: { id: input.project.id, name: input.project.name },
    defaultRoute: "/live",
    paths: { project: "", designs: "", runs: "", compare: null },
    packagedRuns: [],
    live: {
      version: 1,
      sessionId,
      capability,
      endpointBase: "/api/live/v1",
    },
  };

  server = Bun.serve<{ authorized: boolean }>({
    hostname: host,
    port: requestedPort,
    fetch: async (request, bunServer) => {
      const url = new URL(request.url);
      if (!sameOrigin(request, bunServer.port ?? -1)) return new Response("Forbidden", { status: 403 });
      if (url.pathname === "/api/live/v1/stream") {
        if (url.searchParams.get("capability") !== capability) return new Response("Unauthorized", { status: 401 });
        const upgraded = bunServer.upgrade(request, { data: { authorized: true } });
        return upgraded ? undefined : new Response("WebSocket upgrade failed", { status: 400 });
      }
      if (url.pathname === "/api/live/v1/session" && request.method === "GET") {
        if (url.searchParams.get("capability") !== capability) return json({ error: "unauthorized" }, 401);
        return json({ sessionId, model: lastModel, state: lastState, frame: lastFrame });
      }
      if (url.pathname === "/api/live/v1/commands" && request.method === "POST") {
        if (request.headers.get("authorization") !== `Bearer ${capability}`) return json({ error: "unauthorized" }, 401);
        try {
          const command = parseLiveSessionCommand(await request.json());
          worker.stdin.write(`${JSON.stringify(command)}\n`);
          worker.stdin.flush();
          return json({ accepted: true, commandId: command.id }, 202);
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : String(error) }, 400);
        }
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        return new Response(liveStudioHtml(routeManifest), {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' ws:;",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      if (url.pathname.startsWith("/assets/")) return staticResponse(renderer.bundleRoot, url.pathname);
      return new Response("Not found", { status: 404 });
    },
    websocket: {
      open(socket) {
        socket.subscribe(channel);
        for (const value of [lastModel, lastState, lastFrame]) {
          if (value) socket.send(JSON.stringify(value));
        }
      },
      message() {
        // Commands use the authenticated HTTP endpoint so every mutation has
        // an ordinary bounded request/response receipt before Runtime receipt.
      },
      close(socket) {
        socket.unsubscribe(channel);
      },
    },
  });

  void consumeWorkerLines(worker.stdout, (line) => {
    try {
      const message = JSON.parse(line) as LiveSessionMessage;
      if (message.kind === "model") lastModel = message;
      else if (message.kind === "state") lastState = message;
      else if (message.kind === "frame") lastFrame = message;
      server.publish(channel, line);
    } catch (error) {
      process.stderr.write(`Live Runtime emitted invalid protocol JSON: ${String(error)}\n`);
    }
  });
  void (async () => {
    const stderr = await new Response(worker.stderr).text();
    if (stderr) process.stderr.write(stderr);
  })();
  void worker.exited.then((exitCode) => {
    const message = JSON.stringify({
      version: 1,
      kind: "state",
      sessionId,
      status: exitCode === 0 ? "terminated" : "failed",
      attempt: 0,
      step: 0,
      simulationTimeSeconds: 0,
      message: `Runtime process exited with code ${exitCode}`,
    });
    server.publish(channel, message);
  });

  const boundPort = server.port;
  if (boundPort === undefined) throw new Error("Live Studio server did not bind a port");
  return {
    sessionId,
    host,
    port: boundPort,
    capability,
    url: `http://${host}:${boundPort}/#/live`,
    worker,
  };
}
