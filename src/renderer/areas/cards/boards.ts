import type { BoardControl, BoardSpec } from '../types'

const open = (key: string): BoardControl => ({ testid: `board-card-${key}`, expect: `overlay:card:${key}` })

const chrome = (): BoardControl[] => [
  { testid: 'tab-overview', expect: 'route:/cards?view=overview' },
  { testid: 'tab-board', expect: 'route:/cards' },
  { testid: 'filter-project', expect: 'state:[data-testid=filter-project-menu]' },
  { testid: 'filter-date', expect: 'state:[data-testid=filter-date-menu]' },
  { testid: 'show-done', expect: 'route:/cards?done=1' },
  { testid: 'search', expect: 'state:[data-testid=search-input]' },
  { testid: 'new-card', expect: 'route:/cards/new' },
  { testid: 'side-open', expect: 'route:/cards' },
  { testid: 'side-waiting', expect: 'route:/cards?show=waiting' },
  { testid: 'side-done', expect: 'route:/cards?show=done' },
  { testid: 'side-archive', expect: 'route:/archive' },
  { testid: 'side-project-ai-core', expect: 'route:/cards?project=ai-core' },
  { testid: 'side-project-sermon-clipper', expect: 'route:/cards?project=sermon-clipper' },
  { testid: 'side-project-zami', expect: 'route:/cards?project=zami' },
  { testid: 'side-project-ksefdesk-backend', expect: 'route:/cards?project=ksefdesk-backend' },
]

const composer = (key: string): BoardControl => ({
  testid: 'card-composer-send',
  expect: 'command:lead.tell',
  fill: { testid: 'card-composer-input', text: `Keep ${key} small.` },
})

const drawer = (jira: boolean): BoardControl[] => [
  ...(jira ? [{ testid: 'card-jira-link', expect: 'state:a[data-testid=card-jira-link][href^="https://"]' }] : []),
  { testid: 'card-close', expect: 'route:/cards' },
  { testid: 'card-composer-mic', expect: 'state:[data-voice=recording]' },
]

const pills = (name: string, items: string[], to?: string): BoardSpec => ({
  board: `New+${name}`,
  route: `#/cards/new?title=Add%20bench%20results&project=ai-core&menu=new-${name}`,
  scenario: 'work',
  controls: items.map((id) => ({ testid: `new-${name}-${id}`, expect: to ?? 'route:/cards/new' })),
})

const fullBoardCards = ['AIC-418', 'SQ-231', 'KSF-77', 'SC-58', 'AIC-409', 'ZM-88', 'AIC-412', 'SQ-226', 'KSF-74', 'SQ-229', 'SC-55', 'AIC-407', 'ZM-86', 'KSF-72']

export const boards: BoardSpec[] = [
  { board: 'Work', route: '#/cards', scenario: 'work', controls: [...chrome(), ...fullBoardCards.map(open)] },
  { board: 'WorkPartial', route: '#/cards', scenario: 'work-partial', controls: [...chrome(), ...['AIC-418', 'AIC-409', 'SC-55'].map(open)] },
  { board: 'WorkEmpty', route: '#/cards', scenario: 'work-empty', controls: [...chrome(), { testid: 'talk-to-lead', expect: 'route:/projects' }] },
  { board: 'Work+project', route: '#/cards?menu=project', scenario: 'work', controls: [{ testid: 'project-all', expect: 'route:/cards' }, { testid: 'project-zami', expect: 'route:/cards?project=zami' }] },
  { board: 'Work+date', route: '#/cards?menu=date', scenario: 'work', controls: [{ testid: 'date-today', expect: 'route:/cards?date=today' }, { testid: 'date-30d', expect: 'route:/cards?date=30d' }] },
  {
    board: 'Backlog',
    route: '#/cards?view=overview',
    scenario: 'backlog',
    controls: [
      { testid: 'tab-overview', expect: 'route:/cards?view=overview' },
      { testid: 'tab-board', expect: 'route:/cards' },
      { testid: 'filter-project', expect: 'state:[data-testid=filter-project-menu]' },
      { testid: 'new-card', expect: 'route:/cards/new' },
      { testid: 'ov-row-questions', expect: 'route:/cards?show=waiting' },
      { testid: 'ov-answer', expect: 'route:/inbox' },
      { testid: 'ov-row-rule-zami-medium', expect: 'route:/cards?show=waiting' },
      { testid: 'ov-rule-zami-medium', expect: 'route:/projects/zami/settings' },
      { testid: 'ov-writes', expect: 'command:lead.tell' },
      { testid: 'ov-row-free', expect: 'route:/cards' },
      { testid: 'ov-workers', expect: 'command:lead.settings' },
      { testid: 'ov-row-files', expect: 'route:/cards' },
      { testid: 'ov-split', expect: 'command:lead.tell' },
      { testid: 'ov-row-after', expect: 'route:/cards' },
      { testid: 'ov-first', expect: 'command:card.reorder' },
    ],
  },
  {
    board: 'New',
    route: '#/cards/new?title=Add%20bench%20results%20to%20the%20weekly%20report&body=The%20weekly%20report%20gets%20a%20Bench%20section%3A%20hidden-test%20passes%20per%20case%20for%20each%20arm.%20A%20case%20that%20failed%20in%20both%20arms%20is%20listed%20apart.&project=ai-core',
    scenario: 'work',
    controls: [
      { testid: 'new-lead', expect: 'state:[data-testid=new-lead-menu]' },
      { testid: 'new-risk', expect: 'state:[data-testid=new-risk-menu]' },
      { testid: 'new-jira', expect: 'state:[data-testid=new-jira-menu]' },
      { testid: 'new-start', expect: 'state:[data-testid=new-start-menu]' },
      { testid: 'new-cancel', expect: 'route:/cards' },
      { testid: 'new-create', expect: 'command:card.create' },
    ],
  },
  pills('lead', ['ai-core', 'zami']),
  pills('risk', ['low', 'medium', 'high']),
  pills('jira', ['none']),
  pills('start', ['free', 'hold']),
  {
    board: 'Card',
    route: '#/cards?o=card:AIC-409&menu=card',
    scenario: 'work',
    controls: [
      ...drawer(true),
      { testid: 'card-more', expect: 'state:[data-testid=card-more][aria-expanded=false]' },
      { testid: 'menu-stop', expect: 'command:card.stop' },
      { testid: 'menu-send', expect: 'route:/cards?m=move:AIC-409' },
      { testid: 'menu-archive', expect: 'command:card.archive' },
      { testid: 'menu-delete', expect: 'state:[data-testid=confirm-modal]' },
      composer('AIC-409'),
    ],
  },
  {
    board: 'CardQueued',
    route: '#/cards?o=card:AIC-418',
    scenario: 'work',
    controls: [
      ...drawer(true),
      { testid: 'card-more', expect: 'state:[data-testid=card-menu]' },
      { testid: 'card-hold', expect: 'command:card.hold' },
      { testid: 'card-move-end', expect: 'command:card.moveToEnd' },
      composer('AIC-418'),
    ],
  },
  {
    board: 'CardMove',
    route: '#/cards?o=card:AIC-418&m=move:AIC-418',
    scenario: 'work',
    controls: [
      { testid: 'move-machine-homelab', expect: 'state:[data-testid=move-machine-homelab][aria-checked=true]' },
      { testid: 'move-cancel', expect: 'route:/cards?o=card:AIC-418' },
      { testid: 'move-send', expect: 'command:card.sendToMachine' },
    ],
  },
  {
    board: 'CardReview',
    route: '#/cards?o=card:AIC-407',
    scenario: 'work',
    controls: [
      ...drawer(true),
      { testid: 'card-more', expect: 'state:[data-testid=card-menu]' },
      { testid: 'card-mr-link', expect: 'state:a[data-testid=card-mr-link][href^="https://"]' },
      { testid: 'card-description-link', expect: 'state:a[data-testid=card-description-link][href^="https://"]' },
      { testid: 'shot-before', expect: 'route:/cards?m=shot:AIC-407:before' },
      { testid: 'shot-after', expect: 'route:/cards?m=shot:AIC-407:after' },
      composer('AIC-407'),
    ],
  },
  {
    board: 'CardFailed',
    route: '#/cards?o=card:SQ-226',
    scenario: 'work',
    controls: [
      ...drawer(false),
      { testid: 'card-more', expect: 'state:[data-testid=card-menu]' },
      { testid: 'card-ask-why', expect: 'command:lead.tell' },
      composer('SQ-226'),
      { testid: 'card-retry', expect: 'command:card.release' },
    ],
  },
  {
    board: 'CardDone',
    route: '#/cards?o=card:AIC-405',
    scenario: 'work',
    controls: [
      ...drawer(true),
      { testid: 'card-more', expect: 'state:[data-testid=card-menu]' },
      { testid: 'card-pr-link', expect: 'state:a[data-testid=card-pr-link][href^="https://"]' },
      composer('AIC-405'),
      { testid: 'card-reopen', expect: 'command:card.release' },
    ],
  },
  { board: 'CardDone+reset', route: '#/cards', scenario: 'work-flip', controls: [] },
  {
    board: 'CardFailed+archive',
    route: '#/cards?o=card:SQ-226',
    scenario: 'work',
    controls: [{ testid: 'card-archive', expect: 'command:card.archive' }],
  },
  {
    board: 'CardDone+archive',
    route: '#/cards?o=card:AIC-405',
    scenario: 'work',
    controls: [{ testid: 'card-archive', expect: 'command:card.archive' }],
  },
]
