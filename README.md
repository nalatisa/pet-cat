# Pet Cat

A pixel cat that lives on your GNOME desktop. It runs a pomodoro timer, reminds you to rest, and keeps your to-do notes.

## What it does

- **Pomodoro:** sleeps in the corner while you focus (25 min), then gets you to take a break (5 min, longer after every 4th round). You can change both times.
- **Burnout help:** stops the timer and guides one minute of slow breathing.
- **To-do notes with reminders:** write `call mom at 3pm` or `tea in 20 min` and the cat reminds you.
- **Laptop warnings:** speaks up when the battery is low, or memory or disk is almost full.
- **Play:** pet it, drag it, give it treats, play chase. It dances when music plays.
- **Make it yours:** name, size, and white, black, grey or orange fur.

It uses no internet and no account. Your notes stay on your computer.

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

## Turn off or remove

```sh
gnome-extensions disable pet-cat@local
rm -r ~/.local/share/gnome-shell/extensions/pet-cat@local
```

## Development

Run the tests with `gjs -m test.js`. After changing `schemas/*.xml`, run `glib-compile-schemas schemas`. GNOME only loads changed code after you log out and in.
