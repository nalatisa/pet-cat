// Notes are [text, done, due, id]. The settings schema explains due and id.
import GLib from 'gi://GLib';

export const loadNotes = settings => settings.get_value('items').deepUnpack()
    .map(([text, done, due, id]) => [text, done, Number(due), id]);

export const saveNotes = (settings, list) =>
    settings.set_value('items', new GLib.Variant('a(sbxs)', list));

export function when(due, hour12) {
    const date = new Date(due * 1000);
    const time = date.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit', hour12});
    const midnight = d => new Date(d).setHours(0, 0, 0, 0);
    const days = Math.round((midnight(date) - midnight(Date.now())) / 86400000);
    if (days === 0)
        return time;
    if (days === 1)
        return `Tomorrow ${time}`;
    return `${date.toLocaleDateString([], {day: 'numeric', month: 'short'})} ${time}`;
}
