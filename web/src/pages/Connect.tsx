import { Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api.ts";
import { useStore } from "../store.tsx";
import { Button } from "../ui.tsx";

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

export default function Connect() {
  const [conn, setConn] = useState<{ url: string; token: string }>();
  const [busy, setBusy] = useState(false);
  const { toast } = useStore();
  const url = conn?.url ?? `${location.origin}/mcp`;
  const token = conn?.token ?? "YOUR_TOKEN";
  const config = (value: object) => JSON.stringify(value, null, 2);

  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 pb-32">
      <h1 className="text-2xl font-semibold tracking-tight">Connect your assistant</h1>
      <p className="mt-2 text-sm text-muted">Order from Claude, Cursor or any MCP client, with the same safety rules.</p>
      <div className="card mt-4 space-y-4 p-5">
        <CopyRow label="MCP server URL" value={url} />
        {conn ? <CopyRow label="Bearer token (shown once)" value={conn.token} /> : (
          <Button busy={busy} onClick={async () => {
            setBusy(true);
            try { setConn(await api.mcpToken()); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
          }}><KeyRound className="size-4" />Create a token</Button>
        )}
      </div>
      <div className="card mt-3 space-y-5 p-5">
        <CopyRow label="Claude Desktop (claude_desktop_config.json)" value={config({ mcpServers: { twiggy: {
          command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${token}`] } } })} />
        <CopyRow label="Cursor (.cursor/mcp.json)" value={config({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } })} />
        <CopyRow label="MCP Inspector" value={`npx @modelcontextprotocol/inspector --cli ${url} --transport http --header "Authorization: Bearer ${token}" --method tools/list`} />
      </div>
    </main>
  );
}
