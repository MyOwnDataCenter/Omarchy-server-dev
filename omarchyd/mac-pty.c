// modc-pty: runs a program in a new pseudo-terminal and relays it over plain pipes.
//   modc-pty COLS ROWS PROGRAM [ARG…]
// What util-linux `script -q -f -e -c` does for the terminal on Linux. macOS's own `script` stops at
// once when its input isn't a terminal (omarchyd's pipes are sockets), so the Mac version builds this
// instead (install-macos.sh, or omarchyd/terminal.mjs the first time it's needed). Exits with the
// program's status. SIGTERM ends it; closing the pty then hangs up the program, as with `script`.
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <util.h>
#else
#include <pty.h>
#endif

static int write_all(int fd, const char *buf, ssize_t n) {
	while (n > 0) {
		ssize_t w = write(fd, buf, (size_t)n);
		if (w < 0) {
			if (errno == EINTR || errno == EAGAIN) continue;
			return -1;
		}
		buf += w;
		n -= w;
	}
	return 0;
}

int main(int argc, char **argv) {
	if (argc < 4) {
		fprintf(stderr, "usage: modc-pty COLS ROWS PROGRAM [ARG...]\n");
		return 2;
	}
	struct winsize ws = {0};
	ws.ws_col = (unsigned short)atoi(argv[1]);
	ws.ws_row = (unsigned short)atoi(argv[2]);
	if (ws.ws_col == 0) ws.ws_col = 80;
	if (ws.ws_row == 0) ws.ws_row = 24;

	int master = -1;
	pid_t pid = forkpty(&master, NULL, NULL, &ws);
	if (pid < 0) {
		perror("modc-pty: forkpty");
		return 1;
	}
	if (pid == 0) {
		execvp(argv[3], &argv[3]);
		perror("modc-pty: exec");
		_exit(127);
	}
	signal(SIGPIPE, SIG_IGN);

	char buf[65536];
	int stdin_open = 1;
	for (;;) {
		struct pollfd fds[2] = {{master, POLLIN, 0}, {STDIN_FILENO, POLLIN, 0}};
		int n = poll(fds, stdin_open ? 2 : 1, -1);
		if (n < 0) {
			if (errno == EINTR) continue;
			break;
		}
		if (fds[0].revents & (POLLIN | POLLHUP | POLLERR)) {
			ssize_t r = read(master, buf, sizeof buf);
			if (r <= 0) {
				if (r < 0 && (errno == EINTR || errno == EAGAIN)) continue;
				break; // the program closed its terminal (it exited)
			}
			if (write_all(STDOUT_FILENO, buf, r) < 0) break;
		}
		if (stdin_open && (fds[1].revents & (POLLIN | POLLHUP | POLLERR))) {
			ssize_t r = read(STDIN_FILENO, buf, sizeof buf);
			if (r <= 0) {
				if (r < 0 && (errno == EINTR || errno == EAGAIN)) continue;
				stdin_open = 0; // nothing more to type; keep showing output until the program ends
				continue;
			}
			if (write_all(master, buf, r) < 0) break;
		}
	}
	close(master);
	int status = 0;
	if (waitpid(pid, &status, 0) < 0) return 1;
	if (WIFEXITED(status)) return WEXITSTATUS(status);
	if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
	return 1;
}
