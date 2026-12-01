import { createSignal, flush, onCleanup, onSettled } from 'solid-js';

import { prefersReducedMotion } from './PreviewGhostCursor';

export function createPreviewWalkthrough(options: {
  stillIndex: number;
  lastIndex: number;
  stepIndices: readonly number[];
  onFrame: (index: number) => void;
}) {
  const [index, setIndex] = createSignal(options.stillIndex);
  const [state, setState] = createSignal<'idle' | 'playing' | 'paused' | 'finished'>('idle');
  const [reducedMotion, setReducedMotion] = createSignal(false);
  let timer: number | undefined;

  function stopTimer() {
    if (timer === undefined) return;
    window.clearInterval(timer);
    timer = undefined;
  }

  onCleanup(stopTimer);
  onSettled(() => {
    setReducedMotion(prefersReducedMotion());
  });

  function showFrame(next: number, finished = next === options.lastIndex) {
    setIndex(next);
    if (finished) {
      stopTimer();
      setState('finished');
    }
    flush();
    options.onFrame(next);
  }

  function toggle() {
    const current = state();
    if (current === 'playing') {
      stopTimer();
      setState('paused');
      return;
    }

    const start = current === 'idle' || current === 'finished';
    if (prefersReducedMotion()) {
      setReducedMotion(true);
      setState('paused');
      const lastStep = options.stepIndices.at(-1) ?? options.lastIndex;
      const nextStep = options.stepIndices.find((step) => start || step > index()) ?? lastStep;
      showFrame(nextStep, nextStep === lastStep);
      return;
    }

    setReducedMotion(false);
    setState('playing');
    showFrame(start ? 0 : index());
    timer = window.setInterval(() => showFrame(index() + 1), 1500);
  }

  const controlLabel = () => {
    if (state() === 'playing') return 'Pause walkthrough';
    if (state() === 'finished') return 'Replay walkthrough';
    if (reducedMotion()) return state() === 'idle' ? 'Start walkthrough' : 'Next step';
    return state() === 'paused' ? 'Resume walkthrough' : 'Play walkthrough';
  };

  return { index, state, controlLabel, toggle };
}
