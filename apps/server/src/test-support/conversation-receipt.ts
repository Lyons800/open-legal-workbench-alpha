/** Synthetic protocol fixture only; never imported by a service composition. */
import assert from 'node:assert/strict';
import type { PreparedMatterAssistant } from '../application/matter-assistantports.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
export const syntheticConversationReceipt = (
  prepared: PreparedMatterAssistant,
  profile: ConfiguredProcessor,
) => {
  const wire = JSON.parse(prepared.body) as { input: { content: { text: string }[] }[] };
  const input = JSON.parse(wire.input[0]!.content[0]!.text) as {
    context: { segments: { id: string; text: string }[] };
  };
  const segment = input.context.segments[0]!;
  assert.ok(segment);
  return {
    httpStatus: 200,
    bytes: Buffer.from(
      JSON.stringify({
        id: 'resp_owned_conversation',
        object: 'response',
        status: 'completed',
        error: null,
        incomplete_details: null,
        model: profile.model,
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [
              {
                type: 'output_text',
                annotations: [],
                text: JSON.stringify({
                  answer: {
                    schemaVersion: 1,
                    outcome: 'answered',
                    answer: 'Owned provisional notice observation.',
                    explanation: 'Inspect the literal source.',
                    limitations: ['Synthetic behavior only.'],
                    citations: [{ segmentId: segment.id, quote: segment.text }],
                  },
                }),
              },
            ],
          },
        ],
        usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 },
      }),
    ),
  };
};
