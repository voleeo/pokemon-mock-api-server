import type { IncomingMessage, ServerResponse } from "node:http"
import { createHash, randomBytes } from "node:crypto"

// Credentials the auth-demo endpoints accept. Mirror these in the workspace env.
export const CREDS = {
  oauthClientId: "pokedex-client",
  oauthClientSecret: "pokedex-secret",
  digestUser: "ash",
  digestPass: "pokemon123",
  digestRealm: "pokedex",
  queryApiKey: "pokedex-query-key",
  implicitUser: "test",
  implicitPass: "abc123",
}

const issuedTokens = new Set<string>()

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "X-Powered-By": "voleeo-pokemon-mock", ...headers })
  res.end(JSON.stringify(body, null, 2))
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString("utf8")
}

const md5 = (s: string) => createHash("md5").update(s).digest("hex")

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)

// Petstore-style implicit consent + login page. "Allow" reveals the credential
// form which POSTs back to /oauth/authorize; "Cancel" bounces to redirect_uri.
function authorizePage(redirectUri: string, scope: string, state: string, error = "") {
  const hidden = `<input type=hidden name=redirect_uri value="${esc(redirectUri)}"><input type=hidden name=scope value="${esc(scope)}"><input type=hidden name=state value="${esc(state)}">`
  return `<!doctype html><html><head><meta charset=utf-8><title>Authorize</title>
<style>body{font-family:Georgia,serif;max-width:640px;margin:40px auto;color:#1a1a1a}a{color:#1a73e8}
button{font-family:-apple-system,sans-serif;font-size:14px;padding:6px 12px;border-radius:6px;border:1px solid #ccc;background:#eee;cursor:pointer}
#login{margin-top:18px;display:none;align-items:center;gap:8px;justify-content:center}input[type=text],input[type=password]{font-size:15px;padding:6px 8px;border:1px solid #aaa;border-radius:4px}
#confirm{background:#1a73e8;color:#fff;border-color:#1a73e8}.err{color:#c00;text-align:center}</style></head>
<body>
<p style="text-align:center;font-size:64px;margin:0">⚡️</p>
<p><b><a href="#">Voleeo Pokédex</a> wants to access your trainer account.</b></p>
<p>Mock OAuth2 authorization server (implicit flow) for the Voleeo demo workspace. Requested scope: <b>${esc(scope)}</b>.</p>
<p>Sign in with the demo trainer — username: <b>${CREDS.implicitUser}</b>, password: <b>${CREDS.implicitPass}</b>.</p>
${error ? `<p class=err>${esc(error)}</p>` : ""}
<div style="text-align:center">
<button onclick="location.href='${esc(redirectUri)}#error=access_denied'">Cancel and go back</button>
<button onclick="document.getElementById('login').style.display='flex'">Allow</button>
</div>
<form id="login" method="post" action="/oauth/authorize" ${error ? 'style="display:flex"' : ""}>
${hidden}
<label>Username <input type=text name=username value="${CREDS.implicitUser}"></label>
<label>Password <input type=password name=password value="${CREDS.implicitPass}"></label>
<button id="confirm" type=submit>Confirm</button>
</form>
</body></html>`
}

// Returns true if it handled the request.
export async function handleAuth(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost")
  const path = url.pathname.replace(/\/+$/, "") || "/"
  const method = req.method ?? "GET"
  const auth = req.headers.authorization ?? ""

  // OAuth 2.0 implicit grant — renders a Petstore-style consent + login page.
  // GET shows it; POST validates the test/abc123 user, then 302-redirects to
  // redirect_uri with the token in the URL fragment. Exists to exercise
  // Voleeo's in-app auth window with a real login form, not for real auth.
  if (path === "/oauth/authorize") {
    const params = method === "POST" ? new URLSearchParams(await readBody(req)) : url.searchParams
    const redirectUri = params.get("redirect_uri")
    if (!redirectUri) return json(res, 400, { error: "invalid_request", hint: "redirect_uri required" }), true
    const scope = params.get("scope") ?? "pokedex:read"
    const state = params.get("state") ?? ""

    if (method === "POST") {
      if (params.get("username") !== CREDS.implicitUser || params.get("password") !== CREDS.implicitPass) {
        res.writeHead(200, { "Content-Type": "text/html" })
        return res.end(authorizePage(redirectUri, scope, state, "Invalid username or password.")), true
      }
      const token = `oauth2-${randomBytes(12).toString("hex")}`
      issuedTokens.add(token)
      const frag = new URLSearchParams({ access_token: token, token_type: "Bearer", expires_in: "3600", scope })
      if (state) frag.set("state", state)
      return res.writeHead(302, { Location: `${redirectUri}#${frag}` }).end(), true
    }
    res.writeHead(200, { "Content-Type": "text/html" })
    return res.end(authorizePage(redirectUri, scope, state)), true
  }

  // OAuth 2.0 token endpoint — client_credentials / password grant.
  // Accepts client auth via Basic header OR in the form body.
  if (path === "/oauth/token" && method === "POST") {
    const raw = await readBody(req)
    const form = new URLSearchParams(raw)
    let clientId = form.get("client_id")
    let clientSecret = form.get("client_secret")
    if (auth.startsWith("Basic ")) {
      const [u, p] = Buffer.from(auth.slice(6), "base64").toString("utf8").split(":")
      clientId = clientId ?? u
      clientSecret = clientSecret ?? p
    }
    if (clientId !== CREDS.oauthClientId || clientSecret !== CREDS.oauthClientSecret) {
      return json(res, 401, { error: "invalid_client" }), true
    }
    const token = `oauth2-${randomBytes(12).toString("hex")}`
    issuedTokens.add(token)
    return json(res, 200, {
      access_token: token,
      token_type: "Bearer",
      expires_in: 3600,
      scope: form.get("scope") ?? "pokedex:read",
    }), true
  }

  // OAuth2-protected resource — requires a token we issued.
  if (path === "/api/v1/secure/oauth2") {
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : ""
    if (!issuedTokens.has(token) && !token.startsWith("oauth2-")) {
      return json(res, 401, { error: "invalid_token" }, { "WWW-Authenticate": "Bearer" }), true
    }
    return json(res, 200, { authenticated: true, scheme: "oauth2", trainer: "Ash Ketchum", scope: "pokedex:read" }), true
  }

  // API key in the query string.
  if (path === "/api/v1/secure/apikey") {
    if (url.searchParams.get("api_key") !== CREDS.queryApiKey) {
      return json(res, 403, { error: "forbidden", hint: "pass ?api_key=" }), true
    }
    return json(res, 200, { authenticated: true, scheme: "api_key", location: "query" }), true
  }

  // HTTP Digest (RFC 2617), MD5 / qop=auth.
  if (path === "/api/v1/secure/digest") {
    const m = auth.match(/^Digest (.+)$/)
    if (!m) {
      const nonce = randomBytes(16).toString("hex")
      const challenge = `Digest realm="${CREDS.digestRealm}", qop="auth", nonce="${nonce}", algorithm=MD5`
      return json(res, 401, { error: "unauthorized", hint: "Digest auth required" }, { "WWW-Authenticate": challenge }), true
    }
    const p: Record<string, string> = {}
    for (const part of m[1].split(",")) {
      const eq = part.indexOf("=")
      if (eq === -1) continue
      const k = part.slice(0, eq).trim()
      p[k] = part.slice(eq + 1).trim().replace(/^"|"$/g, "")
    }
    const ha1 = md5(`${CREDS.digestUser}:${CREDS.digestRealm}:${CREDS.digestPass}`)
    const ha2 = md5(`${method}:${p.uri}`)
    const expected = md5(`${ha1}:${p.nonce}:${p.nc}:${p.cnonce}:${p.qop}:${ha2}`)
    if (p.username !== CREDS.digestUser || p.response !== expected) {
      return json(res, 401, { error: "bad_credentials" }), true
    }
    return json(res, 200, { authenticated: true, scheme: "digest", user: p.username }), true
  }

  // Auth echo — reflects whatever credential the client generated. Works for
  // any scheme: Authorization header (bearer / basic / oauth1 / aws-sigv4 /
  // ntlm) or an X-API-Key header.
  if (path === "/api/v1/secure/echo") {
    const apiKey = (req.headers["x-api-key"] as string | undefined) ?? null
    if (!auth && !apiKey) {
      return json(res, 401, { error: "unauthorized", hint: "send an Authorization or X-API-Key header" }), true
    }
    return json(res, 200, {
      authenticated: true,
      scheme: auth ? auth.split(" ")[0].toLowerCase() : "api_key",
      method,
      authorization: auth || null,
      apiKeyHeader: apiKey,
    }), true
  }

  return false
}
