import type { FarmTypeId } from '../../src/stardew/data/types';

/** Game install folder; override with env STARDEW_DIR. */
export const GAME_DIR = process.env.STARDEW_DIR ?? 'E:/SteamLibrary/steamapps/common/Stardew Valley';
/** Unpacked raw game content (gitignored). */
export const CONTENT_DIR = '.cache/content';
/** Downloaded helper tools (gitignored). */
export const TOOLS_DIR = '.cache/tools';

export const XNBHACK_VERSION = '1.1.2';
export const XNBHACK_URL = `https://github.com/Pathoschild/StardewXnbHack/releases/download/${XNBHACK_VERSION}/StardewXnbHack-${XNBHACK_VERSION}-for-Windows.zip`;

export const FARMS: { id: FarmTypeId; mapFile: string; label: string }[] = [
  { id: 'standard', mapFile: 'Farm', label: 'Standard' },
  { id: 'riverland', mapFile: 'Farm_Fishing', label: 'Riverland' },
  { id: 'forest', mapFile: 'Farm_Foraging', label: 'Forest' },
  { id: 'hilltop', mapFile: 'Farm_Mining', label: 'Hill-top' },
  { id: 'wilderness', mapFile: 'Farm_Combat', label: 'Wilderness' },
  { id: 'fourcorners', mapFile: 'Farm_FourCorners', label: 'Four Corners' },
  { id: 'beach', mapFile: 'Farm_Island', label: 'Beach' },
  { id: 'meadowlands', mapFile: 'Farm_Ranching', label: 'Meadowlands' },
];

/** StardewXnbHack loads SMAPI's toolkit DLLs; we borrow them from the SMAPI installer (not installing SMAPI). */
export const SMAPI_URL = 'https://github.com/Pathoschild/SMAPI/releases/download/4.5.2/SMAPI-4.5.2-installer.zip';
