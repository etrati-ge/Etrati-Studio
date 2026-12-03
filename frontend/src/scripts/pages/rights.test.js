import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../app';
import { SettingsProvider } from '../helpers/settings';

const ID = '9f043ee9-e78b-46fc-ae57-b4bbd3825ad6';

const EMPTY = {
    author_died: null, translator_died: null, translation_published: null,
    translation: null, editor_additions: null, posthumous: null,
    author_source: '', translator_source: '', note: '', decision_note: '', decision: null,
};
const NONE = { verdict: '', free_from: null, reasons: [], decided: false };
const BOOK = { id: ID, number: null, stage: 'rights', title: 'გლახის ნაამბობი', author: 'ილია ჭავჭავაძე', name: 'glakha', status: 'reading', step: 1, steps: 3 };

// The API: the rights as loaded, and each save answered with `judge(answers)`.
function mockApi(judge, loaded = { answers: EMPTY, verdict: NONE, book: BOOK }) {
    const saves = [];
    global.fetch = jest.fn((url, options = {}) => {
        const reply = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
        if (String(url) === `/api/convert/${ID}/rights` && options.method === 'PUT') {
            const answers = JSON.parse(options.body);
            saves.push(answers);
            return reply({ answers, ...judge(answers) });
        }
        if (String(url) === `/api/convert/${ID}/rights`) return reply(loaded);
        return reply({});
    });
    document.cookie = 'csrftoken=test';
    return saves;
}

async function renderRights() {
    await act(async () => {
        render(
            <SettingsProvider>
                <MemoryRouter initialEntries={ [`/convert/${ID}/rights`] }>
                    <App />
                </MemoryRouter>
            </SettingsProvider>
        );
    });
}

beforeEach(() => localStorage.clear());

test('the answers are saved, with where they were found, and the verdict shows', async () => {
    const saves = mockApi(() => ({
        verdict: { verdict: 'free', free_from: '1978-01-01', reasons: [], decided: false },
        book: { ...BOOK, stage: 'editing', status: 'ready' },
    }));
    await renderRights();
    expect(screen.getByText('Not checked yet')).toBeInTheDocument();
    expect(screen.getByText('Booksmith is reading the PDF meanwhile: step 2 of 3.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('When did the author die?'), { target: { value: '1907' } });
    fireEvent.change(screen.getAllByLabelText('Where did you find it?')[0], { target: { value: 'Library catalogue' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Is this a translation?' })).getByRole('button', { name: 'No' }));

    expect(await screen.findByText('Free to publish')).toBeInTheDocument();
    expect(saves[saves.length - 1]).toMatchObject({ author_died: '1907', author_source: 'Library catalogue' });
    expect(screen.getByText(/In the public domain since 1 January 1978/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue to the book' })).toHaveAttribute('href', `/convert/${ID}/edit`);
});

test('a translation asks about its translator', async () => {
    mockApi(() => ({ verdict: NONE, book: BOOK }));
    await renderRights();
    expect(screen.queryByLabelText('When did the translator die?')).toBeNull();

    fireEvent.click(within(screen.getByRole('group', { name: 'Is this a translation?' })).getByRole('button', { name: 'Yes' }));

    expect(screen.getByLabelText('When did the translator die?')).toBeInTheDocument();
    expect(screen.getByLabelText('When was the translation first published?')).toBeInTheDocument();
});

test('an unclear book says why and takes a decision', async () => {
    const unclear = { verdict: 'unclear', free_from: null, reasons: ['posthumous'], decided: false };
    const saves = mockApi((answers) => ({
        verdict: answers.decision ? { verdict: answers.decision, free_from: null, reasons: ['posthumous'], decided: true } : unclear,
        book: BOOK,
    }), { answers: { ...EMPTY, author_died: 1907, posthumous: true }, verdict: unclear, book: BOOK });
    await renderRights();

    expect(screen.getByText('Unclear')).toBeInTheDocument();
    expect(screen.getByText(/may have a term of its own: ask the lawyer/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue to the book' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Not free' }));
    fireEvent.change(screen.getByLabelText('Why'), { target: { value: 'Published 1950, unsure' } });

    expect(await screen.findByText('Not free yet')).toBeInTheDocument();
    expect(saves[saves.length - 1]).toMatchObject({ decision: 'not_free', decision_note: 'Published 1950, unsure' });
    expect(screen.getByText('You decided it isn’t free. The book waits here.')).toBeInTheDocument();
});

test('a book not free yet says from when', async () => {
    const later = { verdict: 'not_free', free_from: '2041-01-01', reasons: [], decided: false };
    mockApi(() => ({ verdict: later, book: BOOK }), { answers: { ...EMPTY, author_died: 1970 }, verdict: later, book: { ...BOOK, status: 'ready' } });
    await renderRights();

    expect(screen.getByText('Free from 1 January 2041. The book waits until then.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue to the book' })).toBeNull();
});
