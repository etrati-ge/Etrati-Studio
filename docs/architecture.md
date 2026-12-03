# Etrati Studio: architecture and roadmap

Decided with Andria on 2026-12-01. This is the reference for what the Studio is, how
books move from a PDF to etrati.ge, and what to build next. The UI is drawn in
[design/studio-mockup.html](design/studio-mockup.html); the MVP is specified in
[superpowers/specs/2026-12-01-studio-mvp-design.md](superpowers/specs/2026-12-01-studio-mvp-design.md).

## What it is

Etrati Studio (formerly Bookflow, now `etrati-ge/Etrati-Studio`) is Etrati's private
workspace for making books. Every book is a project that moves through stages, and the
Studio always shows what each book needs next. Nothing is lost when it's closed.

Stages, in order: **Rights → Editing → Ready → Published**. (Until 2026-12-02 there were
six: Sources was never built, and Converting and Proofreading turned out to be one thing,
reading the text against the PDF and fixing it, so they're Editing now.)

## The three projects

| Project | Repo | Role |
|---|---|---|
| Booksmith | `andriaberi/Booksmith` | The engine: PDF to book data (JSON) to EPUB. Used by both apps. |
| Etrati Studio | `etrati-ge/Etrati-Studio` | Where books are made. Runs locally on Andria's computer for now. |
| Etrati-Web | `etrati-ge/Etrati-Web` | The public site, etrati.ge. |
| Books repo | private GitHub repo (to create) | The official record of published books: one `<number>.json` per book. |

## How a book flows

```
PDF ──> Studio (SQL database: the workbench)
          │  Publish = commit <number>.json, message = "what changed"
          v
        private books repo on GitHub  ──(push webhook)──>  Etrati-Web
                                                            builds the EPUB with Booksmith,
                                                            takes the cover from the JSON,
                                                            serves etrati.ge/book/<number>
Studio <──(Studio fetches with a secret key)── reader reports on etrati.ge
```

- **The Studio's database is the workbench**: drafts, autosave, proofreading progress,
  rights answers and evidence, and the source PDFs. Nothing lives in loose folders.
- **Publish sends only the JSON** to the private books repo. The JSON already holds
  everything the site needs: details, text, notes, cover and pictures (about 830 KB for
  გლახის ნაამბობი). EPUBs aren't stored anywhere; Booksmith rebuilds them from the JSON.
- **Etrati-Web fetches the repo** when GitHub tells it about a push, and builds each
  changed book. It needs Booksmith and a read-only key to the repo.
- **Reader reports go the other way**: the Studio can reach etrati.ge, but not the
  reverse, so the Studio fetches open reports through a private address protected by a
  secret key kept in `.env`.

## Decisions

- **Storage:** SQL (Django, SQLite today). Sortable things get columns: Etrati number,
  title, author, stage, rights verdict and evidence, proofreading progress. The book's
  content stays one JSON column in Booksmith's format, so nothing is translated back and
  forth. Source PDFs are stored in the database.
- **Books are kept.** Today's delete-after-the-tab-closes behaviour (`converter/cleanup.py`)
  goes away.
- **Etrati number:** an increasing whole number (#42), assigned only when the book is
  published, that is, sent to the books repo (changed on 2026-12-02; it used to be on
  adding). Never changed and never reused, even after deletion (gaps are fine). Books
  being worked on have none; the database keeps its own internal id.
- **Identifier:** Booksmith's `metadata.identifier` (the EPUB's `dc:identifier`) is set
  to `etrati-<number>`, without zero-padding, when the number is given. Until then it
  stays Booksmith's PDF-hash `urn:uuid:…`.
  Reading apps then see a republished book as a new version of the same book.
- **File name in the repo:** `<number>.json`, e.g. `42.json`.
- **Web address:** `etrati.ge/book/<number>`. Books already published keep working
  through redirects from their old addresses.
- **Rights:** stored exactly as `Public domain`, set by the rights check when the book is
  free (Etrati-Web only imports that exact value); the editor shows it but doesn't
  let it be typed. The rights check records the evidence behind each verdict
  (death years and where they were found), not just the verdict.
- **Takedowns:** deleting a book's JSON from the repo removes it from the site.
- **Engine compatibility:** Booksmith must read older and newer JSON: fields it doesn't
  know are ignored, and missing optional fields get defaults. Today an unknown metadata
  field makes it refuse the book.
- **End page:** Booksmith's `colophon` text, heading "About this edition" /
  "გამოცემის შესახებ". New books start from a template file (`backend/end-page.txt`,
  empty for now). Leftover `____` blanks are allowed. No "last corrected" line.
- **Report form:** rate-limited per visitor.

## Design direction (see the mockup)

A scriptorium: ეტრატი is parchment. Each book is marked by a cinnabar Asomtavruli
initial of its title. Colours are manuscript pigments with fixed meanings: cinnabar =
needs you or blocked, verdigris = free or done, ochre = waiting, lapis = links. Noto
Serif Georgian for books and titles, Instrument Sans for the interface. Light and dark
modes (follows the system until switched, then remembers).

- **In progress:** one book per row, grouped Needs you / Waiting / Published, each with a
  stage track and the next step in plain words. New book opens inline at the top.
- **Book workspace:** steps down the left (Rights, Edit, Proofread, Finish, Export),
  collapsing to numbers while editing or proofreading.
- **Editor:** contents with include toggles, the text as a page, the PDF beside it.
- **Finished:** ready and published books with EPUB, JSON, PDF and Cover downloads, and
  downloading several at once. Everything comes from the database.
- **Reader reports:** an inbox; each report opens the editor at its book.

## Tasks, in order

Status: `[ ]` to do, `[~]` designed, `[x]` done.

### MVP: today's editor plus the end page
The MVP design was approved on 2026-12-01. Next: plan it, then build it (no commits).
- [x] Download JSON (Studio)
- [x] End page support in Booksmith (`colophon`, v2.1.0; Georgian heading v2.2.1)
- [x] Studio: end page box in the editor, starting from `backend/end-page.txt`
- [x] Studio: rights dropdown (not set / `Public domain`)
- [x] Studio: pin Booksmith `v2.2.1` (now `v3.0.0`, the engine split into stages)

### Phase 2, in this order
- [~] **a. Saved books:** the SQL model above, stop deleting books, autosave, Etrati
      numbers (given on publish: `Conversion.give_number()`, for g to call),
      `etrati-<number>` identifier, PDFs in the database. Done except the
      PDFs, which are still files under `backend/media/` (now kept, never deleted).
- [ ] **b. Open JSON + PDF:** bring existing work into the Studio.
- [x] **c. Rights check:** the first step for every new book (Booksmith reads the PDF
      meanwhile). The questions, where each answer was found, the verdict (free / not
      yet free with the date / unclear with the reasons), and your own decision for an
      unclear book. The known rule is in `backend/converter/rights.py`: life + 70
      years, free from the 1st of January after, for the author and a translator.
      Still for the lawyer: an editor's own text in an edition, and works first
      published after the author's death (both come out unclear for now).
- [~] **d. Proofreading:** merged into the editor (Editing). Reading beside the PDF and
      fixing in place are done; still to add there: "check later" notes, progress that
      remembers where you stopped, the proofread date.
- [x] **e. Home:** the In progress register and the Finished section, with dark mode.
      Also "Mark as ready" in the editor, the first piece of f. Not yet: search,
      filters, and downloading several books at once.
- [ ] **f. Finishing checklist.**
- [ ] **g. Publish:** commit `<number>.json` to the private books repo.

### Booksmith
- [ ] Read JSON with unknown fields (ignore them) and missing optional ones (defaults).
      Needed before any new field, such as category, appears in published JSON.

### Etrati-Web
- [ ] Build books from the repo: GitHub push webhook, a read-only key, Booksmith pinned to
      the same version as the Studio, EPUB and cover made from the JSON.
- [ ] Remove books whose JSON was deleted (takedowns).
- [ ] `etrati.ge/book/<number>` with redirects from the old addresses.
- [ ] Report a mistake: the form on book pages, rate limiting, and a private address
      for the Studio protected by a secret key.

### Later
- Publish to etrati.ge directly from the Studio, and the reader reports inbox.
- Proofreaders as Studio users. That needs the Studio on a server with logins, which
  changes where PDFs live and how reports arrive.
- Backups of the Studio's database (the only copy of PDFs and unfinished work). For
  now the PDFs are kept in the database.
- Book categories in Booksmith's data (Etrati-Web's importer already reads `category`).
- The cover template (being designed).

## Known limits

- A Georgian book's end page prints the rights in English, `Public domain`, because
  that's the exact value Etrati-Web imports.
- Etrati-Web and the Studio must use the same Booksmith version, or the site's EPUB
  could differ from the Studio's preview.
