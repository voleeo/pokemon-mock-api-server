import { createServer } from "node:http"
import { handleRest } from "./http"
import { handleAuth } from "./auth"
import { handleSse } from "./sse"
import { yoga } from "./graphql"
import { attachWebSocket } from "./ws"
import { startGrpc } from "./grpc"

const HTTP_PORT = Number(process.env.PORT ?? 8787)
const GRPC_PORT = Number(process.env.GRPC_PORT ?? 50051)

const server = createServer(async (req, res) => {
  const url = req.url ?? "/"
  if (url === "/graphql" || url.startsWith("/graphql?")) {
    return yoga(req, res)
  }
  try {
    if (await handleAuth(req, res)) return
    if (await handleSse(req, res)) return
    await handleRest(req, res)
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ error: "internal_error", message: String(err) }))
  }
})

attachWebSocket(server)

server.listen(HTTP_PORT, async () => {
  await startGrpc(GRPC_PORT)
  console.log(`
  Pokémon Mock Server is live
  ─────────────────────────────────────────────
  REST       http://localhost:${HTTP_PORT}/api/v1/pokemon
  Auth demo  http://localhost:${HTTP_PORT}/api/v1/secure/*  ·  /oauth/token
  GraphQL    http://localhost:${HTTP_PORT}/graphql
  WebSocket  ws://localhost:${HTTP_PORT}/battle
  SSE        http://localhost:${HTTP_PORT}/api/v1/stream  (?delay=&count=)
  gRPC       localhost:${GRPC_PORT}  (PokedexService, reflection on)
  ─────────────────────────────────────────────
`)
})
