# Pokémon Mock Server

A single multi-protocol mock server used to demo Voleeo. One Pokédex, served four ways:

| Protocol   | Address                              | Highlights |
|------------|--------------------------------------|-----------|
| REST       | `http://localhost:8787/api/v1`       | GET/POST/PUT/PATCH/DELETE, query params, path params, bearer/basic/api-key auth, status codes |
| GraphQL    | `http://localhost:8787/graphql`      | queries, nested selections, variables, mutations |
| WebSocket  | `ws://localhost:8787/battle`         | live battle feed, ping/pong, subscribe, heartbeat |
| gRPC       | `localhost:50051`                    | unary + server-streaming, server reflection |

## Run

```bash
cd examples/pokemon-mock-server
bun install
bun run start        # or: bun run dev  (watch mode)
```

State is in-memory and resets on restart.

## REST

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/v1/pokemon?limit=&offset=&type=` | — |
| GET | `/api/v1/pokemon/:idOrName` | — |
| POST | `/api/v1/pokemon` | `Authorization: Bearer TR41N3R-t0k3n-2026` |
| PUT/PATCH | `/api/v1/pokemon/:idOrName` | — |
| DELETE | `/api/v1/pokemon/:idOrName` | bearer |
| POST | `/api/v1/pokemon/:idOrName/catch` | `X-API-Key: pikachu-secret-key` |
| GET | `/api/v1/trainer/me` | Basic `ash:pallet-town` |
| GET | `/api/v1/status/:code` | — |

### Auth demo endpoints

| Method | Path | Scheme |
|--------|------|--------|
| POST | `/oauth/token` | OAuth2 token (`pokedex-client` / `pokedex-secret`) → `{ access_token }` |
| GET | `/api/v1/secure/oauth2` | OAuth2 — requires issued bearer token |
| GET | `/api/v1/secure/digest` | Digest MD5, `ash` / `pokemon123`, realm `pokedex` |
| GET | `/api/v1/secure/apikey?api_key=` | API key in query (`pokedex-query-key`) |
| GET | `/api/v1/secure/echo` | Reflects the `Authorization` header — works for any scheme (OAuth1, AWS SigV4, NTLM, Bearer, Basic) |

## GraphQL

```graphql
query GetPokemon($name: String!) {
  pokemon(idOrName: $name) { id name types stats { name base } }
}
mutation Catch($name: String!) {
  catchPokemon(idOrName: $name) { name caught }
}
```

## WebSocket (`/battle`)

Send JSON commands, receive JSON events:

```json
{ "action": "subscribe", "channel": "battles" }
{ "action": "battle", "attacker": "pikachu", "defender": "charmander" }
{ "action": "ping" }
```

## gRPC (`PokedexService`)

- `GetPokemon(GetPokemonRequest) → Pokemon` — unary
- `CreatePokemon(CreatePokemonRequest) → Pokemon` — unary
- `ListPokemon(ListPokemonRequest) → stream Pokemon` — server streaming
- `BattleStream(BattleRequest) → stream BattleEvent` — server streaming

Reflection is enabled, so Voleeo discovers the schema automatically — no `.proto` import needed.
