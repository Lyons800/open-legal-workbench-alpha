/* Trusted PDF-only proc-less launcher; no legacy bootstrap operation is widened. */
#define _GNU_SOURCE
#include <limits.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>
static int refuse(void) {
  static const char message[] = "legal-pdf-bootstrap: unavailable\n";
  ssize_t ignored = write(2, message, sizeof(message)-1);
  (void)ignored;
  return 1;
}
int main(int argc, char **argv) {
  if (argc != 3 ||
      (strcmp(argv[1], "/usr/bin/python3.12") && strcmp(argv[1], "/usr/bin/python3.13")) ||
      strlen(argv[2]) != 64) return refuse();
  for (unsigned int i=0;i<64;i++)
    if (!((argv[2][i]>='0' && argv[2][i]<='9') || (argv[2][i]>='a' && argv[2][i]<='f')))
      return refuse();
  if (syscall(SYS_close_range,3,UINT_MAX,0)!=0) return refuse();
  char *const args[] = {argv[1], "-I", "-S", "-B", "/pdf-parser.py", argv[2], NULL};
  execv(argv[1],args);
  return refuse();
}
