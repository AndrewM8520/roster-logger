# Security

If you find a way to see someone else's shifts, get past the passcode, or make the page send a
roster anywhere, please don't write the details in a public issue. Use **Report a vulnerability**
on this repository's Security tab. If that button isn't there, open an issue that only says you've
found something, and I'll arrange somewhere private to talk.

Never include a real roster, or anyone's name.

This is a small project with one version, so fixes go into `main` and the live site.

## What it does and doesn't protect against

- There's no server or account, so there's nothing central to break into. Rosters are read in the
  browser, and each page's security policy limits what it can contact.
- The calendar version keeps shifts on the phone. Its passcode encrypts them (AES-GCM, with a key
  made from the passcode by 600,000 rounds of PBKDF2), and is meant for someone who picks up an
  unlocked phone. Six digits won't hold against someone with a copy of the
  file and time to try them all.
- Both versions are on one website, so code on one page can read what the other keeps in the same
  browser. The PDF version loads Google's sign-in code. With a passcode on, all that's there to read
  is encrypted.
- Whoever hosts the site can change what it does. That's Netlify and the owner of this repository.
