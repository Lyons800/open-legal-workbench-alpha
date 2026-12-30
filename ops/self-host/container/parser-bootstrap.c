/* SPDX-License-Identifier: Apache-2.0
 * Trusted fixed container parser launcher. No procfs, shell, configuration or fallback.
 */
#define _GNU_SOURCE
#include <limits.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>

#if !defined(__linux__) || !defined(__x86_64__) || defined(__ILP32__)
#error "The container parser bootstrap supports only Linux x86-64."
#endif
#ifndef SYS_close_range
#error "The container parser bootstrap requires close_range."
#endif

static int unavailable(void) {
    static const char marker[] = "legal-parser-container-bootstrap: unavailable\n";
    ssize_t ignored = write(STDERR_FILENO, marker, sizeof(marker) - 1U);
    (void)ignored;
    return 1;
}

static bool offset(const char *text, uint32_t *value) {
    if (text == NULL || text[0] == '\0' || (text[0] == '0' && text[1] != '\0'))
        return false;
    uint32_t number = 0;
    for (const unsigned char *cursor = (const unsigned char *)text; *cursor; ++cursor) {
        if (*cursor < '0' || *cursor > '9') return false;
        number = number * 10U + (uint32_t)(*cursor - '0');
        if (number > 2097152U) return false;
    }
    *value = number;
    return true;
}

int main(int argc, char **argv) {
    if ((argc != 3 && argc != 5) || strcmp(argv[0], "/bootstrap") != 0)
        return unavailable();
    const char *python = argv[1];
    if (strcmp(python, "/usr/bin/python3.12") != 0 &&
        strcmp(python, "/usr/bin/python3.13") != 0)
        return unavailable();
    bool extraction = argc == 3 &&
        (strcmp(argv[2], "text/plain") == 0 ||
         strcmp(argv[2], "application/vnd.openxmlformats-officedocument.wordprocessingml.document") == 0);
    uint32_t start = 0, end = 0;
    bool binding = argc == 5 && strcmp(argv[2], "inspect-binding") == 0 &&
        offset(argv[3], &start) && offset(argv[4], &end) && start < end;
    if (!extraction && !binding) return unavailable();

    /* Close every nonstandard descriptor, including those above a lowered RLIMIT_NOFILE.
     * Any unsupported/denied syscall fails before the untrusted interpreter is executed.
     */
    if (syscall(SYS_close_range, (unsigned long)3U, (unsigned long)UINT_MAX, (unsigned long)0U) != 0)
        return unavailable();

    char *const environment[] = {"LANG=C.UTF-8", "LC_ALL=C.UTF-8", "PWD=/", NULL};
    char *const extraction_arguments[] = {(char *)python, "-I", "-B", "/parser.py", argv[2], NULL};
    char *const binding_arguments[] = {(char *)python, "-I", "-B", "/parser.py", argv[3], argv[4], NULL};
    execve(python, extraction ? extraction_arguments : binding_arguments, environment);
    return unavailable();
}
