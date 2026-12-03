import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../app';
import { SettingsProvider } from '../helpers/settings';

const ID = '9f043ee9-e78b-46fc-ae57-b4bbd3825ad6';

const heading = (id, label, page) => ({ type: 'heading', id, label, title: null, level: 1, role: 'body', include: true, page });
const text = (id, body, page, fields = {}) => ({
    type: 'text', id, text: body, lines: [], verse: false, epigraph: false, attribution: false,
    notes: {}, role: 'body', include: true, page, ...fields,
});

const BOOK = {
    version: 1,
    metadata: { title: 'Pride and Prejudice', author: 'Jane Austen', language: 'en', identifier: 'urn:uuid:x' },
    blocks: [
        text('b1', 'PRIDE AND PREJUDICE', 1, { role: 'title-page', include: false }),
        heading('b2', 'Chapter I', 2),
        text('b3', 'It is a truth universally acknowledged.', 2),
        heading('b4', 'Chapter II', 5),
        text('b5', 'Mr. Bennet was among the earliest.', 5),
    ],
    notes: [],
    cover: null,
    cover_source: 'no cover',
    include_notes: true,
};

// The stages the editor moved the book to
let stages = [];

// The API: the book to edit, and saves answered with `problems`.
function mockApi(problems = [], book = BOOK) {
    const saves = [];
    stages = [];
    global.fetch = jest.fn((url, options = {}) => {
        const path = String(url);
        const reply = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
        if (path === `/api/convert/${ID}/book` && options.method === 'PUT') {
            saves.push(JSON.parse(options.body));
            return reply({ problems });
        }
        if (path.includes('/epub-files/')) {
            const page = `<html><head><title>x</title></head><body>Page ${path.split('/').pop()}</body></html>`;
            return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(page) });
        }
        if (path.startsWith(`/api/convert/${ID}/preview?block=`)) {
            const block = decodeURIComponent(path.split('block=')[1]);
            return reply({ url: `/api/convert/${ID}/epub-files/EPUB/text/for-${block}.xhtml` });
        }
        if (path === `/api/convert/${ID}/stage` && options.method === 'POST') {
            // Only the stages the server lets the editor set (views.SETTABLE_STAGES)
            const stage = JSON.parse(options.body).stage;
            if (!['editing', 'ready'].includes(stage)) return reply({ error: 'bad_stage' }, 400);
            stages.push(stage);
            return reply({ stage });
        }
        if (path === `/api/convert/${ID}/cover` && options.method === 'POST') {
            return reply({ cover_url: '/media/conversions/x/cover.jpg?v=2' });
        }
        if (path === `/api/convert/${ID}/book`) {
            return reply({ book, name: 'pride', pages: 9, cover_url: null, number: 42, stage: 'editing' });
        }
        return reply({});
    });
    document.cookie = 'csrftoken=test';
    return saves;
}

async function renderEditor() {
    await act(async () => {
        render(
            <SettingsProvider>
                <MemoryRouter initialEntries={ [`/convert/${ID}/edit`] }>
                    <App />
                </MemoryRouter>
            </SettingsProvider>
        );
    });
}

beforeEach(() => localStorage.clear());

test('the editor opens on the first section with something in the EPUB', async () => {
    const saves = mockApi();
    await renderEditor();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chapter I');
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    expect(saves).toHaveLength(0);
});

test('the editor shows the book: details, contents and the first section', async () => {
    mockApi();
    await renderEditor();
    fireEvent.click(screen.getByRole('button', { name: /Before the first chapter/ }));

    expect(screen.getByLabelText('Title')).toHaveValue('Pride and Prejudice');
    expect(screen.getByLabelText('Author')).toHaveValue('Jane Austen');
    const contents = within(screen.getByRole('main')).getByRole('list', { name: '' }).closest('section');
    expect(within(contents).getByText('Before the first chapter')).toBeInTheDocument();
    expect(within(contents).getByText('Chapter II')).toBeInTheDocument();
    expect(screen.getByText('PRIDE AND PREJUDICE')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Page 1 of the PDF/ })).toBeInTheDocument();
});

test('picking a chapter in the contents shows its paragraphs', async () => {
    mockApi();
    await renderEditor();

    fireEvent.click(screen.getByRole('button', { name: /Chapter II/ }));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chapter II');
    expect(screen.getByText('Mr. Bennet was among the earliest.')).toBeInTheDocument();
    expect(screen.queryByText('It is a truth universally acknowledged.')).toBeNull();
});

test('a change is saved after a moment', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Pride & Prejudice' } });
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].metadata.title).toBe('Pride & Prejudice');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'));
});

test('the optional details are saved, and an emptied one as nothing', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.change(screen.getByLabelText('Translator'), { target: { value: 'Niko' } });
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].metadata.translator).toBe('Niko');

    fireEvent.change(screen.getByLabelText('Translator'), { target: { value: '' } });
    await waitFor(() => expect(saves).toHaveLength(2));
    expect(saves[1].metadata.translator).toBeNull();
});

test('the end page is saved as written', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.change(screen.getByLabelText('End page'), { target: { value: 'Proofread by ____.\n\nSource: 1884.' } });
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].metadata.colophon).toBe('Proofread by ____.\n\nSource: 1884.');
});

test('rights are shown, not typed: they come from the rights check', async () => {
    mockApi([], { ...BOOK, metadata: { ...BOOK.metadata, rights: 'Public domain' } });
    await renderEditor();

    expect(screen.queryByLabelText('Rights')).toBeNull();
    expect(screen.getByText('Public domain')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rights check' })).toHaveAttribute('href', `/convert/${ID}/rights`);
});

test('a picture shows, and is saved without its image', async () => {
    const picture = { type: 'picture', id: 'p1', page: 2, role: 'body', include: true, data: '/9ggcGljdHVyZQ==', width: 30, height: 20 };
    const blocks = [...BOOK.blocks.slice(0, 3), picture, ...BOOK.blocks.slice(3)];
    const saves = mockApi([], { ...BOOK, blocks });
    await renderEditor();

    const card = screen.getByAltText('Picture').closest('article');
    expect(screen.getByAltText('Picture')).toHaveAttribute('src', 'data:image/jpeg;base64,/9ggcGljdHVyZQ==');
    fireEvent.click(card);
    fireEvent.click(within(card).getByRole('switch'));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].blocks[3]).toEqual({ ...picture, include: false, data: '' });
});

test('a section reads as a page: tools only on the paragraph opened, page marks in the margin', async () => {
    mockApi();
    await renderEditor();

    expect(screen.queryByRole('switch', { name: 'Include in the EPUB' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Paragraph text' })).toBeNull();
    // Chapter I starts on page 2 and its paragraph is on the same page: one mark.
    expect(screen.getAllByText((_, el) => el?.classList?.contains('bf-page-mark')).map((el) => el.textContent)).toEqual(['p. 2']);

    fireEvent.click(screen.getByText('It is a truth universally acknowledged.'));
    expect(screen.getByRole('textbox', { name: 'Paragraph text' })).toHaveValue('It is a truth universally acknowledged.');
    expect(screen.getByRole('switch', { name: 'Include in the EPUB' })).toBeChecked();
});

test('arrow keys move between paragraphs and Esc closes the one open', async () => {
    mockApi();
    await renderEditor();

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByRole('textbox', { name: 'Label' })).toHaveValue('Chapter I');

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByRole('textbox', { name: 'Paragraph text' })).toHaveValue('It is a truth universally acknowledged.');

    // The last paragraph of the section stays open: ↓ doesn't leave the section.
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByRole('textbox', { name: 'Paragraph text' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'Paragraph text' })).toBeNull();
});

test('a click outside the open paragraph closes it; one on another opens that', async () => {
    mockApi();
    await renderEditor();

    fireEvent.click(screen.getByText('It is a truth universally acknowledged.'));
    const box = screen.getByRole('textbox', { name: 'Paragraph text' });

    // Inside the paragraph, its text box and tools keep it open.
    fireEvent.mouseDown(box);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Split at cursor' }));
    expect(screen.getByRole('textbox', { name: 'Paragraph text' })).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('heading', { level: 1 }));
    expect(screen.queryByRole('textbox', { name: 'Paragraph text' })).toBeNull();

    fireEvent.click(screen.getByText('It is a truth universally acknowledged.'));
    const heading = screen.getByRole('heading', { level: 2, name: 'Chapter I' });
    fireEvent.mouseDown(heading);
    fireEvent.click(heading);
    expect(screen.queryByRole('textbox', { name: 'Paragraph text' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Label' })).toHaveValue('Chapter I');
});

test('a paragraph shows its italics and bold', async () => {
    const blocks = BOOK.blocks.map((block) => (block.id === 'b3' ? { ...block, text: 'It is a <i>truth</i> <b>universally</b> acknowledged.' } : block));
    mockApi([], { ...BOOK, blocks });
    await renderEditor();

    expect(screen.getByText('truth').tagName).toBe('EM');
    expect(screen.getByText('universally').tagName).toBe('STRONG');
    expect(screen.queryByText(/<i>/)).toBeNull();
});

test('turning on the title page includes it in the EPUB', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.click(screen.getByRole('switch', { name: 'Title page' }));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].blocks[0].include).toBe(true);
});

test('problems keep the EPUB from being downloaded', async () => {
    mockApi(['no block is included, so there is nothing to write']);
    await renderEditor();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'x' } });

    expect(await screen.findByText('no block is included, so there is nothing to write')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download EPUB' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download JSON' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Mark as ready' })).toBeDisabled();
});

test('leave out all leaves out the whole section at once', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Leave out all' }));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].blocks.slice(1, 3).map((block) => block.include)).toEqual([false, false]);
    expect(saves[0].blocks[3].include).toBe(true);
});

test('select mode leaves out only the ticked paragraphs', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByText('It is a truth universally acknowledged.'));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Leave out' }));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].blocks[1].include).toBe(true);
    expect(saves[0].blocks[2].include).toBe(false);
});

test('a paragraph can be made a heading, which starts a new section', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.click(screen.getByText('It is a truth universally acknowledged.'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: '2' } });

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('It is a truth universally acknowledged.');
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].blocks[2]).toMatchObject({ type: 'heading', level: 2, label: 'It is a truth universally acknowledged.' });
});

test('a paragraph splits at the cursor', async () => {
    const saves = mockApi();
    await renderEditor();

    fireEvent.click(screen.getByText('It is a truth universally acknowledged.'));
    const textarea = screen.getByRole('textbox', { name: 'Paragraph text' });
    textarea.setSelectionRange(14, 14);
    fireEvent.click(screen.getByRole('button', { name: 'Split at cursor' }));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].blocks[2].text).toBe('It is a truth');
    expect(saves[0].blocks[3].text).toBe('universally acknowledged.');
});

test('the cover can be replaced', async () => {
    mockApi();
    await renderEditor();

    const input = screen.getByText('Replace').querySelector('input');
    await act(async () => fireEvent.change(input, { target: { files: [new File(['x'], 'c.png', { type: 'image/png' })] } }));

    expect(screen.getByRole('img', { name: 'Cover' })).toHaveAttribute('src', '/media/conversions/x/cover.jpg?v=2');
});

test('the EPUB tab shows the section as the EPUB writes it', async () => {
    mockApi();
    await renderEditor();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'EPUB' })));
    const frame = () => screen.getByTitle('This section as the EPUB shows it').getAttribute('srcdoc');
    expect(frame()).toContain('Page for-b2.xhtml');
    // Its stylesheet and fonts load from the same place in the EPUB.
    expect(frame()).toContain(`<head><base href="/api/convert/${ID}/epub-files/EPUB/text/">`);

    await act(async () => fireEvent.click(screen.getByText('It is a truth universally acknowledged.')));
    expect(frame()).toContain('Page for-b3.xhtml');
});

test('a published book shows its Etrati number, and a book can be marked ready and back', async () => {
    mockApi();
    await renderEditor();
    expect(screen.getByText('42')).toHaveClass('bf-number');

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Mark as ready' })));
    expect(stages).toEqual(['ready']);
    expect(screen.getByText('Ready')).toBeInTheDocument();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Back to editing' })));
    expect(stages).toEqual(['ready', 'editing']);
    expect(screen.getByRole('button', { name: 'Mark as ready' })).toBeInTheDocument();
});

test('a deleted book says so', async () => {
    global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new Error('no json')) }));
    await renderEditor();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This book has been deleted.');
    expect(screen.getByRole('link', { name: 'All books' })).toHaveAttribute('href', '/');
});

test('the side shows the contents or the book, and the editor has no footer', async () => {
    mockApi();
    await renderEditor();

    expect(screen.getByRole('button', { name: 'Contents' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('navigation', { name: 'Contents' })).toBeInTheDocument();
    expect(document.querySelector('.bf-editor-contents')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Book' }));
    expect(document.querySelector('.bf-editor-contents')).toBeNull();
    expect(screen.getByLabelText('Title').closest('.bf-side-panel')).not.toHaveClass('d-lg-none');
    expect(screen.queryByRole('contentinfo')).toBeNull();
});
