import type { IncomingMessage, ServerResponse } from "node:http"
import { type Pokemon, pokedex } from "./data"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** One SSE frame: optional event/id, then one `data:` line per `\n` in `data`. */
function frame(
  res: ServerResponse,
  fields: { event?: string; id?: number; data: string },
): void {
  let block = ""
  if (fields.event) block += `event: ${fields.event}\n`
  if (fields.id != null) block += `id: ${fields.id}\n`
  for (const line of fields.data.split("\n")) block += `data: ${line}\n`
  res.write(`${block}\n`)
}

/** A Pokédex flavor line split into whitespace-leading tokens, so concatenating
 *  the streamed deltas rebuilds the sentence (LLM-token-stream style). */
function tokens(mon: Pokemon): string[] {
  const total = mon.stats.reduce((s, st) => s + st.base, 0)
  const line = `${cap(mon.name)} — #${mon.id}, a ${mon.types.join("/")}-type Pokémon. Abilities: ${mon.abilities.join(", ")}. Base stat total ${total}. It streams into the Pokédex one token at a time.`
  return line.match(/\s*\S+/g) ?? []
}

/** SSE stream endpoint for testing Voleeo's live event viewer. Mirrors the
 *  standalone test server: a warmup that exercises every render path (JSON,
 *  multi-line `data:`, non-JSON text, ignored `:` comments), then an endless
 *  LLM-style token stream narrating Pokédex entries, with keep-alive comments.
 *
 *  GET /api/v1/stream?delay=<ms>&count=<frames>   (alias: /sse)
 *    delay  ms between frames (default 300; 0 = flood, to stress the viewer)
 *    count  stop after N token frames (default: endless — cancel to stop)
 */
export async function handleSse(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost")
  const path = url.pathname.replace(/\/+$/, "") || "/"
  if (path !== "/api/v1/stream" && path !== "/sse") return false

  const delay = Math.max(0, Number(url.searchParams.get("delay") ?? "300"))
  const countParam = url.searchParams.get("count")
  const max = countParam ? Number(countParam) : Number.POSITIVE_INFINITY

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Powered-By": "voleeo-pokemon-mock",
    "X-Pokedex-Region": "kanto",
  })

  // Stop on client disconnect (the normal way to end an endless stream).
  let closed = false
  const stop = () => {
    closed = true
  }
  req.on("close", stop)
  res.on("error", stop)

  try {
    // warmup — exercise every render path the viewer handles
    res.write(": pokédex stream online — the viewer should ignore this comment\n\n")
    frame(res, {
      event: "message",
      id: 1,
      data: JSON.stringify({
        hello: "world",
        region: "kanto",
        nested: { starters: ["bulbasaur", "charmander", "squirtle"] },
      }),
    })
    await sleep(delay)
    if (!closed) frame(res, { event: "message", id: 2, data: "line one\nline two\nline three" })
    await sleep(delay)
    if (!closed) frame(res, { event: "ping", id: 3, data: "not json, just text" })
    await sleep(delay)

    // steady stream — narrate Pokédex entries token by token, looping forever
    let id = 4
    let sent = 0
    for (let mon = 0; !closed && sent < max; mon++) {
      const entry = pokedex[mon % pokedex.length]
      const toks = tokens(entry)
      for (let i = 0; i < toks.length && !closed && sent < max; i++) {
        frame(res, {
          event: "message",
          id,
          data: JSON.stringify({
            seq: id,
            pokemon: entry.name,
            delta: toks[i],
            done: i === toks.length - 1,
            ts: Number((Date.now() / 1000).toFixed(3)),
          }),
        })
        id++
        sent++
        if (id % 5 === 0 && !closed) res.write(": keep-alive\n\n")
        await sleep(delay)
      }
    }
  } catch {
    // client disconnected mid-write — nothing to do
  } finally {
    if (!res.writableEnded) res.end()
  }
  return true
}
