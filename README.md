# Slate Kanban

A personal Kanban workspace for collecting scattered tasks and seeing who owns what across projects. Each task has one record, an optional project and one optional assignee. The board and list show the same records.

[Open Slate on GitHub Pages](https://leftoverjacksons.github.io/slateKanban/)

The site is public. Your edits stay in your browser. To move a board from a preview or a local development server, use **Settings → Download backup** there. Then open the published site and use **Settings → Restore → Replace workspace**. Restoring replaces the destination board, so download that board first if you want to keep it.

## Start locally

Use Node.js 22.18+ or 24 LTS and npm.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Use HTTPS if you serve the app on a different host. Run `npm test` for the model tests and `npm run build` for type checking and a production build in `dist/`.

## Try the board

1. Open **Website redesign** to see several assignees. Move a card to another column. Select that person's name in the sidebar, or **My tasks** for Alex Morgan, to find the updated card alongside their other projects.
2. Pick **Manage sample data → Remove sample data** for a clean start. This also removes edits to the example cards. New tasks and any people or projects they reference stay on the board.
3. Click your profile at the bottom of the sidebar to set your name. Use the plus buttons beside **Projects** and **People** to add new entries.
4. Use **Paste tasks** to turn a list into cards, one per line. Start from **My tasks** for a personal inbox, a project to apply that project, or a person to assign the whole batch.
5. Open a card to set its status, priority, due date, checklist or notes. Drag to move it, or focus a card and press Space, an arrow key, then Space again. Use **Manual** sorting to reorder cards.
6. **All tasks** includes unassigned work. Search and filters apply within the selected view. Press Ctrl+K or Command+K to focus search.

## Data and sharing

The app stores the board in browser local storage under `slate-v1`. It has no server database, live team sync or individual logins. People are assignment profiles. Anyone using the same browser profile and origin can see and edit the board.

Use **Settings → Download backup** regularly, especially before changing browser, device or URL. **Restore** validates a JSON backup and asks before replacing the current board. Keep these files private. The Git repository contains fictional sample tasks only.

GitHub Pages projects under the same hostname share the same browser storage origin. Use a dedicated origin for sensitive data. A shared team board will require authentication and a shared data store.

## Publish

The source lives on `main`. Run `npm test` and `npm run deploy` from a checkout with write access to the GitHub remote named `origin`. This builds the app and publishes only the contents of `dist/` to the `gh-pages` branch. GitHub Pages serves the root of that branch. Pushing source changes alone does not redeploy the site.

## Code map

- `src/model.ts` defines tasks, view selection, ordering, list parsing and backup validation.
- `src/main.tsx` handles navigation, filters, changes and storage.
- `src/BoardView.tsx` renders the draggable board and list.
- `src/forms.tsx` contains the task, project, person and settings dialogs.
- `src/sample.ts` contains the example workspace.
- `tests/tasks.test.mjs` checks the model with the Node.js test runner.

Future scheduling views can reference the existing task IDs and add start dates and dependency links. Gantt charts are outside this first version.
