import { performance } from 'node:perf_hooks';

export interface IClock {
  now(): number;
  wallNow(): number;
}

export const systemClock: IClock = {
  now: () => performance.now(),

  wallNow: () => Date.now(),
};
