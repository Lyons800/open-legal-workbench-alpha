// Fixed internal candidate capability; the kernel/resource confinement profile is unchanged.
import { buildBundle } from '../confined-runtime-proof/bundle.mjs';

export const buildCandidateBundle = ({ outputDirectory }) =>
  buildBundle({ outputDirectory, capability: 'literal-candidate-v1' });
