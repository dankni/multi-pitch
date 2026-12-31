# Toasts in the training apps

Every toast the apps show, one row each, with ideas for new ones alongside. To add an idea,
add a row under **Ideas**; when it's built, move it up to **Live**.

All toasts drop from under the top nav (the very top in the Tindeq Arcade's full screen),
newest at the top. Sources are under `website/training/` — search the file for the message.

## Live

| App | Message | Kind | Stays up | When it shows | Source | Tested | Notes |
|---|---|---|---|---|---|---|---|
| All apps | There's a new version - tap to reload | Action | Until tapped or closed | A new version of the apps takes over while a page is open | common/functions.js | Yes | |
| Gym Session, Outside | You wish! Less clicking more climbing | Info | 5.2 s | Tapping harder past the top of the grade ladder | common/ladder.js | Yes | |
| Gym Session, Outside, Tick List, Dans Loft, Circuit Session, Tabata | The watch disconnected | Info | 5.2 s | The Bangle.js watch, or the heart rate monitor picked in its place, drops out mid session without being disconnected in the app; it is tried again every 10 s | common/watch.js | Yes | |
| Gym Session, Outside, Tick List, Dans Loft, Circuit Session, Tabata | This browser can't connect to a watch. | Warning | Until closed | Connect watch is switched on under the cog in a browser without Web Bluetooth; the switch goes back off | common/watch.js | Yes | |
| Tracker | The clicker disconnected | Info | 5.2 s | The clicker drops out without being disconnected in the app; it is tried again every 10 s | tracker/clicker.js | No | |
| Tracker | This browser can't connect to a clicker. | Warning | Until closed | The clicker is switched on in a browser without Web Bluetooth; the switch goes back off | tracker/clicker.js | No | |
| Tick List | Half the routes on the wall ticked, nice one! | Info | 5.2 s | A tick takes the session to half the routes on the wall | gilford/main.js | Yes | |
| Tick List | Nice work ticking the 7's | Info | 5.2 s | The last of the 7s is ticked | gilford/main.js | Yes | |
| Tick List | Amazing! you ticked them all, that's the goal this app was made for | Info | 5.2 s | Every route on the wall is ticked | gilford/main.js | Yes | |
| Dans Loft | Every route on the wall climbed, nice one! | Info | 5.2 s | A tap climbs the last route not yet climbed this session | dansloft/main.js | Yes | |
| Dans Loft | Copied, ready to paste | Info | 5.2 s | COPY ROUTES in the route panel's edit mode (?edit), and the copy worked | dansloft/main.js | No | |
| Dans Loft | Couldn't copy it | Warning | 5.2 s | COPY ROUTES, and the copy failed | dansloft/main.js | No | |
| All apps that save sessions | Your iPhone (or iPad) can clear your sessions if you don't visit for a week. | Links | Until closed | A session is saved, on an iPhone or iPad, outside the home screen app and signed out: on the summary once a session (not one reopened with the wrench), once a visit in the Arcade, only a typed-in session in the Lap Timer, each save in Max Pull and the Tracker | common/functions.js | Yes | Create free account opens the account panel |
| Apps page | Dans Loft added to your apps | Info | 5.2 s | Its name is typed in Add a hidden App, under the cog | index.html | Yes | Any case or spacing |
| Apps page | Dans Loft is already in your apps | Info | 5.2 s | Its name is typed again once added | index.html | No | |
| Apps page | Are you sure? Removed apps can be re-added using the cog | Confirm | Until REMOVE, Cancel or closed | The × on a card while reordering | index.html | Yes | Only REMOVE removes |
| Apps page | No hidden app by that name | Info | 5.2 s | Something else is typed in Add a hidden App and the field is left | index.html | Yes | |
| Tindeq Arcade | New high score | Info | 5.2 s | During a run, the score first passes the best | gaps/main.js | Yes | |
| Tindeq Arcade | Copied, ready to paste | Info | 5.2 s | SHARE with no share sheet, and the copy worked | gaps/main.js | No | |
| Tindeq Arcade | Couldn't copy it | Warning | 5.2 s | SHARE with no share sheet, and the copy failed | gaps/main.js | No | |
| Tindeq Arcade | Zeroed | Info | 5.2 s | Zeroing the Progressor from the cog | gaps/main.js | No | |
| Tindeq Arcade | This browser can't connect to a Tindeq Progressor. Use Chrome or Edge on Android or a computer - or hold the screen to play. | Warning | Until closed | The page opens in a browser without Web Bluetooth | gaps/main.js | Yes | Text, with its link, is the `#noBluetoothToast` template in gaps/index.html |
| Tindeq Arcade, Max Pull | The Progressor's battery is low | Warning | Until closed | The Progressor reports low power | gaps/progressor.js | No | |
| Tindeq Arcade, Max Pull | The Progressor disconnected | Info | 5.2 s | The Progressor drops out without being disconnected in the app | gaps/progressor.js | Yes | |
| Entorns | Zeroed | Info | 5.2 s | Zeroing either Progressor from the cog | entorns/main.js | No | |
| Entorns | The left Progressor's battery is low / The right Progressor's battery is low | Warning | Until closed | That Progressor reports low power | gaps/progressor.js | No | The Arcade's, with the side named |
| Entorns | The left Progressor disconnected / The right Progressor disconnected | Info | 5.2 s | That Progressor drops out without being disconnected in the app | gaps/progressor.js | No | The Arcade's, with the side named |
| Entorns | New high score | Info | 5.2 s | A run's score passes the best on the device, of its kind | entorns/main.js | No | As the Arcade's |
| Max Pull | This browser can't connect to a Tindeq Progressor. | Warning | Until closed | The Tindeq switch is turned on in a browser without Web Bluetooth; the switch goes back off | maxpull/main.js | Yes | |
| Max Pull | Zeroed | Info | 5.2 s | Zero it, while the Progressor is connected | maxpull/main.js | No | |
| No Hangs, Tabata | This device can't vibrate. | Warning | Until closed | Vibration disabled is switched off on a device without vibration; it stays on | common/functions.js | Yes | |
| Goals page | Remove the goal of <goal>? | Confirm | Until REMOVE, Cancel or closed | Delete, editing a goal | common/goals.js | Yes | Only REMOVE removes |
| Tabata | Routine saved | Info | 5.2 s | SAVE in repeater mode, with a name not saved before | tabata/main.js | Yes | |
| Tabata | Routine updated | Info | 5.2 s | SAVE in repeater mode, with the name of a routine already saved: its settings are replaced | tabata/main.js | Yes | Names match whatever their capitals |
| Tabata | Reset the session to open a routine | Warning | 5.2 s | A routine tapped under the cog while a session is under way | tabata/main.js | Yes | |
| Tabata | Reset the session to edit a saved one | Warning | 5.2 s | The wrench by a saved session while one is under way or waiting to be saved | common/workout.js | Yes | |
| Twister | Browser or device doesn't support voice recognition. Try Chrome on Android. | Warning | Until closed | The page opens in a browser without speech recognition or a microphone, or listening is refused (no microphone, permission denied, the service or language unavailable) | loft/main.js | Yes | Text, with its link, is the `#noVoiceToast` template in loft/index.html |
| All apps that save sessions | Session not saved | Warning | Until closed | A session, or a change to its stars, note or title, can't be written to the log - storage full or blocked | common/functions.js | Yes | |
| All apps that log | Delete the session from <date>? | Confirm | Until DELETE, Cancel or closed | The bin by a session in an app's log or on the Logs page, or DELETE SAVE back from a summary | common/functions.js, common/summary.js | Yes | Only DELETE deletes |
| Tracker | Clear this session? It hasn't been imported. | Confirm | Until CLEAR, Cancel or closed | CLEAR on a finished session not saved to a log yet; one that is clears at once | tracker/main.js | No | Off the Tracker only; the clicker keeps it |
| Tracker | Remove the session from <date> from the clicker? | Confirm | Until REMOVE, Cancel or closed | The bin by a session in the list of those on the clicker | tracker/main.js | No | Only REMOVE removes; one imported stays in its app's log |
| Tabata | Delete the <name> routine? | Confirm | Until DELETE, Cancel or closed | The bin by a routine under the cog | tabata/main.js | Yes | Only DELETE deletes |
| Outside, Progress, All apps (account panel) | Remove the imported UKC logbook from this device? | Confirm | Until REMOVE, Cancel or closed | Remove by the UKC logbook, or under it in the account panel | common/ukc.js | Yes | Only REMOVE removes; the page then reloads |
| All apps | Backup restored: N sessions added | Info | 5.2 s | After a backup file is restored from the person in the nav and the page reloads | common/backup.js | Yes | |
| All apps | Nothing new in that backup - it's all here already | Info | 5.2 s | After restoring a backup that adds nothing | common/backup.js | Yes | |
| Profile | Your Bio data will be removed from the server at the next sync. It stays on this device. | Info | 5.2 s | Sync to profile is switched off on the Bio card, on a device that has been signed in | common/account.js | Yes | |
| Weight page | Delete the weight from <date>? | Confirm | Until DELETE, Cancel or closed | The bin by a weight | weight/main.js | Yes | Only DELETE deletes |
| Injuries page | Delete <injury>? | Confirm | Until DELETE, Cancel or closed | Delete under an injury | injuries/main.js | No | Only DELETE deletes; its scores go with it |
| Weight, Injuries, Max Pull | Not saved | Warning | Until closed | A weight or an injury can't be written - storage full or blocked | common/bio.js | No | |
| All apps | Bio added | Info | 5.2 s | After restoring a backup that adds no sessions or logbook but some Bio | common/backup.js | No | |
| All apps | Log book added | Info | 5.2 s | After restoring a backup that adds no sessions but takes its UKC logbook | common/backup.js | Yes | |
| All apps | Couldn't restore that file: that is not a training apps backup | Warning | 5.2 s | A backup file isn't JSON, or isn't a training apps backup | common/backup.js | Yes | Anything else that stops it says only Couldn't restore that file |
| Outside, Progress, All apps (account panel) | Couldn't import the UKC logbook: that is not a UKC logbook export | Warning | 5.2 s | A UKC file without UKC's columns | common/ukc.js | Yes | Anything else that stops it says Couldn't import the UKC logbook - is it the CSV from UKC? |
| Progress | Synced - tap to reload | Action | Until tapped or closed | A sync adds sessions from the account while the progress page is open | common/account.js | Yes | In an app, its log redraws instead |
| All apps | Delete your account? | Confirm | Until DELETE, Cancel or closed | "delete", in any case, is typed in the field Delete account opens in the account panel | common/account.js | Yes | Only DELETE deletes; the sessions stay on the phone |
| All apps | Wrong email or password / No account with that email / There's already an account with that email / Password needs at least 10 characters, with upper and lower case and a number / That code isn't right / That code has expired - send a new one / Too many tries - wait a few minutes / Check the email and password | Warning | 5.2 s | Sign in, sign up, a code or a password reset is refused, by Cognito's error type (`errorWords`) | common/account.js | Yes | A type not in `errorWords` keeps Cognito's wording; a fault in the code says Couldn't sign in - try again |
| All apps, signed in | Couldn't connect | Warning | 5.2 s | An account button is tapped with no connection | common/account.js | No | A sync in the background says nothing offline |
| All apps, signed in | Signed out - sign in again to sync | Warning | Until closed | The account's sign in has expired, been revoked or deleted elsewhere | common/account.js | No | |
| All apps, signed in | Too much to sync | Warning | 5.2 s | The backup, gzipped, is past DynamoDB's 400 KB item limit | common/account.js | No | |
| All apps, signed in | Couldn't sync - try again | Warning | 5.2 s | Three tries in a row lose the race to another phone's write, or a sync fails any other way (an AWS refusal, a fault in the code) | common/account.js | No | The real error goes to the console |
| All apps, signed in | The synced copy can't be read | Warning | 5.2 s | The account's copy isn't a training apps backup | common/account.js | No | |
| Gym Session, Tick List, Outside, Dans Loft | Wow, that's the highest grade we have seen you tick! Congrats. | Info | 5.2 s | A tick harder than any saved of its kind - boulder, sport or trad - and than the session's own earlier ticks | common/records.js | Yes | Sport counts the gym session, tick list and endurance together; boulder counts the gym session and Dans Loft, a plus grade as its grade. Says nothing with nothing saved to beat. |
| Gym Session, Tick List, Outside, Dans Loft | That's the highest grade we have seen you tick this month! Congrats. | Info | 5.2 s | As above, but only against the last 30 days, when it isn't the hardest ever | common/records.js | Yes | Rolling 30 days, not the calendar month |
| Gym Session, Lap Timer, Dans Loft | Wow, that's your longest session ever. You're getting strong! | Info | 5.2 s | On FINISH, the climbs (gym) or laps (lap timer) are more than in any saved session | common/records.js | Yes | Not on a session reopened with the wrench, or a lap timer session typed in |
| Gym Session, Lap Timer, Dans Loft | That's your longest session this month. You're getting strong! | Info | 5.2 s | As above, on FINISH, but only against the last 30 days, when it isn't the longest ever | common/records.js | Yes | Rolling 30 days, not the calendar month |

## Ideas

| App | Message | Kind | Stays up | When it shows | Notes |
|---|---|---|---|---|---|
| Endurance | Last set - make it count | Info | 5.2 s | The final set of a session starts | Example of how a new idea looks - edit or delete this row |

## Columns

- **App** — the app the toast appears in. *All apps* = from common code on every page.
- **Message** — the words on the toast, as written in the code.
- **Kind** — *Info*: green edge and a smiley. *Warning*: orange edge and a warning sign. *Action*: the message is a button. *Confirm*: a warning edged in red, with the deed and Cancel - only the deed does it.
- **Stays up** — *5.2 s*: goes on its own. *Until closed*: stays until the cross is tapped. *Until tapped or closed*: an Action.
- **Tested** — whether `cypress/e2e/training-apps.cy.js` checks it.

## In the code

`toast()` in `common/functions.js`. The same message again restarts its clock rather than
showing twice.

| Call | Gives |
|---|---|
| `toast(message)` | Info, gone after 5.2 s |
| `toast(message, onTap)` | Action — stays until tapped or closed |
| `toast(message, null, true)` | Info that stays until closed |
| `toast(message, null, true, true)` | Warning that stays until closed |
| `toast(message, null, false, true)` | Warning, gone after 5.2 s |

| `confirmToast(message, deed, onConfirm)` | Confirm - `onConfirm` only on the deed's button |

`message` is text, or a `<template>` element when the toast needs a link.
