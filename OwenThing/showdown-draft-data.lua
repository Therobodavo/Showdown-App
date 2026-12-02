-- Generation parameters
NUMBER_OF_MONS = 10
TARGET = 55
FULLY_EVOLVED_ONLY = false
DOUBLES = true

-- Output parameters
DEBUG = true
SHOW_REJECTED_SETS = false

-- Scoring parameters
DAMAGING_MOVE_BALANCING_FACTOR = 180000
OFFENSIVE_STAT_DISCOUNT = 1.0
STATUS_MOVE_MULTIPLIER = 1.1
REDUNDANT_TYPE_PENALTY = 0.2
ABILITY_MODIFIER = 0.5
NO_ATTACKS_PENALTY = 0.7
ONE_ATTACK_PENALTY_SINGLES = 0.85
WEAKNESS_PENALTY = 0.08
RESISTANCE_BONUS = 0.04

-- Weighting parameters
INITIAL_WEIGHT_FALLOFF = 12
WEIGHT_FALLOFF_DECREASE = 3
AT_LEAST_ONE_ATTACK_PREFERENCE = 0.2
TWO_ATTACKS_PREFERENCE_SINGLES = 0.1
PRIORITY_ATTACK_MULTIPLIER = 3

-- Read data

dofile("moves.lua")
local MoveDataTable = MoveData()
dofile("pokedex.lua")
local SpeciesDataTable = SpeciesData()
dofile("learnsets.lua")
local LearnsetDataTable = LearnsetData()

function addOrCreate(tbl, lst, emt)
    if tbl[lst] then
        for _,elem in pairs(tbl[lst]) do
            if elem == emt then
                return
            end
        end
        tbl[lst][#tbl[lst] + 1] = emt
    else
        tbl[lst] = {emt}
    end
end

function calculateStat(base, ev, iv, nature, isHp)
    return math.floor((base + iv/2 + ev/8 + (isHp and 60 or 5)) * nature)
end

function round(num)
    return string.format("%.3f", num)
end

natureChart = {
    {"Hardy", "Lonely", "Adamant", "Naughty", "Brave"},
    {"Bold", "Docile", "Impish", "Lax", "Relaxed"},
    {"Modest", "Mild", "Bashful", "Rash", "Quiet"},
    {"Calm", "Gentle", "Careful", "Quirky", "Sassy"},
    {"Timid", "Hasty", "Jolly", "Naive", "Serious"}
}

-- Write types, abilities, stats, and eviolite compatibility
evoData = {}
pokemonKeys = {}
pokemonInfo = {}

monData = ""
for key,sp in pairs(SpeciesDataTable) do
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
            for _,evo in pairs(sp.evos) do
                addOrCreate(evoData, sp.name, evo)
            end
        end
        if sp.baseSpecies ~= "Meowstic" and sp.baseSpecies ~= "Wormadam" then
            -- Aside from Wormadam/Meowstic, assume that moves from the base forme carry over to the other formes
            if sp.baseSpecies then
                addOrCreate(evoData, sp.baseSpecies, sp.name)
            end
        end
        pokemonKeys[key] = sp.name
        pokemonInfo[sp.name] = info

        delim = ""
        for _,field in pairs(info) do
            monData = monData .. delim .. field
            delim = ","
        end
        monData = monData .. "\n"
    end
end
-- local monDataFile = io.open("pokemon_info.csv", "w")
-- monDataFile:write(monData)
-- monDataFile:close()

-- Write move data
moveKeys = {}

moveInfo = {}

moveData = ""
for key,mv in pairs(MoveDataTable) do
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
        delim = ""
        for _,field in pairs(info) do
            moveData = moveData .. delim .. field
            delim = ","
        end
        moveData = moveData .. "\n"
    end
end
-- local moveDataFile = io.open("move_info.csv", "w")
-- moveDataFile:write(moveData)
-- moveDataFile:close()

-- Compute learnsets from evos
learnsetInfo = {}
for key,ls in pairs(LearnsetDataTable) do
    monName = pokemonKeys[key]
    if monName and ls.learnset then
        for mvKey,data in pairs(ls.learnset) do
            moveName = moveKeys[mvKey]
            valid = false
            for _,method in pairs(data) do
                local methodType = string.sub(method, 2, 2)
                if (methodType == "L" or methodType == "M" or methodType == "T" or methodType == "E" or methodType == "R") and tonumber(string.sub(method, 1, 1)) == 6 then
                    valid = true
                    break
                end
            end
            if valid then
                addOrCreate(learnsetInfo, monName, moveName)
                if evoData[monName] then
                    for _,evo in pairs(evoData[monName]) do
                        if pokemonInfo[evo] then
                            addOrCreate(learnsetInfo, evo, moveName)
                        end
                    end
                end
            end
        end
    end
end

sketchableMoves = {}
for mv, info in pairs(moveInfo) do
    if mv ~= "Sketch" and mv ~= "Chatter" and mv ~= "Struggle" and mv ~= "Hyperspace Fury" then
        sketchableMoves[#sketchableMoves + 1] = mv
    end
end
learnsetInfo["Smeargle"] = sketchableMoves

-- Write learnsets

learnsetData = ""
for monName,moves in pairs(learnsetInfo) do
    learnsetData = learnsetData .. monName
    for _,mv in pairs(moves) do
        learnsetData = learnsetData .. "," .. mv
    end
    learnsetData = learnsetData .. "\n"
end
-- local learnsetDataFile = io.open("learnset_info.csv", "w")
-- learnsetDataFile:write(learnsetData)
-- learnsetDataFile:close()

---------------------------------

dofile("scores.lua")

pkmnList = {}
for pkmn,_ in pairs(pokemonInfo) do
    pkmnList[#pkmnList + 1] = pkmn
end

itemList = {}
for itm,_ in pairs(ItemScores) do
    itemList[#itemList + 1] = itm
end
for itm,wt in pairs(ItemWeights) do
    for i = 2,wt do
        itemList[#itemList + 1] = itm
    end
end

if not DOUBLES then
    for toRescore,score in pairs(SinglesRescored.abilities) do
        AbilityScores[toRescore] = score
    end
    for toRescore,score in pairs(SinglesRescored.moves) do
        MoveScores[toRescore] = score
    end
    MoveWeights["Protect"] = nil
end

draftPool = {}
blocked = {}
monCount = 0

local weatherAdditions = {
    ["sun"] = 0,
    ["rain"] = 0,
    ["sand"] = 0,
    ["hail"] = 0
}

while monCount < NUMBER_OF_MONS do
    selectionPool = {}
    for _,spec in pairs(pkmnList) do
        mon = pokemonInfo[spec]
        selectionPool[#selectionPool + 1] = {["species"] = spec}
        for weather,add in pairs(weatherAdditions) do
            local a = math.floor(add + 0.5)
            if a > 0 then
                for abil,_ in pairs(WeatherSetters[weather]) do
                    if mon[5] == abil or mon[6] == abil or mon[7] == abil then
                        for i = 1,a do
                            selectionPool[#selectionPool + 1] = {["species"] = spec, ["ability"] = abil}
                        end
                    end
                end
            end
        end
    end
    monSelection = selectionPool[math.random(#selectionPool)]
    species = monSelection["species"]
    local bst = pokemonInfo[species][8] + pokemonInfo[species][9] + pokemonInfo[species][10] + pokemonInfo[species][11] + 
        pokemonInfo[species][12] + pokemonInfo[species][13]
    while draftPool[species] or blocked[species] or (FULLY_EVOLVED_ONLY and pokemonInfo[species][14] == 1) or
        (bst > 600 and species ~= "Regigigas" and species ~= "Slaking") do
        monSelection = selectionPool[math.random(#selectionPool)]
        species = monSelection["species"]
        bst = pokemonInfo[species][8] + pokemonInfo[species][9] + pokemonInfo[species][10] + pokemonInfo[species][11] + 
            pokemonInfo[species][12] + pokemonInfo[species][13]
    end

    if DEBUG then
        print(species)
    end

    mon = pokemonInfo[species]

    best = nil
    bestScore = 0

    numLoops = 0
    found = false
    while numLoops < 1000 and not found do
        numLoops = numLoops + 1

        -- Nature

        naturePlus = math.random(5) + 1
        natureMinus = math.random(5) + 1

        natureMod = {1, 1, 1, 1, 1, 1}
        if naturePlus ~= natureMinus then
            natureMod[naturePlus] = 1.1
            natureMod[natureMinus] = 0.9
        end

        -- EVs

        evSum = 0
        evs = {0, 0, 0, 0, 0, 0}
        while evSum < 508 do
            evSum = 0
            evs = {0, 0, 0, 0, 0, 0}
            local stCt = 0
            while evSum < 508 and stCt < 6 do
                stat = math.random(6)
                if evs[stat] == 0 then
                    evStat = 4 + math.max(math.random(31)*8, math.random(31)*8)
                    if evSum + evStat > 508 then
                        evStat = 508 - evSum
                    end
                    evs[stat] = evStat
                    stCt = stCt + 1
                    evSum = evSum + evStat
                end
            end
        end

        -- Ability

        if monSelection["ability"] then
            ability = monSelection["ability"]
        else
            possibleAbilities = {mon[5]}
            if mon[6] ~= "" then
                possibleAbilities[#possibleAbilities + 1] = mon[6]
            end
            if mon[7] ~= "" then
                possibleAbilities[#possibleAbilities + 1] = mon[7]
            end

            ability = possibleAbilities[math.random(#possibleAbilities)]
        end

        abilityScore = AbilityScores[ability] * ABILITY_MODIFIER

        abilityBoost = AbilityBoosts[ability]

        -- Item

        item = itemList[math.random(#itemList)]
        while item == "Eviolite" and mon[14] == 0 do
            item = itemList[math.random(#itemList)]
        end

        -- Stats

        attack = calculateStat(mon[9], evs[2], 31, natureMod[2], false)
        spatk = calculateStat(mon[11], evs[4], 31, natureMod[4], false)

        speedScore = (mon[13] + evs[6]/8) * natureMod[6] / 15
        bulkScore = (mon[8] + evs[1]/8) * math.sqrt((mon[10] + evs[3]/8) * natureMod[3] * (mon[12] + evs[5]/8) * natureMod[5] * 
            (ability == "Fur Coat" and 2 or 1) * (item == "Assault Vest" and 1.5 or 1) * (item == "Eviolite" and 2.25 or 1)) * 21 / 10000

        -- bulkScore = bulkScore * TypeScores[mon[3]][2] * TypeScores[mon[4]][2] -- Defensive typing
        bulkScore = bulkScore * (1.1 - WEAKNESS_PENALTY*numWeaknesses(mon[3], mon[4]) + RESISTANCE_BONUS*numResistances(mon[3], mon[4])) -- Defensive typing

        statScore = speedScore + bulkScore

        zeroPriorityMoveMultiplier = math.sqrt(0.58 + 0.09*speedScore)
        nonzeroPriorityMoveMultiplier = 1/math.sqrt(0.58 + 0.09*speedScore)

        if ability == "Huge Power" or ability == "Pure Power" then
            attack = attack * 2
        end

        if ability == "Hustle" then
            attack = attack * 1.2
        end

        if ability == "Moxie" then
            attack = attack * 1.2
        end

        if ability == "Download" then
            attack = attack * 1.25
            spatk = spatk * 1.25
        end

        if ability == "Defiant" then
            attack = attack * 1.4
        end

        if ability == "Competitive" then
            spatk = spatk * 1.5
        end

        local itemBoost = nil

        if ability == "Klutz" then
            itemScore = 0
        else
            if item == "Choice Band" then
                attack = attack * 1.5
            end
            if item == "Choice Specs" then
                spatk = spatk * 1.5
            end
            if item == "Muscle Band" then
                attack = attack * 1.1
            end
            if item == "Wise Glasses" then
                spatk = spatk * 1.1
            end
            if item == "Life Orb" then
                attack = attack * 1.3
                spatk = spatk * 1.3
            end

            itemScore = ItemScores[item]

            if item == "Black Sludge" and (mon[3] == "Poison" or mon[4] == "Poison") then
                itemScore = 6
            end

            if item == "Flame Orb" and ability ~= "Guts" and ability ~= "Water Veil" and mon[3] ~= "Fire" and mon[4] ~= "Fire" then
                attack = attack * 0.5
            end

            if abilityBoost then
                if abilityBoost[item] then
                    itemScore = itemScore + abilityBoost[item] * ABILITY_MODIFIER
                elseif abilityBoost["Consumable"] and isConsumable(item) then
                    itemScore = itemScore + abilityBoost["Consumable"] * ABILITY_MODIFIER
                elseif abilityBoost["Berry"] and isBerry(item) then
                    itemScore = itemScore + abilityBoost["Berry"] * ABILITY_MODIFIER
                end
            end

            if ItemTypeRedundancies[item] and (ItemTypeRedundancies[item][mon[3]] or ItemTypeRedundancies[item][mon[4]]) then
                itemScore = 0
            end

            itemBoost = ItemBoosts[item]
        end

        -- Move scoring

        local itemBoosted = {}

        possibleMoves = {}
        for _,move in pairs(learnsetInfo[species]) do
            accuracy = moveInfo[move][5]
            if accuracy == 1 or ability == "No Guard" then
                -- Perfect accuracy
                accuracy = 100
            end
            if ability == "Compound Eyes" then
                accuracy = math.min(accuracy * 1.3, 100)
            end
            if item == "Wide Lens" then
                accuracy = math.min(accuracy * 1.1, 100)
            end
            if moveInfo[move][3] == "Status" then
                score = MoveScores[move] * (accuracy / 100) * STATUS_MOVE_MULTIPLIER
                if (PhysicalSetup[move] or SpecialSetup[move]) and not DOUBLES then
                    -- Score offensive setup higher in singles
                    score = 10*STATUS_MOVE_MULTIPLIER - (10*STATUS_MOVE_MULTIPLIER - score) / 2
                end
                if move == "Rest" and (item == "Chesto Berry" or item == "Lum Berry") then
                    score = 7
                end
                if (move == "Protect" or move == "Detect" or move == "Spiky Shield" or move == "King's Shield") and DOUBLES then
                    score = 9.5 - bulkScore / 4
                end
                if move == "Trick Room" then
                    score = 12.2 - speedScore * 18/20
                end
                if ((item == "Choice Scarf" or item == "Choice Specs" or item == "Choice Band") and (move ~= "Trick") and (move ~= "Switcheroo")) or (item == "Assault Vest" and move ~= "Me First") then
                    score = 0
                end
                if move == "Recycle" and not isConsumable(item) then
                    score = 0
                end
                if move == "Fake Out" and ability == "Sheer Force" then
                    score = 0
                end
                if abilityBoost and abilityBoost.category and abilityBoost.category == "Status" then
                    score = score + abilityBoost.add
                end
            else
                multiplier = 1
                if moveInfo[move][11] == 2 then
                    -- Multi hit move
                    multiplier = 2
                elseif moveInfo[move][11] == 5 then
                    multiplier = 3
                    if ability == "Skill Link" then
                        multiplier = 5
                    end
                end
                moveType = moveInfo[move][2]
                if ability == "Normalize" then
                    moveType = "Normal"
                end
                if ability == "Pixilate" and moveType == "Normal" then
                    moveType = "Fairy"
                    multiplier = multiplier * 1.2
                end
                if ability == "Refrigerate" and moveType == "Normal" then
                    moveType = "Ice"
                    multiplier = multiplier * 1.2
                end

                if abilityBoost and abilityBoost.index and moveInfo[move][abilityBoost.index] then
                    multiplier = multiplier * abilityBoost.boost
                end
                if abilityBoost and abilityBoost.type and moveType == abilityBoost.type then
                    multiplier = multiplier * abilityBoost.boost
                end
                
                if ability ~= "Rock Head" and ability ~= "Magic Guard" and moveInfo[move][10] then
                    -- Discount recoil moves if the user is not immune
                    multiplier = multiplier * 0.75
                end

                if moveInfo[move][13] then
                    -- Draining move
                    multiplier = multiplier * 1.2
                end

                if moveInfo[move][14] == 1 then
                    -- Priority move
                    multiplier = multiplier * 1.4
                end

                if moveInfo[move][15] == 2 and DOUBLES then
                    -- Targets all enemies
                    multiplier = multiplier * 1.1
                end

                if move == "Acrobatics" and isConsumable(item) then
                    multiplier = 1.5
                end
                
                power = moveInfo[move][4]
                if ability == "Technician" and power <= 60 then
                    power = power * 1.5
                end
                score = (power * multiplier + MoveScores[move]) * accuracy
                if (moveType == mon[3] or moveType == mon[4]) or (ability == "Protean") then
                    -- STAB
                    score = score * (ability == "Adaptability" and 2 or 1.5)
                end
                if moveInfo[move][3] == "Physical" then
                    score = score * (attack ^ OFFENSIVE_STAT_DISCOUNT)
                else
                    score = score * (spatk ^ OFFENSIVE_STAT_DISCOUNT)
                end
                score = score * TypeScores[moveType][1] -- Offensive typing
                if move == "Belch" and not isBerry(item) then
                    score = 0
                end
                if (item == "Choice Scarf" or item == "Choice Specs" or item == "Choice Band") and move == "Last Resort" then
                    score = 0
                end
                score = score / DAMAGING_MOVE_BALANCING_FACTOR
            end

            if (DefensiveSetup[move] or PhysicalSetup[move] or SpecialSetup[move]) and bst >= 580 then
                score = score * 1.5
            end

            if itemBoost and itemBoost[move] then
                score = score + itemBoost[move]
                itemBoosted[move] = true
            end

            if abilityBoost and abilityBoost[move] then
                score = score + abilityBoost[move]
            end

            if moveInfo[move][15] == 0 then
                score = score * zeroPriorityMoveMultiplier
            else
                if not RedundantMoves["Protect"][move] then
                    score = score * nonzeroPriorityMoveMultiplier
                end
            end

            if not DOUBLES and SinglesBanlist[move] then
                score = 0
            end

            if move == "Hyperspace Fury" and species ~= "Hoopa-Unbound" then
                score = 0
            end

            possibleMoves[move] = score
        end

        selectedMoves = {}
        moveList = {}

        -- Weighted selection

        moveScore = 0
        local damagingMoveCount = 0
        local movesByAbs = {0}

        local hasPhysMove = false
        local hasPhysSetup = false
        local hasSpecMove = false
        local hasSpecSetup = false

        local itemTookEffect = false
        if item == "Eviolite" or item == "Assault Vest" then
            itemTookEffect = true
        end

        while (#moveList < 4) do

            -- Assign move weights using an inverse function

            moveScoreTarget = (TARGET - statScore - abilityScore - itemScore - moveScore) / (4 - #moveList)
            movesByAbs = {}
            computedScores = {}
            for move,score in pairs(possibleMoves) do
                if score > 0 and not selectedMoves[move] then
                    local scoreForWeighting = score
                    if moveInfo[move][3] ~= "Status" then
                        for _,mv in pairs(moveList) do
                            if moveInfo[move][2] == moveInfo[mv][2] and moveInfo[move][3] == moveInfo[mv][3] and (moveInfo[move][15] == moveInfo[mv][15] or not DOUBLES) and MoveScores[move] == 0 and MoveScores[mv] == 0 then
                                -- There is already a move with the same type, category, and targeting, and neither have a special effect
                                score = 0
                            elseif moveInfo[move][2] == moveInfo[mv][2] then
                                -- Penalize this type because it's redundant
                                if moveInfo[move][2] == "Normal" then
                                    -- Two damaging Normal-type moves is really common and really boring
                                    score = 0
                                else
                                    score = score * REDUNDANT_TYPE_PENALTY
                                end
                            end
                        end
                        scoreForWeighting = score
                    else
                        for _,rm in pairs(RedundantMoves) do
                            if rm[move] then
                                for _,mv in pairs(moveList) do
                                    if rm[mv] then
                                        score = 0
                                        scoreForWeighting = 0
                                    end
                                end
                            end
                        end
                        if damagingMoveCount == 0 then
                            -- Discount status moves if we don't have a damaging move yet
                            scoreForWeighting = scoreForWeighting * (1 - AT_LEAST_ONE_ATTACK_PREFERENCE * #moveList)
                        end
                        if damagingMoveCount == 1 and not DOUBLES and #moveList > 1 then
                            scoreForWeighting = scoreForWeighting * (1 - TWO_ATTACKS_PREFERENCE_SINGLES * #moveList)
                        end
                    end
                    if score > 3 or (moveInfo[move][3] ~= "Status" and score > 0) then
                        movesByAbs[#movesByAbs + 1] = {move = move, score = math.abs(scoreForWeighting - moveScoreTarget)}
                        computedScores[move] = score
                    end
                end
            end
            if #movesByAbs == 0 then
                break
            end

            table.sort(movesByAbs, function(a, b) return a.score < b.score end)
            weightSum = 0
            for index,moveD in pairs(movesByAbs) do
                -- Lower move variety as more moves have been selected
                weight = 1 / (index + (INITIAL_WEIGHT_FALLOFF - WEIGHT_FALLOFF_DECREASE*#moveList))
                if MoveWeights[moveD.move] then
                    weight = weight * MoveWeights[moveD.move]
                end
                for weather,amt in pairs(weatherAdditions) do
                    if WeatherSetters[weather][moveD.move] then
                        weight = weight * (1 + amt)
                    end
                end
                if moveInfo[moveD.move][14] == 1 and moveInfo[moveD.move][3] ~= "Status" then
                    weight = weight * PRIORITY_ATTACK_MULTIPLIER
                end
                weightSum = weightSum + weight
                moveD.weight = weight
            end

            randVal = math.random() * weightSum
            local cumulative = 0
            local index = 0
            while randVal >= cumulative do
                index = index + 1
                cumulative = cumulative + movesByAbs[index].weight
            end
            local move = movesByAbs[index].move
            if not selectedMoves[move] then
                moveList[#moveList + 1] = move
                weightSum = weightSum - movesByAbs[index].weight
                table.remove(movesByAbs, index)
                scoreForThisMove = computedScores[move]
                if moveInfo[move][3] ~= "Status" then
                    damagingMoveCount = damagingMoveCount + 1
                    if not FixedDamageMoves[move] then
                        if moveInfo[move][3] == "Physical" then
                            hasPhysMove = true
                        else
                            hasSpecMove = true
                        end
                    end
                end
                if (move == "Spit Up" or move == "Swallow") and not selectedMoves["Stockpile"] then
                    scoreForThisMove = 0
                end
                if PhysicalSetup[move] then
                    if hasPhysSetup then
                        scoreForThisMove = 0
                    end
                    hasPhysSetup = true
                end
                if SpecialSetup[move] then
                    if hasSpecSetup then
                        scoreForThisMove = 0
                    end
                    hasSpecSetup = true
                end

                if itemBoosted[move] then
                    itemTookEffect = true
                end
                selectedMoves[move] = scoreForThisMove

                moveScore = moveScore + scoreForThisMove
            end
        end

        if damagingMoveCount == 0 then
            moveScore = 0
            for _,move in pairs(moveList) do
                selectedMoves[move] = selectedMoves[move] * NO_ATTACKS_PENALTY
                moveScore = moveScore + selectedMoves[move]
            end
        elseif damagingMoveCount == 1 and not DOUBLES then
            moveScore = 0
            for _,move in pairs(moveList) do
                selectedMoves[move] = selectedMoves[move] * ONE_ATTACK_PENALTY_SINGLES
                moveScore = moveScore + selectedMoves[move]
            end
        end


        if item == "Normal Gem" then
            for _,move in pairs(moveList) do
                if moveInfo[move][2] == "Normal" and moveInfo[move][3] ~= "Status" then
                    itemScore = 2
                end
            end
        end

        if item == "Boosting Item" then
            possibleBoostingItems = {}
            for _,mv in pairs(moveList) do
                if moveInfo[mv][3] ~= "Status" then
                    possibleBoostingItems[#possibleBoostingItems + 1] = BoostingItems[moveInfo[mv][2]]
                end
            end
            if #possibleBoostingItems > 0 then
                item = possibleBoostingItems[math.random(#possibleBoostingItems)]
            else
                item = "Silk Scarf"
                itemScore = 0
            end
        end

        if item == "Figy Berry" and natureMinus == 2 then
            item = "Iapapa Berry"
        end

        totalScore = statScore + abilityScore + itemScore + moveScore

        if species == "Ditto" and ability == "Imposter" then
            totalScore = TARGET
        end

        moveSanity = true
        if not hasPhysMove then
            if hasPhysSetup or item == "Liechi Berry" or item == "Muscle Band" or item == "Snowball" or item == "Cell Battery" or item == "Choice Band" then
                moveSanity = false
            end
        end
        if not hasSpecMove then
            if hasSpecSetup or item == "Petaya Berry" or item == "Wise Glasses" or item == "Absorb Bulb" or item == "Choice Specs" then
                moveSanity = false
            end
        end
        if ability == "Gale Wings" then
            moveSanity = false
            for _,mv in pairs(moveList) do
                if moveInfo[mv][2] == "Flying" then
                    moveSanity = true
                end
            end
        end

        if TARGET * 0.9 <= totalScore and totalScore <= TARGET * 1.1 and not (itemScore == 0 and ability ~= "Klutz" and not itemTookEffect) and moveSanity then
            for weather,_ in pairs(weatherAdditions) do
                if WeatherBenefiters[weather][ability] then
                    weatherAdditions[weather] = weatherAdditions[weather] + WeatherBenefiters[weather][ability]
                else
                    for _,mv in ipairs(moveList) do
                        if WeatherBenefiters[weather][mv] then
                            weatherAdditions[weather] = weatherAdditions[weather] + WeatherBenefiters[weather][mv]
                        end
                    end
                end
            end

            draftPool[species] = {nature = {naturePlus, natureMinus}, evs = evs, ability = ability, item = item, moves = moveList}
            monCount = monCount + 1
            found = true
            if DEBUG then
                local bulkMod = (1.1 - WEAKNESS_PENALTY*numWeaknesses(mon[3], mon[4]) + RESISTANCE_BONUS*numResistances(mon[3], mon[4]))
                local moveVals = ""
                local delim = ""
                for _,mv in ipairs(moveList) do
                    moveVals = moveVals .. delim .. round(selectedMoves[mv])
                    delim = ", "
                end
                print("Speed: " .. round(speedScore) .. " | Bulk: " ..  round(bulkScore) .. " (Type Mod: " .. bulkMod .. ") | Ability: " .. round(abilityScore) .. " | Item: " .. round(itemScore) .. " | Moves: " .. moveVals)
            end
        end

        if not (itemScore == 0 and ability ~= "Klutz" and not itemTookEffect) and moveSanity and totalScore > bestScore then
            best = {nature = {naturePlus, natureMinus}, evs = evs, ability = ability, item = item, moves = moveList, 
                scores = {speedScore = speedScore, bulkScore = bulkScore, abilityScore = abilityScore, itemScore = itemScore, moveScore = moveScore}}
            bestScore = totalScore
        end
    end
    if not found then
        if DEBUG then
            print("Blocking " .. species)
            if SHOW_REJECTED_SETS then
                print("Speed: " .. best.scores.speedScore .. " | Bulk: " ..  best.scores.bulkScore .. " | Ability: " .. best.scores.abilityScore .. " | Item: " .. best.scores.itemScore .. " | Moves: " .. best.scores.moveScore .. " | Total: " .. bestScore)
                local evs = "EVs: "
                delim = ""
                evNames = {"HP", "Atk", "Def", "SpA", "SpD", "Spe"}
                for id,ev in ipairs(best.evs) do
                    if ev > 0 then
                        evs = evs .. delim .. ev .. " " .. evNames[id]
                        delim = " / "
                    end
                end
                local output = (species .. " @ " .. best.item) .. "\nAbility: " .. best.ability .. "\nLevel: 50\n" .. evs .. "\n" .. natureChart[best.nature[1] - 1][best.nature[2] - 1] .. " Nature\n"
                for _,move in pairs(best.moves) do
                    output = output .. ("- " .. move) .. "\n"
                end
                print(output)
            end
        end
        blocked[species] = true
    end
end

output = ""

for species,mon in pairs(draftPool) do
    evs = "EVs: "
    delim = ""
    evNames = {"HP", "Atk", "Def", "SpA", "SpD", "Spe"}
    for id,ev in ipairs(mon.evs) do
        if ev > 0 then
            evs = evs .. delim .. ev .. " " .. evNames[id]
            delim = " / "
        end
    end
    output = output .. (species .. " @ " .. mon.item) .. "\nAbility: " .. mon.ability .. "\nLevel: 50\n" .. evs .. "\n" .. natureChart[mon.nature[1] - 1][mon.nature[2] - 1] .. " Nature\n"
    for _,move in pairs(mon.moves) do
        output = output .. ("- " .. move) .. "\n"
    end
    output = output .. "\n"
end

print(output)
local cb = io.popen("clip.exe", "w")
cb:write(output)
cb:close()
print("Output copied to clipboard")