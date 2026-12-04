# Groq relay

Groq refuses calls from the Azure VM's region (East Asia, Hong Kong) with `HTTP 403 Forbidden`, while the same key
works from Pakistan. This relay runs as a free Vercel Function pinned to Washington, D.C. (`iad1`, `vercel.json`)
and passes the API's Groq calls on unchanged.

- It holds **no key**. The API sends its own `Authorization: Bearer` header, which is forwarded and never logged or
  stored. Without that header the relay answers 401 itself and calls nothing.
- It forwards only two fixed Groq paths: `POST /api/openai/v1/chat/completions` (used by the app) and
  `GET /api/openai/v1/models` (for checking by hand).
- Every answer carries an `x-relay-region` header, so a check shows the region the call left from.

The app uses it when `AMRTRACE_COPILOT_HOSTED_URL` is set to the relay's address followed by `/api`, for example
`https://amrtrace-groq-relay.vercel.app/api` (see `docs/deployment_z12.md`, "Language model key (Groq)").

Deploy (needs Node.js and a free Vercel account; no card):

```powershell
cd deploy\groq-relay
npx vercel login
npx vercel deploy --prod
```
