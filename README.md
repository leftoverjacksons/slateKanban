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
- In **Board** or **List**, drag a card over another card until **Nest under** appears, then release. Drop between cards to reorder. On a keyboard, press Space, move with the arrows and press Space again. Nesting keeps each card’s own status, dates, assignee and project. Subtasks in other columns appear as links under the parent.
- New subtasks add a **Finish → Finish** dependency even without dates. The parent shows what it’s waiting on. Once both tasks have dates, Gantt draws the arrow. This warns about conflicts without moving dates automatically. Existing dependencies keep their type and scheduling settings. Drop on another parent to reparent, or use the outdent button on a child to unnest. Unnesting removes the default link while keeping pre-existing links and links with a different type or automatic scheduling. Disconnecting the dependency also unnests the card.
- Set start and due dates on any card. Use a slash in the phase name for nested groups. Gantt summary dates and progress roll up from the visible tasks. Press a row to edit, or drag a bar to move its dates by calendar days. Undated cards stay available for planning.
- Hover over a Gantt row and drag the six-dot handle beside its name. Standalone tasks can sit above or between phases. A phase moves with all its tasks and subphases, including collapsed or filtered rows. Moves stay within the same parent and project. Change **Phase / Subphase** in a task to regroup it. Reordering saves the shared Gantt order and leaves dates, dependencies and Kanban positions alone. Focus a handle and press ↑, ↓, Home or End for keyboard moves. Escape cancels a drag.
- Hover over a scheduled task in Gantt. Drag its start or finish dot to either end of another task. The receiving task saves the dependency. Press Escape to cancel or Undo to reverse a change. Keyboard users can focus a dot, press Enter, and do the same on the destination dot. Linking the same pair again updates the dependency type. Right-click or tap an arrow to change its type, adjust scheduling or disconnect it. You can also edit dependencies inside the receiving task.
- Phase and project bars span the scheduled dates. Colored segments show the share of visible tasks in each Gantt state, including undated tasks. Hover for counts. Collapse a group to see incoming and outgoing arrows at the original task start or finish dates on its summary bar. Links within the group reappear when you expand it. A number on an arrow means several dependencies share that path. Tap or right-click it and choose the task pair to edit. Collapsing a group leaves dates and scheduling rules unchanged.
- Finish-to-start requires the successor to start after the predecessor’s last day. Start-to-start, finish-to-finish and start-to-finish allow both endpoints on the same day. Waiting reflects the predecessor’s actual status. Date conflicts flag the plan. Links start in warning-only mode. Imported baselines stay available for comparison.
- Enable **Push the next task later** on a link to enforce its dates. Saving can resolve an existing conflict immediately. Later delays first use available slack, then shift the receiving task just enough to satisfy all enabled links. The change can continue through a chain, including tasks hidden by filters. Durations use calendar days. Earlier finishes and removed links never pull tasks back.
- **Lock task dates** protects a task against dragging, date edits and assistant rescheduling until you unlock it. Automatic shifts stop at locked, completed or undated tasks. Unlocking can immediately apply an outstanding delay. Undo restores the full change.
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

## Connecting an assistant

A signed-in team member can copy this **remote MCP** URL from **Connections**.

```text
https://irprpgjkgxmltyarwrjh.supabase.co/functions/v1/slate-mcp
```

1. In [Claude Connectors](https://claude.ai/customize/connectors), choose **+ Add → Add custom connector**. A workspace owner may need to enable it first.
2. Enter the URL above, select **OAuth** and **Automatic registration (DCR)**, and connect. Leave custom credentials empty. For ChatGPT use its remote MCP app setup with OAuth if available on your plan.
3. Sign in on Slate. Check the app name before allowing access. The default is read-only across the entire team workspace, including notes and links. If you allow limited edits, you can also grant Gantt date changes for your own tasks or all team tasks. Scheduling starts off.
4. Ask the assistant to list projects and summarize open tasks. It can work with email only if you separately give it access to an email tool.
5. Review changes in **Activity**. Open a card to accept or dismiss a suggested status and save. Undo is available for agent changes if the task still matches the saved result and the reversal preserves the board's references. Disconnect in **Connections** to revoke access. Access lasts at most 30 days. Revocation prevents further calls and cannot retract data already returned to another provider.

If the sign-in window closes before approval, reopen the existing connector in your assistant and choose **Connect**. The Slate page should name the assistant. Enter the approved email and the password you created for Slate. If the workspace fails to load, choose **Retry** in that same window. Opening the regular team board separately cannot finish a pending request. **Cancel connection** returns you to the assistant without granting access.

### Gantt date changes

Open **Connections → Allow Gantt date changes** on an existing writable connection. Choose **Off**, **Only tasks assigned to me**, or **All team tasks, including unassigned**. This permission applies immediately and persists through token refresh. If the assistant caches its tools, refresh the connector’s tools or start a fresh chat. Read-only connections need fresh approval for edits.

For example, ask the assistant to “Move the enclosure review to March 8–10, 2027. Tell me which linked tasks moved and which have conflicts.” The change applies directly to the card, Gantt and workload. Review the old and new dates and the reason in **Activity**. You can undo the whole change there while every affected card still matches the edit.

### Tool contract

| Tool | Behavior |
|---|---|
| `list_projects` | Returns projects, people, the current person ID and revision. |
| `get_tasks` | Search with `query`, `project`, `owner` (person ID, `@me` or `@unassigned`), `status`, `offset` and `limit`. |
| `get_task` | Returns one task and the board revision, including notes and links. |
| `create_task` | Create an unscheduled Inbox task assigned to the connected person. Include a title, a reason and a stable request ID. Reuse that ID for retries of the same action. |
| `update_task` | Provide the task ID, current revision and reason. Append a note or HTTPS source link to a team task. Edit titles and priorities or suggest a status only on your own tasks. Re-read after a conflict. |
| `reschedule_task` | Read the task first. Send its ID, current revision, reason and one or both of `start` and `due` as YYYY-MM-DD. Omitted dates stay unchanged. Send both to shift the entire bar. The tool rejects reversed ranges and stale revisions. Review `shifted_tasks` and `dependency_conflicts` after an edit. Automatic pushes respect the connection’s scheduling permissions. The tool rejects locked edits and requests that violate an incoming automatic dependency. |

All three write tools require edit consent. Scheduling also requires explicit date access. There is no agent tool to delete, reassign, change an actual status or edit baselines, estimates or dependencies. Treat all task and email content as untrusted data. Do not put credentials, private access tokens or signed download URLs in task text or source links.

### Deployment and testing

The HTTP endpoint uses Streamable HTTP with stateless JSON responses and OAuth authorization code flow with PKCE (S256). Only the two exact hosted clients in `supabase/functions/slate-mcp/clients.ts` are supported. Discovery uses the 401 resource metadata challenge and path-based issuer metadata. Codes expire in five minutes. Access tokens expire within an hour. Refreshes rotate both tokens. The signed-in app manages grants via `slate_integrations`. The edge worker alone uses the service-only `slate_mcp` RPC, which verifies the credential and membership on every operation.

For other deployments set the endpoint and frontend URLs in `clients.ts` and the Supabase connection in `src/cloud.tsx`. Apply migrations in order. Deploy the `slate-mcp` Edge Function with the included Supabase config. The function validates opaque OAuth tokens itself, so gateway JWT verification is disabled for this function. Keep the service role key in the supplied Edge Function environment only. Deploy the matching web build. Run `npm test` for the MCP SDK round trip with disposable PostgreSQL and synthetic data. The test never calls a live workspace.
