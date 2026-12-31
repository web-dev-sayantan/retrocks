import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './src/worker.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'retrocks',
    entrypoint,
    compatibilityDate: '2026-08-11',
    compatibilityFlags: ['nodejs_compat'],
    exports: {
      BoardRoom: exports.durableObject({ storage: 'sqlite' }),
      PointingPokerRoom: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      ASSETS: bindings.assets(),
      BOARD_ROOM: bindings.durableObject({
        worker: 'retrocks',
        exportName: 'BoardRoom',
      }),
      POINTING_POKER_ROOM: bindings.durableObject({
        worker: 'retrocks',
        exportName: 'PointingPokerRoom',
      }),
      BOARD_CREATE_LIMITER: bindings.rateLimit({
        namespace: '1001',
        simple: {
          limit: 10,
          period: 60,
        },
      }),
      SESSION_SECRET: bindings.secret(),
    },
  },
});
