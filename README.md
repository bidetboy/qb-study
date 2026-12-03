# QB Study

Quiz bowl practice reader plus Anki-style cloze flashcards, built on the [QB Reader API](https://www.qbreader.org/api-docs).

## Hosting

The site in `docs/` is fully static and deploys with GitHub Pages (Settings → Pages → Deploy from branch → `main` / `/docs`). Every push to `main` updates the live site. When accounts are configured, each user's progress is saved to Supabase and syncs across devices; otherwise data is stored in the browser (IndexedDB).

**Cache busting:** after changing anything in `docs/`, run `npm run stamp` before committing. It adds a content-hash `?v=` to every script and stylesheet URL so browsers never mix new and cached files.

## Accounts & sync (Supabase)

Logins and cross-device sync use a free [Supabase](https://supabase.com) project. Until `docs/js/config.js` is filled in, the app runs without accounts.

1. Create a project at supabase.com (free tier).
2. **SQL Editor → New query**: paste `supabase/schema.sql` and run it. This creates one private row of app data per user, protected by row-level security.
3. **Authentication → Sign In / Providers → Email**: turn **off** “Confirm email”. (Usernames are mapped to placeholder addresses that are never emailed.)
4. **Project Settings → API**: copy the Project URL and the `anon` public key into `docs/js/config.js`, then commit and push.

**Forgot password:** there is no email, so each account gets a one-time recovery code at sign-up (stored only as a bcrypt hash). “Forgot password?” on the login screen takes username + recovery code + new password, then issues a fresh code. Users can change their password or make a new code under **Decks → Settings & data → Account**.

Note: free Supabase projects pause after a week with no activity; restore it from the dashboard if that happens.

## Local development

```bash
node server.js
```

Then open http://localhost:5178. No dependencies; requires Node 18+. Locally, data is saved to `data/db.json` (daily backups in `data/backups/`).

## Features

- **Decks**: create decks, write cloze notes (`{{c1::answer}}`, `{{c1::answer::hint}}`), study with an SM-2 scheduler (Again/Hard/Good/Easy, undo, daily new-card limit). A note can belong to several decks at once and keeps one review schedule; pick decks when adding, or select notes in a deck and use “Add to decks…”. Tick several decks on the Decks page and press “Study selected decks” to review them together in one session. “Reset progress” on a deck page puts all its cards back to new (with a confirmation).
- **Folders inside a deck**: organize a deck like a file system, e.g. *American plays* › *Arthur Miller* › *The Crucible*, with cards about the author directly in his folder and cards about each play in the play's folder. Folders nest as deep as you like. Click a folder to open it (the path at the top takes you back up; each folder has its own link). Every folder shows its new/learn/due counts including everything inside it, and has its own **Study** button; its ⋯ menu can also study only the cards directly in it, make a folder inside, rename, move it into another folder, reorder, or delete it (its cards and subfolders move up a level; no cards are deleted). Tick several folders to study them together. Move cards with “Move to folder…” (select several, shift-click for a range), or drag them onto a folder or a folder in the path. “＋ Add card” and “Import…” from inside a folder put the new cards there, and the editor has a folder picker. All folders share the deck's daily new-card limit.
- **Card list tools**: search (covers every folder below the one you're in), filter by New / Learning / Due now / Studied, sort by newest, oldest, A–Z, due soonest or most lapses, and “Include subfolders” to list everything at once with each card's folder shown. Click a note to see each of its cards as it will be studied, with its answer, back extra and review stats. Filter, sort and subfolder choices are remembered per deck in this browser.
- **Import cloze notes** from a Google Doc (File → Download → Plain text), a CSV/TSV, or pasted text: “Import from a file…” on the Decks page, or “Import…” on a deck. Opened from inside a folder, notes go into that folder (or pick one under step 4). Pick what separates one note from the next (new line, blank line, tab, comma, semicolon, or any custom text) and how clozes are marked: `{{c1::…}}`, or your own marks like `[answer]`, `{answer}`, `{{answer}}` or any custom pair such as `<<answer>>`, which become `{{c1::…}}`, `{{c2::…}}`, … (or all one card). Notes that already use `{{c1::…}}` keep their brackets as plain text. The preview shows every note, every card as it will be studied, and every skipped piece with the reason. Pieces without a cloze (like headings) are skipped, leading bullets and numbering are removed, and notes already in the deck are skipped so an updated doc can be re-imported.
- **Multiplayer**: live tossup rooms over Supabase Realtime (no tables needed). Create a room, share the link or code; everyone hears the same question, first buzz answers (15/10/−5, lockout after a miss, prompts), with a live scoreboard and chat. The room creator hosts (filters, speed, skip); if the host leaves, another player takes over. Players can set a display name (defaults to their username).
- **Reader**: word-by-word tossups with buzzing, power/neg scoring, answer judging via `/check-answer` (directed prompts, offline fallback, override); bonuses part by part; category/difficulty/year filters.
- **Make cards** from any QB Reader question: one card per clue, whole question, per bonus part, or cloze it yourself.
- **Search** (`/query`) with all options and pagination; open any question by ID (`/tossup`, `/bonus`).
- **Packets**: browse all sets (`/set-list`), packet counts (`/num-packets`), read or play any packet (`/packet`).
- **Frequency lists** (`/frequency-list`): most common answers per category/subcategory.
- **Saved questions** with tags, notes, filters, and practice mode. Group saved tossups into named **practice sets** (e.g. “American plays”): “＋ Save to set” on any tossup in the reader (key `A`), search or packets saves it straight into a set, with a 10-second Undo popup; on the Saved page, filter and “Add to set…”, or turn a tag into a set with “Set from tag…”. Read a set by picking it from the **Read from** dropdown in the Reader, or ▶ Practice on the Saved page.
- **Stats**: your own per-category history plus QB Reader global stats (`/question-stats/*`).
