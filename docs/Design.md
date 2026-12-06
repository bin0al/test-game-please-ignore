## Core Design Principles
A Vampire Survivors-style bullet heaven where you build a party of units instead of an arsenal of weapons. Units, tags and their synergies are the heart of the game. Prioritize unique, identifiable visuals and behavior over sheer re-usability: every unit should look and play like itself, while keeping downloads small (everything is built in code from simple shapes).
If a particular mechanic or design feature isn't laid out here, assume that it will just follow common genre tropes. IE, all enemies drop XP, the XP groups up into bigger bunches when near other XP, it's picked up when the party is near, and gaining levels prompts the player to choose from a pool of randomly selected options.

## Visual Design
The visual design should be minimalistic, clean, and easy to parse. Use of colors should be extremely intentional. Extremely bright, contrasting colors should only be used when player attention is absolutely required to be on that part of the screen (ie, a unit flashing red when damaged, but not flashing red just when attacking). The exact visual language will develop in further detail as we iterate, but colors should generally take on rather precise meaning in most cases.
Use okHSV/okHSL colorspaces and hue cycling for most color choices, to ensure hue is decoupled from perceptual brightness. This allows for easier intentional use of both brightness and hue to have different functional meanings in-game, while still being intuitive.
The camera should render the game orthographically. This adds to the feeling of consistency and makes things easier to understand, owing to the constant scale of screen objects and consistent viewing angle. This also means zooming in and out should be simpler, and makes adjusting things like viewing angle a bit easier on the player.

## Party and Units
The player recruits units into a party, inspired by the traincar-and-tag system of Loopstructor. The party moves together; the player steers it.
- **Party cap: 7 units** (up to 10 with the Party Size upgrade). Each unit has its own HP and its own unique attack. The run ends when every unit has fallen.
- **Units die for the rest of the run** (Guardian Angel aside), but can be offered and recruited again.
- **Starting a run:** the player picks one tag from the full tag list (with descriptions). They start with a random unit that has that tag. No-win starts are acceptable: they cost little time and still teach what a tag can and can't do. If no unit in the party can deal damage, support units fall back on **Struggle** (a Pokémon nod): a weak, fixed-damage melee hit that announces itself on screen each time and never gains damage from levels, buffs or synergies.
- **Level-ups** offer new units and level-ups for units already in the party (picking a unit you already have levels it up, up to level 5). Once the party is full, only level-ups for existing units are offered. Ground items (the random drops) fill any choices that units can't. The level-up screen shows every tag the party has, with its count and tiers, beside the choices.
- **Rerolls:** 3 per run. Occult's first tier makes the first reroll of each level-up free (unused free rerolls aren't banked).
- **Formation:** the party turns to face its move direction, led by the first unit (the starting unit, or the next in line if it falls). Each unit walks to its own spot, pathing around walls: faster when far from it, easing in as it arrives, and trailing its spot slightly while the party marches, so rotations and reshuffles look like a crowd moving rather than a rigid shape.
- **Unit HP is set per unit**, in ways that make intuitive sense, with as much variety between units as balance allows.
- **Attack speed** is global and also governs the delay between individual shots of Ballistic units. Ballistic units additionally have a magazine and a reload delay when it empties, set per unit (Railgunner reloads slowly, Magic Gunslinger quickly).
- **Run stats:** each unit's damage, damage enabled through its enchantments, healing and kills show on the pause and end screens.
- **Capstones (planned):** reaching level 5 offers a choice between a unit's capstone upgrades, which can rename it, recolor it, add or remove tags (so it can reach other synergies) and change how it attacks. Example: Space Armyguy → Custodian Adept (gold, gains Divine) or Chaos Armyguy (black and red, gains Demolitionist, scattered shots). Units may also get their own per-level stat changes instead of the generic +30% damage / +20% HP.
- **Relics** (a more dynamic replacement for passives) will come later.
- **Formations:** where units stand. In the main menu's Formations screen the player builds formations on a grid of spots (four layouts: Honeycomb, a hex grid with a point forward; Staggered, the same hex grid turned so a flat row faces forward; Ranks, a square grid; Diamond, the square grid turned 45°). Each activated spot is numbered: unit 1 (the first in party order) stands at spot 1, and so on. Picking up a numbered spot lets you swap it with another number, move it, or remove it. A formation needs exactly as many spots as the max party size to be saved; formations saved before a Party Size upgrade fill the extra units into the nearest spots behind until edited. Names are optional. Two saved formations are assigned to in-game slots, switched with Y (Q or Tab on keyboard, or the formation button on screen). Later: unlockable special spots with limited counts that give their unit an effect.
- **Skip:** every level-up can be skipped (take nothing), so players are never forced to take a unit they don't want.

## Gold and the Shop
Enemies drop gold on their own chance, separate from item drops; piles of gold also fill level-up choices along with ground items once units run out. Gold is kept after every run and spent in the main menu's Shop on permanent upgrades (`data/shop.json`, from `docs/units/shop_details.csv`). Straight stat upgrades are cheap; build-shaping ones (Unit Choices, Party Size) are expensive. For now the economy is fast (about 10 full runs buys everything) so each run feels like a big step; a fuller release would slow it down. Any rank can be sold back for its full price, so no choice is a trap.

## Ending a Run
Reaching the level's time (10:00) offers a choice: finish, or keep going in endless mode, where enemies keep getting stronger and the same choice comes back every 5 minutes. Finishing sweeps the floor like a free Black Hole (every coin and XP gem), and every level-up still owed becomes a pile of gold, whatever the party looks like. There's no bonus: the reward for leaving properly is avoiding the defeat penalty. Dying or quitting keeps only 75% of the run's gold (closing the page mid-run counts as quitting), so leaving on your own terms is worth something.
- **Banish** (charges per run): on the level-up screen, remove an offered unit from the run; its slot gets a new offer.
- **Tag Banish / Tag Favor:** chosen before the run, after the starting tag. A banished tag's units aren't offered; a favored tag's units are offered twice as often. A unit with both tags stays available at the normal rate.
- **Enemy Strength / Enemy Spawns:** opt-in difficulty. Strength raises enemy HP and damage, and XP, gold and item drop rates with it.

Unit and tag source material lives in `docs/units/unit_details.csv` and `docs/units/tag_details.csv`. In those sheets, "Description" is flavor text shown in-game, "Ability (in-game)" is the player-facing summary, "Ability (technical)" is implementation notes only, and "Visual Style" describes the look (blank = designer's choice).

## Tags and Synergies
Every unit has (usually) two tags. A tag's buffs turn on at 2, 3 and 4 unique units with that tag in the party, and **all reached tiers stay active** (they stack).
- A buff that names its tag ("Arcane unit damage +40%") applies only to units with that tag: a "selfish" buff.
- A buff that doesn't name a tag applies to the whole party (Blazing and Poison both boosting DoT damage is intentional, to reward a heavy DoT focus).
- **Interdimensional** units are references to other media. Their tag's tiers are penalties (−10% damage, then −20% more, then −50% max HP) so they stay fun cameos without dominating normal play. Their looks should be instantly recognizable to fans without being copies of the original characters.

Tags should be visible to the player in the UI whenever relevant.

## Controls
I want to target both mobile and PC players. Mobile players should be able to interact with all UI elements and menus via the touchscreen, and drag on the screen anywhere to steer (steering follows finger movement). PC players can either play mouse+keyboard, interacting with UI/menus with the mouse and moving with either WASD or the arrow keys, or they can play with a controller, using a joystick to move and move between options on menus and UI elements. Joystick control in menus should be kept extremely simple; All menu items should be selected with basic up/down movement, chosen using the A button, with the B button available as a "back/cancel/exit" button. Left/Right movement in menus should be left purely for selecting a range of possibilities for a single menu item, and never to move between menu items. While I want to support mobile and pc, consider PC + controller (xbox controller layout when relevant) the "primary" control method.

## Stats
All enemies have HP, move speed, armor, size, and damage stats. HP should be scaled relatively low, to make combat feel "crunchy". For example, early game enemies should have 3 HP, and unit attacks should be scaled around that as a starting point. IE, fast attacks inflict 1 or maybe 2 damage, medium attacks inflict 2 to maybe 3, while slower, more powerful attacks start at 3-6.
All mathematical buffs stack additively (ie, two separate +10% damage buffs are equivalent to a single +20% damage buff).
