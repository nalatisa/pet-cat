// Spots a distracting page by its window title, such as "(2) Instagram - Brave".
// Page names stand between separators, so "How Instagram works" does not count.
const BROWSER = /brave|chrom|firefox|librewolf|edge|vivaldi|opera|zen|epiphany/i;
const SEPARATOR = /\s*[|•·]\s*|\s+[-–—:/]\s+/;
const ALSO = {reddit: /^r\/\w/i}; // feeds and posts leave out the site's name

export const isBrowser = appId => BROWSER.test(appId ?? '');

// sites is the text from the settings: "Instagram, TikTok". Returns the match or null.
export function blockedSite(title, sites) {
    const parts = (title ?? '').replace(/^\(\d+\+?\)\s*/, '').split(SEPARATOR)
        .map(part => part.trim().toLowerCase());
    return sites.split(',').map(site => site.trim()).filter(Boolean).find(site => {
        const name = site.toLowerCase();
        return parts.some(part => part === name || ALSO[name]?.test(part) ||
            // Short names such as X must match exactly, or "X-ray" would count.
            (name.length > 2 && part.startsWith(name) && !/[\p{L}\p{N}]/u.test(part[name.length] ?? '')));
    }) ?? null;
}
