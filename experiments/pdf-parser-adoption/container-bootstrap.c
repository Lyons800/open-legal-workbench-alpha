/* SPDX-License-Identifier: Apache-2.0
 * Fixed PDF proof bootstrap; same proc-less close_range boundary as product.
 */
#define _GNU_SOURCE
#include <limits.h>
#include <stdbool.h>
#include <stddef.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>
#if !defined(__linux__) || !defined(__x86_64__) || defined(__ILP32__) || !defined(SYS_close_range)
#error "Linux x86-64 close_range required."
#endif
static int refused(void) {
    static const char text[] = "pdf-proof-container-bootstrap: refused\n";
    ssize_t ignored = write(2, text, sizeof(text)-1U);
    (void)ignored;
    return 1;
}
int main(int argc, char **argv) {
    if (argc != 3 || strcmp(argv[0], "/bootstrap") != 0)
        return refused();
    if (strcmp(argv[1], "/usr/bin/python3.12") != 0 && strcmp(argv[1], "/usr/bin/python3.13") != 0)
        return refused();
    const char *ops[] = {"extract", "probe-runtime", "probe-encryption-constructor", "probe-delay", "probe-cpu", "probe-memory", "probe-stdout", "probe-stderr"};
    bool accepted = false;
    for (size_t i=0; i<sizeof(ops)/sizeof(ops[0]); i++)
        if (strcmp(argv[2], ops[i]) == 0) accepted = true;
    if (!accepted || syscall(SYS_close_range, 3UL, (unsigned long)UINT_MAX, 0UL) != 0)
        return refused();
    char *const arguments[] = {argv[1], "-I", "-S", "-B", "/worker.py", argv[2], NULL};
    char *const environment[] = {"LANG=C.UTF-8", "LC_ALL=C.UTF-8", "PWD=/", NULL};
    execve(argv[1], arguments, environment);
    return refused();
}
