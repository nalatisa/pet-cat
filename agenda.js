// Calendar events and tasks, read from GNOME's own calendar service. Nothing here writes.
// Events are {id, date, end, summary}, as GNOME's top bar clock keeps them.
import {readTask} from './sync.js';

const DAY = 24 * 60 * 60 * 1000;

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
    return vtodos.map(readTask)
        .filter(({text, done, date}) => text && !done && date && Number(date) <= today)
        .map(({text}) => text);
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
