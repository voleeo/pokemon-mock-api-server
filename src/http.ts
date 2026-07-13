import type { IncomingMessage, ServerResponse } from "node:http"
import { faker } from "@faker-js/faker"
import {
  createPokemon,
  deletePokemon,
  findPokemon,
  listPokemon,
  TRAINER,
  updatePokemon,
} from "./data"

const POKE_TYPES = [
  "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison",
  "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark",
  "steel", "fairy",
]

// Optional fields, each included on a per-call coin-flip. Because the set of
// present keys differs between calls, a snapshot diff shows ADDED and REMOVED
// fields — not just CHANGED values on the always-present core.
const OPTIONAL_FIELDS: Record<string, () => unknown> = {
  nickname: () => faker.person.firstName(),
  shiny: () => faker.datatype.boolean(),
  ability: () => faker.word.adjective(),
  heldItem: () => faker.commerce.productName(),
  moves: () => faker.helpers.arrayElements(POKE_TYPES, { min: 1, max: 3 }),
  friendship: () => faker.number.int({ min: 0, max: 255 }),
  nature: () => faker.word.adjective(),
  region: () => faker.location.country(),
  caughtAt: () => faker.date.recent().toISOString(),
  ball: () => faker.helpers.arrayElement(["poke", "great", "ultra", "master"]),
}

// A freshly faked Pokémon. Core fields always change value; the optional set
// varies in shape, so each call diffs with ADDED / REMOVED / CHANGED.
function randomPokemon() {
  const base: Record<string, unknown> = {
    id: faker.number.int({ min: 1000, max: 9999 }),
    name: faker.animal.type(),
    types: faker.helpers.arrayElements(POKE_TYPES, { min: 1, max: 2 }),
    level: faker.number.int({ min: 1, max: 100 }),
    stats: {
      hp: faker.number.int({ min: 10, max: 255 }),
      attack: faker.number.int({ min: 10, max: 255 }),
      defense: faker.number.int({ min: 10, max: 255 }),
      speed: faker.number.int({ min: 10, max: 255 }),
    },
  }
  for (const [key, gen] of Object.entries(OPTIONAL_FIELDS)) {
    if (faker.datatype.boolean()) base[key] = gen()
  }
  return base
}

const API_KEY = "pikachu-secret-key"
const BEARER = "TR41N3R-t0k3n-2026"

function json(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}) {
  const payload = JSON.stringify(body, null, 2)
  res.writeHead(status, {
    "Content-Type": "application/json",
    "X-Powered-By": "voleeo-pokemon-mock",
    "X-Pokedex-Region": "kanto",
    ...extraHeaders,
  })
  res.end(payload)
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString("utf8")
}

// Returns true if it handled the request. The GraphQL/WS upgrade paths are
// routed before this in index.ts, so here we only see REST traffic.
export async function handleRest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost")
  const path = url.pathname.replace(/\/+$/, "") || "/"
  const method = req.method ?? "GET"

  if (path === "/" || path === "/api") {
    return json(res, 200, {
      name: "Pokémon Mock API",
      version: "1.0.0",
      protocols: ["REST", "GraphQL", "WebSocket", "gRPC"],
      endpoints: {
        rest: "/api/v1/pokemon",
        random: "/api/v1/pokemon/random",
        graphql: "/graphql",
        websocket: "ws://localhost:8787/battle",
        grpc: "localhost:50051 (PokedexService)",
      },
    }), true
  }

  if (path === "/health") return json(res, 200, { status: "ok", uptime: process.uptime() }), true

  // GET /api/v1/pokemon/random  — fresh faker data on every call (snapshot diffs)
  if (path === "/api/v1/pokemon/random" && method === "GET") {
    return json(res, 200, { generatedAt: new Date().toISOString(), pokemon: randomPokemon() }), true
  }

  // GET /api/v1/pokemon?limit=&offset=&type=
  if (path === "/api/v1/pokemon" && method === "GET") {
    const limit = Number(url.searchParams.get("limit") ?? "20")
    const offset = Number(url.searchParams.get("offset") ?? "0")
    const type = url.searchParams.get("type") ?? undefined
    const { count, results } = listPokemon({ limit, offset, type })
    return json(res, 200, {
      count,
      limit,
      offset,
      next: offset + limit < count ? `/api/v1/pokemon?limit=${limit}&offset=${offset + limit}` : null,
      results: results.map((p) => ({ id: p.id, name: p.name, types: p.types, sprite: p.sprite })),
    }), true
  }

  // POST /api/v1/pokemon  (bearer-protected create)
  if (path === "/api/v1/pokemon" && method === "POST") {
    const auth = req.headers.authorization ?? ""
    if (auth !== `Bearer ${BEARER}`) {
      return json(res, 401, { error: "unauthorized", hint: "send Authorization: Bearer <token>" }), true
    }
    const body = JSON.parse((await readBody(req)) || "{}")
    if (!body.name) return json(res, 422, { error: "validation_failed", field: "name", message: "name is required" }), true
    const created = createPokemon(body)
    return json(res, 201, created, { Location: `/api/v1/pokemon/${created.id}` }), true
  }

  // /api/v1/pokemon/:idOrName
  const detail = path.match(/^\/api\/v1\/pokemon\/([^/]+)$/)
  if (detail) {
    const key = decodeURIComponent(detail[1])
    if (method === "GET") {
      const p = findPokemon(key)
      return p ? (json(res, 200, p), true) : (json(res, 404, { error: "not_found", resource: "pokemon", key }), true)
    }
    if (method === "PUT") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const p = updatePokemon(key, body)
      return p ? (json(res, 200, p), true) : (json(res, 404, { error: "not_found", key }), true)
    }
    if (method === "PATCH") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const p = updatePokemon(key, body)
      return p ? (json(res, 200, p), true) : (json(res, 404, { error: "not_found", key }), true)
    }
    if (method === "DELETE") {
      const auth = req.headers.authorization ?? ""
      if (auth !== `Bearer ${BEARER}`) return json(res, 401, { error: "unauthorized" }), true
      return deletePokemon(key) ? (res.writeHead(204).end(), true) : (json(res, 404, { error: "not_found", key }), true)
    }
  }

  // POST /api/v1/pokemon/:idOrName/catch  (api-key protected)
  const catchMatch = path.match(/^\/api\/v1\/pokemon\/([^/]+)\/catch$/)
  if (catchMatch && method === "POST") {
    if (req.headers["x-api-key"] !== API_KEY) {
      return json(res, 403, { error: "forbidden", hint: "send X-API-Key header" }), true
    }
    const p = updatePokemon(decodeURIComponent(catchMatch[1]), { caught: true })
    if (!p) return json(res, 404, { error: "not_found" }), true
    const success = Math.random() > 0.25
    return json(res, 200, { caught: success, pokemon: p.name, ball: "ultra-ball", message: success ? `Gotcha! ${p.name} was caught!` : `${p.name} broke free!` }), true
  }

  // GET /api/v1/trainer/me  (basic-auth protected)
  if (path === "/api/v1/trainer/me" && method === "GET") {
    const auth = req.headers.authorization ?? ""
    const expected = "Basic " + Buffer.from("ash:pallet-town").toString("base64")
    if (auth !== expected) {
      return json(res, 401, { error: "unauthorized" }, { "WWW-Authenticate": 'Basic realm="pokedex"' }), true
    }
    return json(res, 200, TRAINER), true
  }

  // GET /api/v1/status/:code  — return any status on demand (great for demos)
  const status = path.match(/^\/api\/v1\/status\/(\d{3})$/)
  if (status) {
    const code = Number(status[1])
    return json(res, code, { status: code, message: `Returned status ${code} on request` }), true
  }

  json(res, 404, { error: "not_found", path })
  return true
}
