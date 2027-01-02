# roster-logger

[![CI](https://github.com/AndrewM8520/roster-logger/actions/workflows/ci.yml/badge.svg)](https://github.com/AndrewM8520/roster-logger/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

A web page that finds one person's shifts in a ward roster, checks them, and puts them in a
calendar. If it isn't sure about something, it asks instead of guessing. The roster is read on
their own phone or computer, and is never uploaded.

![A fortnight with cat stickers and one unknown code flagged in yellow, the shifts ready to save, and the saved shifts, from a made-up roster](docs/images/screens.png)

There are two versions, because rosters turn up in two ways:

| | [PDF version](#the-pdf-version) | [Employee Online version](#the-employee-online-version) |
|---|---|---|
| **Reads** | A PDF table of everyone on the ward | A screenshot of the website NSW Health uses |
| **Saves to** | Google Calendar | A calendar of its own that stays on the phone |
| **Page** | `index.html`, with a calico cat | `leopard.html`, with a white cat and leopard print |

## Why

Someone in my family does shift work. Each fortnight's roster is a PDF, and they were finding their
row and copying it into a calendar by hand. A wrong shift in the calendar is worse than none,
because it gets trusted. So most of this project is the checking.

Then a friend wanted it too. She sees her roster on a website called Employee Online, not in a PDF,
and doesn't use Google Calendar. So the second version is a calendar as well.

## How it works

### The PDF version

1. **Choose the PDF.** It's read in the browser.
2. **Compare.** The page shows what it read as a calendar, with the printed row underneath.
3. **Answer anything in yellow.** Nothing can be saved until every question has an answer.
4. **Connect Google Calendar.** The shifts are compared with what's already there.
5. **Save.** Then the calendar is read back, and only what's really in it counts as saved.

```mermaid
flowchart LR
    P[Roster PDF] --> R[Rows and dates<br/>by position]
    R --> C{Checks}
    C -->|not sure| Q[Ask]
    Q --> C
    C -->|all clear| M[Compare with<br/>the calendar]
    M --> S[Save]
    S --> G[(Google Calendar)]
    G -->|read back| V[Does it match?]
```

The name has to match exactly one row, every code has to be one it knows, and the hours have to add
up to the total printed on the roster. Those are 3 of the 10 checks. They're all in
[docs/checks.md](docs/checks.md), with what each one catches.

### The Employee Online version

![A white cat holding up the next shift above a month of made-up shifts, a screenshot being checked, and a day being changed by hand](docs/images/leopard.png)

It opens on her next shift and the month, and each screenshot she adds fills in more dates.

- **It stays on her phone.** There's no account, no sign-in and no server. Someone else who opens
  the link sees an empty calendar.
- **Leopard print means no roster yet.** A blank day is one the roster says has no shift. A day
  nobody has said anything about keeps its print, so it can't pass for a day off.
- **It works without internet** once it's been opened.
- **Swaps are changed by hand,** by tapping the day. If a later screenshot disagrees, it asks.
- **A passcode is optional.** With one, the calendar is encrypted. Without one, the phone's own lock
  is what protects it.
- **Backups are files,** and the way to move the calendar to another phone.

A screenshot has no text in it, so this version has [its own checks](docs/checks.md#a-screenshot-of-employee-online).

### What's in here

| Folder | What's in it |
|---|---|
| `app/js/core/` | The rules: reading the table or the picture, the codes, the checks, comparing calendars. No screen code, so they're tested in plain Node |
| `app/js/services/` | Opening the file, Google's sign-in and calendar, and keeping the calendar that stays on the phone |
| `app/js/ui/` | The pages: `main.js` for the PDF version, `my-calendar.js` for the other, `parts.js` for what they share |
| `app/art/` | The cats: awake for days, asleep for nights, in sunglasses for leave |
| `scripts/` | Local server, copying the PDF and text readers into place, the pictures on this page |
| `tests/` | Unit tests, browser tests against a fake Google, and makers of made-up rosters and screenshots |

## Getting started

You need Node 24, and Chrome for the browser tests.

```bash
git clone https://github.com/AndrewM8520/roster-logger.git
cd roster-logger
npm ci
npm start              # http://localhost:8080, and /leopard.html for the other version
npm run check          # lint and 86 unit tests, a few seconds
npm run test:browser   # 67 tests in Chrome, about a minute
```

It reads and checks rosters straight away. To save to Google Calendar you need your own Google
client ID, because mine only works on my site. Making one, putting the page online and adding it to
an iPhone are in [docs/setup.md](docs/setup.md).

**For another ward**, start with what each code means in `app/js/core/codes.js`, and the column names
in `app/js/core/roster.js`. Employee Online's codes are in `app/js/core/screen-review.js`.

**While changing the code:**

- `leopard.html` is served from the browser's own copy after the first visit, which
  `app/leopard-sw.js` keeps so it works offline. Tick Bypass for network in Chrome's developer tools,
  under Application, Service workers. `npm run build` lists what goes in the copy.
- The browser tests also run in WebKit, Safari's engine, because every browser on an iPhone uses it.
  Get it with `npx playwright-core install webkit`, then set `BROWSER=webkit`.

## Design decisions

**No AI.** The first plan was to have Claude read the roster. But these PDFs are exported from
Excel, so the text and its exact position are already in the file. Reading those gives the
same answer every time, costs nothing, and means the roster doesn't have to be sent anywhere.

**The roster stays on the device.** It lists everyone's shifts and leave, not only one
person's. There's no server of mine for it to go to, and the page's security policy only
lets it contact Google. A test checks that nothing but the person's own shifts is sent.

**The roster's own totals are the second opinion.** It prints each person's hours and how
many day and night staff each date has. Adding those up again is a check that doesn't
depend on the reading being right. On three real rosters, all 84 daily totals matched.

**Saving twice can't make a double.** Each date has one event with a fixed id, and Google won't
accept the same id again. Making the calendar is the one thing that isn't tried twice, because two
calendars would have every shift in both. It looks for the first one instead.

**Swaps made by hand win.** People swap shifts after the roster is out and fix the calendar
themselves. So a shift that has been moved or deleted is asked about, never put back quietly.

**It can only change its own calendar.** The app makes one called "Work shifts", and that's the only
one Google lets it change. It also asks to see the list of calendars, to find its own again.
Access lasts an hour and isn't stored.

**A screenshot, not her password.** Signing in to Employee Online for someone would mean handling
their work password, and hospitals tell staff not to share it. A screenshot only has what she can
already see. It's read on the phone by [Tesseract](https://github.com/naptha/tesseract.js), a text
reader that's served with the page.

**No account for the calendar.** An account would have let it sync between phones, but then a
website would hold someone's working hours, and that's something to protect, and to lose. The cost
is that a lost phone loses the calendar. That's why there are backups, and the screenshots can
always be added again.

## Limitations and next steps

- The PDF version knows one ward's codes and shift times. People on other wards are told it can't
  save theirs yet.
- It can't see colours or crossed-out text in a PDF, only the letters. That's one reason for showing
  the printed row next to what it read. Scans and photos of the PDF don't work.
- The Employee Online version has only been tried on two people's screenshots. It knows D, N, DO,
  ANNUAL, SICK and A (an education day, if it starts in the morning), and asks about any other code.
  Cancelled shifts haven't been seen yet.
- It hasn't been tried on a real iPhone, only in Safari's engine at iPhone mini size.
- The calendar version is a web page on the Home Screen, so it can't use Face ID, show a widget
  or send reminders. iPhones don't let pages do the first two, and reminders would need a server.
- Each version can only see overlaps in its own calendar, not in the person's other ones.

## Help

If a shift is read wrongly or something doesn't work,
[open an issue](https://github.com/AndrewM8520/roster-logger/issues/new/choose). Please never add a
real roster, a screenshot of one, or anyone's name. For a security problem, see
[SECURITY.md](SECURITY.md).

## How I built it

Claude (through Claude Code) wrote the code and the tests and looked up how Google's calendar
works. The family member said what each code means and what belongs in the calendar. I decided
that it should ask whenever it's unsure, and what the app should and shouldn't do.

## Licence

MIT. See [LICENSE](LICENSE). `npm run build` copies in [pdf.js](https://github.com/mozilla/pdf.js) and
[Tesseract.js](https://github.com/naptha/tesseract.js) (both Apache 2.0), and the
[Mali](https://fonts.google.com/specimen/Mali) and [Nunito](https://fonts.google.com/specimen/Nunito)
typefaces (SIL Open Font License), with their licences.
