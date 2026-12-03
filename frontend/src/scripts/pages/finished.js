import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { downloadBookFile, errorCode, listBooks, pdfUrl } from '../helpers/api';
import { useSettings } from '../helpers/settings';
import { BookTitle, Initial, When } from '../includes/book';
import { usePageTitle } from '../includes/page';

// Ready and published books, with every file that goes with them. All of it comes from
// the Studio's database, so a download is always the book as it is now.
function Finished() {
    const { t, lang } = useSettings();
    usePageTitle(t.nav.finished);
    const [books, setBooks] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState('');

    useEffect(() => {
        listBooks()
            .then((list) => setBooks(list.filter((book) => ['ready', 'published'].includes(book.stage))))
            .catch(() => setError('server'));
    }, []);

    async function download(book, format) {
        setError('');
        setBusy(`${book.id}-${format}`);
        try {
            await downloadBookFile(book.id, format);
        } catch (e) {
            setError(errorCode(e, t.finished.errors));
        } finally {
            setBusy('');
        }
    }

    return (
        <section className="bf-register">
            <header className="bf-greet">
                <h1>{ t.finished.title }</h1>
                <p>{ t.finished.lead }</p>
            </header>
            { error && <div className="bf-alert mb-3" role="alert">{ t.finished.errors[error] }</div> }
            { books && books.length === 0 && <p className="bf-muted">{ t.finished.empty }</p> }
            { books && books.length > 0 && (
                <>
                    <ul className="bf-rows">
                        { books.map((book) => (
                            <li key={ book.id } className="bf-row bf-shelf-row">
                                <Initial title={ book.title || book.name } />
                                <Link className="bf-row-link" to={ `/convert/${book.id}/edit` }><BookTitle t={ t } book={ book } /></Link>
                                <div className={ `bf-state ${book.stage}` }>
                                    <b>{ t.books.stages[book.stage] }</b>
                                    <small><When lang={ lang } date={ book.updated_at } /></small>
                                </div>
                                <div className="bf-files" aria-label={ t.finished.download }>
                                    { ['epub', 'json'].map((format) => (
                                        <button key={ format } type="button" className="bf-file" disabled={ busy === `${book.id}-${format}` } onClick={ () => download(book, format) }>
                                            { t.finished.files[format] }
                                        </button>
                                    )) }
                                    <a className="bf-file" href={ pdfUrl(book.id) } download>{ t.finished.files.pdf }</a>
                                    { book.cover_url && <a className="bf-file" href={ book.cover_url } download="cover.jpg">{ t.finished.files.cover }</a> }
                                </div>
                            </li>
                        )) }
                    </ul>
                    <p className="small bf-muted mt-3">{ t.finished.note }</p>
                </>
            ) }
        </section>
    );
}

export default Finished;
