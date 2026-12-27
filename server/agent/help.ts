// Setup questions get fixed answers from code: the model cannot invent settings, and no key is printed in chat.
const ASKS = /\b(mcp|bearer token)\b|\b(connect|set ?up|install|link)\b.*\b(claude|cursor|inspector|chatgpt|assistant|ai app)\b|\b(claude|cursor|inspector)\b.*\b(connect|set ?up|install|kaise)\b/i;

const STEPS: Record<string, string[]> = {
  "Claude Desktop": ["Install Node.js and Claude Desktop.", "In Claude Desktop open Settings, Developer, Edit Config.",
    "Paste the config from the Connect page and save.", "Quit Claude Desktop completely and open it again."],
  Cursor: ["Install Cursor and open a folder.", "Create .cursor/mcp.json in it.", "Paste the config from the Connect page and save.",
    "Check that twiggy is on under Settings, MCP."],
  "MCP Inspector": ["Install Node.js.", "Open Terminal or PowerShell.", "Paste the command from the Connect page and press Enter.",
    "You should see 8 tools."],
};

export function connectionHelp(message: string): string | null {
  if (!ASKS.test(message)) return null;
  const name = /cursor/i.test(message) ? "Cursor" : /inspector/i.test(message) ? "MCP Inspector" : /claude/i.test(message) ? "Claude Desktop" : null;
  const intro = "You can order from another assistant through MCP, with the same diet and allergen checks.";
  if (!name) {
    return `${intro}\n\n1. Open the Connect page and press "Create my key".\n2. Pick your app: Claude Desktop, Cursor or MCP Inspector.\n3. Copy the settings shown there.\n\nWhich app do you use? I can walk you through it.`;
  }
  const steps = ['Open the Connect page and press "Create my key".', ...STEPS[name]];
  return `${intro}\n\n${name}:\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nKeep your key private and do not paste it into this chat.`;
}
