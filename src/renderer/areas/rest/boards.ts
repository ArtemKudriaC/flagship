import type { BoardControl, BoardSpec } from '../types'

const rail = (): BoardControl[] => [
  { testid: 'rail-chief', expect: 'overlay:chief' },
  { testid: 'rail-machine', expect: 'overlay:machines' },
  { testid: 'rail-inbox', expect: 'route:/inbox' },
  { testid: 'rail-cards', expect: 'route:/cards' },
  { testid: 'rail-team', expect: 'route:/team' },
  { testid: 'rail-chat', expect: 'route:/chat' },
  { testid: 'rail-limits', expect: 'route:/limits' },
  { testid: 'rail-settings', expect: 'route:/settings' },
  { testid: 'rail-projects', expect: 'route:/projects' },
]

const KINDS = ['claude', 'github', 'gitlab', 'jira']

const settingsControls = (act: 'manage' | 'connect'): BoardControl[] => [
  ...KINDS.map((k) =>
    act === 'manage'
      ? { testid: `manage-${k}`, expect: `route:/settings?m=manage:${k}` }
      : { testid: `connect-${k}`, expect: k === 'jira' ? 'route:/settings?m=jira-connect' : 'command:connection.connect' },
  ),
  { testid: 'invite', expect: 'route:/settings?m=invite' },
  { testid: 'workers-minus', expect: 'command:settings.set' },
  { testid: 'workers-plus', expect: 'command:settings.set' },
  { testid: 'archive-after-1', expect: 'command:settings.set' },
  { testid: 'archive-after-7', expect: 'command:settings.set' },
  { testid: 'archive-after-never', expect: 'command:settings.set' },
  { testid: 'push-switch', expect: 'command:settings.set' },
  { testid: 'settings-improve', expect: 'route:/improve' },
  { testid: 'settings-machines', expect: 'overlay:machines' },
]

const FILLED = [
  { testid: 'jira-site', text: 'https://fake-team.atlassian.net/' },
  { testid: 'jira-email', text: 'fake@example.com' },
  { testid: 'jira-token', text: 'FAKE-TOKEN-NOT-REAL' },
]

export const boards: BoardSpec[] = [
  {
    board: 'Welcome',
    route: '#/welcome',
    scenario: 'rest-welcome',
    controls: [
      ...rail(),
      { testid: 'choose-folder', expect: 'command:project.add' },
      { testid: 'connect-github', expect: 'command:connection.connect' },
      { testid: 'connect-gitlab', expect: 'command:connection.connect' },
      { testid: 'connect-jira', expect: 'route:/welcome?m=jira-connect' },
    ],
  },
  {
    board: 'Settings',
    route: '#/settings',
    scenario: 'rest-settings',
    controls: [...rail(), ...settingsControls('manage')],
  },
  {
    board: 'SettingsEmpty',
    route: '#/settings',
    scenario: 'rest-settings-empty',
    controls: [...rail(), ...settingsControls('connect')],
  },
  {
    board: 'Settings+updates',
    route: '#/settings',
    scenario: 'rest-settings',
    controls: [{ testid: 'updates-check', expect: 'state:[data-testid=updates-value][data-state=none]' }],
  },
  {
    board: 'Settings+jira',
    route: '#/settings?m=jira-connect',
    scenario: 'rest-settings-empty',
    controls: [
      { testid: 'jira-site', expect: 'state:[data-testid=jira-connect][disabled]' },
      { testid: 'jira-cancel', expect: 'route:/settings' },
      { testid: 'jira-token-link', expect: 'state:[data-testid=jira-token-link][href^="https://id.atlassian.com/"]' },
      { testid: 'jira-connect', expect: 'command:connection.connect', fill: FILLED },
    ],
  },
  {
    board: 'Settings+jira-flow',
    route: '#/settings?m=manage:jira',
    scenario: 'rest-jira',
    controls: [
      { testid: 'manage-change', expect: 'route:/settings?m=jira-connect' },
      { testid: 'manage-disconnect', expect: 'state:[data-testid=confirm-modal]' },
      { testid: 'confirm-ok', expect: 'command:connection.disconnect', steps: ['manage-disconnect'] },
      { testid: 'jira-connect', expect: 'state:[data-testid=manage-jira]', steps: ['manage-disconnect', 'confirm-ok', 'connect-jira'], fill: FILLED },
    ],
  },
  {
    board: 'Settings+projects',
    route: '#/settings',
    scenario: 'rest-settings',
    controls: [
      { testid: 'project-switch-zami', expect: 'command:project.setVisible' },
      { testid: 'project-switch-zami', expect: 'state:[data-testid=project-row-zami][data-hidden=true]' },
      { testid: 'rail-projects', expect: 'state:body:has([data-testid=project-zami])' },
      { testid: 'rail-projects', expect: 'state:body:not(:has([data-testid=project-zami])):has([data-testid=project-ai-core])', steps: ['project-switch-zami'] },
      { testid: 'filter-project', expect: 'state:[data-testid=filter-project-menu]:not(:has([data-testid=project-zami])):has([data-testid=project-ai-core])', steps: ['project-switch-zami', 'rail-cards'] },
      { testid: 'rail-inbox', expect: 'state:[data-testid=inbox-badge]:text-is("4")', steps: ['project-switch-zami'] },
      { testid: 'project-switch-zami', expect: 'state:[data-testid=project-row-zami][data-hidden=false]', steps: ['project-switch-zami'] },
    ],
  },
  {
    board: 'Settings+chief',
    route: '#/settings',
    scenario: 'rest-settings',
    controls: [
      { testid: 'chief-goals-save', expect: 'command:chief.setGoals', fill: { testid: 'chief-goals', text: 'Ship the beta on Friday.' } },
      { testid: 'chief-goals-save', expect: 'state:[data-testid=chief-goals-save][disabled]', fill: { testid: 'chief-goals', text: 'Ship the beta on Friday.' } },
      { testid: 'chief-goals', expect: 'state:[data-testid=chief-goals-save][disabled]', fill: { testid: 'chief-goals', text: '' } },
      { testid: 'chief-goals-clear', expect: 'state:[data-testid=confirm-modal]' },
      { testid: 'confirm-ok', expect: 'command:chief.clearGoals', steps: ['chief-goals-clear'] },
      { testid: 'confirm-ok', expect: 'state:[data-testid=chief-goals-clear][disabled]', steps: ['chief-goals-clear'] },
      { testid: 'confirm-cancel', expect: 'state:[data-testid=chief-goals-clear]:not([disabled])', steps: ['chief-goals-clear'] },
      { testid: 'chief-forget-12', expect: 'command:chief.forget' },
      { testid: 'chief-forget-12', expect: 'state:[data-testid=chief-memory]:not(:has([data-testid=chief-note-12])):has([data-testid=chief-note-11])' },
      { testid: 'chief-notes-all', expect: 'state:[data-testid=chief-note-1]' },
      { testid: 'chief-forget-1', expect: 'command:chief.forget', steps: ['chief-notes-all'] },
      { testid: 'chief-memory-clear', expect: 'state:[data-testid=confirm-modal]' },
      { testid: 'confirm-ok', expect: 'command:chief.clearMemory', steps: ['chief-memory-clear'] },
      { testid: 'confirm-ok', expect: 'state:[data-testid=chief-notes-empty]', steps: ['chief-memory-clear'] },
      { testid: 'chief-shortcut', expect: 'state:[data-testid=chief-status-wake]:has-text("Every 30 minutes")' },
    ],
  },
  {
    board: 'Settings+chief-empty',
    route: '#/settings',
    scenario: 'rest-chief-empty',
    controls: [
      { testid: 'chief-notes-empty', expect: 'state:[data-testid=chief-notes-empty]' },
      { testid: 'chief-status-wake', expect: 'state:[data-testid=chief-status-wake]:has-text("Off")' },
    ],
  },
  {
    board: 'Settings+chief-off',
    route: '#/settings',
    scenario: 'rest-chief-off',
    controls: [
      { testid: 'chief-off', expect: 'state:[data-testid=chief-goals][disabled]' },
      { testid: 'chief-status-enabled', expect: 'state:[data-testid=chief-goals-save][disabled]' },
    ],
  },
  {
    board: 'Settings+chief-long',
    route: '#/settings',
    scenario: 'rest-chief-long',
    controls: [
      { testid: 'chief-goals-count', expect: 'state:[data-testid=chief-goals-count][data-over=false]' },
      { testid: 'chief-goals-count', expect: 'state:[data-testid=chief-goals-count][data-over=true]:text-is("4050 of 4000")', fill: { testid: 'chief-goals', text: 'x'.repeat(4050) } },
      { testid: 'chief-goals-count', expect: 'state:[data-testid=chief-goals-save][disabled]', fill: { testid: 'chief-goals', text: 'x'.repeat(4050) } },
    ],
  },
  {
    board: 'Settings+voice',
    route: '#/settings',
    scenario: 'rest-settings',
    controls: [
      { testid: 'voice-download', expect: 'command:voice.download' },
      { testid: 'voice-download', expect: 'state:[data-testid=voice-row][data-state=downloading]:has([data-testid=voice-progress])' },
      { testid: 'voice-cancel', expect: 'command:voice.cancelDownload', steps: ['voice-download'] },
      { testid: 'voice-cancel', expect: 'state:[data-testid=voice-row][data-state=missing]', steps: ['voice-download'] },
      { testid: 'voice-language-ru', expect: 'command:settings.set' },
      { testid: 'voice-language-ru', expect: 'state:[data-testid=voice-language-ru][aria-selected=true]' },
    ],
  },
  {
    board: 'Settings+voice-resume',
    route: '#/settings',
    scenario: 'rest-voice-part',
    controls: [{ testid: 'voice-download', expect: 'state:[data-testid=voice-row][data-state=downloading]' }],
  },
  {
    board: 'Settings+voice-failed',
    route: '#/settings',
    scenario: 'rest-voice-failed',
    controls: [{ testid: 'voice-download', expect: 'command:voice.download' }],
  },
  {
    board: 'Settings+voice-ready',
    route: '#/settings',
    scenario: 'rest-voice-quick',
    controls: [
      { testid: 'voice-remove', expect: 'state:[data-testid=confirm-modal]', steps: ['voice-download'] },
      { testid: 'confirm-ok', expect: 'command:voice.removeModel', steps: ['voice-download', 'voice-remove'] },
      { testid: 'confirm-ok', expect: 'state:[data-testid=voice-row][data-state=missing]:has([data-testid=voice-download])', steps: ['voice-download', 'voice-remove'] },
      { testid: 'confirm-cancel', expect: 'state:[data-testid=voice-row][data-state=ready]', steps: ['voice-download', 'voice-remove'] },
    ],
  },
  {
    board: 'Settings+voice-cue',
    route: '#/settings',
    scenario: 'rest-voice-ready',
    controls: [{ testid: 'voice-language-uk', expect: 'command:settings.set' }],
  },
  {
    board: 'Settings+voice-no-helper',
    route: '#/settings',
    scenario: 'rest-voice-nohelper',
    controls: [{ testid: 'voice-download', expect: 'command:voice.download' }],
  },
  {
    board: 'Limits',
    route: '#/limits',
    scenario: 'rest-limits',
    controls: [...rail(), { testid: 'popover', expect: 'state:[data-testid=popover]' }],
  },
  {
    board: 'Improve',
    route: '#/improve',
    scenario: 'rest-improve',
    controls: [
      ...rail(),
      { testid: 'crumb-settings', expect: 'route:/settings' },
      { testid: 'approve-p1', expect: 'command:proposal.decide' },
      { testid: 'approve-p2', expect: 'command:proposal.decide' },
      { testid: 'undo-a1', expect: 'command:proposal.decide' },
      { testid: 'undo-a2', expect: 'command:proposal.decide' },
    ],
  },
  { board: 'Improve+reset', route: '#/improve', scenario: 'rest-improve-flip', controls: [] },
  {
    board: 'Improve+decline',
    route: '#/improve',
    scenario: 'rest-improve',
    controls: [
      { testid: 'decline-p1', expect: 'command:proposal.decide' },
      { testid: 'decline-p2', expect: 'command:proposal.decide' },
    ],
  },
  {
    board: 'Archive',
    route: '#/archive',
    scenario: 'rest-archive',
    controls: [
      ...rail(),
      { testid: 'archive-search', expect: 'state:[data-testid=archive-search]:focus' },
      { testid: 'restore-project-habits-ios', expect: 'command:archive.restore' },
      { testid: 'restore-chat-arch-migration', expect: 'command:archive.restore' },
      { testid: 'restore-card-AIC-399', expect: 'command:archive.restore' },
    ],
  },
  {
    board: 'ArchiveEmpty',
    route: '#/archive',
    scenario: 'rest-archive-empty',
    controls: [...rail(), { testid: 'archive-search', expect: 'state:[data-testid=archive-search]:focus' }],
  },
  {
    board: 'Settings+remote',
    route: '#/settings',
    scenario: 'rest-remote',
    controls: [
      { testid: 'remote-host', expect: 'state:[data-testid=remote-paired][data-state=yes]' },
      { testid: 'remote-user', expect: 'state:[data-testid=remote-section]:not(:has([data-testid=remote-pair]))' },
    ],
  },
  {
    board: 'Settings+remote-unpaired',
    route: '#/settings',
    scenario: 'rest-remote-unpaired',
    controls: [
      { testid: 'remote-pair', expect: 'command:remote.pair' },
      { testid: 'remote-pair', expect: 'state:[data-testid=remote-command]:text-is("squad devices add this-mac ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBoardsFixtureKeyNotARealKey000000")' },
      { testid: 'remote-copy', expect: 'state:[data-testid=remote-copy]', steps: ['remote-pair'] },
    ],
  },
  {
    board: 'Projects+remote-offline',
    route: '#/projects',
    scenario: 'rest-remote-offline',
    controls: [{ testid: 'banner-offline', expect: 'state:[data-testid=banner-offline]' }],
  },
  {
    board: 'TroubleSignin',
    route: '#/trouble/signin',
    scenario: 'trouble-signin',
    controls: [...rail(), { testid: 'banner-signin', expect: 'command:connection.signin' }],
  },
  {
    board: 'TroubleLimit',
    route: '#/trouble/limit',
    scenario: 'trouble-limit',
    controls: [...rail(), { testid: 'banner-limits', expect: 'route:/limits' }],
  },
]
