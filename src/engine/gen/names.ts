import type { Rng } from '../core/rng';

const FIRST = `James John Robert Michael William David Richard Joseph Thomas Charles Christopher Daniel Matthew Anthony Mark
Donald Steven Paul Andrew Joshua Kenneth Kevin Brian George Timothy Ronald Jason Edward Jeffrey Ryan Jacob Gary Nicholas
Eric Jonathan Stephen Larry Justin Scott Brandon Benjamin Samuel Gregory Alexander Patrick Frank Raymond Jack Dennis Jerry
Tyler Aaron Jose Adam Nathan Henry Zachary Douglas Peter Kyle Noah Ethan Jeremy Walter Christian Keith Roger Terry Austin
Sean Gerald Carl Harold Dylan Arthur Lawrence Jordan Jesse Bryan Billy Bruce Gabriel Joe Logan Alan Juan Albert Willie Elijah
Wayne Randy Vincent Mason Roy Ralph Bobby Russell Bradley Philip Eugene Louis Harry Cole Caleb Trey Darius Malik Jamal
Marcus Tre DeShawn Jalen Isaiah Xavier Terrell Andre Demarcus Tavon Kendrick Cedric Rashad Quentin Dante Jaylen Tyrell
Keenan Devonte Lamar Deion Marquise Omar Reggie Tavion Tyreek Cortez Emmanuel Jermaine Khalil Darnell Trevon Micah Amari
Bryce Garrett Hunter Colton Chase Brady Wyatt Grady Tucker Blake Dalton Brock Carson Landon Easton Ty Riley Cameron Devin
Myles Julian Josiah Isaac Levi Owen Luke Evan Gavin Chance Cody Travis Shane Dustin Wade Beau Rhett Silas Nolan Reid
Ahmad Kofi Tariq Idris Amir Rashid Yusuf Kwame Obi Chidi Emeka Luis Mateo Diego Carlos Miguel Rafael Andres Tomas Kai Koa
Manu Sione Tui Keoni Ezra Asa Abram Boaz Jericho Zeke Nico Dante Rocco Vince Enzo Marco Leon Felix Hugo Otis Rufus Moses`
  .split(/\s+/)
  .filter(Boolean);

const LAST = `Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Gonzalez Wilson Anderson
Thomas Taylor Moore Jackson Martin Lee Perez Thompson White Harris Sanchez Clark Ramirez Lewis Robinson Walker Young Allen
King Wright Scott Torres Nguyen Hill Flores Green Adams Nelson Baker Hall Rivera Campbell Mitchell Carter Roberts Gomez
Phillips Evans Turner Diaz Parker Cruz Edwards Collins Reyes Stewart Morris Morales Murphy Cook Rogers Gutierrez Ortiz
Morgan Cooper Peterson Bailey Reed Kelly Howard Ramos Kim Cox Ward Richardson Watson Brooks Chavez Wood James Bennett Gray
Mendoza Ruiz Hughes Price Alvarez Castillo Sanders Patel Myers Long Ross Foster Jimenez Powell Jenkins Perry Russell
Sullivan Bell Coleman Butler Henderson Barnes Gonzales Fisher Vasquez Simmons Romero Jordan Patterson Alexander Hamilton
Graham Reynolds Griffin Wallace Moreno West Cole Hayes Bryant Herrera Gibson Ellis Tran Medina Aguilar Stevens Murray Ford
Castro Marshall Owens Harrison Fernandez McDonald Woods Washington Kennedy Wells Vargas Henry Chen Freeman Webb Tucker Guzman
Burns Crawford Olson Simpson Porter Hunter Gordon Mendez Silva Shaw Snyder Mason Dixon Munoz Hunt Hicks Holmes Palmer Wagner
Black Robertson Boyd Rose Stone Salazar Fox Warren Mills Meyer Rice Schmidt Garza Daniels Ferguson Nichols Stephens Soto
Weaver Ryan Gardner Payne Grant Dunn Kelley Spencer Hawkins Arnold Pierce Hansen Peters Santos Hart Bradley Knight Elliott
Cunningham Duncan Armstrong Hudson Carroll Lane Riley Andrews Ray Berry Perkins Hoffman Johnston Matthews Pena Richards
Willis Carpenter Lawrence Sandoval Okafor Adeyemi Mensah Oduya Nwosu Tuilagi Faleolo Mahe Kealoha Pritchard Oyelaran Bledsoe
Thibodeaux Broussard Fontenot Landry Guidry Hebert Cormier Boudreaux Whitfield Holloway Merriweather Blackwell Strickland
McCoy McBride McKinney Battle Toliver Pettaway Goodwin Singletary Winslow Ashford Kingsley Redmond Lockett Barksdale Coffey`
  .split(/\s+/)
  .filter(Boolean);

const COLLEGE_A = `Northern Southern Eastern Western Central Coastal Upper Lower Great Plains Mountain Valley River Lake Gulf Prairie
Highland Pine Desert Bay Harbor Iron Granite Cedar Oak Summit Red Blue Golden Silver`
  .split(/\s+/)
  .filter(Boolean);
const COLLEGE_B = `State Tech A&M University College Institute Poly`.split(/\s+/);
const REGIONS = `Arden Calder Hollis Marrow Tessel Brandt Oakhurst Kestrel Wyndham Ravenna Solano Durand Ashby Carrow Linden
Mercer Halvard Quill Tamsin Verity Brookmere Fairhaven Stonebridge Glenrock Ridgeway Westvale Eastmoor Northgate Southport
Redfield Blackstone Whitewater Greenhill Bellmont Clearwater Deepwell Elmhurst Foxhollow Grayson`
  .split(/\s+/)
  .filter(Boolean);

export function randomName(rng: Rng): { first: string; last: string } {
  return { first: rng.pick(FIRST), last: rng.pick(LAST) };
}

export function randomCollege(rng: Rng): { name: string; small: boolean } {
  const small = rng.chance(0.18);
  if (small) return { name: `${rng.pick(REGIONS)} ${rng.pick(['College', 'Christian', 'Poly', 'Institute'])}`, small };
  const style = rng.int(0, 2);
  if (style === 0) return { name: `${rng.pick(COLLEGE_A)} ${rng.pick(REGIONS)}`, small };
  if (style === 1) return { name: `${rng.pick(REGIONS)} ${rng.pick(COLLEGE_B)}`, small };
  return { name: `U. of ${rng.pick(REGIONS)}`, small };
}

// --- Teams ---
const CITY_PRE = ['Port', 'New', 'Fort', 'Lake', 'Mount', 'East', 'West', 'North', 'South', 'Glen', 'Cape', 'Saint'];
const CITY_ROOT = `Calder Harlow Brennan Ashford Corrin Delmar Everly Fallon Garrow Halden Ivers Jessup Kessler Larkin Maddox
Norland Orrin Penrose Quarry Radley Selwyn Tavish Umber Vance Wexley Yarrow Zephyr Alder Brixton Crane Dover Easton Fenwick
Galloway Holt Irving Jarrow Keel Lorne Marlow Nash Oswin Pell Rook Sterling Thorne Upton Vail Wick`
  .split(/\s+/)
  .filter(Boolean);
const CITY_SUF = ['', '', '', 'ton', ' City', ' Falls', ' Harbor', ' Springs', 'ville', ' Bay', ' Heights', 'burg', 'port', ' Valley'];

const NICKNAMES = `Ironclads Gulls Stallions Comets Timberwolves Hornets Barons Mariners Grizzlies Outlaws Foxes Thunderhawks Sentinels
Wolverines Lumberjacks Anchors Blizzard Cyclones Rattlers Monarchs Stingrays Condors Bison Marauders Vipers Wildcats Pioneers
Riveters Dragons Admirals Knights Coyotes Phantoms Firebirds Moose Tritons Rangers Gators Lynx Harriers Mustangs Sabres
Wranglers Kodiaks Hammerheads Owls Sharks Tempest Aviators Minutemen Quakes Hogs Badgers Mammoths Juggernauts Specters`
  .split(/\s+/)
  .filter(Boolean);

// Real pro-football nicknames must never be generated.
export const REAL_NICKNAME_BLOCKLIST = new Set(
  `Cardinals Falcons Ravens Bills Panthers Bears Bengals Browns Cowboys Broncos Lions Packers Texans Colts Jaguars Chiefs
Raiders Chargers Rams Dolphins Vikings Patriots Saints Giants Jets Eagles Steelers 49ers Niners Seahawks Buccaneers Titans
Commanders Redskins Oilers`
    .split(/\s+/)
    .filter(Boolean),
);

export function teamIdentities(rng: Rng, n: number): { city: string; name: string; abbrev: string }[] {
  const nicks = rng.shuffle(NICKNAMES.filter((x) => !REAL_NICKNAME_BLOCKLIST.has(x)));
  const roots = rng.shuffle([...CITY_ROOT]);
  const out: { city: string; name: string; abbrev: string }[] = [];
  const abbrevs = new Set<string>();
  for (let i = 0; i < n; i++) {
    const root = roots[i % roots.length] as string;
    const style = rng.int(0, 3);
    let city: string;
    if (style === 0) city = `${rng.pick(CITY_PRE)} ${root}`;
    else city = `${root}${rng.pick(CITY_SUF)}`;
    const name = nicks[i % nicks.length] as string;
    let abbrev = city.replace(/[^A-Za-z ]/g, '').split(' ').map((w) => w[0]).join('').toUpperCase();
    if (abbrev.length < 2) abbrev = city.slice(0, 3).toUpperCase();
    if (abbrev.length === 2) abbrev += (city.split(' ').pop() ?? 'X')[1]?.toUpperCase() ?? 'X';
    abbrev = abbrev.slice(0, 3);
    let k = 0;
    while (abbrevs.has(abbrev)) abbrev = abbrev.slice(0, 2) + 'ABCDEFGHJKLMNPRSTVWXYZ'[k++];
    abbrevs.add(abbrev);
    out.push({ city, name, abbrev });
  }
  return out;
}

export function teamColors(rng: Rng): [string, string] {
  const h = rng.int(0, 359);
  const primary = `hsl(${h} ${rng.int(55, 85)}% ${rng.int(32, 48)}%)`;
  const h2 = (h + rng.pick([30, 150, 180, 200, 330])) % 360;
  const secondary = `hsl(${h2} ${rng.int(50, 90)}% ${rng.int(55, 75)}%)`;
  return [primary, secondary];
}

export function leagueName(rng: Rng): { name: string; champ: string } {
  const adj = rng.pick(['Continental', 'United', 'National Premier', 'American Gridiron', 'Federal', 'Pro', 'Grand']);
  const champ = rng.pick(['Ironcrown Classic', 'Championship Bowl', 'Grand Final', 'Title Game', 'Crown Bowl', 'Summit Bowl']);
  return { name: `${adj} Football League`, champ };
}
