import type { BoardControl, BoardSpec } from '../types'

const rail = (here: string): BoardControl[] => [
  { testid: 'rail-chief', expect: 'overlay:chief' },
  { testid: 'rail-machine', expect: 'overlay:machines' },
  { testid: 'rail-inbox', expect: 'route:/inbox' },
  { testid: 'rail-projects', expect: 'route:/projects' },
  { testid: 'rail-cards', expect: 'route:/cards' },
  { testid: 'rail-team', expect: `route:${here}` },
  { testid: 'rail-chat', expect: 'route:/chat' },
  { testid: 'rail-limits', expect: 'route:/limits' },
  { testid: 'rail-settings', expect: 'route:/settings' },
]

const searchFocus = { testid: 'team-search', expect: 'state:input[data-testid="team-search"]:focus' }

const comment = (id: string, command: string): BoardControl[] => [
  { testid: `${id}-attach`, expect: `state:input[data-testid="${id}-file"]` },
  { testid: `${id}-mic`, expect: 'state:[data-voice=recording]' },
  { testid: `${id}-send`, expect: `command:${command}`, fill: { testid: `${id}-input`, text: 'Looks good to me.' } },
]

export const boards: BoardSpec[] = [
  {
    board: 'TeamJira',
    route: '#/team?menu=target',
    controls: [{ testid: 'target-zami', expect: 'route:/team?to=zami' }],
  },
  {
    board: 'TeamJira',
    route: '#/team?menu=status',
    controls: [{ testid: 'status-in-review', expect: 'command:jira.transition' }],
  },
  {
    board: 'TeamJira',
    route: '#/team?menu=assignee',
    controls: [{ testid: 'assignee-maria-k', expect: 'command:jira.assign' }],
  },
  {
    board: 'TeamJira',
    route: '#/team?menu=priority',
    controls: [{ testid: 'priority-low', expect: 'command:jira.priority' }],
  },
  {
    board: 'TeamJira',
    route: '#/team?menu=jira-project',
    controls: [{ testid: 'jira-project-AIC', expect: 'command:settings.set' }],
  },
  {
    board: 'TeamJira',
    route: '#/team?filter=mine',
    controls: [{ testid: 'issue-AIC-409', expect: 'route:/team?issue=AIC-409' }],
  },
  {
    board: 'TeamJira',
    route: '#/team',
    controls: [
      ...rail('/team'),
      { testid: 'seg-jira', expect: 'route:/team' },
      { testid: 'seg-mrs', expect: 'route:/team/mrs' },
      { testid: 'jira-project-filter', expect: 'route:/team?menu=jira-project' },
      { testid: 'filter-mine', expect: 'route:/team?filter=mine' },
      { testid: 'filter-team', expect: 'route:/team?filter=team' },
      { testid: 'filter-unassigned', expect: 'route:/team?filter=unassigned' },
      searchFocus,
      { testid: 'issue-KSF-81', expect: 'route:/team?issue=KSF-81' },
      { testid: 'issue-AIC-433', expect: 'route:/team?issue=AIC-433' },
      { testid: 'issue-KSF-79', expect: 'route:/team?issue=KSF-79' },
      { testid: 'issue-AIC-409', expect: 'route:/team?issue=AIC-409' },
      { testid: 'issue-KSF-77', expect: 'route:/team?issue=KSF-77' },
      { testid: 'issue-AIC-428', expect: 'route:/team?issue=AIC-428' },
      { testid: 'issue-AIC-407', expect: 'route:/team?issue=AIC-407' },
      { testid: 'issue-KSF-72', expect: 'route:/team?issue=KSF-72' },
      { testid: 'done-toggle', expect: 'route:/team?done=1' },
      { testid: 'take-it', expect: 'command:jira.take' },
      { testid: 'target-field', expect: 'route:/team?menu=target' },
      { testid: 'send-to-work', expect: 'command:jira.sendToWork' },
      { testid: 'status-field', expect: 'route:/team?menu=status' },
      { testid: 'assignee-field', expect: 'route:/team?menu=assignee' },
      { testid: 'priority-field', expect: 'route:/team?menu=priority' },
      ...comment('jira-comment', 'jira.comment'),
    ],
  },
  {
    board: 'TeamMRs',
    route: '#/team/mrs?menu=project',
    controls: [{ testid: 'project-zami', expect: 'route:/team/mrs?project=zami' }],
  },
  {
    board: 'TeamMRs',
    route: '#/team/mrs?mr=ai-core-263',
    controls: [{ testid: 'mr-merge', expect: 'command:mr.merge' }],
  },
  {
    board: 'TeamMRs',
    route: '#/team/mrs',
    controls: [
      ...rail('/team'),
      { testid: 'seg-jira', expect: 'route:/team' },
      { testid: 'seg-mrs', expect: 'route:/team/mrs' },
      { testid: 'project-filter', expect: 'route:/team/mrs?menu=project' },
      searchFocus,
      { testid: 'mr-ai-core-265', expect: 'route:/team/mrs?mr=ai-core-265' },
      { testid: 'mr-ai-core-263', expect: 'route:/team/mrs?mr=ai-core-263' },
      { testid: 'mr-ai-core-264', expect: 'route:/team/mrs?mr=ai-core-264' },
      { testid: 'mr-ksefdesk-backend-41', expect: 'route:/team/mrs?mr=ksefdesk-backend-41' },
      { testid: 'mr-ksefdesk-backend-43', expect: 'route:/team/mrs?mr=ksefdesk-backend-43' },
      { testid: 'mr-zami-58', expect: 'route:/team/mrs?mr=zami-58' },
      { testid: 'mr-approve', expect: 'command:mr.approve' },
      { testid: 'mr-request-changes', expect: 'command:mr.requestChanges' },
      { testid: 'check-log-tests', expect: 'route:/team/mrs' },
      ...comment('mr-comment', 'mr.comment'),
    ],
  },
]
