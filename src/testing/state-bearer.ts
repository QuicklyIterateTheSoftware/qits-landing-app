import type { HttpInterceptorFn } from '@angular/common/http';
import type { GoldenMasters } from '@qits/angular/testing';

/**
 * The bearer a pact spec's calls carry (qits-2805): the state's own `authorization`, as the app's
 * `qitsBearerInterceptor` sends the signed-in caller's on every call. A recording made with
 * `Authorization: {authorization}` puts that header in the pact (`@qits/angular/testing` sends the
 * recorded request headers), and the mock server then refuses a call without it; a state that hands
 * out no `authorization` sends none.
 */
let bearer: string | undefined;

/** The calls that follow carry `state`'s `authorization` param, or none. Called by a spec's `given`. */
export function signInAs(masters: GoldenMasters, state: string, operationId: string): void {
  bearer = masters.operation(state, operationId).params['authorization'];
}

/** Sends the bearer {@link signInAs} set, as `Authorization`. */
export const stateBearer: HttpInterceptorFn = (request, next) =>
  next(bearer === undefined ? request : request.clone({ setHeaders: { Authorization: bearer } }));
