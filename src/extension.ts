import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const execFileAsync = promisify(execFile);

interface GitAPI {
  repositories: Array<{
    rootUri: vscode.Uri;
    inputBox: { value: string };
  }>;
}

interface DatePreset extends vscode.QuickPickItem {
  date?: Date;
  custom?: boolean;
}

interface UnpushedCommit {
  hash: string;
  shortHash: string;
  subject: string;
  authorDate: Date;
  isFuture: boolean;
}

function getGitApi(): GitAPI | undefined {
  const gitExt = vscode.extensions.getExtension<{ getAPI(version: number): GitAPI }>('vscode.git');
  return gitExt?.isActive ? gitExt.exports.getAPI(1) : undefined;
}

function getWorkspaceRoot(): string | undefined {
  const api = getGitApi();
  if (api && api.repositories.length > 0) {
    return api.repositories[0].rootUri.fsPath;
  }
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function getScmInputMessage(): string {
  const api = getGitApi();
  if (api && api.repositories.length > 0) {
    return api.repositories[0].inputBox.value.trim();
  }
  return '';
}

function clearScmInputMessage(): void {
  const api = getGitApi();
  if (api && api.repositories.length > 0) {
    api.repositories[0].inputBox.value = '';
  }
}

function formatGitDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMin);
  const offH = pad(Math.floor(absOffset / 60));
  const offM = pad(absOffset % 60);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${offH}:${offM}`;
}

function makePresetDate(daysFromNow: number, hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  d.setHours(hour, minute, 0, 0);
  return d;
}

async function runGit(cwd: string, args: string[], envExtra: NodeJS.ProcessEnv = {}): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: { ...process.env, ...envExtra },
  });
  return stdout.trim();
}

async function getHeadDate(cwd: string): Promise<Date | undefined> {
  try {
    const out = await runGit(cwd, ['log', '-1', '--format=%aI']);
    if (!out) {
      return undefined;
    }
    const parsed = new Date(out);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  } catch {
    return undefined;
  }
}

async function getUnpushedCommits(cwd: string): Promise<UnpushedCommit[]> {
  try {
    const out = await runGit(cwd, ['log', '@{u}..HEAD', '--format=%H%x1f%h%x1f%s%x1f%aI']);
    if (!out) {
      return [];
    }
    const now = Date.now();
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, shortHash, subject, dateStr] = line.split('\x1f');
        const authorDate = new Date(dateStr);
        return {
          hash,
          shortHash,
          subject,
          authorDate,
          isFuture: authorDate.getTime() > now,
        };
      });
  } catch {
    return [];
  }
}

async function pickTargetDate(cwd?: string): Promise<Date | undefined> {
  const presets: DatePreset[] = [];

  if (cwd) {
    const headDate = await getHeadDate(cwd);
    if (headDate && headDate.getTime() > Date.now()) {
      const plus1h = new Date(headDate.getTime() + 60 * 60 * 1000);
      const plus1d = new Date(headDate.getTime() + 24 * 60 * 60 * 1000);
      presets.push({
        label: '$(arrow-right) After Last Commit (+1 hour)',
        description: plus1h.toLocaleString(),
        date: plus1h,
      });
      presets.push({
        label: '$(calendar) After Last Commit (+1 day)',
        description: plus1d.toLocaleString(),
        date: plus1d,
      });
    }
  }

  presets.push(
    {
      label: '$(sun) Tomorrow Morning',
      description: makePresetDate(1, 9, 30).toLocaleString(),
      date: makePresetDate(1, 9, 30),
    },
    {
      label: '$(clock) Tomorrow Afternoon',
      description: makePresetDate(1, 14, 0).toLocaleString(),
      date: makePresetDate(1, 14, 0),
    },
    {
      label: '$(moon) Tomorrow Evening',
      description: makePresetDate(1, 18, 30).toLocaleString(),
      date: makePresetDate(1, 18, 30),
    },
    {
      label: '$(calendar) In 2 Days (10:00 AM)',
      description: makePresetDate(2, 10, 0).toLocaleString(),
      date: makePresetDate(2, 10, 0),
    },
    {
      label: '$(edit) Custom Date & Time...',
      description: 'YYYY-MM-DD HH:MM',
      custom: true,
    }
  );

  const picked = await vscode.window.showQuickPick(presets, {
    placeHolder: 'When should this commit be dated?',
    title: 'Schedule Commit',
  });
  if (!picked) {
    return undefined;
  }

  if (picked.custom) {
    const tomorrow = makePresetDate(1, 10, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    const example = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())} 10:00`;

    const input = await vscode.window.showInputBox({
      prompt: 'Enter target date and time (local time)',
      value: example,
      validateInput: (val) => {
        const parsed = new Date(val.replace(' ', 'T'));
        return Number.isNaN(parsed.getTime()) ? 'Use format YYYY-MM-DD HH:MM' : undefined;
      },
    });
    if (!input) {
      return undefined;
    }
    return new Date(input.replace(' ', 'T'));
  }

  return picked.date;
}

class UnpushedCommitItem extends vscode.TreeItem {
  constructor(commit: UnpushedCommit) {
    super(commit.subject, vscode.TreeItemCollapsibleState.None);
    this.description = `${commit.shortHash} · ${commit.authorDate.toLocaleString()}`;
    this.tooltip = `${commit.subject}\nCommit: ${commit.hash}\nDate: ${commit.authorDate.toLocaleString()}${
      commit.isFuture ? '\n(Scheduled / future date)' : ''
    }`;
    this.iconPath = new vscode.ThemeIcon(commit.isFuture ? 'calendar' : 'git-commit');
  }
}

class UnpushedCommitsProvider implements vscode.TreeDataProvider<UnpushedCommitItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private statusBar: vscode.StatusBarItem;

  constructor(statusBar: vscode.StatusBarItem) {
    this.statusBar = statusBar;
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
    void this.updateStatusBar();
  }

  async updateStatusBar(): Promise<void> {
    const cwd = getWorkspaceRoot();
    if (!cwd) {
      this.statusBar.hide();
      return;
    }
    const commits = await getUnpushedCommits(cwd);
    if (commits.length === 0) {
      this.statusBar.hide();
      return;
    }
    const futureCount = commits.filter((c) => c.isFuture).length;
    this.statusBar.text =
      futureCount > 0
        ? `$(calendar) ${commits.length} unpushed (${futureCount} scheduled)`
        : `$(git-commit) ${commits.length} unpushed`;
    this.statusBar.tooltip = 'Click to spread unpushed commits over time';
    this.statusBar.show();
  }

  getTreeItem(element: UnpushedCommitItem): vscode.TreeItem {
    return element;
  }

  async getChildren(): Promise<UnpushedCommitItem[]> {
    const cwd = getWorkspaceRoot();
    if (!cwd) {
      return [];
    }
    const commits = await getUnpushedCommits(cwd);
    return commits.map((c) => new UnpushedCommitItem(c));
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = 'scheduledCommit.spreadUnpushed';
  context.subscriptions.push(statusBar);

  const treeProvider = new UnpushedCommitsProvider(statusBar);
  vscode.window.registerTreeDataProvider('scheduledCommit.unpushedView', treeProvider);
  void treeProvider.updateStatusBar();

  const refreshCmd = vscode.commands.registerCommand('scheduledCommit.refresh', () => {
    treeProvider.refresh();
  });

  const commitCmd = vscode.commands.registerCommand('scheduledCommit.commit', async () => {
    const cwd = getWorkspaceRoot();
    if (!cwd) {
      vscode.window.showErrorMessage('No Git repository found in this workspace.');
      return;
    }

    try {
      const staged = await runGit(cwd, ['diff', '--cached', '--name-only']);
      if (!staged) {
        const status = await runGit(cwd, ['status', '--porcelain']);
        if (!status) {
          vscode.window.showInformationMessage('There are no changes to commit.');
          return;
        }
        const choice = await vscode.window.showWarningMessage(
          'There are no staged changes. Would you like to stage all changes and commit?',
          { modal: false },
          'Stage All',
          'Cancel'
        );
        if (choice !== 'Stage All') {
          return;
        }
        await runGit(cwd, ['add', '-A']);
      }

      const defaultMsg = getScmInputMessage();
      const message = await vscode.window.showInputBox({
        title: 'Schedule Commit',
        prompt: 'Commit message',
        value: defaultMsg,
        validateInput: (val) => (val.trim().length === 0 ? 'Commit message cannot be empty.' : undefined),
      });
      if (!message) {
        return;
      }

      const targetDate = await pickTargetDate(cwd);
      if (!targetDate) {
        return;
      }

      const gitDate = formatGitDate(targetDate);
      await runGit(cwd, ['commit', '--date', gitDate, '-m', message.trim()], {
        GIT_COMMITTER_DATE: gitDate,
      });

      clearScmInputMessage();
      treeProvider.refresh();
      vscode.window.showInformationMessage(
        `Committed locally for ${targetDate.toLocaleString()} (not pushed).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Scheduled Commit failed: ${msg}`);
    }
  });

  const redateCmd = vscode.commands.registerCommand('scheduledCommit.redateUnpushed', async () => {
    const cwd = getWorkspaceRoot();
    if (!cwd) {
      vscode.window.showErrorMessage('No Git repository found in this workspace.');
      return;
    }

    try {
      const unpushed = await getUnpushedCommits(cwd);
      const countInput = await vscode.window.showInputBox({
        title: 'Re-date Unpushed Commits',
        prompt: 'How many recent local commits do you want to re-date?',
        value: unpushed.length > 0 ? String(unpushed.length) : '1',
        validateInput: (val) => {
          const n = Number(val);
          return Number.isInteger(n) && n >= 1 ? undefined : 'Enter a positive integer.';
        },
      });
      if (!countInput) {
        return;
      }
      const count = Number(countInput);

      const targetDate = await pickTargetDate(cwd);
      if (!targetDate) {
        return;
      }

      const gitDate = formatGitDate(targetDate);
      const execCmd = `GIT_COMMITTER_DATE="${gitDate}" git commit --amend --no-edit --date="${gitDate}"`;
      await runGit(cwd, ['rebase', `HEAD~${count}`, '--exec', execCmd]);

      treeProvider.refresh();
      vscode.window.showInformationMessage(
        `Re-dated the last ${count} commit(s) to ${targetDate.toLocaleString()}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Re-date failed: ${msg}`);
    }
  });

  const spreadCmd = vscode.commands.registerCommand('scheduledCommit.spreadUnpushed', async () => {
    const cwd = getWorkspaceRoot();
    if (!cwd) {
      vscode.window.showErrorMessage('No Git repository found in this workspace.');
      return;
    }

    try {
      const unpushed = await getUnpushedCommits(cwd);
      const defaultCount = unpushed.length > 0 ? unpushed.length : 1;
      const countInput = await vscode.window.showInputBox({
        title: 'Spread Unpushed Commits',
        prompt: 'How many recent local commits do you want to spread?',
        value: String(defaultCount),
        validateInput: (val) => {
          const n = Number(val);
          return Number.isInteger(n) && n >= 1 ? undefined : 'Enter a positive integer.';
        },
      });
      if (!countInput) {
        return;
      }
      const count = Number(countInput);

      const startDate = await pickTargetDate(cwd);
      if (!startDate) {
        return;
      }

      const spacingPick = await vscode.window.showQuickPick(
        [
          { label: 'Every 1 hour', minutes: 60 },
          { label: 'Every 2 hours', minutes: 120 },
          { label: 'Every 4 hours', minutes: 240 },
          { label: 'Every 12 hours (2 per day)', minutes: 720 },
          { label: 'Every 24 hours (1 per day)', minutes: 1440 },
        ],
        {
          title: 'Spread Unpushed Commits',
          placeHolder: 'How far apart should each commit be?',
        }
      );
      if (!spacingPick) {
        return;
      }

      const dates: string[] = [];
      for (let i = 0; i < count; i++) {
        const d = new Date(startDate.getTime() + i * spacingPick.minutes * 60 * 1000);
        dates.push(formatGitDate(d));
      }

      const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'scheduled-commit-'));
      const queueFile = path.join(tmpDir, 'dates.json');
      const scriptFile = path.join(tmpDir, 'amend.js');

      await fs.promises.writeFile(queueFile, JSON.stringify(dates), 'utf8');
      await fs.promises.writeFile(
        scriptFile,
        `const fs = require('fs');
const { execFileSync } = require('child_process');
const file = ${JSON.stringify(queueFile)};
const list = JSON.parse(fs.readFileSync(file, 'utf8'));
const next = list.shift();
fs.writeFileSync(file, JSON.stringify(list), 'utf8');
if (next) {
  execFileSync('git', ['commit', '--amend', '--no-edit', '--date', next], {
    stdio: 'inherit',
    env: { ...process.env, GIT_COMMITTER_DATE: next }
  });
}
`,
        'utf8'
      );

      try {
        await runGit(cwd, ['rebase', `HEAD~${count}`, '--exec', `node "${scriptFile}"`]);
      } finally {
        await fs.promises.rm(tmpDir, { recursive: true, force: true });
      }

      treeProvider.refresh();
      vscode.window.showInformationMessage(
        `Spread ${count} commit(s) starting ${startDate.toLocaleString()} (${spacingPick.label.toLowerCase()}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Spread failed: ${msg}`);
    }
  });

  const pushCmd = vscode.commands.registerCommand('scheduledCommit.pushAll', async () => {
    const cwd = getWorkspaceRoot();
    if (!cwd) {
      vscode.window.showErrorMessage('No Git repository found in this workspace.');
      return;
    }

    try {
      await runGit(cwd, ['push']);
      treeProvider.refresh();
      vscode.window.showInformationMessage('Pushed all unpushed commits.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Push failed: ${msg}`);
    }
  });

  context.subscriptions.push(refreshCmd, commitCmd, redateCmd, spreadCmd, pushCmd);
}

export function deactivate(): void {}
