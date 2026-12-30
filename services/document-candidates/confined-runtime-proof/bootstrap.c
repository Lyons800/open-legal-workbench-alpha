/* Original Apache-2.0 trusted, fixed experimental launcher; no document parser here. */
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <dirent.h>
#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>

static int descriptor_number(const char *name, int *value) {
    char *end = NULL;
    errno = 0;
    long number = strtol(name, &end, 10);
    if (errno || !*name || *end || number < 0 || number > INT_MAX) return -1;
    *value = (int)number;
    return 0;
}

static int scan(int close_ambient) {
    DIR *directory = opendir("/proc/self/fd");
    if (!directory) return -1;
    int own_descriptor = dirfd(directory);
    struct dirent *entry;
    for (;;) {
        errno = 0;
        entry = readdir(directory);
        if (!entry) {
            if (errno) { closedir(directory); return -1; }
            break;
        }
        if (entry->d_name[0] == '.') continue;
        int descriptor;
        if (descriptor_number(entry->d_name, &descriptor)) { closedir(directory); return -1; }
        if (descriptor <= 2 || descriptor == own_descriptor) continue;
        if (close_ambient) {
            if (close(descriptor) && errno != EBADF) { closedir(directory); return -1; }
        } else {
            struct stat info;
            if (!fstat(descriptor, &info) || errno != EBADF) { closedir(directory); return -1; }
        }
    }
    return closedir(directory);
}

int main(int argc, char **argv) {
    (void)argv;
    if (argc != 1 || scan(1) || scan(0)) return 1;
    char *const arguments[] = {
        "/node", "--no-addons", "--disable-wasm-trap-handler", "--v8-pool-size=1",
        "--max-old-space-size=256", "/entry.mjs", NULL
    };
    char *const environment[] = {
        "LANG=C.UTF-8", "LC_ALL=C.UTF-8", "UV_THREADPOOL_SIZE=1", NULL
    };
    execve("/node", arguments, environment);
    return 1;
}
