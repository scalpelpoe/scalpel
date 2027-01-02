# Scroll-to-click on Linux

Scroll-to-click reads your mouse and creates a virtual one, so it needs a udev rule once:

```sh
sudo install -Dm644 70-scalpel-wheel-click.rules /etc/udev/rules.d/70-scalpel-wheel-click.rules
sudo udevadm control --reload
sudo udevadm trigger
```

Restart the computer if Scalpel still reports missing permission.

The rule lets every program run by the logged-in user read mouse input and create virtual input
devices. To undo it, delete the file from `/etc/udev/rules.d/` and restart.

Known limits:

- While the game has keyboard focus, scrolling clicks wherever the pointer is, including on another monitor.
- Scroll Lock works as a press-to-toggle key, and its keyboard light may not change.
