// Fills {name} placeholders in translated text: fill('{n} pages', { n: 65 }).
export function fill(text, values) {
    return text.replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match));
}

// A file's size in the page's units: "240 KB" below a megabyte, "12.3 MB" above.
export function fileSize(bytes, units) {
    const kb = bytes / 1024;
    return kb < 1024 ? `${Math.max(1, Math.round(kb))} ${units.kb}` : `${(kb / 1024).toFixed(1)} ${units.mb}`;
}

// A book's initial: a Georgian title's first letter in Asomtavruli, the capitals of
// Georgian manuscripts (the same order as Mkhedruli, 0x30 before it); others as they are.
export function initialOf(title) {
    const first = [...(title || '').trim()][0] || '';
    const code = first.codePointAt(0);
    return code >= 0x10d0 && code <= 0x10f5 ? String.fromCodePoint(code - 0x30) : first.toUpperCase();
}

const UNITS = [['year', 365 * 24 * 3600], ['month', 30 * 24 * 3600], ['week', 7 * 24 * 3600], ['day', 24 * 3600], ['hour', 3600], ['minute', 60]];

// How long ago `date` was, in words: "2 days ago", "just now".
export function ago(date, lang, now = Date.now()) {
    const seconds = Math.round((new Date(date).getTime() - now) / 1000);
    const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
    for (const [unit, size] of UNITS) {
        if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    }
    return format.format(0, 'second');
}

// A date from the API (2030-01-01) in words: "1 January 2030".
export function longDate(iso, lang) {
    const [year, month, day] = iso.split('-').map(Number);
    // Day before month, as Etrati writes it, in English too
    const locale = lang === 'en' ? 'en-GB' : lang;
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(year, month - 1, day));
}
