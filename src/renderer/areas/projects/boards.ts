import type { BoardSpec } from '../types'

export const boards: BoardSpec[] = [
  {
    board: 'Main',
    route: '#/projects/ai-core?tab=plan',
    controls: [
      { testid: 'rail-chief', expect: 'overlay:chief' },
      { testid: 'rail-machine', expect: 'overlay:machines' },
      { testid: 'rail-inbox', expect: 'route:/inbox' },
      { testid: 'rail-cards', expect: 'route:/cards' },
      { testid: 'rail-team', expect: 'route:/team' },
      { testid: 'rail-chat', expect: 'route:/chat' },
      { testid: 'rail-limits', expect: 'route:/limits' },
      { testid: 'rail-settings', expect: 'route:/settings' },
      { testid: 'rail-projects', expect: 'route:/projects' },
      { testid: 'project-zami', expect: 'route:/projects/zami' },
      { testid: 'sidebar-archive', expect: 'route:/archive' },
      { testid: 'add-project', expect: 'route:/projects/new' },
      { testid: 'tab-deps', expect: 'route:/projects/ai-core?tab=deps' },
      { testid: 'lead-toggle', expect: 'command:lead.stop' },
      { testid: 'lead-settings', expect: 'route:/projects/ai-core/settings' },
      { testid: 'new-card', expect: 'route:/cards/new' },
      { testid: 'running-AIC-409', expect: 'overlay:card:AIC-409' },
      { testid: 'show-all', expect: 'route:/cards' },
      { testid: 'see-graph', expect: 'route:/projects/ai-core?tab=deps' },
      { testid: 'open-SQ-229', expect: 'route:/inbox' },
      { testid: 'approve-SQ-229', expect: 'command:ask.decide' },
      { testid: 'ask-lead-SQ-226', expect: 'command:lead.tell' },
      { testid: 'lead-composer-send', expect: 'command:lead.tell', fill: { testid: 'lead-composer-input', text: 'Keep the retry limit at 2.' } },
    ],
  },
]
