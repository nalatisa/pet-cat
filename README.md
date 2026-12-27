# Pet Cat

A pixel cat that lives on your GNOME desktop. It runs a pomodoro timer, reminds you to rest, and keeps your to-do notes.

## What it does

- **Pomodoro:** sleeps in the corner while you focus (25 min), then gets you to take a break (5 min, longer after every 4th round). You can change both times.
- **Focus guard:** if you open Instagram, TikTok or another distracting site while the timer runs, the cat covers the page until you go back. You choose the sites.
- **Mouse friend:** when no timer is running, it follows your mouse and taps it with a paw when the mouse stops.
- **Burnout help:** stops the timer and guides one minute of slow breathing.
- **To-do notes with reminders:** write `call mom at 3pm` or `tea in 20 min` and the cat reminds you.
- **Calendar:** reminds you before an event (10 minutes, or the time you choose), warns you if one starts during your focus timer, and tells you once a day what is planned. The cat only reads your calendar.
- **Google Tasks:** can keep your notes and Google Tasks the same. This is off until you switch it on.
- **Laptop warnings:** speaks up when the battery is low, or memory or disk is almost full.
- **Play:** pet it, drag it, give it treats, play chase. It dances when music plays.
- **Make it yours:** name, size, and white, black, grey or orange fur.

The cat itself does not connect to the internet and needs no account. Your notes stay on your computer, unless you switch on Google Tasks.

## Install

Needs GNOME Shell 50.

```sh
git clone https://github.com/nalatisa/pet-cat.git ~/.local/share/gnome-shell/extensions/pet-cat@local
```

Log out and in, then:

```sh
gnome-extensions enable pet-cat@local
```

The folder name must stay `pet-cat@local`.

To get "Pet Cat" in your app list, for notes and settings:

```sh
cd ~/.local/share/gnome-shell/extensions/pet-cat@local
install -Dm644 pet-cat.desktop -t ~/.local/share/applications
install -Dm644 pet-cat.svg -t ~/.local/share/icons/hicolor/scalable/apps
```

## Google

Add your account in GNOME Settings, Online Accounts. The cat never sees your password. Then switch on "Sync notes with Google Tasks" in the app, under Reminders.

- Google keeps the date of a task but not its time. The time of your notes stays on your computer. Tasks added in Google remind you at 9:00.
- The cat never deletes a task in Google. If you delete a note, its task is marked as finished.
- If you delete a task in Google, its note is marked as finished.
- Changes made in Google show up within about 5 minutes.

## Limits of the focus guard

It reads the name in the browser window's title, so it only covers the window you are using, and only the page, not the sound. It does not work in full screen. It is a reminder, not a lock.

## Turn off or remove

```sh
gnome-extensions disable pet-cat@local
rm -r ~/.local/share/gnome-shell/extensions/pet-cat@local
rm -f ~/.local/share/applications/pet-cat.desktop ~/.local/share/icons/hicolor/scalable/apps/pet-cat.svg
```

## Development

Run the tests with `gjs -m test.js`. After changing `schemas/*.xml`, run `glib-compile-schemas schemas`. GNOME only loads changed code after you log out and in.
