import { Copy, KeyRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "../lib/api.ts";
import { useStore } from "../store.tsx";
import { Button, Segmented } from "../ui.tsx";

function CopyRow({ label, value }: { label: string; value: string }) {
  const { toast } = useStore();
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{label}</p>
      <div className="flex items-start gap-2">
        <pre className="field overflow-x-auto font-mono text-xs leading-6">{value}</pre>
        <button aria-label={`Copy ${label}`} className="grid size-10 shrink-0 place-items-center rounded-lg border border-line hover:bg-soft"
          onClick={() => navigator.clipboard.writeText(value).then(() => toast("Copied"), () => toast("Copy failed"))}>
          <Copy className="size-4" />
        </button>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-white">{n}</span>
      <div className="min-w-0 flex-1 space-y-3 pb-2">
        <h2 className="pt-0.5 font-medium">{title}</h2>
        {children}
      </div>
    </li>
  );
}

export default function Connect() {
  const [conn, setConn] = useState<{ url: string; token: string }>();
  const [busy, setBusy] = useState(false);
  const [client, setClient] = useState("claude");
  const { toast } = useStore();
  const url = conn?.url ?? `${location.origin}/mcp`;
  const token = conn?.token ?? "YOUR_TOKEN";
  const config = (value: object) => JSON.stringify(value, null, 2);

  const guides: Record<string, { steps: string[]; label: string; code: string }> = {
    claude: {
      steps: ["Install Node.js (nodejs.org) and Claude Desktop.", "In Claude Desktop, open Settings, then Developer, then Edit Config.",
        "Paste the text below into claude_desktop_config.json and save.", "Quit Claude Desktop completely and open it again."],
      label: "claude_desktop_config.json",
      code: config({ mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${token}`] } } }),
    },
    cursor: {
      steps: ["Install Cursor and open any folder.", "Create a file named .cursor/mcp.json in that folder.",
        "Paste the text below into it and save.", "In Cursor Settings, open MCP and check that twiggy is on."],
      label: ".cursor/mcp.json",
      code: config({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }),
    },
    inspector: {
      steps: ["Install Node.js (nodejs.org).", "Open Terminal (Mac) or PowerShell (Windows).",
        "Paste the command below and press Enter. Type y if it asks to install.", "You should see a list of 8 tools."],
      label: "Command",
      code: `npx @modelcontextprotocol/inspector --cli ${url} --transport http --header "Authorization: Bearer ${token}" --method tools/list`,
    },
  };
  const guide = guides[client];

  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 pb-32">
      <h1 className="text-2xl font-semibold tracking-tight">Connect your assistant</h1>
      <p className="mt-2 text-sm text-muted">
        Order food by talking to an AI app you already use. It connects through MCP, a standard way for assistants to use other services. It takes about five minutes.
      </p>
      <ol className="mt-6 space-y-4">
        <Step n={1} title="Create your personal key">
          <p className="text-sm text-muted">The key lets the assistant order as you, with your diet and allergens. It is shown once, so keep it private.</p>
          {conn ? <CopyRow label="Your key (bearer token)" value={conn.token} /> : (
            <Button busy={busy} onClick={async () => {
              setBusy(true);
              try { setConn(await api.mcpToken()); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
            }}><KeyRound className="size-4" />Create my key</Button>
          )}
        </Step>
        <Step n={2} title="Choose your app">
          <Segmented options={[["claude", "Claude Desktop"], ["cursor", "Cursor"], ["inspector", "MCP Inspector"]]} value={client} onChange={setClient} />
          <ol className="list-decimal space-y-1 pl-5 text-sm">{guide.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          {!conn && <p className="text-sm text-muted">Create your key first and it is filled in for you.</p>}
          <CopyRow label={guide.label} value={guide.code} />
          <CopyRow label="Server URL" value={url} />
        </Step>
        <Step n={3} title="Try it">
          <p className="text-sm text-muted">Ask your assistant one of these. It will show a preview and should ask before ordering.</p>
          <CopyRow label="Example" value="Find me a vegetarian dinner under ₹300 on Twiggy and show me the order preview." />
        </Step>
      </ol>
    </main>
  );
}
