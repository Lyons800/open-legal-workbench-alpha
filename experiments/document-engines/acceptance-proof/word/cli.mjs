import { preparePacket, recordObservation, summary } from './files.mjs';
import { invalid } from './protocol.mjs';

const commands = {
  packet: { required: ['--run', '--out'], optional: ['--platform', '--case'] },
  record: { required: ['--packet', '--sheet'], optional: [] },
  summary: { required: ['--packet'], optional: [] },
};
try {
  if (process.platform !== 'linux') throw new Error('WORD_ACCEPTANCE_LINUX_OPERATOR_REQUIRED');
  const args = process.argv.slice(2).filter((value) => value !== '--');
  const command = args.shift();
  const spec = commands[command];
  if (!spec || args.length % 2) invalid();
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (
      ![...spec.required, ...spec.optional].includes(flag) ||
      Object.hasOwn(values, flag) ||
      !value ||
      value.startsWith('--')
    )
      invalid();
    values[flag] = value;
  }
  if (spec.required.some((flag) => !values[flag])) invalid();
  const result =
    command === 'packet'
      ? await preparePacket({
          run: values['--run'],
          out: values['--out'],
          platform: values['--platform'] ?? 'macos',
          caseId: values['--case'],
        })
      : command === 'record'
        ? await recordObservation({ packet: values['--packet'], sheet: values['--sheet'] })
        : await summary(values['--packet']);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(
    ['WORD_ACCEPTANCE_PACKET_BUSY', 'WORD_ACCEPTANCE_LINUX_OPERATOR_REQUIRED'].includes(
      error?.message,
    )
      ? error.message
      : 'WORD_ACCEPTANCE_COMMAND_REFUSED',
  );
  process.exitCode = 1;
}
