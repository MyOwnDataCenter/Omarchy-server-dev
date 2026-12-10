#!/usr/bin/env bash
# The Mac half of install.sh. Not run by itself: install.sh reads its options and settings, then loads
# this file and calls install_macos. Uses install.sh's say, die, REPO, BRANCH, PORT, BASE, APP, SOURCE,
# APP_STORE, ZFS, REACH, FROM_APP and INSTALLER_REVISION.
# shellcheck disable=SC2154 # those come from install.sh
# ---- macOS ------------------------------------------------------------------------------------------
# For internal testing. Written for the bash 3.2 that macOS ships (`curl … | bash` runs /bin/bash):
# no associative arrays, no ${var,,}, and no "${list[@]}" of an empty list under set -u.
# What it sets up:
#   Homebrew packages   MAC_PACKAGES below (Node.js, git, Podman, Compose, tmux, OpenSSL 3)
#   Podman machine      the small Linux VM Podman runs apps in on a Mac, started at every sign-in
#   the code            ~/.local/share/omarchy-server/app (the same place as on Linux)
#   launchd agents      ~/Library/LaunchAgents/com.myowndatacenter.{omarchyd,web,podman}.plist
#   the command         ~/.local/bin/omarchy-server (status, open, restart, logs, uninstall, …)
# Linux-only parts are skipped: virtual machines, LXC containers, storage pools, Samba shares, the
# storage helper, ufw, and the desktop view. The agents run while you're signed in to the Mac; for a
# Mac with no screen, turn on automatic login (System Settings → Users & Groups).
MAC_PACKAGES="node git podman docker-compose tmux openssl@3"
install_macos() {
	local LABEL_BACKEND=com.myowndatacenter.omarchyd
	local LABEL_WEB=com.myowndatacenter.web
	local LABEL_PODMAN=com.myowndatacenter.podman
	local AGENTS="$HOME/Library/LaunchAgents"
	local LOGS="$BASE/logs"
	local uid major arch brew prefix missing formula node_bin podman_bin socket domain path_env shell_env

	[ "$(id -u)" -ne 0 ] || die "Run this as your normal user, not with sudo. It asks for your password only when it needs it."
	[ "$ZFS" = 0 ] || die "ZFS isn't part of the Mac version."
	case "$REACH" in
		private | public) say "Note: --$REACH is for Linux's firewall. On a Mac, the macOS firewall decides (System Settings → Network → Firewall)." ;;
	esac

	major=$(sw_vers -productVersion 2>/dev/null | cut -d. -f1)
	case "$major" in '' | *[!0-9]*) major=0 ;; esac
	[ "$major" -ge 13 ] || die "The Mac version needs macOS 13 (Ventura) or newer; this Mac runs $(sw_vers -productVersion 2>/dev/null || echo 'an unknown version')."
	arch=$(uname -m)
	case "$arch" in arm64 | x86_64) ;; *) die "My Own Data Center needs an Apple silicon or Intel Mac; this one is $arch." ;; esac
	uid=$(id -u)

	# 1. Homebrew. Its own installer asks for your password once (it needs to create /opt/homebrew).
	brew=""
	for b in /opt/homebrew/bin/brew /usr/local/bin/brew "$(command -v brew 2>/dev/null || true)"; do
		if [ -n "$b" ] && [ -x "$b" ]; then brew=$b; break; fi
	done
	if [ -z "$brew" ]; then
		[ "$FROM_APP" = 0 ] || die "Homebrew is missing. Run the installer from Terminal on this Mac."
		(: </dev/tty) 2>/dev/null || die "Homebrew is needed and its installer needs a terminal. Run this from Terminal on the Mac."
		say "Installing Homebrew, the package manager this uses (it asks for your Mac password)"
		/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" </dev/tty || die "Homebrew didn't install. See https://brew.sh, then run this installer again."
		for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
			if [ -x "$b" ]; then brew=$b; break; fi
		done
		[ -n "$brew" ] || die "Homebrew was installed but can't be found. Open a new Terminal window and run this installer again."
	fi
	eval "$("$brew" shellenv)"
	prefix=$("$brew" --prefix)

	# 2. Packages: only the missing ones. Podman (and Compose with it) is only for apps, so it doesn't stop
	#    the install: Homebrew has no Podman build for Intel Macs, where Podman's own macOS installer
	#    (/opt/podman, from podman.io) works instead.
	#    Intel Macs: Homebrew no longer has prebuilt packages for them and compiles everything from source
	#    (hours, for Node.js). There, Node.js comes from nodejs.org's own macOS build (checked against its
	#    published checksums), git from the Command Line Tools, and the rest only if already installed.
	missing=""
	apps_missing=""
	local intel=0 node_dir=""
	[ "$arch" = x86_64 ] && intel=1
	for formula in $MAC_PACKAGES; do
		"$brew" list --formula --versions "$formula" >/dev/null 2>&1 && continue
		if [ "$intel" = 1 ]; then
			case "$formula" in
				podman) [ -x /opt/podman/bin/podman ] || apps_missing="$apps_missing $formula" ;;
				git) /usr/bin/git --version >/dev/null 2>&1 || missing="$missing git" ;;
			esac
			continue
		fi
		case "$formula" in
			podman) [ -x /opt/podman/bin/podman ] || apps_missing="$apps_missing $formula" ;;
			docker-compose) apps_missing="$apps_missing $formula" ;;
			*) missing="$missing $formula" ;;
		esac
	done
	if [ -n "$missing" ]; then
		say "Installing${missing} with Homebrew"
		# shellcheck disable=SC2086 # one word per formula
		HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_ENV_HINTS=1 "$brew" install $missing || die "Homebrew couldn't install${missing}. See the lines above, then run this installer again."
	fi
	local apps_note=""
	if [ "$intel" = 1 ]; then
		apps_note=$apps_missing
	else
		for formula in $apps_missing; do
			say "Installing $formula with Homebrew (for apps)"
			HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_ENV_HINTS=1 "$brew" install "$formula" ||
				apps_note="$apps_note $formula"
		done
	fi
	node_bin="$prefix/bin/node"
	if [ "$intel" = 1 ]; then
		node_dir="$BASE/node"
		node_bin="$node_dir/bin/node"
		if ! "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' >/dev/null 2>&1; then
			say "Downloading Node.js 22 (LTS) for Intel Macs from nodejs.org"
			local dist=https://nodejs.org/dist/latest-v22.x tmp tarball sum
			tmp=$(mktemp -d -t modc-node)
			curl -fsSL "$dist/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt" || die "Couldn't reach nodejs.org to download Node.js."
			tarball=$(awk '/node-v[0-9.]+-darwin-x64\.tar\.gz$/ { print $2; exit }' "$tmp/SHASUMS256.txt")
			[ -n "$tarball" ] || die "nodejs.org didn't list a Node.js build for Intel Macs."
			curl -fsSL "$dist/$tarball" -o "$tmp/$tarball" || die "Couldn't download $tarball from nodejs.org."
			sum=$(awk -v f="$tarball" '$2 == f { print $1 }' "$tmp/SHASUMS256.txt")
			[ "$(shasum -a 256 "$tmp/$tarball" | awk '{print $1}')" = "$sum" ] || die "The Node.js download didn't match its published checksum; nothing was installed."
			rm -rf "$node_dir.new"
			mkdir -p "$node_dir.new"
			tar -xzf "$tmp/$tarball" -C "$node_dir.new" --strip-components 1 || die "Couldn't unpack Node.js."
			rm -rf "$node_dir"
			mv "$node_dir.new" "$node_dir"
			rm -rf "$tmp"
		fi
	fi
	[ -x "$node_bin" ] || node_bin=$(command -v node || true)
	[ -n "$node_bin" ] || die "Node.js didn't install. Run: brew install node"
	"$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || die "Node.js 20 or newer is required. Run: brew upgrade node"
	podman_bin="$prefix/bin/podman"
	[ -x "$podman_bin" ] || podman_bin=/opt/podman/bin/podman

	# What the agents see: Homebrew first (OpenSSL 3 before macOS's LibreSSL, for the certificates), then the system.
	path_env="$prefix/opt/openssl@3/bin:$prefix/bin:$prefix/sbin:/opt/podman/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
	# Intel: this install's own Node.js first.
	[ -z "$node_dir" ] || path_env="$node_dir/bin:$path_env"
	shell_env=$(dscl . -read "/Users/$(id -un)" UserShell 2>/dev/null | awk '{print $2}')
	[ -n "$shell_env" ] || shell_env=/bin/zsh

	# 3. The Podman machine: apps run in containers, and on a Mac containers run in a small Linux VM.
	#    MODC_SKIP_PODMAN_MACHINE=1 skips this (CI runners can't run VMs). A failure here leaves the
	#    rest working; the App Store says Podman isn't ready until the machine runs.
	socket=""
	if [ ! -x "$podman_bin" ]; then
		say "Podman isn't installed, so apps can't run yet. Install it from https://podman.io (macOS installer), then run this installer again."
	elif [ "${MODC_SKIP_PODMAN_MACHINE:-0}" != 1 ]; then
		if [ -z "$("$podman_bin" machine list --format '{{.Name}}' 2>/dev/null)" ]; then
			say "Creating Podman's Linux VM for apps (downloads about 1 GB the first time)"
			"$podman_bin" machine init || say "Podman's VM couldn't be created. Apps won't run until it is: podman machine init && podman machine start"
		fi
		if ! "$podman_bin" machine inspect --format '{{.State}}' 2>/dev/null | grep -qi running; then
			say "Starting Podman's VM"
			"$podman_bin" machine start >/dev/null 2>&1 || say "Podman's VM didn't start. Apps won't run until it does: podman machine start"
		fi
		socket=$("$podman_bin" machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}' 2>/dev/null | head -1 || true)
	fi
	REG="$HOME/.config/containers/registries.conf"
	if [ ! -f "$REG" ]; then
		mkdir -p "$(dirname "$REG")"
		printf '# Short image names (e.g. nginx) come from Docker Hub, as app stores expect.\nunqualified-search-registries = ["docker.io"]\n' >"$REG"
	fi

	# 4. Code: fresh clone, or update in place.
	mkdir -p "$BASE" "$LOGS"
	if [ -d "$APP/.git" ]; then
		say "Updating My Own Data Center"
		if [ "$(git -C "$APP" remote get-url origin 2>/dev/null)" != "$REPO" ]; then
			say "Switching to $REPO"
			git -C "$APP" remote set-url origin "$REPO"
		fi
		if [ -e "$REPO/.git" ]; then
			git -C "$APP" fetch --depth 1 "$REPO" HEAD
			git -C "$APP" reset --hard FETCH_HEAD
		else
			git -C "$APP" fetch --depth 1 origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
			git -C "$APP" reset --hard "origin/$BRANCH"
		fi
	else
		say "Downloading My Own Data Center"
		if [ -e "$REPO/.git" ]; then
			git clone --depth 1 "$REPO" "$APP"
			git -C "$APP" fetch --depth 1 "$REPO" HEAD
			git -C "$APP" reset --hard FETCH_HEAD
		else
			git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP"
		fi
	fi

	say "Building (a minute or two the first time)"
	cd "$APP" || die "Couldn't open $APP"
	LOG="$BASE/install.log"
	if ! { PATH="$path_env:$PATH" "$node_bin" scripts/deps.mjs && PATH="$path_env:$PATH" NODE_OPTIONS=--max-old-space-size=1024 npm run build; } >"$LOG" 2>&1; then
		tail -n 30 "$LOG" >&2
		die "The build failed. Full log: $LOG"
	fi

	# The web terminal's pty helper (omarchyd/mac-pty.c), built with the Command Line Tools' cc. omarchyd
	# rebuilds it by itself when an update changes the source.
	rm -f "$APP/omarchyd/.modc-pty"
	cc -O2 -o "$APP/omarchyd/.modc-pty" "$APP/omarchyd/mac-pty.c" >>"$LOG" 2>&1 ||
		die "Couldn't build the terminal helper (the C compiler is missing). Run: xcode-select --install, then this installer again."

	# 5. The command, on your PATH if ~/.local/bin is on it (the installer says how to add it otherwise).
	mkdir -p "$HOME/.local/bin"
	chmod +x "$APP/bin/omarchy-server" "$APP/bin/omarchy-server-macos"
	ln -sf "$APP/bin/omarchy-server" "$HOME/.local/bin/omarchy-server"

	# 6. Your account, created here in the terminal so the password never crosses the network.
	if ! "$node_bin" "$APP/omarchyd/cli.mjs" has-owner --data "$BASE/omarchyd" >/dev/null 2>&1; then
		say "Create your account"
		(: </dev/tty) 2>/dev/null || die "No terminal to type a password in. Run this installer again from Terminal: the services are created only by a full run."
		local owner_name cleaned chosen
		owner_name=$(id -un)
		account_ok() { "$node_bin" -e 'const n=process.argv[1]??""; process.exit(/^[\p{L}\p{N} ._-]{1,40}$/u.test(n)?0:1)' "$1"; }
		if ! account_ok "$owner_name"; then
			cleaned=$("$node_bin" -e 'const n=process.argv[1]??""; process.stdout.write([...n].filter((ch)=>/^[\p{L}\p{N} ._-]$/u.test(ch)).join("").slice(0,40))' "$owner_name")
			if account_ok "$cleaned"; then
				owner_name=$cleaned
			else
				printf 'Account name: ' >/dev/tty
				read -r chosen </dev/tty
				account_ok "$chosen" || die "That name is not allowed. Use 1-40 letters, numbers, spaces, dots, dashes or underscores."
				owner_name=$chosen
			fi
		fi
		"$node_bin" "$APP/omarchyd/cli.mjs" create-owner --name "$owner_name" --data "$BASE/omarchyd" </dev/tty
	fi

	# 7. launchd agents: started now, at every sign-in, and again if they stop.
	mkdir -p "$AGENTS"
	xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
	env_xml() {
		# key value pairs → <key>…</key><string>…</string>
		while [ $# -ge 2 ]; do
			printf '\t\t<key>%s</key>\n\t\t<string>%s</string>\n' "$(xml "$1")" "$(xml "$2")"
			shift 2
		done
	}
	write_agent() {
		# label, log name, keep alive (true|false), environment XML, then the program and its arguments
		local label=$1 log=$2 keep=$3 envxml=$4 file arg
		shift 4
		file="$AGENTS/$label.plist"
		{
			printf '<?xml version="1.0" encoding="UTF-8"?>\n'
			printf '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
			printf '<plist version="1.0">\n<dict>\n'
			printf '\t<key>Label</key>\n\t<string>%s</string>\n' "$label"
			printf '\t<key>ProgramArguments</key>\n\t<array>\n'
			for arg in "$@"; do printf '\t\t<string>%s</string>\n' "$(xml "$arg")"; done
			printf '\t</array>\n'
			printf '\t<key>EnvironmentVariables</key>\n\t<dict>\n%s\t</dict>\n' "$envxml"
			printf '\t<key>WorkingDirectory</key>\n\t<string>%s</string>\n' "$(xml "$HOME")"
			printf '\t<key>RunAtLoad</key>\n\t<true/>\n'
			if [ "$keep" = true ]; then
				printf '\t<key>KeepAlive</key>\n\t<dict>\n\t\t<key>SuccessfulExit</key>\n\t\t<false/>\n\t</dict>\n'
				printf '\t<key>ThrottleInterval</key>\n\t<integer>3</integer>\n'
			fi
			printf '\t<key>ProcessType</key>\n\t<string>Interactive</string>\n'
			printf '\t<key>StandardOutPath</key>\n\t<string>%s</string>\n' "$(xml "$LOGS/$log.log")"
			printf '\t<key>StandardErrorPath</key>\n\t<string>%s</string>\n' "$(xml "$LOGS/$log.log")"
			printf '</dict>\n</plist>\n'
		} >"$file.tmp"
		plutil -lint "$file.tmp" >/dev/null || die "Couldn't write $file (it isn't a valid property list)."
		mv -f "$file.tmp" "$file"
	}
	local common backend_env
	common=$(env_xml PATH "$path_env" HOME "$HOME" USER "$(id -un)" SHELL "$shell_env" LANG "${LANG:-en_US.UTF-8}" MODC_LAUNCHD 1)
	backend_env=$common
	[ -z "$socket" ] || backend_env="$backend_env$(env_xml DOCKER_HOST "unix://$socket")"
	[ -z "$SOURCE" ] || backend_env="$backend_env$(env_xml OMARCHY_SERVER_SOURCE "$SOURCE")"
	[ -z "$APP_STORE" ] || backend_env="$backend_env$(env_xml OMARCHY_SERVER_APP_STORE "$APP_STORE")"
	write_agent "$LABEL_BACKEND" omarchyd true "$backend_env" "$node_bin" "$APP/omarchyd/cli.mjs" serve --port 2021 --web-port "$PORT" --data "$BASE/omarchyd"
	write_agent "$LABEL_WEB" web true "$common" "$node_bin" "$APP/server/cli.mjs" --port "$PORT" --data "$BASE/web" --backend http://127.0.0.1:2021
	if [ -x "$podman_bin" ] && [ "${MODC_SKIP_PODMAN_MACHINE:-0}" != 1 ]; then
		# Starts Podman's VM at sign-in and exits (an already running VM is left alone).
		write_agent "$LABEL_PODMAN" podman false "$common" /bin/sh -c "\"$podman_bin\" machine inspect --format '{{.State}}' 2>/dev/null | grep -qi running || \"$podman_bin\" machine start"
	fi
	# What the command (omarchy-server) and the in-app updater read about this install.
	{
		printf 'PORT=%s\n' "$PORT"
		printf 'NODE=%s\n' "$node_bin"
		printf 'BREW_PREFIX=%s\n' "$prefix"
	} >"$BASE/mac.env"

	# The GUI domain is your signed-in session. Over ssh with nobody signed in at the Mac it doesn't
	# exist; the per-user domain then runs the agents until the next restart.
	domain="gui/$uid"
	launchctl print "$domain" >/dev/null 2>&1 || domain="user/$uid"
	printf 'DOMAIN=%s\n' "$domain" >>"$BASE/mac.env"
	load_agent() {
		launchctl bootout "$domain/$1" >/dev/null 2>&1 || true
		local n=0
		# bootout returns before the old job is gone; bootstrap refuses until it is.
		until launchctl bootstrap "$domain" "$AGENTS/$1.plist" 2>/dev/null; do
			n=$((n + 1))
			[ "$n" -lt 10 ] || die "launchd wouldn't load $1. Try: launchctl bootstrap $domain $AGENTS/$1.plist"
			sleep 1
		done
	}
	if [ "$FROM_APP" = 1 ]; then
		# Started from the app, inside omarchyd: reload the agents a few seconds after this script ends,
		# from a separate session, so unloading omarchyd doesn't stop the reload with it.
		local script="sleep 5"
		for l in "$LABEL_WEB" "$LABEL_BACKEND"; do
			script="$script; launchctl bootout $domain/$l >/dev/null 2>&1; for i in 1 2 3 4 5 6 7 8 9 10; do launchctl bootstrap $domain '$AGENTS/$l.plist' 2>/dev/null && break; sleep 1; done"
		done
		/usr/bin/perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' /bin/sh -c "$script" </dev/null >/dev/null 2>&1 &
	else
		load_agent "$LABEL_BACKEND"
		load_agent "$LABEL_WEB"
	fi
	if [ -f "$AGENTS/$LABEL_PODMAN.plist" ]; then
		launchctl bootout "$domain/$LABEL_PODMAN" >/dev/null 2>&1 || true
		launchctl bootstrap "$domain" "$AGENTS/$LABEL_PODMAN.plist" >/dev/null 2>&1 || true
	fi

	# 8. The macOS firewall, when it's on: let Node.js accept connections, so other devices can reach the
	#    web app (otherwise macOS asks with a dialog on the Mac's screen, or blocks silently).
	local fw=/usr/libexec/ApplicationFirewall/socketfilterfw
	if [ -x "$fw" ] && "$fw" --getglobalstate 2>/dev/null | grep -qi enabled; then
		if [ "$FROM_APP" = 1 ]; then
			sudo -n "$fw" --add "$node_bin" >/dev/null 2>&1 && sudo -n "$fw" --unblockapp "$node_bin" >/dev/null 2>&1 || true
		else
			say "Letting Node.js through the macOS firewall (your Mac password may be needed)"
			{ sudo "$fw" --add "$node_bin" >/dev/null && sudo "$fw" --unblockapp "$node_bin" >/dev/null; } ||
				say "Couldn't change the firewall. Other devices may not reach this Mac until you allow node in System Settings → Network → Firewall → Options."
		fi
	fi

	mkdir -p "$BASE/omarchyd"
	printf '%s\n' "$INSTALLER_REVISION" >"$BASE/omarchyd/installer-revision"

	if [ "$FROM_APP" = 1 ]; then
		say "Done. This server restarts in a few seconds; the page reconnects by itself."
		return 0
	fi

	# 9. Wait for the web app to answer, then say where to open it.
	local n=0 ip ips="" iface
	until curl -fsk -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/"; do
		n=$((n + 1))
		if [ "$n" -ge 45 ]; then
			tail -n 20 "$LOGS/omarchyd.log" "$LOGS/web.log" >&2 2>/dev/null || true
			die "The web app didn't start. Logs: $LOGS (or: omarchy-server logs)"
		fi
		sleep 1
	done
	for iface in $(ifconfig -l 2>/dev/null); do
		case "$iface" in lo* | utun* | awdl* | llw* | bridge* | anpi* | gif* | stf* | ap*) continue ;; esac
		ip=$(ipconfig getifaddr "$iface" 2>/dev/null || true)
		[ -z "$ip" ] || ips="$ips $ip"
	done
	say "My Own Data Center is running."
	printf '    http://localhost:%s\n' "$PORT"
	for ip in $ips; do printf '    http://%s:%s\n' "$ip" "$PORT"; done
	if [ -n "$apps_note" ]; then
		printf '\n    Not installed:%s (Homebrew has no prebuilt packages for Intel Macs).\n' "$apps_note"
		printf '    Apps need Podman: install it from https://podman.io (macOS installer), then run this installer again.\n'
	elif [ -z "$socket" ] && [ -x "$podman_bin" ] && [ "${MODC_SKIP_PODMAN_MACHINE:-0}" != 1 ]; then
		printf '\n    Apps need Podman'"'"'s VM: run "podman machine init && podman machine start", then this installer again.\n'
	fi
	case ":$PATH:" in
		*":$HOME/.local/bin:"*) ;;
		*) printf '\n    To use the omarchy-server command, add ~/.local/bin to your PATH:\n      echo '"'"'export PATH="$HOME/.local/bin:$PATH"'"'"' >> ~/.zprofile\n' ;;
	esac
	printf '    Logs: omarchy-server logs -f   (files in %s)\n' "$LOGS"
}
