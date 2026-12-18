# Scheduled Commit

A lightweight VS Code / Antigravity extension that lets you commit changes with a future or custom date, spread unpushed commits over time, and view them directly in the Source Control panel.

- **VS Code Marketplace:** [SawalDevkota.scheduled-commit](https://marketplace.visualstudio.com/items?itemName=SawalDevkota.scheduled-commit)
- **Source Code (GitHub):** [de-sawal/scheduled-commit](https://github.com/de-sawal/scheduled-commit)

> This extension is published on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=SawalDevkota.scheduled-commit) and its source code is publicly available on [GitHub](https://github.com/de-sawal/scheduled-commit).

## Features
- **Schedule Commit (Custom Date):** Click the calendar icon (`$(calendar)`) in the Source Control header to commit staged changes locally with both `GIT_COMMITTER_DATE` and `--date` set.
  - Pre-fills the commit message from the Source Control input box.
  - Prompts to stage all changes if nothing is staged.
  - Includes quick presets (*Tomorrow Morning/Afternoon/Evening*, *In 2 Days*, *Custom Date & Time*).
  - Offers smart follow-up presets (*After Last Commit +1 hour / +1 day*) when your latest commit is already dated in the future.
- **Scheduled / Unpushed Sidebar View:** Lists every unpushed local commit (`@{u}..HEAD`) in Source Control with its short hash, date, and a calendar icon for future-dated commits, plus **Spread**, **Push All**, and **Refresh** actions.
- **Spread Unpushed Commits Over Time:** Staggers your last `N` local commits sequentially (every 1h, 2h, 4h, 12h, or 24h) before pushing.
- **Re-date Unpushed Commits:** Shift the date of your last `N` local commits in one step.
- **Status Bar Indicator:** Shows unpushed/scheduled commit counts and opens **Spread Unpushed Commits** when clicked.

## Build & Package
```bash
npm install
npm run compile
npx @vscode/vsce package
```

Install the generated `.vsix` via **Extensions → `...` → Install from VSIX...**, or press `F5` to run it in an Extension Development Host.

## License
[MIT](./LICENSE) © Sawal Devkota
