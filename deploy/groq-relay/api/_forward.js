// Passes one request on to Groq's API and sends Groq's answer back unchanged.
// The relay holds no key: the caller's own "Authorization: Bearer ..." header is forwarded, and never logged.
const GROQ = "https://api.groq.com/openai/v1";
const TIMEOUT_MS = 25000;

// Vercel parses a JSON body into req.body; without that helper the raw stream is read
async function readBody(req) {
  if (typeof req.body === "string") return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  if (req.body !== undefined && req.body !== null) return JSON.stringify(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function forward(req, res, path, method) {
  res.setHeader("x-relay-region", process.env.VERCEL_REGION || "local");
  if (req.method !== method) {
    res.statusCode = 405;
    res.setHeader("Allow", method);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: { message: `use ${method}` } }));
    return;
  }
  const auth = req.headers["authorization"] || "";
  if (!auth.startsWith("Bearer ")) {
    res.statusCode = 401;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: { message: "relay: missing Authorization: Bearer header" } }));
    return;
  }
  let body;
  if (method === "POST") {
    body = await readBody(req);
  }
  try {
    const answer = await fetch(GROQ + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: auth,
        "User-Agent": "amrtrace-studio-relay/1.0",
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    res.statusCode = answer.status;
    res.setHeader("Content-Type", answer.headers.get("content-type") || "application/json");
    res.end(await answer.text());
  } catch (err) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: { message: `relay could not reach Groq: ${err.name}` } }));
  }
}

module.exports = { forward, GROQ };
