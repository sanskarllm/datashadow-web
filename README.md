# DataShadow — zero-trust HR & project workspace

Employee records never leave your computer. They live **only in the browser tab's memory** while you
work, and between sessions in an **encrypted vault file (`.dshr`)** on your disk. Netlify holds the
**accounts**: who can sign in, and an encrypted copy of the key that opens the vault file.

## Run it on this computer

```powershell
node server.js
```

Open http://localhost:4310 → **Create an account** → save the recovery code → **Start a new vault** →
work → **Save**. Next time: sign in → choose the `.dshr` file. Needs Node 18+; nothing to install.

## Where each task runs

One rule (`public/js/decide.js`) looks at how sensitive a task's inputs are, whether it needs something only
the server has, and the connection:

| Situation | Where it runs |
|---|---|
| Everything needed is on this computer | Browser |
| Needs the server, uses no employee data (sign-in, users) | Server |
| Needs the server, uses private data, and has a safe summary | Both: the summary is sent, the browser finishes |
| Same, but the server's part is already saved in the vault | Browser |
| Same, but there is no connection | Waits, then runs when the connection is back |
| Private data with no safe summary, or an unknown field | Blocked |

**Market pay** uses this. Each person becomes a coarse job group (family, level, years of experience band,
metro or not). Only groups are sent, with random ones mixed in, and the service refuses any other field and
stores nothing. The browser then places each salary next to the range it got back. The service still learns
which account asked and an approximate mix of roles. The pay ranges in `api/market.mjs` are **sample figures**.

## What is kept where

| Account service (Netlify) | Only on your computer |
|---|---|
| Account name, users' full names, usernames, admin/member role | Your password |
| A scrypt hash of a key derived from the password | The unlocked vault key |
| The vault key, encrypted with each user's password | All employee records, tasks and documents |
| The vault key, encrypted with the recovery code | The `.dshr` vault file |
| Sign-in history and failed-attempt counts | |

How sign-in works: the browser turns the password into 64 bytes (PBKDF2-SHA256, 600,000 rounds).
Half proves you know the password and is sent; the other half stays in the tab and unlocks the vault
key. The service can check a login, but can't recover the password, the key or a vault.

* Five wrong passwords lock a user for 15 minutes. Sessions last 8 hours and end when a password changes.
* Admins add, disable and remove users, change roles, and reset passwords. New users must replace their temporary password.
* If every admin forgets their password, the recovery code is the only way back in.
* The service refuses requests that contain employee fields, Aadhaar or PAN numbers.

### Limits to know about

* Admin/member controls **user management**. Both roles can read everything in a vault file they open.
* Removing a user stops them signing in. It doesn't change the vault key, so it can't take back files they already opened.
* A site operator who changed the app's code could capture passwords. Only use a site you control.
* Anyone who can reach the site can create their own, separate account.

## Put it on Netlify

`netlify.toml`, the function (`netlify/functions/api.mjs`) and the database migration are ready. It uses
**Netlify Database**, which needs a credit-based Netlify plan and uses credits while active. Set a
`SESSION_SECRET` environment variable (32+ random characters, scope: Functions). Without it, the service
creates a secret and keeps it in the database.

Accounts made with the local server are stored in `cloud-data/accounts.json` and don't move to Netlify.

## Features

Market pay comparison, dashboard, kanban board, tasks, team with assignment flow, inbox, AI assistant (simulated, rule-based,
runs in the tab), people records with masked fields, document intake, sensitivity classifier, duplicate
checks, CSV/JSON import. "Send" and the integrations are simulated and transmit nothing.

## Tests

```powershell
npm test
```

Runs the real browser sign-in code against the real account service.

## Code map

```
api/core.mjs              account service (shared by Netlify and the local server)
netlify/functions/api.mjs Netlify Function + Netlify Database storage
netlify/database/         database migration
server.js                 local server: static files + account service
public/js/auth.js         password → keys, sign-in, user management calls
public/js/accountui.js    sign-in screens, Account & users page
public/js/store.js        in-memory vault, seal/open .dshr files
public/js/decide.js       decides where each task runs
public/js/market.js       job groups and the pay comparison
api/market.mjs            sample market ranges, accepts job groups only
public/js/classifier.js   sensitivity rules, detectors, Aadhaar checksum
public/js/extractor.js    resume / joining-form parsing
public/js/workspace.js    projects, tasks, health, risks, reminders
public/js/assistant.js    on-device assistant
public/js/app.js          the rest of the UI
```
