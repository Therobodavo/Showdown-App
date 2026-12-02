-- Extracts the dataset the generator needs from OwenThing/*.lua and writes it as
-- JSON. Run from inside OwenThing/ (tools/build-data.mjs does this) so the
-- relative dofile() paths the original driver uses still resolve.
--
-- This script only READS OwenThing/. It exists so the hand-tuned scoring tables
-- are copied by machine instead of re-typed by hand -- see AGENTS.md
-- ("Generated data is build output").

local OUT_PATH = "../src/data/gen6.json"

-- ---------------------------------------------------------------- json writer

local function escapeString(s)
    s = s:gsub("\\", "\\\\")
    s = s:gsub('"', '\\"')
    s = s:gsub("\n", "\\n")
    s = s:gsub("\r", "\\r")
    s = s:gsub("\t", "\\t")
    return '"' .. s .. '"'
end

local function formatNumber(v)
    if v ~= v or v == math.huge or v == -math.huge then
        return "null"
    end
    if v % 1 == 0 then
        return string.format("%d", v)
    end
    local s = string.format("%.6f", v)
    s = s:gsub("0+$", "")
    s = s:gsub("%.$", "")
    return s
end

-- A table is an array when every key is a dense 1..n integer sequence.
local function isArray(t)
    local n = 0
    for k in pairs(t) do
        if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then
            return false
        end
        n = n + 1
    end
    if n == 0 then return false end
    for i = 1, n do
        if t[i] == nil then return false end
    end
    return true
end

local encode

function encode(v)
    local tv = type(v)
    if tv == "nil" then return "null" end
    if tv == "boolean" then return v and "true" or "false" end
    if tv == "number" then return formatNumber(v) end
    if tv == "string" then return escapeString(v) end
    if tv ~= "table" then
        error("cannot encode " .. tv)
    end
    if isArray(v) then
        local parts = {}
        for i = 1, #v do
            parts[i] = encode(v[i])
        end
        return "[" .. table.concat(parts, ",") .. "]"
    end
    -- Objects: string keys only, sorted so the output is diffable.
    local keys = {}
    for k in pairs(v) do
        if type(k) == "string" then
            keys[#keys + 1] = k
        end
    end
    table.sort(keys)
    local parts = {}
    for i, k in ipairs(keys) do
        parts[i] = escapeString(k) .. ":" .. encode(v[k])
    end
    return "{" .. table.concat(parts, ",") .. "}"
end

-- ------------------------------------------------------------ data (as driver)

dofile("moves.lua")
local MoveDataTable = MoveData()
dofile("pokedex.lua")
local SpeciesDataTable = SpeciesData()
dofile("learnsets.lua")
local LearnsetDataTable = LearnsetData()

local function addOrCreate(tbl, lst, emt)
    if tbl[lst] then
        for _, elem in pairs(tbl[lst]) do
            if elem == emt then return end
        end
        tbl[lst][#tbl[lst] + 1] = emt
    else
        tbl[lst] = { emt }
    end
end

local evoData = {}
local pokemonKeys = {}
local pokemonInfo = {}

for key, sp in pairs(SpeciesDataTable) do
    if sp.num and sp.num <= 721 and (not sp.battleOnly) and not (sp.gen and sp.gen > 6) and
        not (sp.forme and not (sp.baseSpecies == "Deoxys" or sp.baseSpecies == "Wormadam" or sp.baseSpecies == "Rotom" or
        sp.baseSpecies == "Giratina" or sp.baseSpecies == "Shaymin" or sp.baseSpecies == "Tornadus" or sp.baseSpecies == "Thundurus" or sp.baseSpecies == "Landorus" or
        sp.baseSpecies == "Kyurem" or sp.baseSpecies == "Meloetta" or sp.baseSpecies == "Meowstic" or sp.baseSpecies == "Pumpkaboo" or sp.baseSpecies == "Gourgeist" or sp.baseSpecies == "Hoopa")) then
        local info = {
            sp.num,
            sp.name,
            sp.types[1],
            sp.types[2] or "",
            sp.abilities[0],
            sp.abilities[1] or "",
            sp.abilities["H"] or "",
            sp.baseStats["hp"],
            sp.baseStats["atk"],
            sp.baseStats["def"],
            sp.baseStats["spa"],
            sp.baseStats["spd"],
            sp.baseStats["spe"],
            sp.evos and 1 or 0
        }
        if sp.evos then
            for _, evo in pairs(sp.evos) do
                addOrCreate(evoData, sp.name, evo)
            end
        end
        if sp.baseSpecies ~= "Meowstic" and sp.baseSpecies ~= "Wormadam" then
            if sp.baseSpecies then
                addOrCreate(evoData, sp.baseSpecies, sp.name)
            end
        end
        pokemonKeys[key] = sp.name
        pokemonInfo[sp.name] = info
    end
end

local moveKeys = {}
local moveInfo = {}

for key, mv in pairs(MoveDataTable) do
    if mv.num and mv.num <= 621 then
        local info = {
            mv.name,
            mv.type,
            mv.category,
            mv.basePower,
            mv.accuracy,
            mv.secondary and 1 or 0,
            mv.flags.contact and 1 or 0,
            mv.flags.punch and 1 or 0,
            mv.flags.bite and 1 or 0,
            (mv.recoil or mv.hasCrashDamage) and 1 or 0,
            mv.multihit and (type(mv.multihit) == "table" and mv.multihit[2] or mv.multihit) or 0,
            mv.flags.pulse and 1 or 0,
            mv.flags.heal and 1 or 0,
            mv.priority > 0 and 1 or (mv.priority < 0 and -1 or 0),
            mv.target == "allAdjacentFoes" and 2 or (mv.target == "allAdjacent" and 1 or 0),
            mv.num
        }
        moveKeys[key] = mv.name
        moveInfo[mv.name] = info
    end
end

-- Learnset derivation, identical to the driver: Gen 6 methods only, and moves
-- inherited by other formes of the same base species.
local learnsetInfo = {}
for key, ls in pairs(LearnsetDataTable) do
    local monName = pokemonKeys[key]
    if monName and ls.learnset then
        for mvKey, data in pairs(ls.learnset) do
            local moveName = moveKeys[mvKey]
            local valid = false
            for _, method in pairs(data) do
                local methodType = string.sub(method, 2, 2)
                if (methodType == "L" or methodType == "M" or methodType == "T" or methodType == "E" or methodType == "R") and tonumber(string.sub(method, 1, 1)) == 6 then
                    valid = true
                    break
                end
            end
            if valid then
                addOrCreate(learnsetInfo, monName, moveName)
                if evoData[monName] then
                    for _, evo in pairs(evoData[monName]) do
                        if pokemonInfo[evo] then
                            addOrCreate(learnsetInfo, evo, moveName)
                        end
                    end
                end
            end
        end
    end
end

local sketchableMoves = {}
for mv in pairs(moveInfo) do
    if mv ~= "Sketch" and mv ~= "Chatter" and mv ~= "Struggle" and mv ~= "Hyperspace Fury" then
        sketchableMoves[#sketchableMoves + 1] = mv
    end
end
learnsetInfo["Smeargle"] = sketchableMoves

-- ------------------------------------------------------------------- scoring

dofile("scores.lua")

-- ------------------------------------------------ type chart parity fixture
-- Written by the reference implementation's own functions, so the TypeScript
-- port can be checked against the Lua rather than against itself.
local TYPES = {}
for t in pairs(TypeChart) do TYPES[#TYPES + 1] = t end
table.sort(TYPES)

local single = {}
for _, moveType in ipairs(TYPES) do
    single[moveType] = {}
    for _, defType in ipairs(TYPES) do
        single[moveType][defType] = typeEffectiveness(moveType, defType, "")
    end
end

local defenders = { "" }
for _, t in ipairs(TYPES) do defenders[#defenders + 1] = t end

local defensive = {}
for _, t1 in ipairs(TYPES) do
    for _, t2 in ipairs(defenders) do
        defensive[#defensive + 1] = {
            t1 = t1,
            t2 = t2,
            weak = numWeaknesses(t1, t2),
            resist = numResistances(t1, t2)
        }
    end
end

local fixture = assert(io.open("../src/data/typechart-fixture.json", "w"))
fixture:write(encode({ types = TYPES, single = single, defensive = defensive }))
fixture:close()

-- ---------------------------------------------------------------- serialize

local speciesOut = {}
local sortedSpecies = {}
for name in pairs(pokemonInfo) do sortedSpecies[#sortedSpecies + 1] = name end
table.sort(sortedSpecies)

for _, name in ipairs(sortedSpecies) do
    local info = pokemonInfo[name]
    local types = { info[3] }
    if info[4] ~= "" then types[2] = info[4] end
    speciesOut[name] = {
        num = info[1],
        types = types,
        abilities = { info[5], info[6], info[7] },
        baseStats = {
            hp = info[8], atk = info[9], def = info[10],
            spa = info[11], spd = info[12], spe = info[13]
        },
        hasEvos = info[14] == 1
    }
end

local movesOut = {}
local sortedMoves = {}
for name in pairs(moveInfo) do sortedMoves[#sortedMoves + 1] = name end
table.sort(sortedMoves)

for _, name in ipairs(sortedMoves) do
    local m = moveInfo[name]
    movesOut[name] = {
        type = m[2],
        category = m[3],
        basePower = m[4],
        accuracy = m[5],
        hasSecondary = m[6] == 1,
        contact = m[7] == 1,
        punch = m[8] == 1,
        bite = m[9] == 1,
        recoil = m[10] == 1,
        multihit = m[11],
        pulse = m[12] == 1,
        heal = m[13] == 1,
        priority = m[14],
        target = m[15],
        num = m[16]
    }
end

local learnsetsOut = {}
for name, moves in pairs(learnsetInfo) do
    local sorted = {}
    for i, mv in ipairs(moves) do sorted[i] = mv end
    table.sort(sorted)
    learnsetsOut[name] = sorted
end

local scores = {
    abilityScores = AbilityScores,
    moveScores = MoveScores,
    itemScores = ItemScores,
    typeChart = TypeChart,
    boostingItems = BoostingItems,
    abilityBoosts = AbilityBoosts,
    itemBoosts = ItemBoosts,
    itemTypeRedundancies = ItemTypeRedundancies,
    nonBerryConsumables = NonBerryConsumables,
    physicalSetup = PhysicalSetup,
    specialSetup = SpecialSetup,
    defensiveSetup = DefensiveSetup,
    moveWeights = MoveWeights,
    itemWeights = ItemWeights,
    typeScores = TypeScores,
    redundantMoves = RedundantMoves,
    singlesBanlist = SinglesBanlist,
    singlesRescored = SinglesRescored,
    fixedDamageMoves = FixedDamageMoves,
    weatherSetters = WeatherSetters,
    weatherBenefiters = WeatherBenefiters
}

local payload = {
    source = "OwenThing/ Gen 6 dump (species <= 721, moves <= 621)",
    species = speciesOut,
    moves = movesOut,
    learnsets = learnsetsOut,
    scores = scores
}

local file = assert(io.open(OUT_PATH, "w"))
file:write(encode(payload))
file:close()

print(string.format("wrote %s: %d species, %d moves",
    OUT_PATH, #sortedSpecies, #sortedMoves))
print(string.format("wrote ../src/data/typechart-fixture.json: %d type pairs", #defensive))
