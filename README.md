# roster-logger

[![CI](https://github.com/AndrewM8520/roster-logger/actions/workflows/ci.yml/badge.svg)](https://github.com/AndrewM8520/roster-logger/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

A web page that finds one person's shifts in a ward roster PDF, checks them, and puts them in
their Google Calendar. If it isn't sure about something, it asks instead of guessing.

There's a [second version](#the-employee-online-version) for screenshots of Employee Online,
which is a calendar of its own that stays on the phone.

![A fortnight with cat stickers and one unknown code flagged in yellow, the shifts ready to save, and the saved shifts, from a made-up roster](docs/images/screens.png)

## Why

Someone in my family does shift work. Each fortnight's roster is a PDF table of everyone on
the ward, and they were finding their row and copying it into a calendar by hand. A wrong
shift in the calendar is worse than none, because it gets trusted. So most of this project
is the checking.

## How it works

1. **Choose the PDF.** It's read in the browser and isn't uploaded.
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

What has to be right, or answered, before anything is saved:

| Check | What it catches |
|---|---|
| Someone new says the shift times are theirs | A ward where D or N means different hours |
| The weekdays fit the dates in only one year | A header read wrongly, or a date missing |
| The name matches exactly one row | Someone with a similar name |
| Every code is one it knows | New abbreviations, typos, two codes in one box |
| Every code sits squarely under a date | A shift read as the day before or after |
| The hours add up to the row's printed total | A shift missed or misread |
| Everyone's shifts add up to the roster's own staff numbers for each day | A whole column out of place |
| No day shift straight after a night | Two shifts that overlap |
| Nothing in the calendar is different, deleted or in the way | Swaps that were made by hand |

## The Employee Online version

![A white cat holding up the next shift above a month of made-up shifts, a screenshot being checked, and a day being changed by hand](docs/images/leopard.png)

A friend sees her roster on Employee Online, the website NSW Health uses, and not in a PDF. She
doesn't use Google Calendar either. So `leopard.html` is the calendar: it opens on her next
shift and the month, and each screenshot she adds fills in more dates.

- **It stays on her phone.** There's no account, no sign-in and no server. Someone else who opens
  the link sees an empty calendar.
- **Leopard print means no roster yet.** A blank day is one the roster says has no shift. A day
  nobody has said anything about keeps its print, so it can't pass for a day off.
- **It works without internet** once it's been opened, because the phone keeps a copy of the page.
- **Swaps are changed by hand,** by tapping the day. If a later screenshot disagrees with one, it asks.
- **It says when the roster has run out,** and never that there are no more shifts unless every day is known.
- **A passcode is optional.** With one, what's kept is encrypted (AES-GCM, with a key made from the
  passcode by 600,000 rounds of PBKDF2). Without one, the phone's own lock is what protects it.
- **Backups are files.** They're the only way to move the calendar to another phone.

A screenshot has no text in it, so there's more to get wrong, and the checks are different:

| Check | What it catches |
|---|---|
| The month, the day numbers and the weekdays fit only one set of dates | The wrong month, or a week missing |
| The date picked at the top is one of the days showing | A month that's hard to read because a long ward name is printed over it |
| The calendar's lines are all there, and there's an even number of weeks | A screenshot with the bottom cut off or covered |
| The times are read twice, and every digit has to agree | A 9 that looks like a 2 |
| There's nothing on a day outside the boxes it knows | A shift in a colour too pale to be sure of, or a second thing on one day |
| Shift times that are new to this person are asked about once | Both readings making the same mistake |
| The box is the usual colour for its code | A shift that might be cancelled |
| Nothing is written over the shift | Public holidays, which Employee Online prints on top |
| The picture is big enough | Shrunken copies that were sent in a chat |
| A day changed by hand still matches | Swaps that the new screenshot doesn't have |

## What's in here

| Folder | What's in it |
|---|---|
| `app/js/core/` | The rules: reading the table or the picture, the codes, the checks, comparing calendars, what the next shift is. No screen code, so they're tested in plain Node |
| `app/js/services/` | Opening the PDF or the screenshot, Google's sign-in and calendar, and `store.js`, which keeps and encrypts the calendar that stays on the phone |
| `app/js/ui/` | The pages: `main.js` for the PDF version, `my-calendar.js` for the other, and `parts.js` for what they share |
| `app/leopard-sw.js` | Keeps the copy of `leopard.html` that works without internet. `npm run build` lists what goes in it |
| `app/art/` | The cats: a calico awake for days, a grey one asleep for nights, the calico in sunglasses for leave. `leopard/` has the white cat and the print |
| `scripts/` | Local server, copying the PDF reader into place, screenshots |
| `tests/` | Unit tests, browser tests against a fake Google, and makers of made-up rosters and screenshots |

## Getting started

You need Node 24, and Chrome for the browser tests.

```bash
git clone https://github.com/AndrewM8520/roster-logger.git
cd roster-logger
npm ci
npm start              # http://localhost:8080
npm run check          # lint and 86 unit tests, a few seconds
npm run test:browser   # 67 tests in Chrome, about a minute
```

`leopard.html` is served from the browser's own copy after the first visit. While you're changing
it, tick Bypass for network in Chrome's developer tools, under Application, Service workers.

The browser tests also run in WebKit, Safari's engine, because every browser on an iPhone uses
it. Get it with `npx playwright-core install webkit`, then set `BROWSER=webkit`.

It reads and checks rosters straight away. To save them you need your own Google client ID,
because mine only works on my site. Making one, and putting the page online,
are in [docs/setup.md](docs/setup.md).

What each code means is in `app/js/core/codes.js`, and it only fits this ward's roster. For
another one, start there and with the column names in `app/js/core/roster.js`. Employee Online's
codes are in `app/js/core/screen-review.js`.

## Design decisions

**No AI.** The first plan was to have Claude read the roster. But these PDFs are exported from
Excel, so the text and its exact position are already in the file. Reading those gives the
same answer every time, costs nothing, and means the roster doesn't have to be sent anywhere.

**A screenshot, not her password.** Signing in to Employee Online for someone would mean handling
their work password, and hospitals tell staff not to share it. A screenshot only has what she can
already see. It's read on the phone by [Tesseract](https://github.com/naptha/tesseract.js), a text
reader that's served with the page, so the picture isn't sent anywhere either.

**No account for the calendar.** An account would have let it sync between phones, but then a
website would hold someone's working hours, and that's something to protect, and to lose. On the
phone there's nothing to break into from outside. The cost is that a lost phone loses the
calendar, which is why there are backups, and why the screenshots can always be added again.

**The roster stays on the device.** It lists everyone's shifts and leave, not only one
person's. There's no server of mine for it to go to, and the page's security policy only
lets it contact Google. A test checks that nothing but the person's own shifts is sent.

**The roster's own totals are the second opinion.** It prints each person's hours and how
many day and night staff each date has. Adding those up again is a check that doesn't
depend on the reading being right. On three real rosters, all 84 daily totals matched.

**Personal details go in a link, not in the code.** This code is public, so it doesn't say who
the app is for. A name and workplace can be filled in from the end of a personal link, after the
`#`, which browsers don't send to the website. How to make one is in [docs/setup.md](docs/setup.md).

**One event for each date, with a fixed id.** Google won't accept the same id twice, so
pressing save again, or losing the connection halfway, can't make a double.

**Swaps made by hand win.** People swap shifts after the roster is out and fix the calendar
themselves. So a shift that has been moved or deleted is asked about, never put back quietly.

**It has its own calendar.** The app makes one called "Work shifts" and Google only lets it
change that one. It also asks to see the list of calendars, so that it can find its own again
and not make a second. Access lasts an hour and isn't stored.

**Making the calendar is the one thing that isn't tried twice.** If Google makes it and the answer
gets lost, trying again would leave two, with every shift in both. So it looks for the calendar first.

## Limitations and next steps

- It knows one ward's codes and shift times. People on other wards are told it can't save theirs yet.
- The calendar version is a web page on the Home Screen, so it can't use Face ID, show a widget
  or send reminders. iPhones don't let pages do the first two, and reminders would need a server.
- It hasn't been tried on a real iPhone. It's been tested in Safari's engine at iPhone mini size,
  which is close but not the same.
- It can't see colours or crossed-out text, only the letters. That's one reason for showing the
  printed row next to what it read.
- Scans and photos of the PDF don't work, because there's no text in them.
- The Employee Online version has only been tried on two people's screenshots. It knows D, N,
  DO, ANNUAL, SICK and A (an education day, if it starts in the morning), and asks about any other
  code. Cancelled shifts haven't been seen yet.
- It can only see overlaps in its own calendar, not in the person's other ones.
- With a PDF, shift times are the same every time: 7 am to 7:30 pm, and 7 pm to 7:30 am. A
  screenshot has its own times. In Google Calendar they're Sydney time.

## How I built it

Claude (through Claude Code) wrote the code and the tests and looked up how Google's calendar
works. The family member said what each code means and what belongs in the calendar. I decided
that it should ask whenever it's unsure, and what the app should and shouldn't do.

## Licence

MIT. See [LICENSE](LICENSE). `npm run build` copies in [pdf.js](https://github.com/mozilla/pdf.js)
and [Tesseract.js](https://github.com/naptha/tesseract.js) (both Apache 2.0), and the [Mali](https://fonts.google.com/specimen/Mali) and
[Nunito](https://fonts.google.com/specimen/Nunito) typefaces (SIL Open Font License), with
their licences.
