import { assertContract } from '@open-legal-workbench/contracts';
import type { CandidateStore, CandidateProfile, PrepareCandidateInput } from './candidateports.js';
import { ApplicationError } from './workbench.js';
const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
/** API operations and worker storage share the same freshly authorized repository boundary. */
export class DocumentCandidates {
  constructor(
    private readonly options: {
      readonly store: CandidateStore;
      readonly profile?: CandidateProfile;
    },
  ) {}
  async prepare(actor: string, matter: string, review: string, input: PrepareCandidateInput) {
    assertContract('prepare-candidate-input', input);
    if (!this.options.profile) {
      const replay = await this.options.store.replay(actor, matter, review, input);
      if (!replay) throw unavailable();
      if (replay.run) return { run: replay.run };
      throw new ApplicationError(
        'CANDIDATE_UNAVAILABLE',
        503,
        'Document candidate preparation is unavailable.',
      );
    }
    const run = await this.options.store.prepare(
      actor,
      matter,
      review,
      input,
      this.options.profile,
    );
    if (!run) throw unavailable();
    return { run };
  }
  async list(actor: string, matter: string, review: string) {
    const runs = await this.options.store.list(actor, matter, review);
    if (!runs) throw unavailable();
    return { runs };
  }
  async workspace(actor: string, matter: string, review: string) {
    // Authorize every current review source before disclosing history or configuration.
    const { runs } = await this.list(actor, matter, review);
    return {
      workspace: { reviewId: review, executionEnabled: Boolean(this.options.profile), runs },
    };
  }
  async get(actor: string, matter: string, review: string, id: string) {
    const run = await this.options.store.get(actor, matter, review, id);
    if (!run) throw unavailable();
    return { run };
  }
  async cancel(actor: string, matter: string, review: string, id: string) {
    const run = await this.options.store.cancel(actor, matter, review, id);
    if (!run) throw unavailable();
    return { run };
  }
  async inspect(actor: string, matter: string, review: string, id: string) {
    const candidate = await this.options.store.inspect(actor, matter, review, id);
    if (!candidate) throw unavailable();
    return { candidate };
  }
}
