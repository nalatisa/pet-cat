import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

const TOOLBAR = 90; // px left free so the browser's tabs stay clickable
const HOLD_MS = 1500;

// Hides a distracting page. The keyboard stays with the browser.
export class Cover {
    constructor(world, {close, allow}) {
        this._world = world;
        this.actor = new St.Widget({
            style_class: 'pet-cat-cover',
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            visible: false,
        });
        const box = new St.BoxLayout({
            style_class: 'pet-cat-cover-box',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = new St.Label({style_class: 'pet-cat-cover-title', x_align: Clutter.ActorAlign.CENTER});
        this._text = new St.Label({style_class: 'pet-cat-cover-text', x_align: Clutter.ActorAlign.CENTER});
        const buttons = new St.BoxLayout({style_class: 'pet-cat-cover-buttons', x_align: Clutter.ActorAlign.CENTER});
        const add = (label, style, act) => {
            const button = new St.Button({label, style_class: `pet-cat-cover-button ${style}`, can_focus: true});
            button.connect('clicked', act);
            buttons.add_child(button);
        };
        add('Close this tab', 'main', close);
        add('Let me look for 5 min', '', allow);
        box.add_child(this._title);
        box.add_child(this._text);
        box.add_child(buttons);
        this.actor.add_child(box);
        world.insert_child_at_index(this.actor, 0);
    }

    show(site, left, frame, scale) {
        const top = Math.min(TOOLBAR * scale, frame.height / 2);
        this.actor.set_position(frame.x - this._world.x, frame.y - this._world.y + top);
        this.actor.set_size(frame.width, frame.height - top);
        this._title.text = `${site} can wait`;
        this._text.text = `${Math.ceil(left / 60)} min of focus left. Pick another tab, or close this one.`;
        this.actor.show();
    }

    hide() {
        this.actor.hide();
        this._arm?.destroy();
        this._arm = null;
    }

    // One very long arm, from the cat to the mouse and back.
    reach(from, to, thickness, [fur, outline]) {
        this._arm?.destroy();
        const css = rgb => `rgb(${rgb.map(v => Math.round(v * 255)).join()})`;
        const arm = this._arm = new St.Widget({
            style: `background-color: ${css(fur)}; border: ${Math.ceil(thickness / 6)}px solid ` +
                `${css(outline)}; border-radius: ${Math.ceil(thickness / 2)}px;`,
            width: thickness,
            height: thickness,
            x: from.x,
            y: from.y - thickness / 2,
            rotation_angle_z: Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI,
        });
        arm.set_pivot_point(0, 0.5);
        arm.connect('destroy', () => {
            if (this._arm === arm)
                this._arm = null;
        });
        this._world.insert_child_above(arm, this.actor);
        arm.ease({
            width: Math.hypot(to.x - from.x, to.y - from.y),
            duration: 350,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
            onComplete: () => arm.ease({
                width: thickness,
                delay: HOLD_MS,
                duration: 300,
                mode: Clutter.AnimationMode.EASE_IN_QUAD,
                onComplete: () => arm.destroy(),
            }),
        });
    }
}

// Presses Ctrl+W in the focused window.
export function closeTab() {
    const seat = global.stage.context.get_backend().get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const press = (key, state) => keyboard.notify_keyval(GLib.get_monotonic_time(), key, state);
    press(Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
    press(Clutter.KEY_w, Clutter.KeyState.PRESSED);
    press(Clutter.KEY_w, Clutter.KeyState.RELEASED);
    press(Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
}
