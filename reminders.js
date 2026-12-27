// Finds a time in a to-do. Returns {text, due}: the text without the time, and
// the due moment in seconds since 1970, or 0 when there is no time in it.
//
// Understands: 3pm, 3:30 pm, 15:00, at 3, tomorrow 9am, in 20 min, in 2 hours,
// 15 minutes, 15 menit lagi, 15 minutes before meeting 3pm.

const LATER = '(?: (?:lagi|again|later|from now)\\b)?';
const IN = new RegExp(`\\b(?:in|after|dalam) (\\d{1,3}) ?(m|mins?|minutes?|menit|h|hrs?|hours?|jam)\\b${LATER}`, 'i');
const BEFORE = /\b(\d{1,3}) ?(mins?|minutes?|menit|hrs?|hours?|jam) (?:before|sebelum)\b/i;
// Used only when there is no clock time, so "30 min run at 5pm" means 5pm.
const BARE = new RegExp(`\\b(\\d{1,3}) ?(mins?|minutes?|menit|hrs?|hours?|jam)\\b${LATER}`, 'i');
const ASK = /^\s*(?:please )?remind me(?:\s+again)?(?:\s+to\b|\s+about\b)?/i;
const AT = /(?:\bat )?\b(\d{1,2})(?::([0-5]\d))? ?(am|pm)\b|(?:\bat )?\b(\d{1,2}):([0-5]\d)\b|\bat (\d{1,2})(?=$|[.,!]| today\b| tomorrow\b)/i;
const DAY = /\b(today|tomorrow)\b/i;

export function parseReminder(input, now) {
    const plain = {text: input, due: 0};
    const clean = (...parts) => parts.reduce((text, part) => text.replace(part, ' '), input)
        .replace(ASK, '').replace(/\s+/g, ' ').replace(/^[\s,.]+|[\s,]+$/g, '') || 'Reminder';

    const length = ([, n, unit]) => Number(n) * (/^[hj]/i.test(unit) ? 3600 : 60);

    const before = input.match(BEFORE);
    const time = input.match(AT);
    const wait = input.match(IN) ?? (time || before ? null : input.match(BARE));
    if (wait)
        return {text: clean(wait[0]), due: Math.floor(now) + length(wait)};
    if (!time)
        return plain;
    const digits = time[1] ?? time[4] ?? time[6];
    const minute = Number(time[2] ?? time[5] ?? 0);
    const half = time[3]?.toLowerCase();
    let hour = Number(digits);
    if (hour > 23 || (half && (hour < 1 || hour > 12)))
        return plain;

    const day = input.match(DAY)?.[0];
    const tomorrow = day?.toLowerCase() === 'tomorrow';
    const at = (h, days) => {
        const date = new Date(now * 1000);
        date.setDate(date.getDate() + days);
        date.setHours(h, minute, 0, 0);
        return date.getTime() / 1000;
    };

    // "3:30" could be morning or afternoon; "03:30" and "15:30" could not.
    const vague = !half && hour >= 1 && hour <= 12 && !digits.startsWith('0');
    if (half)
        hour = hour % 12 + (half === 'pm' ? 12 : 0);

    let due;
    if (tomorrow)
        due = at(vague && hour < 7 ? hour + 12 : hour, 1);
    else if (vague)
        due = [at(hour % 12, 0), at(hour % 12 + 12, 0), at(hour % 12, 1)].find(t => t > now);
    else
        due = at(hour, 0);

    if (due <= now) {
        if (day)
            return plain;
        due = at(hour, 1);
    }
    // Too late for "15 minutes before"? Then remind at once.
    if (before)
        due = Math.max(Math.floor(now), due - length(before));
    return {text: clean(time[0], ...day ? [day] : [], ...before ? [before[0]] : []), due};
}
