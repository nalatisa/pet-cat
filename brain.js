// Timer and decision rules. All times are in seconds and passed in by the caller.
export const FOCUS = 25 * 60;
export const BREAK = 5 * 60;
export const LONG_BREAK = 3; // times a normal break
export const ROUNDS = 4;
export const BREATHE = 60;
export const REST = 5 * 60;
export const NUDGE_AFTER = 90 * 60;
export const NUDGE_AGAIN = 30 * 60;
export const CARE_EVERY = 30 * 60;
export const PESTER_IDLE = 10;
export const PESTER_GRACE = 20;

export class Brain {
    mode = 'free'; // free | focus | break | ready | breathe
    focusLength = FOCUS;
    breakLength = BREAK;
    endsAt = 0;
    length = 0;
    care = false; // water and eye reminders
    pausedLeft = null;
    rounds = 0;
    hiddenUntil = 0;
    _startedAt = 0;
    _activeSince = null;
    _lastNudge = -Infinity;
    _lastTick = null;
    _careAt = null;
    _careNext = 'eyes';

    // Returns 'break', 'longbreak', 'ready', 'nudge', 'eyes', 'water', 'breathed' or null.
    tick(now, idle) {
        // No ticks arrive while the screen is locked or the laptop sleeps.
        const away = this._lastTick !== null && now - this._lastTick >= REST;
        this._lastTick = now;

        if (away || idle >= REST)
            this._activeSince = this._careAt = null;
        if (idle < REST) {
            this._activeSince ??= now;
            this._careAt ??= now;
        }

        if (this.pausedLeft === null && now >= this.endsAt) {
            if (this.mode === 'focus') {
                this.rounds++;
                if (away)
                    return this._ready();
                const long = this.rounds % ROUNDS === 0;
                this._run('break', now, this.breakLength * (long ? LONG_BREAK : 1));
                return long ? 'longbreak' : 'break';
            }
            if (this.mode === 'break') {
                this._activeSince = now;
                return this._ready();
            }
            if (this.mode === 'breathe') {
                this.stop(now);
                return 'breathed';
            }
        }

        const untimed = this.mode === 'free' || this.mode === 'ready' || this.pausedLeft !== null;
        if (untimed && this._activeSince !== null &&
            now - this._activeSince >= NUDGE_AFTER && now - this._lastNudge >= NUDGE_AGAIN) {
            this._lastNudge = this._careAt = now;
            return 'nudge';
        }

        // Reminders that come due during focus wait until a minute into the break.
        const interruptible = untimed || (this.mode === 'break' && now - this._startedAt >= 60);
        if (this.care && interruptible && this._careAt !== null && now - this._careAt >= CARE_EVERY) {
            const event = this._careNext;
            this._careNext = event === 'eyes' ? 'water' : 'eyes';
            this._careAt = now;
            return event;
        }
        return null;
    }

    start(now) {
        this._run('focus', now, this.focusLength);
    }

    skip(now) {
        if (this.mode === 'focus')
            this._run('break', now, this.breakLength);
        else if (this.mode === 'break')
            this.start(now);
    }

    pause(now) {
        if (this.mode === 'focus' || this.mode === 'break')
            this.pausedLeft ??= this.left(now);
    }

    resume(now) {
        if (this.pausedLeft === null)
            return;
        const {length} = this;
        this._run(this.mode, now, this.pausedLeft);
        this.length = length;
    }

    stop(now) {
        this.mode = 'free';
        this.pausedLeft = null;
        this.rounds = 0;
        this._activeSince = now;
    }

    burnedOut(now) {
        this.stop(now);
        this._run('breathe', now, BREATHE);
    }

    left(now) {
        return this.pausedLeft ?? Math.max(0, this.endsAt - now);
    }

    pestering(now, idle) {
        return this.mode === 'break' && this.pausedLeft === null &&
            idle < PESTER_IDLE && now - this._startedAt >= PESTER_GRACE;
    }

    breath(now) {
        return (now - this._startedAt) % 10 < 4 ? 'in' : 'out';
    }

    _run(mode, now, seconds) {
        this.mode = mode;
        this.pausedLeft = null;
        this._startedAt = now;
        this.length = seconds;
        this.endsAt = now + seconds;
    }

    _ready() {
        this.mode = 'ready';
        return 'ready';
    }
}

// Goes off once when a value crosses its limit, and again only after it recovers.
export class Alarm {
    constructor(isBad, isFine) {
        this._isBad = isBad;
        this._isFine = isFine;
        this._raised = false;
    }

    check(value) {
        if (this._raised && this._isFine(value))
            this._raised = false;
        if (this._raised || !this._isBad(value))
            return false;
        this._raised = true;
        return true;
    }
}

export function partOfDay(hour) {
    if (hour >= 22 || hour < 5)
        return 'night';
    if (hour < 11)
        return 'morning';
    return hour < 18 ? 'afternoon' : 'evening';
}
