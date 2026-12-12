import type { BoardSpec } from '../types'

export const boards: BoardSpec[] = [
  {
    board: 'Ask',
    scenario: 'ask-open',
    route: '#/projects/ai-core?tab=plan&o=chief&c=ask-friday',
    controls: [
      { testid: 'chief-input', fill: { testid: 'chief-input', text: 'What else is open?' }, expect: 'state:[data-testid=chief-input]' },
      { testid: 'chief-action-SQ-229', expect: 'command:ask.decide' },
      { testid: 'chief-action-ZM-88', expect: 'route:/inbox' },
      { testid: 'chief-next-1', expect: 'route:/chief' },
      { testid: 'chief-next-2', expect: 'route:/chief' },
      { testid: 'chief-next-0', expect: 'command:chief.send' },
    ],
  },
  {
    board: 'AskChat',
    scenario: 'ask-open',
    route: '#/projects/ai-core?tab=plan&o=chief-chat&c=friday-release&att=invoice-vat.png',
    controls: [
      { testid: 'chief-history', expect: 'state:[data-testid=chief-history-menu]' },
      { testid: 'chief-new', expect: 'command:chief.new' },
      { testid: 'chief-close', expect: 'route:/projects/ai-core?tab=plan' },
      { testid: 'chief-action-SQ-229', expect: 'command:ask.decide' },
      { testid: 'chief-action-ZM-88', expect: 'route:/inbox' },
      { testid: 'chief-draft-edit', expect: 'state:[data-testid=chief-draft-field]' },
      { testid: 'chief-draft-send', expect: 'command:chief.confirm' },
      { testid: 'chief-composer-model', expect: 'state:[role=menu]' },
      { testid: 'chief-composer-effort', expect: 'state:[role=menu]' },
      { testid: 'chief-composer-attach', expect: 'state:[data-testid=chief-composer-file]' },
      { testid: 'chief-composer-mic', expect: 'state:[data-voice=recording]' },
      { testid: 'chief-composer-send', expect: 'command:chief.send', fill: { testid: 'chief-composer-input', text: 'Who is on the release?' } },
    ],
  },
  {
    board: 'AskChat+no-pills',
    scenario: 'chief-no-pills',
    route: '#/projects/ai-core?tab=plan&o=chief-chat&c=friday-release',
    controls: [
      { testid: 'chief-composer-send', expect: 'state:[data-testid=chief-composer]:not(:has([data-testid=chief-composer-model])):not(:has([data-testid=chief-composer-effort]))', fill: { testid: 'chief-composer-input', text: 'Who is on the release?' } },
      { testid: 'chief-composer-attach', expect: 'state:[data-testid=chief-composer-file]' },
    ],
  },
  {
    board: 'ChiefScreen',
    scenario: 'ask-open',
    route: '#/chief?c=friday-release',
    controls: [
      { testid: 'chief-new', expect: 'command:chief.new' },
      { testid: 'chief-history-ask-friday', expect: 'route:/chief?c=ask-friday' },
      { testid: 'chief-draft-edit', expect: 'state:[data-testid=chief-draft-field]' },
      { testid: 'chief-draft-send', expect: 'command:chief.confirm' },
      { testid: 'chief-composer-attach', expect: 'state:[data-testid=chief-composer-file]' },
      { testid: 'chief-composer-send', expect: 'command:chief.send', fill: { testid: 'chief-composer-input', text: 'Who is on the release?' } },
    ],
  },
]
