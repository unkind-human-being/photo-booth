import { run } from "../../../lib/server/booth";
import { parseCommand } from "../../../lib/server/commands";
import { BoothError, digest, rateLimit, readJson } from "../../../lib/server/http";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store, max-age=0" };

// Only emit fixed labels. MongoDB exceptions can include credentials, server
// names or application data. Neither the browser nor logs need the raw error.
function describe(error: unknown): [string, string] {
  const err = error instanceof Error ? error : undefined;
  const code = err && "code" in err ? err.code : undefined;
  const reason = err?.message ?? "";
  if (code === 18 || /authentication failed|bad auth|unable to authenticate/i.test(reason))
    return [
      "DB_AUTH",
      "Atlas rejected the database login. Check the user and encoded password in Production MONGODB_URI, then redeploy.",
    ];
  if (code === 13 || /not authorized on|requires authentication/i.test(reason))
    return [
      "DB_ACCESS",
      "Check the database user’s readWrite role on the selected database, including permission to create indexes.",
    ];
  if (code === 85 || code === 86)
    return [
      "DB_INDEX",
      "The booth expiry index conflicts with an existing index. Check the selected collection and its boothExpiresAt index.",
    ];
  if (
    err?.name === "MongoParseError" ||
    err?.name === "MongoInvalidArgumentError" ||
    code === "ERR_INVALID_URL"
  )
    return [
      "DB_URI",
      "Check the Production MongoDB connection string and encoded password. Redeploy after editing it.",
    ];
  if (/querySrv|queryTxt|ENODATA|ENOTFOUND|EAI_AGAIN/i.test(reason))
    return [
      "DB_DNS",
      "The database hostname did not resolve. Check that the cluster is running and the hostname matches Atlas.",
    ];
  if (
    err?.name === "MongoServerSelectionError" ||
    err?.name?.startsWith("MongoNetwork") ||
    /ETIMEDOUT|ECONNREFUSED|ECONNRESET/i.test(reason)
  )
    return [
      "DB_NETWORK",
      "The server could not connect to MongoDB. Check the Atlas IP access list for Vercel and confirm the cluster is running.",
    ];
  if (err?.name?.startsWith("Mongo"))
    return [
      "DB_SERVER",
      "The database request failed. Check your Vercel runtime logs for the database error code.",
    ];
  return ["BOOTH_SERVER", "The booth could not complete this request. Check the Vercel runtime logs."];
}

export async function POST(request: Request) {
  try {
    const ip = digest(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local");
    rateLimit(ip, 900);
    const command = parseCommand(await readJson(request, 1_510_000));
    if (command.action === "create") rateLimit("new:" + ip, 20);
    if (command.action === "join") rateLimit("join:" + ip, 12);
    if (command.action === "upload" || command.action === "photo") rateLimit("media:" + ip, 150);
    const result = await run(command);
    return Response.json({ ...result, now: Date.now() }, { headers });
  } catch (error) {
    if (error instanceof BoothError) {
      if (error.status === 503) console.error("Booth request failed", error.message.split(" · ")[0]);
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    const [code, suggestion] = describe(error);
    const driverCode =
      error instanceof Error && "code" in error && typeof error.code === "number" ? error.code : null;
    console.error("Booth request failed", code, driverCode ?? "");
    return Response.json({ error: code + " · " + suggestion }, { status: 503, headers });
  }
}
