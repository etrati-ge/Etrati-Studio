import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getRights, saveRights } from '../helpers/api';
import { fill, longDate } from '../helpers/format';
import { useSettings } from '../helpers/settings';
import { BookTitle, Initial } from '../includes/book';
import Message from '../includes/message';
import { usePageTitle } from '../includes/page';

// Answers wait this long after the last change before they're saved and judged.
const SAVE_DELAY_MS = 500;
// While Booksmith reads the PDF, how often to ask how far it's got
const POLL_MS = 1500;

// The rights check, first thing for every book: a few questions, where each answer was
// found, and the verdict the server gives them. A free book goes on to editing.
function Rights() {
    const { t, lang } = useSettings();
    const r = t.rights;
    const { id } = useParams();
    const [answers, setAnswers] = useState(null);
    const [verdict, setVerdict] = useState(null);
    const [book, setBook] = useState(null);
    const [state, setState] = useState('saved');
    const [missing, setMissing] = useState(false);
    usePageTitle(r.title);

    const changed = useRef(false);

    // Load, and keep asking while the PDF is being read, so the page knows when the
    // book can be opened.
    useEffect(() => {
        let timer;
        let stopped = false;
        async function load(first) {
            try {
                const data = await getRights(id);
                if (stopped) return;
                if (first) setAnswers(data.answers);
                if (first) setVerdict(data.verdict);
                setBook(data.book);
                if (data.book.status === 'reading') timer = setTimeout(() => load(false), POLL_MS);
            } catch (e) {
                if (!stopped && e.code === 'not_found') setMissing(true);
            }
        }
        load(true);
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, [id]);

    // Save a moment after the last change; the verdict comes back with the save.
    useEffect(() => {
        if (!answers || !changed.current) return undefined;
        setState('saving');
        const timer = setTimeout(() => {
            saveRights(id, answers)
                .then((data) => {
                    setVerdict(data.verdict);
                    setBook(data.book);
                    setState('saved');
                })
                .catch(() => setState('error'));
        }, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [id, answers]);

    if (missing) {
        return (
            <Message title={ t.reading.notFound }>
                <Link to="/" className="btn btn-cobalt px-4">{ t.editor.allBooks }</Link>
            </Message>
        );
    }
    if (!answers) return <section className="bf-register" aria-busy="true" />;

    const set = (key, value) => {
        changed.current = true;
        setAnswers((old) => ({ ...old, [key]: value }));
    };

    return (
        <section className="bf-register bf-rights">
            <Link to="/" className="bf-back">{ t.editor.allBooks }</Link>
            <header className="bf-rights-head">
                <Initial title={ book.title || book.name } />
                <BookTitle t={ t } book={ book } />
            </header>
            <h1 className="bf-rights-title">{ r.title }</h1>
            <p className="bf-rights-lede">{ r.lede }</p>

            <div className="bf-rights-grid">
                <Verdict t={ t } lang={ lang } verdict={ verdict } answers={ answers } set={ set }>
                    <Reading t={ t } book={ book } free={ verdict.verdict === 'free' } />
                </Verdict>
                <div className="bf-sheet">
                    <Question label={ r.authorDied } hint={ r.authorDiedHint }>
                        <Year id="bf-author-died" label={ r.authorDied } value={ answers.author_died } onChange={ (v) => set('author_died', v) } />
                    </Question>
                    <Source id="bf-author-source" label={ r.source } placeholder={ r.sourcePlaceholder } value={ answers.author_source } onChange={ (v) => set('author_source', v) } />

                    <Question label={ r.translation }>
                        <YesNo t={ t } label={ r.translation } value={ answers.translation } onChange={ (v) => set('translation', v) } />
                    </Question>
                    { answers.translation && (
                        <>
                            <Question label={ r.translatorDied } hint={ r.translatorDiedHint }>
                                <Year id="bf-translator-died" label={ r.translatorDied } value={ answers.translator_died } onChange={ (v) => set('translator_died', v) } />
                            </Question>
                            <Source id="bf-translator-source" label={ r.source } placeholder={ r.sourcePlaceholder } value={ answers.translator_source } onChange={ (v) => set('translator_source', v) } />
                            <Question label={ r.translationPublished }>
                                <Year id="bf-translation-published" label={ r.translationPublished } value={ answers.translation_published } onChange={ (v) => set('translation_published', v) } />
                            </Question>
                        </>
                    ) }

                    <Question label={ r.editorAdditions } hint={ r.editorAdditionsHint }>
                        <YesNo t={ t } label={ r.editorAdditions } value={ answers.editor_additions } onChange={ (v) => set('editor_additions', v) } />
                    </Question>
                    <Question label={ r.posthumous }>
                        <YesNo t={ t } label={ r.posthumous } value={ answers.posthumous } onChange={ (v) => set('posthumous', v) } />
                    </Question>

                    <label className="bf-rights-label" htmlFor="bf-rights-note">{ r.note }</label>
                    <textarea id="bf-rights-note" className="form-control bf-rights-note" rows={ 3 } placeholder={ r.notePlaceholder } value={ answers.note } onChange={ (e) => set('note', e.target.value) } />
                    <p className={ `bf-rights-saved ${state}` } role="status">{ r.saveStates[state] }</p>
                </div>

            </div>
        </section>
    );
}

function Question({ label, hint, children }) {
    return (
        <div className="bf-q">
            <p>{ label }{ hint && <small>{ hint }</small> }</p>
            { children }
        </div>
    );
}

// A year, typed: kept as typed while it's being written, saved as a number.
function Year({ id, label, value, onChange }) {
    return (
        <input
            id={ id }
            className="form-control bf-year"
            inputMode="numeric"
            maxLength={ 4 }
            aria-label={ label }
            value={ value ?? '' }
            onChange={ (e) => onChange(e.target.value.replace(/\D/g, '') || null) }
        />
    );
}

// Where an answer was found: the evidence kept with the verdict.
function Source({ id, label, placeholder, value, onChange }) {
    return (
        <div className="bf-q-source">
            <label htmlFor={ id }>{ label }</label>
            <input id={ id } className="form-control form-control-sm" placeholder={ placeholder } value={ value } onChange={ (e) => onChange(e.target.value) } />
        </div>
    );
}

function YesNo({ t, label, value, onChange }) {
    return (
        <div className="bf-seg bf-yesno" role="group" aria-label={ label }>
            { [[false, t.rights.no], [true, t.rights.yes]].map(([option, text]) => (
                <button key={ text } type="button" className={ value === option ? 'on' : '' } aria-pressed={ value === option } onClick={ () => onChange(option) }>
                    { text }
                </button>
            )) }
        </div>
    );
}

// What the answers come to, and for an unclear book the person's own decision.
// A band across the page; `children` (the reading status and the way on) sit at its
// right.
function Verdict({ t, lang, verdict, answers, set, children }) {
    const r = t.rights;
    const { verdict: kind, free_from: from, reasons, decided } = verdict;
    if (!kind) {
        return (
            <div className="bf-verdict none">
                <div className="bf-verdict-main"><b>{ r.verdicts.none }</b><p>{ r.verdicts.noneText }</p></div>
                { children }
            </div>
        );
    }

    const unclear = kind === 'unclear' || decided;
    return (
        <div className={ `bf-verdict ${kind}` } aria-live="polite">
            <div className="bf-verdict-main">
            <b>{ r.verdicts[kind] }</b>
            { kind === 'free' && <p>{ from ? fill(r.freeSince, { date: longDate(from, lang) }) : r.freeDecided }</p> }
            { kind === 'not_free' && <p>{ from ? fill(r.notFreeUntil, { date: longDate(from, lang) }) : r.notFreeDecided }</p> }
            { reasons.length > 0 && (
                <ul className="bf-reasons">{ reasons.map((reason) => <li key={ reason }>{ r.reasons[reason] }</li>) }</ul>
            ) }
            { unclear && (
                <div className="bf-decide">
                    <div>
                        <span className="bf-rights-label">{ r.decide }</span>
                        <div className="bf-seg" role="group" aria-label={ r.decide }>
                            { ['free', 'not_free'].map((option) => (
                                <button key={ option } type="button" className={ answers.decision === option ? 'on' : '' } aria-pressed={ answers.decision === option } onClick={ () => set('decision', answers.decision === option ? null : option) }>
                                    { r.decisions[option] }
                                </button>
                            )) }
                        </div>
                    </div>
                    <div>
                        <label className="bf-rights-label" htmlFor="bf-decision-note">{ r.decisionNote }</label>
                        <textarea id="bf-decision-note" className="form-control bf-rights-note" rows={ 1 } value={ answers.decision_note } onChange={ (e) => set('decision_note', e.target.value) } />
                    </div>
                </div>
            ) }
            </div>
            { children }
        </div>
    );
}

// How Booksmith's reading of the PDF is going, and the way on once the book is free.
function Reading({ t, book, free }) {
    const r = t.rights;
    let status = r.readingDone;
    if (book.status === 'reading') status = fill(r.reading, { n: book.step + 1, total: book.steps });
    if (book.status === 'failed') status = r.readingFailed;
    return (
        <div className="bf-rights-reading">
            <p className="mb-2">{ status }</p>
            { free && book.status !== 'failed' && (
                <Link to={ book.status === 'ready' ? `/convert/${book.id}/edit` : `/convert/${book.id}` } className="btn btn-ink">{ r.continue }</Link>
            ) }
        </div>
    );
}

export default Rights;
