import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {ROUNDS} from './brain.js';

const TITLES = {focus: 'Focus', break: 'Break'};

// The paper card with the countdown that sits above the cat.
export class TimerCard {
    constructor(path) {
        this.actor = new St.BoxLayout({
            style_class: 'pet-cat-card', vertical: true, visible: false,
        });

        const top = new St.BoxLayout();
        this._title = new St.Label({style_class: 'pet-cat-card-title', x_expand: true});
        top.add_child(this._title);
        const gicon = Gio.icon_new_for_string(`${path}/paw-symbolic.svg`);
        this._paws = Array.from({length: ROUNDS}, () => {
            const paw = new St.Icon({gicon, style_class: 'pet-cat-paw'});
            top.add_child(paw);
            return paw;
        });

        const time = new St.BoxLayout();
        this._time = new St.Label({style_class: 'pet-cat-time'});
        this._millis = new St.Label({style_class: 'pet-cat-millis'});
        time.add_child(this._time);
        time.add_child(this._millis);

        this._track = new St.Widget({style_class: 'pet-cat-track', x_expand: true});
        this._fill = new St.Widget({style_class: 'pet-cat-fill'});
        this._track.add_child(this._fill);

        this._task = new St.Label({style_class: 'pet-cat-task'});
        this._task.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        for (const row of [top, time, this._track, this._task])
            this.actor.add_child(row);
    }

    // Once a second: everything except the running digits.
    update(brain, task) {
        const paused = brain.pausedLeft !== null;
        this.actor.style_class = `pet-cat-card ${paused ? 'paused' : brain.mode}`;
        this._title.text = paused ? `${TITLES[brain.mode]}, paused` : TITLES[brain.mode];
        const done = brain.mode === 'focus' || brain.rounds === 0
            ? brain.rounds % ROUNDS : (brain.rounds - 1) % ROUNDS + 1;
        this._paws.forEach((paw, i) => {
            paw.opacity = i < done ? 255 : 70;
        });
        this._task.text = task ?? '';
        this._task.visible = !!task;
    }

    setTime(left, total, showMillis) {
        const ms = Math.ceil(left * 1000);
        const s = showMillis ? Math.floor(ms / 1000) : Math.ceil(left);
        this._time.text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        this._millis.visible = showMillis;
        if (showMillis)
            this._millis.text = `.${String(ms % 1000).padStart(3, '0')}`;
        this._fill.width = Math.round(this._track.width * (1 - left / total));
    }
}
