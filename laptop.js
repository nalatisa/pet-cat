// What the cat can notice about the laptop: battery, RAM, storage and music.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {loadInterfaceXML} from 'resource:///org/gnome/shell/misc/fileUtils.js';
import {MprisSource} from 'resource:///org/gnome/shell/ui/mpris.js';

Gio._promisify(Gio.File.prototype, 'query_filesystem_info_async');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

const DISCHARGING = 2;

// MprisSource has no way to stop listening, so one is shared for the whole session.
let music = null;

export class Laptop {
    ram = 0; // percent used
    disk = 0; // percent used

    constructor() {
        music ??= new MprisSource();
        const Proxy = Gio.DBusProxy.makeProxyWrapper(
            loadInterfaceXML('org.freedesktop.UPower.Device'));
        this._power = new Proxy(Gio.DBus.system, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice', () => {});
        this._ticks = 0;
    }

    // Percent left while running on battery, otherwise null.
    get battery() {
        return this._power.IsPresent && this._power.State === DISCHARGING
            ? this._power.Percentage : null;
    }

    get playing() {
        return music.players.some(player => player.status === 'Playing');
    }

    // Called once a second. RAM is read every 10 s, storage every 5 min.
    tick() {
        if (this._ticks % 10 === 0)
            this._readRam();
        if (this._ticks % 300 === 0)
            this._readDisk().catch(e => console.warn(`pet-cat: ${e.message}`));
        this._ticks++;
    }

    _readRam() {
        const [, bytes] = GLib.file_get_contents('/proc/meminfo');
        const text = new TextDecoder().decode(bytes);
        const kb = key => Number(text.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))[1]);
        this.ram = 100 * (1 - kb('MemAvailable') / kb('MemTotal'));
    }

    async _readDisk() {
        const info = await Gio.File.new_for_path(GLib.get_home_dir())
            .query_filesystem_info_async('filesystem::size,filesystem::free',
                GLib.PRIORITY_LOW, null);
        const size = info.get_attribute_uint64('filesystem::size');
        this.disk = 100 * (1 - info.get_attribute_uint64('filesystem::free') / size);
    }
}

// The program using the most RAM, adding up all of its processes.
export async function hungriestApp() {
    const ps = Gio.Subprocess.new(['ps', '-eo', 'rss=,comm='], Gio.SubprocessFlags.STDOUT_PIPE);
    const [out] = await ps.communicate_utf8_async(null, null);
    const totals = new Map();
    for (const line of out.trim().split('\n')) {
        const [, kb, name] = line.match(/^\s*(\d+)\s+(.*)$/);
        totals.set(name, (totals.get(name) ?? 0) + Number(kb));
    }
    const [name, kb] = [...totals].reduce((a, b) => b[1] > a[1] ? b : a);
    return {name, gb: (kb / 1024 / 1024).toFixed(1)};
}
