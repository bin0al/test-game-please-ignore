// Every recruitable unit, in the order of docs/units/unit_details.csv.
import alchemist from './alchemist.js';
import zoroastrianist from './zoroastrianist.js';
import esotericist from './esotericist.js';
import neoplatonist from './neoplatonist.js';
import kabbalist from './kabbalist.js';
import deathCultist from './deathCultist.js';
import whiteMage from './whiteMage.js';
import combatMedic from './combatMedic.js';
import guardianAngel from './guardianAngel.js';
import homeopath from './homeopath.js';
import redPlumber from './redPlumber.js';
import spaceBountyHunter from './spaceBountyHunter.js';
import gloriousSunface from './gloriousSunface.js';
import spaceArmyguy from './spaceArmyguy.js';
import meteorMage from './meteorMage.js';
import firecaller from './firecaller.js';
import stormSummoner from './stormSummoner.js';
import shatterer from './shatterer.js';
import frostcaller from './frostcaller.js';
import paralyzer from './paralyzer.js';
import wildMage from './wildMage.js';
import wrathfulSmiter from './wrathfulSmiter.js';
import railgunner from './railgunner.js';
import boltcaller from './boltcaller.js';
import warMage from './warMage.js';
import magicGunslinger from './magicGunslinger.js';
import fusilladier from './fusilladier.js';
import gasArtillerist from './gasArtillerist.js';
import shaman from './shaman.js';
import blowgunner from './blowgunner.js';
import assassinsChemist from './assassinsChemist.js';

export const UNITS = [
  alchemist, zoroastrianist, esotericist, neoplatonist, kabbalist, deathCultist,
  whiteMage, combatMedic, guardianAngel, homeopath,
  redPlumber, spaceBountyHunter, gloriousSunface, spaceArmyguy,
  meteorMage, firecaller, stormSummoner, shatterer, frostcaller, paralyzer,
  wildMage, wrathfulSmiter, railgunner, boltcaller,
  warMage, magicGunslinger, fusilladier, gasArtillerist,
  shaman, blowgunner, assassinsChemist,
];
export const UNIT_BY_ID = Object.fromEntries(UNITS.map(u => [u.id, u]));
