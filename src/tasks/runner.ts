import { spawnSync } from "node:child_process";
import { posix as path } from "node:path";
import { resolve } from "../_resolve";
import { PROJEN_DIR } from "../common";
import { Component } from "../component";
import type { TasksManifest } from "./model";
import type { IResolver } from "../file";
import { JsonFile } from "../json";
import type { Task } from "./task";

export interface ITaskRunner {
  /**
   * Runs a task.
   * @param task The task to run.
   * @param parents TODO
   * @param args List of arguments passed to the task, if supported.
   */
  runTask(task: Task, parents?: string[], args?: Array<string | number>): void;
}

export class ProjenTaskRunner extends Component implements ITaskRunner {
  /**
   * The project-relative path of the tasks manifest file.
   */
  public static readonly MANIFEST_FILE = path.posix.join(
    PROJEN_DIR,
    "tasks.json",
  );

  /**
   *
   */
  runTask(task: Task, parents?: string[], args?: Array<string | number>): void {
    // @TODO implement args
    // @TODO do we need parents? if so implement

    // Resolve the compiled CLI entrypoint relative to the package root (the
    // same approach used by TaskRuntime for builtin tasks). This works both
    // from the compiled `lib/` output and when running from `src/` under
    // ts-jest, where a module-relative `./cli/index.js` would not exist.
    const moduleRoot = path.dirname(require.resolve("../package.json"));
    const cli = path.join(moduleRoot, "lib", "cli", "index.js");
    const result = spawnSync(process.execPath, [cli, task.name], {
      cwd: this.project.outdir,
      stdio: "inherit",
    });

    if (result.error) {
      throw result.error;
    }

    if (result.status !== 0) {
      throw new Error(
        `Task "${task.name}" failed (exit code ${result.status ?? "unknown"}).`,
      );
    }
  }

  protected get tasksManifest(): TasksManifest {
    const resolver: IResolver = {
      resolve: (obj, options) => resolve(obj, options),
    };

    return this.project.tasks.resolveTasksManifest(resolver);
  }

  /**
   * Synthesize the task manifest
   */
  public synthesize(): void {
    new JsonFile(this.project, ProjenTaskRunner.MANIFEST_FILE, {
      omitEmpty: true,
      obj: this.tasksManifest,
    });
  }
}
