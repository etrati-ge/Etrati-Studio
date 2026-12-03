import { ago, fileSize, fill, initialOf } from './format';

const units = { kb: 'KB', mb: 'MB' };

test('sizes are in KB below a megabyte and MB above', () => {
    expect(fileSize(300, units)).toBe('1 KB');
    expect(fileSize(240 * 1024, units)).toBe('240 KB');
    expect(fileSize(1.5 * 1024 * 1024, units)).toBe('1.5 MB');
});

test('placeholders are filled, unknown ones left', () => {
    expect(fill('{n} of {total}', { n: 2, total: 9 })).toBe('2 of 9');
    expect(fill('{n} {other}', { n: 1 })).toBe('1 {other}');
});

test('a Georgian title starts with its Asomtavruli capital, others with their own', () => {
    expect(initialOf('გლახის ნაამბობი')).toBe('Ⴂ');
    expect(initialOf('  ვეფხისტყაოსანი')).toBe('Ⴅ');
    expect(initialOf('pride and prejudice')).toBe('P');
    expect(initialOf('')).toBe('');
});

test('times are said as how long ago they were', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    expect(ago('2026-12-02T11:59:50Z', 'en', now)).toBe('now');
    expect(ago('2026-12-02T09:00:00Z', 'en', now)).toBe('3 hours ago');
    expect(ago('2026-12-01T12:00:00Z', 'en', now)).toBe('yesterday');
    expect(ago('2026-11-18T12:00:00Z', 'en', now)).toBe('2 weeks ago');
});
