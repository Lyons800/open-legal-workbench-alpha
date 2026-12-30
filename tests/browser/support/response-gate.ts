import type { APIResponse, Page, Route } from '@playwright/test';
import { expect } from '@playwright/test';

export interface UpstreamSnapshot {
  status: number;
  body: unknown;
}

/** Delay real upstream responses; never invent a status, header or body. */
export async function responseGate(
  page: Page,
  pathname: string,
  method: 'GET' | 'POST',
  options: { all?: boolean; binary?: boolean; sameOriginPost?: boolean } = {},
) {
  let started = false;
  let snapshot: UpstreamSnapshot | Error | undefined;
  const snapshots: UpstreamSnapshot[] = [];
  const pending = new Set<Promise<void>>();
  let error: Error | undefined;
  let decide: (deliver: boolean) => void = () => {};
  const decision = new Promise<boolean>((resolve) => {
    decide = resolve;
  });
  const matcher = (url: URL) => url.pathname === pathname;
  const handler = async (route: Route) => {
    if ((!options.all && started) || route.request().method() !== method) {
      await route.fallback();
      return;
    }
    started = true;
    const operation = (async () => {
      let upstream: APIResponse | undefined;
      try {
        const target = new URL(route.request().url());
        const origin = new URL(page.url());
        if (
          options.sameOriginPost &&
          (method !== 'POST' ||
            target.origin !== origin.origin ||
            target.protocol !== 'http:' ||
            !['localhost', '127.0.0.1'].includes(target.hostname) ||
            !target.port)
        )
          throw new Error('Same-origin metadata requires the owned loopback POST.');
        // APIRequestContext does not carry the browser's fetch-site metadata through
        // a host-rewriting proxy. This test-only opt-in matches support/api.ts POSTs.
        upstream = await route.fetch({
          timeout: 15_000,
          ...(options.sameOriginPost
            ? {
                headers: {
                  ...(await route.request().allHeaders()),
                  Origin: origin.origin,
                  'Sec-Fetch-Site': 'same-origin',
                },
              }
            : {}),
        });
        const body: unknown = options.binary
          ? { byteLength: (await upstream.body()).byteLength }
          : await upstream.json();
        const captured = { status: upstream.status(), body };
        snapshots.push(captured);
        snapshot ??= captured;
        if (await decision) await route.fulfill({ response: upstream });
        else await route.abort('connectionreset');
      } catch (failure) {
        error ??= failure instanceof Error ? failure : new Error('Upstream gate failed.');
        snapshot ??= error;
      } finally {
        await upstream?.dispose();
      }
    })();
    pending.add(operation);
    try {
      await operation;
    } finally {
      pending.delete(operation);
    }
  };
  const settled = async () => {
    while (pending.size) await Promise.all(pending);
  };
  await page.route(matcher, handler);
  return {
    async captured(): Promise<UpstreamSnapshot> {
      await expect
        .poll(() => snapshot !== undefined, {
          timeout: 20_000,
          message: 'A real upstream response must reach the gate.',
        })
        .toBe(true);
      if (snapshot instanceof Error) throw snapshot;
      if (!snapshot) throw new Error('Upstream snapshot was not captured.');
      return snapshot;
    },
    async release(): Promise<void> {
      decide(true);
      await settled();
      if (error) throw error;
    },
    responses(): readonly UpstreamSnapshot[] {
      return [...snapshots];
    },
    async abortDelivery(): Promise<void> {
      decide(false);
      await settled();
      if (error) throw error;
    },
    async dispose(): Promise<void> {
      decide(false);
      await settled();
      await page.unroute(matcher, handler);
    },
  };
}
