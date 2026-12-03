# Studio MVP: end page and rights dropdown

The first step of turning Etrati Studio into Etrati's book workspace (see the roadmap:
MVP, then Phase 2 a–g). The MVP is today's editor plus the end page and Download JSON.
Download JSON is already done.

## Why

Every Etrati book ends with an "About this edition" page (Booksmith's `colophon`), so
the editor must let you write it, starting from a house template. Etrati-Web publishes
only books whose rights are exactly `Public domain`, so rights must not be typed by hand.

## Approaches (template location)

- **A text file (chosen).** `backend/end-page.txt`, committed, empty for now.
  `END_PAGE_TEMPLATE` in `.env` can point to another file. Multi-line text is natural
  in a file, and wording changes show in git.
- A `.env` value like `PUBLISHER`. Rejected: one line per value, so every line break
  would be a `\n`.

## Design

- **Template:** when a new book finishes reading, its `metadata.colophon` is set from
  the template file, next to where `PUBLISHER` is applied (`converter/engine.py`). An
  empty or missing file sets nothing. Books already in progress are never changed.
  Settings: `END_PAGE_TEMPLATE` (a path, default `backend/end-page.txt`), documented
  in `.env.example` and the README beside `PUBLISHER`.
- **End page box:** a multi-line text box among the book's details, labelled "End page"
  / "გამოცემის შესახებ", with a hint that blank lines separate parts. Empty means none.
  `____` blanks are allowed; nothing checks for them.
- **Rights dropdown:** options "not set" (null) and `Public domain`. The stored value
  is exactly `Public domain`; the option's label is translated. Another existing value
  stays as an extra option, the way an unknown language does.
- **Engine:** the Studio's Booksmith pin moves from `v2.0.0` to `v2.2.1`, the first
  release with the colophon and the Georgian heading (`makefile`, `.env.example`).

## Not now

A check for leftover blanks, template variables (like the title), other licences, and
everything in Phase 2.

## Known limit

A Georgian book's end page prints the rights as the English `Public domain`, because
that exact value is what Etrati-Web imports. Changing that is a decision for later
(for example, translating it at print time in Booksmith).

## Tests

- A new book gets the template as its colophon. An empty template file gives none.
- The editor shows the end page box and saves its text, and the rights dropdown saves
  `Public domain` and null and keeps an unknown value.

## Constraints

Local only: commit, never push.
