import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteBook, listBooks } from '../helpers/api';
import { fill, longDate } from '../helpers/format';
import { useSettings } from '../helpers/settings';
import { BookTitle, Initial, StageTrack, When } from '../includes/book';
import { Close } from '../includes/icons';
import NewBook from '../includes/new-book';
import { usePageTitle } from '../includes/page';

// How often to look again while a book is being read
const POLL_MS = 2000;

const GROUPS = ['you', 'waiting', 'ready', 'published'];

// What the book needs next, in plain words, and whose turn it is: `tone` is you (cinnabar),
// wait (ochre) or fine (verdigris), and `group` the part of the list it goes in.
export function nextStep(t, book, lang) {
    const next = t.home.next;
    if (book.stage === 'rights') {
        if (book.rights === 'not_free') return { group: 'waiting', tone: 'you', text: fill(next.notFree, { date: longDate(book.free_from, lang) }), who: next.notFreeWho };
        if (book.rights === 'unclear') return { group: 'you', tone: 'you', text: next.unclear, who: next.unclearWho };
        return { group: 'you', tone: 'you', text: next.rights, who: book.status === 'reading' ? next.rightsWho : '' };
    }
    if (book.status === 'reading') {
        return { group: 'waiting', tone: 'wait', text: next.reading, who: fill(next.readingWho, { n: book.step + 1, total: book.steps }) };
    }
    if (book.status === 'failed') return { group: 'you', tone: 'you', text: next.failed, who: next.failedWho };
    if (book.stage === 'published') return { group: 'published', tone: 'fine', text: next.published, who: '' };
    if (book.stage === 'ready') return { group: 'ready', tone: 'fine', text: next.ready, who: next.readyWho };
    return { group: 'you', tone: 'you', text: next.edit, who: next.editWho };
}

// Where a book opens: its rights first, then the editor once it's been read.
export function bookUrl(book) {
    if (book.stage === 'rights') return `/convert/${book.id}/rights`;
    return book.status === 'ready' ? `/convert/${book.id}/edit` : `/convert/${book.id}`;
}

function Home({ adding = false }) {
    const { t, lang } = useSettings();
    usePageTitle(t.nav.inProgress);
    const [books, setBooks] = useState(null);
    const [error, setError] = useState(false);

    const load = useCallback(() => listBooks().then((list) => {
        setBooks(list);
        setError(false);
        return list;
    }), []);

    // Load the books, and again while any is still being read.
    useEffect(() => {
        let timer;
        let stopped = false;
        async function poll() {
            try {
                const list = await load();
                if (!stopped && list.some((book) => book.status === 'reading')) timer = setTimeout(poll, POLL_MS);
            } catch {
                if (!stopped) setError(true);
            }
        }
        poll();
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, [load]);

    async function remove(book) {
        if (!window.confirm(fill(t.home.deleteAsk, { title: book.title || book.name }))) return;
        try {
            await deleteBook(book.id);
        } catch {}
        load().catch(() => setError(true));
    }

    const steps = (books || []).map((book) => ({ book, next: nextStep(t, book, lang) }));
    const needYou = steps.filter(({ next }) => next.group === 'you').length;

    return (
        <section className="bf-register">
            <header className="bf-greet">
                <h1>{ t.home.title }</h1>
                { books && <p>{ books.length === 0 ? t.home.empty : needYou === 0 ? t.home.nothing : fill(needYou === 1 ? t.home.needsOne : t.home.needsMany, { n: needYou }) }</p> }
            </header>

            { adding && <NewBook /> }
            { error && <div className="bf-alert mb-3" role="alert">{ t.home.loadError }</div> }
            { books && books.length === 0 && !adding && <Link to="/new" className="btn btn-ink">{ t.nav.newBook }</Link> }

            { GROUPS.map((group) => {
                const rows = steps.filter(({ next }) => next.group === group);
                if (rows.length === 0) return null;
                return (
                    <section key={ group } aria-label={ t.home.groups[group] }>
                        <h2 className="bf-group">{ t.home.groups[group] }</h2>
                        <ul className="bf-rows">
                            { rows.map(({ book, next }) => (
                                <li key={ book.id } className="bf-row">
                                    <Initial title={ book.title || book.name } />
                                    <Link className="bf-row-link" to={ bookUrl(book) }>
                                        <BookTitle t={ t } book={ book } />
                                    </Link>
                                    <StageTrack t={ t } book={ book } />
                                    <div className={ `bf-next ${next.tone}` }>{ next.text }{ next.who && <small>{ next.who }</small> }</div>
                                    <When lang={ lang } date={ book.updated_at } />
                                    <button
                                        type="button"
                                        className="bf-row-delete"
                                        aria-label={ fill(t.home.delete, { title: book.title || book.name }) }
                                        title={ fill(t.home.delete, { title: book.title || book.name }) }
                                        onClick={ () => remove(book) }
                                    >
                                        <Close size={ 16 } />
                                    </button>
                                </li>
                            )) }
                        </ul>
                    </section>
                );
            }) }
        </section>
    );
}

export default Home;
