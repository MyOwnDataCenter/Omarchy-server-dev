# My Own Data Center on a Mac (internal testing)

This repository (MyOwnDataCenter/omarchy-server-dev) is the macOS development line. It is kept apart from
the production server repository: its installer, Software update and install hints all point here.

## Install

In Terminal on the Mac, as your normal user:

```sh
curl -fsSL https://raw.githubusercontent.com/MyOwnDataCenter/omarchy-server-dev/main/install.sh | bash
```

`install.sh` sees macOS and loads `install-macos.sh`, which:

- installs Homebrew if it's missing (its installer asks for your Mac password once);
- installs `node git podman docker-compose tmux openssl@3` with Homebrew (only the missing ones);
- creates and starts Podman's Linux VM, where apps run (about 1 GB the first time), and a launchd agent
  that starts it at every sign-in;
- builds My Own Data Center in `~/.local/share/omarchy-server/app` (the same place as on Linux);
- asks you to create your account in the terminal;
- starts two launchd agents, `com.myowndatacenter.omarchyd` and `com.myowndatacenter.web`, kept running
  and started at every sign-in;
- lets Node.js through the macOS firewall if the firewall is on.

Then open `http://<mac-ip>:7780` (or `http://localhost:7780` on the Mac). Run the same command again to
update, or use Settings → Software update.

Requirements: macOS 13 or newer, Apple silicon or Intel.

Intel Macs: Homebrew no longer has prebuilt packages for them (it compiles from source, which takes
hours), so the installer uses Node.js from nodejs.org's own macOS build (checksum-checked, kept in
`~/.local/share/omarchy-server/node`) and the system git, and installs nothing else with Homebrew.
Apps need Podman from [podman.io](https://podman.io) (its macOS installer, `/opt/podman`); without tmux,
terminal sessions end when the server restarts. Run the installer again after adding either.

## The command

`~/.local/bin/omarchy-server` (add `~/.local/bin` to your PATH, the installer says how):

| | |
| --- | --- |
| `omarchy-server` | status and address |
| `omarchy-server open` | open the web app |
| `omarchy-server restart` / `stop` / `start` | the launchd agents |
| `omarchy-server logs [-f]` | `~/.local/share/omarchy-server/logs/*.log` |
| `omarchy-server reset-password` | set a forgotten sign-in password |
| `omarchy-server uninstall [--purge] [-y]` | remove it (keeps your data unless `--purge`) |

## What works on a Mac, and what doesn't yet

Works: sign-in, Home (CPU, memory, network, disk), Files, Terminal (tmux sessions that survive
restarts), the App Store and apps (in Podman's VM), Settings, Software update, processes, remote
access and connected computers.

Not yet (Linux-only today; the app says so instead of failing): virtual machines (libvirt/QEMU), LXC
containers (Incus), storage pools and RAID, Samba shares, the desktop view (Hyprland/wayvnc), Wi-Fi
settings, unattended boot.

Good to know:

- launchd agents run while you're signed in. For a Mac with no screen, turn on automatic login
  (System Settings → Users & Groups) so it comes back after a restart.
- Apps' folders are shared into Podman's VM from your home folder, so there is no user-namespace step.
- App export scripts (`exports.sh`) run under `sandbox-exec` with no network, instead of bubblewrap.

## How it's tested

`.github/workflows/macos.yml` runs the real installer on macOS 15 (Apple silicon and Intel) (piped into macOS's own bash
3.2, as `curl … | bash` does), then checks the agents, HTTP and HTTPS, every read-only endpoint
(`scripts/smoke-endpoints.mjs`), the terminal (`scripts/smoke-terminal.mjs`), restart/stop/start, a
second install, and uninstall. GitHub's Mac runners can't run VMs, so Podman's VM is skipped there
(`MODC_SKIP_PODMAN_MACHINE=1`); apps need a test on a real Mac.

## Where the Mac code lives

- `install-macos.sh`: the Mac installer (bash 3.2)
- `bin/omarchy-server-macos`: the command (`bin/omarchy-server` hands over to it on macOS)
- `omarchyd/mac-pty.c`: the terminal's pty helper (macOS's `script` won't run from a pipe), built with `cc`
- `omarchyd/darwin.mjs`: macOS readings and helpers (CPU, memory, network, processes, terminal pty,
  launchd restart), used by `system.mjs`, `processes.mjs`, `terminal.mjs`, `updater.mjs`, `apps.mjs`
  and `server.mjs` behind `IS_MAC`
