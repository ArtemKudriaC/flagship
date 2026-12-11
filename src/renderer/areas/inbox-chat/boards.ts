import type { BoardControl, BoardSpec } from '../types'

const rail = (): BoardControl[] => [
  { testid: 'rail-chief', expect: 'overlay:chief' },
  { testid: 'rail-machine', expect: 'overlay:machines' },
  { testid: 'rail-inbox', expect: 'route:/inbox' },
  { testid: 'rail-projects', expect: 'route:/projects' },
  { testid: 'rail-cards', expect: 'route:/cards' },
  { testid: 'rail-team', expect: 'route:/team' },
  { testid: 'rail-chat', expect: 'route:/chat' },
  { testid: 'rail-limits', expect: 'route:/limits' },
  { testid: 'rail-settings', expect: 'route:/settings' },
]

const filters = (): BoardControl[] => [
  { testid: 'filter-all', expect: 'route:/inbox' },
  { testid: 'filter-approve', expect: 'route:/inbox?f=approve' },
  { testid: 'filter-question', expect: 'route:/inbox?f=question' },
  { testid: 'filter-failure', expect: 'route:/inbox?f=failure' },
  { testid: 'new-card', expect: 'route:/cards/new' },
]

const askRows = (): BoardControl[] => [
  { testid: 'ask-ai-core:SQ-229', expect: 'route:/inbox?ask=ai-core:SQ-229' },
  { testid: 'ask-sermon-clipper:SC-55', expect: 'route:/inbox?ask=sermon-clipper:SC-55' },
  { testid: 'ask-zami:q1', expect: 'route:/inbox?ask=zami:q1' },
  { testid: 'ask-ksefdesk-backend:KSF-72', expect: 'route:/inbox?ask=ksefdesk-backend:KSF-72' },
  { testid: 'ask-ai-core:SQ-226', expect: 'route:/inbox?ask=ai-core:SQ-226' },
]

const threadLinks = (ids: string[]): BoardControl[] => ids.map((id) => ({ testid: `thread-link-${id}`, expect: `route:/chat/${id}` }))

const composer = (send: string, text: string): BoardControl[] => [
  { testid: 'composer-attach', expect: 'state:[data-testid="composer-file"]' },
  { testid: 'composer-mic', expect: 'state:[data-voice=recording]' },
  { testid: 'composer-send', expect: `command:${send}`, fill: { testid: 'composer-input', text } },
]

const CHAT_SCENARIO_ROUTE = '#/chat/lead-ai-core'
const GROUP_ROUTE = '#/chat/group-launch'
const NEW_GROUP_ROUTE = `${GROUP_ROUTE}?m=newgroup&name=release&leads=ai-core%2Csermon-clipper%2Czami&one=ai-core&draft=%40`

export const boards: BoardSpec[] = [
  {
    board: 'Inbox',
    route: '#/inbox',
    scenario: 'inbox',
    controls: [
      ...rail(),
      ...filters(),
      ...askRows(),
      { testid: 'ask-approve', expect: 'command:ask.decide' },
      { testid: 'ask-pr', expect: 'state:[data-testid="ask-pr"]' },
      { testid: 'ask-rework', expect: 'command:ask.decide' },
    ],
  },
  {
    board: 'InboxEmpty',
    route: '#/inbox',
    scenario: 'inbox-empty',
    controls: [...rail(), ...filters()],
  },
  {
    board: 'InboxQuestion',
    route: '#/inbox?ask=ai-core:SQ-226',
    scenario: 'inbox',
    controls: [
      ...filters(),
      ...askRows(),
      { testid: 'answer-option-0', expect: 'command:ask.answer' },
      { testid: 'answer-option-1', expect: 'command:ask.answer' },
      { testid: 'answer-send', expect: 'command:ask.answer', fill: { testid: 'answer-input', text: 'Use all four repos.' } },
    ],
  },
  {
    board: 'InboxSecret',
    route: '#/inbox?ask=zami:q1',
    scenario: 'inbox',
    controls: [
      ...filters(),
      ...askRows(),
      { testid: 'secret-add', expect: 'command:secret.store' },
      { testid: 'secret-saved', expect: 'command:secret.useSaved' },
      { testid: 'secret-later', expect: 'command:ask.decide' },
    ],
  },
  {
    board: 'Chat+remote',
    route: CHAT_SCENARIO_ROUTE,
    scenario: 'rest-remote',
    controls: [{ testid: 'composer-input', expect: 'state:body:not(:has([data-testid=composer-attach]))' }],
  },
  {
    board: 'Chat',
    route: `${CHAT_SCENARIO_ROUTE}?menu=thread:topic-bench`,
    scenario: 'chat',
    controls: [
      ...rail(),
      { testid: 'new-chat', expect: 'state:[data-testid="new-group"]' },
      ...threadLinks(['lead-ai-core', 'lead-sermon-clipper', 'lead-zami', 'lead-ksefdesk-backend', 'topic-release-plan', 'topic-vat', 'topic-bench']),
      { testid: 'thread-more-topic-bench', expect: 'state:[data-testid="thread-more-topic-bench"]' },
      { testid: 'menu-rename', expect: 'state:[data-testid="rename-input"]' },
      { testid: 'menu-archive', expect: 'command:thread.archive' },
      { testid: 'menu-delete', expect: 'state:[data-testid="confirm-modal"]' },
      { testid: 'chat-archived', expect: 'route:/archive' },
      { testid: 'chat-cards', expect: 'route:/cards?project=ai-core' },
      { testid: 'mini-card-AIC-412', expect: 'overlay:card:AIC-412' },
      { testid: 'mini-card-SQ-232', expect: 'overlay:card:SQ-232' },
      { testid: 'chat-approve', expect: 'command:ask.decide' },
      { testid: 'chat-open-inbox', expect: 'route:/inbox?ask=ai-core:SQ-229' },
      ...composer('lead.tell', 'Keep the retry limit at 2.'),
    ],
  },
  {
    board: 'ChatAttach',
    route: `${CHAT_SCENARIO_ROUTE}?pending=checkout-before.png%7CPNG%2C%20640%20KB&menu=row:topic-bench`,
    scenario: 'chat-attach',
    controls: [
      { testid: 'new-chat', expect: 'state:[data-testid="new-group"]' },
      ...threadLinks(['lead-sermon-clipper', 'topic-vat']),
      { testid: 'chat-archived', expect: 'route:/archive' },
      { testid: 'chat-cards', expect: 'route:/cards?project=ai-core' },
      { testid: 'attachment-a1', expect: 'command:attachment.open' },
      { testid: 'attachment-a2', expect: 'command:attachment.open' },
      { testid: 'download-a3', expect: 'command:attachment.open' },
      { testid: 'attachment-remove', expect: 'state:[data-testid="composer-input"]' },
      ...composer('thread.post', 'Here is the before screenshot.'),
    ],
  },
  {
    board: 'ChatGroup',
    route: `${GROUP_ROUTE}?draft=%40`,
    scenario: 'chat-group',
    controls: [
      { testid: 'new-chat', expect: 'state:[data-testid="new-group"]' },
      ...threadLinks(['lead-ai-core', 'topic-release-plan']),
      { testid: 'chat-archived', expect: 'route:/archive' },
      { testid: 'group-answers', expect: 'state:[data-testid="answers-menu"]' },
      { testid: 'group-add-lead', expect: 'state:[data-testid="addlead-menu"]' },
      { testid: 'mention-ai-core', expect: 'state:[data-testid="composer-input"]' },
      { testid: 'mention-sermon-clipper', expect: 'state:[data-testid="composer-input"]' },
      { testid: 'mention-zami', expect: 'state:[data-testid="composer-input"]' },
      { testid: 'mention-all', expect: 'state:[data-testid="composer-input"]' },
      ...composer('thread.post', '@zami lead is the VAT line in?'),
    ],
  },
  {
    board: 'NewGroup',
    route: NEW_GROUP_ROUTE,
    scenario: 'chat-group',
    controls: [
      { testid: 'ng-lead-ksefdesk-backend', expect: 'state:[data-testid="ng-lead-ksefdesk-backend"][aria-pressed="true"]' },
      { testid: 'ng-lead-ai-core', expect: 'state:[data-testid="ng-lead-ai-core"][aria-pressed="false"]' },
      { testid: 'ng-mode-all', expect: 'state:[data-testid="ng-mode-all"][aria-selected="true"]' },
      { testid: 'ng-mode-one', expect: 'state:[data-testid="ng-mode-one"][aria-selected="true"]' },
      { testid: 'ng-responder', expect: 'state:[data-testid="ng-responder-menu"]' },
      { testid: 'ng-cancel', expect: 'route:/chat/group-launch' },
      { testid: 'ng-create', expect: 'command:thread.create' },
    ],
  },
]
