import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import 'gi://GdkWayland'; // for set_application_id
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {loadNotes, saveNotes, when} from './notes.js';
import {parseReminder} from './reminders.js';
import {HEIGHT, WIDTH, paint} from './sprites.js';

const LOGO_PX = 5; // px per sprite pixel
const COLOURS = {White: 'white', Black: 'black', Grey: 'grey', Orange: 'orange'};
const CSS = `
.pet-cat-colour { min-width: 32px; min-height: 32px; padding: 0; border: 1px solid alpha(currentColor, 0.3); }
.pet-cat-colour:checked { outline: 3px solid @accent_color; outline-offset: 2px; }
.pet-cat-colour.white { background: #f7f5f2; }
.pet-cat-colour.black { background: #212129; }
.pet-cat-colour.grey { background: #9ea6b3; }
.pet-cat-colour.orange { background: #f59e47; }
`;

export default class PetCatPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.title = 'Pet Cat';
        window.set_default_size(560, 680);
        const css = new Gtk.CssProvider();
        css.load_from_string(CSS);
        Gtk.StyleContext.add_provider_for_display(
            Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        ownIcon(window);
        window.add(notesPage(settings, window));
        window.add(looksPage(settings));
        window.add(timerPage(settings));
        window.add(remindersPage(settings));
    }
}

// GNOME opens this window as part of its Extensions app. With the launcher's name,
// the dock shows the cat instead.
function ownIcon(window) {
    window.connect('map', () => {
        window.get_surface().set_application_id?.('pet-cat'); // Wayland only
    });
}

// The cat in its own colour, with its name.
function logo(settings) {
    const area = new Gtk.DrawingArea({
        content_width: WIDTH * LOGO_PX, content_height: HEIGHT * LOGO_PX, halign: Gtk.Align.CENTER,
    });
    area.set_draw_func((_area, cr) => {
        paint(cr, 'sit', false, LOGO_PX, settings.get_string('colour'));
        cr.$dispose();
    });
    const name = new Gtk.Label({css_classes: ['title-2']});
    const show = () => {
        name.label = settings.get_string('name') || 'Pet Cat';
        area.queue_draw();
    };
    settings.connect('changed::name', show);
    settings.connect('changed::colour', show);
    show();
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8});
    box.append(area);
    box.append(name);
    return group('', [box]);
}

// Rows

function toggle(settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function number(settings, key, title, subtitle, step = 5) {
    const {lower, upper} = settings.settings_schema.get_key(key).get_range().recursiveUnpack()
        .slice(1).map(([lo, hi]) => ({lower: lo, upper: hi}))[0];
    const row = new Adw.SpinRow({
        title, subtitle,
        adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: 15}),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

// options maps names to setting values.
function choice(settings, key, title, options) {
    const values = Object.values(options);
    const row = new Adw.ComboRow({title, model: Gtk.StringList.new(Object.keys(options))});
    const show = () => {
        row.selected = values.indexOf(settings.get_string(key));
    };
    show();
    row.connect('notify::selected', () => settings.set_string(key, values[row.selected]));
    settings.connect(`changed::${key}`, show);
    return row;
}

function iconButton(icon, label, act) {
    const button = new Gtk.Button({
        icon_name: icon, tooltip_text: label, valign: Gtk.Align.CENTER, css_classes: ['flat'],
    });
    button.update_property([Gtk.AccessibleProperty.LABEL], [label]);
    button.connect('clicked', act);
    return button;
}

// Also hides the apply button, which would stay after a plain text = ''.
function empty(entry) {
    entry.show_apply_button = false;
    entry.text = '';
    entry.show_apply_button = true;
}

function group(title, rows, description = '') {
    const box = new Adw.PreferencesGroup({title, description});
    rows.forEach(row => box.add(row));
    return box;
}

function page(title, icon_name, groups) {
    const result = new Adw.PreferencesPage({title, icon_name});
    groups.forEach(box => result.add(box));
    return result;
}

// Notes

function notesPage(settings, window) {
    const hour12 = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'})
        .get_string('clock-format') === '12h';
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const change = (note, next) => saveNotes(settings, loadNotes(settings).flatMap(
        other => same(other, note) ? next ? [next] : [] : [other]));
    const undoable = (title, before) => {
        const toast = new Adw.Toast({title, button_label: 'Undo'});
        toast.connect('button-clicked', () => saveNotes(settings, before));
        window.add_toast(toast);
    };

    const add = new Adw.EntryRow({title: 'Add a note, like: call mom 3pm', show_apply_button: true});
    const save = () => {
        const text = add.text.trim();
        if (!text)
            return;
        const {text: clean, due} = parseReminder(text, Date.now() / 1000);
        saveNotes(settings, [...loadNotes(settings), [clean, false, due, '']]);
        empty(add);
        window.add_toast(new Adw.Toast({
            title: due ? `The cat will remind you: ${when(due, hour12)}` : 'Saved without a reminder',
        }));
    };
    add.connect('apply', save);
    add.connect('entry-activated', save);

    const open = new Adw.PreferencesGroup({title: 'To do'});
    const finished = new Adw.PreferencesGroup({title: 'Finished'});
    const clear = new Gtk.Button({label: 'Clear finished', css_classes: ['flat']});
    clear.connect('clicked', () => {
        const before = loadNotes(settings);
        saveNotes(settings, before.filter(([, done]) => !done));
        undoable('Finished notes cleared', before);
    });
    finished.header_suffix = clear;

    const row = note => {
        const [text, done, due, id] = note;
        const edit = new Adw.EntryRow({
            title: due && !done ? when(Math.abs(due), hour12) : done ? 'Done' : 'No reminder',
            text,
            show_apply_button: true,
        });
        const check = new Gtk.CheckButton({active: done, valign: Gtk.Align.CENTER});
        check.update_property([Gtk.AccessibleProperty.LABEL], [`Done: ${text}`]);
        check.connect('toggled', () => change(note, [text, check.active, due, id]));
        edit.add_prefix(check);
        edit.connect('apply', () => {
            const typed = edit.text.trim();
            if (!typed) {
                edit.text = text;
                return;
            }
            const next = parseReminder(typed, Date.now() / 1000);
            change(note, [next.text, done, next.due || due, id]);
        });
        if (due && !done) {
            edit.add_suffix(iconButton('alarm-symbolic', 'Remove the reminder',
                () => change(note, [text, done, 0, id])));
        }
        edit.add_suffix(iconButton('user-trash-symbolic', 'Delete this note', () => {
            const before = loadNotes(settings);
            change(note, null);
            undoable('Note deleted', before);
        }));
        return edit;
    };

    let shown = null, rows = [];
    const draw = () => {
        const notes = loadNotes(settings);
        if (same(notes, shown))
            return;
        shown = notes;
        rows.forEach(([box, child]) => box.remove(child));
        rows = notes.map(note => [note[1] ? finished : open, row(note)]);
        if (!notes.some(([, done]) => !done)) {
            rows.push([open, new Adw.ActionRow({
                title: 'Nothing to do',
                subtitle: 'Write something above. Add a time and the cat reminds you.',
            })]);
        }
        rows.forEach(([box, child]) => box.add(child));
        finished.visible = notes.some(([, done]) => done);
    };
    settings.connect('changed::items', draw);
    draw();
    return page('Notes', 'view-list-symbolic', [logo(settings), group('', [add]), open, finished]);
}

// Looks

function looksPage(settings) {
    const name = new Adw.EntryRow({
        title: 'Name', text: settings.get_string('name'), show_apply_button: true, max_length: 20,
    });
    name.connect('apply', () => settings.set_string('name', name.text.trim()));

    const colours = new Adw.ActionRow({title: 'Colour'});
    let first = null;
    const buttons = Object.entries(COLOURS).map(([label, value]) => {
        const button = new Gtk.ToggleButton({
            group: first, tooltip_text: label, valign: Gtk.Align.CENTER,
            css_classes: ['circular', 'pet-cat-colour', value], margin_start: 4, margin_end: 4,
        });
        first ??= button;
        button.update_property([Gtk.AccessibleProperty.LABEL], [label]);
        colours.add_suffix(button);
        return [button, value];
    });
    const show = () => buttons.forEach(([button, value]) => {
        button.active = value === settings.get_string('colour');
    });
    show();
    buttons.forEach(([button, value]) => button.connect('toggled', () => {
        if (button.active)
            settings.set_string('colour', value);
    }));
    settings.connect('changed::colour', show);

    return page('Looks', 'applications-graphics-symbolic', [
        logo(settings),
        group('', [
            toggle(settings, 'shown', 'Show cat', 'Hiding the cat also stops the timer'),
            name,
            colours,
            choice(settings, 'size', 'Size', {Small: 'small', Medium: 'medium', Large: 'large'}),
        ]),
        group('Play', [
            toggle(settings, 'follow-mouse', 'Follow and tap my mouse', 'Only while no timer is running'),
            toggle(settings, 'dance', 'Dance to music'),
        ]),
    ]);
}

// Timer

function timerPage(settings) {
    const sites = new Adw.PreferencesGroup({
        title: 'Focus guard',
        description: 'The cat covers these sites while you focus. Write the name shown on the browser tab.',
    });
    const read = () => settings.get_string('guard-sites').split(',').map(s => s.trim()).filter(Boolean);
    const write = list => settings.set_string('guard-sites', list.join(', '));
    const add = new Adw.EntryRow({title: 'Add a site, like: YouTube', show_apply_button: true});
    const save = () => {
        const typed = add.text.split(',').map(s => s.trim()).filter(Boolean);
        const known = read().map(s => s.toLowerCase());
        write([...read(), ...typed.filter(s => !known.includes(s.toLowerCase()))]);
        empty(add);
    };
    add.connect('apply', save);
    add.connect('entry-activated', save);
    sites.add(toggle(settings, 'guard', 'Cover distracting sites'));
    sites.add(add);

    let rows = [];
    const draw = () => {
        rows.forEach(row => sites.remove(row));
        rows = read().map(site => {
            const row = new Adw.ActionRow({title: site, use_markup: false});
            row.add_suffix(iconButton('list-remove-symbolic', `Remove ${site}`,
                () => write(read().filter(other => other !== site))));
            return row;
        });
        rows.forEach(row => sites.add(row));
    };
    settings.connect('changed::guard-sites', draw);
    draw();

    return page('Timer', 'alarm-symbolic', [
        group('', [
            number(settings, 'focus-minutes', 'Focus', 'Minutes'),
            number(settings, 'break-minutes', 'Break', 'Minutes. Three times as long after every 4th round'),
            toggle(settings, 'milliseconds', 'Show milliseconds'),
            toggle(settings, 'follow-in-breaks', 'Follow me during breaks', 'Until you stop using the computer'),
        ]),
        sites,
    ]);
}

// Reminders

function remindersPage(settings) {
    const accounts = new Adw.ActionRow({
        title: 'Google account', subtitle: 'Connect or disconnect it in GNOME Settings', activatable: true,
    });
    accounts.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
    accounts.connect('activated', () =>
        GLib.spawn_command_line_async('gnome-control-center online-accounts'));

    return page('Reminders', 'preferences-system-notifications-symbolic', [
        group('Google', [
            accounts,
            toggle(settings, 'calendar', 'Calendar events and tasks', 'The cat tells you what is planned'),
            number(settings, 'event-minutes', 'Remind me before events', 'Minutes'),
            toggle(settings, 'sync-tasks', 'Sync notes with Google Tasks',
                'Sends all open notes to Google, and brings open tasks here'),
        ], 'Google keeps the date of a task but not its time. Tasks added in Google remind you at 9:00. ' +
            'Deleting a note here marks its task as finished in Google.'),
        group('Care', [
            toggle(settings, 'care-reminders', 'Water, eyes and bedtime'),
            toggle(settings, 'laptop-warnings', 'Battery, RAM and storage'),
        ]),
    ]);
}
