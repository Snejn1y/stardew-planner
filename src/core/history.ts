export interface Command<S> { apply(s: S): S; revert(s: S): S }

/** Undo/redo over immutable state. Commands pushed between begin() and end() undo as one step. */
export class History<S> {
  private current: S;
  private undoStack: Command<S>[] = [];
  private redoStack: Command<S>[] = [];
  private group: Command<S>[] | null = null;

  constructor(initial: S) { this.current = initial; }

  get state(): S { return this.current; }

  begin(): void {
    if (this.group) this.end();
    this.group = [];
  }

  push(cmd: Command<S>): void {
    this.current = cmd.apply(this.current);
    this.redoStack = [];
    if (this.group) this.group.push(cmd);
    else this.undoStack.push(cmd);
  }

  end(): void {
    const g = this.group;
    this.group = null;
    if (!g || g.length === 0) return;
    this.undoStack.push(g.length === 1 ? g[0] : composite(g));
  }

  undo(): boolean {
    if (this.group) this.end();
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    this.current = cmd.revert(this.current);
    this.redoStack.push(cmd);
    return true;
  }

  redo(): boolean {
    if (this.group) this.end();
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    this.current = cmd.apply(this.current);
    this.undoStack.push(cmd);
    return true;
  }

  canUndo(): boolean { return this.undoStack.length > 0 || (this.group?.length ?? 0) > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }
}

function composite<S>(cmds: Command<S>[]): Command<S> {
  return {
    apply: (s) => cmds.reduce((acc, c) => c.apply(acc), s),
    revert: (s) => cmds.reduceRight((acc, c) => c.revert(acc), s),
  };
}
