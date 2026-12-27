// Google Tasks through GNOME's calendar service, which holds the login.
// Tasks are only ever read, added or changed. Nothing here removes one.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const EDS = 'org.gnome.evolution.dataserver';
const REFRESH_MS = 8000; // Refresh gives no sign when it is done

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

// A task's id is its list's id, a space, and Google's own id.
export class GoogleTasks {
    constructor(backend = 'gtasks', refreshMs = REFRESH_MS) {
        this._backend = backend;
        this._refreshMs = refreshMs;
        this._lists = new Map();
    }

    // Every task as {id, raw}, finished ones too, or null without a Google account.
    async fetch() {
        const [names] = await call('org.freedesktop.DBus', '/org/freedesktop/DBus',
            'org.freedesktop.DBus', 'ListNames');
        // The names end in a version number that changes between releases.
        const find = part => names.find(n => n.startsWith(`${EDS}.${part}`));
        const sources = find('Sources'), calendar = find('Calendar');
        if (!sources || !calendar)
            return null;
        const [objects] = await call(sources, '/org/gnome/evolution/dataserver/SourceManager',
            'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects');
        const lists = Object.values(objects).map(o => o[`${EDS}.Source`]).filter(s =>
            /^\[Task List\]/m.test(s?.Data) && s.Data.includes(`\nBackendName=${this._backend}\n`));
        this._lists.clear();
        for (const {UID} of lists) {
            const [path, bus] = await call(calendar, '/org/gnome/evolution/dataserver/CalendarFactory',
                `${EDS}.CalendarFactory`, 'OpenTaskList', new GLib.Variant('(s)', [UID]));
            this._lists.set(UID, {path, bus});
            await this._ask(UID, 'Open');
            await this._ask(UID, 'Refresh').catch(() => {}); // offline: the saved copy will do
        }
        if (!lists.length)
            return null;
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._refreshMs, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
        const found = [];
        for (const list of this._lists.keys()) {
            const [raws] = await this._ask(list, 'GetObjectList', new GLib.Variant('(s)', ['#t']));
            found.push(...raws.map(raw => ({id: `${list} ${raw.match(/^UID:(.*)$/m)?.[1].trim()}`, raw})));
        }
        return found;
    }

    // Returns the new task's id.
    async add(raw) {
        const [list] = this._lists.keys();
        const [[uid]] = await this._ask(list, 'CreateObjects', new GLib.Variant('(asu)', [[raw], 0]));
        return `${list} ${uid}`;
    }

    async change(id, raw) {
        await this._ask(id.split(' ')[0], 'ModifyObjects',
            new GLib.Variant('(assu)', [[raw], 'this', 0]));
    }

    _ask(list, method, args) {
        const {path, bus} = this._lists.get(list);
        return call(bus, path, `${EDS}.Calendar`, method, args);
    }
}
