// K outline, O fur, D stripes, W chest and muzzle, P nose and ears, E open eyes
const PALETTES = {
    white: {
        K: [0.36, 0.33, 0.38],
        O: [0.97, 0.96, 0.95],
        D: [0.84, 0.82, 0.83],
        W: [1.00, 1.00, 1.00],
        P: [0.95, 0.62, 0.66],
        E: [0.20, 0.45, 0.70],
    },
    // The outline is lighter than the fur so the cat shows up on dark windows.
    black: {
        K: [0.45, 0.44, 0.52],
        O: [0.13, 0.13, 0.16],
        D: [0.20, 0.20, 0.25],
        W: [0.24, 0.24, 0.29],
        P: [0.80, 0.48, 0.54],
        E: [0.96, 0.80, 0.25],
    },
    grey: {
        K: [0.25, 0.27, 0.32],
        O: [0.62, 0.65, 0.70],
        D: [0.47, 0.50, 0.56],
        W: [0.90, 0.91, 0.93],
        P: [0.92, 0.60, 0.64],
        E: [0.20, 0.42, 0.28],
    },
    orange: {
        K: [0.29, 0.17, 0.12],
        O: [0.96, 0.62, 0.28],
        D: [0.82, 0.44, 0.16],
        W: [1.00, 0.94, 0.84],
        P: [0.93, 0.50, 0.52],
        E: [0.16, 0.13, 0.13],
    },
};

export const WIDTH = 22;
export const HEIGHT = 16;

const WALK_TOP = `
..............KK...KK.
.KK..........KOOKKKOOK
KOOK.........KOOOOOOOK
KOOK.........KOOEOOEOK
.KOOK........KOOEOOEOK
.KOOKKKKKKKKKKOOWWPWOK
..KOOODOODOODOOOWWWWK.
..KOOODOODOODOOOOOKK..
..KOOODOODOODOOOOOK...
..KOOOOOOOOOOOOOOOK...
..KOOOWWWWWWWWOOOOK...`;

const SIT_TOP = `
....KK........KK......
...KOOK......KOOK.....
...KOPOKKKKKKOPOK.....
...KOOOODOODOOOOK.....
...KOOOODOODOOOOK.....`;

const SIT_BOTTOM = `
...KOOOWWPPWWOOOK.....
....KOOOWWWWOOOK......
.....KKOOOOOOKK....KK.
.....KOOWWWWOOK...KOOK
.....KOOWWWWOOK...KOOK
....KOOOWWWWOOOK.KOOK.
....KDOOWWWWOODKKKOOK.
....KOOOOOOOOOOOOOOK..
....KWWWKKKKWWWKKKK...`;

// Sitting with the tail on the left and one front paw reaching right.
const TAP_TOP = `
......KK........KK....
.....KOOK......KOOK...
.....KOPOKKKKKKOPOK...
.....KOOOODOODOOOOK...
.....KOOOODOODOOOOK...
.....KOOOOEEOOOOEEK...
.....KOOOOEEOOOOEEK...
.....KOOOOOWWPPWWOK...`;

export const SPRITES = {
    tapUp: `${TAP_TOP}
......KOOOOWWWWOOK.KK.
.KK....KKOOOOOOKKKKWWK
KOOK...KOOWWWWOOOOOWWK
KOOK...KOOWWWWOOOOOKK.
.KOOK.KOOOWWWWOOKKK...
..KOOKKKDOOWWWWOODK...
..KOOOOOOOOOOOOOOK....
...KKKKWWWKKKKWWWK....`,
    tapDown: `${TAP_TOP}
......KOOOOWWWWOOK....
.KK....KKOOOOOOKK.....
KOOK...KOOWWWWOOK.....
KOOK...KOOWWWWOOKKK...
.KOOK.KOOOWWWWOOOOOKK.
..KOOKKKDOOWWWWOOOOWWK
..KOOOOOOOOOOOOOKKKKK.
...KKKKWWWKKKKKKK.....`,
    sit: `${SIT_TOP}
...KOOEEOOOOEEOOK.....
...KOOEEOOOOEEOOK.....${SIT_BOTTOM}`,
    blink: `${SIT_TOP}
...KOOOOOOOOOOOOK.....
...KOOKKOOOOKKOOK.....${SIT_BOTTOM}`,
    walk1: `${WALK_TOP}
..KOOKKOOKKKKOOKKOOK..
..KOOK.KOOK..KOOKKOOK.
..KOK...KOK..KOK..KOK.
..KWK...KWK..KWK..KWK.
..KKK...KKK..KKK..KKK.`,
    walk2: `${WALK_TOP}
..KOOKOOKKKKKOOOOOK...
...KOOOOK.....KOOOK...
...KOOOK......KOOOK...
...KWKWK......KWKWK...
...KKKKK......KKKKK...`,
    sleep1: `







.............KK...KK..
.....KKKKKKKKOOKKKOOK.
...KKOODOODOOOOOOOOOK.
..KOOOODOODOOOOOOOOOOK
..KOOOODOODOOOKKOOKKOK
.KOOOOOOOOOOOOOWWPWOOK
.KOOOOOOOOOOOOOWWWWOK.
.KDDOODDOODDOOOOOOOKK.
..KKKKKKKKKKKKKKKKK...`,
    sleep2: `






......KKKKK...........
....KKOOOOOKKKK...KK..
...KOOODOODOOOOKKKOOK.
..KOOOODOODOOOOOOOOOK.
..KOOOODOODOOOOOOOOOOK
.KOOOOODOODOOOKKOOKKOK
.KOOOOOOOOOOOOOWWPWOOK
.KOOOOOOOOOOOOOWWWWOK.
.KDDOODDOODDOOOOOOOKK.
..KKKKKKKKKKKKKKKKK...`,
    stretch: `



.KK...................
KOOK..................
KOOKKKKKK.............
.KOOODOODKK...........
..KOOODOODOKK.KK...KK.
..KOOODOODOODKOOKKKOOK
..KOOOOODOODOOOOOOOOOK
..KOOOOOOOODOOKKOOKKOK
..KOOOKKOOOOOOOWWPWOOK
..KOOK..KKOOOOOWWWWOK.
..KOK.....KOOOOOOOOK..
..KWK......KOOOOOOOWWK
..KKK.......KKKKKKKKKK`,
    // Head down like in stretch, with the mouth open.
    chew: `



.KK...................
KOOK..................
KOOKKKKKK.............
.KOOODOODKK...........
..KOOODOODOKK.KK...KK.
..KOOOODOODOKKOOKKKOOK
..KOOOOODOOOOOOOOOOOOK
..KOOOOOOOODOOKKOOKKOK
..KOOOKKOOOOOOOWWPWOOK
..KOOK..KKOOOOOWKKKWOK
..KOK.....KOOOOWKPPKK.
..KWK......KOOOOWKKWWK
..KKK.......KKKKKKKKKK`,
};

// B outline, S scales, L belly, F fins, E eye
const FISH_PALETTE = {
    B: [0.13, 0.27, 0.38],
    S: [0.42, 0.68, 0.82],
    L: [0.80, 0.91, 0.95],
    F: [0.27, 0.51, 0.68],
    E: [0.10, 0.14, 0.20],
};

export const FISH_WIDTH = 13;
export const FISH_HEIGHT = 8;

const FISH = `
.....BBB.....
...BBFFFB..BB
..BSSSSSSBBFB
.BSESSFSSSFFB
.BSSSSSFSSFFB
.BLLLLSSSBBFB
..BLLLLBB..BB
...BBBB......`;

function paintGrid(cr, grid, palette, width, flip, px) {
    grid.split('\n').slice(1).forEach((row, y) => {
        [...row].forEach((c, x) => {
            if (!palette[c])
                return;
            cr.setSourceRGB(...palette[c]);
            cr.rectangle((flip ? width - 1 - x : x) * px, y * px, px, px);
            cr.fill();
        });
    });
}

export function paint(cr, name, flip, px, colour) {
    paintGrid(cr, SPRITES[name], PALETTES[colour], WIDTH, flip, px);
}

export const furAndOutline = colour => [PALETTES[colour].O, PALETTES[colour].K];

// eaten: how many columns are gone, from the head on, with a jagged edge.
export function paintFish(cr, flip, px, eaten = 0) {
    const left = FISH.split('\n').map((row, y) =>
        [...row].map((c, x) => eaten && x < eaten + y % 2 ? '.' : c).join('')).join('\n');
    paintGrid(cr, left, FISH_PALETTE, FISH_WIDTH, flip, px);
}
