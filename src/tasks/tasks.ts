import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { Component } from "../component";
import type { IResolver } from "../file";
import { warn } from "../logging";
import type { Project } from "../project";
import type { TasksManifest, TaskSpec } from "./model";
import { ProjenTaskRunner, type ITaskRunner } from "./runner";
import type { TaskOptions } from "./task";
import { Task } from "./task";

/**
 * Defines project tasks.
 *
 * Tasks extend the projen CLI by adding subcommands to it. Task definitions are
 * synthesized into `.projen/tasks.json`.
 */
export class Tasks extends Component {
  /**
   * The task runner used in this project.
   */
  public readonly runner: ITaskRunner;

  private readonly _tasks: { [name: string]: Task };
  private readonly _env: { [name: string]: string };

  constructor(project: Project) {
    super(project);

    this.runner = new ProjenTaskRunner(this);

    this._tasks = {};
    this._env = {};
  }

  /**
   * All tasks.
   */
  public get all() {
    return Object.values(this._tasks);
  }

  /**
   * Adds a task to a project.
   * @param name The name of the task
   * @param options Task options.
   */
  public addTask(name: string, options: TaskOptions = {}) {
    const task = new Task(name, options);
    if (this._tasks[name]) {
      throw new Error(
        `A task with the name ${name} already exists. To override it, call removeTask first and then create the new task.`,
      );
    }
    this._tasks[name] = task;
    return task;
  }

  /**
   * Removes a task from a project.
   *
   * @param name The name of the task to remove.
   *
   * @returns The `Task` that was removed, otherwise `undefined`.
   */
  public removeTask(name: string): undefined | Task {
    const dependentTasks = this.all.filter((task) =>
      task.steps.find((step) => step.spawn == name),
    );
    if (dependentTasks.length > 0) {
      const errList = dependentTasks.map((depTask) => depTask.name).join(", ");
      throw new Error(
        `Unable to remove task "${name}" because the following tasks depend on it: ${errList}`,
      );
    }

    const task = this._tasks[name];
    if (task) {
      delete this._tasks[name];
      return task;
    } else {
      return undefined;
    }
  }

  /**
   * Adds global environment.
   * @param name Environment variable name
   * @param value Value
   */
  public addEnvironment(name: string, value: string) {
    this._env[name] = value;
  }

  /**
   * Returns a copy of the currently global environment for this project.
   */
  public get env(): { [key: string]: string } {
    return {
      ...this._env,
    };
  }

  /**
   * Finds a task by name. Returns `undefined` if the task cannot be found.
   * @param name The name of the task
   */
  public tryFind(name: string): undefined | Task {
    return this._tasks[name];
  }

  /**
   * Runs a task by spawning the projen CLI as a subprocess in the project's
   * output directory.
   *
   * Unlike running a task in-process via `TaskRuntime`, this routes execution
   * through the exact same entrypoint as running `projen <task>` on the command
   * line. This keeps all task execution -- including cross-platform shell
   * handling -- on a single, consistent path. It is primarily used to run
   * post-synthesis steps such as installing dependencies.
   *
   * The *currently running* projen CLI is used (rather than a project-local
   * installation). This avoids a bootstrap chicken-and-egg during `projen new`,
   * where the project's dependencies -- including projen itself -- may not be
   * installed yet at the time this runs.
   *
   * @param name The name of the task to run.
   * @internal
   */
  public runTask(name: string) {
    // Resolve the compiled CLI entrypoint relative to the package root (the
    // same approach used by TaskRuntime for builtin tasks). This works both
    // from the compiled `lib/` output and when running from `src/` under
    // ts-jest, where a module-relative `./cli/index.js` would not exist.
    const moduleRoot = path.dirname(require.resolve("../package.json"));
    const cli = path.join(moduleRoot, "lib", "cli", "index.js");
    const result = spawnSync(process.execPath, [cli, name], {
      cwd: this.project.outdir,
      stdio: "inherit",
    });

    if (result.error) {
      throw result.error;
    }

    if (result.status !== 0) {
      throw new Error(
        `Task "${name}" failed (exit code ${result.status ?? "unknown"}).`,
      );
    }
  }

  public synthesize(): void {
    if (this.project.ejected) {
      // Insert a task-runner script so that tasks can be run after ejecting
      fs.mkdirSync(path.join(this.project.outdir, "scripts"), {
        recursive: true,
      });
      fs.copyFileSync(
        path.join(__dirname, "..", "lib", "run-task.cjs"),
        path.join(this.project.outdir, "scripts", "run-task.cjs"),
      );
      fs.chmodSync(
        path.join(this.project.outdir, "scripts", "run-task.cjs"),
        "755",
      );
    }
  }

  public resolveTasksManifest(resolver: IResolver): TasksManifest {
    const obj = {
      tasks: (() => this.renderTasks()) as any,
      env: (() => this.renderEnv()) as any,
    };

    return (
      resolver.resolve(obj, {
        omitEmpty: true,
      }) ?? undefined
    );
  }

  private renderTasks() {
    const tasks: { [name: string]: TaskSpec } = {};
    for (const task of Object.values(this._tasks).sort((x, y) =>
      x.name.localeCompare(y.name),
    )) {
      tasks[task.name] = task._renderSpec();
    }

    return tasks;
  }

  private renderEnv() {
    return Object.keys(this._env).reduce(
      (prev, curr) => ({
        ...prev,
        [curr]: this.getEnvString(curr, this._env[curr]),
      }),
      {},
    );
  }

  /**
   * Ensure that environment variables are persisted as strings
   * to prevent type errors when parsing from tasks.json in future
   */
  private getEnvString(name: string, value: any) {
    if (typeof value !== "string" && value !== undefined) {
      warn(
        `Received non-string value for environment variable ${name}. Value will be stringified.`,
      );
      return String(value);
    } else {
      return value;
    }
  }
}
