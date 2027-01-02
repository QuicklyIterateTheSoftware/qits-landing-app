import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { exit, outcomes } from '@qits/angular';
import {
  hitContextTitle,
  hitKindBadgeClass,
  hitKindLabel,
  hitNavigation,
  hitStateLabel,
  type GlobalSearchExits,
} from './search-hits';
import type { SearchResultHit } from './search.consumes';

describe('search-hits', () => {
  let exits: GlobalSearchExits;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    exits = TestBed.runInInjectionContext(() =>
      outcomes('open-global-search', {
        workItem: exit('work/detail/:id'),
        idea: exit('work/ideas/detail/:ideaId'),
        releaseRequest: exit('releases/requests/:requestId'),
        agent: exit('agents/:agentId'),
        desk: exit('desk'),
        workspace: exit('workspaces/:slotId'),
        repository: exit('projects/:slug/components/:repo'),
        project: exit('projects/:slug'),
        node: exit('nodes/:node'),
        service: exit('nodes/-/services/:service'),
        toggle: exit('toggles/:slug'),
      }),
    );
  });

  it('labels work-item subtypes and all 10 confirmed entity kinds prominently', () => {
    expect(hitKindLabel({ kind: 'WORK_ITEM', subtype: 'TICKET' })).toBe('Ticket');
    expect(hitKindLabel({ kind: 'WORK_ITEM', subtype: 'EPIC' })).toBe('Epic');
    expect(hitKindLabel({ kind: 'WORK_ITEM', subtype: 'FEATURE' })).toBe('Feature');
    expect(hitKindLabel({ kind: 'WORK_ITEM', subtype: 'TASK' })).toBe('Task');
    expect(hitKindLabel({ kind: 'WORK_ITEM', subtype: 'ISSUE' })).toBe('Issue');
    expect(hitKindLabel({ kind: 'WORK_ITEM', subtype: null })).toBe('Work item');
    expect(hitKindLabel({ kind: 'IDEA', subtype: null })).toBe('Idea');
    expect(hitKindLabel({ kind: 'RELEASE_REQUEST', subtype: null })).toBe('Release request');
    expect(hitKindLabel({ kind: 'AGENT', subtype: 'WORKER' })).toBe('Agent');
    expect(hitKindLabel({ kind: 'AGENT', subtype: 'DESK' })).toBe('Agent');
    expect(hitKindLabel({ kind: 'WORKSPACE', subtype: null })).toBe('Workspace');
    expect(hitKindLabel({ kind: 'REPOSITORY', subtype: null })).toBe('Repository');
    expect(hitKindLabel({ kind: 'PROJECT', subtype: null })).toBe('Project');
    expect(hitKindLabel({ kind: 'NODE', subtype: null })).toBe('Node');
    expect(hitKindLabel({ kind: 'SERVICE', subtype: null })).toBe('Service');
    expect(hitKindLabel({ kind: 'TOGGLE', subtype: null })).toBe('Toggle');
  });

  it('styles issues with the danger semantic badge token', () => {
    expect(hitKindBadgeClass({ kind: 'WORK_ITEM', subtype: 'ISSUE' })).toContain('bg-danger-soft');
    expect(hitKindBadgeClass({ kind: 'WORK_ITEM', subtype: 'TICKET' })).toContain('bg-accent-soft');
  });

  it('omits redundant context titles matching the logical ID and formats states cleanly', () => {
    expect(hitContextTitle({ logicalId: 'qits', title: 'qits' })).toBeNull();
    expect(hitContextTitle({ logicalId: 'qits', title: '  ' })).toBeNull();
    expect(hitContextTitle({ logicalId: 'qits-1337', title: 'Header search' })).toBe(
      'Header search',
    );
    expect(hitStateLabel('IMPLEMENTING')).toBe('Implementing');
    expect(hitStateLabel('READY_FOR_DEV')).toBe('Ready for dev');
    expect(hitStateLabel('running')).toBe('Running');
    expect(hitStateLabel(null)).toBeNull();
  });

  it('maps all 10 entity kinds (including /desk for DESK) to their declared exits and params', () => {
    const cases: readonly [
      Pick<SearchResultHit, 'kind' | 'subtype' | 'targetId' | 'projectSlug' | 'route'>,
      string,
    ][] = [
      [
        {
          kind: 'WORK_ITEM',
          subtype: 'TICKET',
          targetId: 'qits-1337',
          projectSlug: 'qits',
          route: '/work/detail/qits-1337',
        },
        '/work/detail/qits-1337',
      ],
      [
        {
          kind: 'IDEA',
          subtype: null,
          targetId: 'qits-i-12',
          projectSlug: 'qits',
          route: '/work/ideas/detail/qits-i-12',
        },
        '/work/ideas/detail/qits-i-12',
      ],
      [
        {
          kind: 'RELEASE_REQUEST',
          subtype: null,
          targetId: 'qrels-rr-557',
          projectSlug: 'qits',
          route: '/releases/requests/qrels-rr-557',
        },
        '/releases/requests/qrels-rr-557',
      ],
      [
        {
          kind: 'AGENT',
          subtype: 'WORKER',
          targetId: '00000000-0000-4000-8000-000000000046',
          projectSlug: 'qits',
          route: '/agents/00000000-0000-4000-8000-000000000046',
        },
        '/agents/00000000-0000-4000-8000-000000000046',
      ],
      [
        {
          kind: 'AGENT',
          subtype: 'DESK',
          targetId: 'desk',
          projectSlug: 'qits',
          route: '/desk',
        },
        '/desk',
      ],
      [
        {
          kind: 'WORKSPACE',
          subtype: null,
          targetId: '1000411',
          projectSlug: 'qits',
          route: '/workspaces/1000411',
        },
        '/workspaces/1000411',
      ],
      [
        {
          kind: 'REPOSITORY',
          subtype: null,
          targetId: 'qits-landing-app',
          projectSlug: 'qits',
          route: '/projects/qits/components/qits-landing-app',
        },
        '/projects/qits/components/qits-landing-app',
      ],
      [
        {
          kind: 'PROJECT',
          subtype: null,
          targetId: 'qits',
          projectSlug: 'qits',
          route: '/projects/qits',
        },
        '/projects/qits',
      ],
      [
        {
          kind: 'NODE',
          subtype: null,
          targetId: 'ws-proof',
          projectSlug: null,
          route: '/nodes/ws-proof',
        },
        '/nodes/ws-proof',
      ],
      [
        {
          kind: 'SERVICE',
          subtype: null,
          targetId: '00000000-0000-4000-8000-000000000001',
          projectSlug: null,
          route: '/nodes/-/services/00000000-0000-4000-8000-000000000001',
        },
        '/nodes/-/services/00000000-0000-4000-8000-000000000001',
      ],
      [
        {
          kind: 'TOGGLE',
          subtype: null,
          targetId: 'enable-beta',
          projectSlug: null,
          route: '/toggles/enable-beta',
        },
        '/toggles/enable-beta',
      ],
    ];

    for (const [hit, expectedUrl] of cases) {
      const target = hitNavigation(hit, exits);
      expect(target).not.toBeNull();
      expect(target!.exit.url(target!.params)).toBe(expectedUrl);
    }
  });

  it('returns null for a repository hit missing projectSlug', () => {
    expect(
      hitNavigation(
        {
          kind: 'REPOSITORY',
          subtype: null,
          targetId: 'qits-landing-app',
          projectSlug: null,
          route: '/projects/qits/components/qits-landing-app',
        },
        exits,
      ),
    ).toBeNull();
  });
});
