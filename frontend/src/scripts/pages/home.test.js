import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../app';
import { SettingsProvider } from '../helpers/settings';

const NOW = new Date().toISOString();

function book(id, fields) {
    return {
        id, number: 1, stage: 'editing', rights: 'free', free_from: '1978-01-01', title: '', author: '', name: 'scan', size: 1000, pages: 10,
        status: 'ready', step: 2, steps: 3, error: '', cover_url: null, created_at: NOW, updated_at: NOW,
        ...fields,
    };
}

const BOOKS = [
    book('a', { number: 48, title: 'ჯაყოს ხიზნები', author: 'მიხეილ ჯავახიშვილი' }),
    book('b', { number: null, title: '', name: 'bashi-achuki', status: 'reading', step: 1 }),
    book('c', { number: 39, title: 'ვეფხისტყაოსანი', author: 'შოთა რუსთაველი', stage: 'ready', cover_url: '/media/c/cover.jpg' }),
    book('d', { number: 46, title: 'Broken', status: 'failed' }),
];

// The API: the books, and deletes, which take the book out of the list.
function mockApi(books = BOOKS) {
    let list = [...books];
    const deleted = [];
    global.fetch = jest.fn((url, options = {}) => {
        const path = String(url);
        const reply = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
        if (options.method === 'DELETE') {
            const id = path.split('/').pop();
            deleted.push(id);
            list = list.filter((b) => b.id !== id);
            return reply({}, 204);
        }
        if (path === '/api/convert/') return reply({ books: list });
        return reply({});
    });
    document.cookie = 'csrftoken=test';
    return deleted;
}

async function renderAt(path) {
    await act(async () => {
        render(
            <SettingsProvider>
                <MemoryRouter initialEntries={ [path] }>
                    <App />
                </MemoryRouter>
            </SettingsProvider>
        );
    });
}

beforeEach(() => {
    localStorage.clear();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
});

afterEach(() => jest.useRealTimers());

const group = (name) => screen.getByRole('region', { name });

test('books are grouped by whose turn it is, each with its next step', async () => {
    mockApi();
    await renderAt('/');

    expect(screen.getByText('2 books need you.')).toBeInTheDocument();
    const you = group('Needs you');
    expect(within(you).getByText('ჯაყოს ხიზნები')).toBeInTheDocument();
    expect(within(you).getByText('Check and fix the book')).toBeInTheDocument();
    expect(within(you).getByText('Reading failed')).toBeInTheDocument();
    expect(within(group('Waiting')).getByText('Step 2 of 3')).toBeInTheDocument();
    expect(within(group('Ready')).getByText('ვეფხისტყაოსანი')).toBeInTheDocument();
});

test('a row shows its Asomtavruli initial, its number and where it is', async () => {
    mockApi();
    await renderAt('/');

    const row = screen.getByText('ჯაყოს ხიზნები').closest('li');
    expect(within(row).getByText('Ⴟ')).toBeInTheDocument();
    expect(within(row).getByText('48')).toHaveClass('bf-number');
    expect(within(row).getByRole('list', { name: 'Stage: Editing' })).toBeInTheDocument();
    expect(within(row).getByTitle('Rights')).toHaveClass('done');
    expect(within(row).getByTitle('Editing')).toHaveClass('now');
    expect(within(row).getByTitle('Ready')).not.toHaveClass('done');
});

test('a book shows its number only once it has one', async () => {
    mockApi();
    await renderAt('/');

    const row = screen.getByText('bashi-achuki').closest('li');
    expect(row.querySelector('.bf-number')).toBeNull();
});

test('a book starts with its rights: to check, unclear, or parked until its date', async () => {
    mockApi([
        book('r1', { title: 'New', stage: 'rights', rights: '', status: 'reading' }),
        book('r2', { title: 'Unsure', stage: 'rights', rights: 'unclear' }),
        book('r3', { title: 'Later', stage: 'rights', rights: 'not_free', free_from: '2041-01-01' }),
    ]);
    await renderAt('/');

    const you = group('Needs you');
    expect(within(you).getByText('Check the rights')).toBeInTheDocument();
    expect(within(you).getByText('Booksmith reads the PDF meanwhile')).toBeInTheDocument();
    expect(within(you).getByText('Decide the rights')).toBeInTheDocument();
    expect(within(group('Waiting')).getByText('Not free until 1 January 2041')).toBeInTheDocument();
    expect(screen.getByText('New').closest('a')).toHaveAttribute('href', '/convert/r1/rights');
    expect(within(screen.getByText('Later').closest('li')).getByTitle('Rights')).toHaveClass('blocked');
});

test('a read book opens in the editor, one being read on its reading page', async () => {
    mockApi();
    await renderAt('/');

    expect(screen.getByText('ჯაყოს ხიზნები').closest('a')).toHaveAttribute('href', '/convert/a/edit');
    expect(screen.getByText('bashi-achuki').closest('a')).toHaveAttribute('href', '/convert/b');
});

test('a book is deleted only once confirmed', async () => {
    const deleted = mockApi();
    await renderAt('/');
    const button = screen.getByRole('button', { name: 'Delete Broken' });

    window.confirm = jest.fn(() => false);
    await act(async () => fireEvent.click(button));
    expect(deleted).toEqual([]);

    window.confirm = jest.fn(() => true);
    await act(async () => fireEvent.click(button));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Delete Broken?'));
    expect(deleted).toEqual(['d']);
    expect(screen.queryByText('Broken')).toBeNull();
});

test('the list looks again while a book is being read', async () => {
    mockApi();
    await renderAt('/');
    const calls = global.fetch.mock.calls.length;

    await act(async () => jest.advanceTimersByTime(2000));

    expect(global.fetch.mock.calls.length).toBeGreaterThan(calls);
});

test('new book opens inline above the list', async () => {
    mockApi();
    await renderAt('/new');

    expect(screen.getByRole('region', { name: 'New book' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/');
    expect(group('Needs you')).toBeInTheDocument();
});

test('finished shows ready and published books with their files', async () => {
    mockApi();
    await renderAt('/finished');

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Finished');
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText('ვეფხისტყაოსანი')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link', { name: 'PDF' })).toHaveAttribute('href', '/api/convert/c/pdf');
    expect(within(rows[0]).getByRole('link', { name: 'Cover' })).toHaveAttribute('href', '/media/c/cover.jpg');
    expect(within(rows[0]).getByRole('button', { name: 'EPUB' })).toBeInTheDocument();
});

test('finished says how a book gets there when there is none', async () => {
    mockApi([]);
    await renderAt('/finished');
    expect(screen.getByText(/mark it ready in the editor/)).toBeInTheDocument();
});
