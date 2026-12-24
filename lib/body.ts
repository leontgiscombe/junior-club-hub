// The JSON a request sent, always as an object: anything else (not JSON, null,
// a list, plain text) comes back empty, so a route asks for what's missing
// rather than falling over.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function jsonBody(request: Request): Promise<Record<string, any>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : {};
}
