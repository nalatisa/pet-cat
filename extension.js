import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {getPointerWatcher} from 'resource:///org/gnome/shell/ui/pointerWatcher.js';

import {Events, daySummary, dueTasks, fetchTasks, startingWithin} from './agenda.js';
import {Alarm, Brain, partOfDay} from './brain.js';
import {TimerCard} from './card.js';
import {Cover, closeTab} from './cover.js';
import {blockedSite, isBrowser} from './guard.js';
import {Laptop, hungriestApp} from './laptop.js';
import {parseReminder} from './reminders.js';
import {FISH_HEIGHT, FISH_WIDTH, HEIGHT, WIDTH, furAndOutline, paint, paintFish} from './sprites.js';

const PIXEL = {small: 3, medium: 4, large: 6}; // screen px per sprite pixel
const STEP_MS = 42;
const LEG_STEPS = 3; // moves per change of legs
const STROLL = 2; // px per step
const TROT = 6;
const MOUSE_GAP = 60;
const MOUSE_FAR = 220;
const RUN = 11;
const DASH = 24;
const PAW = 13; // sprite row of the tapping paw
const TAP_MS = 150;
const TAPS = ['tapUp', 'tapDown', 'tapUp', 'tapDown', 'tapDown', 'tapDown', 'tapDown', 'tapDown'];
const TAP_SECONDS = 8;
const TAP_REACH = 24; // the mouse may move this far before the cat gets up
const FOLLOW_SECONDS = 60; // of a still mouse, then the cat wanders off
const LOOK_SECONDS = 5 * 60;
const EVENT_SECONDS = 60;
const AGENDA_WAIT = 20; // after login, while calendars load
const TASKS_EVERY = 5 * 60;
const PLAY_SECONDS = 20;
const PET_TRAVEL = 250; // px of stroking that counts as petting
const DRAG_START = 8;
const MILLIS_MS = 47; // not a round number, so the last digit keeps changing
const CHEW_MS = 180;
const CHEWS = 3; // per bite
const BITE = 3; // fish columns
const DANCE_SECONDS = 8;
const DANCE_AGAIN = 60;
const RING_SECONDS = 60;
const RING_AGAIN = 5 * 60;
const SNOOZE = 10 * 60;

const TIPS = [
    'Drink a glass of water. I will wait here.',
    'A short walk would be nice. Even five minutes.',
    'It is okay to stop for today. The work will still be there.',
];

const CHEERS = [
    'You did it!',
    'One less thing to carry.',
    'Done and done. Proud of you.',
];

const KIND_WORDS = [
    'You are doing better than you think.',
    'Small steps still count.',
    'I like sitting here with you.',
    'You do not have to finish everything today.',
    'Slow is fine. I nap 16 hours a day.',
    'Shoulders down, jaw loose. Better?',
];

// Lives outside the class so the timer survives the screen lock,
// which disables and re-enables extensions.
const brain = new Brain();
const alarms = {
    battery: new Alarm(v => v !== null && v <= 20, v => v === null || v > 25),
    ram: new Alarm(v => v >= 90, v => v < 80),
    disk: new Alarm(v => v >= 90, v => v < 88),
};
const told = {hello: false, night: false, reminders: new Set(), events: new Set(), day: ''};

const clock = () => Date.now() / 1000;
const pick = list => list[Math.floor(Math.random() * list.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const minutes = s => `${Math.round(s / 60)} min`;
const shorten = (text, n = 40) => text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text;

export default class PetCat extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._moveOldTodos();
        this._pose = 'sit';
        this._flip = false;
        this._target = null;
        this._say = null;
        this._mode = null;
        this._breath = null;
        this._stretchUntil = 0;
        this._restlessAt = 0;
        this._stepId = 0;
        this._holdId = 0;
        this._held = false;
        this._dragged = false;
        this._petUntil = 0;
        this._stroke = {x: 0, at: 0, travel: 0};
        this._game = null;
        this._notices = [];
        this._millisId = 0;
        this._danceUntil = 0;
        this._danceAt = 0;
        this._laptop = new Laptop();
        this._ring = null;
        this._legs = 0;
        this._tapId = 0;
        this._tapUntil = 0;
        this._mouseAt = 0;
        this._allowUntil = 0;
        this._caught = null;
        this._events = new Events();
        this._tasks = [];
        this._tasksAt = 0;
        this._agendaAt = clock() + AGENDA_WAIT;

        // Kept at 1x1 with its children overflowing: GNOME's drag and drop also
        // hits non-reactive actors, so a full-screen layer would swallow every drop.
        this._world = new St.Widget({width: 1, height: 1});
        Main.layoutManager.addTopChrome(this._world, {trackFullscreen: true});

        this._area = new St.DrawingArea();
        this._area.connect('repaint', area => {
            const cr = area.get_context();
            paint(cr, this._pose, this._flip, this._px, this._settings.get_string('colour'));
            cr.$dispose();
        });
        this._cat = new St.Button({
            child: this._area,
            can_focus: false,
            accessible_name: 'Pet cat',
        });
        this._cat.set_pivot_point(0.5, 1);
        this._cat.connect('clicked', () => this._clicked());
        this._cat.connect('motion-event', (_cat, event) => this._stroked(event));
        this._cat.connect('notify::hover', () => this._second());
        this._cat.connect('notify::pressed', () => this._pressed());
        this._bubble = new St.Label({style_class: 'pet-cat-bubble', visible: false});
        this._world.add_child(this._cat);
        this._bubble.clutter_text.line_wrap = true;
        this._bubble.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._world.add_child(this._bubble);
        this._card = new TimerCard(this.path);
        this._world.add_child(this._card.actor);
        this._cover = new Cover(this._world, {
            close: () => {
                // Only if the page is still in front; Ctrl+W must not reach anything else.
                if (this._distraction(clock()))
                    closeTab();
            },
            allow: () => {
                this._allowUntil = clock() + LOOK_SECONDS;
                this._second();
            },
        });

        this._menu = new PopupMenu.PopupMenu(this._cat, 0.5, St.Side.BOTTOM);
        this._menu.actor.hide();
        Main.uiGroup.add_child(this._menu.actor);
        this._menus = new PopupMenu.PopupMenuManager(this._cat);
        this._menus.addMenu(this._menu);

        global.display.connectObject('workareas-changed', () => this._layout(), this);
        // Out of the way while windows are dragged between workspaces.
        Main.overview.connectObject(
            'showing', () => this._second(),
            'hidden', () => this._second(), this);
        this._settings.connectObject(
            'changed::colour', () => this._area.queue_repaint(),
            'changed::size', () => this._layout(),
            'changed::shown', () => this._toggled(),
            'changed::focus-minutes', () => this._setLengths(),
            'changed::break-minutes', () => this._setLengths(),
            'changed::care-reminders', () => this._setLengths(), this);
        this._setLengths();
        this._addPanelButton();
        this._layout();
        this._place(this._corner());

        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._second();
            return GLib.SOURCE_CONTINUE;
        });
        this._watch = getPointerWatcher().addWatch(100, () => this._mouseMoved());
        this._second();
    }

    disable() {
        this._watch.remove();
        this._watch = null;
        this._stopTapping();
        GLib.source_remove(this._tickId);
        this._tickId = 0;
        this._halt();
        if (this._holdId)
            GLib.source_remove(this._holdId);
        this._holdId = 0;
        this._stopMillis();
        this._endGame();
        global.display.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._settings.disconnectObject(this);
        this._settings = this._desktop = null;
        this._button.destroy();
        this._button = null;
        this._menu.destroy();
        this._menu = null;
        this._menus = null;
        this._world.destroy();
        this._world = this._cat = this._area = this._bubble = this._card = this._cover = this._laptop = null;
    }

    // Top bar icon

    _addPanelButton() {
        this._button = new PanelMenu.Button(0.5, 'Pet Cat');
        this._button.add_child(new St.Icon({
            gicon: Gio.icon_new_for_string(`${this.path}/cat-symbolic.svg`),
            style_class: 'system-status-icon',
        }));
        const {menu} = this._button;
        const heading = text => menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(text));
        menu.addMenuItem(this._switch('Show cat', 'shown'));

        heading('Looks');
        const nameItem = this._entry('Type a name, then Enter', this._settings.get_string('name'), 20, {
            changed: text => this._settings.set_string('name', text),
            enter: () => {
                menu.close();
                const name = this._settings.get_string('name');
                if (!name)
                    return;
                this._tell(`${name}? I love it! That is me now.`, 6);
                this._hearts();
                this._second();
            },
        });
        nameItem.insert_child_at_index(
            new St.Label({text: 'Name', y_align: Clutter.ActorAlign.CENTER}), 1);
        menu.addMenuItem(nameItem);
        menu.addMenuItem(this._choice('Colour', 'colour', {
            White: 'white', Black: 'black', Grey: 'grey', Orange: 'orange',
        }));
        menu.addMenuItem(this._choice('Size', 'size', {
            Small: 'small', Medium: 'medium', Large: 'large',
        }));

        heading('Timer');
        menu.addMenuItem(this._choice('Focus length', 'focus-minutes', {
            '15 min': 15, '25 min': 25, '45 min': 45, '60 min': 60,
        }));
        menu.addMenuItem(this._choice('Break length', 'break-minutes', {
            '5 min': 5, '10 min': 10, '15 min': 15,
        }));
        menu.addMenuItem(this._switch('Show milliseconds', 'milliseconds'));
        menu.addMenuItem(this._switch('Follow me during breaks', 'follow-in-breaks'));

        heading('Focus guard');
        menu.addMenuItem(this._switch('Cover distracting sites', 'guard'));
        const sites = this._entry('Instagram, TikTok', this._settings.get_string('guard-sites'), 300, {
            changed: text => this._settings.set_string('guard-sites', text),
            enter: () => menu.close(),
        });
        sites.insert_child_at_index(
            new St.Label({text: 'Sites', y_align: Clutter.ActorAlign.CENTER}), 1);
        menu.addMenuItem(sites);

        heading('Company');
        menu.addMenuItem(this._switch('Follow and tap my mouse', 'follow-mouse'));
        menu.addMenuItem(this._switch('Calendar events and tasks', 'calendar'));
        menu.addMenuItem(this._choice('Remind me before events', 'event-minutes', {
            '5 min': 5, '10 min': 10, '15 min': 15, '30 min': 30, '1 hour': 60,
        }));
        menu.addMenuItem(this._switch('Water, eyes and bedtime', 'care-reminders'));
        menu.addMenuItem(this._switch('Battery, RAM and storage', 'laptop-warnings'));
        menu.addMenuItem(this._switch('Dance to music', 'dance'));
        Main.panel.addToStatusArea(this.uuid, this._button);
    }

    _switch(label, key) {
        const item = new PopupMenu.PopupSwitchMenuItem(label, this._settings.get_boolean(key));
        item.connect('toggled', (_item, on) => this._settings.set_boolean(key, on));
        this._settings.connectObject(`changed::${key}`,
            () => item.setToggleState(this._settings.get_boolean(key)), item);
        return item;
    }

    // options maps menu labels to setting values.
    _choice(label, key, options) {
        const sub = new PopupMenu.PopupSubMenuMenuItem(label);
        const type = this._settings.get_value(key).get_type_string();
        const items = Object.entries(options).map(([name, value]) => [value,
            sub.menu.addAction(name, () =>
                this._settings.set_value(key, new GLib.Variant(type, value)))]);
        const mark = () => {
            const current = this._settings.get_value(key).deepUnpack();
            items.forEach(([value, item]) => item.setOrnament(
                value === current ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE));
        };
        this._settings.connectObject(`changed::${key}`, mark, sub);
        mark();
        return sub;
    }

    _entry(hint, text, length, {changed, enter}) {
        const item = new PopupMenu.PopupBaseMenuItem({activate: false, can_focus: false});
        const entry = new St.Entry({
            style_class: 'pet-cat-entry',
            hint_text: hint,
            accessible_name: hint,
            text,
            can_focus: true,
            x_expand: true,
        });
        entry.clutter_text.max_length = length;
        if (changed)
            entry.clutter_text.connect('text-changed', () => changed(entry.text.trim()));
        entry.clutter_text.connect('activate', () => enter(entry));
        item.add_child(entry);
        return item;
    }

    // A running round keeps its length; the next one uses the new setting.
    _setLengths() {
        brain.focusLength = this._settings.get_int('focus-minutes') * 60;
        brain.breakLength = this._settings.get_int('break-minutes') * 60;
        brain.care = this._settings.get_boolean('care-reminders');
    }

    // Switching the cat off also stops the timer; switching it on ends "Hide for 1 hour".
    _toggled() {
        brain.stop(clock());
        brain.hiddenUntil = 0;
        this._say = null;
        this._endGame();
        this._menu.close();
        this._second();
    }

    // Geometry. Positions are relative to the primary monitor.

    _layout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._px = PIXEL[this._settings.get_string('size')] *
            St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._w = WIDTH * this._px;
        this._h = HEIGHT * this._px;
        this._area.set_size(this._w, this._h);
        const work = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this._world.set_position(monitor.x, monitor.y);
        this._left = work.x - monitor.x;
        this._top = work.y - monitor.y;
        this._right = this._left + work.width - this._w;
        this._floor = this._top + work.height - this._h;
        this._target = null;
        this._place(this._cat);
    }

    _corner() {
        return {x: this._right - 24, y: this._floor};
    }

    _middle() {
        return {x: (this._left + this._right) / 2, y: (this._top + this._floor) / 2};
    }

    _pointer() {
        const [x, y] = global.get_pointer();
        return {x: x - this._world.x, y: y - this._world.y};
    }

    _place({x, y}) {
        this._cat.set_position(
            Math.round(clamp(x, this._left, this._right)),
            Math.round(clamp(y, this._top, this._floor)));
        this._placeBubble();
    }

    _placeBubble() {
        for (const actor of [this._bubble, this._card.actor]) {
            if (!actor.visible)
                continue;
            const [, w] = actor.get_preferred_width(-1);
            const [, h] = actor.get_preferred_height(w);
            // Breathing scales the cat up to 1.2, so leave room above it.
            let y = this._cat.y - h - this._h * 0.25;
            if (y < this._top)
                y = this._cat.y + this._h + 8;
            const x = this._cat.x + (this._w - w) / 2;
            actor.set_position(
                Math.round(clamp(x, this._left, this._right + this._w - w)), Math.round(y));
        }
    }

    // Movement

    _goTo({x, y}, speed = TROT, follow = false) {
        if (!St.Settings.get().enable_animations)
            return;
        x = clamp(x, this._left, this._right);
        y = clamp(y, this._top, this._floor);
        if (Math.hypot(x - this._cat.x, y - this._cat.y) < 2)
            return;
        this._stopTapping();
        this._target = {x, y, speed, follow};
        this._stepId ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, STEP_MS, () => this._step());
    }

    _step() {
        if (!this._target || this._menu.isOpen || this._held) {
            this._target = null;
            this._stepId = 0;
            this._draw('sit');
            return GLib.SOURCE_REMOVE;
        }
        if (this._target.follow) {
            if (!this._canFollow()) {
                this._target = null;
                return GLib.SOURCE_CONTINUE; // the next step ends the walk
            }
            const spot = this._inReach();
            const away = Math.hypot(spot.x - this._cat.x, spot.y - this._cat.y);
            this._target = {...spot, follow: true, speed: clamp(away * 0.12, TROT, DASH)};
        }
        const {x, y, speed, follow} = this._target;
        const dx = x - this._cat.x, dy = y - this._cat.y;
        const far = Math.hypot(dx, dy);
        if (Math.abs(dx) > 1)
            this._flip = dx < 0;
        if (far <= speed) {
            this._place(this._target);
            this._target = null;
            if (follow) {
                this._stepId = 0;
                this._tap();
                return GLib.SOURCE_REMOVE;
            }
        } else {
            this._place({x: this._cat.x + dx / far * speed, y: this._cat.y + dy / far * speed});
        }
        this._legs = (this._legs + 1) % (2 * LEG_STEPS);
        this._draw(this._legs < LEG_STEPS ? 'walk1' : 'walk2');
        return GLib.SOURCE_CONTINUE;
    }

    _halt() {
        this._target = null;
        if (this._stepId)
            GLib.source_remove(this._stepId);
        this._stepId = 0;
    }

    // Trots to a spot beside the mouse, never under it.
    _visitMouse() {
        const p = this._pointer();
        const from = this._target ?? this._cat;
        if (Math.hypot(from.x + this._w / 2 - p.x, from.y + this._h / 2 - p.y) < MOUSE_FAR)
            return;
        this._goTo(this._beside(p, MOUSE_GAP));
    }

    _beside(p, gap) {
        const left = p.x - gap - this._w;
        const right = p.x + gap;
        let x = this._cat.x < p.x ? left : right;
        if (x < this._left)
            x = right;
        else if (x > this._right)
            x = left;
        return {x, y: p.y - this._h / 2};
    }

    // Following the mouse, and tapping it once it stops.

    _canFollow() {
        return this._settings.get_boolean('follow-mouse') && brain.mode === 'free' &&
            this._cat.visible && !this._cat.hover && !this._held && !this._holdId &&
            !this._game && !this._ring && !this._menu.isOpen && clock() >= this._petUntil &&
            St.Settings.get().enable_animations;
    }

    // Where the front paw touches the mouse.
    _inReach() {
        const p = this._pointer();
        const {x, y} = {...this._beside(p, 4), y: p.y - PAW * this._px};
        return {x: clamp(x, this._left, this._right), y: clamp(y, this._top, this._floor)};
    }

    _mouseMoved() {
        this._mouseAt = clock();
        if (!this._canFollow())
            return;
        this._napping = false;
        if (this._target?.follow)
            return;
        const {x, y} = this._inReach();
        if (Math.hypot(x - this._cat.x, y - this._cat.y) > TAP_REACH)
            this._goTo({x, y}, TROT, true);
        else if (!this._stepId)
            this._tap();
    }

    _tap() {
        this._tapUntil = clock() + TAP_SECONDS;
        let beat = 0;
        this._tapId ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, TAP_MS, () => {
            if (!this._canFollow() || clock() >= this._tapUntil) {
                this._tapId = 0;
                this._draw('sit');
                return GLib.SOURCE_REMOVE;
            }
            this._flip = this._cat.x + this._w / 2 > this._pointer().x;
            this._draw(TAPS[beat++ % TAPS.length]);
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopTapping() {
        if (this._tapId)
            GLib.source_remove(this._tapId);
        this._tapId = 0;
    }

    _draw(pose) {
        if (pose === this._pose && this._flip === this._drawnFlip)
            return;
        this._pose = pose;
        this._drawnFlip = this._flip;
        this._area.queue_repaint();
    }

    _rest(asleep) {
        if (this._stepId || this._tapId)
            return;
        const still = !St.Settings.get().enable_animations;
        if (clock() < this._petUntil && !asleep)
            this._draw('blink');
        else if (asleep)
            this._draw(this._pose === 'sleep1' && !still ? 'sleep2' : 'sleep1');
        else
            this._draw(!still && Math.random() < 0.2 ? 'blink' : 'sit');
    }

    // Behaviour, once a second

    _second() {
        const now = clock();
        const idle = global.backend.get_core_idle_monitor().get_idletime() / 1000;
        const shown = this._settings.get_boolean('shown');
        this._checkReminders(now);
        this._checkAgenda(now);
        if (shown)
            this._react(brain.tick(now, idle), now);
        if (shown)
            this._notice(now);

        const hidden = !shown || Main.overview.visible || now < brain.hiddenUntil;
        this._cat.visible = !hidden;
        if (hidden) {
            this._halt();
            this._endGame();
            this._showBubble('');
            this._showCard(false);
            this._cover.hide();
            this._caught = null;
            return;
        }
        this._guard(now);

        const entered = this._mode !== brain.mode;
        this._mode = brain.mode;
        if (brain.mode !== 'breathe' && this._breath) {
            this._breath = null;
            this._cat.ease({scale_x: 1, scale_y: 1, duration: 500});
        }

        if (brain.mode === 'focus' || brain.mode === 'breathe')
            this._endGame();

        let text = '';
        if (this._held) {
            text = 'Wheee!';
        } else if (this._menu.isOpen) {
            this._rest(false);
        } else if (this._ring && brain.mode !== 'breathe' && now >= this._ring.at) {
            text = this._ringing(now);
        } else if (this._game) {
            text = this._game.play(now) ?? '';
        } else if (brain.pausedLeft !== null) {
            this._rest(false);
        } else {
            text = this[`_${brain.mode}`](now, idle, entered) ?? '';
        }

        if (brain.mode === 'free' && this._cat.hover)
            text ||= this._settings.get_string('name');
        if (this._dancing(now))
            text ||= '♪ ♫';
        if (now >= (this._say?.until ?? 0) && this._notices.length)
            this._tell(this._notices.shift(), 10, now);
        if (this._say && now < this._say.until && !this._ring?.loud)
            text = this._say.text;
        if (this._menu.isOpen)
            text = '';
        this._showBubble(text);
        this._showCard(!text && !this._menu.isOpen &&
            (brain.mode === 'focus' || brain.mode === 'break'));
    }

    _react(event, now) {
        if (event === 'break')
            this._tell('Focus done. Come stretch with me?', 15, now);
        else if (event === 'longbreak')
            this._tell(`Four rounds done! Take a long break, ${minutes(brain.left(now))}.`, 15, now);
        else if (event === 'breathed') {
            this._tell(pick(TIPS), 30, now);
            this._restlessAt = now + 30;
        } else if (event === 'nudge') {
            this._tell('You have been at it for a while. Rest a little?', 30, now);
            this._visitMouse();
            this._restlessAt = now + 40;
        } else if (event === 'eyes') {
            this._notices.push('Look at something far away for 20 seconds. Your eyes need it.');
        } else if (event === 'water') {
            this._notices.push('Time for some water. I had mine already.');
        }
    }

    // Things the cat brings up by itself. They queue up instead of talking over each other.
    _notice(now) {
        const hour = new Date().getHours();
        const part = partOfDay(hour);
        const [task] = this._openTodos();

        if (!told.hello) {
            told.hello = true;
            const name = this._settings.get_string('name');
            const hello = (part === 'night' ? 'You are up late.' : `Good ${part}!`) +
                (name ? ` ${name} here.` : '');
            this._notices.push(task
                ? `${hello} First on your list: ${shorten(task)}`
                : `${hello} Click me if you want to write down what to do.`);
        }

        if (part !== 'night') {
            told.night = false;
        } else if (!told.night && brain.care && brain.mode !== 'focus' && brain.mode !== 'breathe' &&
            now >= brain.hiddenUntil) {
            told.night = true;
            this._notices.push('Yaaawn. It is late. Shall we stop for today?');
        }

        this._laptop.tick();
        if (!this._settings.get_boolean('laptop-warnings'))
            return;
        const {battery, ram, disk} = this._laptop;
        if (alarms.battery.check(battery))
            this._notices.push(`I am hungry, and so is your laptop. Battery is at ${Math.round(battery)}%.`);
        if (alarms.disk.check(disk))
            this._notices.push(`Your storage is ${Math.floor(disk)}% full. Maybe empty the trash?`);
        if (alarms.ram.check(ram)) {
            const full = `Your RAM is ${Math.floor(ram)}% full.`;
            hungriestApp().then(
                ({name, gb}) => this._notices.push(`${full} ${name} is using the most, ${gb} GB.`),
                () => this._notices.push(full));
        }
    }

    // Reminders. A GNOME notification goes out once for each, so none is missed
    // while the cat is hidden. The cat itself keeps asking until it is clicked.

    // Calendar events and Google tasks

    _calendar(now) {
        return this._settings.get_boolean('calendar')
            ? this._events.get(Main.panel.statusArea.dateMenu, now) : [];
    }

    _checkAgenda(now) {
        if (!this._settings.get_boolean('calendar'))
            return;
        if (now >= this._tasksAt) {
            this._tasksAt = now + TASKS_EVERY;
            fetchTasks().then(tasks => {
                this._tasks = tasks;
            }, e => console.warn(`Pet Cat could not read tasks: ${e.message}`));
        }

        const events = this._calendar(now);
        const lead = this._settings.get_int('event-minutes') * 60;
        for (const {id, date, summary} of startingWithin(events, now, lead)) {
            const key = `${id} ${date.getTime()}`;
            if (told.events.has(key))
                continue;
            told.events.add(key);
            const time = this._when(date / 1000);
            const wait = Math.ceil((date / 1000 - now) / 60);
            Main.notify(summary, `Starts at ${time}`);
            this._tell(`${shorten(summary, 60)} starts in ${wait} min, at ${time}.`, EVENT_SECONDS, now);
            this._hop();
        }

        // Once a day, when you are not busy.
        const today = new Date(now * 1000).toDateString();
        if (told.day === today || now < this._agendaAt || new Date(now * 1000).getHours() < 5 ||
            brain.mode === 'focus' || brain.mode === 'breathe' || now < brain.hiddenUntil)
            return;
        const day = daySummary(events.map(e => ({...e, summary: shorten(e.summary)})),
            dueTasks(this._tasks, now).map(task => shorten(task)), now, at => this._when(at));
        if (day) {
            told.day = today;
            this._notices.push(day);
        }
    }

    _startFocus(now) {
        brain.start(now);
        const [event] = startingWithin(this._calendar(now), now, brain.focusLength);
        if (event) {
            this._tell(`${shorten(event.summary, 60)} starts at ${this._when(event.date / 1000)}, ` +
                'before this timer ends.', 10, now);
        }
    }

    _dueTodos(now) {
        return this._todos.filter(([, done, due]) => !done && due > 0 && due <= now);
    }

    _checkReminders(now) {
        const due = this._dueTodos(now);
        for (const [text, , at] of due) {
            const key = `${at} ${text}`;
            if (told.reminders.has(key))
                continue;
            told.reminders.add(key);
            Main.notify(text, `Reminder for ${this._when(at)}`);
            this._ring = {at: now, loud: false};
        }
        if (!due.length)
            this._ring = null;
        else
            this._ring ??= {at: now, loud: false};
    }

    _ringing(now) {
        const due = this._dueTodos(now);
        if (!this._ring.loud) {
            this._ring.loud = true;
            this._endGame();
            this._halt();
            this._visitMouse();
            if (!this._stepId)
                this._hop();
        }
        if (now >= this._ring.at + RING_SECONDS)
            this._ring = {at: now + RING_AGAIN, loud: false};
        this._rest(false);
        const [[text, , at]] = due;
        return due.length === 1
            ? `${this._when(at)}: ${shorten(text, 60)}. Click me when you have seen this.`
            : `${due.length} reminders: ${due.map(([t]) => shorten(t, 25)).join(', ')}. Click me.`;
    }

    // Clicking the cat means the reminders were seen.
    _seeReminders(now) {
        const due = this._dueTodos(now);
        if (due.length) {
            this._todos = this._todos.map(([text, done, at]) =>
                [text, done, !done && at > 0 && at <= now ? -at : at]);
        }
        this._ring = null;
        return due.map(([text, , at]) => [text, -at]);
    }

    _when(due) {
        const date = new Date(due * 1000);
        const time = date.toLocaleTimeString([], {
            hour: 'numeric', minute: '2-digit',
            hour12: this._desktop.get_string('clock-format') === '12h',
        });
        const midnight = d => new Date(d).setHours(0, 0, 0, 0);
        const days = Math.round((midnight(date) - midnight(Date.now())) / 86400000);
        if (days === 0)
            return time;
        if (days === 1)
            return `Tomorrow ${time}`;
        return `${date.toLocaleDateString([], {day: 'numeric', month: 'short'})} ${time}`;
    }

    // A short dance when music starts, then again every minute while it plays.
    _dancing(now) {
        if (!this._settings.get_boolean('dance') || !this._laptop.playing) {
            this._danceAt = 0;
            return false;
        }
        const free = brain.mode !== 'focus' && brain.mode !== 'breathe' && !this._game &&
            !this._held && !this._stepId && !this._tapId && !this._menu.isOpen;
        if (!free || !St.Settings.get().enable_animations)
            return false;
        if (now >= this._danceAt) {
            this._danceAt = now + DANCE_AGAIN;
            this._danceUntil = now + DANCE_SECONDS;
            this._restlessAt = Math.max(this._restlessAt, this._danceUntil);
            this._napping = false;
        }
        if (now >= this._danceUntil)
            return false;
        this._flip = !this._flip;
        this._draw('walk2');
        this._hop();
        return true;
    }

    _hop() {
        this._cat.ease({
            translation_y: -3 * this._px,
            duration: 180,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => this._cat.ease({
                translation_y: 0,
                duration: 180,
                mode: Clutter.AnimationMode.EASE_IN_QUAD,
            }),
        });
    }

    _focus(now) {
        this._goTo(this._corner());
        this._rest(!this._caught);
        return this._caught && now < this._caught.at + 4 ? 'Hey! We are studying.' : '';
    }

    // Focus guard

    // The distracting page in front of you, or null.
    _distraction(now) {
        if (brain.mode !== 'focus' || brain.pausedLeft !== null || now < this._allowUntil ||
            !this._settings.get_boolean('guard'))
            return null;
        const win = global.display.focus_window;
        if (!win || !isBrowser(win.get_wm_class()))
            return null;
        const site = blockedSite(win.get_title(), this._settings.get_string('guard-sites'));
        return site && {site, win};
    }

    _guard(now) {
        // An open menu takes the focus away from the window.
        if (this._menu.isOpen || this._button.menu.isOpen)
            return;
        const found = this._distraction(now);
        if (!found) {
            this._cover.hide();
            this._caught = null;
            return;
        }
        const {scale_factor: scale} = St.ThemeContext.get_for_stage(global.stage);
        this._cover.show(found.site, brain.left(now), found.win.get_frame_rect(), scale);
        if (this._caught)
            return;
        this._caught = {at: now};
        if (!St.Settings.get().enable_animations)
            return;
        const p = this._pointer();
        this._flip = p.x < this._cat.x + this._w / 2;
        this._cover.reach(
            {x: this._cat.x + this._w / 2, y: this._cat.y + this._h * 0.65}, p, 5 * this._px,
            furAndOutline(this._settings.get_string('colour')));
    }

    _break(now, idle, entered) {
        if (entered) {
            this._halt();
            this._stretchUntil = now + 2;
            this._draw('stretch');
        }
        if (now < this._stretchUntil)
            return '';
        if (this._stretchUntil) {
            this._stretchUntil = 0;
            this._goTo(this._middle());
        } else if (this._settings.get_boolean('follow-in-breaks') && brain.pestering(now, idle)) {
            this._visitMouse();
            this._rest(false);
            return Math.floor(now / 5) % 2 ? 'Meow!' : 'Meow. It is still break time.';
        }
        this._rest(false);
        return '';
    }

    _ready() {
        this._goTo(this._corner());
        this._rest(false);
        const [task] = this._openTodos();
        return task
            ? `Click me when you are ready. Next up: ${shorten(task)}`
            : 'Ready for another round? Click me.';
    }

    _breathe(now, idle, entered) {
        if (entered)
            this._goTo(this._middle());
        this._rest(false);
        const breath = brain.breath(now);
        if (breath !== this._breath) {
            this._breath = breath;
            const scale = breath === 'in' ? 1.2 : 1;
            this._cat.ease({
                scale_x: scale,
                scale_y: scale,
                duration: breath === 'in' ? 4000 : 6000,
                mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            });
        }
        return breath === 'in' ? 'Breathe in...' : 'And slowly out...';
    }

    _free(now) {
        this._rest(this._napping);
        if (this._canFollow() && now < this._mouseAt + FOLLOW_SECONDS) {
            this._restlessAt = this._mouseAt + FOLLOW_SECONDS;
            return;
        }
        if (this._stepId || now < this._restlessAt)
            return;
        this._restlessAt = now + 15 + Math.random() * 30;
        const nap = {morning: 0.45, afternoon: 0.1, evening: 0.25, night: 0.45}[
            partOfDay(new Date().getHours())];
        const mood = Math.random();
        this._napping = mood > 1 - nap;
        if (mood < 0.15) {
            this._visitMouse();
        } else if (mood < 0.55 || this._cat.y < this._floor) {
            const x = this._left + Math.random() * (this._right - this._left);
            const p = this._pointer();
            const nearMouse = p.y > this._floor - MOUSE_GAP &&
                p.x > x - MOUSE_GAP && p.x < x + this._w + MOUSE_GAP;
            if (!nearMouse)
                this._goTo({x, y: this._floor}, STROLL);
        }
    }

    // Talking and clicking

    _tell(text, seconds, now = clock()) {
        this._say = {text, until: now + seconds};
    }

    _showBubble(text) {
        if (text && text !== this._bubble.text)
            this._bubble.text = text;
        this._bubble.visible = !!text;
        this._placeBubble();
    }

    _showCard(visible) {
        this._card.actor.visible = visible;
        if (!visible) {
            this._stopMillis();
            return;
        }
        this._card.update(brain, this._openTodos()[0]);
        const millis = this._settings.get_boolean('milliseconds') &&
            St.Settings.get().enable_animations;
        const draw = () => this._card.setTime(brain.left(clock()), brain.length, millis);
        draw();
        this._placeBubble();
        if (!millis || brain.pausedLeft !== null)
            this._stopMillis();
        else
            this._millisId ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, MILLIS_MS, () => {
                draw();
                return GLib.SOURCE_CONTINUE;
            });
    }

    _stopMillis() {
        if (this._millisId)
            GLib.source_remove(this._millisId);
        this._millisId = 0;
    }

    // To-do list: [text, done, due] entries. The first open one is the current task.
    // due is explained in the settings schema.

    get _todos() {
        return this._settings.get_value('notes').deepUnpack()
            .map(([text, done, due]) => [text, done, Number(due)]);
    }

    set _todos(list) {
        this._settings.set_value('notes', new GLib.Variant('a(sbx)', list));
    }

    _moveOldTodos() {
        const old = this._settings.get_value('todos').deepUnpack();
        if (!old.length)
            return;
        this._todos = [...this._todos, ...old.map(([text, done]) => [text, done, 0])];
        this._settings.reset('todos');
    }

    _openTodos() {
        return this._todos.filter(([, done]) => !done).map(([text]) => text);
    }

    _todoMenu() {
        const sub = new PopupMenu.PopupSubMenuMenuItem('', true);
        sub.icon.icon_name = 'view-list-symbolic';
        sub.menu.addMenuItem(this._entry('Call mom 3pm, then Enter', '', 120, {
            enter: entry => {
                const text = entry.text.trim();
                if (!text)
                    return;
                const todo = parseReminder(text, clock());
                this._todos = [...this._todos, [todo.text, false, todo.due]];
                entry.text = '';
                fill();
            },
        }));
        const rows = new PopupMenu.PopupMenuSection();
        sub.menu.addMenuItem(rows);
        const fill = () => {
            const list = this._todos;
            const open = list.filter(([, done]) => !done).length;
            sub.label.text = open ? `To do (${open})` : 'To do';
            rows.removeAll();
            list.forEach((_todo, i) => rows.addMenuItem(this._todoRow(list, i, fill)));
            if (open < list.length) {
                const clear = new PopupMenu.PopupMenuItem('Clear finished', {hover: false});
                clear.activate = () => {
                    this._todos = list.filter(([, done]) => !done);
                    fill();
                };
                rows.addMenuItem(clear);
            }
        };
        fill();
        return sub;
    }

    // The box ticks a to-do off; the text makes it the current task.
    // Overriding activate() keeps the menu open.
    _todoRow(list, i, fill) {
        const [text, done, due] = list[i];
        // Without hover: false, a row sliding under the mouse takes focus from the entry.
        const row = new PopupMenu.PopupBaseMenuItem({hover: false});
        row.add_style_class_name('pet-cat-row');
        const check = new St.Button({
            style_class: 'pet-cat-check',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: done ? `Mark "${text}" as not done` : `Mark "${text}" as done`,
            child: new St.Icon({icon_name: 'object-select-symbolic', opacity: done ? 255 : 0}),
        });
        check.connect('clicked', () => {
            this._todos = list.map((todo, j) => j === i ? [text, !done, due] : todo);
            if (!done) {
                this._hearts();
                this._hop();
                this._tell(pick(CHEERS), 5);
            }
            fill();
        });
        const label = new St.Label({
            text,
            style_class: done ? 'pet-cat-todo done' : 'pet-cat-todo',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        row.add_child(check);
        row.add_child(label);
        row.label_actor = label;
        if (due && !done) {
            row.add_child(new St.Label({
                text: this._when(Math.abs(due)),
                style_class: 'pet-cat-due',
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }
        row.activate = () => {
            if (done)
                return;
            this._todos = [list[i], ...list.filter((_todo, j) => j !== i)];
            fill();
        };
        return row;
    }

    _hearts() {
        for (let i = 0; i < 3; i++) {
            const heart = new St.Label({style_class: 'pet-cat-heart', text: '♥'});
            this._world.add_child(heart);
            heart.set_position(this._cat.x + this._w * (0.15 + i * 0.28), this._cat.y);
            heart.ease({
                y: this._cat.y - 50 - i * 12,
                opacity: 0,
                delay: i * 120,
                duration: 1200,
                onComplete: () => heart.destroy(),
            });
        }
    }

    _clicked() {
        if (this._dragged)
            return;
        this._hearts();
        this._say = null;
        this._showBubble('');
        this._showCard(false);
        const todo = this._fillMenu(this._seeReminders(clock()));
        this._fitMenu();
        this._menu.open();
        if (this._todos.length)
            todo.menu.open(false);
    }

    // The menu is about 600 px tall: above the cat when it is on the floor, beside it
    // otherwise. With a max-height set, GNOME scrolls a long to-do list by itself.
    _fitMenu() {
        let side = St.Side.BOTTOM;
        if (this._cat.y < this._floor - this._h)
            side = this._cat.x < (this._left + this._right) / 2 ? St.Side.LEFT : St.Side.RIGHT;
        this._menu._boxPointer._userArrowSide = side;
        const room = this._floor - this._top - (side === St.Side.BOTTOM ? this._h * 0.25 : 0);
        const {scale_factor: scale} = St.ThemeContext.get_for_stage(global.stage);
        this._menu.actor.style = `max-height: ${Math.floor(room / scale)}px;`;
    }

    // Petting: moving the mouse back and forth over the cat.
    _stroked(event) {
        const now = clock();
        const [x] = event.get_coords();
        const s = this._stroke;
        if (now - s.at > 1)
            s.travel = 0;
        else
            s.travel += Math.abs(x - s.x);
        s.x = x;
        s.at = now;
        if (s.travel > PET_TRAVEL && now > this._petUntil && !this._held && !this._menu.isOpen) {
            s.travel = 0;
            this._petUntil = now + 3;
            this._napping = false;
            this._restlessAt = now + 8;
            this._halt();
            this._hearts();
            const name = this._settings.get_string('name');
            this._tell(name ? `${name} purrs. Prrrrr...` : 'Prrrrr...', 3, now);
            this._second();
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // Picking the cat up. It falls back to the floor when let go.
    _pressed() {
        if (!this._cat.pressed || this._holdId)
            return;
        this._dragged = false;
        const start = this._pointer();
        const grip = {x: start.x - this._cat.x, y: start.y - this._cat.y};
        this._holdId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            const p = this._pointer();
            const down = global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK;
            if (down && !this._dragged && Math.hypot(p.x - start.x, p.y - start.y) > DRAG_START) {
                this._endGame();
                this._halt();
                this._cat.remove_all_transitions();
                this._dragged = this._held = true;
                this._napping = false;
                this._draw('stretch');
                this._showCard(false);
                this._showBubble('Wheee!');
            }
            if (down && this._held)
                this._place({x: p.x - grip.x, y: p.y - grip.y});
            if (down)
                return GLib.SOURCE_CONTINUE;
            this._holdId = 0;
            if (this._dragged)
                this._drop();
            return GLib.SOURCE_REMOVE;
        });
    }

    _drop() {
        this._restlessAt = clock() + 15;
        this._bubble.hide();
        this._cat.ease({
            y: this._floor,
            duration: 300 + (this._floor - this._cat.y) / 2,
            mode: Clutter.AnimationMode.EASE_OUT_BOUNCE,
            onStopped: () => {
                this._held = false;
            },
        });
    }

    // Games: play(now) runs once a second and returns the bubble text.

    _endGame() {
        if (this._game?.eatId)
            GLib.source_remove(this._game.eatId);
        this._game?.treat?.destroy();
        this._game = null;
    }

    _giveTreat() {
        this._endGame();
        const toRight = this._cat.x < (this._left + this._right) / 2;
        const px = this._px;
        const w = FISH_WIDTH * px, h = FISH_HEIGHT * px;
        let eaten = 0;
        const treat = new St.DrawingArea({width: w, height: h});
        treat.connect('repaint', area => {
            const cr = area.get_context();
            paintFish(cr, !toRight, px, eaten);
            cr.$dispose();
        });
        this._world.add_child(treat);
        const walk = St.Settings.get().enable_animations ? 150 + Math.random() * 250 : 0;
        const x = toRight ? this._cat.x + this._w + walk : this._cat.x - w - walk;
        const floor = this._floor + this._h - h;
        treat.set_position(Math.round(x), Math.round(floor - 250));
        treat.ease({y: floor, duration: 700, mode: Clutter.AnimationMode.EASE_OUT_BOUNCE});
        this._goTo({x: toRight ? x - this._w : x + w, y: this._floor});

        const eat = () => {
            this._flip = !toRight;
            let chews = 0;
            return GLib.timeout_add(GLib.PRIORITY_DEFAULT, CHEW_MS, () => {
                if (this._menu.isOpen)
                    return GLib.SOURCE_CONTINUE;
                chews++;
                this._draw(chews % 2 ? 'chew' : 'stretch');
                if (chews % CHEWS)
                    return GLib.SOURCE_CONTINUE;
                eaten += BITE;
                treat.queue_repaint();
                this._crumbs(toRight ? x + eaten * px : x + w - eaten * px, floor + h / 2);
                if (eaten < FISH_WIDTH) {
                    this._place({x: this._cat.x + (toRight ? BITE : -BITE) * px, y: this._cat.y});
                    return GLib.SOURCE_CONTINUE;
                }
                this._game.eatId = 0;
                this._endGame();
                this._draw('blink');
                this._hearts();
                this._restlessAt = clock() + 10;
                this._tell('Yum. Thank you!', 4);
                this._second();
                return GLib.SOURCE_REMOVE;
            });
        };
        this._game = {treat, play: () => {
            if (this._stepId)
                return 'Fish!';
            this._game.eatId ??= eat();
            return 'Nom nom nom...';
        }};
    }

    _crumbs(x, y) {
        if (!St.Settings.get().enable_animations)
            return;
        for (let i = 0; i < 4; i++) {
            const crumb = new St.Widget({
                style_class: 'pet-cat-crumb', width: this._px, height: this._px, x, y,
            });
            this._world.add_child(crumb);
            crumb.ease({
                x: x + (i - 1.5) * 5 * this._px,
                duration: 450,
                mode: Clutter.AnimationMode.LINEAR,
            });
            crumb.ease({
                y: this._floor + this._h - this._px,
                opacity: 0,
                duration: 450,
                mode: Clutter.AnimationMode.EASE_IN_BACK,
                onComplete: () => crumb.destroy(),
            });
        }
    }

    _playChase() {
        this._endGame();
        const until = clock() + PLAY_SECONDS;
        let caught = 0, wasNear = true;
        this._game = {play: now => {
            if (now >= until) {
                this._endGame();
                this._hearts();
                this._restlessAt = now + 10;
                this._tell(caught
                    ? `That was fun! I caught you ${caught === 1 ? 'once' : `${caught} times`}.`
                    : 'You are too fast! That was fun.', 5, now);
                return '';
            }
            const p = this._pointer();
            const near = Math.abs(p.x - this._cat.x - this._w / 2) < this._w &&
                Math.abs(p.y - this._cat.y - this._h / 2) < this._h;
            if (near && !wasNear) {
                caught++;
                this._hearts();
            }
            wasNear = near;
            if (!near)
                this._goTo(this._beside(p, 10), RUN);
            this._rest(false);
            return near ? 'Got you! Run!' : 'I will catch you!';
        }};
    }

    _fillMenu(seen) {
        const add = (label, icon, act) => this._menu.addAction(label, () => {
            this._say = null;
            this._napping = false;
            act(clock());
        }, icon);
        const divide = text =>
            this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(text));
        this._menu.removeAll();
        const name = this._settings.get_string('name');
        if (name)
            divide(name);

        // Reminders that brought you here.
        const update = change => {
            this._todos = this._todos.map(entry =>
                seen.some(([text, due]) => text === entry[0] && due === entry[2])
                    ? change(entry) : entry);
        };
        if (seen.length) {
            const what = seen.length === 1 ? shorten(seen[0][0], 30) : `${seen.length} reminders`;
            add(`Done: ${what}`, 'object-select-symbolic', now => {
                update(([text, , due]) => [text, true, due]);
                this._hearts();
                this._hop();
                this._tell(pick(CHEERS), 5, now);
            });
            add('Remind me again in 10 min', 'alarm-symbolic', now =>
                update(([text, done]) => [text, done, Math.floor(now) + SNOOZE]));
            divide();
        }

        const todo = this._todoMenu();
        this._menu.addMenuItem(todo);
        divide();

        const timed = brain.mode === 'focus' || brain.mode === 'break';
        if (brain.pausedLeft !== null)
            add('Resume', 'media-playback-start-symbolic', now => brain.resume(now));
        else if (timed)
            add('Pause', 'media-playback-pause-symbolic', now => brain.pause(now));
        else
            add(`Start focus (${minutes(brain.focusLength)})`, 'media-playback-start-symbolic',
                now => this._startFocus(now));
        if (timed) {
            add(brain.mode === 'focus' ? 'Skip to break' : 'Skip break',
                'media-skip-forward-symbolic', now => brain.skip(now));
        }
        if (brain.mode !== 'free')
            add('Stop', 'media-playback-stop-symbolic', now => brain.stop(now));
        divide();

        // Nothing to play with during focus, so the cat isn't the distraction.
        if (brain.mode !== 'focus' && brain.mode !== 'breathe') {
            add('Give a treat', 'emoji-food-symbolic', () => this._giveTreat());
            add('Play chase', 'input-mouse-symbolic', () => this._playChase());
        }
        add('Say something nice', 'chat-message-new-symbolic', now => {
            this._endGame();
            this._tell(pick(KIND_WORDS), 8, now);
        });
        divide();

        add("I'm burned out", 'emote-love-symbolic', now => {
            brain.burnedOut(now);
            this._tell('Okay. Everything is stopped. Breathe with me.', 4, now);
        });
        add('Hide for 1 hour', 'view-conceal-symbolic', now => {
            brain.hiddenUntil = now + 3600;
        });
        return todo;
    }
}
