/**
 * Cross-platform shell runner used by the task runtime on Windows.
 *
 * Windows' default shell (`cmd.exe`) does not understand the POSIX-style
 * commands that projen tasks are written in (e.g. `cat`, `cp`, `mkdir -p`,
 * `mv`, `rm -rf`, `&&` chains, `$VAR` substitution). Instead of routing such
 * commands through `cmd.exe`, the task runtime spawns this script which
 * executes the command through dax's cross-platform shell. dax ships built-in
 * implementations of the common commands so they behave the same on Windows as
 * they do under `bash` on macOS/Linux.
 *
 * Usage:
 *
 *   node lib/task-shell.js "<command>"
 *
 * The spawned command inherits this process's working directory, environment
 * variables and stdio, all of which the task runtime configures when it spawns
 * this script. The process exits with the command's exit code.
 */
import { CommandBuilder } from "dax";

const command = process.argv[2] ?? "";

new CommandBuilder()
  .command(command)
  // do not throw on non-zero exit codes; surface the code instead so the task
  // runtime can report the failure exactly like it does on other platforms.
  .noThrow()
  .spawn()
  .then((result) => process.exit(result.code))
  .catch((err: unknown) => {
    const e = err as { stack?: string; message?: string };
    console.error(e?.stack ?? e?.message ?? String(err));
    process.exit(1);
  });
