## Core Design Principles
My biggest priority is to develop a highly-configurable "skeleton" of a Vampire Survivors-style bullet heaven game. Ultimately, all content, including weapons, passives, powerups, levels, and characters, will be created through .json definitions and simple filetypes where appropriate (ie, bitmap images for maps, small .wav/.ogg files for sound effects and music). As such, all content you will be asked to design is primarily a practice in ensuring the capabilities of the .json and core engine meet the needs of other designers, rather than the content itself being the goal. All .json properties and keys should be named to clearly communicate their behavior, and "hidden" behavior (ie, adding entirely new properties by hand) should be avoided whenever possible.
If a particular mechanic or design feature isn't laid out here, assume that it will just follow common genre tropes. IE, I don't specify levelup mechanics anywhere below; Just assume the genre cliches apply, and make it so that all enemies drop XP, the XP groups up into bigger bunches when near other XP, that the XP is picked up when the player is near, and that gaining levels prompts the player to choose from a pool of randomly selected items or upgrades to items they already have.

## Visual Design
The visual design should be minimalistic, clean, and easy to parse. Use of colors should be extremely intentional. Extremely bright, contrasting colors should only be used when player attention is absolutely required to be on that part of the screen (ie, player model flashing red when damaged, but not flashing red just when using weapons that would arguably cause that visual effect). The exact visual language will develop in further detail as we iterate, but colors should generally take on rather precise meaning in most cases.
Use okHSV/okHSL colorspaces and hue cycling for most color choices, to ensure hue is decoupled from perceptual brightness. This allows for easier intentional use of both brightness and hue to have different functional meanings in-game, while still being intuitive.
The camera should render the game orthographically. This adds to the feeling of consistency and makes things easier to understand, owing to the constant scale of screen objects and consistent viewing angle. This also means zooming in and out should be simpler, and makes adjusting things like viewing angle a bit easier on the player.

## Overall Game Systems
Weapons and passives will utilize the same .json schema; The distinction is ultimately to impose interesting limits on player choices. While early versions will take the simple "Weapons are for actively harming enemies, passives are for simple buffs" approach, later iteration may revisit these categories entirely, with different max counts per category or other unique interactions. As a result, technically, weapons could be made that have simple passive effects and no active projectiles/attacks, and passives could be made that regularly fire off attacks. In practice, early equipment will just occasionally offer hybrid effects. Active weapons that also provide stat buffs that apply to all weapons, passives that add a series of buffs and then have an infrequent unique attack, etc.
Consumable items will use this same schema as well. The only distinction will be that they have a chance of dropping from destructible items, rather than being made available at levelup.
Each weapon/passive will be able to gain levels. Each level will power up the weapon/passive in pre-defined ways. There can be multiple upgrade choices available. For example, if there is a sword item, it can have two upgrade choices available at level 2: Claymore and Rapier. Claymore increases area, increases damage, and decreases attack speed. Rapier increases attack speed, and replaces the hitbox with one that thrusts toward the nearest enemy instead of slashing them. These two upgrades populate the upgrade/item pool separately. Once you choose one, the other becomes unavailable. Each split upgrade path has its own later upgrades as well, so that every weapon can be upgraded to a variety of final forms.
Every item and projectile entity will have a set of associated tags. These should be visible to the player in the UI whenever relevant. They'll be the primary means of applying synergies, identifying compatible buffs, and more. For example, the Projectile Count stat (detailed later) will only add additional projectiles to entities ultimately spawned from the player (even if multiple steps removed) and tagged with [Projectile]. This way, something like a [Summon] won't spawn an additional time just because Projectile Count has a +1 buff.

## Controls
I want to target both mobile and PC players. Mobile players should be able to interact with all UI elements and menus via the touchscreen, and drag on the screen anywhere to create a virtual joystick to move their character with. PC players can either play mouse+keyboard, interacting with UI/menus with the mouse and moving their character with either WASD or the arrow keys, or they can play with a controller, using a joystick to move their character and move between options on menus and UI elements. Joystick control in menus should be kept extremely simple; All menu items should be selected with basic up/down movement, chosen using the A button, with the B button available as a "back/cancel/exit" button. Left/Right movement in menus should be left purely for selecting a range of possibilities for a single menu item, and never to move between menu items. While I want to support mobile and pc, consider PC + controller (xbox controller layout when relevant) the "primary" control method.

## Stats
All enemies will have HP, move speed, armor, size, and damage stats. HP should be scaled relatively low, to make combat feel "crunchy". For example, early game enemies should have 3 HP, and most player weapons should be scaled around that as a starting point. IE, fast weapons inflict 1 or maybe 2 damage, medium weapons inflict 2 to maybe 3, while slower, more powerful weapons start at 3-6.
Player stats will be a bit more varied, owing to the weapon system. Assume all stats are simple and additive unless specifed otherwise. To start, these will be:

HP (Default 10, for "crunch")
Regen (in hp/minute)
Defense
Move Speed
Attack Speed
Damage (Increases base damage of weapons with [Damage] tag)
Splash (Increases area of attacks with [Splash] tag, like explosives)
Swing (Increases area of attacks with [Swing] tag, like melee)
Projectile Count (Adds an additional projectile to any player-spawned entities tagged with [Projectile])
Projectile Speed (Increases move speed of any player-spawned entities tagged with [Projectile])

This will likely expand or get modified heavily. All mathematical buffs should be stacked additively (ie, two separate +10% damage buffs are equivalent to a single +20% damage buff).

## First Batch of Weapons
All weapons detailed below are simple descriptions; Balance them and apply stats in whatever way sounds right for now.

### Excalibur
A simple straightsword. Regularly swings in a medium arc at closest enemy. Medium speed. All-rounder.
Level 2 upgrade adds damage.
Level 3 upgrade: Choose between Zweihander and Cutlass
#### Zweihander
A big, heavy, slow sword, wielded with both hands. Swings in a larger, wider arc, dealing more damage. Attacks much more slowly.
Level 4 upgrade adds more damage.
Level 5 upgrade adds more damage and a larger, wider arc.
Level 6 upgrade: Choose between Meteoric Titanblade and Eruption
##### Meteoric Titanblade
Bigger, slower, and even more damaging.
Level 7 upgrade adds even more damage and a larger, wider arc.
Level 8 upgrade adds even more damage and a larger, wider arc.
##### Eruption
When swinging, inflicts a lingering magma-based attack beyond the reach of the blade.
Level 7 upgrade increases damage and magma linger duration.
Level 8 upgrade increases attack speed and magma linger duration.
#### Cutlass
A lightweight slashing sword. Cuts much faster than Excalibur. Slightly shorter arc, of equal width.
Level 4 adds more damage.
Level 5 adds more damage and slightly increases attack speed.
Level 6 upgrade: Choose between Katana and Kris Knife
##### Katana
When no enemies are nearby, the attack stops. If the attack stops for at least 3 seconds, the sword glows and inflicts x5 damage on the next attack. Slightly delay on the first attack when "charged" (to make it slightly easier to catch multiple enemies with it)
Level 7 upgrade increases damage.
Level 8 upgrade increases damage.
##### Kris Knife
Vastly increased attack speed. Thrusts toward the nearest enemy instead of arcing. Loses [Swing].
Level 7 upgrade increases damage and attack speed.
Level 8 upgrade increases damage and attack speed.

All other weapons in this batch will follow the same structure: Level 1 & 2 increase stats, level 3 is a path split, levels 4 & 5 increase stats geared toward that path, level 6 is another path split, then levels 7 & 8 increase more stats geared toward that specific path.

### Longbow
A simple longbow. Fires arrows at the highest HP enemy.
First split is Crossbow and Shortbow
#### Crossbow
Slightly decreased attack speed. Increased damage. Ignores defense.
Splits into Javelin and Autoloader
##### Javelin
Increased damage. Pierces 2 enemies. Upgrades add damage and additional enemy pierces.
##### Autoloader
Increased attack speed. Repeated hits on the same enemy increase damage.
#### Shortbow
Increased attack speed. Changes targeting to nearest enemy.
Splits into Blowgun and Throwing Knives
##### Blowgun
Changes targeting to highest HP enemy not already inflicted with poison. Hits inflict a poison effect, dealing damage over time, slowing the enemy, and decreasing defense. Upgrades increase amount of damage over time.
##### Throwing Knives
Throws 3 knives, targeting the 3 closest enemies. Upgrades add additional knives and attack speed.

### Smite
Lightning strikes 5 random enemies. Upgrades add additional hits.
First split is Soul Burst and Soul Beam
#### Soul Burst
Fires an exploding projectile at the nearest enemy. Upgrades increase splash size and damage.
Splits into Fireball and Mass Drain
##### Fireball
Increases splash size, adds a burning damage over time effect.
##### Mass Drain
Decreases splash size, adds a % chance to heal caster for each enemy hit.
#### Soul Beam
A beam fires at the highest HP enemy. Pierces 2 enemies. May not reach targeted enemy if multiple enemies are in the way.
Splits into Disintegrate and Worldsplitter.
##### Disintegrate
Heavily increased damage. Decreased attack speed. No longer hits any enemies other than the target, but as a result, always hits the target even if enemies are in the way.
##### Worldsplitter
Beam now lasts a set duration when fired. Initially fires to the side of targeted enemy, then sweeps over to the other side of it. Decreased attack speed.

### Doppelganger
Summons a twin of the player character. Copies all effective stats, but no weapons or passives. Walks toward the nearest enemy, inflicting damage when taking damage. When it dies, respawns on player after a delay.
First split is Titan and Will'O'Wisp
#### Titan
Summon becomes larger and gains more HP. Enemies within a certain range will move toward the summon instead of the player.
Splits into Nephilim and Golem
##### Nephilim
Summon gains a powerful sweeping melee attack.
##### Golem
Summon gains defense and increased enemy aggression range.
#### Will'O'Wisp
Summon begins tracking player instead. No longer inflicts damage. Periodically flashes, granting random increased stats to the player, and occasionally healing them. Can still take damage and die.
Splits into Imp and Guardian Angel
##### Imp
Summon gains a projectile attack, targeting the nearest enemy. Only offensive stat buffs can now occur. Healing is rarer.
##### Guardian Angel
Only defensive stat buffs can now occur. Healing is more frequent. If player goes below 20% hp, Guardian Angel dies and restores 50% of the player's max HP. Cooldown of 2 minutes on this ability.

## First Batch of Passives
All passives will have 8 levels. Most will be a simple added stat each level. Some will have different effects each level, for balance reasons.

### Mirror
+1 Projectile Count. Also gains +1 Projectile at levels 4 and 8. Otherwise, each level gains increased projectile speed.

### Steroids
Increased damage.

### Nitrous Canister
Adds attack speed and move speed, alternating each level.

### Rosary
Adds HP regen and defense, alternating each level.

### Gunpowder
Adds splash.

### Art of War
Adds swing.