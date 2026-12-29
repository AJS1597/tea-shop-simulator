import type { IngredientId, ItemType, PackId, PrepKind, UpgradeId } from '../game/types';

export function money(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}$${whole}.${frac}`;
}

export function signedMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '+';
  return `${sign}${money(Math.abs(cents))}`;
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

export function orderList(ids: number[]): string {
  if (ids.length === 1) return `order ${ids[0]}`;
  return `orders ${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`;
}

export const TASTE_WORDS = ['None', 'A hint', 'A little', 'Some', 'A lot', 'Very'] as const;

export function wordForPoints(points: number): string {
  return TASTE_WORDS[Math.max(0, Math.min(TASTE_WORDS.length - 1, Math.round(points)))];
}

export function goalLine(tea: number, retail: number): string {
  const parts: string[] = [];
  if (tea > 0) parts.push(`${tea} ${plural(tea, 'tea order', 'tea orders')}`);
  if (retail > 0) parts.push(`${retail} ${plural(retail, 'tea bag sale', 'tea bag sales')}`);
  if (parts.length === 0) return '';
  return `Goal: ${parts.join(' and ')} · +$25`;
}

export const copy = {
  title: 'Tea Shop Simulator',
  titleTagline: 'Brew tea. Serve guests. Grow your shop.',
  savingUnavailable: 'Saving is not available. Progress lasts this session.',
  saved: 'Saved',

  tasteNames: ['Calming', 'Energizing', 'Sweetness', 'Zing'] as const,

  ingredientNames: {
    green: 'Green Tea Leaf',
    chamomile: 'Chamomile',
    lemon: 'Lemon',
    ginger: 'Ginger Root',
    peppermint: 'Peppermint',
    cinnamon: 'Cinnamon Bark',
    black: 'Black Tea Leaf',
    vanilla: 'Vanilla Pod',
  } as Record<IngredientId, string>,

  packNames: {
    gentle: 'Gentle Green',
    cozy: 'Cozy Chamomile',
    lively: 'Lively Lemon',
    zingy: 'Zingy Ginger',
    cool: 'Cool Mint',
    sweet: 'Sweet Cinnamon',
    morning: 'Morning Black',
    vanillaCalm: 'Vanilla Calm',
  } as Record<PackId, string>,

  stationNames: {
    chop: 'Chopping Board',
    grind: 'Mortar & Pestle',
    press: 'Lemon Press',
  } as Record<PrepKind, string>,

  prepVerbs: {
    chop: 'Chop',
    grind: 'Grind',
    press: 'Press',
  } as Record<PrepKind, string>,

  prepTitles: {
    chop: 'Chop',
    grind: 'Grind',
    press: 'Press',
  } as Record<PrepKind, string>,

  itemNames: {
    cashier: 'Cashier',
    teabar: 'Tea Bar',
    chopping: 'Chopping Board',
    grinder: 'Mortar & Pestle',
    press: 'Lemon Press',
    shelf: 'Retail Shelf',
    storage: 'Storage Crate',
    table: 'Table',
    chair: 'Chair',
    couch: 'Couch',
    booth: 'Booth',
    growplot: 'Grow Plot',
    plant: 'Potted Plant',
    rug: 'Rug',
    vase: 'Vase',
    lamp: 'Floor Lamp',
    teaset: 'Tea Set Display',
    folding: 'Folding Screen',
    sideboard: 'Tea Sideboard',
    bookshelf: 'Bookcase',
    bench: 'Window Bench',
    clock: 'Floor Clock',
    pouf: 'Floor Cushion',
    autoorder: 'Auto-Order Terminal',
    stockbot: 'Stock Bot Dock',
    preprobot: 'Prep Robot',
    serverbot: 'Server Bot Dock',
    gardenbot: 'Garden Bot Dock',
  } as Record<ItemType, string>,

  itemUses: {
    cashier: 'Takes orders and payment.',
    teabar: 'Mix and brew tea here.',
    chopping: 'Chops leaves and flowers.',
    grinder: 'Grinds roots, bark, and pods.',
    press: 'Presses lemons.',
    shelf: 'Holds tea bag packs for sale.',
    storage: 'Holds raw ingredients and supplies.',
    table: 'Chairs beside it make seats.',
    chair: 'Sits beside a Table to make a seat.',
    couch: 'Seats two customers.',
    booth: 'Seats four customers.',
    growplot: 'Grows one crop at a time.',
    plant: 'Customers wait a little longer.',
    rug: 'Customers wait a little longer.',
    vase: 'Customers wait a little longer.',
    lamp: 'Customers wait a little longer.',
    teaset: 'Customers wait a little longer.',
    folding: 'Customers wait a little longer.',
    sideboard: 'Customers wait a little longer.',
    bookshelf: 'Customers wait a little longer.',
    bench: 'Customers wait a little longer.',
    clock: 'Customers wait a little longer.',
    pouf: 'Customers wait a little longer.',
    autoorder: 'Orders supplies automatically.',
    stockbot: 'Unpacks boxed orders and restocks shelves.',
    preprobot: 'Prepares ingredients for auto orders.',
    serverbot: 'Brings tea to seated customers.',
    gardenbot: 'Plants, waters, fertilizes, and harvests.',
  } as Record<ItemType, string>,

  upgradeNames: {
    backroomDeed: 'Backroom Deed',
    wateringCan: 'Watering Can',
    cozyCushions: 'Cozy Cushions',
    steadyHands: 'Steady Hands',
    shopExpansion: 'Shop Expansion',
    servingTray: 'Serving Tray',
    windowSign: 'Window Sign',
    richCompost: 'Rich Compost',
    autoBrewer: 'Auto-Brewer',
    autoCashier: 'Auto-Cashier',
  } as Record<UpgradeId, string>,

  upgradeSections: {
    shop: 'Shop',
    backroom: 'Backroom',
    automation: 'Automation',
  },

  upgradeEffects: {
    backroomDeed: 'Opens the backroom and the Tap behind the shop.',
    wateringCan: 'Lets you water Grow Plots. Refill it at the Tap.',
    cozyCushions: 'Customers wait a little longer in seats.',
    steadyHands: 'Widens the timing zones in prep mini-games.',
    shopExpansion: 'Opens three more columns on the east side of the shop.',
    servingTray: 'Lets you carry two cups at once.',
    windowSign: 'Adds more customers each day.',
    richCompost: 'Fertilizer adds one more portion to each harvest.',
    autoBrewer: 'Installs on one Tea Bar. Brews auto orders by itself.',
    autoCashier: 'Installs on one Cashier. Takes orders and payment by itself.',
  } as Record<UpgradeId, string>,

  upgradeTooltips: {
    backroomDeed: 'Needs level 2.',
    wateringCan: 'Needs the Backroom Deed. Refill at the Tap in the backroom.',
    cozyCushions: 'Needs level 3.',
    steadyHands: 'Needs level 4.',
    shopExpansion: 'Needs level 5.',
    servingTray: 'Needs level 5.',
    windowSign: 'Needs level 6.',
    richCompost: 'Needs level 6.',
    autoBrewer: 'Needs level 8 and a Tea Bar.',
    autoCashier: 'Needs level 9, the Auto-Brewer, the Prep Robot, the Server Bot, and a Cashier.',
  } as Record<UpgradeId, string>,

  levelUnlocks: {
    2: ['Lemon', 'Lemon Press', 'Lively Lemon pack', 'Backroom Deed', 'Watering Can', 'Grow Plots and seeds', 'Couch', 'Vase'],
    3: ['Ginger Root', 'Mortar & Pestle', 'Zingy Ginger pack', 'Cozy Cushions', 'Floor Lamp'],
    4: ['Peppermint', 'Cinnamon Bark', 'Cool Mint pack', 'Sweet Cinnamon pack', 'Booth', 'Steady Hands'],
    5: ['Black Tea Leaf', 'Morning Black pack', 'Shop Expansion', 'Serving Tray'],
    6: ['Vanilla Pod', 'Vanilla Calm pack', 'Auto-Order Terminal', 'Stock Bot Dock', 'Rich Compost', 'Window Sign'],
    7: ['Prep Robot'],
    8: ['Auto-Brewer', 'Server Bot Dock'],
    9: ['Auto-Cashier', 'Garden Bot Dock'],
    10: ['Tea Set Display', 'Folding Screen', 'Free play'],
  } as Record<number, string[]>,

  levelTooltips: {
    6: 'The Auto-Order Terminal buys supplies on a schedule while the shop is open.',
    7: 'The Prep Robot prepares ingredients for orders taken by the Auto-Cashier.',
    8: 'The Auto-Brewer installs on a Tea Bar. The Server Bot brings robot-brewed tea to tables.',
    9: 'The Auto-Cashier takes orders and payment by itself. The Garden Bot tends plots in the backroom.',
  } as Record<number, string>,

  // -------------------------------------------------------------------------
  // Shared controls
  // -------------------------------------------------------------------------

  btn: {
    done: 'Done',
    back: 'Back',
    close: 'Close',
    keep: 'Keep',
    clear: 'Clear',
    hint: 'Hint',
    cancel: 'Cancel',
    continue: 'Continue',
    credits: 'Credits',
    resume: 'Resume',
    startOver: 'Start over',
    keepShop: 'Keep shop',
    buy: (price: string) => `Buy for ${price}`,
    sellFor: (price: string) => `Sell for ${price}`,
    startNextDay: 'Start next day',
  },

  titleMenu: {
    heading: 'Tea Shop Simulator',
    continue: 'Continue',
    newShop: 'New shop',
    howToPlay: 'How to play',
    settings: 'Settings',
    credits: 'Credits',
    confirm: 'Start over? This erases your saved shop.',
  },

  pause: {
    heading: 'Paused',
    howToPlay: 'How to play',
    upgrades: 'Upgrades',
    onlineStore: 'Online Store',
    settings: 'Settings',
    quit: 'Save and quit to title',
    quitTip: 'Progress since this morning is lost if you quit during a day.',
  },

  howTo: {
    heading: 'How to play',
    done: 'Done',
    topics: [
      { id: 'controls', label: 'Controls' },
      { id: 'serve', label: 'Serve tea' },
      { id: 'pay', label: 'Pay' },
      { id: 'packs', label: 'Tea bag packs' },
      { id: 'build', label: 'Build and stock' },
      { id: 'grow', label: 'Grow' },
      { id: 'automate', label: 'Automate' },
      { id: 'taste', label: 'Taste Guide' },
    ],
    topicHeading: {
      controls: 'Controls',
      serve: 'Serve tea',
      pay: 'Pay',
      packs: 'Tea bag packs',
      build: 'Build and stock',
      grow: 'Grow',
      automate: 'Automate',
      taste: 'Taste Guide',
    } as Record<string, string>,
    steps: {
      controls: [
        'Walk with W, A, S, and D. Look with the mouse.',
        'Press E or left-click to act on the object at the crosshair.',
        'Press B for the Shop Planner, O for the Online Store, and U for Upgrades.',
        'Press R to rotate an item and 1, 2, or 3 to pick an order.',
        'Press Esc to step back, cancel, or pause.',
      ],
      serve: [
        'Take the order and payment at the Cashier.',
        'Take ingredients from the Storage Crate.',
        'Prepare them at the Chopping Board, Mortar & Pestle, or Lemon Press.',
        'Add prepared ingredients to the bowl at the Tea Bar, then brew.',
        'Serve the tea to the seated customer with a matching order number.',
      ],
      pay: [
        'Aim at the Cashier and press E or click to start the sale.',
        'Scan each item on the counter: aim at it and press E or click. The register shows the price.',
        'Card: click the card the customer holds out to tap it.',
        'Cash: click the bill the customer holds out. The drawer opens.',
        'Read the change on the register, then click coins and bills in the drawer to make it. Click the dish to take change back. Press Esc to cancel.',
      ],
      packs: [
        'Buy tea bag packs in cases of 6 at the Online Store.',
        'Open delivery boxes at the door to add them to stock.',
        'Open a Retail Shelf and set the pack counts.',
        'Shoppers pick packs and bring them to the Cashier.',
        'Take payment like any other sale.',
      ],
      build: [
        'Press B to open the Shop Planner.',
        'Pick a catalog row and click the grid to place it.',
        'Press R to rotate. Right-click or Esc cancels.',
        'Click a placed item to move it. Switch to Sell to delete it for half price.',
        'Keep a clear path from the front door to every station and seat.',
      ],
      grow: [
        'Buy the Backroom Deed and a Watering Can in Upgrades.',
        'Place Grow Plots in the backroom and pick a seed at an empty plot.',
        'Water each planted plot once a day.',
        'Fertilize a growing crop for a bigger harvest.',
        'Harvest ripe plots into stock. Refill the can at the Tap.',
      ],
      automate: [
        'Reach level 6 to unlock the Auto-Order Terminal and Stock Bot Dock.',
        'Add the Prep Robot beside a Tea Bar.',
        'Install the Auto-Brewer on that Tea Bar and place the Server Bot Dock.',
        'Install the Auto-Cashier on a Cashier.',
        'Place the Garden Bot Dock in the backroom.',
      ],
      taste: [],
    } as Record<string, string[]>,
    diagrams: {
      controls: ['W A S D', 'Mouse', 'E · Act', 'B · Planner', 'Esc · Pause'],
      serve: ['Order', 'Gather', 'Prepare', 'Brew', 'Serve'],
      pay: ['Scan items', 'Register price', 'Card · tap', 'Cash · drawer', 'Count change'],
      packs: ['Online Store', 'Delivery box', 'Stock', 'Retail Shelf', 'Shopper'],
      build: ['Catalog', 'Ghost', 'Place', 'Move', 'Sell'],
      grow: ['Seed', 'Water', 'Wait a night', 'Fertilize', 'Harvest'],
      automate: ['Auto-Cashier', 'Prep Robot', 'Auto-Brewer', 'Server Bot', 'Table'],
      taste: [],
    } as Record<string, string[]>,
    topicTips: {
      serve: 'A wrong tea refunds half the price. A customer who runs out of time refunds the full price.',
      pay: 'The register shows the price as you scan. For cash, the drawer opens and the register shows the change still due.',
      packs: 'If a shelf is empty, a shopper may take another kind or leave without buying.',
      grow: 'A planted plot advances one stage after each night it was watered. It never dies.',
      automate: 'The Auto-Cashier takes orders and payment. The robot chain needs every step connected.',
      build: 'Cashiers, shelves, seats, and stations need at least one reachable cell beside them.',
      controls: '',
      taste: '',
    } as Record<string, string>,
    tasteGuideSub: 'One portion, prepared',
    tasteGuideAnything: 'Anything',
    tasteGuideNone: 'None',
  },

  // -------------------------------------------------------------------------
  // HUD and prompts
  // -------------------------------------------------------------------------

  hud: {
    open: 'Open',
    held: (ids: number[]) => `Tea for ${orderList(ids)}`,
    goal: (tea: number, retail: number) =>
      `Goal: ${tea} ${plural(tea, 'tea order', 'tea orders')} and ${retail} ${plural(retail, 'tea bag sale', 'tea bag sales')} · +$25`,
    goalMet: 'Goal met',
    key: (label: string, key = 'E') => `${key}: ${label}`,
    click: (label: string) => `Click: ${label}`,
  },

  tutorial: {
    openShop: 'Open the shop at the door sign · E',
    takeOrder: 'Take the order at the Cashier · E',
    pay: 'Scan the item, then take the card or cash · E',
    takeCup: 'Take the tea from the Tea Bar pickup rack · E',
    takeIngredients: 'Take ingredients from the Storage Crate · E',
    prepare: 'Prepare the ingredients at a station · E',
    mixBrew: 'Mix and brew the tea at the Tea Bar · E',
    serve: 'Serve the tea at the table · E',
    closeShop: 'Close the shop at the door sign · E',
    sleepInCar: 'Close up, then sleep in your car on the street · E',
    planner: 'Open the Shop Planner · B',
  },

  prompts: {
    openShop: 'Open shop',
    closeShop: 'Close shop',
    sleepInCar: 'Sleep in car',
    customersInside: 'Serve the waiting customers first',
    openBox: 'Open box',
    takeTea: 'Take tea',
    handsFull: 'Hands are full',
    serveTea: 'Serve tea',
    takeOrder: 'Take order',
    checkout: 'Check out',
    scanItem: 'Scan item',
    tapCard: 'Tap card',
    takeCash: (label: string) => `Take cash · ${label}`,
    takeChange: (label: string) => `Take change · ${label}`,
    takeBackChange: 'Take back change',
    mixTea: 'Mix tea',
    openStockroom: 'Open Stockroom',
    openShelf: 'Open shelf',
    pickSeed: 'Pick seed',
    harvest: 'Harvest',
    water: (charges: number, max: number) => `Water · Can ${charges} of ${max}`,
    fertilize: (bags: number) => `Fertilize · ${bags} ${plural(bags, 'bag', 'bags')}`,
    canEmpty: 'Can empty',
    needCan: 'Watering can needed',
    refillCan: 'Refill watering can',
    autoOrder: 'Set auto-order',
    prepFull: 'Prepared ingredients are full',
    noIngredients: 'No matching ingredients',
    noStation: 'Station not placed',
    chop: 'Chop',
    grind: 'Grind',
    press: 'Press',
    seatTaken: 'Stored until it can be placed',
    wrongOrder: (id: number) => `That tea is for order ${id}.`,
  },

  notices: {
    orderLow: (id: number) => `Order ${id} is running out of time`,
    delivery: 'Delivery at the door',
    prepNeedsBar: 'Prep Robot needs an Auto-Brewer on the Tea Bar beside it',
    prepNeedsStock: 'Prep Robot is waiting for ingredients',
    autoReserve: 'Auto-Order Terminal skipped a delivery: reserve not met',
    gardenNeedsSupplies: 'Garden Bot needs seeds or fertilizer',
    savingUnavailable: 'Saving is not available. Progress lasts this session.',
    stockBotBlocked: 'Stock Bot cannot reach a shelf',
  },

  // -------------------------------------------------------------------------
  // Stockroom, shelf, online store, auto-order
  // -------------------------------------------------------------------------

  stockroom: {
    heading: 'Stockroom',
    primary: 'Take ingredients',
    fullTip: 'Carried ingredients are full',
    emptyTip: 'Choose at least one ingredient',
    stock: (n: number) => `Stock ${n}`,
    decLabel: '−',
  },

  shelf: {
    heading: 'Stock the shelf',
    sub: (storage: number, onShelf: number) => `In storage ${storage} · On shelf ${onShelf}`,
    full: (n: number, cap: number) => `${n} of ${cap} on shelf`,
    primary: 'Apply shelf changes',
    emptyTip: 'Nothing to change',
    noStorageTip: 'No packs in stock',
    capacityTip: 'The shelf holds up to 12 packs.',
    decLabel: '−',
  },

  online: {
    heading: 'Online Store',
    sections: {
      raw: 'Ingredients',
      seeds: 'Seeds and fertilizer',
      packs: 'Tea bags',
    },
    caseLine: (units: number, price: string, stock: number) =>
      `Case of ${units} · ${price} · Stock ${stock}`,
    fertilizerName: 'Fertilizer',
    primary: (total: string) => `Place order · ${total}`,
    deliveryNote: 'Delivery arrives at the door 15 seconds after the shop opens.',
    nothingTip: 'Choose at least one case',
    noMoneyTip: 'Not enough money',
    decLabel: '−',
  },

  autoOrder: {
    heading: 'Auto-Order Terminal',
    reserveLabel: 'Reserve',
    reserveOptions: [0, 3000, 6000, 10000],
    reserveValues: ['$0', '$30', '$60', '$100'],
    save: 'Save targets',
    sectionRaw: 'Ingredients',
    sectionSeeds: 'Seeds and fertilizer',
    sectionPacks: 'Tea bags',
    stockLine: (stock: number) => `Stock ${stock}`,
    gardenRow: 'Garden Bot plants',
    gardenLowest: 'Lowest stock',
    gardenTip: 'The Garden Bot plants the chosen crop on empty plots.',
    decLabel: '−',
  },

  // -------------------------------------------------------------------------
  // Upgrades
  // -------------------------------------------------------------------------

  upgrades: {
    heading: 'Upgrades',
    levelLine: (level: number, toNext: number, maxLevel: boolean) =>
      maxLevel ? `Level ${level}` : `Level ${level} · ${toNext} to next level`,
    owned: 'Owned',
    levelLabel: (level: number) => `Level ${level}`,
    requires: (names: string) => `Requires ${names}.`,
    needTeaBar: 'Requires a Tea Bar.',
    needCashier: 'Requires a Cashier.',
    buyTip: 'Not enough money',
    closeWhenNone: 'Close',
    automationLocked: 'Unlocks at level 6.',
    noRows: 'No upgrades yet.',
  },

  // -------------------------------------------------------------------------
  // Planner
  // -------------------------------------------------------------------------

  planner: {
    heading: 'Shop Planner',
    tabs: {
      move: 'Move',
      sell: 'Sell',
    },
    rooms: {
      shop: 'Shop',
      backroom: 'Backroom',
    },
    done: 'Done',
    lockedRoomTip: 'Buy the Backroom Deed in Upgrades.',
    catalogEmpty: 'No catalog items for this room yet.',
    moveEmpty: 'Nothing to move.',
    sellEmpty: 'Nothing to sell.',
    placeHint: 'Click a spot to place · R rotates · Right-click cancels',
    moveHint: 'Click a placed item · R rotates · Right-click cancels',
    sellHint: 'Click a placed item to sell it.',
    placeOk: 'Can place here',
    placeBlocked: (reason: string) => `Cannot place: ${reason}`,
    seats: (n: number) => `Seats: ${n}`,
    expansion: 'Shop Expansion',
    blockedTip: 'This item cannot be moved or sold while it is in use.',
    inUse: 'In use',
    sellDesc: (refund: string) => `Returns ${refund}. The item is removed from the shop.`,
    sellBlockedMostRecent: 'You need at least one Cashier and one Tea Bar.',
    ownedPending: 'Owned',
    noMoney: 'Not enough money',
    levelGated: (level: number) => `Level ${level}`,
    size: (w: number, d: number) => `${w} × ${d}`,
    blockedByUse: 'In use right now',
    warnings: {
      prepNeedsBar: 'Prep Robot cannot reach an automated Tea Bar',
      prepNeedsStock: 'Prep Robot cannot reach ingredients',
      gardenNeedsSupplies: 'Garden Bot cannot reach seeds or fertilizer',
      autoReserve: 'Auto-Order Terminal skipped a delivery: reserve not met',
      stockBotBlocked: 'Stock Bot cannot reach a shelf',
    } as Record<string, string>,
  },

  reasons: {
    bounds: 'outside the room',
    room: 'wrong room',
    room_locked: 'backroom locked',
    level: 'level too low',
    not_sellable: 'not for sale',
    money: 'not enough money',
    max: 'limit reached',
    full: 'full',
    overlap: 'overlaps another item',
    fixed: 'fixed point',
    back_unreachable: 'blocks the path to the backroom',
    no_access: 'needs a reachable cell beside it',
    cashier_blocked: 'blocks the Cashier queue',
    seat_blocked: 'needs a reachable seat approach',
    grow_limit: 'limit reached',
    not_found: 'item not found',
    in_use: 'in use',
    has_crop: 'plot has a crop',
    last_one: 'You need at least one Cashier and one Tea Bar.',
  } as Record<string, string>,

  // -------------------------------------------------------------------------
  // Payment
  // -------------------------------------------------------------------------

  payment: {
    heading: 'Payment',
    teaName: 'Tea',
    packLine: (name: string, qty: number) => (qty > 1 ? `${name} × ${qty}` : name),
    total: 'Total',
    billHanded: 'Bill handed',
    changeDue: 'Change due',
    tray: 'Change tray',
    emptyTray: 'No change yet',
    giveChange: 'Give change',
    tapCard: 'Tap card',
    tapHint: 'Tap the card to pay.',
    approved: 'Approved',
    hintLabel: 'Try:',
    cashTip: 'The customer pays with whole bills.',
    key: (c: number) => (c === 1 ? '1¢' : c < 100 ? `${c}¢` : `$${c / 100}`),
    drawer: [1, 5, 10, 25, 100, 500] as const,
    chooseTip: 'Select change that equals the change due',
    overTip: 'Remove pieces to equal the change due',
    checkoutHint: 'Click items to scan. Click the card or cash to pay. Esc to close.',
  },

  // -------------------------------------------------------------------------
  // Tea Bar and blend
  // -------------------------------------------------------------------------

  teaBar: {
    heading: 'Tea Bar',
    orders: 'Orders',
    noOrders: 'No orders waiting.',
    noOrdersTip: 'Wait for a customer to order tea at the Cashier.',
    orderRow: (id: number, price: string) => `Order ${id} · ${price}`,
    wantsTitle: 'Order wants',
    blendTitle: 'Blend preview',
    matches: 'Matches',
    wants: (word: string) => `wants ${word}`,
    anything: 'Anything',
    preparedTitle: 'Prepared ingredients',
    preparedEmpty: 'No prepared ingredients.',
    bowlTitle: 'Bowl',
    bowlEmpty: 'Bowl is empty.',
    brew: 'Brew',
    brewTipEmpty: 'Add at least one portion to the bowl.',
    brewTipNoOrder: 'Pick an order.',
    brewTipFull: 'The bowl holds three portions.',
    addTip: 'Add to bowl',
    removeTip: 'Remove from bowl',
    tasteEffect: (name: string, word: string) => `${name}: ${word}`,
    addEffectTip: (effects: string) => `Adds ${effects}. Click to add to the bowl.`,
    removeEffectTip: (effects: string) => `Adds ${effects}. Click to remove from the bowl.`,
    stars: (n: number) => `${n} ${plural(n, 'star', 'stars')}`,
    close: 'Close',
    keyTip: 'Press 1, 2, or 3 to pick an order.',
    blendEmpty: 'Add prepared ingredients to preview the blend.',
  },

  brewGame: {
    title: 'Brew',
    instruction: 'Click or press Space in the green band.',
    oversteeped: (stars: number) => `Over-steeped · ${stars} ${plural(stars, 'star', 'stars')}`,
    done: (stars: number) => `${stars} ${plural(stars, 'star', 'stars')}`,
    cancel: 'Cancel',
  },

  // -------------------------------------------------------------------------
  // Mini-games
  // -------------------------------------------------------------------------

  minigames: {
    cancel: 'Cancel',
    keyTip: 'Click or press Space',
    chop: {
      title: (name: string) => `Chop ${name}`,
      instruction: 'Click or press Space when the knife crosses the green zone.',
      cut: (n: number) => `Cut ${n} of 3`,
      perfect: 'Perfect',
      good: 'Good',
      miss: 'Missed',
      done: (stars: number) => `Chopped · ${stars} ${plural(stars, 'star', 'stars')}`,
    },
    grind: {
      title: (name: string) => `Grind ${name}`,
      instruction: 'Hold the mouse button and circle along the ring.',
      keys: 'Or hold Space to grind steadily.',
      count: (n: number) => `Ground portions: ${n}`,
      progress: 'Grinding',
      done: (stars: number) => `Ground · ${stars} ${plural(stars, 'star', 'stars')}`,
      separator: '·',
    },
    press: {
      title: (name: string) => `Press ${name}`,
      instruction: 'Hold to squeeze. Release in the green band.',
      half: (n: number) => `Lemon half ${n} of 2`,
      squeeze: 'Squeezing',
      done: (stars: number) => `Pressed · ${stars} ${plural(stars, 'star', 'stars')}`,
      early: 'Too early',
      over: 'Overfilled',
      good: 'Good',
    },
    resultPerfect: 'Perfect',
    resultGood: 'Good',
    resultMiss: 'Missed',
  },

  // -------------------------------------------------------------------------
  // Seed chooser and garden
  // -------------------------------------------------------------------------

  seed: {
    heading: 'Pick seed',
    stock: (n: number) => `Stock ${n}`,
    empty: 'No seeds in stock.',
    emptyTip: 'Buy seeds at the Online Store.',
    close: 'Close',
    nights: (n: number) => `${n} nights`,
    noSeedStock: 'None in stock',
    rowSub: (nights: number, stock: number) => `${nights} nights · Stock ${stock}`,
  },

  garden: {
    waterTip: (charges: number, max: number) => `Watering uses one charge. Can ${charges} of ${max}.`,
    fertilizeTip: (bags: number) => `Fertilizer adds to this harvest. ${bags} ${plural(bags, 'bag', 'bags')} in stock.`,
    refillTip: 'Refill at the Tap.',
  },

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------

  settings: {
    heading: 'Settings',
    lookSpeed: 'Look speed',
    music: 'Music',
    sound: 'Sound',
    fullscreen: 'Fullscreen',
    reduceMotion: 'Reduce camera motion',
    hints: 'Hints',
    on: 'On',
    off: 'Off',
    done: 'Done',
    fullscreenBlocked: 'Fullscreen is not available here.',
    lookTip: 'How fast the view turns with the mouse.',
    reduceTip: 'Turns off gentle camera motion.',
    hintsTip: 'Shows the next action on Day 1 and Day 2 morning.',
  },

  // -------------------------------------------------------------------------
  // Summary, level up, completion, credits
  // -------------------------------------------------------------------------

  summary: {
    heading: (day: number) => `Day ${day}`,
    sales: 'Tea and tea bag sales',
    tips: 'Tips',
    refunds: 'Refunds',
    supplies: 'Supplies',
    purchases: 'Shop purchases',
    goal: 'Goal',
    goalMet: (amount: string) => `Met · ${amount}`,
    goalNotMet: 'Not met',
    startNextDay: 'Start next day',
  },

  levelUp: {
    heading: (level: number) => `Level ${level}`,
    nowAvailable: 'Now available:',
    continue: 'Continue',
  },

  completion: {
    heading: 'Shop automated',
    line: 'All seven steps run without you.',
    continue: 'Continue',
    credits: 'Credits',
  },

  credits: {
    heading: 'Credits',
    lines: ['Tea Shop Simulator', 'Game design and code', 'Built with Three.js (MIT License)'],
    back: 'Back',
  },

  prepChooser: {
    heading: (kind: PrepKind) => `Choose an ingredient to ${kind === 'grind' ? 'grind' : kind === 'press' ? 'press' : 'chop'}`,
    close: 'Close',
  },

  bootFailed: 'Tea Shop Simulator could not start. Turn on WebGL or try a newer browser.',

  world3d: {
    open: 'Open',
    closed: 'Closed',
    tea: 'Tea',
    stock: 'Stock',
    tap: 'Tap',
    autoOrder: 'Auto\nOrder',
    prep: 'Prep',
    box: 'Box',
    pay: 'Pay',
    auto: 'Auto',
    expansion: 'Shop Expansion',
  },
};
