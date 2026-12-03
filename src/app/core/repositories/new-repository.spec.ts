import { QitsApiError } from '@qits/angular';
import {
  basename,
  createRefusal,
  createRepositoryParams,
  formProblem,
  isComponentName,
  isGitSafeName,
  wrapperPreview,
  type NewRepository,
} from './new-repository';

const blank: NewRepository = {
  mode: 'blank',
  archetype: 'SERVICE',
  name: 'contract-service',
  url: '',
  component: 'contract',
};

describe('new repository', () => {
  it('holds names to what the git host serves', () => {
    expect(isGitSafeName('qits-widgets')).toBe(true);
    expect(isGitSafeName('-x')).toBe(false);
    expect(isGitSafeName('a b')).toBe(false);
    expect(isGitSafeName('a.git')).toBe(false);
    expect(isComponentName('components')).toBe(false);
  });

  it('names an attached repository by its url', () => {
    expect(basename('https://github.com/QuicklyIterate/qits-widgets.git')).toBe('qits-widgets');
    expect(basename('git@github.com:org/thing')).toBe('thing');
  });

  it('previews where the wrapper mounts it', () => {
    expect(wrapperPreview(blank)).toBe('components/contract/contract-service');
    expect(wrapperPreview({ ...blank, component: '' })).toBe(
      'components/contract-service/contract-service',
    );
    expect(wrapperPreview({ ...blank, name: '' })).toBe('components/contract/<name>');
  });

  it('says what is missing', () => {
    expect(formProblem(blank)).toBeNull();
    expect(formProblem({ ...blank, archetype: '' })).toBe('Pick a type.');
    expect(formProblem({ ...blank, name: 'a b' })).toMatch(/cannot be a git host/);
    expect(formProblem({ ...blank, mode: 'attach' })).toBe('Type a clone url.');
    expect(formProblem({ ...blank, component: 'components' })).toMatch(/cannot be a directory/);
  });

  it('sends exactly one of name and url, and a component only when stated', () => {
    expect(createRepositoryParams('p', blank)).toEqual({
      path: { projectId: 'p' },
      body: { archetype: 'SERVICE', name: 'contract-service', component: 'contract' },
    });
    expect(
      createRepositoryParams('p', {
        ...blank,
        mode: 'attach',
        url: ' https://x/y.git ',
        component: '',
      }).body,
    ).toEqual({ archetype: 'SERVICE', url: 'https://x/y.git' });
  });

  it('shows the service’s reason for a refusal', () => {
    const op = { provider: 'qits-projects-service', operationId: 'c', method: 'POST' } as const;
    expect(createRefusal(new QitsApiError(400, { message: 'name taken' }, op))).toBe('name taken');
    expect(createRefusal(new QitsApiError(403, undefined, op))).toMatch(/may not add/);
    expect(createRefusal(new QitsApiError(500, undefined, op))).toMatch(/answered 500/);
    expect(createRefusal(new Error('x'))).toMatch(/could not be reached/);
  });
});
