import type { Server } from "node:http"
import { WebSocketServer, type WebSocket } from "ws"
import { findPokemon } from "./data"

const MOVES = ["thunderbolt", "quick-attack", "iron-tail", "tackle", "hydro-pump", "ember", "psychic"]

// Live battle feed on ws://localhost:8787/battle.
// Protocol: client sends JSON commands, server streams JSON events.
//   { "action": "subscribe", "channel": "battles" }
//   { "action": "battle", "attacker": "pikachu", "defender": "charmander" }
//   { "action": "ping" }
export function attachWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/battle" })

  wss.on("connection", (ws: WebSocket) => {
    send(ws, { type: "welcome", message: "Connected to the Pokémon Battle Arena", protocol: "battle/v1", ts: now() })

    const heartbeat = setInterval(() => send(ws, { type: "heartbeat", ts: now() }), 15000)

    ws.on("message", (raw) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return send(ws, { type: "error", message: "invalid JSON" })
      }

      switch (msg.action) {
        case "ping":
          return send(ws, { type: "pong", ts: now() })
        case "subscribe":
          return send(ws, { type: "subscribed", channel: msg.channel ?? "battles", ts: now() })
        case "battle":
          return runBattle(ws, String(msg.attacker ?? "pikachu"), String(msg.defender ?? "charmander"))
        default:
          return send(ws, { type: "echo", received: msg, ts: now() })
      }
    })

    ws.on("close", () => clearInterval(heartbeat))
  })

  return wss
}

function runBattle(ws: WebSocket, attackerName: string, defenderName: string) {
  const attacker = findPokemon(attackerName)
  const defender = findPokemon(defenderName)
  if (!attacker || !defender) {
    return send(ws, { type: "error", message: `unknown combatant: ${attackerName} vs ${defenderName}` })
  }

  send(ws, { type: "battle_start", attacker: attacker.name, defender: defender.name, ts: now() })

  let hp = 100
  let turn = 1
  const tick = setInterval(() => {
    const move = MOVES[turn % MOVES.length]
    const damage = 8 + Math.floor(Math.random() * 22)
    hp = Math.max(0, hp - damage)
    send(ws, {
      type: "turn",
      turn,
      attacker: turn % 2 === 1 ? attacker.name : defender.name,
      move,
      damage,
      defenderHp: hp,
      ts: now(),
    })
    if (hp === 0 || turn >= 6) {
      clearInterval(tick)
      send(ws, { type: "battle_end", winner: turn % 2 === 1 ? attacker.name : defender.name, turns: turn, ts: now() })
    }
    turn++
  }, 700)
}

function send(ws: WebSocket, data: unknown) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data))
}

function now() {
  return new Date().toISOString()
}
