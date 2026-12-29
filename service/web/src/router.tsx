// The dashboard's addresses (React Router). Before a screen opens, its loader waits for what it shows, so it never opens
// empty; once the person is in, the other screens' data comes behind (lib/queries.ts), and the menu only switches.
import { noop, type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createBrowserRouter, Navigate, Outlet, type RouteObject, ScrollRestoration, useLoaderData } from "react-router";
import { AiPage } from "@/components/ai";
import { ScreenFailed, ServerSilent } from "@/components/failed";
import { Logo } from "@/components/pixel";
import { Shell } from "@/components/shell";
import * as q from "@/lib/queries";
import { useSessionChanged, useUser } from "@/lib/session";
import { AccountPage } from "@/pages/account";
import { AgentsPage } from "@/pages/agents";
import { ApiPage } from "@/pages/api";
import { BrainPage } from "@/pages/brain";
import { CallsPage } from "@/pages/calls";
import { DevicesPage } from "@/pages/devices";
import { LinkPage } from "@/pages/link";
import { LoginPage } from "@/pages/login";
import { FileLinkPage, FilePage, FilesPage } from "@/pages/files";
import { McpPage } from "@/pages/mcp";
import { PermitPage } from "@/pages/permit";
import { InstalledPage } from "@/pages/plugins/installed";
import { PluginPage } from "@/pages/plugins/plugin";
import { PluginSettingsPage } from "@/pages/plugins/settings";
import { StorePage } from "@/pages/plugins/store";
import { RecordingPage, RecordingsPage } from "@/pages/recordings";
import { WebhookPage } from "@/pages/webhook";

export function makeRouter(client: QueryClient) {
  // The page shows only once the person is in: before that, nothing of theirs is asked for.
  const screen = (path: string, Component: React.ComponentType, needs: () => Promise<unknown>[] = () => []): RouteObject => ({
    ...(path ? { path } : { index: true }),
    Component,
    ErrorBoundary: ScreenFailed,
    loader: async () => {
      const { kind } = await client.query(q.session);
      // One that fails is told by the screen itself, which asks once more.
      if (kind === "in") await Promise.all(needs().map((n) => n.catch(noop)));
      return null;
    },
  });
  const devices = () => client.query(q.devices);
  const plugins = () => client.query(q.plugins);
  const connections = () => client.query(q.connections);
  const keys = () => client.query(q.keys);
  const webhooks = () => client.query(q.webhooks);
  const ai = () => client.query(q.ai);
  const calls = () => client.infiniteQuery(q.calls("all"));
  const brain = () => client.query(q.brain);
  const recordings = () => client.query(q.recordings);

  return createBrowserRouter([
    {
      id: "session",
      loader: () => client.query(q.session),
      Component: Entrance,
      ErrorBoundary: ServerSilent,
      HydrateFallback: Waking,
      children: [
        { path: "permitir", Component: PermitPage, ErrorBoundary: ScreenFailed },
        { path: "g/:code?", Component: LinkPage, ErrorBoundary: ScreenFailed }, // the QR code on a gadget's screen
        {
          Component: Inside,
          loader: async () => {
            const { kind } = await client.query(q.session);
            if (kind === "in") for (const ask of [devices, plugins, connections, keys, ai, calls, brain, recordings]) void ask().catch(noop);
            return null;
          },
          children: [
            screen("", DevicesPage, () => [devices()]),
            screen("plugins", StorePage, () => [plugins()]),
            screen("plugins/instalados", InstalledPage, () => [plugins(), devices()]),
            screen("plugins/:plugin", PluginPage, () => [plugins()]),
            screen("plugins/:plugin/ajustes", PluginSettingsPage, () => [plugins()]),
            screen("agentes", AgentsPage, () => [connections()]),
            screen("cerebro/:tab?", BrainPage, () => [brain(), ai()]),
            screen("arquivos", FilesPage, () => [client.query(q.files)]),
            screen("arquivos/:id", FilePage),
            screen("a/:code", FileLinkPage), // the address on a gadget's card of a file
            screen("gravacoes", RecordingsPage, () => [recordings()]),
            screen("gravacoes/:id", RecordingPage),
            screen("ia", AiPage, () => [ai()]),
            { path: "voz", element: <Navigate to="/ia" replace /> }, // its name before 2026-12-23
            screen("desenvolvedor/mcp", McpPage),
            screen("desenvolvedor/api/:tab?", ApiPage, () => [keys(), connections(), webhooks()]),
            screen("desenvolvedor/api/webhooks/:id", WebhookPage, () => [connections()]),
            screen("desenvolvedor/registros", CallsPage, () => [calls()]),
            screen("conta", AccountPage, () => [client.query(q.sessions)]),
            { path: "*", element: <Navigate to="/" replace /> },
          ],
        },
      ],
    },
  ]);
}

function Waking() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <Logo dot={6} className="animate-pulse" />
    </div>
  );
}

function Entrance() {
  const s = useLoaderData<q.Session>();
  const changed = useSessionChanged();
  const client = useQueryClient();
  // Read once: the login of an agent's request goes back to the agent by itself.
  const [forAgent] = useState(q.agentAsks);
  // Nothing of who left stays behind.
  useEffect(() => {
    if (s.kind === "login") client.removeQueries({ predicate: (x) => x.queryKey[0] !== "session" });
  }, [s.kind, client]);
  if (s.kind === "in") return <Outlet />;
  return (
    <LoginPage
      firstRun={s.firstRun}
      needsCode={s.needsCode}
      onDone={() => {
        if (forAgent) return;
        void changed();
      }}
    />
  );
}

function Inside() {
  return (
    <Shell user={useUser()}>
      <Outlet />
      <ScrollRestoration />
    </Shell>
  );
}
