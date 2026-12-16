import { localDate, me, newTask, personal, type Task, type Board } from './model.ts'

export function exampleBoard(): Board {
  const web = 'example-web',
    brand = 'example-brand',
    ops = 'example-ops',
    launch = 'example-launch'
  const maya = 'example-maya',
    james = 'example-james',
    nina = 'example-nina'
  const card = (
    id: number,
    title: string,
    project: string,
    status: string,
    due: number | null,
    priority: Task['priority'],
    extras: Partial<Task> = {},
  ): Task => ({
    ...newTask(personal),
    id: 'example-' + id,
    title,
    project,
    status,
    due: due !== null ? localDate(due) : '',
    priority,
    ...extras,
  })
  const list = (done: number, ...items: string[]) => items.map((text, i) => ({ text, done: i < done }))
  return {
    people: [
      { id: me, name: 'Alex Morgan', color: 0 },
      { id: maya, name: 'Maya Chen', color: 4 },
      { id: james, name: 'James Wilson', color: 1 },
      { id: nina, name: 'Nina Patel', color: 3 },
    ],
    projects: [
      { id: web, name: 'Website redesign', color: 0 },
      { id: launch, name: 'Product launch', color: 1 },
      { id: brand, name: 'Brand studio', color: 2 },
      { id: ops, name: 'Operations', color: 3 },
    ],
    tasks: [
      card(1, 'Review homepage feedback', web, 'inbox', 0, 'High', {
        notes: 'Collect notes from the team and flag anything that needs another design pass.',
      }),
      card(2, 'Collect inspiration for the new campaign', brand, 'inbox', null, 'Medium', {
        cover: 'shapes',
      }),
      card(3, 'Book team offsite venue', ops, 'inbox', 5, 'Low'),
      card(4, 'Prepare launch checklist', launch, 'todo', 1, 'High', {
        checklist: list(
          2,
          'Confirm release date',
          'Book the demo',
          'Finalize pricing',
          'Share with partners',
          'Schedule announcement',
        ),
      }),
      card(5, 'Update team onboarding docs', ops, 'todo', 4, 'Medium', {
        notes: 'Add links to the shared drive and include the new starter checklist.',
      }),
      card(6, 'Write copy for pricing page', web, 'todo', 6, 'Medium'),
      card(7, 'Schedule launch email', launch, 'todo', 9, 'Low'),
      card(8, 'Design homepage hero', web, 'doing', 0, 'High', {
        cover: 'hills',
        checklist: list(
          3,
          'Sketch layout',
          'Choose palette',
          'Create illustration',
          'Review mobile layout',
        ),
      }),
      card(9, 'Draft product announcement', launch, 'doing', 2, 'Medium', {
        notes: 'Start with the customer story, then outline the three biggest changes.',
      }),
      card(10, 'Finalize brand guidelines', brand, 'doing', 4, 'Low'),
      card(11, 'Audit existing pages', web, 'done', -1, 'Medium', {
        checklist: list(3, 'Export sitemap', 'Review analytics', 'Identify old links'),
      }),
      card(12, 'Send weekly team update', ops, 'done', -2, 'Low'),
      card(13, 'Confirm launch date', launch, 'done', -3, 'High'),
      card(14, 'Test mobile navigation', web, 'todo', 1, 'Medium', { owner: maya }),
      card(15, 'Build the new pricing table', web, 'doing', 3, 'High', { owner: james }),
      card(16, 'Review customer testimonials', web, 'inbox', 5, 'Low', { owner: nina }),
      card(17, 'Organize product photography', launch, 'doing', 3, 'Medium', { owner: maya }),
      card(18, 'Create social graphics', brand, 'todo', 5, 'Medium', { owner: nina, cover: 'waves' }),
      card(19, 'Check analytics dashboard', ops, 'done', -1, 'Low', { owner: james }),
    ],
  }
}
