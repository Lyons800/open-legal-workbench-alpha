import type {
  AssessmentPromotionReceipt,
  PromoteAssessmentInput,
  ReviewDetail,
} from '@open-legal-workbench/contracts';
export type PromotionOutcome =
  | { kind: 'recorded'; receipt: AssessmentPromotionReceipt }
  | { kind: 'conflict' | 'rejected' | 'unconfirmed' | 'acknowledged' };
export type Source = { id: string; filename: string; historical: boolean };
export type Props = {
  matterId: string;
  review: ReviewDetail;
  sources: readonly Source[];
  blocked: boolean;
  onAccessLost: () => void;
  promote: (resultId: string, input: PromoteAssessmentInput) => Promise<PromotionOutcome>;
  showFinding: (findingId: string) => void;
};
