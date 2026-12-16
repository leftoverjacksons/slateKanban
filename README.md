# Slate Kanban

[Open Slate](https://leftoverjacksons.github.io/slateKanban/) · [Team sign in](https://leftoverjacksons.github.io/slateKanban/?team)

Slate keeps a task's schedule, status, assignee, and effort together. Open a project in **Gantt** to plan its phases, use **Board** or **List** to manage the work, and open **Workload** for capacity across all projects.

## Two separate workspaces

- **Local** starts with fictional examples and saves to browser local storage under `slate-v1`. Choose **Manage sample data → Remove sample data** to remove examples and edits to them. Existing local boards stay local when signing in.
- **Team** loads from Supabase after authentication. Only verified accounts approved in the private membership table can read or write. Every approved member has access to the whole workspace. Creating a profile in People provides an assignee only. A Supabase administrator manages sign-in authorization separately.

To activate an approved account, select **Team sign in → First time? Activate access**, enter the approved email and choose a unique Slate password. Confirm the email and return to Slate to sign in. A project with the default Supabase Site URL may send the browser to localhost after confirmation. Return to the hosted app manually in that case. The sign-in session uses the current tab's session storage. Sign out before leaving a shared device.

**Settings → Download backup** exports a private JSON file. **Restore** replaces the local board only. Local edits do not upload to the team. Other pages hosted on the same GitHub Pages origin may access browser storage. Use a dedicated origin for sensitive deployments.

## Planning

- Select a person to see work across projects or a project for all its assignees. **All tasks** includes unassigned cards. Search within a view using Ctrl+K or Command+K.
- **Paste tasks** converts a list into cards. New tasks inherit the current person or project. Manual sorting supports drag-and-drop and keyboard reordering with Space, arrow keys and Space.
- Set start and due dates on any card. Use a slash in the phase name for nested groups. Gantt summary dates and progress roll up from the visible tasks. Press a row to edit, or drag a bar to move its dates by calendar days. Undated cards stay available for planning.
- Finish-to-start expects a successor to start after its predecessor's last day. Start-to-start allows the same date. A waiting indicator reflects actual predecessor status. A date conflict flags the planned dates. Editing dates never shifts other tasks automatically. Imported baselines stay available for comparison.
- Workload spreads estimated hours evenly across scheduled weekdays, or across scheduled weekend days if there are no weekdays. A single date counts as one day. Completed work is excluded. Blank hours indicate missing estimates. Zero hours represent waiting. Set weekly capacity per person in their profile. The initial assumption is 40 hours with no holiday or leave calendar.

## Development

Use Node.js 22.18+ or 24 LTS and npm.

```sh
npm ci
npm run dev
npm test
npm run build
```

Use the localhost URL printed by Vite. Production builds use relative asset paths and require HTTPS. From a checkout with GitHub write access, run `npm run deploy` to publish the build to the root of the `gh-pages` branch. Source changes on `main` alone do not redeploy.

## Team deployment

The browser uses a public Supabase project URL and publishable key. Never put privileged credentials, membership lists, backups or real task data in source code or the build.

For a separate deployment, use a new project and apply the SQL under `supabase/migrations`. Set the project URL and publishable key in `src/cloud.tsx`. Configure the Auth Site URL and allowed redirects for your own hosted origin. Enable email confirmation. Supabase's default email service is restricted to organization team addresses. Configure your own SMTP provider before onboarding others.

Initialize `slate_private.directory.people` with a profile with ID `self`, a name and a numeric color index from 0 to 5. Match each authorized lowercase email to an existing profile ID in `slate_private.members`. Add additional profiles through the app. Remove a membership to revoke access. Keep admin credentials outside the browser.

The database stores one record per task. The authenticated `slate_read` and `slate_save` functions check verified membership. Writes compare the expected revision, commit atomically, and retain the previous 100 workspace states. A Realtime revision event prompts clients to fetch fresh data, with a 30-second fallback refresh. When a conflicting save fails, download unsaved work before reloading. History is not a substitute for independent backups.
