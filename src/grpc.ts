import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import * as grpc from "@grpc/grpc-js"
import * as protoLoader from "@grpc/proto-loader"
import { ReflectionService } from "@grpc/reflection"
import { createPokemon, findPokemon, pokedex } from "./data"

const PROTO_PATH = join(dirname(fileURLToPath(import.meta.url)), "pokemon.proto")
const MOVES = ["thunderbolt", "quick-attack", "iron-tail", "hydro-pump", "ember", "psychic"]

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: false,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
})

const proto = grpc.loadPackageDefinition(packageDefinition) as any
const PokedexService = proto.pokemon.v1.PokedexService

function toMessage(p: ReturnType<typeof findPokemon>) {
  if (!p) return null
  return {
    id: p.id,
    name: p.name,
    types: p.types,
    height: p.height,
    weight: p.weight,
    baseExperience: p.baseExperience,
    abilities: p.abilities,
    stats: p.stats,
    sprite: p.sprite,
  }
}

const impl: grpc.UntypedServiceImplementation = {
  GetPokemon(call, cb) {
    const p = findPokemon(call.request.idOrName ?? "")
    if (!p) return cb({ code: grpc.status.NOT_FOUND, details: `No Pokémon "${call.request.idOrName}"` })
    cb(null, toMessage(p))
  },

  CreatePokemon(call, cb) {
    const { name, types, height, weight } = call.request
    if (!name) return cb({ code: grpc.status.INVALID_ARGUMENT, details: "name is required" })
    cb(null, toMessage(createPokemon({ name, types, height, weight })))
  },

  ListPokemon(call: grpc.ServerWritableStream<any, any>) {
    const { limit, type } = call.request
    let items = pokedex
    if (type) items = items.filter((p) => p.types.includes(type))
    if (limit && limit > 0) items = items.slice(0, limit)
    let i = 0
    const tick = setInterval(() => {
      if (i >= items.length) {
        clearInterval(tick)
        return call.end()
      }
      call.write(toMessage(items[i++]))
    }, 250)
    call.on("cancelled", () => clearInterval(tick))
  },

  BattleStream(call: grpc.ServerWritableStream<any, any>) {
    const attacker = findPokemon(call.request.attacker ?? "pikachu")
    const defender = findPokemon(call.request.defender ?? "charmander")
    if (!attacker || !defender) {
      return call.destroy({ code: grpc.status.NOT_FOUND, details: "unknown combatant" } as any)
    }
    let hp = 100
    let turn = 1
    const tick = setInterval(() => {
      const move = MOVES[turn % MOVES.length]
      const damage = 8 + Math.floor(Math.random() * 22)
      hp = Math.max(0, hp - damage)
      const who = turn % 2 === 1 ? attacker.name : defender.name
      call.write({
        turn,
        attacker: who,
        move,
        damage,
        defenderHp: hp,
        message: `${who} used ${move}! (-${damage} HP, ${hp} left)`,
      })
      if (hp === 0 || turn >= 6) {
        clearInterval(tick)
        call.end()
      }
      turn++
    }, 600)
    call.on("cancelled", () => clearInterval(tick))
  },

  BuildTeam(call: grpc.ServerReadableStream<any, any>, cb: grpc.sendUnaryData<any>) {
    const members: string[] = []
    const types = new Set<string>()
    let totalBaseExperience = 0
    call.on("data", (req: any) => {
      const p = findPokemon(req.idOrName ?? "")
      if (!p) return
      members.push(p.name)
      totalBaseExperience += p.baseExperience
      for (const t of p.types) types.add(t)
    })
    call.on("end", () => {
      cb(null, { count: members.length, members, totalBaseExperience, types: [...types] })
    })
    call.on("error", () => {})
  },

  Lookup(call: grpc.ServerDuplexStream<any, any>) {
    call.on("data", (req: any) => {
      const p = findPokemon(req.idOrName ?? "")
      call.write(p ? toMessage(p) : { id: 0, name: `(not found: ${req.idOrName ?? ""})` })
    })
    call.on("end", () => call.end())
    call.on("error", () => {})
  },
}

export function startGrpc(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = new grpc.Server()
    server.addService(PokedexService.service, impl)

    const reflection = new ReflectionService(packageDefinition)
    reflection.addToServer(server)

    server.bindAsync(`0.0.0.0:${port}`, grpc.ServerCredentials.createInsecure(), (err) => {
      if (err) return reject(err)
      resolve()
    })
  })
}
