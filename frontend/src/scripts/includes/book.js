import { ago, initialOf } from '../helpers/format';

// The stages a book goes through, in order (backend Conversion.STAGES).
export const STAGES = ['rights', 'editing', 'ready', 'published'];

export function Initial({ title }) {
    return <span className="bf-initial" aria-hidden="true">{ initialOf(title) }</span>;
}

// The book's title (or its PDF's name), its Etrati number once it's been sent to the
// books repo, and its author.
export function BookTitle({ t, book }) {
    return (
        <div className="bf-book-title">
            <b>{ book.title || book.name }</b>
            <small>{ book.number && <span className="bf-number">{ book.number }</span> }{ book.author || t.books.noAuthor }</small>
        </div>
    );
}

// Where the book is among the stages. The stop it's at shows how it's going: at rights,
// not free yet (blocked) or unclear (waiting); at editing, being read (waiting) or
// failed (blocked); otherwise at work.
export function StageTrack({ t, book }) {
    const at = STAGES.indexOf(book.stage);
    const state = book.stage === 'rights'
        ? { not_free: 'blocked', unclear: 'wait' }[book.rights] || 'now'
        : { reading: 'wait', failed: 'blocked' }[book.status] || 'now';
    return (
        <ol className="bf-track" aria-label={ t.books.stageOf.replace('{stage}', t.books.stages[book.stage]) }>
            { STAGES.map((stage, index) => {
                const done = book.stage === 'published' || index < at;
                const cls = done ? 'done' : index === at ? state : '';
                return <li key={ stage } className={ cls } title={ t.books.stages[stage] }><i /><span>{ t.books.stages[stage] }</span></li>;
            }) }
        </ol>
    );
}

export function When({ lang, date }) {
    return <time className="bf-when" dateTime={ date }>{ ago(date, lang) }</time>;
}
