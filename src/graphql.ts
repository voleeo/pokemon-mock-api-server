import { createSchema, createYoga } from "graphql-yoga"
import { createPokemon, findPokemon, listPokemon, TRAINER } from "./data"

const typeDefs = /* GraphQL */ `
  type Stat {
    name: String!
    base: Int!
  }

  type Pokemon {
    id: Int!
    name: String!
    types: [String!]!
    height: Int!
    weight: Int!
    baseExperience: Int!
    abilities: [String!]!
    stats: [Stat!]!
    sprite: String!
    caught: Boolean!
  }

  type PokemonPage {
    count: Int!
    results: [Pokemon!]!
  }

  type Trainer {
    id: ID!
    name: String!
    hometown: String!
    badges: Int!
    team: [Pokemon!]!
  }

  type Query {
    pokemon(idOrName: String!): Pokemon
    pokemons(limit: Int = 20, offset: Int = 0, type: String): PokemonPage!
    trainer: Trainer!
  }

  input CreatePokemonInput {
    name: String!
    types: [String!]
    height: Int
    weight: Int
  }

  type Mutation {
    createPokemon(input: CreatePokemonInput!): Pokemon!
    catchPokemon(idOrName: String!): Pokemon
  }
`

const resolvers = {
  Query: {
    pokemon: (_: unknown, a: { idOrName: string }) => findPokemon(a.idOrName) ?? null,
    pokemons: (_: unknown, a: { limit: number; offset: number; type?: string }) =>
      listPokemon(a),
    trainer: () => TRAINER,
  },
  Trainer: {
    team: (t: typeof TRAINER) => t.team.map((id) => findPokemon(String(id))).filter(Boolean),
  },
  Mutation: {
    createPokemon: (_: unknown, a: { input: { name: string } }) => createPokemon(a.input),
    catchPokemon: (_: unknown, a: { idOrName: string }) => {
      const p = findPokemon(a.idOrName)
      if (p) p.caught = true
      return p ?? null
    },
  },
}

export const yoga = createYoga({
  schema: createSchema({ typeDefs, resolvers }),
  graphqlEndpoint: "/graphql",
  landingPage: false,
  cors: { origin: "*" },
})
