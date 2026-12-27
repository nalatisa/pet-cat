// Calendar events and tasks, read from GNOME's own calendar service. Nothing here writes.
// Events are {id, date, end, summary}, as GNOME's top bar clock keeps them.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DAY = 24 * 60 * 60 * 1000;
const EDS = 'org.gnome.evolution.dataserver';

export const dayStart = (ms, days = 0) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
};

export const isAllDay = ({date, end}) => date.getTime() === dayStart(date).getTime() &&
    end.getTime() === dayStart(end).getTime() && end > date;

// Events with a clock time that start after now and within the given seconds.
export function startingWithin(events, now, seconds) {
    return events
        .filter(e => !isAllDay(e) && e.date > now * 1000 && e.date <= (now + seconds) * 1000)
        .sort((a, b) => a.date - b.date);
}

const andMore = list => list.length > 1 ? `${list[0]} and ${list.length - 1} more` : list[0];

// One line about the rest of the day, or '' when there is nothing.
export function daySummary(events, tasks, now, time) {
    const left = (dayStart(now * 1000, 1) - now * 1000) / 1000;
    const timed = startingWithin(events, now, left - 1).map(e => `${e.summary} at ${time(e.date / 1000)}`);
    const allDay = events.filter(e => isAllDay(e) && e.date <= now * 1000 && e.end > now * 1000)
        .map(e => e.summary);
    return [
        timed.length && `Next today: ${andMore(timed)}.`,
        allDay.length && `All day: ${andMore(allDay)}.`,
        tasks.length && `To finish: ${andMore(tasks)}.`,
    ].filter(Boolean).join(' ');
}

// Titles of open tasks that are due today or late. Google sends a date without a time.
export function dueTasks(vtodos, now) {
    const d = new Date(now * 1000);
    const today = (d.getFullYear() * 100 + d.getMonth() + 1) * 100 + d.getDate();
    return vtodos.map(raw => raw.replace(/\r?\n[ \t]/g, ''))
        .filter(todo => !/^STATUS:(COMPLETED|CANCELLED)/m.test(todo) &&
            Number(todo.match(/^DUE[^:\n]*:(\d{8})/m)?.[1] ?? Infinity) <= today)
        .map(todo => (todo.match(/^SUMMARY[^:\n]*:(.*)$/m)?.[1] ?? '').trim()
            .replace(/\\n/gi, ' ').replace(/\\(.)/g, '$1'))
        .filter(Boolean);
}

function call(name, path, iface, method, args = null) {
    return new Promise((resolve, reject) => Gio.DBus.session.call(
        name, path, iface, method, args, null, Gio.DBusCallFlags.NONE, 30000, null,
        (bus, result) => {
            try {
                resolve(bus.call_finish(result).recursiveUnpack());
            } catch (e) {
                reject(e);
            }
        }));
}

// Every unfinished Google task as raw iCalendar text.
export async function fetchTasks() {
    const [names] = await call('org.freedesktop.DBus', '/org/freedesktop/DBus',
        'org.freedesktop.DBus', 'ListNames');
    // The names end in a version number that changes between releases.
    const find = part => names.find(n => n.startsWith(`${EDS}.${part}`));
    const sources = find('Sources'), calendar = find('Calendar');
    if (!sources || !calendar)
        return [];
    const [objects] = await call(sources, '/org/gnome/evolution/dataserver/SourceManager',
        'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects');
    const lists = Object.values(objects).map(o => o[`${EDS}.Source`])
        .filter(s => /^\[Task List\]/m.test(s?.Data) && /^BackendName=gtasks/m.test(s.Data));
    const found = [];
    for (const {UID} of lists) {
        const [path, bus] = await call(calendar, '/org/gnome/evolution/dataserver/CalendarFactory',
            `${EDS}.CalendarFactory`, 'OpenTaskList', new GLib.Variant('(s)', [UID]));
        await call(bus, path, `${EDS}.Calendar`, 'Open');
        const [todos] = await call(bus, path, `${EDS}.Calendar`, 'GetObjectList',
            new GLib.Variant('(s)', ['(not (is-completed?))']));
        found.push(...todos);
    }
    return found;
}

// Today's and tomorrow's events. GNOME loads only the month that its clock menu shows,
// so the last good answer is kept while you look at another month.
export class Events {
    _last = [];

    get(dateMenu, now) {
        const source = dateMenu._eventSource;
        if (!source?.hasCalendars)
            return [];
        const from = dayStart(now * 1000), to = dayStart(now * 1000, 2);
        if (source._lastRequestBegin <= from && source._lastRequestEnd >= to)
            this._last = source.getEvents(from, to);
        else if (!dateMenu.menu.isOpen)
            source.requestRange(from, new Date(from.getTime() + 35 * DAY));
        return this._last;
    }
}
