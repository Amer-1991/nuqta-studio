import { WHATSAPP_NUMBER } from "../constants/config";

// WebMCP: lets AI agents running in the visitor's browser call the site's key actions.
// https://webmachinelearning.github.io/webmcp/

type ToolResult = { content: { type: "text"; text: string }[] };
type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: Record<string, string>) => Promise<ToolResult>;
};
type ModelContext = { registerTool: (tool: Tool) => Promise<unknown> | unknown };

const text = (t: string): ToolResult => ({ content: [{ type: "text", text: t }] });

const tools: Tool[] = [
  {
    name: "get_studio_overview",
    description:
      "Services, price ranges, timelines, cities served and contact details of Nuqta Dev Studio (استوديو نقطة), a software studio in Saudi Arabia.",
    inputSchema: { type: "object", properties: {} },
    execute: async () => text(await (await fetch("/llms.txt")).text()),
  },
  {
    name: "search_articles",
    description: "Search the studio's Arabic articles on website, app, e-commerce and AI costs in Saudi Arabia. Returns Markdown.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Arabic or English search words" } },
      required: ["query"],
    },
    execute: async ({ query }) => text(await (await fetch(`/.well-known/search?q=${encodeURIComponent(query)}`)).text()),
  },
  {
    name: "start_project_inquiry",
    description:
      "Prepare a WhatsApp message to Nuqta Dev Studio about a new project and return the link the user opens to send it.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The user's name" },
        project: { type: "string", description: "What they want to build" },
        details: { type: "string", description: "Features, timeline, budget range, existing systems" },
      },
      required: ["project"],
    },
    execute: async ({ name, project, details }) => {
      const msg = ["مرحباً نقطة،", name ? `الاسم: ${name}` : "", `المشروع: ${project}`, details ? `التفاصيل: ${details}` : ""]
        .filter(Boolean)
        .join("\n");
      return text(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`);
    },
  },
];

export function registerAgentTools(): void {
  const mc =
    (document as unknown as { modelContext?: ModelContext }).modelContext ??
    (navigator as unknown as { modelContext?: ModelContext }).modelContext;
  if (!mc?.registerTool) return;
  for (const tool of tools) {
    Promise.resolve(mc.registerTool(tool)).catch(() => undefined);
  }
}
