/** Ukrainian UI text. Item names stay English (game data). */
import type { Catalog, FarmTypeId, Season } from '../stardew/data/types';
import type { AoeKind } from '../stardew/render/aoeStyle';
import type { RejectReason } from '../stardew/rules/check';
import type { Warning } from '../stardew/rules/warnings';

export const FARMS: FarmTypeId[] = ['standard', 'riverland', 'forest', 'hilltop', 'wilderness', 'fourcorners', 'beach', 'meadowlands'];
export const SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter'];

export const FARM_NAMES: Record<FarmTypeId, string> = {
  standard: 'Стандартна ферма', riverland: 'Річкова ферма', forest: 'Лісова ферма', hilltop: 'Ферма на пагорбі',
  wilderness: 'Дика ферма', fourcorners: 'Ферма «Чотири кути»', beach: 'Пляжна ферма', meadowlands: 'Лугова ферма',
};

export const ZONE_NAMES: Record<AoeKind, string> = { water: 'Полив', scarecrow: 'Опудала', bees: 'Вулики', junimo: 'Хатини джунімо' };

export const SEASON_NAMES: Record<Season, string> = { spring: 'Весна', summer: 'Літо', fall: 'Осінь', winter: 'Зима' };

const CATEGORY_NAMES: Record<string, string> = {
  'Magical Buildings': 'Магічні будівлі', Buildings: 'Будівлі', Decor: 'Декор', Scarecrows: 'Опудала', Machines: 'Машини',
  Storage: 'Скрині', Lighting: 'Освітлення', Grass: 'Трава', Sprinklers: 'Розбризкувачі', Flooring: 'Доріжки',
  Fences: 'Паркани', Farming: 'Ґрунт', Crops: 'Культури', 'Fruit Trees': 'Фруктові дерева', Trees: 'Дерева',
  Bushes: 'Кущі', Furniture: 'Меблі',
};
export const categoryName = (c: string): string => CATEGORY_NAMES[c] ?? c;

export const T = {
  loading: 'Завантаження…',
  updateAvailable: 'Доступна нова версія',
  updateNow: 'Оновити',
  loadFailed: 'Не вдалося завантажити дані гри.',
  farm: 'Ферма',
  season: 'Сезон',
  undo: 'Скасувати',
  redo: 'Повторити',
  plans: 'План',
  newPlan: 'Новий план',
  allAoe: 'Зони дії',
  zonesAll: 'Усі',
  zonesNone: 'Сховати',
  legend: 'Легенда зон',
  legendDry: 'Не полито',
  legendCrows: 'Без опудала',
  grid: 'Сітка',
  rotate: 'Повернути',
  rotateHint: 'Повернути (R)',
  rotatable: 'Можна повертати',
  pick: 'Піпетка',
  pickHint: 'Піпетка: торкніться предмета на карті, щоб взяти його (I)',
  pickNothing: 'Тут немає предмета, який можна взяти',
  selectedCount: (n: number) => `Вибрано: ${n}`,
  counter: 'Підрахунок',
  counterEmpty: 'Поки нічого не поставлено',
  warnings: 'Попередження',
  warningsEmpty: 'Усе гаразд',
  tools: 'Інструменти',
  select: 'Вибір',
  erase: 'Гумка',
  rect: 'Прямокутник',
  rectHint: 'Прямокутник: рамка або заливка',
  rectVariant: 'Варіант прямокутника',
  rectOutline: 'Рамка',
  rectFill: 'Заливка',
  pan: 'Рух мапи',
  remove: 'Видалити',
  catalog: 'Каталог',
  search: 'Пошук',
  searchPlaceholder: 'Пошук…',
  all: 'Усі',
  favourites: 'Закріплені',
  stripEmpty: 'Закріпіть предмети з каталогу ★',
  unpin: 'Відкріпити',
  moveLeft: 'Ліворуч',
  moveRight: 'Праворуч',
  itemMenu: (name: string) => `${name}: дії`,
  pinItem: (name: string) => `${name}: закріпити`,
  nothingFound: 'Нічого не знайдено',
  close: 'Закрити',
  cancel: 'Скасувати',
  zoomIn: 'Збільшити',
  zoomOut: 'Зменшити',
  fit: 'Уся ферма',
  minimap: 'Мінімапа',
  newPlanFor: (farm: string) => `Новий план для «${farm}»?`,
  newPlanHint: 'Почнеться новий план лише з початковими будівлями ферми. Поточний план залишиться у списку.',
  myPlans: 'Мої плани',
  plansEmpty: 'Збережених планів ще немає',
  current: 'Відкрито',
  open: 'Відкрити',
  rename: 'Перейменувати',
  duplicate: 'Дублювати',
  delete: 'Видалити',
  exportFile: 'Зберегти файл',
  importFile: 'Відкрити файл…',
  shareLink: 'Копіювати посилання',
  create: 'Створити',
  save: 'Зберегти',
  planName: 'Назва плану',
  newPlanFarm: 'Ферма для нового плану',
  deletePlan: (name: string) => `Видалити план «${name}»?`,
  deleteHint: 'Це неможливо скасувати.',
  copyName: (name: string) => `${name} (копія)`,
  linkCopied: 'Посилання скопійовано',
  share: 'Поділитися',
  savePng: 'Зберегти картинку ферми (PNG)',
  pngGrid: 'Із сіткою',
  pngSaving: 'Готую картинку…',
  pngSaved: 'Картинку збережено',
  pngFailed: 'Не вдалося зробити картинку',
  linkManual: 'Скопіюйте посилання вручну:',
  linkFailed: 'Не вдалося створити посилання.',
  justNow: 'щойно',
  openFailed: 'Не вдалося відкрити план.',
  importFailed: 'Не вдалося відкрити план.',
  importBroken: 'Файл або посилання пошкоджені чи це не план.',
  linkBroken: 'Посилання пошкоджене.',
  importVersion: (v: string) => `План має версію ${v}, яку ця програма не підтримує.`,
  importDropped: (ids: string) => `План відкрито, але ці предмети невідомі й пропущені: ${ids}`,
  imported: (name: string) => `План «${name}» відкрито як новий.`,
  dismiss: 'Закрити повідомлення',
  defaultName: (farm: string) => `План: ${farm}`,
  saveFailed: 'Не вдалося зберегти план — збережіть його файлом.',
  saveAsFile: 'Зберегти файлом',
  storageReadFailed: 'Не вдалося прочитати збережені плани. Зміни можуть не зберегтися — зберігайте план файлом.',
  unsavedTitle: 'План не збережено',
  unsavedHint: 'Поточний план не вдалося зберегти в пам’яті пристрою. Якщо перейти далі, зміни буде втрачено.',
  goAnyway: 'Все одно перейти',
  actionFailed: 'Не вдалося виконати дію. Спробуйте ще раз.',
  linkLong: 'Посилання дуже довге, його може не прийняти месенджер. Краще збережіть план файлом.',
};

/** Short reason shown when a tap or stroke placed nothing (forbidden tiles also flash red). */
export const REJECT_TEXT: Record<RejectReason, string> = {
  moveOnly: 'Цю будівлю можна лише перемістити',
  outOfBounds: 'За межами ферми',
  water: 'Тут вода',
  needsWater: 'Потрібна вода поруч',
  mapObstacle: 'Тут перешкода',
  noFurnitureHere: 'Тут не можна ставити меблі',
  noSprinklersHere: 'Тут не можна ставити розбризкувачі',
  notBuildable: 'Тут не можна будувати',
  notDiggable: 'Цю землю не можна скопати',
  needsHoeDirt: 'Потрібен скопаний ґрунт',
  needsTree: 'Потрібне дерево',
  cannotPlantHere: 'Тут не можна садити',
  tooCloseToTree: 'Занадто близько до іншого дерева',
  growthBlocked: 'Не виросте: потрібно вільне місце навколо',
  occupied: 'Місце зайняте',
  noPathToExit: 'Немає проходу від дверей до виходу з ферми',
};

function nameOf(catalog: Catalog, itemId: string): string {
  return catalog.items.find((i) => i.id === itemId)?.name ?? itemId;
}

/** One short line per warning; `name` is the placement's item name. */
export function warningText(w: Warning, catalog: Catalog, itemIdOf: (uid: string) => string | undefined): string {
  if (w.kind === 'onePerFarm') {
    const item = catalog.items.find((i) => i.id === w.itemId);
    const max = typeof item?.meta?.maxPerFarm === 'number' ? item.meta.maxPerFarm : 1;
    return `${item?.name ?? w.itemId}: забагато (${w.uids.length}, максимум ${max})`;
  }
  if (w.kind === 'trellisNoPath') {
    const id = itemIdOf(w.uids[0]);
    const name = id ? nameOf(catalog, id) : '?';
    return w.uids.length === 1
      ? `${name}: культура на опорі без проходу — не зібрати врожай`
      : `${name} та ще ${w.uids.length - 1}: культури на опорі без проходу — не зібрати врожай`;
  }
  const id = itemIdOf(w.uid);
  const name = id ? nameOf(catalog, id) : '?';
  switch (w.kind) {
    case 'fruitTreeBlocked': return `${name}: не росте — потрібно вільно 3×3 навколо`;
    case 'treeGrowthBlocked': return `${name}: не виросте — заважає сусіднє дерево`;
    case 'doorBlocked': return w.door === 'human' ? `${name}: вхід заблоковано` : `${name}: дверцята для тварин заблоковано`;
  }
}
