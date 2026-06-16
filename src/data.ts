// In-memory Pokédex. Shared by every protocol so REST/GraphQL/gRPC/WS all agree.

export type Stat = { name: string; base: number }

export type Pokemon = {
  id: number
  name: string
  types: string[]
  height: number // decimetres
  weight: number // hectograms
  baseExperience: number
  abilities: string[]
  stats: Stat[]
  sprite: string
  caught: boolean
}

const sprite = (id: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`

function mon(
  id: number,
  name: string,
  types: string[],
  height: number,
  weight: number,
  baseExperience: number,
  abilities: string[],
  stats: [number, number, number, number, number, number],
): Pokemon {
  const [hp, atk, def, spa, spd, spe] = stats
  return {
    id,
    name,
    types,
    height,
    weight,
    baseExperience,
    abilities,
    stats: [
      { name: "hp", base: hp },
      { name: "attack", base: atk },
      { name: "defense", base: def },
      { name: "special-attack", base: spa },
      { name: "special-defense", base: spd },
      { name: "speed", base: spe },
    ],
    sprite: sprite(id),
    caught: false,
  }
}

export const pokedex: Pokemon[] = [
  mon(1, "bulbasaur", ["grass", "poison"], 7, 69, 64, ["overgrow", "chlorophyll"], [45, 49, 49, 65, 65, 45]),
  mon(4, "charmander", ["fire"], 6, 85, 62, ["blaze", "solar-power"], [39, 52, 43, 60, 50, 65]),
  mon(7, "squirtle", ["water"], 5, 90, 63, ["torrent", "rain-dish"], [44, 48, 65, 50, 64, 43]),
  mon(25, "pikachu", ["electric"], 4, 60, 112, ["static", "lightning-rod"], [35, 55, 40, 50, 50, 90]),
  mon(39, "jigglypuff", ["normal", "fairy"], 5, 55, 95, ["cute-charm", "competitive"], [115, 45, 20, 45, 25, 20]),
  mon(54, "psyduck", ["water"], 8, 196, 64, ["damp", "cloud-nine"], [50, 52, 48, 65, 50, 55]),
  mon(94, "gengar", ["ghost", "poison"], 15, 405, 225, ["cursed-body"], [60, 65, 60, 130, 75, 110]),
  mon(130, "gyarados", ["water", "flying"], 65, 2350, 189, ["intimidate", "moxie"], [95, 125, 79, 60, 100, 81]),
  mon(143, "snorlax", ["normal"], 21, 4600, 189, ["immunity", "thick-fat"], [160, 110, 65, 65, 110, 30]),
  mon(149, "dragonite", ["dragon", "flying"], 22, 2100, 270, ["inner-focus", "multiscale"], [91, 134, 95, 100, 100, 80]),
  mon(150, "mewtwo", ["psychic"], 20, 1220, 340, ["pressure", "unnerve"], [106, 110, 90, 154, 90, 130]),
  mon(196, "espeon", ["psychic"], 9, 265, 184, ["synchronize", "magic-bounce"], [65, 65, 60, 130, 95, 110]),
]

let nextId = 1000

export function listPokemon(opts: { limit?: number; offset?: number; type?: string } = {}) {
  let items = pokedex
  if (opts.type) items = items.filter((p) => p.types.includes(opts.type!))
  const offset = opts.offset ?? 0
  const limit = opts.limit ?? 20
  return {
    count: items.length,
    results: items.slice(offset, offset + limit),
  }
}

export function findPokemon(idOrName: string): Pokemon | undefined {
  const asId = Number(idOrName)
  if (!Number.isNaN(asId)) return pokedex.find((p) => p.id === asId)
  return pokedex.find((p) => p.name === idOrName.toLowerCase())
}

export function createPokemon(input: Partial<Pokemon> & { name: string }): Pokemon {
  const p: Pokemon = {
    id: nextId++,
    name: input.name,
    types: input.types ?? ["normal"],
    height: input.height ?? 10,
    weight: input.weight ?? 100,
    baseExperience: input.baseExperience ?? 50,
    abilities: input.abilities ?? ["unknown"],
    stats:
      input.stats ??
      [
        { name: "hp", base: 50 },
        { name: "attack", base: 50 },
        { name: "defense", base: 50 },
        { name: "special-attack", base: 50 },
        { name: "special-defense", base: 50 },
        { name: "speed", base: 50 },
      ],
    sprite: input.sprite ?? sprite(input.id ?? 0),
    caught: false,
  }
  pokedex.push(p)
  return p
}

export function updatePokemon(idOrName: string, patch: Partial<Pokemon>): Pokemon | undefined {
  const p = findPokemon(idOrName)
  if (!p) return undefined
  Object.assign(p, patch, { id: p.id })
  return p
}

export function deletePokemon(idOrName: string): boolean {
  const i = pokedex.findIndex((p) => p === findPokemon(idOrName))
  if (i === -1) return false
  pokedex.splice(i, 1)
  return true
}

export const TRAINER = {
  id: "trainer-001",
  name: "Ash Ketchum",
  hometown: "Pallet Town",
  badges: 8,
  team: [25, 6, 1, 7, 143, 130],
}
