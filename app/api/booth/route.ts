import { run } from "../../../lib/server/booth";
import { parseCommand } from "../../../lib/server/commands";
import { BoothError, digest, rateLimit, readJson } from "../../../lib/server/http";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store, max-age=0" };

export async function POST(request: Request) {
  try {
    const ip = digest(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local");
    rateLimit(ip, 900);
    const command = parseCommand(await readJson(request, 1_510_000));
    if (command.action === "create") rateLimit("new:" + ip, 20);
    if (command.action === "upload" || command.action === "photo") rateLimit("media:" + ip, 150);
    const result = await run(command);
    return Response.json({ ...result, now: Date.now() }, { headers });
  } catch (error) {
    if (error instanceof BoothError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    // Never log the request, client credentials, database URI or image data.
    console.error("Booth request failed", error instanceof Error ? error.name : "UnknownError");
    return Response.json(
      { error: "Could not reach the booth. Please check your database connection and try again." },
      { status: 503, headers },
    );
  }
}
