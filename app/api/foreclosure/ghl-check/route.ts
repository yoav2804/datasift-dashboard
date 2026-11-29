import { NextResponse } from "next/server";
import { tj, TJ } from "@/lib/foreclosure/ghl";
export const maxDuration = 60;
// READ ONLY. Confirms the TJ Capital token reaches the right account, the configured pipeline / stage / custom fields
// exist, lists workflows (to check nothing messages people on the tag or the New Leads stage), and reads the 3 pilot opportunities.
export async function GET() {
  const out: any = {};
  const step = async (k: string, f: () => Promise<any>) => { try { out[k] = await f(); } catch (e: any) { out[k] = { error: e.message }; } };
  await step("location", async () => { const j = await tj("GET", `locations/${TJ.location}`); return { id: j.location?.id, name: j.location?.name, matches: j.location?.id === TJ.location }; });
  await step("pipeline", async () => {
    const j = await tj("GET", "opportunities/pipelines", { locationId: TJ.location });
    const p = (j.pipelines || []).find((x: any) => x.id === TJ.pipeline);
    return { all: (j.pipelines || []).map((x: any) => `${x.name} (${x.id})`), configured: p ? p.name : "NOT FOUND",
      stage: p ? ((p.stages || []).find((s: any) => s.id === TJ.stage)?.name ?? "NOT FOUND") : null };
  });
  await step("customFields", async () => {
    const j = await tj("GET", `locations/${TJ.location}/customFields`, { model: "opportunity" });
    const f = j.customFields || [];
    return Object.fromEntries(Object.entries(TJ.fields).map(([k, id]) => [k, f.find((x: any) => x.id === id)?.name ?? "NOT FOUND"]));
  });
  await step("workflows", async () => { const j = await tj("GET", "workflows/", { locationId: TJ.location }); return (j.workflows || []).map((w: any) => `${w.name} [${w.status}]`); });
  await step("pilotOpportunities", async () => Promise.all(TJ.pilotOpportunities.map(async (id) => {
    try { const j = await tj("GET", `opportunities/${id}`); const o = j.opportunity || j;
      return { id, name: o.name, status: o.status, pipelineOk: o.pipelineId === TJ.pipeline, stage: o.pipelineStageId, contact: o.contact?.id ?? o.contactId }; }
    catch (e: any) { return { id, error: e.message }; } })));
  return NextResponse.json(out);
}
