// Run with: gjs -m test.js
import {daySummary, dueTasks, startingWithin} from './agenda.js';
import {Alarm, CARE_EVERY, partOfDay, Brain, FOCUS, BREAK, LONG_BREAK, BREATHE, NUDGE_AFTER, NUDGE_AGAIN} from './brain.js';
import {blockedSite, isBrowser} from './guard.js';
import {parseReminder} from './reminders.js';
import {dateOf, merge, readTask, writeTask} from './sync.js';
import {HEIGHT, SPRITES, WIDTH} from './sprites.js';

function eq(got, want, what) {
    if (got !== want)
        throw new Error(`${what}: got ${got}, want ${want}`);
}

// Ticks once a second like the extension does; returns the events seen.
function run(b, from, seconds, idle = 0) {
    const events = [];
    for (let t = from + 1; t <= from + seconds; t++) {
        const e = b.tick(t, idle);
        if (e)
            events.push(e);
    }
    return events.join();
}

let b = new Brain(), t = 0;
b.tick(0, 0);
for (let round = 1; round <= 4; round++) {
    b.start(t);
    eq(run(b, t, FOCUS - 1), '', 'quiet during focus');
    t += FOCUS - 1;
    eq(run(b, t, 1), round === 4 ? 'longbreak' : 'break', `round ${round}`);
    t += 1;
    eq(b.pestering(t + 5, 0), false, 'grace at break start');
    eq(b.pestering(t + 30, 0), true, 'pester when active');
    eq(b.pestering(t + 30, 11), false, 'settle when idle');
    const len = round === 4 ? BREAK * LONG_BREAK : BREAK;
    eq(run(b, t, len), 'ready', 'break ends');
    t += len;
    eq(run(b, t, 60), '', 'waits for a click');
    eq(b.mode, 'ready', 'still waiting');
    t += 60;
}

b = new Brain();
b.start(0);
run(b, 0, 100);
b.pause(100);
eq(run(b, 100, FOCUS), '', 'paused timer does not fire');
eq(b.left(9999), FOCUS - 100, 'paused time kept');
b.resume(2000);
eq(b.left(2000), FOCUS - 100, 'resume keeps time');
b.skip(2000);
eq(b.mode, 'break', 'skip focus');
b.skip(2001);
eq(b.mode, 'focus', 'skip break');

b.burnedOut(3000);
eq(b.mode, 'breathe', 'breathing');
eq(b.breath(3003), 'in', 'in');
eq(b.breath(3005), 'out', 'out');
b._lastTick = 3000;
eq(run(b, 3000, BREATHE), 'breathed', 'breathing ends');
eq(b.mode, 'free', 'timer stopped');

b = new Brain();
b.tick(0, 0);
eq(run(b, 0, NUDGE_AFTER + NUDGE_AGAIN), 'nudge,nudge', 'nudges');
b = new Brain();
b.tick(0, 0);
run(b, 0, 5000);
b.tick(5001, 301);
eq(run(b, 5001, 5000), '', 'a pause resets the nudge');

// Screen locked: no ticks until unlock.
b = new Brain();
b.tick(0, 0);
b.start(0);
eq(b.tick(FOCUS + 600, 0), 'ready', 'a long lock counts as the break');
b.start(5000);
b.tick(5000, 0);
b.tick(5400, 0);
eq(b.left(5400), FOCUS - 400, 'focus survives a lock');

b = new Brain();
b.focusLength = 600;
b.breakLength = 120;
b.tick(0, 0);
b.start(0);
eq(run(b, 0, 600), 'break', 'custom focus length');
eq(b.left(600), 120, 'custom break length');

b = new Brain();
b.care = true;
b.tick(0, 0);
eq(run(b, 0, 2 * CARE_EVERY), 'eyes,water', 'care reminders take turns');
b = new Brain();
b.care = true;
b.focusLength = 2 * CARE_EVERY;
b.tick(0, 0);
b.start(0);
eq(run(b, 0, b.focusLength), 'break', 'no care reminders during focus');
eq(run(b, b.focusLength, 59), '', 'break message is not talked over');
eq(run(b, b.focusLength + 59, 1), 'eyes', 'care reminder waits for the break');

b = new Brain();
b.start(0);
b.pause(100);
b.resume(200);
eq(b.length, FOCUS, 'progress bar keeps the full length');

const ram = new Alarm(v => v >= 90, v => v < 80);
eq([50, 91, 95, 85, 92, 70, 90].map(v => ram.check(v)).join(),
    'false,true,false,false,false,false,true', 'alarm does not repeat');
eq([4, 5, 11, 18, 22].map(partOfDay).join(), 'night,morning,afternoon,evening,night', 'day');

// Reminders, seen from 13:10 on 27 December.
const noon = new Date(2026, 11, 27, 13, 10).getTime() / 1000;
const parsed = input => {
    const {text, due} = parseReminder(input, noon);
    const d = new Date(due * 1000);
    const two = n => String(n).padStart(2, '0');
    return due ? `${text}|${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}` : `${text}|-`;
};
for (const [input, want] of [
    ['call the bank 3pm', 'call the bank|27 15:00'],
    ['call the bank at 3:30 PM', 'call the bank|27 15:30'],
    ['3pm call mom', 'call mom|27 15:00'],
    ['standup 9am', 'standup|28 09:00'],
    ['lunch at 12pm', 'lunch|28 12:00'],
    ['sleep 12am', 'sleep|28 00:00'],
    ['meeting 15:00', 'meeting|27 15:00'],
    ['meeting at 3', 'meeting|27 15:00'],
    ['meeting at 1', 'meeting|28 01:00'],
    ['meeting 03:30', 'meeting|28 03:30'],
    ['tomorrow call mom 9am', 'call mom|28 09:00'],
    ['call mom at 3 tomorrow', 'call mom|28 15:00'],
    ['gym tomorrow', 'gym tomorrow|-'],
    ['report today 9am', 'report today 9am|-'],
    ['stretch in 20 min', 'stretch|27 13:30'],
    ['tea in 2 hours', 'tea|27 15:10'],
    ['5pm', 'Reminder|27 17:00'],
    ['buy 3 apples', 'buy 3 apples|-'],
    ['meet at 3 places', 'meet at 3 places|-'],
    ['room 25:00', 'room 25:00|-'],
    ['fix 13pm bug', 'fix 13pm bug|-'],
    ['remind me 15 minutes', 'Reminder|27 13:25'],
    ['remind me 10 minutes again okay to play chess', 'okay to play chess|27 13:20'],
    ['remind me 15 minutes to play chess', 'play chess|27 13:25'],
    ['remind me to eat 15 min', 'eat|27 13:25'],
    ['call mom 15 menit lagi', 'call mom|27 13:25'],
    ['drink water after 1 hour', 'drink water|27 14:10'],
    ['remind me 15 minutes before meeting 3pm', 'meeting|27 14:45'],
    ['15 minutes before meeting 13:20', 'meeting|27 13:10'],
    ['15 minutes before lunch', '15 minutes before lunch|-'],
    ['30 min run at 5pm', '30 min run|27 17:00'],
    ['buy 15 mineral waters', 'buy 15 mineral waters|-'],
])
    eq(parsed(input), want, input);

const sites = 'Instagram, TikTok, X, Reddit, ';
for (const [title, want] of [
    ['Instagram - Brave', 'Instagram'],
    ['(3) Instagram - Brave', 'Instagram'],
    ['Biscuit (@biscuit) • Instagram photos and videos - Brave', 'Instagram'],
    ['TikTok - Make Your Day — Mozilla Firefox', 'TikTok'],
    ['Home / X - Brave', 'X'],
    ['funny cat : r/cats - Brave', 'Reddit'],
    ['PSY110 Lecture 6 — Sleep - Brave', null],
    ['How Instagram works - Brave', null],
    ['X-ray basics - Brave', null],
    ['Instagrammer - Brave', null],
    ['', null],
    [null, null],
])
    eq(blockedSite(title, sites), want, `site in ${title}`);
eq(blockedSite('Instagram - Brave', ''), null, 'empty site list');
eq(['brave-browser', 'org.mozilla.firefox', 'code', null].map(isBrowser).join(),
    'true,true,false,false', 'browsers');

for (const [name, grid] of Object.entries(SPRITES)) {
    const rows = grid.split('\n').slice(1);
    eq(rows.length, HEIGHT, `${name} height`);
    if (name.startsWith('tap') || name === 'chew')
        rows.forEach((row, y) => eq(row.length || WIDTH, WIDTH, `${name} row ${y}`));
}

// Agenda, also seen from 13:10 on 27 December.
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const event = (summary, date, end) => ({id: summary, summary, date, end});
const events = [
    event('late call', at(27, 20), at(27, 21)),
    event('standup', at(27, 13, 20), at(27, 13, 30)),
    event('lunch', at(27, 12), at(27, 14)),
    event('holiday', at(27, 0), at(28, 0)),
    event('tomorrow', at(28, 9), at(28, 10)),
];
const titles = seconds => startingWithin(events, noon, seconds).map(e => e.summary).join();
eq(titles(599), '', 'not yet');
eq(titles(600), 'standup', 'ten minutes before');
eq(titles(86400), 'standup,late call,tomorrow', 'in order, without all-day or running events');
const hours = s => `${new Date(s * 1000).getHours()}h`;
eq(daySummary(events, ['pay rent', 'b', 'c'], noon, hours),
    'Next today: standup at 13h and 1 more. All day: holiday. To finish: pay rent and 2 more.', 'day');
eq(daySummary([events[4]], [], noon, hours), '', 'nothing today');
eq(dueTasks([
    'BEGIN:VTODO\r\nSUMMARY:pay rent\\, and a very long\r\n  line\r\nDUE;VALUE=DATE:20261227\r\nEND:VTODO',
    'SUMMARY:late\nDUE;VALUE=DATE:20261220\nSTATUS:NEEDS-ACTION',
    'SUMMARY:done\nDUE;VALUE=DATE:20261227\nSTATUS:COMPLETED',
    'SUMMARY:tomorrow\nDUE;VALUE=DATE:20261228',
    'SUMMARY:some day',
], noon).join('|'), 'pay rent, and a very long line|late', 'due tasks');

// Syncing. Each case: the cat's notes, the last agreement, Google's tasks, then
// the cat's new notes and what is sent to Google.
const T = (text, done = false, date = '') => ({text, done, date, raw: ''});
const nine = new Date(2026, 11, 28, 9) / 1000, three = new Date(2026, 11, 28, 15) / 1000;
for (const [what, notes, synced, tasks, wantNotes, wantSent] of [
    ['new in Google', [], {}, {'L a': T('a', false, '20261228')}, [['a', false, nine, 'L a']], ''],
    ['finished in Google before', [], {}, {'L a': T('a', true)}, [], ''],
    ['new here', [['a', false, 0, '']], {}, {'L b': T('b')},
        [['a', false, 0, ''], ['b', false, 0, 'L b']], ''],
    ['same text on both sides', [['a', false, three, '']], {}, {'L a': T('a', false, '20261228')},
        [['a', false, three, 'L a']], ''],
    ['ticked here', [['a', true, 0, 'L a']], {'L a': ['a', false, '']}, {'L a': T('a')},
        [['a', true, 0, 'L a']], 'L a:a:true:'],
    ['ticked in Google', [['a', false, 0, 'L a']], {'L a': ['a', false, '']}, {'L a': T('a', true)},
        [['a', true, 0, 'L a']], ''],
    ['renamed in Google, time kept', [['a', false, three, 'L a']], {'L a': ['a', false, '20261228']},
        {'L a': T('b', false, '20261228')}, [['b', false, three, 'L a']], ''],
    ['moved to another day in Google', [['a', false, noon + 60, 'L a']], {'L a': ['a', false, '20261227']},
        {'L a': T('a', false, '20261228')}, [['a', false, nine, 'L a']], ''],
    ['changed on both sides', [['mine', false, 0, 'L a']], {'L a': ['a', false, '']}, {'L a': T('theirs')},
        [['mine', false, 0, 'L a']], 'L a:mine:false:'],
    ['deleted here', [], {'L a': ['a', false, '']}, {'L a': T('a')}, [], 'L a:a:true:'],
    ['deleted in Google', [['a', false, 0, 'L a']], {'L a': ['a', false, '']}, {'L b': T('b', true)},
        [['a', true, 0, '']], ''],
    ['Google looks empty', [['a', false, 0, 'L a']], {'L a': ['a', false, '']}, {},
        [['a', false, 0, 'L a']], ''],
    ['today, but 9:00 is over', [], {}, {'L a': T('a', false, '20261227')}, [['a', false, 0, 'L a']], ''],
]) {
    const {list, agreed, updates} = merge(notes, synced, tasks, noon);
    eq(JSON.stringify(list), JSON.stringify(wantNotes), what);
    eq(updates.map(u => `${u.id}:${u.text}:${u.done}:${u.date}`).join(), wantSent, `${what}, sent`);
    if (!updates.length) {
        const again = merge(list, agreed, tasks, noon);
        eq(JSON.stringify([again.list, again.updates]), JSON.stringify([list, []]), `${what}, twice`);
    }
}
eq(dateOf(three), '20261228', 'date');
const raw = 'BEGIN:VTODO\r\nUID:1\r\nSUMMARY:old\r\nDESCRIPTION:keep me\r\nDUE;VALUE=DATE:20260101\r\nEND:VTODO\r\n';
const written = writeTask({text: 'a, b; c', done: true, date: '20261228'}, raw);
const back = readTask(written);
eq([back.text, back.done, back.date].join('|'), 'a, b; c|true|20261228', 'write and read');
eq(written.includes('DESCRIPTION:keep me'), true, 'other details stay');

print('ok');
