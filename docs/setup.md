# Setting it up

## Put it online

It's a folder of plain files, so any static host works. On Netlify:

1. Add new project, Import an existing project, and pick your copy of this repository.
2. Leave the build settings alone. `netlify.toml` has them: it copies in the PDF reader, runs
   the tests, then publishes the `app` folder.
3. If the page asks other people to log in to Netlify, open Project configuration, General,
   Visitor access, Project visibility, and choose Public. Newer Netlify teams start out private.
   Public is fine here: there's nothing on the page until someone opens their own roster.
4. Netlify's free plan can add a "Powered by Netlify" badge to the corner of the page. The page
   leaves room for it. [Some teams can turn it off](https://docs.netlify.com/manage/projects/powered-by-netlify-badge/)
   under Project configuration, General.

## Connect Google Calendar

This tells Google which site is asking. It's free, and there's no secret key to look after.

1. At [console.cloud.google.com](https://console.cloud.google.com), make a new project.
2. APIs & Services, Library: find **Google Calendar API** and turn it on.
3. Google Auth Platform, Get started: any app name, your email, and **External**.
4. Data Access, Add scopes, and paste in both of these:

   ```
   https://www.googleapis.com/auth/calendar.app.created
   https://www.googleapis.com/auth/calendar.calendarlist.readonly
   ```

5. Audience, Test users: add the Google address of each person who'll use it. Leave the
   publishing status on Testing, so nobody else can sign in.
6. Clients, Create client, **Web application**. Under Authorised JavaScript origins add your
   site's address with no slash at the end, and `http://localhost:8080` to try it on your own
   computer.
7. Copy the client ID into `app/js/config.js`, then push. Google also offers a client secret.
   The app doesn't use it, so leave it there and don't put it in the repository.

The client ID isn't a secret. It's visible in every Google sign-in, and only works from the
addresses in step 6.

## Let other people sign in

On Testing, only the test users you've added can sign in, and Google asks each of them again
after seven days. To open it to anyone with a Google account:

1. Read `app/privacy.html` and change anything that isn't true for your copy. It speaks for you,
   and the last section links to this repository.
2. Google Auth Platform, Branding. Use your own site's address in each of these:

   | Field | Address |
   |---|---|
   | Home page | `https://your-site.netlify.app/` |
   | Privacy policy | `https://your-site.netlify.app/privacy.html` |
   | Terms of service | `https://your-site.netlify.app/privacy.html#terms` |
   | Authorised domain | `your-site.netlify.app` |

   Leave the logo empty, because adding one means going through Google's review.
3. Audience, Publish app.

If Google counts either permission as sensitive, people still see the unverified warning, and
only 100 new people can ever sign in until Google has verified the app. Data Access shows how
each one is counted.

When Google checks the branding, it looks for three things:

- **The site is yours.** In [Search Console](https://search.google.com/search-console), signed in
  as an owner of the Google project, add your site as a **URL prefix**. Choose **HTML tag**, put
  the tag in the `<head>` of `app/index.html`, deploy, then press Verify. Leave the tag there.
  Google says to wait 24 hours before asking it to check again.
- **The names match.** The app name in Branding has to be the one at the top of the home page.
- **The home page says what the app is for,** in the page itself and not only after signing in.

## The first time

Google says it hasn't verified the app, because the app is private and hasn't been through
Google's review. Choose Continue, then tick **both** permissions:

- **Make secondary Google calendars, and see, create, change, and delete events on them.** This
  only covers calendars the app made.
- **See the list of Google calendars you're subscribed to.** This is how it finds its own
  calendar the next time.

## Fill in someone's details for them

Put their name and workplace on the end of the address, with `%20` for each space:

```
https://your-site.netlify.app/#name=WATTLE%20K.&work=Ward%201
```

Send them that link and have them bookmark it. The part after the `#` isn't sent to the website,
but anyone who has the link can read it, so don't post it anywhere public. If they change
something on the page, their change is kept.

## The Employee Online version

It's the same site with `leopard` on the end, like `https://your-site.netlify.app/leopard`. It
doesn't use Google, so there's nothing to set up and nobody to add as a test user. On an iPhone:

1. Open the link in Safari, not inside a chat app.
2. Tap Share, then Add to Home Screen. On newer iPhones, Share is behind the ••• button. Leave
   **Open as Web App** on.
3. Open it from the Home Screen, and add the first screenshot there. Do this before adding any,
   because Safari and the Home Screen app may not share what they keep.

It matters that it's on the Home Screen. Safari
[deletes what a page keeps](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
after seven days of use without a visit to it, and Home Screen apps are counted separately.

To take the screenshot: open View Roster in Employee Online, move the page until the date at the top,
all seven days and every week are showing, close anything that's open on top, and take a normal
screenshot. The first time, the page asks her to confirm each of her shift times. After that it only
asks about new ones.

A new version of the site reaches her phone the second time she opens the app after it's deployed,
because the first time it opens the copy it already has. She has to close the app in between.

## The PDF version on an iPhone

- Open the page in Safari, not inside a chat app, because Google blocks sign-in there. The Google
  window may not open from a home-screen app either. If you add the page to the home screen, turn
  off Open as Web App.
- After the first save, open the Google Calendar app and check that **Work shifts** is ticked in
  the menu. Reminders need notifications turned on for that app.
- For Apple's own Calendar app, add the Google account under Settings, Apps, Calendar, Calendar
  Accounts. If Work shifts doesn't show up, tick it at
  [calendar.google.com/calendar/syncselect](https://calendar.google.com/calendar/syncselect).

## Take it away again

Delete the Work shifts calendar in Google Calendar's settings, and remove the app's access at
[myaccount.google.com/connections](https://myaccount.google.com/connections).
