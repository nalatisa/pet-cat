// Keeps the cat's notes and Google Tasks the same. Google stores a task's date but not
// its time, so the time of a note stays on this computer.
const MORNING = 9; // o'clock, for tasks that come from Google with only a date

const two = n => String(n).padStart(2, '0');
export const dateOf = due => {
    const d = new Date(Math.abs(due) * 1000);
    return due ? `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}` : '';
};

const dueOn = (date, now) => {
    if (!date)
        return 0;
    const due = new Date(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6), MORNING) / 1000;
    return due > now ? due : 0;
};

export function readTask(raw) {
    const text = raw.replace(/\r?\n[ \t]/g, '');
    return {
        text: (text.match(/^SUMMARY[^:\r\n]*:(.*)$/m)?.[1] ?? '').trim()
            .replace(/\\n/gi, ' ').replace(/\\(.)/g, '$1'),
        done: /^STATUS:(COMPLETED|CANCELLED)/m.test(text),
        date: text.match(/^DUE[^:\r\n]*:(\d{8})/m)?.[1] ?? '',
        raw: text,
    };
}

// Changes only what a note knows about; Google's other details stay in place.
export function writeTask({text, done, date}, raw = 'BEGIN:VTODO\r\nEND:VTODO\r\n') {
    const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    const lines = raw.split(/\r?\n/).filter(line => line &&
        !/^(SUMMARY|STATUS|DUE|COMPLETED|PERCENT-COMPLETE)[;:]/.test(line));
    lines.splice(lines.lastIndexOf('END:VTODO'), 0,
        `SUMMARY:${text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, ' ')}`,
        ...date ? [`DUE;VALUE=DATE:${date}`] : [],
        ...done ? ['STATUS:COMPLETED', `COMPLETED:${stamp}`, 'PERCENT-COMPLETE:100']
            : ['STATUS:NEEDS-ACTION']);
    return `${lines.join('\r\n')}\r\n`;
}

// notes: the cat's list. synced: {id: [text, done, date]} as both sides last agreed.
// tasks: {id: task} from Google. When both sides changed a note, the cat's version wins.
export function merge(notes, synced, tasks, now) {
    const list = [], agreed = {}, updates = [], here = new Set();
    // A list that suddenly looks empty is more likely a hiccup than a clean-up.
    const loaded = new Set(Object.keys(tasks).map(id => id.split(' ')[0]));
    const linked = new Set(notes.map(([, , , id]) => id));
    const agree = (id, {text, done, date}) => {
        agreed[id] = [text, done, date];
    };

    for (let [text, done, due, id] of notes) {
        if (!id && !done) {
            // The same open task on both sides is one task.
            id = Object.keys(tasks).find(key => !linked.has(key) && !synced[key] &&
                !tasks[key].done && tasks[key].text === text) ?? '';
            linked.add(id);
        }
        if (!id) {
            list.push([text, done, due, '']);
            continue;
        }
        here.add(id);
        const task = tasks[id], base = synced[id];
        if (!task) {
            const gone = loaded.has(id.split(' ')[0]);
            // Deleted in Google: kept here as finished, so nothing is lost.
            list.push(gone ? [text, true, due, ''] : [text, done, due, id]);
            if (!gone && base)
                agreed[id] = base;
            continue;
        }
        const date = dateOf(due);
        if (base && (text !== base[0] || done !== base[1] || (date && date !== base[2]))) {
            updates.push({id, text, done, date: date || task.date, raw: task.raw});
            agreed[id] = base;
            list.push([text, done, due, id]);
        } else {
            const moved = task.date && task.date !== (base ? base[2] : date);
            list.push([task.text, task.done, moved ? dueOn(task.date, now) : due, id]);
            agree(id, task);
        }
    }

    for (const [id, base] of Object.entries(synced)) {
        // Deleted here: finished in Google, never deleted there.
        if (!here.has(id) && tasks[id] && !tasks[id].done) {
            updates.push({...tasks[id], id, done: true, forget: true});
            agreed[id] = base;
        }
    }
    for (const [id, task] of Object.entries(tasks)) {
        if (!here.has(id) && !synced[id] && !task.done && task.text) {
            list.push([task.text, false, dueOn(task.date, now), id]);
            agree(id, task);
        }
    }
    return {list, agreed, updates};
}

// store has get() and set() for {notes, synced}, and open, false once the cat is off.
export async function syncNotes(google, found, store, now) {
    const tasks = Object.fromEntries(found.map(({id, raw}) => [id, readTask(raw)]));
    const {notes, synced} = store.get();
    const {list, agreed, updates} = merge(notes, synced, tasks, now);
    store.set({notes: list, synced: agreed});

    for (const {id, forget, raw, ...task} of updates) {
        await google.change(id, writeTask(task, raw));
        if (!store.open)
            return;
        const {synced: latest} = store.get();
        if (forget)
            delete latest[id];
        else
            latest[id] = [task.text, task.done, task.date];
        store.set({synced: latest});
    }
    for (const [text, done, due, linked] of list) {
        if (linked || done)
            continue;
        const task = {text, done, date: dateOf(due)};
        const id = await google.add(writeTask(task));
        if (!store.open)
            return;
        const {notes: current, synced: latest} = store.get();
        const i = current.findIndex(note => note[0] === text && !note[3]);
        if (i >= 0)
            current[i][3] = id;
        latest[id] = [text, done, task.date];
        store.set({notes: current, synced: latest});
    }
}
