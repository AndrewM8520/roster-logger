# Setting it up

## Put it online

It's a folder of plain files, so any static host works. On Netlify:

1. Add new project, Import an existing project, and pick your copy of this repository.
2. Leave the build settings alone. `netlify.toml` has them: it copies in the PDF reader, runs
   the tests, then publishes the `app` folder.
3. If the page asks other people to log in to Netlify, open Project configuration, General,
   Visitor access, Project visibility, and choose Public. Newer Netlify teams start out private.
   Public is fine here: there's nothing on the page until someone opens their own roster.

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

## The first time

Google says it hasn't verified the app, because the app is private and hasn't been through
Google's review. Choose Continue, then tick **both** permissions:

- **Make secondary Google calendars, and see, create, change, and delete events on them.** This
  only covers calendars the app made.
- **See the list of Google calendars you're subscribed to.** This is how it finds its own
  calendar the next time.

## On an iPhone

- Open the page in Safari. The Google window may not open from a home-screen app. If you add
  the page to the home screen, turn off Open as Web App.
- After the first save, open the Google Calendar app and check that **Work shifts** is ticked in
  the menu. Reminders need notifications turned on for that app.
- For Apple's own Calendar app, add the Google account under Settings, Apps, Calendar, Calendar
  Accounts. If Work shifts doesn't show up, tick it at
  [calendar.google.com/calendar/syncselect](https://calendar.google.com/calendar/syncselect).

## Take it away again

Delete the Work shifts calendar in Google Calendar's settings, and remove the app's access at
[myaccount.google.com/connections](https://myaccount.google.com/connections).
