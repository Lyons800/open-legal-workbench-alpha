import errno
import unittest
from unittest.mock import patch

from isolated_bootstrap import close_nonstandard_descriptors, main


class BootstrapTests(unittest.TestCase):
    def test_closes_above_the_runtime_limit_and_rejects_a_remaining_capability(self):
        with (
            patch("isolated_bootstrap.os.listdir", side_effect=[["0", "1", "2", "31", "511"], ["0", "1", "2"]]),
            patch("isolated_bootstrap.os.close") as close,
        ):
            close_nonstandard_descriptors()
            self.assertEqual([call.args[0] for call in close.call_args_list], [31, 511])
        with (
            patch("isolated_bootstrap.os.listdir", side_effect=[["511"], ["511"]]),
            patch("isolated_bootstrap.os.close"),
            patch("isolated_bootstrap.os.fstat", return_value=object()),
        ):
            with self.assertRaises(RuntimeError):
                close_nonstandard_descriptors()

    def test_only_bad_descriptor_is_tolerated_for_the_closed_directory_snapshot(self):
        with (
            patch("isolated_bootstrap.os.listdir", side_effect=[["3"], ["3"]]),
            patch("isolated_bootstrap.os.close", side_effect=OSError(errno.EBADF, "synthetic")),
            patch("isolated_bootstrap.os.fstat", side_effect=OSError(errno.EBADF, "synthetic")),
        ):
            close_nonstandard_descriptors()
        for operation in ("listdir", "close", "fstat"):
            with (
                patch("isolated_bootstrap.os.listdir", side_effect=[["3"], ["3"]]),
                patch("isolated_bootstrap.os.close"),
                patch("isolated_bootstrap.os.fstat", side_effect=OSError(errno.EBADF, "synthetic")),
                patch("isolated_bootstrap.os." + operation, side_effect=OSError(errno.EACCES, "private")),
            ):
                with self.assertRaises(OSError):
                    close_nonstandard_descriptors()

    def test_setup_errors_emit_only_a_fixed_marker_and_never_private_exception_text(self):
        with (
            patch("isolated_bootstrap.sys.argv", ["/bootstrap.py", "text/plain"]),
            patch("isolated_bootstrap.sys.executable", "/usr/bin/python3.12"),
            patch("isolated_bootstrap.close_nonstandard_descriptors", side_effect=OSError("SYNTHETIC_PRIVATE_PATH_AND_CAPABILITY")),
            patch("isolated_bootstrap.os.write") as diagnostic,
            patch("isolated_bootstrap.os.execv") as execute,
            patch("builtins.print") as output,
        ):
            self.assertEqual(main(), 1)
            execute.assert_not_called()
            output.assert_not_called()
            diagnostic.assert_called_once_with(2, b"legal-parser-bootstrap: unavailable\n")

    def test_invalid_invocations_cannot_select_an_executable_or_payload(self):
        for arguments, executable in [
            (["/other.py", "text/plain"], "/usr/bin/python3.12"),
            (["/bootstrap.py", "text/plain", "extra"], "/usr/bin/python3.12"),
            (["/bootstrap.py", "other"], "/usr/bin/python3.12"),
            (["/bootstrap.py", "text/plain"], "/other/python"),
            (["/bootstrap.py", "inspect-binding", "0", "0"], "/usr/bin/python3.13"),
            (["/bootstrap.py", "inspect-binding", "-1", "5"], "/usr/bin/python3.13"),
            (["/bootstrap.py", "inspect-binding", "01", "5"], "/usr/bin/python3.13"),
            (["/bootstrap.py", "inspect-binding", "0", "2097153"], "/usr/bin/python3.13"),
            (["/bootstrap.py", "inspect-binding", "0", "5", "/other.py"], "/usr/bin/python3.13"),
            (["/bootstrap.py", "inspect-binding", "０", "5"], "/usr/bin/python3.13"),
        ]:
            with (
                patch("isolated_bootstrap.sys.argv", arguments),
                patch("isolated_bootstrap.sys.executable", executable),
                patch("isolated_bootstrap.close_nonstandard_descriptors") as close,
                patch("isolated_bootstrap.os.execv") as execute,
            ):
                self.assertEqual(main(), 1)
                close.assert_not_called()
                execute.assert_not_called()

    def test_fixed_operations_close_capabilities_before_fresh_interpreter_dispatch(self):
        for arguments, expected in [
            (["/bootstrap.py", "text/plain"], ["text/plain"]),
            (["/bootstrap.py", "inspect-binding", "0", "2097152"], ["0", "2097152"]),
        ]:
            order = []
            with (
                patch("isolated_bootstrap.sys.argv", arguments),
                patch("isolated_bootstrap.sys.executable", "/usr/bin/python3.13"),
                patch("isolated_bootstrap.close_nonstandard_descriptors", side_effect=lambda: order.append("closed")),
                patch("isolated_bootstrap.os.execv", side_effect=lambda *args: order.append(args)),
            ):
                self.assertEqual(main(), 1)
            self.assertEqual(order, ["closed", ("/usr/bin/python3.13", ["/usr/bin/python3.13", "-I", "-B", "/parser.py", *expected])])


class BrokenDiagnosticTests(unittest.TestCase):
    def test_broken_diagnostic_pipe_never_retries_execution_or_discloses_errors(self):
        with (
            patch("isolated_bootstrap.sys.argv", ["/bootstrap.py", "text/plain"]),
            patch("isolated_bootstrap.sys.executable", "/usr/bin/python3.13"),
            patch("isolated_bootstrap.close_nonstandard_descriptors", side_effect=OSError("SYNTHETIC_PRIVATE")),
            patch("isolated_bootstrap.os.write", side_effect=OSError("SYNTHETIC_PRIVATE_PIPE")) as diagnostic,
            patch("isolated_bootstrap.os.execv") as execute,
            patch("builtins.print") as output,
        ):
            self.assertEqual(main(), 1)
            diagnostic.assert_called_once_with(2, b"legal-parser-bootstrap: unavailable\n")
            execute.assert_not_called()
            output.assert_not_called()


if __name__ == "__main__":
    unittest.main()
