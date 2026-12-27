# Pollen Panic: phone edition

This is the pit kiosk's mini-game as a web page that phones can install like an app.
It works on Android (Chrome) and iPhone (Safari), and it keeps working offline.
The global leaderboard is a Google Sheet with a small Google Apps Script attached.

There is nothing to build and no tools to install. These are plain files:

| File | What it is |
|---|---|
| `index.html` | The page: menus and buttons |
| `style.css` | Colours, fonts and layout |
| `game.js` | The game itself (balls, scoring, Pollen Storm, leaderboard screens) |
| `audio.js` | Sound effects and music, made live in the browser (no sound files) |
| `config.js` | **The one setting you edit:** the leaderboard address |
| `manifest.webmanifest`, `icons/` | Name and icon for "install to home screen" |
| `sw.js` | Lets the game open without internet |
| `fonts/` | Archivo Black and Source Sans 3, the kiosk's fonts |
| `images/` | The BioBuzz season logo |
| `leaderboard/Code.gs` | The leaderboard script that goes into Google Apps Script |

## Game rules

- 60-second rounds. Yellow pollen +1, red −2, rare gold +5. The score never drops below 0.
- Looks: every ball spins as it moves, at a random 12–50% of a true rolling spin and in either direction (`SPIN_MIN`/`SPIN_MAX` in `game.js`); the floating balls behind the start screen spin at half that (`MENU_SPIN`) and occasionally include a gold one. Gold has a pulsing glow and sparkles instead of a ring. On the start screen the legend balls spin slowly too, and the gold one glows and twinkles. Phones set to reduce motion skip the start-screen animations.
- Ball labels: Pollen, Nectar (L1–2) or Reject! (L3–5), Bonus! (gold), Foul! (red). Tap a ball on the start screen for a one-line explanation (text lives in `ballTip()` in `game.js`). Gold is our own bonus, not part of the real BIOBUZZ game; red is the other alliance's piece, so touching it is a foul.
- **Levels 1–5** (pick on the start screen). In Panic everything rises from the bottom; in Storm it comes from every side and speeds up.

  | Level | Name | What changes |
  |---|---|---|
  | 1 | Early season | Fewest pieces, slowest. Blue nectar counts **+1** (our robot scored both early in the season) |
  | 2 | Ramping up | More pieces, a bit faster. Blue still +1 |
  | 3 | Rebuild | Mid-season rebuild: pollen only now. Blue becomes **−1** |
  | 4 | Bumper cars | More pieces, and balls bounce off each other (launched at wider angles and mixed speeds) |
  | 5 | Championship | The most pieces, fastest, bouncing, plus a crosswind |

  The numbers for each level are in the `LEVELS` list near the top of `game.js`.
- **Bouncing (levels 4–5):** a bounce only changes a ball's direction, not its energy, so a big ball can't fling a small one
  across the screen. Each bounce adds 4% speed and never leaves a ball slower than it launched, so balls don't clump up
  and stall. After 4 bounces (at most about 1.17× launch speed) a ball "escapes" and passes through the others. In Panic a
  bounced ball always keeps rising, so Panic never turns into Storm. These numbers are `BOUNCE_BOOST` and `MAX_BOUNCES` in
  `game.js`.
- **Sound:** a soft pop on every tap, a happy two-note chirp for points, a sparkly run for gold, a low buzz for lost
  points, a very quiet tick when balls bounce (at most every 70 ms), countdown beeps and a short "ta-da" at the end.
  Background music is a retro MIDI-style arrangement of "Flight of the Bumblebee" (Rimsky-Korsakov, 1900, public
  domain), written for this game: a string-like lead, plucked bass, chord stabs and light drums. It plays a short intro,
  then a loop of about 32 seconds (the notes are the `INTRO` and `LOOP` lists in `audio.js`). The two buttons at the top-left of the start screen switch effects and music on or off; the
  phone remembers. Phones only allow sound after the first tap. Volumes are `SFX_VOLUME` and `MUSIC_VOLUME` at the top of
  `audio.js`; the music speed is `STEP`.
- **Full screen:** the corner button on the start screen hides the browser bars on Android and computers (iPhone Safari
  doesn't allow it, so the button doesn't show there).
- **Quit:** the Quit button at the top during a round (tap it twice) goes back to the start screen without saving.
- **Pollen Storm** (secret): on the start screen, tap the gold ball in the legend 5 times within 3 seconds. (A single tap just shows its tip.)
  Do the same again to switch back. Once someone finds Storm, a Storm tab appears on their leaderboard screen.
- Each phone keeps its own best score for every mode and level.

## The leaderboard

- Every mode and level has its own board (Panic L1 … L5, Storm L1 … L5) showing the top 25.
- **All** adds up each player's best score on every level of that mode, so playing all five levels pays off.
- **This week / All time:** the board opens on **This week**, which starts fresh every Monday at midnight (Michigan time,
  `TIME_ZONE` in `Code.gs`). **All time** keeps everyone's best ever. Nothing is deleted on Monday; every score stays in the sheet.
- **One entry per phone:** each board shows a phone's best score once. A newer, higher score from the same phone replaces
  its older one; a lower one isn't accepted.
- After a round, the game only offers to post the score if it would reach this week's top 30 (25 shown, plus 5 spare
  places) **and** beats that phone's own score on that board this week. Otherwise it just says what score the top 25 needs.
  The script checks the same thing, so the sheet doesn't fill up with scores nobody can see.

## 1. Try it on your PC

Double-click `index.html`. It opens in your browser and you can play with the mouse.
Press F12 and use the phone button in the developer tools to see it at phone size.

## 2. Set up the leaderboard (one time, about 10 minutes)

1. Go to [sheets.google.com](https://sheets.google.com) and create a blank spreadsheet. Name it "Pollen Panic Leaderboard".
2. In the sheet, choose **Extensions → Apps Script**.
3. Delete what's in the editor, open `leaderboard/Code.gs` from this folder in Notepad, copy all of it, and paste it in. Click the **Save** icon.
4. In the function menu at the top, pick **setup**, then press **Run**. Google asks for permission. Choose your account. If you see "Google hasn't verified this app", click **Advanced → Go to (project name)**, then **Allow**. This is your own script asking to use your own sheet. The sheet now has a **Scores** tab and a **Teams** tab.
5. Click **Deploy → New deployment**. Click the gear icon and choose **Web app**. Set:
   - Execute as: **Me**
   - Who has access: **Anyone**
   Then press **Deploy** and copy the **Web app URL** (it ends in `/exec`).
6. Open `config.js` in Notepad and paste that address between the quotes:
   `window.LEADERBOARD_URL = "https://script.google.com/macros/s/.../exec";`

The address is not a password. Anyone who plays the game can see it, and that's fine.
There are no passwords or keys in any of these files. The script makes its own secret for signing rounds and keeps it in
**Project Settings → Script properties** (named `SECRET`). Leave it alone. If you ever delete it, a new one is made automatically.

If running **setup** says "No sheet found", the script was made on its own instead of from the sheet's Extensions menu.
Fix it in **Project Settings → Script properties → Add script property**: name `SHEET_ID`, value = the long ID in the
sheet's web address (the part between `/d/` and `/edit`). Your current leaderboard is set up this way.

**Turning it off:** in Apps Script, choose **Deploy → Manage deployments → Archive**. The game keeps working, just without a leaderboard.

### How the leaderboard handles cheating (lightly)

- When a round starts, the phone asks the script for a signed "ticket". A score can only be posted with a ticket that is at least
  50 seconds old (a whole round, less 10 seconds of slack for a quick restart), and each ticket works once.
- Scores above a believable cap for that level are rejected (see `SCORE_CAP` near the top of `Code.gs`). Each cap is the best
  possible score with perfect tapping, plus a margin. Storm is never above 600.
- Each phone can start a round at most once every 5 seconds and post at most once every 25 seconds. Everyone together can post up to 60 scores a minute.
- Initials must be exactly 2 letters or numbers. To block a pair, add it to `BLOCKED_INITIALS` near the top of `Code.gs`.
- The board shows each phone's best score once, so one person can't fill the list.
- **Bot check:** the game sends a list of every tap (when, where, what it hit, how far from the ball's centre, and how long
  after the ball appeared). The script re-adds the score from that list (a mismatch is rejected) and looks for machine-like
  play. Fast tapping alone is fine, since several fingers is allowed. A score is flagged when it is:
  - fast (over 6 hits a second) **and** at least 95% accurate **and** letting almost nothing get away, or
  - reacting faster than a person can (typical reaction under 200 ms over 30+ hits), or
  - showing 2 or more of: no misses at all, dead-centre taps, the same reaction time every time, perfectly even rhythm,
    reactions under 250 ms, or catching every scoring ball.

  A flagged score is saved but hidden from the board, with the reason in the **Flag** column of the Scores tab. The player
  just sees "Posted!". If it was a real player, clear the Flag cell and the score appears within 30 seconds. The limits are
  in `BOT` near the top of `Code.gs`.
- None of this stops a determined programmer. It keeps casual cheating out. To remove a score, delete its row in the **Scores** tab.
  The board refreshes within 30 seconds.

### Team names

When someone posts with an FTC or FRC team number, the script reads the team's name from FIRST's public team page
(`ftc-events.firstinspires.org/team/NUMBER` or `frc-events.firstinspires.org/team/NUMBER`) and saves it in the **Teams** tab.
FLL has no such page, so FLL teams show just their number. You can type any name into the Teams tab yourself (column B) and it shows on the board.

## 3. Put it online for free (GitHub Pages)

1. Create a free account at [github.com](https://github.com) if you don't have one.
2. Click **+ → New repository**. Name it `pollen-panic`, set it to **Public**, and click **Create repository**.
3. Click **uploading an existing file**. Drag in **everything inside this folder** (the files and the `fonts`, `icons` and `leaderboard` folders). Click **Commit changes**.
4. Go to **Settings → Pages**. Under "Branch" choose **main** and **/ (root)**, then **Save**.
5. After a minute or two the page shows your link, like `https://YOUR-NAME.github.io/pollen-panic/`. That's the link to share.

## 4. Install on a phone

- **Android (Chrome):** open the link, tap the **⋮** menu, then **Add to Home screen** (or **Install app**).
- **iPhone (Safari):** open the link, tap **Share**, then **Add to Home Screen**.

It then opens full screen like a normal app and works without internet (the leaderboard still needs internet).

## Updating the game

1. Change the files on your PC and test by double-clicking `index.html`.
2. On GitHub, open the repository, click **Add file → Upload files**, drag in the changed files, and click **Commit changes**.
3. GitHub Pages updates within a couple of minutes. Phones get the new version the next time the game is opened with internet.
   If a phone still shows the old one, close the game fully and open it again.

## Updating the leaderboard script

Paste the new `Code.gs` into the Apps Script editor and save. Then click **Deploy → Manage deployments**, click the
pencil icon, set **Version** to **New version**, and click **Deploy**.
Do it this way rather than "New deployment", so the web address stays the same and `config.js` doesn't need changing.

Things you might change at the top of `Code.gs`: the score caps, how many rows the board shows, and the cooldowns.
If you change the round length in `game.js` (`ROUND_SECONDS`), change it in `Code.gs` too. If you make a level much easier
or harder in `LEVELS`, raise or lower its `SCORE_CAP` in `Code.gs` to match.

In the **Scores** tab, the **Mode** column says which board a score belongs to, like `Panic L3` or `Storm L5`.

## Optional: an APK instead of a link

Installing from the link (step 4) is the simplest route. If you ever want an actual `.apk` file to sideload, go to
[pwabuilder.com](https://www.pwabuilder.com), enter your GitHub Pages link, and choose **Android → Generate**. It wraps the
same online game in an APK, with no Android Studio needed. Updates still come from GitHub Pages, so you don't rebuild the APK when the game changes.

## About screen

The **About** button on the start screen shows the team info, credits and the Hemlock Robotics website link.
To change that text, edit the `<section id="about">` part of `index.html`.
